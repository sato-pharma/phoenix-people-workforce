// Phoenix Support — the parts of the desk that are the Super Admin's ALONE (Phase 2): the guide pages he
// approves, the answers he saved, and his own desk — the away switch, the stand-in he names, the hours a
// digest goes out and the hours nothing does.
//
// Every route that calls into this file asks `canManageSupportBot` first. A stand-in may do everything
// with employees' chats while the owner is away (admin.ts), and nothing here: these are the texts the bot
// may send BY ITSELF and the switch that gives the stand-in their access, so they stay with the one person
// who answers for them (owner, 6 Dec 2026).
//
// What it hands a browser carries no HR ID: a person on the stand-in list is a name, a role and an opaque
// key (`supportStandInKey`) that only this file can turn back into a person, by matching it against the
// list it would offer again.

import { createHash } from "node:crypto";

import { writeAuditLog } from "@/lib/admin/audit";
import { isPortalShellRole } from "@/lib/auth/portal-shell-roles";
import { isTerminalEmploymentStatus } from "@/lib/auth/session-lifecycle";
import { canonicalHrIdKey, hrIdForStorage, hrIdLookupKeys, hrIdsMatch } from "@/lib/hr-id";
import { validationError } from "@/lib/http/api-errors";
import { isUuid } from "@/lib/http/uuid";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { supportCairoTime, type SupportDeskActor } from "@/lib/support-bot/admin";
import {
  SUPPORT_GUIDES,
  findSupportGuide,
  supportGuideEditProblems,
  supportGuideFingerprint,
  supportGuideState,
  type SupportGuide,
  type SupportGuideState,
} from "@/lib/support-bot/guides";
import {
  SUPPORT_ANSWER_QUESTION_PENDING,
  deleteSupportAnswer,
  getSupportAnswer,
  listSupportAnswers,
  listSupportGuideApprovals,
  loadSupportOwnerDesk,
  removeSupportGuideApproval,
  saveSupportGuideApproval,
  saveSupportOwnerDesk,
  updateSupportAnswer,
} from "@/lib/support-bot/owner-store";
import {
  SUPPORT_BOT_LANGUAGES,
  SUPPORT_OWNER_REPLY_MAX,
  parseSupportOwnerDesk,
  supportIsNight,
  type SupportBotLanguage,
  type SupportOwnerDesk,
} from "@/lib/support-bot/rules";
import { findSupportChatOfPerson, loadSupportPerson } from "@/lib/support-bot/store";

type Row = Record<string, unknown>;

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

function auditActor(actor: SupportDeskActor): string | null {
  return actor.loginId ?? actor.hrId ?? null;
}

// ── Guide pages ──

export type SupportGuideView = {
  audience: string;
  key: string;
  /** The address in Phoenix the page is about, or null. */
  path: string | null;
  state: SupportGuideState;
  /** Each language: the text written from the screen, and the owner's own edit of it when he made one. */
  texts: Record<SupportBotLanguage, { original: string; saved: string | null }>;
  title: Record<SupportBotLanguage, string>;
};

export type SupportGuidesView = { counts: Record<SupportGuideState, number>; guides: SupportGuideView[] };

function guideView(guide: SupportGuide, approvals: Awaited<ReturnType<typeof listSupportGuideApprovals>>): SupportGuideView {
  const approval = approvals.get(guide.key);
  return {
    audience: guide.audience,
    key: guide.key,
    path: guide.path,
    state: supportGuideState(guide, approvals),
    texts: {
      ar: { original: guide.body.ar, saved: approval?.bodyAr ?? null },
      en: { original: guide.body.en, saved: approval?.bodyEn ?? null },
    },
    title: { ar: guide.title.ar, en: guide.title.en },
  };
}

export async function loadSupportGuidesView(): Promise<SupportGuidesView> {
  const approvals = await listSupportGuideApprovals();
  const guides = SUPPORT_GUIDES.map((guide) => guideView(guide, approvals));
  const counts: Record<SupportGuideState, number> = { approved: 0, changed: 0, waiting: 0 };
  for (const guide of guides) counts[guide.state] += 1;
  return { counts, guides };
}

function requireGuide(key: unknown): SupportGuide {
  const guide = typeof key === "string" ? findSupportGuide(key.trim()) : null;
  if (!guide) throw validationError("That is not a guide page the bot has.");
  return guide;
}

/**
 * Approves pages, one or many (the plan: "approved by the owner in batches"). What is approved is the text
 * AS IT STANDS IN PHOENIX TODAY — its digest is what the row keeps — so a page rewritten later stops being
 * sent until he has read the new text. On a changed page the screen moved under the text, so an edit he
 * made for the old one may describe a button that is gone: approving takes the new text, and his edit of
 * the old one is dropped.
 */
export async function approveSupportGuidesByOwner(input: { actor: SupportDeskActor; keys: unknown }): Promise<SupportGuidesView> {
  const asked = Array.isArray(input.keys) ? input.keys : [];
  if (asked.length === 0) throw validationError("Choose at least one page to approve.");
  const guides = [...new Map(asked.map((key) => requireGuide(key)).map((guide) => [guide.key, guide])).values()];
  const approvals = await listSupportGuideApprovals();
  const approved: string[] = [];
  for (const guide of guides) {
    if (supportGuideState(guide, approvals) === "approved") continue;
    // Waiting has no edit of his to keep; changed drops the one made for the text that was replaced.
    await saveSupportGuideApproval({ actorHrId: input.actor.hrId, bodyAr: null, bodyEn: null, fingerprint: supportGuideFingerprint(guide), key: guide.key });
    approved.push(guide.title.en);
  }
  if (approved.length > 0) {
    await writeAuditLog({
      actorLoginId: auditActor(input.actor),
      entityId: "guides",
      entityType: "support_bot_settings",
      newValues: { approved },
      summary: `Approved ${approved.length} Phoenix Support guide ${approved.length === 1 ? "page" : "pages"}: ${approved.join(", ")}.`,
    });
  }
  return loadSupportGuidesView();
}

/**
 * Saves the owner's own wording of one page, in one language — and approves the page, since he has just
 * written it. Saving the original back clears his edit. A text that lost `{link}` or is too long for one
 * message is refused in his words (`supportGuideEditProblems`).
 */
export async function saveSupportGuideTextByOwner(input: { actor: SupportDeskActor; bodyText: unknown; key: unknown; language: unknown }): Promise<SupportGuidesView> {
  const guide = requireGuide(input.key);
  const language = SUPPORT_BOT_LANGUAGES.find((candidate) => candidate === input.language);
  if (!language) throw validationError("Choose English or Arabic.");
  const bodyText = typeof input.bodyText === "string" ? input.bodyText.replace(/\r\n/g, "\n").trim() : "";
  const problems = supportGuideEditProblems(guide, language, bodyText);
  if (problems.length > 0) throw validationError(problems.join(" "));
  const approvals = await listSupportGuideApprovals();
  // His edit of the OTHER language is kept only while the page is the one he approved.
  const earlier = supportGuideState(guide, approvals) === "approved" ? approvals.get(guide.key) : undefined;
  const original = language === "ar" ? guide.body.ar : guide.body.en;
  const mine = bodyText === original.trim() ? null : bodyText;
  await saveSupportGuideApproval({
    actorHrId: input.actor.hrId,
    bodyAr: language === "ar" ? mine : (earlier?.bodyAr ?? null),
    bodyEn: language === "en" ? mine : (earlier?.bodyEn ?? null),
    fingerprint: supportGuideFingerprint(guide),
    key: guide.key,
  });
  await writeAuditLog({
    actorLoginId: auditActor(input.actor),
    entityId: `guide:${guide.key}:${language}`,
    entityType: "support_bot_settings",
    newValues: { bodyText: mine, key: guide.key, language },
    oldValues: { bodyText: (language === "ar" ? earlier?.bodyAr : earlier?.bodyEn) ?? original },
    summary: `${mine ? "Changed" : "Put back"} the ${language === "ar" ? "Arabic" : "English"} text of the Phoenix Support guide page "${guide.title.en}" and approved it.`,
  });
  return loadSupportGuidesView();
}

/** Stops a page being sent: its approval is removed, and it waits for him again. */
export async function withdrawSupportGuideByOwner(input: { actor: SupportDeskActor; key: unknown }): Promise<SupportGuidesView> {
  const guide = requireGuide(input.key);
  await removeSupportGuideApproval(guide.key);
  await writeAuditLog({
    actorLoginId: auditActor(input.actor),
    entityId: `guide:${guide.key}`,
    entityType: "support_bot_settings",
    newValues: { approved: false, key: guide.key },
    summary: `Stopped the Phoenix Support guide page "${guide.title.en}" being sent.`,
  });
  return loadSupportGuidesView();
}

// ── Answers he saved ──

export type SupportAnswerView = {
  answerText: string;
  id: string;
  isActive: boolean;
  language: SupportBotLanguage;
  question: string;
  timesSent: number;
  updatedAtText: string | null;
};

export async function loadSupportAnswersView(): Promise<SupportAnswerView[]> {
  return (await listSupportAnswers()).map((answer) => ({
    answerText: answer.answerText,
    id: answer.id,
    isActive: answer.isActive,
    language: answer.language,
    question: answer.question,
    timesSent: answer.timesSent,
    updatedAtText: supportCairoTime(answer.updatedAt),
  }));
}

const oneLine = (value: unknown): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

async function requireAnswer(id: unknown) {
  const answer = typeof id === "string" && isUuid(id) ? await getSupportAnswer(id) : null;
  if (!answer) throw validationError("That saved answer could not be found.");
  return answer;
}

/** Changes a saved answer's words, the question it answers, or switches it off and on. */
export async function saveSupportAnswerByOwner(input: { actor: SupportDeskActor; answerText?: unknown; id: unknown; isActive?: unknown; question?: unknown }): Promise<SupportAnswerView[]> {
  const answer = await requireAnswer(input.id);
  const patch: { answerText?: string; isActive?: boolean; question?: string } = {};
  if (input.question !== undefined) {
    const question = oneLine(input.question);
    if (question.length < 3) throw validationError("Write the question this answer is for.");
    if (question.length > 500) throw validationError(`The question is ${question.length} characters; it holds 500 at most.`);
    patch.question = question;
  }
  if (input.answerText !== undefined) {
    const answerText = typeof input.answerText === "string" ? input.answerText.replace(/\r\n/g, "\n").trim() : "";
    if (!answerText) throw validationError("Write the answer, or delete it instead.");
    if (answerText.length > SUPPORT_OWNER_REPLY_MAX) throw validationError(`This answer is ${answerText.length} characters; one message holds ${SUPPORT_OWNER_REPLY_MAX}.`);
    patch.answerText = answerText;
  }
  if (input.isActive !== undefined) patch.isActive = input.isActive === true;
  if (Object.keys(patch).length === 0) throw validationError("Nothing was changed.");
  // An answer saved from a ticket with no typed question waits, switched off, under a placeholder. The bot
  // matches a new message to the QUESTION, so it stays off until a real one is written.
  if ((patch.isActive ?? answer.isActive) && (patch.question ?? answer.question) === SUPPORT_ANSWER_QUESTION_PENDING) {
    throw validationError("Write the question this answer is for before you switch it on.");
  }
  await updateSupportAnswer({ actorHrId: input.actor.hrId, id: answer.id, ...patch });
  await writeAuditLog({
    actorLoginId: auditActor(input.actor),
    entityId: answer.id,
    entityType: "support_bot_settings",
    newValues: { ...patch },
    oldValues: { answerText: answer.answerText, isActive: answer.isActive, question: answer.question },
    summary: patch.isActive === false ? "Switched off a saved Phoenix Support answer." : patch.isActive === true && !patch.answerText && !patch.question ? "Switched on a saved Phoenix Support answer." : "Changed a saved Phoenix Support answer.",
  });
  return loadSupportAnswersView();
}

export async function deleteSupportAnswerByOwner(input: { actor: SupportDeskActor; id: unknown }): Promise<SupportAnswerView[]> {
  const answer = await requireAnswer(input.id);
  await deleteSupportAnswer(answer.id);
  await writeAuditLog({
    actorLoginId: auditActor(input.actor),
    entityId: answer.id,
    entityType: "support_bot_settings",
    newValues: { deleted: true },
    oldValues: { answerText: answer.answerText, question: answer.question },
    summary: "Deleted a saved Phoenix Support answer.",
  });
  return loadSupportAnswersView();
}

// ── His own desk: away, the stand-in, the digests, the night ──

/** What a person on the stand-in list is known by in the browser. Never their HR ID. */
export function supportStandInKey(hrId: string): string {
  return createHash("sha256").update(`phoenix-support-stand-in:${canonicalHrIdKey(hrId)}`).digest("hex").slice(0, 24);
}

/**
 * `screen` is whether that login opens Phoenix's admin screens, where the Phoenix Support page lives
 * (`resolveNavigationMode`'s own rule). Somebody whose login opens the employee portal instead can still
 * stand in — from their own chat with the bot on Telegram, which carries every button.
 */
type Candidate = { hrId: string; key: string; label: string; name: string; screen: boolean };

/**
 * Everybody who could be named: an active login that is not a test account and not a Super Admin, whose
 * employment has not ended. The label is the name and the role, so two people with one name can be told
 * apart without an ID.
 */
async function loadStandInCandidates(): Promise<Candidate[]> {
  const db = getSupabaseAdmin();
  const accounts = await db.from("app_auth_users").select("hr_id,name,role,is_active,is_test_persona").eq("is_active", true);
  if (accounts.error) throw accounts.error;
  const rows = ((accounts.data ?? []) as Row[]).filter((row) => row.is_test_persona !== true && row.role !== "Super Admin" && text(row.hr_id));
  const lookup = [...new Set(rows.flatMap((row) => hrIdLookupKeys(String(row.hr_id))))];
  const employees: Row[] = [];
  for (let start = 0; start < lookup.length; start += 200) {
    const part = await db.from("employees").select("hr_id,full_name,employment_status").in("hr_id", lookup.slice(start, start + 200));
    if (part.error) throw part.error;
    employees.push(...((part.data ?? []) as Row[]));
  }
  const byKey = new Map<string, Row>();
  for (const employee of employees) {
    const key = canonicalHrIdKey(String(employee.hr_id ?? ""));
    if (key && !byKey.has(key)) byKey.set(key, employee);
  }
  const seen = new Set<string>();
  const candidates: Candidate[] = [];
  for (const row of rows) {
    const hrId = String(row.hr_id);
    const personKey = canonicalHrIdKey(hrId);
    if (!personKey || seen.has(personKey)) continue;
    const employee = byKey.get(personKey) ?? null;
    if (employee && isTerminalEmploymentStatus(text(employee.employment_status))) continue;
    const name = text(employee?.full_name) ?? text(row.name);
    if (!name) continue;
    seen.add(personKey);
    const role = text(row.role);
    candidates.push({ hrId: text(employee?.hr_id) ?? hrId, key: supportStandInKey(hrId), label: role ? `${name} — ${role}` : name, name, screen: role === "CEO" || !isPortalShellRole(role) });
  }
  return candidates.sort((left, right) => left.label.localeCompare(right.label, "en"));
}

export type SupportOwnerDeskView = {
  away: boolean;
  /** Everybody who can be named, by name and role. */
  candidates: Array<{ key: string; label: string }>;
  digestHours: number[];
  nightFromHour: number;
  nightToHour: number;
  /** Whether the signed-in Super Admin has opened Phoenix Support on Telegram: without it a hand-over reaches the bell and the notification bot only. */
  ownTelegram: boolean;
  /** One plain sentence on where the desk stands. */
  says: string;
  /**
   * `screen`: the stand-in's login opens this screen's Chats tab. False means Telegram is where they work.
   * `telegram`: they have opened the Phoenix Support bot on Telegram with their own account.
   */
  standIn: { key: string; name: string; screen: boolean; stillServed: boolean; telegram: boolean } | null;
};

const hourText = (hour: number): string => `${String(hour).padStart(2, "0")}:00`;

function deskSays(desk: SupportOwnerDesk, standInName: string | null): string {
  const night = desk.nightFromHour === desk.nightToHour ? "There are no night hours: a hand-over alerts at any time." : `Nothing is sent between ${hourText(desk.nightFromHour)} and ${hourText(desk.nightToHour)}; what arrives then is on the bell, and one message at ${hourText(desk.nightToHour)} lists it.`;
  const who = desk.away && standInName ? `You are marked away: ${standInName} is also alerted and can answer and close every chat until you switch it off.` : "You are not marked away: employees' chats are open to you alone.";
  return `${who} ${night} What is still waiting is repeated at ${desk.digestHours.map(hourText).join(" and ")}.`;
}

export async function loadSupportOwnerDeskView(actor: SupportDeskActor): Promise<SupportOwnerDeskView> {
  const [desk, candidates, ownChat] = await Promise.all([loadSupportOwnerDesk(), loadStandInCandidates(), actor.hrId ? findSupportChatOfPerson(actor.hrId) : Promise.resolve(null)]);
  let standIn: SupportOwnerDeskView["standIn"] = null;
  if (desk.standInHrId) {
    const listed = candidates.find((candidate) => hrIdsMatch(candidate.hrId, desk.standInHrId));
    const [person, chat] = await Promise.all([loadSupportPerson(desk.standInHrId), findSupportChatOfPerson(desk.standInHrId)]);
    standIn = {
      key: supportStandInKey(desk.standInHrId),
      name: listed?.name ?? person?.fullName ?? "Somebody who is no longer on the list",
      screen: listed?.screen ?? false,
      // Named, but their login was switched off or they left: they are no longer alerted or admitted.
      stillServed: Boolean(listed && person),
      telegram: Boolean(chat),
    };
  }
  return {
    away: desk.away,
    candidates: candidates.map(({ key, label }) => ({ key, label })),
    digestHours: desk.digestHours,
    nightFromHour: desk.nightFromHour,
    nightToHour: desk.nightToHour,
    ownTelegram: Boolean(ownChat),
    says: deskSays(desk, standIn?.name ?? null),
    standIn,
  };
}

function hours(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.map((hour) => (typeof hour === "number" ? hour : Number.parseInt(String(hour), 10))).filter((hour) => Number.isInteger(hour));
}

/**
 * The owner changes his desk. The stand-in must be somebody on the list he was shown; "away" needs a
 * stand-in; a digest hour inside the night hours would never be sent, so it is refused rather than saved.
 */
export async function saveSupportOwnerDeskByOwner(input: {
  actor: SupportDeskActor;
  away: unknown;
  digestHours: unknown;
  nightFromHour: unknown;
  nightToHour: unknown;
  standInKey: unknown;
}): Promise<SupportOwnerDeskView> {
  const candidates = await loadStandInCandidates();
  const askedKey = typeof input.standInKey === "string" ? input.standInKey.trim() : "";
  const standIn = askedKey ? candidates.find((candidate) => candidate.key === askedKey) : null;
  if (askedKey && !standIn) throw validationError("Choose the stand-in from the list.");
  if (standIn && input.actor.hrId && hrIdsMatch(standIn.hrId, input.actor.hrId)) throw validationError("Name somebody else: you are the one being covered.");
  const away = input.away === true;
  if (away && !standIn) throw validationError("Name a stand-in before you switch away on. Without one, nobody would be alerted in your place.");

  const digestHours = [...new Set(hours(input.digestHours))].sort((a, b) => a - b);
  if (digestHours.length < 1 || digestHours.length > 4 || digestHours.some((hour) => hour < 0 || hour > 23)) throw validationError("Choose between one and four hours for the digests.");
  const nightFromHour = hours([input.nightFromHour])[0];
  const nightToHour = hours([input.nightToHour])[0];
  if (nightFromHour === undefined || nightToHour === undefined || nightFromHour < 0 || nightFromHour > 23 || nightToHour < 0 || nightToHour > 23) throw validationError("Choose the hour the night starts and the hour it ends.");
  const inNight = digestHours.filter((hour) => supportIsNight({ nightFromHour, nightToHour }, hour));
  if (inNight.length > 0) throw validationError(`${inNight.map(hourText).join(" and ")} ${inNight.length === 1 ? "is" : "are"} inside the night hours, when nothing is sent. Move ${inNight.length === 1 ? "it" : "them"} or change the night hours.`);

  const desk = parseSupportOwnerDesk({ away, digestHours, nightFromHour, nightToHour, standInHrId: standIn ? hrIdForStorage(standIn.hrId) || standIn.hrId : null });
  const before = await loadSupportOwnerDesk();
  await saveSupportOwnerDesk({ actorHrId: input.actor.hrId, desk });
  const beforeName = before.standInHrId ? (candidates.find((candidate) => hrIdsMatch(candidate.hrId, before.standInHrId))?.name ?? "somebody no longer on the list") : null;
  await writeAuditLog({
    actorLoginId: auditActor(input.actor),
    entityId: "owner_desk",
    entityType: "support_bot_settings",
    newValues: { away: desk.away, digestHours: desk.digestHours, nightFromHour: desk.nightFromHour, nightToHour: desk.nightToHour, standIn: standIn?.name ?? null },
    oldValues: { away: before.away, digestHours: before.digestHours, nightFromHour: before.nightFromHour, nightToHour: before.nightToHour, standIn: beforeName },
    summary: desk.away
      ? `Marked the Phoenix Support desk as away: ${standIn?.name ?? ""} is the stand-in and can open every chat.`
      : `Saved the Phoenix Support desk: not away${standIn ? `, stand-in on file ${standIn.name}` : ", no stand-in named"}.`,
  });
  return loadSupportOwnerDeskView(input.actor);
}
