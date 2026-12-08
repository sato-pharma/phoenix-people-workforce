import assert from "node:assert/strict";

import {
  SUPPORT_SEND_ATTEMPTS,
  SUPPORT_SEND_BUDGET_MS,
  SUPPORT_SEND_MAX_WAIT_MS,
  SUPPORT_SEND_PAUSES_MS,
  answerSupportBotTap,
  sendSupportBotMessage,
  sendSupportBotTyping,
} from "../src/lib/support-bot/telegram-api.ts";

// ─────────────────────────────────────────────────────────────────────────
// A MESSAGE TELEGRAM REFUSED OR DID NOT ANSWER IS OFFERED AGAIN.
//
// Owner, 8 Dec 2026: "make Phoenix Support retry a reply that Telegram refused or timed out". That night five
// of the bot's replies to him were tried ONCE and lost: two "Too Many Requests: retry after 5", three that ran
// out of the 8 seconds. The ticket showed each reply; his Telegram showed nothing.
//
// What is held here:
//   • "too many requests" is waited out for as long as Telegram itself asked, then tried again;
//   • no answer at all (ran out of time, or unreachable) is tried again;
//   • a fault of Telegram's own (any 5xx) is tried again — he added it the same day: "make Phoenix Support
//     retry a Telegram server error too";
//   • the same message is sent each time, buttons included;
//   • it stops: three tries at most, a wait Telegram asks for past ten seconds ends it at once, and no new
//     try begins once the message has been worked on for eighteen seconds;
//   • every other answer is tried ONCE, as before: a person who blocked the bot, a chat that does not exist
//     and a wrong or missing key — the same answer would come back;
//   • "typing" and the answer to a tap stay one try: nobody waits for them;
//   • the one log line a retry writes names no chat and none of the words.
// Nothing here reaches Telegram and nothing sleeps: the door, the pause and the clock are handed in.
// ─────────────────────────────────────────────────────────────────────────

const SUPPORT_KEY = "test-only-support-bot-key";
const CHAT = "777000111";
const WORDS = "Your ticket is closed.";
const ENV_NAMES = ["TELEGRAM_SEND_TIMEOUT_MS", "TELEGRAM_SUPPORT_BOT_TOKEN"] as const;

type Answer =
  | { body: unknown; status: number }
  /** An answer that is not JSON at all: the page a gateway in front of Telegram serves. */
  | { page: string; status: number }
  /** The connection failed before any answer. */
  | "unreachable"
  /** Nothing comes back until the sender's own deadline cuts the request. */
  | "never_answers"
  /** A request that took `ms` of the clock and was then cut, without making the test wait. */
  | { ranOutAfterMs: number };

type Trial = {
  bodies: Array<Record<string, unknown>>;
  calls: string[];
  lines: string[];
  waits: number[];
};

const SENT = { body: { ok: true, result: { message_id: 4242 } }, status: 200 } as const;
const tooMany = (seconds: number | null, words = `Too Many Requests: retry after ${seconds}`) => ({
  body: { description: words, error_code: 429, ok: false, ...(seconds === null ? {} : { parameters: { retry_after: seconds } }) },
  status: 429,
});
const refused = (status: number, description: string) => ({ body: { description, error_code: status, ok: false }, status });

/**
 * One run against a Telegram that gives `answers` in order (the last one repeats). The clock moves only when
 * the sender pauses or a request is said to have taken time.
 */
async function against<T>(answers: Answer[], run: (deps: { fetchImpl: typeof fetch; now: () => number; wait: (ms: number) => Promise<void> }) => Promise<T>, env: Partial<Record<(typeof ENV_NAMES)[number], string>> = {}) {
  const processEnv = process.env as Record<string, string | undefined>;
  const saved = Object.fromEntries(ENV_NAMES.map((name) => [name, processEnv[name]]));
  const savedLog = console.log;
  const trial: Trial = { bodies: [], calls: [], lines: [], waits: [] };
  let clock = 1_000_000;
  processEnv.TELEGRAM_SUPPORT_BOT_TOKEN = SUPPORT_KEY;
  delete processEnv.TELEGRAM_SEND_TIMEOUT_MS;
  for (const name of ENV_NAMES) if (name in env) processEnv[name] = env[name];
  if (env.TELEGRAM_SUPPORT_BOT_TOKEN === "") delete processEnv.TELEGRAM_SUPPORT_BOT_TOKEN;
  console.log = (...parts: unknown[]) => void trial.lines.push(parts.map(String).join(" "));

  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    trial.calls.push(String(input).replace(SUPPORT_KEY, "[key]"));
    trial.bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
    const answer = answers[Math.min(trial.calls.length, answers.length) - 1];
    if (answer === "unreachable") throw new TypeError("fetch failed");
    if (answer === "never_answers") {
      return await new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("This operation was aborted"), { name: "AbortError" })));
      });
    }
    if ("ranOutAfterMs" in answer) {
      clock += answer.ranOutAfterMs;
      throw Object.assign(new Error("This operation was aborted"), { name: "AbortError" });
    }
    if ("page" in answer) return new Response(answer.page, { headers: { "content-type": "text/html" }, status: answer.status });
    return new Response(JSON.stringify(answer.body), { headers: { "content-type": "application/json" }, status: answer.status });
  }) as typeof fetch;

  try {
    const result = await run({
      fetchImpl,
      now: () => clock,
      wait: async (ms) => {
        trial.waits.push(ms);
        clock += ms;
      },
    });
    return { result, ...trial };
  } finally {
    console.log = savedLog;
    for (const name of ENV_NAMES) {
      if (saved[name] === undefined) delete processEnv[name];
      else processEnv[name] = saved[name];
    }
  }
}

const BUTTONS = [[{ data: "sb:new", kind: "tap" as const, label: "New issue" }]];
const send = (answers: Answer[], env: Partial<Record<(typeof ENV_NAMES)[number], string>> = {}) =>
  against(answers, (deps) => sendSupportBotMessage({ buttons: BUTTONS, chatId: CHAT, text: WORDS }, deps), env);

export async function runSupportBotSendRetryTests(): Promise<void> {
  // The limits themselves, so a later edit that loosens one is a change somebody has to make on purpose.
  assert.equal(SUPPORT_SEND_ATTEMPTS, 3);
  assert.deepEqual([...SUPPORT_SEND_PAUSES_MS], [1_000, 2_000]);
  assert.equal(SUPPORT_SEND_MAX_WAIT_MS, 10_000);
  assert.equal(SUPPORT_SEND_BUDGET_MS, 18_000);

  // 0. A message Telegram takes the first time is sent once, with no pause and no log line.
  {
    const { calls, lines, result, waits } = await send([SENT]);
    assert.deepEqual(result, { messageId: "4242", ok: true });
    assert.equal(calls.length, 1, "a message that went through is not sent again");
    assert.deepEqual(waits, []);
    assert.deepEqual(lines, [], "a first-time send writes no log line");
  }

  // 1. 🔴 The night of 8 Dec: "Too Many Requests: retry after 5". Waited out for Telegram's own five seconds
  //    (and a margin), then sent — the SAME message, buttons included.
  {
    const { bodies, calls, lines, result, waits } = await send([tooMany(5), SENT]);
    assert.deepEqual(result, { messageId: "4242", ok: true }, "🔴 a reply Telegram asked to wait for is delivered on the next try");
    assert.equal(calls.length, 2);
    assert.deepEqual(waits, [5_250], "the pause is the one Telegram asked for, never shorter");
    assert.deepEqual(bodies[1], bodies[0], "the second try carries the same chat, words and buttons");
    assert.equal(bodies[0].chat_id, CHAT);
    assert.equal(bodies[0].text, WORDS);
    assert.deepEqual(bodies[0].reply_markup, { inline_keyboard: [[{ callback_data: "sb:new", text: "New issue" }]] });
    assert.ok(calls.every((url) => url.endsWith("/sendMessage")));

    // The one line a retry writes: the count and the kind of failure, and nobody's chat or words.
    assert.equal(lines.length, 1, "one log line for a message that needed a second try");
    const line = JSON.parse(lines[0]) as { labels: Record<string, string>; severity: string };
    assert.equal(line.severity, "INFO");
    assert.deepEqual(
      { attempts: line.labels.attempts, event: line.labels.event, outcome: line.labels.outcome, reason: line.labels.reason },
      { attempts: "2", event: "support_bot_send_retried", outcome: "sent", reason: "asked_to_wait" },
    );
    for (const secret of [CHAT, WORDS, SUPPORT_KEY]) assert.ok(!lines[0].includes(secret), "the log line names no chat, no words and no key");
  }

  // 2. Telegram's wait read from its sentence when the number field is missing; and a second refusal is
  //    waited out too, so three tries can deliver.
  {
    const { calls, result, waits } = await send([tooMany(null, "Too Many Requests: retry after 3"), tooMany(2), SENT]);
    assert.equal(result.ok, true);
    assert.equal(calls.length, 3);
    assert.deepEqual(waits, [3_250, 2_250]);
  }

  // 3. 🔴 The other half of that night: no answer inside the sender's own deadline. The request is really cut
  //    by the deadline here (25 ms instead of 8 s), then tried again after the short pause.
  {
    const { calls, result, waits } = await send(["never_answers", SENT], { TELEGRAM_SEND_TIMEOUT_MS: "25" });
    assert.deepEqual(result, { messageId: "4242", ok: true }, "🔴 a reply that ran out of time is delivered on the next try");
    assert.equal(calls.length, 2);
    assert.deepEqual(waits, [1_000]);
  }

  // 4. Telegram unreachable twice, then there: the third try delivers, after 1 s and then 2 s.
  {
    const { calls, lines, result, waits } = await send(["unreachable", "unreachable", SENT]);
    assert.equal(result.ok, true);
    assert.equal(calls.length, 3);
    assert.deepEqual(waits, [1_000, 2_000]);
    assert.equal((JSON.parse(lines[0]) as { labels: Record<string, string> }).labels.reason, "unreachable");
  }

  // 5. It stops. A Telegram that never becomes reachable is asked three times and no more, and the failure is
  //    still reported as a failure, with a WARNING line. The same for one that keeps asking to wait.
  {
    const { calls, lines, result, waits } = await send(["unreachable"]);
    assert.deepEqual(result, { error: "Telegram sendMessage is unavailable.", mayPass: true, ok: false }, "a message nobody could deliver is still reported as not sent, and as one worth offering again later");
    assert.equal(calls.length, SUPPORT_SEND_ATTEMPTS, "three tries, never more");
    assert.deepEqual(waits, [1_000, 2_000]);
    const line = JSON.parse(lines[0]) as { labels: Record<string, string>; severity: string };
    assert.equal(line.severity, "WARNING");
    assert.deepEqual({ attempts: line.labels.attempts, outcome: line.labels.outcome, reason: line.labels.reason }, { attempts: "3", outcome: "gave_up", reason: "unreachable" });

    const asked = await send([tooMany(1)]);
    assert.deepEqual(asked.result, { error: "Too Many Requests: retry after 1", mayPass: true, ok: false });
    assert.equal(asked.calls.length, SUPPORT_SEND_ATTEMPTS, "three tries, never more, when Telegram keeps asking to wait");
    assert.deepEqual(asked.waits, [1_250, 1_250]);
  }

  // 6. 🔴 The time limit. Two tries that each ran the whole 8 seconds end the message: a third would begin
  //    19 seconds in, past the 18. So one dead Telegram costs a message 17 seconds, not 27.
  {
    const { calls, result, waits } = await send([{ ranOutAfterMs: 8_000 }]);
    assert.deepEqual(result, { error: "Telegram sendMessage timed out.", mayPass: true, ok: false });
    assert.equal(calls.length, 2, "🔴 no third try once the message has been worked on past the limit");
    assert.deepEqual(waits, [1_000]);
  }

  // 7. A wait Telegram asks for past ten seconds is not waited inside one turn, and trying sooner than it
  //    asked would only be refused again: one try, Telegram's own words kept. Twelve seconds is chosen because
  //    it is past the ten and still inside the eighteen: only the ten-second rule can stop it.
  {
    const { calls, lines, result, waits } = await send([tooMany(12), SENT]);
    assert.deepEqual(result, { error: "Too Many Requests: retry after 12", mayPass: true, ok: false }, "a wait too long for this sending is still one that passes: the message is worth offering again later");
    assert.equal(calls.length, 1, "🔴 a wait past ten seconds ends the tries at once");
    assert.deepEqual(waits, []);
    assert.deepEqual(lines, []);
    // Ten seconds less the margin is still waited out.
    const short = await send([tooMany(9), SENT]);
    assert.equal(short.result.ok, true);
    assert.deepEqual(short.waits, [9_250]);
  }

  // 8. Every other answer is tried ONCE, as before — the door after it is open here, so a retry would show as
  //    a second call and a delivered message. These are answers that would only come back the same.
  for (const [status, words] of [
    [403, "Forbidden: bot was blocked by the user"],
    [400, "Bad Request: chat not found"],
    [401, "Unauthorized"],
    [404, "Not Found"],
  ] as const) {
    const { calls, result, waits } = await send([refused(status, words), SENT]);
    assert.deepEqual(result, { error: words, ok: false }, `a ${status} is reported as it is, and never as one that may pass: the same answer would come back an hour later too`);
    assert.equal(calls.length, 1, `🔴 a ${status} is never tried again`);
    assert.deepEqual(waits, []);
  }

  // 8b. 🔴 A fault of Telegram's own is tried again (owner, 8 Dec 2026: "make Phoenix Support retry a Telegram
  //     server error too"). Every 5xx counts, at both ends of the range, after the same short pauses as a
  //     silence, and the log line names it as its own kind of failure.
  for (const [status, words] of [
    [500, "Internal Server Error"],
    [502, "Bad Gateway"],
    [503, "Service Unavailable"],
    [504, "Gateway Timeout"],
    [599, "Network Connect Timeout Error"],
  ] as const) {
    const { bodies, calls, lines, result, waits } = await send([refused(status, words), SENT]);
    assert.deepEqual(result, { messageId: "4242", ok: true }, `🔴 a reply Telegram answered ${status} is delivered on the next try`);
    assert.equal(calls.length, 2);
    assert.deepEqual(waits, [1_000], "a fault of Telegram's own is tried again after the short pause");
    assert.deepEqual(bodies[1], bodies[0], "the second try carries the same chat, words and buttons");
    const line = JSON.parse(lines[0]) as { labels: Record<string, string>; severity: string };
    assert.equal(line.severity, "INFO");
    assert.deepEqual({ attempts: line.labels.attempts, outcome: line.labels.outcome, reason: line.labels.reason }, { attempts: "2", outcome: "sent", reason: "server_fault" });
  }
  {
    // The page a gateway serves is not JSON and names no reason: it is still a 502, and still tried again.
    const gateway = await send([{ page: "<html><body><h1>502 Bad Gateway</h1></body></html>", status: 502 }, SENT]);
    assert.equal(gateway.result.ok, true, "a gateway's own error page is tried again like any 5xx");
    assert.equal(gateway.calls.length, 2);

    // It stops: a Telegram that stays faulty is asked three times and no more, and its own words are kept.
    const broken = await send([refused(500, "Internal Server Error")]);
    assert.deepEqual(broken.result, { error: "Internal Server Error", mayPass: true, ok: false }, "a message a faulty Telegram never took is still reported as not sent");
    assert.equal(broken.calls.length, SUPPORT_SEND_ATTEMPTS, "three tries, never more, while Telegram stays faulty");
    assert.deepEqual(broken.waits, [1_000, 2_000]);
    const line = JSON.parse(broken.lines[0]) as { labels: Record<string, string>; severity: string };
    assert.equal(line.severity, "WARNING");
    assert.deepEqual({ attempts: line.labels.attempts, outcome: line.labels.outcome, reason: line.labels.reason }, { attempts: "3", outcome: "gave_up", reason: "server_fault" });

    // A fault that names its own wait is given that wait, and one past ten seconds ends the tries, as for 429.
    const faultAsking = (seconds: number) => ({ body: { description: "Service Unavailable", error_code: 503, ok: false, parameters: { retry_after: seconds } }, status: 503 });
    const named = await send([faultAsking(4), SENT]);
    assert.equal(named.result.ok, true);
    assert.deepEqual(named.waits, [4_250], "the pause is the one Telegram asked for, on a fault too");
    const long = await send([faultAsking(12), SENT]);
    assert.equal(long.result.ok, false);
    assert.equal(long.calls.length, 1, "a wait past ten seconds ends the tries at once, on a fault too");

    // Two faults that each took the whole 8 seconds to come back end the message, as two silences do.
    let spent = 0;
    const late = await against([refused(503, "Service Unavailable")], (deps) =>
      sendSupportBotMessage(
        { buttons: BUTTONS, chatId: CHAT, text: WORDS },
        {
          fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
            const response = await deps.fetchImpl(input, init);
            spent += 8_000;
            return response;
          }) as typeof fetch,
          now: () => deps.now() + spent,
          wait: deps.wait,
        },
      ),
    );
    assert.equal(late.result.ok, false);
    assert.equal(late.calls.length, 2, "🔴 no third try at a faulty Telegram once the message has been worked on past the limit");
  }

  // 9. No key on the server: nothing leaves, nothing is waited for.
  {
    const { calls, result, waits } = await send([SENT], { TELEGRAM_SUPPORT_BOT_TOKEN: "" });
    assert.equal(result.ok, false);
    assert.equal(calls.length, 0);
    assert.deepEqual(waits, []);
  }

  // 10. "typing" and the answer to a tap are one try each: nobody is waiting for either, and a turn must not
  //     spend seconds on them.
  {
    const typing = await against([tooMany(1), SENT], (deps) => sendSupportBotTyping(CHAT, deps));
    assert.equal(typing.calls.length, 1, "typing is never tried again");
    assert.deepEqual(typing.waits, []);
    const tap = await against(["unreachable", SENT], (deps) => answerSupportBotTap("tap-1", deps));
    assert.equal(tap.calls.length, 1, "the answer to a tap is never tried again");
    assert.deepEqual(tap.waits, []);
    const typingOnFault = await against([refused(503, "Service Unavailable"), SENT], (deps) => sendSupportBotTyping(CHAT, deps));
    assert.equal(typingOnFault.calls.length, 1, "typing is never tried again, on a fault of Telegram's own either");
    assert.deepEqual(typingOnFault.waits, []);
  }
}
