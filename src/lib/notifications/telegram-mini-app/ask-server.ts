/**
 * Telegram Mini App — the real reads and writes behind `AskDeps` (ask.ts holds the rules). Every one is
 * the leave or excuse module's OWN function, called as the person Telegram's signature named: the same
 * page data the website's leave form opens with, the same submit, the same excuse workspace.
 */
import { assertPermission, canAccess, type AccessContext } from "@/lib/auth/permissions";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { utcDate } from "@/lib/format/cairo-datetime";
import { phoenixTelegramUrl } from "@/lib/notifications/telegram";
import type { AskDeps, AskExcuseDetails, AskFile, AskLatestRequest, AskLatestTone, AskLeaveDetails } from "@/lib/notifications/telegram-mini-app/ask";
import { rememberRequestActor } from "@/lib/supabase/request-actor";
import { isOwnPendingVacationAttachmentPath } from "@/lib/vacation/attachment-transport";
import type { VacationRequestStatus } from "@/lib/vacation/types";

const LATEST_SHOWN = 5;

const LEAVE_TONE: Record<VacationRequestStatus, AskLatestTone> = {
  approved: "approved",
  cancelled: "closed",
  needs_assignment: "waiting",
  pending_hr: "waiting",
  pending_manager: "waiting",
  rejected: "refused",
  returned: "returned",
};

const EXCUSE_STATUS: Record<string, { label: string; tone: AskLatestTone }> = {
  approved: { label: "Approved", tone: "approved" },
  pending_manager: { label: "Pending Manager", tone: "waiting" },
  rejected: { label: "Rejected", tone: "refused" },
  returned_to_employee: { label: "Returned to Employee", tone: "returned" },
};

function days(count: number): string {
  if (count === 0.5) return "Half a day";
  return `${Number(count.toFixed(2))} day${count === 1 ? "" : "s"}`;
}

function between(startDate: string, endDate: string): string {
  return startDate === endDate ? utcDate(startDate) : `${utcDate(startDate)} to ${utcDate(endDate)}`;
}

/** One request's reads are shared: the leave page data and the excuse workspace are each read once. */
export function liveAskDeps(): AskDeps {
  let leavePage: ReturnType<typeof readLeavePage> | null = null;
  let excuseWorkspace: ReturnType<typeof readExcuseWorkspace> | null = null;
  const leavePageOf = (access: AccessContext) => (leavePage ??= readLeavePage(access));
  const excusesOf = (access: AccessContext) => (excuseWorkspace ??= readExcuseWorkspace(access));

  return {
    assertMayAskLeave: (access) => assertPermission(access, "leave", "create"),
    clearUpload: async (path) => {
      const { removePendingVacationAttachment } = await import("@/lib/vacation/attachment-transport");
      await removePendingVacationAttachment(path);
    },
    decides: (access) => canAccess(access, "leave", "approve"),
    fileExcuse: async (access, input) => {
      const { createExcuseRequest } = await import("@/lib/excuses/service");
      const { request } = await createExcuseRequest(access, input);
      return { code: request.requestCode, excuseDate: request.excuseDate, excuseType: request.excuseType };
    },
    fileLeave: async (access, submission) => {
      const { createVacationRequest } = await import("@/lib/vacation/service");
      const { vacationTypeLabel } = await import("@/lib/vacation/calculations");
      const documents = await readUploads(submission.sickFiles);
      const [eventPhoto = null] = await readUploads(submission.eventPhoto ? [submission.eventPhoto] : []);
      const request = await createVacationRequest(access, {
        compensatoryAttachment: eventPhoto,
        compensatoryEventDate: submission.event?.date,
        compensatoryEventLocation: submission.event?.location,
        compensatoryEventName: submission.event?.name,
        compensatoryManager1: submission.event?.manager1,
        compensatoryManager2: submission.event?.manager2,
        dayPart: submission.dayPart,
        employeeNote: submission.employeeNote,
        endDate: submission.endDate,
        otherReason: submission.otherReason,
        sickAttachment: documents[0] ?? null,
        sickAttachmentsExtra: documents.slice(1),
        startDate: submission.startDate,
        vacationType: submission.vacationType,
      });
      return {
        code: request.requestCode,
        durationDays: request.durationDays,
        endDate: request.endDate,
        paidDays: request.paidDurationDays,
        startDate: request.startDate,
        typeLabel: vacationTypeLabel(request.vacationType),
        unpaidDays: request.unpaidDurationDays,
      };
    },
    isOwnUpload: ({ access, kind, path }) => isOwnPendingVacationAttachmentPath({ hrId: access.hrId, kind, storagePath: path }),
    loadExcuse: async (access) => {
      const workspace = await excusesOf(access);
      if (!workspace) return null;
      return {
        allowance: workspace.monthly.allowance,
        approver: workspace.employee.managerName,
        remaining: workspace.monthly.remaining,
      } satisfies AskExcuseDetails;
    },
    loadLatest: async (access) => {
      const { getOwnLatestLeaveRequests } = await import("@/lib/vacation/own-latest-requests");
      const [leave, workspace] = await Promise.all([getOwnLatestLeaveRequests(access.hrId ?? "", LATEST_SHOWN), excusesOf(access)]);
      const rows: AskLatestRequest[] = [
        ...leave.map((row) => ({
          code: row.requestCode,
          createdAt: row.createdAt,
          id: row.id,
          kind: "leave" as const,
          openUrl: row.status === "returned" ? phoenixTelegramUrl(`/employee-portals/vacation-report?requestId=${encodeURIComponent(row.id)}`) : null,
          status: row.statusLabel,
          title: `${row.typeLabel} · ${days(row.durationDays)}`,
          tone: LEAVE_TONE[row.status],
          when: between(row.startDate, row.endDate),
        })),
        ...(workspace?.requests ?? []).map((row) => ({
          code: row.requestCode,
          createdAt: row.createdAt,
          id: row.id,
          kind: "excuse" as const,
          openUrl:
            row.status === "returned_to_employee" ? phoenixTelegramUrl(`/employee-portals/excuses?requestId=${encodeURIComponent(row.id)}`) : null,
          status: EXCUSE_STATUS[row.status]?.label ?? "Pending Manager",
          title: row.excuseType === "morning" ? "Morning excuse" : "Afternoon excuse",
          tone: EXCUSE_STATUS[row.status]?.tone ?? ("waiting" as const),
          when: utcDate(row.excuseDate),
        })),
      ];
      return rows.sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt)).slice(0, LATEST_SHOWN);
    },
    loadLeave: async (access) => {
      const { availableBalanceAfterPending } = await import("@/lib/vacation/calculations");
      const page = await leavePageOf(access);
      // The website's page prints this failure beside its form; here it is the whole answer, never a zero.
      if (!page.balance) throw new Error("Your leave balance could not be read just now. Close this and try again in a minute.");
      const waitingDays = page.pendingPaidDaysByType.annual ?? 0;
      return {
        approvers: page.hrOnlyApproval
          ? []
          : [page.manager, page.managerOfManager, page.thirdManager].flatMap((person) => (person ? [person.displayName] : [])),
        availableDays: availableBalanceAfterPending(page.balance.balanceBeforeDays, waitingDays),
        hrOnly: page.hrOnlyApproval,
        note:
          page.balance.unpaidReason === "first_six_months"
            ? `Leave in your first 6 months is unpaid. ${days(page.balance.entitlementDays)} have built up so far.`
            : page.balance.unpaidReason === "missing_hire_date"
              ? "Your hire date is missing in Phoenix, so leave is filed unpaid. Ask HR to add it."
              : null,
        waitingDays,
        weeklyOff: {
          friday: page.weeklyOffPolicy.friday,
          saturday: page.weeklyOffPolicy.saturday,
          thursday: page.weeklyOffPolicy.thursday,
        },
      } satisfies AskLeaveDetails;
    },
    loadName: async (access) => (await leavePageOf(access)).employee.displayName,
    loadOwnExcuses: async (access) => (await excusesOf(access))?.requests ?? [],
    rememberActor: rememberRequestActor,
    today: () => currentCairoDateOnlyIso(),
  };
}

async function readLeavePage(access: AccessContext) {
  const { getVacationRequestPageData } = await import("@/lib/vacation/service");
  return getVacationRequestPageData(access);
}

/** Null when this person's job has no excuses: the module refuses them, and the button is not offered. */
async function readExcuseWorkspace(access: AccessContext) {
  const { getExcuseWorkspace } = await import("@/lib/excuses/service");
  try {
    return await getExcuseWorkspace(access);
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().startsWith("forbidden:")) return null;
    throw error;
  }
}

/** The uploaded files, in the order they were picked, refused together once they pass the website's total. */
async function readUploads(files: AskFile[]) {
  const { assertRequestAttachmentsWithinTotal, resolvePendingVacationAttachment } = await import("@/lib/vacation/attachment-transport");
  const read = [];
  for (const file of files) {
    read.push(await resolvePendingVacationAttachment(file.path, { contentType: file.type, fileName: file.name }));
    assertRequestAttachmentsWithinTotal(read);
  }
  return read;
}
