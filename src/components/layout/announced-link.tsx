"use client";

import Link from "next/link";
import type { ComponentProps, MouseEvent } from "react";

import { announceLinkTap } from "@/components/layout/route-transition-provider";

/**
 * A link that says a page is coming.
 *
 * Next's own link cancels the browser's click and starts the navigation itself, which at that moment looks
 * exactly like a control that opened a panel. So the progress bar's provider cannot tell the two apart, and a
 * plain link gets neither the "This page did not open" notice nor the guard against asking twice. This one
 * announces itself and gets both.
 */
export function AnnouncedLink({ href, onClick, ...rest }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  return (
    <Link
      {...rest}
      href={href}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        announceLinkTap(event, href);
      }}
    />
  );
}
