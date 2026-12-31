/**
 * The morning job that sends each new starter their login (owner, 31 Dec 2026). The rule and his words are in
 * `./starter-login-rules.ts`; the email is `sendPasswordSetupLink`, the same send the New Hire Accounts buttons use.
 */

import { isProductionRuntime, systemDeployment } from "@/config/system-settings";
import { sendPasswordSetupLink } from "@/lib/auth/password-setup";
import { pickDeliverableEmail } from "@/lib/email/email-safety";
import { namesByHrId } from "@/lib/employees/names-by-hr-id";
import { currentCairoDateOnlyIso, formatPhoenixLongDate } from "@/lib/i18n/format";
import { NEW_HIRE_ROLES, NEW_HIRE_SEND_ACTIONS } from "@/lib/new-hire-accounts/rules";
import {
  isDueForStarterLogin,
  STARTER_LOGIN_ACTOR,
  STARTER_LOGIN_MAX_PER_RUN,
  starterLoginMessage,
  starterLoginTitle,
  starterLoginWindow,
  type StarterLoginNews,
} from "@/lib/new-hire-accounts/starter-login-rules";
import { NEW_HIRE_MAILBOX_AUDIENCE, NEW_HIRE_MAILBOX_CHANNELS, NEW_HIRE_MAILBOX_MODULE } from "@/lib/new-hire-mailbox/messages";
import { resolveNotificationPersonRecipients } from "@/lib/notifications/role-recipients";
import { createSystemNotificationForRecipients, logNotificationSendFailure } from "@/lib/notifications/system";
import { logError, logInfo } from "@/lib/observability/log";
import { claimJobLease, newJobLeaseHolderId, type JobLeaseRpcClient } from "@/lib/platform/job-lease";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const LEASE_KEY = "starter-logins";
const LEASE_TTL_SECONDS = 600;
/** How far back a send of ours is checked for an email that came back. */
const BOUNCE_LOOKBACK_DAYS = 4;

export type StarterDue = { loginId: string; hrId: string; role: string; hireDate: string; email: string | null };

/** What the run touches, handed in so its decisions are proved without a database or an email. */
export type StarterLoginDeps = {
  /** Everybody due today, or the one login when it is named: asked again just before that person's send. */
  loadDue: (loginId?: string) => Promise<StarterDue[]>;
  loadNames: (hrIds: string[]) => Promise<(hrId: string) => string>;
  loadBounced: () => Promise<Array<{ loginId: string; email: string; sentAt: string }>>;
  describe: (loginIds: string[]) => Promise<StarterDue[]>;
  send: (loginId: string) => Promise<"sent" | "queued" | "not_delivered">;
  tell: (news: StarterLoginNews) => Promise<void>;
};

export type StarterLoginsResult = { sent: number; notSent: number; bounced: number; left: number; skipped?: string };

export async function runStarterLoginsWith(deps: StarterLoginDeps): Promise<StarterLoginsResult> {
  const due = await deps.loadDue();
  const bounced = await deps.loadBounced();
  const returned = bounced.length > 0 ? await deps.describe(bounced.map((row) => row.loginId)) : [];
  const nameOf = await deps.loadNames([...due, ...returned].map((person) => person.hrId));
  const newsOf = (person: StarterDue, outcome: StarterLoginNews["outcome"], key: string, email = person.email): StarterLoginNews => ({
    email, key: `starter-login:${person.loginId}:${key}`, loginId: person.loginId, name: nameOf(person.hrId), outcome,
    role: person.role, startsOn: formatPhoenixLongDate(person.hireDate),
  });

  const result: StarterLoginsResult = { bounced: 0, left: 0, notSent: 0, sent: 0 };
  for (const row of bounced) {
    const person = returned.find((candidate) => candidate.loginId === row.loginId);
    // Not in the list: they have set a password, or left, since the email came back. Nothing to do.
    if (!person) continue;
    await deps.tell(newsOf(person, "bounced", `bounced:${row.sentAt}`, row.email));
    result.bounced += 1;
  }

  let attempts = 0;
  for (const listed of due) {
    if (!listed.email) {
      await deps.tell(newsOf(listed, "no_email", "no_email"));
      result.notSent += 1;
      continue;
    }
    if (attempts >= STARTER_LOGIN_MAX_PER_RUN) {
      result.left += 1;
      continue;
    }
    // 🔴 Asked again here: somebody may have pressed the button for this person since the list was read, and a second
    // send would replace the password that person is about to type.
    const [person] = await deps.loadDue(listed.loginId);
    if (!person?.email) continue;
    attempts += 1;
    try {
      const outcome = await deps.send(person.loginId);
      await deps.tell(newsOf(person, outcome, outcome));
      if (outcome === "sent") result.sent += 1;
      else result.notSent += 1;
    } catch (error) {
      logError("A new starter's login could not be sent", { error, labels: { event: "starter_login_failed", loginId: person.loginId } });
      await deps.tell(newsOf(person, "failed", "failed"));
      result.notSent += 1;
    }
  }
  return result;
}

type LoginRow = {
  login_id: string; hr_id: string | null; role: string | null; is_active: boolean | null; force_password_reset: boolean | null;
  is_test_persona: boolean | null; temporary_password_expires_at: string | null;
};
type EmployeeRow = { hr_id: string; hire_date: string | null; employment_status: string | null; personal_email: string | null };

async function loadWaiting(today: string, options: { loginIds?: string[]; evenIfSent?: boolean }): Promise<StarterDue[]> {
  const admin = getSupabaseAdmin();
  const { from, to } = starterLoginWindow(today);
  const { data: employeeData, error: employeeError } = await admin
    .from("employees")
    .select("hr_id, hire_date, employment_status, personal_email")
    .gte("hire_date", from)
    .lte("hire_date", to);
  if (employeeError) throw employeeError;
  const employees = new Map(((employeeData ?? []) as EmployeeRow[]).map((row) => [row.hr_id, row]));
  if (employees.size === 0) return [];

  let logins = admin
    .from("app_auth_users")
    .select("login_id, hr_id, role, is_active, force_password_reset, is_test_persona, temporary_password_expires_at")
    .eq("is_active", true)
    .eq("force_password_reset", true)
    .in("hr_id", [...employees.keys()]);
  if (options.loginIds) logins = logins.in("login_id", options.loginIds);
  const { data: loginData, error: loginError } = await logins;
  if (loginError) throw loginError;
  const rows = (loginData ?? []) as LoginRow[];
  if (rows.length === 0) return [];

  // 🔴 A record of sends that cannot be read stops the run: "never sent" is the one answer it may not guess.
  const { data: sendData, error: sendError } = await admin
    .from("audit_logs")
    .select("entity_id")
    .eq("entity_type", "user")
    .in("entity_id", rows.map((row) => row.login_id))
    .in("new_values->>action", [...NEW_HIRE_SEND_ACTIONS]);
  if (sendError) throw sendError;
  const sent = new Set(((sendData ?? []) as Array<{ entity_id: string }>).map((row) => row.entity_id));

  return rows.flatMap((login) => {
    const employee = employees.get(String(login.hr_id ?? ""));
    if (!employee) return [];
    const due = isDueForStarterLogin(
      {
        alreadySent: !options.evenIfSent && (sent.has(login.login_id) || login.temporary_password_expires_at !== null),
        employmentStatus: employee.employment_status,
        forcePasswordReset: login.force_password_reset === true,
        hireDate: employee.hire_date,
        isActive: login.is_active === true,
        isTestPersona: login.is_test_persona === true,
        role: login.role,
      },
      today,
    );
    if (!due) return [];
    return [{
      email: pickDeliverableEmail(employee.personal_email),
      hireDate: String(employee.hire_date).slice(0, 10),
      hrId: employee.hr_id,
      loginId: login.login_id,
      role: String(login.role),
    }];
  });
}

/** Our own sends of the last days whose email the address refused. */
async function loadBounced(): Promise<Array<{ loginId: string; email: string; sentAt: string }>> {
  const admin = getSupabaseAdmin();
  const since = new Date(Date.now() - BOUNCE_LOOKBACK_DAYS * 86_400_000).toISOString();
  const { data, error } = await admin
    .from("audit_logs")
    .select("entity_id, created_at, new_values")
    .eq("entity_type", "user")
    .eq("actor_login_id", STARTER_LOGIN_ACTOR)
    .eq("new_values->>delivery", "email_sent")
    .gte("created_at", since);
  if (error) throw error;
  const sends = ((data ?? []) as Array<{ entity_id: string; created_at: string; new_values: { sentTo?: string | null } | null }>)
    .flatMap((row) => (row.new_values?.sentTo ? [{ email: row.new_values.sentTo.trim().toLowerCase(), loginId: row.entity_id, sentAt: row.created_at }] : []));
  if (sends.length === 0) return [];

  const { data: events, error: eventsError } = await admin
    .from("email_delivery_events")
    .select("recipients")
    .in("status", ["bounced", "suppressed"])
    .gte("occurred_at", since)
    .overlaps("recipients", sends.map((send) => send.email));
  if (eventsError) throw eventsError;
  const refused = new Set(((events ?? []) as Array<{ recipients: string[] | null }>).flatMap((row) => row.recipients ?? []).map((address) => address.toLowerCase()));
  return sends.filter((send) => refused.has(send.email));
}

function newsHref(role: string): string {
  return NEW_HIRE_ROLES.some((fieldRole) => fieldRole === role) ? "/admin/field-crm/new-hire-accounts" : "/admin/access";
}

async function tell(news: StarterLoginNews): Promise<void> {
  try {
    // The same people who are told a new hire needs a mailbox: the Super Admin alone, by default.
    const { recipients, warnings } = await resolveNotificationPersonRecipients(NEW_HIRE_MAILBOX_AUDIENCE, "New starter logins — recipients");
    if (recipients.length === 0) throw new Error(`Nobody is set to be told about new hires. ${warnings.join("; ")}`);
    await createSystemNotificationForRecipients(
      {
        actionUrl: newsHref(news.role),
        actorId: STARTER_LOGIN_ACTOR,
        channels: [...NEW_HIRE_MAILBOX_CHANNELS],
        eventType: news.outcome === "sent" ? "starter_login_sent" : "starter_login_not_sent",
        message: starterLoginMessage(news),
        metadata: { authorizedRecipient: true, idempotencyKey: news.key },
        module: NEW_HIRE_MAILBOX_MODULE,
        priority: news.outcome === "sent" ? "normal" : "high",
        title: starterLoginTitle(news),
      },
      recipients.map((recipient) => recipient.hrId),
    );
  } catch (error) {
    // The login has gone, or has not: a notice that fails never changes that, and never stops the next person's.
    logNotificationSendFailure("newHireAccounts.starterLogins", error);
  }
}

/** The ports, filled with the real database and the real send. */
export function starterLoginDeps(today: string): StarterLoginDeps {
  return {
    describe: (loginIds) => loadWaiting(today, { evenIfSent: true, loginIds }),
    loadBounced,
    loadDue: (loginId) => loadWaiting(today, loginId ? { loginIds: [loginId] } : {}),
    loadNames: async (hrIds) => {
      const names = await namesByHrId(hrIds);
      return (hrId) => names.get(hrId) ?? "A new starter";
    },
    send: async (loginId) => {
      const sent = await sendPasswordSetupLink({
        actorLoginId: STARTER_LOGIN_ACTOR,
        deliveryMode: "email",
        emailTo: "private",
        governanceReason: "Sent by Phoenix itself to a new starter.",
        loginId,
        origin: systemDeployment.productionUrl,
        purpose: "setup",
      });
      return sent.emailDelivered === true ? "sent" : sent.emailQueuedForRetry === true ? "queued" : "not_delivered";
    },
    tell,
  };
}

export async function runStarterLogins(): Promise<StarterLoginsResult> {
  const nothing = { bounced: 0, left: 0, notSent: 0, sent: 0 };
  // 🔴 PRODUCTION ONLY. A developer's copy reads the production database and sends no email: it would set the password
  // and tell nobody.
  if (!isProductionRuntime()) return { ...nothing, skipped: "not_production" };

  const client = () => getSupabaseAdmin() as unknown as JobLeaseRpcClient;
  const holder = newJobLeaseHolderId();
  const lease = await claimJobLease(client(), { holder, jobKey: LEASE_KEY, ttlSeconds: LEASE_TTL_SECONDS });
  if (!lease.held) return { ...nothing, skipped: "held_elsewhere" };
  try {
    const result = await runStarterLoginsWith(starterLoginDeps(currentCairoDateOnlyIso()));
    if (result.sent + result.notSent + result.bounced + result.left > 0) {
      logInfo("New starters' logins", { labels: { bounced: result.bounced, event: "starter_logins_run", left: result.left, notSent: result.notSent, sent: result.sent } });
    }
    return result;
  } finally {
    await claimJobLease(client(), { holder, jobKey: LEASE_KEY, ttlSeconds: 1 }).catch(() => undefined);
  }
}
