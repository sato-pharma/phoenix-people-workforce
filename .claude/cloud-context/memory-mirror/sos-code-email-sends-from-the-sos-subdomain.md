---
name: sos-code-email-sends-from-the-sos-subdomain
description: "SOS code emails go out from hr@sos.satopharma.com through its own Resend domain (Ireland, open+click tracking via links.sos); LIVE since 12 Dec 2026 — never add bare satopharma.com to another Resend account."
metadata:
  node_type: memory
  type: project
  originSessionId: e93993c6-4345-48d9-a80a-1d01ea6f9880
  modified: 2026-12-12T03:09:19.955Z
---

Since 12 Dec 2026 (~05:30 Cairo, owner confirmed "the code email arrived") The Source of Sales (F:\SOS) sends its sign-in codes from `The Source of Sales <hr@sos.satopharma.com>`.

- Resend domain `sos.satopharma.com`, region Ireland, return path `send.sos` (CNAME to Resend), tracking subdomain `links.sos` (CNAME `links2.resend-dns.com`), open and click tracking ON (owner's word). The code email has no links, so clicks always read 0.
- Key: a sending-only key named `SOS codes`, in `F:\SOS\.env.local` as `SOS_RESEND_KEY`, typed in by the owner through `scripts/set-keys.ps1`. Readiness: `node F:\SOS\scripts\check-sending.mjs` (read-only, prints no secret).
- The address lives only in `src/lib/brand.ts` (`MAIL_FROM_ADDRESS`); the leak scan lets exactly that address through there.

**Why the subdomain:** bare `satopharma.com` is already in one Resend account; its DKIM record `resend._domainkey.satopharma.com` has one fixed name, so adding the bare domain to a second account would replace it and break that account's mail under DMARC p=reject. Phoenix's extra accounts use `send2`/`send3`/`send4`; `sos` is SOS's.

**How to apply:** never add bare satopharma.com to another Resend account; never reuse `sos.` for Phoenix. WhatsApp codes for SOS (the recruiter handset, owner's pick) are still not set up and need the hosted site — `F:\SOS\docs\turn-on-codes.md`. Related: [[sos-the-source-of-sales-product-vision]], [[a-new-resend-accounts-domain-starts-with-tracking-off]], [[satopharma-dmarc-relaxed-to-none-2026-11-06]].
