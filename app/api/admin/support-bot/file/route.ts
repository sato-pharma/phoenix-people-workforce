import { supportApiError, supportChatDesk, supportProblem } from "@/app/api/admin/support-bot/_lib/http";
import { resolveAccessContext } from "@/lib/auth/server";
import { isUuid } from "@/lib/http/uuid";
import { supportPictureServedAs } from "@/lib/support-bot/picture";
import { findSupportMessageFile } from "@/lib/support-bot/store";
import { downloadSupportBotFile } from "@/lib/support-bot/telegram-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Telegram stores a voice note as Ogg/Opus. A picture is a JPEG when it was sent as a photo and whatever it
// really is (usually a PNG screenshot) when it was sent as a file — so its type is read from the file's own
// first bytes (`supportPictureServedAs`), never from anything the sender supplied.
const VOICE = { disposition: "inline", extension: "ogg", type: "audio/ogg" } as const;

/**
 * The voice note or photo a person sent on one ticket, fetched from Telegram with the support bot's key
 * and passed through. The Super Admin, and the stand-in while the away switch is on. `?ticket=` and
 * `?message=` are both required and must belong together, so a message id alone never opens a file. Nothing is stored on Phoenix.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const desk = await supportChatDesk(access);
    if (desk.forbidden) return desk.forbidden;
    const url = new URL(request.url);
    const ticket = url.searchParams.get("ticket") ?? "";
    const message = url.searchParams.get("message") ?? "";
    if (!isUuid(ticket) || !isUuid(message)) return supportProblem("That file could not be found.", 404);
    const found = await findSupportMessageFile(ticket, message);
    if (!found) return supportProblem("That file could not be found.", 404);
    const file = await downloadSupportBotFile(found.fileId);
    if (!file.ok) {
      return supportProblem(file.reason === "too_large" ? "This file is too large to open here." : "Telegram could not hand this file over just now. Try again in a moment.", 502);
    }
    const { disposition, extension, type } = found.kind === "voice" ? VOICE : supportPictureServedAs(file.bytes);
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Disposition": `${disposition}; filename="phoenix-support-${found.kind}.${extension}"`,
        "Content-Length": String(file.bytes.length),
        "Content-Type": type,
        "X-Content-Type-Options": "nosniff",
      },
      status: 200,
    });
  } catch (error) {
    return supportApiError(error, "Failed to open the file.");
  }
}
