import * as vscode from "vscode";
import { DeepSeekClient } from "./deepseek/client";
import { Store } from "./store/store";
import { Session } from "./session";

/** Lazily creates Session when a workspace folder is open. */
export class SessionManager {
  private session?: Session;
  private store?: Store;
  private readonly _onChange = new vscode.EventEmitter<void>();
  readonly onChange = this._onChange.event;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly client: DeepSeekClient
  ) {}

  get(): Session | undefined {
    return this.session;
  }

  getStore(): Store | undefined {
    return this.store;
  }

  tryInit(): Session | undefined {
    if (this.session) {
      return this.session;
    }
    if (!vscode.workspace.workspaceFolders?.length) {
      return undefined;
    }
    this.store = new Store();
    this.session = new Session(this.context, this.client, this.store);
    this.session.onChange(() => this._onChange.fire());
    void this.session.restore().then(() => this._onChange.fire());
    return this.session;
  }

  ensure(): Session | undefined {
    if (!vscode.workspace.workspaceFolders?.length) {
      vscode.window.showErrorMessage("DebugSeek 需要先打开一个工作区文件夹（文件 → 打开文件夹）。");
      return undefined;
    }
    return this.tryInit();
  }
}
