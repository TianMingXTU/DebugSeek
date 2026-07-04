import * as vscode from "vscode";

const PREFIX = "debugseek.apiKey";

/**
 * Manages API keys for multiple providers, each stored under a unique
 * VSCode SecretStorage key: `debugseek.apiKey.{providerId}`.
 */
export class SecretManager {
  constructor(private readonly secrets: vscode.SecretStorage) {}

  async get(providerId: string): Promise<string | undefined> {
    return this.secrets.get(`${PREFIX}.${providerId}`);
  }

  async set(providerId: string, key: string): Promise<void> {
    await this.secrets.store(`${PREFIX}.${providerId}`, key.trim());
  }

  async has(providerId: string): Promise<boolean> {
    return !!(await this.get(providerId));
  }

  async delete(providerId: string): Promise<void> {
    await this.secrets.delete(`${PREFIX}.${providerId}`);
  }
}
