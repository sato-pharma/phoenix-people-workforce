// Recruitment — one tracking code per ADVERT: this job, in these areas, posted in this place.
//
// Pure and isomorphic. The preview (browser), the download (server) and the list all ask here, so the code
// on the screen is the code on the picture.
//
// WHY THE CODE IS WORKED OUT, NOT HANDED OUT. A post is previewed many times and downloaded once, so a code
// taken from a counter would leave a row behind every glance. This one is computed from the advert itself:
// the same job, areas, line and place always give the same code, and a second download of the same poster
// is the same advert, not a new one. The row is written only when something leaves the screen (adverts.ts).
//
// It is a PX- code, so every reader the channel codes already have (the covering message, the file name, the
// careers form's ref) finds it. Its shape is its own: Q, a digit, six more. A channel code is made from
// words and never looks like that, and the channel list refuses one typed by hand.

import { CHANNEL_CODE_PREFIX, normalizeChannelCode } from "@/lib/recruitment/outreach/channel-code";
import { normalizeWhatsAppNumber } from "@/lib/recruitment/outreach/job-advert";

/** What makes one advert different from the next. */
export type JobPostAdvert = {
  title: string;
  areaNoun: "area" | "region";
  areas: readonly string[];
  /** Only when the post prints it. */
  line: string | null;
  /** The code of the place it is posted in (ats_job_post_channels). */
  channelCode: string;
};

/** No 0, 1, I or O, so a code read off a printed page or over the phone is not misread. */
const LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const TAIL = 6;
const ADVERT_CODE = new RegExp(`^${CHANNEL_CODE_PREFIX}Q[2-9][2-9A-HJ-NP-Z]{${TAIL}}$`);
/** The shared start of every advert code, for a database search. */
export const JOB_POST_ADVERT_CODE_START = `${CHANNEL_CODE_PREFIX}Q`;

export function isJobPostAdvertCode(value: string | null | undefined): boolean {
  const code = normalizeChannelCode(value);
  return code !== null && ADVERT_CODE.test(code);
}

const plain = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase();

/** The advert as one string: spelling, spacing and the order the areas were picked in change nothing. */
export function jobPostAdvertKey(advert: JobPostAdvert): string {
  const areas = [...new Set(advert.areas.map(plain).filter(Boolean))].sort();
  return JSON.stringify([
    plain(advert.title),
    // With no area the post names none, so the word for them says nothing about the advert.
    areas.length ? advert.areaNoun : "",
    areas,
    plain(advert.line ?? ""),
    normalizeChannelCode(advert.channelCode) ?? "",
  ]);
}

/** cyrb53: 53 well-mixed bits from a string, the same in every browser and on the server. */
function hash53(text: string): number {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}

/** This advert's code, e.g. PX-Q7K2M9QX. */
export function jobPostAdvertCode(advert: JobPostAdvert): string {
  let left = hash53(jobPostAdvertKey(advert));
  let out = DIGITS[left % DIGITS.length]!;
  left = Math.floor(left / DIGITS.length);
  for (let i = 0; i < TAIL; i += 1) {
    out += LETTERS[left % LETTERS.length]!;
    left = Math.floor(left / LETTERS.length);
  }
  return `${JOB_POST_ADVERT_CODE_START}${out}`;
}

/**
 * What the applicant's WhatsApp opens with, already typed. They see it and send it themselves, so it says
 * the job in plain words. Kept short on purpose: every letter makes the QR code finer and harder to scan.
 */
export function jobPostAdvertMessage(title: string, code: string): string {
  return `Applying for ${title.replace(/\s+/g, " ").trim()}. Ref ${code}`;
}

/**
 * The link inside the QR code, and the one pasted in a caption: WhatsApp itself, on the company's number,
 * with that message typed. No address of ours in between, so a printed poster keeps working and the phone
 * opens WhatsApp in one step. Null when the number or the title is missing: no code is better than one
 * that opens a chat with nobody.
 */
export function jobPostAdvertLink(input: { title: string; code: string; whatsapp: string }): string | null {
  const number = normalizeWhatsAppNumber(input.whatsapp);
  if (!number || !input.title.trim() || !isJobPostAdvertCode(input.code)) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(jobPostAdvertMessage(input.title, input.code))}`;
}
