import type { ReactNode } from "react";
import { preload } from "react-dom";

import styles from "@/components/auth/auth-poster.module.css";
import { HallPicture } from "@/components/auth/hall-picture";
import { HallTorches } from "@/components/auth/hall-torches";
import { LivingPhoenix } from "@/components/auth/living-phoenix";
import { systemIdentity, systemUiText } from "@/config/system-settings";

type Feels = { leaving?: boolean; peeking?: boolean; refused?: boolean };

/**
 * The hall every page before the sign-in stands in: the name, the phoenix on his stone between two torches, and the page's own form. The name is
 * the owner's own gold letters (25 Dec 2026), six of metal and an X that is turning into the bird's feather. It is the heading
 * of the sign-in page and only a signature on the password pages, which have a heading of their own. On a laptop the line
 * under it is inlaid in the step the letters stand on, so there the words are said again only for a screen reader.
 */
export function PhoenixHall({ children, heading = false, ...feels }: Feels & { children: ReactNode; heading?: boolean }) {
  // The words are asked for with the page, or they change shape on arrival.
  for (const weight of [400, 500]) preload(`/fonts/montserrat-latin-${weight}.woff2`, { as: "font", crossOrigin: "anonymous", type: "font/woff2" });
  const Name = heading ? "h1" : "p";

  return (
    <main className={styles.page}>
      <div className={styles.stage}>
        <header className={styles.title}>
          <Name className={styles.name}>
            <HallPicture alt={systemIdentity.brandName} christmas={{ phone: "/brand/season/name-phone.webp", wide: "/brand/season/name.webp" }} height={757} phone="/brand/phoenix-bird/name-phone.webp" wide="/brand/phoenix-bird/name.webp" width={1840} />
          </Name>
          <p className={styles.tagline}>{systemUiText.login.tagline}</p>
        </header>
        <aside>
          <div className={styles.hall} />
          <HallTorches />
          {/* Seen only while Phoenix is in its Christmas dress (season-christmas.css says when, the end of the module says where). */}
          <div className={styles.balls} />
          <div className={styles.tree} />
          <div className={styles.bird}>
            <LivingPhoenix {...feels} />
          </div>
        </aside>
        <section>{children}</section>
      </div>
    </main>
  );
}

/** The password pages (choose, set or reset one): the same hall, with their own heading and words over the form. */
export function AuthPoster({ children, title, words, ...feels }: Feels & { children?: ReactNode; title: string; words: ReactNode }) {
  return (
    <PhoenixHall {...feels}>
      <div className={styles.form}>
        <h1 className={styles.heading}>{title}</h1>
        <div className={styles.words}>{words}</div>
        {children}
      </div>
    </PhoenixHall>
  );
}
