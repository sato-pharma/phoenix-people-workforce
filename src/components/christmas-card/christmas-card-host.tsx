"use client";

import { useEffect, useState, type ComponentType } from "react";
import { toast } from "sonner";

import { CHRISTMAS_CARD_EVENT } from "@/lib/christmas-card/door";

type Panel = ComponentType<{ onClose: () => void }>;

/** Waits for the button. The card's own code is fetched on the first press, so no page carries it. */
export function ChristmasCardHost() {
  const [panel, setPanel] = useState<{ Card: Panel } | null>(null);

  useEffect(() => {
    let gone = false;
    const open = () => {
      import("@/components/christmas-card/christmas-card-panel").then(
        ({ ChristmasCardPanel }) => {
          if (!gone) setPanel({ Card: ChristmasCardPanel });
        },
        // A tab left open while Phoenix was updated asks for a file that is gone, or the connection dropped.
        () => toast.error("Your card could not be opened. Reload the page and try again."),
      );
    };
    window.addEventListener(CHRISTMAS_CARD_EVENT, open);
    return () => {
      gone = true;
      window.removeEventListener(CHRISTMAS_CARD_EVENT, open);
    };
  }, []);

  return panel ? <panel.Card onClose={() => setPanel(null)} /> : null;
}
