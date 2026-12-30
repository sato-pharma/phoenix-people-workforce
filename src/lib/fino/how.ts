/**
 * "How do I…": which guide page answers it, for whom, and the words people use for it. Pure: no I/O, no AI.
 *
 * On 28 Dec 2026 four reps and two managers asked Fino how to do a thing («مش عارف اعملو validation علشان معندوش يفطه»,
 * "How to correct the direct order") and got a figure of their own instead. The pages are Phoenix Support's, approved by
 * the owner text by text (src/lib/support-bot/guides.ts); the few that Support does not hold are in own-guides.ts.
 */
import type { PhoenixRole } from "@/lib/auth/permissions";

import { normal } from "./match.ts";

const REP = ["Medical Rep"] as const;
const TEAMS = ["District Manager", "Regional Manager", "National Sales Manager"] as const;
const MARKETERS = ["Product Manager", "Group Product Manager", "Marketing Manager"] as const;
const OFFICE = ["Manager", "Employee"] as const;
const SALES = [...REP, ...TEAMS, ...MARKETERS] as const;
const MANAGERS = [...TEAMS, ...MARKETERS, "Training Manager", "Manager"] as const;

/**
 * `for`: whose page it is, in the words of the guide's own audience. `k`: what people type for it, Arabic and English.
 * `lock`: only for whoever Phoenix CRM asks for a fingerprint.
 */
export type HowEntry = { for: "everybody" | "portal" | readonly PhoenixRole[]; k: string; line?: "cns"; lock?: true };

export const HOW: Readonly<Record<string, HowEntry>> = {
  // the rep's own work
  crm_visit: { for: REP, k: "record log add save visit visits double chain pharmacy comment اسجل تسجيل سجل ادخل اضيف زياره الزياره زيارات زيارتي دبل فيزيت صيدليه كومنت" },
  crm_plan: { for: REP, k: "edit change send submit make write plan week weekly اعدل تعديل عدل اغير ابعت ارسل اعمل اكتب خطه الخطه خطتي بلان البلان بلاني اسبوع الاسبوع مرفوضه رجعت" },
  crm_list: { for: REP, k: "add drop remove find search change customer customers doctor list hours pharmacy اضيف ضيف ادخل اشيل احذف امسح ادور ابحث الاقي عميل عملاء دكتور دكاتره لسته الليسته اللسته مواعيد صيدليه جديد" },
  fino_validate: { for: REP, k: "validate validation validating valid customer doctor clinic اعمل فاليديت فاليديشن فالديشن فلديشن افلديت اوثق توثيق وثق عميل دكتور عياده يافطه" },
  fino_no_sign: { for: REP, k: "validate validation no sign signboard signage board plate name not have without clinic توثيق فاليديشن يفطه يافطه اليفطه اليافطه لافته لوحه معندوش مفيش ملوش مالوش من غير اسم عياده دكتور عميل مركز مجمع" },
  fino_open_crm: { for: REP, k: "open fingerprint finger pin face lock locked phoenix crm visits screen refused افتح يفتح تفتح بيفتح بتفتح فتح بصمه البصمه بالبصمه بصمتي قفل مقفول وش الوش رقم سري الزيارات الزياره راضيه راضي", lock: true },
  daily_forecast: { for: REP, k: "forecast daily send boxes whatsapp فوركاست الفوركاست توقعات التوقعات ابعت اليوم علب", line: "cns" },
  expense_submit: { for: REP, k: "expense expenses claim ticket tickets travel outstation money submit مصاريف مصروف المصروف تذكره تذاكر سفر مأموريه مامورية اقدم ابعت ارفع فاتوره" },
  milestones: { for: REP, k: "milestone milestones anniversary birthday card share photo كارت الكارت مناسبه ذكري صوره اشارك" },
  rep_command_center: { for: REP, k: "command center home first page cards الصفحه الرئيسيه الاولي كروت" },
  rep_spotlight: { for: REP, k: "spotlight sheet share download سبوتلايت سبوت لايت شيت اشارك" },
  rep_source_of_sales: { for: REP, k: "source sales pharmacies stopped dropping new cross untapped صيدليات الصيدليات سورس مصدر البيع" },
  rep_weekly_stock: { for: REP, k: "weekly stock branches export cover استوك الاستوك ستوك فروع الفروع مخزون" },
  rep_sales_drilldown: { for: REP, k: "drilldown drill down region brick pharmacy دريل داون بريك بريكات" },
  rep_area_direct_orders: { for: REP, k: "area direct orders order دايركت اوردر اوردرات طلبات مباشره منطقتي" },
  rep_make_it_happen: { for: REP, k: "make it happen plan target units forecast ميك ات هابن اوصل للتارجت خطه التارجت" },
  rep_targets: { for: REP, k: "targets target units product next month اشوف التارجت تارجت تارجتي" },
  rep_crm_focus_list: { for: REP, k: "focus list pm customer reason فوكس الفوكس تركيز لسته" },
  rep_crm_calendar: { for: REP, k: "calendar month colour colours squares crm كالندر الكالندر تقويم الوان الالوان" },
  rep_crm_directory: { for: REP, k: "directory search find validated customer دايركتوري ابحث ادور عميل" },
  rep_crm_reports: { for: REP, k: "reports report crm export visits per day actual تقارير تقرير ريبورت ريبورتس اطلع" },
  rep_my_visits: { for: REP, k: "my visits read back old visits missing زياراتي القديمه ارجع لزياراتي اشوف زياراتي" },
  rep_customer_validation: { for: REP, k: "customer validation marketing requests roi distributor pharmacy فاليديشن ماركتنج طلب ماركتنج موزع" },
  rep_business_review: { for: REP, k: "business review download pdf powerpoint بيزنس ريفيو مراجعه اعمالي" },
  rep_private_calendar: { for: REP, k: "private calendar attendance day explain no activity كالندر الخاص برايفت يوم فاضي اوضح" },
  rep_report_it: { for: REP, k: "report side effect adverse reaction complaint medicine ابلغ بلاغ اثار جانبيه اعراض جانبيه عرض جانبي شكوي منتج" },
  // everybody in the portal
  leave_request: { for: "portal", k: "request ask leave vacation annual sick half day compensatory اطلب اقدم اعمل ابعت طلب اجازه الاجازه مرضي مرضيه نص يوم سنويه تعويضيه" },
  leave_report: { for: "portal", k: "see find leave balance requests status اشوف الاقي اعرف رصيد اجازاتي طلباتي حاله" },
  my_record: { for: "portal", k: "record profile employee 360 id tenure ملفي بياناتي بروفايل رقمي الوظيفي بيانات غلط" },
  business_card: { for: "portal", k: "business card cards print بيزنس كارت الكارت كروت كارت اطبع بطاقه العمل" },
  email_signature: { for: "portal", k: "email signature gmail outlook توقيع التوقيع الايميل سيجنتشر امضاء" },
  hr_support_request: { for: "portal", k: "contact hr support help complaint letter document request اكلم اتواصل اكتب شكوي خطاب شهاده ورقه مشكله موارد بشريه اتش ار" },
  sign_in: { for: "everybody", k: "sign in login log password reset forgot code account locked ادخل دخول باسورد الباسورد كلمه السر المرور نسيت اغير اكونت حسابي مقفول كود" },
  email_on_phone: { for: "everybody", k: "email mail phone iphone android yahoo imap smtp setup الايميل ايميل ميل موبايل الموبايل تليفون اضبط اظبط احط" },
  my_attendance: { for: [...MARKETERS, ...OFFICE], k: "fingerprint attendance punches late arrival excel حضوري حضور بصمتي البصمه بصمه تاخير انصراف" },
  excuse_request: { for: ["National Sales Manager", ...MARKETERS, "Training Manager", ...OFFICE], k: "excuse permission two hours late early اذن الاذن ساعتين استئذان اتاخر امشي بدري" },
  expense_submit_staff: { for: [...TEAMS, ...MARKETERS, "Training Manager", ...OFFICE], k: "expense expenses claim trip meeting travel submit مصاريف مصروف المصروف سفر اجتماع اقدم ابعت ارفع فاتوره مأموريه" },
  // the people who approve
  leave_approve: { for: MANAGERS, k: "approve reject return leave request team اوافق ارفض ارجع اعتمد طلب اجازه فريقي" },
  excuse_approve: { for: [...MARKETERS, "Manager"], k: "approve reject return excuse اوافق ارفض ارجع اعتمد اذن" },
  plan_approve: { for: [...TEAMS, ...MARKETERS, "Manager"], k: "approve reject return plan week team edit rep اوافق ارفض ارجع اعتمد خطه الخطه بلان مندوب فريقي" },
  other_approvals: { for: [...MANAGERS, "Employee"], k: "other approvals history outstation resignation موافقات تانيه الموافقات" },
  probation_review: { for: MANAGERS, k: "probation feedback evaluation score new joiner تقييم اقيم فتره الاختبار جديد بروبيشن" },
  vacancies: { for: [...TEAMS, ...MARKETERS], k: "vacancies vacant open seats شاغر شواغر الشواغر الاماكن الفاضيه" },
  my_candidates: { for: [...TEAMS, ...MARKETERS], k: "candidate candidates cv cvs answer skip download feedback سيفي سيفيهات مرشح مرشحين ارد" },
  interview_calendar: { for: [...MANAGERS], k: "interview interviews calendar book export احجز مقابله مقابلات انترفيو الانترفيو كالندر" },
  my_map: { for: [...REP, ...TEAMS], k: "map pins directions brick خريطه الخريطه ماب لوكيشن اتجاهات" },
  plan_history: { for: [...TEAMS, ...MARKETERS], k: "weekly monthly plan form old plans submit الخطه الشهريه الاسبوعيه القديمه فين" },
  marketing_request: { for: [...TEAMS, ...MARKETERS], k: "marketing request raise submit create resubmit roi طلب ماركتنج تسويق اقدم اعمل ارفع" },
  direct_order: { for: [...TEAMS, "Product Manager", "Group Product Manager"], k: "raise submit new create direct order bonus discount venue دايركت اوردر اعمل اقدم ارفع طلب مباشر بونص خصم جديد" },
  double_visit: { for: [...TEAMS, ...MARKETERS, "Training Manager"], k: "double visit request accept decline answer طلب زياره مزدوجه دبل فيزيت ارد اوافق ارفض" },
  fino_own_plan: { for: TEAMS, k: "ask edit change my plan week sent اعدل تعديل عدل اغير خطتي خطه الخطه بلان بلاني البلان اتبعتت بعتها اطلب" },
  fino_order_fix: { for: [...TEAMS, "Product Manager", "Group Product Manager"], k: "correct edit change cancel withdraw delete resubmit fix wrong direct order اصحح اعدل تعديل الغي الغاء امسح احذف اسحب اوردر الاوردر دايركت طلب غلط مباشر" },
  // reading a page
  sales_vs_target: { for: SALES, k: "sales vs target read page change month اقرا افهم صفحه المبيعات التارجت" },
  monthly_closing: { for: SALES, k: "monthly closing matrix export excel download sales sheet invoice انزل احمل اطلع نزل بيعي بيع البيع مبيعات مبيعاتي المبيعات اكسل شيت اقفال الاقفال كلوزنج الشهري" },
  weekly_sales: { for: SALES, k: "weekly sales refresh branch المبيعات الاسبوعيه الاسبوعي ويكلي" },
  kpis: { for: [...SALES, "Training Manager"], k: "kpis kpi coverage frequency call rate calculated counted export meaning يعني ايه بتتحسب يتحسب محسوب كول ريت كافريدج فريكونسي" },
  phoenix_ranks: { for: [...SALES, "Training Manager"], k: "ranks rank score climb stars certificate ترتيب رانك رانكس نقط شهاده اعلي ترتيبي اطلع" },
  team_performance: { for: ["District Manager"], k: "team performance gap rankings اداء فريقي بيرفورمانس" },
};

/** The pages for a new joiner say what the everyday ones say, and are left to Support's own greeting. */
export const NOT_HERE: readonly string[] = ["joiner_start", "joiner_leave", "joiner_help"];

export const HOW_KEY = "how:";
export const isHowKey = (key: string): boolean => key.startsWith(HOW_KEY);
export const howKey = (key: string): string => `${HOW_KEY}${key}`;

/** «ازاي», "how do I", «مش عارف», «مش راضي يفتح»: the person wants to do something, not to know a figure. */
const HOW_TO = /(^| )(ازاي|ازي|ازاى|كيف|طريقه|الطريقه|خطوات|steps|guide|اعمل ايه|اي العمل|ايه العمل|مش عارف|مش عارفه|مش (راضي|راضيه|ياضيه|بتشتغل|بيشتغل|بيفتح|بتفتح|بيرضي|بترضي|شغال|شغاله)|مبيفتحش|مبتفتحش|cant|can not|cannot|can i|could i|unable|doesnt open|not open|not opening)( |$)|(^| )how (to|do i|can i|could i|should i|i) (?!(know|see how|much|many|far|did|made|visited)( |$))/;
/** "ask to edit plan", «اعدل البلان»: a thing to do, though nobody wrote "how". */
const DOING = /(^| )(edit|eidt|correct|cancel|withdraw|validate|validation|resubmit|download|export|reset|forgot|اعدل|تعديل|اصحح|تصحيح|الغي|الغاء|اسحب|انزل|احمل|اضيف|ادخل|احذف|امسح|اشيل|نسيت|اوثق|توثيق)( |$)/;
const ASKS_A_FIGURE = /(^| )(كام|كم|مين|امتي|how many|how much|who|when)( |$)/;

export function asksHow(typed: string): boolean {
  const text = normal(typed.replace(/['’]/g, ""));
  return HOW_TO.test(text) || (DOING.test(text) && !ASKS_A_FIGURE.test(text));
}

/** The question without the words that only say "how", so they weigh nothing in the choice of a guide. */
export const withoutHow = (typed: string): string =>
  normal(typed.replace(/['’]/g, "")).replace(/(^| )(ازاي|ازي|كيف|طريقه|خطوات|steps|guide|مش عارفه?|اي العمل|ايه العمل|علشان|عشان|how to|how do i|how can i|can i|how i|cannot|cant)(?= |$)/g, " ").replace(/\s+/g, " ").trim() || typed;
