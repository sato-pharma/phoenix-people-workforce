/**
 * Telegram Mini App — the approvals screen inside Telegram (owner, 15 Dec 2026: "Telegram Mini App").
 *
 * The Approve / Reject buttons on a Telegram notice (telegram-one-tap/) decide one request from the
 * message. This is the same decision with the whole request in front of the decider: the Phoenix bot's
 * "Requests" menu button opens a small Phoenix screen listing every leave and excuse request waiting for
 * THEM, with its dates, days, balance and note, and the earlier-leave warning where there is one. The same
 * screen lets any connected employee ask for their own leave or excuse (24 Dec 2026): ask.ts.
 *
 * THE RULES — the one-tap rules, because it is the one-tap decision with more on screen.
 * 1. WHO IS DECIDING is proven by Telegram's signature on the Mini App's initData (init-data.ts), and
 *    mapped to Phoenix through the CONNECTED PRIVATE CHAT, exactly as a button press is: a private
 *    chat's id is the Telegram user's id. No Phoenix session or cookie is made; every call proves it again.
 * 2. One chat, one person: a Telegram account connected to two Phoenix accounts decides nothing here.
 * 3. The list is the approvals hub's own list (getVacationApprovalsForResponder,
 *    getExcuseApprovalsForResponder) as that person: their role, their scope, their turn. Only a leave
 *    whose Approve is live for them is listed; a request they can only watch is not.
 * 4. The decision goes through THE SAME SERVICE the decision page and the one-tap button call, as that
 *    person, never with the stalled-approver override. A rejection always carries the reason they type.
 * 5. Leave is not approved over an EARLIER waiting leave of the same person (the one-tap rule).
 * 6. Money is never decided here — expenses, outstation and direct orders stay on their own screens.
 *    The kinds are leave and excuse; anything else is refused before any read.
 *
 * Every read and decision comes in through `MiniAppDeps`, so these rules are tested without a database.
 */
import type { AccessContext } from "@/lib/auth/permissions";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { isUuid } from "@/lib/http/uuid";
import {
  miniAppRefusalMessage,
  verifyMiniAppInitData,
} from "@/lib/notifications/telegram-mini-app/init-data";
import type { OneTapDeps } from "@/lib/notifications/telegram-one-tap/handle";

/** The two kinds the Mini App lists and decides. Money modules are never here (rule 6). */
export const MINI_APP_KINDS = ["leave", "excuse"] as const;
export type MiniAppKind = (typeof MINI_APP_KINDS)[number];

/** The longest reason kept — the one-tap limit, so both doors store the same note. */
export const MINI_APP_REASON_MAX = 500;

export type MiniAppItem = {
  kind: MiniAppKind;
  id: string;
  code: string;
  employeeName: string;
  /** "Annual leave · 3 days", "Morning excuse". */
  title: string;
  /** "16 Dec 2026 to 18 Dec 2026", or the excuse's one day. */
  when: string;
  submittedAt: string;
  /** What the employee wrote, if anything. */
  note: string | null;
  /** Leave only: the balance before and after, as the decision page shows it. */
  balance: { before: number; after: number } | null;
  /** Leave only: the earlier waiting request this one must not be approved over. */
  earlierWaiting: string | null;
  /** Leave only: Quality needs this person on one of these days. Shown, and it blocks nothing. */
  aegisDays: string | null;
  /** The request's own Phoenix page, for anything the Mini App does not show. */
  openUrl: string | null;
};

export type MiniAppViewer = { access: AccessContext; hrId: string };

export type MiniAppRefusal = { ok: false; status: number; message: string };

export type MiniAppDeps = {
  botToken: () => string | null;
  nowMs: () => number;
  chatHrIds: OneTapDeps["chatHrIds"];
  accessFor: OneTapDeps["accessFor"];
  decide: OneTapDeps["decide"];
  earlierWaiting: OneTapDeps["earlierWaiting"];
  /** The leave requests whose Approve is live for this person, already shaped (earlierWaiting left null). */
  loadLeave: (access: AccessContext) => Promise<MiniAppItem[]>;
  /** The excuse requests waiting for this person as their manager. */
  loadExcuses: (access: AccessContext) => Promise<MiniAppItem[]>;
};

/** Rule 1 and 2: the Phoenix person behind a signed initData, or why not. */
export async function resolveMiniAppViewer(
  initData: unknown,
  deps: MiniAppDeps,
): Promise<{ ok: true; viewer: MiniAppViewer } | MiniAppRefusal> {
  const verified = verifyMiniAppInitData(initData, deps.botToken(), deps.nowMs());
  if (!verified.ok) {
    return { message: miniAppRefusalMessage(verified.reason), ok: false, status: verified.reason === "no_bot" ? 503 : 401 };
  }
  const hrIds = await deps.chatHrIds(verified.telegramUserId);
  if (hrIds.length === 0) {
    return {
      message: "This Telegram account is not connected to Phoenix. Connect it from your Phoenix home page, then press Requests again.",
      ok: false,
      status: 403,
    };
  }
  if (hrIds.length > 1) {
    return {
      message: "This Telegram account is connected to more than one Phoenix account, so nothing can be sent or decided here. Use Phoenix.",
      ok: false,
      status: 409,
    };
  }
  const hrId = hrIds[0];
  const access = await deps.accessFor(hrId);
  if (!access) return { message: "Your Phoenix account is not active. Ask HR.", ok: false, status: 403 };
  return { ok: true, viewer: { access, hrId } };
}

/** Rule 3 and 5: everything waiting for this person, oldest first, each leave with its earlier-waiting warning. */
export async function listMiniAppItems(viewer: MiniAppViewer, deps: MiniAppDeps): Promise<MiniAppItem[]> {
  const [leave, excuses] = await Promise.all([deps.loadLeave(viewer.access), deps.loadExcuses(viewer.access)]);
  const withWarnings = await Promise.all(
    leave.map(async (item) => ({ ...item, earlierWaiting: await deps.earlierWaiting(item.id).catch(() => null) })),
  );
  return [...withWarnings, ...excuses].sort((left, right) => left.submittedAt.localeCompare(right.submittedAt));
}

export type MiniAppDecisionInput = { kind: unknown; id: unknown; decision: unknown; reason: unknown };

/** Rule 4, 5 and 6: one decision, through the module's own service, as this person. */
export async function decideMiniAppItem(
  viewer: MiniAppViewer,
  input: MiniAppDecisionInput,
  deps: MiniAppDeps,
): Promise<{ ok: true; decision: "approve" | "reject" } | MiniAppRefusal> {
  const kind = MINI_APP_KINDS.find((candidate) => candidate === input.kind);
  if (!kind) return { message: "Only leave and excuse requests are decided here. Decide anything else in Phoenix.", ok: false, status: 400 };
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!isUuid(id)) return { message: "This request could not be read. Close the window and press Requests again.", ok: false, status: 400 };
  const decision = input.decision === "approve" || input.decision === "reject" ? input.decision : null;
  if (!decision) return { message: "Choose Approve or Reject.", ok: false, status: 400 };
  const reason = typeof input.reason === "string" ? input.reason.trim().replace(/\s+/g, " ").slice(0, MINI_APP_REASON_MAX) : "";
  if (decision === "reject" && !reason) {
    return { message: "Write the reason first. The employee reads it.", ok: false, status: 400 };
  }
  if (decision === "approve" && kind === "leave") {
    let earlier: string | null;
    try {
      earlier = await deps.earlierWaiting(id);
    } catch {
      // A check that could not be read is never "nothing earlier is waiting": the approval takes the paid balance.
      return { message: "This could not be checked just now. Decide it in Phoenix.", ok: false, status: 503 };
    }
    if (earlier) return { message: earlier, ok: false, status: 409 };
  }
  try {
    // version 0: leave and excuse decisions read the request's own state; they carry no plan version.
    await deps.decide({ access: viewer.access, decision, id, kind, reason: decision === "reject" ? reason : null, version: 0 });
  } catch (error) {
    return { message: clientSafeErrorMessage(error, "This could not be decided here. Decide it in Phoenix."), ok: false, status: 422 };
  }
  return { decision, ok: true };
}
