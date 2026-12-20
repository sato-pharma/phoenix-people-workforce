// Recruitment / ATS — the addresses printed on a SCANNED CV, as links (owner, 20 Dec 2026: "link
// the addresses in scanned CVs").
//
// A photographed CV (a .jpg sent over WhatsApp, or a phone photo wrapped in a PDF) is a picture:
// there is no text on the page for the viewer to find an email or a LinkedIn address in, so the
// links a PDF or Word CV now gets (PRs 1363-1373) never reached it. But the CV WAS read when it
// arrived — by OCR or the vision model — and that reading is stored per file in
// `ats_candidate_cv_extractions.extracted_fields`, each field as `{ value, confidence }`. On
// 20 Dec 2026, 9 of the 18 photographed CVs on record carried an email read at confidence "high".
//
// So the viewer shows those addresses in a strip above the scan. Only a reading the reader itself
// was sure of is linked (never "low"), and every address passes the same `findCvTextLinks` /
// `safeCvLinkHref` guard as a printed one: an email or a web page, never anything else.

// Pure and free of the database, so the viewer can share its type and the rule is tested alone;
// the read is in cv-scan-links-db.ts.
import { findCvTextLinks } from "@/lib/recruitment/cv-link-href";

export type CvScanLink = {
  /** The address as the strip shows it. */
  readonly label: string;
  readonly href: string;
  readonly kind: "email" | "linkedin";
};

/** The two fields a CV reading carries that are addresses. Phone and WhatsApp are numbers, never linked here. */
const ADDRESS_FIELDS = [
  { field: "email", kind: "email" },
  { field: "linkedinUrl", kind: "linkedin" },
] as const;

function confidentValue(raw: unknown): string | null {
  if (!raw || typeof raw !== "object") return null;
  const { value, confidence } = raw as { value?: unknown; confidence?: unknown };
  if (typeof value !== "string" || !value.trim()) return null;
  if (confidence === "low") return null;
  return value.trim();
}

/**
 * The links one stored reading gives. Pure, so the rule is tested without a database: a value is
 * linked only when it IS an address from end to end (`findCvTextLinks` finds exactly one link that
 * spans the whole value), so "see my LinkedIn" or a half-read email gives nothing.
 */
export function scanCvLinksFromFields(fields: unknown): CvScanLink[] {
  if (!fields || typeof fields !== "object") return [];
  const links: CvScanLink[] = [];
  const seen = new Set<string>();
  for (const { field, kind } of ADDRESS_FIELDS) {
    const value = confidentValue((fields as Record<string, unknown>)[field]);
    if (!value) continue;
    const found = findCvTextLinks(value);
    if (found.length !== 1 || found[0].start !== 0 || found[0].end !== value.length) continue;
    const { href } = found[0];
    if (kind === "linkedin" && !/^https:\/\/([a-z]{2,3}\.)?linkedin\.com\//i.test(href)) continue;
    if (kind === "email" && !href.startsWith("mailto:")) continue;
    if (seen.has(href)) continue;
    seen.add(href);
    links.push({ href, kind, label: value });
  }
  return links;
}
