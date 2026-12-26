/**
 * Phoenix CRM — the module's button, in a file of its own.
 *
 * 🔴 WHY IT IS NOT IN ui.tsx (owner, 19 Dec 2026: "shrink the Today tab for weak signal"). `ui.tsx` carries the
 * searchable select, the step form and the combo boxes, so any screen that wanted only the button downloaded all
 * of them. The rep's own day on his landing page draws one button, "Best order", and was paying for the whole
 * kit. `ui.tsx` re-exports everything here, so every other screen keeps importing it from `ui.tsx` as before.
 */

import type { ButtonHTMLAttributes } from "react";
import { LoaderCircle } from "lucide-react";

import { cn } from "@/lib/utils";

const BUTTON_VARIANTS = {
  danger: "border border-rose-200 bg-white text-rose-700 hover:bg-rose-50",
  ghost: "border border-transparent bg-transparent text-slate-600 hover:bg-slate-100",
  primary: "border border-orange-600 bg-orange-600 text-white hover:bg-orange-700",
  secondary: "border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50",
  success: "border border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700",
} as const;

export type CrmButtonVariant = keyof typeof BUTTON_VARIANTS;

const BUTTON_SIZES = {
  // Beside a field on one row: the field's own height (h-10, form-tokens.ts), or the button's top stands 4px
  // above the box (owner, 26 Dec 2026: "fix the Find button on Potential vs sales"). On a phone the button has
  // a row of its own and keeps the thumb's 44px.
  field: "min-h-11 px-4 py-2 text-sm sm:min-h-10",
  md: "min-h-11 px-4 py-2 text-sm",
  // A small button is still a thumb's target on a phone (40px); it tightens to 36px from `md` up.
  sm: "min-h-10 px-3 py-1.5 text-xs md:min-h-9",
} as const;

export function CrmButton({
  busy = false,
  children,
  className,
  disabled,
  size = "md",
  type = "button",
  variant = "secondary",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  busy?: boolean;
  size?: keyof typeof BUTTON_SIZES;
  variant?: CrmButtonVariant;
}) {
  return (
    <button
      {...rest}
      aria-busy={busy || undefined}
      className={cn(
        "inline-flex min-w-0 items-center justify-center gap-2 rounded-none text-center font-black transition disabled:cursor-not-allowed disabled:opacity-50",
        BUTTON_SIZES[size],
        BUTTON_VARIANTS[variant],
        className,
      )}
      disabled={disabled || busy}
      type={type}
    >
      {busy ? <LoaderCircle aria-hidden className="h-4 w-4 shrink-0 animate-spin" /> : null}
      {children}
    </button>
  );
}
