import * as vscode from "vscode";
import * as dns from "dns";
import * as https from "https";
import { LookupOptions } from "dns";
import { URL } from "url";
import { ChatMessage } from "../types";

const SECRET_KEY = "debugseek.deepseek.apiKey";

/** Shared agent: keep-alive + IPv4-only DNS (ignore HTTP_PROXY — domestic DeepSeek is direct). */
const directAgent = new https.Agent({
  keepAlive: true,
  lookup: (
    hostname: string,
    options: LookupOptions,
    callback: (err: NodeJS.ErrnoException | null, address: string, family: number) => void
  ) => {
    dns.lookup(hostname, { ...options, family: 4 }, callback as any);
  },
});

export class MissingApiKeyError extends Error {
  constructor() {
    super("尚未设置 DeepSeek API Key。");
    this.name = "MissingApiKeyError";
  }
}

export interface ChatOptions {
  json?: boolean;
  temperature?: number;
}

function errorDetail(err: unknown): string {
  const parts: string[] = [];
  if (err instanceof Error) {
    parts.push(err.message);
    if ("code" in err && (err as NodeJS.ErrnoException).code) {
      parts.push(`code=${(err as NodeJS.ErrnoException).code}`);
    }
    const cause = (err as Error & { cause?: unknown }).cause;
    if (cause instanceof Error) {
      parts.push(`cause=${cause.message}`);
    }
  } else {
    parts.push(String(err));
  }
  return parts.join(" | ");
}

function wrapNetworkError(err: unknown): Error {
  const detail = errorDetail(err);
  const proxyHint = process.env.HTTP_PROXY || process.env.HTTPS_PROXY;
  return new Error(
    [
      "无法连接 DeepSeek API。",
      "DebugSeek 已改为【直连】api.deepseek.com（不走 HTTP_PROXY），国内一般无需 VPN。",
      proxyHint
        ? `检测到环境变量代理 ${proxyHint} — 若 Clash 未开启，浏览器/fetch 会失败，但本插件应直连；若仍失败请看下方详情。`
        : "",
      "请检查：① API Key 是否有效；② 设置 debugseek.apiBaseUrl 是否为 https://api.deepseek.com；③ 本机能否 curl 通 api.deepseek.com。",
      `详情：${detail}`,
    ]
      .filter(Boolean)
      .join("\n")
  );
}

export class DeepSeekClient {
  constructor(private readonly context: vscode.ExtensionContext) {}

  async getApiKey(): Promise<string | undefined> {
    return this.context.secrets.get(SECRET_KEY);
  }

  async setApiKey(key: string): Promise<void> {
    await this.context.secrets.store(SECRET_KEY, key.trim());
  }

  async hasApiKey(): Promise<boolean> {
    return !!(await this.getApiKey());
  }

  async ensureApiKey(): Promise<string> {
    let key = await this.getApiKey();
    if (key) {
      return key;
    }
    const entered = await vscode.window.showInputBox({
      title: "设置 DeepSeek API Key",
      prompt: "在 https://platform.deepseek.com 创建，密钥仅存于 VSCode SecretStorage。",
      password: true,
      ignoreFocusOut: true,
    });
    if (!entered) {
      throw new MissingApiKeyError();
    }
    key = entered.trim();
    await this.setApiKey(key);
    return key;
  }

  private get baseUrl(): string {
    return vscode.workspace
      .getConfiguration("debugseek")
      .get<string>("apiBaseUrl", "https://api.deepseek.com")
      .replace(/\/+$/, "");
  }

  private get model(): string {
    return vscode.workspace
      .getConfiguration("debugseek")
      .get<string>("model", "deepseek-chat");
  }

  private apiUrl(): string {
    const base = this.baseUrl;
    if (base.endsWith("/v1")) {
      return `${base}/chat/completions`;
    }
    return `${base}/chat/completions`;
  }

  async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<string> {
    const apiKey = await this.ensureApiKey();
    const body: Record<string, unknown> = {
      model: this.model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      temperature: options.temperature ?? 0.7,
      stream: false,
    };
    if (options.json) {
      body.response_format = { type: "json_object" };
    }

    const payload = JSON.stringify(body);
    const raw = await this.postDirect(this.apiUrl(), payload, apiKey);

    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error(`无法解析 DeepSeek 响应: ${raw.slice(0, 500)}`);
    }
    const content: string | undefined = parsed?.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      throw new Error(`DeepSeek 响应缺少 content 字段: ${raw.slice(0, 500)}`);
    }
    return content;
  }

  /**
   * Node https direct connection — deliberately does NOT read HTTP_PROXY/HTTPS_PROXY,
   * so Clash can be off while still reaching api.deepseek.com in China.
   */
  private postDirect(url: string, payload: string, apiKey: string): Promise<string> {
    const parsed = new URL(url);
    return new Promise((resolve, reject) => {
      const req = https.request(
        {
          method: "POST",
          hostname: parsed.hostname,
          port: parsed.port || 443,
          path: parsed.pathname + parsed.search,
          agent: directAgent,
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(payload),
            Authorization: `Bearer ${apiKey}`,
            Connection: "keep-alive",
          },
          timeout: 120_000,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            if (res.statusCode && res.statusCode >= 400) {
              reject(new Error(`DeepSeek API ${res.statusCode}: ${text}`));
            } else {
              resolve(text);
            }
          });
        }
      );
      req.on("timeout", () => {
        req.destroy(new Error("请求超时（120s）"));
      });
      req.on("error", (err) => reject(wrapNetworkError(err)));
      req.write(payload);
      req.end();
    });
  }
}
