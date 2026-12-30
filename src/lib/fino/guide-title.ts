/** A guide's title by its key, for the page of kept questions. */
import { SUPPORT_GUIDES } from "@/lib/support-bot/guides";

import { howKey } from "./how.ts";
import { OWN_GUIDES } from "./own-guides.ts";
import type { FinoText } from "./types.ts";

export const guideTitle = (key: string): FinoText | null => [...OWN_GUIDES, ...SUPPORT_GUIDES].find((guide) => howKey(guide.key) === key)?.title ?? null;
