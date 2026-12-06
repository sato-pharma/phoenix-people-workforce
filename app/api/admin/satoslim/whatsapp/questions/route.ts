import { NextResponse } from "next/server";

import { readJsonBody, satoslimActor, satoslimApiError, satoslimProblem, satoslimWhatsAppForbidden } from "@/app/api/admin/satoslim/whatsapp/_lib/http";
import { writeAuditLog } from "@/lib/admin/audit";
import { resolveAccessContext } from "@/lib/auth/server";
import type { SatoslimQuestionOption } from "@/lib/satoslim-orders/whatsapp/rules";
import { loadSatoslimQuestions, reorderSatoslimQuestions, resetSatoslimQuestion, saveSatoslimQuestion } from "@/lib/satoslim-orders/whatsapp/store";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The questions the Satoslim bot asks after a buyer confirms. Super Admin only.
 *   GET                                   the questions in force (defaults merged with his saved changes)
 *   POST { key?, prompt, promptEn?, kind, options, isActive, position? }   reword / add / deactivate one question
 *   POST { action: "reorder", keys }      a new order
 *   DELETE ?key=                          reset: a default question returns to its code wording, an added one is removed
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const forbidden = satoslimWhatsAppForbidden(access);
    if (forbidden) return forbidden;
    return NextResponse.json({ questions: await loadSatoslimQuestions() });
  } catch (error) {
    return satoslimApiError(error, "The questions could not be read.");
  }
}

function optionsFrom(value: unknown): SatoslimQuestionOption[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw, index) => {
    const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
    const title = typeof record?.title === "string" ? record.title : "";
    const id = typeof record?.id === "string" && record.id.trim() ? record.id.trim() : `option_${index + 1}`;
    const titleEn = typeof record?.titleEn === "string" ? record.titleEn.trim() : "";
    return [titleEn ? { id, title, titleEn } : { id, title }];
  });
}

export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    const forbidden = satoslimWhatsAppForbidden(access);
    if (forbidden) return forbidden;

    const body = await readJsonBody(request);
    if (body.action === "reorder") {
      const keys = Array.isArray(body.keys) ? body.keys.filter((key): key is string => typeof key === "string") : [];
      if (keys.length === 0) return satoslimProblem("Send the questions in their new order.", 400);
      const questions = await reorderSatoslimQuestions(keys);
      await writeAuditLog({ actorLoginId: satoslimActor(access), entityType: "satoslim_whatsapp_bot", newValues: { order: keys }, summary: "Reordered the Satoslim WhatsApp questions." });
      return NextResponse.json({ questions });
    }

    const key = typeof body.key === "string" && body.key.trim() ? body.key.trim() : `q_${Date.now().toString(36)}`;
    const kind = body.kind === "list" ? "list" : body.kind === "free_text" ? "free_text" : null;
    if (!kind) return satoslimProblem("Choose a list of answers or a typed answer.", 400);
    const questions = await saveSatoslimQuestion({
      isActive: body.isActive !== false,
      key,
      kind,
      options: optionsFrom(body.options),
      position: typeof body.position === "number" && Number.isFinite(body.position) ? Math.trunc(body.position) : null,
      prompt: typeof body.prompt === "string" ? body.prompt : "",
      promptEn: typeof body.promptEn === "string" ? body.promptEn : "",
    });
    await writeAuditLog({ actorLoginId: satoslimActor(access), entityId: key, entityType: "satoslim_whatsapp_bot", newValues: { isActive: body.isActive !== false, kind }, summary: `Saved the Satoslim WhatsApp question ${key}.` });
    return NextResponse.json({ questions });
  } catch (error) {
    return satoslimApiError(error, "The question could not be saved.");
  }
}

export async function DELETE(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    const forbidden = satoslimWhatsAppForbidden(access);
    if (forbidden) return forbidden;
    const key = new URL(request.url).searchParams.get("key")?.trim();
    if (!key) return satoslimProblem("Name the question to reset.", 400);
    const questions = await resetSatoslimQuestion(key);
    await writeAuditLog({ actorLoginId: satoslimActor(access), entityId: key, entityType: "satoslim_whatsapp_bot", summary: `Reset the Satoslim WhatsApp question ${key}.` });
    return NextResponse.json({ questions });
  } catch (error) {
    return satoslimApiError(error, "The question could not be reset.");
  }
}
