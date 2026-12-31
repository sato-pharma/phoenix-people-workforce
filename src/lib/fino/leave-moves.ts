/**
 * "Does unused leave move to the new year?", however it is asked. It is HR's to answer (owner, 31 Dec 2026: "Fino says
 * contact the HR"), so it is known by this one rule and never by shared words: shared words sent "transfer my leave
 * balance" to the leave balance, and put this question on the list of somebody who only asked how many days are left.
 */
import { normal, unmarked } from "./match.ts";

const LEAVE = /اجاز|رصيد|leave|vacation|annual|holidays?( |$)|days? off|unused days|(ايام|days) (الباقيه|الفاضله|left)/;
/** Words that are about nothing else, once leave is in the sentence. */
const MOVES = /(^| )(carry|carr(ies|ied|ying)|carryover|roll(s|ed|ing)?( ?over)|rollover|transfer(s|red|ring)?|expires?|expired|forfeit(ed)?|lose|lost|(last|previous) years? (leave|vacation|balance|days))( |$)/;
/** «يترحل», «هيترحلوا», «ارحل», «ترحيل», «الرصيد المرحل», «بتضيع», «بتروح عليا»; a trip («رحله») and a stage («المرحله») are other words. */
const MOVES_AR = /(^| )(?!(و|ب|ل|ال|لل)*م?رحل(ه|ات|تي|تك|تنا)( |$))[^ ]*رحي?ل[^ ]*( |$)|(^| )[^ ]*(ضيع|ضاع)[^ ]*( |$)|(^| )(بتسقط|تسقط|هتسقط|بيسقط)( |$)|(تروح|راح|راحت|يروح)(وا)? علي/;
/** Words that say it only beside the days that are left, or beside the other year. */
const MAY_MOVE = /(^| )(mov(e|es|ed|ing)|keep|save|use|add(ed)?|happens?|goes)( |$)|نقل|(^| )[^ ]*(ضاف|يحصل|تجمع|حتفظ|ستخدم)[^ ]*( |$)|ينفع اخد|اقدر اخد/;
const OF_THE_REST = /unused|remaining|left ?over|leftover|(last|previous|next|new|old|this) year|اللي (فات|جاي)|الجديده|الجايه|القديم|الباقي|الفاضل|اللي (مخدت|ماخدت|متاخد|متاخدت|فاضل|باقي)/;
/** "How many days did I take last year" is a count. */
const A_COUNT = /(^| )(كام|how many|how much|when|امتي|قد ايه)( |$)/;

export function asksIfLeaveMoves(typed: string): boolean {
  const text = normal(unmarked(typed).replace(/[؟،؛]/g, " "));
  if (!LEAVE.test(text)) return false;
  return MOVES.test(text) || MOVES_AR.test(text) || (MAY_MOVE.test(text) && OF_THE_REST.test(text) && !A_COUNT.test(text));
}
