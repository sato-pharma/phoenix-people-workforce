// Clinical Trials — who is told, and of what (owner, 2026-12-23: "bell for product manager group product manager
// and marketing manager"). The bell only: no email, no Telegram, no push. The weekly read calls this once its
// trials are stored; `trialNews` says what counts, and each person hears of one event of one trial once, ever.

import { createAccessContext, type PhoenixRole } from "@/lib/auth/permissions";
import { todayInCairo } from "@/lib/date-only";
import { hrIdForStorage } from "@/lib/hr-id";
import { withoutDepartedHrIds } from "@/lib/notifications/role-recipients";
import { createSystemNotificationForRecipients } from "@/lib/notifications/system";
import { logError, logStructured } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { statusLabel, trialNews, type TrialNews } from "./rules";
import { listStoredTrials, listWatches, ownProductWatchIds } from "./service";
import type { StoredTrial, TrialWatch } from "./types";

const PAGE_PATH = "/employee-portals/clinical-trials";
export const TOLD_ROLES: PhoenixRole[] = ["Product Manager", "Group Product Manager", "Marketing Manager"];
const KEY_CHUNK = 100;
const NAMED_SITES = 2;

/** Null means every product: a Product Manager and a Group Product Manager answer for some of them. */
export type TrialListener = {
  hrId: string;
  watchIds: ReadonlySet<string> | null;
  /** May change the names, so is asked once to check them. */
  confirms: boolean;
};

export type TrialNotice = { eventType: string; hrId: string; key: string; link: string; message: string; title: string };

function headline(news: TrialNews, trial: StoredTrial): string {
  if (news === "new_in_egypt") return "New trial in Egypt with our ingredient";
  if (news === "started_in_egypt") return "A trial with our ingredient has started in Egypt";
  if (news === "results") return "Results are out for a trial with our ingredient";
  return trial.status === "SUSPENDED" ? "A trial with our ingredient is on hold" : "A trial with our ingredient has stopped";
}

function sentence(label: string, text: string | null): string {
  return text ? `${label}${text.replace(/[.\s]+$/, "")}.` : "";
}

function trialMessage(trial: StoredTrial): string {
  const sites = trial.egyptSites.slice(0, NAMED_SITES).join("; ");
  const more = trial.egyptSites.length - NAMED_SITES;
  return [
    sentence("", trial.title),
    sentence("Run by ", trial.sponsor),
    sentence("Led by ", trial.leadResearcher),
    sentence("In Egypt: ", sites && more > 0 ? `${sites} and ${more} more` : sites),
    sentence("Status: ", statusLabel(trial.status)),
    sentence("Reason given: ", trial.stopReason),
  ]
    .filter(Boolean)
    .join(" ");
}

/** Every notice due today, before asking who has already had it. Pure. */
export function trialNoticesFor(input: {
  trials: readonly StoredTrial[];
  watches: readonly TrialWatch[];
  listeners: readonly TrialListener[];
  todayIso: string;
}): TrialNotice[] {
  const followed = new Map(input.watches.filter((watch) => watch.active).map((watch) => [watch.id, watch.productName]));
  const notices: TrialNotice[] = [];
  for (const trial of input.trials) {
    const ours = trial.matches.filter((match) => match.kind === "ingredient" && followed.has(match.watchId)).map((match) => match.watchId);
    if (ours.length === 0) continue;
    for (const news of trialNews(trial, input.todayIso)) {
      // A trial can be put on hold and later end for good: two stops, two notices.
      const event = news === "stopped" ? `${news}:${trial.status}` : news;
      for (const { hrId, watchIds } of input.listeners) {
        const theirs = ours.filter((id) => !watchIds || watchIds.has(id));
        if (theirs.length === 0) continue;
        notices.push({
          eventType: "trial_news",
          hrId,
          key: `clinical-trials:${trial.nctId}:${event}:${hrId}`,
          link: `${PAGE_PATH}?product=all&status=all&q=${trial.nctId}`,
          message: trialMessage(trial),
          title: `${headline(news, trial)}: ${theirs.map((id) => followed.get(id)!).sort().join(", ")}`,
        });
      }
    }
  }
  // Asked once, ever, and only of somebody who can change the names of that product.
  for (const { confirms, hrId, watchIds } of input.listeners) {
    const unconfirmed = input.watches.filter((watch) => watch.active && watch.confirmedAt === null && (!watchIds || watchIds.has(watch.id))).length;
    if (!confirms || unconfirmed === 0) continue;
    notices.push({
      eventType: "confirm_names",
      hrId,
      key: `clinical-trials:confirm-names:${hrId}`,
      link: `${PAGE_PATH}#what-we-follow`,
      message: `Phoenix looks up trials by the ingredient and the diseases written for each product, and ${unconfirmed} ${unconfirmed === 1 ? "product is" : "products are"} not confirmed yet. Under What we follow, press Confirm where the names are right, or Edit to correct them.`,
      title: "Check the names Phoenix looks up for our products",
    });
  }
  return notices;
}

/** The people in these roles who still work here, each with the products they answer for. Market Watch asks it too. */
export async function readListeners(watches: readonly TrialWatch[], roles: readonly PhoenixRole[] = TOLD_ROLES): Promise<(TrialListener & { role: string })[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("app_auth_users")
    .select("login_id, hr_id, role")
    .in("role", [...roles])
    .eq("is_active", true)
    .eq("is_test_persona", false);
  if (error) throw error;
  const logins = new Map<string, { login_id: string; role: string }>();
  for (const row of (data ?? []) as { login_id: string; hr_id: string | null; role: string }[]) {
    const hrId = hrIdForStorage(row.hr_id)?.trim().toUpperCase();
    if (hrId) logins.set(hrId, row);
  }
  const warnings: string[] = [];
  const present = await withoutDepartedHrIds([...logins.keys()], "Clinical trials", warnings);
  if (warnings.length > 0) logStructured("WARNING", "Clinical trials could not check who has left", { error: warnings.join("; "), labels: { event: "clinical_trials_departed_check" } });
  const active = watches.filter((watch) => watch.active);
  return Promise.all(
    present.map(async (hrId) => {
      const { login_id: loginId, role } = logins.get(hrId)!;
      return { confirms: role !== "Product Manager", hrId, role, watchIds: await ownProductWatchIds(createAccessContext({ hrId, loginId, role, source: "system" }), active) };
    }),
  );
}

/** The bell lists the stored notice itself, so one that is stored has been told. */
export async function alreadyTold(keys: readonly string[]): Promise<Set<string>> {
  const told = new Set<string>();
  for (let at = 0; at < keys.length; at += KEY_CHUNK) {
    const { data, error } = await getSupabaseAdmin().from("notification_events").select("event_key").in("event_key", keys.slice(at, at + KEY_CHUNK));
    if (error) throw error;
    for (const row of (data ?? []) as { event_key: string }[]) told.add(row.event_key);
  }
  return told;
}

/** Rings the bell for everything new. One notice that fails is logged and tried again next week; the rest go. */
export async function tellClinicalTrialsNews(options: { dryRun?: boolean; todayIso?: string } = {}): Promise<{ failed: number; notices: TrialNotice[] }> {
  const [watches, trials] = await Promise.all([listWatches(), listStoredTrials()]);
  const due = trialNoticesFor({ listeners: await readListeners(watches), todayIso: options.todayIso ?? todayInCairo(), trials, watches });
  const told = await alreadyTold(due.map((notice) => notice.key));
  const notices = due.filter((notice) => !told.has(notice.key));
  if (options.dryRun) return { failed: 0, notices };
  let failed = 0;
  for (const notice of notices) {
    try {
      await createSystemNotificationForRecipients(
        {
          actionUrl: notice.link,
          category: "general",
          channels: ["in_app"],
          eventType: notice.eventType,
          message: notice.message,
          metadata: { idempotencyKey: notice.key },
          module: "clinical_trials",
          title: notice.title,
        },
        [notice.hrId],
      );
    } catch (error) {
      failed += 1;
      logError("A Clinical Trials notice was not stored", { error, labels: { event: "clinical_trials_notice_failed" } });
    }
  }
  return { failed, notices };
}
