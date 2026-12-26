import crypto from "crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import sanitizeHtml from "sanitize-html";

const defaultSignatureCacheTtlMs = 60 * 60 * 1000;
/** What fetch follows on its own when told to; the manual loop keeps that reach, one vetted hop at a time. */
const maxImageRedirects = 20;
const signatureImageChecks = new Map<string, { checkedAt: number; contentType: string }>();

type RecipientPolicyIssue =
  | { code: "too_many_recipients"; limit: number; message: string }
  | { code: "external_justification_required"; externalRecipients: string[]; message: string };

export type RecipientPolicyResult = {
  allowedDomains: string[];
  externalRecipients: string[];
  issues: RecipientPolicyIssue[];
  maxRecipients: number;
  totalRecipients: number;
};

/** The class names `phoenix-email-layout.tsx` gives the tables it draws, so its phone rules can find them. */
const PHOENIX_TABLE_CLASSES = [
  "phoenix-grid", "phoenix-grid-cell", "phoenix-grid-head", "phoenix-grid-heading", "phoenix-grid-row", "phoenix-grid-row-alt",
  "phoenix-metadata", "phoenix-metadata-cell", "phoenix-metadata-row", "phoenix-metadata-row-alt",
  "phoenix-muted", "phoenix-section-title", "phoenix-text",
] as const;

export function sanitizeEmailTemplateHtml(value: string) {
  return sanitizeHtml(value, {
    allowedAttributes: {
      // `dir` enables right-to-left Arabic paragraphs in any email client.
      "*": ["style", "dir"],
      a: ["href", "rel", "target", "title", "style", "dir"],
      img: ["src", "alt", "width", "height", "style"],
      span: ["title", "style", "dir"],
      table: ["width", "cellpadding", "cellspacing", "border", "style", "dir"],
      // `bgcolor` is the legacy half of the zebra striping: Outlook's Word engine ignores CSS
      // backgrounds on a table cell, so the attribute is what stripes the row there. Dropping it
      // here flattened every {{detailsTable}} that reached an email through a template body.
      tr: ["bgcolor", "style", "dir"],
      // `valign` keeps two boxes side by side level when one holds more lines (the Satoslim figures).
      td: ["colspan", "rowspan", "bgcolor", { name: "valign", values: ["top", "middle", "bottom"] }, "style", "dir"],
      th: ["colspan", "rowspan", "bgcolor", "style", "dir"],
    },
    // The layout's own names for the cells of the tables it draws, and nothing a sender can invent.
    // A details table or a column grid reaches most emails inside a template body, and without its
    // class no phone rule can find it: Yahoo Mail reads neither `:nth-child` nor a bare `[bgcolor]`
    // selector, which were the only other handles (2026-12-26). `class` stays refused everywhere else.
    allowedClasses: {
      p: [...PHOENIX_TABLE_CLASSES],
      table: [...PHOENIX_TABLE_CLASSES],
      td: [...PHOENIX_TABLE_CLASSES],
      th: [...PHOENIX_TABLE_CLASSES],
      tr: [...PHOENIX_TABLE_CLASSES],
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    // Email clients only load remote images over HTTPS; plain-http would also break the
    // in-app preview with mixed content. Protocol-relative (//host) URLs would bypass the
    // per-tag scheme check entirely, so they are rejected too.
    allowProtocolRelative: false,
    allowedSchemesByTag: { img: ["https"] },
    // Inline styles power the rich editor (colors, font size, tables). Allow ONLY a safe,
    // tightly pattern-matched subset; anything else is dropped.
    allowedStyles: {
      "*": {
        "background-color": [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i],
        border: [/^[\w\s#().,%-]+$/],
        "border-collapse": [/^(collapse|separate)$/],
        color: [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i],
        // The WebKit/Blink twin of `color`, and the one that WINS where both are set. Every colour
        // in the layout is written as that pair, but this half used to be stripped here — so a
        // table inside a template body inherited `-webkit-text-fill-color` from `.phoenix-body`
        // and its own `color` did nothing. Measured 2026-10-09 in the Browser pane: white headings
        // on the reorder alarm's dark header band came out INVISIBLE in light mode (inherited
        // #0f172a), and the dark text of every body cell came out invisible in dark mode
        // (inherited #f8fafc). Same value shape as `color`, so it is no wider a hole than that.
        "-webkit-text-fill-color": [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i],
        direction: [/^(rtl|ltr)$/],
        "font-family": [/^[\w\s,'"-]+$/],
        "font-size": [/^\d{1,2}(px|pt)$/, /^(x-small|small|medium|large|x-large|xx-large)$/],
        // Chrome's rich editor (styleWithCSS) writes bold/italic/strike as styled spans -
        // without these three, basic formatting would be silently stripped on save.
        "font-style": [/^(italic|normal)$/],
        "font-weight": [/^(bold|bolder|normal|[1-9]00)$/],
        "text-decoration-line": [/^(underline|line-through|underline line-through)$/],
        "letter-spacing": [/^(normal|\d(\.\d+)?px)$/],
        "line-height": [/^(normal|\d(\.\d+)?(px)?)$/],
        "max-width": [/^\d{1,3}%$/, /^\d{1,4}px$/],
        padding: [/^[\d\s]+(px|%)?( \d+(px|%)?){0,3}$/],
        // The computer's space beside a phone's `padding`: only old Outlook reads it, and it reads no @media.
        "mso-padding-alt": [/^\d+(px|%)?( \d+(px|%)?){0,3}$/],
        "text-align": [/^(left|right|center|justify)$/],
        "text-decoration": [/^(underline|line-through)$/],
        width: [/^\d{1,3}%$/, /^\d{1,4}px$/],
      },
    },
    allowedTags: [
      "a", "b", "blockquote", "br", "em", "hr", "i", "img", "li", "ol", "p", "s", "span",
      "strong", "table", "tbody", "td", "th", "thead", "tr", "u", "ul",
      // Where a long code or address in a details table may wrap on a phone. It carries no attribute.
      "wbr",
    ],
    selfClosing: [...sanitizeHtml.defaults.selfClosing, "wbr"],
    disallowedTagsMode: "discard",
    enforceHtmlBoundary: true,
    transformTags: {
      a: (_tagName, attribs) => ({
        attribs: { ...attribs, rel: "noopener noreferrer", target: "_blank" },
        tagName: "a",
      }),
      // sanitize-html's discard mode removes disallowed tags AND their entire content.
      // The AI may generate div / heading wrappers even when instructed not to.
      // Transforming them to <p> (which IS in allowedTags) preserves the content while
      // keeping the email HTML email-client-safe. transformTags runs before the
      // allowedTags check, so the converted <p> passes through normally.
      div: (_tagName, attribs) => ({ tagName: "p", attribs }),
      section: (_tagName, attribs) => ({ tagName: "p", attribs }),
      article: (_tagName, attribs) => ({ tagName: "p", attribs }),
      header: (_tagName, attribs) => ({ tagName: "p", attribs }),
      footer: (_tagName, attribs) => ({ tagName: "p", attribs }),
      main: (_tagName, attribs) => ({ tagName: "p", attribs }),
      aside: (_tagName, attribs) => ({ tagName: "p", attribs }),
      nav: (_tagName, attribs) => ({ tagName: "p", attribs }),
      h1: (_tagName, attribs) => ({ tagName: "p", attribs: { ...attribs, style: `font-size:20px;font-weight:bold${attribs.style ? `;${attribs.style}` : ""}` } }),
      h2: (_tagName, attribs) => ({ tagName: "p", attribs: { ...attribs, style: `font-size:18px;font-weight:bold${attribs.style ? `;${attribs.style}` : ""}` } }),
      h3: (_tagName, attribs) => ({ tagName: "p", attribs: { ...attribs, style: `font-size:16px;font-weight:bold${attribs.style ? `;${attribs.style}` : ""}` } }),
      h4: (_tagName, attribs) => ({ tagName: "p", attribs: { ...attribs, style: `font-size:14px;font-weight:bold${attribs.style ? `;${attribs.style}` : ""}` } }),
      h5: (_tagName, attribs) => ({ tagName: "p", attribs: { ...attribs, style: `font-size:13px;font-weight:bold${attribs.style ? `;${attribs.style}` : ""}` } }),
      h6: (_tagName, attribs) => ({ tagName: "p", attribs: { ...attribs, style: `font-size:12px;font-weight:bold${attribs.style ? `;${attribs.style}` : ""}` } }),
    },
  }).trim();
}

function configuredMaxRecipients() {
  const parsed = Number.parseInt(String(process.env.PHOENIX_HR_EMAIL_MAX_RECIPIENTS ?? ""), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 25;
}

function configuredAllowedDomains() {
  return Array.from(new Set(
    String(process.env.PHOENIX_HR_EMAIL_ALLOWED_DOMAINS ?? "satopharma.com")
      .split(/[,\n;]/)
      .map((domain) => domain.trim().toLowerCase().replace(/^@/, ""))
      .filter(Boolean),
  ));
}

/**
 * Block hosts that are local/internal networks (SSRF guard for the reusable image validator).
 * A hostname that is an IP address is judged by its NUMBER, never by a text pattern: loopback, 0.0.0.0/8,
 * RFC1918, CGNAT (100.64/10), link-local (incl. the 169.254.169.254 cloud-metadata endpoint), and for
 * IPv6 loopback, ULA (fc00::/7) and link-local (fe80::/10). An IPv6 address that carries an IPv4 one —
 * IPv4-mapped (`::ffff:a.b.c.d`), IPv4-compatible (`::a.b.c.d`), SIIT (`::ffff:0:a.b.c.d`) and NAT64
 * (`64:ff9b::a.b.c.d`) — is judged as the IPv4 host inside it, in whichever spelling the URL parser
 * hands over (`https://[::ffff:127.0.0.1]/` is written `::ffff:7f00:1`). Railway's private network
 * (`*.railway.internal`), where the app's own services answer, is internal, and a trailing dot
 * (`host.railway.internal.`) is the same host. A NAME is never matched against an address pattern, so
 * `10.example.com` is an ordinary public host; what a name RESOLVES to is `resolvesToBlockedAddress`.
 */
export function isBlockedImageHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[/, "").replace(/\]$/, "").replace(/\.$/, "").replace(/%.*$/, "");
  if (h === "railway.internal" || h.endsWith(".railway.internal")) return true; // Railway private network
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  const family = isIP(h);
  if (family === 4) return isBlockedIpv4(h.split(".").map(Number));
  if (family === 6) return isBlockedIpv6(ipv6Groups(h));
  // Digits and dots that are not a clean dotted quad ("127.1", "2130706433") are an address in a
  // spelling a resolver may still honour; no real image host looks like that, so it is refused.
  return /^[\d.]+$/.test(h);
}

function isBlockedIpv4([a, b]: number[]): boolean {
  return (
    a === 0 || // 0.0.0.0/8, "this network"
    a === 10 || // RFC1918
    a === 127 || // loopback
    (a === 100 && b >= 64 && b <= 127) || // CGNAT 100.64.0.0/10
    (a === 169 && b === 254) || // link-local incl. cloud metadata
    (a === 172 && b >= 16 && b <= 31) || // RFC1918 172.16-31
    (a === 192 && b === 168) // RFC1918
  );
}

/** The eight 16-bit groups of a valid IPv6 address, `::` expanded and a dotted IPv4 tail turned into two groups. */
function ipv6Groups(h: string): number[] {
  const tail = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  const text = tail
    ? `${tail[1]}${((Number(tail[2]) << 8) | Number(tail[3])).toString(16)}:${((Number(tail[4]) << 8) | Number(tail[5])).toString(16)}`
    : h;
  const [head, rest] = text.split("::");
  const left = head ? head.split(":") : [];
  const right = rest ? rest.split(":") : [];
  const fill = rest === undefined ? [] : Array<string>(8 - left.length - right.length).fill("0");
  return [...left, ...fill, ...right].map((group) => parseInt(group, 16));
}

function isBlockedIpv6(g: number[]): boolean {
  const zeroThrough = (count: number) => g.slice(0, count).every((group) => group === 0);
  const embedded = () => isBlockedIpv4([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255]);
  if (zeroThrough(7)) return true; // :: and ::1
  if (zeroThrough(6)) return embedded(); // IPv4-compatible
  if (zeroThrough(5) && g[5] === 0xffff) return embedded(); // IPv4-mapped
  if (zeroThrough(4) && g[4] === 0xffff && g[5] === 0) return embedded(); // SIIT
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((group) => group === 0)) return embedded(); // NAT64
  if ((g[0] & 0xfe00) === 0xfc00) return true; // unique-local fc00::/7
  return (g[0] & 0xffc0) === 0xfe80; // link-local fe80::/10
}

const dnsAnswerTimeoutMs = 5000;

/**
 * The name side of the SSRF guard: a public-looking name can point at an internal address
 * (`127.0.0.1.nip.io`, or any record its owner chooses), which `isBlockedImageHost` cannot see in a
 * string. This resolves the name and refuses it when ANY answer is internal. A lookup that fails or
 * stalls says nothing — the fetch that follows fails on its own — so only an internal ANSWER blocks.
 * It narrows DNS rebinding (a second answer at fetch time) but cannot close it; that needs the
 * connection pinned to the vetted address.
 */
export async function resolvesToBlockedAddress(hostname: string): Promise<boolean> {
  const h = hostname.replace(/^\[/, "").replace(/\]$/, "");
  if (isIP(h)) return false; // a literal address is already judged by isBlockedImageHost
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answers = await Promise.race([
      lookup(h, { all: true, verbatim: true }),
      new Promise<[]>((resolve) => {
        timer = setTimeout(() => resolve([]), dnsAnswerTimeoutMs);
      }),
    ]);
    return answers.some((answer) => isBlockedImageHost(answer.address));
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Hosts reserved by RFC 2606 / RFC 6761 for documentation and testing. Nothing real is ever
 * served from one, so fetching it can only ever produce a misleading failure: the test stub of
 * the email layout points the signature at `https://example.com/…`, and every email sent under
 * a stub loader therefore logged `Signature image unreachable … Status: 404` — which reads like
 * the live signature had vanished, on mail that carried no signature image at all.
 *
 * Only the reserved apexes and the reserved TLDs match. A sub-domain such as
 * `assets.example.com` is deliberately NOT matched: that is the fixture the governance test
 * uses to exercise the real fetch-and-cache path.
 */
function isReservedTestImageHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (h === "example.com" || h === "example.net" || h === "example.org") return true;
  if (h === "example" || h === "invalid" || h === "test") return true;
  return h.endsWith(".example") || h.endsWith(".invalid") || h.endsWith(".test");
}

function emailDomain(email: string) {
  return email.trim().toLowerCase().split("@").pop() ?? "";
}

/**
 * Synthetic / non-routable addresses that must never be handed to the email provider.
 *
 * The Supabase-auth identity address `phx-<hex(loginId)>@auth.phoenix.local`
 * (see src/lib/auth/supabase-identity.ts) is an internal LOGIN KEY, not a mailbox. Every
 * `app_auth_users.auth_email` is one of these. Sending to it produces a hard bounce at the
 * provider, which then suppresses the (fake) address and damages sending-domain reputation.
 * Also rejects the reserved `.local` mDNS TLD and anything that is not a real `user@domain.tld`.
 */
export function isNonDeliverableEmail(value: string | null | undefined): boolean {
  const email = String(value ?? "").trim().toLowerCase();
  if (!email || !email.includes("@")) return true;
  const domain = emailDomain(email);
  if (!domain || !domain.includes(".")) return true;
  if (domain === "phoenix.local" || domain.endsWith(".phoenix.local")) return true;
  if (domain === "local" || domain.endsWith(".local")) return true;
  return false;
}

/**
 * Return the first genuinely deliverable address from the candidates (real mailbox), else null.
 * Used by notification recipient resolution so a missing real email degrades to in-app only
 * instead of silently addressing mail to the synthetic auth identity address.
 */
export function pickDeliverableEmail(...candidates: Array<string | null | undefined>): string | null {
  for (const candidate of candidates) {
    const trimmed = String(candidate ?? "").trim();
    if (trimmed && !isNonDeliverableEmail(trimmed)) return trimmed;
  }
  return null;
}

function isAllowedDomain(email: string, allowedDomains: string[]) {
  const domain = emailDomain(email);
  return allowedDomains.some((allowed) => domain === allowed || domain.endsWith(`.${allowed}`));
}

export function validateManualEmailRecipientPolicy(input: {
  bcc?: string[];
  cc?: string[];
  externalJustification?: string | null;
  to?: string[];
}): RecipientPolicyResult {
  const recipients = [...(input.to ?? []), ...(input.cc ?? []), ...(input.bcc ?? [])]
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  const totalRecipients = recipients.length;
  const maxRecipients = configuredMaxRecipients();
  const allowedDomains = configuredAllowedDomains();
  const externalRecipients = Array.from(new Set(recipients.filter((email) => !isAllowedDomain(email, allowedDomains))));
  const issues: RecipientPolicyIssue[] = [];

  if (totalRecipients > maxRecipients) {
    issues.push({
      code: "too_many_recipients",
      limit: maxRecipients,
      message: `Manual HR emails are limited to ${maxRecipients} total recipients.`,
    });
  }

  if (externalRecipients.length > 0 && String(input.externalJustification ?? "").trim().length < 10) {
    issues.push({
      code: "external_justification_required",
      externalRecipients,
      message: "External recipients require a business justification of at least 10 characters.",
    });
  }

  return { allowedDomains, externalRecipients, issues, maxRecipients, totalRecipients };
}

export function buildManualComposerIdempotencyKey(input: {
  bcc: string[];
  cc: string[];
  clientRequestId?: string | null;
  recipientName: string;
  replyMessage: string;
  senderName: string;
  subject: string;
  to: string[];
  tone: string;
}) {
  const hash = crypto
    .createHash("sha256")
    .update(JSON.stringify({
      bcc: input.bcc.map((email) => email.trim().toLowerCase()).sort(),
      cc: input.cc.map((email) => email.trim().toLowerCase()).sort(),
      clientRequestId: String(input.clientRequestId ?? "").trim(),
      recipientName: input.recipientName.trim(),
      replyMessage: input.replyMessage.trim(),
      senderName: input.senderName.trim(),
      subject: input.subject.trim(),
      to: input.to.map((email) => email.trim().toLowerCase()).sort(),
      tone: input.tone.trim().toLowerCase(),
    }))
    .digest("hex");

  return `phoenix-hr-${hash}`;
}

export type EmailImageReachability = {
  cached: boolean;
  contentType: string;
  /** True when the URL was recognised as a documentation/test stub and never fetched. */
  skipped?: boolean;
  verified: boolean;
  warning?: string;
};

export async function assertReachableEmailImage(url: string, input?: {
  blockLocalAssets?: boolean;
  cacheTtlMs?: number;
  /**
   * Opt-in, for callers whose URL is a build-time constant that a test loader may have stubbed
   * (the Phoenix signature). A user-supplied or request-derived URL must NOT set this — there a
   * reserved host is a mistake worth reporting.
   */
  skipReservedTestHosts?: boolean;
}): Promise<EmailImageReachability> {
  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Email signature image URL is invalid.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Email signature image URL must be HTTPS so email clients can load it.");
  }

  // SSRF guard, on every caller: never reach a loopback, private or link-local host, and never
  // send credentials embedded in the URL. The relative /assets check stays opt-in.
  if (isBlockedImageHost(parsed.hostname) || parsed.username || parsed.password) {
    throw new Error("Email signature image must not use a local/internal host or a relative /assets URL.");
  }
  if (input?.blockLocalAssets && /\/assets\//i.test(parsed.pathname)) {
    throw new Error("Email signature image must not use a local/internal host or a relative /assets URL.");
  }

  // A stub URL is not a missing image. Say nothing rather than reporting a 404 nobody can act on.
  if (input?.skipReservedTestHosts && isReservedTestImageHost(parsed.hostname)) {
    return { cached: false, contentType: "", skipped: true, verified: false };
  }

  const now = Date.now();
  const cacheTtlMs = input?.cacheTtlMs ?? defaultSignatureCacheTtlMs;
  const cached = signatureImageChecks.get(url);
  if (cached && now - cached.checkedAt < cacheTtlMs) {
    return { cached: true, contentType: cached.contentType, verified: true as const };
  }

  // A public-looking NAME must not point at an internal address either (see resolvesToBlockedAddress).
  if (await resolvesToBlockedAddress(parsed.hostname)) {
    throw new Error("Email signature image must not use a local/internal host or a relative /assets URL.");
  }

  // Redirects are followed by hand, up to the 20 hops fetch itself would follow, and each hop is held to
  // the same rule (https, public host that resolves to a public address, no credentials) — a public URL
  // cannot bounce the check onto an internal one.
  const verify = async (method: "GET" | "HEAD") => {
    let target = parsed;
    for (let hop = 0; ; hop += 1) {
      const response = await fetch(target, {
        cache: "no-store",
        headers: method === "GET" ? { Range: "bytes=0-0" } : undefined,
        method,
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
      });
      const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
      if (!location || hop >= maxImageRedirects) return response;
      const next = new URL(location, target);
      if (
        next.protocol !== "https:" ||
        isBlockedImageHost(next.hostname) ||
        next.username ||
        next.password ||
        (await resolvesToBlockedAddress(next.hostname))
      ) {
        return response;
      }
      // The redirect's own body is never read: release its connection before following it.
      await response.body?.cancel().catch(() => undefined);
      target = next;
    }
  };

  let response = await verify("HEAD").catch(() => null);

  if (!response?.ok || !String(response.headers.get("content-type") ?? "").toLowerCase().startsWith("image/")) {
    response = await verify("GET").catch(() => null);
  }

  const contentType = response?.headers.get("content-type") ?? "";
  if (response?.ok && contentType.toLowerCase().startsWith("image/")) {
    signatureImageChecks.set(url, { checkedAt: now, contentType });
    return { cached: false, contentType, verified: true as const };
  }

  if (cached) {
    return {
      cached: true,
      contentType: cached.contentType,
      verified: true as const,
      warning: `Email signature image recheck failed after a previous success. Status: ${response?.status ?? "network_error"}.`,
    };
  }

  throw new Error(`Email signature image is not reachable as an image. Status: ${response?.status ?? "network_error"}.`);
}
