/**
 * PRIVATE REPLIES TO FACEBOOK AND INSTAGRAM COMMENTS — the rules, with no database, no network and no clock of its own.
 *
 * The owner (22 Dec 2026): "anyone who asks a price under a post gets a private reply and can order."
 *
 *   1. Every five minutes, while the switch on /admin/satoslim/comments is ON (it starts OFF), Phoenix reads the comments
 *      of the last 24 hours under Satoslim's posts and running ads, on Facebook and Instagram.
 *   2. A comment that asks the price, the details or how to order gets ONE private message: the offers and a link to order.
 *   3. A comment about health, or a complaint, is NEVER answered. It is listed for the team with a link to it.
 *   4. Anything else (thanks, a tag, a joke) is left alone and not kept.
 *
 * 🔴 ONE PRIVATE REPLY PER COMMENT IS META'S RULE, and one per PERSON in seven days is ours. The row in
 * satoslim_comment_replies is the claim, written before the send, so two runs can never both answer.
 *
 * 🔴 THE PAGE'S OWN AUTOMATIC MESSAGE GOES FIRST: Meta Business Suite already answers "ممكن تفاصيل" on Facebook. Phoenix
 * waits two minutes, then asks Meta whether the comment can still be answered (`can_reply_privately`).
 *
 * 🔴 NOTHING IN THE REPLY MAY CLAIM A RESULT: the main ad account is one Meta warning from restriction until Feb 2027.
 *
 * Pure so tests/satoslim-comment-replies.test.ts and the screen can load it.
 */

import { mentionsHealth } from "../whatsapp/health-words";
import { normaliseArabic, SATOSLIM_OFFERS } from "../whatsapp/rules";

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
/** One person gets at most one private reply in this long, whatever they comment on. */
export const COMMENT_PERSON_EVERY_MS = 7 * 24 * 60 * 60 * 1000;
export const COMMENT_SENDS_PER_RUN = 20;
/** In any 24 hours. */
export const COMMENT_SENDS_PER_DAY = 200;
/** Instagram's limit on a message is 1,000 BYTES, and an Arabic letter is two. */
export const COMMENT_REPLY_MAX_BYTES = 1000;
/** A longer comment is a story, not a question about the price: a person reads it. */
export const COMMENT_LONG = 220;
export const COMMENT_TEXT_KEPT = 300;

// ── The reply ──

const STORE_PRODUCT = "https://satoslim.myeasyorders.com/products/SatoSlim";
/** The campaign name on the link, so the orders these replies bring are counted. */
export const COMMENT_CAMPAIGN = "comment_reply";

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

export function commentReplyText(body: string, platform: CommentPlatform): string {
  return body.replaceAll("{offers}", commentOffersText()).replaceAll("{link}", commentOrderLink(platform)).trim();
}

export function commentReplyBytes(body: string): number {
  // Instagram's link is the longer one, and Instagram has the tighter limit.
  return new TextEncoder().encode(commentReplyText(body, "instagram")).length;
}

/** Words the reply may never carry: a claim, a promise or a delivery time. Stems, after normaliseArabic. */
const FORBIDDEN_IN_REPLY = [
  "علاج", "دواء", "طبيعي", "فعال", "حرق", "شهيه", "تخسيس", "رجيم", "مضمون", "كيلو", "وزن", "دهون", "سكر", "انسولين", "دكتور", "طبيب",
  "محدوده", "ايام عمل", "ساعه", "امتي",
];
const FORBIDDEN_WHOLE_WORDS = ["امن", "امنه", "دوا", "يخس", "خسي"];

/** Every reason this wording cannot be sent, in plain words. Empty = it can. */
export function commentReplyViolations(body: string): string[] {
  const text = body.trim();
  if (!text) return ["Write the reply."];
  const problems: string[] = [];
  if (!text.includes("{link}")) problems.push("Keep {link} in the reply: it becomes the link to order.");
  for (const match of text.matchAll(/\{([^}]*)\}/g)) {
    if (match[1] !== "link" && match[1] !== "offers") problems.push(`{${match[1]}} is not a blank this reply knows. Use {offers} and {link}.`);
  }
  const bytes = commentReplyBytes(text);
  if (bytes > COMMENT_REPLY_MAX_BYTES) problems.push(`The reply is too long for Instagram: ${bytes} of ${COMMENT_REPLY_MAX_BYTES}. An Arabic letter counts as two.`);
  const own = text.replace(/\{[^}]*\}/g, " ");
  if (/[a-z]{2,}/i.test(own)) problems.push("Write the reply in Arabic only.");
  const flat = normaliseArabic(own);
  const words = flat.split(" ");
  const found = [...FORBIDDEN_IN_REPLY.filter((word) => flat.includes(word)), ...FORBIDDEN_WHOLE_WORDS.filter((word) => words.includes(word))];
  if (/100\s*%|١٠٠\s*٪|١٠٠\s*%/.test(own)) found.push("100%");
  if (found.length > 0) problems.push(`Take out: ${found.join("، ")}. Meta may count it as a health claim, a promise or a delivery time.`);
  return problems;
}

// ── Reading a comment ──

export type CommentVerdict =
  /** Asks the price, the details or how to order. */
  | { action: "reply" }
  /** A person reads it: never an automatic answer. */
  | { action: "team"; why: "health" | "complaint" }
  /** Nothing to answer. */
  | { action: "none" };

/** Parts of words that make a comment a health matter, beyond the WhatsApp bot's whole words ("للحوامل", "لمرضى الضغط"). */
const HEALTH_PARTS = /(سكر|(?<!ا)ضغط|حامل|حوامل|رضع|رضاع|كبد|غده|قولون|جرعه|اعراض|اضرار|ضرر|مضر|خطر|دواء|ادويه|علاج|مريض|مرضي|كلوي|القلب|امراض قلب|عندي قلب|سيوله|صرع|روماتيزم|تكميم|كوليسترول|(?:مشكله|مشاكل|تعبان[ه]?) في|بنتي|ابني|طفل|اطفال|مراهق|عمر(?:ي|ها|ه)(?= |$)|\d+ ?(?:سنه|سنين)|ينفع ل(?!و ))/;
const HEALTH_WHOLE = ["امن", "امان", "ربو", "الربو", "السن", "safe"];

/** Somebody unhappy, or asking after an order already placed. A price sent to them makes it worse. */
const COMPLAINT_PARTS = /(نصاب|نصب|حرامي|غشاش|مغشوش|مقلب|زباله|محدش رد|محدش بيرد|محدش كلم|محدش اتصل|محدش تواصل|مبتردوش|مش بتردو|مجاش|مجتش|ماجاش|وصلش|وصلنيش|وصلناش|مش وصل|لسه مستني|ناقص|لسه موصل|اتاخر|متاخر|مرتجع|استرجاع|ارجعه|فلوسي|شكوي|حمايه المستهلك|مفيش نتيجه|مش شغال|ملوش لازمه|كدب|كذب|scam|fake|refund)/;
/** "I ordered", "my order", "cancel it": the order exists already. */
const PLACED_ORDER_WORDS = new Set(["طلبت", "طلبته", "طلبتها", "طلبتو", "طلبي", "اوردري", "وصلني", "وصلتني", "استلمت", "استلمته", "الغي", "الغيه", "الغيت", "الغاء", "نلغي", "يلغي", "تلغي", "تلغو"]);

const PRICE_WORDS = new Set([
  "بكام", "بكم", "بكا", "سعر", "السعر", "سعره", "سعرها", "سعرو", "بسعر", "الاسعار", "اسعار", "اسعاركم", "تمن", "التمن", "تمنه", "ثمن", "الثمن", "ثمنه",
  "تفاصيل", "التفاصيل", "تفصيل", "عرض", "العرض", "عروض", "العروض", "خصم", "الخصم",
  "price", "prices", "cost", "details", "offer", "offers", "bkam", "bekam", "bikam", "b7am", "se3r", "el3r", "tafasel",
]);
const ORDER_WORDS = new Set([
  "اطلب", "اطلبه", "اطلبها", "اطلبو", "نطلب", "اشتري", "اشتريه", "اشتريها", "الشراء", "شراء", "احجز", "احجزه", "اجيبه", "اجيبو", "الاقيه", "الاقي",
  "buy", "purchase", "atlob", "atlobo",
]);
/**
 * The order as a thing: "الاوردر فين" is a buyer chasing an order, "ازاي اعمل اوردر" is somebody who wants one. So it is
 * answered only beside a word that asks for one, or alone; anything else about an order is for a person.
 */
const ORDER_NOUNS = new Set(["الطلب", "طلب", "اوردر", "الاوردر", "order", "orders"]);
const ORDER_ASKING = new Set(["عايز", "عايزه", "عاوز", "عاوزه", "ازاي", "ممكن", "اعمل", "نعمل", "حابه", "حابب", "how", "want"]);
/** Asking for it: "عايزه", with a word that is the product or nothing else. */
const WANT_WORDS = new Set(["عايز", "عايزه", "عاوز", "عاوزه", "محتاج", "محتاجه", "ابغي", "اريد", "3ayza", "3ayz", "3awza"]);
const PRODUCT_WORDS = new Set(["ساتوسليم", "ساتو", "سليم", "علبه", "علبتين", "علب", "العلبه", "المنتج", "منتج", "satoslim", "واحده", "واحد"]);
/** "مش عايز", "غالي": the word is there but nobody is asking. */
const NOT_ASKING = /(مش عايز|مش عاوز|مش محتاج|مش هطلب|مش هشتري|محدش يشتري|متشتروش|بلاش تشترو|غالي|مبالغ)/;
/** "How much" alone also means "how many": how many kilos, how many pills. */
const COUNTED_THINGS = /(كيلو|وزن|قرص|حبه|يوم|شهر|مره|سنه)/;

const latinDigits = (text: string): string => text.replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));

/** What one comment asks for. Health first, then a complaint, then the price: the safe answer always wins. */
export function readComment(text: string): CommentVerdict {
  const flat = normaliseArabic(latinDigits(text));
  if (!flat) return { action: "none" };
  const words = flat.split(" ");
  if (mentionsHealth(text) || HEALTH_PARTS.test(flat) || HEALTH_WHOLE.some((word) => words.includes(word))) return { action: "team", why: "health" };
  if (COMPLAINT_PARTS.test(flat) || words.some((word) => PLACED_ORDER_WORDS.has(word))) return { action: "team", why: "complaint" };
  const order = words.some((word) => ORDER_NOUNS.has(word));
  if (order && words.includes("فين")) return { action: "team", why: "complaint" };
  if (text.trim().length > COMMENT_LONG || NOT_ASKING.test(flat)) return { action: "none" };
  if (words.some((word) => PRICE_WORDS.has(word) || ORDER_WORDS.has(word))) return { action: "reply" };
  if (/how much|b\s?kam/.test(flat)) return { action: "reply" };
  if (order) return words.length === 1 || words.some((word) => ORDER_ASKING.has(word) || PRODUCT_WORDS.has(word)) ? { action: "reply" } : { action: "team", why: "complaint" };
  if (words.includes("كام") && !COUNTED_THINGS.test(flat)) return { action: "reply" };
  if (words.some((word) => WANT_WORDS.has(word)) && (words.length === 1 || words.some((word) => PRODUCT_WORDS.has(word)))) return { action: "reply" };
  return { action: "none" };
}

/** The words kept on the team's list: no phone number a person typed in public is copied into Phoenix. */
export function keptCommentText(text: string): string {
  return text
    .replace(/[\d٠-٩][\d٠-٩\s().+-]{6,}[\d٠-٩]/g, "[phone number]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, COMMENT_TEXT_KEPT);
}

// ── Which comments this run acts on ──

export type SatoslimComment = {
  platform: CommentPlatform;
  id: string;
  text: string;
  /** ISO time. */
  at: string;
  /** Meta's id of the person for this page, or the Instagram username; null when Meta did not say who. */
  personId: string | null;
  /** The page or the Instagram account itself wrote it. */
  own: boolean;
  /** Facebook says so per comment; null on Instagram, which does not say. */
  canReply: boolean | null;
  link: string | null;
};

export type CommentPlan = { comment: SatoslimComment; status: "reply" | "team" | "skipped"; reason: string | null };

export const COMMENT_SKIP_WORDS = {
  answered: "Meta says this comment cannot get another private message, most likely because the page's own automatic message already went.",
  person: "This person already got a private reply in the last seven days.",
} as const;

/**
 * What to do with what was read, oldest first. `since` is when the switch was turned on: nothing older is ever answered,
 * so turning it on never messages yesterday's people. `known` holds every comment already in the table.
 */
export function planComments(input: {
  comments: readonly SatoslimComment[];
  known: ReadonlySet<string>;
  /** personKey of everyone privately answered in the last seven days. */
  people: ReadonlySet<string>;
  since: string | null;
  now: Date;
}): CommentPlan[] {
  const since = input.since ? Date.parse(input.since) : Number.NaN;
  if (!Number.isFinite(since)) return [];
  const now = input.now.getTime();
  const seen = new Set(input.known);
  const people = new Set(input.people);
  const plans: CommentPlan[] = [];
  for (const comment of [...input.comments].sort((a, b) => a.at.localeCompare(b.at))) {
    const at = Date.parse(comment.at);
    const key = commentKey(comment);
    if (comment.own || seen.has(key) || !Number.isFinite(at) || at < since) continue;
    if (now - at < COMMENT_MIN_AGE_MS || now - at > COMMENT_MAX_AGE_MS) continue;
    const verdict = readComment(comment.text);
    if (verdict.action === "none") continue;
    seen.add(key);
    if (verdict.action === "team") {
      plans.push({ comment, reason: verdict.why, status: "team" });
      continue;
    }
    const person = personKey(comment);
    if (comment.canReply === false) plans.push({ comment, reason: COMMENT_SKIP_WORDS.answered, status: "skipped" });
    else if (person && people.has(person)) plans.push({ comment, reason: COMMENT_SKIP_WORDS.person, status: "skipped" });
    else {
      if (person) people.add(person);
      plans.push({ comment, reason: null, status: "reply" });
    }
  }
  return plans;
}

export function commentKey(comment: { platform: string; id: string }): string {
  return `${comment.platform}:${comment.id}`;
}

export function personKey(comment: { platform: string; personId: string | null }): string | null {
  return comment.personId ? `${comment.platform}:${comment.personId}` : null;
}

// ── What a refusal from Meta means ──

export type CommentSendResult = { ok: true } | { ok: false; code: number | null; reason: string; /** No answer came back, so it may have been sent. */ unsure: boolean };

/**
 * `comment`: this one comment cannot be answered; go on to the next.
 * `connection`: the token or a permission: nothing will go until it is put right, so the comment waits.
 * `busy`: too many calls for now: the run stops and the comment waits for the next one.
 * `blocked`: Meta says the page is sending too much or broke a policy: Phoenix switches the replies OFF by itself.
 */
export function refusalKind(code: number | null): "comment" | "connection" | "busy" | "blocked" {
  if (code === 368 || code === 1390008) return "blocked";
  if (code === null) return "comment";
  if (code === 190 || code === 102 || code === 3 || code === 10 || (code >= 200 && code <= 299)) return "connection";
  // 80000 to 80014 are Meta's limits per page, Instagram account and Messenger.
  if (code === 4 || code === 17 || code === 32 || code === 613 || (code >= 80000 && code <= 80014)) return "busy";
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
};

const CONNECTIONS: readonly CommentConnection[] = ["never", "ok", "trouble", "refused", "blocked"];

/** A missing or unreadable row is the defaults, and the switch OFF. */
export function commentSettingsFromRow(row: CommentSettingsRow | null | undefined): CommentSettings {
  const body = typeof row?.reply_body === "string" && row.reply_body.trim() ? row.reply_body.trim() : null;
  return {
    connection: CONNECTIONS.find((known) => known === row?.connection) ?? "never",
    connectionDetail: row?.connection_detail?.trim() || null,
    customised: body !== null,
    enabled: row?.enabled === true,
    enabledAt: row?.enabled_at ?? null,
    facebookOn: row?.facebook_on !== false,
    instagramOn: row?.instagram_on !== false,
    lastReadAt: row?.last_read_at ?? null,
    lastRunAt: row?.last_run_at ?? null,
    pendingAlert: row?.pending_alert?.trim() || null,
    replyBody: body ?? SATOSLIM_DEFAULT_COMMENT_REPLY,
  };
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
  const starts = (patch.enabled === true && !current.enabled) || (patch.facebookOn === true && !current.facebookOn) || (patch.instagramOn === true && !current.instagramOn);
  if (starts) row.enabled_at = now.toISOString();
  if (patch.enabled === true && current.connection === "blocked") {
    row.connection = "never";
    row.connection_detail = null;
  }
  if (patch.replyBody !== undefined) {
    const body = patch.replyBody.trim() || SATOSLIM_DEFAULT_COMMENT_REPLY;
    const problems = commentReplyViolations(body);
    if (problems.length > 0) throw new Error(problems.join(" "));
    row.reply_body = body === SATOSLIM_DEFAULT_COMMENT_REPLY ? null : body;
  }
  return row;
}

/** One sentence on where the connection with Meta stands. `connected` = the token is on this server. */
export function commentConnectionWords(settings: Pick<CommentSettings, "connection" | "connectionDetail" | "enabled">, connected: boolean): string {
  if (!connected) return `Not connected: Meta has not given Phoenix leave to read and answer comments yet (${SATOSLIM_COMMENTS_TOKEN_ENV} is missing).`;
  const detail = settings.connectionDetail ? ` Meta's words: ${settings.connectionDetail}` : "";
  if (settings.connection === "blocked") return `Phoenix switched the replies off by itself, because Meta refused them as too many or against a policy.${detail}`;
  if (settings.connection === "refused") return `Meta refused.${detail}`;
  if (settings.connection === "trouble") return `Meta did not answer everything on the last read; Phoenix asks again every five minutes.${detail}`;
  if (settings.connection === "ok") return "Connected: Meta answered the last read.";
  return settings.enabled ? "Connected. The first read is within five minutes." : "Connected. Nothing is read while the switch is off.";
}
