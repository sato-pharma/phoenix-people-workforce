import { logError } from "@/lib/observability/log";
import { addressPagePath } from "@/lib/satoslim-orders/whatsapp/address-form";
import type { SatoslimAddressFields } from "@/lib/satoslim-orders/whatsapp/address-form-answer";
import { openSatoslimAddressPage, takeSatoslimAddress, type SatoslimAddressPageState } from "@/lib/satoslim-orders/whatsapp/address-form-chat";
import { satoslimAddressPage, type SatoslimAddressPageView } from "@/lib/satoslim-orders/whatsapp/address-page";
import { ApiRateLimitError, assertApiRateLimit, rateLimitIdentity } from "@/lib/security/api-rate-limit";
import { recruitmentInboxLine } from "@/lib/whatsapp-inbox/lines";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HOUR = 60 * 60 * 1000;
/** Four short answers. Anything bigger is not this page's. */
const BODY_MAX = 16 * 1024;

type Context = { params: Promise<{ token: string }> };

function page(view: SatoslimAddressPageView, status: number): Response {
  return new Response(satoslimAddressPage(view), {
    headers: { "Cache-Control": "no-store", "Content-Type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex, nofollow" },
    status,
  });
}

function shown(state: SatoslimAddressPageState): Response {
  if (state === "done") return page({ chat: recruitmentInboxLine().displayNumber.replace(/\D/g, ""), view: "done" }, 200);
  return state === "closed" ? page({ view: "closed" }, 410) : page({ view: "form" }, 200);
}

/** Many buyers share one mobile-network address, so the address's limit is wide and the page's own is the narrow one. */
async function limit(request: Request, token: string): Promise<void> {
  await assertApiRateLimit({ identifier: rateLimitIdentity({ request, token }), limit: 40, scope: "satoslim_address_page", windowMs: HOUR });
  await assertApiRateLimit({ identifier: rateLimitIdentity({ request }), limit: 200, scope: "satoslim_address_page_ip", windowMs: HOUR });
}

/** 🔴 The log says what failed, never the token and never what was typed. */
function failed(error: unknown, view: SatoslimAddressPageView): Response {
  if (error instanceof ApiRateLimitError) return page(view, 429);
  logError("The Satoslim address page could not be served", { error, labels: { event: "satoslim_address_page_failed" } });
  return page(view, 503);
}

/**
 * The page a Satoslim buyer opens from the button in the WhatsApp chat to write the right address (owner, 1 Jan 2027). No
 * session: the random token in the address, made for one chat, is the credential. Opening it changes nothing.
 */
export async function GET(request: Request, { params }: Context): Promise<Response> {
  const { token } = await params;
  try {
    await limit(request, token);
    return shown(await openSatoslimAddressPage(token));
  } catch (error) {
    return failed(error, { view: "later" });
  }
}

/**
 * The answer, from a plain form: taken once, for that chat only, and the browser is then sent back to the same address, so
 * a refresh never sends it twice. Another site's form is refused by proxy.ts before it arrives.
 */
export async function POST(request: Request, { params }: Context): Promise<Response> {
  const { token } = await params;
  let typed: SatoslimAddressFields | undefined;
  try {
    if (Number(request.headers.get("content-length") ?? 0) > BODY_MAX) return page({ view: "form" }, 413);
    await limit(request, token);
    const sent = new URLSearchParams((await request.text()).slice(0, BODY_MAX));
    typed = { area: sent.get("area") ?? "", governorate: sent.get("governorate") ?? "", landmark: sent.get("landmark") ?? "", street: sent.get("street") ?? "" };
    const state = await takeSatoslimAddress(token, typed);
    if (state === "form") return page({ typed, view: "form" }, 422);
    return state === "done" ? new Response(null, { headers: { "Cache-Control": "no-store", Location: addressPagePath(token) }, status: 303 }) : shown(state);
  } catch (error) {
    return failed(error, typed ? { typed, unsaved: true, view: "form" } : { view: "later" });
  }
}
