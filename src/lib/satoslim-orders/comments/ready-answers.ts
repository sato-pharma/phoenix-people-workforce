import { SATOSLIM_HEALTH_ANSWERS } from "../health-answers";
import { pharmacyReplyToCopy } from "./rules";

/**
 * The ready answers to the questions under Satoslim's posts, on the page where a person answers them.
 *
 * 🔒 The six health answers are the owner's approved words, kept in ../health-answers.ts. Under a comment a person copies
 * one and sends it; Phoenix never does. Only the WhatsApp bot sends them by itself.
 */
export type CommentReadyAnswer = { key: string; /** What the person asked about, as the page says it. */ label: string; text: string };

export const COMMENT_READY_ANSWERS: readonly CommentReadyAnswer[] = SATOSLIM_HEALTH_ANSWERS;

/** Is it in pharmacies? The one answer here that Phoenix sends by itself too (SATOSLIM_PHARMACY_REPLY in ./rules.ts). */
export const COMMENT_PHARMACY_ANSWER: CommentReadyAnswer = { key: "pharmacies", label: "Is it in pharmacies?", text: pharmacyReplyToCopy() };
