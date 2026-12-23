/**
 * PRIVATE REPLIES TO FACEBOOK AND INSTAGRAM COMMENTS — the rules, with no database, no network and no clock of its own.
 *
 * The owner (22 Dec 2026): "anyone who asks a price under a post gets a private reply and can order."
 *
 *   1. Every five minutes, while the switch on /admin/satoslim/comments is ON (it starts OFF), Phoenix reads the comments
 *      of the last 24 hours under Satoslim's posts and running ads, on Facebook and Instagram.
 *   2. A comment that asks the price, the details or how to order, AND NOTHING ELSE (./reader.ts), gets ONE private
 *      message: the offers and a link to order. One the rules do not understand is read twice more (./readings.ts), and
 *      gets it only when both readings say the same.
 *      One that asks only whether it is in pharmacies gets the owner's pharmacy reply instead (23 Dec 2026: "Yes, send it").
 *   3. A comment about health, a complaint, a shop asking for a quantity, or anything still not understood is NEVER
 *      answered. It is listed for the team, and that person gets no automatic message at all.
 *   4. Anything else (thanks, a tag, a joke) is left alone and not kept.
 *
 * 🔴 ONE PRIVATE REPLY PER COMMENT IS META'S RULE, and one per PERSON in seven days is ours. The row in
 * satoslim_comment_replies is the claim, written before the send, so two runs can never both answer.
 *
 * 🔴 WHERE META HIDES THE WRITER, IT IS ONE PER COMMENT (owner, 23 Dec 2026: "Yes, one per comment"). Facebook names
 * almost nobody, yet says of each comment whether a private reply may go (`can_reply_privately`), and that answer is
 * enough. He took the two costs knowing them: whoever asks under two posts gets it twice, and somebody whose health
 * question stands in another comment still gets the price (2 and 1 of 82 people on Instagram, where the names show).
 *
 * 🔴 THE PAGE'S OWN AUTOMATIC MESSAGE GOES FIRST: Meta Business Suite already answers "ممكن تفاصيل" on Facebook. Phoenix
 * waits two minutes, then asks Meta whether the comment can still be answered (`can_reply_privately`).
 *
 * 🔴 NOTHING IN THE REPLY MAY CLAIM A RESULT: the main ad account is one Meta warning from restriction until Feb 2027.
 *
 * Pure so tests/satoslim-comment-replies.test.ts and the screen can load it.
 */

import { normaliseArabic, SATOSLIM_OFFERS, SATOSLIM_TEAM_PHONE } from "../whatsapp/rules";

import { readComment, worthReadingAgain, type CommentTeamReason } from "./reader";

export type CommentPlatform = "facebook" | "instagram";

export const COMMENT_PLATFORM_LABELS: Record<CommentPlatform, string> = { facebook: "Facebook", instagram: "Instagram" };

/** The Railway variable. Apart from the read-only health token on purpose: this one can send. */
export const SATOSLIM_COMMENTS_TOKEN_ENV = "META_COMMENTS_ACCESS_TOKEN";

/** What that token must be allowed to do. Meta's own names, for the recipe and the screen. */
export const SATOSLIM_COMMENTS_PERMISSIONS = [
  "ads_read",
  "business_management",
  "instagram_basic",
  "instagram_manage_comments",
  "instagram_manage_messages",
  "pages_manage_metadata",
  "pages_messaging",
  "pages_read_engagement",
  "pages_read_user_content",
  "pages_show_list",
] as const;

// ── Limits ──

/** The page's own automatic message gets this long to go first. */
export const COMMENT_MIN_AGE_MS = 2 * 60 * 1000;
/** Older than a day is not answered: Meta allows seven days, but a late price reads as spam. */
export const COMMENT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** What each run reads: an hour more than it answers, so a comment that came too late is still written down. */
export const COMMENT_READ_MS = 25 * 60 * 60 * 1000;
/** One person gets at most one private reply in this long, whatever they comment on. */
export const COMMENT_PERSON_EVERY_MS = 7 * 24 * 60 * 60 * 1000;
export const COMMENT_SENDS_PER_RUN = 20;
/** In any 24 hours. */
export const COMMENT_SENDS_PER_DAY = 200;
/** One comment is offered to Meta at most this many times when Meta refuses the connection; then it is failed. */
export const COMMENT_TRIES = 3;
/** After a refusal, or "too many calls", nothing is sent for this long. */
export const COMMENT_PAUSE_MS = 30 * 60 * 1000;
/** What ends the reading and the sending at once: the token is dead, so every further call is refused too. */
export const DEAD_TOKEN: ReadonlySet<number | null> = new Set([102, 190]);
/**
 * Meta's id of a person serves two rules, one message in seven days and none to whoever waits for a person, so it is
 * emptied after this long, or once the team answered them.
 */
export const COMMENT_PERSON_KEPT_MS = 8 * 24 * 60 * 60 * 1000;
/** Instagram's limit on a message is 1,000 BYTES, and an Arabic letter is two. */
export const COMMENT_REPLY_MAX_BYTES = 1000;
export const COMMENT_TEXT_KEPT = 300;

// ── The reply ──

const STORE_PRODUCT = "https://satoslim.myeasyorders.com/products/SatoSlim";
/** The campaign name on the link, so the orders these replies bring are counted. */
export const COMMENT_CAMPAIGN = "comment_reply";

/** The same words for a person to copy, with the store's plain address. */
export function pharmacyReplyToCopy(): string {
  return SATOSLIM_PHARMACY_REPLY.replaceAll("{link}", STORE_PRODUCT);
}

export function commentOrderLink(platform: CommentPlatform): string {
  return `${STORE_PRODUCT}?utm_source=${platform}&utm_medium=comment&utm_campaign=${COMMENT_CAMPAIGN}`;
}

const BOX_WORDS: Record<number, string> = { 1: "علبة واحدة", 2: "علبتين" };

/** The offers, from the same list the WhatsApp bot sells from, so a price changes in one place. */
export function commentOffersText(): string {
  return SATOSLIM_OFFERS.map((offer) => {
    const boxes = BOX_WORDS[offer.boxes] ?? `${offer.boxes} علب`;
    return offer.was > offer.price ? `• ${boxes}: ${offer.price} جنيه بدل ${offer.was}` : `• ${boxes}: ${offer.price} جنيه`;
  }).join("\n");
}

/** {offers} and {link} are filled at send time. The shipping is the store's own 75 EGP to every governorate. */
export const SATOSLIM_DEFAULT_COMMENT_REPLY =
  "أهلاً بيك 💚 دي أسعار ساتوسليم:\n{offers}\nالشحن 75 جنيه لأي محافظة، والدفع عند الاستلام.\nاطلب من هنا:\n{link}\nولو عندك أي سؤال عن الطلب، اكتبه لنا هنا.";

/**
 * Is it in pharmacies? 🔒 The owner approved these words (23 Dec 2026, "Approve the reply") and that Phoenix sends them ("Yes, send
 * it"): a changed letter needs his new yes. It names El Ezaby, the chain he named, and says ring the branch first, because the
 * sales files hold the chain's total and never which branch has a box.
 */
export const SATOSLIM_PHARMACY_REPLY =
  "أيوه 💚 ساتوسليم موجود في سلاسل صيدليات كبيرة زي العزبي. اتصلوا بالفرع الأول واتأكدوا إنه متوفر.\nولو عايزينه لحد البيت، اطلبوه من هنا والدفع عند الاستلام: {link}";

export function commentReplyText(body: string, platform: CommentPlatform): string {
  return body.replaceAll("{offers}", commentOffersText()).replaceAll("{link}", commentOrderLink(platform)).trim();
}

export function commentReplyBytes(body: string): number {
  // Instagram's link is the longer one, and Instagram has the tighter limit.
  return new TextEncoder().encode(commentReplyText(body, "instagram")).length;
}

/** Words the reply may never carry: a claim, a promise or a delivery time. Stems, after normaliseArabic. */
const FORBIDDEN_IN_REPLY = [
  // Health, and what it does to a body.
  "علاج", "دواء", "طبيعي", "فعال", "حرق", "شهيه", "تخسيس", "رجيم", "كيلو", "وزن", "دهون", "سكر", "انسولين", "دكتور", "طبيب", "خسي", "خسس", "يخس", "تخس", "نخس",
  "نحف", "نحيف", "رشاق", "رشيق", "كرش", "مقاس", "مثالي", "قوام", "جسم", "يسد", "سعرات", "ينزل", "تنزل", "اعشاب", "صحه", "الصحه", "كيميا", "كيماو", "اضرار", "ضرر",
  // A promise, a result or a licence.
  "مضمون", "ضمان", "نتيج", "نتائج", "مذهل", "مجرب", "سريع", "بسرعه", "وزاره", "مرخص", "ترخيص", "معتمد", "في الميه", "بالميه", "محدوده",
  // A delivery time.
  "ايام", "ساعه", "ساعات", "امتي", "خلال", "بكره", "بكرا", "يومين",
];
const FORBIDDEN_WHOLE_WORDS = ["امن", "امنه", "دوا", "يوم", "صحي", "عشبي"];

/** Every reason this wording cannot be sent, in plain words. Empty = it can. */
export function commentReplyViolations(body: string): string[] {
  const text = body.trim();
  if (!text) return ["Write the reply."];
  const problems: string[] = [];
  if (!text.includes("{link}")) problems.push("Keep {link} in the reply: it becomes the link to order.");
  if (/\S\{link\}|\{link\}\S/.test(text)) problems.push("Leave a space or a new line on both sides of {link}, or the words stick to the address.");
  for (const match of text.matchAll(/\{([^{}]*)\}/g)) {
    if (match[1] !== "link" && match[1] !== "offers") problems.push(`{${match[1]}} is not a blank this reply knows. Use {offers} and {link}.`);
  }
  const own = text.replace(/\{[^{}]*\}/g, " ");
  if (/[{}]/.test(own)) problems.push("There is a { or } on its own. Take it out.");
  const bytes = commentReplyBytes(text);
  if (bytes > COMMENT_REPLY_MAX_BYTES) problems.push(`The reply is too long for Instagram: ${bytes} of ${COMMENT_REPLY_MAX_BYTES}. An Arabic letter counts as two.`);
  if (/[a-z]{2,}/i.test(own)) problems.push("Write the reply in Arabic only.");
  const flat = normaliseArabic(own);
  const words = flat.split(" ");
  const found = [...FORBIDDEN_IN_REPLY.filter((word) => flat.includes(word)), ...FORBIDDEN_WHOLE_WORDS.filter((word) => words.includes(word))];
  if (/[%٪]/.test(own)) found.push("%");
  if (found.length > 0) problems.push(`Take out: ${[...new Set(found)].join("، ")}. Meta may count it as a health claim, a promise or a delivery time.`);
  // The prices come from the store's own offers, so a typed one can only be wrong the day they change.
  const digits = own.replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
  const typed = digits.replace(SATOSLIM_TEAM_PHONE, " ").replace(/(?<!\d)75 جنيه/, " ");
  if (/\d{2,}|جنيه/.test(typed)) problems.push("Leave the prices to {offers}. The one amount you may type is the shipping, 75 جنيه.");
  return problems;
}

// ── What the team's list keeps ──

/** Why a person must read it, as the page says it. */
export const COMMENT_TEAM_WORDS: Record<CommentTeamReason, string> = {
  complaint: "a complaint or an order already placed",
  health: "a health question",
  unclear: "anything else Phoenix does not understand",
  wholesale: "a shop asking for a quantity",
};

/** A price question Phoenix understood and Meta would not let it answer on Instagram, so a person does. */
export const COMMENT_INSTAGRAM_CLOSED = "instagram closed";

export function commentTeamWords(reason: string | null): string {
  if (reason === COMMENT_INSTAGRAM_CLOSED) return "a price or pharmacy question on Instagram, where Meta does not let Phoenix send the message";
  return COMMENT_TEAM_WORDS[reason as CommentTeamReason] ?? "for a person to read";
}

/** A message still "being sent" after this long was stopped in the middle, by a deploy for one. */
const COMMENT_STUCK_MS = 15 * 60 * 1000;

/** What became of one comment, as the page says it. Never "sent" for a message Meta did not confirm. `answering` = the replies are on. */
export function commentOutcomeWords(row: { status: string; reason: string | null; commentedAt: string; /** When Phoenix last took it up. */ actedAt: string }, now: Date, answering: boolean): string {
  const because = row.reason ? ` ${row.reason}` : "";
  if (row.status === "sent") return `Answered in private${row.reason ? `. ${row.reason}` : ""}`;
  if (row.status === "team") return `For the team: ${commentTeamWords(row.reason)}`;
  if (row.status === "claimed") {
    return now.getTime() - Date.parse(row.actedAt) > COMMENT_STUCK_MS ? "Stopped in the middle, so it may or may not have gone, and it is not sent again. Open the comment to check." : "Being answered now";
  }
  if (row.status === "unsure") return `Meta did not confirm the message, so it may or may not have gone, and it is not sent again.${because}`;
  if (row.status === "waiting") {
    if (now.getTime() - Date.parse(row.commentedAt) > COMMENT_READ_MS) return `Not answered: Meta refused the message, and it is too late now.${because}`;
    return answering ? `Meta refused the message; Phoenix tries again.${because}` : `Not answered: Meta refused the message, and the replies are off now.${because}`;
  }
  if (row.status === "failed") return `Not answered.${because}`;
  return row.reason ?? "Not answered.";
}

/** Eight digits or more, whatever is typed between them: "0100–123–4567", "٠١٠*١٢٣٤*٥٦٧٨", "010 , 1234 , 5678". */
const TYPED_NUMBER = /\p{Nd}(?:[^\p{L}\p{Nd}]{0,4}\p{Nd}){7,}/gu;

/**
 * The words kept on the team's list: no phone number, email address or other person's @name typed in public is copied
 * into Phoenix. Cut by whole characters: half an emoji is refused by the database, and one such comment would fail
 * every run.
 */
export function keptCommentText(text: string): string {
  const clean = text
    .replace(/\p{Cs}/gu, "")
    .replace(/\p{Cc}/gu, " ")
    .replace(TYPED_NUMBER, "[phone number]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email address]")
    .replace(/@[\p{L}\p{N}_.]+/gu, "[name]")
    .replace(/\s+/g, " ")
    .trim();
  return [...clean].slice(0, COMMENT_TEXT_KEPT).join("");
}

// ── Which comments this run acts on ──

export type SatoslimComment = {
  platform: CommentPlatform;
  id: string;
  text: string;
  /** ISO time. */
  at: string;
  /** Meta's id of the person for this page, or the Instagram username; null when Meta did not say who, as it does for almost every Facebook comment. */
  personId: string | null;
  /** The page or the Instagram account itself wrote it. */
  own: boolean;
  /** Facebook says so per comment; null on Instagram, which does not say. */
  canReply: boolean | null;
  link: string | null;
};

/** `later`: the same person's other comment is answered first, or Meta neither named them nor allowed a reply yet. Nothing is written, so the next run looks again. */
export type CommentPlan = { comment: SatoslimComment; status: "reply" | "team" | "skipped" | "later"; reason: string | null; /** The pharmacy reply goes, not the prices. */ about?: "pharmacies" };

export const COMMENT_SKIP_WORDS = {
  answered: "Meta says this comment cannot get another private message, most likely because the page's own automatic message already went.",
  person: "This person already got a private reply in the last seven days.",
  late: "Not answered in its first 24 hours, so it is left: a late price reads as spam.",
  first: "This person asked under another comment too, and that one is answered first.",
  team: "This person also wrote something the team must answer, so no automatic message goes.",
  unnamed: "Meta did not say who wrote it, or that a private reply may go, so nobody was messaged.",
} as const;

/** Beside a message that was the pharmacy reply and not the prices. */
export const COMMENT_PHARMACY_SENT = "It asks only about pharmacies, so it gets the pharmacy reply.";

/** Beside a message the two readings (./readings.ts) decided, so he can always tell which ones those were. */
export const COMMENT_READ_TWICE = "Read twice more, and both readings found a price question.";

/**
 * What to do with what was read, oldest first. `since` is when the switch, or that channel, was turned on: nothing
 * older is ever answered, so turning it on never messages yesterday's people. `known` holds every comment already
 * settled in the table.
 */
export function planComments(input: {
  comments: readonly SatoslimComment[];
  known: ReadonlySet<string>;
  /** personKey of everyone privately answered in the last seven days, by Phoenix or by the page's own message. */
  people: ReadonlySet<string>;
  /** personKey of everyone on the team's list in the last seven days, or still waiting there. */
  withTeam: ReadonlySet<string>;
  since: Record<CommentPlatform, string | null>;
  now: Date;
  /** commentKey of the comments the rules did not understand and both readings did. It can only add a reply. */
  understood?: ReadonlySet<string>;
}): CommentPlan[] {
  const now = input.now.getTime();
  const seen = new Set(input.known);
  const people = new Set(input.people);
  const answeredNow = new Set<string>();
  // Health, a complaint and a shop are never overruled, whatever is in the set.
  const readTwice = new Set(input.comments.filter((comment) => input.understood?.has(commentKey(comment)) && worthReadingAgain(comment.text)).map(commentKey));
  const verdicts = new Map(input.comments.filter((comment) => !comment.own).map((comment) => [commentKey(comment), readTwice.has(commentKey(comment)) ? ({ action: "reply" } as const) : readComment(comment.text)]));
  // 🔴 "انا عندي السكر" and then "بكام" is one person with a health question, whichever came first and however new.
  const withTeam = new Set(input.withTeam);
  for (const comment of input.comments) {
    const person = personKey(comment);
    const verdict = verdicts.get(commentKey(comment));
    // One the rules do not understand and that is settled already was answered (`people`) or waits with the team
    // (`input.withTeam`), and those two say which. Health and a complaint count whatever became of them.
    if (person && verdict?.action === "team" && !(verdict.why === "unclear" && input.known.has(commentKey(comment)))) withTeam.add(person);
  }
  const plans: CommentPlan[] = [];
  for (const comment of [...input.comments].sort((a, b) => a.at.localeCompare(b.at))) {
    const at = Date.parse(comment.at);
    const since = Date.parse(input.since[comment.platform] ?? "");
    const key = commentKey(comment);
    const verdict = verdicts.get(key);
    if (!verdict || verdict.action === "none" || seen.has(key)) continue;
    if (!Number.isFinite(since) || !Number.isFinite(at) || at < since || now - at < COMMENT_MIN_AGE_MS) continue;
    seen.add(key);
    if (verdict.action === "team") {
      plans.push({ comment, reason: verdict.why, status: "team" });
      continue;
    }
    const person = personKey(comment);
    // 🔴 The readings never take a comment off the team's list for nothing: it is answered now, or a person reads it.
    // `sendReplies` (./run.ts) keeps the same promise when Meta refuses it.
    const twice = readTwice.has(key);
    const skip = (reason: string) => void plans.push(twice ? { comment, reason: "unclear", status: "team" } : { comment, reason, status: "skipped" });
    if (person && withTeam.has(person)) skip(COMMENT_SKIP_WORDS.team);
    else if (comment.canReply === false) {
      // The page's own message went to them: it counts as this week's.
      if (person) people.add(person);
      skip(COMMENT_SKIP_WORDS.answered);
    }
    // 🔴 A hidden writer is answered only on Meta's own "yes" for that comment. The page's own words never get one, so
    // they cannot be taken for a buyer's. With neither a name nor a yes, the next run may bring one, or a permission put
    // right, so a buyer is given up only when the day is over.
    else if (!person && comment.canReply !== true) {
      if (twice || now - at > COMMENT_MAX_AGE_MS) skip(COMMENT_SKIP_WORDS.unnamed);
      else plans.push({ comment, reason: COMMENT_SKIP_WORDS.unnamed, status: "later" });
    }
    else if (person && people.has(person)) skip(COMMENT_SKIP_WORDS.person);
    // Meta may still refuse the first one, and then this one is their only chance: nothing is written yet.
    else if (person && answeredNow.has(person)) plans.push({ comment, reason: COMMENT_SKIP_WORDS.first, status: "later" });
    else if (now - at > COMMENT_MAX_AGE_MS) skip(COMMENT_SKIP_WORDS.late);
    else {
      if (person) answeredNow.add(person);
      if ("about" in verdict && verdict.about) plans.push({ about: verdict.about, comment, reason: COMMENT_PHARMACY_SENT, status: "reply" });
      else plans.push({ comment, reason: twice ? COMMENT_READ_TWICE : null, status: "reply" });
    }
  }
  return plans;
}

/**
 * The comments worth two more readings now: those that would be answered if both understood them, and a second one by the
 * same person, which holds them back until it is understood too. Whoever the week, the team's list, the hour or Meta rules
 * out already is left out, so nothing is read, or paid for, in vain.
 */
export function commentsToReadAgain(input: Omit<Parameters<typeof planComments>[0], "understood">): SatoslimComment[] {
  const unclear = new Set(input.comments.filter((comment) => !comment.own && worthReadingAgain(comment.text)).map(commentKey));
  if (unclear.size === 0) return [];
  return planComments({ ...input, understood: unclear })
    .filter((plan) => unclear.has(commentKey(plan.comment)) && (plan.status === "reply" || plan.status === "later"))
    .map((plan) => plan.comment);
}

export function commentKey(comment: { platform: string; id: string }): string {
  return `${comment.platform}:${comment.id}`;
}

export function personKey(comment: { platform: string; personId: string | null }): string | null {
  return comment.personId ? `${comment.platform}:${comment.personId}` : null;
}

/** This many comments that nobody could be answered under is a missing permission, never chance. */
const NOBODY_OPEN = 3;

/** Meta neither says who wrote it nor lets a private reply go. */
const closed = (comment: SatoslimComment): boolean => !comment.personId && comment.canReply !== true;

/**
 * Meta names nobody and allows no reply at all, so nobody can be answered. `refused` = the page already says so: then
 * even one such comment is the same fault, and only one that can be answered ends it.
 */
export function nobodyOpen(comments: readonly SatoslimComment[], refused: boolean): boolean {
  const people = comments.filter((comment) => !comment.own);
  return people.length >= (refused ? 1 : NOBODY_OPEN) && people.every(closed);
}

/**
 * The platforms where that is so. One or two hidden comments with a plain "no" from Meta are most likely the page's own
 * automatic message, which went first: that is an ordinary day, never a fault to tell him about.
 */
export function closedPlatforms(comments: readonly SatoslimComment[]): CommentPlatform[] {
  return (["facebook", "instagram"] as const).filter((platform) => {
    const there = comments.filter((comment) => comment.platform === platform && !comment.own);
    return there.length > 0 && there.every(closed) && (there.length >= NOBODY_OPEN || there.some((comment) => comment.canReply === null));
  });
}

/** One line of "what Phoenix would do", for the page. `none` = left alone; `early` = under two minutes old. */
export type CommentPreviewRow = {
  key: string;
  platform: CommentPlatform;
  text: string;
  at: string;
  link: string | null;
  outcome: "reply" | "team" | "skipped" | "later" | "none" | "done" | "early";
  reason: string | null;
};
export type CommentPreview =
  | { ok: false; problem: string }
  | { ok: true; /** Something was left unread, in words. */ problem: string | null; postsRead: number; postsAsked: number; total: number; wouldReply: number; /** Could not be read twice just now, so they are shown as the team's. */ unread: number; rows: CommentPreviewRow[] };

// ── What a refusal from Meta means ──

export type CommentSendResult = { ok: true } | { ok: false; code: number | null; subcode: number | null; reason: string; /** No answer came back, so it may have been sent. */ unsure: boolean };

/**
 * Meta's detail codes that stop everything, whatever the main code says (Messenger Platform error codes, read 23 Dec
 * 2026): the page is restricted from sending, blocked from Instagram messages, "bothersome or abusive", or limited.
 */
const BLOCKED_SUBCODES = new Set([1893063, 2534029, 2018338, 1390008]);
/** Detail codes about ONE person or one chat, under main codes (10, 100, 200) that otherwise mean a permission. */
const ONE_PERSON_SUBCODES = new Set([1545041, 1893015, 2018001, 2018065, 2018108, 2018278, 2018300, 2018336, 2534014, 2534022, 2534025, 2534037]);
/** Instagram's own "already has a reply", under the main code -1 (seen 23 Dec 2026 on three comments the team had answered by hand). */
const INSTAGRAM_ANSWERED = 2534023;
/** The Instagram account is not linked to the page, or not allowed to use messages. */
const LINK_SUBCODES = new Set([2534013, 2534041, 2534077]);

/**
 * `comment`: this one comment cannot be answered; go on to the next.
 * `answered`: it already had its one private message, from the page itself, from a person answering by hand, or from a try Meta never confirmed.
 * `passing`: Meta's own fault for a moment: the comment waits for the next run, up to three tries.
 * `connection`: the token or a permission: nothing will go until it is put right, so the comment waits. On Instagram alone it goes to a person (./run.ts).
 * `busy`: too many calls for now: the run stops and the comment waits for the next one.
 * `blocked`: Meta says the page is sending too much or broke a policy: Phoenix switches the replies OFF by itself.
 */
export function refusalKind(code: number | null, subcode: number | null = null): "comment" | "answered" | "passing" | "connection" | "busy" | "blocked" {
  if (code === 368 || code === 1390008 || code === 2022 || (subcode !== null && BLOCKED_SUBCODES.has(subcode))) return "blocked";
  if (code === 10900 || subcode === INSTAGRAM_ANSWERED) return "answered";
  if (subcode !== null && ONE_PERSON_SUBCODES.has(subcode)) return "comment";
  if (code === 36103 || (subcode !== null && LINK_SUBCODES.has(subcode))) return "connection";
  if (code === null) return "comment";
  // "Unknown error", "service unavailable" and "temporary send failure": Meta's own words are to try again.
  if (code === 1 || code === 2 || code === 1200) return "passing";
  if (code === 190 || code === 102 || code === 3 || code === 10 || (code >= 200 && code <= 299)) return "connection";
  // 80000 to 80014 are Meta's limits per page, Instagram account and Messenger.
  if (code === 4 || code === 9 || code === 17 || code === 32 || code === 341 || code === 613 || (code >= 80000 && code <= 80014)) return "busy";
  return "comment";
}

// ── Settings ──

export type CommentSettingsRow = {
  enabled?: boolean | null;
  enabled_at?: string | null;
  facebook_on?: boolean | null;
  instagram_on?: boolean | null;
  reply_body?: string | null;
  connection?: string | null;
  connection_detail?: string | null;
  last_run_at?: string | null;
  last_read_at?: string | null;
  pending_alert?: string | null;
  next_send_at?: string | null;
  facebook_on_at?: string | null;
  instagram_on_at?: string | null;
  posts_read?: number | null;
  comments_read?: number | null;
  updated_at?: string | null;
};

export type CommentConnection = "never" | "ok" | "trouble" | "refused" | "blocked";

export type CommentSettings = {
  enabled: boolean;
  enabledAt: string | null;
  facebookOn: boolean;
  instagramOn: boolean;
  replyBody: string;
  customised: boolean;
  connection: CommentConnection;
  connectionDetail: string | null;
  lastRunAt: string | null;
  lastReadAt: string | null;
  /** A Telegram the Super Admin has not received yet; every run tries it again. */
  pendingAlert: string | null;
  /** Meta refused, so nothing is sent before this. Null when the last message went. */
  nextSendAt: string | null;
  /** When that channel was last turned back on. */
  onAt: Record<CommentPlatform, string | null>;
  /** What the last run read, or null before the first. */
  postsRead: number | null;
  commentsRead: number | null;
};

const CONNECTIONS: readonly CommentConnection[] = ["never", "ok", "trouble", "refused", "blocked"];

/** A missing or unreadable row is the defaults, and the switch OFF. */
export function commentSettingsFromRow(row: CommentSettingsRow | null | undefined): CommentSettings {
  const body = typeof row?.reply_body === "string" && row.reply_body.trim() ? row.reply_body.trim() : null;
  return {
    commentsRead: typeof row?.comments_read === "number" ? row.comments_read : null,
    connection: CONNECTIONS.find((known) => known === row?.connection) ?? "never",
    connectionDetail: row?.connection_detail?.trim() || null,
    customised: body !== null,
    enabled: row?.enabled === true,
    enabledAt: row?.enabled_at ?? null,
    facebookOn: row?.facebook_on !== false,
    instagramOn: row?.instagram_on !== false,
    lastReadAt: row?.last_read_at ?? null,
    lastRunAt: row?.last_run_at ?? null,
    nextSendAt: row?.next_send_at ?? null,
    onAt: { facebook: row?.facebook_on_at ?? null, instagram: row?.instagram_on_at ?? null },
    // As it was saved, to the last space: it is cleared by comparing the two.
    pendingAlert: row?.pending_alert?.trim() ? row.pending_alert : null,
    postsRead: typeof row?.posts_read === "number" ? row.posts_read : null,
    replyBody: body ?? SATOSLIM_DEFAULT_COMMENT_REPLY,
  };
}

/** Nothing on that channel written before this is answered: the later of the switch and the channel going on. */
export function answersSince(settings: Pick<CommentSettings, "enabledAt" | "onAt">): Record<CommentPlatform, string | null> {
  const since = (platform: CommentPlatform): string | null => {
    const channel = settings.onAt[platform];
    return settings.enabledAt && channel && Date.parse(channel) > Date.parse(settings.enabledAt) ? channel : settings.enabledAt;
  };
  return { facebook: since("facebook"), instagram: since("instagram") };
}

export type CommentSettingsPatch = { enabled?: boolean; facebookOn?: boolean; instagramOn?: boolean; /** Blank = back to the default. */ replyBody?: string };

/**
 * The row a save writes. Turning the switch on, or a channel back on, starts from this moment: nobody who commented while
 * it was off is ever messaged. Throws on a wording the guard refuses.
 */
export function commentSettingsWrite(current: CommentSettings, patch: CommentSettingsPatch, now: Date): CommentSettingsRow {
  const row: CommentSettingsRow = {};
  if (patch.enabled !== undefined) row.enabled = patch.enabled;
  if (patch.facebookOn !== undefined) row.facebook_on = patch.facebookOn;
  if (patch.instagramOn !== undefined) row.instagram_on = patch.instagramOn;
  // Each channel starts from its own moment, so turning Instagram back on never drops whoever waits on Facebook.
  if (patch.facebookOn === true && !current.facebookOn) row.facebook_on_at = now.toISOString();
  if (patch.instagramOn === true && !current.instagramOn) row.instagram_on_at = now.toISOString();
  if (patch.enabled === true && !current.enabled) {
    row.enabled_at = now.toISOString();
    // A fresh start: what Meta said before he turned it on is not what it says now.
    row.connection = "never";
    row.connection_detail = null;
    row.next_send_at = null;
  }
  if (patch.replyBody !== undefined) {
    const body = patch.replyBody.trim() || SATOSLIM_DEFAULT_COMMENT_REPLY;
    const problems = commentReplyViolations(body);
    if (problems.length > 0) throw new Error(problems.join(" "));
    row.reply_body = body === SATOSLIM_DEFAULT_COMMENT_REPLY ? null : body;
  }
  return row;
}

/** With no run for this long while the switch is on, the page says so instead of "Connected". */
const COMMENT_STALE_MS = 45 * 60 * 1000;

export type CommentStanding = { /** Price questions are being answered now. */ working: boolean; words: string };

/** Where the replies stand, in one sentence, and whether anybody is really answered. `connected` = the token is on this server. */
export function commentStanding(settings: CommentSettings, connected: boolean, now: Date): CommentStanding {
  const not = (words: string): CommentStanding => ({ words, working: false });
  if (!connected) return not("Not connected: Meta has not given Phoenix leave to read and answer comments yet.");
  if (commentReplyViolations(settings.replyBody).length > 0) return not("Nobody is answered: the saved message no longer passes the check on its wording. Correct it below.");
  const detail = settings.connectionDetail ? ` Why: ${settings.connectionDetail}` : "";
  if (settings.connection === "blocked") return not(`Phoenix switched the replies off by itself, because Meta refused them as too many or against a policy.${detail}`);
  if (!settings.enabled) return not("Nothing is read while the switch is off.");
  if (!settings.facebookOn && !settings.instagramOn) return not("Nobody is answered: Facebook and Instagram are both left out below.");
  const last = Date.parse(settings.lastRunAt ?? "");
  const waitingSince = Math.max(Number.isFinite(last) ? last : 0, Date.parse(settings.enabledAt ?? "") || 0);
  if (now.getTime() - waitingSince > COMMENT_STALE_MS) return not("Nobody is answered: the five-minute run has not come for more than 45 minutes.");
  if (settings.connection === "refused") return not(`Nobody is answered. Phoenix keeps trying, every half hour at most.${detail}`);
  if (Date.parse(settings.nextSendAt ?? "") > now.getTime()) return not(`Nobody is answered for half an hour at most: Phoenix waits, then tries again.${detail}`);
  if (settings.connection === "trouble") return { words: `Not every comment was read or answered on the last run; Phoenix keeps trying.${detail}`, working: true };
  if (settings.connection === "ok" && settings.commentsRead === 0) return { words: "Connected, but no comment at all was found in the last day. If people are commenting, Meta is hiding them from Phoenix: a permission is missing.", working: true };
  if (settings.connection === "ok") return { words: "Connected: nothing was wrong on the last run.", working: true };
  return not("Connected. The first read is within five minutes.");
}
