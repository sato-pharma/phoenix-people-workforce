/**
 * What the three marketing seats' answers share: who they are, and a name that opens the level below it inside the box.
 * The press asks the question's own gate again, and the drill looks the code up in the page's own rows for this person,
 * so a key typed by hand gives nothing more (`answerOfMarketing` in service.ts).
 */
import type { PhoenixRole } from "@/lib/auth/permissions";

import type { Cell } from "../answers.ts";
import type { Ask } from "../people.ts";
import type { FinoAnswer, FinoText } from "../types.ts";

export const MARKETERS = ["Product Manager", "Group Product Manager", "Marketing Manager"] as const satisfies readonly PhoenixRole[];

export const TEAMS = ["District Manager", "Regional Manager", "National Sales Manager"] as const satisfies readonly PhoenixRole[];

/** One thing behind a name; null when it is not this person's to see. It throws when it could not be read. */
export type Drill = (ask: Ask, code: string) => Promise<FinoAnswer | null>;

const KEY = "mk:";
export const isMarketingKey = (key: string) => key.startsWith(KEY);
/** `id` is the question whose gate and drill answer the press; `code` is the drill's own. */
export const marketingHref = (id: string, code: string) => `ask:@${KEY}${id}:${code}`;
export const pressMore = (text: FinoText, id: string, code: string | null | undefined): Cell => (code ? { href: marketingHref(id, code), text } : text);
export function readMarketingKey(key: string): { code: string; id: string } | null {
  const found = /^mk:([a-z0-9]+):(.+)$/.exec(key);
  return found ? { code: found[2], id: found[1] } : null;
}
