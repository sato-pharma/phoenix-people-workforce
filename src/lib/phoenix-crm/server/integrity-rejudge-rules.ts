/**
 * Phoenix CRM — the captures waiting to be judged again, as rules.
 *
 * The silent location detectors judge a capture against its history. When a read of that history
 * fails, the judgement asks again within seconds (history-retry.ts); a capture STILL short after that
 * is stored in `phoenix_crm_integrity_rejudge`, and the hourly pass judges it again
 * (`runIntegrityRejudge` in location-integrity.ts) and removes the row once every read answers.
 *
 * This file is the pure half: what one capture needs to be judged, how it is written to the queue and
 * read back, and when the pass gives up. No database, no clock of its own.
 *
 * 🔴 A QUEUE ROW IS NOT A FLAG. It says the check has not fully run, nothing about the rep. Nothing
 * shows it to anybody, and no count on any board may read it.
 */

export type JudgeCaptureInput = {
  subjectKind: "visit" | "place";
  subjectId: string;
  seatId: string;
  repHrId: string;
  customerId: string | null;
  isTest: boolean;
  fix: { lat: number; lon: number; accuracyMeters: number | null; capturedAt: Date };
  /** How long the phone held this save before it arrived (visit-resend-rules.ts). Places never carry one. */
  queuedSeconds?: number | null;
  /** Whose phone sent this save — the signed-in person. A manager entering on the rep's territory is not the rep. */
  sentByHrId?: string | null;
  /** Android's mock-provider flag as the phone reported it; null where it cannot be asked. */
  deviceMocked: boolean | null;
  /** Whether the browser's own location reader was replaced (location-reader-probe.ts); null when not asked. */
  readerReplaced?: boolean | null;
  readerFindings?: readonly string[];
};

/** A waiting capture is tried once an hour; after a day of hours it is left where it is and tried no more. */
export const REJUDGE_MAX_ATTEMPTS = 24;
/** How many waiting captures one hourly pass takes, oldest first. The rest wait for the next hour. */
export const REJUDGE_BATCH = 40;

type Json = Record<string, unknown>;

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value : null);
const flag = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null);
const finite = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** One capture as its queue row: the key, the test world, and the reading as plain JSON. */
export function captureToQueueRow(input: JudgeCaptureInput): { subject_kind: string; subject_id: string; is_test: boolean; capture: Json } {
  return {
    subject_kind: input.subjectKind,
    subject_id: input.subjectId,
    is_test: input.isTest,
    capture: {
      seatId: input.seatId,
      repHrId: input.repHrId,
      customerId: input.customerId,
      lat: input.fix.lat,
      lon: input.fix.lon,
      accuracyMeters: input.fix.accuracyMeters,
      capturedAt: input.fix.capturedAt.toISOString(),
      queuedSeconds: input.queuedSeconds ?? null,
      sentByHrId: input.sentByHrId ?? null,
      deviceMocked: input.deviceMocked,
      readerReplaced: input.readerReplaced ?? null,
      readerFindings: [...(input.readerFindings ?? [])],
    },
  };
}

/**
 * A queue row back as a capture to judge, or null when it cannot be one. A row that cannot be read
 * can never be judged, so the pass drops it instead of trying it for a day.
 */
export function captureFromQueueRow(row: Json | null | undefined): JudgeCaptureInput | null {
  if (!row) return null;
  const capture = (row.capture && typeof row.capture === "object" ? row.capture : null) as Json | null;
  const subjectKind = row.subject_kind === "visit" || row.subject_kind === "place" ? row.subject_kind : null;
  const subjectId = text(row.subject_id);
  if (!capture || !subjectKind || !subjectId) return null;
  const seatId = text(capture.seatId);
  const repHrId = text(capture.repHrId);
  const lat = finite(capture.lat);
  const lon = finite(capture.lon);
  const capturedAt = new Date(String(capture.capturedAt ?? ""));
  if (!seatId || !repHrId || lat === null || lon === null || Number.isNaN(capturedAt.getTime())) return null;
  return {
    subjectKind,
    subjectId,
    seatId,
    repHrId,
    customerId: text(capture.customerId),
    isTest: row.is_test === true,
    fix: { lat, lon, accuracyMeters: finite(capture.accuracyMeters), capturedAt },
    queuedSeconds: finite(capture.queuedSeconds),
    sentByHrId: text(capture.sentByHrId),
    deviceMocked: flag(capture.deviceMocked),
    readerReplaced: flag(capture.readerReplaced),
    readerFindings: Array.isArray(capture.readerFindings) ? capture.readerFindings.filter((entry): entry is string => typeof entry === "string") : [],
  };
}
