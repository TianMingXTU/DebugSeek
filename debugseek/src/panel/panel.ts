import * as vscode from "vscode";
import { ProviderRegistry } from "../model/registry";
import { SessionManager } from "../sessionManager";
import { QueueManager, QueueItem, QueueState } from "../queue";

export class PanelProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "debugseek.panel";
  private view?: vscode.WebviewView;
  private queue?: QueueManager;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly registry: ProviderRegistry,
    private readonly manager: SessionManager,
  ) {
    this.manager.onChange(() => void this.pushState());
  }

  setQueue(q: QueueManager): void {
    this.queue = q;
    q.onChange((s) => void this.pushQueueState(s));
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = { enableScripts: true, localResourceRoots: [this.extensionUri] };
    webviewView.webview.html = this.getHtml(webviewView.webview);
    webviewView.webview.onDidReceiveMessage(async (msg) => {
      try {
        switch (msg?.type) {
          case "ready": await this.pushState(); break;
          case "generate": await this.handleGenerate(msg); break;
          case "cancelQueue": this.queue?.cancelAll(); break;
          case "retryQueue": this.queue?.retry(String(msg.itemId)); break;
          case "removeQueue": this.queue?.remove(String(msg.itemId)); break;
          case "hint": { const s = this.manager.ensure(); if (s) await s.hint(); break; }
          case "finish": { const s = this.manager.ensure(); if (s) await s.finish(); break; }
          case "switchProvider": await vscode.commands.executeCommand("debugseek.switchProvider"); await this.pushState(); break;
          case "setApiKey": await vscode.commands.executeCommand("debugseek.setApiKey"); await this.pushState(); break;
          case "customSetBaseUrl": await vscode.commands.executeCommand("debugseek.customSetBaseUrl"); await this.pushState(); break;
          case "customSetModel": await vscode.commands.executeCommand("debugseek.customSetModel"); await this.pushState(); break;
          case "showHistory": await this.pushHistory(); break;
          case "viewProblem": await this.pushHistoryDetail(String(msg.problemId ?? "")); break;
          case "redoProblem": await this.handleRedo(msg); break;
          case "deleteProblem": await this.handleDelete(msg); break;
          case "backHome": {
            const common = await this.buildCommon();
            this.post({ view: "home", busy: false, feed: [], needWorkspace: false, problem: null, ...common });
            break;
          }
        }
      } catch (err) {
        vscode.window.showErrorMessage(`DebugSeek: ${(err as Error).message}`);
        await this.pushState();
      }
    });
    if (this.queue) this.pushQueueState(this.queue.state);
    this.pushState();
  }

  // ---- handlers ----

  private async handleGenerate(msg: any): Promise<void> {
    const session = this.manager.ensure();
    if (!session || !this.queue) return;
    const language = String(msg.language || "C#");
    const domain = String(msg.domain || "通用");
    const rawLevel = String(msg.level || "vibe");
    const level = (rawLevel === "vibe" || rawLevel === "syntax" || rawLevel === "architecture" || rawLevel === "pro") ? rawLevel : "vibe";
    const userReq = msg.userRequirement ? String(msg.userRequirement) : undefined;
    const batch = Number(msg.batch) || 1;
    const count = Math.max(1, Math.min(5, batch));

    if (count === 1) {
      await session.newProblem({ language, domain, level, userRequirement: userReq });
    } else {
      this.queue.enqueue({ language, domain, level, userRequirement: userReq }, count);
    }
  }

  private async handleRedo(msg: any): Promise<void> {
    const store = this.manager.getStore(); if (!store) return;
    const meta = await store.loadMeta(String(msg.problemId)); if (!meta) return;
    const session = this.manager.ensure(); if (!session) return;
    await session.newProblem({ language: meta.language, domain: meta.domain, level: meta.level, userRequirement: meta.userRequirement });
  }

  private async handleDelete(msg: any): Promise<void> {
    const store = this.manager.getStore(); if (!store) return;
    await store.deleteHistoryEntry(String(msg.problemId));
    await this.pushHistory();
  }

  reveal(): void { this.view?.show?.(true); }
  async refresh(): Promise<void> { await this.pushState(); }

  // ---- state ----

  private async buildCommon() {
    const active = this.registry.getActiveProvider();
    const hasApiKey = await active.hasApiKey();
    const configs = this.registry.getAllConfigs();
    const providerInfo = configs.map((c) => ({ id: c.id, name: c.name, active: c.id === this.registry.activeProviderId }));
    let customUrl = "", customModel = "";
    if (this.registry.activeProviderId === "custom") {
      const cfg = vscode.workspace.getConfiguration("debugseek");
      customUrl = cfg.get<string>("providers.custom.apiBaseUrl", "") ?? "";
      customModel = cfg.get<string>("providers.custom.model", "") ?? "";
    }
    const store = this.manager.getStore();
    const history = store ? await store.loadHistory() : [];
    return { hasApiKey, providerInfo, activeProviderId: this.registry.activeProviderId, customUrl, customModel, history };
  }

  async pushState(): Promise<void> {
    if (!this.view) return;
    const common = await this.buildCommon();
    const session = this.manager.tryInit() ?? this.manager.get();
    if (!session) { this.post({ view: "home", busy: false, feed: [], needWorkspace: true, problem: null, ...common }); return; }
    const st = await session.getViewState();
    this.post({ view: st.problem ? "problem" : "home", busy: st.busy, feed: st.feed, needWorkspace: false, problem: st.problem || null, ...common });
  }

  private async pushHistory(): Promise<void> {
    if (!this.view) return;
    this.post({ view: "history-list", ...(await this.buildCommon()) });
  }

  private async pushHistoryDetail(id: string): Promise<void> {
    if (!this.view) return;
    const store = this.manager.getStore(); if (!store) return;
    const common = await this.buildCommon();
    const [meta, conv, record] = await Promise.all([store.loadMeta(id), store.loadConversation(id), store.loadRecord(id)]);
    this.post({ view: "history-detail", problemId: id, meta, conv, record, ...common });
  }

  private pushQueueState(state: QueueState): void {
    this.view?.webview?.postMessage({ type: "queueState", items: state.items, running: state.running });
  }

  private post(data: Record<string, any>): void {
    this.view?.webview?.postMessage({ type: "state", state: data });
  }

  // ---- HTML ----

  private getHtml(webview: vscode.Webview): string {
    const nonce = String(Date.now());
    const csp = `default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';`;
    return `<!DOCTYPE html>
<html lang="zh"><head><meta charset="UTF-8"/><meta http-equiv="Content-Security-Policy" content="${csp}"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/>
<style>
:root{--bg:#0d1117;--card:#161b22;--inp:#0d1117;--bd:#30363d;--fc:#58a6ff;--fg:#e6edf3;--f2:#8b949e;--f3:#6e7681;--bl:#58a6ff;--gn:#3fb950;--rd:#f85149;--or:#d29922;--pp:#bc8cff;--btn:#238636;--bnh:#2ea043;--b2:#21262d;--b2h:#30363d;--ba:#1f6feb;--r:6px;--rl:8px;--f:-apple-system,BlinkMacSystemFont,'Segoe UI','Noto Sans',Helvetica,Arial,sans-serif}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:var(--f);font-size:13px;color:var(--fg);background:var(--bg);display:flex;flex-direction:column;min-height:100vh;padding:0}
.panel-top{flex:1;padding:12px 12px 0;overflow-y:auto}
.panel-btm{position:sticky;bottom:0;background:var(--card);border-top:1px solid var(--bd);padding:6px 12px;z-index:10}
.card{background:var(--card);border:1px solid var(--bd);border-radius:var(--rl);padding:10px;margin-bottom:8px}
.ct{font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.4px;color:var(--f2);margin-bottom:6px}
.pb{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.badge{display:inline-flex;align-items:center;gap:4px;background:var(--ba);color:#fff;font-size:11px;font-weight:600;padding:2px 8px;border-radius:20px}.badge .dot{width:5px;height:5px;border-radius:50%;background:var(--gn)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:3px;font-family:var(--f);font-size:11px;font-weight:500;border:1px solid transparent;border-radius:var(--r);cursor:pointer;padding:3px 10px;white-space:nowrap;transition:all .15s}.btn:disabled{opacity:.5;cursor:default}
.btn-p{background:var(--btn);color:#fff;width:100%;padding:8px 16px;font-size:12px;font-weight:600}.btn-p:hover:not(:disabled){background:var(--bnh)}
.btn-s{background:var(--b2);color:var(--fg);border-color:var(--bd)}.btn-s:hover:not(:disabled){background:var(--b2h)}
.btn-xs{padding:1px 6px;font-size:10px}.btn-danger{color:var(--rd)}.btn-danger:hover:not(:disabled){background:rgba(248,81,73,.12)}
.fg{margin-bottom:7px}.fg:last-child{margin-bottom:0}
.fl{display:block;font-size:11px;font-weight:600;color:var(--f2);margin-bottom:3px}
select,input,textarea{width:100%;font-family:var(--f);font-size:11px;color:var(--fg);background:var(--inp);border:1px solid var(--bd);border-radius:var(--r);padding:4px 7px;outline:none;transition:border-color .15s}
select:focus,input:focus,textarea:focus{border-color:var(--fc)}
textarea{resize:vertical;min-height:40px}
input[type=number]{-moz-appearance:textfield}input[type=number]::-webkit-inner-spin-button,input[type=number]::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}

/* progress bar */
.pg-bar{height:4px;background:var(--bd);border-radius:2px;overflow:hidden;margin-bottom:4px}
.pg-fill{height:100%;background:var(--bl);border-radius:2px;transition:width .3s}
.q-item{display:flex;align-items:center;gap:6px;padding:3px 0;font-size:10px;animation:fadeIn .2s}.q-item:last-child{border-bottom:none}
.q-icon{width:14px;text-align:center;flex-shrink:0;font-size:11px}.q-icon.done{color:var(--gn)}.q-icon.error{color:var(--rd)}.q-icon.running{color:var(--bl)}
.q-icon.pending{color:var(--f3)}
.q-info{flex:1;min-width:0}.q-title{font-size:10px;color:var(--fg)}.q-status{font-size:9px;color:var(--f3)}
.q-actions{flex-shrink:0;display:flex;gap:2px}

/* problem */
.pt{font-size:13px;font-weight:700;margin-bottom:5px}
.pbar{display:flex;align-items:center;gap:6px;margin-bottom:8px;font-size:11px;color:var(--f2)}
.ptrack{flex:1;height:5px;background:var(--bd);border-radius:3px;overflow:hidden}.pfill{height:100%;background:var(--bl);border-radius:3px;transition:width .3s}
.spec{background:var(--inp);border:1px solid var(--bd);border-radius:var(--r);padding:8px;font-size:11px;line-height:1.6;white-space:pre-wrap;max-height:140px;overflow:auto;color:var(--fg);margin-bottom:8px}
.ar{display:flex;gap:4px;margin-bottom:4px}.ar .btn{flex:1}
.hint-t{font-size:10px;color:var(--f3);margin-bottom:6px}
.feed{margin-top:6px}
.item{border-left:3px solid var(--bd);padding:4px 8px;margin-bottom:5px;border-radius:0 var(--r) var(--r) 0;font-size:11px;line-height:1.5;white-space:pre-wrap;background:var(--inp)}
.item.submission{border-left-color:var(--bl)}.item.hit{border-left-color:var(--gn)}.item.partial{border-left-color:var(--or)}.item.miss{border-left-color:var(--rd)}.item.hint{border-left-color:var(--pp)}.item.notice{opacity:.8;font-style:italic}

/* history */
.hi{display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--bd);border-radius:var(--r);margin-bottom:4px;cursor:pointer;transition:border-color .12s;background:var(--card);font-family:var(--f);color:var(--fg);text-align:left;width:100%}
.hi:hover{border-color:var(--fc)}.ht{font-size:12px;font-weight:600;flex:1;text-align:left}.hm{font-size:10px;color:var(--f2)}.hs{font-size:11px;font-weight:600;flex-shrink:0}.hs.done{color:var(--gn)}.hs.ongoing{color:var(--or)}.ha{flex-shrink:0;display:flex;gap:2px}
.hf{display:flex;gap:4px;margin-bottom:6px;flex-wrap:wrap}.hf select{width:auto;min-width:60px}
.stats{display:flex;gap:8px;margin-bottom:8px;flex-wrap:wrap}
.st{flex:1;min-width:56px;background:var(--card);border:1px solid var(--bd);border-radius:var(--r);padding:5px 6px;text-align:center}
.sv{font-size:16px;font-weight:700;color:var(--fg)}.sl{font-size:10px;color:var(--f2);margin-top:1px}
.record-box{white-space:pre-wrap;font-size:11px;line-height:1.6;color:var(--fg)}

/* utils */
.hidden{display:none!important}.muted{color:var(--f3)}.mt{margin-top:5px}.sep{border:none;border-top:1px solid var(--bd);margin:8px 0}
.cr{display:flex;align-items:center;gap:5px;padding:4px 0;border-bottom:1px solid var(--bd)}.cr:last-child{border-bottom:none}
.cl{font-size:10px;font-weight:600;color:var(--f3);width:28px;flex-shrink:0}
.cv{flex:1;font-size:11px;color:var(--fg);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cv.empty{color:var(--f3);font-style:italic}
.busy-dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--bl);animation:pulse 1s infinite;margin-right:4px}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.4}}
@keyframes fadeIn{from{opacity:0;transform:translateY(-3px)}to{opacity:1;transform:translateY(0)}}
@keyframes spin{to{transform:rotate(360deg)}}
.spin{display:inline-block;width:11px;height:11px;border:2px solid var(--bd);border-top-color:var(--bl);border-radius:50%;animation:spin .6s linear infinite}
</style></head>
<body>

<div class="panel-top">
<!-- HOME VIEW -->
<div id="vHome">
  <div class="card">
    <div class="ct">大模型服务商</div>
    <div class="pb"><span class="badge"><span class="dot"></span><span id="providerName">DeepSeek</span></span><button class="btn btn-s btn-xs" id="switchProviderBtn">切换</button><button class="btn btn-s btn-xs" id="setKeyBtn">API Key</button></div>
    <div id="apikeyWarn" class="hidden mt muted" style="font-size:11px">⚠ 未设置 API Key</div>
    <div id="customConfig" class="hidden" style="margin-top:6px"><hr class="sep"/><div class="cr"><span class="cl">URL</span><span class="cv empty" id="cu">未设置</span><button class="btn btn-s btn-xs" data-cmd="customSetBaseUrl">设置</button></div><div class="cr"><span class="cl">模型</span><span class="cv empty" id="cm">未设置</span><button class="btn btn-s btn-xs" data-cmd="customSetModel">设置</button></div></div>
  </div>

  <div class="card">
    <div class="ct">出题</div>
    <div class="fg"><label class="fl" for="language">编程语言</label><select id="language"><option>C#</option><option>Python</option><option>JavaScript</option><option>TypeScript</option><option>Go</option><option>Java</option><option>C++</option><option>Rust</option><option>Swift</option></select></div>
    <div class="fg"><label class="fl" for="domain">应用领域</label><select id="domain"><option>Unity 游戏逻辑</option><option>客户端</option><option>后端服务</option><option>算法</option><option>数据处理</option></select></div>
    <div class="fg"><label class="fl" for="level">难度</label><select id="level"><option value="vibe">Vibe — 1 文件 · 1 漏洞</option><option value="syntax">语法 — 1 文件 · 1~2 漏洞</option><option value="architecture">架构 — 2 文件 · 2 漏洞</option><option value="pro">专业 — 3~4 文件 · 3~4 漏洞</option></select></div>
    <div class="fg"><label class="fl" for="requirement">自定义需求（可选）</label><textarea id="requirement" rows="2" placeholder="例：开放世界游戏，多出角色控制与 3D 物体交互逻辑"></textarea></div>
    <div class="fg" style="display:flex;align-items:center;gap:8px"><label class="fl" for="batch" style="margin:0;flex-shrink:0">题目数量</label><input type="number" id="batch" value="1" min="1" max="5" style="width:60px;text-align:center"/><span style="font-size:11px;color:var(--f3)">道（最大 5）</span></div>
  </div>

  <button class="btn btn-p" id="genBtn">✨ 出题</button>
  <button class="btn btn-s" id="historyBtn" style="width:100%;margin-top:6px">📋 做题记录</button>
  <div id="workspaceWarn" class="hidden" style="margin-top:6px;padding:6px 8px;background:var(--card);border:1px solid var(--or);border-radius:var(--r);font-size:11px;color:var(--or)">⚠ 请先打开一个文件夹</div>
</div>

<!-- PROBLEM VIEW -->
<div id="vProblem" class="hidden">
  <div id="pBusy" class="hidden" style="margin-bottom:4px;font-size:11px;color:var(--bl)"><span class="busy-dot"></span>模型处理中…</div>
  <div class="card">
    <div class="pt" id="pTitle"></div>
    <div class="pbar"><span id="pPr">0/0</span><div class="ptrack"><div class="pfill" id="pFill" style="width:0%"></div></div><span class="muted" id="pHints"></span></div>
    <div class="ct">题面</div><div class="spec" id="pSpec"></div>
    <div class="ar"><button class="btn btn-s" id="pHintBtn">💡 提示</button><button class="btn btn-p" id="pFinishBtn" style="flex:1">结束并总结</button></div>
    <div class="hint-t">选中可疑行 → <kbd>Ctrl+Alt+B</kbd> → 描述问题</div>
    <div class="feed" id="pFeed"></div>
  </div>
  <button class="btn btn-s" id="pBackBtn" style="width:100%;margin-bottom:12px">← 返回首页</button>
</div>

<!-- HISTORY LIST -->
<div id="vHistoryList" class="hidden">
  <div class="card">
    <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px"><button class="btn btn-s btn-xs" id="hlBackBtn">← 返回</button><span style="font-weight:600;font-size:12px">做题记录</span></div>
    <div class="stats" id="statsRow"></div>
    <div class="hf"><select id="hfLevel"><option value="">全部难度</option><option value="vibe">Vibe</option><option value="syntax">语法</option><option value="architecture">架构</option><option value="pro">专业</option></select><select id="hfLang"><option value="">全部语言</option></select><select id="hfStatus"><option value="all">全部</option><option value="done">已完成</option><option value="ongoing">进行中</option></select></div>
    <div id="hlEntries"></div><div id="hlEmpty" class="muted" style="text-align:center;padding:16px;font-size:11px">暂无做题记录</div>
  </div>
</div>

<!-- HISTORY DETAIL -->
<div id="vHistoryDetail" class="hidden">
  <div class="card"><button class="btn btn-s btn-xs" id="hdBackBtn">← 返回列表</button><div id="hdContent" style="margin-top:6px"></div></div>
</div>
</div>

<!-- BOTTOM PROGRESS BAR (sticky) -->
<div class="panel-btm hidden" id="progressFooter">
  <div id="pgLabel" style="font-size:10px;color:var(--f2);margin-bottom:2px"></div>
  <div class="pg-bar"><div class="pg-fill" id="pgFill" style="width:0%"></div></div>
  <div id="pgList"></div>
</div>

<script nonce="${nonce}">
const vscode=acquireVsCodeApi();
const $=id=>document.getElementById(id);
function send(type,extra){vscode.postMessage(Object.assign({type},extra||{}))}

// ---- buttons ----
$("switchProviderBtn").addEventListener("click",()=>send("switchProvider"));
$("setKeyBtn").addEventListener("click",()=>send("setApiKey"));
document.querySelectorAll("[data-cmd]").forEach(b=>b.addEventListener("click",()=>send(b.getAttribute("data-cmd"))));
$("genBtn").addEventListener("click",()=>{
  const vals={language:$("language").value,domain:$("domain").value,level:$("level").value,userRequirement:$("requirement").value,batch:$("batch").value};
  saveForm(vals);send("generate",vals);
});
$("historyBtn").addEventListener("click",()=>send("showHistory"));
$("pHintBtn").addEventListener("click",()=>send("hint"));
$("pFinishBtn").addEventListener("click",()=>send("finish"));
$("pBackBtn").addEventListener("click",()=>send("backHome"));
$("hlBackBtn").addEventListener("click",()=>send("backHome"));
$("hdBackBtn").addEventListener("click",()=>send("showHistory"));
$("hfLevel").addEventListener("change",()=>applyFilter());
$("hfLang").addEventListener("change",()=>applyFilter());
$("hfStatus").addEventListener("change",()=>applyFilter());

// ---- form save/restore ----
function saveForm(v){vscode.setState(Object.assign(vscode.getState()||{},{form:v}))}
(function restore(){const s=vscode.getState();if(s&&s.form){const f=s.form;if(f.language)$("language").value=f.language;if(f.domain)$("domain").value=f.domain;if(f.level)$("level").value=f.level;if(f.userRequirement)$("requirement").value=f.userRequirement;if(f.batch)$("batch").value=f.batch}})()

let historyData=[];
const verdictLabel={hit:"✔ 命中",partial:"◐ 方向对",miss:"✘ 未命中"};

function showView(id){["vHome","vProblem","vHistoryList","vHistoryDetail"].forEach(v=>$(v).classList.toggle("hidden",v!==id))}

function renderFeed(el,feed){el.innerHTML="";for(const it of feed||[]){const d=document.createElement("div");if(it.kind==="submission"){d.className="item submission";d.innerHTML="<strong>你提交</strong> "+(it.file||"")+(it.lineRange?" L"+it.lineRange[0]+"-"+it.lineRange[1]:"")+"<br>"+(it.text||"")}else if(it.kind==="verdict"){d.className="item "+it.verdict;let h="<strong>"+(verdictLabel[it.verdict]||it.verdict)+" ("+it.foundCount+"/"+it.totalCount+")</strong><br>"+(it.text||"");if(it.fixSuggestion)h+="<br><span style='color:var(--gn)'>修复: "+it.fixSuggestion+"</span>";d.innerHTML=h}else if(it.kind==="hint"){d.className="item hint";d.innerHTML="<strong>💡 提示</strong><br>"+(it.text||"")}else if(it.kind==="summary"){d.className="item";d.innerHTML=(it.text||"").replace(/\\n/g,"<br>")}else{d.className="item notice";d.innerHTML=it.text||""}el.appendChild(d)}el.scrollTop=el.scrollHeight}

function renderStats(h){
  const r=$("statsRow");r.innerHTML="";if(!h.length)return;
  const total=h.length,done=h.filter(e=>e.finishedAt).length,found=h.reduce((s,e)=>s+e.foundCount,0),bugs=h.reduce((s,e)=>s+e.totalCount,0),rate=bugs?Math.round(found/bugs*100):0;
  [{val:total,label:"共做题"},{val:done,label:"已完成"},{val:total-done,label:"进行中"},{val:rate+"%",label:"命中率"}].forEach(c=>{const d=document.createElement("div");d.className="st";d.innerHTML='<div class="sv">'+c.val+'</div><div class="sl">'+c.label+'</div>';r.appendChild(d)});
  const ls=[...new Set(h.map(e=>e.language))];const hf=$("hfLang");hf.innerHTML='<option value="">全部语言</option>';ls.forEach(l=>{const o=document.createElement("option");o.value=l;o.textContent=l;hf.appendChild(o)})
}

function applyFilter(){
  const lev=$("hfLevel").value,lang=$("hfLang").value,status=$("hfStatus").value;
  renderHistory(historyData.filter(e=>{
    if(lev&&e.level!==lev)return false;if(lang&&e.language!==lang)return false;
    if(status==="done"&&!e.finishedAt)return false;if(status==="ongoing"&&e.finishedAt)return false;return true
  }))
}

function renderHistory(entries){
  const c=$("hlEntries");c.innerHTML="";const e=$("hlEmpty");
  if(!entries||!entries.length){e.classList.remove("hidden");return}e.classList.add("hidden");
  entries.forEach(x=>{const b=document.createElement("button");b.className="hi";const sc=x.finishedAt?"done":"ongoing";
    b.innerHTML='<div style="flex:1;text-align:left"><div class="ht">'+x.title+'</div><div class="hm">'+x.language+' · '+x.domain+' · '+x.level+' · '+new Date(x.createdAt).toLocaleString()+'</div></div><div class="hs '+sc+'">'+x.foundCount+'/'+x.totalCount+'<br>'+(x.finishedAt?"已完成":"进行中")+'</div><div class="ha" onclick="event.stopPropagation()"><button class="btn btn-s btn-xs" data-ha="redo" data-hid="'+x.id+'" title="再做">🔄</button><button class="btn btn-s btn-xs btn-danger" data-ha="del" data-hid="'+x.id+'" title="删除">🗑</button></div>';
    b.addEventListener("click",()=>send("viewProblem",{problemId:x.id}));c.appendChild(b)});
  document.querySelectorAll("[data-ha='redo']").forEach(b=>b.addEventListener("click",ev=>{ev.stopPropagation();send("redoProblem",{problemId:b.dataset.hid})}));
  document.querySelectorAll("[data-ha='del']").forEach(b=>b.addEventListener("click",ev=>{ev.stopPropagation();if(confirm("确认删除？"))send("deleteProblem",{problemId:b.dataset.hid})}))
}

function renderHistoryDetail(meta,conv,record){
  const el=$("hdContent");if(!meta){el.innerHTML='<div class="muted">无法加载。</div>';return}
  let h='<div class="pt">'+meta.title+'</div><div class="hm">'+meta.language+' · '+meta.domain+' · '+meta.level+'</div>';
  h+='<div class="ct" style="margin-top:6px">题面</div><div class="spec">'+meta.spec+'</div>';
  if(conv&&conv.feed&&conv.feed.length){h+='<div class="feed-label" style="font-size:10px;font-weight:600;color:var(--f2);margin:6px 0 4px">做题记录</div><div class="feed" id="hdFeed"></div>'}
  if(record){h+='<hr class="sep"/><div class="ct">复盘</div><div class="record-box">'+record.replace(/\\n/g,"<br>")+'</div>'}
  el.innerHTML=h;if(conv&&conv.feed&&conv.feed.length)renderFeed(document.getElementById("hdFeed"),conv.feed)
}

function renderQueue(items,running){
  const f=$("progressFooter"),l=$("pgLabel"),bar=$("pgFill"),list=$("pgList");
  const pending=items.filter(q=>q.status==="pending").length;
  const done=items.filter(q=>q.status==="done").length;
  const errs=items.filter(q=>q.status==="error").length;
  const total=items.length;
  if(!total){f.classList.add("hidden");return}
  f.classList.remove("hidden");
  if(!running&&pending===0)l.textContent="已完成 "+done+" 道"+(errs?"，"+errs+" 道失败":"");
  else if(running)l.textContent="生成中… 已完成 "+done+"/"+total;
  else l.textContent="";
  bar.style.width=(total?Math.round(done/total*100):0)+"%";
  if(done===total)bar.classList.add("done");else bar.classList.remove("done");
  // show only running + recent done/failed items (max 5)
  const show=items.filter(q=>q.status!=="pending").slice(-5);
  list.innerHTML="";
  for(const q of show){
    const d=document.createElement("div");d.className="q-item";
    const icon={pending:"◌",running:'<span class="spin"></span>',done:"✅",error:"❌"}[q.status]||"";
    d.innerHTML='<span class="q-icon '+q.status+'">'+icon+'</span><div class="q-info"><span class="q-title">'+(q.title||q.params.language+" · "+q.params.domain+" · "+q.params.level)+'</span> <span class="q-status">'+q.phaseLabel+'</span></div><div class="q-actions">'+(q.status==="error"?'<button class="btn btn-s btn-xs" data-qa="retry" data-qid="'+q.id+'">重试</button>':'')+(q.status==="done"||q.status==="error"?'<button class="btn btn-s btn-xs btn-danger" data-qa="rm" data-qid="'+q.id+'">×</button>':'')+'</div>';
    list.appendChild(d)
  }
  document.querySelectorAll("[data-qa='retry']").forEach(b=>b.addEventListener("click",()=>send("retryQueue",{itemId:b.dataset.qid})));
  document.querySelectorAll("[data-qa='rm']").forEach(b=>b.addEventListener("click",()=>send("removeQueue",{itemId:b.dataset.qid})))
}

window.addEventListener("message",e=>{
  const msg=e.data;
  if(msg.type==="queueState"){renderQueue(msg.items,msg.running);return}
  if(msg.type!=="state")return;
  const s=msg.state;
  const ai=s.providerInfo?s.providerInfo.find(p=>p.active):null;
  $("providerName").textContent=ai?ai.name:"";
  $("apikeyWarn").classList.toggle("hidden",s.hasApiKey);
  $("workspaceWarn").classList.toggle("hidden",!s.needWorkspace);
  const isC=s.activeProviderId==="custom";$("customConfig").classList.toggle("hidden",!isC);
  if(isC){$("cu").textContent=s.customUrl||"未设置";$("cu").className="cv"+(s.customUrl?"":" empty");$("cm").textContent=s.customModel||"未设置";$("cm").className="cv"+(s.customModel?"":" empty")}
  $("historyBtn").classList.toggle("hidden",!(s.history&&s.history.length));
  historyData=s.history||[];
  $("pBusy").classList.toggle("hidden",!s.busy);
  if(s.busy){$("pFinishBtn").disabled=true;$("pHintBtn").disabled=true}else{$("pFinishBtn").disabled=false;$("pHintBtn").disabled=false}
  if(s.view==="home")showView("vHome");
  else if(s.view==="problem"){showView("vProblem");if(s.problem){$("pTitle").textContent=s.problem.title;$("pSpec").textContent=s.problem.spec;const t=s.problem.totalCount||1;$("pPr").textContent="命中 "+s.problem.foundCount+"/"+t;$("pFill").style.width=Math.round(s.problem.foundCount/t*100)+"%";$("pHints").textContent="提示 "+s.problem.hintsRevealed+"/"+s.problem.hintsAvailable;renderFeed($("pFeed"),s.feed)}}
  else if(s.view==="history-list"){showView("vHistoryList");renderStats(historyData);applyFilter()}
  else if(s.view==="history-detail"){showView("vHistoryDetail");renderHistoryDetail(s.meta,s.conv,s.record)}
});
send("ready");
</script>
</body></html>`;
  }
}
