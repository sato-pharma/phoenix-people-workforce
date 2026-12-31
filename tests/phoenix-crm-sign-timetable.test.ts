import assert from "node:assert/strict";

import { readSignTimetable, timetableOnHisSign, type SignTimetable } from "../src/lib/phoenix-crm/sign-timetable.ts";
import type { PhoenixCrmSign, PhoenixCrmSignboardCheck } from "../src/lib/phoenix-crm/signboard-rules.ts";

/**
 * Reading the days and hours off a clinic's own sign, from the words already stored for it (owner, 25 Dec 2026:
 * "trust the signboard"). What is read is fixed for the rep, so a sign that is not certain is left alone.
 *
 * The wordings are the shapes 6,753 real signs of that day are written in, with every name and number
 * replaced. Each refusal is a sign that would have locked a wrong week.
 */

const [SUN, MON, TUE, WED, THU, FRI, SAT] = [0, 1, 2, 3, 4, 5, 6];
const SAT_TO_THU = [SAT, SUN, MON, TUE, WED, THU];
const SAT_TO_WED = [SAT, SUN, MON, TUE, WED];
const NAME = "سامي كمال حافظ";

const clock = (minute: number | null) => (minute === null ? "?" : `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, "0")}`);
const hoursOf = (sign: SignTimetable, weekday: number) =>
  (sign.windows ?? []).filter((window) => window.weekday === weekday).map((window) => `${clock(window.startMinute)}-${clock(window.endMinute)}`).join("+");

/** What a sign says: its days, then the hours of its first day ("" when it gives none that can be read). */
const READS: Array<[text: string, days: number[], hours: string]> = [
  ["دكتور سامي كمال الكشف يوميا من ٥ : ٩ مساء عدا الجمعة", SAT_TO_THU, "17:00-21:00"],
  ["المواعيد من ٣ الى ٧ عدا الخميس والجمعه", SAT_TO_WED, "15:00-19:00"],
  ["مواعيد العيادة من السبت إلى الأربعاء من 10 صباحًا إلى 6 مساءً للحجز 01000000000", SAT_TO_WED, "10:00-18:00"],
  ["المواعيد: من السبت - إلي الاربعاء", SAT_TO_WED, ""],
  ["من الأحد : الأربعاء ٢ - ٥ ظهراً", [SUN, MON, TUE, WED], "14:00-17:00"],
  ["المواعيد السبت - الإثنين - الثلاثاء - الخميس من ٨ إلى ١٠", [SAT, MON, TUE, THU], ""],
  ["الأحد . الثلاثاء . الخميس العطلة الأسبوعية الجمعة 000/ 0000000", [SUN, TUE, THU], ""],
  ["المواعيد ٢م حتى ١٠م الأجازة الخميس", [SAT, SUN, MON, TUE, WED, FRI], "14:00-22:00"],
  ["الراحه الاسبوعيه الخميس و الجمعه", SAT_TO_WED, ""],
  ["يوميا من 11 ص حتى 5 م والأحد إجازة", [SAT, MON, TUE, WED, THU, FRI], "11:00-17:00"],
  ["يوميا من ٥:٨ عدا الخميس جمعة", SAT_TO_WED, "17:00-20:00"],
  ["المواعيد من ١٢ : ٥ م ماعدا الخميس والجمعة 0000000", SAT_TO_WED, "12:00-17:00"],
  ["مواعيد العمل 1-4 عصرا 8-11 مساءا الراحة الاسبوعية يوم الاحد", [SAT, MON, TUE, WED, THU, FRI], "13:00-16:00+20:00-23:00"],
  ["المواعيد كل يوم ما عدا الجمعة من 4 - 10 01000000000", SAT_TO_THU, "16:00-22:00"],
  ["المواعيد : يوميا من الساعة (٣ـ١٠) الراحة الاسبوعية : الجمعة", SAT_TO_THU, "15:00-22:00"],
  ["مواعيد العيادة من الساعة التاسعة صباحا حتى الساعة الخامسة مساء عدا الجمعة", SAT_TO_THU, "9:00-17:00"],
  ["من 6 م إلى 1 صباحا عدا الجمعة", SAT_TO_THU, "18:00-25:00"],
  ["السبت و الأثنين : من 10 ص حتى 1 م الأربعاء : من 7 م حتى 10", [SAT, MON, WED], "10:00-13:00"],
  ["المواعيد يوميا من بعد صلاة العصر عدا الجمعة", SAT_TO_THU, ""],
  ["يوميا حتى الساعة ٣ عصرا ماعدا يوم الجمعة", SAT_TO_THU, ""],
  ["السبت والاحد الحجز بالحضور من الساعة 2 ظهرا الاثنين والثلاثاء الحجز بالحضور من الساعة 5 عصرا", [SAT, SUN, MON, TUE], ""],
  ["مواعيد العمل : السبت - الثلاثاء من ٣ عصراً", [SAT, TUE], "15:00-?"],
  ["جميع أيام الأسبوع ماعدا يوم الجمعة من الساعة ٨,٣٠ مساءا", SAT_TO_THU, "20:30-?"],
  ["من الساعة ٩ إلى الساعة ٨ مساءً عدا الخميس والجمعة", SAT_TO_WED, ""],
  ["المواعيد من 10 الى 6 مساء ماعدا الجمعة", SAT_TO_THU, "10:00-18:00"],
  ["اخصائي الاطفال بمستشفى المدينة العام السبت والاثنين والاربعاء من الساعة ٢ : ٤٫٣٠", [SAT, MON, WED], "14:00-16:30"],
];

/** Signs that name days and are left alone: nothing is fixed, the rep's own days stand. */
const REFUSED: Array<[why: string, text: string]> = [
  ["Ramadan hours are not the ordinary week", "مواعيد العمل في رمضان السبت والاثنين والأربعاء: من الساعة 2.5 لـ 4.5 م"],
  ["two branches, daily in one", "عيادة المدينة يومياً من ٣ ل ٨ مساء الأحد والأربعاء من ٦ ل ١٠ مساء عيادة القرية يومياً من ٨ ل ١٠ مساء"],
  ["two branches, a list each", "الدور الثاني : السبت الإثنين الثلاثاء من كل أسبوع عيادة الشرق : بجوار مدرسة المدينة الثانوية الكبيرة الأحد والأربعاء"],
  ["the days of one branch, by its name", "مواعيد عيادة القرية السبت والاثنين من ٣ ل ٨ مساء"],
  ["a day with other hours is not a day off", "يومياً من 7 إلى 11 مساء - عدا الخميس من 12 ظهراً إلى 3 عصراً"],
  ["a day in the middle was lost", "السبت - ... - الأربعاء من 1 ظهراً حتى 5 مساءً"],
  ["the first day was lost", "المواعيد ... الثلاثاء - الأربعاء من ٤ إلى ٨ م"],
  ["the end of the list was cut", "مواعيد العيادة (السبت والثلاث...) من الساعة"],
  ["the second day off was cut", "يوميا عدا الخميس والج..."],
  ["a word stands where a day off should be", "المواعيد ماعدا الكبير والجمعة"],
  ["a day misread by one letter", "السيت / الاربعاء من 5:30 م"],
  ["Friday's hours after the week's, with no days", "المواعيد : من ٥ : ٩ م الجمعة ٢ : ٥ م"],
  ["Thursday off and Friday open leave five days unsaid", "ويوم الخميس اجازة ويوم الجمعة فتح العيادة من الساعة٢ظهرا"],
  ["Thursday off and Saturday's hours leave the others unsaid", "الخميس اجازة ويوم السبت من الساعة ٢ ظهرا"],
  ["Friday alone is a Friday beside a week that was not read", "يوم الجمعة من ٢ الى ٥ م"],
  ["Saturday and Thursday with a dash is a list or the week", "المواعيد السبت - الخميس من ٥ الى ٨"],
  ["the days he operates", "يوم الثلاثاء من كل إسبوع إجراء العمليات الآتية"],
  ["his days at a hospital", "كل سبت بمستشفى المدينة يوم الثلاثاء من ٢ الى ٥"],
  ["the emergency line is daily, not the clinic", "حديثي الولادة 01000000000 طوارئ يوميا"],
  ["the desk takes calls daily", "دكتور سامي كمال للحجز يوميا"],
  ["a leave notice", "يعتذر عن العمل بالعيادة في الفترة من الأربعاء 25 حتى السبت 28 نوفمبر"],
  ["one free screening day", "قياس السكر مجانا يوم السبت"],
  ["a centre's table of doctors", "جدول العيادات السبت باطنة الأحد أطفال"],
  ["the medical reps' day", "زيارة المناديب يوم الاثنين"],
  ["and written the other way round", "يوم الاثنين زيارة المناديب من ١ الى ٢ ظهرا"],
  ["no day at all", "المواعيد: من 6 - 11 م"],
  ["names that are not days", "الجمعية المصرية لأمراض الكبد والدهون الثلاثية"],
];

const sign = (over: Partial<PhoenixCrmSign>): PhoenixCrmSign => ({ box: null, kind: "medical", legibility: "clear", personNames: [NAME], placeNames: [], text: null, ...over });
const checkOf = (signs: PhoenixCrmSign[], verdict: PhoenixCrmSignboardCheck["verdict"] = "match") =>
  ({ attempts: 1, checkedAt: "2026-12-25T16:00:00.000Z", croppedFraction: 0, nameScore: 1, note: null, personNames: [], placeNames: [], reason: null, signText: null, signs, verdict }) as PhoenixCrmSignboardCheck;
const HIS = `دكتور ${NAME} المواعيد السبت والاثنين والاربعاء من ٥ الى ٨ مساء`;

function readsTheWeek() {
  for (const [text, days, hours] of READS) {
    const reading = readSignTimetable(text);
    assert.ok(reading, `the sign is read: ${text}`);
    assert.deepEqual(reading.days, days, `its days: ${text}`);
    assert.equal(hoursOf(reading, days[0]), hours, `its hours: ${text}`);
    if (hours === "") assert.equal(reading.windows, null, `hours that cannot be read are none, never a guess: ${text}`);
  }
  const split = readSignTimetable("السبت و الثلاثاء ٦,٣٠ : ١٠ م الأثنين و الخميس ١ : ٣,٣٠ ظ");
  assert.ok(split);
  assert.equal(hoursOf(split, SAT), "18:30-22:00");
  assert.equal(hoursOf(split, THU), "13:00-15:30", "each set of days keeps its own hours");
  const withFriday = readSignTimetable("طوال أيام الأسبوع من الساعة ٢ ظهرًا حتى الساعة ١٠ مساءً الجمعة من الساعة ٤ عصرًا حتى الساعة ٨ مساءً");
  assert.ok(withFriday);
  assert.equal(hoursOf(withFriday, FRI), "16:00-20:00");
  assert.equal(hoursOf(withFriday, SAT), "14:00-22:00");

  const daily = readSignTimetable("المواعيد يومياً من ٧ إلى ٩ مساءً");
  assert.ok(daily);
  assert.deepEqual([daily.days, daily.fridayUnsaid], [SAT_TO_THU, true], "a plain daily says nothing about Friday");
  assert.equal(readSignTimetable("يوميا عدا الجمعة من ٧ إلى ٩ مساءً")?.fridayUnsaid, false);

  for (const [why, text] of REFUSED) assert.equal(readSignTimetable(text), null, `${why}: ${text}`);
}

function readsOnlyHisOwnSign() {
  const read = (signs: PhoenixCrmSign[], verdict?: PhoenixCrmSignboardCheck["verdict"]) => timetableOnHisSign({ check: checkOf(signs, verdict), customerName: NAME });
  assert.deepEqual(read([sign({ text: HIS })])?.days, [SAT, MON, WED]);
  assert.equal(read([sign({ text: HIS })], "unjudged"), null, "a sign nobody confirmed fixes nothing");
  assert.equal(read([sign({ personNames: [NAME, "هالة رمزي فؤاد"], text: HIS })]), null, "two doctors on one board: whose days are they?");
  assert.equal(read([sign({ text: HIS }), sign({ text: `دكتور ${NAME} السبت والاثنين من ٥ الى ٨ مساء` })]), null, "his two signs disagree");
  assert.equal(read([sign({ text: HIS }), sign({ text: `دكتور ${NAME} السبت - ... - الخميس` })]), null, "and one that cannot be read may disagree");

  const at = (left: number, top: number, width: number, height: number) => ({ height, left, top, width });
  const plate = sign({ box: at(0.1, 0.1, 0.8, 0.3), text: `دكتور ${NAME}` });
  const paper = sign({ box: at(0.3, 0.6, 0.3, 0.1), personNames: [], text: "مواعيد العيادة السبت والاثنين من ٥ الى ٨ مساء" });
  assert.deepEqual(read([plate, paper])?.days, [SAT, MON], "the paper under his plate is his");
  assert.equal(read([plate, paper, sign({ personNames: ["هالة رمزي فؤاد"], text: "دكتورة هالة رمزي" })]), null, "not when another doctor is in the photo");
  assert.equal(read([plate, { ...paper, personNames: [], text: "استشاري نساء وتوليد المواعيد يوميا عدا الجمعة" }]), null, "nor a neighbour's plate");
  for (const cut of [at(0, 0.6, 0.3, 0.1), at(0.3, 0, 0.3, 0.1), at(0.8, 0.6, 0.2, 0.1)]) {
    assert.equal(read([plate, { ...paper, box: cut }]), null, "nor a paper the edge of the photo cuts: it was the neighbour's plate above, 25 Dec 2026");
  }
  const his = { ...plate, text: HIS };
  const label = sign({ box: at(0.2, 0.3, 0.3, 0.05), personNames: [], text: "من ١ - ٤ الجمعة والاحد" });
  assert.equal(read([his, label]), null, "a label with other days stuck on his plate is the newer word");
  assert.deepEqual(read([his, { ...label, box: at(0.2, 0.7, 0.3, 0.05) }])?.days, [SAT, MON, WED], "and one elsewhere in the photo is not on it");

  const partly = (text: string) => read([sign({ legibility: "partial", text })])?.days ?? null;
  assert.deepEqual(partly(HIS), [SAT, MON, WED], "a sign read in part counts when the line opens whole");
  assert.equal(partly(`دكتور ${NAME} الأحد والثلاثاء والأربعاء إلى ٤ عصرا`), null, "a list whose first day may be outside the photo does not");
  assert.equal(partly(`دكتور ${NAME} المواعيد يوميا ... للحجز`), null, "nor a daily whose day off may be lost");
  assert.equal(partly(`دكتور ${NAME} والقلب والاشعة والتليفزيون يوميا`), null, "nor one that is the end of another word");
  assert.deepEqual(partly(`دكتور ${NAME} المواعيد يوميا`), SAT_TO_THU, "a timetable's own word before it is enough");
  assert.deepEqual(partly(`دكتور ${NAME} يوميا من ٧ : ٩ مساء`), SAT_TO_THU, "and so are its hours");
  assert.equal(partly(`دكتور ${NAME} جمعية السكر ... العطلة الأسبوعية الجمعة`), null, "nor a weekly day off with another lost beside it");
  assert.equal(partly(`دكتور ${NAME} المواعيد ... الى 9 ... عدا الأحد`), null, "nor an exception that leaves Friday open beside a lost word");
  assert.deepEqual(partly(`دكتور ${NAME} المواعيد من ... ماعدا الجمعة`), SAT_TO_THU, "an exception that names Friday closes the list");
  assert.equal(partly(`دكتور ${NAME} المواعيد ٢م حتى ١٠م الأجازة الخميس`), null, "nor Thursday off with Friday open: a wire hid 'and Friday'");
  assert.deepEqual(partly(`دكتور ${NAME} المواعيد ٢م حتى ١٠م الأجازة الخميس والجمعة`), SAT_TO_WED);
  assert.equal(partly(`دكتور ${NAME} عيادة المدينة برج النور شارع الجلاء امام البنك الكبير كل يوم ماعدا السبت من ٧ م`), null, "nor one clinic's half of a plate that carries two");
  assert.deepEqual(partly(`عيادة الدكتور ${NAME} كل يوم ماعدا السبت من ٧ م`), [SUN, MON, TUE, WED, THU, FRI], "the doctor's own clinic names no other");
}

export function runPhoenixCrmSignTimetableTests(): void {
  readsTheWeek();
  readsOnlyHisOwnSign();
}
