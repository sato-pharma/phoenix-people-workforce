---
name: spare-runs-the-document-services-in-docker
description: "Since 15 Dec 2026 the spare laptop runs Docker with Gotenberg, DocuSeal and an Arabic OCRmyPDF image — ports, RAM caps, the phoenix-ocr command, what is still missing"
metadata:
  node_type: memory
  type: project
  originSessionId: 17830566-033e-4497-bb47-ee05dcf95c41
  modified: 2026-12-14T22:45:46.682Z
---

On 15 Dec 2026 the owner chose "home or office spare" for DocuSeal, Gotenberg and OCRmyPDF, then "Install all three". On the spare (`ssh phoenix-spare`, Ubuntu Server):

- Docker 29.1.3 from Ubuntu's own packages; compose project `~/phoenix-docs/compose.yaml` (name `phoenix-docs`), `restart: unless-stopped`.
- **Gotenberg** `gotenberg/gotenberg:8` on `127.0.0.1:3100`, capped at 1 GB. It prints Arabic correctly (proven 15 Dec). One quirk: a Chromium SCREENSHOT of a `dir="rtl"` page crops the right edge, but the PDF route is fine.
- **DocuSeal** `docuseal/docuseal:latest` on `127.0.0.1:3200`, capped at 768 MB, data in `~/phoenix-docs/docuseal-data`. Its first-run screen (the admin account) is still unclaimed. That account is the owner's to create, never Claude's.
- **OCRmyPDF** image `phoenix/ocrmypdf-ara:local` (ara + eng Tesseract), run on demand only: `phoenix-ocr <in.pdf|image> <out.pdf>` (1 GB cap, `--skip-text --image-dpi 300`). It read "شركة ساتو فارما / إقرار استلام العهدة" back exactly.
- Every port is bound to 127.0.0.1. Production (Railway) cannot reach them until a Cloudflare Tunnel exists on the owner's own Cloudflare account. Phoenix holds no code calling them yet.
- The images take about 4.9 GB; the spare's system disk had about 11 GB free afterwards. Docker cannot use `/mnt/chaos` (NTFS).

**Why:** the spare has 8 GB and also runs the production-following dev server ([[spare-laptop-runs-dev-server-and-tests]]), so the caps matter.
**How to apply:** check `sudo docker stats --no-stream` before blaming the dev server for slowness; never raise a cap without reading `free -m` first.
