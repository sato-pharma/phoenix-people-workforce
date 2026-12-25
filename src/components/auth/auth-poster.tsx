import type { ReactNode } from "react";
import { preload } from "react-dom";

import styles from "@/components/auth/auth-poster.module.css";
import { NAME_BOX, NAME_LETTERS, NAME_REACH } from "@/components/auth/poster-letters";
import { systemIdentity } from "@/config/system-settings";

/** The words are asked for with the page, or they change shape on arrival. */
export function askForPosterLetters() {
  preload("/fonts/archivo-latin.woff2", { as: "font", crossOrigin: "anonymous", type: "font/woff2" });
}

/** PHOENIX, set large: the page's own heading on the sign-in page, and only the signature on the pages beside it. */
export function PosterName({ heading = false }: { heading?: boolean }) {
  const Tag = heading ? "h1" : "p";
  return (
    <Tag className={styles.name}>
      <svg aria-label={systemIdentity.brandName} role="img" style={{ width: NAME_REACH }} viewBox={NAME_BOX}>
        {NAME_LETTERS.map(({ letter, shape }, index) => (
          <path className={styles.letter} d={shape} key={letter} style={{ animationDelay: `${index * 60}ms` }} />
        ))}
      </svg>
    </Tag>
  );
}

/** The pages beside the sign-in page (choose, set or reset a password): its paper, its letters, and no bird. */
export function AuthPoster({ children, title, words }: { children?: ReactNode; title: string; words: ReactNode }) {
  askForPosterLetters();

  return (
    <main className={styles.page}>
      <div className={styles.sheet}>
        <header className={styles.title}>
          <PosterName />
        </header>
        <div className={styles.lead}>
          <h1 className={styles.headline}>{title}</h1>
          <div className={styles.words}>{words}</div>
        </div>
        <div className={styles.side}>{children}</div>
      </div>
    </main>
  );
}
