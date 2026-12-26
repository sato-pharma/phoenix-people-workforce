import type { CSSProperties, ReactNode } from "react";

import { PrintBadgeButton } from "@/components/badges/print-badge-button";
import { badgeRosette } from "@/lib/badges/rosette";
import { HOUSE_COLORS } from "@/lib/hiring-pack/house-identity";
import { encodeQrText, qrSvgPath } from "@/lib/qr/qr-code";

/**
 * The sheet a badge's public page is drawn on (owner, 26 Dec 2026: "premium polish its design", then "premium
 * polish godmode more"). A page people outside Sato Pharma open, so it wears the company's own document colours and
 * marks, never Phoenix's pictures. Everything on it is line and type, as an engraver would print it: the frame with
 * its small type, the Arabic mark as a watermark, the turned band, and a rosette drawn from the badge's signature.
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

const RING_INKS = [HOUSE_COLORS.deep, HOUSE_COLORS.blue, HOUSE_COLORS.light];

function Sheet({ children, foot, wide = false }: { children: ReactNode; foot?: ReactNode; wide?: boolean }) {
  return (
    <main className="phx-badge-page flex min-h-dvh flex-col items-center justify-center px-3 py-6 sm:px-6 sm:py-10" style={INK}>
      <article className={`phx-badge-frame w-full bg-white ${wide ? "max-w-[1040px]" : "max-w-[640px]"}`}>
        <div className="relative isolate flex h-full flex-col items-center justify-center px-4 py-9 text-center sm:px-12 sm:py-11">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small local vector, nothing to resize */}
          <img alt="Sato Pharma" className="h-14 w-auto sm:h-16" src="/brand/sato-pharma-logo-on-light.svg" />
          {children}
        </div>
      </article>
      {foot}
    </main>
  );
}

/** The house's turned band, drawn as a line of its own so that paper prints it sharp. */
function TurnedBand() {
  const wave = (first: number) => `M0 5Q6 ${first} 12 5${"T".concat(Array.from({ length: 17 }, (_, index) => `${24 + index * 12} 5`).join("T"))}`;
  return (
    <svg aria-hidden className="mt-4 h-2.5 w-[216px]" fill="none" stroke={HOUSE_COLORS.deep} viewBox="0 0 216 10">
      <path d={wave(-2)} />
      <path d={wave(12)} />
    </svg>
  );
}

function Rosette({ signature }: { signature: string }) {
  return (
    <svg aria-hidden className="h-[136px] w-[136px]" fill="none" viewBox="-100 -100 200 200">
      {badgeRosette(signature).map((ring, index) => (
        <g key={index} stroke={RING_INKS[index]} strokeLinejoin="round" strokeWidth={0.5}>
          {Array.from({ length: ring.copies }, (_, copy) => (
            <path d={ring.path} key={copy} transform={copy ? `rotate(${(copy * ring.step).toFixed(3)})` : undefined} />
          ))}
        </g>
      ))}
      <path d="M-11 1l7.5 7.5L11.5-8" stroke={HOUSE_COLORS.deep} strokeWidth={3} />
    </svg>
  );
}

/** The white sheet around it is its quiet zone, so it stands flush with the words under it. */
function ScanCode({ url }: { url: string }) {
  const code = encodeQrText(url);
  return (
    <svg aria-label="Scan to open this badge's page" className="h-[92px] w-[92px]" role="img" shapeRendering="crispEdges" viewBox={`0 0 ${code.size} ${code.size}`}>
      <path d={qrSvgPath(code, 0)} fill={HOUSE_COLORS.ink} />
    </svg>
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
  /** The badge's own public address, for the scan code. */
  pageUrl: string;
  recipientName: string;
  recordHref: string;
  /** The badge's signature: the rosette is drawn from it. */
  signature: string;
  /** The training's or the coaching's own name, without its day. */
  title: string;
};

export function BadgeCertificate(props: BadgeCertificateProps) {
  const facts = [...(props.day ? [[props.dayLabel, props.day]] : []), ["Issued", props.issued]];
  return (
    <Sheet
      foot={
        <div className="mt-5 flex w-full max-w-[720px] flex-col items-center gap-1 text-center print:hidden">
          <p className="max-w-[560px] text-balance text-[13px] leading-5 text-[color:var(--badge-muted)]">
            Signed by Sato Pharma as an Open Badges 3.0 credential. The signature was checked when this page opened, and the rosette is drawn from it.
          </p>
          <div className="flex flex-wrap justify-center gap-x-4 sm:gap-x-6">
            <PrintBadgeButton className={LINK} />
            <a className={LINK} href={props.downloadHref}>
              Download the badge
            </a>
            <a className={LINK} href={props.recordHref}>
              See the credential
            </a>
          </div>
        </div>
      }
      wide
    >
      {/* The company's Arabic mark, whole, behind everything and never read as a second logo. */}
      {/* eslint-disable-next-line @next/next/no-img-element -- a small local picture, nothing to resize */}
      <img alt="" aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 -z-10 w-[86%] max-w-[560px] -translate-x-1/2 -translate-y-1/2 opacity-[0.05]" src="/brand/sato-pharma-arabic-on-light.png" />
      <p className={`mt-7 ${LABEL}`}>Awarded to</p>
      {/* The script face the company's certificates set a name in. It wraps between names, never inside one. */}
      <p className="mt-2 text-balance text-[32px] leading-[1.2] text-[color:var(--badge-deep)] sm:text-[52px]" style={{ fontFamily: '"Pinyon Script", cursive' }}>
        {props.recipientName}
      </p>
      <TurnedBand />
      <h1 className="mt-5 text-balance text-[21px] font-semibold leading-7 text-[color:var(--badge-body)] sm:text-[25px] sm:leading-8">{props.achievement}</h1>
      <p className="mt-1.5 max-w-[560px] text-balance text-[15px] leading-6 text-[color:var(--badge-body)]">{props.title}</p>
      <p className="mt-1.5 max-w-[560px] text-balance text-[13px] leading-5 text-[color:var(--badge-muted)]">{props.criteria}</p>
      <div className="mt-7 grid w-full grid-cols-1 items-center gap-6 sm:grid-cols-[1fr_auto_1fr]">
        <dl className="order-2 flex flex-col sm:order-1 sm:gap-4 sm:text-left">
          {facts.map(([label, value]) => (
            <div className="flex items-baseline justify-between gap-4 border-t border-[color:var(--badge-hair)] py-3 last:border-b sm:block sm:border-t-0 sm:py-0 sm:last:border-b-0" key={label}>
              <dt className={LABEL}>{label}</dt>
              <dd className="text-[15px] font-semibold tabular-nums text-[color:var(--badge-body)] sm:mt-1">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="order-1 flex flex-col items-center gap-2 sm:order-2">
          <Rosette signature={props.signature} />
          <p className={LABEL}>Genuine signature</p>
        </div>
        {/* No code on a phone: the page is already open in the hand that would scan it. */}
        <div className="order-3 hidden flex-col items-end gap-2 sm:flex">
          <ScanCode url={props.pageUrl} />
          <p className={LABEL}>Scan to check</p>
        </div>
      </div>
    </Sheet>
  );
}

/** The same sheet when there is nothing genuine to show: what happened, in words, and no name on it. */
export function BadgeNotice({ body, title, tone }: { body: string; title: string; tone: "refused" | "unsure" }) {
  return (
    <Sheet>
      <h1 className={`mt-9 text-balance text-[21px] font-semibold leading-7 sm:text-[24px] sm:leading-8 ${tone === "refused" ? "text-rose-800" : "text-amber-800"}`}>{title}</h1>
      <p className="mt-3 max-w-[480px] text-pretty text-[15px] leading-6 text-[color:var(--badge-body)]">{body}</p>
    </Sheet>
  );
}
