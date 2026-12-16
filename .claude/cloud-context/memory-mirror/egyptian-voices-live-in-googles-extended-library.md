---
name: egyptian-voices-live-in-googles-extended-library
description: "For an Egyptian Arabic voice use Google's 92 native ar-EG voices (GET /v1beta/voices), speaking in their own words; the owner rejected every OpenAI sample and Microsoft's Salma"
metadata:
  node_type: memory
  type: project
  originSessionId: 25761721-454c-4702-8a27-bd629d99f1ad
  modified: 2026-12-15T04:40:27.991Z
---

On 15 December 2026 the owner rejected three OpenAI voice samples (gpt-realtime-2.1-mini marin, gpt-audio-1.5 marin,
gpt-4o-mini-tts cedar) as obviously AI; he wants a voice people do not recognise as AI. On 20 November he had rejected
Microsoft's Salma ("Arabic but not Egyptian") and approved Google's Charon.

Google's 30 standard voices (Charon included) are listed as en-US. `GET /v1beta/voices?type=prebuilt&pageSize=1000`
(paged, 2,150 voices) also returns 92 with `language_code: "ar-EG"`, ids such as `ar-eg-techagent-12`. They worked on
`gemini-4-live` with the existing key; the docs say Gemini 3.8 TTS takes them too (not tested, free quota was used up).

**Why:** the first two rounds were spent on American voices reading Arabic before this list was found.

**How to apply:** start from the ar-EG list, give the direction in Egyptian Arabic, and let the voice say it in its own
words when the script allows. An AI listener is weak evidence (it preferred Charon); his ear decides. Five samples went
to him that day: techagent-12, concierge-4, assistant-11, training-9 and Charon.

**HIS PICK: voice 5, CHARON, on `gemini-3.8-live`** ("use voice 5 for the Phoenix films", 15 Dec 2026). Built in PR 1169
(`src/lib/ai/gemini-speech.ts`, `films/narration.ts`; rule in `.claude/rules/platform-ai.md`). The film server
(`phoenix-workforce-worker`) needs its own GEMINI_API_KEY reference or films have captions and no voice.

Live-model facts measured that day: the sound is all in at `generationComplete`; `turnComplete` waits until the speech
would have been played. Playing a recording to a second live line with `inputAudioTranscription` writes Egyptian down
better than Whisper, and `adaptationPhrases` must name the English words or it drops them. Groq's free plan allows only
100 Whisper requests a day for all of Phoenix (reps' voice-note stand-in included): never test against it in bulk.

Copying a real person needs a paid key, a 10-30 s recording and that person's recorded consent. See
[[production-gemini-key-is-the-free-plan-key]].
