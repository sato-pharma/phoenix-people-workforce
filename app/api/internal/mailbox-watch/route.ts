import { NextResponse } from "next/server";

import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { COMPANY_MAIL_DOMAIN } from "@/lib/new-hire-mailbox/address";
import { logError } from "@/lib/observability/log";
import { resolveProcessRole } from "@/lib/platform/process-role";
import { assertCronAuthorized } from "@/lib/security/cron-auth";
import { tellMailboxesDueForDeletion } from "@/lib/turbify/mailboxes-due-for-deletion";
import { checkMailboxList } from "@/lib/turbify/missing-mailboxes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const JOB = "internal/mailbox-watch";

/**
 * The website's half of the mailbox watch. Its only caller is the robot service, once a morning, with the
 * address of every mailbox in the Turbify console (mailbox-watch-pass.ts). Two things are read from it: the
 * current employees who have none or never opened theirs, then the leavers' mailboxes that are due for
 * deletion. It deletes nothing.
 *
 * The CRON_SECRET bearer first. Then 503 on the robot service itself, which holds no Telegram token, so a
 * notice raised there would be recorded as skipped and never arrive. Then the list: a body that is not a
 * list of company addresses is refused, because comparing it would name people who have a mailbox.
 */
const isMailboxes = (value: unknown): value is string[] =>
  Array.isArray(value)
  && value.every((address) => typeof address === "string" && address.toLowerCase().endsWith(`@${COMPANY_MAIL_DOMAIN}`));

export async function POST(request: Request) {
  const denied = assertCronAuthorized(request, JOB);
  if (denied) return denied;
  if (resolveProcessRole(process.env.PHOENIX_PROCESS_ROLE) === "robot") {
    return NextResponse.json({ error: "wrong_process", message: "The mailbox list is compared on the website." }, { status: 503 });
  }

  const body = (await request.json().catch(() => null)) as { addresses?: unknown; neverOpened?: unknown } | null;
  const addresses = body?.addresses;
  // Not sent by a robot service still on the version before it, for the minutes between two deploys.
  const neverOpened = body?.neverOpened ?? [];
  if (!isMailboxes(addresses) || addresses.length === 0 || !isMailboxes(neverOpened)) {
    return NextResponse.json({ error: "invalid_list", message: "This is not a list of company mailboxes, so nobody was compared." }, { status: 400 });
  }

  try {
    // The missing mailbox first: it is the urgent one, and a failure in the second must not hold it back.
    const told = await checkMailboxList({ addresses, neverOpened });
    const dueForDeletion = await tellMailboxesDueForDeletion(addresses);
    return NextResponse.json({ ...told, dueForDeletion, success: true });
  } catch (error) {
    logError("The mailbox list could not be compared with the employees", { error, labels: { event: "mailbox_watch_check_failed" } });
    return NextResponse.json(
      { error: "mailbox_watch_failed", message: clientSafeErrorMessage(error, "The mailbox list could not be compared.") },
      { status: 500 },
    );
  }
}
