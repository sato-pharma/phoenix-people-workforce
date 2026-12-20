// Recruitment / ATS — the stored reading of one CV file, as links. The rule is cv-scan-links.ts.

import { recruitmentDb } from "@/lib/recruitment/db";
import { scanCvLinksFromFields, type CvScanLink } from "@/lib/recruitment/cv-scan-links";

/** The newest reading of one CV file, as links. A file never read answers an empty list. */
export async function readScanCvLinks(fileId: string): Promise<CvScanLink[]> {
  const { data, error } = await recruitmentDb()
    .from("ats_candidate_cv_extractions")
    .select("extracted_fields")
    .eq("file_id", fileId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return scanCvLinksFromFields((data as { extracted_fields?: unknown } | null)?.extracted_fields);
}
