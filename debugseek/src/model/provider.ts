import { ChatMessage } from "../types";

export interface ChatOptions {
  temperature?: number;
  json?: boolean;
}

export interface ModelProvider {
  readonly id: string;
  readonly name: string;

  chat(messages: ChatMessage[], options?: ChatOptions): Promise<string>;

  getApiKey(): Promise<string | undefined>;
  setApiKey(key: string): Promise<void>;
  hasApiKey(): Promise<boolean>;
  ensureApiKey(): Promise<string>;
}
