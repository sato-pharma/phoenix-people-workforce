// Phoenix Support — the call that reads a picture. What a reading is, and what it is never used for, is
// picture.ts; this file only fetches the picture and asks.
//
// Through the one door (`createOpenAiResponseText`, gated on `hasAiApiKey()`), Claude asked first. What is
// sent is the picture and nothing else — no name, no HR id, no Telegram number, not even the caption.
//
// A picture that cannot be read is `null`, never an error: it stays on the ticket, the owner can open it,
// and the person is asked to say in a few words what the problem is.

import { createOpenAiResponseText, hasAiApiKey, type AiCallUsage, type CreateResponseTextParams } from "@/lib/ai/openai-client";
import { tryParseAiJson } from "@/lib/ai/parse-ai-json";
import { logError } from "@/lib/observability/log";
import { ApiRateLimitError, assertApiRateLimit } from "@/lib/security/api-rate-limit";
import { recordSupportAiUse, supportAiIsOff } from "@/lib/support-bot/cost";
import { supportLoggable } from "@/lib/support-bot/loggable";
import {
  SUPPORT_PICTURE_INSTRUCTIONS,
  SUPPORT_PICTURE_MAX_BYTES,
  SUPPORT_PICTURE_READS_PER_DAY,
  SUPPORT_PICTURE_TEXT_FORMAT,
  parseSupportPictureReading,
  supportPictureType,
  type SupportPictureReading,
  type SupportPictureType,
} from "@/lib/support-bot/picture";
import { downloadSupportBotFile, type SupportBotFile } from "@/lib/support-bot/telegram-api";

/** The small Claude model, asked by name; the OpenAI one only stands in when Claude's account cannot answer. */
const SUPPORT_PICTURE_CLAUDE_MODEL = "claude-haiku-5-5";
const SUPPORT_PICTURE_OPENAI_MODEL = "gpt-5.4-mini";
const SUPPORT_PICTURE_TIMEOUT_MS = 30_000;

export function isSupportPictureReadingConfigured(): boolean {
  return hasAiApiKey();
}

async function underDailyCeiling(): Promise<boolean> {
  // The owner's one switch stops picture reading with every other AI reading (cost.ts).
  if (await supportAiIsOff()) return false;
  try {
    await assertApiRateLimit({ identifier: "support-bot-picture-reads", limit: SUPPORT_PICTURE_READS_PER_DAY, scope: "ai_spend_support_bot_picture", windowMs: 24 * 60 * 60 * 1000 });
    return true;
  } catch (error) {
    const reached = error instanceof ApiRateLimitError;
    logError(reached ? "Phoenix Support picture ceiling reached — keeping pictures unread." : "Phoenix Support picture ceiling could not be checked — keeping pictures unread.", {
      error: reached ? undefined : supportLoggable(error),
      labels: { event: reached ? "support_bot_picture_ceiling_reached" : "support_bot_picture_ceiling_unreadable" },
    });
    return false;
  }
}

/** For tests: each outside step can be stood in for. Production passes none of them. */
export type SupportPictureDeps = {
  ask?: (params: CreateResponseTextParams) => Promise<{ model?: string; outputText: string; usage?: AiCallUsage }>;
  configured?: () => boolean;
  download?: (fileId: string) => Promise<SupportBotFile>;
  underCeiling?: () => Promise<boolean>;
};

/** What the model is sent: the picture, and one line asking for the reading. Nothing about who sent it. */
export function supportPictureRequest(bytes: Uint8Array, type: SupportPictureType): CreateResponseTextParams {
  return {
    anthropicModel: SUPPORT_PICTURE_CLAUDE_MODEL,
    component: "support_bot",
    input: [
      {
        content: [
          { text: "Read this picture.", type: "input_text" as const },
          // "high" detail: a notice on a phone screenshot is small text, and downsampling turns it into a guess.
          { detail: "high" as const, image_url: `data:${type};base64,${Buffer.from(bytes).toString("base64")}`, type: "input_image" as const },
        ],
        role: "user" as const,
      },
    ],
    instructions: SUPPORT_PICTURE_INSTRUCTIONS,
    // Arabic costs more tokens than English: room for the whole 1,200 characters and the JSON around them.
    maxOutputTokens: 2_000,
    maxRetries: 1,
    model: SUPPORT_PICTURE_OPENAI_MODEL,
    preferProvider: "anthropic",
    purpose: "support-bot-picture",
    reasoning: { effort: "low" },
    text: SUPPORT_PICTURE_TEXT_FORMAT,
    timeoutMs: SUPPORT_PICTURE_TIMEOUT_MS,
  };
}

/** One picture read, or null whenever it cannot be read or the reading cannot be trusted. It never throws. */
export async function readSupportPicture(fileId: string, deps: SupportPictureDeps = {}): Promise<SupportPictureReading | null> {
  try {
    if (!fileId || !(deps.configured ?? isSupportPictureReadingConfigured)()) return null;
    if (!(await (deps.underCeiling ?? underDailyCeiling)())) return null;
    const file = await (deps.download ?? ((id: string) => downloadSupportBotFile(id, {}, SUPPORT_PICTURE_MAX_BYTES)))(fileId);
    if (!file.ok || file.bytes.byteLength > SUPPORT_PICTURE_MAX_BYTES) return null;
    // An empty file, a PDF, an iPhone HEIC: none begins like a picture this desk reads, so none is sent.
    const type = supportPictureType(file.bytes);
    if (!type) return null;
    const response = await (deps.ask ?? createOpenAiResponseText)(supportPictureRequest(file.bytes, type));
    // Written down only when the provider said what it used: a stand-in for the door in a test reports nothing.
    if (response.usage) await recordSupportAiUse({ model: response.model, purpose: "picture", usage: response.usage });
    return parseSupportPictureReading(tryParseAiJson(response.outputText));
  } catch (error) {
    logError("Phoenix Support could not read a picture — the person is asked to say what it is.", { error: supportLoggable(error), labels: { event: "support_bot_picture_read_failed" } });
    return null;
  }
}
