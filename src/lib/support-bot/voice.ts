// Phoenix Support — writing out a voice note a person sent to the bot.
//
// ONE RULE FOR WHICH ENGINE, AND IT IS NOT WRITTEN TWICE. `writeOutRecording` (the CRM's, owner 24 Nov
// 2026: "Switch to Gemini") asks Gemini first and Whisper only when Gemini cannot answer — and never when
// Gemini says nobody spoke, because on exactly those notes Whisper writes a sentence of its own. This file
// hands it this desk's own engines (its own label on the cost meter, and no product list) and nothing else.
//
// A note that cannot be written out is `null`, never an error: the note itself is kept on the ticket, the
// person is asked to send it again or type, and the owner can still play it.

import { geminiMayHearVoiceNotes, transcribeWithGemini } from "@/lib/ai/gemini-transcription";
import { hasGroqApiKey, transcribeWithGroq } from "@/lib/ai/groq-transcription";
import { logError } from "@/lib/observability/log";
import { writeOutRecording } from "@/lib/phoenix-crm/server/voice-transcribe";
import { ApiRateLimitError, assertApiRateLimit } from "@/lib/security/api-rate-limit";
import { recordSupportAiUse, supportAiIsOff } from "@/lib/support-bot/cost";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { downloadSupportBotFile, type SupportBotApiDeps } from "@/lib/support-bot/telegram-api";

const PURPOSE = "support_bot_voice";
/** The app's own names a person is likely to say, spelled as the screens spell them. */
const APP_WORDS = ["Phoenix", "Validate", "Signboard", "Timetable", "Telegram"] as const;

/** The most voice notes written out in a day, across everybody. Past it a person is asked to type. */
export const SUPPORT_VOICE_READS_PER_DAY = 600;

type Recording = { audio: Uint8Array; contentType: string; filename: string };

const ENGINES = {
  gemini: {
    configured: geminiMayHearVoiceNotes,
    transcribe: (request: Recording & { fallback?: "groq" }) => transcribeWithGemini({ ...request, productNames: APP_WORDS, purpose: PURPOSE }),
  },
  groq: {
    configured: hasGroqApiKey,
    transcribe: (request: Recording) => transcribeWithGroq({ ...request, purpose: PURPOSE }),
  },
};

export function isSupportVoiceConfigured(): boolean {
  return geminiMayHearVoiceNotes() || hasGroqApiKey();
}

/**
 * The container, from what Telegram says the file is. A voice note is always OGG; a forwarded audio file
 * may be MP3 or M4A. Anything else is treated as OGG, and the engine refuses it if it is not.
 */
export function supportVoiceContainer(mimeType: string | null): { contentType: string; filename: string } {
  const mime = String(mimeType ?? "").trim().toLowerCase();
  if (mime === "audio/mpeg" || mime === "audio/mp3") return { contentType: "audio/mpeg", filename: "voice.mp3" };
  if (mime === "audio/mp4" || mime === "audio/x-m4a" || mime === "audio/m4a") return { contentType: "audio/mp4", filename: "voice.m4a" };
  return { contentType: "audio/ogg", filename: "voice.ogg" };
}

async function underDailyCeiling(): Promise<boolean> {
  // The owner's one switch stops voice notes being written out with every other AI reading (cost.ts).
  if (await supportAiIsOff()) return false;
  try {
    await assertApiRateLimit({ identifier: "support-bot-voice-reads", limit: SUPPORT_VOICE_READS_PER_DAY, scope: "ai_spend_support_bot_voice", windowMs: 24 * 60 * 60 * 1000 });
    return true;
  } catch (error) {
    const reached = error instanceof ApiRateLimitError;
    logError(reached ? "Phoenix Support voice ceiling reached — asking people to type." : "Phoenix Support voice ceiling could not be checked — asking people to type.", {
      error: reached ? undefined : supportLoggable(error),
      labels: { event: reached ? "support_bot_voice_ceiling_reached" : "support_bot_voice_ceiling_unreadable" },
    });
    return false;
  }
}

/** One voice note as text, or null. It never throws. */
export async function writeOutSupportVoice(fileId: string, mimeType: string | null, deps: SupportBotApiDeps = {}): Promise<string | null> {
  if (!fileId || !isSupportVoiceConfigured()) return null;
  if (!(await underDailyCeiling())) return null;
  const file = await downloadSupportBotFile(fileId, deps);
  if (!file.ok || file.bytes.byteLength === 0) return null;
  try {
    const spoken = await writeOutRecording({ audio: file.bytes, ...supportVoiceContainer(mimeType) }, ENGINES);
    // A speech engine reports no tokens: the note is counted as one reading, with none.
    await recordSupportAiUse({ purpose: "voice" });
    return spoken.trim() || null;
  } catch {
    // The engines already wrote their own failure line (and "nobody spoke" is not a failure at all).
    return null;
  }
}
