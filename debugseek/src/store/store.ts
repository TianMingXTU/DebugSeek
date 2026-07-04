import * as vscode from "vscode";
import {
  AnswerKey,
  Conversation,
  HistoryEntry,
  ProblemFile,
  ProblemMeta,
} from "../types";

const ROOT_DIR = ".debugseek";

function enc(obj: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(obj, null, 2));
}

function encText(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

async function readJson<T>(uri: vscode.Uri): Promise<T | undefined> {
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return undefined;
  }
}

/** Persists problems, conversations, and history under <workspace>/.debugseek/. */
export class Store {
  private readonly root: vscode.Uri;

  constructor() {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
      throw new Error("DebugSeek 需要打开一个工作区文件夹后才能使用。");
    }
    this.root = vscode.Uri.joinPath(folder.uri, ROOT_DIR);
  }

  problemDir(id: string): vscode.Uri {
    return vscode.Uri.joinPath(this.root, "problems", id);
  }

  /** Folder that holds the problem source files the user edits / reads. */
  codeDir(id: string): vscode.Uri {
    return vscode.Uri.joinPath(this.problemDir(id), "code");
  }

  async saveProblem(
    meta: ProblemMeta,
    answer: AnswerKey,
    files: ProblemFile[]
  ): Promise<vscode.Uri[]> {
    const dir = this.problemDir(meta.id);
    await vscode.workspace.fs.createDirectory(dir);
    await vscode.workspace.fs.writeFile(
      vscode.Uri.joinPath(dir, "meta.json"),
      enc(meta)
    );
    await vscode.workspace.fs.writeFile(
      vscode.Uri.joinPath(dir, "answer.json"),
      enc(answer)
    );

    const codeDir = this.codeDir(meta.id);
    await vscode.workspace.fs.createDirectory(codeDir);
    const written: vscode.Uri[] = [];
    for (const f of files) {
      const fileUri = vscode.Uri.joinPath(codeDir, f.path);
      const parent = vscode.Uri.joinPath(fileUri, "..");
      await vscode.workspace.fs.createDirectory(parent);
      await vscode.workspace.fs.writeFile(fileUri, encText(f.content));
      written.push(fileUri);
    }
    return written;
  }

  async loadMeta(id: string): Promise<ProblemMeta | undefined> {
    return readJson<ProblemMeta>(
      vscode.Uri.joinPath(this.problemDir(id), "meta.json")
    );
  }

  async loadAnswer(id: string): Promise<AnswerKey | undefined> {
    return readJson<AnswerKey>(
      vscode.Uri.joinPath(this.problemDir(id), "answer.json")
    );
  }

  async saveConversation(conv: Conversation): Promise<void> {
    await vscode.workspace.fs.writeFile(
      vscode.Uri.joinPath(this.problemDir(conv.problemId), "conversation.json"),
      enc(conv)
    );
  }

  async loadConversation(id: string): Promise<Conversation | undefined> {
    return readJson<Conversation>(
      vscode.Uri.joinPath(this.problemDir(id), "conversation.json")
    );
  }

  async saveRecord(id: string, markdown: string): Promise<vscode.Uri> {
    const uri = vscode.Uri.joinPath(this.problemDir(id), "record.md");
    await vscode.workspace.fs.writeFile(uri, encText(markdown));
    return uri;
  }

  async loadRecord(id: string): Promise<string | undefined> {
    try {
      const uri = vscode.Uri.joinPath(this.problemDir(id), "record.md");
      const bytes = await vscode.workspace.fs.readFile(uri);
      return new TextDecoder().decode(bytes);
    } catch {
      return undefined;
    }
  }

  async loadHistory(): Promise<HistoryEntry[]> {
    return (await readJson<HistoryEntry[]>(
      vscode.Uri.joinPath(this.root, "history.json")
    )) ?? [];
  }

  async upsertHistory(entry: HistoryEntry): Promise<void> {
    const history = await this.loadHistory();
    const idx = history.findIndex((h) => h.id === entry.id);
    if (idx >= 0) {
      history[idx] = entry;
    } else {
      history.unshift(entry);
    }
    await vscode.workspace.fs.createDirectory(this.root);
    await vscode.workspace.fs.writeFile(
      vscode.Uri.joinPath(this.root, "history.json"),
      enc(history)
    );
  }

  async deleteHistoryEntry(id: string): Promise<void> {
    const history = await this.loadHistory();
    const filtered = history.filter((h) => h.id !== id);
    await vscode.workspace.fs.createDirectory(this.root);
    await vscode.workspace.fs.writeFile(
      vscode.Uri.joinPath(this.root, "history.json"),
      enc(filtered)
    );
  }
}
