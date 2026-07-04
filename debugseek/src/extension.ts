import * as vscode from "vscode";
import { DeepSeekClient } from "./deepseek/client";
import { SecretManager } from "./model/secrets";
import { ProviderRegistry } from "./model/registry";
import { SessionManager } from "./sessionManager";
import { PanelProvider } from "./panel/panel";
import { QueueManager } from "./queue";
import { markBugCommand } from "./commands/markBug";
import { showHistoryCommand } from "./commands/history";

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const secretManager = new SecretManager(context.secrets);
  const registry = new ProviderRegistry(secretManager);
  const client = new DeepSeekClient(context, registry);
  const manager = new SessionManager(context, client);

  const provider = new PanelProvider(context.extensionUri, registry, manager);

  // Wire up queue manager
  const queue = new QueueManager(client, () => manager.get());
  provider.setQueue(queue);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(PanelProvider.viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );

  manager.tryInit();
  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      manager.tryInit();
      void provider.refresh();
    })
  );
  context.subscriptions.push(manager.onChange(() => void provider.refresh()));

  context.subscriptions.push(
    vscode.commands.registerCommand("debugseek.openPanel", () => {
      void vscode.commands.executeCommand("workbench.view.extension.debugseek");
    })
  );

  // ---- provider management ------------------------------------------------

  context.subscriptions.push(
    vscode.commands.registerCommand("debugseek.switchProvider", async () => {
      const all = registry.getAllConfigs();
      const picked = await vscode.window.showQuickPick(
        all.map((c) => ({
          label: c.name,
          description: c.id === registry.activeProviderId ? "当前" : "",
          value: c.id,
        })),
        { title: "切换大模型服务商", placeHolder: "选择服务商" }
      );
      if (!picked || picked.value === registry.activeProviderId) {
        return;
      }
      await registry.switchTo(picked.value);
      vscode.window.showInformationMessage(`DebugSeek: 已切换至 ${picked.label}`);
      void provider.refresh();
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("debugseek.setApiKey", async () => {
      const p = registry.getActiveProvider();
      const key = await vscode.window.showInputBox({
        title: `设置 ${p.name} API Key`,
        prompt: "密钥仅存于 VSCode SecretStorage，不会写入设置文件。",
        password: true,
        ignoreFocusOut: true,
      });
      if (key?.trim()) {
        await p.setApiKey(key.trim());
        vscode.window.showInformationMessage(`DebugSeek: ${p.name} API Key 已保存。`);
        void provider.refresh();
      }
    })
  );

  // ---- custom provider configuration --------------------------------------

  context.subscriptions.push(
    vscode.commands.registerCommand("debugseek.customSetBaseUrl", async () => {
      const current = vscode.workspace
        .getConfiguration("debugseek")
        .get("providers.custom.apiBaseUrl", "");
      const url = await vscode.window.showInputBox({
        title: "设置自定义 API 地址",
        prompt: "示例: https://api.openai.com/v1",
        value: current || undefined,
        ignoreFocusOut: true,
      });
      if (url !== undefined && url.trim()) {
        await vscode.workspace
          .getConfiguration("debugseek")
          .update("providers.custom.apiBaseUrl", url.trim(), vscode.ConfigurationTarget.Global);
        vscode.window.showInformationMessage("DebugSeek: 自定义 API 地址已保存。");
        void provider.refresh();
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("debugseek.customSetModel", async () => {
      const current = vscode.workspace
        .getConfiguration("debugseek")
        .get("providers.custom.model", "");
      const model = await vscode.window.showInputBox({
        title: "设置自定义模型名",
        prompt: "示例: gpt-4o-mini、qwen-plus、glm-4-plus",
        value: current || undefined,
        ignoreFocusOut: true,
      });
      if (model !== undefined && model.trim()) {
        await vscode.workspace
          .getConfiguration("debugseek")
          .update("providers.custom.model", model.trim(), vscode.ConfigurationTarget.Global);
        vscode.window.showInformationMessage("DebugSeek: 自定义模型名已保存。");
        void provider.refresh();
      }
    })
  );

  // ---- problem generation -------------------------------------------------

  context.subscriptions.push(
    vscode.commands.registerCommand("debugseek.newProblem", async () => {
      const s = manager.ensure();
      if (!s) {
        return;
      }
      await vscode.commands.executeCommand("workbench.view.extension.debugseek");
      const language = await vscode.window.showQuickPick(
        ["C#", "Python", "JavaScript", "TypeScript", "Go", "Java", "C++", "Rust", "Swift"],
        { title: "出题语言", placeHolder: "选择编程语言" }
      );
      if (!language) {
        return;
      }
      const domain = await vscode.window.showQuickPick(
        ["Unity 游戏逻辑", "客户端", "后端服务", "算法", "数据处理"],
        { title: "应用领域", placeHolder: "选择场景" }
      );
      if (!domain) {
        return;
      }
      const levelPick = await vscode.window.showQuickPick(
        [
          { label: "Vibe Coding 小白", description: "十几行 · 逐行注释 · 1 个漏洞", value: "vibe" },
          { label: "理解代码语法", description: "单文件 · 块级注释 · 1~2 个漏洞", value: "syntax" },
          { label: "理解逻辑架构", description: "2 文件 · 函数注释 · 2 个漏洞", value: "architecture" },
          { label: "专业级别", description: "3~4 文件 · 笼统注释 · 3~4 个漏洞", value: "pro" },
        ],
        { title: "难度", placeHolder: "选择当前水平（建议新手从第一项开始）" }
      );
      if (!levelPick) {
        return;
      }
      const userRequirement = await vscode.window.showInputBox({
        title: "自定义需求（可选，直接回车跳过）",
        placeHolder: "例：开放世界游戏，多出角色控制与 3D 物体交互逻辑",
        ignoreFocusOut: true,
      });
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: "DebugSeek 出题中…" },
        async () => {
          await s.newProblem({
            language,
            domain,
            level: levelPick.value as "vibe" | "syntax" | "architecture" | "pro",
            userRequirement: userRequirement?.trim() || undefined,
          });
        }
      );
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("debugseek.markBug", async () => {
      const s = manager.ensure();
      const st = manager.getStore();
      if (s && st) {
        await markBugCommand(s, st);
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("debugseek.hint", async () => {
      const s = manager.ensure();
      if (s) {
        await s.hint();
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("debugseek.finish", async () => {
      const s = manager.ensure();
      if (!s) {
        return;
      }
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: "DebugSeek 生成总结中…" },
        async () => {
          await s.finish();
        }
      );
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("debugseek.showHistory", async () => {
      const s = manager.ensure();
      const st = manager.getStore();
      if (s && st) {
        await showHistoryCommand(st);
      }
    })
  );
}

export function deactivate(): void {
  // no-op
}
