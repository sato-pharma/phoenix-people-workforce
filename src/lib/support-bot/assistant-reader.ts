// Phoenix Support — the one call the assistant makes. The rules of what it may say are assistant.ts (pure).
//
// Through the one door (AGENTS.md §4): `createOpenAiResponseText`, gated on `hasAiApiKey()`, Claude asked first —
// the larger model, the one the label step reads on (understanding.ts). Each reply counts as one reading against
// the owner's daily ceiling and stops with his AI switch (`consumeSupportAiRead`). It never throws: whatever goes
// wrong is `null`, and the desk then hands the chat to the owner instead of sending anything.

import { createOpenAiResponseText, hasAiApiKey, type CreateResponseTextParams } from "@/lib/ai/openai-client";
import { tryParseAiJson } from "@/lib/ai/parse-ai-json";
import { logError } from "@/lib/observability/log";
import {
  SUPPORT_ASSISTANT_INSTRUCTIONS,
  parseSupportAssistantAnswer,
  supportAssistantAllowed,
  supportAssistantPrompt,
  supportAssistantTextFormat,
  type SupportAssistantAnswer,
  type SupportAssistantInput,
} from "@/lib/support-bot/assistant";
import { recordSupportAiUse } from "@/lib/support-bot/cost";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { consumeSupportAiRead } from "@/lib/support-bot/understanding";

const SUPPORT_ASSISTANT_CLAUDE_MODEL = "claude-sonnet-5-5";
const SUPPORT_ASSISTANT_OPENAI_MODEL = "gpt-5.4-mini";
/** A written reply takes longer than a label; past this the chat goes to the owner rather than keep a rep waiting. */
const SUPPORT_ASSISTANT_TIMEOUT_MS = 30_000;
/** Room for the reply AND the thinking before it — thinking counts inside the limit (understanding.ts). */
export const SUPPORT_ASSISTANT_MAX_OUTPUT_TOKENS = 3_000;

/** The one request a reply makes. Pure, so the test reads the very object that is sent. */
export function supportAssistantRequest(input: SupportAssistantInput): CreateResponseTextParams {
  return {
    anthropicModel: SUPPORT_ASSISTANT_CLAUDE_MODEL,
    component: "support_bot",
    input: supportAssistantPrompt(input),
    instructions: SUPPORT_ASSISTANT_INSTRUCTIONS,
    maxOutputTokens: SUPPORT_ASSISTANT_MAX_OUTPUT_TOKENS,
    maxRetries: 1,
    model: SUPPORT_ASSISTANT_OPENAI_MODEL,
    preferProvider: "anthropic",
    purpose: "support-bot-assistant",
    reasoning: { effort: "low" },
    text: supportAssistantTextFormat(supportAssistantAllowed(input.facts, input.state).customerIds),
    timeoutMs: SUPPORT_ASSISTANT_TIMEOUT_MS,
  };
}

/** The next message of the chat, checked; null whenever it cannot be trusted or made. Never throws. */
export async function writeSupportAssistantReply(input: SupportAssistantInput): Promise<SupportAssistantAnswer | null> {
  if (!hasAiApiKey()) return null;
  if (!(await consumeSupportAiRead())) return null;
  try {
    const response = await createOpenAiResponseText(supportAssistantRequest(input));
    await recordSupportAiUse({ model: response.model, purpose: "assistant", usage: response.usage });
    const answer = parseSupportAssistantAnswer(tryParseAiJson(response.outputText), supportAssistantAllowed(input.facts, input.state));
    if (!answer) logError("Phoenix Support's assistant wrote a reply that may not be sent — handing the chat over.", { labels: { event: "support_bot_assistant_refused" } });
    return answer;
  } catch (error) {
    logError("Phoenix Support's assistant could not write a reply — handing the chat over.", { error: supportLoggable(error), labels: { event: "support_bot_assistant_failed" } });
    return null;
  }
}
