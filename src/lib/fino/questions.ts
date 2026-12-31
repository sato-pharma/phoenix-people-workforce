/**
 * The questions Fino can answer, in the order he offers them. Data only: who may ask one, and where its answer comes
 * from, is src/lib/fino/service.ts. Every question the menu offers is answered from the page it names, by that page's
 * own function. No AI: `k` is the list of other words that find the question.
 */
import type { PhoenixRole } from "@/lib/auth/permissions";

import { HIRING_QUESTIONS } from "./hr/hiring-questions.ts";
import { PAY_QUESTIONS } from "./hr/pay-questions.ts";
import { RECORDS_QUESTIONS } from "./hr/records-questions.ts";
import { TIME_QUESTIONS } from "./hr/time-questions.ts";
import { BUSINESS_QUESTIONS } from "./marketing/business-questions.ts";
import { KPIS_QUESTIONS } from "./marketing/kpis-questions.ts";
import { PEOPLE_QUESTIONS } from "./marketing/people-questions.ts";
import { VISITS_QUESTIONS } from "./marketing/visits-questions.ts";
import type { FinoQuestion } from "./types.ts";

/**
 * One question, and the page it is answered from on each side of Phoenix. A side that has no such page is null, and
 * nobody on that side is offered the question. `seats`: whose own question it is; without it, everybody's. The page's
 * own gate is asked on top of this, always.
 */
export type FinoLine = Pick<FinoQuestion, "ar" | "i" | "id" | "k" | "t"> & {
  admin: string | null;
  /** The page as the menu names it. */
  p: string;
  portal: string | null;
  /** Only where the portal's menu has another name for the same page. */
  portalName?: string;
  /** Only where the Talent Acquisition menu has another name for the same page. */
  hrName?: string;
  seats?: readonly PhoenixRole[];
  /** `typed`: about the person too, but known only when it is asked: no list offers it. */
  section: "job" | "mine" | "typed";
};

const OWNER = ["Super Admin"] as const;
const REP = ["Medical Rep"] as const;
const DISTRICT = ["District Manager"] as const;
const NATIONAL = ["Regional Manager", "National Sales Manager"] as const;
const TEAMS = [...DISTRICT, ...NATIONAL] as const;
const MARKETERS = ["Product Manager", "Group Product Manager", "Marketing Manager"] as const;
const MARKETING = ["Marketing Manager"] as const;
const TRAINING = ["Training Manager"] as const;
const SFE = ["SFE Manager"] as const;
const FINANCE = ["Finance Manager"] as const;
const HIRING = ["HR Resourcing", ...OWNER] as const;
const CEO = ["CEO"] as const;
/** Every seat that reads sales: its own area, its own team, its own products, or the company. */
const SALES_TEAMS = [...TEAMS, ...CEO, ...SFE] as const;
const SALES_READERS = [...REP, ...TEAMS, ...MARKETERS, ...CEO, ...SFE] as const;
/** The QPPV, the Toll Manufacturing Manager and Regulatory hold these two: their pages name the people themselves. */
const NAMED = ["Manager", "Employee"] as const;

export const FINO_QUESTIONS = [
  // the HR Manager, and what an approver of any seat is asked to decide
  { admin: "/admin/approvals/vacation", ar: "إيه اللي مستني موافقتي؟", i: "inbox", id: "inb", k: "pending معلق معلقه waiting approval approve requests inbox leave me excuse plan مستني موافقتي موافقه طلبات طلب اوافق", p: "Leave Approvals", portal: "/employee-portals/approvals/vacation", seats: [...OWNER, ...CEO, ...TEAMS, ...MARKETERS, ...FINANCE, "Financial Advisor"], section: "job", t: "What is waiting for my approval?" },
  { admin: "/admin/vacation-report", ar: "مين إجازة النهارده؟", i: "calendar-days", id: "off", k: "who leave off today vacation absent اجازه اجازات النهارده مين غايب", p: "Company Vacations", portal: null, seats: OWNER, section: "job", t: "Who is on leave today?" },
  { admin: "/admin/field-absence", ar: "مين من الفيلد ملوش تسجيل النهارده؟", i: "circle-help", id: "norec", k: "record recorded today nothing missing who field absent سجل مسجلش تسجيل النهارده مين غايب الفيلد", p: "Field Absence Calendar", portal: "/employee-portals/field-absence", seats: [...OWNER, "National Sales Manager"], section: "job", t: "Who in the field has no record today?" },
  { admin: "/admin/deductions?tab=disputes", ar: "إيه الاعتراضات اللي مستنية رد؟", i: "scale", id: "disputes", k: "dispute disputes deduction open answer waiting اعتراض اعتراضات خصم مستني رد مفتوح", p: "Deduction Disputes", portal: null, seats: OWNER, section: "job", t: "Which deduction disputes are waiting for an answer?" },
  { admin: "/probation", ar: "مين فترة اختباره بتخلص خلال 30 يوم؟", i: "history", id: "prob", k: "probation ends end days next decision اختبار اختباره فتره بتخلص يوم قرار", p: "Probation Cases", portal: null, seats: OWNER, section: "job", t: "Whose probation ends in the next 30 days?" },
  { admin: "/contracts", ar: "مين عقده ميعاد تجديده قرب؟", i: "history", id: "contract", k: "contract contracts ends soon renewal renew manager opinion عقد عقده قرب يخلص تجديد راي المدير العقود عقود هتخلص بتخلص تخلص", p: "Contract Renewal", portal: null, seats: OWNER, section: "job", t: "Whose contract is due for renewal soon?" },
  { admin: "/retention/leaving", ar: "مين انضم ومين ساب الشهر ده؟", i: "user-round", id: "join", k: "joined left join people month hired resigned leavers new انضم ساب استقال الشهر كام جديد مشي سابنا سابونا مشيوا", p: "When People Leave", portal: null, seats: OWNER, section: "job", t: "Who joined and who left this month?" },
  { admin: "/employees/record-gaps", ar: "مين ناقصه بيانات البنك أو التأمينات؟", i: "id-card", id: "gaps", k: "bank insurance details missing account medical social number بنك البنك التأمينات تامينات ناقصه بيانات حساب طبي", p: "Record Gaps", portal: null, seats: OWNER, section: "job", t: "Who has bank or insurance details missing?" },
  { admin: "/devices", ar: "اللي مشي لسه معاه إيه: لابتوب ولا تابلت ولا موبايل؟", i: "tablet-smartphone", id: "holds", k: "leaver left hold holds laptop tablet phone device custody ماشي مشي معاه لابتوب تابلت موبايل عهده جهاز", p: "Device Custody", portal: null, seats: OWNER, section: "job", t: "What do people who left still hold?" },
  // the medical rep
  { admin: null, ar: "مين العملاء اللي لسه مزرتهمش الشهر ده؟", i: "map-pin", id: "vis", k: "uncovered un cov متغطيين متغطيش مزرتش مزرتوش مازرتش customers doctors visit visited not still month عملاء دكاتره زياره زرت مزرتهمش الشهر فاضل", p: "Phoenix CRM", portal: "/employee-portals/field-crm/list", seats: REP, section: "job", t: "Which customers are still to visit this month?" },
  { admin: null, ar: "آخر مرة زرت العميل ده إمتى، ومواعيد العيادة إيه؟", i: "stethoscope", id: "doc", k: "last visit doctor customer clinic hours days open اخر زرت دكتور دكتوره عميل مواعيد العياده فاتحه", p: "Phoenix CRM", portal: "/employee-portals/field-crm/list", seats: REP, section: "job", t: "When did I last visit a customer, and what are the clinic hours?" },
  { admin: null, ar: "مين كل عملائي، وكلاس كل واحد إيه؟", i: "stethoscope", id: "mycu", k: "كلس دكاتره my customers doctors list all every important class grade area who names عملائي عملاء العملاء كل كلهم دكاتره الدكاتره دكاترتي لستتي اللسته لسته المهمين مهمين اهم كلاس الكلاس الاريا منطقتي اسماء", p: "Phoenix CRM", portal: "/employee-portals/field-crm/list", seats: REP, section: "job", t: "Who are all my customers, and what is each one's class?" },
  { admin: null, ar: "إيه الجديد في إشعاراتي؟", i: "inbox", id: "bell", k: "notifications notification notice notices bell alert alerts new missed know اشعارات اشعار اشعاراتي الاشعارات نوتيفيكيشن نوتيفكيشن الجرس جرس تنبيه تنبيهات جديد الجديد فاتني اعرفه", p: "Notifications", portal: "/employee-portals", seats: REP, section: "job", t: "What is new in my notifications?" },
  { admin: null, ar: "خطتي بكرة إيه؟", i: "calendar-days", id: "plan", k: "plan today tomorrow visits schedule خطه خطتي بلان بلاني النهارده انهارده بكره زيارات", p: "Phoenix CRM", portal: "/employee-portals/field-crm/plan", seats: REP, section: "job", t: "What is my plan for tomorrow?" },
  { admin: null, ar: "الفريكونسي بتاعتي كام، ومين لسه محتاج زيارة؟", i: "history", id: "freq", k: "frequency freq frequencies frequancy visits times class norm short need more again doctors customers فريكونسي الفريكونسي فركونسي فريكوانسي تكرار التكرار مرات كام مره زياره زيارات محتاج محتاجين ناقص ناقصه ناقصهم واقع واقعين واخد ماخدش ماخدتش مخدتش مكملش مكملتش دكاتره الدكاتره عملاء كلاس تاني", p: "Frequency", portal: "/employee-portals/kpis/frequency", seats: REP, section: "job", t: "What is my frequency, and who still needs a visit?" },
  { admin: null, ar: "الكول ريت والكافريدج والفريكونسي بتوعي كام؟", i: "phone-call", id: "kpi", k: "call rate coverage frequency kpi kpis visits day كول ريت الكول كافريدج الكافريدج فريكونسي الفريكونسي معدل زيارات", p: "KPIs", portal: "/employee-portals/kpis", seats: REP, section: "job", t: "What are my call rate, coverage and frequency?" },
  { admin: null, ar: "فاضل لي قد إيه على التارجت، وفي أنهي منتج؟", i: "target", id: "tar", k: "تحقيق تحقيقي حققت محقق محققه حققنا اتحقق جبت achieved achieve achivement اتشيف performance اداء ادائي target far sales achievement product month تارجت التارجت فاضل مبيعات اتشيفمنت منتج انهي", p: "Sales vs Target", portal: "/employee-portals/sales-vs-target", seats: REP, section: "job", t: "How far am I from my target, and in which product?" },
  { admin: null, ar: "الإنسنتف بتاعي واصل كام واتحسب إزاي؟", i: "scale", id: "inc", k: "سيمستر السيمستر semester تحقيقي half نصف incentive bonus worked out calculated انسنتف الانسنتف حافز اتحسب ازاي", p: "Incentive", portal: "/employee-portals/incentive", seats: [...REP, "Product Manager", "Group Product Manager"], section: "job", t: "Where does my incentive stand, and how was it worked out?" },
  { admin: null, ar: "أنهي منتج من منتجاتي قرب يخلص عند الموزع؟", i: "store", id: "stock", k: "stock running out distributor products weeks ستوك منتج منتجاتي يخلص الموزع قرب مخزون استوك الاستوك هيخلص", p: "Weekly Stock", portal: "/employee-portals/weekly-stock", seats: [...REP, ...MARKETERS], section: "job", t: "Which of my products are running out at the distributor?" },
  { admin: null, ar: "ترتيبي كام في Phoenix Ranks؟", i: "target", id: "rank", k: "رقم رقمي number company الشركه على شركه rank ranks place phoenix position ترتيب ترتيبي كام رانك المركز", p: "Phoenix Ranks", portal: "/employee-portals/ranks", seats: REP, section: "job", t: "What is my place in Phoenix Ranks?" },
  { admin: null, ar: "سجلت إيه النهارده وامبارح؟", i: "history", id: "rec", k: "record recorded day today yesterday سجلت تسجيل يوم النهارده امبارح", p: "Private Calendar", portal: "/employee-portals/private-calendar", seats: REP, section: "job", t: "What did I record today and yesterday?" },
  // the district, regional and national sales managers
  { admin: "/sales/rankings", ar: "أنهي منطقة أبعد واحدة عن التارجت؟", i: "target", id: "dist", k: "district furthest target manager منطقه ابعد التارجت عن انهي مدير", p: "Rankings", portal: "/employee-portals/dsms-performance", portalName: "DSMs Performance", seats: [...NATIONAL, ...CEO, ...SFE], section: "job", t: "Which district is furthest from target?" },
  { admin: "/sales/rankings", ar: "مين أحسن وأضعف مندوبين عندي؟", i: "user-round", id: "best", k: "performance بيرفورمانس اداء الاداء اقل اعلي مناديب مندوب lowest highest bottom ten عشره اوائل best weakest reps top worst احسن اضعف مندوبين عندي", p: "Rankings", portal: "/employee-portals/med-reps-performance", portalName: "MRs Performance", seats: [...NATIONAL, ...CEO, ...SFE], section: "job", t: "Who are my best and weakest reps?" },
  { admin: null, ar: "إيه المناطق الفاضية؟", i: "map-pin", id: "vacp", k: "vacant areas empty seats vacancy فاضيه الفاضيه مناطق المناطق", p: "Vacancies", portal: "/employee-portals/vacancies", seats: [...NATIONAL, ...MARKETERS], section: "job", t: "Which areas are vacant?" },
  { admin: null, ar: "كام عميل البوتنشال بتاعه صفر، لكل منطقة؟", i: "pill", id: "zreg", k: "customers zero potential region district many كام عميل بوتنشال البوتنشال صفر منطقه", p: "Potential summary", portal: "/employee-portals/potential-summary", seats: [...NATIONAL, ...MARKETERS], section: "job", t: "How many customers are at zero potential, by region?" },
  { admin: null, ar: "عندي مقابلات مع مين؟", i: "calendar-days", id: "mint", k: "interview interviews calendar candidate candidates booked who when انترفيو الانترفيو انترفيوهات مقابله مقابلات كالندر الكالندر مرشح مرشحين", p: "Interview Calendar", portal: "/employee-portals/interview-calendar", seats: [...TEAMS, ...MARKETERS], section: "job", t: "Which interviews do I have coming up?" },
  { admin: null, ar: "مين من فريقي إجازة النهارده؟", i: "calendar-days", id: "tleave", k: "team leave off today who فريقي فريق اجازه النهارده مين", p: "Vacation Report", portal: "/employee-portals/vacation-report", seats: TEAMS, section: "job", t: "Who in my team is on leave today?" },
  { admin: null, ar: "أنهي مندوب أبعد واحد عن التارجت؟", i: "target", id: "trep", k: "performance بيرفورمانس اداء الاداء مناديب مندوبين اقل lowest weakest rep furthest target far achievement team مندوب ابعد التارجت عن انهي", p: "Team Performance", portal: "/employee-portals/team-performance", seats: DISTRICT, section: "job", t: "Which rep is furthest from target?" },
  { admin: "/admin/kpis?tab=frequency", ar: "مين الدكاترة اللي ناقصهم فريكونسي، عند كل مندوب؟", i: "history", id: "tfreq", k: "frequency freq frequancy team reps rep customers doctors short visits need names name again فريكونسي الفريكونسي فركونسي فريكوانسي تكرار مندوب مندوبين عملاء دكاتره ناقص ناقصه ناقصهم محتاج محتاجين واقع واقعين ماخدش ماخدتش مخدتش ماخدوش زياره زيارات بالاسم اسم", p: "Frequency", portal: "/employee-portals/kpis/frequency", seats: [...TEAMS, ...MARKETERS], section: "job", t: "Which customers are short of their frequency, by rep?" },
  { admin: "/admin/kpis?tab=coverage", ar: "مين الدكاترة اللي لسه مش متغطيين، عند كل مندوب؟", i: "map-pin", id: "tcov", k: "coverage covered uncovered cover team reps rep customers doctors plan names name left كافريدج الكافريدج تغطيه متغطوش متغطيش متغطيين مندوب مندوبين عملاء دكاتره خطه بالاسم اسم مزارش مزاروش عملاؤه عملائه", p: "Coverage", portal: "/employee-portals/kpis/coverage", seats: [...TEAMS, ...MARKETERS], section: "job", t: "Which customers are not covered yet, by rep?" },
  { admin: null, ar: "مين عملاء كلاس A اللي محدش زارهم الشهر ده، لكل مندوب؟", i: "map-pin", id: "clsa", k: "class customers nobody visited month rep كلاس عملاء محدش زارهم الشهر مندوب", p: "Phoenix CRM", portal: "/employee-portals/field-crm/list", seats: TEAMS, section: "job", t: "Which class A customers has nobody visited this month, by rep?" },
  { admin: null, ar: "فريقي عمل كام زيارة AM وPM وصيدليات امبارح؟", i: "phone-call", id: "tvis", k: "visits yesterday team am pm pharmacy many medical representative reps rep account accounts زياره زيارات فريقي امبارح صيدليات كام مندوب مندوبين", p: "Visits, Yesterday and Today", portal: "/employee-portals/team-visits", seats: [...DISTRICT, "Regional Manager"], section: "job", t: "How many AM, PM and pharmacy visits did my team make yesterday?" },
  { admin: null, ar: "فريقي عمل كام زيارة AM وPM وصيدليات امبارح؟", i: "phone-call", id: "nvis", k: "calendar كالندر الكالندر visits yesterday team am pm pharmacy many زياره زيارات فريقي امبارح صيدليات كام", p: "Phoenix CRM", portal: "/employee-portals/field-crm/calendar", seats: ["National Sales Manager"], section: "job", t: "How many AM, PM and pharmacy visits did my team make yesterday?" },
  { admin: "/admin/phoenix-crm/customer-potential", ar: "مين المندوبين اللي لسه عندهم عملاء من غير بوتنشال؟", i: "pill", id: "tpot", k: "reps customers potential no filled finished still مندوبين عملاء بوتنشال من غير لسه مخلصوش", p: "Customer potential", portal: "/employee-portals/customer-potential", seats: TEAMS, section: "job", t: "Which reps still have customers with no potential?" },
  { admin: null, ar: "إيه الأماكن اللي لسه بتتراجع؟", i: "map-pin", id: "place", k: "places place check checked waiting map اماكن الاماكن بتتراجع مراجعه مكان", p: "Place checks", portal: "/employee-portals/place-checks", seats: DISTRICT, section: "job", t: "Which places are still being checked?" },
  // marketing
  { admin: null, ar: "أنهي طلبات مستنياني، ومن إمتى؟", i: "inbox", id: "wait", k: "pending معلق معلقه waiting approval approve requests inbox me since مستني مستنياني موافقتي موافقه طلبات امتي", p: "Marketing Inbox", portal: "/employee-portals/marketing-requests/inbox", seats: MARKETERS, section: "job", t: "Which requests are waiting for me, and since when?" },
  { admin: "/admin/marketing-requests/all", ar: "كل طلب ماركتنج واقف فين؟", i: "inbox", id: "allreq", k: "marketing requests every stopped where step كل طلب طلبات واقف فين ماركتنج", p: "All Marketing Requests", portal: "/employee-portals/marketing-requests/all", seats: MARKETING, section: "job", t: "Where is every marketing request stopped?" },
  { admin: null, ar: "كام عميل البوتنشال بتاعه صفر، لكل مندوب؟", i: "pill", id: "zrep", k: "customers zero potential rep many كام عميل بوتنشال البوتنشال صفر مندوب", p: "Potential summary", portal: "/employee-portals/potential-summary", seats: MARKETERS, section: "job", t: "How many customers are at zero potential, by rep?" },
  { admin: "/admin/satoslim", ar: "ساتوسليم باع كام أونلاين امبارح؟", i: "store", id: "slim", k: "satoslim sell sold online yesterday orders ساتوسليم باع كام اونلاين امبارح اوردرات", p: "Satoslim Online Sales", portal: "/employee-portals/satoslim", seats: MARKETING, section: "job", t: "How much did Satoslim sell online yesterday?" },
  { admin: "/sales/monthly-closing", ar: "كل لاين قفل الشهر اللي فات على كام من التارجت؟", i: "target", id: "close", k: "line lines close closed month target closing لاين لاينات قفل قفلت الشهر فات التارجت اقفال", p: "Monthly Closing", portal: "/employee-portals/monthly-closing", seats: [...CEO, ...MARKETING], section: "job", t: "How did each line close last month against target?" },
  { admin: null, ar: "منتجاتي قفلت الشهر اللي فات على كام، لكل منطقة؟", i: "target", id: "pclose", k: "products close closed month area sales منتجاتي قفلت الشهر فات منطقه مبيعات", p: "Monthly Closing", portal: "/employee-portals/monthly-closing", seats: MARKETERS, section: "job", t: "How did my products close last month, by area?" },
  { admin: null, ar: "الدكاترة قالوا إيه عن منتجاتي؟", i: "stethoscope", id: "said", k: "doctors say said feedback products heard objection دكاتره الدكاتره قالوا منتجاتي عن اعتراض اعتراضات الاعتراضات بتقول", p: "Phoenix CRM, Reports", portal: "/employee-portals/field-crm/reports", seats: MARKETERS, section: "job", t: "What did doctors say about my products?" },
  { admin: null, ar: "أنهي طلب من طلباتي واقف، وعند مين؟", i: "inbox", id: "mreq", k: "marketing requests stopped whom طلب طلباتي واقف عند مين ماركتنج", p: "Marketing Requests", portal: "/employee-portals/marketing-requests", seats: MARKETERS, section: "job", t: "Which of my marketing requests are stopped, and with whom?" },
  { admin: null, ar: "طلباتي رجّعت كام مبيعات؟", i: "scale", id: "roi", k: "roi requests bring back sales return طلباتي رجعت مبيعات كام عائد", p: "ROI Tracker", portal: "/employee-portals/roi-tracker", seats: MARKETERS, section: "job", t: "What did my requests bring back in sales?" },
  { admin: "/admin/clinical-trials", ar: "فيه دراسة جديدة على المواد الفعالة بتاعتي؟", i: "history", id: "trial", k: "trial trials new active ingredient study دراسه جديده المواد الفعاله مواد", p: "Clinical Trials", portal: "/employee-portals/clinical-trials", seats: MARKETERS, section: "job", t: "Is there a new trial on my active ingredients?" },
  { admin: "/admin/market-watch", ar: "فيه سحب أو تحذير من عبوات مغشوشة؟", i: "circle-help", id: "recall", k: "recall fake pack warning market سحب تحذير عبوات مغشوشه سوق", p: "Market Watch", portal: "/employee-portals/market-watch", seats: MARKETERS, section: "job", t: "Is there a recall or a fake-pack warning?" },
  ...KPIS_QUESTIONS,
  ...VISITS_QUESTIONS,
  ...BUSINESS_QUESTIONS,
  ...PEOPLE_QUESTIONS,
  // training
  { admin: "/coaching/rep-development", ar: "مين المندوبين اللي لسه مالهمش تقرير كوتشينج؟", i: "user-round", id: "nocoach", k: "reps coaching report no yet مندوبين كوتشينج تقرير مالهمش لسه", p: "Rep Development", portal: "/employee-portals/rep-development", seats: [...TRAINING, ...OWNER], section: "job", t: "Which reps have no coaching report yet?" },
  { admin: "/coaching/rep-development", ar: "كل فريق محتاج تدريب على إيه؟", i: "circle-help", id: "needs", k: "training team need most تدريب فريق محتاج ايه", p: "Rep Development", portal: "/employee-portals/rep-development", seats: [...TRAINING, ...OWNER], section: "job", t: "What training does each team need most?" },
  { admin: "/coaching/skills-survey", ar: "مين مديرين المناطق اللي مملوش استبيان المهارات؟", i: "inbox", id: "survey", k: "survey skills district managers filled استبيان المهارات مديرين المناطق مملوش", p: "Coaching Skills Survey", portal: "/employee-portals/coaching-skills-survey", seats: [...TRAINING, ...OWNER], section: "job", t: "Which district managers have not filled in the skills survey?" },
  { admin: null, ar: "مين فترة اختباره قربت تخلص؟", i: "history", id: "tprob", k: "probation ends soon اختبار اختباره فتره قربت تخلص", p: "Probation Tracker", portal: "/employee-portals/probation", seats: [...TEAMS, ...TRAINING], section: "job", t: "Whose probation ends soon?" },
  // SFE
  { admin: "/admin/kpis", ar: "أنهي لاين أقل واحد في الكول ريت والكافريدج والفريكونسي؟", i: "phone-call", id: "low", k: "line lowest call rate coverage frequency لاين اقل كول ريت كافريدج فريكونسي", p: "KPIs", portal: null, seats: SFE, section: "job", t: "Which line is lowest in call rate, coverage or frequency?" },
  { admin: "/admin/phoenix-crm/validation-progress", ar: "مين المندوبين اللي عندهم عملاء مش متفلديت؟", i: "stethoscope", id: "nval", k: "reps customers validated not yet validation مندوبين عملاء متفلديت مش فاليديشن", p: "List Validation", portal: null, seats: SFE, section: "job", t: "Which reps have customers not validated yet?" },
  { admin: "/admin/phoenix-crm/far-visit-holds", ar: "إيه الزيارات البعيدة اللي اترفضت؟", i: "map-pin", id: "far", k: "far visits refused held زيارات بعيده البعيده اترفضت مرفوضه الموقوفه", p: "Far Visits Held", portal: null, seats: SFE, section: "job", t: "Which far visits were refused lately?" },
  { admin: "/admin/doctor-list-changes", ar: "إيه تعديلات لستة الدكاترة اللي مستنية مدير؟", i: "user-round", id: "dlc", k: "doctor list changes waiting manager تعديلات لسته الدكاتره مستنيه مدير", p: "Doctor List Changes", portal: null, seats: SFE, section: "job", t: "Which doctor-list changes are waiting for a manager?" },
  { admin: "/sales/weekly/stock", ar: "أنهي منتجات فاضل لها أقل أسابيع ستوك؟", i: "store", id: "weeks", k: "products weeks stock fewest منتجات اسابيع ستوك اقل فاضل مخزون", p: "Weekly Stock", portal: null, seats: SFE, section: "job", t: "Which products have the fewest weeks of stock?" },
  // sales: the published Monthly Closing, and nothing else (closing-sources.ts)
  { admin: "/sales/vs-target", ar: "المبيعات ماشية إزاي، شهر بشهر؟", i: "history", id: "smon", k: "البيع بيعي بيعنا انضاف اتضاف q1 q2 q3 q4 quarter كوارتر ربع sales sold sell month monthly months trend growth grow grew history compare last previous weekly week business review source of sales drilldown مبيعات المبيعات بعت بعنا بيع شهر بشهر شهور شهري اسبوع اسبوعي اسبوعيه نمو زادت قلت مقارنه ماشيه", p: "Sales vs Target", portal: "/employee-portals/sales-vs-target", seats: SALES_READERS, section: "job", t: "How are sales going, month by month?" },
  { admin: "/sales/vs-target", ar: "كل منتج عمل كام من التارجت؟", i: "pill", id: "sprod", k: "تحقيق حققنا محقق performance اداء product products target targets achievement sales each منتج منتجات المنتجات تارجت التارجت اتشيفمنت مبيعات عمل كام", p: "Sales vs Target", portal: "/employee-portals/sales-vs-target", seats: [...SALES_TEAMS, ...MARKETERS], section: "job", t: "How did each product do against target?" },
  { admin: "/sales/vs-target", ar: "أنهي مناطق تحت التارجت؟", i: "map-pin", id: "sarea", k: "area areas territory below under target sales achievement منطقه مناطق المناطق تحت التارجت تارجت مبيعات انهي", p: "Sales vs Target", portal: "/employee-portals/sales-vs-target", seats: [...SALES_TEAMS, ...MARKETERS], section: "job", t: "Which areas are below target?" },
  { admin: "/admin/field-sales/source-of-sales", ar: "أنهي صيدليات بتشتري أكتر؟", i: "store", id: "buy", k: "history pharmacies pharmacy buy most top biggest best customers صيدليه صيدليات بتشتري اكتر اكبر اعلي شراء", p: "Pharmacies to Visit", portal: "/employee-portals/source-of-sales", portalName: "Source of Sales", seats: SALES_READERS, section: "job", t: "Which pharmacies buy the most?" },
  { admin: "/admin/field-sales/source-of-sales", ar: "أنهي صيدليات بطلت تشتري؟", i: "store", id: "stopped", k: "منزلش منزلتش مانزلش مطلبش مطلبتش اوردر اوردرات order orders ordered pharmacies pharmacy stopped stop buying lost صيدليه صيدليات بطلت وقفت تشتري شراء", p: "Pharmacies to Visit", portal: "/employee-portals/source-of-sales", portalName: "Source of Sales", seats: SALES_READERS, section: "job", t: "Which pharmacies stopped buying?" },
  { admin: "/admin/field-sales/source-of-sales", ar: "أنهي صيدليات قللت الشراء؟", i: "store", id: "less", k: "pharmacies pharmacy buy less dropped dropping drop decreased صيدليه صيدليات قللت قلت نقصت اقل شراء الشراء", p: "Pharmacies to Visit", portal: "/employee-portals/source-of-sales", portalName: "Source of Sales", seats: SALES_READERS, section: "job", t: "Which pharmacies buy less than before?" },
  { admin: "/admin/field-sales/source-of-sales", ar: "أنهي بريكات مفيهاش بيع؟", i: "map-pin", id: "dry", k: "brick bricks no sales nothing zero empty untapped بريك بريكات البريكات مفيهاش مفيش بيع مبيعات صفر", p: "Pharmacies to Visit", portal: "/employee-portals/source-of-sales", portalName: "Source of Sales", seats: [...REP, ...TEAMS, ...MARKETERS], section: "job", t: "Which bricks have no sales?" },
  { admin: "/sales/customer-count", ar: "كام صيدلية اشترت الشهر اللي فات؟", i: "user-round", id: "count", k: "how many pharmacies pharmacy bought count customer customers number last month كام عدد صيدليه صيدليات اشترت الشهر فات عملاء", p: "Customer Count", portal: "/employee-portals/customer-count", seats: [...TEAMS, ...MARKETERS, ...CEO, ...SFE], section: "job", t: "How many pharmacies bought last month?" },
  { admin: null, ar: "أنهي مندوبين تحت التارجت، وفي أنهي منتج؟", i: "target", id: "rach", k: "reps rep below under target product achievement sales weakest مندوب مندوبين تحت التارجت تارجت منتج اتشيفمنت مبيعات انهي", p: "Rep Achievement", portal: "/employee-portals/training-manager/rep-achievement", seats: TRAINING, section: "job", t: "Which reps are below target, and in which product?" },
  // finance
  { admin: "/admin/marketing-requests/finance-ageing", ar: "أنهي طلبات ماركتنج مستنية المالية، ومن إمتى؟", i: "inbox", id: "fstop", k: "marketing requests stopped where finance waiting long طلب طلبات واقف فين ماركتنج الماليه مستني", p: "Finance Ageing", portal: null, seats: FINANCE, section: "job", t: "Which marketing requests are stopped at Finance, and for how long?" },
  { admin: "/admin/direct-orders?view=needs-action", ar: "أنهي دايركت أوردرز مستنية وقيمتها كام؟", i: "inbox", id: "dow", k: "direct orders waiting worth value دايركت اوردرز اوردر مستنيه قيمتها كام", p: "D.Orders Approvals", portal: null, seats: FINANCE, section: "job", t: "Which direct orders are waiting, and what are they worth?" },
  { admin: "/admin/direct-orders/report", ar: "الدايركت أوردرز جابت كام الشهر ده؟", i: "scale", id: "dosum", k: "direct orders month much total came دايركت اوردرز جابت كام الشهر", p: "Direct Orders Report", portal: null, seats: FINANCE, section: "job", t: "How much came from direct orders this month?" },
  { admin: "/admin/direct-orders/receipts", ar: "أنهي أوردرات معتمدة لسه ناقصها إيصال موقّع؟", i: "receipt-text", id: "owe", k: "approved orders receipt signed owe اوردرات معتمده ايصال موقع ناقصها", p: "Receipt Books", portal: null, seats: FINANCE, section: "job", t: "Which approved orders still owe a signed receipt?" },
  { admin: "/resignations", ar: "مين ماشي وآخر يوم شغل ليه إمتى؟", i: "user-round", id: "leaving", k: "leaving leave resignation last working day who ماشي اخر يوم شغل استقاله مين", p: "Resignations", portal: null, seats: FINANCE, section: "job", t: "Who is leaving, and what is the last working day?" },
  // hiring
  { admin: "/recruitment/interview-calendar", ar: "عندي مقابلات مع مين النهارده وبكرة؟", i: "calendar-days", id: "iv", k: "interview interviews today tomorrow who مقابلات مقابله النهارده بكره مين", p: "Interview Calendar", portal: null, seats: HIRING, section: "job", t: "Who do I interview today and tomorrow?" },
  { admin: "/recruitment/screening", ar: "أنهي CVs مستنية فرز؟", i: "inbox", id: "scr", k: "cv cvs waiting screening فرز سيره سي في مستنيه السيفيهات سيفيهات السيفي", p: "Screening Queue", portal: null, seats: HIRING, section: "job", t: "Which CVs are waiting for screening?" },
  { admin: "/offers", ar: "أنهي عروض شغل لسه مجاش رد عليها؟", i: "inbox", id: "offers", k: "offers offer answer yet job عروض عرض شغل رد مجاش", p: "Job Offers", portal: null, seats: HIRING, section: "job", t: "Which offers have no answer yet?" },
  { admin: "/recruitment/hiring-docs-tracker", ar: "مين الجداد اللي لسه ناقصهم ورق؟", i: "file-spreadsheet", id: "papers", k: "joiners papers documents owe missing new ورق ناقصهم الجداد جديد مستندات", p: "Hiring Docs Tracker", portal: null, seats: HIRING, section: "job", t: "Which joiners still owe papers?" },
  { admin: "/recruitment/manager-engagement", ar: "مين المديرين اللي مردوش على الـ CVs؟", i: "user-round", id: "mcv", k: "managers cv cvs answered not مديرين المديرين مردوش سي في رد", p: "Manager CV Engagement", portal: null, seats: HIRING, section: "job", t: "Which managers have not answered on their CVs?" },
  ...HIRING_QUESTIONS,
  ...RECORDS_QUESTIONS,
  ...TIME_QUESTIONS,
  ...PAY_QUESTIONS,
  // the CEO, and the seats report the hiring seat shares
  { admin: "/reports/vacancies", ar: "كام وظيفة فاضية، وفين؟", i: "map-pin", id: "vacc", k: "vacant seats where many vacancies كام وظيفه وظائف وظايف فاضيه فين شاغره الشواغر شواغر شاغر الاماكن اماكن فاضي فين الفاضيه", p: "Vacancies Report", portal: null, seats: [...CEO, ...HIRING], section: "job", t: "How many seats are vacant, and where?" },
  { admin: "/admin/marketing-requests/ceo-approvals", ar: "أنهي طلبات وافقت عليها والمالية لسه مصرفتهاش؟", i: "receipt-text", id: "unpaid", k: "requests approved finance paid not yet طلبات وافقت الماليه مصرفتهاش لسه صرف", p: "CEO Approvals", portal: null, seats: CEO, section: "job", t: "Which requests did I approve that Finance has not paid yet?" },
  { admin: "/admin/ceo-command-center", ar: "مين من المديرين إجازة النهارده؟", i: "calendar-days", id: "mgrleave", k: "managers leave today off مديرين المديرين اجازه النهارده", p: "CEO Command Center", portal: null, seats: CEO, section: "job", t: "Which managers are on leave today?" },
  { admin: "/retention/leaving", ar: "كام واحد ساب، وقعدوا قد إيه؟", i: "history", id: "left1", k: "people left year long stayed many كام ساب السنه قعدوا مده سابوا", p: "When People Leave", portal: null, seats: CEO, section: "job", t: "How many people left, and how long had they stayed?" },
  { admin: "/admin/phoenix-crm/potential-summary", ar: "كام عميل البوتنشال بتاعه صفر، لكل لاين؟", i: "pill", id: "zline", k: "rx zero صفر customers zero potential line many كام عميل بوتنشال البوتنشال صفر لاين", p: "Potential Summary", portal: null, seats: CEO, section: "job", t: "How many customers are at zero potential, by line?" },
  // the QPPV, and the two people of the Production Planner
  { admin: null, ar: "مين مضى على ورقة التدريب؟", i: "file-spreadsheet", id: "signed", k: "signed training sheet who people many مين مضي ورقه التدريب مضوا كام", p: "PV Training Evidence", portal: "/employee-portals/pv-training-evidence", seats: NAMED, section: "job", t: "Who has signed the training sheet?" },
  { admin: null, ar: "وريني ورقة التدريب الموقّعة بتاعة موظف.", i: "file-spreadsheet", id: "sheet", k: "signed training sheet show person employee ورقه التدريب الموقعه وريني موظف", p: "PV Training Evidence", portal: "/employee-portals/pv-training-evidence", seats: NAMED, section: "job", t: "Show me a person's signed training sheet." },
  { admin: "/admin/production-planning", ar: "أنهي خامة لازم تتطلب الأول وإمتى؟", i: "store", id: "order", k: "material order ordered first when خامه خامات تتطلب الاول امتي مواد", p: "Production Planner", portal: "/employee-portals/production-planning", seats: NAMED, section: "job", t: "Which material must be ordered first, and when?" },
  { admin: "/admin/production-planning", ar: "أنهي خامات قربت تنتهي صلاحيتها؟", i: "history", id: "lots", k: "lots lot expire expiry soon material تشغيلات تشغيله خامات تنتهي صلاحيتها قربت صلاحيه", p: "Production Planner", portal: "/employee-portals/production-planning", seats: NAMED, section: "job", t: "Which materials expire soon?" },
  // about the person asking
  { admin: "", ar: "إيه اللي اتغير من آخر مرة؟", i: "history", id: "news", k: "news new changed change since yesterday morning last time اخبار الاخبار الجديد جديد اتغير امبارح ايه", p: "Phoenix", portal: "", section: "mine", t: "What changed since last time?" },
  { admin: "/workspace/leave-management/vacation-request", ar: "باقي لي كام يوم إجازة؟", i: "calendar-days", id: "left", k: "اخد اخذ take طلب اطلب ينفع الجاي next leave left balance days annual vacation remaining رصيد رصيدي اجازات اجازه باقي كام يوم اجازاتي اجازتي فاضل فاضلي قد", p: "Request Vacation", portal: "/employee-portals/vacation-request", portalName: "Vacation Request", section: "mine", t: "How many leave days do I have left?" },
  { admin: "/workspace/leave-management/vacation-request", ar: "الإجازات الباقية بتترحل للسنة الجديدة؟", i: "history", id: "carry", k: "carry over carried roll rollover next new year expire lost keep unused leave days بتترحل يترحل ترحيل ترحل بترحل تترحل الجديده جديده سنه السنه بتضيع تضيع بتروح الباقي اجازات", p: "Request Vacation", portal: "/employee-portals/vacation-request", portalName: "Vacation Request", section: "typed", t: "Do unused leave days carry over to the new year?" },
  { admin: "/workspace/leave-management/vacation-report", ar: "طلب إجازتي مستني مين؟", i: "history", id: "reqw", k: "request sent status my leave waiting who طلب اجازتي مستني مين حاله", p: "Vacation Report", portal: "/employee-portals/vacation-report", section: "mine", t: "Who is my leave request waiting for?" },
  { admin: "/workspace/leave-management/vacation-request", ar: "إمتى الإجازة الرسمية الجاية؟", i: "calendar-days", id: "hol", k: "اخر السنه شركه year end راس official public holiday next eid feast اجازه رسميه الرسميه الجايه امتي عيد", p: "Official holidays", portal: "/employee-portals/vacation-request", section: "mine", t: "When is the next official holiday?" },
  { admin: "/workspace/deductions", ar: "عندي خصم الشهر ده؟", i: "receipt-text", id: "ded", k: "deduction deductions deducted why salary my month اتخصم اتخصملي مني عليا خصومات خصوماتي خصم خصمت مخصوم ليه الشهر عندي", p: "Deductions", portal: "/employee-portals/deductions", section: "mine", t: "Do I have a deduction this month?" },
  { admin: "/workspace/deductions", ar: "إيه الحاجات اللي بتتخصم عليها؟", i: "scale", id: "cause", k: "امتي يوم cause causes makes rule rules late lateness fingerprint absent short hours penalty deducted سبب اسباب قواعد بيخصم يخصم بتخصم بيتخصم يتخصم خصم تاخير متاخر اتاخرت بصمه غياب غبت ساعات", p: "Deductions", portal: "/employee-portals/deductions", section: "mine", t: "What can cause a deduction?" },
  { admin: "/admin/disputes", ar: "الـ HR رد بإيه على اعتراضي؟", i: "scale", id: "disp", k: "my dispute answer hr reply اعتراض اعتراضي رد اتش ار", p: "Dispute Center", portal: "/employee-portals/disputes", portalName: "My Disputes", section: "mine", t: "What did HR answer on my dispute?" },
  { admin: "/workspace/submit-expense", ar: "المصاريف بتاعتي اتوافق عليها؟", i: "receipt-text", id: "exp", k: "expense expenses claim approved outstation money trip مصاريف المصاريف بتاعتي اتوافق مأموريه", p: "Submit Expense", portal: "/employee-portals/expenses", portalName: "My Outstation Expenses", section: "mine", t: "Has my expense been approved?" },
  { admin: "/workspace/payslips", ar: "فين قسيمة المرتب بتاعتي؟", i: "receipt-text", id: "pay", k: "payslip salary pay slip where قسيمه المرتب مرتبي مفردات فين", p: "Payslips", portal: "/employee-portals/payslips", section: "mine", t: "Where is my payslip?" },
] as const satisfies readonly FinoLine[];

export type FinoQuestionId = (typeof FINO_QUESTIONS)[number]["id"];

/** The same list with every line's optional parts in its type (`seats`, `portalName`, `hrName`). */
export const FINO_LINES: ReadonlyArray<FinoLine & { id: FinoQuestionId }> = FINO_QUESTIONS;

/** The page's name as this person's own menu shows it. */
export const pageNameFor = (question: FinoLine, role: PhoenixRole, portal: boolean): string =>
  (portal ? question.portalName : role === "HR Resourcing" ? question.hrName : undefined) ?? question.p;

/** Answered in sales-sources.ts. */
export type FinoSalesQuestionId = Extract<FinoQuestionId, "best" | "close" | "dist" | "inc" | "needs" | "nocoach" | "pclose" | "slim" | "stock" | "survey" | "tar" | "tprob" | "trep" | "vacc" | "vacp" | "weeks">;
/** Answered in field-sources.ts. */
export type FinoFieldQuestionId = Extract<FinoQuestionId, "clsa" | "dlc" | "doc" | "far" | "freq" | "kpi" | "low" | "mycu" | "nval" | "nvis" | "place" | "plan" | "rank" | "rec" | "said" | "tleave" | "tpot" | "tvis" | "vis" | "zline" | "zreg" | "zrep">;
/** Answered in team-sources.ts. */
export type FinoTeamQuestionId = Extract<FinoQuestionId, "tcov" | "tfreq">;
/** Answered in closing-sources.ts. */
export type FinoClosingQuestionId = Extract<FinoQuestionId, "buy" | "count" | "dry" | "less" | "rach" | "sarea" | "smon" | "sprod" | "stopped">;
/** Answered in office-sources.ts. */
export type FinoOfficeQuestionId = Extract<FinoQuestionId, "allreq" | "dosum" | "dow" | "fstop" | "iv" | "leaving" | "left1" | "lots" | "mcv" | "mgrleave" | "mint" | "mreq" | "offers" | "order" | "owe" | "papers" | "recall" | "roi" | "scr" | "sheet" | "signed" | "trial" | "unpaid" | "wait">;

export function isFinoQuestionId(value: string): value is FinoQuestionId {
  return FINO_QUESTIONS.some((question) => question.id === value);
}
