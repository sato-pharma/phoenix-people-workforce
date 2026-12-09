// REP DEVELOPMENT — THE ONE ROW ITS SETTINGS TAB HOLDS (migration 20261209044557). Read and written
// whole through the service role. Who may change it is asked by the service (access.ts,
// canChangeRepDevelopmentSettings) before `writeRepDevelopmentSettings` is reached; the read has no
// gate because the list, the appraisal figures and the weekly list all work from it.
//
// A read that fails THROWS. Each caller decides what an unreadable row means: the list shows the
// defaults and says nothing is overdue-by-guess; a reminder is not sent at all.

import { getSupabaseAdmin } from "@/lib/supabase/server";
import {
  normalizeRepDevelopmentSettings,
  type RepDevelopmentSettings,
} from "@/lib/coaching/rep-development/settings";

export type RepDevelopmentSettingsRow = {
  settings: RepDevelopmentSettings;
  updatedAt: string | null;
  updatedBy: string | null;
};

export async function readRepDevelopmentSettingsRow(): Promise<RepDevelopmentSettingsRow> {
  const { data, error } = await getSupabaseAdmin()
    .from("rep_development_settings")
    .select("rules,updated_at,updated_by")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw error;
  const row = data as { rules: unknown; updated_at: string | null; updated_by: string | null } | null;
  return {
    settings: normalizeRepDevelopmentSettings(row?.rules),
    // The seeded row carries a date but nobody's name: it reads "never saved" until somebody saves.
    updatedAt: row?.updated_by ? row.updated_at : null,
    updatedBy: row?.updated_by ?? null,
  };
}

/** The rules as they stand now. Throws when the row cannot be read. */
export async function readRepDevelopmentSettings(): Promise<RepDevelopmentSettings> {
  return (await readRepDevelopmentSettingsRow()).settings;
}

export async function writeRepDevelopmentSettings(settings: RepDevelopmentSettings, actorHrId: string | null): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("rep_development_settings")
    .upsert({ id: 1, rules: settings, updated_at: new Date().toISOString(), updated_by: actorHrId });
  if (error) throw error;
}
