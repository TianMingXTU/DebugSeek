export interface JudgeSubmission {
  file: string;
  lineRange: [number, number];
  codeSnippet: string;
  userDescription: string;
  /** Bug ids already credited as hit, so the model can avoid double-counting. */
  alreadyFound: string[];
}

export function buildJudgeMessage(sub: JudgeSubmission): string {
  return [
    "做题者提交了一条疑似漏洞，请判题。",
    "",
    `文件：${sub.file}`,
    `行范围：${sub.lineRange[0]} - ${sub.lineRange[1]}`,
    "选中的代码片段：",
    "```",
    sub.codeSnippet,
    "```",
    "做题者的描述：",
    sub.userDescription,
    "",
    sub.alreadyFound.length
      ? `已经命中过的漏洞 id：${sub.alreadyFound.join(", ")}（若这次又指向同一个，请说明已找到过）。`
      : "目前还没有命中过任何漏洞。",
    "",
    "请按系统规则只输出 JSON。",
  ].join("\n");
}
