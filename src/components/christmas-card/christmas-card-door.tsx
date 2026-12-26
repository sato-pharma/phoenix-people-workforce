"use client";

import { TreePine } from "lucide-react";

import { useSeason } from "@/components/layout/season-provider";
import { CHRISTMAS_CARD_EVENT } from "@/lib/christmas-card/door";

/**
 * A button that opens the person's own Christmas card, in the clothes of the place it stands in. Out of the season it is
 * not there, so nothing has to be taken off on 10 January. `iconOnly` keeps the words for whoever cannot see the picture.
 */
export function ChristmasCardDoor({
  className,
  iconOnly = false,
  label = "My Christmas card",
  onOpen,
  role,
}: {
  className: string;
  iconOnly?: boolean;
  label?: string;
  /** Before the card opens: the menu it stands in closes. */
  onOpen?: () => void;
  role?: "menuitem";
}) {
  if (!useSeason()) return null;
  return (
    <button
      aria-label={iconOnly ? label : undefined}
      className={className}
      onClick={() => {
        onOpen?.();
        window.dispatchEvent(new Event(CHRISTMAS_CARD_EVENT));
      }}
      role={role}
      title={iconOnly ? label : undefined}
      type="button"
    >
      <TreePine className="h-4 w-4 shrink-0" />
      {iconOnly ? null : label}
    </button>
  );
}
