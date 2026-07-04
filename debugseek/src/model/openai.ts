import * as vscode from "vscode";
import * as dns from "dns";
import * as https from "https";
import { URL } from "url";
import { ChatMessage } from "../types";
import { ChatOptions, ModelProvider } from "./provider";
import { SecretManager } from "./secrets";

// ---------------------------------------------------------------------------
// Shared agent — keep-alive + IPv4-only DNS.
// Deliberately ignores HTTP_PROXY / HTTPS_PROXY so providers in China
// (DeepSeek, Qwen, GLM, etc.) can be reached directly without a VPN.
// ---------------------------------------------------------------------------
const directAgent = new https.Agent({
  keepAlive: true,
  lookup: (hostname: string, options: dns.LookupOptions, callback: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family: number) => void) => {
    dns.lookup(hostname, { ...options, family: 4 }, callback);
  },
});

export class MissingApiKeyError extends Error {
  constructor(providerName: string) {
    super(`尚未设置 ${providerName} API Key。`);
    this.name = "MissingApiKeyError";
  }
}

function errorDetail(err: unknown): string {
  const parts: string[] = [];
  if (err instanceof Error) {
    parts.push(err.message);
    if ("code" in err && err.code) {
      parts.push(`code=${String(err.code)}`);
    }
    const cause = (err as any).cause;
    if (cause instanceof Error) {
      parts.push(`cause=${cause.message}`);
    }
  } else {
    parts.push(String(err));
  }
  return parts.join(" | ");
}

function wrapNetworkError(err: unknown, providerName: string): Error {
  const detail = errorDetail(err);
  return new Error(
    [
      `无法连接 ${providerName} API。`,
      `详情：${detail}`,
    ].join("\n"),
  );
}

function normalizeBaseUrl(raw: string): string {
  let url = raw.trim();
  if (!url) return "";
  // Remove trailing slashes
  url = url.replace(/\/+$/, "");
  return url;
}


export class OpenAICompatibleProvider implements ModelProvider {
  readonly id: string;
  readonly name: string;

  constructor(
    private readonly secretManager: SecretManager,
    id: string,
    name: string,
  ) {
    this.id = id;
    this.name = name;
  }

  private get cfgApiBaseUrl(): string {
    return normalizeBaseUrl(
      vscode.workspace
        .getConfiguration("debugseek")
        .get<string>(`providers.${this.id}.apiBaseUrl`, ""),
    );
  }

  private get cfgModel(): string {
    return vscode.workspace
      .getConfiguration("debugseek")
      .get<string>(`providers.${this.id}.model`, "");
  }

  private apiUrl(): string {
    const base = this.cfgApiBaseUrl;
    if (!base) {
      throw new Error(
        `请配置 ${this.name} 的 API 地址（debugseek.providers.${this.id}.apiBaseUrl）`,
      );
    }
    if (base.endsWith("/v1")) {
      return `${base}/chat/completions`;
    }
    return `${base}/chat/completions`;
  }

  async getApiKey(): Promise<string | undefined> {
    return this.secretManager.get(this.id);
  }

  async setApiKey(key: string): Promise<void> {
    await this.secretManager.set(this.id, key);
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
      title: `设置 ${this.name} API Key`,
      prompt: "密钥仅存于 VSCode SecretStorage，不会写入设置文件。",
      password: true,
      ignoreFocusOut: true,
    });
    if (!entered) {
      throw new MissingApiKeyError(this.name);
    }
    key = entered.trim();
    await this.setApiKey(key);
    return key;
  }

  async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<string> {
    const [apiKey, modelName] = await Promise.all([this.ensureApiKey(), Promise.resolve(this.cfgModel)]);
    if (!modelName) {
      throw new Error(
        `请配置 ${this.name} 的模型名（debugseek.providers.${this.id}.model）`,
      );
    }
    const body: Record<string, any> = {
      model: modelName,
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
      throw new Error(`无法解析 ${this.name} 响应: ${raw.slice(0, 500)}`);
    }

    const content = parsed?.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      throw new Error(`${this.name} 响应缺少 content 字段: ${raw.slice(0, 500)}`);
    }
    return content;
  }
  private postDirect(url: string, payload: string, apiKey: string): Promise<string> {
    const parsed = new URL(url);
    return new Promise<string>((resolve, reject) => {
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
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            if (res.statusCode && res.statusCode >= 400) {
              reject(new Error(`${this.name} API ${res.statusCode}: ${text}`));
            } else {
              resolve(text);
            }
          });
        },
      );
      req.on("timeout", () => {
        req.destroy(new Error("请求超时（120s）"));
      });
      req.on("error", (err) => reject(wrapNetworkError(err, this.name)));
      req.write(payload);
      req.end();
    });
  }
}
