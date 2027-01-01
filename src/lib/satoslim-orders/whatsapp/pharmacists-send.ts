// The paid message to pharmacists. Run by hand, on the owner's word; no schedule calls it.
//
// 🔴 ONLY TO A NUMBER THAT SAID YES (`agreed_at`), never to a list that was only collected: WhatsApp asks for the person's
// yes before a business writes first, and this line also confirms every Satoslim order, so a restriction would stop them.
// Each number gets one template once, claimed before the send.

import { isProductionRuntime, systemDeployment } from "@/config/system-settings";
import { logInfo, logWarning } from "@/lib/observability/log";
import { sendWhatsAppPayload, type WhatsAppSendResult } from "@/lib/recruitment/inbound/whatsapp-interactive";
import { readTemplateStatus, type TemplateApprovalStatus } from "@/lib/whatsapp-inbox/graph";
import { recruitmentInboxLine, whatsAppApprovalsLine } from "@/lib/whatsapp-inbox/lines";
import { peopleMessagedSince } from "@/lib/whatsapp-inbox/number-warning";

import { pharmacistsRoom, pharmacistsTemplateMessage, SATOSLIM_PHARMACISTS_EVENT, SATOSLIM_PHARMACISTS_OFFER_ENDS, SATOSLIM_PHARMACISTS_TEMPLATE } from "./pharmacists-shape";
import { claimPharmacistSend, notePharmacistRefusal, pharmacistsToWrite } from "./pharmacists-store";
import { satoslimOptOuts } from "./reorder-store";
import { reminderHour } from "./rules";

const DAY_MS = 24 * 60 * 60 * 1000;
type Line = { phoneNumberId: string; businessAccountId: string };

export type PharmacistsSendDeps = {
  now: () => Date;
  production: () => boolean;
  line: () => Line | null;
  templateStatus: (line: Line) => Promise<TemplateApprovalStatus>;
  startedChats: (now: Date) => Promise<number>;
  toWrite: () => Promise<string[]>;
  optedOut: (waIds: readonly string[]) => Promise<Set<string>>;
  claim: (waId: string, at: string) => Promise<boolean>;
  refused: (waId: string, failure: string) => Promise<void>;
  send: (waId: string, line: Line) => Promise<WhatsAppSendResult>;
};

const NAME = SATOSLIM_PHARMACISTS_TEMPLATE.name;
const realDeps: PharmacistsSendDeps = {
  claim: (waId, at) => claimPharmacistSend(waId, NAME, at),
  line: () => {
    const line = recruitmentInboxLine();
    return line.phoneNumberId && line.businessAccountId ? { businessAccountId: line.businessAccountId, phoneNumberId: line.phoneNumberId } : null;
  },
  now: () => new Date(),
  optedOut: satoslimOptOuts,
  production: isProductionRuntime,
  refused: (waId, failure) => notePharmacistRefusal(waId, NAME, failure),
  send: (waId, line) =>
    sendWhatsAppPayload({ event: SATOSLIM_PHARMACISTS_EVENT, message: pharmacistsTemplateMessage(systemDeployment.productionUrl), phoneNumberId: line.phoneNumberId, toWaId: waId }),
  startedChats: (now) => {
    const approvals = whatsAppApprovalsLine();
    return peopleMessagedSince([recruitmentInboxLine().phoneNumberId, ...(approvals ? [approvals.phoneNumberId] : [])], new Date(now.getTime() - DAY_MS));
  },
  templateStatus: (line) => readTemplateStatus(line.businessAccountId, NAME, SATOSLIM_PHARMACISTS_TEMPLATE.language),
  toWrite: () => pharmacistsToWrite(NAME),
};

export type PharmacistsSendResult = { because: string | null; agreed: number; room: number; sent: number; failed: number };

/** Writes to at most `most` pharmacists who agreed. A dry run (the default) reads everything and sends nothing. */
export async function writeToPharmacists(input: { apply?: boolean; most: number; deps?: Partial<PharmacistsSendDeps> }): Promise<PharmacistsSendResult> {
  const deps: PharmacistsSendDeps = { ...realDeps, ...input.deps };
  const now = deps.now();
  const result: PharmacistsSendResult = { agreed: 0, because: null, failed: 0, room: 0, sent: 0 };
  const stop = (because: string): PharmacistsSendResult => ({ ...result, because });

  const line = deps.line();
  if (!line || !deps.production()) return stop("Production only, on the Satoslim line.");
  const all = await deps.toWrite();
  const stopped = await deps.optedOut(all);
  const people = all.filter((waId) => !stopped.has(waId));
  result.agreed = people.length;
  result.room = pharmacistsRoom({ asked: input.most, startedChats: await deps.startedChats(now) });
  if (now >= SATOSLIM_PHARMACISTS_OFFER_ENDS) return stop("January's offer is over: this message states it, so it is not sent again.");
  if (!reminderHour(now)) return stop("Between 10:00 and 21:00 Cairo only.");
  if (people.length === 0) return stop("Nobody who agreed is waiting for this message.");
  if (result.room === 0) return stop("The line has started its share of chats for today; the order confirmations come first.");
  const status = await deps.templateStatus(line);
  if (status !== "approved") return stop(`Meta has not approved the message: ${status}.`);
  if (!input.apply) return stop("Dry run: nothing was sent.");

  for (const waId of people.slice(0, result.room)) {
    if (!(await deps.claim(waId, new Date().toISOString()))) continue;
    const sent = await deps.send(waId, line).catch((error: unknown): WhatsAppSendResult => ({ detail: `the send threw: ${error instanceof Error ? error.message : String(error)}`, ok: false, reason: "failed" }));
    if (sent.ok) {
      result.sent += 1;
      continue;
    }
    result.failed += 1;
    logWarning("A message to a pharmacist was refused", { labels: { event: "satoslim_pharmacists_refused", reason: sent.reason } });
    await deps.refused(waId, [sent.reason, sent.detail].filter(Boolean).join(": ").slice(0, 300));
    // 🔴 Three refusals and nothing sent is the account, not the numbers.
    if (result.failed >= 3 && result.sent === 0) return stop("Meta refused the first three: stopped.");
  }
  logInfo("Satoslim pharmacists were written to", { context: { agreed: result.agreed, failed: result.failed, sent: result.sent }, labels: { event: "satoslim_pharmacists_run" } });
  return result;
}
