// Recruitment / Medical Rep hiring — the words a screen prints for a candidate's place in the
// workflow. One spelling for the page, the drawer, the manager portal and the opened CV.
//
// PURE and client-safe: no database, no process.env. Times are printed in Cairo.

import type { MrBookingFact, MrChecklistItem, MrNextAction, MrOfferOut, MrStage } from "@/lib/recruitment/mr-hiring/stage";
import { MR_CLOSED_LABELS, MR_STEP_LABELS } from "@/lib/recruitment/mr-hiring/vocabulary";

/** "Sun 9 Nov, 11:00" in Cairo. */
export function cairoWhen(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Cairo", weekday: "short" }).format(date);
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, minute: "2-digit", timeZone: "Africa/Cairo" }).format(date);
  return `${day}, ${time}`;
}

/** "9 Nov" in Cairo. */
export function cairoDayShort(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Cairo" }).format(date);
}

/** "9 Nov 2026" — a calendar date, as stored (YYYY-MM-DD), never shifted by a timezone. */
export function dayLabel(day: string | null): string {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const [year, month, date] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC", year: "numeric" }).format(
    new Date(Date.UTC(year, month - 1, date)),
  );
}

/** Where an interview is held, in words: "Zoom", "Phone call" or "In person · Head office". */
export function mrWhere(booking: Pick<MrBookingFact, "platform" | "location">): string {
  if (booking.platform === "zoom") return "Zoom";
  if (booking.platform === "phone") return "Phone call";
  return `In person · ${booking.location?.trim() || "Head office"}`;
}

/**
 * The steps this candidate's journey shows. The RSM interview is there only on the Pedia line (owner,
 * 7 Nov 2026: "by default, it is not appearing"), so a candidate off it reads eight steps, not nine.
 */
export function mrVisibleChecklist(stage: Pick<MrStage, "checklist">): MrChecklistItem[] {
  return stage.checklist.filter((item) => !(item.step === "rsm" && item.status === "skipped"));
}

/** "Step 3 of 8 · 2nd interview · DSM", or the closed reason. Counted over the steps it shows. */
export function mrStageHeadline(stage: MrStage): string {
  if (!stage.open) return MR_CLOSED_LABELS[stage.closed];
  const label = stage.step === "final" && stage.jointFinal ? "Joint final · HR Manager + NSM" : MR_STEP_LABELS[stage.step];
  const visible = mrVisibleChecklist(stage);
  return `Step ${visible.findIndex((item) => item.step === stage.step) + 1} of ${visible.length} · ${label}`;
}

/** Where an offer that has gone out stands, in words. */
const MR_OFFER_OUT_LINES: Record<MrOfferOut, string> = {
  accepted: "Offer accepted — not hired yet",
  awaiting_approval: "Offer waiting for the HR Manager's approval",
  declined: "Offer declined",
  expired: "Offer expired — the candidate did not answer in time",
  sent: "Offer sent — waiting for the candidate",
  updating: "Offer sent before, now being updated",
  withdrawn: "Offer withdrawn",
};

/** The second line — what the step is waiting for, in plain words. */
export function mrStageStateLine(stage: MrStage): string {
  if (!stage.open) {
    if (stage.closed === "held") return "The CV did not come through a company WhatsApp, so it is not considered.";
    if (stage.offerOut) return MR_OFFER_OUT_LINES[stage.offerOut];
    if (stage.closedAt) {
      const at = stage.closedAt === "final" && stage.jointFinal ? "Joint final · HR Manager + NSM" : MR_STEP_LABELS[stage.closedAt];
      return `At ${at}`;
    }
    return "";
  }
  const booking = stage.booking;
  const where = booking ? mrWhere(booking) : "";
  switch (stage.state) {
    case "to_record":
      return "Waiting for HR to screen the CV";
    case "to_book":
      if (!stage.didNotAttend) return "To book";
      return `Didn't attend${booking ? ` · ${cairoWhen(booking.startsAt)}` : ""} — HR books a new time`;
    case "booked":
      return booking ? `Booked · ${cairoWhen(booking.startsAt)} · ${where}` : "Booked";
    case "awaiting_result": {
      const since = booking ? ` since ${cairoDayShort(booking.startsAt)}` : "";
      if (stage.waitingFor.kind === "interviewer") {
        const who = stage.waitingFor.name ? `${stage.waitingFor.name}'s` : "the interviewer's";
        if (stage.step === "dsm") return `Waiting for ${who} feedback${since}`;
        if (stage.step === "rsm") return `Waiting for ${who} evaluation${since}`;
        return `Waiting for ${who} result${since}`;
      }
      if (stage.waitingFor.kind === "hr_manager") return `Waiting for the HR Manager's result${since}`;
      return `Waiting for HR's result${since}`;
    }
    case "awaiting_recommendation": {
      const who = stage.waitingFor.kind === "interviewer" && stage.waitingFor.name ? `${stage.waitingFor.name}'s` : "the NSM's";
      return `Waiting for ${who} recommendation`;
    }
    case "awaiting_decision":
      return "Waiting for the HR Manager's decision";
    case "to_prepare_offer":
      return "The HR Manager decided to make an offer — prepare it";
    case "offer_draft":
      return "Offer drafted — not sent yet";
    default:
      return "";
  }
}

/** The button words for each next action. */
export const MR_ACTION_LABELS: Record<MrNextAction, string> = {
  book_dsm: "Book DSM interview",
  book_final: "Book final interview",
  book_hr_first: "Book 1st interview",
  book_hr_manager: "Book 3rd interview",
  book_rsm: "Book RSM interview",
  make_decision: "Make the decision",
  open_offer: "Open the offer",
  prepare_offer: "Prepare offer",
  record_dsm: "Record DSM feedback",
  record_final: "Record final result",
  record_hr_first: "Record 1st interview result",
  record_hr_manager: "Record 3rd interview result",
  record_recommendation: "Write the recommendation",
  record_rsm: "Record RSM evaluation",
  record_screening: "Screen the CV",
};

/** The tone of a stage's marker: done, in progress, waiting on someone, or out. */
export function mrStageTone(stage: MrStage): "orange" | "emerald" | "amber" | "rose" | "sky" | "slate" {
  if (!stage.open) {
    if (stage.closed === "hired" || stage.offerOut === "accepted") return "emerald";
    if (stage.offerOut === "expired" || stage.offerOut === "declined" || stage.offerOut === "withdrawn") return "rose";
    if (stage.closed === "rejected") return "rose";
    if (stage.closed === "held") return "slate";
    return "sky";
  }
  if (stage.state === "awaiting_result" || stage.state === "awaiting_recommendation" || stage.state === "awaiting_decision") return "amber";
  return "orange";
}
