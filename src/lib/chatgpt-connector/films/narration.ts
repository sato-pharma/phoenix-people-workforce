/**
 * The voice-over of one film: every scene read by Charon (src/lib/ai/gemini-speech.ts), each take listened to
 * before it is used.
 *
 * WHY EACH TAKE IS CHECKED. The voice is a conversation model told to read, and about one take in eighteen
 * adds something: on 15 Dec 2026 it said "all on one screen" twice at the end of a scene, under a caption
 * that says it once. So the take is played back to a second line, which writes down what was really said, the
 * two are compared, and a take with a phrase added or missing is recorded again, up to NARRATION_TAKES times.
 * The check only chooses between takes. It never silences a film: with nobody to listen, or with three takes
 * in doubt, the best one is used, because the listener can mishear too.
 *
 * ONE VOICE FROM START TO END. Google's second live model is asked only when the first refuses, and then it
 * records the whole film again, so the sound never changes in the middle. When neither can be had, the film
 * has captions alone and says so — never half voiced.
 */
import {
  GEMINI_SPEECH_MODELS,
  GeminiSpeechError,
  listenWithGemini,
  speakWithGemini,
  type GeminiSpeech,
  type GeminiSpeechCode,
  type GeminiSpeechModel,
} from "@/lib/ai/gemini-speech";
import { logWarning } from "@/lib/observability/log";
import { normalizeArabic } from "@/lib/phoenix-crm/dictation-correct";

import type { FilmScript } from "./script";

/** How many times one scene is recorded before the best take is used as it is. */
export const NARRATION_TAKES = 3;
/** Words in a row added or missing that make a take wrong. Below it, the listener's own ear is the likelier cause. */
export const NARRATION_SLIP_WORDS = 3;
/** Scenes recorded at once: one line each, and the free plan holds few open. */
const SCENES_AT_ONCE = 2;
/** The listener is left alone after failing this often: a film of sixty scenes must not wait on it sixty times. */
const LISTENER_FAILURES = 2;
/** How long to wait before recording again after a take that failed, so a dropped connection or a busy minute passes. */
const RETRY_WAITS_MS = [5_000, 30_000];
/** All the recording ends inside this, or the film is made with captions alone: the pictures need the rest. */
const NARRATION_BUDGET_MS = 30 * 60_000;

/** The key's own faults, which no other take can mend. */
function refusesEveryTake(code: GeminiSpeechCode): boolean {
  return code === "auth_failed" || code === "not_configured";
}

const ARABIC_LETTER = /\p{Script=Arabic}/u;

function wordsOf(text: string): string[] {
  return normalizeArabic(text.normalize("NFKC").toLowerCase())
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

export type NarrationSlips = {
  /** The longest run of words said that are not in the script, or in the script and not said. */
  longestRun: number;
  /** Every word added, missing or different. Ranks two takes that both slipped. */
  wrong: number;
};

/** The English names inside an Arabic narration, each as the script spells it ("Monthly Closing"). Pure. */
export function englishNamesIn(narration: string): string[] {
  if (!ARABIC_LETTER.test(narration)) return [];
  return [...new Set(narration.match(/[A-Za-z][\w&'’-]*(?: [\w&'’-]+)*/g) ?? [])];
}

/**
 * Compares what was said with the script, word by word, spelling differences folded away. English words inside
 * Arabic are left out of it: the listener drops some of them even when it is told the names, and a name missing
 * from its note is not a name the voice left out. Pure.
 */
export function narrationSlips(script: string, heard: string): NarrationSlips {
  const compared = ARABIC_LETTER.test(script) ? (word: string) => !/^[a-z]/.test(word) : () => true;
  const wanted = wordsOf(script).filter(compared);
  const said = wordsOf(heard).filter(compared);
  const cost = Array.from({ length: wanted.length + 1 }, () => new Array<number>(said.length + 1).fill(0));
  for (let i = 0; i <= wanted.length; i++) {
    for (let j = 0; j <= said.length; j++) {
      if (i === 0 || j === 0) cost[i][j] = i + j;
      else cost[i][j] = Math.min(cost[i - 1][j] + 1, cost[i][j - 1] + 1, cost[i - 1][j - 1] + (wanted[i - 1] === said[j - 1] ? 0 : 1));
    }
  }
  let i = wanted.length;
  let j = said.length;
  let run = 0;
  let longestRun = 0;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && cost[i][j] === cost[i - 1][j - 1] + (wanted[i - 1] === said[j - 1] ? 0 : 1)) {
      run = 0;
      i -= 1;
      j -= 1;
      continue;
    }
    run += 1;
    longestRun = Math.max(longestRun, run);
    if (i > 0 && cost[i][j] === cost[i - 1][j] + 1) i -= 1;
    else j -= 1;
  }
  return { longestRun, wrong: cost[wanted.length][said.length] };
}

export type NarrationTools = {
  speak: typeof speakWithGemini;
  listen: typeof listenWithGemini;
  now: () => number;
  wait: (ms: number) => Promise<void>;
};

const LIVE_TOOLS: NarrationTools = {
  speak: speakWithGemini,
  listen: listenWithGemini,
  now: Date.now,
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * The film's voice, one entry a scene (null for a scene with nothing to say), or null when no voice can be had.
 * `onScene` hears each time a scene is ready, with how many are.
 */
export async function recordNarration(
  script: Pick<FilmScript, "language" | "scenes" | "tone">,
  onScene: (ready: number) => Promise<void>,
  tools: NarrationTools = LIVE_TOOLS,
): Promise<Array<GeminiSpeech | null> | null> {
  const deadline = tools.now() + NARRATION_BUDGET_MS;
  let listenerFailures = 0;
  let lastCode: GeminiSpeechCode = "failed";

  /** What a take really says, or null when nobody could listen to it. */
  async function heardIn(take: GeminiSpeech, text: string, model: GeminiSpeechModel): Promise<string | null> {
    if (listenerFailures >= LISTENER_FAILURES) return null;
    try {
      return await tools.listen({
        audio: take.audio,
        names: englishNamesIn(text),
        model,
        component: "chatgpt_connector_film_voice",
        purpose: "chatgpt_connector_film_voice_check",
        // A take nobody could check is used as it is, so the film loses nothing it was promised.
        covers: () => true,
      });
    } catch (error) {
      if (!(error instanceof GeminiSpeechError)) throw error;
      listenerFailures += 1;
      return null;
    }
  }

  async function recordScene(text: string, model: GeminiSpeechModel): Promise<GeminiSpeech> {
    const lastModel = model === GEMINI_SPEECH_MODELS[GEMINI_SPEECH_MODELS.length - 1];
    let best: { speech: GeminiSpeech; wrong: number } | null = null;
    let failure = new GeminiSpeechError("failed", "The scene could not be recorded.");
    for (let take = 1; take <= NARRATION_TAKES; take++) {
      if (tools.now() > deadline) throw new GeminiSpeechError("timeout", "The voice-over took too long.");
      let speech: GeminiSpeech;
      try {
        speech = await tools.speak({
          text,
          language: script.language,
          tone: script.tone,
          model,
          component: "chatgpt_connector_film_voice",
          purpose: "chatgpt_connector_film_voice",
          covers: (code) => !lastModel || (take < NARRATION_TAKES && !refusesEveryTake(code)),
        });
      } catch (error) {
        if (!(error instanceof GeminiSpeechError)) throw error;
        if (refusesEveryTake(error.code)) throw error;
        failure = error;
        if (take < NARRATION_TAKES) await tools.wait(RETRY_WAITS_MS[take - 1]);
        continue;
      }
      const heard = await heardIn(speech, text, model);
      if (heard === null) return speech;
      const slips = narrationSlips(text, heard);
      if (slips.longestRun < NARRATION_SLIP_WORDS) return speech;
      if (!best || slips.wrong < best.wrong) best = { speech, wrong: slips.wrong };
    }
    if (best) return best.speech;
    throw failure;
  }

  for (const model of GEMINI_SPEECH_MODELS) {
    listenerFailures = 0;
    const recorded: Array<GeminiSpeech | null> = script.scenes.map(() => null);
    let next = 0;
    let ready = 0;
    let refused = false;
    const recorder = async () => {
      while (!refused && next < script.scenes.length) {
        const index = next++;
        const text = script.scenes[index].narration.trim();
        try {
          if (text) recorded[index] = await recordScene(text, model);
        } catch (error) {
          refused = true;
          if (!(error instanceof GeminiSpeechError)) throw error;
          lastCode = error.code;
          return;
        }
        ready += 1;
        if (text) await onScene(ready);
      }
    };
    await Promise.all(Array.from({ length: SCENES_AT_ONCE }, recorder));
    if (!refused) return recorded;
  }
  logWarning("A Phoenix film was made without its voice", {
    labels: { event: "chatgpt_connector_film_voice_missing", code: lastCode },
  });
  return null;
}
