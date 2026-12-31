/**
 * The six health answers of Satoslim, in one place: a person copies them under Facebook and Instagram comments
 * (./comments/ready-answers.ts), and the WhatsApp bot sends them by itself (./whatsapp/rules.ts).
 *
 * 🔒 THE OWNER APPROVED THEM WORD FOR WORD (23 Dec 2026, "Approve all five", then the liver, "Do not take it"), AND THE
 * BOT SENDING THEM ON WHATSAPP (31 Dec 2026, "Send the six answers"): any other wording needs a new yes. They repeat the
 * warning printed on the store's own page, and for the liver the drug authority's newsletter of September 2024 (Garcinia
 * can harm it in rare cases). They end at "ask your doctor": never a promise, never "it suits you", never a word about
 * blood sugar, a cure or weight.
 *
 * `whatsapp` is the same answer written to a man or a woman alike (31 Dec 2026, his pick "Fit men and women": about one
 * buyer in four is a man, and the bot answers without a person reading first). Pregnancy and breastfeeding have none:
 * they stay written to a woman.
 *
 * No import here on purpose: the bot's rules and the comments page both load it.
 */
export type SatoslimHealthKey = "pregnancy" | "breastfeeding" | "kidney" | "liver" | "diabetes" | "other";

export type SatoslimHealthAnswer = { key: SatoslimHealthKey; /** What the person asked about, as the pages say it. */ label: string; text: string; whatsapp?: string };

export const SATOSLIM_HEALTH_ANSWERS: readonly SatoslimHealthAnswer[] = [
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
    whatsapp: "أهلاً بيك 💚 ساتوسليم مكمل غذائي ومش مناسب لمرضى الغسيل الكلوي. ولو عندك أي مشكلة تانية في الكلى، لازم تسأل طبيبك الأول قبل ما تاخده.",
  },
  {
    key: "liver",
    label: "Liver disease",
    text: "أهلاً بيكي 💚 ساتوسليم مكمل غذائي ومش مناسب لمرضى الكبد. لو عندك أو كان عندك أي مشكلة في الكبد، بلاش تاخديه، ولأي سؤال صحي اسألي طبيبك.",
    whatsapp: "أهلاً بيك 💚 ساتوسليم مكمل غذائي ومش مناسب لمرضى الكبد. لو عندك أو كان عندك أي مشكلة في الكبد، بلاش تاخده، ولأي سؤال صحي اسأل طبيبك.",
  },
  {
    key: "diabetes",
    label: "Diabetes or blood pressure",
    text: "أهلاً بيكي 💚 ساتوسليم مكمل غذائي ومش مناسب لمرضى السكر أو الضغط غير المنضبط. ولو السكر أو الضغط عندك منضبط بالأدوية، لازم برضه تسألي طبيبك الأول قبل ما تاخديه.",
    whatsapp: "أهلاً بيك 💚 ساتوسليم مكمل غذائي ومش مناسب لمرضى السكر أو الضغط غير المنضبط. ولو السكر أو الضغط عندك منضبط بالأدوية، لازم برضه تسأل طبيبك الأول قبل ما تاخده.",
  },
  {
    key: "other",
    label: "Any other condition or medicine",
    text: "أهلاً بيكي 💚 ساتوسليم مكمل غذائي. لو عندك أي حالة صحية أو بتاخدي أي أدوية، لازم تسألي طبيبك الأول قبل ما تاخديه.",
    whatsapp: "أهلاً بيك 💚 ساتوسليم مكمل غذائي. لو عندك أي حالة صحية أو بتاخد أي أدوية، لازم تسأل طبيبك الأول قبل ما تاخده.",
  },
];
