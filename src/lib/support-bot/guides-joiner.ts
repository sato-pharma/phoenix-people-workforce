// Phoenix Support — three short guide pages for a new joiner (Phase 3: "three short guides for a new
// joiner"). Pure: no I/O.
//
// They are guide pages like any other: written from the screens' own code, their quoted names checked
// against those files by `tests/support-bot-guides.test.ts`, and 🔒 sent to nobody until the owner approved
// that exact text on the Guides tab. The label step may also offer one to anybody who asks where to start.
//
// What makes them a new joiner's is only WHO IS SENT THEM UNASKED (outreach.ts): somebody connected to the
// bot whose hire date is inside `SUPPORT_JOINER_DAYS`, one page a day, in the order of
// `SUPPORT_JOINER_GUIDE_KEYS`, each page once.
//
// They are kept short on purpose and say only what the menu's own code shows for every employee: the rows
// named here are the ones the portal menu prints for everybody (`employee-portal-layout.tsx` gives them no
// condition). The full steps of each task are the other pages' job, and each page says how to ask for them.

import type { SupportGuide } from "@/lib/support-bot/guides";

const page = (...lines: string[]) => lines.join("\n");

const PORTAL_MENU = "src/components/employee-portal/employee-portal-layout.tsx";

/** The order a new joiner is sent them in: one a day. */
export const SUPPORT_JOINER_GUIDE_KEYS = ["joiner_start", "joiner_leave", "joiner_help"] as const;

export const SUPPORT_GUIDES_JOINER: readonly SupportGuide[] = [
  {
    key: "joiner_start",
    audience: "New joiners",
    path: "/employee-portals",
    questions: "I am new; I just joined; where do I start in Phoenix; what is Phoenix; where do I find my record, my leave and my payslips in the menu; how is the menu arranged.",
    screens: [PORTAL_MENU],
    labels: ["My Workspace", "Employee 360", "Leaves Management", "Payroll", "Payslips"],
    title: {
      en: "Your first days on Phoenix",
      ar: "أيامك الأولى على فينيكس",
    },
    body: {
      en: page(
        "Welcome to Sato Pharma. Phoenix is where your work with the company is kept: your own record, your leave, your payslips and your requests.",
        "",
        "Where things are in the menu:",
        "1. “My Workspace” is where you start. “Employee 360” under it is your own record.",
        "2. “Leaves Management” is where you ask for leave and see your balance.",
        "3. “Payroll” holds “Payslips”.",
        "",
        "What you see in the menu depends on your job, so a colleague may have rows that you do not.",
        "",
        "Open Phoenix here: {link}",
      ),
      ar: page(
        "أهلاً بك في ساتو فارما. فينيكس هو المكان الذي يُحفظ فيه عملك مع الشركة: بياناتك، إجازاتك، قسائم راتبك وطلباتك.",
        "",
        "أين تجد كل شيء في القائمة:",
        "١. «My Workspace» هو نقطة البداية. و«Employee 360» تحته هو ملفك الخاص.",
        "٢. «Leaves Management» هو المكان الذي تطلب منه الإجازة وترى رصيدك.",
        "٣. «Payroll» يحتوي على «Payslips»، أي قسائم راتبك.",
        "",
        "ما تراه في القائمة يعتمد على وظيفتك، فقد تظهر لزميلك صفوف لا تظهر لك.",
        "",
        "افتح فينيكس من هنا: {link}",
      ),
    },
  },
  {
    key: "joiner_leave",
    audience: "New joiners",
    path: "/employee-portals/vacation-request",
    questions: "I am new, how do I take a day off; my first leave request; where do I ask for leave as a new employee; where do I see what happened to my leave request.",
    screens: [PORTAL_MENU],
    labels: ["Leaves Management", "Vacation Request", "Vacation Report"],
    title: {
      en: "Your first leave request",
      ar: "أول طلب إجازة لك",
    },
    body: {
      en: page(
        "Leave is asked for in Phoenix.",
        "",
        "1. In the menu, open “Leaves Management”, then “Vacation Request”.",
        "2. Fill in the request and send it. It goes to your manager for approval.",
        "3. To see where it stands, open “Vacation Report” under “Leaves Management”.",
        "",
        "If a request comes back to you for a change, open it, make the change and send it again. It does not move until you do.",
        "",
        "For the full steps, ask me: how do I ask for leave.",
        "",
        "Open it here: {link}",
      ),
      ar: page(
        "طلب الإجازة يكون من فينيكس.",
        "",
        "١. من القائمة افتح «Leaves Management» ثم «Vacation Request».",
        "٢. املأ الطلب وأرسله. يذهب الطلب إلى مديرك للموافقة.",
        "٣. لتعرف أين وصل طلبك، افتح «Vacation Report» تحت «Leaves Management».",
        "",
        "إذا أُعيد إليك الطلب لتعديله، افتحه وأجرِ التعديل ثم أرسله مرة أخرى. الطلب لا يتحرك حتى تفعل ذلك.",
        "",
        "لمعرفة الخطوات كاملة اسألني: كيف أطلب إجازة.",
        "",
        "افتحه من هنا: {link}",
      ),
    },
  },
  {
    key: "joiner_help",
    audience: "New joiners",
    path: "/login",
    questions: "I am new and something does not work; who do I ask for help with Phoenix; what can Phoenix Support do for me; I am new and cannot sign in.",
    screens: ["src/components/auth/premium-login-page.tsx"],
    labels: ["Set or reset my password"],
    title: {
      en: "When something does not work",
      ar: "عندما لا يعمل شيء",
    },
    body: {
      en: page(
        "1. If you cannot sign in, press “Set or reset my password” on the sign-in page. Phoenix emails a code to your Sato work email. Type the code and your password only on the Phoenix page; never send them to this chat or to anyone.",
        "2. For anything else, write to me in your own words, in Arabic or in English. You can also send a voice note or a screenshot.",
        "3. What I cannot solve I pass to Omar Gawish with everything you told me, so you do not explain it twice. The answer reaches you in this chat.",
        "",
        "The sign-in page: {link}",
      ),
      ar: page(
        "١. إذا لم تستطع تسجيل الدخول، اضغط «Set or reset my password» في صفحة تسجيل الدخول. يرسل فينيكس رمزاً إلى بريدك الإلكتروني في ساتو. اكتب الرمز وكلمة المرور على صفحة فينيكس فقط؛ لا ترسلهما أبداً في هذه المحادثة أو لأي شخص.",
        "٢. لأي شيء آخر، راسلني بكلماتك، بالعربية أو بالإنجليزية. ويمكنك إرسال رسالة صوتية أو لقطة شاشة.",
        "٣. ما لا أستطيع حله أحوّله إلى عمر جاويش بكل ما أخبرتني به، فلا تحتاج إلى شرحه مرتين. يصلك الرد في هذه المحادثة.",
        "",
        "صفحة تسجيل الدخول: {link}",
      ),
    },
  },
];
