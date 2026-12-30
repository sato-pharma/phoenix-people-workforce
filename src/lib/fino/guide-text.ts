/**
 * A guide page as Fino shows it: its title, one line under it, then its steps, one under the other. Pure.
 *
 * The page is Support's own text (src/lib/support-bot/guides.ts), written for a chat. Two things of a chat are left out
 * here: the line with the page's address, which is a button under the answer, and the words about "this chat's menu".
 */
import { buildAnswer, t } from "./answers.ts";
import type { FinoAnswer, FinoStep } from "./types.ts";

const OF_THE_CHAT = /this chat|هذه المحادثة/;

/** «١. افتح» and "1. Open" are a step; "•" and "-" a point under it; a line that ends with ":" names what follows. */
export function stepsOf(body: string): FinoStep[] {
  return body.split("\n").flatMap((raw): FinoStep[] => {
    if (raw.includes("{link}")) return [];
    // Only the sentence about the chat goes; the rest of its line stays.
    const line = OF_THE_CHAT.test(raw) ? raw.split(/(?<=[.؟?])\s+/).filter((part) => !OF_THE_CHAT.test(part)).join(" ").trim() : raw.trim();
    if (!line) return [];
    const numbered = /^([0-9٠-٩]+)\.\s+(.*)$/.exec(line);
    if (numbered) return [[numbered[1].replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660)), numbered[2]]];
    const point = /^([•-])\s+(.*)$/.exec(line);
    if (point) return [[point[1] === "•" ? "•" : "–", point[2]]];
    return [[line.endsWith(":") ? "h" : "", line]];
  });
}

export function guideAnswer(input: { body: { ar: string; en: string }; href: string | null; title: { ar: string; en: string } }): FinoAnswer {
  const [en, ar] = [stepsOf(input.body.en), stepsOf(input.body.ar)];
  const first = (steps: FinoStep[]) => (steps[0]?.[0] === "" ? steps[0][1] : "");
  const rest = (steps: FinoStep[]) => (steps[0]?.[0] === "" ? steps.slice(1) : steps);
  const answer = buildAnswer({
    actions: input.href ? [{ ar: "{افتح|افتحي} الصفحة", en: "Open the page", href: input.href }] : [],
    after: { ar: ["خطوة خطوة يا {n}.", ""], en: ["One step at a time, {n}.", ""], feel: "smile" },
    head: t(input.title.en, input.title.ar),
    line: t(first(en), first(ar)),
    next: [],
    source: t("From Phoenix's own guide.", "من دليل فينيكس."),
  });
  return { ...answer, ar: { ...answer.ar, steps: rest(ar) }, en: { ...answer.en, steps: rest(en) } };
}
