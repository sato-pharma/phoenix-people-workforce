/**
 * The one row that remembers the link to AEGIS between one asking and the next (public.aegis_link, migration
 * 20261222211500). Unreadable, or not there yet, is null: "nothing known", and every caller then does less, never more.
 */
import type { AegisPerson } from "@/lib/aegis/feed";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { logWarning } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export type AegisLink = {
  admins: string[];
  downSince: string | null;
  downWhy: string | null;
  lastAnswerAt: string | null;
  people: AegisPerson[];
  /** Who was told that it is down, in order. */
  told: string[];
};

export const EMPTY_AEGIS_LINK: AegisLink = { admins: [], downSince: null, downWhy: null, lastAnswerAt: null, people: [], told: [] };

const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

export function aegisLinkOf(row: Record<string, unknown> | null): AegisLink {
  if (!row) return EMPTY_AEGIS_LINK;
  const text = (value: unknown) => (typeof value === "string" ? value : null);
  const people = (Array.isArray(row.people) ? row.people : []).filter(
    (item): item is AegisPerson =>
      Boolean(item) && typeof item.hrId === "string" && typeof item.signsIn === "boolean" && typeof item.mayChoose === "boolean",
  );
  return {
    admins: texts(row.admins),
    downSince: text(row.down_since),
    downWhy: text(row.down_why),
    lastAnswerAt: text(row.last_answer_at),
    people,
    told: texts(row.told),
  };
}

export async function loadAegisLink(): Promise<AegisLink | null> {
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("aegis_link")
      .select("last_answer_at,down_since,down_why,told,people,admins")
      .eq("id", 1)
      .maybeSingle();
    if (error) throw error;
    return aegisLinkOf(data as Record<string, unknown> | null);
  } catch (error) {
    logWarning("The link to AEGIS could not be read", { error, labels: { event: "aegis_link_unreadable" } });
    return null;
  }
}

export async function saveAegisLink(link: AegisLink): Promise<void> {
  const { error } = await getSupabaseAdmin().from("aegis_link").upsert(
    {
      admins: link.admins,
      down_since: link.downSince,
      down_why: link.downWhy,
      id: 1,
      last_answer_at: link.lastAnswerAt,
      people: link.people,
      told: link.told,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" },
  );
  if (error) throw error;
}

/** What AEGIS last said of one person, or null when it did not name them. HR ids are matched as people type them. */
export function aegisPersonOf(link: AegisLink | null, hrId: string | null | undefined): AegisPerson | null {
  const key = canonicalHrIdKey(hrId);
  return key ? (link?.people.find((person) => canonicalHrIdKey(person.hrId) === key) ?? null) : null;
}
