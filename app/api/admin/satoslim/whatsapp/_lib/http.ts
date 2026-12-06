// Shared helpers for the Satoslim WhatsApp API routes (not a route — underscore folder).
//
// Every route calls `resolveAccessContext(request)` itself and then `satoslimWhatsAppForbidden(access)` BEFORE any read
// or write: the Super Admin and nobody else (canManageSatoslimWhatsApp — the page changes what real buyers are sent).
// It is a role test, never a permission-matrix grant, so widening a resource can never open it to another role.
// Mutations also call `assertSameOriginMutation(request)` first.

import { NextResponse } from "next/server";

import type { AccessContext } from "@/lib/auth/permissions";
import { isForbiddenError } from "@/lib/auth/server";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { canManageSatoslimWhatsApp } from "@/lib/satoslim-orders/access";

export function satoslimProblem(message: string, status: number) {
  return NextResponse.json({ error: message, message, success: false }, { status });
}

/** null for the Super Admin; a 403 for everyone else, signed in or not. */
export function satoslimWhatsAppForbidden(access: AccessContext | null | undefined) {
  if (access && access.source !== "guest" && canManageSatoslimWhatsApp(access.role)) return null;
  return satoslimProblem("This page is open to the Super Admin only.", 403);
}

export function satoslimApiError(error: unknown, fallback: string) {
  if (isForbiddenError(error)) return satoslimProblem("This page is open to the Super Admin only.", 403);
  return satoslimProblem(clientSafeErrorMessage(error, fallback), 400);
}

export function satoslimActor(access: AccessContext): string | null {
  return access.loginId ?? access.hrId ?? null;
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}
