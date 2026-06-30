import * as vscode from "vscode";
import { DeepSeekClient } from "../deepseek/client";
import { SessionManager } from "../sessionManager";

export class PanelProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "debugseek.panel";
  private view?: vscode.WebviewView;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly client: DeepSeekClient,
    private readonly manager: SessionManager
  ) {
    this.manager.onChange(() => void this.pushState());
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.extensionUri],
    };
    webviewView.webview.html = this.getHtml(webviewView.webview);

    webviewView.webview.onDidReceiveMessage(async (msg) => {
      try {
        switch (msg?.type) {
          case "ready":
            await this.pushState();
            break;
          case "generate": {
            const session = this.manager.ensure();
            if (!session) {
              break;
            }
            await session.newProblem({
              language: String(msg.language || "C#"),
              domain: String(msg.domain || "通用"),
              level:
                msg.level === "vibe" ||
                msg.level === "syntax" ||
                msg.level === "architecture" ||
                msg.level === "pro"
                  ? msg.level
                  : "vibe",
              userRequirement: msg.userRequirement
                ? String(msg.userRequirement)
                : undefined,
            });
            break;
          }
          case "hint": {
            const session = this.manager.ensure();
            if (session) {
              await session.hint();
            }
            break;
          }
          case "finish": {
            const session = this.manager.ensure();
            if (session) {
              await session.finish();
            }
            break;
          }
          case "setApiKey":
            await vscode.commands.executeCommand("debugseek.setApiKey");
            await this.pushState();
            break;
          case "showHistory":
            await vscode.commands.executeCommand("debugseek.showHistory");
            break;
        }
      } catch (err) {
        vscode.window.showErrorMessage(`DebugSeek: ${(err as Error).message}`);
        await this.pushState();
      }
    });

    this.pushState();
  }

  reveal(): void {
    this.view?.show?.(true);
  }

  async refresh(): Promise<void> {
    await this.pushState();
  }

  private async pushState(): Promise<void> {
    if (!this.view) {
      return;
    }
    const session = this.manager.tryInit() ?? this.manager.get();
    if (!session) {
      const hasApiKey = await this.client.hasApiKey();
      this.view.webview.postMessage({
        type: "state",
        state: { hasApiKey, busy: false, feed: [], needWorkspace: true },
      });
      return;
    }
    const state = await session.getViewState();
    this.view.webview.postMessage({ type: "state", state });
  }

  private getHtml(webview: vscode.Webview): string {
    const nonce = String(Date.now());
    const csp = `default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';`;
    return /* html */ `<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 8px; font-size: 12px; }
  h3 { margin: 8px 0 4px; }
  label { display: block; margin-top: 6px; font-weight: 600; }
  select, input, textarea, button { width: 100%; box-sizing: border-box; margin-top: 2px;
    background: var(--vscode-input-background); color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, transparent); padding: 4px; border-radius: 3px; font-size: 12px; }
  button { background: var(--vscode-button-background); color: var(--vscode-button-foreground);
    border: none; cursor: pointer; padding: 6px; margin-top: 6px; font-weight: 600; }
  button.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
  button:hover { background: var(--vscode-button-hoverBackground); }
  .row { display: flex; gap: 6px; }
  .row > * { flex: 1; }
  .spec { white-space: pre-wrap; background: var(--vscode-textCodeBlock-background); padding: 8px; border-radius: 4px; max-height: 180px; overflow: auto; }
  .progress { font-weight: 700; margin: 6px 0; }
  .feed { margin-top: 8px; }
  .item { border-left: 3px solid var(--vscode-panel-border); padding: 4px 8px; margin: 6px 0; white-space: pre-wrap; }
  .submission { border-left-color: var(--vscode-charts-blue); }
  .hit { border-left-color: var(--vscode-charts-green); }
  .partial { border-left-color: var(--vscode-charts-yellow); }
  .miss { border-left-color: var(--vscode-charts-red); }
  .hint { border-left-color: var(--vscode-charts-purple); }
  .notice { opacity: 0.8; font-style: italic; }
  .badge { font-size: 11px; font-weight: 700; }
  .muted { opacity: 0.7; }
  .hidden { display: none; }
</style>
</head>
<body>
  <div id="setup" class="hidden">
    <h3>DebugSeek 训练面板</h3>
    <div id="workspaceWarn" class="hidden">
      <p class="muted">请先 <strong>打开一个文件夹</strong>（文件 → 打开文件夹），题目会生成在该文件夹下。</p>
    </div>
    <div id="apikeyWarn" class="hidden">
      <p class="muted">尚未设置 DeepSeek API Key。</p>
      <button id="setKeyBtn">设置 API Key</button>
    </div>
    <label>编程语言</label>
    <select id="language">
      <option value="C#">C#</option>
      <option value="Python">Python</option>
      <option value="JavaScript">JavaScript</option>
      <option value="TypeScript">TypeScript</option>
      <option value="Go">Go</option>
      <option value="Java">Java</option>
      <option value="C++">C++</option>
    </select>
    <label>应用领域 / 场景</label>
    <select id="domain">
      <option value="Unity 游戏逻辑">Unity 游戏逻辑</option>
      <option value="客户端">客户端</option>
      <option value="后端服务">后端服务</option>
      <option value="算法">算法</option>
      <option value="数据处理">数据处理</option>
    </select>
    <label>当前水平</label>
    <select id="level">
      <option value="vibe" selected>Vibe Coding 小白 — 十几行 · 逐行注释 · 1 个漏洞</option>
      <option value="syntax">理解代码语法 — 单文件 · 块级注释 · 1~2 个漏洞</option>
      <option value="architecture">理解逻辑架构 — 2 文件 · 函数注释 · 2 个漏洞</option>
      <option value="pro">专业级别 — 3~4 文件耦合 · 笼统注释 · 3~4 个漏洞</option>
    </select>
    <label>自定义需求（可选）</label>
    <textarea id="requirement" rows="3" placeholder="例：开放世界游戏，多出角色控制与 3D 物体交互逻辑"></textarea>
    <button id="genBtn">出新题 (Ctrl+Shift+D)</button>
    <button id="historyBtn" class="secondary">查看做题历史</button>
  </div>

  <div id="problem" class="hidden">
    <h3 id="title"></h3>
    <div class="progress" id="progress"></div>
    <h3>题面 spec</h3>
    <div class="spec" id="spec"></div>
    <div class="row">
      <button id="hintBtn" class="secondary">给点提示 (Ctrl+Shift+H)</button>
      <button id="finishBtn">结束本题并总结</button>
    </div>
    <button id="newBtn" class="secondary">放弃并出新题</button>
    <p class="muted">在编辑器里选中可疑代码 → 按 <strong>Ctrl+Alt+B</strong> → 描述问题 → 回车提交。</p>
    <div class="feed" id="feed"></div>
  </div>

  <div id="busy" class="hidden"><p class="muted">DeepSeek 处理中…</p></div>

<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const $ = (id) => document.getElementById(id);

  function send(type, extra) { vscode.postMessage(Object.assign({ type }, extra || {})); }

  $("setKeyBtn").addEventListener("click", () => send("setApiKey"));
  $("genBtn").addEventListener("click", () => send("generate", {
    language: $("language").value,
    domain: $("domain").value,
    level: $("level").value,
    userRequirement: $("requirement").value,
  }));
  $("newBtn").addEventListener("click", () => $("setup").scrollIntoView());
  $("historyBtn").addEventListener("click", () => send("showHistory"));
  $("hintBtn").addEventListener("click", () => send("hint"));
  $("finishBtn").addEventListener("click", () => send("finish"));

  const verdictLabel = { hit: "命中 \u2714", partial: "方向对，未到点", miss: "未命中" };

  function renderFeed(feed) {
    const el = $("feed");
    el.innerHTML = "";
    for (const it of feed) {
      const div = document.createElement("div");
      if (it.kind === "submission") {
        div.className = "item submission";
        div.textContent = "你提交：" + (it.file || "") + " L" + (it.lineRange ? it.lineRange[0] + "-" + it.lineRange[1] : "?") + "\\n" + (it.text || "");
      } else if (it.kind === "verdict") {
        div.className = "item " + it.verdict;
        let t = "[" + (verdictLabel[it.verdict] || it.verdict) + "] (" + it.foundCount + "/" + it.totalCount + ")\\n" + (it.text || "");
        if (it.fixSuggestion) t += "\\n修复建议：" + it.fixSuggestion;
        div.textContent = t;
      } else if (it.kind === "hint") {
        div.className = "item hint";
        div.textContent = "提示：" + (it.text || "");
      } else if (it.kind === "summary") {
        div.className = "item";
        div.textContent = it.text || "";
      } else {
        div.className = "item notice";
        div.textContent = it.text || "";
      }
      el.appendChild(div);
    }
    el.scrollTop = el.scrollHeight;
  }

  window.addEventListener("message", (e) => {
    const msg = e.data;
    if (msg.type !== "state") return;
    const s = msg.state;
    $("busy").classList.toggle("hidden", !s.busy);
    $("apikeyWarn").classList.toggle("hidden", s.hasApiKey);
    $("workspaceWarn").classList.toggle("hidden", !s.needWorkspace);

    if (s.problem) {
      $("setup").classList.add("hidden");
      $("problem").classList.remove("hidden");
      $("title").textContent = s.problem.title;
      $("spec").textContent = s.problem.spec;
      $("progress").textContent =
        "已找到 " + s.problem.foundCount + " / " + s.problem.totalCount +
        " 个漏洞 ｜ 附加优化 " + s.problem.bonusTotal + " 个 ｜ 已用提示 " +
        s.problem.hintsRevealed + "/" + s.problem.hintsAvailable;
      renderFeed(s.feed);
    } else {
      $("setup").classList.remove("hidden");
      $("problem").classList.add("hidden");
    }
  });

  send("ready");
</script>
</body>
</html>`;
  }
}
