import { NextResponse } from "next/server";

import { assertSameOriginMutation, readJsonObject, recruitmentApiError } from "@/app/api/recruitment/_lib/http";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertSignedInToChangeCalendar, interviewCalendarCaller } from "@/lib/recruitment/interview-calendar";
import {
  emailInterviewFeedback,
  getInterviewFeedbackPlan,
  recordInterviewFeedbackWhatsApp,
} from "@/lib/recruitment/interview-feedback-send";
import { assertInterviewBookingVisible } from "@/lib/recruitment/workspace/fence";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

// Interview feedback for ONE rejected candidate, sent by the person who opened it — never a batch.
//   GET   the ready message's facts, who can be reached, and what went before
//   POST  { channel: "email" | "whatsapp", title, template, withPraise, again }
//         email is sent from Phoenix; whatsapp only notes that the chat was opened
// Both are for the calendar's owners alone — HR and Talent Acquisition; the domain module enforces it.
export async function GET(request: Request, { params }: Context) {
  try {
    const access = await resolveAccessContext(request);
    const caller = await interviewCalendarCaller(access, request);
    const { id } = await params;
    await assertInterviewBookingVisible(access, id);
    const plan = await getInterviewFeedbackPlan(caller, id);
    return NextResponse.json({ plan, success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return recruitmentApiError(error, "Could not load the feedback.");
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;
    const access = await resolveAccessContext(request);
    assertSignedInToChangeCalendar(access);
    const caller = await interviewCalendarCaller(access, request);
    const { id } = await params;
    await assertInterviewBookingVisible(access, id);
    const body = await readJsonObject(request);
    const input = { again: body.again, template: body.template, title: body.title, withPraise: body.withPraise };
    if (body.channel === "email") {
      const result = await emailInterviewFeedback(caller, id, input);
      return NextResponse.json({ success: result.status === "sent", ...result });
    }
    if (body.channel === "whatsapp") {
      const log = await recordInterviewFeedbackWhatsApp(caller, id, input);
      return NextResponse.json({ log, success: true });
    }
    throw new Error("Choose WhatsApp or e-mail.");
  } catch (error) {
    return recruitmentApiError(error, "Could not send the feedback.");
  }
}
