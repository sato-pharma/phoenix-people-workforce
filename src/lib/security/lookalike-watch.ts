import { todayInCairo } from "@/lib/date-only";
import { createSystemNotification } from "@/lib/notifications/system";
import { resolveSuperAdminRecipients } from "@/lib/private-calendar/notify-admin";
import { mapWithConcurrency } from "@/lib/reconciliation/concurrency";
import { COMPANY_DOMAIN, lookalikeNames, lookalikeNotice, type Lookalike } from "@/lib/security/lookalike-domains";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const TABLE = "lookalike_domains";
/** Two public name services, asked over the web with no key. The second is asked only when the first fails. */
export const NAME_SERVICES = ["https://dns.google/resolve", "https://cloudflare-dns.com/dns-query"] as const;
/** The registry of .com and .net: the only two endings whose registration day is read. */
export const REGISTRY = "https://rdap.verisign.com";
const AT_ONCE = 12;
/** A few names always go unanswered. Past this share of them, the week was not really looked at. */
const UNREAD_SHARE = 0.1;

type Row = { domain: string; first_seen_at: string; mail_since: string | null; registered_on: string | null; told_at: string | null };

export type LookalikeCheck = {
  detail: string;
  /** Registered today and not on the list before. */
  fresh: string[];
  /** On the list before, and able to receive email only since today. */
  gainedEmail: string[];
  outcome: "fail" | "success";
  /** How many people were told. */
  told: number;
};

type Answer = { Answer?: { data?: string; type?: number }[]; Status?: number };

const NS = 2;
const MX = 15;

/** What a name service says about one name, or null when neither of the two would answer. */
async function ask(name: string, type: "MX" | "NS", fetchImpl: typeof fetch): Promise<Answer | null> {
  for (const service of NAME_SERVICES) {
    try {
      const response = await fetchImpl(`${service}?name=${name}&type=${type}`, {
        cache: "no-store",
        headers: { accept: "application/dns-json" },
        signal: AbortSignal.timeout(5_000),
      });
      const answer = response.ok ? ((await response.json()) as Answer) : null;
      // 0 is an answer and 3 is "no such name". Anything else is a server that could not say.
      if (answer?.Status === 0 || answer?.Status === 3) return answer;
    } catch {
      // The other service is asked next.
    }
  }
  return null;
}

/** Asked by its name servers, not its website: an address bought only to send email has no website. */
async function isRegistered(name: string, fetchImpl: typeof fetch): Promise<boolean | null> {
  const answer = await ask(name, "NS", fetchImpl);
  return answer ? Boolean(answer.Answer?.some((record) => record.type === NS)) : null;
}

async function receivesEmail(name: string, fetchImpl: typeof fetch): Promise<boolean | null> {
  const answer = await ask(name, "MX", fetchImpl);
  // "0 ." is how an address says it takes no email at all.
  return answer ? Boolean(answer.Answer?.some((record) => record.type === MX && !/^\d+\s+\.$/.test(record.data ?? ""))) : null;
}

async function registeredOn(name: string, fetchImpl: typeof fetch): Promise<string | null> {
  const ending = /^[^.]+\.(com|net)$/.exec(name)?.[1];
  if (!ending) return null;
  try {
    const response = await fetchImpl(`${REGISTRY}/${ending}/v1/domain/${name}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return null;
    const { events } = (await response.json()) as { events?: { eventAction?: string; eventDate?: string }[] };
    const day = events?.find((event) => event.eventAction === "registration")?.eventDate?.slice(0, 10);
    return day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
  } catch {
    return null;
  }
}

async function listKnown(): Promise<Row[]> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("domain, first_seen_at, mail_since, registered_on, told_at");
  if (error) throw error;
  return (data ?? []) as Row[];
}

/**
 * The weekly check. Adds each new address to the list, tells the Super Admin once, and does nothing else:
 * it never writes to an address or its owner. A dry run reads and answers, and writes and tells nothing.
 */
export async function checkLookalikeDomains(options: { dryRun?: boolean; fetchImpl?: typeof fetch; now?: Date } = {}): Promise<LookalikeCheck> {
  const now = options.now ?? new Date();
  const fetchImpl = options.fetchImpl ?? fetch;

  // Our own address is the control. A service that cannot find it would call every lookalike free too.
  if ((await isRegistered(COMPANY_DOMAIN, fetchImpl)) !== true) {
    const told = options.dryRun ? 0 : await tellUntold(now);
    return { detail: `Nothing checked: the name services could not find ${COMPANY_DOMAIN} itself.`, fresh: [], gainedEmail: [], outcome: "fail", told };
  }

  const known = new Map((await listKnown()).map((row) => [row.domain, row] as const));
  const names = [...new Set([...lookalikeNames(), ...known.keys()])];
  const seen = await mapWithConcurrency(names, AT_ONCE, async (domain) => {
    const registered = await isRegistered(domain, fetchImpl);
    return { domain, mail: registered ? await receivesEmail(domain, fetchImpl) : registered, registered };
  });

  const registered = seen.filter((one) => one.registered);
  const fresh = registered.filter((one) => !known.has(one.domain));
  const gained = registered.filter((one) => one.mail && known.has(one.domain) && !known.get(one.domain)!.mail_since);
  const unread = seen.filter((one) => one.registered === null).map((one) => one.domain);

  let told = 0;
  if (!options.dryRun) {
    const at = now.toISOString();
    const table = () => getSupabaseAdmin().from(TABLE);
    if (fresh.length > 0) {
      const rows = await mapWithConcurrency(fresh, AT_ONCE, async ({ domain, mail }) => ({
        domain,
        first_seen_at: at,
        last_seen_at: at,
        mail_since: mail ? at : null,
        registered_on: await registeredOn(domain, fetchImpl),
      }));
      const { error } = await table().insert(rows);
      if (error) throw error;
    }
    for (const { domain, mail, registered: exists } of seen) {
      const row = known.get(domain);
      if (!row || exists === null) continue;
      const change = {
        ...(exists ? { last_seen_at: at } : {}),
        ...(mail && !row.mail_since ? { mail_since: at, told_at: null } : {}),
        // Email switched off, or the address given up: if it comes back able to receive email, he hears of it again.
        ...(mail === false && row.mail_since ? { mail_since: null } : {}),
      };
      if (Object.keys(change).length === 0) continue;
      const { error } = await table().update(change).eq("domain", domain);
      if (error) throw error;
    }
    told = await tellUntold(now);
  }

  const blind = unread.length > names.length * UNREAD_SHARE;
  return {
    detail: [
      `${names.length} names asked, ${registered.length} registered, ${fresh.length} new${fresh.length > 0 ? ` (${fresh.map((one) => one.domain).join(", ")})` : ""}.`,
      ...(unread.length > 0 ? [`${unread.length} not answered: ${unread.slice(0, 5).join(", ")}${unread.length > 5 ? " and more" : ""}.`] : []),
    ].join(" "),
    fresh: fresh.map((one) => one.domain),
    gainedEmail: gained.map((one) => one.domain),
    outcome: blind ? "fail" : "success",
    told,
  };
}

/** One notice for everything not told yet, so a notice that failed goes out the next week. */
async function tellUntold(now: Date): Promise<number> {
  const untold = (await listKnown()).filter((row) => !row.told_at).sort((a, b) => a.domain.localeCompare(b.domain));
  if (untold.length === 0) return 0;
  const recipients = await resolveSuperAdminRecipients();
  if (recipients.length === 0) throw new Error("A new lookalike address has nobody to tell: no active Super Admin was found.");

  const domains = untold.map((row) => row.domain);
  const { message, title } = lookalikeNotice(
    untold.map((row): Lookalike => ({ domain: row.domain, firstSeenAt: row.first_seen_at, mailSince: row.mail_since, registeredOn: row.registered_on })),
  );
  await Promise.all(
    recipients.map(({ hrId }) =>
      createSystemNotification({
        actionUrl: "/admin/integrations",
        actorId: "lookalike-watch",
        // Never email: operator-watch-channel-guard.ts holds the same rule when Telegram fails.
        channels: ["in_app", "telegram", "push"],
        eventType: "lookalike_domain_found",
        message,
        metadata: { idempotencyKey: `lookalike-domains:${todayInCairo(now)}:${domains.join(",")}:${hrId}` },
        module: "system",
        priority: "normal",
        recipientHrId: hrId,
        telegram: { ctaLabel: "Open Integrations", ctaUrl: "/admin/integrations" },
        title,
      }),
    ),
  );
  const { error } = await getSupabaseAdmin().from(TABLE).update({ told_at: now.toISOString() }).in("domain", domains);
  if (error) throw error;
  return recipients.length;
}

