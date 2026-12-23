import { addDaysToDateOnly, todayInCairo } from "@/lib/date-only";
import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { createSystemNotification } from "@/lib/notifications/system";
import { NON_CLAIMING_STATUSES } from "@/lib/outstation/duplicate-trip-guard";
import {
  agreedPrice,
  FUEL_PRICE_PAGES,
  fuelPriceNotice,
  fuelRateLines,
  samePrices,
  type FuelDecision,
  type FuelRateLine,
  type StoredFuelDecision,
} from "@/lib/outstation/fuel-price";
import { getOutstationPolicies } from "@/lib/outstation/service";
import type { OutstationPolicyRule } from "@/lib/outstation/types";
import { resolveSuperAdminRecipients } from "@/lib/private-calendar/notify-admin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const TABLE = "fuel_price_decisions";
const POLICY_PATH = "/admin/outstation/policy";
/**
 * A page has bad days, and on the morning of a change one page is ahead of the other. The check is broken only
 * once no price has been confirmed for this long.
 */
export const FUEL_PRICE_STALE_MS = 3 * 24 * 60 * 60 * 1000;
const FUEL_MONTHS = 3;

type DecisionRow = {
  confirmed_at: string | null;
  effective_on: string;
  petrol_80: number | string;
  petrol_92: number | string;
  petrol_95: number | string;
  told_at: string | null;
};

/** Every price decision Phoenix holds, newest first. */
export async function listFuelDecisions(): Promise<StoredFuelDecision[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .select("effective_on, petrol_80, petrol_92, petrol_95, confirmed_at, told_at")
    .order("effective_on", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as DecisionRow[]).map((row) => ({
    confirmedAt: row.confirmed_at,
    effectiveOn: row.effective_on,
    prices: { "80": Number(row.petrol_80), "92": Number(row.petrol_92), "95": Number(row.petrol_95) },
    toldAt: row.told_at,
  }));
}

/** The average month's car fuel by role, over the last three finished Cairo months. Refused trips do not count. */
async function readMonthlyFuelByRole(todayIso: string): Promise<Map<string, number>> {
  const monthStart = `${todayIso.slice(0, 7)}-01`;
  const [year, month] = monthStart.split("-").map(Number);
  const firstDay = new Date(Date.UTC(year, month - 1 - FUEL_MONTHS, 1)).toISOString().slice(0, 10);
  const { data, error } = await getSupabaseAdmin()
    .from("outstation_expense_requests")
    .select("employee_role, fuel_amount, status, trip_start_date")
    .gt("fuel_amount", 0)
    // A day early, because a Cairo day starts before the UTC one; the exact cut is below.
    .gte("trip_start_date", addDaysToDateOnly(firstDay, -1))
    .lt("trip_start_date", monthStart);
  if (error) throw error;
  const byRole = new Map<string, number>();
  for (const row of (data ?? []) as { employee_role: string; fuel_amount: number; status: string; trip_start_date: string }[]) {
    const day = todayInCairo(new Date(row.trip_start_date));
    if (day < firstDay || day >= monthStart || NON_CLAIMING_STATUSES.has(row.status)) continue;
    byRole.set(row.employee_role, (byRole.get(row.employee_role) ?? 0) + row.fuel_amount / FUEL_MONTHS);
  }
  return byRole;
}

/** What the card on Outstation Policy shows. Null when Phoenix holds no price yet. */
export type FuelPriceView = {
  confirmedAt: string | null;
  current: FuelDecision;
  lines: FuelRateLine[];
  stale: boolean;
};

export async function loadFuelPriceView(policies: readonly OutstationPolicyRule[], now: Date = new Date()): Promise<FuelPriceView | null> {
  const [decisions, monthlyFuelByRole] = await Promise.all([listFuelDecisions(), readMonthlyFuelByRole(todayInCairo(now))]);
  const current = decisions[0];
  if (!current) return null;
  return {
    confirmedAt: current.confirmedAt,
    current,
    lines: fuelRateLines({ decisions, monthlyFuelByRole, petrolNow: current.prices["92"], policies }),
    stale: isStale(current, now),
  };
}

function isStale(latest: StoredFuelDecision | undefined, now: Date): boolean {
  return !latest?.confirmedAt || now.getTime() - Date.parse(latest.confirmedAt) > FUEL_PRICE_STALE_MS;
}

export type FuelPriceCheck = {
  detail: string;
  outcome: "fail" | "success";
  /** changed: a new price was found today. same: nothing new. unread: today gave no price both pages agree on. */
  state: "changed" | "same" | "unread";
  /** How many people were told of a new price. */
  told: number;
};

async function readPage(name: string, url: string, fetchImpl: typeof fetch): Promise<string> {
  // It says what it is, not whose it is. Masrawy refuses a request that pretends to be a browser (403, 23 Dec 2026).
  const response = await fetchImpl(url, {
    cache: "no-store",
    headers: { accept: "text/html", "user-agent": "petrol-price-reader/1.0" },
    signal: AbortSignal.timeout(20_000),
  }).catch((error: unknown) => {
    throw new Error(`${name} did not answer (${describeThrown(error)})`);
  });
  if (!response.ok) throw new Error(`${name} answered ${response.status}`);
  return response.text();
}

/** What the pages say today against what Phoenix holds. Only a later date brings a new price in. */
async function readToday(latest: StoredFuelDecision | undefined, now: Date, fetchImpl: typeof fetch): Promise<{ decision: FuelDecision; isNew: boolean } | { reason: string }> {
  let pages: { banklive: string; masrawy: string };
  try {
    const [masrawy, banklive] = await Promise.all([
      readPage("Masrawy", FUEL_PRICE_PAGES.masrawy, fetchImpl),
      readPage("Banklive", FUEL_PRICE_PAGES.banklive, fetchImpl),
    ]);
    pages = { banklive, masrawy };
  } catch (error) {
    return { reason: error instanceof Error ? error.message : describeThrown(error) };
  }
  const read = agreedPrice(pages, todayInCairo(now));
  if ("reason" in read) return read;
  if (latest && samePrices(read.decision.prices, latest.prices)) return { decision: latest, isNew: false };
  if (latest && read.decision.effectiveOn <= latest.effectiveOn) {
    return { reason: `both pages show a new price, still dated ${read.decision.effectiveOn}` };
  }
  return { decision: read.decision, isNew: true };
}

async function storePrice({ decision, isNew }: { decision: FuelDecision; isNew: boolean }, now: Date): Promise<void> {
  const table = getSupabaseAdmin().from(TABLE);
  const confirmed_at = now.toISOString();
  const { error } = isNew
    ? await table.insert({
        confirmed_at,
        effective_on: decision.effectiveOn,
        petrol_80: decision.prices["80"],
        petrol_92: decision.prices["92"],
        petrol_95: decision.prices["95"],
      })
    : await table.update({ confirmed_at }).eq("effective_on", decision.effectiveOn);
  if (error) throw error;
}

/**
 * The daily check. Stores a new price, tells the Super Admin once, and leaves every rate alone. A dry run
 * reads and answers, and writes and tells nothing.
 */
export async function checkFuelPrice(options: { dryRun?: boolean; fetchImpl?: typeof fetch; now?: Date } = {}): Promise<FuelPriceCheck> {
  const now = options.now ?? new Date();
  const latest = (await listFuelDecisions())[0];
  const today = await readToday(latest, now, options.fetchImpl ?? fetch);

  let told = 0;
  if (!options.dryRun) {
    if ("decision" in today) await storePrice(today, now);
    told = await tellNewPrices(now);
  }
  if ("reason" in today) {
    return {
      detail: `No price today: ${today.reason}. Last confirmed ${latest?.confirmedAt ?? "never"}.`,
      outcome: isStale(latest, now) ? "fail" : "success",
      state: "unread",
      told,
    };
  }
  const { decision, isNew } = today;
  return {
    detail: `Petrol 92 is EGP ${decision.prices["92"].toFixed(2)} since ${decision.effectiveOn}${isNew ? ", a new price" : ""}.`,
    outcome: "success",
    state: isNew ? "changed" : "same",
    told,
  };
}

/** Tells the Super Admin of every price not told yet, so a notice that failed goes out the next morning. */
async function tellNewPrices(now: Date): Promise<number> {
  const decisions = await listFuelDecisions();
  const untold = decisions.filter((decision) => !decision.toldAt).reverse();
  if (untold.length === 0) return 0;

  const [policies, monthlyFuelByRole, recipients] = await Promise.all([
    getOutstationPolicies(),
    readMonthlyFuelByRole(todayInCairo(now)),
    resolveSuperAdminRecipients(),
  ]);
  if (recipients.length === 0) throw new Error("A new petrol price has nobody to tell: no active Super Admin was found.");

  for (const decision of untold) {
    const { message, title } = fuelPriceNotice({
      decision,
      lines: fuelRateLines({ decisions, monthlyFuelByRole, petrolNow: decision.prices["92"], policies }),
      previous: decisions.find((earlier) => earlier.effectiveOn < decision.effectiveOn) ?? null,
    });
    await Promise.all(
      recipients.map(({ hrId }) =>
        createSystemNotification({
          actionUrl: POLICY_PATH,
          actorId: "fuel-price-watch",
          // Never email: operator-watch-channel-guard.ts holds the same rule when Telegram fails.
          channels: ["in_app", "telegram", "push"],
          eventType: "fuel_price_changed",
          message,
          metadata: { idempotencyKey: `fuel-price:${decision.effectiveOn}:${hrId}` },
          module: "system",
          priority: "normal",
          recipientHrId: hrId,
          telegram: { ctaLabel: "Open Outstation Policy", ctaUrl: POLICY_PATH },
          title,
        }),
      ),
    );
    const { error } = await getSupabaseAdmin().from(TABLE).update({ told_at: now.toISOString() }).eq("effective_on", decision.effectiveOn);
    if (error) throw error;
  }
  return recipients.length;
}
