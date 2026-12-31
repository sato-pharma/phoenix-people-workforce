/**
 * What Fino says to the HR seats about hiring: candidates, CVs, interviews, WhatsApp, posts and offers. Pure, like
 * ../answers.ts: every figure is the page's own (hiring-sources.ts).
 *
 * Never here: an offer's amount, the salary a candidate asked for, a phone number, an email address, an age, a military
 * status, the words of a chat, or what a manager or an interviewer wrote about somebody. The page holds those.
 */
import { AREA, buildAnswer, DASH, type Cell, from, JOB, LINE, openPage, t } from "../answers.ts";
import { pressMore } from "../marketing/press.ts";
import type { FinoAnswer, FinoFeeling, FinoText } from "../types.ts";
import { agreeAr, clockText, countAr, countEn, daysBetween, daysText, dayText, figure, percentText } from "../words.ts";

const CANDIDATE = t("Candidate", "المرشح");
const WHAT = t("What", "إيه");
const VALUE = t("Answer", "الإجابة");
const STANDS = t("Where it stands", "واقف فين");
const CAME = t("Came on", "وصل يوم");
const NOTHING = t("", "");
const HR = t("HR", "الـ HR");
const HR_MANAGER_NAME = t("the HR Manager", "مدير الـ HR");
/** How many jobs or people a line names before it says how many are left. */
const NAMED = 5;
/** The longest list a phone is asked to hold. The headline always counts everybody. */
export const LIST = 40;

const same = (value: string): FinoText => t(value, value);
const orDash = (value: string | null | undefined): FinoText => (value?.trim() ? same(value.trim()) : DASH);
const both = (first: FinoText, second: FinoText): FinoText => t(`${first.en}, ${second.en}`, `${first.ar}، ${second.ar}`);
const join = (parts: FinoText[]): FinoText => t(parts.map((part) => part.en).filter(Boolean).join(" "), parts.map((part) => part.ar).filter(Boolean).join(" "));
const list = (parts: FinoText[]): FinoText => t(parts.map((part) => part.en).join(", "), parts.map((part) => part.ar).join("، "));
const after = (en: string, ar: string, feel: FinoFeeling) => ({ ar: [ar, ""] as [string, string], en: [en, ""] as [string, string], feel });
const candidatesEn = (count: number) => countEn(count, "candidate");
const candidatesAr = (count: number) => countAr(count, "مرشح واحد", "مرشحين اتنين", "مرشحين", "مرشح");
const cvsAr = (count: number) => countAr(count, "CV واحد", "اتنين CV", "CVs", "CV");
const day = (iso: string | null | undefined, today: string): FinoText => (iso ? dayText(iso, today) : DASH);
const shortList = (total: number): FinoText => (total > LIST ? t(`Here are the first ${LIST} of ${figure(total)}.`, `دول أول ${LIST} من ${figure(total)}.`) : NOTHING);
const PRESS = t("Press a name for the summary.", "{دوس|دوسي} على الاسم يطلع لك ملخصه.");

// ── what the pages call things ──────────────────────────────────────────────────────────────────

/** The tabs of the Recruitment page. A tab not here keeps its own name. */
const TAB: Record<string, FinoText> = {
  district_manager: t("District Manager", "مدير منطقة"),
  hr_section_head: t("HR Section Head", "رئيس قسم HR"),
  medical_rep: t("Medical Rep", "مندوب طبي"),
  needs_placing: t("Not placed yet", "لسه ملوش وظيفة محددة"),
  office_coordinator: t("Office Coordinator", "منسق مكتب"),
  other: t("Other jobs", "وظايف تانية"),
  personnel: t("Personnel", "شؤون عاملين"),
  product_manager: t("Product Manager", "مدير منتج"),
  rm_am_nsm: t("Regional or National Manager", "مدير إقليمي أو قومي"),
  talent_acquisition: t("Talent Acquisition", "توظيف"),
};
export const tabText = (tab: string): FinoText => TAB[tab] ?? same(tab.replace(/_/g, " "));

/** The job a person chose on WhatsApp, by the bot's own word for it. */
const FAMILY: Record<string, FinoText> = {
  area_regional_manager: t("Area or Regional Manager", "مدير إقليمي"),
  district_manager: TAB.district_manager,
  finance: t("Finance and Accounting", "مالية وحسابات"),
  hr_section_head: TAB.hr_section_head,
  human_resources: t("Human Resources", "موارد بشرية"),
  medical_rep: t("Medical Representative", "مندوب طبي"),
  national_sales_manager: t("National Sales Manager", "مدير مبيعات قومي"),
  office_coordinator: TAB.office_coordinator,
  other: t("Another job", "وظيفة تانية"),
  personnel: t("Personnel Specialist", "أخصائي شؤون عاملين"),
  pharmacist: t("Pharmacist", "صيدلي"),
  product_manager: TAB.product_manager,
  sales: t("Sales and Business Development", "مبيعات وتطوير أعمال"),
  talent_acquisition: TAB.talent_acquisition,
};
export const familyText = (family: string): FinoText => FAMILY[family] ?? same(family.replace(/_/g, " "));

const STATUS: Record<string, FinoText> = {
  backup: t("Kept as backup", "احتياطي"),
  hired: t("Hired", "تم التعيين"),
  new: t("No decision yet", "لسه من غير قرار"),
  rejected: t("Rejected", "مرفوض"),
  sent_to_manager: t("With a manager", "عند المدير"),
  shortlisted: t("Shortlisted", "شورت ليست"),
};
export const statusText = (status: string): FinoText => STATUS[status] ?? same(status.replace(/_/g, " "));

const OUTCOME: Record<string, FinoText> = {
  attended: t("Came, no decision written", "حضر، والقرار لسه مش مكتوب"),
  backup: STATUS.backup,
  did_not_come: t("Did not come", "مجاش"),
  no_answer: t("Did not come, no answer", "مجاش، ومردش"),
  prioritized: t("Top pick", "الأولوية ليه"),
  selected: t("Selected", "وقع عليه الاختيار"),
  rejected: STATUS.rejected,
  shortlisted: STATUS.shortlisted,
  will_reschedule: t("Did not come, wants a new time", "مجاش، وعايز ميعاد تاني"),
  withdrew: t("Withdrew", "انسحب"),
};
export const outcomeText = (outcome: string): FinoText => OUTCOME[outcome] ?? same(outcome.replace(/_/g, " "));

const SOURCE: Record<string, FinoText> = {
  email: t("Email", "الإيميل"),
  facebook: t("Facebook", "فيسبوك"),
  interview_calendar: t("Interview Calendar", "تقويم المقابلات"),
  other: t("Added by hand", "اتضاف بالإيد"),
  website: t("Careers website", "موقع الوظايف"),
  linkedin: t("LinkedIn", "لينكدإن"),
  referral: t("A referral", "ترشيح من حد"),
  telegram: t("Telegram", "تليجرام"),
  whatsapp: t("WhatsApp", "واتساب"),
};
export const sourceText = (source: string): FinoText => SOURCE[source.trim().toLowerCase()] ?? same(source);

/** What an applicant answered that may stand on a screen. Salary, age and military service are never among them. */
const ANSWERED: Record<string, FinoText> = {
  background: t("Studied", "الدراسة"),
  dm_crm: t("Used a CRM", "اشتغل على CRM"),
  dm_english: t("English", "الإنجليزي"),
  dm_own_car: t("Has a car", "عنده عربية"),
  dm_team_leadership: t("Led a team of reps", "قاد فريق مندوبين"),
  experience: t("Experience", "الخبرة"),
  hr_ats_experience: t("Used a hiring system", "اشتغل على سيستم توظيف"),
  hr_medrep_hiring: t("Hired medical reps before", "عيّن مندوبين طبيين قبل كده"),
  hrsh_pharma: t("Worked in a pharma company", "اشتغل في شركة أدوية"),
  mgr_team_size: t("People led", "قاد كام واحد"),
  oc_booking_experience: t("Booked travel and meetings", "حجز سفر واجتماعات"),
  oc_english_level: t("English", "الإنجليزي"),
  oc_ms_office_outlook: t("Office programs", "برامج الأوفيس"),
  oc_start_date: t("Could start", "يقدر يبدأ"),
  pers_headcount: t("Employees handled", "مسك شؤون كام موظف"),
  pers_position: t("Position", "الدرجة"),
  pers_years: t("Years in personnel", "سنين في شؤون العاملين"),
  pm_experience: t("Years as a product manager", "سنين كمدير منتج"),
  pm_launch: t("Launched a new product", "نزّل منتج جديد"),
  pm_ms_office: t("Office programs", "برامج الأوفيس"),
};
/** Words typed by the person may hold a phone number, a salary or a birth year where none was asked. */
export const holdsPrivate = (typed: string): boolean => /(?:[0-9٠-٩][\s.,-]*){4,}|egp|جنيه|salary|مرتب|راتب/i.test(typed);
export const sayableAnswers = (answers: Array<{ key: string; value: string | null }>): Array<{ label: FinoText; value: string }> =>
  answers.flatMap(({ key, value }) => {
    const label = ANSWERED[key.replace(/^extra:/, "")];
    return label && value?.trim() && !holdsPrivate(value) ? [{ label, value: value.trim() }] : [];
  });
const PRIVATE = t("The expected salary and the private answers stay on the page.", "المرتب المطلوب والإجابات الخاصة مكانهم الصفحة.");

// ── one candidate ───────────────────────────────────────────────────────────────────────────────

export type HiringCandidate = {
  answers: Array<{ label: FinoText; value: string }>;
  area: string | null;
  came: string;
  duplicate: boolean;
  hasCv: boolean;
  interview: { at: string; outcome: string | null } | null;
  jobs: string[];
  missing: number | null;
  name: string;
  returnedBy: FinoText | null;
  sent: { at: string; to: FinoText } | null;
  source: string;
  status: string;
  statusSince: string | null;
  stuckDays: number | null;
};

export function hiringCandidateAnswer(input: { candidate: HiringCandidate; href: string; next: string[]; today: string }): FinoAnswer {
  const { candidate: row, today } = input;
  const jobs = row.jobs.length ? list(row.jobs.map(tabText)) : TAB.needs_placing;
  const stands = row.status === "sent_to_manager" && row.sent ? t(`With ${row.sent.to.en}`, `عند ${row.sent.to.ar}`) : statusText(row.status);
  const passed = row.interview && row.interview.at < today;
  const interview = row.interview ? (row.interview.outcome ? both(dayText(row.interview.at, today), outcomeText(row.interview.outcome)) : passed ? both(dayText(row.interview.at, today), t("no result written", "النتيجة مش مكتوبة")) : dayText(row.interview.at, today)) : null;
  const notes: FinoText[] = [
    row.stuckDays === null ? NOTHING : t(`Nothing moved for ${countEn(row.stuckDays, "day")}.`, `مفيش جديد من ${daysText(row.stuckDays).ar}.`),
    row.duplicate ? t("Another record looks like the same person.", "فيه سجل تاني شكله لنفس الشخص.") : NOTHING,
    row.missing ? t(`${countEn(row.missing, "question is", "questions are")} not answered.`, `${countAr(row.missing, "سؤال واحد ملوش", "سؤالين ملهمش", "أسئلة ملهاش", "سؤال ملهمش")} إجابة.`) : NOTHING,
    PRIVATE,
  ];
  const rows: Cell[][] = [
    [t("Where it stands", "واقف فين"), row.statusSince ? t(`${stands.en}, since ${dayText(row.statusSince, today).en}`, `${stands.ar}، من ${dayText(row.statusSince, today).ar}`) : stands],
    [t("For the job", "على وظيفة"), jobs],
    [AREA, orDash(row.area)],
    ...row.answers.map((answer): Cell[] => [answer.label, same(answer.value)]),
    ...(row.sent && row.status !== "sent_to_manager" ? [[t("Last sent to", "آخر مدير اتبعت له"), both(row.sent.to, dayText(row.sent.at, today))]] : []),
    ...(row.returnedBy ? [[t("Returned by", "رجّعه"), row.returnedBy]] : []),
    [t("Last interview", "آخر مقابلة"), interview ?? t("None yet", "لسه مفيش")],
    [t("The CV", "الـ CV"), both(row.hasCv ? t("on the record", "موجود") : t("missing", "ناقص"), both(sourceText(row.source), dayText(row.came, today)))],
  ];
  return buildAnswer({
    actions: [openPage("Recruitment", input.href)],
    cols: [WHAT, VALUE],
    head: t(`${row.name}: ${stands.en.charAt(0).toLowerCase()}${stands.en.slice(1)}.`, `${row.name}: ${stands.ar}.`),
    line: join(notes),
    next: input.next,
    rows,
    source: from("Recruitment"),
  });
}

// ── the pipeline ────────────────────────────────────────────────────────────────────────────────

export function pipelineAnswer(input: { href: string; jobs: Array<{ all: number; manager: number; stuck: number; tab: string; undecided: number }> }): FinoAnswer {
  const jobs = input.jobs.filter((row) => row.all > 0).sort((a, b) => b.undecided - a.undecided || b.stuck - a.stuck);
  const sum = (of: (row: (typeof jobs)[number]) => number) => jobs.reduce((total, row) => total + of(row), 0);
  const [undecided, stuck, manager] = [sum((row) => row.undecided), sum((row) => row.stuck), sum((row) => row.manager)];
  const most = jobs[0];
  return buildAnswer({
    actions: [openPage("Recruitment", input.href)],
    after: undecided ? after(`I would start with ${tabText(most.tab).en}, {n}.`, `{ابدأ|ابدئي} بـ ${tabText(most.tab).ar} يا {n}.`, "care") : after("Everybody has a decision, {n}!", "كلهم واخدين قرار يا {n}!", "cheer"),
    cols: jobs.length ? [JOB, t("No decision", "من غير قرار"), t("With a manager", "عند مدير"), t("Stuck too long", "واقف كتير")] : [],
    head: undecided
      ? t(`${countEn(undecided, "CV needs", "CVs need")} a decision, most for ${tabText(most.tab).en} (${figure(most.undecided)}).`, `${cvsAr(undecided)} لسه من غير قرار، أكترهم على ${tabText(most.tab).ar} (${figure(most.undecided)}).`)
      : t("Every CV on the Recruitment page has a decision.", "كل الـ CVs اللي في صفحة Recruitment واخدة قرار."),
    line: join([
      t(`${figure(manager)} with a manager. ${figure(stuck)} stuck: shortlisted over 14 days, or with a manager over 7 days.`, `${figure(manager)} عند المديرين. ${figure(stuck)} واقفين: شورت ليست من أكتر من 14 يوم، أو عند مدير من أكتر من 7 أيام.`),
      jobs.length ? t("Press a job for the names. Somebody filed under two jobs counts in both.", "{دوس|دوسي} على الوظيفة تطلع لك الأسماء. اللي على وظيفتين محسوب في الاتنين.") : NOTHING,
    ]),
    next: ["gstuck", "scr", "gmr"],
    num: [1, 2, 3],
    rows: jobs.map((row) => [pressMore(tabText(row.tab), "gpipe", `t:${row.tab}`), figure(row.undecided), figure(row.manager), figure(row.stuck)]),
    source: from("Recruitment"),
  });
}

export type StuckRow = { days: number; id: string; jobs: string[]; kind: "sent_to_manager" | "shortlisted"; name: string; with: FinoText | null };
const stuckWhere = (row: Pick<StuckRow, "kind" | "with">): FinoText => (row.kind === "shortlisted" ? STATUS.shortlisted : row.with ? t(`With ${row.with.en}`, `عند ${row.with.ar}`) : STATUS.sent_to_manager);

export function jobCandidatesAnswer(input: { href: string; stuck: StuckRow[]; tab: string; today: string; undecided: Array<{ came: string; id: string; name: string }> }): FinoAnswer {
  const job = tabText(input.tab);
  const waiting = [...input.undecided].sort((a, b) => a.came.localeCompare(b.came));
  const stuck = [...input.stuck].sort((a, b) => b.days - a.days);
  const total = waiting.length + stuck.length;
  const rows: Cell[][] = [
    ...waiting.map((row): Cell[] => [pressMore(same(row.name), "gpipe", `c:${row.id}`), STATUS.new, daysText(Math.max(0, daysBetween(row.came, input.today)))]),
    ...stuck.map((row): Cell[] => [pressMore(same(row.name), "gpipe", `c:${row.id}`), stuckWhere(row), daysText(row.days)]),
  ];
  return buildAnswer({
    actions: [openPage("Recruitment", input.href)],
    cols: total ? [CANDIDATE, STANDS, t("For how long", "من قد إيه")] : [],
    head: total
      ? t(`${job.en}: ${figure(waiting.length)} with no decision, ${figure(stuck.length)} stuck.`, `${job.ar}: ${figure(waiting.length)} من غير قرار، و${countAr(stuck.length, "واحد واقف", "اتنين واقفين", "واقفين", "واقف")}.`)
      : t(`${job.en}: nobody waits for a decision, and nobody is stuck.`, `${job.ar}: مفيش حد مستني قرار، ومفيش حد واقف.`),
    line: total ? join([t("The one who has waited longest comes first.", "الأول هو اللي مستني من زمان."), shortList(total), PRESS]) : t("The others already have an answer.", "الباقيين خلاص اترد عليهم."),
    next: ["gpipe", "gstuck", "iv"],
    num: [2],
    rows: rows.slice(0, LIST),
    source: from("Recruitment"),
  });
}

export function stuckAnswer(input: { href: string; rows: StuckRow[] }): FinoAnswer {
  // What waits for a manager is somebody to call; a shortlist waits for HR itself.
  const order = (row: StuckRow) => (row.kind === "sent_to_manager" ? 0 : 1);
  const rows = [...input.rows].sort((a, b) => order(a) - order(b) || b.days - a.days);
  const sent = rows.filter((row) => row.kind === "sent_to_manager");
  const managers = new Map<string, { count: number; name: FinoText }>();
  for (const row of sent) if (row.with) managers.set(row.with.en, { count: (managers.get(row.with.en)?.count ?? 0) + 1, name: row.with });
  const named = [...managers.values()].sort((a, b) => b.count - a.count);
  const unnamed = sent.filter((row) => !row.with).length;
  if (unnamed) named.push({ count: unnamed, name: t("no manager on the record", "مفيش مدير في السجل") });
  return buildAnswer({
    actions: [openPage("Recruitment", input.href)],
    after: rows.length ? after("Somebody good may go elsewhere, {n}.", "ممكن حد كويس يروح مننا يا {n}.", "care") : after("Nothing is stuck, {n}!", "مفيش حاجة واقفة يا {n}!", "cheer"),
    cols: rows.length ? [CANDIDATE, JOB, STANDS, t("Days", "أيام")] : [],
    head: rows.length
      ? t(`${candidatesEn(rows.length)} stuck: ${figure(sent.length)} with managers, ${figure(rows.length - sent.length)} on the shortlist.`, `${countAr(rows.length, "مرشح واحد واقف", "مرشحين اتنين واقفين", "مرشحين واقفين", "مرشح واقفين")}: ${figure(sent.length)} عند المديرين، و${figure(rows.length - sent.length)} في الشورت ليست.`)
      : t("No candidate is stuck.", "مفيش مرشحين واقفين."),
    line: rows.length
      ? join([
          named.length ? t(`Waiting for: ${named.map((row) => `${row.name.en} (${figure(row.count)})`).join(", ")}.`, `مستنيين: ${named.map((row) => `${row.name.ar} (${figure(row.count)})`).join("، ")}.`) : NOTHING,
          shortList(rows.length),
          PRESS,
        ])
      : t("Nobody is shortlisted for over 14 days, or with a manager for over 7.", "مفيش حد شورت ليست من أكتر من 14 يوم، ولا عند مدير من أكتر من 7 أيام."),
    next: ["gpipe", "mcv", "iv"],
    num: [3],
    rows: rows.slice(0, LIST).map((row) => [pressMore(same(row.name), "gstuck", row.id), row.jobs.length ? list(row.jobs.map(tabText)) : TAB.needs_placing, stuckWhere(row), figure(row.days)]),
    source: from("Recruitment"),
  });
}

export function sentToMeAnswer(input: {
  href: string;
  rows: Array<{ area: string | null; id: string; job: string | null; name: string; opened: boolean; sent: string | null; waits: boolean }>;
  today: string;
}): FinoAnswer {
  const rows = [...input.rows].sort((a, b) => Number(b.waits) - Number(a.waits) || (b.sent ?? "").localeCompare(a.sent ?? ""));
  const waiting = rows.filter((row) => row.waits);
  const closed = waiting.filter((row) => !row.opened).length;
  return buildAnswer({
    actions: [openPage("My Candidates", input.href)],
    after: waiting.length ? after("They wait for your word, {n}.", "مستنيين رأيك يا {n}.", "care") : undefined,
    cols: rows.length ? [CANDIDATE, t("For the job", "على وظيفة"), t("Sent to you", "اتبعت لك"), STANDS] : [],
    head: waiting.length
      ? t(`${countEn(waiting.length, "candidate waits", "candidates wait")} for your opinion.`, `${countAr(waiting.length, "مرشح واحد مستني", "مرشحين اتنين مستنيين", "مرشحين مستنيين", "مرشح مستني")} رأيك.`)
      : rows.length
        ? t("No candidate waits for your opinion.", "مفيش مرشحين مستنيين رأيك.")
        : t("Nobody sent you a CV.", "محدش بعت لك CV."),
    line: rows.length
      ? join([
          closed ? t(`You have not opened ${countEn(closed, "CV")} yet.`, `فيه ${cvsAr(closed)} لسه {مفتحتهوش|مفتحتيهوش}.`) : waiting.length ? t("You opened them all.", "{فتحتهم|فتحتيهم} كلهم.") : NOTHING,
          rows.length > waiting.length ? t(`${countEn(rows.length - waiting.length, "other is", "others are")} already decided.`, `وفيه ${countAr(rows.length - waiting.length, "واحد تاني خلاص اتقرر فيه", "اتنين تانيين خلاص اتقرر فيهم", "تانيين خلاص اتقرر فيهم", "تاني خلاص اتقرر فيهم")}.`) : NOTHING,
          shortList(rows.length),
          PRESS,
        ])
      : t("This page lists only what is sent to you by name. The whole pool is on the Recruitment page.", "الصفحة دي فيها بس اللي بيتبعت لك بالاسم. الباقي كله في صفحة Recruitment."),
    next: ["gpipe", "iv", "scr"],
    rows: rows.slice(0, LIST).map((row) => [pressMore(same(row.name), "gmine", row.id), row.area ? both(orDash(row.job), same(row.area)) : orDash(row.job), day(row.sent, input.today), row.waits ? (row.opened ? t("Opened, no answer", "{فتحته|فتحتيه} ولسه {مردتش|مردتيش}") : t("Not opened yet", "لسه متفتحش")) : t("Answered or closed", "اترد عليه أو اتقفل")]),
    source: from("My Candidates"),
  });
}

// ── Medical Rep Hiring ──────────────────────────────────────────────────────────────────────────

const STEP: Record<string, FinoText> = {
  decision: t("Final decision", "القرار النهائي"),
  dsm: t("2nd interview, District Manager", "المقابلة التانية، مدير المنطقة"),
  final: t("Final interview, National Sales Manager", "المقابلة الأخيرة، مدير المبيعات القومي"),
  hr_first: t("1st interview, HR", "المقابلة الأولى، HR"),
  hr_manager: t("3rd interview, HR Manager", "المقابلة التالتة، مدير الـ HR"),
  joint_final: t("Final interview, both managers", "المقابلة الأخيرة، المديرين الاتنين"),
  offer: t("Offer", "العرض"),
  recommendation: t("National Sales Manager's opinion", "رأي مدير المبيعات القومي"),
  rsm: t("Regional Manager's interview", "مقابلة المدير الإقليمي"),
  screening: t("HR reads the CV", "الـ HR بيراجع الـ CV"),
};
const CLOSED: Record<string, FinoText> = {
  backup: STATUS.backup,
  held: t("Held, did not come on WhatsApp", "موقوف، مجاش من الواتساب"),
  hired: STATUS.hired,
  offered: t("On Job Offers", "في عروض الشغل"),
  rejected: STATUS.rejected,
};
/** `at` and `minute`: the interview the step is about. `who`: the manager it waits for. */
export type RepStage = { at: string | null; minute: number; missed: boolean; state: string; step: string; who: FinoText | null };
export type RepOnBoard = { area: string | null; came: string; id: string; name: string } & ({ closed: string; stage: null } | { closed: null; stage: RepStage });

function nextFor(stage: RepStage, today: string): FinoText {
  const when = stage.at ? dayText(stage.at, today) : null;
  const who = stage.who ?? (stage.step === "hr_first" ? HR : stage.step === "hr_manager" ? HR_MANAGER_NAME : t("the interviewer", "اللي قابله"));
  switch (stage.state) {
    case "to_record":
      return t("HR decides on the CV", "الـ HR يقرر في الـ CV");
    case "to_book":
      return stage.missed ? t("Did not come: HR books a new time", "مجاش: الـ HR يحجز ميعاد جديد") : t("HR books it", "الـ HR يحجزها");
    case "booked":
      return when ? t(`Booked: ${when.en}, ${clockText(stage.minute).en}`, `محجوزة: ${when.ar}، ${clockText(stage.minute).ar}`) : t("Booked", "محجوزة");
    case "awaiting_result":
      return t(`Result from ${who.en}${when ? `, since ${when.en}` : ""}`, `النتيجة من ${who.ar}${when ? `، من ${when.ar}` : ""}`);
    case "awaiting_recommendation":
      return t(`The opinion of ${who.en}`, `رأي ${who.ar}`);
    case "awaiting_decision":
      return t("The HR Manager decides", "مدير الـ HR يقرر");
    case "to_prepare_offer":
      return t("HR prepares the offer", "الـ HR يجهز العرض");
    case "offer_draft":
      return t("The offer is written, not sent", "العرض مكتوب ولسه متبعتش");
    default:
      return DASH;
  }
}

export function repBoardAnswer(input: { href: string; rows: RepOnBoard[]; today: string }): FinoAnswer {
  const open = input.rows.flatMap((row) => (row.stage ? [{ ...row, stage: row.stage }] : []));
  const booked = open.filter((row) => row.stage.state === "booked").sort((a, b) => (a.stage.at ?? "9").localeCompare(b.stage.at ?? "9") || a.stage.minute - b.stage.minute);
  const waiting = open.filter((row) => row.stage.state !== "booked").sort((a, b) => a.came.localeCompare(b.came));
  const closed = Object.keys(CLOSED).flatMap((key) => {
    const count = input.rows.filter((row) => row.closed === key).length;
    return count ? [t(`${CLOSED[key].en}: ${figure(count)}`, `${CLOSED[key].ar}: ${figure(count)}`)] : [];
  });
  const missed = waiting.filter((row) => row.stage.missed).length;
  return buildAnswer({
    actions: [openPage("Medical Rep Hiring", input.href)],
    after: waiting.length ? after(`I would start with ${waiting[0].name}, {n}.`, `{ابدأ|ابدئي} بـ ${waiting[0].name} يا {n}.`, "care") : undefined,
    cols: open.length ? [CANDIDATE, t("Step", "الخطوة"), t("What is next", "الخطوة الجاية"), AREA] : [],
    head: open.length
      ? t(`${candidatesEn(open.length)} in progress: ${figure(waiting.length)} ${waiting.length === 1 ? "waits" : "wait"} for somebody, ${figure(booked.length)} booked.`, `${candidatesAr(open.length)} في الطريق: ${figure(waiting.length)} مستنيين حد، و${figure(booked.length)} ليهم مقابلة محجوزة.`)
      : t("No medical rep candidate is in progress.", "مفيش مرشحين مندوبين في الطريق دلوقتي."),
    line: join([
      missed ? t(`${countEn(missed, "did not come and needs", "did not come and need")} a new time.`, `${countAr(missed, "واحد مجاش ومحتاج", "اتنين مجوش ومحتاجين", "مجوش ومحتاجين", "مجوش ومحتاجين")} ميعاد جديد.`) : NOTHING,
      closed.length ? t(`Out of the steps: ${list(closed).en}.`, `بره الخطوات: ${list(closed).ar}.`) : NOTHING,
      shortList(open.length),
      open.length ? t("Press a name for the whole journey.", "{دوس|دوسي} على الاسم يطلع لك رحلته كلها.") : NOTHING,
    ]),
    next: ["iv", "gres", "offers"],
    rows: [...waiting, ...booked].slice(0, LIST).map((row) => [pressMore(same(row.name), "gmr", row.id), STEP[row.stage.step] ?? same(row.stage.step), nextFor(row.stage, input.today), orDash(row.area)]),
    source: from("Medical Rep Hiring"),
  });
}

const RESULT: Record<string, FinoText> = { backup: STATUS.backup, did_not_attend: t("Did not come", "مجاش"), not_pass: t("Did not pass", "معداش"), pass: t("Passed", "عدّى") };

export function repJourneyAnswer(input: { href: string; row: RepOnBoard; steps: Array<{ at: string | null; by: FinoText | null; result: string | null; state: string; step: string }>; line: string | null; today: string }): FinoAnswer {
  const { row, today } = input;
  const stands = row.stage ? nextFor(row.stage, today) : CLOSED[row.closed] ?? same(row.closed);
  const said = (step: (typeof input.steps)[number]): FinoText => {
    if (step.result) return RESULT[step.result] ?? same(step.result);
    if (step.state === "done") return t("Done", "خلصت");
    if (step.state === "current" && row.stage) return nextFor(row.stage, today);
    if (step.state === "closed_here") return t("Stopped here", "وقف هنا");
    return t("Not yet", "لسه");
  };
  return buildAnswer({
    actions: [openPage("Medical Rep Hiring", input.href)],
    cols: [t("Step", "الخطوة"), t("How it went", "حصل إيه"), t("By", "مين"), t("Day", "اليوم")],
    head: t(`${row.name}: ${stands.en}.`, `${row.name}: ${stands.ar}.`),
    line: join([t(`The CV came on ${dayText(row.came, today).en}.`, `الـ CV وصل ${dayText(row.came, today).ar}.`), row.area ? t(`Area: ${row.area}${input.line ? `, ${input.line}` : ""}.`, `المنطقة: ${row.area}${input.line ? `، ${input.line}` : ""}.`) : NOTHING, t("What each interviewer wrote is on the page.", "كلام كل واحد قابله مكتوب في الصفحة.")]),
    next: ["gmr", "iv"],
    rows: input.steps.map((step) => [STEP[step.step] ?? same(step.step), said(step), step.by ?? DASH, day(step.at, today)]),
    source: from("Medical Rep Hiring"),
  });
}

// ── interviews and offers ───────────────────────────────────────────────────────────────────────

export function interviewResultsAnswer(input: { from: string; href: string; rows: Array<{ at: string; candidate: string; outcome: string | null; who: FinoText | null }>; today: string }): FinoAnswer {
  const done = (row: (typeof input.rows)[number]) => (!row.outcome ? 0 : row.outcome === "attended" ? 1 : 2);
  const rows = [...input.rows].sort((a, b) => done(a) - done(b) || b.at.localeCompare(a.at));
  const open = rows.filter((row) => !row.outcome).length;
  const missed = rows.filter((row) => row.outcome && /^(did_not_come|no_answer|will_reschedule|withdrew)$/.test(row.outcome)).length;
  const undecided = rows.filter((row) => row.outcome === "attended").length;
  const good = rows.filter((row) => row.outcome === "shortlisted" || row.outcome === "prioritized" || row.outcome === "selected").length;
  const since = dayText(input.from, input.today);
  return buildAnswer({
    actions: [openPage("Interview Calendar", input.href)],
    after: open ? after("A result written late is a result forgotten, {n}.", "النتيجة اللي بتتأخر بتتنسي يا {n}.", "care") : rows.length ? after("Every result is written, {n}!", "كل النتايج مكتوبة يا {n}!", "proud") : undefined,
    cols: rows.length ? [CANDIDATE, t("Interviewed by", "قابله"), t("Day", "اليوم"), t("Result", "النتيجة")] : [],
    head: rows.length
      ? open
        ? t(`${countEn(open, "interview has", "interviews have")} no result, out of ${figure(rows.length)} since ${since.en}.`, `${countAr(open, "مقابلة واحدة", "مقابلتين", "مقابلات", "مقابلة")} من غير نتيجة، من ${figure(rows.length)} من ${since.ar}.`)
        : t(rows.length === 1 ? `The only interview since ${since.en} has a result.` : `All ${figure(rows.length)} interviews since ${since.en} have a result.`, `كل المقابلات من ${since.ar} ليها نتيجة (${figure(rows.length)}).`)
      : t(`No interview was held since ${since.en}.`, `مفيش مقابلات اتعملت من ${since.ar}.`),
    line: rows.length ? join([t(`${figure(good)} shortlisted, ${figure(missed)} did not come.`, `${figure(good)} شورت ليست، و${figure(missed)} مجوش.`), undecided ? t(`${figure(undecided)} came, with no decision written.`, `${figure(undecided)} حضروا والقرار لسه مش مكتوب.`) : NOTHING, shortList(rows.length)]) : t("Ask me who is booked today and tomorrow.", "{اسألني|اسأليني} مين محجوز النهارده وبكرة."),
    next: ["iv", "gmr", "gstuck"],
    rows: rows.slice(0, LIST).map((row) => [same(row.candidate), row.who ?? DASH, dayText(row.at, input.today), row.outcome ? outcomeText(row.outcome) : t("No result written", "النتيجة مش مكتوبة")]),
    show: "cal",
    source: from("Interview Calendar"),
  });
}

export function joinersAnswer(input: { href: string; people: Array<{ job: FinoText; name: string; papersUntil: string | null; recorded: boolean; start: string }>; today: string; unread: number }): FinoAnswer {
  const people = [...input.people].sort((a, b) => a.start.localeCompare(b.start));
  const late = people.filter((row) => row.start < input.today && !row.recorded);
  const coming = people.length - late.length;
  const next = people.find((row) => row.start >= input.today);
  const papers = people.filter((row) => row.papersUntil).length;
  return buildAnswer({
    actions: [openPage("Job Offers", input.href)],
    after: next ? after(`${next.name} is next, {n}.`, `الجاي ${next.name} يا {n}.`, "smile") : undefined,
    cols: people.length ? [CANDIDATE, JOB, t("Starts on", "يستلم يوم"), STANDS] : [],
    head: people.length
      ? t(`${countEn(coming, "person who accepted is", "people who accepted are")} still to start${late.length ? `, and ${figure(late.length)} passed the day with no employee record` : ""}.`, `${countAr(coming, "شخص واحد قبل العرض ولسه هيستلم", "اتنين قبلوا العرض ولسه هيستلموا", "ناس قبلوا العرض ولسه هيستلموا", "شخص قبلوا العرض ولسه هيستلموا")}${late.length ? `، و${countAr(late.length, "واحد عدّى ميعاده", "اتنين عدّى ميعادهم", "ناس عدّى ميعادهم", "شخص عدّى ميعادهم")} ومفيش ملف موظف` : ""}.`)
      : t("Nobody who accepted an offer is still to start.", "مفيش حد قبل عرض ولسه هيستلم."),
    line: join([
      next ? t(`The next one starts ${daysBetween(input.today, next.start) === 0 ? "today" : `in ${daysText(daysBetween(input.today, next.start)).en}`}.`, `أقرب واحد ${daysBetween(input.today, next.start) === 0 ? "يستلم النهارده" : `يستلم بعد ${daysText(daysBetween(input.today, next.start)).ar}`}.`) : NOTHING,
      papers ? t(`${countEn(papers, "person still owes", "people still owe")} hiring papers, so there is no employee record yet.`, `${countAr(papers, "واحد لسه عليه", "اتنين لسه عليهم", "ناس لسه عليهم", "شخص لسه عليهم")} ورق تعيين، فمفيش ملف موظف لحد دلوقتي.`) : NOTHING,
      input.unread ? t(`${countEn(input.unread, "accepted offer has", "accepted offers have")} a start day I could not read.`, `يوم الاستلام مش مقروء في ${countAr(input.unread, "عرض مقبول واحد", "عرضين مقبولين", "عروض مقبولة", "عرض مقبول")}.`) : NOTHING,
      t("The amounts are on the page.", "المبالغ مكانها الصفحة."),
    ]),
    next: ["papers", "offers", "join"],
    rows: people.slice(0, LIST).map((row) => [
      same(row.name),
      row.job,
      dayText(row.start, input.today),
      row.recorded ? t("Employee record made", "ملفه اتعمل") : row.papersUntil ? t(`Owes papers, until ${dayText(row.papersUntil, input.today).en}`, `عليه ورق، لحد ${dayText(row.papersUntil, input.today).ar}`) : t("No employee record yet", "لسه ملوش ملف موظف"),
    ]),
    show: "st",
    source: from("Job Offers"),
  });
}

// ── where they come from ────────────────────────────────────────────────────────────────────────

export type HireChannel = { code: string | null; cvs: number | null; decided: number | null; hires: number; medianHours: number | null; name: FinoText };
const spell = (hours: number): FinoText => (hours < 48 ? t(countEn(Math.max(1, Math.round(hours)), "hour"), countAr(Math.max(1, Math.round(hours)), "ساعة واحدة", "ساعتين", "ساعات", "ساعة")) : daysText(Math.round(hours / 24)));

export function hireSourcesAnswer(input: { channels: HireChannel[]; funnel: { hired: number; interviewed: number; offers: number; total: number }; href: string; tagged: number }): FinoAnswer {
  const channels = [...input.channels].sort((a, b) => b.hires - a.hires || (b.cvs ?? 0) - (a.cvs ?? 0));
  const hires = channels.reduce((total, row) => total + row.hires, 0);
  const best = channels[0];
  const { funnel } = input;
  return buildAnswer({
    actions: [openPage("Hiring Analytics", input.href)],
    cols: channels.length ? [t("Came from", "جم منين"), t("CVs", "CVs"), t("Decided on", "اتقرر فيهم"), t("Hired", "اتعينوا")] : [],
    head: hires
      ? t(`${best.name.en} brought ${figure(best.hires)} of the ${countEn(hires, "person", "people")} hired, ${percentText(best.hires / hires)}.`, `${best.name.ar} جاب ${figure(best.hires)} من ${figure(hires)} اتعينوا، يعني ${percentText(best.hires / hires)}.`)
      : t("Nobody is marked as hired yet.", "لسه محدش متسجل إنه اتعين."),
    line: join([
      t(`Since the start: ${countEn(funnel.total, "candidate")}, ${figure(funnel.interviewed)} interviewed, ${countEn(funnel.offers, "offer letter")}, ${figure(funnel.hired)} hired.`, `من الأول: ${figure(funnel.total)} مرشح، ${figure(funnel.interviewed)} عملوا مقابلة، ${figure(funnel.offers)} خطاب عرض، و${figure(funnel.hired)} اتعينوا.`),
      hires ? t(`The advert itself is known for only ${figure(input.tagged)} of them.`, `الإعلان نفسه معروف لـ ${figure(input.tagged)} منهم بس.`) : NOTHING,
      channels.some((row) => row.code) ? t("Press a source for the people hired from it.", "{دوس|دوسي} على المصدر يطلع لك مين اتعين منه.") : NOTHING,
    ]),
    next: ["gpipe", "gpost", "join"],
    num: [1, 2, 3],
    rows: channels.map((row) => [row.code ? pressMore(row.name, "ghire", row.code) : row.name, row.cvs === null ? DASH : figure(row.cvs), row.decided === null ? DASH : figure(row.decided), figure(row.hires)]),
    source: from("Hiring Analytics"),
  });
}

export function hiredFromAnswer(input: { channel: HireChannel; href: string; people: Array<{ id: string; jobs: string[]; name: string; since: string | null }>; today: string }): FinoAnswer {
  const { channel, people } = input;
  const rows = [...people].sort((a, b) => (b.since ?? "").localeCompare(a.since ?? ""));
  return buildAnswer({
    actions: [openPage("Hiring Analytics", input.href)],
    cols: rows.length ? [CANDIDATE, JOB, t("Marked hired on", "اتسجل تعيينه يوم")] : [],
    head: t(`${channel.name.en}: ${countEn(channel.hires, "person", "people")} hired${channel.cvs === null ? "" : ` out of ${countEn(channel.cvs, "CV")}`}.`, `${channel.name.ar}: ${figure(channel.hires)} اتعينوا${channel.cvs === null ? "" : ` من ${cvsAr(channel.cvs)}`}.`),
    line: join([
      channel.medianHours === null ? NOTHING : t(`Half of the decisions were made within ${spell(channel.medianHours).en}.`, `نص القرارات اتاخدت في أقل من ${spell(channel.medianHours).ar}.`),
      rows.length === channel.hires ? NOTHING : t(`The list from the Recruitment page holds ${figure(rows.length)}.`, `القايمة من صفحة Recruitment فيها ${figure(rows.length)}.`),
      shortList(rows.length),
    ]),
    next: ["ghire", "gpipe"],
    rows: rows.slice(0, LIST).map((row) => [pressMore(same(row.name), "gpipe", `c:${row.id}`), row.jobs.length ? list(row.jobs.map(tabText)) : DASH, day(row.since, input.today)]),
    source: from("Hiring Analytics"),
  });
}

// ── the CVs ─────────────────────────────────────────────────────────────────────────────────────

export function findCvAnswer(input: { days: number; href: string; newest: Array<{ came: string; id: string; jobs: string[]; name: string; status: string }>; today: string; total: number }): FinoAnswer {
  return buildAnswer({
    actions: [openPage("CV Lookup", input.href)],
    cols: input.newest.length ? [CANDIDATE, t("For the job", "على وظيفة"), CAME, STANDS] : [],
    head: t("Type three letters or more on CV Lookup: a name, a phone, a company, or any word of the CV.", "{اكتب|اكتبي} 3 حروف أو أكتر في CV Lookup: اسم، أو موبايل، أو شركة، أو أي كلمة من الـ CV."),
    line: join([
      t("An Arabic name is found however it is spelled. HR's own notes are not searched.", "الاسم العربي بيطلع مهما كانت كتابته. ملاحظات الـ HR مش بيتبحث فيها."),
      input.total
        ? t(`${countEn(input.total, "CV")} came in the last ${input.days} days${input.total > input.newest.length ? `; here are the newest ${input.newest.length}` : ""}.`, `${cvsAr(input.total)} ${agreeAr(input.total, "وصل", "وصلوا")} في آخر ${input.days} أيام${input.total > input.newest.length ? `، ودول أحدث ${input.newest.length}` : ""}.`)
        : t(`No CV came in the last ${input.days} days.`, `مفيش CVs وصلت في آخر ${input.days} أيام.`),
    ]),
    next: ["gpipe", "gwa", "scr"],
    rows: input.newest.map((row) => [pressMore(same(row.name), "glook", row.id), row.jobs.length ? list(row.jobs.map(tabText)) : TAB.needs_placing, dayText(row.came, input.today), statusText(row.status)]),
    source: from("CV Lookup"),
  });
}

export function newCvsAnswer(input: { all: number; from: string; href: string; rows: Array<{ came: string; id: string; job: string | null; name: string; now: string | null; region: string | null }>; today: string }): FinoAnswer {
  const jobs = new Map<string, number>();
  // A title typed by hand differs by its capitals only: the first spelling met names them all.
  for (const row of input.rows) {
    if (!row.job) continue;
    const job = [...jobs.keys()].find((key) => key.toLowerCase() === row.job?.toLowerCase()) ?? row.job;
    jobs.set(job, (jobs.get(job) ?? 0) + 1);
  }
  const ranked = [...jobs].sort((a, b) => b[1] - a[1]);
  const top = ranked.slice(0, NAMED);
  const rest = ranked.slice(NAMED).reduce((total, [, number]) => total + number, 0);
  const without = input.rows.filter((row) => !row.job).length;
  const count = input.rows.length;
  return buildAnswer({
    actions: [openPage("CV Database", input.href)],
    cols: count ? [CANDIDATE, t("For the job", "على وظيفة"), t("Works now as", "بيشتغل دلوقتي"), CAME] : [],
    head: count
      ? t(`${countEn(count, "CV")} arrived since ${dayText(input.from, input.today).en}, and the database holds ${figure(input.all)}.`, `${cvsAr(count)} ${agreeAr(count, "وصل", "وصلوا")} من ${dayText(input.from, input.today).ar}، والقاعدة كلها فيها ${figure(input.all)}.`)
      : t(`No CV arrived since ${dayText(input.from, input.today).en}. The database holds ${figure(input.all)}.`, `مفيش CVs وصلت من ${dayText(input.from, input.today).ar}. القاعدة كلها فيها ${figure(input.all)}.`),
    line: count
      ? join([
          top.length ? t(`${top.map(([job, number]) => `${job} ${figure(number)}`).join(", ")}${rest ? `, ${TAB.other.en.toLowerCase()} ${figure(rest)}` : ""}${without ? `, no job named ${figure(without)}` : ""}.`, `${top.map(([job, number]) => `${job} ${figure(number)}`).join("، ")}${rest ? `، ${TAB.other.ar} ${figure(rest)}` : ""}${without ? `، من غير وظيفة ${figure(without)}` : ""}.`) : NOTHING,
          shortList(count),
          PRESS,
        ])
      : t("Ask me whether something stopped the CVs from arriving.", "{اسألني|اسأليني} لو فيه حاجة موقفة وصول الـ CVs."),
    next: ["gin", "gpipe", "scr"],
    rows: input.rows.slice(0, LIST).map((row) => [pressMore(same(row.name), "gcv", row.id), row.region ? both(row.job ? same(row.job) : t("No job named", "من غير وظيفة"), same(row.region)) : row.job ? same(row.job) : t("No job named", "من غير وظيفة"), orDash(row.now), dayText(row.came, input.today)]),
    source: from("CV Database"),
  });
}

export function returnedAnswer(input: { href: string; rows: Array<{ area: string | null; by: FinoText; id: string; name: string | null; on: string; reason: "area_not_match" | "other" }>; today: string }): FinoAnswer {
  const rows = [...input.rows].sort((a, b) => b.on.localeCompare(a.on));
  const count = rows.length;
  const area = rows.filter((row) => row.reason === "area_not_match").length;
  const managers = new Map<string, { count: number; name: FinoText }>();
  for (const row of rows) managers.set(row.by.en, { count: (managers.get(row.by.en)?.count ?? 0) + 1, name: row.by });
  const named = [...managers.values()].sort((a, b) => b.count - a.count);
  return buildAnswer({
    actions: [openPage("Returned CVs", input.href)],
    after: count ? after("Each one needs another manager, or a close, {n}.", "كل واحد محتاج مدير تاني، أو يتقفل يا {n}.", "care") : after("Nothing came back, {n}!", "مفيش حاجة رجعت يا {n}!", "cheer"),
    cols: count ? [CANDIDATE, t("Returned by", "رجّعه"), t("Why", "ليه"), t("Day", "اليوم")] : [],
    head: count ? t(`${countEn(count, "returned CV waits", "returned CVs wait")} for you, from ${countEn(named.length, "manager")}.`, `${countAr(count, "CV واحد راجع مستنيك", "اتنين CV راجعين مستنيينك", "CVs راجعة مستنياك", "CV راجع مستنيك")}، من ${countAr(named.length, "مدير واحد", "مديرين اتنين", "مديرين", "مدير")}.`) : t("No returned CV waits for you.", "مفيش CVs راجعة مستنياك."),
    line: count
      ? join([
          t(`${named.map((row) => `${row.name.en} ${figure(row.count)}`).join(", ")}.`, `${named.map((row) => `${row.name.ar} ${figure(row.count)}`).join("، ")}.`),
          area === count ? t("The area does not match for any of them.", "المنطقة مش مناسبة ليهم كلهم.") : area ? t(`For ${figure(area)} the area does not match; the rest have another reason, written on the page.`, `${figure(area)} المنطقة مش مناسبة ليهم؛ والباقي سبب تاني مكتوب في الصفحة.`) : t("The reason is written on the page.", "السبب مكتوب في الصفحة."),
          shortList(count),
        ])
      : t("Every one that came back was handled.", "كل اللي رجع اتصرفنا فيه."),
    next: ["gstuck", "mcv", "gpipe"],
    rows: rows.slice(0, LIST).map((row) => {
      const name = row.name ? same(row.name) : t("No name on the record", "مفيش اسم في السجل");
      return [pressMore(name, "gret", row.id), row.by, row.reason === "area_not_match" ? t(`Area does not match${row.area ? `: ${row.area}` : ""}`, `المنطقة مش مناسبة${row.area ? `: ${row.area}` : ""}`) : t(`Another reason${row.area ? `, for ${row.area}` : ""}`, `سبب تاني${row.area ? `، لمنطقة ${row.area}` : ""}`), dayText(row.on, input.today)];
    }),
    source: from("Returned CVs"),
  });
}

export function contactGapsAnswer(input: { href: string; rows: Array<{ came: string | null; id: string; missing: "both" | "email" | "phone"; name: string; sure: boolean }>; today: string }): FinoAnswer {
  const weight = (row: (typeof input.rows)[number]) => (row.missing === "email" ? 1 : 0);
  const rows = [...input.rows].sort((a, b) => weight(a) - weight(b) || (b.came ?? "").localeCompare(a.came ?? ""));
  const count = rows.length;
  const phone = rows.filter((row) => row.missing !== "email").length;
  const sure = rows.filter((row) => row.sure).length;
  const MISSING = { both: t("Phone and email", "الموبايل والإيميل"), email: t("Email", "الإيميل"), phone: t("Phone", "الموبايل") };
  return buildAnswer({
    actions: [openPage("Missing Contact Details", input.href)],
    after: count ? after("One press on the page fills them, {n}.", "ضغطة واحدة في الصفحة تكملهم يا {n}.", "smile") : after("Everybody can be reached, {n}!", "كلهم نقدر نوصل لهم يا {n}!", "cheer"),
    cols: count ? [CANDIDATE, t("Missing", "ناقص"), t("Read in the CV", "مقروء من الـ CV"), CAME] : [],
    head: count
      ? t(`${countEn(count, "candidate is", "candidates are")} missing a contact detail that the CV itself holds.`, `${countAr(count, "مرشح واحد ناقصه", "مرشحين اتنين ناقصهم", "مرشحين ناقصهم", "مرشح ناقصهم")} بيانات تواصل موجودة في الـ CV نفسه.`)
      : t("No candidate is missing a detail that the CV holds.", "مفيش مرشح ناقصه حاجة موجودة في الـ CV بتاعه."),
    line: count
      ? join([phone ? t(`${countEn(phone, "has", "have")} no phone.`, `${countAr(phone, "واحد", "اتنين", "ناس", "شخص")} من غير موبايل.`) : t("Only the email is missing.", "الناقص الإيميل بس."), sure === count ? t("Every reading is clear.", "كله مقروء بوضوح.") : t(`${figure(count - sure)} of the readings need a look at the CV.`, `${figure(count - sure)} منهم محتاجين نظرة على الـ CV.`), shortList(count), t("The numbers and addresses are on the page.", "الأرقام والإيميلات مكانها الصفحة.")])
      : t("Somebody whose CV holds no phone or email either is not on this page.", "اللي الـ CV بتاعه كمان مفيهوش موبايل ولا إيميل مش بيظهر في الصفحة دي."),
    next: ["gpipe", "gcv", "gin"],
    rows: rows.slice(0, LIST).map((row) => [pressMore(same(row.name), "gcon", row.id), MISSING[row.missing], row.sure ? t("Clearly", "بوضوح") : t("Needs a look", "محتاج نظرة"), day(row.came, input.today)]),
    source: from("Missing Contact Details"),
  });
}

export type IntakeChannel = { candidates: number; channel: string; stopped: number; total: number; withoutFile: number };

export function intakeAnswer(input: { channels: IntakeChannel[]; days: number; errors: number; facebook: "not_connected" | "ok" | "trouble" | "unread"; href: string; notRead: number }): FinoAnswer {
  const channels = [...input.channels].sort((a, b) => b.candidates - a.candidates || b.total - a.total);
  const became = channels.reduce((total, row) => total + row.candidates, 0);
  const stopped = channels.reduce((total, row) => total + row.stopped, 0);
  const trouble = stopped + input.errors > 0;
  const facebook: Record<typeof input.facebook, FinoText> = {
    not_connected: t("Facebook is not connected.", "فيسبوك مش متوصل."),
    ok: NOTHING,
    trouble: t("The last check of Facebook applicants failed.", "آخر مراجعة لمتقدمين فيسبوك فشلت."),
    unread: t("I could not read the Facebook part.", "مقدرتش أقرا جزء فيسبوك."),
  };
  return buildAnswer({
    actions: [openPage("Inbound Intake Health", input.href)],
    after: trouble ? after("Press retry on the page, {n}.", "{دوس|دوسي} إعادة المحاولة في الصفحة يا {n}.", "care") : after("The door is open, {n}.", "الباب شغال يا {n}.", "smile"),
    cols: channels.length ? [t("Channel", "القناة"), t("Messages", "رسايل"), t("With no file", "من غير ملف"), t("Reached a candidate", "وصلت لمرشح")] : [],
    head: trouble
      ? t(`${countEn(stopped, "CV is", "CVs are")} stuck and ${countEn(input.errors, "message")} failed in ${input.days} days.`, `${countAr(stopped, "CV واحد واقف", "اتنين CV واقفين", "CVs واقفين", "CV واقف")} و${countAr(input.errors, "رسالة واحدة فشلت", "رسالتين فشلوا", "رسايل فشلت", "رسالة فشلت")} في ${input.days} يوم.`)
      : channels.length
        ? t(`CVs arrive normally: ${figure(became)} reached a candidate's record in ${input.days} days, and nothing is stuck.`, `الـ CVs بتوصل عادي: ${figure(became)} وصلوا لسجل مرشح في ${input.days} يوم، ومفيش حاجة واقفة.`)
        : t(`No CV arrived in ${input.days} days, on any channel. That is not normal.`, `مفيش أي CV وصل في ${input.days} يوم، من أي قناة. ده مش طبيعي.`),
    line: join([
      input.notRead ? t(`${countEn(input.notRead, "file was", "files were")} left out: not a CV by the look of ${input.notRead === 1 ? "it" : "them"}.`, `${countAr(input.notRead, "ملف واحد اتساب لأن شكله", "ملفين اتسابوا لأن شكلهم", "ملفات اتسابت لأن شكلها", "ملف اتسابوا لأن شكلهم")} مش CV.`) : NOTHING,
      facebook[input.facebook],
      channels.length ? t("Press a channel for the files left out.", "{دوس|دوسي} على القناة تطلع لك الملفات اللي اتسابت.") : NOTHING,
    ]),
    next: ["gcv", "scr", "gcon"],
    num: [1, 2, 3],
    rows: channels.map((row) => [pressMore(sourceText(row.channel), "gin", row.channel), figure(row.total), figure(row.withoutFile), figure(row.candidates)]),
    source: from("Inbound Intake Health"),
  });
}

export function intakeChannelAnswer(input: { channel: IntakeChannel; files: Array<{ inbox: string | null; minute: number; on: string; stopped: boolean }>; href: string; today: string }): FinoAnswer {
  const files = [...input.files].sort((a, b) => Number(b.stopped) - Number(a.stopped) || b.on.localeCompare(a.on) || b.minute - a.minute);
  const name = sourceText(input.channel.channel);
  return buildAnswer({
    actions: [openPage("Inbound Intake Health", input.href)],
    cols: files.length ? [t("Day", "اليوم"), t("Time", "الساعة"), t("What happened", "حصل إيه")] : [],
    head: files.length
      ? t(`${name.en}: the newest ${countEn(files.length, "file")} left out.`, `${name.ar}: أحدث ${countAr(files.length, "ملف", "ملفين", "ملفات", "ملف")} اتسابت.`)
      : t(`${name.en}: no file was left out.`, `${name.ar}: مفيش ملفات اتسابت.`),
    line: t("Who sent it is on the page.", "مين اللي بعته مكتوب في الصفحة."),
    next: ["gin", "gcv"],
    rows: files.slice(0, LIST).map((file) => [dayText(file.on, input.today), clockText(file.minute), file.stopped ? t("Stopped, needs a retry", "وقف، ومحتاج إعادة محاولة") : t(`Does not look like a CV${file.inbox ? `, ${file.inbox} inbox` : ""}`, `شكله مش CV${file.inbox ? `، صندوق ${file.inbox}` : ""}`)]),
    source: from("Inbound Intake Health"),
  });
}

export function sheetLinksAnswer(input: { dead: number; href: string; links: Array<{ by: FinoText; expired: boolean; expires: string; readMinute: number; readOn: string | null; reads: number }>; today: string }): FinoAnswer {
  const live = input.links.filter((row) => !row.expired).sort((a, b) => a.expires.localeCompare(b.expires));
  const expired = input.links.length - live.length;
  const first = live[0];
  const left = first ? daysBetween(input.today, first.expires) : 0;
  const quiet = first ? !first.readOn || first.readOn < input.today : false;
  return buildAnswer({
    actions: [openPage("CV Sheet Links", input.href)],
    after: first && !quiet && left > 30 ? after("Nothing to do here, {n}.", "مفيش حاجة تتعمل هنا يا {n}.", "smile") : after("I would open the page, {n}.", "{افتح|افتحي} الصفحة أحسن يا {n}.", "care"),
    cols: input.links.length ? [t("Made by", "عمله"), t("Works until", "شغال لحد"), t("Last read by the sheet", "آخر مرة الشيت قراه"), t("Reads", "مرات القراية")] : [],
    head: first
      ? t(`${live.length === 1 ? "The CV sheet has 1 working link" : `The CV sheet has ${figure(live.length)} working links`}, until ${dayText(first.expires, input.today).en}.`, `شيت الـ CVs عليه ${countAr(live.length, "لينك واحد شغال", "لينكين شغالين", "لينكات شغالة", "لينك شغال")}، لحد ${dayText(first.expires, input.today).ar}.`)
      : t("No link works, so the CV sheet is not being filled.", "مفيش لينك شغال، يعني شيت الـ CVs مش بيتملي."),
    line: join([
      first ? t(quiet ? "The sheet has not read it today, so its figures may be old." : `The sheet read it today. ${countEn(left, "day")} left.`, quiet ? "الشيت مقراهوش النهارده، فأرقامه ممكن تكون قديمة." : `الشيت قراه النهارده. باقي ${daysText(left).ar}.`) : t("Make a new one on the page and paste it in the sheet.", "{اعمل|اعملي} واحد جديد من الصفحة و{حطه|حطيه} في الشيت."),
      live.length > 1 ? t("Only one should be working.", "المفروض واحد بس يكون شغال.") : NOTHING,
      expired ? t(`${countEn(expired, "link")} ended with nobody closing it.`, `${countAr(expired, "لينك واحد انتهى", "لينكين انتهوا", "لينكات انتهت", "لينك انتهى")} ومحدش قفله.`) : NOTHING,
      input.dead ? t(`${countEn(input.dead, "older link is", "older links are")} closed.`, `${countAr(input.dead, "لينك قديم واحد مقفول", "لينكين قديمين مقفولين", "لينكات قديمة مقفولة", "لينك قديم مقفول")}.`) : NOTHING,
    ]),
    next: ["gcv", "gpipe"],
    num: [3],
    rows: input.links.map((row) => [row.by, row.expired ? t(`Ended ${dayText(row.expires, input.today).en}`, `انتهى ${dayText(row.expires, input.today).ar}`) : dayText(row.expires, input.today), row.readOn ? both(dayText(row.readOn, input.today), clockText(row.readMinute)) : t("Never", "ولا مرة"), figure(row.reads)]),
    source: from("CV Sheet Links"),
  });
}

// ── WhatsApp ────────────────────────────────────────────────────────────────────────────────────

export type WhatsAppPerson = { answers: Array<{ label: FinoText; value: string }>; came: string; finished: boolean; id: string; job: FinoText; name: string; region: string | null; status: string; waitingOn: string | null };

export function whatsappApplicantsAnswer(input: { href: string; rows: WhatsAppPerson[]; today: string }): FinoAnswer {
  const waiting = input.rows.filter((row) => row.status === "new").sort((a, b) => b.came.localeCompare(a.came));
  const unfinished = input.rows.filter((row) => !row.finished).length;
  const jobs = new Map<string, { count: number; name: FinoText }>();
  for (const row of waiting) jobs.set(row.job.en, { count: (jobs.get(row.job.en)?.count ?? 0) + 1, name: row.job });
  // Some type a job of their own, a sentence long: those are counted, not quoted.
  const ranked = [...jobs.values()].sort((a, b) => b.count - a.count);
  const rest = ranked.slice(NAMED).reduce((total, row) => total + row.count, 0);
  const top = [...ranked.slice(0, NAMED), ...(rest ? [{ count: rest, name: TAB.other }] : [])];
  return buildAnswer({
    actions: [openPage("WhatsApp Applicants", input.href)],
    after: waiting.length ? after("The newest ones answer fastest, {n}.", "الجداد بيردوا أسرع يا {n}.", "smile") : undefined,
    cols: waiting.length ? [CANDIDATE, t("For the job", "على وظيفة"), t("Applied on", "قدّم يوم"), t("The questions", "الأسئلة")] : [],
    head: waiting.length
      ? t(`${countEn(waiting.length, "WhatsApp applicant has", "WhatsApp applicants have")} no decision yet, out of ${figure(input.rows.length)}.`, `${countAr(waiting.length, "متقدم واحد", "متقدمين اتنين", "متقدمين", "متقدم")} على الواتساب لسه من غير قرار، من ${figure(input.rows.length)}.`)
      : input.rows.length
        ? t(input.rows.length === 1 ? "The only WhatsApp applicant has a decision." : `All ${figure(input.rows.length)} WhatsApp applicants have a decision.`, `كل المتقدمين على الواتساب (${figure(input.rows.length)}) واخدين قرار.`)
        : t("Nobody applied on WhatsApp.", "محدش قدّم على الواتساب."),
    line: join([
      top.length ? t(`${top.map((row) => `${row.name.en} ${figure(row.count)}`).join(", ")}.`, `${top.map((row) => `${row.name.ar} ${figure(row.count)}`).join("، ")}.`) : NOTHING,
      unfinished ? t(`${countEn(unfinished, "applicant")} of all stopped before the last question.`, `${countAr(unfinished, "واحد من الكل وقف", "اتنين من الكل وقفوا", "من الكل وقفوا", "من الكل وقفوا")} قبل آخر سؤال.`) : NOTHING,
      shortList(waiting.length),
      waiting.length ? PRESS : NOTHING,
    ]),
    next: ["gchat", "gpipe", "gask"],
    rows: waiting.slice(0, LIST).map((row) => [pressMore(same(row.name), "gwa", row.id), row.region ? both(row.job, same(row.region)) : row.job, dayText(row.came, input.today), row.finished ? t("Answered all", "جاوب على الكل") : row.waitingOn ? t(`Stopped at: ${row.waitingOn}`, `وقف عند: ${row.waitingOn}`) : t("Not finished", "مكملش")]),
    source: from("WhatsApp Applicants"),
  });
}

export function whatsappApplicantAnswer(input: { href: string; row: WhatsAppPerson; today: string }): FinoAnswer {
  const { row } = input;
  return buildAnswer({
    actions: [openPage("WhatsApp Applicants", input.href)],
    cols: [WHAT, VALUE],
    head: t(`${row.name}, for ${row.job.en}: ${statusText(row.status).en.toLowerCase()}.`, `${row.name}، على ${row.job.ar}: ${statusText(row.status).ar}.`),
    line: join([row.finished ? t("Every question is answered.", "كل الأسئلة متجاوبة.") : row.waitingOn ? t(`Stopped at: ${row.waitingOn}`, `وقف عند: ${row.waitingOn}`) : NOTHING, PRIVATE]),
    next: ["gwa", "gchat", "gpipe"],
    rows: [[t("Applied on", "قدّم يوم"), dayText(row.came, input.today)], [t("Region", "الإقليم"), orDash(row.region)], ...row.answers.map((answer): Cell[] => [answer.label, same(answer.value)])],
    source: from("WhatsApp Applicants"),
  });
}

export type WaitingChat = { candidateId: string | null; job: FinoText | null; line: string; name: FinoText | null; open: boolean; since: string; sinceMinute: number };

export function waitingChatsAnswer(input: { chats: WaitingChat[]; href: string; today: string }): FinoAnswer {
  const at = (row: WaitingChat) => `${row.since}${String(row.sinceMinute).padStart(4, "0")}`;
  // Inside 24 hours a reply can be typed freely, so those come first, the closest to closing on top; then the newest.
  const chats = [...input.chats].sort((a, b) => Number(b.open) - Number(a.open) || (a.open ? at(a).localeCompare(at(b)) : at(b).localeCompare(at(a))));
  const open = chats.filter((row) => row.open).length;
  const count = chats.length;
  return buildAnswer({
    actions: [openPage("WhatsApp Inbox", input.href)],
    after: open ? after("The first ones close soonest, {n}.", "الأولانيين وقتهم بيخلص الأول يا {n}.", "care") : count ? undefined : after("Everybody was answered, {n}!", "كله اترد عليه يا {n}!", "cheer"),
    cols: count ? [t("Who", "مين"), t("Waiting since", "مستني من"), t("Applied for", "قدّم على"), t("Our number", "رقمنا")] : [],
    head: count
      ? t(`${countEn(count, "person waits", "people wait")} for our reply on WhatsApp.`, `${countAr(count, "شخص واحد مستني", "اتنين مستنيين", "ناس مستنيين", "شخص مستني")} ردنا على الواتساب.`)
      : t("Nobody waits for our reply on WhatsApp.", "مفيش حد مستني ردنا على الواتساب."),
    line: count
      ? join([
          t(open ? `${countEn(open, "chat")} can still be answered freely, inside 24 hours. The others need a ready message.` : "All of them passed 24 hours, so each needs a ready message.", open ? `${countAr(open, "شات واحد لسه ينفع نرد عليه", "شاتين لسه ينفع نرد عليهم", "شاتات لسه ينفع نرد عليها", "شات لسه ينفع نرد عليهم")} عادي، جوه الـ 24 ساعة. الباقي محتاج رسالة جاهزة.` : "كلهم عدّوا 24 ساعة، فكل واحد محتاج رسالة جاهزة."),
          shortList(count),
          t("I read the list only; no chat was opened or marked as read.", "أنا قريت القايمة بس؛ مفتحتش أي شات ولا اتعلّم إنه مقروء."),
        ])
      : t("Of the last 30 days.", "في آخر 30 يوم."),
    next: ["gwa", "gtmp", "gsent"],
    rows: chats.slice(0, LIST).map((row) => {
      const name = row.name ?? t("Somebody with no saved name", "حد ملوش اسم متسجل");
      return [row.candidateId ? pressMore(name, "gchat", row.candidateId) : name, row.since === input.today ? t(`Today, ${clockText(row.sinceMinute).en}`, `النهارده، ${clockText(row.sinceMinute).ar}`) : dayText(row.since, input.today), row.job ?? DASH, same(row.line)];
    }),
    source: from("WhatsApp Inbox"),
  });
}

const SENT: Array<[RegExp, FinoText]> = [
  [/classify_menu/, t("A question with choices", "سؤال باختيارات")],
  [/classify_text/, t("A question or an automatic reply", "سؤال أو رد تلقائي")],
  [/screening_form/, t("The one-page form", "فورم الأسئلة")],
  [/acknowledg/, t("We received your CV", "الـ CV وصلنا")],
  [/template/, t("A ready message", "رسالة جاهزة")],
  [/media/, t("A file", "ملف")],
  [/inbox|manual/, t("A reply typed by HR", "رد كتبه الـ HR")],
  [/reject/, t("The rejection message", "رسالة الاعتذار")],
];
export const sentText = (event: string): FinoText => SENT.find(([pattern]) => pattern.test(event))?.[1] ?? t("A message", "رسالة");
const WHY_NOT: Record<string, FinoText> = {
  disabled: t("Not sent, the reply is switched off", "متبعتتش، الرد مقفول"),
  failed: t("Not sent, WhatsApp refused it", "متبعتتش، واتساب رفضها"),
  invalid_menu: t("Not sent, the choices could not be built", "متبعتتش، الاختيارات مظبطتش"),
  window_closed: t("Not sent, the 24 hours had passed", "متبعتتش، الـ 24 ساعة كانت عدّت"),
};

export function sentMessagesAnswer(input: { days: number; failed: number; href: string; looked: number; orders: number; rows: Array<{ event: string; minute: number; ok: boolean; on: string; to: FinoText | null; why: string | null }>; today: string; total: number }): FinoAnswer {
  const rows = [...input.rows].sort((a, b) => Number(a.ok) - Number(b.ok) || b.on.localeCompare(a.on) || b.minute - a.minute);
  return buildAnswer({
    actions: [openPage("WhatsApp Replies", input.href)],
    after: input.failed ? after("Look at the ones that failed first, {n}.", "{بص|بصي} على اللي فشلوا الأول يا {n}.", "care") : undefined,
    cols: rows.length ? [t("To", "لمين"), t("What", "إيه"), t("When", "إمتى"), t("Sent", "اتبعتت")] : [],
    head: input.total
      ? input.failed
        ? t(`${countEn(input.failed, "message")} of ${figure(input.total)} did not go out in ${input.days} days.`, `${countAr(input.failed, "رسالة واحدة متبعتتش", "رسالتين متبعتوش", "رسايل متبعتتش", "رسالة متبعتتش")} من ${figure(input.total)} في ${input.days} يوم.`)
        : t(`All ${figure(input.total)} WhatsApp messages of the last ${input.days} days went out.`, `كل رسايل الواتساب في آخر ${input.days} يوم اتبعتت (${figure(input.total)}).`)
      : t(`No WhatsApp message went out in ${input.days} days.`, `مفيش رسايل واتساب اتبعتت في ${input.days} يوم.`),
    line: input.total
      ? join([
          input.orders ? t(`Of the newest ${figure(input.looked)}, ${figure(input.orders)} are Satoslim order messages.`, `من أحدث ${figure(input.looked)}، ${figure(input.orders)} رسايل أوردرات ساتوسليم.`) : NOTHING,
          rows.length ? t(`These are the ${input.failed ? "failed and the " : ""}newest to applicants.`, `دول ${input.failed ? "اللي فشلوا و" : ""}أحدث رسايل للمتقدمين.`) : t("None of them went to an applicant.", "مفيش فيهم رسالة لمتقدم."),
          t("The exact words are on the page.", "الكلام بالنص في الصفحة."),
        ])
      : t("If people wrote to us, something is wrong with the bot.", "لو فيه ناس كتبت لنا يبقى فيه حاجة في البوت."),
    next: ["gchat", "gtmp", "gask"],
    rows: rows.map((row) => [row.to ?? t("Not named in the inbox", "ملوش اسم في الصندوق"), sentText(row.event), row.on === input.today ? t(`Today, ${clockText(row.minute).en}`, `النهارده، ${clockText(row.minute).ar}`) : both(dayText(row.on, input.today), clockText(row.minute)), row.ok ? t("Yes", "أيوه") : WHY_NOT[row.why ?? ""] ?? t("No", "لأ")]),
    source: from("WhatsApp Replies"),
  });
}

const CATEGORY: Record<string, FinoText> = {
  compensation: t("Pay", "المرتبات"),
  contract: t("Contract", "العقد"),
  interview: t("Interview", "المقابلة"),
  joining: t("Joining", "الاستلام"),
  outcome: t("The decision", "القرار"),
  probation: t("Probation", "الاختبار"),
};

/** `blanks`: what the person types before it is sent. Phoenix knows the rest. */
export function templatesAnswer(input: { href: string; rows: Array<{ blanks: string[]; category: string; name: string; ready: boolean; staffOnly: boolean }> }): FinoAnswer {
  const ready = input.rows.filter((row) => row.ready);
  const off = input.rows.length - ready.length;
  const staff = ready.filter((row) => row.staffOnly).length;
  return buildAnswer({
    actions: [openPage("WhatsApp Templates", input.href)],
    cols: input.rows.length ? [t("Message", "الرسالة"), t("About", "عن إيه"), t("You fill in", "{تملا|تملي}"), t("Can be sent to", "تتبعت لمين")] : [],
    head: ready.length
      ? t(`${countEn(ready.length, "WhatsApp message is", "WhatsApp messages are")} ready${off ? `, and ${figure(off)} switched off` : ""}.`, `${countAr(ready.length, "رسالة واتساب واحدة جاهزة", "رسالتين واتساب جاهزين", "رسايل واتساب جاهزة", "رسالة واتساب جاهزة")}${off ? `، و${countAr(off, "واحدة مقفولة", "اتنين مقفولين", "مقفولين", "مقفولة")}` : ""}.`)
      : t("No WhatsApp message is ready.", "مفيش رسايل واتساب جاهزة."),
    line: ready.length
      ? join([t("Phoenix puts the name in and opens WhatsApp with the words written; you press send.", "فينكس بيحط الاسم ويفتح واتساب والكلام مكتوب؛ و{إنت تدوس|إنتي تدوسي} إرسال."), staff ? t(`${countEn(staff, "message is", "messages are")} for employees only.`, `${countAr(staff, "رسالة واحدة", "رسالتين", "رسايل", "رسالة")} للموظفين بس.`) : NOTHING])
      : t("Write one on the page.", "{اكتب|اكتبي} واحدة من الصفحة."),
    next: ["gchat", "gsent", "iv"],
    rows: [...input.rows].sort((a, b) => Number(b.ready) - Number(a.ready)).map((row) => [same(row.name), CATEGORY[row.category.trim().toLowerCase()] ?? orDash(row.category), row.blanks.length ? same(row.blanks.join(", ")) : t("Nothing", "ولا حاجة"), !row.ready ? t("Switched off", "مقفولة") : row.staffOnly ? t("Employees", "الموظفين") : t("Candidates and employees", "المرشحين والموظفين")]),
    source: from("WhatsApp Templates"),
  });
}

/** `asks`: every question for that job, in the order the bot asks it. `choices`: 0 is typed, null is a list that follows the region. */
export type BotJob = { asks: Array<{ choices: number | null; own: boolean; text: string }>; family: string };

export function botQuestionsAnswer(input: { extra: number; href: string; jobs: BotJob[]; off: number }): FinoAnswer {
  const jobs = [...input.jobs].sort((a, b) => b.asks.length - a.asks.length);
  const most = jobs[0];
  return buildAnswer({
    actions: [openPage("Screening Questions", input.href)],
    cols: jobs.length ? [JOB, t("Questions", "الأسئلة"), t("Fixed", "ثابتة"), t("Added by HR", "ضافها الـ HR")] : [],
    head: most
      ? t(`The bot asks between ${figure(jobs[jobs.length - 1].asks.length)} and ${figure(most.asks.length)} questions, by job; ${familyText(most.family).en} gets the most.`, `البوت بيسأل من ${figure(jobs[jobs.length - 1].asks.length)} لـ ${figure(most.asks.length)} سؤال حسب الوظيفة؛ وأكترهم ${familyText(most.family).ar}.`)
      : t("The bot has no question to ask.", "البوت معندوش أسئلة."),
    line: join([t(`${figure(input.extra)} added questions are on, ${figure(input.off)} switched off. Some are asked only after a certain answer.`, `${figure(input.extra)} سؤال مضاف شغالين، و${figure(input.off)} مقفولين. وفيه أسئلة بتتسأل بعد إجابة معينة بس.`), jobs.length ? t("Press a job to read its questions.", "{دوس|دوسي} على الوظيفة {تقرا|تقري} أسئلتها.") : NOTHING]),
    next: ["gwa", "gsent", "scr"],
    num: [1, 2, 3],
    rows: jobs.map((job) => [pressMore(familyText(job.family), "gask", job.family), figure(job.asks.length), figure(job.asks.filter((ask) => ask.own).length), figure(job.asks.filter((ask) => !ask.own).length)]),
    source: from("Screening Questions"),
  });
}

export function botJobAnswer(input: { href: string; job: BotJob }): FinoAnswer {
  const job = familyText(input.job.family);
  const { asks } = input.job;
  return buildAnswer({
    actions: [openPage("Screening Questions", input.href)],
    cols: [t("Order", "الترتيب"), t("Question", "السؤال"), t("The answer", "الإجابة")],
    head: t(`${job.en}: the bot asks up to ${countEn(asks.length, "question")}.`, `${job.ar}: البوت بيسأل لحد ${countAr(asks.length, "سؤال واحد", "سؤالين", "أسئلة", "سؤال")}.`),
    line: t("The bot writes in English. Change the words on the page; the next applicant reads the new ones.", "البوت بيكتب بالإنجليزي. الكلام بيتغير من الصفحة، والمتقدم اللي بعدها بيشوف الجديد."),
    next: ["gask", "gwa"],
    num: [0],
    rows: asks.map((ask, index) => [figure(index + 1), same(ask.text), ask.choices === null ? t("Taps an area of that region", "بيختار منطقة من الإقليم") : ask.choices ? t(`Taps one of ${figure(ask.choices)}`, `بيختار من ${figure(ask.choices)}`) : t("Types it", "بيكتبها")]),
    source: from("Screening Questions"),
  });
}

// ── the posts ───────────────────────────────────────────────────────────────────────────────────

/** `code` opens the job's vacancies; `cards` are its open adverts on the careers page, by place. */
export type PostedJob = { cards: string[]; code: string; name: FinoText; vacancies: number };

export function postsAnswer(input: { href: string; jobs: PostedJob[]; ready: number }): FinoAnswer {
  const rank = (job: PostedJob) => (job.vacancies && !job.cards.length ? 0 : job.vacancies ? 1 : 2);
  const jobs = [...input.jobs].sort((a, b) => rank(a) - rank(b) || b.vacancies - a.vacancies);
  const cards = jobs.reduce((total, job) => total + job.cards.length, 0);
  const bare = jobs.filter((job) => rank(job) === 0);
  const vacancies = jobs.reduce((total, job) => total + job.vacancies, 0);
  return buildAnswer({
    actions: [openPage("Job Posts", input.href)],
    after: bare.length ? after(`${bare[0].name.en} needs an advert, {n}.`, `${bare[0].name.ar} محتاجة إعلان يا {n}.`, "care") : undefined,
    cols: jobs.length ? [JOB, t("Vacancies we hire for", "أماكن بنعيّن فيها"), t("Advertised for", "معلن عنها في")] : [],
    head: bare.length
      ? t(`${countEn(bare.length, "job has", "jobs have")} a vacancy and no advert on the website: ${list(bare.map((job) => job.name)).en}.`, `${countAr(bare.length, "وظيفة واحدة فيها", "وظيفتين فيهم", "وظايف فيها", "وظيفة فيهم")} مكان فاضي ومفيش إعلان على الموقع: ${list(bare.map((job) => job.name)).ar}.`)
      : jobs.length
        ? t("Every job we hire for has an open advert on the website.", "كل وظيفة بنعيّن فيها ليها إعلان مفتوح على الموقع.")
        : t("There is no vacancy to fill and no open advert.", "مفيش أماكن بنعيّن فيها ولا إعلانات مفتوحة."),
    line: join([
      t(`${countEn(vacancies, "vacancy", "vacancies")}, ${countEn(cards, "open advert")}, and ${countEn(input.ready, "job title")} ready to post.`, `${countAr(vacancies, "مكان واحد", "مكانين", "أماكن", "مكان")}، و${countAr(cards, "إعلان واحد مفتوح", "إعلانين مفتوحين", "إعلانات مفتوحة", "إعلان مفتوح")}، و${countAr(input.ready, "وظيفة واحدة جاهزة", "وظيفتين جاهزين", "وظايف جاهزة", "وظيفة جاهزة")} للنشر.`),
      jobs.some((job) => job.vacancies) ? t("Press a job for its vacancies.", "{دوس|دوسي} على الوظيفة تطلع لك أماكنها.") : NOTHING,
    ]),
    next: ["gpipe", "vacc", "ghire"],
    num: [1],
    rows: jobs.map((job) => [job.vacancies ? pressMore(job.name, "gpost", job.code) : job.name, figure(job.vacancies), job.cards.length ? same(job.cards.join(", ")) : t("No open advert", "مفيش إعلان مفتوح")]),
    source: from("Job Posts"),
  });
}

export function jobVacanciesAnswer(input: { href: string; job: PostedJob; rows: Array<{ area: string | null; line: string | null; manager: FinoText | null; opened: string }>; today: string }): FinoAnswer {
  const rows = [...input.rows].sort((a, b) => a.opened.localeCompare(b.opened));
  return buildAnswer({
    actions: [openPage("Job Posts", input.href)],
    cols: rows.length ? [AREA, LINE, t("Hiring manager", "المدير"), t("Open since", "مفتوح من")] : [],
    head: t(`${input.job.name.en}: ${countEn(rows.length, "vacancy", "vacancies")} we hire for.`, `${input.job.name.ar}: ${countAr(rows.length, "مكان واحد", "مكانين", "أماكن", "مكان")} بنعيّن فيها.`),
    line: input.job.cards.length ? t(`Open adverts for: ${input.job.cards.join(", ")}.`, `الإعلانات المفتوحة: ${input.job.cards.join("، ")}.`) : t("There is no open advert for it on the website.", "مفيش إعلان مفتوح ليها على الموقع."),
    next: ["gpost", "gpipe", "vacc"],
    rows: rows.slice(0, LIST).map((row) => [orDash(row.area), orDash(row.line), row.manager ?? DASH, dayText(row.opened, input.today)]),
    source: from("Job Posts"),
  });
}
