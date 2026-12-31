/**
 * What the person's notification bell holds, as Fino says it (owner, 28 Dec 2026: "connect fino to every rep
 * notification bell to exactly be following up with what he should know"). Pure, shared by the server, which answers,
 * and the browser, which tells the person when a notice arrives.
 *
 * The list is the bell's own (src/lib/notifications/in-app.ts): nothing here widens it. The bell writes its titles in
 * English; these are the same facts in both languages, and a type that is not here keeps its own title.
 */
import { cairoDateTimeSortable } from "@/lib/format/cairo-datetime";
import type { InAppNotificationView } from "@/lib/notifications/in-app";

import type { FinoText } from "./types.ts";
import { countAr, countEn, dayText, spanText } from "./words.ts";

export type BellNotice = Pick<InAppNotificationView, "details" | "noticeType" | "href" | "id" | "isRead" | "module" | "needsAction" | "sentAt" | "title">;

/** One thing to know. `ids`: every bell notice it stands for, so opening it marks them all. */
export type FinoNotice = { day: string; href: string | null; ids: string[]; needs: boolean; text: FinoText };

const t = (en: string, ar: string): FinoText => ({ ar, en });
const clean = (text: string) => text.replace(/\s+/g, " ").trim();
/** What stands after a mark in the title: «Validate again: X» is X. */
const after = (title: string, mark: string) => (title.includes(mark) ? clean(title.slice(title.indexOf(mark) + mark.length)) : "");

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
/** «Saturday, 26 December 2026», «15 Dec 2026» and «2026-12-15» are one day. */
function dayIn(title: string): string | null {
  const iso = /\d{4}-\d{2}-\d{2}/.exec(title);
  if (iso) return iso[0];
  const found = /\b(\d{1,2}) ([A-Z][a-z]{2})[a-z]* (\d{4})/.exec(title);
  const month = found ? MONTHS.indexOf(found[2].toLowerCase()) : -1;
  return found && month >= 0 ? `${found[3]}-${String(month + 1).padStart(2, "0")}-${found[1].padStart(2, "0")}` : null;
}

type Say = (title: string, today: string, notice: BellNotice) => FinoText;
const always = (en: string, ar: string): Say => () => t(en, ar);

/** «add to list for X», «drop for X», «grade for X»: what the rep had asked for. */
const request = (yes: boolean): Say => (title) => {
  const [, asked, name] = /: (add to list|drop|grade) for (.+)$/.exec(title) ?? [];
  const said = yes ? "اتوافق على" : "اترفض";
  const what = asked === "add to list" ? `إضافة ${name} للّستة` : asked === "drop" ? `شيل ${name} من اللستة` : asked === "grade" ? `تغيير كلاس ${name}` : `طلبك: ${after(title, ": ") || title}`;
  return t(title, `${said} ${what}`);
};
const about = (mark: string, ar: (name: string) => string): Say => (title) => {
  const name = after(title, mark);
  return t(title, name ? ar(name) : title);
};
const beforeMark = (mark: string, ar: (name: string) => string): Say => (title) => (title.includes(mark) ? t(title, ar(clean(title.split(mark)[0]))) : t(title, title));

/** «week starting Saturday, 26 December 2026», or «Monday, 14 December 2026 only». */
const week = (en: string, ar: string): Say => (title, today) => {
  const day = dayIn(title);
  if (!day) return t(title, `خطتك ${ar}`);
  const said = dayText(day, today);
  return / only$/.test(title) ? t(`Your plan for ${said.en} ${en}`, `خطة يوم ${said.ar} ${ar}`) : t(`Your plan for the week of ${said.en} ${en}`, `خطة أسبوع ${said.ar} ${ar}`);
};

const leave = (en: string, ar: string): Say => (_, today, notice) => {
  const [start, end] = String(notice.details.find((detail) => detail.label === "Period")?.value ?? "").match(/\d{4}-\d{2}-\d{2}/g) ?? [];
  const days = start ? spanText(start, end, today) : null;
  return t(`Your leave${days ? `, ${days.en},` : ""} ${en}`, `إجازتك${days ? ` ${days.ar}` : ""} ${ar}`);
};

const decided = (en: string, ar: string): Say => (title, today) => {
  const day = dayIn(title);
  const yes = /accepted|approved/i.test(title);
  const known = yes || /rejected|refused/i.test(title);
  const said = day ? dayText(day, today) : null;
  return t(`${en}${said ? ` for ${said.en}` : ""} was ${known ? (yes ? "accepted" : "rejected") : "decided"}`, `${ar}${said ? ` عن ${said.ar}` : ""} ${known ? (yes ? "اتقبل" : "اترفض") : "اترد عليه"}`);
};

/** By module and type, for the notices a rep's bell really carries (read on production, 28 Dec 2026). */
const SAID: Readonly<Record<string, Say>> = {
  "deductions:deduction_pushed": always("HR released a deduction to you", "الـ HR نزّل عليك خصم"),
  "deductions:deductions_comment": always("There is a new comment on your deduction", "فيه تعليق جديد على خصم عندك"),
  "deductions:dispute_center_decided": decided("Your deduction dispute", "اعتراضك على الخصم"),
  "module_launch:module_live": beforeMark(" is now live", (name) => `صفحة ${name} بقت متاحة`),
  "outstation:request_rejected": always("Your expense request was rejected", "طلب المصاريف بتاعك اترفض"),
  "outstation:request_submitted": always("Your expense request was sent for review", "طلب المصاريف بتاعك اتبعت للمراجعة"),
  "payroll:payslip_available": always("Your payslip is out", "قسيمة المرتب بتاعتك نزلت"),
  "phoenix_crm:crm_lock_how_to": always("Phoenix CRM opens with your fingerprint or face", "Phoenix CRM بقى بيفتح ببصمتك أو وشك"),
  "phoenix_crm:double_visit_accepted": about(": ", (name) => `الدبل فيزيت لـ ${name} اتقبل`),
  "phoenix_crm:double_visit_declined": about(": ", (name) => `الدبل فيزيت لـ ${name} اترفض`),
  "phoenix_crm:focus_list_added": beforeMark(" is on your Focus list", (name) => `${name} بقى على الـ Focus list بتاعتك`),
  "phoenix_crm:focus_list_kept": beforeMark(" stays on your Focus list", (name) => `${name} لسه على الـ Focus list بتاعتك`),
  "phoenix_crm:focus_list_returned": beforeMark(" is back on your normal list", (name) => `${name} رجع للّستة العادية`),
  "phoenix_crm:plan_approved": week("is approved", "اتوافق عليها"),
  "phoenix_crm:plan_edit_expired": always("Your request to edit your plan expired", "طلب تعديل خطتك وقته انتهى"),
  "phoenix_crm:plan_edit_moved_on": always("Your manager approved your request to edit your plan, and it moved on", "مديرك وافق على طلب تعديل خطتك، والطلب كمّل"),
  "phoenix_crm:plan_edit_refused": always("Your request to edit your plan was refused", "طلب تعديل خطتك اترفض"),
  "phoenix_crm:plan_edit_reopened": week("is open to edit", "اتفتحت للتعديل"),
  "phoenix_crm:plan_reminder": (title) => t(title, /^Was due/.test(title) ? "خطة الأسبوع الجاي فات ميعادها ولسه متبعتتش" : "خطة الأسبوع الجاي لازم تتبعت النهارده قبل 11:55 مساءً"),
  "phoenix_crm:plan_returned": week("was returned to you", "رجعت لك"),
  "phoenix_crm:request_approved": request(true),
  "phoenix_crm:request_refused": request(false),
  "phoenix_crm:request_returned": about(" for ", (name) => `مطلوب تعليق منك على طلب ${name}`),
  "phoenix_crm:unplanned_visit_approved": about(" visit to ", (name) => `اتوافق على زيارة ${name} برة الخطة`),
  "phoenix_crm:unplanned_visit_moved_on": about(" visit to ", (name) => `زيارة ${name} برة الخطة راحت للـ SFE`),
  "phoenix_crm:unplanned_visit_refused": about(" visit to ", (name) => `اترفضت زيارة ${name} برة الخطة`),
  "phoenix_crm:validation_not_confirmed": about(": ", (name) => `محتاج Validate تاني: ${name}`),
  "phoenix_crm:visit_ask_accepted": about(": ", (name) => `زيارة ${name} اتقبلت`),
  "phoenix_crm:visit_ask_declined": about(": ", (name) => `زيارة ${name} اترفضت`),
  "private_calendar:private_calendar_dispute_decided": decided("Your explanation", "التوضيح بتاعك"),
  "private_calendar:private_calendar_dispute_message": always("There is a new comment on your calendar request", "فيه تعليق جديد على طلبك في التقويم"),
  "private_calendar:private_calendar_gap_notice": (title) => {
    const days = Number(/^\d+/.exec(title)?.[0] ?? 0);
    return days ? t(`${countEn(days, "day")} with nothing recorded on your calendar`, `${countAr(days, "يوم واحد", "يومين", "أيام", "يوم")} من غير أي تسجيل في تقويمك`) : t(title, "فيه أيام من غير أي تسجيل في تقويمك");
  },
  "rep_development:coaching_actions_sent": always("What to work on at your next coaching visit", "المطلوب منك في زيارة الكوتشينج الجاية"),
  "rep_development:coaching_shared": always("A Field Coaching Report was shared with you", "وصلك Field Coaching Report"),
  "sales:closing_published": (title) => {
    const [, line, month] = /^(.+) — (\w+ \d{4}) Monthly Closing/.exec(title) ?? [];
    const found = month ? dayIn(`1 ${month}`) : null;
    return found ? t(`The ${month} closing of ${line} is published`, `إقفال ${dayText(found, `${found.slice(0, 4)}-01-01`).ar.replace(/^\S+ 1 /, "")} اتنشر (${line})`) : t(title, "الإقفال الشهري اتنشر");
  },
  "system:badges_on_my_profile": always("You have badges from Sato Pharma on your profile", "عندك شارات من ساتو فارما على صفحتك"),
  "system:telegram_reconnect_reminder": always("Connect Telegram again to get Phoenix messages", "محتاج توصيل Telegram تاني عشان رسايل فينيكس توصل لك"),
  "vacation:decision:approve": leave("is approved", "اتوافق عليها نهائي"),
  "vacation:decision:reject": leave("was rejected", "اترفضت"),
  // The bell titles these two "approved" as well. They are a step, and the leave is not final yet.
  "vacation:employee_step_approved": leave("passed one approval and is not final yet", "عدّت موافقة، ولسه مش نهائي"),
  "vacation:manager_review:approve": leave("was approved by your manager and is not final yet", "مديرك وافق عليها، ولسه مش نهائي"),
  "vacation:return": leave("was returned to you to correct", "رجعت لك عشان تتعدل"),
};

/** Not news to anybody: a sign-in code, a test, and the birthday he already celebrates. */
const SILENT = /^(password_reset|password_setup|birthday):|:(telegram_test|push_test|telegram_connection_linked)$/;

const cairoDay = (iso: string | null) => cairoDateTimeSortable(iso).slice(0, 10);

/**
 * What the person has not opened, and what still waits for them although it was opened: that first, then the newest.
 * Several notices of one thing are one line, and the newest of them says where it stands.
 */
export function noticesToKnow(bell: readonly BellNotice[], today: string): FinoNotice[] {
  const lines = new Map<string, FinoNotice>();
  const newest = [...bell].sort((a, b) => (b.sentAt ?? "").localeCompare(a.sentAt ?? ""));
  for (const notice of newest) {
    const kind = `${notice.module ?? ""}:${notice.noticeType ?? ""}`;
    const day = cairoDay(notice.sentAt);
    if ((notice.isRead && !notice.needsAction) || SILENT.test(kind)) continue;
    // "Due tonight" is over the next morning.
    if (kind === "phoenix_crm:plan_reminder" && day !== today) continue;
    const title = clean(notice.title);
    const text = SAID[kind]?.(title, today, notice) ?? t(title, title);
    const period = notice.module === "vacation" ? notice.details.find((detail) => detail.label === "Period")?.value : null;
    const key = period ? `leave ${String(period)}` : text.en;
    const known = lines.get(key);
    if (known) {
      known.ids.push(notice.id);
      known.needs ||= notice.needsAction;
    } else lines.set(key, { day, href: notice.href, ids: [notice.id], needs: notice.needsAction, text });
  }
  return [...lines.values()].sort((a, b) => Number(b.needs) - Number(a.needs));
}

/** The address of a line in his box: the page, and which bell notices are read once it is opened. */
export const readHref = ({ href, ids }: Pick<FinoNotice, "href" | "ids">) => `read:${ids.join(",")}|${href ?? ""}`;

/** What he says beside the page when notices arrive: the first of them, and how many there are. */
export function tellNotices(notices: readonly FinoNotice[]): { ar: [string, string]; en: [string, string] } {
  const [first] = notices;
  const more = notices.length - 1;
  const waits = notices.filter((notice) => notice.needs).length;
  const press = t("Press me: I will show you.", "{اضغط|اضغطي} عليّا {أوريك|أوريكي}.");
  const count = t(countEn(notices.length, "thing"), countAr(notices.length, "حاجة واحدة", "حاجتين", "حاجات", "حاجة"));
  if (!more) return { ar: [`${first.text.ar}.`, press.ar], en: [`${first.text.en}.`, press.en] };
  return {
    ar: [waits ? `{n}، فيه ${count.ar} لازم {تعرفها|تعرفيها}، والأهم الأول.` : `{n}، فيه ${count.ar} جديدة ليك.`, `${first.text.ar}. ${press.ar}`],
    en: [waits ? `${count.en} to know, {n}. What waits for you is first.` : `${count.en} new for you, {n}.`, `${first.text.en}. ${press.en}`],
  };
}
