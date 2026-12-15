// Satoslim order-confirmation bot — listening to a buyer's voice note (owner, 7 Dec 2026: "Voice notes").
//
// Egyptian buyers answer by voice as often as by typing. A voice note is written out with the app's own speech rule
// (`writeOutRecording`: Gemini first, Whisper only when Gemini cannot answer, never when Gemini says nobody spoke) and
// then handled EXACTLY like the same words typed: the bot's rules first, the smart layer where they cannot read it,
// with every guard of smart.ts unchanged. Nothing new is decided here.
//
// A note that cannot be written out — no speech key, too large, too slow, silence, a failed download — is `null`,
// never an error: the buyer gets the "please type your message" reply, as before this file existed. The webhook is
// waiting on this call, so it has one short budget (SATOSLIM_VOICE_TIMEOUT_MS) for the download and the writing-out.

import { geminiMayHearVoiceNotes, transcribeWithGemini } from "@/lib/ai/gemini-transcription";
import { hasGroqApiKey, transcribeWithGroq } from "@/lib/ai/groq-transcription";
import { logWarning } from "@/lib/observability/log";
import { writeOutRecording } from "@/lib/phoenix-crm/server/voice-transcribe";
import { downloadWhatsAppMedia } from "@/lib/recruitment/inbound/whatsapp-media";

import type { SatoslimInbound } from "./rules";

const PURPOSE = "satoslim_whatsapp_voice";
/** The names a buyer is likely to say, spelled as the product spells them. */
const SPOKEN_NAMES = ["Satoslim"] as const;

/** About ten minutes of a WhatsApp voice note; anything larger is not a reply to an order question. */
export const SATOSLIM_VOICE_MAX_BYTES = 3 * 1024 * 1024;
/** The download and the writing-out together. Past it the buyer is asked to type. */
export const SATOSLIM_VOICE_TIMEOUT_MS = 15_000;
/** What is kept of a written-out note — the same ceiling the smart layer reads. */
export const SATOSLIM_VOICE_TEXT_MAX = 800;

type Recording = { audio: Uint8Array; contentType: string; filename: string };

const ENGINES = {
  gemini: {
    configured: geminiMayHearVoiceNotes,
    transcribe: (request: Recording & { fallback?: "groq" }) => transcribeWithGemini({ ...request, productNames: SPOKEN_NAMES, purpose: PURPOSE }),
  },
  groq: {
    configured: hasGroqApiKey,
    transcribe: (request: Recording) => transcribeWithGroq({ ...request, purpose: PURPOSE }),
  },
};

export function isSatoslimVoiceConfigured(): boolean {
  return geminiMayHearVoiceNotes() || hasGroqApiKey();
}

/** True for a voice note or an audio file that carries something to listen to. */
export function isSatoslimVoiceNote(inbound: Pick<SatoslimInbound, "messageType" | "mediaId">): boolean {
  return inbound.messageType === "audio" && Boolean(inbound.mediaId);
}

/** The container, from what WhatsApp says the file is. A voice note is OGG/Opus; a forwarded file may be MP3 or M4A. */
export function satoslimVoiceContainer(mimeType: string | null | undefined): { contentType: string; filename: string } {
  const mime = String(mimeType ?? "").split(";")[0]!.trim().toLowerCase();
  if (mime === "audio/mpeg" || mime === "audio/mp3") return { contentType: "audio/mpeg", filename: "voice.mp3" };
  if (mime === "audio/mp4" || mime === "audio/x-m4a" || mime === "audio/m4a" || mime === "audio/aac") return { contentType: "audio/mp4", filename: "voice.m4a" };
  return { contentType: "audio/ogg", filename: "voice.ogg" };
}

export type SatoslimVoiceDeps = {
  configured?: () => boolean;
  download?: (mediaId: string) => Promise<{ bytes: Uint8Array; mimeType: string }>;
  write?: (recording: Recording) => Promise<string>;
  timeoutMs?: number;
};

/** One voice note as text, or null. It never throws, and never waits past its budget. */
export async function writeOutSatoslimVoice(mediaId: string | null | undefined, mimeType: string | null | undefined, deps: SatoslimVoiceDeps = {}): Promise<string | null> {
  if (!mediaId || !(deps.configured ?? isSatoslimVoiceConfigured)()) return null;
  const download = deps.download ?? ((id: string) => downloadWhatsAppMedia(id, { maxBytes: SATOSLIM_VOICE_MAX_BYTES }));
  const write = deps.write ?? ((recording: Recording) => writeOutRecording(recording, ENGINES));
  const work = (async () => {
    const file = await download(mediaId);
    if (file.bytes.byteLength === 0 || file.bytes.byteLength > SATOSLIM_VOICE_MAX_BYTES) return null;
    const spoken = await write({ audio: file.bytes, ...satoslimVoiceContainer(mimeType ?? file.mimeType) });
    return spoken.replace(/\s+/g, " ").trim().slice(0, SATOSLIM_VOICE_TEXT_MAX) || null;
  })().catch((error: unknown) => {
    // The engines write their own failure line; "nobody spoke" is not a failure at all. This is the download.
    logWarning("A Satoslim buyer's voice note could not be written out; they are asked to type.", { error, labels: { event: "satoslim_whatsapp_voice_failed" } });
    return null;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), deps.timeoutMs ?? SATOSLIM_VOICE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}
