import {
  AnswerKey,
  ChatMessage,
  Conversation,
  GeneratedProblem,
  ProblemMeta,
} from "../types";

/**
 * Build the seed messages for a fresh problem conversation.
 * The spec + full code + hidden answer key live here so the model has full
 * context for judging, but the answer-key message is marked hidden and is
 * never rendered in the panel.
 */
export function buildSeedConversation(
  meta: ProblemMeta,
  answer: AnswerKey,
  files: GeneratedProblem["files"]
): Conversation {
  const system: ChatMessage = {
    role: "system",
    hidden: true,
    content: [
      "你是 DebugSeek 的判题与讲解助手。下面这道题的代码是你（出题引擎）故意埋了逻辑漏洞的。",
      "做题者会逐条提交他发现的疑似漏洞：包含文件、行范围、代码片段和自然语言描述。",
      "你的职责：对照【预期行为 spec】与【隐藏答案清单】判断这一条是否命中真实漏洞。",
      "",
      "判题输出必须是一个 JSON 对象（不要 Markdown 包裹）：",
      "{",
      '  "verdict": "hit | partial | miss",',
      '  "matchedBugId": "命中的漏洞 id，未命中则省略",',
      '  "explanation": "讲解：为什么命中/未命中，这个漏洞的本质是什么",',
      '  "fixSuggestion": "修复建议（命中时给出）"',
      "}",
      "",
      "判定原则：",
      "- 做题者只要在正确的位置、用自己的话说清了问题本质，即算 hit，不要求术语精确。",
      "- 方向对但没说到点子上算 partial。",
      "- 位置或理解错误算 miss，并简要说明误解在哪。",
      "- 不要在 explanation 里主动剧透还没被发现的其它漏洞。",
    ].join("\n"),
  };

  const specMsg: ChatMessage = {
    role: "user",
    hidden: true,
    content: [
      `【题目】${meta.title}`,
      "",
      "【预期行为 spec】",
      meta.spec,
      "",
      "【全部代码】",
      ...files.map((f) => `--- ${f.path} ---\n${f.content}`),
    ].join("\n"),
  };

  const answerMsg: ChatMessage = {
    role: "user",
    hidden: true,
    content: [
      "【隐藏答案清单（仅你可见，绝不能透露给做题者）】",
      JSON.stringify(
        {
          plantedBugs: answer.plantedBugs,
          bonusOptimizations: answer.bonusOptimizations,
        },
        null,
        2
      ),
      "",
      "收到。请在做题者提交每一条疑似漏洞时按规则判题。",
    ].join("\n"),
  };

  return {
    problemId: meta.id,
    messages: [system, specMsg, answerMsg],
    foundBugIds: [],
    feed: [],
  };
}

/** Messages safe to show in the panel chat. */
export function visibleMessages(conv: Conversation): ChatMessage[] {
  return conv.messages.filter((m) => !m.hidden);
}
