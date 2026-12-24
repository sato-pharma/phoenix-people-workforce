/**
 * Can this applicant's email address receive mail? (owner, 24 Dec 2026: "Build item 117".)
 *
 * On that day 14 of the 645 addresses on file could not: "gamil.com", or a word of the CV stuck to the end. The
 * pool's "Check email" (candidate-email-check.ts) tells HR; this tells the APPLICANT, while they are still there:
 * on the careers form before it is taken, and on WhatsApp after a CV is read (inbound/whatsapp-email-check.ts).
 *
 * THE RULES.
 * 1. ANY DOUBT PASSES. A refused applicant is lost, a wrong address is only a nuisance, so nothing is refused on a
 *    lookup that did not answer.
 * 2. A misspelt provider is refused even though it takes mail: gamil.com does, and it is a stranger's.
 * 3. A provider's name with an unusual ending is asked about, never assumed wrong: hotmail.es, live.nl and yahoo.in
 *    are real, yahoo.om is not. Real means the mail goes to that provider's own servers.
 * 4. Only the part after the @ ever leaves Phoenix, never the address.
 */
import { candidateEmailProblem } from "@/lib/recruitment/candidate-email-check";

/** Cloudflare's free public lookup (1.1.1.1 over https). */
const LOOKUP_URL = "https://cloudflare-dns.com/dns-query";
const LOOKUP_TIMEOUT_MS = 2_500;
const REMEMBER_MS = 6 * 60 * 60 * 1000;
const REMEMBER_MAX = 500;

/** Where each big provider's mail really goes, whatever ending its address has. */
const PROVIDER_MAIL_HOSTS: Record<string, RegExp> = {
  hotmail: /(^|\.)outlook\.com$/,
  live: /(^|\.)outlook\.com$/,
  outlook: /(^|\.)outlook\.com$/,
  yahoo: /(^|\.)yahoodns\.net$/,
};

export type ApplicantEmailProblem = {
  /** What it most likely should be. Offered, never applied: a wrong guess is somebody else's address. */
  likely: string | null;
};

/** `hosts` for a domain that takes mail, "none" for one that cannot, "unknown" when nobody could tell. */
type MailAnswer = { hosts: string[] } | "none" | "unknown";

const remembered = new Map<string, { answer: MailAnswer; at: number }>();
export const forgetMailDomainsForTests = () => remembered.clear();

type LookupReply = { Status?: number; Answer?: Array<{ type?: number; data?: string }> };

async function lookUp(domain: string, type: "MX" | "A" | "AAAA"): Promise<{ status: number; records: string[] }> {
  const response = await fetch(`${LOOKUP_URL}?name=${encodeURIComponent(domain)}&type=${type}`, {
    cache: "no-store",
    headers: { accept: "application/dns-json" },
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`The mail lookup answered ${response.status}.`);
  const reply = (await response.json()) as LookupReply;
  if (typeof reply.Status !== "number") throw new Error("The mail lookup answered something unreadable.");
  const wanted = { A: 1, AAAA: 28, MX: 15 }[type];
  return { records: (reply.Answer ?? []).flatMap((entry) => (entry.type === wanted && entry.data ? [entry.data] : [])), status: reply.Status };
}

const FOUND = 0;
const NO_SUCH_DOMAIN = 3;

async function askWhereMailGoes(domain: string): Promise<MailAnswer> {
  const mail = await lookUp(domain, "MX");
  if (mail.status === NO_SUCH_DOMAIN) return "none";
  if (mail.status !== FOUND) return "unknown";
  if (mail.records.length > 0) {
    // "0 ." is a domain saying, in the standard way, that it takes no mail (gmail.co, yahoo.co).
    const hosts = mail.records.map((record) => (record.split(/\s+/)[1] ?? "").replace(/\.$/, "").toLowerCase()).filter(Boolean);
    return hosts.length > 0 ? { hosts } : "none";
  }
  // With no mail record, mail goes to the domain's own address, if it has one.
  const own = await Promise.all([lookUp(domain, "A"), lookUp(domain, "AAAA")]);
  if (own.some((answer) => answer.records.length > 0)) return { hosts: [domain] };
  return own.every((answer) => answer.status === FOUND) ? "none" : "unknown";
}

async function whereMailGoes(domain: string): Promise<MailAnswer> {
  const known = remembered.get(domain);
  if (known && Date.now() - known.at < REMEMBER_MS) return known.answer;
  const answer = await askWhereMailGoes(domain).catch((): MailAnswer => "unknown");
  if (answer !== "unknown") {
    if (remembered.size >= REMEMBER_MAX) remembered.clear();
    remembered.set(domain, { answer, at: Date.now() });
  }
  return answer;
}

/** Null when the address can receive mail, when nobody could tell, or when there is no address at all. */
export async function applicantEmailProblem(email: string | null | undefined): Promise<ApplicantEmailProblem | null> {
  const value = String(email ?? "").trim().toLowerCase();
  if (!value) return null;
  const known = candidateEmailProblem(value);
  if (known?.rule === "shape" || known?.rule === "misspelling") return { likely: known.likely };

  const domain = value.slice(value.lastIndexOf("@") + 1);
  const name = domain.split(".")[0];
  const providerHosts = PROVIDER_MAIL_HOSTS[name];
  // Gmail, iCloud and Yahoo's ymail have one ending each, so any other one is wrong without asking.
  if (known?.rule === "provider" && !providerHosts) return { likely: known.likely };

  const answer = await whereMailGoes(domain);
  if (answer === "unknown") return null;
  if (answer === "none") return { likely: known?.likely ?? null };
  if (known?.rule === "provider" && !answer.hosts.some((host) => providerHosts.test(host))) return { likely: known.likely };
  return null;
}

/** The sentence the careers form shows. */
export function applicantEmailRefusal(email: string, problem: ApplicantEmailProblem): string {
  const cannot = `${email} cannot receive email.`;
  return problem.likely ? `${cannot} Did you mean ${problem.likely}?` : `${cannot} Please check your email address.`;
}
