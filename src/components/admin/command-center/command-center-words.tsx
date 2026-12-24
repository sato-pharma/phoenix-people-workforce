import type { LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import css from "@/components/admin/command-center/command-center.module.css";

/** The small pieces every part of the Command Center is written with. */

export const n = (value: number) => Math.round(value).toLocaleString("en-US");

export const plural = (count: number, one: string, many = `${one}s`) => (count === 1 ? one : many);

/** "15.4M", "425K", "89,700": the figure as a person says it, never rounded away under 100K. */
export function egpShort(value: number, digits = 1): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (Math.abs(safe) >= 1_000_000) return `${(safe / 1_000_000).toFixed(digits)}M`;
  if (Math.abs(safe) >= 100_000) return `${Math.round(safe / 1_000)}K`;
  return n(safe);
}

/** A figure among its neighbours: 77,260 between 716K and 270K is written 77K, so the eye compares like with like. */
export const egpBeside = (value: number) => (value >= 10_000 && value < 100_000 ? `${Math.round(value / 1_000)}K` : egpShort(value));

export const percent = (part: number, whole: number) => (whole > 0 ? `${Math.round((100 * part) / whole)}%` : null);

export function Arrow() {
  return (
    <svg aria-hidden="true" className={css.arrow} viewBox="0 0 16 16">
      <path d="M2 8h11M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeLinecap="square" strokeWidth="1.8" />
    </svg>
  );
}

export function GoLink({ children, href }: { children: ReactNode; href: string }) {
  return (
    <Link className={css.go} href={href}>
      {children}
      <Arrow />
    </Link>
  );
}

export function SheetHead({ action, sub, title }: { action?: ReactNode; sub?: string; title: string }) {
  return (
    <div className={css.head}>
      <div>
        <h2>{title}</h2>
        {sub ? <p>{sub}</p> : null}
      </div>
      {action}
    </div>
  );
}

export type StatementRow = { hot?: boolean; href: string; icon: LucideIcon; label: string; note?: string; value: string };

/** Written like a bank's statement: the item, a row of dots, the figure. */
export function Statement({ rows }: { rows: readonly StatementRow[] }) {
  return (
    <ul className={css.statement}>
      {rows.map(({ hot, href, icon: Icon, label, note, value }) => (
        <li data-hot={hot ?? false} key={label}>
          <Link href={href}>
            <Icon aria-hidden="true" strokeWidth={1.6} />
            <span>
              {label}
              {note ? <small>{note}</small> : null}
            </span>
            <i aria-hidden="true" />
            <b>{value}</b>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** A person's photo in the banner's own frame, or their initials when Phoenix has no photo of them. */
export function Portrait({ name, src }: { name: string; src: string | null }) {
  const parts = name.trim().split(/\s+/);
  const initials = [parts[0], parts.length > 1 ? parts[parts.length - 1] : ""].map((part) => part.charAt(0)).join("").toUpperCase();
  return (
    <span aria-hidden="true" className={css.portrait}>
      {src ? <Image alt="" fill sizes="80px" src={src} unoptimized /> : initials}
    </span>
  );
}
