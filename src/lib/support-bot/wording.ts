// Phoenix Support — every word the bot says, in English and in Arabic. Pure: no I/O.
//
// THE BOT NEVER WRITES AN ANSWER OF ITS OWN. Owner, 5 Dec 2026: "this must be 100% accurate". No assistant
// is, so the promise kept here is a different one: the bot only ever sends a sentence from this file (or
// the owner's own edit of it on the Phoenix Support screen), chosen by a button or by what the person said.
// The AI is asked which sentence fits — never to compose one. What it cannot place goes to the owner.
//
// WHERE THE VALIDATION WORDING COMES FROM. Each guide says what the validation screen itself asks for, in
// the screen's own names (its six steps, "Validate again", "held for admin approval", "Add another photo of
// the timetable"), so a rep reads the same words in the chat and on the form. The nine reasons on a
// "Validate again" notice are NOT copied here: `{appSays}` is filled at send time from
// `validationRefusalRepText`, the app's own closed list, so the two can never drift apart.
//
// 🔴 A REP NEVER FEELS CHECKED (golden rule, .claude/rules/phoenix-crm.md). Nothing below names a distance,
// a tracker, a flag, a reviewer or a decision, and none may be added: "precise location" and "the system
// could not confirm this place" are the app's own words and the furthest any sentence here goes. The one
// named exception is the owner's own — a seating the timetable door holds is "held for admin approval".
// A customer is "customer" and a place is "clinic", as on the rep's screens.

import type { SupportBotLanguage } from "@/lib/support-bot/rules";

// ── What no text an employee reads may say ──
//
// The lists were held by the tests alone until Phase 3, so the texts WRITTEN HERE were checked and a text
// the owner typed over one on the screen was not: he could save "your GPS" into a reply by accident and
// every rep would read it. They now live here, the tests read them from here, and an edit is refused by
// the same rule a default is (`supportWordingViolations`, and `supportGuideEditProblems` for a guide page).

/** Golden rule #1 — the rep's app never lets a rep feel checked. "approval" is not here: “held for admin approval” is the app's own phrase. */
export const SUPPORT_CHECKED_ENGLISH = /\b(gps|distance|metres?|meters?|accuracy|track(?:er|ed|ing|s)?|flag(?:ged|s)?|reviewer|monitor(?:ed|ing)?|fraud|suspicious|violations?|caught|penalt(?:y|ies)|deduct(?:ion|ions|ed)?|audit(?:ed|ing)?)\b/i;
export const SUPPORT_CHECKED_ARABIC = /(مسافة|متر\b|تتبع|مراقب|مخالف|خصم|احتيال|جزاء)/;
/**
 * The Arabic word for a metre, as a whole word. `متر\b` above can never fire on Arabic: `\b` knows only
 * Latin letters. This one reads the letters either side instead, so "١٠٠ متر" and "بالمتر" are caught and
 * "مترو" and "مترجم" are not.
 */
export const SUPPORT_ARABIC_METRES = /(?<![\u0600-\u06FF])(?:و|ب|ل)?(?:ال)?(?:متر(?:اً|ًا|ا|ين)?|[أا]متار)(?![\u0600-\u06FF])/;

const NAMES_A_SECRET = /\b(password|passcode|pin code|national id|id number|otp)\b/i;
const NAMES_A_SECRET_ARABIC = /كلمة\s+(?:ال)?(?:مرور|سر)|(?:ال)?رقم\s+(?:ال)?سري/;
/** A guide page is where the six-digit code is explained, so on a page a "code" is a secret too. */
const NAMES_A_CODE = /\bcode\b/i;
const NAMES_A_CODE_ARABIC = /رمز|كود/;
const ASKS_FOR_IT_HERE = /\b(send|tell|give|write|type)\b[^.]*\b(here|me|chat)\b/i;
const ASKS_FOR_IT_HERE_ARABIC = /(?:[أإا]رسل|[إا]بعث|[أا]كتب|[أا]عط|قل)[^.]*(?:هنا|المحادثة|الشات)/;
const SAYS_NEVER_HERE_ARABIC = /لا\s+ت(?:رسل|كتب|عط|شارك|بعث)\S*\s+أبد\S*[^.]*(?:المحادثة|هنا|الشات)/;
/** A line without the screen's own names: “Email me a code” is a button, not the bot asking for anything. */
const withoutQuotedNames = (line: string): string => line.replace(/“[^“”]*”|«[^«»]*»/g, " ");

/** The first word in a text that would let a rep feel checked, or null. Both languages are read: an Arabic text quotes English names. */
export function supportCheckedWord(value: string): string | null {
  for (const rule of [SUPPORT_CHECKED_ENGLISH, SUPPORT_CHECKED_ARABIC, SUPPORT_ARABIC_METRES]) {
    const found = rule.exec(value)?.[0];
    if (found) return found;
  }
  return null;
}

/** The first line that asks for a password in the chat, or null. A line that says NEVER to send one is the opposite and passes. */
export function supportLineAskingForASecret(value: string, options: { codeToo?: boolean } = {}): string | null {
  for (const line of value.split("\n")) {
    const said = withoutQuotedNames(line);
    const named = NAMES_A_SECRET.test(said) || (options.codeToo === true && NAMES_A_CODE.test(said));
    if (named && ASKS_FOR_IT_HERE.test(said) && !/\bnever\b/i.test(said)) return line.trim();
    const namedArabic = NAMES_A_SECRET_ARABIC.test(said) || (options.codeToo === true && NAMES_A_CODE_ARABIC.test(said));
    if (namedArabic && ASKS_FOR_IT_HERE_ARABIC.test(said) && !SAYS_NEVER_HERE_ARABIC.test(said)) return line.trim();
  }
  return null;
}

/** What a text an employee reads may not say, in the owner's words; empty when it says none of it. */
export function supportForbiddenTextProblems(value: string, options: { codeToo?: boolean } = {}): string[] {
  const problems: string[] = [];
  const checked = supportCheckedWord(value);
  if (checked) problems.push(`Take “${checked}” out. Nothing the bot says may let somebody feel checked.`);
  const asks = supportLineAskingForASecret(value, options);
  if (asks) problems.push(`This line asks for a password or a code in the chat, and the bot never does: “${asks}”`);
  return problems;
}

export type SupportWordingGroup = "start" | "menu" | "help" | "validation" | "steps" | "reasons" | "no_sign" | "handover" | "outreach" | "buttons";

export const SUPPORT_WORDING_GROUPS: ReadonlyArray<{ id: SupportWordingGroup; title: string }> = [
  { id: "start", title: "Starting a chat and confirming who it is" },
  { id: "menu", title: "The menu and everyday replies" },
  { id: "help", title: "Everyday help — signing in, leave, requests, payslips, and where other questions go" },
  { id: "validation", title: "Validation — the guides" },
  { id: "steps", title: "Validation — the six steps" },
  { id: "reasons", title: "Validation — what a “Validate again” notice said" },
  { id: "no_sign", title: "Validation — no signboard, no timetable" },
  { id: "handover", title: "Passing a chat to you" },
  { id: "outreach", title: "Messages the bot starts itself — a screen that is failing, a returned request" },
  { id: "buttons", title: "Buttons" },
];

type Entry = { ar: string; en: string; group: SupportWordingGroup; key: string; when: string };

const text = (...lines: string[]) => lines.join("\n");

const ENTRIES = [
  // ── Starting a chat ──
  {
    key: "not_private",
    group: "start",
    when: "Somebody writes to the bot from a group",
    en: "Phoenix Support answers in a private chat only. Open the bot and write to it directly.",
    ar: "دعم فينيكس يرد في المحادثة الخاصة فقط. افتح البوت واكتب له مباشرة.",
  },
  {
    key: "welcome_unknown",
    group: "start",
    when: "A Telegram the bot does not know yet",
    en: text(
      "This is Phoenix Support, for Sato Pharma employees.",
      "First I need to confirm who you are. Press the button below: it opens Phoenix, and brings you back here connected.",
      "If you cannot open Phoenix at all, press “I cannot open Phoenix”.",
    ),
    ar: text(
      "هذا دعم فينيكس لموظفي ساتو فارما.",
      "أولاً أحتاج أن أتأكد من هويتك. اضغط الزر بالأسفل: سيفتح فينيكس ثم يعيدك إلى هنا وأنت متصل.",
      "إذا كنت لا تستطيع فتح فينيكس إطلاقاً، اضغط «لا أستطيع فتح فينيكس».",
    ),
  },
  {
    key: "link_invalid",
    group: "start",
    when: "A Get help link that was already used or is too old",
    en: "That link was already used, or it is too old. Press the button below to get a new one.",
    ar: "هذا الرابط تم استخدامه من قبل أو انتهت مدته. اضغط الزر بالأسفل للحصول على رابط جديد.",
  },
  {
    key: "identity_shared",
    group: "start",
    when: "A Telegram connected to two Phoenix accounts",
    en: "This Telegram is connected to more than one Phoenix account, so I cannot tell who is writing. Press the button below to confirm in Phoenix.",
    ar: "هذا التليجرام مرتبط بأكثر من حساب على فينيكس، فلا أستطيع معرفة من يكتب. اضغط الزر بالأسفل للتأكيد من داخل فينيكس.",
  },
  {
    key: "account_inactive",
    group: "start",
    when: "The person's Phoenix account is not active",
    en: "I could not find an active Phoenix account for you. If you think this is a mistake, please speak to HR.",
    ar: "لم أجد لك حساباً نشطاً على فينيكس. إذا كان هذا خطأ، برجاء التواصل مع الموارد البشرية.",
  },
  {
    key: "connected",
    group: "start",
    when: "Right after Get help connected the person",
    en: "Thank you, {firstName}. You are connected to Phoenix Support.",
    ar: "شكراً يا {firstName}. أنت الآن متصل بدعم فينيكس.",
  },
  {
    key: "identity_ask",
    group: "start",
    when: "Somebody the bot does not know presses “I cannot open Phoenix”",
    en: text(
      "If you cannot open Phoenix, I can confirm who you are by email.",
      "Send me your HR ID (it looks like AB-1234) or your work email address. I will email a six-digit code to your work address, and you send that code to me here.",
      "Never send a password here.",
    ),
    ar: text(
      "إذا كنت لا تستطيع فتح فينيكس، يمكنني التأكد من هويتك عن طريق البريد الإلكتروني.",
      "أرسل لي رقمك الوظيفي (HR ID، وشكله مثل AB-1234) أو بريد العمل الإلكتروني. سأرسل رمزاً من ستة أرقام إلى بريد العمل الخاص بك، ثم ترسل لي هذا الرمز هنا.",
      "برجاء عدم إرسال أي كلمة سر هنا أبداً.",
    ),
  },
  {
    key: "identity_code_sent",
    group: "start",
    when: "After an HR ID or a work email is sent — the same words whether or not an account matched",
    en: text(
      "If that matches a Phoenix account, a six-digit code is on its way to that account's work email.",
      "Send me the code here. It works once, for {minutes} minutes.",
    ),
    ar: text(
      "إذا كان هذا يطابق حساباً على فينيكس، فقد أُرسل رمز من ستة أرقام إلى بريد العمل الخاص بهذا الحساب.",
      "أرسل لي الرمز هنا. الرمز يعمل مرة واحدة ولمدة {minutes} دقيقة.",
    ),
  },
  {
    key: "identity_code_wrong",
    group: "start",
    when: "A six-digit code that is wrong, used or too old",
    en: "That code is not right, or its time has run out. Send it again, or send your HR ID or work email to get a new one.",
    ar: "هذا الرمز غير صحيح أو انتهت مدته. أرسله مرة أخرى، أو أرسل رقمك الوظيفي أو بريد العمل للحصول على رمز جديد.",
  },
  {
    key: "identity_code_limited",
    group: "start",
    when: "Too many codes were asked for from one Telegram",
    en: "I have sent as many codes as I can for now. Please try again in an hour, or press the button below to confirm in Phoenix.",
    ar: "أرسلت أقصى عدد ممكن من الرموز الآن. برجاء المحاولة بعد ساعة، أو اضغط الزر بالأسفل للتأكيد من داخل فينيكس.",
  },
  {
    key: "welcome",
    group: "start",
    when: "A known person starts a chat",
    en: text("Hello {firstName}. This is Phoenix Support.", "Tell me what you need — write it or send a voice note — or choose below."),
    ar: text("أهلاً يا {firstName}. هذا دعم فينيكس.", "قل لي ما تحتاجه — اكتبه أو أرسل رسالة صوتية — أو اختر من الأسفل."),
  },
  {
    key: "hello_customer",
    group: "start",
    when: "Get help was pressed on a customer's validation",
    en: "Hello {firstName}. I can see you are validating {customer}.",
    ar: "أهلاً يا {firstName}. أرى أنك تعمل على توثيق العميل {customer}.",
  },
  {
    key: "privacy",
    group: "start",
    when: "The person sends /privacy",
    en: text(
      "Phoenix Support keeps a record of this chat so your problem can be followed up.",
      "Only the HR Manager can open it — or the one person named to cover while the HR Manager is away — and it is kept for 12 months.",
      "A photo, a screenshot or a voice note you send is read automatically, so you do not have to type it out.",
      "Please never send a password here.",
    ),
    ar: text(
      "دعم فينيكس يحتفظ بسجل لهذه المحادثة حتى يمكن متابعة مشكلتك.",
      "مدير الموارد البشرية فقط هو من يستطيع فتحه — أو الشخص الوحيد المكلف بالنيابة عنه أثناء غيابه — ويُحفظ لمدة ١٢ شهراً.",
      "أي صورة أو لقطة شاشة أو رسالة صوتية ترسلها تُقرأ آلياً، فلا تحتاج إلى كتابتها.",
      "برجاء عدم إرسال أي كلمة سر هنا أبداً.",
    ),
  },

  // ── The menu and everyday replies ──
  {
    key: "menu_unclear",
    group: "menu",
    when: "The bot could not tell what the message is about",
    en: "I want to be sure I understand. Which of these is it?",
    ar: "أريد أن أتأكد أنني فهمت. أي واحدة من هذه؟",
  },
  {
    key: "other_no_page",
    group: "menu",
    when: "The bot understood the question and has no ready answer for it (shown once; asked again, it is passed to you)",
    en: "I have no ready answer for that myself yet. If it is one of these, choose it. If not, write it again in other words, or press the last button and Omar Gawish will answer you.",
    ar: "ليس لدي إجابة جاهزة لهذا حتى الآن. إذا كان واحداً من هذه فاختره. وإن لم يكن، اكتبه مرة أخرى بكلمات أخرى، أو اضغط آخر زر وسيرد عليك عمر جاويش.",
  },
  {
    key: "topic_or_page",
    group: "menu",
    when: "The message fits one of the everyday answers and also a different help page — the bot asks which of the two the person needs",
    en: "I can help with either of these. Which one do you need?",
    ar: "أستطيع المساعدة في أي من هذين. أيهما تحتاج؟",
  },
  {
    key: "new_question",
    group: "menu",
    when: "The person asks to start a new question",
    en: "Of course. What do you need help with?",
    ar: "بالتأكيد. في ماذا تحتاج المساعدة؟",
  },
  {
    key: "other_ask",
    group: "menu",
    when: "The person chose Something else",
    en: "Tell me the problem in a message or a voice note — which screen, and what happens. If I have the answer I will send it; if not, I will pass it to Omar Gawish in your own words.",
    ar: "اشرح لي المشكلة في رسالة أو رسالة صوتية — في أي شاشة، وماذا يحدث. إذا كانت لدي الإجابة سأرسلها لك، وإن لم تكن سأنقلها إلى عمر جاويش بكلامك أنت.",
  },
  {
    key: "owner_ask",
    group: "menu",
    when: "The person asks for Omar before saying what it is about",
    en: "Of course. Tell me in a message or a voice note what it is about, so Omar Gawish has the whole picture.",
    ar: "بالتأكيد. اكتب لي أو أرسل رسالة صوتية عن الموضوع، حتى يكون أمام عمر جاويش.",
  },
  {
    key: "ask_details",
    group: "menu",
    when: "The guide did not solve it",
    en: "Tell me what happens when you try — write it, send a voice note, or send a screenshot.",
    ar: "قل لي ماذا يحدث عندما تحاول — اكتبه، أو أرسل رسالة صوتية، أو أرسل صورة للشاشة.",
  },
  {
    key: "photo_received",
    group: "menu",
    when: "A photo arrives with no words and shows no problem by itself (a street photo, or one the bot could not read)",
    en: "I have the photo. Tell me in a few words what the problem is, or choose below.",
    ar: "وصلتني الصورة. قل لي في كلمات قليلة ما المشكلة، أو اختر من الأسفل.",
  },
  {
    key: "voice_unreadable",
    group: "menu",
    when: "A voice note the bot could not write out",
    en: "I could not make out that voice note. Please send it again, or write it.",
    ar: "لم أستطع فهم الرسالة الصوتية. برجاء إرسالها مرة أخرى أو كتابتها.",
  },
  {
    key: "tickets_none",
    group: "menu",
    when: "The person sends /tickets and has none",
    en: "You have no tickets yet.",
    ar: "ليس لديك أي تذاكر حتى الآن.",
  },
  {
    key: "tickets_list",
    group: "menu",
    when: "The person sends /tickets",
    en: text("Your latest tickets:", "{tickets}"),
    ar: text("آخر تذاكرك:", "{tickets}"),
  },
  {
    key: "ticket_open",
    group: "menu",
    when: "A ticket's state in the /tickets list: the bot is helping",
    en: "open",
    ar: "مفتوحة",
  },
  {
    key: "ticket_with_owner",
    group: "menu",
    when: "A ticket's state in the /tickets list: passed to you",
    en: "with Omar Gawish",
    ar: "عند عمر جاويش",
  },
  {
    key: "ticket_closed",
    group: "menu",
    when: "A ticket's state in the /tickets list: closed",
    en: "closed",
    ar: "مغلقة",
  },
  {
    key: "solved_thanks",
    group: "menu",
    when: "The person presses Solved",
    en: "Good. Ticket {ticket} is closed. Write to me any time.",
    ar: "ممتاز. تم إغلاق التذكرة {ticket}. اكتب لي في أي وقت.",
  },

  // ── Everyday help (Phase 2) ──
  //
  // Every figure below is read from the person's OWN record at the moment it is sent, by the same function
  // their own Phoenix page uses. No salary figure is ever one of them: a payslip question gets a link.
  {
    key: "help_menu",
    group: "help",
    when: "The person chose Something else",
    en: "Here is what I can help with myself. Choose one, or tell me in your own words.",
    ar: "هذه الأشياء أستطيع المساعدة فيها بنفسي. اختر واحدة، أو اشرح لي بكلامك.",
  },
  {
    key: "signin_help",
    group: "help",
    when: "The person cannot sign in, and nothing is wrong with the account",
    en: text(
      "Let us get you back into Phoenix. Nothing is wrong with your account.",
      "1. Open this page: {link}",
      "2. Type your HR ID or your Sato email and press “Email me a code”.",
      "3. A six-digit code arrives at your work email. It works for 15 minutes.",
      "4. Type the code on that same page, then choose a new password.",
      "Never send a password or that code here in the chat.",
    ),
    ar: text(
      "سنعيدك إلى فينيكس. لا توجد أي مشكلة في حسابك.",
      "١. افتح هذه الصفحة: {link}",
      "٢. اكتب رقمك الوظيفي (HR ID) أو بريد ساتو الخاص بك واضغط «Email me a code».",
      "٣. سيصلك رمز من ستة أرقام على بريد العمل. الرمز يعمل لمدة ١٥ دقيقة.",
      "٤. اكتب الرمز في نفس الصفحة، ثم اختر كلمة سر جديدة.",
      "برجاء عدم إرسال كلمة السر أو هذا الرمز هنا في المحادثة أبداً.",
    ),
  },
  {
    key: "signin_locked",
    group: "help",
    when: "The account is locked after several wrong passwords",
    en: text(
      "Your account is locked for now, because the password was typed wrongly several times.",
      "It opens again by itself at {time}, Cairo time. You do not need to do anything.",
      "If you no longer remember the password, you can choose a new one on this page: {link}",
      "A new password does not open the account sooner: it still opens at {time}.",
      "Never send a password here.",
    ),
    ar: text(
      "حسابك مغلق مؤقتاً لأن كلمة السر كُتبت خطأ عدة مرات.",
      "سيُفتح تلقائياً الساعة {time} بتوقيت القاهرة. لا تحتاج أن تفعل شيئاً.",
      "إذا كنت لا تتذكر كلمة السر، يمكنك اختيار كلمة سر جديدة من هذه الصفحة: {link}",
      "كلمة السر الجديدة لا تفتح الحساب قبل موعده: سيُفتح الساعة {time}.",
      "برجاء عدم إرسال أي كلمة سر هنا أبداً.",
    ),
  },
  {
    key: "signin_must_choose",
    group: "help",
    when: "Phoenix is waiting for the person to choose their own password",
    en: text(
      "Phoenix is waiting for you to choose your own password.",
      "Sign in with the temporary password from your work email; Phoenix then asks you for a new one.",
      "Never send a password here.",
    ),
    ar: text(
      "فينيكس ينتظر منك اختيار كلمة سر خاصة بك.",
      "سجّل الدخول بكلمة السر المؤقتة التي وصلتك على بريد العمل، وبعدها سيطلب منك فينيكس كلمة سر جديدة.",
      "برجاء عدم إرسال أي كلمة سر هنا أبداً.",
    ),
  },
  {
    key: "signin_temp_expired",
    group: "help",
    when: "The temporary password the person was sent has run out",
    en: text(
      "The temporary password you were sent has run out. You do not need a new one: choose a password of your own instead.",
      "1. Open this page: {link}",
      "2. Type your HR ID or your Sato email and press “Email me a code”.",
      "3. A six-digit code arrives at your work email. It works for 15 minutes.",
      "4. Type the code on that same page, then choose a new password.",
      "Never send a password or that code here in the chat.",
    ),
    ar: text(
      "كلمة السر المؤقتة التي أُرسلت لك انتهت مدتها. لا تحتاج إلى واحدة جديدة: اختر كلمة سر خاصة بك بدلاً منها.",
      "١. افتح هذه الصفحة: {link}",
      "٢. اكتب رقمك الوظيفي (HR ID) أو بريد ساتو الخاص بك واضغط «Email me a code».",
      "٣. سيصلك رمز من ستة أرقام على بريد العمل. الرمز يعمل لمدة ١٥ دقيقة.",
      "٤. اكتب الرمز في نفس الصفحة، ثم اختر كلمة سر جديدة.",
      "برجاء عدم إرسال كلمة السر أو هذا الرمز هنا في المحادثة أبداً.",
    ),
  },
  {
    key: "leave_balance",
    group: "help",
    when: "The person asks for their leave balance",
    en: text(
      "Annual leave you can ask for today: {days} days.",
      "During the first six months at the company this is 0.",
      "Your full leave report, with every type: {link}",
    ),
    ar: text(
      "رصيد الإجازة السنوية الذي يمكنك طلبه اليوم: {days} يوم.",
      "خلال أول ستة أشهر في الشركة يكون الرصيد صفراً.",
      "تقرير إجازاتك الكامل بكل الأنواع: {link}",
    ),
  },
  {
    key: "leave_unreadable",
    group: "help",
    when: "The leave balance could not be read",
    en: "I could not read your leave balance just now. It is on your leave report: {link}",
    ar: "لم أستطع قراءة رصيد إجازاتك الآن. ستجده في تقرير الإجازات: {link}",
  },
  {
    key: "requests_list",
    group: "help",
    when: "The person asks where a request stands",
    en: text("Your latest requests in Phoenix:", "{requests}", "", "All of them, with their details: {link}"),
    ar: text("آخر طلباتك على فينيكس:", "{requests}", "", "كل الطلبات بتفاصيلها: {link}"),
  },
  {
    key: "requests_none",
    group: "help",
    when: "The person asks where a request stands and has none",
    en: "I found no request of yours in Phoenix. If you sent one, you will see it here: {link}",
    ar: "لم أجد أي طلب لك على فينيكس. إذا كنت أرسلت طلباً فستجده هنا: {link}",
  },
  {
    key: "requests_unreadable",
    group: "help",
    when: "The person's requests could not be read",
    en: "I could not read your requests just now. You will find them here: {link}",
    ar: "لم أستطع قراءة طلباتك الآن. ستجدها هنا: {link}",
  },
  {
    key: "requests_stuck_handed",
    group: "help",
    when: "One of the person's requests waits on someone who has left — it is passed to you",
    en: text(
      "One of your requests is waiting on someone who is no longer with the company, so it cannot move by itself.",
      "I have passed it to Omar Gawish to move it on. Your ticket is {ticket}. The answer will reach you here.",
    ),
    ar: text(
      "أحد طلباتك ينتظر موافقة شخص لم يعد يعمل في الشركة، فلن يتحرك من تلقاء نفسه.",
      "حوّلته إلى عمر جاويش لتحريكه. رقم تذكرتك {ticket}. سيرد عليك هنا.",
    ),
  },
  {
    key: "payslip_link",
    group: "help",
    when: "Any question about a payslip or a salary",
    en: text("Your payslips are on your own Payslips page in Phoenix: {link}", "For your privacy, I never show a salary figure in this chat."),
    ar: text("قسائم راتبك موجودة في صفحة Payslips الخاصة بك على فينيكس: {link}", "حفاظاً على خصوصيتك، لا أعرض أي رقم خاص بالراتب في هذه المحادثة أبداً."),
  },
  {
    key: "redirect_report_it",
    group: "help",
    when: "A patient's reaction to a medicine is mentioned",
    en: text(
      "A patient's reaction to a medicine has to be reported, and it is not discussed in this chat.",
      "Please report it now on Report It: {link}",
      "It goes straight to the people responsible for patient safety.",
    ),
    ar: text(
      "أي أثر جانبي لدواء على مريض يجب الإبلاغ عنه، ولا يُناقش في هذه المحادثة.",
      "برجاء الإبلاغ عنه الآن من صفحة Report It: {link}",
      "يصل البلاغ مباشرة إلى المسؤولين عن سلامة المرضى.",
    ),
  },
  {
    key: "redirect_product_manager",
    group: "help",
    when: "A product or medical question, when the person's Product Manager is known",
    en: text("Product and medical questions are answered by the Product Manager of your line, not by this desk:", "{managers}", "Please ask them directly."),
    ar: text("الأسئلة الخاصة بالمنتجات والمعلومات الطبية يجيب عنها مدير المنتج المسؤول عن خطك، وليس هذا المكتب:", "{managers}", "برجاء سؤاله مباشرة."),
  },
  {
    key: "redirect_product_manager_unnamed",
    group: "help",
    when: "A product or medical question, when no Product Manager could be named",
    en: "Product and medical questions are answered by the Product Manager of your line, not by this desk. Please ask them directly.",
    ar: "الأسئلة الخاصة بالمنتجات والمعلومات الطبية يجيب عنها مدير المنتج المسؤول عن خطك، وليس هذا المكتب. برجاء سؤاله مباشرة.",
  },
  {
    key: "guides_menu",
    group: "help",
    when: "The person asks how to do something — the guide pages you approved",
    en: "Which of these are you trying to do? Press one and I will send the steps.",
    ar: "أي من هذه تحاول أن تفعل؟ اضغط واحدة وسأرسل لك الخطوات.",
  },
  {
    key: "guides_none",
    group: "help",
    when: "The person asks how to do something and no guide page fits",
    en: "I have no step-by-step page for that yet. Tell me in a message or a voice note what you are trying to do. If I have the answer I will send it; if not, I will pass it to Omar Gawish in your own words.",
    ar: "ليس لدي صفحة خطوات لهذا حتى الآن. اشرح لي في رسالة أو رسالة صوتية ما تحاول أن تفعله. إذا كانت لدي الإجابة سأرسلها لك، وإن لم تكن سأنقله إلى عمر جاويش بكلامك أنت.",
  },
  {
    key: "saved_answer",
    group: "help",
    when: "A question you answered before and saved",
    en: text("Omar Gawish answered this question before:", "{text}"),
    ar: text("سبق أن أجاب عمر جاويش عن هذا السؤال:", "{text}"),
  },
  // ── A detail on the person's own record (Phase 4) ──
  {
    key: "fix_menu",
    group: "help",
    when: "The person says their mobile number or home address on their record is wrong",
    en: "Which detail on your record should be corrected? I pass what you send to Omar Gawish, and your record changes only after Omar Gawish approves it.",
    ar: "أي بيان في سجلك تريد تصحيحه؟ سأنقل ما ترسله إلى عمر جاويش، ولن يتغير سجلك إلا بعد موافقته.",
  },
  {
    key: "fix_mobile_ask",
    group: "help",
    when: "The person chose to correct their mobile number",
    en: "Type your correct mobile number in one message, the number only. It is 11 digits and starts with 01.",
    ar: "اكتب رقم موبايلك الصحيح في رسالة واحدة، الرقم فقط. الرقم ١١ خانة ويبدأ بـ 01.",
  },
  {
    key: "fix_mobile_invalid",
    group: "help",
    when: "What the person typed is not an Egyptian mobile number",
    en: "That does not read as an Egyptian mobile number. Type the number only: 11 digits, starting with 010, 011, 012 or 015.",
    ar: "هذا لا يبدو رقم موبايل مصري. اكتب الرقم فقط: ١١ خانة ويبدأ بـ 010 أو 011 أو 012 أو 015.",
  },
  {
    key: "fix_address_city_ask",
    group: "help",
    when: "The person chose to correct their home address: the first of three questions",
    en: text("I will ask three short questions for your home address.", "First: which governorate or city do you live in?"),
    ar: text("سأسألك ثلاثة أسئلة قصيرة عن عنوان سكنك.", "أولاً: في أي محافظة أو مدينة تسكن؟"),
  },
  {
    key: "fix_address_area_ask",
    group: "help",
    when: "Home address: the second question",
    en: "Second: which area or district?",
    ar: "ثانياً: في أي منطقة أو حي؟",
  },
  {
    key: "fix_address_street_ask",
    group: "help",
    when: "Home address: the last question",
    en: "Last: the street and the building number, and the floor or flat if you like.",
    ar: "أخيراً: اسم الشارع ورقم العمارة، والدور أو الشقة إن أردت.",
  },
  {
    key: "fix_address_invalid",
    group: "help",
    when: "What the person typed does not read as part of an address",
    en: "I could not read that as part of an address. Answer the question in a few words, in one message.",
    ar: "لم أستطع قراءة هذا ضمن العنوان. أجب عن السؤال بكلمات قليلة في رسالة واحدة.",
  },
  {
    key: "fix_type_it",
    group: "help",
    when: "The person sent a voice note or a picture where the bot asked for a detail of their record",
    en: "Please type it as text. I cannot take this detail from a voice note or a picture.",
    ar: "من فضلك اكتبه نصاً. لا أستطيع أخذ هذا البيان من رسالة صوتية أو صورة.",
  },
  {
    key: "fix_sent",
    group: "help",
    when: "The change was saved for you to approve",
    en: text("Passed to Omar Gawish for approval.", "Your record has not changed yet. I will tell you here as soon as it is decided."),
    ar: text("تم إرساله إلى عمر جاويش للموافقة.", "سجلك لم يتغير بعد. سأخبرك هنا فور أن يقرر."),
  },
  {
    key: "fix_same",
    group: "help",
    when: "What the person sent is already what their record holds",
    en: "That is already what your record holds, so there is nothing to change. Is another detail wrong?",
    ar: "هذا هو المسجل في سجلك بالفعل، فلا يوجد ما يتغير. هل يوجد بيان آخر غير صحيح؟",
  },
  {
    key: "fix_waiting",
    group: "help",
    when: "A change to the same detail is already waiting for you",
    en: "A change to this detail is already waiting for Omar Gawish's approval. I will tell you here as soon as it is decided.",
    ar: "يوجد تعديل لهذا البيان في انتظار موافقة عمر جاويش بالفعل. سأخبرك هنا فور أن يقرر.",
  },
  {
    key: "fix_approved_mobile_number",
    group: "help",
    when: "You approved a change of mobile number",
    en: "Omar Gawish approved it: the mobile number on your record is now the one you sent.",
    ar: "وافق عمر جاويش: رقم الموبايل في سجلك أصبح الرقم الذي أرسلته.",
  },
  {
    key: "fix_approved_home_address",
    group: "help",
    when: "You approved a change of home address",
    en: "Omar Gawish approved it: the home address on your record is now the one you sent.",
    ar: "وافق عمر جاويش: عنوان السكن في سجلك أصبح العنوان الذي أرسلته.",
  },
  {
    key: "fix_rejected",
    group: "help",
    when: "You did not approve a change the person asked for",
    en: text("Omar Gawish did not approve the change you asked for, so your record stays as it was.", "If you want to add anything, press “Talk to Omar Gawish”."),
    ar: text("لم يوافق عمر جاويش على التعديل الذي طلبته، وسجلك باقٍ كما كان.", "إذا أردت أن توضح له أكثر، اضغط «التحدث مع عمر جاويش»."),
  },
  {
    key: "fix_undone",
    group: "help",
    when: "You reversed a change you had approved",
    en: text("Omar Gawish reversed the change to your record, so it is back to what it was before.", "If that is not right, press “Talk to Omar Gawish”."),
    ar: text("ألغى عمر جاويش التعديل على سجلك، فعاد إلى ما كان عليه من قبل.", "إذا كان هذا غير صحيح، اضغط «التحدث مع عمر جاويش»."),
  },

  // ── Validation: the guides ──
  {
    key: "val_menu",
    group: "validation",
    when: "The person needs help validating a customer",
    en: "Which part of validating is the problem?",
    ar: "أي جزء في التوثيق فيه المشكلة؟",
  },
  {
    key: "val_again_menu",
    group: "validation",
    when: "The person saw “Validate again”",
    en: "What did the “Validate again” notice say?",
    ar: "ماذا كان مكتوباً في إشعار «Validate again»؟",
  },
  {
    key: "val_again_unknown",
    group: "validation",
    when: "“Validate again” with no reason the person can name",
    en: text(
      "Phoenix says: “{appSays}”",
      "",
      "What to do:",
      "1. Open your List. This customer is at the top of To validate.",
      "2. Open the customer and go through the six steps again.",
      "3. Stand at the entrance for the photo and for the location, with precise location on.",
    ),
    ar: text(
      "فينيكس يقول: «{appSays}»",
      "",
      "المطلوب:",
      "١. افتح قائمتك (List). هذا العميل في أعلى قسم To validate.",
      "٢. افتح العميل وأعد الخطوات الست من جديد.",
      "٣. قف عند المدخل وقت الصورة ووقت تحديد الموقع، مع تشغيل الموقع الدقيق.",
    ),
  },
  {
    key: "guide_timetable",
    group: "validation",
    when: "Help with the timetable",
    en: text(
      "The timetable is for a customer who receives in a polyclinic or centre. You photograph it instead of a signboard.",
      "",
      "• Photograph the board on the wall that shows who receives and at what hours — the whole board, straight on, readable.",
      "• This customer's name must be on it, with the hours beside the name.",
      "• For a long board press “Add another photo of the timetable” — up to five photos.",
      "• Photograph the real board, not a picture of it on a phone or a computer screen.",
      "• If Phoenix says the timetable of this building is already on file, you do not photograph it again.",
      "",
      "If Phoenix says “held for admin approval”, it is saved and you have nothing more to do for now.",
    ),
    ar: text(
      "جدول المواعيد يخص العميل الذي يستقبل داخل مجمع عيادات أو مركز. تصوّره بدلاً من اللافتة.",
      "",
      "• صوّر اللوحة المعلقة على الحائط التي توضح من يستقبل وفي أي ساعات — اللوحة كاملة، من الأمام، وبشكل مقروء.",
      "• يجب أن يكون اسم هذا العميل مكتوباً فيها وبجواره المواعيد.",
      "• إذا كانت اللوحة طويلة اضغط «Add another photo of the timetable» — حتى خمس صور.",
      "• صوّر اللوحة الحقيقية، وليس صورة لها على شاشة موبايل أو كمبيوتر.",
      "• إذا قال فينيكس إن جدول هذا المبنى محفوظ بالفعل، فلا تصوّره مرة أخرى.",
      "",
      "إذا ظهرت عبارة «held for admin approval» فقد تم الحفظ ولا يوجد شيء آخر مطلوب منك الآن.",
    ),
  },
  {
    key: "guide_name",
    group: "validation",
    when: "Help with the customer's name",
    en: text(
      "For a customer in a clinic, Phoenix needs the first name and the last name, written as the sign or the timetable spells them.",
      "",
      "• Step 1 (Customer) has a box for the first, the middle and the last name. The middle one is optional.",
      "• Each box takes a real name: الدين, الله, عبد or ابو alone in a box is not accepted.",
      "• The same name twice side by side is not accepted (محمد محمد is the one exception).",
      "• If your list spells the name differently from the sign, write it as the sign spells it.",
    ),
    ar: text(
      "للعميل صاحب العيادة، فينيكس يحتاج الاسم الأول والاسم الأخير، مكتوبين كما هما على اللافتة أو في جدول المواعيد.",
      "",
      "• الخطوة ١ (Customer) فيها خانة للاسم الأول والأوسط والأخير. الاسم الأوسط اختياري.",
      "• كل خانة تأخذ اسماً حقيقياً: لا تُقبل «الدين» أو «الله» أو «عبد» أو «ابو» وحدها في خانة.",
      "• لا يُقبل نفس الاسم مرتين متتاليتين (الاستثناء الوحيد: محمد محمد).",
      "• إذا كان الاسم في قائمتك مكتوباً بشكل مختلف عن اللافتة، اكتبه كما هو على اللافتة.",
    ),
  },
  {
    key: "guide_photo",
    group: "validation",
    when: "Help with the photo or the camera",
    en: text(
      "The signboard photo is taken live, with the camera inside Phoenix.",
      "",
      "• When your phone asks, allow the camera and the location.",
      "• Stand at the entrance, facing the sign, close enough that the name is readable.",
      "• Good light, a clean lens, and hold the phone still.",
      "• If the wrong lens opens, press Switch camera.",
      "• Photograph the building and its sign — never a paper, a card or another screen.",
      "",
      "If Phoenix cannot read a name in the photo, it asks you to take it again and says what to fix.",
    ),
    ar: text(
      "صورة اللافتة تؤخذ مباشرة بالكاميرا من داخل فينيكس.",
      "",
      "• عندما يطلب الموبايل، اسمح باستخدام الكاميرا والموقع.",
      "• قف عند المدخل في مواجهة اللافتة، قريباً بما يكفي ليكون الاسم مقروءاً.",
      "• إضاءة جيدة، وعدسة نظيفة، وثبّت الموبايل.",
      "• إذا فُتحت العدسة الخطأ اضغط Switch camera.",
      "• صوّر المبنى ولافتته — وليس ورقة أو كارت أو شاشة أخرى.",
      "",
      "إذا لم يستطع فينيكس قراءة اسم في الصورة، سيطلب منك إعادة التصوير ويخبرك بما يجب إصلاحه.",
    ),
  },
  {
    key: "guide_location",
    group: "validation",
    when: "Help with the location",
    en: text(
      "The location is captured at the entrance, in the same place you took the photo.",
      "",
      "• Allow location for Phoenix on your phone, with precise location switched on.",
      "• If you have just arrived or just unlocked the phone, wait a few seconds, then capture.",
      "• Take the photo and capture the location without walking away in between.",
    ),
    ar: text(
      "تحديد الموقع يكون عند المدخل، في نفس المكان الذي التقطت فيه الصورة.",
      "",
      "• اسمح لفينيكس باستخدام الموقع على موبايلك، مع تشغيل الموقع الدقيق.",
      "• إذا كنت وصلت للتو أو فتحت الموبايل للتو، انتظر ثوانٍ قليلة ثم حدد الموقع.",
      "• التقط الصورة وحدد الموقع دون أن تبتعد عن المكان بينهما.",
    ),
  },
  // What the app's own Google Maps notice means (googleMismatchMessage). A second capture at the same customer
  // is saved and checked by the system, never refused again, and the rep then reads "Place being checked".
  {
    key: "guide_google_place",
    group: "validation",
    when: "The app says the location is not at the customer on Google Maps",
    en: text(
      "This notice means the place where you stood is not where Google Maps shows this customer.",
      "",
      "• Go to the entrance of the customer named in the notice: that hospital or clinic itself, not a branch or a building next to it.",
      "• Take the photo there, then press Capture location again.",
      "• If you are already at its entrance, capture once more. Phoenix then saves the customer, and your list shows it as “Place being checked” until the system confirms it. Nothing more is needed from you.",
    ),
    ar: text(
      "هذه الرسالة تعني أن المكان الذي وقفت فيه ليس هو المكان الذي تُظهر فيه خرائط جوجل هذا العميل.",
      "",
      "• اذهب إلى مدخل العميل المكتوب اسمه في الرسالة: المستشفى أو العيادة نفسها، وليس فرعاً أو مبنى بجوارها.",
      "• التقط الصورة هناك، ثم اضغط Capture location مرة أخرى.",
      "• إذا كنت عند مدخله بالفعل، حدد الموقع مرة أخرى. سيحفظ فينيكس العميل، ويظهر في قائمتك «Place being checked» حتى يؤكده النظام. لا شيء مطلوب منك بعد ذلك.",
    ),
  },
  // "I validated and it still says Not validated yet". In her plan and on the visit form that label covers three
  // cases, so the guide sends her to her List's To validate row, which tells them apart: the row still offers
  // Validate (nothing was saved; customer-list-board.tsx shows no pill for it, owner 2026-09-30), or it carries
  // "Place being checked" or "Validate again" (LOCATION_CHECKING_PILL / LOCATION_NOT_CONFIRMED_PILL).
  {
    key: "guide_not_showing",
    group: "validation",
    when: "Validated, but the customer still says Not validated yet",
    en: text(
      "A customer shows “Not validated yet” in your plan and when you log a visit until its validation is confirmed. Open your List, go to To validate and find the customer:",
      "",
      "• It still offers Validate: the validation was not saved. Press Validate, go through every step, and press “Validate the customer” at the end. Nothing is saved before that.",
      "• It says “Place being checked”: your part is done. The system confirms it automatically, then the customer leaves To validate.",
      "• It says “Validate again”: open it. Its card says what to change. Change it and validate again.",
      "",
      "Phoenix takes two visits to a customer before it is validated. The next visit can be logged once the customer is validated.",
    ),
    ar: text(
      "يظهر العميل «Not validated yet» في خطتك وعند تسجيل الزيارة حتى يتم تأكيد توثيقه. افتح قائمتك (List)، واذهب إلى To validate وابحث عن العميل:",
      "",
      "• ما زال بجانبه زر Validate: التوثيق لم يُحفظ. اضغط Validate، وأكمل كل الخطوات، واضغط «Validate the customer» في النهاية. لا يُحفظ أي شيء قبل ذلك.",
      "• مكتوب عليه «Place being checked»: أنهيت ما عليك. النظام يؤكده تلقائياً، ثم يخرج العميل من To validate.",
      "• مكتوب عليه «Validate again»: افتحه. بطاقته توضح ما يجب تغييره. غيّره ثم وثّق مرة أخرى.",
      "",
      "يقبل فينيكس زيارتين للعميل قبل توثيقه. الزيارة التالية تُسجَّل بعد توثيق العميل.",
    ),
  },
  // A list of stuck customers and "I need their validation request" (6 Dec 2026). In her real list most had come
  // back with "Validate again", nearly all for the timetable photo; none waited on anybody, and there is no
  // request a rep sends: validating is the request. Each row under To validate says what it needs.
  {
    key: "guide_many_waiting",
    group: "validation",
    when: "Several customers are stuck waiting to be validated",
    en: text(
      "Validating a customer is the request itself: there is nothing else to send for them. On your List, under To validate, each customer's own row says what it needs:",
      "",
      "• It offers Validate: it is not validated yet. Validate it and press “Validate the customer” at the end.",
      "• It says “Validate again”: open it. Its card says what to change, most often the timetable photo. Change that and validate again.",
      "• It says “Place being checked”: your part is done.",
      "• It is no longer under To validate: it is already validated.",
      "",
      "Choose below what a card says, for help with it.",
    ),
    ar: text(
      "توثيق العميل هو الطلب نفسه: لا يوجد شيء آخر تُرسله لهم. في قائمتك (List)، تحت To validate، صف كل عميل يوضح ما يحتاجه:",
      "",
      "• بجانبه زر Validate: لم يُوثَّق بعد. وثّقه واضغط «Validate the customer» في النهاية.",
      "• مكتوب عليه «Validate again»: افتحه. بطاقته توضح ما يجب تغييره، وغالباً صورة جدول المواعيد. غيّره ثم وثّق مرة أخرى.",
      "• مكتوب عليه «Place being checked»: أنهيت ما عليك.",
      "• لم يعد تحت To validate: تم توثيقه بالفعل.",
      "",
      "اختر من الأسفل ما تقوله البطاقة، للمساعدة فيه.",
    ),
  },
  {
    key: "val_steps",
    group: "validation",
    when: "The person asks for the steps",
    en: text(
      "Validating a customer is six steps, one at a time. Next stays grey until the step is answered.",
      "",
      "1. Customer — confirm who you validate.",
      "2. Where — in their own clinic, or in a polyclinic or centre.",
      "3. Signboard — a live photo. (In a polyclinic: Building — choose it.)",
      "4. Location — where you stand. (In a polyclinic: Timetable — photograph the board.)",
      "5. Hours — the days and hours they receive.",
      "6. Save — check, then press “Validate the customer”.",
      "",
      "Nothing is saved until you press “Validate the customer”. Choose a step below for its details.",
    ),
    ar: text(
      "توثيق العميل ست خطوات، خطوة في كل مرة. زر Next يبقى رمادياً حتى تكتمل الخطوة.",
      "",
      "١. Customer — تأكيد العميل الذي توثقه.",
      "٢. Where — في عيادته الخاصة، أو في مجمع عيادات أو مركز.",
      "٣. Signboard — صورة مباشرة للافتة. (في المجمع: Building — اختيار المبنى.)",
      "٤. Location — المكان الذي تقف فيه. (في المجمع: Timetable — تصوير جدول المواعيد.)",
      "٥. Hours — أيام وساعات الاستقبال.",
      "٦. Save — راجع ثم اضغط «Validate the customer».",
      "",
      "لا يُحفظ أي شيء حتى تضغط «Validate the customer». اختر خطوة من الأسفل لمعرفة تفاصيلها.",
    ),
  },

  // ── Validation: the six steps ──
  {
    key: "step_customer",
    group: "steps",
    when: "Step 1 — Customer",
    en: text(
      "Step 1 — Customer.",
      "Confirm this is the customer you are standing at.",
      "• If Phoenix asks for the full name, write the first name and the last name in their boxes, as the sign or the timetable spells them. The middle name is optional.",
      "• The phone number is optional.",
      "Then press Next.",
    ),
    ar: text(
      "الخطوة ١ — Customer.",
      "تأكد أن هذا هو العميل الذي تقف عنده.",
      "• إذا طلب فينيكس الاسم الكامل، اكتب الاسم الأول والاسم الأخير في خانتيهما كما هما على اللافتة أو في جدول المواعيد. الاسم الأوسط اختياري.",
      "• رقم التليفون اختياري.",
      "ثم اضغط Next.",
    ),
  },
  {
    key: "step_where",
    group: "steps",
    when: "Step 2 — Where",
    en: text(
      "Step 2 — Where.",
      "Choose where this customer receives:",
      "• In their own clinic — you photograph their signboard and capture the location.",
      "• In a polyclinic or centre — several customers behind one door. You photograph the timetable instead.",
      "Tap one and the form moves on.",
    ),
    ar: text(
      "الخطوة ٢ — Where.",
      "اختر أين يستقبل هذا العميل:",
      "• In their own clinic (في عيادته الخاصة) — تصوّر لافتته وتحدد الموقع.",
      "• In a polyclinic or centre (في مجمع عيادات أو مركز) — أكثر من عميل خلف باب واحد. تصوّر جدول المواعيد بدلاً من اللافتة.",
      "اضغط على اختيارك وستنتقل للخطوة التالية.",
    ),
  },
  {
    key: "step_signboard",
    group: "steps",
    when: "Step 3 — Signboard",
    en: text(
      "Step 3 — Signboard.",
      "Take a live photo of the signboard with the camera inside Phoenix.",
      "• Stand at the entrance, facing the sign.",
      "• The customer's name must be readable in the photo. For a hospital or a centre, it is the place's name.",
      "• Good light, and hold the phone still.",
      "• If the wrong lens opens, press Switch camera.",
      "If Phoenix cannot read a name, it asks for another photo and says what to fix.",
    ),
    ar: text(
      "الخطوة ٣ — Signboard.",
      "التقط صورة مباشرة للافتة بالكاميرا من داخل فينيكس.",
      "• قف عند المدخل في مواجهة اللافتة.",
      "• يجب أن يكون اسم العميل مقروءاً في الصورة. وللمستشفى أو المركز يكون اسم المكان نفسه.",
      "• إضاءة جيدة، وثبّت الموبايل.",
      "• إذا فُتحت العدسة الخطأ اضغط Switch camera.",
      "إذا لم يستطع فينيكس قراءة اسم، سيطلب صورة أخرى ويخبرك بما يجب إصلاحه.",
    ),
  },
  {
    key: "step_location",
    group: "steps",
    when: "Step 4 — Location",
    en: text(
      "Step 4 — Location.",
      "Capture the location while you stand at the entrance — the same place you took the photo.",
      "• Location must be allowed for Phoenix on your phone, with precise location switched on.",
      "• If you have just arrived, wait a few seconds, then capture.",
      "Then press Next.",
    ),
    ar: text(
      "الخطوة ٤ — Location.",
      "حدد الموقع وأنت واقف عند المدخل — نفس المكان الذي التقطت فيه الصورة.",
      "• يجب السماح لفينيكس باستخدام الموقع على موبايلك، مع تشغيل الموقع الدقيق.",
      "• إذا كنت وصلت للتو، انتظر ثوانٍ قليلة ثم حدد الموقع.",
      "ثم اضغط Next.",
    ),
  },
  {
    key: "step_building",
    group: "steps",
    when: "Step 3 in a polyclinic — Building",
    en: text(
      "Step 3 — Building.",
      "Choose the polyclinic or centre this customer receives in, and whether they receive there in the AM or the PM.",
      "• If the building is not in the list yet, add it once: a live photo of the sign on the building, the name exactly as the sign spells it, and what kind of place it is.",
      "• Do this while you are at the building.",
      "Then press Next.",
    ),
    ar: text(
      "الخطوة ٣ — Building.",
      "اختر المجمع أو المركز الذي يستقبل فيه هذا العميل، وهل يستقبل هناك صباحاً (AM) أم مساءً (PM).",
      "• إذا لم يكن المبنى في القائمة، أضفه مرة واحدة: صورة مباشرة للافتة المبنى، والاسم كما هو مكتوب على اللافتة بالضبط، ونوع المكان.",
      "• افعل ذلك وأنت موجود عند المبنى.",
      "ثم اضغط Next.",
    ),
  },
  {
    key: "step_timetable",
    group: "steps",
    when: "Step 4 in a polyclinic — Timetable",
    en: text(
      "Step 4 — Timetable.",
      "Photograph the timetable on the wall — the board that shows who receives and at what hours.",
      "• The whole board, straight on, readable, with this customer's name on it.",
      "• For a long board press “Add another photo of the timetable” — up to five photos.",
      "• Photograph the real board, not a picture of it on a screen.",
      "• If the timetable of this building is already on file, Phoenix tells you and you do not photograph it again.",
      "If Phoenix says “held for admin approval”, it is saved and you have nothing more to do for now.",
    ),
    ar: text(
      "الخطوة ٤ — Timetable.",
      "صوّر جدول المواعيد المعلق على الحائط — اللوحة التي توضح من يستقبل وفي أي ساعات.",
      "• اللوحة كاملة، من الأمام، مقروءة، وفيها اسم هذا العميل.",
      "• إذا كانت اللوحة طويلة اضغط «Add another photo of the timetable» — حتى خمس صور.",
      "• صوّر اللوحة الحقيقية، وليس صورة لها على شاشة.",
      "• إذا كان جدول هذا المبنى محفوظاً بالفعل، سيخبرك فينيكس ولن تحتاج لتصويره مرة أخرى.",
      "إذا ظهرت عبارة «held for admin approval» فقد تم الحفظ ولا يوجد شيء آخر مطلوب منك الآن.",
    ),
  },
  {
    key: "step_hours",
    group: "steps",
    when: "Step 5 — Hours",
    en: text("Step 5 — Hours.", "Tick the days this customer receives and set the hours for each day.", "Then press Next."),
    ar: text("الخطوة ٥ — Hours.", "علّم على الأيام التي يستقبل فيها العميل وحدد الساعات لكل يوم.", "ثم اضغط Next."),
  },
  {
    key: "step_save",
    group: "steps",
    when: "Step 6 — Save",
    en: text(
      "Step 6 — Save.",
      "Check the summary, then press “Validate the customer”. Nothing is saved until you press it.",
      "After that the customer may show “The system is checking this place” for a while. That is normal, and you have nothing more to do.",
    ),
    ar: text(
      "الخطوة ٦ — Save.",
      "راجع الملخص ثم اضغط «Validate the customer». لا يُحفظ أي شيء قبل الضغط عليه.",
      "بعدها قد تظهر على العميل عبارة «The system is checking this place» لبعض الوقت. هذا طبيعي ولا يوجد شيء آخر مطلوب منك.",
    ),
  },

  // ── Validation: what a "Validate again" notice said ──
  {
    key: "reason_schedule_missing",
    group: "reasons",
    when: "Validate again — no timetable in the photo",
    en: text(
      "Phoenix says: “{appSays}”",
      "",
      "What to do:",
      "1. Open this customer from To validate and go through the steps again.",
      "2. On the Timetable step, photograph the board on the wall that lists the names and the hours — the whole board, straight on, with light.",
      "3. For a long board press “Add another photo of the timetable” — up to five photos.",
      "",
      "If this place has no timetable at all, press the button below.",
    ),
    ar: text(
      "فينيكس يقول: «{appSays}»",
      "المعنى: لا يوجد جدول مواعيد في الصورة.",
      "",
      "المطلوب:",
      "١. افتح هذا العميل من To validate وأعد الخطوات.",
      "٢. في خطوة Timetable صوّر اللوحة المعلقة على الحائط التي فيها الأسماء والمواعيد — اللوحة كاملة، من الأمام، وبإضاءة جيدة.",
      "٣. إذا كانت اللوحة طويلة اضغط «Add another photo of the timetable» — حتى خمس صور.",
      "",
      "إذا لم يكن في هذا المكان جدول مواعيد أصلاً، اضغط الزر بالأسفل.",
    ),
  },
  {
    key: "reason_schedule_other_name",
    group: "reasons",
    when: "Validate again — the timetable shows another name",
    en: text(
      "Phoenix says: “{appSays}”",
      "",
      "What to do:",
      "1. Check that you chose the right building for this customer.",
      "2. On the Timetable step, photograph the part of the board where this customer's own name is written, with the hours beside it.",
      "3. If the board is long, add more photos — up to five.",
      "",
      "If this customer's name is not written on the board at all, press the button below.",
    ),
    ar: text(
      "فينيكس يقول: «{appSays}»",
      "المعنى: جدول المواعيد في الصورة لا يظهر فيه اسم هذا العميل.",
      "",
      "المطلوب:",
      "١. تأكد أنك اخترت المبنى الصحيح لهذا العميل.",
      "٢. في خطوة Timetable صوّر الجزء من اللوحة المكتوب فيه اسم هذا العميل نفسه وبجواره المواعيد.",
      "٣. إذا كانت اللوحة طويلة أضف صوراً أخرى — حتى خمس صور.",
      "",
      "إذا لم يكن اسم هذا العميل مكتوباً على اللوحة أصلاً، اضغط الزر بالأسفل.",
    ),
  },
  {
    key: "reason_short_name",
    group: "reasons",
    when: "Validate again — the name is too short",
    en: text(
      "Phoenix says: “{appSays}”",
      "",
      "What to do:",
      "1. Open this customer from To validate.",
      "2. On step 1 (Customer), write the first name and the last name in their boxes, exactly as the sign or the timetable spells them. The middle name is optional.",
      "3. A box cannot hold only الدين, الله, عبد or ابو, and the same name cannot be written twice side by side (محمد محمد is the one exception).",
      "4. Finish the steps and press “Validate the customer”.",
    ),
    ar: text(
      "فينيكس يقول: «{appSays}»",
      "المعنى: اكتب الاسم الأول والاسم الأخير للعميل كما هما على اللافتة أو في جدول المواعيد.",
      "",
      "المطلوب:",
      "١. افتح هذا العميل من To validate.",
      "٢. في الخطوة ١ (Customer) اكتب الاسم الأول والاسم الأخير في خانتيهما كما هما على اللافتة أو في الجدول بالضبط. الاسم الأوسط اختياري.",
      "٣. لا تُقبل «الدين» أو «الله» أو «عبد» أو «ابو» وحدها في خانة، ولا يُكتب نفس الاسم مرتين متتاليتين (الاستثناء الوحيد: محمد محمد).",
      "٤. أكمل الخطوات واضغط «Validate the customer».",
    ),
  },
  {
    key: "reason_wrong_name",
    group: "reasons",
    when: "Validate again — the sign shows another name",
    en: text(
      "Phoenix says: “{appSays}”",
      "",
      "What to do:",
      "1. Make sure you are at this customer's own entrance, not a neighbour's.",
      "2. Photograph the sign that carries this customer's name. For a hospital or a centre, the sign with the place's own name.",
      "3. If this customer receives inside a polyclinic or centre, go back to step 2 (Where) and choose “In a polyclinic or centre” — then you photograph the timetable instead.",
      "",
      "If the sign really shows a different name from your list, press “Still not working” and tell me what the sign says.",
    ),
    ar: text(
      "فينيكس يقول: «{appSays}»",
      "المعنى: الاسم على اللافتة في الصورة ليس اسم هذا العميل.",
      "",
      "المطلوب:",
      "١. تأكد أنك عند مدخل هذا العميل نفسه وليس مدخل جاره.",
      "٢. صوّر اللافتة التي عليها اسم هذا العميل. وللمستشفى أو المركز صوّر اللافتة التي عليها اسم المكان نفسه.",
      "٣. إذا كان العميل يستقبل داخل مجمع عيادات أو مركز، ارجع للخطوة ٢ (Where) واختر «In a polyclinic or centre» — وعندها تصوّر جدول المواعيد بدلاً من اللافتة.",
      "",
      "إذا كانت اللافتة فعلاً عليها اسم مختلف عن قائمتك، اضغط «مازالت لا تعمل» وقل لي ما المكتوب على اللافتة.",
    ),
  },
  {
    key: "reason_no_signboard",
    group: "reasons",
    when: "Validate again — the photo does not show the signboard",
    en: text(
      "Phoenix says: “{appSays}”",
      "",
      "If there is a sign: stand where it is readable and take the photo again.",
      "If you could not find a sign, answer this for me:",
      "Does this customer receive inside a polyclinic, a medical centre or a hospital — several customers behind one door?",
    ),
    ar: text(
      "فينيكس يقول: «{appSays}»",
      "المعنى: الصورة لا تظهر فيها لافتة العيادة.",
      "",
      "إذا كانت هناك لافتة: قف في مكان تكون فيه مقروءة وأعد التصوير.",
      "وإذا لم تجد لافتة، أجبني على هذا السؤال:",
      "هل يستقبل هذا العميل داخل مجمع عيادات أو مركز طبي أو مستشفى — أكثر من عميل خلف باب واحد؟",
    ),
  },
  {
    key: "reason_photo_of_paper",
    group: "reasons",
    when: "Validate again — the photo shows paper or a screen",
    en: text(
      "Phoenix says: “{appSays}”",
      "",
      "What to do:",
      "1. Open this customer from To validate.",
      "2. On the Signboard step take a live photo of the building and its sign, at the entrance.",
      "3. Do not photograph a printed paper, a card, or another phone's screen.",
    ),
    ar: text(
      "فينيكس يقول: «{appSays}»",
      "المعنى: الصورة فيها ورقة أو شاشة وليست العيادة نفسها.",
      "",
      "المطلوب:",
      "١. افتح هذا العميل من To validate.",
      "٢. في خطوة Signboard التقط صورة مباشرة للمبنى ولافتته عند المدخل.",
      "٣. لا تصوّر ورقة مطبوعة أو كارت أو شاشة موبايل آخر.",
    ),
  },
  {
    key: "reason_too_dark",
    group: "reasons",
    when: "Validate again — the photo is too dark or blurred",
    en: text(
      "Phoenix says: “{appSays}”",
      "",
      "What to do:",
      "1. Open this customer from To validate.",
      "2. Take the photo again with more light. In the evening, stand where the sign is lit.",
      "3. Wipe the lens, hold the phone still, and stand close enough that the name is readable.",
    ),
    ar: text(
      "فينيكس يقول: «{appSays}»",
      "المعنى: الصورة مظلمة أو مهزوزة ولا يمكن قراءتها.",
      "",
      "المطلوب:",
      "١. افتح هذا العميل من To validate.",
      "٢. أعد التصوير بإضاءة أفضل. وفي المساء قف حيث تكون اللافتة مضاءة.",
      "٣. امسح العدسة، وثبّت الموبايل، واقترب حتى يكون الاسم مقروءاً.",
    ),
  },
  {
    key: "reason_not_at_door",
    group: "reasons",
    when: "Validate again — the photo was not taken at the entrance",
    en: text(
      "Phoenix says: “{appSays}”",
      "",
      "What to do:",
      "1. Open this customer from To validate.",
      "2. Get out of the car and walk to the entrance.",
      "3. Take the photo standing at the door, facing the sign.",
    ),
    ar: text(
      "فينيكس يقول: «{appSays}»",
      "المعنى: الصورة لم تؤخذ عند المدخل — تبدو مأخوذة من بعيد أو من داخل سيارة.",
      "",
      "المطلوب:",
      "١. افتح هذا العميل من To validate.",
      "٢. انزل من السيارة واذهب إلى المدخل.",
      "٣. التقط الصورة وأنت واقف عند الباب في مواجهة اللافتة.",
    ),
  },
  {
    key: "reason_point_off",
    group: "reasons",
    when: "Validate again — the location does not match the photo",
    en: text(
      "Phoenix says: “{appSays}”",
      "",
      "What to do:",
      "1. In your phone's settings, allow location for Phoenix and switch precise location on.",
      "2. Stand at the entrance and wait a few seconds for the location to settle.",
      "3. Take the photo, then capture the location again without walking away.",
    ),
    ar: text(
      "فينيكس يقول: «{appSays}»",
      "المعنى: الموقع المحفوظ مع الصورة ليس المكان الذي التُقطت فيه.",
      "",
      "المطلوب:",
      "١. من إعدادات الموبايل اسمح لفينيكس باستخدام الموقع وشغّل الموقع الدقيق.",
      "٢. قف عند المدخل وانتظر ثوانٍ قليلة حتى يثبت الموقع.",
      "٣. التقط الصورة ثم حدد الموقع مرة أخرى دون أن تبتعد.",
    ),
  },

  // ── Validation: no signboard, no timetable ──
  {
    key: "nosign_q1",
    group: "no_sign",
    when: "The customer has no signboard — first question",
    en: "Does this customer receive inside a polyclinic, a medical centre or a hospital — several customers behind one door?",
    ar: "هل يستقبل هذا العميل داخل مجمع عيادات أو مركز طبي أو مستشفى — أكثر من عميل خلف باب واحد؟",
  },
  {
    key: "nosign_shared",
    group: "no_sign",
    when: "No signboard, inside a polyclinic or centre",
    en: text(
      "Then this customer does not need a signboard of their own.",
      "",
      "1. On step 2 (Where) choose “In a polyclinic or centre”.",
      "2. On the Building step choose the building. If it is not in the list, add it once with a live photo of the sign on the building.",
      "3. On the Timetable step photograph the board on the wall that shows who receives and at what hours.",
      "4. Tick the days and hours, then press “Validate the customer”.",
    ),
    ar: text(
      "إذن هذا العميل لا يحتاج لافتة خاصة به.",
      "",
      "١. في الخطوة ٢ (Where) اختر «In a polyclinic or centre».",
      "٢. في خطوة Building اختر المبنى. وإذا لم يكن في القائمة أضفه مرة واحدة بصورة مباشرة للافتة المبنى.",
      "٣. في خطوة Timetable صوّر اللوحة المعلقة على الحائط التي توضح من يستقبل وفي أي ساعات.",
      "٤. علّم على الأيام والساعات ثم اضغط «Validate the customer».",
    ),
  },
  {
    key: "nosign_q2",
    group: "no_sign",
    when: "No signboard, own clinic — second question",
    en: "Is there anything at the entrance with the customer's name on it — a small plate by the door, a sign on the balcony or the window, or the building's board of names?",
    ar: "هل يوجد عند المدخل أي شيء عليه اسم العميل — لوحة صغيرة بجوار الباب، أو لافتة على البلكونة أو الشباك، أو لوحة أسماء العمارة؟",
  },
  {
    key: "nosign_plate",
    group: "no_sign",
    when: "No signboard, but something at the entrance carries the name",
    en: text(
      "Then photograph that.",
      "",
      "• On the Signboard step take the live photo of it, standing at the entrance.",
      "• Close enough that the name is readable, and with light.",
      "Phoenix reads the name from the photo.",
    ),
    ar: text(
      "إذن صوّر هذا.",
      "",
      "• في خطوة Signboard التقط له الصورة المباشرة وأنت واقف عند المدخل.",
      "• اقترب حتى يكون الاسم مقروءاً، وبإضاءة جيدة.",
      "فينيكس يقرأ الاسم من الصورة.",
    ),
  },
  {
    key: "nosign_handover_ask",
    group: "no_sign",
    when: "No signboard and nothing with the name — before passing to you",
    en: text(
      "Understood. Some customers have nothing at the entrance with their name.",
      "I will pass this customer to Omar Gawish, who can validate them another way.",
      "",
      "Send me the customer's name as it is on your list, and a few words or a voice note about what is at the entrance.",
    ),
    ar: text(
      "مفهوم. بعض العملاء لا يوجد عند مدخلهم أي شيء عليه الاسم.",
      "سأحوّل هذا العميل إلى عمر جاويش، وهو يستطيع توثيقه بطريقة أخرى.",
      "",
      "أرسل لي اسم العميل كما هو في قائمتك، وكلمات قليلة أو رسالة صوتية عما يوجد عند المدخل.",
    ),
  },
  {
    key: "notimetable_handover_ask",
    group: "no_sign",
    when: "The building has no timetable — before passing to you",
    en: text(
      "Understood. Some buildings have no timetable on the wall.",
      "I will pass this to Omar Gawish.",
      "",
      "Send me the customer's name, the name of the building, and a few words or a voice note about what you found there.",
    ),
    ar: text(
      "مفهوم. بعض المباني لا يوجد بها جدول مواعيد على الحائط.",
      "سأحوّل هذا إلى عمر جاويش.",
      "",
      "أرسل لي اسم العميل، واسم المبنى، وكلمات قليلة أو رسالة صوتية عما وجدته هناك.",
    ),
  },
  {
    key: "name_not_on_board_ask",
    group: "no_sign",
    when: "The customer's name is not on the timetable — before passing to you",
    en: text(
      "Understood. I will pass this to Omar Gawish.",
      "",
      "Send me the customer's name, the name of the building, and a few words or a voice note about what the timetable shows.",
    ),
    ar: text(
      "مفهوم. سأحوّل هذا إلى عمر جاويش.",
      "",
      "أرسل لي اسم العميل، واسم المبنى، وكلمات قليلة أو رسالة صوتية عما هو مكتوب في جدول المواعيد.",
    ),
  },
  {
    key: "building_no_sign_ask",
    group: "no_sign",
    when: "The building itself has no sign — before passing to you",
    en: text(
      "Understood. I will pass this to Omar Gawish.",
      "",
      "Send me the name of the building, the customer's name, and a few words or a voice note about what is at its entrance.",
    ),
    ar: text(
      "مفهوم. سأحوّل هذا إلى عمر جاويش.",
      "",
      "أرسل لي اسم المبنى، واسم العميل، وكلمات قليلة أو رسالة صوتية عما يوجد عند مدخله.",
    ),
  },

  // ── Passing a chat to the owner ──
  {
    key: "handover_done",
    group: "handover",
    when: "A chat is passed to you",
    en: "I have passed this to Omar Gawish with everything you told me. Your ticket is {ticket}. The answer will reach you here.",
    ar: "حوّلت الموضوع إلى عمر جاويش بكل ما قلته لي. رقم تذكرتك {ticket}. سيرد عليك هنا.",
  },
  {
    key: "handover_done_customer",
    group: "handover",
    when: "A customer that cannot be validated at the door is passed to you",
    en: text(
      "I have passed this customer to Omar Gawish. Your ticket is {ticket}.",
      "You have nothing more to do for this customer for now — carry on with your other customers. The answer will reach you here.",
    ),
    ar: text(
      "حوّلت هذا العميل إلى عمر جاويش. رقم تذكرتك {ticket}.",
      "لا يوجد شيء آخر مطلوب منك لهذا العميل الآن — أكمل مع باقي عملائك. سيرد عليك هنا.",
    ),
  },
  {
    key: "handover_follow_up",
    group: "handover",
    when: "The person adds to a chat that is already with you",
    en: "Added to your ticket {ticket}.",
    ar: "تمت الإضافة إلى تذكرتك {ticket}.",
  },
  {
    key: "owner_reply",
    group: "handover",
    when: "Your reply, as the person receives it",
    en: text("Omar Gawish:", "{text}"),
    ar: text("عمر جاويش:", "{text}"),
  },
  {
    key: "closed_by_owner",
    group: "handover",
    when: "You close a ticket",
    en: "Omar Gawish has closed ticket {ticket}. If it is not solved, write to me again.",
    ar: "أغلق عمر جاويش التذكرة {ticket}. إذا لم تُحل المشكلة، اكتب لي مرة أخرى.",
  },
  {
    key: "bot_error",
    group: "handover",
    when: "The bot fails while answering",
    en: "Something went wrong on my side. Your message is saved and Omar Gawish has been told.",
    ar: "حدث خطأ من جانبي. رسالتك محفوظة وتم إبلاغ عمر جاويش.",
  },

  {
    key: "handover_done_night",
    group: "handover",
    when: "A chat is passed to you during the night hours you set",
    en: "I have passed this to Omar Gawish with everything you told me. Your ticket is {ticket}. It is night now, so it will be seen in the morning; the answer will reach you here.",
    ar: "حوّلت الموضوع إلى عمر جاويش بكل ما قلته لي. رقم تذكرتك {ticket}. الوقت الآن ليل، فسيُقرأ في الصباح، وسيصلك الرد هنا.",
  },
  {
    key: "owner_handling",
    group: "handover",
    when: "You press “I'll handle it”",
    en: "Omar Gawish has seen ticket {ticket} and is handling it personally. The answer will reach you here.",
    ar: "رأى عمر جاويش التذكرة {ticket} ويتولاها بنفسه. سيصلك الرد هنا.",
  },
  {
    key: "standin_reply",
    group: "handover",
    when: "A reply from the stand-in you named, while you are away",
    en: text("{name}, on behalf of Omar Gawish:", "{text}"),
    ar: text("{name}، نيابةً عن عمر جاويش:", "{text}"),
  },
  {
    key: "standin_handling",
    group: "handover",
    when: "Your stand-in presses “I'll handle it”",
    en: "{name} has seen ticket {ticket} on behalf of Omar Gawish and is handling it. The answer will reach you here.",
    ar: "رأى {name} التذكرة {ticket} نيابةً عن عمر جاويش ويتولاها. سيصلك الرد هنا.",
  },
  {
    key: "closed_by_standin",
    group: "handover",
    when: "Your stand-in closes a ticket",
    en: "{name} has closed ticket {ticket} on behalf of Omar Gawish. If it is not solved, write to me again.",
    ar: "أغلق {name} التذكرة {ticket} نيابةً عن عمر جاويش. إذا لم تُحل المشكلة، اكتب لي مرة أخرى.",
  },

  // ── Messages the bot starts itself (Phase 3) ──
  // Nobody asked for these, so each is short, says who it is from, and asks for nothing. An outage notice
  // goes out only on the owner's own tap; `{screen}` is the screen's name as the app's own error table
  // names it, and the "general" text is sent instead when that name is a catch-all or is not fit to send.
  {
    key: "outage_notice",
    group: "outreach",
    when: "You press “Tell them” on a screen that is failing for several people",
    en: text(
      "A note from Phoenix Support.",
      "“{screen}” is not working properly for several people right now. It is not you, and it is not your phone.",
      "It is known and it is being worked on. Please try again a little later; you do not need to do anything else.",
    ),
    ar: text(
      "رسالة من دعم فينيكس.",
      "«{screen}» لا يعمل بشكل سليم الآن عند عدة أشخاص. المشكلة ليست منك وليست من هاتفك.",
      "المشكلة معروفة ويجري العمل على حلها. حاول مرة أخرى بعد قليل، ولا يلزمك فعل أي شيء آخر.",
    ),
  },
  {
    key: "outage_notice_general",
    group: "outreach",
    when: "You press “Tell them” and the failing screen has no name of its own",
    en: text(
      "A note from Phoenix Support.",
      "Part of Phoenix is not working properly for several people right now. It is not you, and it is not your phone.",
      "It is known and it is being worked on. Please try again a little later; you do not need to do anything else.",
    ),
    ar: text(
      "رسالة من دعم فينيكس.",
      "جزء من فينيكس لا يعمل بشكل سليم الآن عند عدة أشخاص. المشكلة ليست منك وليست من هاتفك.",
      "المشكلة معروفة ويجري العمل على حلها. حاول مرة أخرى بعد قليل، ولا يلزمك فعل أي شيء آخر.",
    ),
  },
  {
    key: "outage_over",
    group: "outreach",
    when: "You press “It is fixed” — sent to the people who were told",
    en: "“{screen}” is working again. Thank you for your patience. If it still does not work for you, write to me here.",
    ar: "عاد «{screen}» للعمل. شكراً لصبرك. إذا لم يعمل معك بعد، اكتب لي هنا.",
  },
  {
    key: "outage_over_general",
    group: "outreach",
    when: "You press “It is fixed” and the screen has no name of its own",
    en: "Phoenix is working properly again. Thank you for your patience. If something still does not work for you, write to me here.",
    ar: "عاد فينيكس للعمل بشكل سليم. شكراً لصبرك. إذا كان هناك شيء لا يعمل معك بعد، اكتب لي هنا.",
  },
  {
    key: "returned_reminder",
    group: "outreach",
    when: "A request returned to somebody for changes has waited a full day untouched — once",
    en: text(
      "A reminder from Phoenix Support.",
      "A request of yours was returned to you for changes, and it is still waiting for you:",
      "",
      "{requests}",
      "",
      "Open it in Phoenix, make the change and send it again: {link}",
      "If something about it is not clear, write to me here.",
    ),
    ar: text(
      "تذكير من دعم فينيكس.",
      "أُعيد إليك طلب لتعديله، ومازال في انتظارك:",
      "",
      "{requests}",
      "",
      "افتحه على فينيكس، أجرِ التعديل ثم أرسله مرة أخرى: {link}",
      "إذا كان هناك شيء غير واضح، اكتب لي هنا.",
    ),
  },

  // ── Buttons ──
  { key: "btn_confirm_in_phoenix", group: "buttons", when: "Opens Phoenix to confirm who the person is", en: "Confirm in Phoenix", ar: "التأكيد من فينيكس" },
  { key: "btn_validation", group: "buttons", when: "Menu", en: "Validating a customer", ar: "توثيق عميل" },
  { key: "btn_other", group: "buttons", when: "Menu", en: "Something else", ar: "شيء آخر" },
  { key: "btn_owner", group: "buttons", when: "Menu, and under every guide", en: "Talk to Omar Gawish", ar: "التحدث مع عمر جاويش" },
  { key: "btn_new", group: "buttons", when: "Under a ticket that is with you", en: "A new question", ar: "سؤال جديد" },
  { key: "btn_solved", group: "buttons", when: "Under every guide", en: "Solved, thank you", ar: "تم الحل، شكراً" },
  { key: "btn_stuck", group: "buttons", when: "Under every guide", en: "Still not working", ar: "مازالت لا تعمل" },
  { key: "btn_still_pending", group: "buttons", when: "Under the Not validated yet guide", en: "I pressed it, still Not validated yet", ar: "ضغطت عليه ومازال Not validated yet" },
  { key: "btn_val_again", group: "buttons", when: "Validation menu", en: "It says “Validate again”", ar: "ظهر لي «Validate again»" },
  { key: "btn_val_timetable", group: "buttons", when: "Validation menu", en: "The timetable", ar: "جدول المواعيد" },
  { key: "btn_val_name", group: "buttons", when: "Validation menu", en: "The customer's name", ar: "اسم العميل" },
  { key: "btn_val_nosign", group: "buttons", when: "Validation menu", en: "There is no signboard", ar: "لا توجد لافتة" },
  { key: "btn_val_photo", group: "buttons", when: "Validation menu", en: "The photo or the camera", ar: "الصورة أو الكاميرا" },
  { key: "btn_val_location", group: "buttons", when: "Validation menu", en: "The location", ar: "الموقع" },
  { key: "btn_val_google", group: "buttons", when: "Validation menu", en: "The Google Maps notice", ar: "رسالة خرائط جوجل" },
  { key: "btn_val_pending", group: "buttons", when: "Validation menu", en: "I validated, it still says Not validated", ar: "وثّقته ومازال Not validated yet" },
  { key: "btn_val_steps", group: "buttons", when: "Validation menu", en: "Show me the steps", ar: "اعرض لي الخطوات" },
  { key: "btn_val_else", group: "buttons", when: "Validation menu", en: "Something else in validation", ar: "شيء آخر في التوثيق" },
  { key: "btn_reason_schedule_missing", group: "buttons", when: "What the notice said", en: "No timetable in the photo", ar: "لا يوجد جدول مواعيد في الصورة" },
  { key: "btn_reason_schedule_other_name", group: "buttons", when: "What the notice said", en: "The timetable shows another name", ar: "الجدول لا يظهر فيه اسم العميل" },
  { key: "btn_reason_short_name", group: "buttons", when: "What the notice said", en: "Write the first and last name", ar: "اكتب الاسم الأول والأخير" },
  { key: "btn_reason_wrong_name", group: "buttons", when: "What the notice said", en: "The sign shows another name", ar: "اللافتة عليها اسم آخر" },
  { key: "btn_reason_no_signboard", group: "buttons", when: "What the notice said", en: "The photo does not show the signboard", ar: "الصورة لا تظهر فيها اللافتة" },
  { key: "btn_reason_photo_of_paper", group: "buttons", when: "What the notice said", en: "The photo shows paper or a screen", ar: "الصورة فيها ورقة أو شاشة" },
  { key: "btn_reason_too_dark", group: "buttons", when: "What the notice said", en: "The photo is too dark or blurred", ar: "الصورة مظلمة أو مهزوزة" },
  { key: "btn_reason_not_at_door", group: "buttons", when: "What the notice said", en: "Not taken at the entrance", ar: "لم تؤخذ عند المدخل" },
  { key: "btn_reason_point_off", group: "buttons", when: "What the notice said", en: "The location does not match the photo", ar: "الموقع لا يطابق الصورة" },
  { key: "btn_reason_unknown", group: "buttons", when: "What the notice said", en: "It did not say why", ar: "لم يذكر السبب" },
  { key: "btn_step_customer", group: "buttons", when: "The steps", en: "1 · Customer", ar: "١ · Customer" },
  { key: "btn_step_where", group: "buttons", when: "The steps", en: "2 · Where", ar: "٢ · Where" },
  { key: "btn_step_signboard", group: "buttons", when: "The steps", en: "3 · Signboard", ar: "٣ · Signboard" },
  { key: "btn_step_location", group: "buttons", when: "The steps", en: "4 · Location", ar: "٤ · Location" },
  { key: "btn_step_building", group: "buttons", when: "The steps", en: "3 · Building (polyclinic)", ar: "٣ · Building (مجمع عيادات)" },
  { key: "btn_step_timetable", group: "buttons", when: "The steps", en: "4 · Timetable (polyclinic)", ar: "٤ · Timetable (مجمع عيادات)" },
  { key: "btn_step_hours", group: "buttons", when: "The steps", en: "5 · Hours", ar: "٥ · Hours" },
  { key: "btn_step_save", group: "buttons", when: "The steps", en: "6 · Save", ar: "٦ · Save" },
  { key: "btn_shared_yes", group: "buttons", when: "No signboard", en: "Yes, in a polyclinic or centre", ar: "نعم، في مجمع أو مركز" },
  { key: "btn_shared_no", group: "buttons", when: "No signboard", en: "No, their own clinic", ar: "لا، عيادته الخاصة" },
  { key: "btn_plate_yes", group: "buttons", when: "No signboard", en: "Yes, something carries the name", ar: "نعم، يوجد شيء عليه الاسم" },
  { key: "btn_plate_no", group: "buttons", when: "No signboard", en: "No, nothing with the name", ar: "لا، لا يوجد شيء عليه الاسم" },
  { key: "btn_no_timetable", group: "buttons", when: "Timetable guides", en: "There is no timetable", ar: "لا يوجد جدول مواعيد" },
  { key: "btn_name_not_on_board", group: "buttons", when: "Timetable guides", en: "The name is not on the timetable", ar: "الاسم غير موجود في الجدول" },
  { key: "btn_building_no_sign", group: "buttons", when: "Polyclinic guide", en: "The building has no sign", ar: "المبنى ليس له لافتة" },
  { key: "btn_cannot_open_phoenix", group: "buttons", when: "Under “I need to confirm who you are”", en: "I cannot open Phoenix", ar: "لا أستطيع فتح فينيكس" },
  { key: "btn_help_signin", group: "buttons", when: "Something else", en: "I cannot sign in", ar: "لا أستطيع تسجيل الدخول" },
  { key: "btn_help_leave", group: "buttons", when: "Something else", en: "My leave balance", ar: "رصيد إجازاتي" },
  { key: "btn_help_requests", group: "buttons", when: "Something else", en: "Where is my request?", ar: "أين وصل طلبي؟" },
  { key: "btn_help_payslip", group: "buttons", when: "Something else", en: "My payslip", ar: "قسيمة راتبي" },
  { key: "btn_help_details", group: "buttons", when: "Something else", en: "My mobile number or address is wrong", ar: "رقم موبايلي أو عنواني غير صحيح" },
  { key: "btn_fix_mobile_number", group: "buttons", when: "Which detail of your record", en: "My mobile number", ar: "رقم موبايلي" },
  { key: "btn_fix_home_address", group: "buttons", when: "Which detail of your record", en: "My home address", ar: "عنوان سكني" },
  { key: "btn_help_guides", group: "buttons", when: "Something else", en: "How do I do something in Phoenix?", ar: "كيف أفعل شيئاً على فينيكس؟" },
  { key: "btn_help_reaction", group: "buttons", when: "Something else", en: "A patient's reaction to a medicine", ar: "أثر جانبي لدواء على مريض" },
  { key: "btn_help_product", group: "buttons", when: "Something else", en: "A product or medical question", ar: "سؤال عن منتج أو معلومة طبية" },
  { key: "btn_help_else", group: "buttons", when: "Something else", en: "None of these", ar: "ليس أياً من هذه" },
] as const satisfies readonly Entry[];

export type SupportWordingKey = (typeof ENTRIES)[number]["key"];

export const SUPPORT_WORDING: readonly Entry[] = ENTRIES;
export const SUPPORT_WORDING_KEYS: readonly SupportWordingKey[] = ENTRIES.map((entry) => entry.key);

const BY_KEY = new Map<string, Entry>(ENTRIES.map((entry) => [entry.key, entry]));

/** Telegram's own ceiling is 4,096 characters; a guide stays well inside it so tokens never push it over. */
export const SUPPORT_WORDING_MAX_LENGTH = 3500;
/** A button is one line on a phone. */
export const SUPPORT_BUTTON_MAX_LENGTH = 48;

export function isSupportWordingKey(value: unknown): value is SupportWordingKey {
  return typeof value === "string" && BY_KEY.has(value);
}

export function supportWordingDefault(key: SupportWordingKey, language: SupportBotLanguage): string {
  const entry = BY_KEY.get(key);
  if (!entry) throw new Error(`Unknown support wording: ${key}`);
  return language === "ar" ? entry.ar : entry.en;
}

/** The `{tokens}` a text carries, each once, in the order they first appear. */
export function supportWordingTokens(body: string): string[] {
  return [...new Set((body.match(/\{[a-zA-Z]+\}/g) ?? []).map((token) => token.slice(1, -1)))];
}

/** The owner's edits, keyed `<key>:<language>`. A missing key means the default above. */
export type SupportWordingOverrides = ReadonlyMap<string, string>;

export function supportWordingOverrideKey(key: string, language: SupportBotLanguage): string {
  return `${key}:${language}`;
}

/**
 * What is wrong with an edit, in the owner's words; empty when it may be saved.
 *
 * An edit that drops a `{token}` its default carries is refused: `{ticket}` is the number a person quotes
 * and `{appSays}` is the app's own sentence, and a text without them would still send — just emptier — with
 * nothing anywhere saying so. (The same fault emptied two password emails on 7 Oct 2026.)
 */
export function supportWordingViolations(input: { bodyText: string; key: string; language: SupportBotLanguage }): string[] {
  const entry = BY_KEY.get(input.key);
  if (!entry) return ["This wording is not one the bot uses."];
  const body = input.bodyText.trim();
  const problems: string[] = [];
  if (!body) return ["Write the text, or press Reset to bring back the original."];
  const max = entry.group === "buttons" ? SUPPORT_BUTTON_MAX_LENGTH : SUPPORT_WORDING_MAX_LENGTH;
  if (body.length > max) problems.push(`This is ${body.length} characters; the most this text can hold is ${max}.`);
  if (entry.group === "buttons" && /\n/.test(body)) problems.push("A button is one line.");
  const allowed = supportWordingTokens(entry.en);
  const present = supportWordingTokens(body);
  for (const token of allowed) {
    if (!present.includes(token)) problems.push(`Keep {${token}} in the text — the bot fills it in when it sends.`);
  }
  for (const token of present) {
    if (!allowed.includes(token)) problems.push(`{${token}} is not something the bot can fill in here.`);
  }
  problems.push(...supportForbiddenTextProblems(body));
  return problems;
}

/**
 * The text to send: the owner's edit when one is saved and still valid, else the default, with its tokens
 * filled. A token with no value is replaced by nothing rather than sent as `{braces}` to an employee.
 */
export function renderSupportWording(
  key: SupportWordingKey,
  language: SupportBotLanguage,
  overrides: SupportWordingOverrides,
  tokens: Readonly<Record<string, string>> = {},
): string {
  const saved = overrides.get(supportWordingOverrideKey(key, language))?.trim();
  const body = saved && supportWordingViolations({ bodyText: saved, key, language }).length === 0 ? saved : supportWordingDefault(key, language);
  return body.replace(/\{([a-zA-Z]+)\}/g, (_match, name: string) => tokens[name] ?? "").trim();
}

/** Both languages in one message, for somebody the bot cannot yet address in their own. */
export function renderSupportWordingBilingual(key: SupportWordingKey, overrides: SupportWordingOverrides, tokens: Readonly<Record<string, string>> = {}): string {
  return `${renderSupportWording(key, "en", overrides, tokens)}\n\n${renderSupportWording(key, "ar", overrides, tokens)}`;
}
