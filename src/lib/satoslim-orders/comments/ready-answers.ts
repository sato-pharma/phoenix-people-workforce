import { pharmacyReplyToCopy } from "./rules";

/**
 * The ready answers to the questions under Satoslim's posts, on the page where a person answers them.
 *
 * 🔒 THE OWNER APPROVED THE SIX HEALTH ANSWERS WORD FOR WORD (23 Dec 2026, "Approve all five", then the liver, "Do not
 * take it"): any other wording needs a new yes. They repeat the warning printed on the store's own page, and for the liver
 * the drug authority's newsletter of September 2024 (Garcinia can harm it in rare cases). They end at "ask your doctor":
 * never a promise, never "it suits you", never a word about blood sugar, a cure or weight. A person copies one and sends
 * it; Phoenix never does.
 */
export type CommentReadyAnswer = { key: string; /** What the person asked about, as the page says it. */ label: string; text: string };

export const COMMENT_READY_ANSWERS: readonly CommentReadyAnswer[] = [
  {
    key: "pregnancy",
    label: "Pregnancy",
    text: "أهلاً بيكي 💚 ساتوسليم مكمل غذائي ومش مناسب للحوامل. بلاش تاخديه دلوقتي، ولأي سؤال صحي اسألي طبيبك.",
  },
  {
    key: "breastfeeding",
    label: "Breastfeeding",
    text: "أهلاً بيكي 💚 ساتوسليم مكمل غذائي ومش مناسب للمرضعات. بلاش تاخديه طول فترة الرضاعة، ولأي سؤال صحي اسألي طبيبك.",
  },
  {
    key: "kidney",
    label: "Kidney disease",
    text: "أهلاً بيكي 💚 ساتوسليم مكمل غذائي ومش مناسب لمرضى الغسيل الكلوي. ولو عندك أي مشكلة تانية في الكلى، لازم تسألي طبيبك الأول قبل ما تاخديه.",
  },
  {
    key: "liver",
    label: "Liver disease",
    text: "أهلاً بيكي 💚 ساتوسليم مكمل غذائي ومش مناسب لمرضى الكبد. لو عندك أو كان عندك أي مشكلة في الكبد، بلاش تاخديه، ولأي سؤال صحي اسألي طبيبك.",
  },
  {
    key: "diabetes",
    label: "Diabetes or blood pressure",
    text: "أهلاً بيكي 💚 ساتوسليم مكمل غذائي ومش مناسب لمرضى السكر أو الضغط غير المنضبط. ولو السكر أو الضغط عندك منضبط بالأدوية، لازم برضه تسألي طبيبك الأول قبل ما تاخديه.",
  },
  {
    key: "other",
    label: "Any other condition or medicine",
    text: "أهلاً بيكي 💚 ساتوسليم مكمل غذائي. لو عندك أي حالة صحية أو بتاخدي أي أدوية، لازم تسألي طبيبك الأول قبل ما تاخديه.",
  },
];

/** Is it in pharmacies? The one answer here that Phoenix sends by itself too (SATOSLIM_PHARMACY_REPLY in ./rules.ts). */
export const COMMENT_PHARMACY_ANSWER: CommentReadyAnswer = { key: "pharmacies", label: "Is it in pharmacies?", text: pharmacyReplyToCopy() };
