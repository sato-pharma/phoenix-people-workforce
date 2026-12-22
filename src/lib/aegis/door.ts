import { aegisEntryKey, aegisOrigin } from "@/lib/aegis/config";
import { whyNotThisSession } from "@/lib/aegis/entry";
import { aegisPersonOf, type AegisLink } from "@/lib/aegis/link";
import type { AccessContext } from "@/lib/auth/permissions";

/** What the page /aegis shows one person. `open` is where "Open AEGIS" leads. */
export type AegisDoor =
  | { kind: "not_connected" }
  | { kind: "not_the_person" }
  | { kind: "signed_out" }
  /** They sign in there already and came for one message: nothing to show, straight on. */
  | { kind: "go"; open: string }
  | { kind: "door"; mayChoose: boolean; open: string; signsIn: boolean | null };

/** A message's number as it stands in the address, or null. */
export function aegisMessageNumber(value: string | string[] | undefined): number | null {
  return typeof value === "string" && /^[1-9]\d{0,8}$/.test(value) ? Number(value) : null;
}

export function aegisDoorOf(input: {
  access: Pick<AccessContext, "hrId" | "loginId" | "seatView" | "source" | "testPersona">;
  env?: Record<string, string | undefined>;
  link: AegisLink | null;
  message: number | null;
}): AegisDoor {
  const why = whyNotThisSession(input.access);
  if (why) return { kind: why };
  const origin = aegisOrigin(input.env);
  if (!origin) return { kind: "not_connected" };
  const open = input.message ? `${origin}/m/${input.message}` : origin;
  const person = aegisPersonOf(input.link, input.access.hrId);
  if (input.message && person?.signsIn) return { kind: "go", open };
  return { kind: "door", mayChoose: Boolean(person?.mayChoose) && aegisEntryKey(input.env) !== null, open, signsIn: person ? person.signsIn : null };
}
