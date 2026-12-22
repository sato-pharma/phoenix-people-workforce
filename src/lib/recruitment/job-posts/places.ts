// Recruitment — which governorates the areas or regions of a job post sit in, so its Location is the
// place an applicant knows ("Alexandria") and never the one typed on the job title for another post.
//
// PURE, no database, but it pulls in the CV address vocabulary: the page and the two routes call it and
// the browser only receives the answer. `postLocation` (templates.ts) turns the answer into words.

import { candidateRegionLabels, type CandidateRegionCode } from "@/lib/recruitment/candidate-region";
import { areaGovernorates } from "@/lib/recruitment/cv-address-place";
import type { JobPostPlaces } from "@/lib/recruitment/job-posts/templates";

/**
 * The governorates of each RECRUITMENT region, in the order a post reads them out. "Others" is scattered
 * over the country and has no entry. tests/recruitment-job-posts.test.ts holds this list to
 * `candidateRegionForGovernorate`, so a governorate that moves region cannot leave it behind.
 */
export const REGION_GOVERNORATES: Partial<Record<CandidateRegionCode, readonly string[]>> = {
  AB: ["Alexandria", "Beheira"],
  CA: ["Cairo"],
  D1: ["Menoufia", "Gharbia", "Kafr El-Sheikh"],
  D2: ["Dakahlia", "Damietta", "Port Said"],
  D3: ["Qalyubia", "Sharqia", "Ismailia", "Suez"],
  GZ: ["Giza", "Fayoum", "Beni Suef"],
  UE: ["Minya", "Assiut", "Sohag", "Qena"],
};

function regionGovernorates(label: string): readonly string[] {
  const code = (Object.keys(candidateRegionLabels) as CandidateRegionCode[]).find((key) => candidateRegionLabels[key] === label);
  return (code && REGION_GOVERNORATES[code]) ?? [];
}

/** Each named area or region with its governorates. One nobody can place keeps an empty list. */
export function jobPostPlaces(names: readonly string[], noun: "area" | "region"): JobPostPlaces {
  return Object.fromEntries(names.map((name) => [name, noun === "region" ? [...regionGovernorates(name)] : areaGovernorates(name)]));
}
