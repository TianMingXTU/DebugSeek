import * as vscode from "vscode";
import { ModelProvider } from "./model/provider";
import { GenerateParams } from "./generator/prompt";
import { Session } from "./session";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type QueuePhase = "plan" | "implement" | "done" | "error";

export interface QueueItem {
  id: string;
  params: GenerateParams;
  status: "pending" | "running" | "done" | "error";
  phase: QueuePhase;
  phaseLabel: string;
  progress: number;
  error?: string;
  title?: string;
}

export interface QueueState {
  items: QueueItem[];
  running: boolean;
}

// ---------------------------------------------------------------------------
// QueueManager
// ---------------------------------------------------------------------------

let idCounter = 0;

/**
 * FIFO task queue for batch problem generation.
 * Emits state updates via onChange that the panel subscribes to.
 */
export class QueueManager {
  private readonly items: QueueItem[] = [];
  private running = false;
  private readonly _onChange = new vscode.EventEmitter<QueueState>();
  readonly onChange = this._onChange.event;
  private cancelFlag = false;

  constructor(
    private readonly client: ModelProvider,
    private readonly getSession: () => Session | undefined,
  ) {}

  get state(): QueueState {
    return { items: [...this.items], running: this.running };
  }

  /** Enqueue N copies of the same GenerateParams. */
  enqueue(params: GenerateParams, count: number): void {
    for (let i = 0; i < count; i++) {
      this.items.push({
        id: `q_${Date.now().toString(36)}_${idCounter++}_${i}`,
        params: { ...params },
        status: "pending",
        phase: "plan",
        phaseLabel: "排队中",
        progress: 0,
      });
    }
    this.fire();
    if (!this.running) {
      void this.processAll();
    }
  }

  cancelAll(): void {
    this.cancelFlag = true;
    for (const it of this.items) {
      if (it.status === "pending") {
        it.status = "error";
        it.error = "已取消";
        it.phase = "error";
        it.phaseLabel = "已取消";
      }
    }
    this.fire();
  }

  retry(id: string): void {
    const idx = this.items.findIndex((q) => q.id === id);
    if (idx < 0) return;
    const item = this.items[idx];
    if (item.status !== "error") return;
    item.status = "pending";
    item.phase = "plan";
    item.phaseLabel = "排队中";
    item.progress = 0;
    item.error = undefined;
    this.fire();
    if (!this.running) {
      void this.processAll();
    }
  }

  remove(id: string): void {
    const idx = this.items.findIndex((q) => q.id === id);
    if (idx < 0) return;
    this.items.splice(idx, 1);
    this.fire();
  }

  clearDone(): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      if (this.items[i].status === "done" || this.items[i].status === "error") {
        this.items.splice(i, 1);
      }
    }
    this.fire();
  }

  // ---- internal -----------------------------------------------------------

  private fire(): void {
    this._onChange.fire(this.state);
  }

  private async processAll(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.fire();

    while (true) {
      if (this.cancelFlag) {
        this.cancelFlag = false;
        break;
      }
      const next = this.items.find((q) => q.status === "pending");
      if (!next) break;
      await this.processOne(next);
    }

    this.running = false;
    this.fire();
  }

  private async processOne(item: QueueItem): Promise<void> {
    item.status = "running";
    item.phase = "plan";
    item.phaseLabel = "生成题目中…";
    item.progress = 30;
    this.fire();

    try {
      const s = this.getSession();
      if (!s) throw new Error("Session 未初始化");

      const result = await s.batchNewProblem(item.params);
      item.title = result.title;
      item.status = "done";
      item.phase = "done";
      item.phaseLabel = "已完成";
      item.progress = 100;
    } catch (err) {
      item.status = "error";
      item.phase = "error";
      item.error = (err as Error).message || String(err);
      item.phaseLabel = "生成失败";
      item.progress = 100;
    }

    this.fire();
  }
}
