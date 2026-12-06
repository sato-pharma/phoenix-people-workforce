// Shared helpers for the Phoenix Support API routes (not a route — underscore folder).
//
// Every route calls `resolveAccessContext(request)` itself and then one of two gates BEFORE any read or
// write. These are employees' private chats with the support desk, so the gate is a ROLE and a named
// person, never a permission-matrix grant: widening a resource can never open these chats to anybody.
//
//   `supportDeskForbidden(access)` — THE DESK ITSELF: the Super Admin, acting as himself, and nobody
//       else. Wording, the connection, the Get help dial, the guide pages, the saved answers, the away
//       switch and who the stand-in is.
//   `supportChatDesk(access)`      — THE CHATS (the list, a ticket, a file in it, reply, close, "I'll
//       handle it"): the Super Admin, and — ONLY while the away switch is on — the one stand-in named
//       (owner, 6 Dec 2026: "EVERYTHING"). Asked of the database on every request, so the stand-in's
//       access ends with the switch.
//
// tests/support-bot-routes.test.ts sweeps every role against every route.

import { NextResponse } from "next/server";

import type { AccessContext } from "@/lib/auth/permissions";
import { isForbiddenError } from "@/lib/auth/server";
import { ApiError, clientSafeErrorMessage } from "@/lib/http/api-errors";
import { logError } from "@/lib/observability/log";
import type { SupportDeskActor } from "@/lib/support-bot/admin";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { loadSupportOwnerDesk } from "@/lib/support-bot/owner-store";
import { canManageSupportBot, supportDeskRole } from "@/lib/support-bot/rules";
import { loadSupportPerson } from "@/lib/support-bot/store";

const SUPER_ADMIN_ONLY = "This screen is open to the Super Admin only.";
const CHATS_CLOSED = "These chats are open to the Super Admin only.";

export function supportProblem(message: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, message, success: false, ...extra }, { status });
}

/** null for the Super Admin; a 403 for everyone else, signed in or not. */
export function supportDeskForbidden(access: AccessContext | null | undefined) {
  if (canManageSupportBot(access)) return null;
  return supportProblem(SUPER_ADMIN_ONLY, 403);
}

export type SupportChatDesk = { actor: SupportDeskActor; forbidden: null } | { actor: null; forbidden: NextResponse };

/**
 * Who may open employees' chats on this request: the acting person, or the 403 to answer with.
 *
 * Somebody who cannot be the stand-in — not signed in, a typed dev header, a test account, a seat view —
 * is refused before anything is read. For anybody else ONE row is read fresh (the away switch and the
 * stand-in's name), never a ticket. A stand-in whose login was switched off, or who has left, is not
 * served (`loadSupportPerson`), and their name comes from that same read: what they send goes out under it.
 */
export async function supportChatDesk(access: AccessContext | null | undefined): Promise<SupportChatDesk> {
  const refused: SupportChatDesk = { actor: null, forbidden: supportProblem(CHATS_CLOSED, 403) };
  if (canManageSupportBot(access) && access) return { actor: { ...supportActor(access), role: "owner" }, forbidden: null };
  if (!access || access.source !== "session" || access.testPersona || access.seatView || !access.hrId) return refused;
  if (supportDeskRole(access, await loadSupportOwnerDesk({ fresh: true })) !== "stand_in") return refused;
  const person = await loadSupportPerson(access.hrId);
  if (!person) return refused;
  return { actor: { hrId: access.hrId, loginId: access.loginId ?? null, name: person.fullName || null, role: "stand_in" }, forbidden: null };
}

export function supportApiError(error: unknown, fallback: string) {
  if (isForbiddenError(error)) return supportProblem(SUPER_ADMIN_ONLY, 403);
  // The desk's own refusals (a closed ticket, an empty reply, wording that lost a blank) are written for
  // the owner to read, so they are shown as they are. Anything else goes through the safe-message filter.
  if (error instanceof ApiError && error.status < 500) return supportProblem(error.message, error.status, { code: error.code });
  // Logged here, once, as `supportLoggable` allows (loggable.ts): what a database answers can quote an
  // employee's chat. So the house filter is asked for the words only (`report: false`), not to log it.
  logError("A Phoenix Support desk request failed.", { error: supportLoggable(error), labels: { event: "support_bot_api_failed" } });
  return supportProblem(clientSafeErrorMessage(error, fallback, { report: false }), 500);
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
