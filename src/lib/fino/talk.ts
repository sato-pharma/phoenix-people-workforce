/**
 * What Fino answers when a person only talks to him: a greeting, thanks, "what can you do", "how do I hide you".
 * Pure, with no AI and no figure. The feeling is one of his films (src/components/fino/fino-engine.js).
 */
import { LITTLE, spokenWords } from "./match.ts";

export type FinoTalk = {
  ar: string;
  /** The smaller line under it. A line with one stands before any question the words may also fit. */
  arMore?: string;
  en: string;
  enMore?: string;
  feel: string;
  id: string;
  says: RegExp;
  waves?: true;
};

export const TALK: readonly FinoTalk[] = [
  { ar: "{وأنا مستنيه معاك|وأنا مستنياه معاكي} يا {n}! التورتة عليّا.", en: "I am waiting for it too, {n}! The cake is on me.", feel: "cheer", id: "birthday", says: /عيد ?ميلاد|birthday/i },
  // the answer to his own New Year wish (31 Dec 2026), and to the same words on every feast
  { ar: "{وإنت طيب|وإنتي طيبة} يا {n}!", en: "And to you, {n}!", feel: "cheer", id: "wish", says: /كل (سن[ةه]|عام) و ?[اإأ]نت|سن[ةه] (سعيد|حلو)[ةه] (عليك|عليكي)|happy new year/i, waves: true },
  { ar: "العفو يا {n}! دي شغلتي.", en: "Any time, {n}. This is my job.", feel: "proud", id: "thanks", says: /شكر|متشكر|تسلم|\bthank|\bthx/i },
  { ar: "{كسفتني|كسفتيني} يا {n}!", en: "{n}, you are making my feathers red.", feel: "shy", id: "praise", says: /بحبك|برافو|شاطر|جامد|love you|good job|well done|\bbravo|amazing/i },
  { ar: "حقك عليا يا {n}. {قول|قولي} لي إيه اللي حصل.", en: "I am sorry, {n}. Tell me what happened.", feel: "care", id: "sorry", says: /غبي|زفت|وحش|زهقت|تعبت|مش فاهم|stupid|useless|\bbad\b|tired|angry/i },
  // Asked by reps and managers on 28 Dec 2026, and answered then with the bell, or with "there is no ready answer".
  { ar: "بجاوب من صفحاتك {إنت|إنتي} يا {n}.", arMore: "{اسألني|اسأليني} بكلامك العادي، بالعربي أو English. ودي الأسئلة اللي عندي إجابتها:", en: "I answer from your own pages, {n}.", enMore: "Ask in your own words, in Arabic or English. These are the questions I can answer:", feel: "grin", id: "can", says: /(بتعرف|تعرف|تقدر|بتقدر|ممكن) تعمل|بتعمل [إا]يه|[إا]نت بتعرف [إا]يه|(اس[أا]لك|بتجاوب|بترد) (في|عن|على|علي) [إا]يه|what (can|do) you (do|know\s*\??$|answer)|what can i ask|how can you help/i },
  { ar: "أعرف اللي صفحاتك بتقوله بس يا {n}.", arMore: "إجازاتك وخصوماتك وطلباتك وشغلك. واللي حسابك مايفتحوش أنا كمان مشوفوش.", en: "Only what your own pages say, {n}.", enMore: "Your leave, your deductions, your requests and your work. What your account cannot open, I cannot see either.", feel: "smile", id: "know", says: /(تعرف|عارف|تعرفي) [إا]يه عن[يى]|عارف عن[يى]|(know|knows) about me/i },
  { ar: "أنام في الركن لحد ما {تناديني|تناديني} يا {n}.", arMore: "{انزل|انزلي} لآخر القايمة و{اضغط|اضغطي} «Let Fino rest on this computer». ولو عايزني في حتة تانية، {امسكني|امسكيني} و{حرّكني|حرّكيني}.", en: "I will sleep in my corner until you call me, {n}.", enMore: "At the end of this list, press \"Let Fino rest on this computer\". To move me, hold me and carry me.", feel: "smile", id: "hide", says: /\b(hide|remove|close|move) (you|fino)|go away|get rid of you|([أا]خف|[أا]شيل|[أا]قفل|[أا]بعد)[يى]?ك|(تختف|تمش|تنام)[يى]?/i },
  { ar: "أنا زي الفل! {وإنت|وإنتي} يا {n}؟", en: "I am great! And you, {n}?", feel: "laugh", id: "how", says: /[اإأ]زيك|عامل[ةه]? [اإ]يه|[اأ]خبارك|how are you|how.s it going/i, waves: true },
  { ar: "يا رب دايماً يا {n}! أساعدك في إيه؟", en: "Good to hear, {n}! What do you need?", feel: "cheer", id: "fine", says: /الحمد ?لله|^\s*(كل[هو] )?(تمام|بخير|كويس|زي الفل)|^\s*عل[يى] وضعك|i.?a?m (fine|good|great|ok)|^\s*(all |fine|good|great)\s*(good|fine|ok)?\s*$/i },
  { ar: "أهلاً {بيك|بيكي} يا {n}! أساعدك في إيه؟", en: "Hello, {n}! What do you need?", feel: "laugh", id: "hello", says: /صباح|مساء|السلام|اهلا|أهلا|^\s*(hi|hello|hey|good (morning|evening))\b/i, waves: true },
  // his name, and the bread joke. Then somebody only calls him
  { ar: "أنا فينو يا {n}!", arMore: "من فينيكس، مش من الفرن.", en: "I am Fino, {n}!", enMore: "From Phoenix, not from the bakery.", feel: "grin", id: "name", says: /^(.{0,14} )?اسمك( [إا]يه)?[ ؟?!]*$|^(هو |طب )?[إاأ]نت[يى]? مين[ ؟?!]*$|^مين [إاأ]نت[يى]?[ ؟?!]*$|what.{0,4} your name|who are you/i },
  { ar: "أيوه يا {n}؟", arMore: "أنا سامعك.", en: "Yes, {n}?", enMore: "I am listening.", feel: "smile", id: "call", says: /^\s*(يا )?فينو\s*[!؟?]*$|^\s*fino\s*[!?]*$/i, waves: true },
];

/** The line the words call for, or nothing. */
export const talkOf = (typed: string): FinoTalk | undefined => TALK.find((line) => line.says.test(typed));

const GREETING = new Set("كله كلو كويس تمام وضعك صباح الخير النور مساء السلام عليكم ورحمه الله وبركاته اهلا وسهلا اخبارك ازيك عامله عامل hello hi hey good morning evening there dear today doing going".split(" "));

/** The person is only talking: whatever a word of it may fit, no question is meant ("Hey how are you" is not sales). */
export function isOnlyTalk(typed: string): boolean {
  const line = talkOf(typed);
  if (!line) return false;
  if (line.arMore) return true;
  return spokenWords(typed.replace(line.says, " ")).every((word) => LITTLE.has(word) || GREETING.has(word) || word.length < 2);
}

/** «ضيف …», "you can add …": an idea for Phoenix, not a question. It is kept, and never answered with a figure. */
export const isAnIdea = (typed: string): boolean => /^\s*((you|u) (can|could|should) (add|make|put)|(please|pls) add|i suggest|suggestion|(ممكن |ياريت |يا ريت )?(تضيف|ضيف|أضيف|اضيف|تزود|زودوا|ضيفوا)\p{L}*\s|[إا]قتراح)/iu.test(typed);
