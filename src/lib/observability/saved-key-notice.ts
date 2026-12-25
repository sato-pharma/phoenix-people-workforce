// One Telegram when a key he saved is in use on both the website and the background worker (owner, 25 Dec 2026:
// "Add that message"). The rules and the wording are pure, in saved-key-notice-rules.ts; this file is the IO.
//
// Each of the two services records its keys' fingerprints once, when it starts. The worker alone then looks once a
// minute: two small rows, and the two public addresses only while something has changed.
//
// TELEGRAM ONLY, NEVER EMAIL, on the technical-health audience the new-error message uses, retargeted or silenced
// from /admin/notification-recipients (operator-watch-channel-guard.ts stops the failed-Telegram fallback).
//
// He is told first and it is remembered second. The idempotency key is the two start times and the names, so a failed
// save, or an old and a new worker overlapping for a minute, cannot send the same message twice.

import { createHash } from "node:crypto";

import { systemDeployment } from "@/config/system-settings";
import { resolveNotificationPersonRecipients } from "@/lib/notifications/role-recipients";
import { createSystemNotification } from "@/lib/notifications/system";
import { logInfo, logWarning } from "@/lib/observability/log";
import {
  decideSavedKeyNotice,
  fingerprintSavedKeys,
  savedKeyNoticeRefusal,
  savedKeyService,
  savedKeysNeedALook,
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

let started = false;

export function startSavedKeyNotice(): { reason?: string; started: boolean } {
  if (started) return { reason: "already started", started: false };
  const refusal = savedKeyNoticeRefusal(process.env);
  if (refusal) return { reason: refusal, started: false };
  started = true;

  const service = savedKeyService(process.env);
  let recorded = false;
  let busy = false;
  let lastProblem = "";
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      if (!recorded) {
        await recordSavedKeys();
        recorded = true;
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

/** Leaves this process's own fingerprints. What he was last told about (`announced`) is never touched here. */
export async function recordSavedKeys(env: Record<string, string | undefined> = process.env): Promise<void> {
  const service = savedKeyService(env);
  if (!service) return;
  const { error } = await getSupabaseAdmin()
    .from(TABLE)
    .upsert({ fingerprints: fingerprintSavedKeys(env), recorded_at: new Date().toISOString(), service, started_at: processStartedAt() }, { onConflict: "service" });
  if (error) throw new Error(`the saved keys' fingerprints could not be recorded: ${error.message}`);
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

  const [website, worker] = savedKeysNeedALook(rows)
    ? await Promise.all([startTimeAt(systemDeployment.productionUrl), startTimeAt(`https://${process.env.RAILWAY_PUBLIC_DOMAIN ?? ""}`)])
    : [null, null];
  const decision = decideSavedKeyNotice(rows, { website, worker }, nowMs);
  if (decision.kind === "nothing" || decision.kind === "wait") return;
  if (decision.kind === "learn") return remember(rows.filter((row) => decision.services.includes(row.service)));

  const people = await tell(rows, decision.title, decision.lines, decision.names);
  await remember(rows);
  logInfo("a saved key is in use", { context: { names: decision.names, people }, labels: { event: "saved_key_notice" } });
}

async function startTimeAt(address: string): Promise<string | null> {
  try {
    const response = await fetch(`${address}/api/healthz`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    if (!response.ok) return null;
    const { startedAt } = (await response.json()) as { startedAt?: unknown };
    return typeof startedAt === "string" ? startedAt : null;
  } catch {
    return null;
  }
}

async function remember(rows: ServiceKeys[]): Promise<void> {
  for (const row of rows) {
    const { error } = await getSupabaseAdmin().from(TABLE).update({ announced: row.fingerprints }).eq("service", row.service);
    if (error) throw new Error(`what he was told about the saved keys could not be stored: ${error.message}`);
  }
}

/** How many people it went to. Throws when the audience could not be read, so the next minute tries again. */
async function tell(rows: ServiceKeys[], title: string, lines: string[], names: string[]): Promise<number> {
  const { recipients, warnings } = await resolveNotificationPersonRecipients(AUDIENCE_KEY, "Saved key notice recipients");
  // Only the people a Telegram can reach, as the new-error message does.
  const reachable = recipients.filter((recipient) => recipient.hasTelegram !== false);
  if (reachable.length === 0 && warnings.length > 0) throw new Error(warnings[0]);

  const moment = createHash("sha256")
    .update(JSON.stringify([rows.map((row) => [row.service, row.startedAt]).sort(), names]))
    .digest("hex")
    .slice(0, 24);
  await Promise.all(
    reachable.map((recipient) =>
      createSystemNotification({
        actionUrl: SCREEN_URL,
        actorId: "saved-key-notice",
        channels: ["telegram"],
        eventType: "saved_key_in_use",
        message: lines.join("\n\n"),
        metadata: { idempotencyKey: `saved-key-in-use:${moment}:${recipient.hrId}` },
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
  return reachable.length;
}
