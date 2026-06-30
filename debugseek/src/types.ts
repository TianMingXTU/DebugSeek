export type Level = "vibe" | "syntax" | "architecture" | "pro";

export type BugType =
  | "execution_order"
  | "optimization"
  | "boundary_condition"
  | "color_wheel"
  | "variable_confusion"
  | "return_format"
  | "other";

export interface ProblemFile {
  path: string;
  content: string;
}

export interface PlantedBug {
  id: string;
  type: BugType;
  file: string;
  lineHint?: number;
  /** A short substring that must literally appear in the buggy code (proves the bug was planted). */
  wrongSnippet: string;
  symptom: string;
  fixSummary: string;
}

export interface BonusOptimization {
  id: string;
  file: string;
  symptom: string;
  hint: string;
}

export interface ProblemMeta {
  id: string;
  language: string;
  domain: string;
  level: Level;
  userRequirement?: string;
  title: string;
  spec: string;
  hints: string[];
  bonusOptimizations: BonusOptimization[];
  createdAt: string;
}

/** Hidden answer key, never rendered to the user. */
export interface AnswerKey {
  plantedBugs: PlantedBug[];
  bonusOptimizations: BonusOptimization[];
}

/** Full structured payload returned by the generator. */
export interface GeneratedProblem {
  title: string;
  spec: string;
  hints: string[];
  files: ProblemFile[];
  plantedBugs: PlantedBug[];
  bonusOptimizations: BonusOptimization[];
}

export type Role = "system" | "user" | "assistant";

export interface ChatMessage {
  role: Role;
  content: string;
  /** Seed / answer-key messages are kept in the model context but never shown in the panel. */
  hidden?: boolean;
}

export type FeedKind = "submission" | "verdict" | "hint" | "summary" | "notice";

/** Human-friendly item rendered in the panel chat (decoupled from raw model messages). */
export interface FeedItem {
  kind: FeedKind;
  ts: string;
  text?: string;
  file?: string;
  lineRange?: [number, number];
  verdict?: Verdict;
  fixSuggestion?: string;
  foundCount?: number;
  totalCount?: number;
}

export interface Conversation {
  problemId: string;
  messages: ChatMessage[];
  foundBugIds: string[];
  feed: FeedItem[];
}

export type Verdict = "hit" | "partial" | "miss";

export interface BugReport {
  file: string;
  lineRange: [number, number];
  codeSnippet: string;
  userDescription: string;
  ts: string;
  verdict: Verdict;
  matchedBugId?: string;
  aiExplanation: string;
}

export interface JudgeResult {
  verdict: Verdict;
  matchedBugId?: string;
  explanation: string;
  fixSuggestion?: string;
  foundCount: number;
  totalCount: number;
}

export interface HistoryEntry {
  id: string;
  title: string;
  language: string;
  domain: string;
  level: Level;
  createdAt: string;
  finishedAt?: string;
  foundCount: number;
  totalCount: number;
  bonusFound: number;
  bonusTotal: number;
}
