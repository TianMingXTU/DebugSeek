import * as vscode from "vscode";
import { ChatMessage } from "../types";
import { ChatOptions, ModelProvider } from "../model/provider";
import { ProviderRegistry } from "../model/registry";

/**
 * Backward-compatible alias that delegates to the active provider.
 *
 * All existing code that imports `DeepSeekClient` continues to work
 * without import changes — the type signature of `chat()` is identical.
 */
export class DeepSeekClient implements ModelProvider {
  readonly id = "deepseek";
  readonly name = "DeepSeek";

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly registry: ProviderRegistry,
  ) {}

  get activeProvider(): ModelProvider {
    return this.registry.getActiveProvider();
  }

  chat(messages: ChatMessage[], options?: ChatOptions): Promise<string> {
    return this.activeProvider.chat(messages, options);
  }

  getApiKey(): Promise<string | undefined> {
    return this.activeProvider.getApiKey();
  }

  setApiKey(key: string): Promise<void> {
    return this.activeProvider.setApiKey(key);
  }

  hasApiKey(): Promise<boolean> {
    return this.activeProvider.hasApiKey();
  }

  ensureApiKey(): Promise<string> {
    return this.activeProvider.ensureApiKey();
  }
}
