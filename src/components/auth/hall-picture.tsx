"use client";

import { type RefObject, useEffect, useRef, useState } from "react";

import { useSeason } from "@/components/layout/season-provider";
import { PHONE } from "@/lib/ui/living-phoenix-figures";

/**
 * A picture of the hall that a phone and a laptop have each their own of, in a place of its own. When a window is made wide
 * or a tablet is turned, the place changes at once, and the browser leaves the first picture up until the second has come:
 * for that second the phone's bird stood in the air beside the hall's stone. So until the right one is there, none is shown.
 */
export function HallPicture({ alt = "", christmas, className = "", fetchPriority, height, onto, phone: ownPhone, wide: ownWide, width }: {
  alt?: string;
  /** The two pictures it has instead while Phoenix is in its Christmas dress. */
  christmas?: { phone: string; wide: string };
  className?: string;
  fetchPriority?: "high";
  height: number;
  onto?: RefObject<HTMLImageElement | null>;
  phone: string;
  wide: string;
  width: number;
}) {
  const { phone, wide } = (useSeason() && christmas) || { phone: ownPhone, wide: ownWide };
  const own = useRef<HTMLImageElement>(null);
  const image = onto ?? own;
  const [inPlace, setInPlace] = useState(true);

  useEffect(() => {
    const picture = image.current;
    if (!picture) return;
    const small = window.matchMedia(PHONE);
    let shown = small.matches;
    const come = () => {
      shown = small.matches;
      setInPlace(true);
    };
    const change = () => setInPlace(shown === small.matches);
    picture.addEventListener("load", come);
    small.addEventListener("change", change);
    return () => {
      picture.removeEventListener("load", come);
      small.removeEventListener("change", change);
    };
  }, [image]);

  // Clear, not gone: a screen reader still reads the name while its letters are on the way.
  return (
    <picture>
      <source media={PHONE} srcSet={phone} />
      <img alt={alt} className={`${className} ${inPlace ? "" : "opacity-0"}`.trim()} fetchPriority={fetchPriority} height={height} ref={image} src={wide} width={width} />
    </picture>
  );
}
