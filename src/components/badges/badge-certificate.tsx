import type { CSSProperties, ReactNode } from "react";

import { HOUSE_COLORS } from "@/lib/hiring-pack/house-identity";

/**
 * The sheet a badge's public page is drawn on (owner, 26 Dec 2026: "premium polish its design"). A page people
 * outside Sato Pharma open, so it wears the company's own document colours and its own mark, never Phoenix's
 * pictures. Lines and type only: one name, one thin rule, no fills, no seal.
 */

const INK = {
  "--badge-body": HOUSE_COLORS.body,
  "--badge-deep": HOUSE_COLORS.deep,
  "--badge-hair": HOUSE_COLORS.hair,
  "--badge-muted": HOUSE_COLORS.muted,
} as CSSProperties;

const LABEL = "text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--badge-muted)]";
const LINK =
  "inline-flex min-h-11 items-center text-[13px] font-semibold text-[color:var(--badge-deep)] underline decoration-[color:var(--badge-hair)] underline-offset-4 hover:decoration-[color:var(--badge-deep)]";

function Sheet({ children, foot }: { children: ReactNode; foot?: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-8 sm:py-12" style={INK}>
      <article className="w-full max-w-[720px] border border-[color:var(--badge-deep)] bg-white p-1.5">
        <div className="flex flex-col items-center border border-[color:var(--badge-hair)] px-5 py-10 text-center sm:px-14 sm:py-14">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small local vector, nothing to resize */}
          <img alt="Sato Pharma" className="h-14 w-auto sm:h-16" src="/brand/sato-pharma-logo-on-light.svg" />
          {children}
        </div>
      </article>
      {foot}
    </main>
  );
}

export type BadgeCertificateProps = {
  /** What it is, e.g. "Pharmacovigilance training completed". */
  achievement: string;
  /** What it took to earn it. */
  criteria: string;
  /** The day of the training or the coaching; null when the badge names none. */
  day: string | null;
  /** "Completed" or "Passed", the word over that day. */
  dayLabel: string;
  downloadHref: string;
  issued: string;
  recipientName: string;
  recordHref: string;
  /** The training's or the coaching's own name, without its day. */
  title: string;
};

export function BadgeCertificate({ achievement, criteria, day, dayLabel, downloadHref, issued, recipientName, recordHref, title }: BadgeCertificateProps) {
  const facts = [...(day ? [[dayLabel, day]] : []), ["Issued", issued], ["Signature", "Genuine"]];
  return (
    <Sheet
      foot={
        <div className="mt-6 flex w-full max-w-[720px] flex-col items-center gap-2 text-center">
          <p className="max-w-[560px] text-balance text-[13px] leading-5 text-[color:var(--badge-muted)]">
            Signed by Sato Pharma as an Open Badges 3.0 credential. The signature was checked when this page opened.
          </p>
          <div className="flex flex-wrap justify-center gap-x-6">
            <a className={LINK} href={downloadHref}>
              Download the badge
            </a>
            <a className={LINK} href={recordHref}>
              See the credential
            </a>
          </div>
        </div>
      }
    >
      <p className={`mt-10 ${LABEL}`}>Awarded to</p>
      {/* The script face the company's certificates set a name in. It wraps between names, never inside one. */}
      <p className="mt-3 text-balance text-[32px] leading-[1.2] text-[color:var(--badge-deep)] sm:text-[48px]" style={{ fontFamily: '"Pinyon Script", cursive' }}>
        {recipientName}
      </p>
      <span aria-hidden className="mt-6 h-px w-24 bg-[color:var(--badge-deep)]" />
      <h1 className="mt-6 text-balance text-[21px] font-semibold leading-7 text-[color:var(--badge-body)] sm:text-[24px] sm:leading-8">{achievement}</h1>
      <p className="mt-2 max-w-[480px] text-balance text-[15px] leading-6 text-[color:var(--badge-body)]">{title}</p>
      <dl className="mt-10 flex w-full flex-col border-y border-[color:var(--badge-hair)] sm:flex-row">
        {facts.map(([label, value]) => (
          <div
            className="flex flex-1 items-baseline justify-between gap-4 border-t border-[color:var(--badge-hair)] py-3 first:border-t-0 sm:flex-col sm:items-center sm:gap-1 sm:border-l sm:border-t-0 sm:py-4 sm:first:border-l-0"
            key={label}
          >
            <dt className={LABEL}>{label}</dt>
            <dd className="text-[15px] font-semibold tabular-nums text-[color:var(--badge-body)]">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-6 max-w-[480px] text-balance text-[13px] leading-5 text-[color:var(--badge-muted)]">{criteria}</p>
    </Sheet>
  );
}

/** The same sheet when there is nothing genuine to show: what happened, in words, and no name on it. */
export function BadgeNotice({ body, title, tone }: { body: string; title: string; tone: "refused" | "unsure" }) {
  return (
    <Sheet>
      <h1 className={`mt-10 text-balance text-[21px] font-semibold leading-7 sm:text-[24px] sm:leading-8 ${tone === "refused" ? "text-rose-800" : "text-amber-800"}`}>{title}</h1>
      <p className="mt-3 max-w-[480px] text-pretty text-[15px] leading-6 text-[color:var(--badge-body)]">{body}</p>
    </Sheet>
  );
}
