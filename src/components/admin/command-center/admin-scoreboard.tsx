"use client";

import { Building2, Target, Users } from "lucide-react";

import { TaScoreboard } from "@/components/hr/talent-acquisition-overview";
import type { TalentKpi } from "@/lib/hr/talent-acquisition-logic";

const ICONS = { seats: Building2, reps: Users, closing: Target };

/**
 * The three figures beside the Super Admin's name, on Talent Acquisition's own scoreboard (owner,
 * 24 Dec 2026: "make the admin identity banner like the TA current identity banner"). It is her
 * component and never a copy, so the two banners cannot drift. A client file only because the icons
 * are components, which a server component cannot hand across.
 */
export function AdminScoreboard({ kpis }: { kpis: readonly TalentKpi[] }) {
  if (kpis.length === 0) return null;
  return <TaScoreboard caption="As of now · each figure names what it divides by" icons={ICONS} kpis={kpis} label="The company" />;
}
