import { resolveAccessContext } from "@/lib/auth/server";
import { renderChristmasCard } from "@/lib/christmas-card/render";
import { loadChristmasCard } from "@/lib/christmas-card/service";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { assertExportRateLimit } from "@/lib/http/assert-export-rate-limit";
import { ChromiumBusyError, ChromiumUnavailableError } from "@/lib/pdf/chromium";
import { isApiRateLimitError } from "@/lib/security/api-rate-limit";
import { seasonNow } from "@/lib/theme/season";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The signed-in person's OWN Christmas card, as a picture or a page to print (owner, 26 Dec 2026). A GET: it writes nothing.
 *
 * It is always the card of `access.hrId`. Nothing in the address names a person, so nobody can take a colleague's photo out
 * with it, and that is why it asks for no permission beyond being an employee. It ends with the season, like the rest.
 *
 * URL: ?format=jpg|pdf
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    if (access.source === "guest" || !access.hrId) {
      return Response.json({ error: "The Christmas card is for employees with an HR record." }, { status: 403 });
    }
    if (!seasonNow(null)) return Response.json({ error: "The Christmas card is no longer being made." }, { status: 410 });

    const format = new URL(request.url).searchParams.get("format") === "pdf" ? "pdf" : "jpg";
    await assertExportRateLimit({ actor: access.loginId ?? access.hrId, request, scope: `export:christmas-card:${format}` });

    const made = await loadChristmasCard(access.hrId);
    if (!made) return Response.json({ error: "The Christmas card is for employees with an HR record." }, { status: 403 });
    const file = await renderChristmasCard(made.card, format);
    return new Response(new Uint8Array(file), {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="christmas-card-2027.${format}"`,
        "Content-Type": format === "pdf" ? "application/pdf" : "image/jpeg",
        "X-Card-Photo": made.photo,
      },
    });
  } catch (error) {
    if (isApiRateLimitError(error)) return Response.json({ error: error.message }, { status: 429 });
    if (error instanceof ChromiumBusyError) {
      return Response.json({ error: "Many people are making their card right now. Try again in a minute." }, { status: 503 });
    }
    if (error instanceof ChromiumUnavailableError) {
      return Response.json({ error: "Your card could not be drawn right now. Try again in a minute." }, { status: 503 });
    }
    return Response.json({ error: clientSafeErrorMessage(error, "Your card could not be made.") }, { status: 500 });
  }
}
