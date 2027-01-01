// The pharmacists' side of the Satoslim number (owner, 1 Jan 2027: a WhatsApp campaign to pharmacists from the line that
// confirms the orders). The rules and the words, with no database, no network and no clock; the chat is ./pharmacists.ts,
// the reads ./pharmacists-store.ts, the paid message ./pharmacists-send.ts.
//
// 🔴 A PRESS IS ANSWERED BY HIS PICTURE, NOT BY TEXT (his word, the same day: "اللي بالصور مش اللي بالتكست"). One short line
// stays under each picture because WhatsApp draws no button under a picture without words.
// 🔴 THIS CODE IS OPEN TO EVERYBODY, AND THE PHARMACIST'S PRICE IS NOT. No price, margin, offer or group link is written here, in a
// test or in a migration: they live in `satoslim_whatsapp_settings.pharmacists_private` and in the closed file store, and
// reach the chat through `PharmacistsPrivate`.
// 🔴 January's offer is January's alone. From 1 February no message here states it: whoever asks is passed to a person.

import type { SatoslimPharmacistWork } from "../access";
import { healthConditionsIn, reportsSideEffect } from "./health-conditions";
import { asksToStopMessages } from "./reorder-shape";
import { keepLast, normaliseArabic, SATOSLIM_ALERT_EVERY_MS, type SatoslimAnswers, type SatoslimInbound } from "./rules";

export const SATOSLIM_PHARMACISTS_EVENT = "satoslim_pharmacists_template";
/** Starts with "satoslim_", like every reply of this bot. */
export const SATOSLIM_PHARMACISTS_REPLY_EVENT = "satoslim_pharmacists_reply";

/** The template's name on Meta, and the words of the same message without its trade price (the priced ones are `PharmacistsPrivate.body`). */
export const SATOSLIM_PHARMACISTS_TEMPLATE = {
  body: "يا دكاترة، كفاية عليكم فك خط الروشتات. إحنا ساتو فارما، وكل حاجة في ساتوسليم مكتوبة وبتتقري.\n\n*في القرصين، جرعة اليوم:*\n• 1,500 مجم مستخلص جارسينيا\n• 37.52 ميكروجرام كروميوم\n• من غير كافيين\n• العلبة 30 قرص، تكفي 15 يوم\n\nمش مناسب للحامل والمرضعة، ولا لمن لديه مرض في الكبد أو أصيب به من قبل. ولو الزبون بياخد أي دوا، يسأل دكتوره الأول.\nمكمل غذائي يدعم التحكم في الوزن، كجزء من نظام غذائي متوازن ونمط حياة صحي.",
  buttons: { inside: "جواه إيه؟", profit: "هنكسب كام؟", stop: "وقّفوا الرسايل" },
  footer: "مكمل غذائي، مش دواء. رقم التسجيل 2025/12088",
  language: "ar",
  name: "satoslim_pharmacists_1",
} as const;

export const SATOSLIM_PHARMACISTS_PAYLOADS = {
  agree: "SATOSLIM_PHARMACY_YES",
  inside: "SATOSLIM_PHARMACY_INSIDE",
  notNow: "SATOSLIM_PHARMACY_ONCE",
  profit: "SATOSLIM_PHARMACY_PROFIT",
  stop: "SATOSLIM_PHARMACY_STOP",
} as const;

export const SATOSLIM_PHARMACISTS_WORDS = {
  file: "وصلت، شكرًا يا دكاترة.\nلو دي الفاتورة المختومة: هنراجع الختم والرقم والتاريخ وعدد العلب. ولو فيها حاجة ناقصة، هنكلمكم.",
  group: "عشان تتابعوا العروض أول بأول، ادخلوا جروب الصيادلة:",
  handoff: "وصلت رسالتكم يا دكاترة. حد من الفريق هيكلمكم على واتساب.",
  inside: "كله مكتوب على العلبة.",
  offerOver: "عرض يناير خلص. حد من الفريق هيكلمكم على واتساب بالمتاح دلوقتي.",
  profit: "ابعتوا صورة الفاتورة المختومة هنا.",
  stopped: "تمام، مش هنبعت لكم عروض تاني.\nلو احتجتوا أي حاجة، ابعتوا «ساتوسليم» في أي وقت.",
  welcome:
    "أهلًا بيكم في ساتوسليم، من ساتو فارما. الحسبة للصيدليات بس، فاكتبوا لنا: اسم الصيدلية، والمحافظة.\n\nوتحبوا نبعت لكم عروض الصيادلة هنا على واتساب؟ مرتين في الشهر بالكتير، وتقدروا توقفوها في أي وقت.",
  welcomeNo: "لأ، المرة دي بس",
  welcomeYes: "أيوه، ابعتوا",
} as const;

/**
 * The pharmacists' WhatsApp group (owner, 1 Jan 2027: its link goes under the offer, in the free reply, never in the paid
 * template). Only WhatsApp's own invitation address is taken; anything else, or nothing, and the line is not written. Pure.
 */
export function pharmacistsGroupLink(value: string | null | undefined): string | null {
  const link = value?.trim() ?? "";
  return /^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]{10,40}$/.test(link) ? link : null;
}

/** What a pharmacist may read and this open code may not hold. Null = not saved yet. */
export type PharmacistsPrivate = {
  /** The whole message, with the trade price. */
  body: string | null;
  /** The line under the profit picture, and the thanks for an invoice. */
  profit: string | null;
  file: string | null;
  /** A short-lived address of the profit picture in the closed store. */
  profitPicture: string | null;
  groupLink: string | null;
};
export const NO_PHARMACISTS_PRIVATE: PharmacistsPrivate = { body: null, file: null, groupLink: null, profit: null, profitPicture: null };

/** Where the two pictures with no price stand, under the app's own public address. */
export const SATOSLIM_PHARMACISTS_PICTURES = {
  inside: "/brand/satoslim/pharmacists/science-v9m2.jpg",
  message: "/brand/satoslim/pharmacists/message-k4r7.jpg",
} as const;

/** The first moment of 1 February 2027 in Cairo (UTC+2): January's offer is over. */
export const SATOSLIM_PHARMACISTS_OFFER_ENDS = new Date("2027-01-31T22:00:00.000Z");
const offerOver = (now: Date): boolean => now >= SATOSLIM_PHARMACISTS_OFFER_ENDS;

/** A pharmacist's typed words belong to this chat this long after the last message either way: an invoice takes weeks. */
export const SATOSLIM_PHARMACISTS_ROUTE_MS = 45 * 24 * 60 * 60 * 1000;
/** Several photos sent together are thanked once. */
const FILE_THANKS_EVERY_MS = 10 * 60 * 1000;

export type PharmacistRow = {
  wa_id: string;
  source: "wrote_first" | "written_to";
  agreed_at: string | null;
  pharmacy: string | null;
  answers: SatoslimAnswers | null;
  last_inbound_at: string | null;
  last_sent_at: string | null;
  team_answered_through: string | null;
  invoices_checked_through: string | null;
  created_at: string;
};

type Said = Pick<SatoslimInbound, "messageType" | "replyId" | "text">;
type Outgoing = Record<string, unknown> & { type: string };

// ── Whose message it is ──

const PAYLOADS = new Set<string>(Object.values(SATOSLIM_PHARMACISTS_PAYLOADS));
const LABELS = new Map<string, string>([
  [normaliseArabic(SATOSLIM_PHARMACISTS_TEMPLATE.buttons.inside), SATOSLIM_PHARMACISTS_PAYLOADS.inside],
  [normaliseArabic(SATOSLIM_PHARMACISTS_TEMPLATE.buttons.profit), SATOSLIM_PHARMACISTS_PAYLOADS.profit],
  [normaliseArabic(SATOSLIM_PHARMACISTS_TEMPLATE.buttons.stop), SATOSLIM_PHARMACISTS_PAYLOADS.stop],
]);

/** Which of this campaign's buttons was pressed, or null. A template sent with no payloads hands back the button's own words. */
export function pharmacistTap(inbound: Said): string | null {
  if (!inbound.replyId) return null;
  if (PAYLOADS.has(inbound.replyId)) return inbound.replyId;
  return inbound.messageType === "button" ? (LABELS.get(normaliseArabic(inbound.replyId)) ?? null) : null;
}

const NAMES_IT = /(?:^| )(?:ال|ب|لل)?ساتو ?سليم(?: |$)/;
/**
 * The words the advert and the representative's card open the chat with ("من صيدلية، وعايزين الحسبة والعرض"). Both halves
 * are asked for: this number is also where people apply for a job, and "صيدلية" alone may be an applicant's degree.
 */
export function pharmacistOpens(inbound: Said): boolean {
  if (inbound.replyId || !inbound.text) return false;
  const flat = normaliseArabic(inbound.text);
  // The short link the group carries (wa.me/…?text=Satoslim%20Pharmacy): an Arabic one is two lines of signs.
  if (/(?:^| )satoslim pharmacy(?: |$)/.test(flat)) return true;
  return /(?:^| )(?:ال|لل)?صيدلي(?:ه|ات)(?: |$)/.test(flat) && (/(?:^| )(?:وال|ال)?حسبه(?: |$)/.test(flat) || NAMES_IT.test(flat));
}

const lastContact = (row: PharmacistRow): number => Math.max(...[row.last_inbound_at, row.last_sent_at, row.created_at].map((at) => (at ? Date.parse(at) : 0)));

/**
 * True when this message is a pharmacist's and leaves the recruitment pipeline. `row` is what Phoenix holds of the number,
 * null = nothing. A press or the opening words always; anything else only from a number of this campaign, for 45 days. A
 * FILE only from one who has answered here before: a pharmacist who was only written to may be sending a CV.
 */
export function pharmacistTakes(inbound: Said, row: PharmacistRow | null, now: Date): boolean {
  if (inbound.replyId) return pharmacistTap(inbound) !== null;
  if (pharmacistOpens(inbound)) return true;
  if (!row || inbound.messageType === "interactive") return false;
  if (inbound.text && NAMES_IT.test(normaliseArabic(inbound.text))) return true;
  if (now.getTime() - lastContact(row) > SATOSLIM_PHARMACISTS_ROUTE_MS) return false;
  return inbound.messageType !== "document" || row.last_inbound_at !== null;
}

/** False when the number's order is being confirmed by a newer message than this campaign's: then it speaks as a buyer. */
export function pharmacistComesFirst(inbound: Said, row: PharmacistRow | null, buyerChatSentAt: string | null): boolean {
  if (inbound.replyId || pharmacistOpens(inbound) || !buyerChatSentAt) return true;
  return row !== null && lastContact(row) >= Date.parse(buyerChatSentAt);
}

// ── What is answered ──

export type PharmacistStep = {
  outcome: "welcomed" | "message" | "inside" | "profit" | "opted_out" | "file" | "handed_over" | "kept";
  answers: SatoslimAnswers;
  send: Outgoing[];
  /** Set the moment the pharmacist says yes to more messages. */
  agreed?: true;
  pharmacy?: string;
  /** Whose bell rings: whoever answers questions, or whoever checks invoices. */
  forAPerson?: SatoslimPharmacistWork;
};

const PROFIT_WORDS = /(?:^| )(?:و|ب)?(?:ال)?(?:بكام|كام|سعر|سعره|اسعار|مكسب|نكسب|هنكسب|ربح|هامش|خصم|عرض|عروض|حسبه)(?: |$)/;
const INSIDE_WORDS = /(?:^| )(?:و)?(?:ال)?(?:جواه|مكونات|مكوناته|تركيز|تركيزه|تركيبه|ماده|كافيين|جارسينيا|كروميوم)(?: |$)/;
/** Money not arrived, a delay, a place to buy it, a complaint: no picture answers these. */
const FOR_A_PERSON = /(?:^| )(?:و|ب)?(?:ال)?(?:امتي|اتاخر|متاخر|وصل|موصلش|ماوصلش|وصلش|مشكله|شكوي|مرتجع|منين|موزع|موزعين|ابن سينا|اوفرسيز|كاش|تحويل|فاتوره|الفاتوره|مندوب)(?: |$)/;
const LEFT_IN_PEACE = new Set(["شكرا", "متشكر", "متشكرين", "تسلم", "تسلمو", "تسلموا", "ميرسي", "تمام", "اوكي", "ماشي", "ok", "thanks", "thank", "لا", "لا شكرا"]);
const SHORT_WORDS = 10;

const text = (body: string): Outgoing => ({ text: { body, preview_url: false }, type: "text" });

function withButtons(body: string, buttons: ReadonlyArray<readonly [id: string, title: string]>, picture?: string, footer?: string): Outgoing {
  return {
    interactive: {
      action: { buttons: buttons.map(([id, title]) => ({ reply: { id, title }, type: "reply" })) },
      body: { text: body },
      ...(footer ? { footer: { text: footer } } : {}),
      ...(picture ? { header: { image: { link: picture }, type: "image" } } : {}),
      type: "button",
    },
    type: "interactive",
  };
}

const { buttons: LABEL } = SATOSLIM_PHARMACISTS_TEMPLATE;
const INSIDE = [SATOSLIM_PHARMACISTS_PAYLOADS.inside, LABEL.inside] as const;
const PROFIT = [SATOSLIM_PHARMACISTS_PAYLOADS.profit, LABEL.profit] as const;
const STOP = [SATOSLIM_PHARMACISTS_PAYLOADS.stop, LABEL.stop] as const;

/** One message of a pharmacist: what is kept and what is sent back. `baseUrl` is the app's public address. Pure. */
export function decidePharmacistStep(row: PharmacistRow | null, inbound: SatoslimInbound, ctx: { baseUrl: string; now: Date; closed: PharmacistsPrivate; /** The time this turn is saved under, so what waits and the mark that ends it read one clock. */ stamp?: string }): PharmacistStep {
  const W = SATOSLIM_PHARMACISTS_WORDS;
  const before = row?.answers ?? {};
  const at = ctx.stamp ?? ctx.now.toISOString();
  const picture = (which: keyof typeof SATOSLIM_PHARMACISTS_PICTURES) => `${ctx.baseUrl.replace(/\/+$/, "")}${SATOSLIM_PHARMACISTS_PICTURES[which]}`;
  const said = inbound.text?.trim().slice(0, 500) || null;

  const person = (words: string, reply: string = W.handoff): PharmacistStep => {
    // Told once: what is written after it only joins the list, until somebody presses Answered.
    const waiting = typeof before.handed_at === "string" && !(row?.team_answered_through && Date.parse(row.team_answered_through) >= Date.parse(before.handed_at));
    return { answers: { ...before, handed_at: waiting ? before.handed_at : at, needs_human: keepLast(before.needs_human, words, 10) }, forAPerson: "questions", outcome: waiting ? "kept" : "handed_over", send: waiting ? [] : [text(reply)] };
  };
  const profit = (): PharmacistStep => {
    if (offerOver(ctx.now)) return person(said ?? LABEL.profit, W.offerOver);
    // No picture, no figures: a person answers, and nothing is guessed.
    if (!ctx.closed.profitPicture) return person(said ?? LABEL.profit);
    const line = ctx.closed.profit ?? W.profit;
    return { answers: before, outcome: "profit", send: [withButtons(ctx.closed.groupLink ? `${line}\n\n${W.group}\n${ctx.closed.groupLink}` : line, [INSIDE], ctx.closed.profitPicture)] };
  };
  const message = (extra: Partial<PharmacistStep> = {}): PharmacistStep => {
    if (offerOver(ctx.now)) return { ...person(said ?? LABEL.profit, W.offerOver), ...extra };
    const { footer } = SATOSLIM_PHARMACISTS_TEMPLATE;
    const body = ctx.closed.body ?? SATOSLIM_PHARMACISTS_TEMPLATE.body;
    return { answers: { ...before, welcomed: true }, outcome: "message", send: [withButtons(body, [INSIDE, PROFIT, STOP], picture("message"), footer)], ...extra };
  };

  const tap = pharmacistTap(inbound);
  if (tap === SATOSLIM_PHARMACISTS_PAYLOADS.stop || (!tap && asksToStopMessages(inbound, true))) return { answers: before, outcome: "opted_out", send: [text(W.stopped)] };
  if (tap === SATOSLIM_PHARMACISTS_PAYLOADS.inside) return { answers: before, outcome: "inside", send: [withButtons(W.inside, offerOver(ctx.now) ? [STOP] : [PROFIT], picture("inside"))] };
  if (tap === SATOSLIM_PHARMACISTS_PAYLOADS.profit) return profit();
  if (tap === SATOSLIM_PHARMACISTS_PAYLOADS.agree) return message({ agreed: true });
  if (tap === SATOSLIM_PHARMACISTS_PAYLOADS.notNow) return message();

  if (inbound.messageType === "image" || inbound.messageType === "document") {
    const thanked = typeof before.file_thanked_at === "string" && ctx.now.getTime() - Date.parse(before.file_thanked_at) < FILE_THANKS_EVERY_MS;
    const files = keepLast(before.files, at, 40);
    return { answers: { ...before, file_thanked_at: thanked ? before.file_thanked_at : at, files }, forAPerson: "invoices", outcome: "file", send: thanked ? [] : [text(ctx.closed.file ?? W.file)] };
  }
  // A reaction or a sticker asks for nothing; a voice note is heard by a person.
  if (!said) return inbound.messageType === "audio" ? person("بعت تسجيل صوتي") : { answers: before, outcome: "kept", send: [] };

  const flat = normaliseArabic(said);
  if (!row && pharmacistOpens(inbound)) {
    const choices = [[SATOSLIM_PHARMACISTS_PAYLOADS.agree, W.welcomeYes], [SATOSLIM_PHARMACISTS_PAYLOADS.notNow, W.welcomeNo]] as const;
    return { answers: { ...before, welcomed: false }, outcome: "welcomed", send: [withButtons(W.welcome, choices)] };
  }
  if (pharmacistOpens(inbound) || flat === normaliseArabic("ساتوسليم") || flat === "ساتو سليم") return message();
  // The first words after the welcome are the pharmacy's name and its governorate, as asked.
  if (before.welcomed === false) return message({ pharmacy: said.slice(0, 200) });
  if (LEFT_IN_PEACE.has(flat)) return { answers: before, outcome: "kept", send: [] };
  // 🔴 A health word, a complaint or a long message is never answered by a picture.
  const plain = flat.split(" ").length <= SHORT_WORDS && !FOR_A_PERSON.test(flat) && healthConditionsIn(flat).length === 0 && !reportsSideEffect(flat);
  // The name of the pharmacy, typed after the button: kept, and nothing is waiting.
  if (plain && row?.source === "wrote_first" && !row.pharmacy && /(?:^| )صيدليه /.test(flat)) return { answers: before, outcome: "kept", pharmacy: said.slice(0, 200), send: [] };
  if (plain && INSIDE_WORDS.test(flat)) return { answers: before, outcome: "inside", send: [withButtons(W.inside, offerOver(ctx.now) ? [STOP] : [PROFIT], picture("inside"))] };
  if (plain && PROFIT_WORDS.test(flat)) return profit();
  return person(said);
}

/** Where the time of the last bell about this pharmacist is kept, for each of the two. */
export const PHARMACIST_ALERTED = { invoices: "invoices_alerted_at", questions: "alerted_at" } as const;

/** True when a person may be told again about this pharmacist: once in six hours, each list for itself. Pure. */
export function pharmacistAlertDue(work: SatoslimPharmacistWork, answers: SatoslimAnswers | null, now: Date): boolean {
  const at = answers?.[PHARMACIST_ALERTED[work]];
  const last = typeof at === "string" ? Date.parse(at) : 0;
  return now.getTime() - last >= SATOSLIM_ALERT_EVERY_MS;
}

// ── The paid message ──

/** The approved template as it is sent: his picture, and our own payloads behind its three buttons. */
export function pharmacistsTemplateMessage(baseUrl: string): Record<string, unknown> & { type: "template" } {
  const payloads = [SATOSLIM_PHARMACISTS_PAYLOADS.inside, SATOSLIM_PHARMACISTS_PAYLOADS.profit, SATOSLIM_PHARMACISTS_PAYLOADS.stop];
  return {
    template: {
      components: [
        { parameters: [{ image: { link: `${baseUrl.replace(/\/+$/, "")}${SATOSLIM_PHARMACISTS_PICTURES.message}` }, type: "image" }], type: "header" },
        ...payloads.map((payload, index) => ({ index: String(index), parameters: [{ payload, type: "payload" }], sub_type: "quick_reply", type: "button" })),
      ],
      language: { code: SATOSLIM_PHARMACISTS_TEMPLATE.language },
      name: SATOSLIM_PHARMACISTS_TEMPLATE.name,
    },
    type: "template",
  };
}

/** Everybody this line has started a chat with in 24 hours stops here, buyers included: Meta allows 250, and the order confirmations come first. */
export const SATOSLIM_PHARMACISTS_STARTED_CHATS_STOP = 190;

/** How many may be written to now. Pure. */
export function pharmacistsRoom(input: { startedChats: number; asked: number }): number {
  return Math.max(0, Math.min(input.asked, SATOSLIM_PHARMACISTS_STARTED_CHATS_STOP - input.startedChats));
}
