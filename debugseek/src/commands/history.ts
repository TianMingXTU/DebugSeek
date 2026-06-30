import * as vscode from "vscode";
import { Store } from "../store/store";

export async function showHistoryCommand(store: Store): Promise<void> {
  const history = await store.loadHistory();
  if (history.length === 0) {
    vscode.window.showInformationMessage("DebugSeek: 还没有做题记录，先出一道题吧。");
    return;
  }

  const lines: string[] = [
    "# DebugSeek 做题历史",
    "",
    `共 ${history.length} 道题`,
    "",
    "| 时间 | 题目 | 语言 | 领域 | 难度 | 战绩 |",
    "| --- | --- | --- | --- | --- | --- |",
  ];
  for (const h of history) {
    const when = new Date(h.createdAt).toLocaleString();
    const status = h.finishedAt ? "已完成" : "进行中";
    lines.push(
      `| ${when} | ${h.title} | ${h.language} | ${h.domain} | ${h.level} | ${h.foundCount}/${h.totalCount} (${status}) |`
    );
  }

  const doc = await vscode.workspace.openTextDocument({
    content: lines.join("\n"),
    language: "markdown",
  });
  await vscode.window.showTextDocument(doc, { preview: true });
}
