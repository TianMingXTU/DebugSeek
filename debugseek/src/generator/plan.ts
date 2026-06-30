import { BonusOptimization, Level, PlantedBug } from "../types";
import { verifyLevelConstraints } from "./verify";

export interface FilePlan {
  path: string;
  purpose: string;
}

/** Phase A output — no source code, only the frozen problem blueprint. */
export interface ProblemPlan {
  title: string;
  spec: string;
  hints: string[];
  filesPlan: FilePlan[];
  plantedBugs: PlantedBug[];
  bonusOptimizations: BonusOptimization[];
}

function parsePlantedBugs(raw: any[]): PlantedBug[] {
  return raw.map((b: any, i: number) => ({
    id: typeof b.id === "string" ? b.id : `bug${i + 1}`,
    type: b.type ?? "other",
    file: String(b.file ?? ""),
    lineHint: typeof b.lineHint === "number" ? b.lineHint : undefined,
    wrongSnippet: String(b.wrongSnippet ?? "").trim(),
    symptom: String(b.symptom ?? ""),
    fixSummary: String(b.fixSummary ?? ""),
  }));
}

function parseBonus(raw: any[]): BonusOptimization[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.map((o: any, i: number) => ({
    id: typeof o.id === "string" ? o.id : `opt${i + 1}`,
    file: String(o.file ?? ""),
    symptom: String(o.symptom ?? ""),
    hint: String(o.hint ?? ""),
  }));
}

/** Validate phase-A JSON before code generation. */
export function validatePlan(obj: any, level: Level): ProblemPlan {
  if (!obj || typeof obj !== "object") {
    throw new Error("规划结果不是对象");
  }
  if (typeof obj.title !== "string" || !obj.title.trim()) {
    throw new Error("规划缺少 title");
  }
  if (typeof obj.spec !== "string" || !obj.spec.trim()) {
    throw new Error("规划缺少 spec");
  }
  if (!Array.isArray(obj.filesPlan) || obj.filesPlan.length === 0) {
    throw new Error("规划缺少 filesPlan");
  }
  for (const fp of obj.filesPlan) {
    if (typeof fp.path !== "string" || typeof fp.purpose !== "string") {
      throw new Error("filesPlan 元素格式错误");
    }
  }
  if (!Array.isArray(obj.plantedBugs) || obj.plantedBugs.length === 0) {
    throw new Error("规划缺少 plantedBugs");
  }

  const plantedBugs = parsePlantedBugs(obj.plantedBugs);
  const paths = new Set(obj.filesPlan.map((f: FilePlan) => f.path));

  for (const bug of plantedBugs) {
    if (!bug.wrongSnippet) {
      throw new Error(`${bug.id}: wrongSnippet 不能为空`);
    }
    if (bug.wrongSnippet.length > 120) {
      throw new Error(`${bug.id}: wrongSnippet 过长，应为一行内的短片段`);
    }
    if (!paths.has(bug.file)) {
      throw new Error(`${bug.id}: file ${bug.file} 不在 filesPlan 中`);
    }
    if (/漏洞|我们埋|重新设计|bug\s*\d/i.test(bug.symptom)) {
      throw new Error(`${bug.id}: symptom 含 meta 措辞`);
    }
  }

  const pseudoFiles = obj.filesPlan.map((f: FilePlan) => ({ path: f.path, content: "" }));
  const levelIssues = verifyLevelConstraints(level, pseudoFiles, plantedBugs);
  if (levelIssues.length > 0) {
    throw new Error(levelIssues.join("; "));
  }

  return {
    title: obj.title.trim(),
    spec: obj.spec,
    hints: Array.isArray(obj.hints) ? obj.hints.filter((h: any) => typeof h === "string") : [],
    filesPlan: obj.filesPlan,
    plantedBugs,
    bonusOptimizations: parseBonus(obj.bonusOptimizations),
  };
}
