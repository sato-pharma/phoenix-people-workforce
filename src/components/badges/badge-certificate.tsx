import type { CSSProperties, ReactNode } from "react";

import { BadgeSeal } from "@/components/badges/badge-seal";
import { PrintBadgeButton } from "@/components/badges/print-badge-button";
import { ISSUER_NAME } from "@/lib/badges/open-badges";
import { HOUSE_COLORS } from "@/lib/hiring-pack/house-identity";
import { encodeQrText, qrSvgPath } from "@/lib/qr/qr-code";

/**
 * The sheet a badge's public page is drawn on (owner, 26 Dec 2026: "premium polish its design", then "more godmode
 * premium polish classy"). A page people outside Sato Pharma open, so it wears the company's own document colours and
 * marks, never Phoenix's pictures. White paper lying on the house's night navy; line and type only, as an engraver
 * prints; and one metal, flat gold, for the seal, the turned band and the corners. Everything stands on one axis.
 */

const INK = {
  "--badge-body": HOUSE_COLORS.body,
  "--badge-deep": HOUSE_COLORS.deep,
  "--badge-muted": HOUSE_COLORS.muted,
} as CSSProperties;

const LABEL = "text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--badge-muted)]";
const LINK =
  "inline-flex min-h-11 items-center text-[13px] font-semibold text-[#f1f4f8] underline decoration-[#4f5d70] underline-offset-[6px] hover:decoration-[#c9a45c]";

function Sheet({ children, foot, wide = false }: { children: ReactNode; foot?: ReactNode; wide?: boolean }) {
  return (
    <main className="phx-badge-page flex min-h-dvh flex-col items-center justify-center px-3 py-6 sm:px-8 sm:py-10" style={INK}>
      <article className={`phx-badge-frame w-full bg-white ${wide ? "max-w-[1080px]" : "max-w-[640px]"}`}>
        <div className="phx-badge-paper relative isolate flex h-full flex-col items-center justify-center px-4 py-10 text-center sm:px-14 sm:py-12">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small local vector, nothing to resize */}
          <img alt="Sato Pharma" className="h-14 w-auto sm:h-[60px]" src="/brand/sato-pharma-logo-on-light.svg" />
          {children}
        </div>
      </article>
      {foot}
    </main>
  );
}

/** The house's turned band in gold, drawn as a line of its own so that paper prints it sharp. */
function TurnedBand() {
  const wave = (first: number) => `M0 5Q6 ${first} 12 5${"T".concat(Array.from({ length: 13 }, (_, index) => `${24 + index * 12} 5`).join("T"))}`;
  return (
    <svg aria-hidden className="mt-5 h-2.5 w-[168px]" fill="none" stroke="var(--badge-gold)" viewBox="0 0 168 10">
      <path d={wave(-2)} />
      <path d={wave(12)} />
    </svg>
  );
}

/** One date over its line and its word, the way a certificate carries a signature. */
function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex w-full max-w-[200px] flex-col-reverse items-center">
      <dt className={`mt-2.5 ${LABEL}`}>{label}</dt>
      <dd className="phx-badge-serif w-full border-b border-[color:var(--badge-gold)] pb-2 text-[17px] leading-6 text-[color:var(--badge-body)] sm:text-[19px]">{value}</dd>
    </div>
  );
}

/** On paper only: a screen already has the page open, a printed sheet needs the way back to it. */
function PaperProof({ pageUrl }: { pageUrl: string }) {
  const code = encodeQrText(pageUrl);
  const cut = pageUrl.lastIndexOf("/") + 1;
  return (
    <div className="phx-badge-proof hidden text-left text-[9px] leading-[14px] text-[color:var(--badge-muted)]">
      <p>
        Signed as an Open Badges 3.0 credential. Check it at
        <br />
        {pageUrl.slice(0, cut).replace("https://", "")}
        <br />
        {pageUrl.slice(cut)}
      </p>
      <svg aria-hidden className="h-[68px] w-[68px]" shapeRendering="crispEdges" viewBox={`0 0 ${code.size} ${code.size}`}>
        <path d={qrSvgPath(code, 0)} fill={HOUSE_COLORS.deep} />
      </svg>
    </div>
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
  /** The badge's own public address, for the code on the printed sheet. */
  pageUrl: string;
  recipientName: string;
  recordHref: string;
  /** The badge's signature: the seal is drawn from it. */
  signature: string;
  /** The training's or the coaching's own name, without its day. */
  title: string;
};

export function BadgeCertificate(props: BadgeCertificateProps) {
  // Two lines at the foot, one each side of the seal. A badge that names no day says who issued it instead.
  const [left, right] = props.day
    ? [{ label: props.dayLabel, value: props.day }, { label: "Issued", value: props.issued }]
    : [{ label: "Issued", value: props.issued }, { label: "Issued by", value: ISSUER_NAME }];
  return (
    <Sheet
      foot={
        <div className="mt-6 flex w-full max-w-[720px] flex-col items-center gap-1 text-center print:hidden">
          <p className="max-w-[520px] text-balance text-[13px] leading-5 text-[#a9b6c4]">
            Signed by Sato Pharma as an Open Badges 3.0 credential. The signature was checked when this page opened, and the gold seal is drawn from it.
          </p>
          <div className="flex flex-wrap justify-center gap-x-4 sm:gap-x-7">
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
      <img alt="" aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 -z-10 w-[86%] max-w-[600px] -translate-x-1/2 -translate-y-1/2 opacity-[0.04]" src="/brand/sato-pharma-arabic-on-light.png" />
      <p className={`mt-8 ${LABEL}`}>Awarded to</p>
      {/* The script face the company's certificates set a name in. It wraps between names, never inside one. */}
      <p className="mt-2 text-balance text-[32px] leading-[1.2] text-[color:var(--badge-deep)] sm:text-[58px] sm:leading-[1.15]" style={{ fontFamily: '"Pinyon Script", cursive' }}>
        {props.recipientName}
      </p>
      <TurnedBand />
      <h1 className="phx-badge-serif mt-5 text-balance text-[25px] leading-[1.25] text-[color:var(--badge-body)] sm:text-[33px]">{props.achievement}</h1>
      <p className="mt-2 max-w-[600px] text-balance text-[15px] leading-6 text-[color:var(--badge-body)] sm:text-[16px]">{props.title}</p>
      <p className="mt-1.5 max-w-[560px] text-balance text-[13px] leading-5 text-[color:var(--badge-muted)]">{props.criteria}</p>
      <dl className="mt-8 grid w-full grid-cols-2 items-end justify-items-center gap-x-5 gap-y-7 sm:grid-cols-[1fr_auto_1fr] sm:gap-x-10">
        <Fact {...left} />
        <div className="order-first col-span-2 flex flex-col items-center sm:order-none sm:col-span-1">
          <dt className={`order-2 mt-2.5 ${LABEL}`}>Verified by {ISSUER_NAME}</dt>
          <dd>
            <BadgeSeal className="h-[148px] w-[148px]" seed={props.signature} />
          </dd>
        </div>
        <Fact {...right} />
      </dl>
      <PaperProof pageUrl={props.pageUrl} />
    </Sheet>
  );
}

/** The same sheet when there is nothing genuine to show: what happened, in words, and no name on it. */
export function BadgeNotice({ body, title, tone }: { body: string; title: string; tone: "refused" | "unsure" }) {
  return (
    <Sheet>
      <h1 className={`phx-badge-serif mt-9 text-balance text-[25px] leading-[1.25] sm:text-[30px] ${tone === "refused" ? "text-rose-800" : "text-amber-800"}`}>{title}</h1>
      <p className="mt-3 max-w-[480px] text-pretty text-[15px] leading-6 text-[color:var(--badge-body)]">{body}</p>
    </Sheet>
  );
}
