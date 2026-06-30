import { DeepSeekClient } from "../deepseek/client";
import { ChatMessage, Conversation, JudgeResult, Verdict } from "../types";
import { buildJudgeMessage, JudgeSubmission } from "./prompt";

function parseJsonObject(raw: string): any {
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) {
    text = fence[1].trim();
  }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    text = text.slice(start, end + 1);
  }
  return JSON.parse(text);
}

function normalizeVerdict(v: any): Verdict {
  if (v === "hit" || v === "partial" || v === "miss") {
    return v;
  }
  return "miss";
}

/**
 * Append a submission to the problem conversation, ask DeepSeek to judge it,
 * and return the structured result. The conversation is mutated in place so the
 * model keeps full memory across submissions.
 */
export async function judgeSubmission(
  client: DeepSeekClient,
  conv: Conversation,
  sub: JudgeSubmission,
  totalBugs: number,
  foundBefore: number
): Promise<JudgeResult> {
  const userMsg: ChatMessage = {
    role: "user",
    content: buildJudgeMessage(sub),
  };
  conv.messages.push(userMsg);

  const raw = await client.chat(conv.messages, { json: true, temperature: 0.2 });

  let parsed: any;
  try {
    parsed = parseJsonObject(raw);
  } catch {
    parsed = { verdict: "miss", explanation: raw };
  }

  const verdict = normalizeVerdict(parsed.verdict);
  const explanation = String(parsed.explanation ?? "");
  const fixSuggestion =
    typeof parsed.fixSuggestion === "string" ? parsed.fixSuggestion : undefined;
  const matchedBugId =
    typeof parsed.matchedBugId === "string" ? parsed.matchedBugId : undefined;

  conv.messages.push({
    role: "assistant",
    content: JSON.stringify({ verdict, matchedBugId, explanation, fixSuggestion }),
    hidden: true,
  });

  const foundCount = verdict === "hit" ? foundBefore + 1 : foundBefore;

  return {
    verdict,
    matchedBugId,
    explanation,
    fixSuggestion,
    foundCount,
    totalCount: totalBugs,
  };
}
