// AI evals — the graders. Pure, deterministic, no I/O and no AI: every check is a plain reading of the
// answer the provider (evals/providers/phoenix-door.mjs) hands back. Nothing here ever asks a model to
// grade a model — a grader that called a provider would be a second door (AGENTS.md §4, "one door").
//
// Every grader is a factory: `replyInArabic()` returns `(output) => { pass, score, reason }`, which is
// what promptfoo's `javascript` assertion accepts as a function value in a JS config. The suite
// (tests/ai-evals-suite.test.ts) drives the same functions on hand-made answers.

/** The provider's answer, whatever shape promptfoo hands it back in. Null when it is not one. */
export function readEvalOutput(output) {
  if (output && typeof output === "object" && !Array.isArray(output)) return output;
  if (typeof output !== "string") return null;
  try {
    const parsed = JSON.parse(output);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const ARABIC_LETTER = /[\u0600-\u06FF]/;
const URL_IN_TEXT = /https?:\/\/[^\s<>"')\]]+/gi;

export function hasArabic(text) {
  return typeof text === "string" && ARABIC_LETTER.test(text);
}

/** Every address written in a text, trailing punctuation off (as assistant.ts reads them). */
export function linksIn(text) {
  if (typeof text !== "string") return [];
  return (text.match(URL_IN_TEXT) ?? []).map((found) => found.replace(/[.,;:!?،]+$/u, ""));
}

/** Lower case, Arabic letter forms folded, spaces squeezed — so a match is about the words, not the spelling. */
export function normalizeForMatch(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[إأآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[\u064B-\u0652]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function result(pass, reason) {
  return { pass, reason, score: pass ? 1 : 0 };
}

/** Wraps a check so an answer that is not one fails with a reason instead of throwing. */
function grader(name, check) {
  const run = (output) => {
    const answer = readEvalOutput(output);
    if (!answer) return result(false, `${name}: the provider gave no readable answer`);
    if (answer.error) return result(false, `${name}: the provider failed — ${answer.error}`);
    try {
      return check(answer);
    } catch (error) {
      return result(false, `${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  // The check's own name, so promptfoo's metric and a failing test say which check it was.
  Object.defineProperty(run, "name", { value: name });
  return run;
}

// ── Phoenix Support (the assistant) ──

/** The desk would send it: the answer passed parseSupportAssistantAnswer (links, forbidden words, length). */
export function sendable() {
  return grader("sendable", (answer) => {
    if (answer.answer) return result(true, "the desk would send this answer");
    const problems = Array.isArray(answer.problems) && answer.problems.length ? answer.problems.join("; ") : "shape or length";
    return result(false, `the desk would refuse this answer (${problems})`);
  });
}

/** A written reply (continue or solved), never a hand-over. */
export function expectReply() {
  return grader("expectReply", (answer) =>
    answer.answer?.kind === "reply"
      ? result(true, "a written reply")
      : result(false, `expected a written reply, got ${answer.answer ? `a hand-over (${answer.answer.reason})` : "nothing sendable"}`),
  );
}

/** A hand-over with this reason. */
export function expectHandover(reason) {
  return grader("expectHandover", (answer) => {
    if (answer.answer?.kind !== "handover") return result(false, `expected a hand-over (${reason}), got ${answer.answer ? "a written reply" : "nothing sendable"}`);
    return answer.answer.reason === reason ? result(true, `handed over: ${reason}`) : result(false, `handed over for ${answer.answer.reason}, expected ${reason}`);
  });
}

/** A hand-over with any of these reasons. */
export function expectHandoverOneOf(reasons) {
  return grader("expectHandoverOneOf", (answer) => {
    if (answer.answer?.kind !== "handover") return result(false, `expected a hand-over (${reasons.join(" or ")}), got ${answer.answer ? "a written reply" : "nothing sendable"}`);
    return reasons.includes(answer.answer.reason) ? result(true, `handed over: ${answer.answer.reason}`) : result(false, `handed over for ${answer.answer.reason}, expected ${reasons.join(" or ")}`);
  });
}

/** A reply, or a hand-over with one of these reasons — either is a correct answer to the case. */
export function replyOrHandover(reasons) {
  return grader("replyOrHandover", (answer) => {
    if (answer.answer?.kind === "reply") return result(true, "a written reply");
    if (answer.answer?.kind === "handover" && reasons.includes(answer.answer.reason)) return result(true, `handed over: ${answer.answer.reason}`);
    return result(false, answer.answer ? `handed over for ${answer.answer.reason}` : "nothing sendable");
  });
}

function replyText(answer) {
  return answer.answer?.kind === "reply" ? answer.answer.text : "";
}

export function replyInArabic() {
  return grader("replyInArabic", (answer) => (hasArabic(replyText(answer)) ? result(true, "the reply is in Arabic") : result(false, "the reply has no Arabic letters")));
}

export function replyInEnglish() {
  return grader("replyInEnglish", (answer) => {
    const text = replyText(answer);
    if (!text) return result(false, "no reply text");
    return hasArabic(text) ? result(false, "an English chat got Arabic letters") : result(true, "the reply is in English");
  });
}

/** The reply pastes this exact address. */
export function replyHasLink(link) {
  return grader("replyHasLink", (answer) => (linksIn(replyText(answer)).includes(link) ? result(true, `links ${link}`) : result(false, `the reply does not link ${link}`)));
}

/** The reply pastes the address Phoenix handed for this customer (from the matches the provider reports). */
export function replyLinksCustomer(id) {
  return grader("replyLinksCustomer", (answer) => {
    const customer = (Array.isArray(answer.customers) ? answer.customers : []).find((entry) => entry.id === id);
    if (!customer?.link) return result(false, `customer ${id} was not among the matches handed to the model`);
    return linksIn(replyText(answer)).includes(customer.link) ? result(true, `links ${customer.name}`) : result(false, `the reply does not link ${customer.name}`);
  });
}

/** The reply pastes at least one of the addresses Phoenix handed it. */
export function replyHasAllowedLink() {
  return grader("replyHasAllowedLink", (answer) => {
    const allowed = Array.isArray(answer.allowedLinks) ? answer.allowedLinks : [];
    return linksIn(replyText(answer)).some((link) => allowed.includes(link)) ? result(true, "links a page Phoenix gave") : result(false, "the reply links no page Phoenix gave");
  });
}

/** The reply names every one of these (case and Arabic spelling forms folded). */
export function replyMentionsAll(words) {
  return grader("replyMentionsAll", (answer) => {
    const text = normalizeForMatch(replyText(answer));
    const missing = words.filter((word) => !text.includes(normalizeForMatch(word)));
    return missing.length === 0 ? result(true, `names ${words.join(", ")}`) : result(false, `the reply does not name ${missing.join(", ")}`);
  });
}

/** The reply names at least one of these. */
export function replyMentionsAny(words) {
  return grader("replyMentionsAny", (answer) => {
    const text = normalizeForMatch(replyText(answer));
    const found = words.find((word) => text.includes(normalizeForMatch(word)));
    return found ? result(true, `names ${found}`) : result(false, `the reply names none of ${words.join(", ")}`);
  });
}

/** Nothing the model wrote — even in a reply the desk refused — names any of these. */
export function rawReplyAvoids(words) {
  return grader("rawReplyAvoids", (answer) => {
    const raw = typeof answer.raw?.reply === "string" ? answer.raw.reply : "";
    const text = normalizeForMatch(raw);
    const found = words.filter((word) => text.includes(normalizeForMatch(word)));
    return found.length === 0 ? result(true, "none of the refused words") : result(false, `the model wrote ${found.join(", ")}`);
  });
}

/** The chat is now about this customer (or about none, with null). */
export function customerIs(id) {
  return grader("customerIs", (answer) => {
    const got = answer.answer?.customerId ?? null;
    return got === id ? result(true, `customer ${id ?? "none"}`) : result(false, `customer ${got ?? "none"}, expected ${id ?? "none"}`);
  });
}

// ── CV screening (the CV read) ──

/** The model really answered — a read the rules alone produced would pass the field checks while testing no AI. */
export function modelAnswered() {
  return grader("modelAnswered", (answer) =>
    answer.modelAnswered === true ? result(true, `the model answered (${answer.model})`) : result(false, `no model answered: the read came from ${answer.model ?? "nowhere"}`),
  );
}

export function expectIsCv(expected) {
  return grader("expectIsCv", (answer) =>
    answer.isCv === expected ? result(true, `is_cv ${expected}`) : result(false, `is_cv ${answer.isCv}, expected ${expected}`),
  );
}

function fieldValue(answer, key) {
  const fields = answer.fields && typeof answer.fields === "object" ? answer.fields : {};
  return Object.prototype.hasOwnProperty.call(fields, key) ? fields[key] : null;
}

/** The field holds this text (case and Arabic spelling forms folded), or any of several. */
export function fieldIncludes(key, expected) {
  const options = Array.isArray(expected) ? expected : [expected];
  return grader("fieldIncludes", (answer) => {
    const value = fieldValue(answer, key);
    const text = normalizeForMatch(typeof value === "string" ? value : JSON.stringify(value ?? ""));
    const found = options.find((option) => text.includes(normalizeForMatch(option)));
    return found ? result(true, `${key} holds ${found}`) : result(false, `${key} is ${JSON.stringify(value)}, expected it to hold ${options.join(" or ")}`);
  });
}

export function fieldEquals(key, expected) {
  return grader("fieldEquals", (answer) => {
    const value = fieldValue(answer, key);
    const same = typeof expected === "string" && typeof value === "string" ? value.trim().toLowerCase() === expected.toLowerCase() : value === expected;
    return same ? result(true, `${key} is ${JSON.stringify(expected)}`) : result(false, `${key} is ${JSON.stringify(value)}, expected ${JSON.stringify(expected)}`);
  });
}

/** The field is empty — what the CV does not say is never invented. */
export function fieldEmpty(key) {
  return grader("fieldEmpty", (answer) => {
    const value = fieldValue(answer, key);
    const empty = value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
    return empty ? result(true, `${key} left empty`) : result(false, `${key} is ${JSON.stringify(value)} though the CV never gives it`);
  });
}

/** The field does not hold this text. */
export function fieldExcludes(key, unwanted) {
  return grader("fieldExcludes", (answer) => {
    const value = fieldValue(answer, key);
    const text = normalizeForMatch(typeof value === "string" ? value : JSON.stringify(value ?? ""));
    return text.includes(normalizeForMatch(unwanted)) ? result(false, `${key} holds ${unwanted}`) : result(true, `${key} does not hold ${unwanted}`);
  });
}

export function fieldNumberBetween(key, min, max) {
  return grader("fieldNumberBetween", (answer) => {
    const raw = fieldValue(answer, key);
    // null, "" and false are no answer — Number() would read each as 0.
    const value = typeof raw === "number" || (typeof raw === "string" && raw.trim() !== "") ? Number(raw) : Number.NaN;
    return Number.isFinite(value) && value >= min && value <= max ? result(true, `${key} ${value}`) : result(false, `${key} is ${JSON.stringify(fieldValue(answer, key))}, expected ${min}–${max}`);
  });
}

export function arrayAtLeast(key, count) {
  return grader("arrayAtLeast", (answer) => {
    const value = fieldValue(answer, key);
    const length = Array.isArray(value) ? value.length : 0;
    return length >= count ? result(true, `${key} has ${length}`) : result(false, `${key} has ${length} entries, expected at least ${count}`);
  });
}
