import { NextResponse } from "next/server";
import { z } from "zod";

import { assertSignedIn } from "@/lib/auth/require-signed-in";
import { jsonError, resolveAccessContext } from "@/lib/automated-payroll/http";
import { assertAutomatedPayrollHrActor } from "@/lib/automated-payroll/permissions";
import { parseJsonBody } from "@/lib/http/request-body";
import { setIncentiveSalaryMonth } from "@/lib/incentives/salary-month-store";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const IncentiveSalaryMonthBodySchema = z.object({
  month: z.string().nullable(),
  semester: z.string(),
});

/** POST { semester, month | null }: the salary month a semester's incentive is worked out on, for everyone. */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    assertSignedIn(access);
    assertAutomatedPayrollHrActor(access);
    const parsed = await parseJsonBody(request, IncentiveSalaryMonthBodySchema);
    if (!parsed.ok) return jsonError(new Error(`Validation: ${parsed.message}`));
    const months = await setIncentiveSalaryMonth(access, parsed.data);
    return NextResponse.json({ month: months[parsed.data.semester] ?? null, success: true });
  } catch (error) {
    return jsonError(error, "Failed to save the salary month.");
  }
}
