import * as vscode from "vscode";
import { ModelProvider } from "./provider";
import { OpenAICompatibleProvider } from "./openai";
import { SecretManager } from "./secrets";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ProviderConfig {
  id: string;
  name: string;
  defaultBaseUrl: string;
  defaultModel: string;
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export class ProviderRegistry {
  static readonly BUILTIN_PROVIDERS: ProviderConfig[] = [
    {
      id: "deepseek",
      name: "DeepSeek",
      defaultBaseUrl: "https://api.deepseek.com",
      defaultModel: "deepseek-chat",
    },
    {
      id: "openai",
      name: "OpenAI",
      defaultBaseUrl: "https://api.openai.com/v1",
      defaultModel: "gpt-4o",
    },
    {
      id: "qwen",
      name: "通义千问",
      defaultBaseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      defaultModel: "qwen-plus",
    },
    {
      id: "glm",
      name: "智谱 GLM",
      defaultBaseUrl: "https://open.bigmodel.cn/api/paas/v4",
      defaultModel: "glm-4-plus",
    },
    {
      id: "custom",
      name: "自定义(OpenAI)",
      defaultBaseUrl: "",
      defaultModel: "",
    },
  ];

  private readonly providers = new Map<string, ModelProvider>();
  private activeId: string;

  constructor(private readonly secretManager: SecretManager) {
    for (const cfg of ProviderRegistry.BUILTIN_PROVIDERS) {
      this.providers.set(
        cfg.id,
        new OpenAICompatibleProvider(secretManager, cfg.id, cfg.name),
      );
    }

    this.activeId = vscode.workspace
      .getConfiguration("debugseek")
      .get<string>("activeProvider", "deepseek");
  }

  get activeProviderId(): string {
    return this.activeId;
  }

  getActiveProvider(): ModelProvider {
    const p = this.providers.get(this.activeId);
    if (!p) {
      throw new Error(`未找到提供方: ${this.activeId}，请在设置中重新选择。`);
    }
    return p;
  }

  async switchTo(providerId: string): Promise<void> {
    if (!this.providers.has(providerId)) {
      const names = [...this.providers.keys()].join(", ");
      throw new Error(`未知的提供方: ${providerId}。可选: ${names}`);
    }
    this.activeId = providerId;
    await vscode.workspace
      .getConfiguration("debugseek")
      .update("activeProvider", providerId, vscode.ConfigurationTarget.Global);
  }

  getProvider(id: string): ModelProvider | undefined {
    return this.providers.get(id);
  }

  getAllConfigs(): ProviderConfig[] {
    return ProviderRegistry.BUILTIN_PROVIDERS;
  }

  hasApiKeyFor(providerId: string): Promise<boolean> {
    return this.secretManager.has(providerId);
  }
}
