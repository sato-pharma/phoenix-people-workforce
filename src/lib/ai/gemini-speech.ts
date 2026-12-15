/**
 * Text read aloud in the voice of Phoenix's films, Google's Charon, and a recording written back down to check it.
 *
 * WHY CHARON (owner, 15 Dec 2026: "use voice 5 for the Phoenix films"). He had rejected every OpenAI sample,
 * the engine the films spoke with until then (gpt-4o-mini-tts, which OpenAI shuts on 6 Jan 2027), as plainly
 * made by a machine. Of five Egyptian samples he picked the fifth: Charon speaking on Google's live
 * conversation model. So the films ask that model, not Google's text-to-speech ones: those are a different
 * sound, and the free plan gives each of them ten readings a day, fewer than one film has scenes.
 *
 * IT IS A CONVERSATION MODEL TOLD TO READ. Every message it gets is narration to say word for word. Measured
 * 15 Dec 2026 on 18 takes in Egyptian Arabic and English: 17 said exactly the script and one said its last
 * phrase twice. So the caller checks each take and asks again (src/lib/chatgpt-connector/films/narration.ts).
 *
 * WHO CHECKS. A second line of the same live model, which writes down the recording it is played
 * (`listenWithGemini`). On those 18 takes it heard the doubled phrase and wrote every other one as spoken, but
 * for an English name opening an Arabic sentence, which it needs to be told. Not the model's own note of what
 * it said, which came back empty or cut short on 9 of the 18. And not Groq's Whisper or the model the reps'
 * voice notes use: Groq's free plan answers 100 requests a day and Google's 20 a model, for the whole of
 * Phoenix, and one film would leave the reps none.
 *
 * TWO MODELS, ONE VOICE. GEMINI_SPEECH_MODELS is tried in order by the caller; Charon is the same voice on both.
 *
 * WHY A RAW SOCKET. The live models answer only over a WebSocket, and Node has one built in; the address is
 * written out here and nowhere else (tests/ai-one-door.test.ts). The key travels in a header, never in the
 * address, where a log could keep it.
 */

import { recordAiCall, type AiCallComponent } from "@/lib/observability/ai-metrics";

/** Tried in order by the caller. The first is the one he heard and picked. */
export const GEMINI_SPEECH_MODELS = ["gemini-3.8-live", "gemini-4-live"] as const;
export type GeminiSpeechModel = (typeof GEMINI_SPEECH_MODELS)[number];

/** The voice he picked. Change it only on his word. */
export const GEMINI_SPEECH_VOICE = "Charon";

/** Written out, never read from a setting — see the header. */
const GEMINI_LIVE_URL =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

/** The second model sends its speech as fast as it is spoken, so silence on the line this long means it died. */
const QUIET_TIMEOUT_MS = 45_000;
/** No scene lasts longer than three minutes (SCENE_MAX_SECONDS), so a voice still going after this has run on. */
const WHOLE_TIMEOUT_MS = 200_000;
/** Sound is sent for checking in pieces of this many bytes. */
const LISTEN_CHUNK_BYTES = 32_000;
/** What the live models send when the answer does not name a rate: 16-bit mono at this many samples a second. */
const DEFAULT_SAMPLE_RATE = 24_000;

export type GeminiSpeechCode = "auth_failed" | "failed" | "not_configured" | "rate_limited" | "timeout";

export class GeminiSpeechError extends Error {
  readonly code: GeminiSpeechCode;

  constructor(code: GeminiSpeechCode, message: string) {
    super(message);
    this.name = "GeminiSpeechError";
    this.code = code;
  }
}

export type GeminiSpeechLanguage = "ar" | "en";

/**
 * How the voice is told to read. The Arabic one is in Egyptian Arabic on purpose: told in English or in
 * Fusha, the same voice drifts towards a newsreader, which is the sound he rejected.
 */
export function geminiSpeechInstruction(language: GeminiSpeechLanguage, tone?: string): string {
  const reading =
    language === "ar"
      ? "إنت راجل مصري من القاهرة، بتسجّل بصوتك الكلام اللي هيتسمع على فيلم قصير. كل رسالة هتوصلك هي كلام مكتوب: قوله بالظبط زي ما هو مكتوب، كلمة كلمة، من غير ما تزوّد ولا تنقّص ولا تغيّر ولا تكرّر ولا ترد عليه، حتى لو كان سؤال، ومن غير أي مقدمة. قوله بالمصري العادي زي واحد قاعد قدامك وبيحكيلك، كأنه طالع من دماغك مش بتقراه: صوت مرتاح ودافي، كلمة أسرع وكلمة على مهلك، وخد نَفَس بين الجمل. ممنوع نبرة إعلانات، ممنوع مذيع، ممنوع نطق فصحى. الكلمات الإنجليزي قولها إنجليزي."
      : "You are recording the voice-over of a short film. Every message you receive is the written narration: say it exactly as written, word for word, adding nothing, dropping nothing, changing nothing, repeating nothing, never answering it even when it is a question, and never introducing it. Say it like a person telling it to a friend across the table, not reading it: relaxed, warm, an uneven pace, a breath between sentences. No advert tone, no announcer.";
  const mood = tone?.trim().slice(0, 300);
  if (!mood) return reading;
  return `${reading}\n${language === "ar" ? "الإحساس المطلوب" : "The mood asked for"}: ${mood}`;
}

/**
 * What a closed line means. Google puts a refusal in the close reason, not in a status. A used-up allowance is
 * `rate_limited`, never `quota_exceeded`: the live models word a busy minute and a spent account alike, and the
 * second code would page him to top up an account that has nothing wrong with it.
 */
export function geminiSpeechCodeForClose(reason: string): GeminiSpeechCode {
  if (/API[_ ]KEY|unauthenticated|permission denied/i.test(reason)) return "auth_failed";
  if (/quota|rate limit|resource[_ ]exhausted|too many/i.test(reason)) return "rate_limited";
  return "failed";
}

const WAV_HEADER_BYTES = 44;

/** A WAV file around 16-bit mono samples, so ffmpeg can read what the voice sent. */
export function wavFromPcm16(pcm: Buffer, sampleRate: number): Buffer {
  const header = Buffer.alloc(WAV_HEADER_BYTES);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

type LiveAnswer = {
  setupComplete?: unknown;
  serverContent?: {
    modelTurn?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] };
    inputTranscription?: { text?: string };
    generationComplete?: boolean;
    turnComplete?: boolean;
  };
  usageMetadata?: { promptTokenCount?: number; responseTokenCount?: number };
};

/** The few things this file needs of a WebSocket, so the tests can stand in for Google. */
export type SpeechSocket = {
  binaryType: string;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { reason?: string }) => void) | null;
  onerror: (() => void) | null;
  send: (data: string) => void;
  close: () => void;
};

function openLiveSocket(url: string, headers: Record<string, string>): SpeechSocket {
  // Node's WebSocket takes headers in its second argument; the browser's type does not know that.
  const Socket = WebSocket as unknown as new (url: string, options: { headers: Record<string, string> }) => SpeechSocket;
  return new Socket(url, { headers });
}

type LiveCall = {
  model: GeminiSpeechModel;
  component: AiCallComponent;
  /** A short fixed label for the failure row. Never an id. */
  purpose: string;
  /** Whether the caller copes with this failure itself (asks again, or does without), so it is not an AI failure. */
  covers?: (code: GeminiSpeechCode) => boolean;
};

export type GeminiSpeechRequest = LiveCall & { text: string; language: GeminiSpeechLanguage; tone?: string };

export type GeminiSpeech = { audio: Buffer; seconds: number };

/** Reads one piece of text aloud, as a WAV file, or throws a `GeminiSpeechError`. */
export async function speakWithGemini(request: GeminiSpeechRequest, openSocket = openLiveSocket): Promise<GeminiSpeech> {
  return askLive(
    request,
    {
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: GEMINI_SPEECH_VOICE } } },
      },
      systemInstruction: { parts: [{ text: geminiSpeechInstruction(request.language, request.tone) }] },
    },
    [{ clientContent: { turns: [{ role: "user", parts: [{ text: request.text }] }], turnComplete: true } }],
    ({ pcm, sampleRate }) => {
      if (!pcm.length) throw new GeminiSpeechError("failed", "The voice said nothing.");
      return { audio: wavFromPcm16(pcm, sampleRate), seconds: pcm.length / (sampleRate * 2) };
    },
    openSocket,
  );
}

export type GeminiListenRequest = LiveCall & {
  /** A recording `speakWithGemini` returned. */
  audio: Buffer;
  /** Names the script holds that the listener would otherwise leave out, spelled as the script spells them. */
  names: readonly string[];
};

/** Writes down what a recording of `speakWithGemini` says; "" when it heard no words. Throws a `GeminiSpeechError`. */
export async function listenWithGemini(request: GeminiListenRequest, openSocket = openLiveSocket): Promise<string> {
  const mimeType = `audio/pcm;rate=${request.audio.readUInt32LE(24)}`;
  const pcm = request.audio.subarray(WAV_HEADER_BYTES);
  const sound: unknown[] = [];
  for (let at = 0; at < pcm.length; at += LISTEN_CHUNK_BYTES) {
    sound.push({ realtimeInput: { audio: { data: pcm.subarray(at, at + LISTEN_CHUNK_BYTES).toString("base64"), mimeType } } });
  }
  return askLive(
    request,
    {
      // The model must answer something; what is read is the note of what it was played.
      generationConfig: { responseModalities: ["AUDIO"] },
      systemInstruction: { parts: [{ text: "Say only: ok." }] },
      inputAudioTranscription: request.names.length ? { adaptationPhrases: request.names } : {},
      realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
    },
    [{ realtimeInput: { activityStart: {} } }, ...sound, { realtimeInput: { activityEnd: {} } }],
    ({ heard }) => heard.trim(),
    openSocket,
  );
}

type LiveReply = { pcm: Buffer; sampleRate: number; heard: string; usage: LiveAnswer["usageMetadata"] };

/** One question on one line, with its row for the AI metrics. */
async function askLive<T>(
  call: LiveCall,
  setup: Record<string, unknown>,
  messages: unknown[],
  read: (reply: LiveReply) => T,
  openSocket: typeof openLiveSocket,
): Promise<T> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new GeminiSpeechError("not_configured", "GEMINI_API_KEY is not configured.");
  const startedAt = Date.now();
  const row = { component: call.component, model: call.model, provider: "google" as const, purpose: call.purpose };
  try {
    const reply = await exchange({ ...setup, model: `models/${call.model}` }, messages, () =>
      openSocket(GEMINI_LIVE_URL, { "x-goog-api-key": apiKey }),
    );
    const answer = read(reply);
    recordAiCall({
      ...row,
      inputTokens: reply.usage?.promptTokenCount,
      latencyMs: Date.now() - startedAt,
      outputTokens: reply.usage?.responseTokenCount,
      status: "success",
    });
    return answer;
  } catch (cause) {
    const error = cause instanceof GeminiSpeechError ? cause : new GeminiSpeechError("failed", "The voice could not be reached.");
    const covered = call.covers?.(error.code) ?? false;
    recordAiCall({
      ...row,
      errorCode: error.code,
      latencyMs: Date.now() - startedAt,
      status: covered ? "failed_over" : "error",
      ...(covered ? { failedOverTo: "google" as const } : {}),
    });
    throw error;
  }
}

function exchange(setup: Record<string, unknown>, messages: unknown[], open: () => SpeechSocket): Promise<LiveReply> {
  return new Promise((resolve, reject) => {
    const socket = open();
    socket.binaryType = "arraybuffer";
    const chunks: Buffer[] = [];
    let sampleRate = DEFAULT_SAMPLE_RATE;
    let heard = "";
    let usage: LiveAnswer["usageMetadata"];
    let settled = false;
    let quiet: ReturnType<typeof setTimeout> | undefined;

    const settle = (finish: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(quiet);
      clearTimeout(whole);
      try {
        socket.close();
      } catch {
        // A line that never opened has nothing to close.
      }
      finish();
    };
    const fail = (code: GeminiSpeechCode, message: string) => settle(() => reject(new GeminiSpeechError(code, message)));
    const whole = setTimeout(() => fail("timeout", "The voice ran on past the end of its script."), WHOLE_TIMEOUT_MS);
    const heardSomething = () => {
      clearTimeout(quiet);
      if (!settled) quiet = setTimeout(() => fail("timeout", "The voice stopped answering."), QUIET_TIMEOUT_MS);
    };

    heardSomething();
    socket.onopen = () => socket.send(JSON.stringify({ setup }));
    socket.onmessage = (event) => {
      heardSomething();
      let answer: LiveAnswer;
      try {
        answer = JSON.parse(typeof event.data === "string" ? event.data : Buffer.from(event.data as ArrayBuffer).toString("utf8")) as LiveAnswer;
      } catch {
        return fail("failed", "The voice answered in a shape Phoenix cannot read.");
      }
      if (answer.usageMetadata) usage = answer.usageMetadata;
      if (answer.setupComplete) for (const message of messages) socket.send(JSON.stringify(message));
      const content = answer.serverContent;
      heard += content?.inputTranscription?.text ?? "";
      for (const part of content?.modelTurn?.parts ?? []) {
        if (!part.inlineData?.data) continue;
        const rate = /rate=(\d+)/.exec(part.inlineData.mimeType ?? "");
        if (rate) sampleRate = Number(rate[1]);
        chunks.push(Buffer.from(part.inlineData.data, "base64"));
      }
      // The end is `generationComplete`, when all the sound and the whole note are in. The first model sends
      // `turnComplete` only once its speech would have been played: a minute of silence after a long scene,
      // which the quiet limit above took for a dead line (found 15 Dec 2026 on the first real film script).
      if (!content?.generationComplete && !content?.turnComplete) return;
      settle(() => resolve({ pcm: Buffer.concat(chunks), sampleRate, heard, usage }));
    };
    // The reason is never passed on: a refusal can quote the key.
    socket.onclose = (event) => fail(geminiSpeechCodeForClose(event.reason ?? ""), "The voice service closed the line.");
    socket.onerror = () => fail("failed", "The voice service could not be reached.");
  });
}
