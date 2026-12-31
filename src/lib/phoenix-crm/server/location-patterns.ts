/**
 * Phoenix CRM — the patterns: what several saves of one person say TOGETHER about where the phone was.
 *
 * Owner, 26 Dec 2026: *"enhance detecting"*. One position gives an app away only when the app writes something no phone
 * writes (fake-location-rules.ts). An app that moves its point a little, or a computer driving the phone, writes nothing of
 * the kind, and eight things still see it, most of them over several saves. They are found by one database function,
 * `phoenix_crm_find_location_patterns`, asked for one person after each of their saves.
 *
 * 🔴 EVIDENCE, NEVER A REFUSAL. Each was measured on every visit since 1 October 2026, the two heights on every one since a
 * phone's height was first kept on 26 December, and names nobody honest there. Yet a phone of a rare kind, or a borrowed one, can
 * explain it. So it refuses nothing, it decides nothing, and HR (the Super
 * Admin) alone is told and reads it, on Suspicious. No manager's copy has it, and the person never learns it exists.
 *
 * 🔴 IT NEVER COSTS ANYBODY A VISIT. It runs after the reply, it swallows every failure, and it answers nothing.
 *
 * Account and measurements: docs/phoenix-crm-fake-location.md, "The patterns".
 */

import { cairoDateTime12h } from "@/lib/format/cairo-datetime";
import { notFoundError } from "@/lib/http/api-errors";
import { phoenixCrmChannels } from "@/lib/notifications/phoenix-crm-channel-guard";
import { resolveHrIdsForRole } from "@/lib/notifications/role-recipients";
import { createSystemNotificationForRecipients } from "@/lib/notifications/system";
import { logError } from "@/lib/observability/log";
import { mapLink, metresInWords, STARTED_WORKING } from "@/lib/phoenix-crm/fake-location-notice";
import { ownTerritories, personKey, territoryName } from "@/lib/phoenix-crm/scope";
import { type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { numberOrNull } from "@/lib/phoenix-crm/server/db";
import { PHOENIX_CRM_NOTIFICATION_CATEGORY, PHOENIX_CRM_NOTIFICATION_MODULE } from "@/lib/phoenix-crm/server/notifications";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { SUSPICIOUS_VISITS_PATHS } from "@/lib/phoenix-crm/suspicious-paths";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

/** The table's own CHECK, in its order. */
export const LOCATION_PATTERNS = ["home_line", "held_point", "two_number_styles", "one_phone_two_people", "long_points", "still_readings", "made_up_height", "height_off_ground"] as const;
export type LocationPattern = (typeof LOCATION_PATTERNS)[number];

/** The function's own window. A pattern that stays away this long is news again when it returns. */
const WINDOW_DAYS = 14;
const COLUMNS = "id, rep_hr_id, pattern, other_hr_id, saves, days, first_at, last_at, detail, told_at";

type Found = {
  repHrId: string;
  pattern: LocationPattern;
  otherHrId: string;
  saves: number;
  days: number;
  firstAt: string;
  lastAt: string;
  detail: Row;
};

function toFound(row: Row): Found | null {
  const pattern = LOCATION_PATTERNS.find((entry) => entry === row.pattern);
  const saves = numberOrNull(row.saves);
  const days = numberOrNull(row.days);
  if (!pattern || typeof row.rep_hr_id !== "string" || typeof row.first_at !== "string" || typeof row.last_at !== "string" || saves === null || days === null) return null;
  const detail = row.detail && typeof row.detail === "object" ? (row.detail as Row) : {};
  return { repHrId: row.rep_hr_id, pattern, otherHrId: String(row.other_hr_id ?? ""), saves, days, firstAt: row.first_at, lastAt: row.last_at, detail };
}

const keyOf = (row: { repHrId: string; pattern: string; otherHrId: string }) => `${row.repHrId}|${row.pattern}|${row.otherHrId}`;

/** What each pattern is called. */
export const PATTERN_TITLE: Record<LocationPattern, string> = {
  home_line: "Far-apart positions from one home",
  held_point: "One exact point at different customers",
  two_number_styles: "One phone, two ways of writing a position",
  one_phone_two_people: "Visits saved from another person's phone",
  long_points: "Positions longer than an Android phone writes",
  still_readings: "A phone that gave one point, reading after reading",
  made_up_height: "One phone, two ways of writing a height",
  height_off_ground: "A height that does not match the ground",
};

/** What was seen and why it matters, in one or two sentences HR can read out. It speaks about the phone, never about the person. */
export function patternInWords(found: Pick<Found, "pattern" | "saves" | "detail">, other: string): string {
  const times = (one: string, many: string) => (found.saves === 1 ? `1 ${one}` : `${found.saves} ${many}`);
  switch (found.pattern) {
    case "home_line": {
      const far = numberOrNull(found.detail.farthest_metres);
      return `${times("save", "saves")} came through the home internet line this person signs in from at night, while the phone said it was more than 1 km from where it had been on the same line within three days${far === null ? "" : `, ${metresInWords(far)} at the most`}. One home line is in one building, so the positions cannot all be true.`;
    }
    case "held_point":
      return `${times("time", "times")} the phone gave exactly the same point, to the last digit, at two different customers within 100 minutes, with another claimed error each time. A phone that measures again lands on other digits.`;
    case "two_number_styles": {
      const ordinary = numberOrNull(found.detail.ordinary);
      return `${times("visit carries", "visits carry")} a position with more than eight decimals${ordinary === null ? "" : `, and ${ordinary} from the same phone ${ordinary === 1 ? "carries" : "carry"} an ordinary one`}. Most phones write their positions one way, and an app that makes them up writes another. A few honest phones do both, so it is a question to ask first.`;
    }
    case "one_phone_two_people":
      return `${times("visit was", "visits were")} saved from the phone ${other || "another person"} uses for their own. It can be a borrowed phone, so it is a question to ask first.`;
    case "long_points":
      return `${times("visit carries", "visits carry")} a position or an error with more decimals than Android writes, sent from Chrome on an Android phone. Android's own location service gives a place seven decimals and an error three, and an app that makes up a position writes more. A phone without Google's services can do it honestly, so ask to see the phone first.`;
    case "still_readings": {
      const readings = numberOrNull(found.detail.readings);
      return `${times("visit was", "visits were")} saved from a phone that gave one single point${readings === null ? " in every reading" : ` in up to ${readings} readings`}, one after another. A real phone moves a little with every reading, even on a desk. Nothing else about these saves names an app, so it is a question to ask first.`;
    }
    case "made_up_height": {
      const ordinary = numberOrNull(found.detail.ordinary);
      return `${times("visit carries", "visits carry")} a height written more finely than Android writes one${ordinary === null ? "" : `, and ${ordinary} from the same phone carry an ordinary one`}. Android keeps a height to about seven figures, and an app that makes up a position often writes fifteen. Of 2,858 visits from real Android phones, read when this was added, none carried one. A phone writes its heights one way, so ask to see this one first.`;
    }
    case "height_off_ground": {
      const off = numberOrNull(found.detail.farthest_metres);
      return `${times("visit gives", "visits give")} a height far from the ground there${off === null ? "" : `, ${metresInWords(off)} off at the most`}. The ground is what other people's phones read within about 1.5 km over the same days, and 99 real visits in 100 come within 30 m of it. A very high floor or a poor signal can explain one, so it is a question to ask first.`;
    }
  }
}

/** When it was seen. The counts are the window's own, never the whole history's. */
function seenInWords(found: Pick<Found, "days" | "firstAt" | "lastAt">): string {
  return `Counted over the ${WINDOW_DAYS} days before ${cairoDateTime12h(found.lastAt)}, on ${found.days} of them. First seen ${cairoDateTime12h(found.firstAt)}.`;
}

/** Is this address the home line the person signs in from at night? Unread is "no": it is only ever said when it is known. */
export async function isOwnHomeLine(hrId: string, address: string): Promise<boolean> {
  try {
    const { data, error } = await getSupabaseAdmin().rpc("phoenix_crm_is_home_line", { p_hr_id: hrId.toUpperCase(), p_address: address });
    return !error && data === true;
  } catch {
    return false;
  }
}

async function tellHr(found: Found, now: Date): Promise<void> {
  const [admins, names] = await Promise.all([
    resolveHrIdsForRole("Super Admin", "Phoenix CRM — a location pattern was found"),
    loadPeopleNames([found.repHrId, ...(found.otherHrId ? [found.otherHrId] : [])]),
  ]);
  const recipients = admins.hrIds.filter((hrId) => !hrId.startsWith("TEST-"));
  if (recipients.length === 0) return;
  await createSystemNotificationForRecipients(
    {
      actionUrl: SUSPICIOUS_VISITS_PATHS.admin,
      category: PHOENIX_CRM_NOTIFICATION_CATEGORY,
      channels: phoenixCrmChannels("location_pattern"),
      eventType: "location_pattern",
      message: `${patternInWords(found, nameOf(names, found.otherHrId, ""))}\n${seenInWords(found)}\nNothing was refused for it and nobody else is told.`,
      // No `subjectHrId`, for the reason in fake-location.ts: it would let the person's manager be copied.
      metadata: {
        aboutHrId: personKey(found.repHrId),
        // Two visits saved in the same second both find it new; the day in the key makes them one message.
        idempotencyKey: `phoenix_crm:location_pattern:${keyOf(found)}:${now.toISOString().slice(0, 10)}`,
      },
      module: PHOENIX_CRM_NOTIFICATION_MODULE,
      priority: "high",
      telegram: { ctaLabel: "Open Suspicious", ctaUrl: SUSPICIOUS_VISITS_PATHS.admin },
      title: `${PATTERN_TITLE[found.pattern]}: ${nameOf(names, found.repHrId, "Someone")}`,
    },
    recipients,
  );
}

/**
 * Look at this person's last 14 days again, now that one more save is in them, and keep what is found. HR is told once,
 * when a pattern is new or comes back after 14 days without it. Never throws and never answers.
 */
export async function watchLocationPatterns(hrId: string, now: Date = new Date()): Promise<void> {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.rpc("phoenix_crm_find_location_patterns", { p_hr_id: hrId });
    if (error) throw new Error(error.message);
    const found = ((data ?? []) as Row[]).map(toFound).filter((entry): entry is Found => entry !== null);
    if (found.length === 0) return;
    const { data: kept, error: unread } = await supabase
      .from("phoenix_crm_location_patterns")
      .select("rep_hr_id, pattern, other_hr_id, first_at, last_at, told_at")
      .in("rep_hr_id", [...new Set(found.map((entry) => entry.repHrId))]);
    // Unread is not "new": it would tell him again what he was told yesterday.
    if (unread) throw new Error(unread.message);
    const before = new Map(((kept ?? []) as Row[]).map((row) => [keyOf({ repHrId: String(row.rep_hr_id), pattern: String(row.pattern), otherHrId: String(row.other_hr_id ?? "") }), row]));
    const quietSince = now.getTime() - WINDOW_DAYS * 86_400_000;
    for (const entry of found) {
      const known = before.get(keyOf(entry));
      const firstAt = known && Date.parse(String(known.first_at)) < Date.parse(entry.firstAt) ? String(known.first_at) : entry.firstAt;
      const { data: row, error: unwritten } = await supabase
        .from("phoenix_crm_location_patterns")
        .upsert(
          { rep_hr_id: entry.repHrId, pattern: entry.pattern, other_hr_id: entry.otherHrId, saves: entry.saves, days: entry.days, first_at: firstAt, last_at: entry.lastAt, detail: entry.detail, updated_at: now.toISOString() },
          { onConflict: "rep_hr_id,pattern,other_hr_id" },
        )
        .select("id")
        .maybeSingle();
      if (unwritten || !row) throw new Error(unwritten?.message ?? "the pattern was not kept");
      const isNews = !known?.told_at || Date.parse(String(known.last_at)) < quietSince;
      if (!isNews) continue;
      await tellHr({ ...entry, firstAt }, now);
      // Marked after the message left, so one that failed is sent again by the next save.
      await supabase.from("phoenix_crm_location_patterns").update({ told_at: now.toISOString() }).eq("id", String((row as Row).id));
    }
  } catch (error) {
    logError("Phoenix CRM location patterns not looked at", { error, labels: { event: "phoenix_crm_location_patterns_failed" } });
  }
}

export type LocationPatternRow = {
  id: string;
  person: string;
  territory: string;
  title: string;
  said: string;
  seen: string;
  /** The latest few saves behind it, each with its map addresses. Empty where the count is the evidence. */
  examples: string[];
};

function examplesOf(found: Found, customerOf: (id: unknown, kind: unknown) => string): string[] {
  const rows = Array.isArray(found.detail.examples) ? (found.detail.examples as Row[]) : [];
  return rows.flatMap((row) => {
    const at = { lat: numberOrNull(row.lat), lon: numberOrNull(row.lon) };
    if (at.lat === null || at.lon === null || typeof row.at !== "string") return [];
    const here = mapLink({ lat: at.lat, lon: at.lon });
    if (found.pattern === "held_point") {
      return [`${cairoDateTime12h(row.at)}: ${customerOf(row.customer_id, "visit")}, ${numberOrNull(row.minutes) ?? 0} minutes after ${customerOf(row.customer_before, "visit")}. The same point, with an error of ${row.error_before} m and then ${row.error} m. ${here}`];
    }
    const height = numberOrNull(row.height);
    if (found.pattern === "made_up_height" && height !== null) return [`${cairoDateTime12h(row.at)}: ${customerOf(row.customer_id, "visit")}. The phone gave a height of ${height} m. ${here}`];
    const off = numberOrNull(row.off);
    if (found.pattern === "height_off_ground" && height !== null && off !== null) {
      return [`${cairoDateTime12h(row.at)}: ${customerOf(row.customer_id, "visit")}. The phone gave a height of ${height} m, ${metresInWords(Math.abs(off))} ${off > 0 ? "above" : "below"} what the phones of ${numberOrNull(row.people) ?? "several"} other people read nearby. ${here}`];
    }
    const before = { lat: numberOrNull(row.lat_before), lon: numberOrNull(row.lon_before) };
    if (found.pattern !== "home_line" || before.lat === null || before.lon === null || typeof row.before_at !== "string") return [];
    return [
      `${cairoDateTime12h(row.before_at)}: ${customerOf(row.customer_before, row.kind_before)}. ${mapLink({ lat: before.lat, lon: before.lon })} Then ${cairoDateTime12h(row.at)}: ${customerOf(row.customer_id, row.kind)}, ${metresInWords(numberOrNull(row.metres) ?? 0)} away. ${here}`,
    ];
  });
}

/** Every pattern on file, the latest first. HR's alone, and checked here as well as on the page: reading it IS the sensitive act. */
export async function loadLocationPatterns(viewer: PhoenixCrmViewer): Promise<LocationPatternRow[]> {
  if (!viewer.isSuperAdmin) throw notFoundError("Not found.");
  const supabase = getSupabaseAdmin();
  const rows = await fetchAllRows<Row>(() => supabase.from("phoenix_crm_location_patterns").select(COLUMNS).order("last_at", { ascending: false }), "id");
  const found = rows.flatMap((row) => {
    const entry = toFound(row);
    return entry ? [{ id: String(row.id), entry }] : [];
  });
  if (found.length === 0) return [];
  const customerIds = [...new Set(found.flatMap(({ entry }) => (Array.isArray(entry.detail.examples) ? (entry.detail.examples as Row[]) : []).flatMap((row) => [row.customer_id, row.customer_before])).filter((id): id is string => typeof id === "string"))];
  const [names, customers] = await Promise.all([
    loadPeopleNames(found.flatMap(({ entry }) => [entry.repHrId, ...(entry.otherHrId ? [entry.otherHrId] : [])])),
    customerIds.length > 0 ? supabase.from("phoenix_crm_customers").select("id, name").in("id", customerIds) : Promise.resolve({ data: [] }),
  ]);
  const customerNames = new Map(((customers.data ?? []) as Row[]).map((row) => [String(row.id), String(row.name ?? "")]));
  // An Arabic name inside an English sentence keeps its own direction, or the distance after it jumps to its other side.
  const customerOf = (id: unknown, kind: unknown) => {
    if (kind === "day_start") return STARTED_WORKING;
    const name = customerNames.get(String(id));
    return name ? `\u2068${name}\u2069` : "a customer whose name was not read";
  };
  return found.map(({ id, entry }) => {
    const territory = ownTerritories(viewer.org, entry.repHrId)[0];
    return {
      id,
      person: nameOf(names, entry.repHrId, "Name not found"),
      territory: territory ? territoryName(territory) : "",
      title: PATTERN_TITLE[entry.pattern],
      said: patternInWords(entry, nameOf(names, entry.otherHrId, "")),
      seen: seenInWords(entry),
      examples: examplesOf(entry, customerOf),
    };
  });
}
