import { cn } from "@/lib/utils";
import type { HTMLAttributes } from "react";

type CardProps = HTMLAttributes<HTMLDivElement>;

// A caller that names a resting shadow of its own (`shadow-none`, `shadow-[…]`, a panel token)
// keeps exactly that. A shadow behind a variant (`hover:shadow-lg`, `print:shadow-none`) is not a
// resting shadow, so that card still takes the house depth at rest.
const NAMES_ITS_OWN_SHADOW = /(?:^|\s)shadow(?:-|\b)/;

/**
 * The one card.
 *
 * DEPTH IS THE HOUSE PAIR, NOT A STOCK SHADOW (premium polish pass, 23 Dec 2026). This primitive
 * carried Tailwind's `shadow-sm` — a single small blur — while every panel built from
 * `adminPanelClassName`, and every hand-written `border bg-white` box (RULE 3 in app/globals.css),
 * sat on the two-layer lift: a hairline contact shadow under a wide ambient one. So the plain
 * `<Card>`s, roughly 150 of them, were the flattest surfaces on their own pages.
 *
 * The value is `--phx-card-depth`, declared in app/globals.css: the panel pair on the page, and the
 * lighter pair for anything INSIDE a card — a card in a card under two full ambient shadows reads
 * as dirt, not depth, which is the decision RULE 3 already makes for a panel inside a panel.
 * tests/native-controls-polish.test.ts holds both values equal to the panel tokens they mirror.
 */
export function Card({ className, children, ...props }: CardProps) {
  const ownDepth = typeof className === "string" && NAMES_ITS_OWN_SHADOW.test(className);

  return (
    <div
      className={cn(
        "rounded-xl border border-border bg-card p-5",
        !ownDepth && "[box-shadow:var(--phx-card-depth)]",
        className,
      )}
      data-phx-card=""
      {...props}
    >
      {children}
    </div>
  );
}
