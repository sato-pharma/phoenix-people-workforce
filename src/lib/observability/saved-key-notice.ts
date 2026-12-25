// One Telegram when a key he saved is in use on both the website and the background worker (owner, 25 Dec 2026:
// "Add that message"). The rules and the wording are pure, in saved-key-notice-rules.ts; this file is the IO.
//
// Each of the two services records its keys' fingerprints once, when its own public address answers from it. The
// worker alone then reads the two small rows once a minute.
//
// 🔴 A COPY THAT NEVER TAKES TRAFFIC RECORDS NOTHING. It used to write at start-up, over the row of the copy still
// serving, and the two could then never be matched: he heard nothing at all about exactly the restart that failed.
//
// TELEGRAM ONLY, NEVER EMAIL, on the technical-health audience the new-error message uses, retargeted or silenced
// from /admin/notification-recipients (operator-watch-channel-guard.ts stops the failed-Telegram fallback).
//
// He is told first and it is remembered second, and only a send that FINISHED counts. A send that died half-way holds
// its idempotency key for good, so the next try signs a new one, three tries at most.

import { createHash } from "node:crypto";

import { resolveNotificationPersonRecipients } from "@/lib/notifications/role-recipients";
import { DELIVERY_IN_PROGRESS_REASON, createSystemNotification } from "@/lib/notifications/system";
import { logError, logInfo, logWarning } from "@/lib/observability/log";
import {
  decideSavedKeyNotice,
  fingerprintSavedKeys,
  isThisProcessAnswering,
  savedKeyNoticeRefusal,
  savedKeyService,
  type KeyService,
  type ServiceKeys,
} from "@/lib/observability/saved-key-notice-rules";
import { unrefTimer } from "@/lib/platform/in-process-host";
import { processStartedAt } from "@/lib/platform/process-start";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const TABLE = "service_key_fingerprints";
const AUDIENCE_KEY = "weekly_system_health_digest" as const;
const SCREEN_URL = "/admin/integrations";
const LOOK_EVERY_MS = 60_000;
const SEND_TRIES = 3;
/** Looks at its own address before it is said that this process never saw itself answer. */
const LOOKS_BEFORE_SAYING = 15;

let started = false;
/** Sends that did not finish, for the one message now being sent. */
let unfinished = { moment: "", tries: 0 };

export function startSavedKeyNotice(): { reason?: string; started: boolean } {
  if (started) return { reason: "already started", started: false };
  const refusal = savedKeyNoticeRefusal(process.env);
  if (refusal) return { reason: refusal, started: false };
  started = true;

  const service = savedKeyService(process.env);
  let recorded = false;
  let looks = 0;
  let busy = false;
  let lastProblem = "";
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      recorded ||= await recordSavedKeys();
      looks += 1;
      if (!recorded && looks === LOOKS_BEFORE_SAYING) {
        logWarning("this copy never answered on its public address, so its saved keys are not recorded", { labels: { event: "saved_key_notice_not_serving" } });
      }
      if (service === "worker") await lookAtSavedKeys();
      lastProblem = "";
    } catch (error) {
      // The next minute tries again. The same problem is said once, not once a minute.
      const problem = error instanceof Error ? error.message : "unknown";
      if (problem !== lastProblem) logWarning("saved-key notice failed", { error, labels: { event: "saved_key_notice_failed" } });
      lastProblem = problem;
    } finally {
      busy = false;
      if (recorded && service !== "worker") clearInterval(timer);
    }
  };
  const timer = setInterval(() => void tick(), LOOK_EVERY_MS);
  unrefTimer(timer);
  void tick();
  return { started: true };
}

/**
 * Leaves this process's own fingerprints, and answers whether it did: false while the public address is still answered
 * by another copy. What he was last told about (`announced`) is never touched here.
 */
export async function recordSavedKeys(env: Record<string, string | undefined> = process.env): Promise<boolean> {
  const service = savedKeyService(env);
  const startedAt = processStartedAt();
  if (!service || !isThisProcessAnswering(startedAt, await startTimeAt(env.RAILWAY_PUBLIC_DOMAIN))) return false;
  const { error } = await getSupabaseAdmin()
    .from(TABLE)
    .upsert({ fingerprints: fingerprintSavedKeys(env), recorded_at: new Date().toISOString(), service, started_at: startedAt }, { onConflict: "service" });
  if (error) throw new Error(`the saved keys' fingerprints could not be recorded: ${error.message}`);
  return true;
}

async function startTimeAt(domain: string | undefined): Promise<string | null> {
  if (!domain) return null;
  try {
    const response = await fetch(`https://${domain}/api/healthz`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    if (!response.ok) return null;
    const { startedAt } = (await response.json()) as { startedAt?: unknown };
    return typeof startedAt === "string" ? startedAt : null;
  } catch {
    return null;
  }
}

/** One look: read both rows, decide, and tell him at most once. */
export async function lookAtSavedKeys(nowMs: number = Date.now()): Promise<void> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("service, started_at, fingerprints, announced");
  if (error) throw new Error(`the saved keys' fingerprints could not be read: ${error.message}`);
  const rows: ServiceKeys[] = (data ?? []).map((row) => ({
    announced: row.announced as ServiceKeys["announced"],
    fingerprints: row.fingerprints as ServiceKeys["fingerprints"],
    service: row.service as KeyService,
    startedAt: String(row.started_at),
  }));

  const decision = decideSavedKeyNotice(rows, nowMs);
  if (decision.kind === "nothing" || decision.kind === "wait") return;
  if (decision.kind === "learn") return remember(rows.filter((row) => decision.services.includes(row.service)));

  const people = await tell(rows, decision.title, decision.lines, decision.names);
  await remember(rows);
  logInfo("a saved key is in use", { context: { names: decision.names, people }, labels: { event: "saved_key_notice" } });
}

async function remember(rows: ServiceKeys[]): Promise<void> {
  for (const row of rows) {
    const { error } = await getSupabaseAdmin().from(TABLE).update({ announced: row.fingerprints }).eq("service", row.service);
    if (error) throw new Error(`the announced saved keys could not be stored: ${error.message}`);
  }
}

/** How many people it was addressed to. Throws while a send has not finished, so the next minute tries again. */
async function tell(rows: ServiceKeys[], title: string, lines: string[], names: string[]): Promise<number> {
  const { recipients, warnings } = await resolveNotificationPersonRecipients(AUDIENCE_KEY, "Saved key notice recipients");
  // Only the people a Telegram can reach, as the new-error message does.
  const reachable = recipients.filter((recipient) => recipient.hasTelegram !== false);
  if (reachable.length === 0 && warnings.length > 0) throw new Error(warnings[0]);

  const moment = createHash("sha256")
    .update(JSON.stringify([rows.map((row) => [row.service, row.startedAt]).sort(), names]))
    .digest("hex")
    .slice(0, 24);
  if (unfinished.moment !== moment) unfinished = { moment, tries: 0 };

  try {
    const results = await Promise.all(
      reachable.map((recipient) =>
        createSystemNotification({
          actionUrl: SCREEN_URL,
          actorId: "saved-key-notice",
          channels: ["telegram"],
          eventType: "saved_key_in_use",
          message: lines.join("\n\n"),
          metadata: { idempotencyKey: `saved-key-in-use:${moment}:${unfinished.tries}:${recipient.hrId}` },
          // "system" is the module enabled for Telegram; an unknown module fails closed and drops the message.
          module: "system",
          priority: "high",
          recipientHrId: recipient.hrId,
          recipientUserId: recipient.userId,
          telegram: { ctaLabel: "Open Integrations", ctaUrl: SCREEN_URL },
          title,
        }),
      ),
    );
    if (results.some((result) => result.deliveries.some((delivery) => delivery.reason === DELIVERY_IN_PROGRESS_REASON))) {
      throw new Error("an earlier send of the saved-key message has not finished");
    }
  } catch (error) {
    unfinished.tries += 1;
    if (unfinished.tries < SEND_TRIES) throw error;
    // Three tries is the limit: a send whose own record cannot be written would otherwise repeat every minute. The
    // error log's own Telegram says that this one was given up.
    logError("The saved-key message could not be sent", { context: { names }, error, labels: { event: "saved_key_notice_given_up" } });
  }
  return reachable.length;
}
