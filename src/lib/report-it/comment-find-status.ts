/**
 * Report It — what a person on the desk can decide about a sentence found in a visit comment. Pure, and safe to
 * load in the browser. `phx_report_it_set_find_status` in the database allows exactly these moves.
 *
 * new → following up → done, or "not a side effect" from either. Filing a report from a comment being followed up
 * makes it done. Nothing reopens by hand; a comment whose words change comes back as new by itself, because nobody
 * has read the new words.
 */

import { cairoDate } from "@/lib/format/cairo-datetime";

export type CommentFindStatus = "new" | "following_up" | "done" | "not_side_effect";

export const COMMENT_FIND_MOVES: Readonly<Record<CommentFindStatus, readonly CommentFindStatus[]>> = {
  new: ["following_up", "not_side_effect"],
  following_up: ["done", "not_side_effect"],
  done: [],
  not_side_effect: [],
};

/** The statuses that keep a sentence on the desk. */
export const COMMENT_FIND_OPEN: readonly CommentFindStatus[] = ["new", "following_up"];

export const COMMENT_FIND_ACTION_LABELS: Readonly<Record<Exclude<CommentFindStatus, "new">, string>> = {
  following_up: "Follow up",
  done: "Close without a report",
  not_side_effect: "Not a side effect",
};

export function isCommentFindStatus(value: unknown): value is CommentFindStatus {
  return typeof value === "string" && Object.hasOwn(COMMENT_FIND_MOVES, value);
}

/** Why a move is refused, in words for the person who pressed the button — or null when it is allowed. */
export function commentFindMoveRefusal(from: unknown, to: unknown): string | null {
  if (!isCommentFindStatus(from) || !isCommentFindStatus(to)) return "That is not a choice on this list.";
  if (COMMENT_FIND_MOVES[from].includes(to)) return null;
  return "This comment was already decided. Reload the desk.";
}

/** One sentence on the desk. It names the customer, who may have to be asked, and carries no rep. */
export type CommentFindItem = {
  areaName: string | null;
  customerName: string | null;
  followedUpBy: string | null;
  id: string;
  lineName: string | null;
  products: string[];
  /** The rep's own words; each line is a separate part of the comment. */
  quote: string;
  status: CommentFindStatus;
  visitDate: string;
};

/** One that left the desk: what was decided, by whom, and the report it became. */
export type DecidedCommentFind = CommentFindItem & { decidedAt: string | null; decidedBy: string | null; reportNumber: string | null };
export type DecidedCommentFindsView = { items: DecidedCommentFind[]; total: number };

/** What a report filed from a comment starts with, under "Additional comments": the comment itself, and no rep. */
export function commentAsReportText(item: CommentFindItem): string {
  return [
    "From a comment written after a visit.",
    `Customer: ${item.customerName ?? "name not recorded"}.`,
    `Visit: ${cairoDate(item.visitDate)}.`,
    ...(item.products.length > 0 ? [`Products on the visit: ${item.products.join(", ")}.`] : []),
    `What was written: ${item.quote}`,
  ].join("\n");
}

export type CommentFindsView = {
  open: CommentFindItem[];
  /** Every one still open, which can be more than the newest ones listed. */
  openTotal: number;
  /** The newest taste complaints: for reading, nothing is asked of anybody. */
  taste: CommentFindItem[];
  tasteTotal: number;
};
