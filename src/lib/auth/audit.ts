
import { writeAuditLog } from "@/lib/admin/audit";
import { normalizeLoginId, resolveStoredLoginId } from "@/lib/auth/credentials";
import {
  failuresSinceLastSuccess,
  loginIpFailureLimit,
  loginIpThrottleMaxFailures,
  loginLockoutMinutes,
  loginSharedNetworkLookbackHours,
  loginThrottleMaxFailures,
  loginThrottleWindowMinutes,
} from "@/lib/auth/login-throttle-policy";
import { logError } from "@/lib/observability/log";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { ilikeExactPattern } from "@/lib/supabase/search-filter";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { clientAddress } from "@/lib/security/client-address";

/** The address Railway's edge saw (client-address.ts) — the caller writes the left of X-Forwarded-For. */
export function getRequestIp(request: Request) {
  return clientAddress(request);
}

export async function writeAuthAudit(input: {
  actorLoginId?: string | null;
  entityId?: string | null;
  newValues?: Record<string, unknown> | null;
  oldValues?: Record<string, unknown> | null;
  summary: string;
}) {
  await writeAuditLog({
    actorLoginId: input.actorLoginId,
    entityId: input.entityId ?? input.actorLoginId ?? null,
    entityType: "auth_session",
    newValues: input.newValues,
    oldValues: input.oldValues,
    summary: input.summary,
  });
}

export async function recordLoginAttempt(input: {
  ip: string | null;
  loginId: string;
  success: boolean;
}) {
  const supabase = getSupabaseAdmin();
  await supabase.from("auth_login_attempts").insert({
    attempted_at: new Date().toISOString(),
    ip: input.ip,
    login_id: input.loginId,
    success: input.success,
  });
}

type AppAuthSecurityRow = {
  failed_login_attempts?: number | null;
  last_failed_login_at?: string | null;
  locked_until?: string | null;
  login_id: string;
};

export async function registerFailedLoginAttempt(input: {
  ip: string | null;
  loginId: string;
}) {
  const attemptedIdentifier = normalizeLoginId(input.loginId);
  if (!attemptedIdentifier) return;
  const canonicalLoginId = await resolveStoredLoginId(attemptedIdentifier).catch(() => null);
  const loginId = canonicalLoginId ?? attemptedIdentifier;

  await recordLoginAttempt({
    ip: input.ip,
    loginId,
    success: false,
  }).catch((error: unknown) => {
    logError("recordLoginAttempt failed to record a failed login", { labels: { event: "record_login_attempt_failed", component: "auth", context: "recordLoginAttempt.failed" }, error });
  });

  // The login is matched as itself, never as a pattern: an underscore or a wildcard in it must not
  // reach another account's counters (ilikeExactPattern, search-filter.ts).
  const loginPattern = ilikeExactPattern(loginId);
  if (!loginPattern) return;

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("app_auth_users")
    .select("login_id, failed_login_attempts, last_failed_login_at, locked_until")
    .ilike("login_id", loginPattern)
    .maybeSingle();

  if (error || !data) {
    return;
  }

  const row = data as AppAuthSecurityRow;
  const now = new Date();
  const threshold = new Date(now.getTime() - loginThrottleWindowMinutes * 60 * 1000);
  const lastFailedAt = row.last_failed_login_at ? new Date(row.last_failed_login_at) : null;
  const currentFailures =
    lastFailedAt && lastFailedAt >= threshold
      ? Number(row.failed_login_attempts ?? 0)
      : 0;
  const nextFailures = currentFailures + 1;

  await supabase
    .from("app_auth_users")
    .update({
      failed_login_attempts: nextFailures,
      last_failed_login_at: now.toISOString(),
      locked_until:
        nextFailures >= loginThrottleMaxFailures
          ? new Date(now.getTime() + loginLockoutMinutes * 60 * 1000).toISOString()
          : row.locked_until ?? null,
    })
    .ilike("login_id", loginPattern);
}

export async function clearFailedLoginState(input: {
  ip: string | null;
  loginId: string;
}) {
  const attemptedIdentifier = normalizeLoginId(input.loginId);
  if (!attemptedIdentifier) return;
  const canonicalLoginId = await resolveStoredLoginId(attemptedIdentifier).catch(() => null);
  const loginId = canonicalLoginId ?? attemptedIdentifier;

  await recordLoginAttempt({
    ip: input.ip,
    loginId,
    success: true,
  }).catch((error: unknown) => {
    logError("recordLoginAttempt failed to record a successful login", { labels: { event: "record_login_attempt_failed", component: "auth", context: "recordLoginAttempt.success" }, error });
  });

  const loginPattern = ilikeExactPattern(loginId);
  if (!loginPattern) return;

  const supabase = getSupabaseAdmin();
  await supabase
    .from("app_auth_users")
    .update({
      failed_login_attempts: 0,
      last_failed_login_at: null,
      locked_until: null,
    })
    .ilike("login_id", loginPattern);
}

export async function isLoginRateLimited(loginId: string, ip: string | null) {
  const attemptedIdentifier = normalizeLoginId(loginId);
  if (!attemptedIdentifier) return false;
  const canonicalLoginId = await resolveStoredLoginId(attemptedIdentifier).catch(() => null);
  const rateLimitKey = canonicalLoginId ?? attemptedIdentifier;

  const supabase = getSupabaseAdmin();
  // A name holding a wildcard has no account, so it has no lock to read (ilikeExactPattern).
  const lockPattern = ilikeExactPattern(rateLimitKey);
  const threshold = new Date(Date.now() - loginThrottleWindowMinutes * 60 * 1000).toISOString();
  // The account gate counts only the failures AFTER this account's last successful sign-in
  // (failuresSinceLastSuccess). Reading the latest `loginThrottleMaxFailures` failures is enough:
  // the limit is reached only when every one of them is newer than that success.
  const [lockResult, loginFailuresResult, lastSuccessResult, ipAttemptsResult] = await Promise.all([
    lockPattern
      ? supabase
          .from("app_auth_users")
          .select("locked_until")
          .ilike("login_id", lockPattern)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from("auth_login_attempts")
      .select("attempted_at")
      .eq("login_id", rateLimitKey)
      .eq("success", false)
      .gte("attempted_at", threshold)
      .order("attempted_at", { ascending: false })
      .limit(loginThrottleMaxFailures),
    supabase
      .from("auth_login_attempts")
      .select("attempted_at")
      .eq("login_id", rateLimitKey)
      .eq("success", true)
      .gte("attempted_at", threshold)
      .order("attempted_at", { ascending: false })
      .limit(1),
    ip
      ? supabase
          .from("auth_login_attempts")
          .select("*", { count: "exact", head: true })
          .eq("ip", ip)
          .eq("success", false)
          .gte("attempted_at", threshold)
      : Promise.resolve({ count: 0, error: null }),
  ]);

  const lockedUntil = (lockResult.data as { locked_until?: string | null } | null)?.locked_until ?? null;
  if (lockedUntil && new Date(lockedUntil).getTime() > Date.now()) {
    return true;
  }

  if (!loginFailuresResult.error) {
    const failedAt = ((loginFailuresResult.data ?? []) as { attempted_at?: string | null }[]).map((row) => row.attempted_at);
    // An unreadable success read counts no success, so every failure in the window still counts.
    const lastSuccessAt = lastSuccessResult.error
      ? null
      : ((lastSuccessResult.data ?? []) as { attempted_at?: string | null }[])[0]?.attempted_at ?? null;
    if (failuresSinceLastSuccess(failedAt, lastSuccessAt) >= loginThrottleMaxFailures) {
      return true;
    }
  }

  // The network gate: strict for an unknown address, roomier for a shared office network that has
  // already let colleagues in (see login-throttle-policy.ts). The extra read only runs once the
  // strict limit is reached, so an ordinary sign-in costs nothing more.
  const ipFailures = ipAttemptsResult.error ? 0 : ipAttemptsResult.count ?? 0;
  if (ip && ipFailures >= loginIpThrottleMaxFailures) {
    const accountsSignedInFromIp = await countAccountsSignedInFromIp(ip);
    if (ipFailures >= loginIpFailureLimit(accountsSignedInFromIp)) {
      return true;
    }
  }

  return false;
}

// Different accounts that signed in SUCCESSFULLY from this address in the lookback — the evidence
// that it is a shared office network rather than one attacker. A failed read counts as zero, which
// keeps the strict limit: the extra room has to be earned, never assumed.
async function countAccountsSignedInFromIp(ip: string) {
  const since = new Date(Date.now() - loginSharedNetworkLookbackHours * 60 * 60 * 1000).toISOString();
  // Paged, every successful sign-in of the lookback: a cut read would under-count the colleagues.
  let data: { login_id?: string | null }[];
  try {
    const supabase = getSupabaseAdmin();
    data = await fetchAllRows<{ login_id?: string | null }>(
      () =>
        supabase
          .from("auth_login_attempts")
          .select("login_id")
          .eq("ip", ip)
          .eq("success", true)
          .gte("attempted_at", since),
      "id",
    );
  } catch (error) {
    logError("Could not count the accounts signed in from a throttled address (keeping the strict limit)", { labels: { event: "login_shared_network_lookup_failed", component: "auth", ip }, error });
    return 0;
  }

  const accounts = new Set<string>();
  for (const row of data) {
    const key = normalizeLoginId(row.login_id).toUpperCase();
    if (key) accounts.add(key);
  }
  return accounts.size;
}
