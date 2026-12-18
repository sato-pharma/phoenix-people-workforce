---
name: open-badges-signing-key-was-made-on-his-word
description: "The Open Badges signing key was made by Claude on his word 15 Dec 2026, overriding his earlier \"I make it myself\"; it lives only in ~/.phoenix-secrets; the rule line in open-badges.md still says otherwise."
metadata:
  node_type: memory
  type: project
  originSessionId: 17830566-033e-4497-bb47-ee05dcf95c41
  modified: 2026-12-14T23:03:37.330Z
---

On 15 Dec 2026 ~01:05 Cairo the owner said "make the badge signing key", overriding his ~00:35 MCQ answer "I make it myself".
The Ed25519 PKCS#8 key was made into `C:\Users\satoh\.phoenix-secrets\open-badges-signing-key.pem` plus
`open-badges-signing-key.oneline.txt` (the `\n`-escaped form for Railway). Key id `Gqg6K5HhU8N33i2A`.
He sets `OPEN_BADGES_SIGNING_KEY` on Railway himself (production web service, from the primary checkout, `railway variable set ... --stdin`).

**Why:** the key never goes in Git or chat; the folder is the ONLY copy — lose it and every issued badge stops checking on `/badges/<id>`.

**How to apply:** never make a second key (that breaks every badge already issued). `.claude/rules/open-badges.md` line 20 still says
"never generate, paste or store it" — EDIT that line in the next PR that touches badges to say the key was made on his word on
15 Dec into ~/.phoenix-secrets. Related: [[spare-runs-the-document-services-in-docker]].
