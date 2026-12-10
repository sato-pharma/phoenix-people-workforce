import { NextResponse } from "next/server";

import { verifyUnsubscribeToken } from "@/lib/email/unsubscribe-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The unsubscribe link in emails sent before 10 Dec 2026. It blocks NOTHING any more (owner,
 * 10 Dec 2026: "never block any email under any situation"): Phoenix's emails are work email, no
 * email carries an unsubscribe header now, and a click here writes no block. The page says so in
 * plain words rather than pretending the person was unsubscribed.
 */
const NOT_UNSUBSCRIBABLE =
  "Phoenix Workforce emails are work emails, so they cannot be unsubscribed. You will keep receiving them. To stop a kind of email, speak to HR.";

function landingPage(message: string, status: number) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribe</title><style>body{font-family:Arial,Helvetica,sans-serif;background:#0f172a;color:#e2e8f0;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}main{max-width:420px;padding:32px;text-align:center}h1{color:#f97316;font-size:20px;margin:0 0 12px}p{font-size:14px;line-height:1.6;color:#cbd5e1}</style></head><body><main><h1>Phoenix Workforce</h1><p>${message}</p></main></body></html>`;
  return new NextResponse(html, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

/** RFC 8058 one-click POST from a mail app: answered, never acted on. */
export async function POST(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  if (!verifyUnsubscribeToken(token)) {
    return NextResponse.json({ error: "invalid_or_expired" }, { status: 410 });
  }
  return NextResponse.json({ error: "work_email_not_unsubscribable" }, { status: 400 });
}

export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  if (!verifyUnsubscribeToken(token)) {
    return landingPage("This unsubscribe link is invalid or has expired.", 410);
  }
  return landingPage(NOT_UNSUBSCRIBABLE, 200);
}
