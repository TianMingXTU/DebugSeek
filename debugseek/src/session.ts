import * as vscode from "vscode";
import { ModelProvider } from "./model/provider";
import { Store } from "./store/store";
import { generateProblem } from "./generator";
import { GenerateParams } from "./generator/prompt";
import { buildSeedConversation, visibleMessages } from "./context/conversation";
import { judgeSubmission } from "./judge";
import { JudgeSubmission } from "./judge/prompt";
import { generateSummary } from "./summary";
import {
  AnswerKey,
  Conversation,
  FeedItem,
  ProblemMeta,
} from "./types";

const CURRENT_KEY = "debugseek.currentProblemId";

export interface ViewState {
  hasApiKey: boolean;
  busy: boolean;
  problem?: {
    id: string;
    title: string;
    spec: string;
    language: string;
    domain: string;
    level: string;
    foundCount: number;
    totalCount: number;
    bonusTotal: number;
    hintsRevealed: number;
    hintsAvailable: number;
  };
  feed: FeedItem[];
}

export class Session {
  private meta?: ProblemMeta;
  private answer?: AnswerKey;
  private conv?: Conversation;
  private busy = false;

  private readonly _onChange = new vscode.EventEmitter<void>();
  readonly onChange = this._onChange.event;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly client: ModelProvider,
    private readonly store: Store
  ) {}

  private notify(): void {
    this._onChange.fire();
  }

  private hintsRevealed(): number {
    return this.conv?.feed.filter((f) => f.kind === "hint").length ?? 0;
  }

  async getViewState(): Promise<ViewState> {
    const hasApiKey = await this.client.hasApiKey();
    if (!this.meta || !this.answer || !this.conv) {
      return { hasApiKey, busy: this.busy, feed: [] };
    }
    return {
      hasApiKey,
      busy: this.busy,
      problem: {
        id: this.meta.id,
        title: this.meta.title,
        spec: this.meta.spec,
        language: this.meta.language,
        domain: this.meta.domain,
        level: this.meta.level,
        foundCount: this.conv.foundBugIds.length,
        totalCount: this.answer.plantedBugs.length,
        bonusTotal: this.answer.bonusOptimizations.length,
        hintsRevealed: this.hintsRevealed(),
        hintsAvailable: this.meta.hints.length,
      },
      feed: this.conv.feed,
    };
  }

  hasActiveProblem(): boolean {
    return !!this.meta && !!this.conv;
  }

  activeProblemId(): string | undefined {
    return this.meta?.id;
  }

  /** Restore the most recent in-progress problem after a window reload. */
  async restore(): Promise<void> {
    const id = this.context.workspaceState.get<string>(CURRENT_KEY);
    if (!id) {
      return;
    }
    const meta = await this.store.loadMeta(id);
    const answer = await this.store.loadAnswer(id);
    const conv = await this.store.loadConversation(id);
    if (meta && answer && conv) {
      this.meta = meta;
      this.answer = answer;
      this.conv = conv;
      this.notify();
    }
  }

  async newProblem(params: GenerateParams): Promise<void> {
    this.busy = true;
    this.notify();
    try {
      const generated = await generateProblem(this.client, params);
      const id = `p_${Date.now().toString(36)}`;
      const meta: ProblemMeta = {
        id,
        language: params.language,
        domain: params.domain,
        level: params.level,
        userRequirement: params.userRequirement,
        title: generated.title,
        spec: generated.spec,
        hints: generated.hints,
        bonusOptimizations: generated.bonusOptimizations,
        createdAt: new Date().toISOString(),
      };
      const answer: AnswerKey = {
        plantedBugs: generated.plantedBugs,
        bonusOptimizations: generated.bonusOptimizations,
      };

      const written = await this.store.saveProblem(meta, answer, generated.files);
      const conv = buildSeedConversation(meta, answer, generated.files);
      conv.feed.push({
        kind: "notice",
        ts: new Date().toISOString(),
        text: `新题已生成：${meta.title}。阅读 spec，选中可疑代码后按 Ctrl+Alt+B 逐条提交。`,
      });
      await this.store.saveConversation(conv);

      this.meta = meta;
      this.answer = answer;
      this.conv = conv;
      await this.context.workspaceState.update(CURRENT_KEY, id);

      // Open the problem files so the user can read them.
      for (let i = written.length - 1; i >= 0; i--) {
        const doc = await vscode.workspace.openTextDocument(written[i]);
        await vscode.window.showTextDocument(doc, {
          preview: false,
          preserveFocus: i !== 0,
        });
      }

      await this.store.upsertHistory({
        id,
        title: meta.title,
        language: meta.language,
        domain: meta.domain,
        level: meta.level,
        createdAt: meta.createdAt,
        foundCount: 0,
        totalCount: answer.plantedBugs.length,
        bonusFound: 0,
        bonusTotal: answer.bonusOptimizations.length,
      });
    } finally {
      this.busy = false;
      this.notify();
    }
  }

  /** Batch generate: save to store + history, auto-finish current, don't open files. */
  async batchNewProblem(params: GenerateParams): Promise<{ id: string; title: string }> {
    // Auto-finish current problem if any
    if (this.meta && this.conv) {
      try {
        const { recordMarkdown, historyEntry } = await generateSummary(
          this.client, this.conv, this.meta, this.answer!,
        );
        historyEntry.foundCount = this.conv.foundBugIds.length;
        this.conv.feed.push({ kind: "summary", ts: new Date().toISOString(), text: recordMarkdown });
        await this.store.saveConversation(this.conv);
        await this.store.saveRecord(this.meta.id, recordMarkdown);
        await this.store.upsertHistory(historyEntry);
      } catch { /* ignore */ }
    }

    const generated = await generateProblem(this.client, params);
    const id = `p_${Date.now().toString(36)}`;
    const meta: ProblemMeta = {
      id, language: params.language, domain: params.domain, level: params.level,
      userRequirement: params.userRequirement, title: generated.title,
      spec: generated.spec, hints: generated.hints,
      bonusOptimizations: generated.bonusOptimizations,
      createdAt: new Date().toISOString(),
    };
    const answer: AnswerKey = {
      plantedBugs: generated.plantedBugs,
      bonusOptimizations: generated.bonusOptimizations,
    };

    await this.store.saveProblem(meta, answer, generated.files);
    const conv = buildSeedConversation(meta, answer, generated.files);
    conv.feed.push({
      kind: "notice", ts: new Date().toISOString(),
      text: `新题已生成：${meta.title}。`,
    });
    await this.store.saveConversation(conv);

    // Set as active
    this.meta = meta;
    this.answer = answer;
    this.conv = conv;
    await this.context.workspaceState.update(CURRENT_KEY, id);

    await this.store.upsertHistory({
      id, title: meta.title, language: meta.language, domain: meta.domain, level: meta.level,
      createdAt: meta.createdAt, foundCount: 0, totalCount: answer.plantedBugs.length,
      bonusFound: 0, bonusTotal: answer.bonusOptimizations.length,
    });

    return { id, title: meta.title };
  }

  async markBug(sub: Omit<JudgeSubmission, "alreadyFound">): Promise<void> {
    if (!this.conv || !this.answer || !this.meta) {
      throw new Error("当前没有进行中的题目，请先按 Ctrl+Shift+D 出题。");
    }
    this.busy = true;
    this.conv.feed.push({
      kind: "submission",
      ts: new Date().toISOString(),
      file: sub.file,
      lineRange: sub.lineRange,
      text: sub.userDescription,
    });
    this.notify();
    try {
      const foundBefore = this.conv.foundBugIds.length;
      const result = await judgeSubmission(
        this.client,
        this.conv,
        { ...sub, alreadyFound: [...this.conv.foundBugIds] },
        this.answer.plantedBugs.length,
        foundBefore
      );

      if (
        result.verdict === "hit" &&
        result.matchedBugId &&
        !this.conv.foundBugIds.includes(result.matchedBugId)
      ) {
        this.conv.foundBugIds.push(result.matchedBugId);
      }

      this.conv.feed.push({
        kind: "verdict",
        ts: new Date().toISOString(),
        verdict: result.verdict,
        text: result.explanation,
        fixSuggestion: result.fixSuggestion,
        foundCount: this.conv.foundBugIds.length,
        totalCount: result.totalCount,
      });

      await this.store.saveConversation(this.conv);
      await this.persistProgress();
    } finally {
      this.busy = false;
      this.notify();
    }
  }

  async hint(): Promise<void> {
    if (!this.conv || !this.meta) {
      throw new Error("当前没有进行中的题目。");
    }
    const revealed = this.hintsRevealed();
    if (revealed >= this.meta.hints.length) {
      this.conv.feed.push({
        kind: "notice",
        ts: new Date().toISOString(),
        text: "已经没有更多提示了，靠你自己啦。",
      });
    } else {
      this.conv.feed.push({
        kind: "hint",
        ts: new Date().toISOString(),
        text: this.meta.hints[revealed],
      });
    }
    await this.store.saveConversation(this.conv);
    this.notify();
  }

  async finish(silent = false): Promise<void> {
    if (!this.conv || !this.answer || !this.meta) {
      throw new Error("当前没有进行中的题目。");
    }
    this.busy = true;
    this.notify();
    try {
      const { recordMarkdown, historyEntry } = await generateSummary(
        this.client,
        this.conv,
        this.meta,
        this.answer
      );
      historyEntry.foundCount = this.conv.foundBugIds.length;
      this.conv.feed.push({
        kind: "summary",
        ts: new Date().toISOString(),
        text: recordMarkdown,
      });
      await this.store.saveConversation(this.conv);
      const recordUri = await this.store.saveRecord(this.meta.id, recordMarkdown);
      await this.store.upsertHistory(historyEntry);

      if (!silent) {
        const doc = await vscode.workspace.openTextDocument(recordUri);
        await vscode.window.showTextDocument(doc, { preview: true });
      }

      // Clear current problem; next "出新题" starts a fresh conversation.
      this.meta = undefined;
      this.answer = undefined;
      this.conv = undefined;
      await this.context.workspaceState.update(CURRENT_KEY, undefined);
    } finally {
      this.busy = false;
      this.notify();
    }
  }

  private async persistProgress(): Promise<void> {
    if (!this.meta || !this.answer || !this.conv) {
      return;
    }
    await this.store.upsertHistory({
      id: this.meta.id,
      title: this.meta.title,
      language: this.meta.language,
      domain: this.meta.domain,
      level: this.meta.level,
      createdAt: this.meta.createdAt,
      foundCount: this.conv.foundBugIds.length,
      totalCount: this.answer.plantedBugs.length,
      bonusFound: 0,
      bonusTotal: this.answer.bonusOptimizations.length,
    });
  }

  /** Exposed for the panel to render chat history of the current problem. */
  visibleChat() {
    return this.conv ? visibleMessages(this.conv) : [];
  }
}
