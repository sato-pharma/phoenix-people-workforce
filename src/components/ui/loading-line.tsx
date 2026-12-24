import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * ONE LINE THAT SAYS A PART OF THE PAGE IS STILL COMING (premium polish pass, 23 Dec 2026).
 *
 * Fifty-odd panels printed a bare grey "Loading…" while others drew a spinner beside the same words.
 * Still words read as a finished answer ("Loading disputes" looks like a heading), and on a slow
 * phone nothing said the page was working. This is that sentence with the house spinner before it,
 * announced to a screen reader. The words, the size and the colour stay the caller's.
 *
 * A whole page has `AppRouteLoadingState`; this is for a panel, a drawer or a row inside one.
 */
export function LoadingLine({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p
      className={cn("flex items-center gap-2", /(?:^|\s)text-center(?:\s|$)/.test(className ?? "") && "justify-center", className)}
      role="status"
    >
      <Loader2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 animate-spin text-orange-500" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}
