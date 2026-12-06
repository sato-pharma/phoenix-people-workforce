// Shared helpers for the Phoenix Support API routes (not a route — underscore folder).
//
// Every route calls `resolveAccessContext(request)` itself and then `supportDeskForbidden(access)` BEFORE
// any read or write: the Super Admin, acting as himself, and nobody else. These are employees' private
// chats with the support desk, and the bot tells each person "only the HR Manager can open it" — so the
// ROLE is checked, never a permission-matrix grant: widening a resource can never open these chats to
// another role. tests/support-bot-routes.test.ts reads each route's own source for both calls.

import { NextResponse } from "next/server";

import type { AccessContext } from "@/lib/auth/permissions";
import { isForbiddenError } from "@/lib/auth/server";
import { ApiError, clientSafeErrorMessage } from "@/lib/http/api-errors";
import type { SupportDeskActor } from "@/lib/support-bot/admin";
import { canManageSupportBot } from "@/lib/support-bot/rules";

const SUPER_ADMIN_ONLY = "This screen is open to the Super Admin only.";

export function supportProblem(message: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, message, success: false, ...extra }, { status });
}

/** null for the Super Admin; a 403 for everyone else, signed in or not. */
export function supportDeskForbidden(access: AccessContext | null | undefined) {
  if (canManageSupportBot(access)) return null;
  return supportProblem(SUPER_ADMIN_ONLY, 403);
}

export function supportApiError(error: unknown, fallback: string) {
  if (isForbiddenError(error)) return supportProblem(SUPER_ADMIN_ONLY, 403);
  // The desk's own refusals (a closed ticket, an empty reply, wording that lost a blank) are written for
  // the owner to read, so they are shown as they are. Anything else goes through the safe-message filter.
  if (error instanceof ApiError && error.status < 500) return supportProblem(error.message, error.status, { code: error.code });
  return supportProblem(clientSafeErrorMessage(error, fallback), 500);
}

export function supportActor(access: AccessContext): SupportDeskActor {
  return { hrId: access.hrId ?? null, loginId: access.loginId ?? null };
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

export function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed ? trimmed : null;
}
