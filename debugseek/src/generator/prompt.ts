import { Level } from "../types";
import { ProblemPlan } from "./plan";
import { GenerateParams } from "./params";
import { CODE_COMMENT_RULES } from "./sanitize";

export type { GenerateParams } from "./params";

/** Per-level generation contract — tuned for onboarding & GitHub-friendly difficulty curve. */
export const LEVEL_SPEC: Record<
  Level,
  {
    label: string;
    bugs: string;
    hidden: string;
    lineHint: string;
    hints: string;
    files: string;
    lines: string;
    coupling: string;
    comments: string;
    feature: string;
    bonus: string;
  }
> = {
  vibe: {
    label: "Vibe Coding 小白",
    bugs: "恰好 1 个逻辑漏洞（非常明显：比较符写反、少处理空值/0、边界 off-by-one 等，对照 spec 能发现）",
    hidden: "漏洞应直接、单一，埋在一个小函数里；不要绕弯，不要跨函数传递",
    lineHint: "为这 1 个漏洞提供 lineHint",
    hints: "提供 3 条提示，第 1 条直接指向要检查的函数/分支",
    files: "只生成 1 个代码文件",
    lines: "代码总量 15~40 行，只做一个小功能（如：算伤害、判碰撞、简单计数、字符串格式化）",
    coupling: "零耦合：一个类或几个小函数即可，从上到下 1 分钟能读完",
    comments:
      "【逐行注释】几乎每一行有效代码旁都要有注释，用大白话解释「这行在干什么」。禁止 meta 注释",
    feature:
      "功能极简、生活化：例如「血量扣减」「背包加一件物品」。spec 用口语写清楚输入输出",
    bonus: "不要出优化附加题（bonusOptimizations 留空数组）",
  },
  syntax: {
    label: "理解代码语法",
    bugs: "1~2 个逻辑漏洞，与语言语义相关（作用域、类型转换、API 误用等）",
    hidden: "漏洞集中在单文件内；不要跨文件",
    lineHint: "为每个漏洞提供 lineHint",
    hints: "提供 2~3 条提示，第 1 条指向语言特性",
    files: "只生成 1 个代码文件",
    lines: "代码总量 40~80 行",
    coupling: "单文件内 2~4 个函数互相调用",
    comments: "【块级 + 关键点注释】函数头 + 分支入口；禁止 meta 注释",
    feature: "需要读懂语法才能审的小模块",
    bonus: "最多 1 个优化附加题",
  },
  architecture: {
    label: "理解逻辑架构",
    bugs: "2 个逻辑漏洞，至少 1 个跨文件",
    hidden: "需要理解模块间数据流",
    lineHint: "仅为 1 个漏洞提供 lineHint",
    hints: "提供 2 条提示",
    files: "生成 2 个互相引用的小文件",
    lines: "两个文件合计 80~150 行",
    coupling: "文件 A 调用文件 B",
    comments: "【函数级注释】public 方法写业务意图；禁止 meta 注释",
    feature: "一个小业务流程，spec 描述端到端预期",
    bonus: "1 个优化附加题",
  },
  pro: {
    label: "专业级别",
    bugs: "3~4 个逻辑漏洞，多数跨文件",
    hidden: "漏洞较隐蔽，适合资深 reviewer",
    lineHint: "不提供 lineHint",
    hints: "只提供 1 条克制的提示",
    files: "生成 3~4 个互相耦合的文件",
    lines: "合计 150~250 行",
    coupling: "复杂多文件耦合",
    comments: "【模块级笼统注释】文件/类/方法各 1 行摘要；禁止 meta 注释",
    feature: "接近真实工程片段",
    bonus: "1~2 个优化附加题",
  },
};

export function levelLabel(level: Level): string {
  return LEVEL_SPEC[level].label;
}

function buildLevelContract(params: GenerateParams): string {
  const lv = LEVEL_SPEC[params.level];
  return [
    `编程语言：${params.language}`,
    `应用领域/场景：${params.domain}`,
    `目标用户水平：${lv.label}（${params.level}）`,
    params.userRequirement
      ? `用户自定义需求：${params.userRequirement}`
      : "用户未填自定义需求，请选该领域典型、且符合本难度规模的功能。",
    "",
    "=== 难度合约（必须遵守）===",
    `【功能规模】${lv.feature}`,
    `【代码行数】${lv.lines}`,
    `【文件数量】${lv.files}`,
    `【耦合程度】${lv.coupling}`,
    `【注释风格】${lv.comments}`,
    `【漏洞】${lv.bugs}；${lv.hidden}`,
    `【提示】${lv.hints}；${lv.lineHint}`,
    `【优化附加题】${lv.bonus}`,
  ].join("\n");
}

/** Phase A — plan only, no source code. */
export function buildPlanPrompt(params: GenerateParams): { system: string; user: string } {
  const lv = LEVEL_SPEC[params.level];
  const system = [
    "你是 DebugSeek 的【出题规划器】（Phase A）。你只负责设计题目蓝图，不写完整源代码。",
    "",
    "任务：确定题面 spec、文件结构、要埋的逻辑漏洞清单（含 wrongSnippet）、提示与可选优化点。",
    "",
    "硬性规则：",
    "1. 不要输出完整代码，不要输出 files[].content。",
    "2. 只埋逻辑漏洞，不要语法/编译错误。",
    "3. spec 是题面，不能暴露漏洞位置或 wrongSnippet。",
    "4. 每个 plantedBugs 必须包含 wrongSnippet：将来写入代码时使用的【错误片段】（一行内短字符串，如 `>=` 应为 `>`、`Mathf.CeilToInt`、漏掉的 `if (x == null)` 等）。",
    "5. wrongSnippet 必须是可在源码中字面粘贴的一小段，不要写自然语言描述。",
    "6. filesPlan 列出每个文件 path 与 purpose（职责说明）。",
    "",
    "只输出 JSON，结构：",
    "{",
    '  "title": "...",',
    '  "spec": "题面（自然语言，不剧透漏洞）",',
    '  "hints": ["..."],',
    '  "filesPlan": [{ "path": "相对路径", "purpose": "该文件职责" }],',
    '  "plantedBugs": [{ "id": "bug1", "type": "boundary_condition|...", "file": "路径", "lineHint": 可选数字, "wrongSnippet": "错误代码片段", "symptom": "错误行为", "fixSummary": "正确做法" }],',
    '  "bonusOptimizations": [{ "id": "opt1", "file": "...", "symptom": "...", "hint": "..." }]',
    "}",
  ].join("\n");

  const user = [
    buildLevelContract(params),
    "",
    "请完成本题规划。plantedBugs 中的 wrongSnippet 务必具体、可写入代码，且与 fixSummary 一致。",
    lv.bonus.includes("留空") ? "bonusOptimizations 输出空数组 []。" : "",
  ]
    .filter(Boolean)
    .join("\n");

  return { system, user };
}

/** Phase B — implement code from frozen plan. */
export function buildImplementPrompt(
  params: GenerateParams,
  plan: ProblemPlan,
  lastError?: string
): { system: string; user: string } {
  const lv = LEVEL_SPEC[params.level];
  const system = [
    "你是 DebugSeek 的【代码实现器】（Phase B）。",
    "你会收到一份已冻结的题目规划（JSON），你的唯一任务：写出完整可编译的源代码。",
    "",
    "硬性规则：",
    "1. 严格按规划实现功能，使代码行为在「除漏洞外」与 spec 一致。",
    "2. 每个 plantedBugs.wrongSnippet 必须【原样出现】在对应 file 的源码中——这是埋漏洞的方式，不要用正确写法替代。",
    "3. 禁止修改、增删 plantedBugs；不要输出 plantedBugs 字段。",
    "4. 注释规范（违反则视为生成失败）：",
    CODE_COMMENT_RULES,
    "5. 注释风格（难度）：" + lv.comments,
    "",
    "只输出 JSON：",
    '{ "files": [{ "path": "与规划一致", "content": "完整文件内容" }] }',
  ].join("\n");

  const snippets = plan.plantedBugs
    .map((b) => `- ${b.id} @ ${b.file}: 必须包含 wrongSnippet = ${JSON.stringify(b.wrongSnippet)}`)
    .join("\n");

  const user = [
    "【冻结的规划 — 不可更改】",
    JSON.stringify(
      {
        title: plan.title,
        spec: plan.spec,
        language: params.language,
        filesPlan: plan.filesPlan,
        plantedBugs: plan.plantedBugs,
      },
      null,
      2
    ),
    "",
    "【wrongSnippet 校验清单】",
    snippets,
    "",
    `行数要求：${lv.lines}。文件数量：${plan.filesPlan.length}。`,
    lastError ? `\n【上次实现失败】${lastError}\n请修正后重新输出 files。` : "",
  ].join("\n");

  return { system, user };
}
