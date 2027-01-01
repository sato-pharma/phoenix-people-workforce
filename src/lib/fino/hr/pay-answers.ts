/**
 * What Fino says to the HR seats about payroll, deductions, expenses, awards, coaching and safety reports. Pure.
 *
 * Never here: a salary, an incentive, an insurance wage, the amount of a deduction or the value of a cheque. An expense
 * claim's amount is not pay, and is shown. A payroll run that is not published is called a draft every time.
 */
import { stripCarriedForwardPrefix } from "@/lib/automated-payroll/hold-reason";
import type { StepKey } from "@/lib/automated-payroll/types";
import type { CheckKey } from "@/lib/outstation/approvals/types";

import { AREA, buildAnswer, DASH, type Cell, EMPLOYEE, type FinoWho, from, JOB, LINE, MANAGER, openPage, person, t } from "../answers.ts";
import { pressMore } from "../marketing/press.ts";
import type { FinoAnswer, FinoCell, FinoFeeling, FinoSheet, FinoText } from "../types.ts";
import { agreeAr, countAr, countEn, daysBetween, daysText, dayText, figure, moneyText, monthText, spanText, wholeText } from "../words.ts";

const REASON = t("Reason", "السبب");
const STANDS = t("Where it stands", "واقف فين");
const DAYS = t("Days", "الأيام");
const DAY = t("Day", "اليوم");
const MONTH = t("Month", "الشهر");
const WAITS = t("Waiting", "مستني");
const TRIPS = t("Trips", "المأموريات");
const EGP = t("EGP", "جنيه");

/** The most rows one answer carries; its headline always gives the full count. */
const SHOWN = 60;
const same = (text: string | null | undefined): FinoText => (text?.trim() ? t(text.trim(), text.trim()) : DASH);
const join = (...parts: Array<FinoText | false | null>): FinoText => {
  const said = parts.filter((part): part is FinoText => Boolean(part && part.en));
  return t(said.map((part) => part.en).join(" "), said.map((part) => part.ar).join(" "));
};
const listed = (parts: FinoText[]): FinoText => t(parts.map((part) => part.en).join(", "), parts.map((part) => part.ar).join("، "));
const after = (en: string, ar: string, feel: FinoFeeling) => ({ ar: [ar, ""] as [string, string], en: [en, ""] as [string, string], feel });
const press = (en: string, ar: string) => t(`Press ${en}.`, `{اضغط|اضغطي} ${ar}.`);
const cutTo = (total: number): FinoText | false => total > SHOWN && t(`The first ${SHOWN} of ${figure(total)} are here.`, `أول ${SHOWN} من ${figure(total)} هنا.`);
const peopleEn = (count: number) => countEn(count, "person", "people");
const peopleAr = (count: number) => countAr(count, "موظف واحد", "موظفين اتنين", "موظفين", "موظف");
const tripsAr = (count: number) => countAr(count, "مأمورية واحدة", "مأموريتين", "مأموريات", "مأمورية");
const byName = (a: { who: FinoWho }, b: { who: FinoWho }) => a.who.name.en.localeCompare(b.who.name.en);
const agoText = (days: number): FinoText => (days <= 0 ? t("today", "النهارده") : days === 1 ? t("yesterday", "امبارح") : t(`${countEn(days, "day")} ago`, `من ${daysText(days).ar}`));

/** A few days in a cell: the first four, and how many more there are. */
function daysCell(days: string[], today: string, half: string[] = []): FinoText {
  if (!days.length) return DASH;
  const said = days.slice(0, 4).map((day) => {
    const text = dayText(day, today);
    return half.includes(day) ? t(`${text.en} (half a day)`, `${text.ar} (نص يوم)`) : text;
  });
  const more = days.length - said.length;
  const list = listed(said);
  return more ? t(`${list.en}, and ${countEn(more, "more day")}`, `${list.ar}، و${countAr(more, "يوم كمان", "يومين كمان", "أيام كمان", "يوم كمان")}`) : list;
}

/**
 * An answer another seat already gets, given from this side: only some of its columns (a group of them becomes one, side
 * by side), its pressed names under this question, and this seat's own questions after it.
 */
export function onThisSide(answer: FinoAnswer, how: { cols: ReadonlyArray<number | readonly number[]>; heads?: Record<number, FinoText>; keys?: ReadonlyArray<readonly [string, string]>; next: string[]; num?: number[]; page?: readonly [string, string] }): FinoAnswer {
  const words = (cell: FinoCell) => (Array.isArray(cell) ? cell[0] : cell);
  const key = (cell: FinoCell): FinoCell => {
    if (!Array.isArray(cell)) return cell;
    const found = how.keys?.find(([old]) => cell[1].startsWith(`ask:@mk:${old}:`));
    if (found) return [cell[0], `ask:@mk:${found[1]}${cell[1].slice(`ask:@mk:${found[0]}:`.length)}`];
    return cell[1].startsWith("ask:") ? cell[0] : cell;
  };
  const sheet = (language: "ar" | "en"): FinoSheet => {
    const { cols, rows, ...rest } = answer[language];
    const pick = (row: FinoCell[]) => how.cols.map((col): FinoCell => (typeof col === "number" ? key(row[col]) : col.map((index) => words(row[index])).join(" · ")));
    return { ...rest, cols: cols.length ? pick(cols).map((head, index) => how.heads?.[index]?.[language] ?? words(head)) : [], rows: rows.map(pick) };
  };
  const page = how.page && { actions: [openPage(...how.page)], source: from(how.page[0]) };
  return { ...answer, ...page, ar: sheet("ar"), en: sheet("en"), next: how.next, num: answer.en.cols.length ? how.num ?? [] : [] };
}

// ── the salary run ──────────────────────────────────────────────────────────────────────────────

const STEP: Record<StepKey, FinoText> = {
  p1_crm: t("CRM deductions", "خصومات الـ CRM"),
  p1_fingerprint: t("Fingerprint deductions", "خصومات البصمة"),
  p1_held_release: t("Releasing held salaries", "صرف المرتبات المتوقفة"),
  p1_holds: t("Who is on hold", "مراجعة المتوقفين"),
  p1_new_hires: t("New hires", "الموظفين الجداد"),
  p1_no_record: t("Days with no record", "أيام من غير تسجيل"),
  p1_other_deductions: t("Loans and other deductions", "السلف والخصومات التانية"),
  p1_pay_deferral: t("Deferred pay", "المرتبات المؤجلة"),
  p1_resignation_crm: t("CRM days of leavers", "أيام الـ CRM للي مشيوا"),
  p1_resignations: t("Leavers", "اللي مشيوا"),
  p1_special_situations: t("Special situations", "الحالات الخاصة"),
  p1_unpaid_vacation: t("Unpaid leave", "الإجازات من غير مرتب"),
  p2_additions: t("Additions", "الإضافات"),
  p2_crm: t("CRM days with no visits", "أيام الـ CRM من غير زيارات"),
  p2_expenses: t("Outstation expenses", "مصاريف المأموريات"),
  p2_held_release: t("Releasing held salaries", "صرف المرتبات المتوقفة"),
  p2_holds: t("Who is on hold", "مراجعة المتوقفين"),
  p2_manual_deductions: t("Any more deductions", "أي خصومات تانية"),
  p2_pay_deferral: t("Deferred pay", "المرتبات المؤجلة"),
  p2_vacation: t("Leave with no balance", "إجازات من غير رصيد"),
};

export type RunPart = "part1" | "part2";
const PART: Record<RunPart, FinoText> = { part1: t("Part 1", "الجزء الأول"), part2: t("Part 2", "الجزء التاني") };
export type RunState = "part1" | "part2" | "published" | "ready";
export type RunInput = {
  lastOut: { at: string; month: string } | null;
  month: string;
  run: { publishedAt: string | null; state: RunState; steps: Array<{ done: { at: string; by: FinoText | null } | null; key: StepKey; part: RunPart }> } | null;
};

/** Where the month's run stands, the steps left first. */
export function runAnswer(input: RunInput & { href: string; today: string }): FinoAnswer {
  const { run, today } = input;
  const month = monthText(input.month, today);
  const lastOut = input.lastOut && t(`The last salary published is ${monthText(input.lastOut.month, today).en}'s, on ${dayText(input.lastOut.at, today).en}.`, `آخر مرتب اتنشر هو ${monthText(input.lastOut.month, today).ar}، ${dayText(input.lastOut.at, today).ar}.`);
  const page = { actions: [openPage("Automated Payroll", input.href)], next: ["zhold", "zin", "zday"], source: from("Automated Payroll") };
  if (!run)
    return buildAnswer({ ...page, head: t(`The salary run of ${month.en} has not been started.`, `مرتبات ${month.ar} لسه متبدأتش.`), line: join(lastOut), show: "cal" });

  const open: RunPart | null = run.state === "part1" || run.state === "part2" ? run.state : null;
  const left = run.steps.filter((step) => !step.done);
  const now = left.filter((step) => step.part === open);
  const later = left.filter((step) => step.part !== open);
  const stepsAr = (count: number) => countAr(count, "خطوة واحدة", "خطوتين", "خطوات", "خطوة");
  const head = {
    part1: t(`${month.en}'s salaries are still a draft: ${countEn(now.length, "step")} of Part 1 ${now.length === 1 ? "is" : "are"} left.`, `مرتبات ${month.ar} لسه مسودة: فاضل ${stepsAr(now.length)} في الجزء الأول.`),
    part2: t(`${month.en}'s salaries are still a draft: Part 1 is confirmed, and ${countEn(now.length, "step")} of Part 2 ${now.length === 1 ? "is" : "are"} left.`, `مرتبات ${month.ar} لسه مسودة: الجزء الأول متأكد، وفاضل ${stepsAr(now.length)} في الجزء التاني.`),
    published: t(`${month.en}'s salaries are published${run.publishedAt ? `, on ${dayText(run.publishedAt, today).en}` : ""}.`, `مرتبات ${month.ar} اتنشرت${run.publishedAt ? `، ${dayText(run.publishedAt, today).ar}` : ""}.`),
    ready: t(`${month.en}'s salaries are confirmed, and not published yet.`, `مرتبات ${month.ar} متأكدة، ولسه متنشرتش.`),
  }[run.state];
  const row = (step: FinoText, part: FinoText, stands: FinoText): Cell[] => [step, part, stands];
  const LEFT = t("Left to do", "لسه فاضلة");
  const NEXT = t("After the steps above", "بعد الخطوات اللي فوق");
  const done = run.steps.filter((step) => step.done);
  return buildAnswer({
    ...page,
    after: run.state === "published" ? after("That month is done, {n}.", "الشهر ده خلص يا {n}.", "proud") : after("What is left is first, {n}.", "اللي فاضل مكتوب الأول يا {n}.", "smile"),
    cols: [t("Step", "الخطوة"), t("Part", "الجزء"), STANDS],
    head,
    line: join(
      open === "part1" && t("Nothing of it is final yet.", "مفيش حاجة نهائية فيها لسه."),
      open === "part2" && t("Nobody has a payslip for it yet.", "لسه محدش عنده قسيمة للشهر ده."),
      run.state === "ready" && t("Nobody sees a payslip before you publish it.", "محدش بيشوف القسيمة قبل ما {تنشرها|تنشريها}."),
      run.state !== "published" && (lastOut || null),
    ),
    rows: [
      ...now.map((step) => row(STEP[step.key], PART[step.part], LEFT)),
      ...(open ? [row(t(`Confirm ${PART[open].en}`, `تأكيد ${PART[open].ar}`), PART[open], NEXT)] : []),
      ...later.map((step) => row(STEP[step.key], PART[step.part], t("Not open yet", "لسه مفتحتش"))),
      ...(run.state === "published" ? [] : [row(t("Publish the payslips", "نشر القسائم"), t("The whole month", "الشهر كله"), run.state === "ready" ? LEFT : NEXT)]),
      ...done.map((step) => {
        const day = dayText(step.done!.at, today);
        const by = step.done!.by;
        return row(STEP[step.key], PART[step.part], by ? t(`Done by ${by.en}, ${day.en}`, `خلصت، ${by.ar}، ${day.ar}`) : t(`Done, ${day.en}`, `خلصت، ${day.ar}`));
      }),
    ],
    show: "coin",
  });
}

/** Why somebody is on hold: the reasons the page always uses. Any other typed one may hold an amount or an illness, so it stays there. */
export function holdReason(typed: string | null | undefined): FinoText {
  const text = stripCarriedForwardPrefix(String(typed ?? "")).trim();
  if (!text || /^[-—.]+$/.test(text)) return t("No reason written", "مفيش سبب مكتوب");
  if (/^(missing form )?111$/i.test(text)) return t("Form 111 is missing", "فورم 111 ناقص");
  if (/^form 6$/i.test(text)) return t("Form 6", "فورم 6");
  if (/^resign(ed|ation)?$/i.test(text)) return t("Resigned", "استقالة");
  if (/^terminated$/i.test(text)) return t("Terminated", "إنهاء خدمة");
  if (/^under review$/i.test(text)) return t("Under review", "تحت المراجعة");
  return t("Written on the page", "مكتوب في الصفحة");
}

export type HeldRow = { deferredTo: string | null; month: string; reason: string | null; who: FinoWho };
/** Who is on hold in the month's run, then whose hold of an earlier month was never settled. */
export function holdAnswer(input: { before: HeldRow[]; href: string; month: string | null; now: HeldRow[]; today: string }): FinoAnswer {
  const month = input.month ? monthText(input.month, input.today) : null;
  const bare = (row: HeldRow) => !row.deferredTo && holdReason(row.reason).en === "No reason written";
  const now = [...input.now].sort((a, b) => Number(bare(b)) - Number(bare(a)) || byName(a, b));
  const older = [...input.before].sort((a, b) => a.month.localeCompare(b.month) || byName(a, b));
  const noReason = now.filter(bare).length;
  const all = [...now, ...older];
  const olderPeople = new Set(older.map((row) => row.who.name.en)).size;
  return buildAnswer({
    actions: [openPage("Automated Payroll", input.href)],
    after: all.length ? after("Whoever has no reason written is first, {n}.", "اللي مفيش سبب مكتوب له الأول يا {n}.", "care") : after("Nobody waits for a salary, {n}.", "مفيش حد مستني مرتبه يا {n}.", "proud"),
    cols: all.length ? [EMPLOYEE, JOB, MONTH, REASON] : [],
    head: !month
      ? t(older.length ? `No salary run is open. ${peopleEn(olderPeople)} still ${olderPeople === 1 ? "waits" : "wait"} for a salary held before.` : "No salary run is open, and nobody waits for a held salary.", older.length ? `مفيش مرتبات مفتوحة دلوقتي. ${peopleAr(olderPeople)} ${agreeAr(olderPeople, "لسه ليه", "لسه ليهم")} مرتب متوقف من قبل كده.` : "مفيش مرتبات مفتوحة دلوقتي، ومفيش حد له مرتب متوقف.")
      : now.length
        ? t(`${countEn(now.length, "salary is", "salaries are")} on hold in ${month.en}'s run.`, `${countAr(now.length, "مرتب واحد متوقف", "مرتبين متوقفين", "مرتبات متوقفة", "مرتب متوقف")} في مرتبات ${month.ar}.`)
        : t(`Nobody is on hold in ${month.en}'s run.`, `مفيش حد متوقف في مرتبات ${month.ar}.`),
    line: join(
      month !== null && now.length > 0 && t("The run is a draft, so this can still change.", "المرتبات لسه مسودة، فده ممكن يتغير."),
      noReason > 0 && t(`${countEn(noReason, "has", "have")} no reason written.`, `${figure(noReason)} مفيش سبب مكتوب ليهم.`),
      month !== null && older.length > 0 && t(`${peopleEn(olderPeople)} from earlier months ${olderPeople === 1 ? "is" : "are"} not settled, and ${olderPeople === 1 ? "is" : "are"} under them.`, `و${peopleAr(olderPeople)} من شهور قبل كده لسه متسووش، وموجودين تحتهم.`),
      cutTo(all.length),
    ),
    next: ["zrun", "zslip", "papers"],
    rows: all.slice(0, SHOWN).map((row) => {
      const to = row.deferredTo ? monthText(row.deferredTo, input.today) : null;
      return [person(row.who), row.who.job, monthText(row.month, input.today), to ? t(`Part of it was deferred to ${to.en}`, `جزء منه اتأجل لـ ${to.ar}`) : holdReason(row.reason)];
    }),
    show: all.length ? "st" : undefined,
    source: from("Automated Payroll"),
  });
}

export type MoveKind = "gone" | "joined" | "joinedLeft" | "left";
const MOVE: Record<MoveKind, FinoText> = {
  gone: t("Missing, with no resignation", "مش موجود، ومفيش استقالة"),
  joined: t("New", "جديد"),
  joinedLeft: t("New, and already left", "جديد، ومشي خلاص"),
  left: t("Left", "مشي"),
};
/** Who came into the month's run and who went out of it, against the month before. */
export function movesAnswer(input: { before: number; draft: boolean; href: string; month: string; noBaseline: boolean; now: number; people: Array<{ day: string | null; kind: MoveKind; who: FinoWho }>; today: string }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const order: MoveKind[] = ["gone", "joined", "joinedLeft", "left"];
  const rows = [...input.people].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || byName(a, b));
  const of = (...kinds: MoveKind[]) => rows.filter((row) => kinds.includes(row.kind)).length;
  const [fresh, left, gone] = [of("joined", "joinedLeft"), of("left"), of("gone")];
  return buildAnswer({
    actions: [openPage("Automated Payroll", input.href)],
    after: gone ? after("Look at the missing ones first, {n}.", "{بص|بصي} على اللي مش موجودين الأول يا {n}.", "care") : after("Everybody has an explanation, {n}.", "كل واحد معروف سببه يا {n}.", "smile"),
    cols: rows.length ? [EMPLOYEE, JOB, t("What changed", "إيه اتغير"), DAY] : [],
    head: input.noBaseline
      ? t(`There is no month before ${month.en} to compare with.`, `مفيش شهر قبل ${month.ar} نقارن بيه.`)
      : rows.length
        ? t(`${peopleEn(fresh)} came into ${month.en}'s run, and ${figure(left + gone)} went out of it.`, `دخل مرتبات ${month.ar} ${fresh ? peopleAr(fresh) : "محدش جديد"}، وخرج منها ${figure(left + gone)}.`)
        : t(`${month.en}'s run has the same people as the month before.`, `مرتبات ${month.ar} فيها نفس ناس الشهر اللي قبله.`),
    line: join(
      t(`The run has ${peopleEn(input.now)}; the month before had ${figure(input.before)}.`, `فيها ${peopleAr(input.now)}، والشهر اللي قبله كان ${figure(input.before)}.`),
      !input.noBaseline && (gone ? t(`${peopleEn(gone)} ${gone === 1 ? "is" : "are"} missing with no resignation on file.`, `${peopleAr(gone)} ${agreeAr(gone, "مش موجود", "مش موجودين")} ومفيش استقالة متسجلة.`) : t("Nobody is missing without a resignation.", "مفيش حد ناقص من غير استقالة.")),
      input.draft && t("The run is a draft, so this can still change.", "المرتبات لسه مسودة، فده ممكن يتغير."),
    ),
    next: ["zrun", "zhold", "join"],
    rows: rows.map((row) => [person(row.who), row.who.job, MOVE[row.kind], dayText(row.day, input.today)]),
    show: "rp",
    source: from("Automated Payroll"),
  });
}

const FILE: Record<string, FinoText> = {
  cib_bank_file: t("CIB bank file", "ملف بنك CIB"),
  fab_bank_file: t("FAB bank file", "ملف بنك FAB"),
  finance_sheet: t("Finance sheet", "شيت المالية"),
  run_sheet: t("Salary sheet", "شيت المرتبات"),
};
/** What Finance can take now, and who took which file. */
export function financeAnswer(input: { files: Array<{ at: string; byFinance: boolean; file: string; part: "full" | "part1" | "part2" | null; who: FinoText }>; full: boolean; hasRun: boolean; href: string; month: string; part1: boolean; published: boolean; today: string }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const taken = input.files.find((row) => row.byFinance);
  const file = taken && (FILE[taken.file] ?? t("Another file", "ملف"));
  return buildAnswer({
    actions: [openPage("Payroll — Finance", input.href)],
    cols: input.files.length ? [t("File", "الملف"), t("Part", "الجزء"), t("Taken by", "نزّله"), DAY] : [],
    head: !input.hasRun
      ? t(`${month.en}'s run has not started, so Finance has no file to take.`, `مرتبات ${month.ar} لسه متبدأتش، فمفيش ملفات للمالية.`)
      : input.full
        ? t(`Finance can take every file of ${month.en}.`, `المالية تقدر تنزّل كل ملفات ${month.ar}.`)
        : input.part1
          ? t(`Finance can take Part 1 of ${month.en}. The rest is not confirmed yet.`, `المالية تقدر تنزّل الجزء الأول من ${month.ar}. الباقي لسه متأكدش.`)
          : t(`Finance cannot take any file of ${month.en} yet: Part 1 is not confirmed.`, `المالية لسه متقدرش تنزّل أي ملف لـ ${month.ar}: الجزء الأول متأكدش.`),
    line: join(
      taken && file ? t(`${taken.who.en} of Finance took a file on ${dayText(taken.at, input.today).en}: ${file.en}.`, `${taken.who.ar} من المالية نزّل ملف ${dayText(taken.at, input.today).ar}: ${file.ar}.`) : input.hasRun && t("Nobody from Finance has taken a file yet.", "لسه محدش من المالية نزّل ملف."),
      input.hasRun && !input.published && t("The month is not published.", "الشهر لسه متنشرش."),
      cutTo(input.files.length),
    ),
    next: ["zrun", "zmon", "zslip"],
    rows: input.files.slice(0, SHOWN).map((row) => [FILE[row.file] ?? t("Another file", "ملف تاني"), row.part === null ? DASH : row.part === "full" ? t("The whole month", "الشهر كله") : PART[row.part], row.who, dayText(row.at, input.today)]),
    show: "coin",
    source: from("Payroll — Finance"),
  });
}

/** The last published salary against the one before it, by name. */
export function reportAnswer(input: { before: { month: string; people: number } | null; href: string; month: string | null; people: number; rows: Array<{ day: string | null; held: boolean; isNew: boolean; who: FinoWho }>; today: string; warnings: number }): FinoAnswer {
  const month = input.month ? monthText(input.month, input.today) : null;
  const before = input.before ? monthText(input.before.month, input.today) : null;
  const rows = [...input.rows].sort((a, b) => Number(a.isNew) - Number(b.isNew) || Number(b.held) - Number(a.held) || byName(a, b));
  const [fresh, gone] = [rows.filter((row) => row.isNew).length, rows.filter((row) => !row.isNew).length];
  const why = (row: (typeof rows)[number]): FinoText => {
    const day = dayText(row.day, input.today);
    if (row.held) return row.isNew ? t("Was on hold the month before", "كان مرتبه متوقف الشهر اللي قبله") : t("On hold", "مرتبه متوقف");
    if (row.isNew && row.day) return t(`Joined ${day.en}`, `انضم ${day.ar}`);
    return row.day ? t(`Last day ${day.en}`, `آخر يوم ${day.ar}`) : t("The page does not say why", "الصفحة مش بتقول السبب");
  };
  return buildAnswer({
    actions: [openPage("Payroll Report", input.href)],
    cols: rows.length ? [EMPLOYEE, JOB, t("In or out", "دخل ولا خرج"), REASON] : [],
    head: !month
      ? t("No month of salaries is on the page.", "مفيش مرتبات في الصفحة.")
      : t(`${month.en}'s salaries were published for ${peopleEn(input.people)}.`, `مرتبات ${month.ar} اتنشرت لـ ${peopleAr(input.people)}.`),
    line: join(
      input.before && before && t(`${before.en} had ${figure(input.before.people)}: ${figure(fresh)} came in, and ${figure(gone)} are not there any more.`, `${before.ar} كان فيه ${figure(input.before.people)}: دخل ${figure(fresh)}، و${figure(gone)} مبقوش موجودين.`),
      month !== null && (input.warnings ? t(`The page has ${countEn(input.warnings, "warning")} on it.`, `الصفحة عليها ${countAr(input.warnings, "تنبيه واحد", "تنبيهين", "تنبيهات", "تنبيه")}.`) : t("The page has no warning on it.", "مفيش أي تنبيه في الصفحة.")),
      month !== null && t("The amounts are on the page only.", "المبالغ في الصفحة بس."),
    ),
    next: ["zslip", "zrun", "zmon"],
    rows: rows.map((row) => [person(row.who), row.who.job, row.isNew ? t("In", "دخل") : t("Out", "خرج"), why(row)]),
    show: "coin",
    source: from("Payroll Report"),
  });
}

/** Month by month: published, or still a draft. */
export function monthsAnswer(input: { href: string; months: Array<{ at: string | null; by: FinoText | null; month: string; state: "closed" | "draft" | "published" | "waiting" }>; today: string }): FinoAnswer {
  const rows = [...input.months].sort((a, b) => b.month.localeCompare(a.month));
  const out = rows.filter((row) => row.state === "published" || row.state === "closed");
  const [last, first] = [out[0], rows[0]];
  const state = { closed: t("Published and closed", "اتنشر واتقفل"), draft: t("A draft, not published", "مسودة، لسه متنشرش"), published: t("Published", "اتنشر"), waiting: t("Uploaded, not published", "مرفوع، لسه متنشرش") };
  return buildAnswer({
    actions: [openPage("CEO Payroll View", input.href)],
    cols: rows.length ? [MONTH, STANDS, t("Approved", "اتوافق عليه"), t("By", "مين")] : [],
    head: last
      ? t(`The last month published is ${monthText(last.month, input.today).en}.`, `آخر شهر اتنشر هو ${monthText(last.month, input.today).ar}.`)
      : t("No month of salaries is published yet.", "لسه مفيش مرتبات اتنشرت."),
    line: join(
      first && first.state !== "published" && first.state !== "closed" && t(`${monthText(first.month, input.today).en} is still a draft, and the CEO sees no sheet of it on this page.`, `${monthText(first.month, input.today).ar} لسه مسودة، والرئيس التنفيذي مش شايف شيت له في الصفحة دي.`),
      out.length > 0 && t(`${countEn(out.length, "month is", "months are")} on the page.`, `في الصفحة ${countAr(out.length, "شهر واحد", "شهرين", "شهور", "شهر")}.`),
    ),
    next: ["zrun", "zpay", "zfin"],
    rows: rows.map((row) => [monthText(row.month, input.today), state[row.state], dayText(row.at, input.today), row.by ?? DASH]),
    show: "coin",
    source: from("CEO Payroll View"),
  });
}

const COPILOT_STATE: Record<string, FinoText> = {
  assembling: t("Being put together", "بيتجهّز"),
  cancelled: t("Cancelled", "اتلغى"),
  drafted: t("Finished as a draft sheet", "خلص كمسودة"),
  negotiating: t("Open, waiting for answers", "مفتوح ومستني ردود"),
};
/** What each monthly session of Payroll Copilot asked about. */
export function copilotAnswer(input: { href: string; runs: Array<{ asked: number; code: string; month: string; people: number; state: string }>; today: string }): FinoAnswer {
  const open = input.runs.filter((run) => run.state === "assembling" || run.state === "negotiating");
  const last = input.runs[0];
  return buildAnswer({
    actions: [openPage("Payroll Copilot", input.href)],
    cols: input.runs.length ? [MONTH, STANDS, t("People", "الناس"), t("Questions", "أسئلة")] : [],
    head: open.length
      ? t(`${monthText(open[0].month, input.today).en} is open in Payroll Copilot, with ${countEn(open[0].asked, "question")} on people.`, `${monthText(open[0].month, input.today).ar} مفتوح في Payroll Copilot، وفيه ${countAr(open[0].asked, "سؤال واحد", "سؤالين", "أسئلة", "سؤال")} عن الناس.`)
      : t("No month is open in Payroll Copilot.", "مفيش شهر مفتوح في Payroll Copilot."),
    line: join(
      last && !open.length && t(`The last one was ${monthText(last.month, input.today).en}. Salaries are made in Automated Payroll now.`, `آخر شهر كان ${monthText(last.month, input.today).ar}. المرتبات بتتعمل دلوقتي في Automated Payroll.`),
      input.runs.some((run) => run.asked > 0) && press("a month for the people it asked about", "على الشهر، وأنا أقول لك سأل عن مين"),
    ),
    next: ["zrun", "zins", "zpay"],
    num: [2, 3],
    rows: input.runs.map((run) => [run.asked ? pressMore(monthText(run.month, input.today), "zcop", run.code) : monthText(run.month, input.today), COPILOT_STATE[run.state] ?? DASH, figure(run.people), figure(run.asked)]),
    source: from("Payroll Copilot"),
  });
}

const COPILOT_RULE: Record<string, FinoText> = {
  attendance_conflict: t("Attendance does not agree", "الحضور مش متطابق"),
  big_change: t("A big change from the month before", "فرق كبير عن الشهر اللي قبله"),
  joiner_leaver: t("Joined or left in the month", "انضم أو مشي في الشهر"),
  missing_data: t("Something is missing on the record", "بيانات ناقصة"),
  off_system: t("Paid outside the system", "بيتصرف له بره السيستم"),
  pending_unapproved: t("Something waits for approval", "فيه حاجة مستنية موافقة"),
  salary_role_change: t("Pay or job changed", "المرتب أو الوظيفة اتغيروا"),
  unpaid_leave: t("Unpaid leave", "إجازة من غير مرتب"),
};
export function copilotMonthAnswer(input: { href: string; month: string; rows: Array<{ answered: boolean; rule: string; who: FinoWho }>; today: string }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const rows = [...input.rows].sort((a, b) => Number(a.answered) - Number(b.answered) || byName(a, b));
  return buildAnswer({
    actions: [openPage("Payroll Copilot", input.href)],
    cols: [EMPLOYEE, JOB, t("The question was about", "السؤال كان عن"), t("Answered", "اترد عليه")],
    head: t(`Payroll Copilot asked ${countEn(rows.length, "question")} on ${month.en}.`, `Payroll Copilot سأل ${countAr(rows.length, "سؤال واحد", "سؤالين", "أسئلة", "سؤال")} عن ${month.ar}.`),
    line: join(t("The figures are on the page only.", "الأرقام في الصفحة بس."), cutTo(rows.length)),
    next: ["zcop", "zrun"],
    rows: rows.slice(0, SHOWN).map((row) => [person(row.who), row.who.job, COPILOT_RULE[row.rule] ?? t("Another check", "مراجعة تانية"), row.answered ? t("Yes", "أيوه") : t("No", "لأ")]),
    source: from("Payroll Copilot"),
  });
}

/** Who has no insurance wage. The wage itself is never said. */
export function insuranceAnswer(input: { active: number; href: string; people: Array<{ joined: string | null; notOurs: boolean; who: FinoWho }>; today: string }): FinoAnswer {
  const rows = [...input.people].sort((a, b) => Number(a.notOurs) - Number(b.notOurs) || (b.joined ?? "").localeCompare(a.joined ?? "") || byName(a, b));
  const missing = rows.filter((row) => !row.notOurs).length;
  return buildAnswer({
    actions: [openPage("Insurance Wages", input.href)],
    after: missing ? after("Add them before the file goes to the authority, {n}.", "{ضيفهم|ضيفيهم} قبل ما الملف يروح للهيئة يا {n}.", "care") : after("Everybody has one, {n}.", "الكل متسجل يا {n}.", "proud"),
    cols: rows.length ? [EMPLOYEE, JOB, t("Joined", "انضم"), STANDS] : [],
    head: missing
      ? t(`${peopleEn(missing)} ${missing === 1 ? "has" : "have"} no insurance wage on record.`, `${peopleAr(missing)} من غير أجر تأميني متسجل.`)
      : t("Everybody the company insures has an insurance wage on record.", "كل اللي الشركة بتأمن عليهم ليهم أجر تأميني متسجل."),
    line: join(
      t(`I looked at the ${peopleEn(input.active)} working here now.`, `راجعت ${peopleAr(input.active)} شغالين دلوقتي.`),
      rows.length > missing && t(`${figure(rows.length - missing)} more ${rows.length - missing === 1 ? "is" : "are"} marked as not insured by the company.`, `و${peopleAr(rows.length - missing)} مكتوب إنهم مش متأمن عليهم من الشركة.`),
      t("It never changes anybody's net salary.", "ده مش بيغيّر صافي مرتب حد."),
    ),
    next: ["gaps", "zrun", "zcop"],
    rows: rows.map((row) => [person(row.who), row.who.job, dayText(row.joined, input.today), row.notOurs ? t("Not insured by the company", "مش متأمن عليه من الشركة") : t("No wage recorded", "مفيش أجر متسجل")]),
    source: from("Insurance Wages"),
  });
}

/** Whose payslip of the last published month is not there, and why. */
export function noPayslipAnswer(input: { href: string; month: string | null; out: number; people: Array<{ held: boolean; reason: string | null; who: FinoWho }>; thisMonth: string | null; today: string }): FinoAnswer {
  const month = input.month ? monthText(input.month, input.today) : null;
  const rows = [...input.people].sort((a, b) => Number(a.held) - Number(b.held) || byName(a, b));
  const held = rows.filter((row) => row.held).length;
  return buildAnswer({
    actions: [openPage("Payslips Center", input.href)],
    after: rows.length ? undefined : after("Everybody has theirs, {n}.", "كل واحد عنده قسيمته يا {n}.", "proud"),
    cols: rows.length ? [EMPLOYEE, JOB, t("Why", "ليه")] : [],
    head: !month
      ? t("No payslip is published yet.", "لسه مفيش قسائم اتنشرت.")
      : rows.length
        ? t(`${peopleEn(rows.length)} ${rows.length === 1 ? "has" : "have"} no payslip for ${month.en}.`, `${peopleAr(rows.length)} من غير قسيمة لـ ${month.ar}.`)
        : t(`Everybody has a payslip for ${month.en}.`, `الكل عنده قسيمة لـ ${month.ar}.`),
    line: join(
      month !== null && t(`${countEn(input.out, "payslip is", "payslips are")} out for it.`, `اتنشر منها ${countAr(input.out, "قسيمة واحدة", "قسيمتين", "قسائم", "قسيمة")}.`),
      held > 0 && t(`${figure(held)} of them ${held === 1 ? "was" : "were"} on hold when it was published.`, `${figure(held)} منهم كان مرتبهم متوقف وقت النشر.`),
      input.thisMonth !== null && t(`${monthText(input.thisMonth, input.today).en}'s payslips are not out for anybody yet.`, `قسائم ${monthText(input.thisMonth, input.today).ar} لسه منزلتش لحد.`),
    ),
    next: ["zhold", "zrun", "zpay"],
    rows: rows.map((row) => {
      const why = holdReason(row.reason);
      return [person(row.who), row.who.job, row.held ? t(`On hold: ${why.en}`, `متوقف: ${why.ar}`) : t("Not in that month's salaries", "مش في مرتبات الشهر ده")];
    }),
    show: rows.length ? "st" : undefined,
    source: from("Payslips Center"),
  });
}

// ── deductions ──────────────────────────────────────────────────────────────────────────────────

export type DeductionState = "approved" | "cleared" | "disputed" | "follow" | "open";
const DECISION: Record<DeductionState, FinoText> = {
  approved: t("You approved it for the salary", "{وافقت|وافقتي} يتخصم من المرتب"),
  cleared: t("You cleared it", "{شلته|شلتيه}، مفيش خصم"),
  disputed: t("Disputed", "عليه اعتراض"),
  follow: t("Needs follow-up", "محتاج متابعة"),
  open: t("Not decided yet", "لسه مفيش قرار"),
};
export type DeductionRow = { code: string; days: string[]; reason: FinoText; state: DeductionState; who: FinoWho };
const DECISIONS: DeductionState[] = ["open", "disputed", "follow", "approved", "cleared"];
const byDecision = (a: DeductionRow, b: DeductionRow) => DECISIONS.indexOf(a.state) - DECISIONS.indexOf(b.state) || byName(a, b) || (b.days[0] ?? "").localeCompare(a.days[0] ?? "");
const undecided = (rows: DeductionRow[]) => rows.filter((row) => row.state !== "approved" && row.state !== "cleared").length;
const rowsAr = (count: number) => countAr(count, "خصم واحد", "خصمين", "خصومات", "خصم");

/** One row for a person, a reason and an answer, with all its days: ten flagged days are not ten rows. */
function together(rows: DeductionRow[]): DeductionRow[] {
  const groups = new Map<string, DeductionRow>();
  for (const row of rows) {
    const key = `${row.code}|${row.reason.en}|${row.state}`;
    const group = groups.get(key);
    groups.set(key, group ? { ...group, days: [...new Set([...group.days, ...row.days])].sort() } : row);
  }
  return [...groups.values()];
}

/** The month's list with HR's decision on each; whatever still needs one comes first, last month's too. */
export function deductionsAnswer(input: { before: { flagged: number; month: string; rows: DeductionRow[] }; href: string; month: string; rows: DeductionRow[]; today: string }): FinoAnswer {
  const { before } = input;
  const month = monthText(input.month, input.today);
  const last = monthText(before.month, input.today);
  const rows = [...together(before.rows), ...together(input.rows)].sort(byDecision);
  const [open, approved] = [undecided(input.rows), input.rows.filter((row) => row.state === "approved").length];
  const cleared = input.rows.length - open - approved;
  const taken = approved ? t(`${figure(approved)} will be taken`, `${rowsAr(approved)} هيتاخد`) : t("none will be taken", "مفيش خصم هيتاخد");
  return buildAnswer({
    actions: [openPage("Deductions", input.href)],
    after: open || before.rows.length ? after("The ones with no decision are first, {n}.", "اللي من غير قرار مكتوبين الأول يا {n}.", "care") : after("Nothing waits for you, {n}.", "مفيش حاجة مستنياك يا {n}.", "smile"),
    cols: rows.length ? [EMPLOYEE, REASON, DAYS, t("Your decision", "قرارك")] : [],
    head: !input.rows.length
      ? t(`The page lists no deduction for ${month.en} yet.`, `لسه مفيش خصومات في الصفحة لـ ${month.ar}.`)
      : open
        ? t(`${month.en}: ${countEn(open, "deduction has", "deductions have")} no decision yet, and ${taken.en}.`, `${month.ar}: ${rowsAr(open)} لسه من غير قرار، و${taken.ar}.`)
        : t(`You decided every deduction of ${month.en}, and ${taken.en}.`, `{قررت|قررتي} في كل خصومات ${month.ar}، و${taken.ar}.`),
    line: join(
      cleared > 0 && t(`${figure(cleared)} ${cleared === 1 ? "was" : "were"} cleared.`, `و${figure(cleared)} {شلتهم|شلتيهم}.`),
      before.rows.length > 0 && t(`${last.en} still has ${figure(before.rows.length)} with no decision.`, `${last.ar} لسه فيه ${figure(before.rows.length)} من غير قرار.`),
      before.flagged > 0 && t(`${figure(before.flagged)} of those are flagged field days, which take nothing until you give each one a value.`, `${figure(before.flagged)} منهم أيام فيلد متعلّم عليها، ومش بتخصم حاجة قبل ما {تكتب|تكتبي} قيمة لكل يوم.`),
      cutTo(rows.length),
      rows.length > 0 && press("a name for all of that person's", "على الاسم، وأنا أقول لك كل اللي عليه"),
    ),
    next: ["zday", "zrel", "disputes"],
    rows: rows.slice(0, SHOWN).map((row) => [pressMore(row.who.name, "zded", row.code), row.reason, daysCell(row.days, input.today), DECISION[row.state]]),
    show: open || before.rows.length ? "st" : "coin",
    source: from("Deductions"),
  });
}

export function deductionsOfAnswer(input: { href: string; months: string[]; rows: Array<DeductionRow & { month: string }>; today: string; who: FinoWho }): FinoAnswer {
  const rows = [...input.rows].sort((a, b) => DECISIONS.indexOf(a.state) - DECISIONS.indexOf(b.state) || (b.days[0] ?? "").localeCompare(a.days[0] ?? ""));
  const months = listed(input.months.map((month) => monthText(month, input.today)));
  const approved = rows.filter((row) => row.state === "approved").length;
  return buildAnswer({
    actions: [openPage("Deductions", input.href)],
    cols: [t("Salary of", "مرتب شهر"), REASON, DAYS, t("Your decision", "قرارك")],
    head: t(`${input.who.name.en}: ${countEn(rows.length, "deduction")} on the page, ${figure(approved)} approved.`, `${input.who.name.ar}: ${rowsAr(rows.length)} في الصفحة، ${approved ? `والموافق عليه ${figure(approved)}` : "ومفيش حاجة موافق عليها"}.`),
    line: join(t(`From the salaries of ${months.en}. The amounts are on the page only.`, `من مرتبات ${months.ar}. المبالغ في الصفحة بس.`), cutTo(rows.length)),
    next: ["zded", "zday"],
    rows: rows.slice(0, SHOWN).map((row) => [monthText(row.month, input.today), row.reason, daysCell(row.days, input.today), DECISION[row.state]]),
    source: from("Deductions"),
  });
}

/** The days the module's morning checks list and nobody has decided. Never told as deductions. */
export function foundDaysAnswer(input: { href: string; rows: Array<{ days: string[]; half: string[]; reason: FinoText; who: FinoWho }>; through: string; today: string }): FinoAnswer {
  const rows = [...input.rows].sort((a, b) => b.days.length - a.days.length || byName(a, b));
  const days = rows.reduce((sum, row) => sum + row.days.length, 0);
  const people = new Set(rows.map((row) => row.who.name.en)).size;
  const through = dayText(input.through, input.today);
  return buildAnswer({
    actions: [openPage("Daily Deductions", input.href)],
    after: rows.length ? after("None of these is a deduction yet, {n}.", "مفيش حاجة من دول بقت خصم لسه يا {n}.", "care") : undefined,
    cols: rows.length ? [EMPLOYEE, REASON, DAYS, t("How many", "كام يوم")] : [],
    head: rows.length
      ? t(`${countEn(days, "day")} of ${peopleEn(people)} ${days === 1 ? "has" : "have"} no decision from you.`, `${daysText(days).ar} عند ${peopleAr(people)} لسه من غير قرار منك.`)
      : t("The daily checks list no day without a decision.", "المراجعة اليومية مفيهاش أيام من غير قرار."),
    line: join(
      t(`From the checks of this morning, up to ${through.en}. A day already released, cleared or paid is not here.`, `من مراجعة الصبح، لحد ${through.ar}. اليوم اللي اتبعت أو اتشال أو اتدفع مش هنا.`),
      cutTo(rows.length),
    ),
    next: ["zrel", "zded", "norec"],
    num: [3],
    rows: rows.slice(0, SHOWN).map((row) => [person(row.who), row.reason, daysCell(row.days, input.today, row.half), figure(row.days.length)]),
    show: rows.length ? "st" : undefined,
    source: from("Daily Deductions"),
  });
}

export type DisputeState = "accepted" | "none" | "open" | "rejected";
const DISPUTE: Record<DisputeState, FinoText> = { accepted: t("Dispute accepted", "اعتراضه اتقبل"), none: t("No dispute", "مفيش اعتراض"), open: t("Disputed, waiting for you", "معترض ومستني ردك"), rejected: t("Dispute refused", "اعتراضه اترفض") };
/** What was released to the employees, day by day, and who argued it. */
export function releasedAnswer(input: { href: string; lines: number; rows: Array<{ days: string[]; dispute: DisputeState; reason: FinoText; releasedOn: string; who: FinoWho }>; today: string }): FinoAnswer {
  const newest = (row: (typeof input.rows)[number]) => row.days[row.days.length - 1] ?? "";
  const rows = [...input.rows].sort((a, b) => Number(b.dispute === "open") - Number(a.dispute === "open") || newest(b).localeCompare(newest(a)) || byName(a, b));
  const people = new Set(rows.map((row) => row.who.name.en)).size;
  const [open, argued] = [rows.filter((row) => row.dispute === "open").length, rows.filter((row) => row.dispute !== "none").length];
  const last = [...rows].sort((a, b) => b.releasedOn.localeCompare(a.releasedOn))[0];
  return buildAnswer({
    actions: [openPage("Daily Deductions", input.href)],
    cols: rows.length ? [EMPLOYEE, REASON, DAYS, t("Dispute", "الاعتراض")] : [],
    head: rows.length
      ? t(`${countEn(input.lines, "daily deduction is", "daily deductions are")} released, to ${peopleEn(people)}.`, `${countAr(input.lines, "خصم يومي واحد اتبعت", "خصمين يوميين اتبعتوا", "خصومات يومية اتبعتت", "خصم يومي اتبعت")} لـ ${peopleAr(people)}.`)
      : t("No daily deduction is released.", "مفيش خصومات يومية اتبعتت."),
    line: join(
      rows.length > 0 && t(open ? `${countEn(open, "of them waits", "of them wait")} for your answer on a dispute.` : `No dispute on them is waiting${argued ? `; ${figure(argued)} ${argued === 1 ? "was" : "were"} answered` : ""}.`, open ? `${figure(open)} منهم عليهم اعتراض مستني ردك.` : `مفيش اعتراض عليهم مستني${argued ? `، و${figure(argued)} اترد عليهم` : ""}.`),
      last && t(`The last release was ${dayText(last.releasedOn, input.today).en}.`, `آخر مرة اتبعت حاجة كانت ${dayText(last.releasedOn, input.today).ar}.`),
      cutTo(rows.length),
    ),
    next: ["zday", "disputes", "zded"],
    rows: rows.slice(0, SHOWN).map((row) => [person(row.who), row.reason, daysCell(row.days, input.today), DISPUTE[row.dispute]]),
    source: from("Daily Deductions"),
  });
}

// ── expenses ────────────────────────────────────────────────────────────────────────────────────

const CHECK: Record<CheckKey, FinoText> = {
  amounts: t("The amounts", "المبالغ"),
  arrival_photo: t("Arrival photo", "صورة الوصول"),
  departure_photo: t("Leaving photo", "صورة المشي"),
  distance: t("Distance", "المسافة"),
  duplicate: t("Claimed once only", "متقدم مرة واحدة"),
  field_work: t("Work in the field that day", "شغل في الفيلد اليوم ده"),
  meeting_day: t("Meeting day", "يوم الاجتماع"),
  odometer: t("Kilometre reading", "قراءة العداد"),
  route: t("The place", "المكان"),
  ticket: t("Ticket", "التذكرة"),
  work_allowance: t("The day's work", "شغل اليوم"),
};
/** The two checks whose failure needs its own words: "Work in the field" alone would not say that there was none. */
const FAILED: Partial<Record<CheckKey, FinoText>> = { duplicate: t("Claimed twice", "متقدم مرتين"), field_work: t("No work in the field that day", "مفيش شغل في الفيلد اليوم ده") };
export type ClaimCheckLine = { answer: "fail" | "pass" | "unknown"; key: CheckKey; sentence: string };
export type WaitingClaim = { amount: number; checks: ClaimCheckLine[]; code: string; days: number; end: string; place: string | null; ready: boolean; start: string; who: FinoWho };
const stops = (claim: WaitingClaim): FinoText => {
  const of = (answer: "fail" | "unknown"): FinoText => {
    const found = claim.checks.filter((check) => check.answer === answer).map((check) => (answer === "fail" ? FAILED[check.key] : undefined) ?? CHECK[check.key]);
    const said = listed(found.slice(0, 2));
    return found.length > 2 ? t(`${said.en}, and ${figure(found.length - 2)} more`, `${said.ar}، و${figure(found.length - 2)} كمان`) : said;
  };
  if (claim.ready) return t("Nothing, it is ready", "ولا حاجة، جاهز");
  const [failed, unknown] = [of("fail"), of("unknown")];
  return failed.en ? failed : unknown.en ? t(`Not checked: ${unknown.en}`, `متراجعش: ${unknown.ar}`) : t("Your call", "محتاج قرارك");
};

/** "9M3P+HV9, Nasir, Kafr Saad, Damietta Governorate 7955036, Egypt" as a person says it: "Kafr Saad, Damietta Governorate". */
function placeText(address: string | null): string | null {
  const parts = String(address ?? "").split(",").map((part) => part.replace(/\b\d{5,}\b/g, "").trim()).filter((part) => part && !part.includes("+") && !/^(egypt|مصر)$/i.test(part));
  return parts.slice(-2).join(", ") || null;
}

export function claimsAnswer(input: { claims: WaitingClaim[]; href: string; notRead: boolean; overWeek: number; today: string; value: number }): FinoAnswer {
  const { claims } = input;
  const ready = claims.filter((claim) => claim.ready).length;
  const people = new Set(claims.map((claim) => claim.who.name.en)).size;
  const oldest = claims[0];
  return buildAnswer({
    actions: [openPage("Expense Approvals", input.href)],
    after: claims.length ? after("The oldest is first, {n}.", "الأقدم مكتوب الأول يا {n}.", "care") : after("The desk is clear, {n}.", "المكتب نضيف يا {n}.", "proud"),
    cols: claims.length ? [EMPLOYEE, t("Trip", "المأمورية"), EGP, t("What stops it", "إيه اللي موقفها")] : [],
    head: claims.length
      ? t(`${countEn(claims.length, "expense claim waits", "expense claims wait")} for your decision, from ${peopleEn(people)}.`, `${countAr(claims.length, "طلب مصاريف واحد مستني", "طلبين مصاريف مستنيين", "طلبات مصاريف مستنية", "طلب مصاريف مستني")} قرارك، من ${peopleAr(people)}.`)
      : t("No expense claim waits for you.", "مفيش طلبات مصاريف مستنياك."),
    line: join(
      claims.length > 0 && t(`${moneyText(Math.round(input.value)).en} in all. ${figure(ready)} ${ready === 1 ? "is" : "are"} ready to approve, and ${figure(input.overWeek)} waited more than a week.`, `قيمتهم ${moneyText(Math.round(input.value)).ar}. ${figure(ready)} جاهزين للموافقة، و${figure(input.overWeek)} مستنيين أكتر من أسبوع.`),
      oldest && t(`The oldest has waited ${countEn(oldest.days, "day")}.`, `الأقدم مستني من ${daysText(oldest.days).ar}.`),
      input.notRead && t("One of the sources behind the checks could not be read, so a check may say it was not made.", "فيه مصدر من مصادر المراجعة مقدرتش أقراه، فممكن مراجعة تكون مكتوبة إنها متعملتش."),
      cutTo(claims.length),
      claims.length > 0 && press("a name for the checks on that trip", "على الاسم، وأنا أقول لك مراجعة المأمورية"),
    ),
    next: ["zreq", "zcen", "zpol"],
    num: [2],
    rows: claims.slice(0, SHOWN).map((claim) => {
      const day = spanText(claim.start, claim.end, input.today);
      return [pressMore(claim.who.name, "zexp", claim.code), day, wholeText(claim.amount), stops(claim)];
    }),
    show: claims.length ? "coin" : undefined,
    source: from("Expense Approvals"),
  });
}

export function claimAnswer(input: { claim: WaitingClaim; href: string; today: string }): FinoAnswer {
  const { claim } = input;
  const day = spanText(claim.start, claim.end, input.today);
  const place = placeText(claim.place);
  const said = { fail: t("Does not pass", "مش مظبوط"), pass: t("Passes", "مظبوط"), unknown: t("Could not be checked", "متقدرش تتراجع") };
  const order = ["fail", "unknown", "pass"];
  return buildAnswer({
    actions: [openPage("Expense Approvals", input.href)],
    cols: [t("Check", "المراجعة"), t("Result", "النتيجة")],
    head: t(`${claim.who.name.en}, ${day.en}: ${moneyText(claim.amount).en}.`, `${claim.who.name.ar}، ${day.ar}: ${moneyText(claim.amount).ar}.`),
    line: join(
      place ? t(`To ${place}.`, `إلى ${place}.`) : null,
      t(claim.ready ? "Every check passes, so it is ready to approve." : "It needs your decision.", claim.ready ? "كل المراجعات مظبوطة، فهو جاهز للموافقة." : "محتاج قرارك."),
      t(`Sent ${agoText(claim.days).en}.`, `اتبعت ${agoText(claim.days).ar}.`),
    ),
    next: ["zexp", "zpol"],
    rows: [...claim.checks].sort((a, b) => order.indexOf(a.answer) - order.indexOf(b.answer)).map((check) => [CHECK[check.key], t(check.answer === "pass" ? said.pass.en : `${said[check.answer].en}. ${check.sentence}`, said[check.answer].ar)]),
    source: from("Expense Approvals"),
  });
}

export type Traveller = { approved: number; code: string; rejected: number; waiting: number; who: FinoWho };
/** This month's trips, by person: how many, never what one person took. */
export function travellersAnswer(input: { href: string; month: string; people: Traveller[]; today: string; value: number }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const all = (row: Traveller) => row.approved + row.rejected + row.waiting;
  const rows = [...input.people].sort((a, b) => all(b) - all(a) || b.waiting - a.waiting || byName(a, b));
  const [trips, waiting] = [rows.reduce((sum, row) => sum + all(row), 0), rows.reduce((sum, row) => sum + row.waiting, 0)];
  const top = rows[0];
  return buildAnswer({
    actions: [openPage("Expense Center", input.href)],
    cols: rows.length ? [EMPLOYEE, TRIPS, WAITS, t("Approved", "اتوافق عليه")] : [],
    head: top
      ? t(`${top.who.name.en} has the most trips in ${month.en}: ${figure(all(top))}.`, `أكتر حد سافر في ${month.ar} هو ${top.who.name.ar}: ${tripsAr(all(top))}.`)
      : t(`No trip is on the page for ${month.en} yet.`, `لسه مفيش مأموريات في ${month.ar}.`),
    line: join(
      top && t(`${countEn(trips, "trip")} by ${peopleEn(rows.length)} so far, ${moneyText(Math.round(input.value)).en} claimed in all. ${figure(waiting)} ${waiting === 1 ? "waits" : "wait"} for a decision.`, `${tripsAr(trips)} لـ ${peopleAr(rows.length)} لحد دلوقتي، بقيمة ${moneyText(Math.round(input.value)).ar}. ${figure(waiting)} مستنيين قرار.`),
      cutTo(rows.length),
      top && press("a name for the trips one by one", "على الاسم، وأنا أقول لك المأموريات واحدة واحدة"),
    ),
    next: ["zexp", "zreq", "zdas"],
    num: [1, 2, 3],
    rows: rows.slice(0, SHOWN).map((row) => [pressMore(row.who.name, "zcen", row.code), figure(all(row)), figure(row.waiting), figure(row.approved)]),
    show: "wr",
    source: from("Expense Center"),
  });
}

export type TripState = "approved" | "rejected" | "waiting";
const TRIP: Record<TripState, FinoText> = { approved: t("Approved", "اتوافق عليها"), rejected: t("Refused", "اترفضت"), waiting: t("Waiting", "مستنية") };
export function tripsOfAnswer(input: { href: string; month: string; today: string; trips: Array<{ amount: number; day: string; place: string | null; state: TripState }>; who: FinoWho }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const trips = [...input.trips].sort((a, b) => b.day.localeCompare(a.day));
  const waiting = trips.filter((trip) => trip.state === "waiting").length;
  return buildAnswer({
    actions: [openPage("Expense Center", input.href)],
    cols: [DAY, t("To", "إلى"), EGP, STANDS],
    head: t(`${input.who.name.en} made ${countEn(trips.length, "trip")} in ${month.en}.`, `${input.who.name.ar}: ${tripsAr(trips.length)} في ${month.ar}.`),
    line: join(t(waiting ? `${figure(waiting)} ${waiting === 1 ? "waits" : "wait"} for a decision.` : "None waits for a decision.", waiting ? `${figure(waiting)} مستنيين قرار.` : "مفيش حاجة مستنية قرار."), cutTo(trips.length)),
    next: ["zcen", "zexp"],
    num: [2],
    rows: trips.slice(0, SHOWN).map((trip) => [dayText(trip.day, input.today), same(trip.place), wholeText(trip.amount), TRIP[trip.state]]),
    source: from("Expense Center"),
  });
}

export type MissingOnRequest = "arrival" | "leaving" | "location" | "visits";
const MISSING: Record<MissingOnRequest, FinoText> = { arrival: t("Arrival photo", "صورة الوصول"), leaving: t("Leaving photo", "صورة المشي"), location: t("Second location", "اللوكيشن التاني"), visits: t("The day's visits in Phoenix CRM", "زيارات اليوم في Phoenix CRM") };
/** The requests not decided yet that are not whole, and what each one still needs. */
export function requestsAnswer(input: { href: string; rows: Array<{ day: string; days: number; missing: MissingOnRequest[]; who: FinoWho }>; today: string; whole: number }): FinoAnswer {
  const rows = [...input.rows].sort((a, b) => b.days - a.days || byName(a, b));
  const of = (kind: MissingOnRequest) => rows.filter((row) => row.missing.includes(kind)).length;
  const all = rows.length + input.whole;
  const photos = rows.filter((row) => row.missing.some((kind) => kind === "arrival" || kind === "leaving")).length;
  const locations = of("location");
  return buildAnswer({
    actions: [openPage("Expense Requests", input.href)],
    cols: rows.length ? [EMPLOYEE, t("Trip day", "يوم المأمورية"), t("Still missing", "لسه ناقص"), t("Sent", "اتبعت")] : [],
    head: rows.length
      ? t(`${countEn(rows.length, "expense request is", "expense requests are")} not complete yet.`, `${countAr(rows.length, "طلب مصاريف واحد ناقص", "طلبين مصاريف ناقصين", "طلبات مصاريف ناقصة", "طلب مصاريف ناقص")} لسه.`)
      : t(all ? "Every open expense request is complete." : "No expense request is open.", all ? "كل طلبات المصاريف المفتوحة كاملة." : "مفيش طلبات مصاريف مفتوحة."),
    line: join(
      rows.length > 0 && t(`${figure(photos)} ${photos === 1 ? "has" : "have"} no photo, and ${figure(of("visits"))} ${of("visits") === 1 ? "waits" : "wait"} for the visits of the day.`, `${figure(photos)} ناقصهم صورة، و${figure(of("visits"))} مستنيين زيارات اليوم.`),
      // A trip that owes no photo waits for his second location instead (a District Manager's No ticket trip).
      locations > 0 && t(`${figure(locations)} ${locations === 1 ? "waits" : "wait"} for the second location.`, `${figure(locations)} مستنيين اللوكيشن التاني.`),
      input.whole > 0 && t(`${figure(input.whole)} more ${input.whole === 1 ? "is" : "are"} complete and ${input.whole === 1 ? "waits" : "wait"} for your decision.`, `و${figure(input.whole)} كاملين ومستنيين قرارك.`),
      cutTo(rows.length),
    ),
    next: ["zexp", "zcen", "zpol"],
    rows: rows.slice(0, SHOWN).map((row) => [person(row.who), dayText(row.day, input.today), listed(row.missing.map((kind) => MISSING[kind])), agoText(row.days)]),
    show: rows.length ? "st" : undefined,
    source: from("Expense Requests"),
  });
}

/** What the trips cost, by the month they are paid with. */
export function tripMonthsAnswer(input: { href: string; months: Array<{ amount: number; month: string; trips: number; waiting: number }>; today: string }): FinoAnswer {
  const rows = [...input.months].sort((a, b) => b.month.localeCompare(a.month));
  const now = rows.find((row) => row.month === input.today.slice(0, 7)) ?? rows[0];
  const before = now && rows.find((row) => row.month < now.month);
  const name = (month: string) => monthText(month, input.today);
  return buildAnswer({
    actions: [openPage("Expenses Dashboard", input.href)],
    cols: rows.length ? [t("Paid with", "بتتصرف مع"), TRIPS, WAITS, EGP] : [],
    head: now
      ? t(`${countEn(now.trips, "trip")} belong to ${name(now.month).en}'s salaries, for ${moneyText(Math.round(now.amount)).en}.`, `${tripsAr(now.trips)} على مرتبات ${name(now.month).ar}، بقيمة ${moneyText(Math.round(now.amount)).ar}.`)
      : t("No trip expense is on the page.", "مفيش مصاريف مأموريات في الصفحة."),
    line: join(
      now && before ? t(`${name(before.month).en} had ${countEn(before.trips, "trip")} for ${moneyText(Math.round(before.amount)).en}.`, `${name(before.month).ar} كان فيه ${tripsAr(before.trips)} بقيمة ${moneyText(Math.round(before.amount)).ar}.`) : null,
      rows.length > 0 && press("a month for who travelled", "على الشهر، وأنا أقول لك مين سافر"),
    ),
    next: ["zcen", "zexp", "zup"],
    num: [1, 2, 3],
    rows: rows.slice(0, 12).map((row) => [pressMore(name(row.month), "zdas", row.month), figure(row.trips), figure(row.waiting), wholeText(row.amount)]),
    show: "coin",
    source: from("Expenses Dashboard"),
  });
}

export function tripMonthAnswer(input: { href: string; month: string; people: Array<{ last: string | null; trips: number; waiting: number; who: FinoWho }>; today: string }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const rows = [...input.people].sort((a, b) => b.trips - a.trips || byName(a, b));
  const trips = rows.reduce((sum, row) => sum + row.trips, 0);
  return buildAnswer({
    actions: [openPage("Expenses Dashboard", input.href)],
    cols: [EMPLOYEE, TRIPS, WAITS, t("Last trip", "آخر مأمورية")],
    head: t(`${peopleEn(rows.length)} made the ${countEn(trips, "trip")} of ${month.en}'s salaries.`, `${tripsAr(trips)} على مرتبات ${month.ar}، لـ ${peopleAr(rows.length)}.`),
    line: join(rows[0] && t(`Most are ${rows[0].who.name.en}'s: ${figure(rows[0].trips)}.`, `الأكتر عند ${rows[0].who.name.ar}: ${figure(rows[0].trips)}.`), cutTo(rows.length)),
    next: ["zdas", "zcen"],
    num: [1, 2],
    rows: rows.slice(0, SHOWN).map((row) => [person(row.who), figure(row.trips), figure(row.waiting), dayText(row.last, input.today)]),
    source: from("Expenses Dashboard"),
  });
}

/** The sheets of old trips somebody uploaded, newest first. */
export function uploadsAnswer(input: { files: Array<{ approved: number; from: string | null; name: string; on: string; to: string | null; trips: number }>; href: string; today: string }): FinoAnswer {
  const rows = [...input.files].sort((a, b) => b.on.localeCompare(a.on));
  const trips = rows.reduce((sum, row) => sum + row.trips, 0);
  const open = rows.reduce((sum, row) => sum + row.trips - row.approved, 0);
  return buildAnswer({
    actions: [openPage("Historical Upload", input.href)],
    cols: rows.length ? [t("Sheet", "الشيت"), t("Trips between", "مأموريات من"), TRIPS, t("Uploaded", "اترفع")] : [],
    head: rows.length
      ? t(`${countEn(rows.length, "sheet")} of old trips ${rows.length === 1 ? "is" : "are"} uploaded, with ${countEn(trips, "trip")}.`, `مرفوع ${countAr(rows.length, "شيت واحد", "شيتين", "شيتات", "شيت")} مأموريات قديمة، فيهم ${tripsAr(trips)}.`)
      : t("No sheet of old trips is uploaded.", "مفيش شيتات مأموريات قديمة مرفوعة."),
    line: join(
      rows[0] && t(`The last one went up on ${dayText(rows[0].on, input.today).en}.`, `آخر واحد اترفع ${dayText(rows[0].on, input.today).ar}.`),
      rows.length > 0 && (open ? t(`${figure(open)} of the trips ${open === 1 ? "is" : "are"} not approved.`, `${tripsAr(open)} منهم متوافقش عليها.`) : t("Every one of the trips is approved.", "كل المأموريات متوافق عليها.")),
      t("Trips since then are sent from the app and are not here.", "المأموريات اللي بعد كده بتتبعت من التطبيق ومش هنا."),
    ),
    next: ["zdas", "zcen", "zpol"],
    num: [2],
    rows: rows.map((row) => [same(row.name), row.from ? spanText(row.from, row.to, input.today) : DASH, figure(row.trips), dayText(row.on, input.today)]),
    source: from("Historical Upload"),
  });
}

const RULE_JOB: Record<string, FinoText> = {
  "District Manager": t("District managers", "مديرين المناطق"),
  "Medical Rep": t("Everyone else", "باقي الموظفين"),
  "National Sales Manager": t("National sales managers", "مديرين المبيعات القوميين"),
};
/** The rates a trip is paid by, and whether petrol moved since they were set. */
export function policyAnswer(input: { href: string; petrol: { matching: number | null; now: number; since: string; whenSet: number | null } | null; rules: Array<{ day: number; job: string; km: number; minimumKm: number; night: number }>; today: string }): FinoAnswer {
  const { petrol, rules } = input;
  const rates = [...new Set(rules.map((rule) => rule.km))];
  const minimum = [...new Set(rules.map((rule) => rule.minimumKm))];
  return buildAnswer({
    actions: [openPage("Outstation Policy", input.href)],
    cols: rules.length ? [t("For", "لمين"), t("EGP a kilometre", "جنيه في الكيلو"), t("Back the same day", "رجوع نفس اليوم"), t("A night away", "ليلة بره")] : [],
    head: rates.length === 1
      ? t(`A trip is paid EGP ${figure(rates[0])} a kilometre, for everybody.`, `المأمورية بتتحسب ${figure(rates[0])} جنيه في الكيلو للكل.`)
      : rules.length
        ? t("The rate of a kilometre is not the same for everybody.", "سعر الكيلو مش واحد للكل.")
        : t("No rule is active on the page.", "مفيش قواعد شغالة في الصفحة."),
    line: join(
      minimum.length === 1 && t(`A trip counts from ${figure(minimum[0])} km.`, `المأمورية بتتحسب من ${figure(minimum[0])} كيلو.`),
      petrol
        ? t(`Petrol 92 is EGP ${figure(petrol.now)} since ${dayText(petrol.since, input.today).en}${petrol.whenSet ? `; it was ${figure(petrol.whenSet)} when the rate was set` : ""}${petrol.matching ? `, and the matching rate would be ${figure(petrol.matching)}` : ""}.`, `بنزين 92 بـ ${figure(petrol.now)} جنيه من ${dayText(petrol.since, input.today).ar}${petrol.whenSet ? `، وكان ${figure(petrol.whenSet)} لما السعر اتحط` : ""}${petrol.matching ? `، والسعر المناسب ليه ${figure(petrol.matching)}` : ""}.`)
        : t("Phoenix holds no petrol price yet.", "لسه مفيش سعر بنزين عند Phoenix."),
    ),
    next: ["zexp", "zcen", "zdas"],
    num: [1, 2, 3],
    rows: rules.map((rule) => [RULE_JOB[rule.job] ?? same(rule.job), figure(rule.km), figure(rule.day), figure(rule.night)]),
    show: "wr",
    source: from("Outstation Policy"),
  });
}

// ── recognition ─────────────────────────────────────────────────────────────────────────────────

const POINTS = t("Points", "النقط");
export type BirdTeam = { code: string; first: { name: FinoText; points: number } | null; last: FinoText | null; manager: FinoText };
/** Every district's race: who is in front now, and who won the last one. */
export function birdsAnswer(input: { from: string; href: string; lastFrom: string; lastTo: string; teams: BirdTeam[]; to: string; today: string }): FinoAnswer {
  const span = spanText(input.from, input.to, input.today);
  const last = spanText(input.lastFrom, input.lastTo, input.today);
  const rows = [...input.teams].sort((a, b) => (b.first?.points ?? -1) - (a.first?.points ?? -1) || a.manager.en.localeCompare(b.manager.en));
  const top = rows[0]?.first;
  const winners = rows.filter((row) => row.last).length;
  return buildAnswer({
    actions: [openPage("Early Birds", input.href)],
    after: top ? after("Here are the first ones, {n}!", "دول الأوائل يا {n}!", "cheer") : after("It is still early, {n}.", "لسه بدري يا {n}.", "smile"),
    cols: rows.length ? [MANAGER, t("In front now", "في المقدمة دلوقتي"), POINTS, t("Won the last one", "كسب المرة اللي فاتت")] : [],
    head: top
      ? t(`${top.name.en} is in front in Early Birds, with ${countEn(top.points, "point")}.`, `${top.name.ar} في المقدمة في Early Birds بـ ${figure(top.points)} نقطة.`)
      : t("Nobody can be ranked in Early Birds yet.", "لسه مفيش حد يترتب في Early Birds."),
    line: join(
      t(`${span.en}. Each district has its own race, and nobody has won it yet.`, `${span.ar}. كل منطقة ليها سباقها، ولسه محدش كسبه.`),
      t(`The last one was ${last.en}, and ${countEn(winners, "district has", "districts have")} a winner in it.`, `اللي قبله كان ${last.ar}، و${figure(winners)} منطقة ليها فايز.`),
      rows.length > 0 && press("a manager for the whole district", "على المدير، وأنا أقول لك ترتيب المنطقة كلها"),
    ),
    next: ["zrank", "zspot", "zmile"],
    num: [2],
    rows: rows.map((row) => [pressMore(row.manager, "zbird", row.code), row.first?.name ?? t("Nobody yet", "لسه مفيش"), row.first ? figure(row.first.points) : DASH, row.last ?? t("Nobody", "محدش")]),
    show: "med",
    source: from("Early Birds"),
  });
}

/** The first ten reps by achievement in the newest month the page offers. Percentages only. */
export function spotlightAnswer(input: { href: string; month: string | null; of: number; rows: Array<{ achievement: number; area: string; line: string | null; who: FinoWho }>; today: string }): FinoAnswer {
  const month = input.month ? monthText(input.month, input.today) : null;
  const top = input.rows[0];
  const percent = (value: number) => `${figure(Math.round(value * 10) / 10)}%`;
  return buildAnswer({
    actions: [openPage("Spotlight", input.href)],
    after: top ? after("They deserve a sheet, {n}!", "يستاهلوا شيت يا {n}!", "cheer") : undefined,
    cols: input.rows.length ? [EMPLOYEE, LINE, AREA, t("Of the target", "من التارجت")] : [],
    head: top && month
      ? t(`${top.who.name.en} is first in ${month.en}, with ${percent(top.achievement)} of the target.`, `الأول في ${month.ar} هو ${top.who.name.ar}، بـ ${percent(top.achievement)} من التارجت.`)
      : t("No month is ready for a Spotlight sheet yet.", "لسه مفيش شهر جاهز لشيت Spotlight."),
    line: join(
      top && t(`The first ${figure(input.rows.length)} of ${countEn(input.of, "rep")} of the three lines, from the published Monthly Closing.`, `أول ${figure(input.rows.length)} من ${countAr(input.of, "مندوب واحد", "مندوبين", "مندوبين", "مندوب")} في التلات لاينات، من الـ Monthly Closing المنشور.`),
      top && t("The page prints the sheet, and you choose the lines and the months there.", "الصفحة بتطبع الشيت، {وتختار|وتختاري} منها اللاينات والشهور."),
    ),
    next: ["zbird", "zrank", "zmile"],
    num: [3],
    rows: input.rows.map((row) => [person(row.who), same(row.line), same(row.area), percent(row.achievement)]),
    show: "med",
    source: from("Spotlight"),
  });
}

/** Who is first somewhere now. The page keeps no list of printed cheques, and that is said. */
export function chequesAnswer(input: { href: string; payees: number; rows: Array<{ what: "birds" | "sales"; when: FinoText; who: FinoWho; line: string | null }>; today: string }): FinoAnswer {
  const { rows } = input;
  return buildAnswer({
    actions: [openPage("Award cheques", input.href)],
    cols: rows.length ? [EMPLOYEE, LINE, t("First in", "الأول في"), t("When", "إمتى")] : [],
    head: rows.length
      ? t(`${peopleEn(new Set(rows.map((row) => row.who.name.en)).size)} came first lately, so an award cheque could be theirs.`, `${peopleAr(new Set(rows.map((row) => row.who.name.en)).size)} ${agreeAr(new Set(rows.map((row) => row.who.name.en)).size, "طلع", "طلعوا")} الأوائل قريب، وممكن يتعمل لهم شيك جايزة.`)
      : t("I found nobody who came first lately.", "ملقيتش حد طلع الأول قريب."),
    line: join(
      t("The page keeps no list of printed cheques, so I cannot tell you which were printed.", "الصفحة مش بتحتفظ بالشيكات اللي اتطبعت، فمقدرش أقول لك أنهي اتطبع."),
      t(`You can make one there for any of the ${peopleEn(input.payees)} working here.`, `{تقدر|تقدري} {تعمل|تعملي} من هناك شيك لأي حد من ${peopleAr(input.payees)} شغالين هنا.`),
      t("Who gets an award is your decision.", "مين ياخد جايزة ده قرارك."),
    ),
    next: ["zspot", "zbird", "zrank"],
    rows: rows.map((row) => [person(row.who), same(row.line), row.what === "birds" ? t("Early Birds, first of the line", "Early Birds، الأول في اللاين") : t("Sales, first of the line", "المبيعات، الأول في اللاين"), row.when]),
    show: "med",
    source: from("Award cheques"),
  });
}

/** "1m", "2y" and "b4" as the page prints them, and in Arabic. */
function occasionText(spec: string, label: string): FinoText {
  const found = /^(b)?(\d+)([dmy])?$/.exec(spec);
  if (!found) return same(label);
  const count = Number(found[2]);
  if (found[1]) return t(`${label} here`, count === 1 ? "أول عيد ميلاد معانا" : `عيد ميلاده رقم ${figure(count)} معانا`);
  if (found[3] === "y") return t(label, count === 1 ? "أول سنة" : countAr(count, "سنة", "سنتين", "سنين", "سنة"));
  if (found[3] === "m") return t(label, count === 1 ? "أول شهر" : countAr(count, "شهر", "شهرين", "شهور", "شهر"));
  return t(label, "أول يوم");
}
/** Whose anniversary or birthday comes in the next days, and whose card is not printed. */
export function milestonesAnswer(input: { days: number; href: string; rows: Array<{ label: string; on: string; printed: boolean; spec: string; who: FinoWho }>; today: string }): FinoAnswer {
  const rows = [...input.rows].sort((a, b) => a.on.localeCompare(b.on) || byName(a, b));
  const left = rows.filter((row) => !row.printed).length;
  const [first] = rows;
  const near = rows.filter((row) => daysBetween(input.today, row.on) <= 0);
  return buildAnswer({
    actions: [openPage("Milestones", input.href)],
    after: rows.length ? after("The nearest is first, {n}.", "الأقرب مكتوب الأول يا {n}.", "cheer") : undefined,
    cols: rows.length ? [EMPLOYEE, t("Occasion", "المناسبة"), DAY, t("Card", "الكارت")] : [],
    head: rows.length
      ? t(`${countEn(rows.length, "occasion")} in the next ${figure(input.days)} days, and ${countEn(left, "card is", "cards are")} not printed.`, `${countAr(rows.length, "مناسبة واحدة", "مناسبتين", "مناسبات", "مناسبة")} في الـ ${figure(input.days)} يوم الجايين، و${left ? `${countAr(left, "كارت واحد", "كارتين", "كروت", "كارت")} لسه متطبعش` : "كل الكروت اتطبعت"}.`)
      : t(`Nobody has an occasion in the next ${figure(input.days)} days.`, `مفيش مناسبات في الـ ${figure(input.days)} يوم الجايين.`),
    line: join(
      near.length
        ? t(`Today: ${listed(near.map((row) => row.who.name)).en}.`, `النهارده: ${listed(near.map((row) => row.who.name)).ar}.`)
        : first ? t(`The nearest is ${first.who.name.en}, ${dayText(first.on, input.today).en}.`, `الأقرب ${first.who.name.ar}، ${dayText(first.on, input.today).ar}.`) : null,
      cutTo(rows.length),
    ),
    next: ["zspot", "join", "zbird"],
    rows: rows.slice(0, SHOWN).map((row) => [person(row.who), occasionText(row.spec, row.label), dayText(row.on, input.today), row.printed ? t("Printed", "اتطبع") : t("Not printed", "لسه متطبعش")]),
    show: "med",
    source: from("Milestones"),
  });
}

// ── coaching ────────────────────────────────────────────────────────────────────────────────────

export type Zone = "critical_red" | "excellence_zone" | "green_zone" | "red_zone" | "yellow_zone";
const ZONE: Record<Zone, FinoText> = { critical_red: t("red", "أحمر"), excellence_zone: t("excellent", "ممتاز"), green_zone: t("green", "أخضر"), red_zone: t("red", "أحمر"), yellow_zone: t("yellow", "أصفر") };
export type CoachReport = { coach: FinoText; code: string; day: string; read: boolean; score: number; who: FinoWho; zone: Zone | null };
const scoreText = (score: number, zone: Zone | null): FinoText => {
  const of = `${figure(Math.round(score))}%`;
  return zone ? t(`${of}, ${ZONE[zone].en}`, `${of}، ${ZONE[zone].ar}`) : same(of);
};
const SCORE = t("Score", "الدرجة");
const COACH = t("Coach", "الكوتش");
const reportsAr = (count: number) => countAr(count, "تقرير واحد", "تقريرين", "تقارير", "تقرير");

/** The coaching reports of the reps who work here now, newest first. */
export function evaluationsAnswer(input: { href: string; left: number; reports: CoachReport[]; today: string }): FinoAnswer {
  const reports = [...input.reports].sort((a, b) => b.day.localeCompare(a.day) || byName(a, b));
  const unread = reports.filter((report) => !report.read).length;
  const [last] = reports;
  const reps = new Set(reports.map((report) => report.code)).size;
  return buildAnswer({
    actions: [openPage("Coaching Evaluations", input.href)],
    cols: reports.length ? [t("Rep", "المندوب"), COACH, DAY, SCORE] : [],
    head: last
      ? t(`The last evaluation here is ${last.who.name.en}'s, on ${dayText(last.day, input.today).en}.`, `آخر تقييم هنا لـ ${last.who.name.ar}، ${dayText(last.day, input.today).ar}.`)
      : t("No evaluation of a rep who works here now is on the page.", "مفيش تقييمات لمندوبين شغالين دلوقتي في الصفحة."),
    line: join(
      last && t(`${countEn(reports.length, "evaluation")} of ${countEn(reps, "rep")} who work here now. ${figure(unread)} ${unread === 1 ? "was" : "were"} never read by the rep.`, `${reportsAr(reports.length)} لـ ${countAr(reps, "مندوب واحد", "مندوبين", "مندوبين", "مندوب")} ${agreeAr(reps, "شغال", "شغالين")} دلوقتي. ${figure(unread)} المندوب مقراهمش.`),
      input.left > 0 && t(`${figure(input.left)} more are of reps who left.`, `و${figure(input.left)} لمندوبين مشيوا.`),
      t("This form takes no new report; the new ones are in Rep Development.", "الفورم ده مبقاش بياخد تقارير جديدة، والجديد في Rep Development."),
      cutTo(reports.length),
      reports.length > 0 && press("a rep for all of theirs", "على المندوب، وأنا أقول لك كل تقاريره"),
    ),
    next: ["zcoan", "zcoar", "nocoach"],
    num: [3],
    rows: reports.slice(0, SHOWN).map((report) => [pressMore(report.who.name, "zcoa", report.code), report.coach, dayText(report.day, input.today), scoreText(report.score, report.zone)]),
    source: from("Coaching Evaluations"),
  });
}

export function evaluationsOfAnswer(input: { href: string; reports: CoachReport[]; today: string; who: FinoWho }): FinoAnswer {
  const reports = [...input.reports].sort((a, b) => b.day.localeCompare(a.day));
  const [last, first] = [reports[0], reports[reports.length - 1]];
  return buildAnswer({
    actions: [openPage("Coaching Evaluations", input.href)],
    cols: [DAY, COACH, SCORE, t("Read by the rep", "المندوب قراه")],
    head: t(`${input.who.name.en}: ${countEn(reports.length, "evaluation")}, the last one ${figure(Math.round(last.score))}%.`, `${input.who.name.ar}: ${reportsAr(reports.length)}، وآخر درجة ${figure(Math.round(last.score))}%.`),
    line: reports.length > 1 ? t(`The first one was ${figure(Math.round(first.score))}%, on ${dayText(first.day, input.today).en}.`, `أول درجة كانت ${figure(Math.round(first.score))}%، ${dayText(first.day, input.today).ar}.`) : t("There is only this one.", "مفيش غيره."),
    next: ["zcoa", "zcoan"],
    num: [2],
    rows: reports.map((report) => [dayText(report.day, input.today), report.coach, scoreText(report.score, report.zone), report.read ? t("Yes", "أيوه") : t("No", "لأ")]),
    source: from("Coaching Evaluations"),
  });
}

const SKILL_AR: Record<string, string> = {
  "Appearance": "المظهر",
  "Asking Questions / Probing": "طرح الأسئلة",
  "Assertiveness in Asking for Business": "الجرأة في طلب الشغل",
  "Attitude": "السلوك",
  "Body Language & Tone of Voice": "لغة الجسم ونبرة الصوت",
  "Closing & Asking for Business": "إنهاء الزيارة وطلب الشغل",
  "Competitor Knowledge": "معرفة المنافسين",
  "Customer Adaptation & Relationship": "التعامل مع العميل والعلاقة معاه",
  "Discipline": "الالتزام",
  "Dress Code": "اللبس",
  "Execution & Follow-Up": "التنفيذ والمتابعة",
  "Handling Customer Objection": "الرد على اعتراضات العميل",
  "Medical & Patient/Physician Knowledge": "المعرفة الطبية",
  "Opening, Patient Profile & Attractive Approach": "بداية الزيارة ووصف المريض",
  "Pre-Call Planning": "التحضير قبل الزيارة",
  "Presentation Skills": "مهارات العرض",
  "Product Knowledge": "معرفة المنتج",
  "Professional Pharmacy Feedback": "المعلومات من الصيدلية",
  "Time & Territory Planning": "تنظيم الوقت والمنطقة",
  "Using Promotional Material": "استخدام المواد الدعائية",
};
const skillText = (label: string): FinoText => t(label, SKILL_AR[label] ?? label);

/** The reps' last scores of the year, the lowest first, and the skill the whole field is weakest in. */
export function coachingYearAnswer(input: { average: number; href: string; reps: Array<{ before: number | null; code: string; day: string; score: number; who: FinoWho; zone: Zone | null }>; today: string; weakest: Array<{ label: string; percent: number }>; year: string }): FinoAnswer {
  const reps = [...input.reps].sort((a, b) => a.score - b.score || byName(a, b));
  const [low, high] = [reps[0], reps[reps.length - 1]];
  const [weak, next] = input.weakest;
  const moved = (rep: (typeof reps)[number]): FinoText => {
    if (rep.before === null) return t("First one", "أول تقييم");
    const change = Math.round(rep.score) - Math.round(rep.before);
    return change === 0 ? t("The same", "زي ما هو") : t(`${change > 0 ? "Up" : "Down"} ${figure(Math.abs(change))}`, `${change > 0 ? "زاد" : "نزل"} ${figure(Math.abs(change))}`);
  };
  return buildAnswer({
    actions: [openPage("Coaching Analytics", input.href)],
    cols: reps.length ? [t("Rep", "المندوب"), t("Last score", "آخر درجة"), t("Against the one before", "عن اللي قبلها"), DAY] : [],
    head: low
      ? t(`${low.who.name.en} has the lowest coaching score of ${input.year}: ${figure(Math.round(low.score))}%.`, `أقل درجة كوتشينج في ${input.year} عند ${low.who.name.ar}: ${figure(Math.round(low.score))}%.`)
      : t(`No rep who works here now was coached in ${input.year}.`, `مفيش مندوب شغال دلوقتي اتعمل له كوتشينج في ${input.year}.`),
    line: join(
      weak ? t(`The field is weakest in ${weak.label} (${figure(weak.percent)}%)${next ? `, then ${next.label} (${figure(next.percent)}%)` : ""}.`, `أضعف مهارة عند الكل: ${skillText(weak.label).ar} (${figure(weak.percent)}%)${next ? `، وبعدها ${skillText(next.label).ar} (${figure(next.percent)}%)` : ""}.`) : null,
      low && high && low !== high && t(`The highest is ${high.who.name.en}, ${figure(Math.round(high.score))}%. The average is ${figure(Math.round(input.average))}%.`, `أعلى درجة عند ${high.who.name.ar}: ${figure(Math.round(high.score))}%. والمتوسط ${figure(Math.round(input.average))}%.`),
      cutTo(reps.length),
      reps.length > 0 && press("a rep for the skills one by one", "على المندوب، وأنا أقول لك المهارات واحدة واحدة"),
    ),
    next: ["zcoa", "needs", "nocoach"],
    num: [1],
    rows: reps.slice(0, SHOWN).map((rep) => [pressMore(rep.who.name, "zcoan", rep.code), scoreText(rep.score, rep.zone), moved(rep), dayText(rep.day, input.today)]),
    show: "tgt",
    source: from("Coaching Analytics"),
  });
}

export function skillsOfAnswer(input: { day: string; href: string; score: number; skills: Array<{ label: string; percent: number }>; today: string; who: FinoWho }): FinoAnswer {
  const skills = [...input.skills].sort((a, b) => a.percent - b.percent);
  const day = dayText(input.day, input.today);
  return buildAnswer({
    actions: [openPage("Coaching Analytics", input.href)],
    cols: skills.length ? [t("Skill", "المهارة"), SCORE] : [],
    head: t(`${input.who.name.en}'s last coaching, ${day.en}: ${figure(Math.round(input.score))}%.`, `آخر كوتشينج لـ ${input.who.name.ar}، ${day.ar}: ${figure(Math.round(input.score))}%.`),
    line: skills[0] ? t(`Weakest in ${skills[0].label}.`, `أضعف حاجة: ${skillText(skills[0].label).ar}.`) : t("The skills are not on the page.", "المهارات مش موجودة في الصفحة."),
    next: ["zcoan", "zcoa"],
    num: [1],
    rows: skills.map((skill) => [skillText(skill.label), `${figure(skill.percent)}%`]),
    show: "tgt",
    source: from("Coaching Analytics"),
  });
}

/** The kept evaluations of reps who left. */
export function archivedAnswer(input: { href: string; rows: Array<{ area: string | null; day: string | null; score: number | null; who: FinoWho }>; today: string }): FinoAnswer {
  const rows = [...input.rows].sort((a, b) => (b.day ?? "").localeCompare(a.day ?? "") || byName(a, b));
  const people = new Set(rows.map((row) => row.who.name.en)).size;
  return buildAnswer({
    actions: [openPage("Resigned Evaluations", input.href)],
    cols: rows.length ? [t("Rep", "المندوب"), AREA, DAY, SCORE] : [],
    head: rows.length
      ? t(`${countEn(rows.length, "evaluation")} of ${countEn(people, "rep")} who left ${rows.length === 1 ? "is" : "are"} kept.`, `محفوظ ${reportsAr(rows.length)} لـ ${countAr(people, "مندوب واحد مشي", "مندوبين مشيوا", "مندوبين مشيوا", "مندوب مشيوا")}.`)
      : t("No evaluation of a rep who left is kept.", "مفيش تقييمات محفوظة لمندوبين مشيوا."),
    line: join(rows.length > 0 && t("The names are as the coach's old sheets wrote them. The notes are on the page.", "الأسماء زي ما كانت مكتوبة في شيتات الكوتش. والملاحظات في الصفحة."), cutTo(rows.length)),
    next: ["zcoa", "zcoan", "left1"],
    num: [3],
    rows: rows.slice(0, SHOWN).map((row) => [person(row.who), same(row.area), dayText(row.day, input.today), row.score === null ? DASH : `${figure(Math.round(row.score))}%`]),
    source: from("Resigned Evaluations"),
  });
}

// ── safety reports ──────────────────────────────────────────────────────────────────────────────

const REPORT: Record<string, FinoText> = { closed: t("Closed", "اتقفل"), under_assessment: t("Being assessed", "بيتراجع") };
/** The side-effect reports and when each must be finished. Nothing about the patient, the medicine or the reaction. */
export function safetyAnswer(input: { href: string; rows: Array<{ due: string | null; sent: string; serious: boolean; state: string; who: FinoText }>; today: string; total: number }): FinoAnswer {
  const open = input.rows.filter((row) => row.state !== "closed");
  const late = open.filter((row) => row.due !== null && row.due < input.today).length;
  const serious = open.filter((row) => row.serious).length;
  const rows = [...open.sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999")), ...input.rows.filter((row) => row.state === "closed")];
  return buildAnswer({
    actions: [openPage("Reports Dashboard", input.href)],
    cols: rows.length ? [t("Sent by", "بعته"), t("Sent", "اتبعت"), STANDS, t("Must be finished by", "لازم يخلص قبل")] : [],
    head: open.length
      ? t(`${countEn(open.length, "side-effect report is", "side-effect reports are")} open.`, `${countAr(open.length, "بلاغ واحد", "بلاغين", "بلاغات", "بلاغ")} أعراض جانبية لسه مفتوح.`)
      : t(input.total ? "No side-effect report is open." : "No side-effect report has been sent yet.", input.total ? "مفيش بلاغات أعراض جانبية مفتوحة." : "لسه مفيش بلاغات أعراض جانبية اتبعتت."),
    line: join(
      open.length > 0 && t(`${figure(serious)} ${serious === 1 ? "is" : "are"} serious, and ${figure(late)} ${late === 1 ? "is" : "are"} late.`, `${figure(serious)} منهم خطير، و${figure(late)} متأخر.`),
      input.total > 0 && t(`${countEn(input.total, "report")} in all. What is inside them is on the page only.`, `${countAr(input.total, "بلاغ واحد", "بلاغين", "بلاغات", "بلاغ")} في المجموع. تفاصيلهم في الصفحة بس.`),
      input.total === 0 && t("When somebody sends one, it is listed here with the day it must be finished by.", "لما حد يبعت بلاغ، هيبقى هنا ومعاه آخر يوم لازم يخلص فيه."),
      input.total > input.rows.length && t(`The newest ${figure(input.rows.length)} are here.`, `أحدث ${figure(input.rows.length)} هنا.`),
    ),
    next: ["zmyr", "zmile"],
    rows: rows.map((row) => {
      const state = REPORT[row.state] ?? t("Received, not started", "وصل، ولسه متبدأش فيه");
      return [row.who, dayText(row.sent, input.today), row.serious ? t(`${state.en} (serious)`, `${state.ar} (خطير)`) : state, row.state === "closed" ? DASH : dayText(row.due, input.today)];
    }),
    show: open.length ? "st" : undefined,
    source: from("Reports Dashboard"),
  });
}
