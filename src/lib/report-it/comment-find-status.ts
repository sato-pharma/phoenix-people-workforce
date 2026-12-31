/**
 * Report It — what a person on the desk can decide about a sentence found in a visit comment. Pure, and safe to
 * load in the browser. `phx_report_it_set_find_status` in the database allows exactly these moves.
 *
 * new → following up → done, or "not a side effect" from either. Nothing reopens by hand; a comment whose words
 * change comes back as new by itself, because nobody has read the new words.
 */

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
  done: "Done",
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

export type CommentFindsView = {
  open: CommentFindItem[];
  /** Every one still open, which can be more than the newest ones listed. */
  openTotal: number;
  /** The newest taste complaints: for reading, nothing is asked of anybody. */
  taste: CommentFindItem[];
  tasteTotal: number;
};
