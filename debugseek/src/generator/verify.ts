import { Level, PlantedBug, ProblemFile } from "../types";

const BUG_COUNT: Record<Level, { min: number; max: number }> = {
  vibe: { min: 1, max: 1 },
  syntax: { min: 1, max: 2 },
  architecture: { min: 2, max: 2 },
  pro: { min: 3, max: 4 },
};

const FILE_COUNT: Record<Level, { min: number; max: number }> = {
  vibe: { min: 1, max: 1 },
  syntax: { min: 1, max: 1 },
  architecture: { min: 2, max: 2 },
  pro: { min: 3, max: 4 },
};

export function verifyLevelConstraints(
  level: Level,
  files: ProblemFile[],
  bugs: PlantedBug[]
): string[] {
  const issues: string[] = [];
  const bc = BUG_COUNT[level];
  if (bugs.length < bc.min || bugs.length > bc.max) {
    issues.push(
      `${level} 难度要求 ${bc.min}~${bc.max} 个漏洞，实际 ${bugs.length} 个`
    );
  }
  const fc = FILE_COUNT[level];
  if (files.length < fc.min || files.length > fc.max) {
    issues.push(
      `${level} 难度要求 ${fc.min}~${fc.max} 个文件，实际 ${files.length} 个`
    );
  }
  return issues;
}

/** Ensure each planted bug's wrongSnippet actually appears in the generated code. */
export function verifyPlantedBugsInCode(
  files: ProblemFile[],
  bugs: PlantedBug[]
): string[] {
  const issues: string[] = [];
  const byPath = new Map(files.map((f) => [f.path, f.content]));

  for (const bug of bugs) {
    const snippet = bug.wrongSnippet?.trim();
    if (!snippet) {
      issues.push(`${bug.id}: 缺少 wrongSnippet，无法验证漏洞是否已写入代码`);
      continue;
    }
    const content = byPath.get(bug.file);
    if (!content) {
      issues.push(`${bug.id}: 文件 ${bug.file} 不存在`);
      continue;
    }
    if (!content.includes(snippet)) {
      issues.push(
        `${bug.id}: 代码中未找到 wrongSnippet「${snippet.slice(0, 60)}」——漏洞可能未真正埋入`
      );
    }
  }
  return issues;
}
