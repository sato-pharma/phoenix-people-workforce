import { cookies } from "next/headers";

import { adminSoftDepthClassName } from "@/components/admin/admin-design-tokens";
import { ChristmasCardDoor } from "@/components/christmas-card/christmas-card-door";
import { phxButtonAccentClassName } from "@/components/ui/form-tokens";
import { CHRISTMAS_CARD_COOKIE } from "@/lib/christmas-card/door";
import { seasonNow } from "@/lib/theme/season";
import { cn } from "@/lib/utils";

/** One line on the portal's home while the season lasts, until this browser has saved the card. Drawn with the page. */
export async function ChristmasCardOffer() {
  if (!seasonNow(null) || (await cookies()).has(CHRISTMAS_CARD_COOKIE)) return null;
  return (
    <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border border-slate-200 bg-white px-4 py-3 ${adminSoftDepthClassName}`} data-no-print="">
      <p className="min-w-[180px] flex-1 text-sm leading-snug text-slate-600">
        <span className="block font-bold text-slate-950">Your Christmas card is ready</span>
        With your photo in the hat, to send or to print.
      </p>
      <ChristmasCardDoor className={cn(phxButtonAccentClassName, "min-h-10")} label="Open my card" />
    </div>
  );
}
