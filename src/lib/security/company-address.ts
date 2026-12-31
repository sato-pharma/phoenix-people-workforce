// satopharma.com itself: the day it runs out, and whether the registry has switched it off (31 Dec 2026).
// Every company email address, the website and Phoenix hang on this one name, and nothing said when it ends.
// The registry says so in the open, so the weekly address check (lookalike-watch.ts) asks it.

import { formatDateOnly, todayInCairo } from "@/lib/date-only";
import { createSystemNotification } from "@/lib/notifications/system";
import { resolveSuperAdminRecipients } from "@/lib/private-calendar/notify-admin";
import { COMPANY_DOMAIN } from "@/lib/security/lookalike-domains";

/** The registry of .com and .net: the only two endings it can be asked about. */
export const REGISTRY = "https://rdap.verisign.com";
/** The registry last changed the name on 28 July 2026, 29 days before its end day: a renewed year stays silent. */
export const WARN_FROM_DAYS = 28;
const DAY_MS = 86_400_000;

export type RegistryEntry = {
  endsOn: string | null;
  registeredOn: string | null;
  /** The company the name is registered through, as the registry writes it. */
  seller: string | null;
  status: string[];
};

type RegistryAnswer = {
  entities?: { roles?: string[]; vcardArray?: [string, [string, unknown, string, unknown][]] }[];
  events?: { eventAction?: string; eventDate?: string }[];
  status?: string[];
};

/** What the registry says about one .com or .net name, or null when it did not say. */
export async function readRegistry(name: string, fetchImpl: typeof fetch): Promise<RegistryEntry | null> {
  const ending = /^[^.]+\.(com|net)$/.exec(name)?.[1];
  if (!ending) return null;
  try {
    const response = await fetchImpl(`${REGISTRY}/${ending}/v1/domain/${name}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return null;
    const { entities, events, status } = (await response.json()) as RegistryAnswer;
    const day = (action: string) => {
      const value = events?.find((event) => event.eventAction === action)?.eventDate?.slice(0, 10);
      return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
    };
    const seller = entities?.find((entity) => entity.roles?.includes("registrar"))?.vcardArray?.[1]?.find(([field]) => field === "fn")?.[3];
    return {
      endsOn: day("expiration"),
      registeredOn: day("registration"),
      seller: typeof seller === "string" && seller.trim() ? seller.trim() : null,
      status: status ?? [],
    };
  } catch {
    return null;
  }
}

function headline(entry: RegistryEntry, today: string): string | null {
  // After the end day the registry adds a year by itself and takes it back later, so these words come before the day.
  const says = (...words: string[]) => entry.status.some((status) => words.includes(status));
  if (says("redemption period", "pending delete")) return `${COMPANY_DOMAIN} is being given up by the registry`;
  if (says("client hold", "server hold")) return `${COMPANY_DOMAIN} has been switched off`;
  if (!entry.endsOn) return null;
  const days = Math.round((Date.parse(entry.endsOn) - Date.parse(today)) / DAY_MS);
  if (days > WARN_FROM_DAYS) return null;
  if (days < 0) return `${COMPANY_DOMAIN} has run out`;
  return days === 0 ? `${COMPANY_DOMAIN} runs out today` : `${COMPANY_DOMAIN} runs out in ${days} ${days === 1 ? "day" : "days"}`;
}

/** What he is told about our own address, or null while there is nothing to do. */
export function companyAddressNotice(entry: RegistryEntry, today: string): { message: string; title: string } | null {
  const title = headline(entry, today);
  if (!title) return null;
  const end = formatDateOnly(entry.endsOn, "en-GB", { day: "numeric", month: "long", year: "numeric" }, "");
  return {
    message: [
      end ? `The registry gives ${end} as its last day.` : "The registry gives no last day for it.",
      "Without it, company email, the website and Phoenix's own address stop working.",
      "Renew it with the company it was bought through.",
      ...(entry.seller ? [`The registry names ${entry.seller}`.replace(/\.?$/, ".")] : []),
    ].join(" "),
    title,
  };
}

export type CompanyAddressCheck = { detail: string; endsOn: string | null; ok: boolean; told: number };

/** Asked once a week. A warning is sent every week until the name is renewed, never by email. */
export async function checkCompanyAddress(options: { dryRun?: boolean; fetchImpl?: typeof fetch; now?: Date } = {}): Promise<CompanyAddressCheck> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const entry = (await readRegistry(COMPANY_DOMAIN, fetchImpl)) ?? (await readRegistry(COMPANY_DOMAIN, fetchImpl));
  if (!entry?.endsOn) return { detail: `The registry did not say when ${COMPANY_DOMAIN} runs out.`, endsOn: null, ok: false, told: 0 };

  const today = todayInCairo(options.now ?? new Date());
  const notice = companyAddressNotice(entry, today);
  const detail = `${notice ? notice.title : `${COMPANY_DOMAIN} is registered`} (last day ${entry.endsOn}).`;
  if (!notice || options.dryRun) return { detail, endsOn: entry.endsOn, ok: true, told: 0 };

  const recipients = await resolveSuperAdminRecipients();
  if (recipients.length === 0) throw new Error(`${notice.title}, and nobody could be told: no active Super Admin was found.`);
  await Promise.all(
    recipients.map(({ hrId }) =>
      createSystemNotification({
        actionUrl: "/admin/integrations",
        actorId: "company-address-watch",
        // Never email: operator-watch-channel-guard.ts holds the same rule when Telegram fails.
        channels: ["in_app", "telegram", "push"],
        eventType: "company_address_ending",
        message: notice.message,
        metadata: { idempotencyKey: `company-address:${today}:${hrId}` },
        module: "system",
        priority: "high",
        recipientHrId: hrId,
        telegram: { ctaLabel: "Open Integrations", ctaUrl: "/admin/integrations" },
        title: notice.title,
      }),
    ),
  );
  return { detail, endsOn: entry.endsOn, ok: true, told: recipients.length };
}
