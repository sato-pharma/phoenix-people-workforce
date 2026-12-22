// The health words of the Satoslim bot, on their own so a screen can load them without the AI client in smart.ts.
// Read by the WhatsApp bot (smart.ts) and by the replies to Facebook and Instagram comments (../comments/rules.ts).

import { normaliseArabic } from "./rules";

// Health words, as normaliseArabic leaves them (ة→ه, أإآ→ا, ى→ي). Whole words only; "دكتور" is not one — buyers say it
// to be polite.
const HEALTH_WORDS = new Set([
  "دوا", "الدوا", "دواء", "الدواء", "ادويه", "الادويه", "علاج", "العلاج", "جرعه", "الجرعه", "حبوب", "الحبوب", "برشام", "البرشام", "كبسوله", "كبسولات",
  "حامل", "الحمل", "رضاعه", "الرضاعه", "برضع", "مرضعه", "سكر", "السكر", "ضغط", "الضغط", "مرض", "مريض", "مريضه", "عيان", "عيانه",
  "حساسيه", "اعراض", "جانبيه", "غده", "الغده", "كلي", "الكلي", "كبد", "الكبد", "معده", "المعده", "قولون", "القولون", "عمليه",
  "وجع", "الم", "مغص", "اسهال", "امساك", "صداع", "دوخه", "ترجيع", "غثيان", "هرمونات", "هرمون", "انيميا",
  "medicine", "medicines", "medication", "medications", "pregnant", "pregnancy", "breastfeeding", "diabetes", "diabetic", "pressure", "dose", "dosage",
  "allergy", "allergic", "thyroid", "kidney", "liver", "stomach", "pain", "sick", "ill", "illness", "disease", "nausea", "headache", "dizzy", "surgery", "symptoms",
  "dawa", "eldawa", "7amel", "sokar", "elsokar", "daght", "eldaght", "3elag",
]);

/** True when the text touches health. 🔒 The AI's own words never go out on such a message, or carrying such a word. */
export function mentionsHealth(text: string): boolean {
  const flat = normaliseArabic(text).toLowerCase();
  return /side\s*effects?/.test(flat) || flat.split(" ").some((word) => HEALTH_WORDS.has(word));
}
