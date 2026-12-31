import { buildPvTrainingSheets, pvTrainingSheetFileName, type PvTrainingAttendee, type PvTrainingSheet } from "@/lib/pv-training/training-sheets";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/** Private: every page carries real signatures. Nothing gives it an address; the server reads it for the QPPV alone. */
const PV_TRAINING_BUCKET = "pv-training-evidence";

async function readObject(name: string): Promise<Blob> {
  const { data, error } = await getSupabaseAdmin().storage.from(PV_TRAINING_BUCKET).download(name);
  if (error || !data) throw new Error(`The training sheets could not be read (${name}).`);
  return data;
}

/** Every signed sheet with its names. It throws when they cannot be read: a missing list is never "nobody attended". */
export async function loadPvTrainingSheets(): Promise<PvTrainingSheet[]> {
  const attendees = JSON.parse(await (await readObject("attendees.json")).text()) as Record<string, PvTrainingAttendee[]>;
  return buildPvTrainingSheets(attendees);
}

/** One scanned page as a data URL. */
export async function readPvTrainingSheetImage(page: number): Promise<string> {
  const bytes = Buffer.from(await (await readObject(pvTrainingSheetFileName(page))).arrayBuffer());
  return `data:image/jpeg;base64,${bytes.toString("base64")}`;
}
