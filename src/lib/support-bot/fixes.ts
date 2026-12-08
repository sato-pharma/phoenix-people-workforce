// Phoenix Support — Phase 4, a correction to a person's OWN record: proposed by the bot, decided by the owner.
//
// 🔒 THE WHOLE RULE (owner, 6 Dec 2026: "Mobile and home address"): nothing on anybody's record changes until
// the Super Admin pressed Approve on a card that shows what the record holds beside what the person sent. For
// 24 hours after, Undo puts it back exactly as it was — the map pin included. Only two details, and only the
// writer's own: the bot asks for nothing else (fix-rules.ts, coach.ts).
//
// WHO DECIDES. The Super Admin alone: by his answer of 6 Dec 2026 the stand-in does employees' chats and
// nothing else. The CALLER checks it — console.ts by the account's role on every tap, the route by
// `supportDeskForbidden` — and the card is sent to the Super Admin only.
//
// IN WHAT ORDER, and why:
//   - A request is SAVED before the person is told it was passed on (the desk only says "passed" when this
//     answered "sent").
//   - Approve re-reads the record first, so "it was" is what the record held at the moment of the change; then
//     the database takes the decision (`moveSupportFix`, of two taps one wins); then the record is written,
//     through the employee module's own narrow writers, naming the Super Admin for the change history. A write
//     that fails is put back and the decision undone, and the person is told nothing.
//   - Reject wipes the two values at once. Undo moves first, inside its day, then restores, then wipes.
//
// WHAT IS NEVER WRITTEN DOWN ELSEWHERE. The bell and the phone say who asked and which detail — never the
// detail itself, because a notification row is kept for ever. The audit row names the detail, never its value.
// Only his own chat with the bot, and the Fixes tab while the change can still be undone, show the values.

import { writeAuditLog } from "@/lib/admin/audit";
import { cairoHourMinute } from "@/lib/crm/dates";
import { readEmployeeContactDetails, restoreEmployeeResidence, setEmployeeMobileNumber, setEmployeeResidence } from "@/lib/employees/employee-directory";
import { createSystemNotification } from "@/lib/notifications/system";
import { hrIdForStorage } from "@/lib/hr-id";
import { logError } from "@/lib/observability/log";
import { supportCairoTime } from "@/lib/support-bot/admin";
import type { SupportFixResult } from "@/lib/support-bot/coach";
import type { SupportFixProposal } from "@/lib/support-bot/desk";
import {
  supportFixAlreadyHeld,
  supportFixCanUndo,
  supportFixFieldLabel,
  supportFixOldValue,
  supportFixUndoUntil,
  supportFixValueLine,
  type SupportFixAddressValue,
  type SupportFixRecord,
  type SupportFixValue,
} from "@/lib/support-bot/fix-rules";
import { createSupportFix, getSupportFix, moveSupportFix, type SupportFix, type SupportFixDraft, type SupportFixMove } from "@/lib/support-bot/fix-store";
import { SUPPORT_BOT_NOTIFICATION_MODULE, loadSupportAlertRecipients, supportAlertChannels } from "@/lib/support-bot/handover";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { loadSupportOwnerDesk } from "@/lib/support-bot/owner-store";
import { SUPPORT_BOT_ADMIN_PATH, encodeSupportFixTap, encodeSupportTap, supportIsNight, supportResendPlan, type SupportFixAction } from "@/lib/support-bot/rules";
import { findSupportChatOfPerson, loadSupportPerson, loadSupportWordingOverrides, recordSupportMessage } from "@/lib/support-bot/store";
import { sendSupportBotMessage, supportBotPhoenixUrl, type SupportBotButton } from "@/lib/support-bot/telegram-api";
import { renderSupportWording, type SupportWordingKey } from "@/lib/support-bot/wording";

export const SUPPORT_BOT_FIX_EVENT = "support_bot_fix";
/** Where the card opens: the Phoenix Support screen, on its Fixes tab. */
export const SUPPORT_FIX_ADMIN_PATH = `${SUPPORT_BOT_ADMIN_PATH}?tab=fixes`;

// ── What the owner reads (pure) ──

const whoOf = (fix: Pick<SupportFix, "personName">): string => fix.personName?.trim() || "An employee";

/** The card's title and the bell's line. The bell's line holds no value: a notification row is kept for ever. */
export function supportFixNoticeText(fix: Pick<SupportFix, "field" | "personName">): { message: string; title: string } {
  const label = supportFixFieldLabel(fix.field);
  return {
    message: `${whoOf(fix)} asked Phoenix Support to correct the ${label} on their own record. Open Phoenix Support to see it beside what the record holds. Nothing changes until you approve it.`,
    title: `Phoenix Support — ${whoOf(fix)} asks to correct their ${label}`,
  };
}

/** The card in his own chat with the bot: what the record holds beside what the person sent. */
export function supportFixCardText(fix: Pick<SupportFix, "field" | "newValue" | "oldValue" | "personName">): string {
  return [
    supportFixNoticeText(fix).title,
    "",
    `On the record now: ${supportFixValueLine(fix.field, fix.oldValue)}`,
    `They sent: ${supportFixValueLine(fix.field, fix.newValue)}`,
    "",
    "Nothing changes until you press Approve. After you approve, you can undo it for 24 hours.",
  ].join("\n");
}

/** The buttons a request carries at `now`: Approve and Do not approve while it waits, Undo inside its day, else none. */
export function supportFixButtons(fix: Pick<SupportFix, "id" | "status" | "undoUntil">, now: Date): SupportBotButton[][] {
  const tap = (action: SupportFixAction, label: string): SupportBotButton => ({ data: encodeSupportFixTap({ action, fixId: fix.id }), kind: "tap", label });
  if (fix.status === "proposed") return [[tap("approve", "Approve")], [tap("reject", "Do not approve")]];
  if (supportFixCanUndo(fix, now)) return [[tap("undo", "Undo this change")]];
  return [];
}

const STATUS_WORDS: Record<SupportFix["status"], string> = {
  approved: "it was already approved",
  proposed: "it is still waiting for you",
  rejected: "it was already not approved",
  undone: "it was already undone",
};

// ── The ports (live.ts plugs in the real ones; the tests plug in their own) ──

export type SupportFixPorts = {
  applyAddress(input: { actorHrId: string | null; hrId: string; value: SupportFixAddressValue }): Promise<{ placed: boolean }>;
  applyMobile(input: { actorHrId: string | null; hrId: string; mobile: string | null }): Promise<void>;
  audit(input: { action: SupportFixAction; actorHrId: string | null; fix: SupportFix }): Promise<void>;
  create(draft: SupportFixDraft): Promise<SupportFix | null>;
  get(id: string): Promise<SupportFix | null>;
  move(id: string, from: readonly SupportFix["status"][], move: SupportFixMove, guard?: { undoUntilAtLeast?: string }): Promise<SupportFix | null>;
  now(): Date;
  /** The card to the Super Admin. Never throws: the request is on the Fixes tab whatever happens here. */
  propose(fix: SupportFix): Promise<void>;
  /** The two details as the record holds them now, or null when there is no such employee. */
  readRecord(hrId: string): Promise<SupportFixRecord | null>;
  restoreAddress(input: { actorHrId: string | null; hrId: string; value: SupportFixAddressValue }): Promise<void>;
  /** One fixed text to the person who asked. True when Telegram took it. Never throws. */
  tell(fix: SupportFix, key: SupportWordingKey): Promise<boolean>;
};

// ── The person's request ──

/**
 * Saves what the person asked for, then sends the card. Answers what the desk may truthfully tell them.
 * NEVER THROWS: anything that fails is "failed", and the desk hands the chat to the owner instead.
 */
export async function proposeSupportFix(proposal: SupportFixProposal, ports: SupportFixPorts = liveSupportFixPorts()): Promise<SupportFixResult> {
  try {
    const record = await ports.readRecord(proposal.person.hrId);
    if (!record) return "failed";
    if (supportFixAlreadyHeld(proposal.field, record, proposal.value)) return "same";
    const fix = await ports.create({
      chatId: proposal.chatId,
      conversationId: proposal.conversationId,
      field: proposal.field,
      hrId: proposal.person.hrId,
      language: proposal.language,
      newValue: proposal.value,
      oldValue: supportFixOldValue(proposal.field, record),
      personName: proposal.person.fullName,
    });
    if (!fix) return "waiting";
    await ports.propose(fix);
    return "sent";
  } catch (error) {
    logError("Phoenix Support could not save a person's request to correct their record; the chat goes to the owner instead.", {
      error: supportLoggable(error),
      labels: { event: "support_bot_fix_propose_failed" },
    });
    return "failed";
  }
}

// ── The owner's three buttons ──

export type SupportFixPress = { buttons: SupportBotButton[][]; fix: SupportFix | null; text: string };

const untilText = (iso: string | null): string => supportCairoTime(iso) ?? "the end of its day";

/** Writes one value onto the record. For the undo and for putting back a failed approval alike. */
async function writeValue(ports: SupportFixPorts, fix: SupportFix, value: SupportFixValue, actorHrId: string | null, mode: "apply" | "restore"): Promise<{ placed: boolean }> {
  if (fix.field === "mobile_number") {
    await ports.applyMobile({ actorHrId, hrId: fix.hrId, mobile: "mobile" in value ? value.mobile : null });
    return { placed: true };
  }
  const address = "address" in value ? value : { address: null, area: null, city: null };
  if (mode === "restore") {
    await ports.restoreAddress({ actorHrId, hrId: fix.hrId, value: address });
    return { placed: true };
  }
  return ports.applyAddress({ actorHrId, hrId: fix.hrId, value: address });
}

/**
 * One of the owner's buttons, from his Telegram or from the screen — the same function for both, so the two
 * can never disagree. Answers the sentence he reads. The CALLER has checked that this is the Super Admin.
 */
export async function pressSupportFixButton(input: { action: SupportFixAction; actorHrId: string | null; fixId: string }, ports: SupportFixPorts = liveSupportFixPorts()): Promise<SupportFixPress> {
  const now = ports.now();
  const fix = await ports.get(input.fixId);
  if (!fix) return { buttons: [], fix: null, text: "That request could not be found." };
  const who = whoOf(fix);
  const label = supportFixFieldLabel(fix.field);
  const already = (current: SupportFix): SupportFixPress => ({ buttons: supportFixButtons(current, now), fix: current, text: `Nothing was done: for ${whoOf(current)}'s ${label}, ${STATUS_WORDS[current.status]}.` });
  const afresh = async (): Promise<SupportFixPress> => {
    const current = await ports.get(fix.id);
    return current ? already(current) : { buttons: [], fix: null, text: "That request could not be found." };
  };

  if (input.action === "reject") {
    // 🔒 Moved FIRST, by the database, and the values wiped in the same statement.
    const moved = await ports.move(fix.id, ["proposed"], { decidedAt: now.toISOString(), decidedByHrId: input.actorHrId, status: "rejected", wipeAt: now.toISOString() });
    if (!moved) return afresh();
    const told = await ports.tell(moved, "fix_rejected");
    await ports.audit({ action: "reject", actorHrId: input.actorHrId, fix: moved });
    return { buttons: [], fix: moved, text: `Not changed. ${who}'s ${label} stays as it was. ${told ? "They were told." : "They could not be told on Telegram."}` };
  }

  if (input.action === "approve") {
    if (fix.status !== "proposed") return already(fix);
    if (!fix.newValue) return { buttons: [], fix, text: `This request no longer holds the ${label} ${who} sent, so nothing was changed.` };
    // "It was" is what the record holds NOW, so the undo puts back exactly this.
    const record = await ports.readRecord(fix.hrId);
    if (!record) return { buttons: supportFixButtons(fix, now), fix, text: `${who}'s record could not be read just now, so nothing was changed. Try again in a moment.` };
    const oldValue = supportFixOldValue(fix.field, record);
    const undoUntil = supportFixUndoUntil(now).toISOString();
    const moved = await ports.move(fix.id, ["proposed"], { decidedAt: now.toISOString(), decidedByHrId: input.actorHrId, oldValue, status: "approved", undoUntil });
    if (!moved) return afresh();
    let placed = true;
    try {
      placed = (await writeValue(ports, moved, fix.newValue, input.actorHrId, "apply")).placed;
    } catch (error) {
      logError("Phoenix Support could not write an approved correction onto the record; it is put back.", { error: supportLoggable(error), labels: { event: "support_bot_fix_apply_failed" } });
      // A half-written address is put back before the decision is: the record must never be left between two.
      const restored = await writeValue(ports, moved, oldValue, input.actorHrId, "restore").then(
        () => true,
        () => false,
      );
      const back = await ports.move(fix.id, ["approved"], { decidedAt: null, decidedByHrId: null, oldValue, status: "proposed", undoUntil: null }).catch(() => null);
      return {
        buttons: supportFixButtons(back ?? fix, now),
        fix: back ?? fix,
        text: restored
          ? `${who}'s ${label} could not be changed just now, so it was left as it was. ${who} was told nothing. Try again in a moment.`
          : `Changing ${who}'s ${label} did not finish. Check it on their record in Phoenix before you try again. ${who} was told nothing.`,
      };
    }
    const told = await ports.tell(moved, fix.field === "mobile_number" ? "fix_approved_mobile_number" : "fix_approved_home_address");
    await ports.audit({ action: "approve", actorHrId: input.actorHrId, fix: moved });
    const pin = placed ? [] : ["The map pin could not be placed at the new address, so the old pin stays until it is placed on the employee's record."];
    return {
      buttons: supportFixButtons(moved, now),
      fix: moved,
      text: [
        `Changed. ${who}'s ${label} is now: ${supportFixValueLine(fix.field, fix.newValue)}`,
        `It was: ${supportFixValueLine(fix.field, oldValue)}`,
        ...pin,
        told ? "They were told." : "They could not be told on Telegram.",
        `You can undo it until ${untilText(undoUntil)} Cairo time.`,
      ].join("\n"),
    };
  }

  // Undo.
  if (fix.status !== "approved") return already(fix);
  if (!supportFixCanUndo(fix, now) || !fix.oldValue) {
    return { buttons: [], fix, text: `The day to undo this ended at ${untilText(fix.undoUntil)} Cairo time. Change ${who}'s ${label} on their record in Phoenix instead.` };
  }
  const oldValue = fix.oldValue;
  // 🔒 Undo puts "it was" back ONLY while the record still holds what this change wrote. A correction made on the
  // employee's record since then is newer than this change, and putting "it was" back would wipe it without a word.
  const record = await ports.readRecord(fix.hrId);
  if (!record) return { buttons: supportFixButtons(fix, now), fix, text: `${who}'s record could not be read just now, so nothing was undone. Try again in a moment.` };
  if (!fix.newValue || !supportFixAlreadyHeld(fix.field, record, fix.newValue)) {
    return {
      buttons: supportFixButtons(fix, now),
      fix,
      text: `Nothing was undone: ${who}'s ${label} was changed again on their record after this change, and Undo would wipe that newer one. Change it on their record in Phoenix instead.`,
    };
  }
  // 🔒 Inside its day or not at all: the time is checked by the same statement that moves it.
  const moved = await ports.move(fix.id, ["approved"], { status: "undone", undoneAt: now.toISOString(), undoneByHrId: input.actorHrId }, { undoUntilAtLeast: now.toISOString() });
  if (!moved) return afresh();
  try {
    await writeValue(ports, moved, oldValue, input.actorHrId, "restore");
  } catch (error) {
    logError("Phoenix Support could not put a record back for an undo; the change stays approved.", { error: supportLoggable(error), labels: { event: "support_bot_fix_undo_failed" } });
    const back = await ports.move(fix.id, ["undone"], { status: "approved", undoneAt: null, undoneByHrId: null }).catch(() => null);
    return { buttons: supportFixButtons(back ?? fix, now), fix: back ?? fix, text: `${who}'s ${label} could not be put back just now. The change stands; try Undo again in a moment.` };
  }
  const wiped = (await ports.move(fix.id, ["undone"], { status: "undone", wipeAt: now.toISOString() }).catch(() => null)) ?? moved;
  const told = await ports.tell(wiped, "fix_undone");
  await ports.audit({ action: "undo", actorHrId: input.actorHrId, fix: wiped });
  return { buttons: [], fix: wiped, text: `Undone. ${who}'s ${label} is back to: ${supportFixValueLine(fix.field, oldValue)}. ${told ? "They were told." : "They could not be told on Telegram."}` };
}

// ── On the real services ──

async function liveReadRecord(hrId: string): Promise<SupportFixRecord | null> {
  const details = await readEmployeeContactDetails(hrId);
  if (!details) return null;
  return { address: { ...details.residence }, mobile: details.mobileNumber };
}

/**
 * The card to the owner: his own chat with the bot, with Approve and Do not approve; the bell and the phone
 * beside it; the notification bot only for a Super Admin with no such chat; at night the bell alone. NEVER
 * EMAIL — the same channel rule as a hand-over (`supportAlertChannels`). The Super Admin alone. Never throws.
 */
async function liveProposeToOwner(fix: SupportFix): Promise<void> {
  try {
    const now = new Date();
    const desk = await loadSupportOwnerDesk({ fresh: true });
    const night = supportIsNight(desk, cairoHourMinute(now).hour);
    const recipients = await loadSupportAlertRecipients({ ...desk, away: false, standInHrId: null });
    const { message, title } = supportFixNoticeText(fix);
    const screen = supportBotPhoenixUrl(SUPPORT_FIX_ADMIN_PATH);
    for (const recipientHrId of recipients) {
      try {
        const chatId = night ? null : await findSupportChatOfPerson(recipientHrId);
        const buttons: SupportBotButton[][] = [...supportFixButtons(fix, now), ...(screen ? [[{ kind: "link" as const, label: "Open Phoenix Support", url: screen }]] : [])];
        const sent = chatId ? await sendSupportBotMessage({ buttons, chatId, text: supportFixCardText(fix) }) : null;
        await createSystemNotification({
          actionUrl: SUPPORT_FIX_ADMIN_PATH,
          category: "general",
          channels: supportAlertChannels({ inOwnChat: sent?.ok === true, night }),
          eventType: SUPPORT_BOT_FIX_EVENT,
          message,
          metadata: { idempotencyKey: `support_bot:fix:${fix.id}:${recipientHrId}` },
          module: SUPPORT_BOT_NOTIFICATION_MODULE,
          priority: "high",
          recipientHrId,
          title,
        });
      } catch (error) {
        logError("A Phoenix Support correction request could not reach one recipient.", { error: supportLoggable(error), labels: { event: "support_bot_fix_card_failed" } });
      }
    }
  } catch (error) {
    logError("A Phoenix Support correction request could not be sent; it is still on the Fixes tab.", { error: supportLoggable(error), labels: { event: "support_bot_fix_card_failed" } });
  }
}

/** One fixed text to the person, in their language, with "Talk to Omar Gawish" under a refusal or an undo. Never throws. */
async function liveTell(fix: SupportFix, key: SupportWordingKey): Promise<boolean> {
  try {
    if (!fix.chatId) return false;
    // Somebody who has left, or whose login was switched off, is not written to.
    if (!(await loadSupportPerson(fix.hrId))) return false;
    const wording = await loadSupportWordingOverrides();
    const text = renderSupportWording(key, fix.language, wording);
    const owner: SupportBotButton = { data: encodeSupportTap({ answer: "owner", kind: "after" }), kind: "tap", label: renderSupportWording("btn_owner", fix.language, wording) };
    const buttons = key === "fix_rejected" || key === "fix_undone" ? [[owner]] : null;
    const sent = await sendSupportBotMessage({ buttons, chatId: fix.chatId, text });
    if (fix.conversationId) {
      // The outcome of a correction is a note from the desk: one Telegram did not take is offered again for an hour (resend.ts).
      const resend = supportResendPlan(sent, { buttons, kind: "note", text }, new Date());
      await recordSupportMessage({ author: "bot", body: text, conversationId: fix.conversationId, direction: "out", kind: "text", ...(resend ? { resend } : {}), sendError: sent.ok ? null : sent.error, wordingKey: key }).catch((error) => {
        logError("A Phoenix Support message about a correction was sent but could not be kept on the ticket.", { error: supportLoggable(error), labels: { event: "support_bot_fix_record_failed" } });
      });
    }
    return sent.ok;
  } catch (error) {
    logError("Phoenix Support could not tell a person about their correction.", { error: supportLoggable(error), labels: { event: "support_bot_fix_tell_failed" } });
    return false;
  }
}

const AUDIT_VERBS: Record<SupportFixAction, string> = { approve: "approved and changed", reject: "not approved", undo: "undone" };

async function liveAudit(input: { action: SupportFixAction; actorHrId: string | null; fix: SupportFix }): Promise<void> {
  const label = supportFixFieldLabel(input.fix.field);
  await writeAuditLog({
    actorLoginId: hrIdForStorage(input.actorHrId),
    entityId: input.fix.id,
    entityType: "support_bot_fix",
    // Which detail and whose — never the detail itself.
    newValues: { action: input.action, detail: label, employee: input.fix.hrId, status: input.fix.status, undoUntil: input.fix.undoUntil },
    summary: `Phoenix Support: ${whoOf(input.fix)}'s ${label}, asked for by them, ${AUDIT_VERBS[input.action]} by the Super Admin.`,
  });
}

export function liveSupportFixPorts(): SupportFixPorts {
  return {
    applyAddress: ({ actorHrId, hrId, value }) => setEmployeeResidence({ address: value.address, area: value.area, city: value.city, hrId }, { actorHrId: hrIdForStorage(actorHrId) }),
    applyMobile: ({ actorHrId, hrId, mobile }) => setEmployeeMobileNumber({ hrId, mobileNumber: mobile }, { actorHrId: hrIdForStorage(actorHrId) }),
    audit: liveAudit,
    create: createSupportFix,
    get: getSupportFix,
    move: moveSupportFix,
    now: () => new Date(),
    propose: liveProposeToOwner,
    readRecord: liveReadRecord,
    restoreAddress: ({ actorHrId, hrId, value }) =>
      restoreEmployeeResidence(
        { address: value.address, area: value.area, city: value.city, geocodeStatus: value.geocodeStatus ?? null, hrId, latitude: value.latitude ?? null, longitude: value.longitude ?? null },
        { actorHrId: hrIdForStorage(actorHrId) },
      ),
    tell: liveTell,
  };
}
