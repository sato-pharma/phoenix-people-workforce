/**
 * AEGIS'S MESSAGES, SHOWN WHERE PEOPLE ALREADY ARE (owner, 22 Dec 2026: "من جوه Phoenix").
 *
 * AEGIS, the company's separate quality system, prepares at most one short message a person for a working
 * morning, and at once for harm to a patient, a recall and the last day of a report to the Authority. Each
 * says how many and by when, never what about. The notification drain asks AEGIS for them every five
 * minutes and puts each in the person's bell and on their phone: in-app and push, never e-mail, never
 * Telegram. Opening one goes through /aegis to that one message in AEGIS, after AEGIS's own sign-in.
 *
 * WHAT KEEPS IT SAFE
 *   - A message is told once: its key is its number and its moment in AEGIS, and the engine never delivers
 *     a key twice. A run that stopped half way is finished by the next: a channel that was claimed and never
 *     filled in is not "told", or harm to a patient would be lost to a restart.
 *   - It never holds the drain: it is the last step, asks for 8 seconds at most, starts no send after 20,
 *     and an AEGIS that is down costs nobody else's notice anything.
 *   - What is down cannot say so. After 15 minutes without an answer Phoenix tells the first administrator
 *     of AEGIS, an hour later the others, and all of them when it is back. An AEGIS that answers and has not
 *     looked at what waits for people for 15 minutes is as good as down, and is told the same way.
 *   - Only a person with an open Phoenix login is told anything. AEGIS names them by HR id; Phoenix looks
 *     them up itself. Something that cannot wait, for somebody with no login, is told to the administrators.
 *   - One person is shown 20 messages at most, whatever AEGIS sends: what cannot wait first, then the oldest.
 */
import { aegisMessagesToken, aegisOrigin } from "@/lib/aegis/config";
import { AegisFeedError, readAegisFeed, type AegisFeed, type AegisMessage } from "@/lib/aegis/feed";
import { loadAegisLink, saveAegisLink, type AegisLink } from "@/lib/aegis/link";
import { canonicalHrIdKey, hrIdAliasSources } from "@/lib/hr-id";
import { createSystemNotification, isOrphanedDeliveryClaim, ORPHANED_DELIVERY_CLAIM_REASON, type SystemNotificationResult } from "@/lib/notifications/system";
import { logError, logWarning } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/** How long AEGIS may be silent before its first administrator is told: longer than a restart, or a new version going live. */
export const AEGIS_TELL_FIRST_MS = 15 * 60_000;
/** An hour after that, the others. */
export const AEGIS_TELL_OTHERS_MS = AEGIS_TELL_FIRST_MS + 60 * 60_000;
/** AEGIS looks every minute and says when. Longer ago than this, it answers and tells nobody anything. */
export const AEGIS_LOOKS_WITHIN_MS = 15 * 60_000;
const ASLEEP = "answers, but does not look at what waits for people";
/** The most one person is shown out of one answer. AEGIS prepares one a day; more than this is a fault, or a stranger. */
export const AEGIS_MOST_A_PERSON = 20;
/** No send starts after this: the drain stops waiting for a step at 30 seconds. */
const SEND_FOR_MS = 20_000;
const AT_A_TIME = 4;
const CHUNK = 100;

type Notice = Parameters<typeof createSystemNotification>[0];

export type AegisMessagesDeps = {
  /** Phoenix's own HR id for each of these that has an open login, by the way AEGIS wrote it. */
  activeLogins: (hrIds: string[]) => Promise<Map<string, string>>;
  /** Of these notice keys, the ones already told in full, on both channels. A send that was cut half way is freed, to be sent again. */
  alreadyTold: (keys: string[]) => Promise<Set<string>>;
  load: () => Promise<AegisLink | null>;
  /** The name of each of these people, by the way AEGIS wrote their HR id. */
  names: (hrIds: string[]) => Promise<Map<string, string>>;
  now: () => number;
  /** Null while the link is not set up on this host. */
  read: (() => Promise<AegisFeed>) | null;
  save: (link: AegisLink) => Promise<void>;
  send: (notice: Notice) => Promise<SystemNotificationResult>;
};

export type AegisMessagesResult = {
  failed: number;
  /** Written for somebody with no open Phoenix login. */
  noLogin: number;
  sent: number;
  status: "off" | "down" | "ok";
  /** Not reached in the time this run had; the next one goes on. */
  waiting: number;
};

const NOTHING: AegisMessagesResult = { failed: 0, noLogin: 0, sent: 0, status: "off", waiting: 0 };

export const aegisMessageKey = (message: Pick<AegisMessage, "at" | "id">) => `aegis:message:${message.id}:${message.at}`;

const inChunks = <T>(items: T[]): T[][] => Array.from({ length: Math.ceil(items.length / CHUNK) }, (_, i) => items.slice(i * CHUNK, (i + 1) * CHUNK));

/** Each of these as it may be stored: in capitals, and under an old spelling. */
const spellings = (hrIds: string[]) => Array.from(new Set(hrIds.flatMap((hrId) => [hrId, canonicalHrIdKey(hrId) ?? hrId, ...hrIdAliasSources(hrId)]).map((hrId) => hrId.trim().toUpperCase())));

async function readActiveLogins(hrIds: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (const chunk of inChunks(spellings(hrIds))) {
    const { data, error } = await getSupabaseAdmin().from("app_auth_users").select("hr_id,is_test_persona").eq("is_active", true).in("hr_id", chunk);
    if (error) throw error;
    for (const row of (data ?? []) as Array<{ hr_id: string | null; is_test_persona?: boolean | null }>) {
      const key = canonicalHrIdKey(row.hr_id);
      if (key && row.hr_id && row.is_test_persona !== true) found.set(key, row.hr_id);
    }
  }
  return found;
}

async function readNames(hrIds: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (const chunk of inChunks(spellings(hrIds))) {
    const { data, error } = await getSupabaseAdmin().from("employees").select("hr_id,full_name").in("hr_id", chunk);
    if (error) throw error;
    for (const row of (data ?? []) as Array<{ full_name: string | null; hr_id: string | null }>) {
      const key = canonicalHrIdKey(row.hr_id);
      if (key && row.full_name) found.set(key, row.full_name);
    }
  }
  return found;
}

type DeliveryRow = { channel: string; created_at?: string | null; id: number | string; last_error?: string | null; metadata?: { push?: unknown } | null; notification_event_id: number | string; status: string; updated_at?: string | null };

/** Claimed by a send that ended before it wrote what became of it: nothing left to send again with, so nobody was told. */
const wasCut = (row: DeliveryRow) => (row.status === "pending" && !row.metadata?.push) || (row.status === "skipped" && row.last_error === ORPHANED_DELIVERY_CLAIM_REASON);

async function readAlreadyTold(keys: string[]): Promise<Set<string>> {
  const told = new Set<string>();
  for (const chunk of inChunks(keys)) {
    const events = await getSupabaseAdmin().from("notification_events").select("id,event_key").in("event_key", chunk);
    if (events.error) throw events.error;
    const keyOf = new Map(((events.data ?? []) as Array<{ event_key: string; id: number | string }>).map((row) => [String(row.id), row.event_key]));
    if (keyOf.size === 0) continue;
    const deliveries = await getSupabaseAdmin()
      .from("notification_deliveries")
      .select("id,notification_event_id,channel,status,metadata,last_error,created_at,updated_at")
      .in("notification_event_id", Array.from(keyOf.keys()));
    if (deliveries.error) throw deliveries.error;
    const channels = new Map<string, Set<string>>();
    for (const row of (deliveries.data ?? []) as DeliveryRow[]) {
      const id = String(row.notification_event_id);
      // One that may still be on its way counts as told until the next run looks again.
      if (wasCut(row) && isOrphanedDeliveryClaim(row, Date.now())) {
        const freed = await getSupabaseAdmin().from("notification_deliveries").delete().eq("id", row.id).eq("status", row.status);
        if (freed.error) throw freed.error;
        continue;
      }
      channels.set(id, (channels.get(id) ?? new Set()).add(row.channel));
    }
    for (const [id, has] of channels) if (has.has("in_app") && has.has("push")) told.add(keyOf.get(id)!);
  }
  return told;
}

export function aegisMessagesDeps(env: Record<string, string | undefined> = process.env): AegisMessagesDeps {
  const origin = aegisOrigin(env);
  const token = aegisMessagesToken(env);
  return {
    activeLogins: readActiveLogins,
    alreadyTold: readAlreadyTold,
    load: loadAegisLink,
    names: readNames,
    now: Date.now,
    read: origin && token ? () => readAegisFeed({ origin, token }) : null,
    save: saveAegisLink,
    send: createSystemNotification,
  };
}

const cairoClock = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", hour: "2-digit", hour12: false, minute: "2-digit", month: "short", timeZone: "Africa/Cairo" }).format(new Date(iso));

const cairoDay = (at: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date(at));

/** True when at least one channel took it, or will. */
const reached = (result: SystemNotificationResult) => result.deliveries.some((d) => d.status === "sent" || d.status === "pending" || d.reason === "Delivery already sent.");

async function tellDown(deps: AegisMessagesDeps, link: AegisLink & { downSince: string }, hrId: string): Promise<boolean> {
  const since = `Since ${cairoClock(link.downSince)}, AEGIS ${link.downWhy ?? "has not answered"}.`;
  const asleep = link.downWhy === ASLEEP;
  return reached(
    await deps.send({
      actionUrl: "/aegis",
      actorId: "aegis-link",
      channels: ["in_app", "push"],
      eventType: "link_down",
      message: `${since} ${asleep ? "Nobody is told anything, harm to a patient included, until its server is looked at." : "Its messages, and the page where people choose their password, wait until it answers."}`,
      metadata: { idempotencyKey: `aegis:down:${link.downSince}:${hrId}` },
      module: "aegis",
      priority: "high",
      recipientHrId: hrId,
      title: asleep ? "AEGIS tells nobody what waits" : "AEGIS is not answering",
    }),
  );
}

async function tellBack(deps: AegisMessagesDeps, link: AegisLink): Promise<void> {
  if (!link.downSince) return;
  for (const hrId of link.told) {
    await deps.send({
      actionUrl: "/aegis",
      actorId: "aegis-link",
      channels: ["in_app", "push"],
      eventType: "link_back",
      message: `AEGIS works again. It had not since ${cairoClock(link.downSince)}. What waited is on its way.`,
      metadata: { idempotencyKey: `aegis:back:${link.downSince}:${hrId}` },
      module: "aegis",
      priority: "normal",
      recipientHrId: hrId,
      title: "AEGIS is back",
    });
  }
}

/** It did not answer, or answers asleep: since when is kept, and its administrators are told, each once. */
async function whileDown(deps: AegisMessagesDeps, link: AegisLink | null, why: string, now: number, since = new Date(now).toISOString()): Promise<void> {
  // Nothing known of the last time: nothing to compare with, and nobody known to tell.
  if (!link) return;
  const downSince = link.downSince ?? since;
  const next = { ...link, downSince, downWhy: why, told: [...link.told] };
  // Kept before anyone is told: the key of the notice carries this moment, so it must be the same one next time.
  await deps.save(next);
  const silent = now - Date.parse(downSince);
  if (silent < AEGIS_TELL_FIRST_MS || next.admins.length === 0) return;
  const has = await deps.activeLogins(next.admins);
  const waiting = next.admins.flatMap((admin) => has.get(canonicalHrIdKey(admin) ?? "") ?? []).filter((hrId) => !next.told.includes(hrId));
  const before = next.told.length;
  for (const hrId of waiting) {
    // The first whom a notice reaches; the others an hour later.
    if (next.told.length > 0 && silent < AEGIS_TELL_OTHERS_MS) break;
    if (await tellDown(deps, next, hrId)) next.told.push(hrId);
  }
  if (next.told.length > before) {
    await deps.save(next);
    if (before === 0) logError("AEGIS is not answering Phoenix", { context: { downSince, why }, labels: { event: "aegis_link_down" } });
  }
}

async function sendMessage(deps: AegisMessagesDeps, message: AegisMessage, hrId: string): Promise<void> {
  await deps.send({
    actionUrl: `/aegis?m=${message.id}`,
    actorId: "aegis",
    channels: ["in_app", "push"],
    eventType: message.urgent ? "message_urgent" : "message",
    message: message.text,
    metadata: { aegisMessage: message.id, idempotencyKey: aegisMessageKey(message) },
    module: "aegis",
    priority: message.urgent ? "high" : "normal",
    recipientHrId: hrId,
    title: message.title,
  });
}

/**
 * Something did not reach the person it was for: AEGIS's administrators are told here, each once. Best-effort, and
 * the next run goes on: the key of the notice is asked about before it is sent.
 */
async function tellUnreached(deps: AegisMessagesDeps, admins: string[], key: string, message: string): Promise<void> {
  try {
    const has = await deps.activeLogins(admins);
    const logins = admins.flatMap((admin) => has.get(canonicalHrIdKey(admin) ?? "") ?? []);
    if (logins.length === 0) logError("AEGIS has no administrator with a Phoenix login to tell", { context: { key }, labels: { event: "aegis_no_admin_login" } });
    const keyFor = (hrId: string) => `aegis:unreached:${key}:${hrId}`;
    const told = await deps.alreadyTold(logins.map(keyFor));
    for (const hrId of logins.filter((login) => !told.has(keyFor(login)))) {
      await deps.send({
        actionUrl: "/aegis",
        actorId: "aegis-link",
        channels: ["in_app", "push"],
        eventType: "message_unreached",
        message,
        metadata: { idempotencyKey: keyFor(hrId) },
        module: "aegis",
        priority: "high",
        recipientHrId: hrId,
        title: "AEGIS could not reach somebody",
      });
    }
  } catch (error) {
    logError("The administrators of AEGIS could not be told", { context: { key }, error, labels: { event: "aegis_unreached_untold" } });
  }
}

/** What cannot wait first, then the oldest, and no more than a person can read. */
function inOrder(messages: AegisMessage[]): AegisMessage[] {
  const each = new Map<string, number>();
  const kept = [...messages].sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.id - b.id).filter((message) => {
    const key = canonicalHrIdKey(message.hrId) ?? "";
    each.set(key, (each.get(key) ?? 0) + 1);
    return each.get(key)! <= AEGIS_MOST_A_PERSON;
  });
  if (kept.length < messages.length) logWarning("AEGIS sent one person more messages than anybody is shown", { context: { leftOut: messages.length - kept.length }, labels: { event: "aegis_messages_over" } });
  return kept;
}

/** Since when it answers and looks at nothing, or null while it looks. */
function asleepSince(feed: AegisFeed): string | null {
  if (!feed.lookedAt) return feed.at;
  return Date.parse(feed.at) - Date.parse(feed.lookedAt) > AEGIS_LOOKS_WITHIN_MS ? feed.lookedAt : null;
}

/** It answered: whom it is open to is kept, and whoever was told that it was down is told that it is back. A row that cannot be written holds no message. */
async function heardFrom(deps: AegisMessagesDeps, link: AegisLink, feed: AegisFeed, at: number): Promise<void> {
  const heard = { ...link, admins: feed.admins, lastAnswerAt: new Date(at).toISOString(), people: feed.people };
  try {
    if (link.told.length) {
      // Kept before the notices, so the page knows whom AEGIS is open to even if one of them fails; "down since" goes only after them.
      await deps.save(heard);
      await tellBack(deps, link);
    }
    await deps.save({ ...heard, downSince: null, downWhy: null, told: [] });
  } catch (error) {
    logWarning("The link to AEGIS could not be written", { error, labels: { event: "aegis_link_unwritten" } });
  }
}

export async function runAegisMessages(deps: AegisMessagesDeps = aegisMessagesDeps()): Promise<AegisMessagesResult> {
  if (!deps.read) return NOTHING;
  const startedAt = deps.now();
  const link = await deps.load();
  let feed: AegisFeed;
  try {
    feed = await deps.read();
  } catch (error) {
    const why = error instanceof AegisFeedError ? error.why : "has not answered";
    logWarning("AEGIS gave Phoenix no messages", { error, labels: { event: "aegis_feed_failed" } });
    await whileDown(deps, link, why, deps.now());
    return { ...NOTHING, status: "down" };
  }
  const asleep = asleepSince(feed);
  if (link && asleep) {
    logWarning("AEGIS answers and does not look at what waits", { context: { since: asleep }, labels: { event: "aegis_asleep" } });
    const known = { ...link, admins: feed.admins, lastAnswerAt: new Date(startedAt).toISOString(), people: feed.people };
    await whileDown(deps, known, ASLEEP, startedAt, asleep).catch((error: unknown) => logWarning("The link to AEGIS could not be written", { error, labels: { event: "aegis_link_unwritten" } }));
  } else if (link) await heardFrom(deps, link, feed, startedAt);

  if (feed.refused > 0) {
    logWarning("AEGIS sent lines Phoenix does not accept", { context: { refused: feed.refused }, labels: { event: "aegis_feed_lines_refused" } });
    await tellUnreached(deps, feed.admins, `refused:${cairoDay(startedAt)}`, "AEGIS sent Phoenix something that is not in the shape the two agreed, and Phoenix left it out. Somebody may not have been told what waits for them. AEGIS needs looking at.");
  }

  const result: AegisMessagesResult = { ...NOTHING, status: "ok" };
  if (feed.messages.length === 0) return result;
  const shown = inOrder(feed.messages);
  const told = await deps.alreadyTold(shown.map(aegisMessageKey));
  const toTell = shown.filter((message) => !told.has(aegisMessageKey(message)));
  if (toTell.length === 0) return result;
  const logins = await deps.activeLogins(toTell.map((message) => message.hrId));

  const line = toTell.values();
  const unreached: AegisMessage[] = [];
  let done = 0;
  await Promise.all(
    Array.from({ length: AT_A_TIME }, async () => {
      while (deps.now() - startedAt < SEND_FOR_MS) {
        const next = line.next();
        if (next.done) return;
        done += 1;
        const hrId = logins.get(canonicalHrIdKey(next.value.hrId) ?? "");
        if (!hrId) {
          result.noLogin += 1;
          if (next.value.urgent) unreached.push(next.value);
          continue;
        }
        try {
          await sendMessage(deps, next.value, hrId);
          result.sent += 1;
        } catch (error) {
          result.failed += 1;
          logError("A message of AEGIS could not be shown", { context: { message: next.value.id }, error, labels: { event: "aegis_message_failed" } });
        }
      }
    }),
  );
  result.waiting = toTell.length - done;
  if (unreached.length > 0) {
    const names = await deps.names(unreached.map((message) => message.hrId)).catch(() => new Map<string, string>());
    for (const message of unreached) {
      if (deps.now() - startedAt >= SEND_FOR_MS) break;
      const who = names.get(canonicalHrIdKey(message.hrId) ?? "") ?? "Somebody Phoenix does not know";
      await tellUnreached(deps, feed.admins, `${message.id}:${message.at}`, `${who} has something in AEGIS that cannot wait, and has no open Phoenix login, so no phone rang. Call them, or let somebody else take it.`);
    }
  }
  return result;
}
