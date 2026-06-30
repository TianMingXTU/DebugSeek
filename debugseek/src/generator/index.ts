import { DeepSeekClient } from "../deepseek/client";
import { GeneratedProblem, Level, ProblemFile } from "../types";
import { ProblemPlan, validatePlan } from "./plan";
import {
  buildImplementPrompt,
  buildPlanPrompt,
} from "./prompt";
import { GenerateParams } from "./params";
import {
  findMetaCommentViolations,
  sanitizeFiles,
} from "./sanitize";
import { verifyPlantedBugsInCode, verifyLevelConstraints } from "./verify";

/** Strip accidental ```json fences and parse the model output. */
export function parseJsonObject(raw: string): any {
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) {
    text = fence[1].trim();
  }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    text = text.slice(start, end + 1);
  }
  return JSON.parse(text);
}

function validateImplementation(
  files: ProblemFile[],
  plan: ProblemPlan,
  level: Level
): GeneratedProblem {
  const sanitized = sanitizeFiles(files);
  const metaViolations = findMetaCommentViolations(sanitized);
  if (metaViolations.length > 0) {
    throw new Error(`代码含出题思考注释：${metaViolations.slice(0, 3).join("; ")}`);
  }
  const bugVerifyIssues = verifyPlantedBugsInCode(sanitized, plan.plantedBugs);
  if (bugVerifyIssues.length > 0) {
    throw new Error(`漏洞未写入代码：${bugVerifyIssues.slice(0, 2).join("; ")}`);
  }
  const levelIssues = verifyLevelConstraints(level, sanitized, plan.plantedBugs);
  if (levelIssues.length > 0) {
    throw new Error(levelIssues.join("; "));
  }
  const plannedPaths = new Set(plan.filesPlan.map((f) => f.path));
  for (const f of sanitized) {
    if (!plannedPaths.has(f.path)) {
      throw new Error(`多余文件 ${f.path}，不在规划中`);
    }
  }
  if (sanitized.length !== plan.filesPlan.length) {
    throw new Error(`文件数量应为 ${plan.filesPlan.length}，实际 ${sanitized.length}`);
  }
  return {
    title: plan.title,
    spec: plan.spec,
    hints: plan.hints,
    files: sanitized,
    plantedBugs: plan.plantedBugs,
    bonusOptimizations: plan.bonusOptimizations,
  };
}

async function runPlanPhase(
  client: DeepSeekClient,
  params: GenerateParams
): Promise<ProblemPlan> {
  const { system, user } = buildPlanPrompt(params);
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await client.chat(
      [
        { role: "system", content: system },
        {
          role: "user",
          content:
            attempt === 0
              ? user
              : `${user}\n\n【规划不合格】${lastError instanceof Error ? lastError.message : lastError}。请重新规划，确保 wrongSnippet 具体、文件数与漏洞数符合难度。`,
        },
      ],
      { json: true, temperature: 0.7 }
    );
    try {
      return validatePlan(parseJsonObject(raw), params.level);
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`规划阶段失败：${(lastError as Error)?.message ?? lastError}`);
}

async function runImplementPhase(
  client: DeepSeekClient,
  params: GenerateParams,
  plan: ProblemPlan
): Promise<GeneratedProblem> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { system, user } = buildImplementPrompt(
      params,
      plan,
      attempt > 0 && lastError instanceof Error ? lastError.message : undefined
    );
    const raw = await client.chat(
      [{ role: "system", content: system }, { role: "user", content: user }],
      { json: true, temperature: attempt === 0 ? 0.5 : 0.3 }
    );
    try {
      const obj = parseJsonObject(raw);
      if (!Array.isArray(obj.files) || obj.files.length === 0) {
        throw new Error("实现阶段缺少 files");
      }
      const files: ProblemFile[] = obj.files.map((f: any) => ({
        path: String(f.path),
        content: String(f.content ?? ""),
      }));
      return validateImplementation(files, plan, params.level);
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`实现阶段失败：${(lastError as Error)?.message ?? lastError}`);
}

/**
 * Two-phase generation: Plan (spec + bugs) → Implement (code only).
 * plantedBugs come exclusively from phase A; phase B must embed each wrongSnippet.
 */
export async function generateProblem(
  client: DeepSeekClient,
  params: GenerateParams
): Promise<GeneratedProblem> {
  const plan = await runPlanPhase(client, params);
  return runImplementPhase(client, params, plan);
}
