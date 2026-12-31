// Phoenix Support — the guide pages for the everyday tasks every employee has in the portal. Pure: no I/O.
//
// Seven pages: asking for a two-hour excuse, reading your own Employee 360 record, your business card,
// your email signature, your Sato email on your phone, sending HR a support request, and your own
// fingerprint attendance.
//
// Each page was written from the screen's own code, and quotes its buttons, tabs and fields exactly as
// that code prints them (`labels`), from the files in `screens`:
//   - excuses: `app/employee-portals/excuses/page.tsx` and `src/components/employee-portal/employee-excuses-workspace.tsx`
//     (the rules are `src/lib/excuses/service.ts`: two hours, morning or afternoon, a monthly allowance that a
//     rejected request does not use, the direct manager decides, a return carries the manager's reply). The
//     menu row follows `showExcusesTab` in `src/lib/employee-portal/navigation.ts`: never a District or
//     Regional Manager, and no medical rep;
//   - Employee 360: `app/employee-portals/employee-360/page.tsx`, `src/components/employee-360/employee-360-view.tsx`
//     (the facts at the top, the chapters, the Personnel chapter's leave), `period-filter.tsx` and the presets in
//     `src/lib/employee-360/period.ts`. The page names only the facts at the top, the period and the leave
//     line: no figure, no sales, no pay, and nothing of the field-work chapter;
//   - business cards: `app/employee-portals/business-cards/page.tsx`, `src/components/business-cards/employee-business-card.tsx`
//     and the request statuses in `src/lib/business-cards/request-types.ts`;
//   - email signature: `app/employee-portals/email-signature/page.tsx` and
//     `src/components/email-signature/email-signature-maker.tsx` (the four mail apps are its own step lists);
//   - Sato email on a phone (26 Dec 2026): the one page about apps that are not ours, so its steps are
//     Turbify's own help pages (the Yahoo Mail app, iPhone Mail, Gmail, Outlook, Android, "Manage app
//     passwords"). Another company's buttons are written WITHOUT quotation marks: a quoted name is one this
//     repository can check. The two server names are quoted, because `src/lib/personal-mailbox/rules.ts`
//     holds them, and the ports are held to it by the test. Yahoo's app comes first: it takes the mailbox's
//     own password, so there is no app password to outlive a change of password. "My email" is in
//     `internal-messages-panel.tsx`;
//   - Request Support: `app/employee-portals/contact-hr-support/page.tsx` and
//     `src/components/employee-portal/contact-hr-support-page.tsx`. The page does not mention the attachment
//     box: the form sends HR only each file's name and size, never the file, so it would promise a document
//     HR never receives;
//   - Attendance Analytics: `app/employee-portals/fingerprint-analytics/page.tsx`,
//     `src/components/employee-portal/fingerprint-analytics.tsx` and the "No record" day in
//     `src/lib/attendance/attendance-day-display.ts`. The page explains the person's own punches only — not
//     the policy card above them, and not the manager's picker;
//   - the menu rows: `src/components/employee-portal/employee-portal-layout.tsx`.
//
// The portal home (Command Center) has no page: it is a different dashboard for each role, so one page
// could not describe it truly.
//
// A page never names a figure of anybody's pay, never asks for a secret in the chat, and never describes
// how anybody's work is checked. A page reaches nobody until the owner approved its text.

import type { SupportGuide } from "@/lib/support-bot/guides";

const page = (...lines: string[]) => lines.join("\n");

const PORTAL_MENU = "src/components/employee-portal/employee-portal-layout.tsx";

export const SUPPORT_GUIDES_EVERYDAY: readonly SupportGuide[] = [
  {
    key: "excuse_request",
    audience: "Head Office employees, and the National Sales, Product, Group Product, Marketing and Training Managers (never District or Regional Managers)",
    path: "/employee-portals/excuses",
    questions:
      "How do I ask for a two-hour excuse or permission (Arabic izn, ezn: izn saateen is two hours, never a leave day) to come late or leave early; morning or afternoon excuse; how many excuses a month; was my excuse approved, returned or rejected; I cannot find Excuses.",
    screens: [
      PORTAL_MENU,
      "app/employee-portals/excuses/page.tsx",
      "src/components/employee-portal/employee-excuses-workspace.tsx",
    ],
    labels: [
      "Leaves Management",
      "Excuses",
      "Monthly limit",
      "Used",
      "Pending",
      "Remaining",
      "New Excuse",
      "Date",
      "Excuse type",
      "Morning excuse",
      "Afternoon excuse",
      "Submit request",
      "History",
      "Approved",
      "Rejected",
      "Returned to employee",
      "Decision",
      "Edit and resubmit",
      "Resubmit request",
    ],
    title: {
      en: "Request a two-hour excuse",
      ar: "طلب إذن لمدة ساعتين",
    },
    body: {
      en: page(
        "1. In the menu, open “Leaves Management”, then “Excuses”.",
        "2. The cards at the top are for this month: “Monthly limit” is how many excuses you may take, “Used” counts the approved ones, “Pending” the ones waiting for your manager, and “Remaining” what is left.",
        "3. On the “New Excuse” tab, choose the day in “Date”. A day that has already passed cannot be sent.",
        "4. Under “Excuse type”, choose “Morning excuse” or “Afternoon excuse”. Each excuse covers two hours.",
        "5. Press “Submit request”. The request goes to your direct manager, who answers it.",
        "6. Open the “History” tab to see every request and its status: “Pending”, “Approved”, “Rejected” or “Returned to employee”. Under “Decision” you see when your manager answered, and their comment.",
        "",
        "Good to know:",
        "• A rejected request does not count against your monthly limit.",
        "• When “Remaining” reaches zero, the form does not send another excuse this month.",
        "• If your manager returns a request, they write you a reply. Press “Edit and resubmit” beside it, change the date or the type if needed, then press “Resubmit request”.",
        "",
        "Open it here: {link}",
      ),
      ar: page(
        "١. من القائمة افتح «Leaves Management» ثم «Excuses».",
        "٢. البطاقات في الأعلى تخص الشهر الحالي: «Monthly limit» هو عدد الأذونات المسموح لك بها، و«Used» الأذونات التي تمت الموافقة عليها، و«Pending» التي تنتظر رد مديرك، و«Remaining» ما تبقى لك.",
        "٣. في تبويب «New Excuse» اختر اليوم في «Date». لا يمكن إرسال إذن ليوم مضى.",
        "٤. تحت «Excuse type» اختر «Morning excuse» أو «Afternoon excuse». مدة كل إذن ساعتان.",
        "٥. اضغط «Submit request». يذهب الطلب إلى مديرك المباشر، وهو من يرد عليه.",
        "٦. افتح تبويب «History» لترى كل طلباتك وحالة كل طلب: «Pending» أو «Approved» أو «Rejected» أو «Returned to employee». وتحت «Decision» ترى وقت رد مديرك وتعليقه.",
        "",
        "معلومات تهمك:",
        "• الطلب المرفوض لا يُحسب من حدك الشهري.",
        "• عندما يصل «Remaining» إلى صفر، لا يرسل النموذج إذناً آخر في هذا الشهر.",
        "• إذا أعاد مديرك الطلب إليك فإنه يكتب لك رداً. اضغط «Edit and resubmit» بجواره، وعدّل التاريخ أو النوع إذا لزم، ثم اضغط «Resubmit request».",
        "",
        "افتحها من هنا: {link}",
      ),
    },
  },
  {
    key: "my_record",
    audience: "Every employee (the report itself is for the field force)",
    path: "/employee-portals/employee-360",
    questions:
      "Where do I see my own record or profile in Phoenix; my HR ID, line, area, who I report to, how long I have worked here (tenure); what is Employee 360; my leave on my record; Employee 360 says not covered; a detail on my record is wrong.",
    screens: [
      PORTAL_MENU,
      "app/employee-portals/employee-360/page.tsx",
      "src/components/employee-360/employee-360-view.tsx",
      "src/components/employee-360/period-filter.tsx",
      "src/lib/employee-360/period.ts",
    ],
    labels: [
      "My Workspace",
      "Employee 360",
      "Select Employee",
      "HR ID",
      "Line",
      "Area",
      "Reports to",
      "Tenure",
      "Reporting period",
      "This month",
      "Last 30 days",
      "Year to date",
      "Apply",
      "Personnel",
      "Annual leave available",
      "Not covered by Employee 360",
      "Other",
      "Request Support",
    ],
    title: {
      en: "Your own record: Employee 360",
      ar: "ملفك في Employee 360",
    },
    body: {
      en: page(
        "1. In the menu, open “My Workspace”, then “Employee 360”.",
        "2. If you have a team, the page opens on “Select Employee”. Press your own name to open your own record.",
        "3. At the top are your name and job title, then “HR ID”, “Line”, “Area”, “Reports to” (your manager) and “Tenure” (how long you have worked at Sato Pharma).",
        "4. Under “Reporting period”, choose the time the report covers, such as “This month”, “Last 30 days” or “Year to date”, or pick two dates and press “Apply”. It opens on “Year to date”.",
        "5. Under the facts, a numbered list of chapters takes you to each part of the report. The “Personnel” chapter, when it is on your record, shows “Annual leave available” (the annual leave you can request today) and your latest leave requests.",
        "",
        "Good to know:",
        "• Employee 360 is a report for the field force: Medical Reps, District, Regional and National Sales Managers, Product and Group Product Managers, and Training Managers. For other jobs there is no report of your own, and you may see “Not covered by Employee 360”.",
        "• If a fact at the top is wrong, ask HR to correct your record: in the menu, open “Other”, then “Request Support”.",
        "",
        "Open it here: {link}",
      ),
      ar: page(
        "١. من القائمة افتح «My Workspace» ثم «Employee 360».",
        "٢. إذا كان لديك فريق، تفتح الصفحة على «Select Employee». اضغط اسمك أنت لتفتح ملفك.",
        "٣. في الأعلى اسمك ومسماك الوظيفي، ثم «HR ID» و«Line» و«Area» و«Reports to» (مديرك) و«Tenure» (مدة عملك في ساتو فارما).",
        "٤. تحت «Reporting period» اختر الفترة التي يغطيها التقرير، مثل «This month» أو «Last 30 days» أو «Year to date»، أو اختر تاريخين واضغط «Apply». الصفحة تفتح على «Year to date».",
        "٥. تحت هذه البيانات قائمة مرقمة بالفصول تنقلك إلى كل جزء من التقرير. فصل «Personnel»، إذا ظهر في ملفك، يعرض «Annual leave available» (الإجازة السنوية التي يمكنك طلبها اليوم) وآخر طلبات إجازتك.",
        "",
        "معلومات تهمك:",
        "• تقرير Employee 360 مخصص للقوة الميدانية: المندوبين الطبيين، ومديري المناطق والأقاليم ومدير المبيعات القومي، ومديري المنتجات ومديري مجموعات المنتجات، ومديري التدريب. لغير هذه الوظائف لا يوجد تقرير خاص بك، وقد تظهر لك عبارة «Not covered by Employee 360».",
        "• إذا كانت إحدى البيانات في الأعلى خاطئة، اطلب من الموارد البشرية تصحيح ملفك: من القائمة افتح «Other» ثم «Request Support».",
        "",
        "افتحها من هنا: {link}",
      ),
    },
  },
  {
    key: "business_card",
    audience: "Every employee",
    path: "/employee-portals/business-cards",
    questions:
      "How do I get or print my business card; download my business card; change the name or mobile number on my card; ask HR to print business cards; where is my business card request; my job title or email on the card is wrong.",
    screens: [
      PORTAL_MENU,
      "app/employee-portals/business-cards/page.tsx",
      "src/components/business-cards/employee-business-card.tsx",
      "src/lib/business-cards/request-types.ts",
    ],
    labels: [
      "Social",
      "Business Cards",
      "Name",
      "Mobile number",
      "Update preview",
      "Download printable PDF",
      "Note to HR (optional)",
      "Request business cards from HR",
      "Your requests",
      "Pending",
      "In Progress",
      "Printed",
      "Cancelled",
    ],
    title: {
      en: "Your business card",
      ar: "بطاقة العمل الخاصة بك",
    },
    body: {
      en: page(
        "1. In the menu, open “Social”, then “Business Cards”.",
        "2. Your card is shown front and back, the same card HR prints.",
        "3. You can correct two lines: “Name” and “Mobile number”. The card redraws by itself a moment after you stop typing, or at once when you press “Update preview”.",
        "4. Your job title, line, email and the company details come from your record, and only HR can change them.",
        "5. To print it yourself, press “Download printable PDF”.",
        "6. To have HR print it, write anything they should know in “Note to HR (optional)”, such as how many cards you need. Then press “Request business cards from HR”. HR is told straight away.",
        "7. Your requests are listed under “Your requests”, each with where it stands: “Pending”, “In Progress”, “Printed” or “Cancelled”.",
        "",
        "Good to know:",
        "• The name and number you send with your request are the ones HR prints.",
        "• If your job title, line or email is wrong on the card, ask HR to correct your record.",
        "",
        "Open it here: {link}",
      ),
      ar: page(
        "١. من القائمة افتح «Social» ثم «Business Cards».",
        "٢. تظهر بطاقتك من الوجهين، وهي نفس البطاقة التي تطبعها الموارد البشرية.",
        "٣. يمكنك تصحيح سطرين: «Name» و«Mobile number». تتجدد البطاقة وحدها بعد لحظة من توقفك عن الكتابة، أو فوراً عندما تضغط «Update preview».",
        "٤. مسماك الوظيفي والخط والبريد الإلكتروني وبيانات الشركة تأتي من ملفك، ولا يغيرها إلا الموارد البشرية.",
        "٥. لتطبعها بنفسك اضغط «Download printable PDF».",
        "٦. لتطبعها لك الموارد البشرية، اكتب ما يلزمهم معرفته في «Note to HR (optional)»، مثل عدد البطاقات التي تحتاجها. ثم اضغط «Request business cards from HR». يصل الإشعار إلى الموارد البشرية فوراً.",
        "٧. طلباتك تظهر تحت «Your requests»، ومع كل طلب حالته: «Pending» أو «In Progress» أو «Printed» أو «Cancelled».",
        "",
        "معلومات تهمك:",
        "• الاسم والرقم اللذان ترسلهما مع طلبك هما ما تطبعه الموارد البشرية.",
        "• إذا كان مسماك الوظيفي أو الخط أو البريد الإلكتروني خاطئاً على البطاقة، اطلب من الموارد البشرية تصحيح ملفك.",
        "",
        "افتحها من هنا: {link}",
      ),
    },
  },
  {
    key: "email_signature",
    audience: "Every employee",
    path: "/employee-portals/email-signature",
    questions:
      "How do I get or add my email signature; the company signature with the Sato and Phoenix logos; add the signature to Gmail, Outlook or Apple Mail; copy my signature; the signature will not copy; my name or title in the signature is wrong.",
    screens: [
      PORTAL_MENU,
      "app/employee-portals/email-signature/page.tsx",
      "src/components/email-signature/email-signature-maker.tsx",
    ],
    labels: [
      "Social",
      "Email Signature",
      "Your signature",
      "Copy my signature",
      "Copied — now paste it",
      "How to add it",
      "Gmail",
      "Outlook on the web and the new Outlook",
      "Outlook for Windows (the classic app)",
      "Apple Mail",
    ],
    title: {
      en: "Your email signature",
      ar: "توقيع بريدك الإلكتروني",
    },
    body: {
      en: page(
        "1. In the menu, open “Social”, then “Email Signature”.",
        "2. Under “Your signature” you see your Sato Pharma and Phoenix signature, made from your own record.",
        "3. Press “Copy my signature”. The button then reads “Copied — now paste it”.",
        "4. Under “How to add it”, follow the steps for the app you send emails from: “Gmail”, “Outlook on the web and the new Outlook”, “Outlook for Windows (the classic app)” or “Apple Mail”. Each one shows where the signature box is. Paste it there with Ctrl + V (Cmd + V in Apple Mail).",
        "",
        "Good to know:",
        "• The signature is one picture, so it stays whole: removing any part of it removes all of it.",
        "• Everything on it comes from your record. When HR corrects your record, your emails show the change by themselves.",
        "• If your browser will not copy it, click the signature once, press Ctrl + C, and paste as usual.",
        "• If some letters of your name are not English letters, the picture leaves them out. Ask HR to write them in English letters on your record.",
        "",
        "Open it here: {link}",
      ),
      ar: page(
        "١. من القائمة افتح «Social» ثم «Email Signature».",
        "٢. تحت «Your signature» ترى توقيعك باسم ساتو فارما وفينيكس، مأخوذاً من ملفك.",
        "٣. اضغط «Copy my signature». بعدها يتغير الزر إلى «Copied — now paste it».",
        "٤. تحت «How to add it» اتبع خطوات البرنامج الذي ترسل منه بريدك: «Gmail» أو «Outlook on the web and the new Outlook» أو «Outlook for Windows (the classic app)» أو «Apple Mail». كل منها يوضح مكان خانة التوقيع. الصق التوقيع فيها بـ Ctrl + V (أو Cmd + V في Apple Mail).",
        "",
        "معلومات تهمك:",
        "• التوقيع صورة واحدة، لذلك يبقى كاملاً: حذف أي جزء منه يحذفه كله.",
        "• كل ما فيه يأتي من ملفك. عندما تصحح الموارد البشرية ملفك، يظهر التصحيح في رسائلك من نفسه.",
        "• إذا رفض المتصفح النسخ، اضغط على التوقيع مرة واحدة، ثم Ctrl + C، والصقه كالمعتاد.",
        "• إذا كانت بعض حروف اسمك ليست حروفاً إنجليزية، فإن الصورة تتركها. اطلب من الموارد البشرية كتابتها بحروف إنجليزية في ملفك.",
        "",
        "افتحها من هنا: {link}",
      ),
    },
  },
  {
    key: "email_on_phone",
    audience: "Every employee",
    path: null,
    questions:
      "How do I set up or add my Sato work email on my phone, iPhone or Android; which mail app do I use; the Yahoo Mail app; the IMAP and SMTP server settings and ports; an app password for the mail app; my phone receives my work emails but cannot send them.",
    screens: [
      "src/lib/personal-mailbox/rules.ts",
      PORTAL_MENU,
      "src/components/layout/internal-messages-panel.tsx",
    ],
    labels: ["imap.mail.yahoo.com", "smtp.bizmail.yahoo.com", "Messages", "My email"],
    title: {
      en: "Your Sato email on your phone",
      ar: "بريد Sato على هاتفك",
    },
    body: {
      en: page(
        "You can read and send your Sato email on any phone, iPhone or Android. Start with the first way: it is the easier one.",
        "Type your passwords only in the app or on the email page itself. Never send one to this chat or to anyone.",
        "",
        "The easy way: the Yahoo Mail app (Sato email runs on Yahoo)",
        "1. Install Yahoo Mail from the App Store or Google Play, then open it.",
        "2. Tap Sign in with Yahoo. If you already use the app for another email, tap the menu icon, then Manage accounts, then Add account.",
        "3. Type your full Sato email, then tap Next.",
        "4. A business email page opens. Type your Sato email password, not your Phoenix password, then tap Sign in.",
        "",
        "The other way: iPhone Mail, Gmail, Outlook, or the Email app on Android",
        "Your usual password does not work in these. You first make an app password: a second password, for that app alone.",
        "1. On your phone, open https://mail.turbify.com/accountinfo and sign in. Tap Manage your account, then Manage App Passwords.",
        "2. Choose Other and name it after your phone. Tap Generate, then copy the password it shows.",
        "3. Add the account in the app you use:",
        "• iPhone Mail: open Settings, Apps, Mail, Mail Accounts, Add Account, Other (not Yahoo), Add Mail Account.",
        "• Gmail: tap your profile picture, then Add another account, then Other (IMAP).",
        "• Outlook: type your Sato email. If a Yahoo page opens, tap Not Yahoo. Then choose IMAP.",
        "• Email on Android: open its Settings, Add account, Others, Manual setup, IMAP account.",
        "4. Fill in the two servers. In both, the user name is your full Sato email and the password is the app password.",
        "• Incoming: “imap.mail.yahoo.com”, port 993, SSL on.",
        "• Outgoing: “smtp.bizmail.yahoo.com”, port 465, SSL on.",
        "",
        "Good to know:",
        "• If emails reach you but yours do not go out, the outgoing server is not written exactly as above.",
        "• The Yahoo Mail app refuses your password? Try it on https://mail.turbify.com first. If you forgot it, tap Forgot password on that page. If it opens your email there and still not in the app, use the other way.",
        "• Leave any app password that is already there. One of them may be what connects “My email” in Phoenix. You can read your Sato email there too: tap the inbox icon at the top, then “Messages”, then “My email”.",
        "• Lost your phone? Change your email password. If that phone used an app password, remove it as well, because changing the email password does not stop it.",
        "• Still stuck? Tell me which step you reached. A screenshot helps.",
      ),
      ar: page(
        "يمكنك قراءة بريد Sato والإرسال منه على أي هاتف، آيفون أو أندرويد. ابدأ بالطريقة الأولى، فهي الأسهل.",
        "كلمات المرور تكتبها فقط في التطبيق أو في صفحة البريد نفسها. لا ترسلها أبداً في هذه المحادثة ولا لأي شخص.",
        "",
        "الطريقة السهلة: تطبيق Yahoo Mail (بريد Sato يعمل على Yahoo)",
        "١. ثبّت تطبيق Yahoo Mail من App Store أو Google Play، ثم افتحه.",
        "٢. اضغط Sign in with Yahoo. إذا كنت تستخدم التطبيق لبريد آخر، اضغط أيقونة القائمة، ثم Manage accounts، ثم Add account.",
        "٣. اكتب بريد Sato الخاص بك كاملاً، ثم اضغط Next.",
        "٤. تفتح صفحة بريد العمل. اكتب كلمة مرور بريد Sato، وليس كلمة مرور فينيكس، ثم اضغط Sign in.",
        "",
        "الطريقة الأخرى: برنامج Mail على آيفون، أو Gmail، أو Outlook، أو برنامج Email على أندرويد",
        "كلمة المرور المعتادة لا تعمل في هذه البرامج. تنشئ أولاً App Password، وهي كلمة مرور ثانية لهذا البرنامج وحده.",
        "١. من هاتفك افتح https://mail.turbify.com/accountinfo وسجّل الدخول. اضغط Manage your account، ثم Manage App Passwords.",
        "٢. اختر Other واكتب اسم هاتفك. اضغط Generate، ثم انسخ كلمة المرور التي تظهر.",
        "٣. أضف الحساب في البرنامج الذي تستخدمه:",
        "• آيفون: افتح Settings ثم Apps ثم Mail ثم Mail Accounts ثم Add Account ثم Other (وليس Yahoo) ثم Add Mail Account.",
        "• في Gmail: اضغط صورة حسابك، ثم Add another account، ثم Other (IMAP).",
        "• في Outlook: اكتب بريد Sato. إذا فتحت صفحة Yahoo اضغط Not Yahoo، ثم اختر IMAP.",
        "• برنامج Email على أندرويد: افتح إعداداته، ثم Add account ثم Others ثم Manual setup ثم IMAP account.",
        "٤. املأ بيانات الخادمين. في الاثنين اسم المستخدم هو بريد Sato كاملاً، وكلمة المرور هي الـ App Password.",
        "• الوارد: «imap.mail.yahoo.com»، المنفذ 993، مع تشغيل SSL.",
        "• الصادر: «smtp.bizmail.yahoo.com»، المنفذ 465، مع تشغيل SSL.",
        "",
        "معلومات تهمك:",
        "• إذا كانت الرسائل تصلك ولا تخرج رسائلك، فالخادم الصادر ليس مكتوباً كما هو أعلاه بالضبط.",
        "• رفض تطبيق Yahoo Mail كلمة مرورك؟ جرّبها أولاً على https://mail.turbify.com وإذا نسيتها اضغط Forgot password في تلك الصفحة. وإذا فتحت بريدك في الصفحة ولم تفتحه في التطبيق، فاستخدم الطريقة الأخرى.",
        "• اترك أي App Password موجودة من قبل. قد تكون إحداها هي التي تربط «My email» في فينيكس. ويمكنك قراءة بريد Sato من فينيكس أيضاً: اضغط أيقونة صندوق الوارد في الأعلى، ثم «Messages»، ثم «My email».",
        "• فقدت هاتفك؟ غيّر كلمة مرور بريدك. وإذا كان الهاتف يستخدم App Password فاحذفها أيضاً، لأن تغيير كلمة مرور البريد لا يوقفها.",
        "• ما زالت هناك مشكلة؟ أخبرني عند أي خطوة توقفت. لقطة الشاشة تساعد.",
      ),
    },
  },
  {
    key: "hr_support_request",
    audience: "Every employee",
    path: "/employee-portals/contact-hr-support",
    questions:
      "How do I contact HR or ask HR for help; I need to send or give something to HR; send HR a request, a paper or a complaint; a question about my payslip, a document or letter, changing my profile details, a leave dispute or a system problem; where do I follow my HR request.",
    screens: [
      PORTAL_MENU,
      "app/employee-portals/contact-hr-support/page.tsx",
      "src/components/employee-portal/contact-hr-support-page.tsx",
    ],
    labels: [
      "Other",
      "Request Support",
      "Category",
      "Payslip & Earnings",
      "System Issue",
      "HR Request",
      "HR Request type",
      "Profile change",
      "Document request",
      "Policy clarification",
      "Leave dispute",
      "Subject",
      "Description",
      "Submit Request",
      "Recent Requests",
      "Pending",
      "In Progress",
      "Resolved",
      "Open",
      "Sent",
    ],
    title: {
      en: "Ask HR for help (Request Support)",
      ar: "طلب مساعدة من الموارد البشرية",
    },
    body: {
      en: page(
        "1. In the menu, open “Other”, then “Request Support”.",
        "2. Under “Category”, choose “Payslip & Earnings”, “System Issue”, “HR Request” or “Other”.",
        "3. For “HR Request”, also choose the “HR Request type”: “Profile change”, “Document request”, “Policy clarification” or “Leave dispute”.",
        "4. Write a short “Subject”, then explain what you need in “Description”.",
        "5. Press “Submit Request”. HR is alerted in Phoenix, by email and on Telegram.",
        "6. Follow it under “Recent Requests”: its status moves from “Pending” to “In Progress”, then “Resolved”.",
        "",
        "Good to know:",
        "• The cards at the top count your requests: “Open” (waiting for HR or in progress), “Resolved” and “Sent”.",
        "• What you type is kept on this device until you send it, so you can come back and finish it.",
        "• Send urgent matters through this form too, so nothing is lost.",
        "",
        "Open it here: {link}",
      ),
      ar: page(
        "١. من القائمة افتح «Other» ثم «Request Support».",
        "٢. تحت «Category» اختر «Payslip & Earnings» أو «System Issue» أو «HR Request» أو «Other».",
        "٣. إذا اخترت «HR Request» فاختر أيضاً «HR Request type»: «Profile change» أو «Document request» أو «Policy clarification» أو «Leave dispute».",
        "٤. اكتب عنواناً قصيراً في «Subject»، ثم اشرح ما تحتاجه في «Description».",
        "٥. اضغط «Submit Request». يصل تنبيه إلى الموارد البشرية في فينيكس وبالبريد الإلكتروني وعلى تيليجرام.",
        "٦. تابع طلبك تحت «Recent Requests»: تتغير حالته من «Pending» إلى «In Progress» ثم «Resolved».",
        "",
        "معلومات تهمك:",
        "• البطاقات في الأعلى تعد طلباتك: «Open» (في انتظار الموارد البشرية أو قيد التنفيذ)، و«Resolved»، و«Sent».",
        "• ما تكتبه يُحفظ على هذا الجهاز حتى ترسله، فيمكنك العودة لإكماله.",
        "• أرسل الأمور العاجلة من هذا النموذج أيضاً، حتى لا يضيع شيء.",
        "",
        "افتحها من هنا: {link}",
      ),
    },
  },
  {
    key: "my_attendance",
    audience: "Head Office employees on the office fingerprint device, and Head Office managers",
    path: "/employee-portals/fingerprint-analytics",
    questions:
      "Where do I see my fingerprint attendance or my punches; my arrival and leaving times at the office; how many days I was late; download my attendance to Excel; what No record or Short day means; I cannot find Attendance Analytics.",
    screens: [
      PORTAL_MENU,
      "app/employee-portals/fingerprint-analytics/page.tsx",
      "src/components/employee-portal/fingerprint-analytics.tsx",
      "src/lib/attendance/attendance-day-display.ts",
    ],
    labels: [
      "Leaves Management",
      "Attendance Analytics",
      "Last 30 days",
      "This month",
      "Last month",
      "Pick a month",
      "Month",
      "Days recorded",
      "Complete",
      "Late / early",
      "Short / absent",
      "Hours",
      "Status",
      "Late",
      "Early leave",
      "Short day",
      "No record",
      "Download Excel",
    ],
    title: {
      en: "Your fingerprint attendance",
      ar: "حضورك بالبصمة",
    },
    body: {
      en: page(
        "1. In the menu, open “Leaves Management”, then “Attendance Analytics”.",
        "2. The page opens on your own punches for the “Last 30 days”. For another range, press “This month”, “Last month” or “Pick a month”, then choose the month under “Month”.",
        "3. The four cards add up the range: “Days recorded”, “Complete”, “Late / early” and “Short / absent”.",
        "4. Below them is one line per day: your first and last punch, the “Hours”, the minutes late, and the “Status”, for example “Complete”, “Late”, “Early leave” or “Short day”.",
        "5. To keep a copy, press “Download Excel”. It saves the range on the screen.",
        "",
        "Good to know:",
        "• A working day with no punch at all shows “No record”, and is not counted in any card.",
        "",
        "Open it here: {link}",
      ),
      ar: page(
        "١. من القائمة افتح «Leaves Management» ثم «Attendance Analytics».",
        "٢. تفتح الصفحة على بصماتك أنت خلال «Last 30 days». لفترة أخرى اضغط «This month» أو «Last month» أو «Pick a month»، ثم اختر الشهر تحت «Month».",
        "٣. البطاقات الأربع تجمع الفترة: «Days recorded» و«Complete» و«Late / early» و«Short / absent».",
        "٤. تحتها سطر لكل يوم: أول بصمة وآخر بصمة، و«Hours»، ودقائق التأخير، و«Status»، مثل «Complete» أو «Late» أو «Early leave» أو «Short day».",
        "٥. للاحتفاظ بنسخة اضغط «Download Excel». يحفظ الفترة الظاهرة على الشاشة.",
        "",
        "معلومات تهمك:",
        "• يوم العمل الذي ليس فيه أي بصمة يظهر «No record»، ولا يُحسب في أي بطاقة.",
        "",
        "افتحها من هنا: {link}",
      ),
    },
  },
];
