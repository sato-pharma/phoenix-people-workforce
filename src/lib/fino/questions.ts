/**
 * The questions Fino can answer, in the order he offers them. Data only: who may ask one, and where its answer comes
 * from, is src/lib/fino/service.ts. Every question the menu offers is answered from the page it names, by that page's
 * own function. No AI: `k` is the list of other words that find the question.
 */
import type { FinoQuestion } from "./types.ts";

export const FINO_QUESTIONS = [
  // the HR Manager
  { ar: "إيه اللي مستني موافقتي؟", href: "/admin/approvals/vacation", i: "inbox", id: "inb", k: "waiting approval approve requests inbox leave me excuse plan مستني موافقتي موافقه طلبات طلب اوافق", p: "Leave Approvals", section: "job", t: "What is waiting for my approval?" },
  { ar: "مين إجازة النهارده؟", href: "/admin/vacation-report", i: "calendar-days", id: "off", k: "who leave off today vacation absent اجازه اجازات النهارده مين غايب", p: "Company Vacations", section: "job", t: "Who is on leave today?" },
  { ar: "مين من الفيلد ملوش تسجيل النهارده؟", href: "/admin/field-absence", i: "circle-help", id: "norec", k: "record recorded today nothing missing who field absent سجل مسجلش تسجيل النهارده مين غايب الفيلد", p: "Field Absence Calendar", section: "job", t: "Who in the field has no record today?" },
  { ar: "إيه الاعتراضات اللي مستنية رد؟", href: "/admin/deductions?tab=disputes", i: "scale", id: "disputes", k: "dispute disputes deduction open answer waiting اعتراض اعتراضات خصم مستني رد مفتوح", p: "Deduction Disputes", section: "job", t: "Which deduction disputes are waiting for an answer?" },
  { ar: "مين فترة اختباره بتخلص خلال 30 يوم؟", href: "/probation", i: "history", id: "prob", k: "probation ends end days next decision اختبار اختباره فتره بتخلص يوم قرار", p: "Probation Cases", section: "job", t: "Whose probation ends in the next 30 days?" },
  { ar: "مين عقده ميعاد تجديده قرب؟", href: "/contracts", i: "history", id: "contract", k: "contract contracts ends soon renewal renew manager opinion عقد عقده قرب يخلص تجديد راي المدير", p: "Contract Renewal", section: "job", t: "Whose contract is due for renewal soon?" },
  { ar: "مين انضم ومين ساب الشهر ده؟", href: "/retention/leaving", i: "user-round", id: "join", k: "joined left join people month hired resigned leavers new انضم ساب استقال الشهر كام جديد مشي", p: "When People Leave", section: "job", t: "Who joined and who left this month?" },
  { ar: "مين ناقصه بيانات البنك أو التأمينات؟", href: "/employees/record-gaps", i: "id-card", id: "gaps", k: "bank insurance details missing account medical social number بنك البنك التأمينات تامينات ناقصه بيانات حساب طبي", p: "Record Gaps", section: "job", t: "Who has bank or insurance details missing?" },
  { ar: "اللي مشي لسه معاه إيه: لابتوب ولا تابلت ولا موبايل؟", href: "/devices", i: "tablet-smartphone", id: "holds", k: "leaver left hold holds laptop tablet phone device custody ماشي مشي معاه لابتوب تابلت موبايل عهده جهاز", p: "Device Custody", section: "job", t: "What do people who left still hold?" },
  // about the person asking
  { ar: "إيه اللي اتغير من آخر مرة؟", href: "", i: "history", id: "news", k: "news new changed change since yesterday morning last time اخبار الاخبار الجديد جديد اتغير امبارح ايه", p: "Phoenix", section: "mine", t: "What changed since last time?" },
  { ar: "باقي لي كام يوم إجازة؟", href: "/workspace/leave-management/vacation-request", i: "calendar-days", id: "left", k: "leave left balance days annual vacation remaining رصيد اجازات اجازه باقي كام يوم", p: "Vacation Request", section: "mine", t: "How many leave days do I have left?" },
  { ar: "طلب إجازتي مستني مين؟", href: "/workspace/leave-management/vacation-report", i: "history", id: "reqw", k: "request sent status my leave waiting who طلب اجازتي مستني مين حاله", p: "Vacation Report", section: "mine", t: "Who is my leave request waiting for?" },
  { ar: "إمتى الإجازة الرسمية الجاية؟", href: "/workspace/leave-management/vacation-request", i: "calendar-days", id: "hol", k: "official public holiday next eid feast اجازه رسميه الرسميه الجايه امتي عيد", p: "Official holidays", section: "mine", t: "When is the next official holiday?" },
  { ar: "عندي خصم الشهر ده؟", href: "/workspace/deductions", i: "receipt-text", id: "ded", k: "deduction deducted why salary my month خصم خصمت مخصوم ليه الشهر عندي", p: "Deductions", section: "mine", t: "Do I have a deduction this month?" },
  { ar: "الـ HR رد بإيه على اعتراضي؟", href: "/admin/disputes", i: "scale", id: "disp", k: "my dispute answer hr reply اعتراض اعتراضي رد اتش ار", p: "Dispute Center", section: "mine", t: "What did HR answer on my dispute?" },
  { ar: "المصاريف بتاعتي اتوافق عليها؟", href: "/workspace/submit-expense", i: "receipt-text", id: "exp", k: "expense expenses claim approved outstation money trip مصاريف المصاريف بتاعتي اتوافق مأموريه", p: "Submit Expense", section: "mine", t: "Has my expense been approved?" },
  { ar: "فين قسيمة المرتب بتاعتي؟", href: "/workspace/payslips", i: "receipt-text", id: "pay", k: "payslip salary pay slip where قسيمه المرتب مرتبي مفردات فين", p: "Payslips", section: "mine", t: "Where is my payslip?" },
] as const satisfies readonly FinoQuestion[];

export type FinoQuestionId = (typeof FINO_QUESTIONS)[number]["id"];

export function isFinoQuestionId(value: string): value is FinoQuestionId {
  return FINO_QUESTIONS.some((question) => question.id === value);
}
