import { DeepSeekClient } from "../deepseek/client";
import {
  AnswerKey,
  Conversation,
  FeedItem,
  HistoryEntry,
  ProblemMeta,
} from "../types";

function buildSummaryPrompt(conv: Conversation, answer: AnswerKey): string {
  const submissions = conv.feed.filter((f) => f.kind === "submission");
  const hintsUsed = conv.feed.filter((f) => f.kind === "hint").length;
  const foundIds = conv.foundBugIds;
  const missedIds = answer.plantedBugs
    .map((b) => b.id)
    .filter((id) => !foundIds.includes(id));

  const submissionLines =
    submissions.length === 0
      ? "（无 — 做题者本题没有提交任何疑似漏洞）"
      : submissions
          .map(
            (s, i) =>
              `${i + 1}. ${s.file ?? "?"} L${s.lineRange?.[0] ?? "?"}: ${s.text ?? ""}`
          )
          .join("\n");

  return [
    "本题结束。请基于下面【真实做题记录】生成复盘（Markdown 段落，不要 JSON）。",
    "",
    "【硬性规则】",
    "- 只能根据下方记录描述做题者的表现，禁止编造他没有做过的提交或命中。",
    `- 做题者共提交 ${submissions.length} 条疑似漏洞，实际命中 ${foundIds.length} / ${answer.plantedBugs.length} 个。`,
    foundIds.length
      ? `- 已命中的漏洞 id：${foundIds.join(", ")}`
      : "- 做题者一题都没命中（foundBugIds 为空）。",
    missedIds.length ? `- 未命中的漏洞 id：${missedIds.join(", ")}` : "",
    `- 使用了 ${hintsUsed} 条提示。`,
    "",
    "【做题者提交记录】",
    submissionLines,
    "",
    "请写：",
    "1. 根据真实记录说明命中/遗漏（若零提交，明确说「本题未提交任何发现，因此 0 命中」；漏掉的漏洞现在可以揭示并解释为什么难发现）；",
    "2. 优化附加题是否涉及；",
    "3. 一句针对性的能力提升建议（零提交时鼓励从 spec 对照单函数开始读）。",
    "语气像资深 reviewer，简洁具体。",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Fallback when LLM summary would be unreliable or user had zero submissions. */
function buildDeterministicSummary(
  conv: Conversation,
  answer: AnswerKey
): string | undefined {
  const submissions = conv.feed.filter((f) => f.kind === "submission");
  if (submissions.length > 0) {
    return undefined;
  }
  const missed = answer.plantedBugs;
  return [
    "本题你**没有提交任何疑似漏洞**（0 条 Ctrl+Alt+B 记录），因此战绩为 **0 命中**。",
    "",
    "这很正常，尤其是第一次练。建议下一题：先读 spec → 找一个函数 → 对照 spec 问「这里边界情况处理了吗？」再提交。",
    "",
    "本题预设漏洞（现在可以揭示）：",
    ...missed.map(
      (b, i) =>
        `${i + 1}. **${b.id}**（${b.type}）— ${b.symptom}。正解：${b.fixSummary}`
    ),
  ].join("\n");
}

export interface SummaryOutput {
  recordMarkdown: string;
  historyEntry: HistoryEntry;
}

export async function generateSummary(
  client: DeepSeekClient,
  conv: Conversation,
  meta: ProblemMeta,
  answer: AnswerKey
): Promise<SummaryOutput> {
  const totalCount = answer.plantedBugs.length;
  const foundCount = conv.foundBugIds.length;
  const bonusTotal = answer.bonusOptimizations.length;

  const deterministic = buildDeterministicSummary(conv, answer);
  let body = "";

  if (deterministic) {
    body = deterministic;
  } else {
    conv.messages.push({ role: "user", content: buildSummaryPrompt(conv, answer) });
    try {
      body = await client.chat(conv.messages, { temperature: 0.3 });
    } catch (err) {
      body = `（生成总结时出错：${(err as Error).message}）`;
    }
    conv.messages.push({ role: "assistant", content: body, hidden: true });
  }

  const recordMarkdown = [
    `# DebugSeek 复盘 — ${meta.title}`,
    "",
    `- 语言：${meta.language}`,
    `- 领域：${meta.domain}`,
    `- 难度：${meta.level}`,
    `- 战绩：命中 ${foundCount} / ${totalCount} 个漏洞`,
    `- 提交次数：${conv.feed.filter((f: FeedItem) => f.kind === "submission").length}`,
    `- 时间：${new Date().toLocaleString()}`,
    "",
    "## 题面",
    "",
    meta.spec,
    "",
    "## AI 复盘",
    "",
    body,
    "",
    "## 完整漏洞清单",
    "",
    ...answer.plantedBugs.map(
      (b) =>
        `- [${conv.foundBugIds.includes(b.id) ? "x" : " "}] (${b.type}) ${b.file}: ${b.symptom} —— 正解：${b.fixSummary}`
    ),
    "",
    "## 优化附加题",
    "",
    ...(bonusTotal
      ? answer.bonusOptimizations.map((o) => `- ${o.file}: ${o.symptom} —— ${o.hint}`)
      : ["（无）"]),
    "",
  ].join("\n");

  const historyEntry: HistoryEntry = {
    id: meta.id,
    title: meta.title,
    language: meta.language,
    domain: meta.domain,
    level: meta.level,
    createdAt: meta.createdAt,
    finishedAt: new Date().toISOString(),
    foundCount,
    totalCount,
    bonusFound: 0,
    bonusTotal,
  };

  return { recordMarkdown, historyEntry };
}
