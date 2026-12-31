/** What /admin/fino-questions shows and filters by. Pure: shared by the server and the browser. */
import type { FinoSheet } from "./types.ts";

export const FINO_ASKED_PATH = "/admin/fino-questions";

/** The answer in the one language the person read it in, links and all as plain words. */
export type KeptAnswer = Omit<FinoSheet, "rows"> & { rows: string[][]; source: string };

export type FinoAskedRow = {
  answer: KeptAnswer | null;
  ar: boolean;
  area: string | null;
  asked: string;
  at: string;
  id: string;
  job: string | null;
  /** `unread`: the page behind the question could not be read. `none`: there is no ready answer for it yet. */
  outcome: "answered" | "none" | "unread";
  person: string;
  stars: number | null;
  typed: string | null;
};

/** One rep on the page's list of switches. */
export type FinoRep = { area: string | null; hrId: string; name: string; on: boolean };

export type FinoAskedFilter = { from: string | null; job: string | null; page: number; person: string | null; show: "all" | "answered" | "none"; to: string | null };

type Params = Record<string, string | string[] | undefined>;

export function readFinoAskedFilter(params: Params): FinoAskedFilter {
  const one = (name: string) => (typeof params[name] === "string" ? params[name].trim() : "");
  const day = (name: string) => (/^\d{4}-\d{2}-\d{2}$/.test(one(name)) && !Number.isNaN(Date.parse(one(name))) ? one(name) : null);
  const page = Number(one("page"));
  const show = one("show");
  return {
    from: day("from"),
    job: one("job").slice(0, 120) || null,
    page: Number.isSafeInteger(page) && page > 0 && page < 100_000 ? page : 1,
    person: one("person").slice(0, 40) || null,
    show: show === "answered" || show === "none" ? show : "all",
    to: day("to"),
  };
}

export function finoAskedHref(filter: FinoAskedFilter, page: number): string {
  const query = new URLSearchParams();
  if (filter.person) query.set("person", filter.person);
  if (filter.job) query.set("job", filter.job);
  if (filter.from) query.set("from", filter.from);
  if (filter.to) query.set("to", filter.to);
  if (filter.show !== "all") query.set("show", filter.show);
  if (page > 1) query.set("page", String(page));
  const text = query.toString();
  return text ? `${FINO_ASKED_PATH}?${text}` : FINO_ASKED_PATH;
}
