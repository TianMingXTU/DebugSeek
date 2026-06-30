import { ProblemFile } from "../types";

/** Leaked LLM reasoning / bug-planning in comments. */
const META_COMMENT =
  /(?:漏洞|bug\s*\d|我们埋|埋两个|埋一个|重新设计|出题|DebugSeek|planted|fixSummary|没问题\.|所以没问题|不考虑|我决定|好吧|那么换|实际上，|真正漏洞|常见错误是|为了制造bug|为了简单|我直接|我选择|我最终决定|我想到|我重新|也许：|或者：|但如果我们|但这里用了|但代码中|但这里|但如果我们想)/i;

/** Any comment that hints at bugs / training — must not appear in user-facing code. */
const FORBIDDEN_IN_USER_COMMENTS =
  /(?:漏洞|缺陷|bug|BUG|planted|wrongSnippet|fixSummary|DebugSeek|出题|我们埋|埋入|故意|错误逻辑|此处有误|这里错了|可能错|应该是错|TODO\s*fix|FIXME|HACK|workaround|隐藏答案|判题|训练题|逻辑错误|有坑|埋了)/i;

function isCommentLine(line: string): boolean {
  const t = line.trim();
  return (
    t.startsWith("//") ||
    t.startsWith("#") ||
    t.startsWith("*") ||
    t.startsWith("/*") ||
    t.startsWith("--") ||
    t.startsWith("<!--")
  );
}

/** Heuristic: a comment line that must be stripped or fail validation. */
function isMetaCommentLine(line: string): boolean {
  const trimmed = line.trim();
  if (!isCommentLine(trimmed)) {
    return false;
  }
  if (META_COMMENT.test(trimmed)) {
    return true;
  }
  if (FORBIDDEN_IN_USER_COMMENTS.test(trimmed)) {
    return true;
  }
  if (/^(?:\/\/|#|\*)\s*(?:漏洞|bug)\s*\d/i.test(trimmed)) {
    return true;
  }
  // Rambling meta on long comment lines.
  if (trimmed.length > 100 && /(?:但|如果|应该|可能|考虑)/.test(trimmed)) {
    return true;
  }
  return false;
}

/** Remove comment-only lines that leak bug-planning or forbidden wording. */
export function sanitizeFileContent(content: string): string {
  const lines = content.split("\n");
  const out: string[] = [];

  for (const line of lines) {
    if (isMetaCommentLine(line)) {
      continue;
    }
    // Strip inline // comments on same line if they contain forbidden words (keep code).
    const inlineMatch = line.match(/^(\s*.*?)(\s+\/\/\s*.+)$/);
    if (inlineMatch && isMetaCommentLine("//" + inlineMatch[2].replace(/^\s+\/\/\s*/, ""))) {
      out.push(inlineMatch[1].trimEnd());
      continue;
    }
    out.push(line);
  }

  return out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
}

export function sanitizeFiles(files: ProblemFile[]): ProblemFile[] {
  return files.map((f) => ({
    ...f,
    content: sanitizeFileContent(f.content),
  }));
}

/** Returns human-readable issues if forbidden comments remain after sanitize. */
export function findMetaCommentViolations(files: ProblemFile[]): string[] {
  const issues: string[] = [];
  for (const f of files) {
    const lines = f.content.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (isCommentLine(lines[i]) && isMetaCommentLine(lines[i])) {
        issues.push(`${f.path}:${i + 1} 注释含禁止词（bug/漏洞/埋等）`);
      }
    }
    let tailComments = 0;
    for (let i = lines.length - 1; i >= 0; i--) {
      const t = lines[i].trim();
      if (t === "") {
        continue;
      }
      if (t.startsWith("//") || t.startsWith("#")) {
        tailComments++;
      } else {
        break;
      }
    }
    if (tailComments >= 5) {
      issues.push(`${f.path} 文件末尾疑似残留大量注释块 (${tailComments} 行)`);
    }
  }
  return issues;
}

/** Shared comment rules text for implement-phase prompts. */
export const CODE_COMMENT_RULES = [
  "【注释规范 — 必须像正规生产代码，不是出题答案】",
  "- 只写：这行/这个函数在业务上做什么、参数含义、步骤说明。",
  "- 禁止在注释中出现任何与「找 bug / 训练 / 出题」相关的词，包括但不限于：",
  "  bug、BUG、漏洞、缺陷、埋、planted、故意、错误、此处有误、可能错、逻辑错误、有坑、TODO fix、FIXME、workaround。",
  "- 禁止在错误代码旁边加注释暗示「这里有问题」——错误必须静默存在，靠读 spec 对照发现。",
  "- 注释语言与代码文件一致（中文业务注释或英文均可），风格自然，不要 meta 自言自语。",
].join("\n");
