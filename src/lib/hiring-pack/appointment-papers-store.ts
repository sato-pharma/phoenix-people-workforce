// Reads where each appointment paper stands in Hiring Documents for one person, so the receipt
// prints its boxes ready (`appointment-papers.ts`).
//
// NEVER THROWS, AND A FAILED READ IS NULL — never an empty record. An empty record would print every
// paper as not handed in; null prints the boxes blank, exactly as the receipt printed before.

import type { AppointmentPapers, AppointmentPaperStanding } from "@/lib/hiring-pack/appointment-papers";
import { hrIdLookupKeys } from "@/lib/hr-id";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export async function loadAppointmentPapers(hrId: string): Promise<AppointmentPapers | null> {
  const keys = hrIdLookupKeys(hrId);
  if (keys.length === 0) return null;
  try {
    const supabase = getSupabaseAdmin();
    // Retired slots too: a paper handed in under a slot since retired was still handed in.
    const { data: slots, error: slotError } = await supabase
      .from("hiring_document_definitions")
      .select("id,joining_form_upload")
      .not("joining_form_upload", "is", null);
    if (slotError) {
      console.error("[hiring-pack] appointment papers read failed", slotError.message);
      return null;
    }
    const keyBySlot = new Map<string, string>();
    for (const slot of (slots ?? []) as { id: string; joining_form_upload: string | null }[]) {
      if (slot.joining_form_upload) keyBySlot.set(slot.id, slot.joining_form_upload);
    }
    if (keyBySlot.size === 0) return {};
    const slotIds = [...keyBySlot.keys()];

    const [statuses, files] = await Promise.all([
      supabase
        .from("hiring_document_statuses")
        .select("document_id,status")
        .in("employee_hr_id", keys)
        .in("document_id", slotIds),
      supabase
        .from("hiring_document_files")
        .select("document_id")
        .in("employee_hr_id", keys)
        .in("document_id", slotIds),
    ]);
    if (statuses.error || files.error) {
      console.error(
        "[hiring-pack] appointment papers read failed",
        statuses.error?.message ?? files.error?.message,
      );
      return null;
    }

    const papers: Record<string, AppointmentPaperStanding> = {};
    const standingOf = (slotId: string): AppointmentPaperStanding | null => {
      const key = keyBySlot.get(slotId);
      if (!key) return null;
      papers[key] ??= { files: 0, status: null };
      return papers[key];
    };
    for (const row of (statuses.data ?? []) as { document_id: string; status: string | null }[]) {
      const standing = standingOf(row.document_id);
      if (!standing) continue;
      const status = row.status;
      // Two slots can share a key only by a misconfiguration; the more definite answer wins.
      if (status === "submitted" || (status === "missing" && standing.status !== "submitted")) {
        standing.status = status;
      } else if (status === "pending" && standing.status === null) {
        standing.status = "pending";
      }
    }
    for (const row of (files.data ?? []) as { document_id: string }[]) {
      const standing = standingOf(row.document_id);
      if (standing) standing.files += 1;
    }
    return papers;
  } catch (cause) {
    console.error("[hiring-pack] appointment papers read failed", cause);
    return null;
  }
}
