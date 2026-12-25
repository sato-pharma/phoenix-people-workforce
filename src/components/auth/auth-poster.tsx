import type { ReactNode } from "react";
import { preload } from "react-dom";

import styles from "@/components/auth/auth-poster.module.css";
import { LivingPhoenix } from "@/components/auth/living-phoenix";
import { NAME_BOX, NAME_LETTERS } from "@/components/auth/poster-letters";
import { systemIdentity, systemUiText } from "@/config/system-settings";

type Feels = { leaving?: boolean; peeking?: boolean; refused?: boolean };

/**
 * The hall every page before the sign-in stands in: the name, the phoenix on his stone, and the page's own form. The name is
 * the heading of the sign-in page and only a signature on the password pages, which have a heading of their own.
 */
export function PhoenixHall({ children, heading = false, ...feels }: Feels & { children: ReactNode; heading?: boolean }) {
  // The words are asked for with the page, or they change shape on arrival.
  preload("/fonts/archivo-latin.woff2", { as: "font", crossOrigin: "anonymous", type: "font/woff2" });
  const Name = heading ? "h1" : "p";

  return (
    <main className={styles.page}>
      <div className={styles.stage} data-leaving={feels.leaving ?? false}>
        <header className={styles.title}>
          <Name className={styles.name}>
            <svg aria-label={systemIdentity.brandName} role="img" viewBox={NAME_BOX}>
              {NAME_LETTERS.map(({ letter, shape }, index) => (
                <path className={styles.letter} d={shape} key={letter} style={{ animationDelay: `${index * 60}ms` }} />
              ))}
            </svg>
          </Name>
          <p className={styles.tagline}>{systemUiText.login.tagline}</p>
        </header>
        <aside>
          <div className={styles.hall} />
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
