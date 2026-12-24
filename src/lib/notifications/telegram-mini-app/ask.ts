/**
 * Telegram Mini App — ASKING for leave or an excuse without opening Phoenix (owner, 24 Dec 2026: "Build
 * item 130"). The approvals half of the same screen is service.ts; this is the half every connected
 * employee has: their balance, a leave form, an excuse form and where their last requests stand.
 *
 * THE RULES.
 * 1. WHO IS ASKING is proven the way a decision is: Telegram's signature, then the ONE connected private
 *    chat, then an active, non-test account (resolveMiniAppViewer). A request is only ever filed for the
 *    person whose Telegram it is. Nothing the page sends can name somebody else.
 * 2. THE REQUEST IS THE WEBSITE'S REQUEST. It goes through createVacationRequest / createExcuseRequest, as
 *    that person, so the balance, the overlap refusal, the holiday rule, the evidence rule, the approval
 *    chain and every notice are the same. This file re-implements no leave rule.
 * 3. What the service refuses is shown in its own words, and nothing is filed.
 * 4. A document is taken only from the person's OWN pending upload slot of the right kind, exactly as the
 *    website's submit route checks it. Every slot named is cleared once the person is known, filed or
 *    refused; a slot whose request never got that far is given back by the page (discardOwnUploads).
 * 5. An excuse carries the two checks the website's own form makes before it sends: not a past day, and not
 *    the same half of the same day twice (a second press after a dropped answer would file it again; leave
 *    has its own overlap refusal in the service).
 * 6. A part that could not be read says so. It is never shown as a zero balance or "no requests".
 * 7. "Not sent" is said only when nothing was sent. Once the service has been asked, a fault with no
 *    sentence of its own may have come after the save, so the answer is ASK_UNCONFIRMED: look first.
 *
 * Every read and write comes in through `AskDeps`, so these rules are tested without a database.
 */
import type { AccessContext } from "@/lib/auth/permissions";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { ASK_UNCONFIRMED } from "@/lib/notifications/telegram-mini-app/ask-words";
import type { MiniAppRefusal, MiniAppViewer } from "@/lib/notifications/telegram-mini-app/service";
import type { VacationType, VacationWeeklyOffMode } from "@/lib/vacation/types";

/** The website form's own limits: ten documents on one request, a 500-character note. */
export const ASK_MAX_DOCUMENTS = 10;
export const ASK_NOTE_MAX = 500;
const ASK_TEXT_MAX = 200;
const ASK_REASON_MAX = 1000;

export type AskLeaveDetails = {
  /** Days of annual leave this person can still ask for, less what is already asked for and waiting. */
  availableDays: number;
  /** Annual days asked for and not decided yet. */
  waitingDays: number;
  /** A sentence when the number needs one: the first six months, or no hire date on file. */
  note: string | null;
  /** The people who decide, in order, by name. The HR step is added by the screen. */
  approvers: string[];
  /** The HR team's leave has one approval, the HR Manager's (owner, 8 Nov 2026). */
  hrOnly: boolean;
  weeklyOff: { thursday: VacationWeeklyOffMode; friday: VacationWeeklyOffMode; saturday: VacationWeeklyOffMode };
};

export type AskExcuseDetails = {
  allowance: number;
  remaining: number;
  approver: string | null;
};

export type AskPart<T> = { ok: true; details: T } | { ok: false; message: string };

export type AskLatestTone = "waiting" | "approved" | "refused" | "returned" | "closed";

export type AskLatestRequest = {
  id: string;
  kind: "leave" | "excuse";
  code: string;
  /** "Annual Vacation · 2 days", "Morning excuse". */
  title: string;
  /** "28 Dec 2026 to 29 Dec 2026". */
  when: string;
  status: string;
  tone: AskLatestTone;
  /** Only where the person has something to do that this screen does not offer (a returned request). */
  openUrl: string | null;
  createdAt: string;
};

export type AskHome = {
  name: string;
  leave: AskPart<AskLeaveDetails>;
  /** Null for a person whose job has no excuses: the button is not shown at all. */
  excuse: AskPart<AskExcuseDetails> | null;
  /** Null when they could not be read. */
  latest: AskLatestRequest[] | null;
  /** Whether this person decides anybody's leave, so an empty waiting list is worth saying. */
  decides: boolean;
};

export type AskExcuseRecord = { excuseDate: string; excuseType: string; status: string };

const ASK_UPLOAD_KINDS = ["sick", "compensatory"] as const;
export type AskUploadKind = (typeof ASK_UPLOAD_KINDS)[number];
export type AskFile = { path: string; name: string; type: string };

export type AskLeaveSubmission = {
  vacationType: string;
  dayPart: string;
  startDate: string;
  endDate: string;
  employeeNote: string;
  otherReason: string;
  event: { name: string; date: string; location: string; manager1: string; manager2: string } | null;
  sickFiles: AskFile[];
  eventPhoto: AskFile | null;
};

export type AskLeaveReceipt = {
  code: string;
  typeLabel: string;
  startDate: string;
  endDate: string;
  durationDays: number;
  paidDays: number;
  unpaidDays: number;
};

export type AskExcuseReceipt = { code: string; excuseDate: string; excuseType: string };

export type AskDeps = {
  /** Names this person as the one who wrote, for the history logs. Called before any write. */
  rememberActor: (access: AccessContext) => Promise<void>;
  today: () => string;
  loadName: (access: AccessContext) => Promise<string>;
  loadLeave: (access: AccessContext) => Promise<AskLeaveDetails>;
  /** Null when this person's job has no excuses. */
  loadExcuse: (access: AccessContext) => Promise<AskExcuseDetails | null>;
  loadLatest: (access: AccessContext) => Promise<AskLatestRequest[]>;
  loadOwnExcuses: (access: AccessContext) => Promise<AskExcuseRecord[]>;
  decides: (access: AccessContext) => Promise<boolean>;
  /** Refuses (throws) a person who may not file leave, before any storage is touched. */
  assertMayAskLeave: (access: AccessContext) => Promise<void>;
  /** Whether a storage path is THIS person's own pending slot of this kind. */
  isOwnUpload: (input: { access: AccessContext; kind: AskUploadKind; path: string }) => boolean;
  fileLeave: (access: AccessContext, submission: AskLeaveSubmission) => Promise<AskLeaveReceipt>;
  fileExcuse: (access: AccessContext, input: { excuseDate: string; excuseType: string }) => Promise<AskExcuseReceipt>;
  clearUpload: (path: string) => Promise<void>;
};

export const ASK_LEAVE_UNREADABLE = "Your leave balance could not be read just now. Close this and try again in a minute.";
export const ASK_EXCUSE_UNREADABLE = "Your excuses could not be read just now. Close this and try again in a minute.";
const ASK_NOT_FILED = "This was not sent. Try again in a minute, or send it from Phoenix.";
/** The most pending slots one call clears. Each is one storage delete, and a list of paths costs a caller nothing. */
const MAX_UPLOADS_CLEARED = 50;

/** The service's own sentence, without the "Forbidden:" its access checks begin with. */
function sentenceOf(error: unknown, fallback: string): string {
  return clientSafeErrorMessage(error, fallback).replace(/^Forbidden:\s*/i, "").replace(/^./, (first) => first.toUpperCase());
}

async function part<T>(read: Promise<T>, fallback: string): Promise<AskPart<T>> {
  try {
    return { details: await read, ok: true };
  } catch (error) {
    return { message: sentenceOf(error, fallback), ok: false };
  }
}

/** Rule 6: everything the screen opens with. One part failing never empties the others. */
export async function readAskHome(viewer: MiniAppViewer, deps: AskDeps): Promise<AskHome> {
  const { access } = viewer;
  const [name, leave, excuse, latest, decides] = await Promise.all([
    deps.loadName(access).catch(() => ""),
    part(deps.loadLeave(access), ASK_LEAVE_UNREADABLE),
    part(deps.loadExcuse(access), ASK_EXCUSE_UNREADABLE),
    deps.loadLatest(access).catch(() => null),
    deps.decides(access).catch(() => false),
  ]);
  return {
    decides,
    excuse: excuse.ok ? (excuse.details ? { details: excuse.details, ok: true } : null) : excuse,
    latest,
    leave,
    name,
  };
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function refused(message: string, status = 400): MiniAppRefusal {
  return { message, ok: false, status };
}

function readFiles(value: unknown): AskFile[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return null;
  const files: AskFile[] = [];
  for (const entry of value) {
    const record = entry && typeof entry === "object" ? (entry as Record<string, unknown>) : null;
    const path = record && typeof record.path === "string" ? record.path.trim() : "";
    if (!path) return null;
    files.push({ name: text(record?.name, 200), path, type: text(record?.type, 100) });
  }
  return files;
}

/** The leave types this screen offers: the website form's own four. Emergency is chosen by the service. */
export const ASK_LEAVE_TYPES = ["annual", "sick", "other", "compensatory"] as const satisfies readonly VacationType[];

/** Rules 1 to 4: one leave request, filed through the leave service as this person. */
export async function askForLeave(
  viewer: MiniAppViewer,
  body: Record<string, unknown>,
  deps: AskDeps,
): Promise<{ ok: true; receipt: AskLeaveReceipt } | MiniAppRefusal> {
  const { access } = viewer;
  const documents = readFiles(body.sickFiles);
  const photos = readFiles(body.eventPhoto ? [body.eventPhoto] : []);
  if (!documents || !photos) return refused("A file could not be read. Attach it again and send.");
  // Every path is matched to this person before one is read, filed or cleared (rule 4).
  const mine = (file: AskFile, kind: AskUploadKind) => deps.isOwnUpload({ access, kind, path: file.path });
  if (!documents.every((file) => mine(file, "sick")) || !photos.every((file) => mine(file, "compensatory"))) {
    return refused("The attached file does not match your upload. Attach it again and send.");
  }
  const uploads = [...documents, ...photos].slice(0, MAX_UPLOADS_CLEARED).map((file) => file.path);
  let asked = false;
  try {
    const vacationType = ASK_LEAVE_TYPES.find((type) => type === body.vacationType);
    if (!vacationType) return refused("Choose the type of leave.");
    const startDate = text(body.startDate, 10);
    const endDate = text(body.endDate, 10);
    if (!isDay(startDate) || !isDay(endDate)) return refused("Choose the days first.");
    // Only the files the chosen type takes: a sick note left over from a changed mind is not filed.
    const sickFiles = vacationType === "sick" ? documents : [];
    const eventPhoto = vacationType === "compensatory" ? (photos[0] ?? null) : null;
    try {
      await deps.assertMayAskLeave(access);
    } catch (error) {
      return refused(sentenceOf(error, ASK_NOT_FILED), 403);
    }
    if (sickFiles.length > ASK_MAX_DOCUMENTS) {
      return refused(`Up to ${ASK_MAX_DOCUMENTS} documents can go with one request. Add the rest in Phoenix afterwards.`);
    }
    const event = body.event && typeof body.event === "object" ? (body.event as Record<string, unknown>) : {};
    await deps.rememberActor(access);
    asked = true;
    const receipt = await deps.fileLeave(access, {
      dayPart: text(body.dayPart, 20),
      employeeNote: text(body.employeeNote, ASK_NOTE_MAX),
      endDate,
      event:
        vacationType === "compensatory"
          ? {
              date: text(event.date, 10),
              location: text(event.location, ASK_TEXT_MAX),
              manager1: text(event.manager1, ASK_TEXT_MAX),
              manager2: text(event.manager2, ASK_TEXT_MAX),
              name: text(event.name, ASK_TEXT_MAX),
            }
          : null,
      eventPhoto,
      otherReason: vacationType === "other" ? text(body.otherReason, ASK_REASON_MAX) : "",
      sickFiles,
      startDate,
      vacationType,
    });
    return { ok: true, receipt };
  } catch (error) {
    return refused(sentenceOf(error, asked ? ASK_UNCONFIRMED : ASK_NOT_FILED), 422);
  } finally {
    await Promise.all(uploads.map((path) => deps.clearUpload(path).catch(() => undefined)));
  }
}

/**
 * Rule 4, the other way round: the page gives back slots it filled and never sent with a request (a third
 * photo that failed, a refusal before the person was known, the window closed half way). Medical papers are
 * not left behind. The person's own pending slots only, and one foreign path clears nothing.
 */
export async function discardOwnUploads(viewer: MiniAppViewer, paths: unknown, deps: AskDeps): Promise<{ ok: true } | MiniAppRefusal> {
  if (!Array.isArray(paths) || paths.length === 0 || paths.length > MAX_UPLOADS_CLEARED) return refused("No files were named.");
  const own = (path: unknown): path is string =>
    typeof path === "string" && ASK_UPLOAD_KINDS.some((kind) => deps.isOwnUpload({ access: viewer.access, kind, path }));
  if (!paths.every(own)) return refused("These files are not yours to remove.");
  try {
    await Promise.all(paths.map((path) => deps.clearUpload(path)));
    return { ok: true };
  } catch {
    return refused("The files could not be removed just now.", 503);
  }
}

/** Rules 1, 2, 3 and 5: one excuse, filed through the excuse service as this person. */
export async function askForExcuse(
  viewer: MiniAppViewer,
  body: Record<string, unknown>,
  deps: AskDeps,
): Promise<{ ok: true; receipt: AskExcuseReceipt } | MiniAppRefusal> {
  const { access } = viewer;
  const excuseType = body.excuseType === "morning" || body.excuseType === "afternoon" ? body.excuseType : null;
  if (!excuseType) return refused("Choose morning or afternoon.");
  const excuseDate = text(body.excuseDate, 10);
  if (!isDay(excuseDate)) return refused("Choose the day first.");
  if (excuseDate < deps.today()) return refused("An excuse cannot be sent for a day that has passed.");
  let asked = false;
  try {
    const twice = (await deps.loadOwnExcuses(access)).some(
      (row) =>
        row.excuseDate === excuseDate &&
        row.excuseType === excuseType &&
        (row.status === "pending_manager" || row.status === "approved"),
    );
    if (twice) return refused(`You already have ${excuseType === "morning" ? "a morning" : "an afternoon"} excuse on that day.`, 409);
    await deps.rememberActor(access);
    asked = true;
    return { ok: true, receipt: await deps.fileExcuse(access, { excuseDate, excuseType }) };
  } catch (error) {
    return refused(sentenceOf(error, asked ? ASK_UNCONFIRMED : ASK_NOT_FILED), 422);
  }
}
