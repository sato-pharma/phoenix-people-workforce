import {
  botJobAnswer,
  botQuestionsAnswer,
  contactGapsAnswer,
  findCvAnswer,
  hiredFromAnswer,
  hireSourcesAnswer,
  hiringCandidateAnswer,
  type HiringCandidate,
  intakeAnswer,
  intakeChannelAnswer,
  interviewResultsAnswer,
  jobCandidatesAnswer,
  jobVacanciesAnswer,
  joinersAnswer,
  newCvsAnswer,
  pipelineAnswer,
  postsAnswer,
  repBoardAnswer,
  repJourneyAnswer,
  type RepOnBoard,
  returnedAnswer,
  sayableAnswers,
  sentMessagesAnswer,
  sentToMeAnswer,
  sheetLinksAnswer,
  stuckAnswer,
  templatesAnswer,
  waitingChatsAnswer,
  whatsappApplicantAnswer,
  whatsappApplicantsAnswer,
  type WhatsAppPerson,
} from "@/lib/fino/hr/hiring-answers.ts";
import type { FinoAnswer, FinoText } from "@/lib/fino/types.ts";

/** Everyone here is invented. */
const today = "2026-12-28";
const href = "/recruitment";
const SHERIF: FinoText = { ar: "شريف عادل", en: "Sherif Adel" };
const HANY: FinoText = { ar: "هاني سمير", en: "Hany Samir" };
const REP: FinoText = { ar: "مندوب طبي", en: "Medical Representative" };
const ID = "00000000-0000-4000-8000-000000000001";
/** Eighty people, to see a list cut and counted whole. */
const many = <Row,>(of: (index: number) => Row): Row[] => Array.from({ length: 80 }, (_, index) => of(index));

// What an applicant said about money, age and the army is in the record, and never in the answer.
const said = sayableAnswers([
  { key: "background", value: "Pharmacy" },
  { key: "extra:oc_start_date", value: "Within 2 weeks" },
  { key: "experience", value: "Two years, call 0100 000 0000" },
  { key: "salary", value: "range 21-22 EGP" },
  { key: "extra:hrsh_current_salary", value: "18000 EGP" },
  { key: "field_age_band", value: "Under 25" },
  { key: "field_military_service", value: "Completed" },
]);
const mona: HiringCandidate = {
  answers: said, area: "Heliopolis", came: "2026-12-10", duplicate: true, hasCv: true, interview: { at: "2026-12-21", outcome: "shortlisted" }, jobs: ["medical_rep"], missing: 2, name: "Mona Adel", returnedBy: HANY,
  sent: { at: "2026-12-18", to: SHERIF }, source: "whatsapp", status: "sent_to_manager", statusSince: "2026-12-18", stuckDays: 10,
};
const bare: HiringCandidate = { answers: [], area: null, came: "2026-12-27", duplicate: false, hasCv: false, interview: null, jobs: [], missing: null, name: "Rana Fawzy", returnedBy: null, sent: null, source: "a friend", status: "new", statusSince: null, stuckDays: null };
const card = (candidate: HiringCandidate) => hiringCandidateAnswer({ candidate, href, next: ["gpipe", "scr"], today });
const late = card({ ...mona, interview: { at: "2026-12-21", outcome: null }, status: "shortlisted" });

const onBoard = (stage: Partial<NonNullable<RepOnBoard["stage"]>>, index = 1): RepOnBoard => ({ area: "Cairo West", came: "2026-12-05", closed: null, id: `rep-${index}`, name: "Mona Adel", stage: { at: "2026-12-29", minute: 750, missed: false, state: "booked", step: "dsm", who: SHERIF, ...stage } });
const closed = (why: string): RepOnBoard => ({ area: null, came: "2026-12-01", closed: why, id: why, name: "Rana Fawzy", stage: null });
const applicant: WhatsAppPerson = { answers: said, came: "2026-12-27", finished: true, id: `${ID}:medical_rep`, job: REP, name: "Mona Adel", region: "Cairo", status: "new", waitingOn: null };
const channel = { candidates: 230, channel: "whatsapp", stopped: 0, total: 629, withoutFile: 366 };
const source = { code: "whatsapp", cvs: 652, decided: 518, hires: 2, medianHours: 35.9, name: { ar: "واتساب", en: "WhatsApp" } };
const botJob = { asks: [{ choices: 10, own: true, text: "What are you applying for?" }, { choices: null, own: true, text: "Which area?" }, { choices: 0, own: false, text: "What did you do last?" }], family: "medical_rep" };
const posted = { cards: ["Giza"], code: "district_manager", name: { ar: "مدير منطقة", en: "District Manager" }, vacancies: 3 };
const sentRow = { event: "whatsapp_classify_menu_send", minute: 700, ok: true, on: today, to: SHERIF, why: null };

export const DRAWN: Record<string, FinoAnswer[]> = {
  gask: [botQuestionsAnswer({ extra: 24, href, jobs: [botJob, { asks: botJob.asks.slice(0, 2), family: "office_coordinator" }], off: 7 }), botQuestionsAnswer({ extra: 0, href, jobs: [], off: 0 }), botJobAnswer({ href, job: botJob })],
  gchat: [
    waitingChatsAnswer({
      chats: [
        { candidateId: ID, job: REP, line: "HR handset", name: SHERIF, open: false, since: "2026-12-01", sinceMinute: 600 },
        { candidateId: null, job: null, line: "Recruitment line", name: null, open: true, since: today, sinceMinute: 540 },
      ],
      href,
      today,
    }),
    waitingChatsAnswer({ chats: many((index) => ({ candidateId: `${index}`, job: REP, line: "HR handset", name: HANY, open: false, since: "2026-12-02", sinceMinute: index })), href, today }),
    waitingChatsAnswer({ chats: [], href, today }),
    card(mona),
  ],
  gcon: [
    contactGapsAnswer({ href, rows: [{ came: "2026-12-24", id: ID, missing: "email", name: "Mona Adel", sure: true }, { came: null, id: "2", missing: "both", name: "Rana Fawzy", sure: false }, { came: "2026-12-20", id: "3", missing: "phone", name: "Hany Samir", sure: true }], today }),
    contactGapsAnswer({ href, rows: [], today }),
    card(bare),
  ],
  gcv: [
    newCvsAnswer({ all: 820, from: "2026-12-22", href, rows: [{ came: "2026-12-27", id: ID, job: "Medical Representative", name: "Mona Adel", now: "Pharmacist, a pharmacy", region: "Heliopolis" }, { came: "2026-12-26", id: "2", job: null, name: "Rana Fawzy", now: null, region: "Giza" }, { came: "2026-12-26", id: "3", job: null, name: "Hany Samir", now: null, region: null }], today }),
    newCvsAnswer({ all: 820, from: "2026-12-22", href, rows: [], today }),
    card(mona),
  ],
  ghire: [
    hireSourcesAnswer({ channels: [source, { ...source, code: null, cvs: null, decided: null, hires: 1, medianHours: null, name: { ar: "تليجرام", en: "Telegram" } }], funnel: { hired: 3, interviewed: 145, offers: 104, total: 820 }, href, tagged: 1 }),
    hireSourcesAnswer({ channels: [], funnel: { hired: 0, interviewed: 0, offers: 0, total: 0 }, href, tagged: 0 }),
    hiredFromAnswer({ channel: source, href, people: [{ id: ID, jobs: ["medical_rep"], name: "Mona Adel", since: "2026-12-01" }, { id: "2", jobs: [], name: "Rana Fawzy", since: null }], today }),
    hiredFromAnswer({ channel: { ...source, medianHours: 90 }, href, people: [], today }),
  ],
  gin: [
    intakeAnswer({ channels: [channel, { ...channel, candidates: 9, channel: "email" }], days: 30, errors: 0, facebook: "ok", href, notRead: 35 }),
    intakeAnswer({ channels: [{ ...channel, stopped: 2 }], days: 30, errors: 1, facebook: "trouble", href, notRead: 0 }),
    intakeAnswer({ channels: [], days: 30, errors: 0, facebook: "unread", href, notRead: 0 }),
    intakeAnswer({ channels: [channel], days: 30, errors: 0, facebook: "not_connected", href, notRead: 1 }),
    intakeChannelAnswer({ channel, files: [{ inbox: null, minute: 610, on: "2026-12-27", stopped: false }, { inbox: "hr", minute: 0, on: "2026-12-05", stopped: true }], href, today }),
    intakeChannelAnswer({ channel, files: [], href, today }),
  ],
  gjoin: [
    joinersAnswer({
      href,
      people: [
        { job: REP, name: "Mona Adel", papersUntil: "2027-01-09", recorded: false, start: "2027-01-02" },
        { job: REP, name: "Rana Fawzy", papersUntil: null, recorded: true, start: today },
        { job: REP, name: "Hany Samir", papersUntil: null, recorded: false, start: "2026-12-20" },
      ],
      today,
      unread: 1,
    }),
    joinersAnswer({ href, people: [], today, unread: 0 }),
  ],
  glink: [
    sheetLinksAnswer({ dead: 19, href, links: [{ by: SHERIF, expired: false, expires: "2027-09-04", readMinute: 629, readOn: today, reads: 939 }], today }),
    sheetLinksAnswer({ dead: 1, href, links: [{ by: SHERIF, expired: false, expires: "2027-01-04", readMinute: 0, readOn: null, reads: 0 }, { by: HANY, expired: false, expires: "2027-02-04", readMinute: 0, readOn: null, reads: 0 }, { by: HANY, expired: true, expires: "2026-12-04", readMinute: 5, readOn: "2026-12-04", reads: 7 }], today }),
    sheetLinksAnswer({ dead: 0, href, links: [], today }),
  ],
  glook: [
    findCvAnswer({ days: 7, href, newest: [{ came: "2026-12-27", id: ID, jobs: ["medical_rep", "other"], name: "Mona Adel", status: "new" }, { came: "2026-12-26", id: "2", jobs: [], name: "Rana Fawzy", status: "rejected" }], today, total: 36 }),
    findCvAnswer({ days: 7, href, newest: [], today, total: 0 }),
    card(bare),
  ],
  gmine: [
    sentToMeAnswer({ href, rows: [{ area: "Dakahlia 1", id: ID, job: "Medical Representative", name: "Mona Adel", opened: false, sent: "2026-12-16", waits: true }, { area: null, id: "2", job: null, name: "Rana Fawzy", opened: true, sent: "2026-12-10", waits: true }, { area: null, id: "3", job: "Office Coordinator", name: "Hany Samir", opened: true, sent: null, waits: false }], today }),
    sentToMeAnswer({ href, rows: [{ area: null, id: "3", job: "Office Coordinator", name: "Hany Samir", opened: true, sent: null, waits: false }], today }),
    sentToMeAnswer({ href, rows: [], today }),
    late,
  ],
  gmr: [
    repBoardAnswer({
      href,
      rows: [
        onBoard({}, 1),
        ...["to_record", "to_book", "awaiting_result", "awaiting_recommendation", "awaiting_decision", "to_prepare_offer", "offer_draft"].map((state, index) => onBoard({ state, who: index % 2 ? null : SHERIF }, index + 2)),
        onBoard({ at: null, missed: true, state: "to_book", step: "hr_first" }, 20),
        ...["offered", "hired", "backup", "rejected", "held"].map(closed),
      ],
      today,
    }),
    repBoardAnswer({ href, rows: [], today }),
    repJourneyAnswer({
      href,
      line: "Pedia",
      row: onBoard({}),
      steps: [
        { at: "2026-12-11", by: SHERIF, result: "pass", state: "done", step: "screening" },
        { at: "2026-12-14", by: SHERIF, result: null, state: "done", step: "hr_first" },
        { at: "2026-12-29", by: HANY, result: null, state: "current", step: "dsm" },
        { at: null, by: null, result: null, state: "upcoming", step: "joint_final" },
      ],
      today,
    }),
    repJourneyAnswer({ href, line: null, row: closed("rejected"), steps: [{ at: null, by: null, result: null, state: "closed_here", step: "screening" }], today }),
  ],
  gpipe: [
    pipelineAnswer({ href, jobs: [{ all: 193, manager: 21, stuck: 58, tab: "medical_rep", undecided: 3 }, { all: 81, manager: 2, stuck: 5, tab: "office_coordinator", undecided: 74 }, { all: 0, manager: 0, stuck: 0, tab: "other", undecided: 0 }] }),
    pipelineAnswer({ href, jobs: [] }),
    jobCandidatesAnswer({ href, stuck: [{ days: 16, id: "2", jobs: ["medical_rep"], kind: "shortlisted", name: "Rana Fawzy", with: null }], tab: "medical_rep", today, undecided: many((index) => ({ came: "2026-12-20", id: `${index}`, name: "Mona Adel" })) }),
    jobCandidatesAnswer({ href, stuck: [], tab: "needs_placing", today, undecided: [] }),
    card(mona),
  ],
  gpost: [
    postsAnswer({ href, jobs: [posted, { cards: [], code: "x", name: REP, vacancies: 22 }, { cards: ["Sheraton, Cairo"], code: "y", name: { ar: "منسق مكتب", en: "Office Coordinator" }, vacancies: 0 }], ready: 8 }),
    postsAnswer({ href, jobs: [posted], ready: 1 }),
    postsAnswer({ href, jobs: [], ready: 0 }),
    jobVacanciesAnswer({ href, job: posted, rows: [{ area: "Giza", line: "Pedia", manager: SHERIF, opened: "2026-11-01" }, { area: null, line: null, manager: null, opened: "2026-12-01" }], today }),
    jobVacanciesAnswer({ href, job: { ...posted, cards: [] }, rows: [], today }),
  ],
  gres: [
    interviewResultsAnswer({ from: "2026-12-20", href, rows: [{ at: "2026-12-21", candidate: "Mona Adel", outcome: null, who: SHERIF }, { at: "2026-12-22", candidate: "Rana Fawzy", outcome: "shortlisted", who: null }, { at: "2026-12-22", candidate: "Hany Samir", outcome: "no_answer", who: SHERIF }], today }),
    interviewResultsAnswer({ from: "2026-12-20", href, rows: [{ at: "2026-12-22", candidate: "Rana Fawzy", outcome: "rejected", who: SHERIF }], today }),
    interviewResultsAnswer({ from: "2026-12-20", href, rows: [], today }),
  ],
  gret: [
    returnedAnswer({ href, rows: [{ area: "Fayoum", by: SHERIF, id: ID, name: "Mona Adel", on: "2026-12-15", reason: "other" }, { area: null, by: HANY, id: "2", name: null, on: "2026-11-18", reason: "area_not_match" }], today }),
    returnedAnswer({ href, rows: [], today }),
    card(mona),
  ],
  gsent: [
    sentMessagesAnswer({ days: 30, failed: 0, href, looked: 400, orders: 247, rows: [sentRow, { ...sentRow, event: "whatsapp_cv_acknowledgement", on: "2026-12-27", to: null }], today, total: 4720 }),
    sentMessagesAnswer({ days: 30, failed: 5, href, looked: 5, orders: 0, rows: ["disabled", "failed", "invalid_menu", "window_closed", "new"].map((why) => ({ ...sentRow, ok: false, why })), today, total: 90 }),
    sentMessagesAnswer({ days: 30, failed: 0, href, looked: 0, orders: 0, rows: [], today, total: 0 }),
  ],
  gstuck: [
    stuckAnswer({ href, rows: [{ days: 9, id: ID, jobs: ["medical_rep"], kind: "sent_to_manager", name: "Mona Adel", with: SHERIF }, { days: 12, id: "4", jobs: [], kind: "sent_to_manager", name: "Hany Samir", with: null }, ...many((index) => ({ days: 15 + index, id: `s${index}`, jobs: ["district_manager", "other"], kind: "shortlisted" as const, name: "Rana Fawzy", with: null }))] }),
    stuckAnswer({ href, rows: [] }),
    card(mona),
  ],
  gtmp: [
    templatesAnswer({ href, rows: [{ blanks: ["Interview date", "Interview time"], category: "Interview", name: "Interview invitation", ready: true, staffOnly: false }, { blanks: [], category: "", name: "Rejection notice", ready: false, staffOnly: false }, { blanks: ["Effective month"], category: "Compensation", name: "A raise", ready: true, staffOnly: true }] }),
    templatesAnswer({ href, rows: [] }),
  ],
  gwa: [
    whatsappApplicantsAnswer({ href, rows: [applicant, { ...applicant, finished: false, id: "2:other", name: "Rana Fawzy", region: null, waitingOn: "Which region?" }, { ...applicant, id: "3:other", status: "rejected" }], today }),
    whatsappApplicantsAnswer({ href, rows: [{ ...applicant, status: "hired" }], today }),
    whatsappApplicantsAnswer({ href, rows: [], today }),
    whatsappApplicantAnswer({ href, row: applicant, today }),
    whatsappApplicantAnswer({ href, row: { ...applicant, answers: [], finished: false, waitingOn: "Which area?" }, today }),
  ],
};
