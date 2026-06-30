import * as vscode from "vscode";
import { Session } from "../session";
import { Store } from "../store/store";

/** Relative path of a file inside the current problem's code dir. */
function relativeToCode(store: Store, problemId: string, fileUri: vscode.Uri): string {
  const codeDir = store.codeDir(problemId).fsPath;
  const full = fileUri.fsPath;
  if (full.startsWith(codeDir)) {
    return full.slice(codeDir.length).replace(/^[\\/]+/, "").replace(/\\/g, "/");
  }
  const parts = full.split(/[\\/]/);
  return parts[parts.length - 1];
}

export async function markBugCommand(session: Session, store: Store): Promise<void> {
  if (!session.hasActiveProblem()) {
    vscode.window.showWarningMessage("DebugSeek: 当前没有进行中的题目，先按 Ctrl+Shift+D 出题。");
    return;
  }
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showWarningMessage("DebugSeek: 请先在编辑器里打开题目代码并选中可疑的行。");
    return;
  }

  const sel = editor.selection;
  const startLine = sel.start.line;
  const endLine = sel.isEmpty ? sel.start.line : sel.end.line;
  const lineRange: [number, number] = [startLine + 1, endLine + 1];

  const snippetRange = new vscode.Range(startLine, 0, endLine, Number.MAX_SAFE_INTEGER);
  const codeSnippet = editor.document.getText(snippetRange).trim();

  const problemId = session.activeProblemId()!;
  const file = relativeToCode(store, problemId, editor.document.uri);

  const userDescription = await vscode.window.showInputBox({
    title: `标记疑似 Bug — ${file} L${lineRange[0]}-${lineRange[1]}`,
    prompt: "用自然语言描述这里的逻辑问题，回车提交给 AI 判题。",
    placeHolder: "例：空列表时这里会返回与正常分支不一致的结构…",
    ignoreFocusOut: true,
  });
  if (!userDescription || !userDescription.trim()) {
    return;
  }

  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: "DebugSeek 判题中…" },
    async () => {
      await session.markBug({
        file,
        lineRange,
        codeSnippet,
        userDescription: userDescription.trim(),
      });
    }
  );
}
