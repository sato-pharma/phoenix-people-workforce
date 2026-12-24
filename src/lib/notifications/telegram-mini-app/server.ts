/**
 * Telegram Mini App — the real reads behind `MiniAppDeps` (service.ts holds the rules). The person, the
 * account and the decision are the one-tap's own (telegram-one-tap/server.ts), so a decision here and a
 * button press in the chat can never drift apart. The lists are the approvals hub's, as that person.
 */
import type { AccessContext } from "@/lib/auth/permissions";
import { formatPhoenixLongDate } from "@/lib/i18n/format";
import { phoenixTelegramUrl, telegramBotToken } from "@/lib/notifications/telegram";
import type { MiniAppDeps, MiniAppItem } from "@/lib/notifications/telegram-mini-app/service";
import { liveOneTapDeps } from "@/lib/notifications/telegram-one-tap/server";

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

async function loadLeave(access: AccessContext): Promise<MiniAppItem[]> {
  const { getVacationApprovalsForResponder, vacationApprovalHref } = await import("@/lib/approvals-hub/service");
  const { loadAegisDaysNote } = await import("@/lib/vacation/aegis-days");
  const { vacationTypeLabel } = await import("@/lib/vacation/calculations");
  const { awaiting } = await getVacationApprovalsForResponder(access);
  return Promise.all(awaiting
    // Only a request this person can Approve now. Acknowledge-only and override-only rows stay on the page.
    .filter((row) => row.actionAvailability?.approve?.enabled === true)
    .map(async (row) => {
      const days = Number(row.durationDays);
      const sameDay = row.startDate === row.endDate;
      return {
        aegisDays: await loadAegisDaysNote(row),
        balance:
          Number.isFinite(row.balanceBeforeDays) && Number.isFinite(row.balanceAfterDays)
            ? { after: row.balanceAfterDays, before: row.balanceBeforeDays }
            : null,
        code: row.requestCode,
        earlierWaiting: null,
        employeeName: row.employeeName,
        id: row.id,
        kind: "leave" as const,
        note: text(row.employeeNote) ?? text(row.notes),
        openUrl: phoenixTelegramUrl(vacationApprovalHref(access, row.id)),
        submittedAt: row.createdAt,
        title: `${vacationTypeLabel(row.vacationType)} · ${plural(Number.isFinite(days) ? days : 0, "day")}`,
        when: sameDay
          ? formatPhoenixLongDate(row.startDate)
          : `${formatPhoenixLongDate(row.startDate)} to ${formatPhoenixLongDate(row.endDate)}`,
      };
    }));
}

async function loadExcuses(access: AccessContext): Promise<MiniAppItem[]> {
  const { excuseApprovalHref, getExcuseApprovalsForResponder } = await import("@/lib/approvals-hub/service");
  const { awaiting } = await getExcuseApprovalsForResponder(access);
  return awaiting.map((row) => ({
    aegisDays: null,
    balance: null,
    code: row.requestCode,
    earlierWaiting: null,
    employeeName: row.employeeName,
    id: row.id,
    kind: "excuse" as const,
    note: null,
    openUrl: phoenixTelegramUrl(excuseApprovalHref(access, row.id)),
    submittedAt: row.createdAt,
    title: `${row.excuseType === "morning" ? "Morning" : "Afternoon"} excuse · ${plural(Number(row.durationHours) || 0, "hour")}`,
    when: formatPhoenixLongDate(row.excuseDate),
  }));
}

export function liveMiniAppDeps(): MiniAppDeps {
  const oneTap = liveOneTapDeps();
  return {
    accessFor: oneTap.accessFor,
    botToken: telegramBotToken,
    chatHrIds: oneTap.chatHrIds,
    decide: oneTap.decide,
    earlierWaiting: oneTap.earlierWaiting,
    loadExcuses,
    loadLeave,
    nowMs: () => Date.now(),
  };
}
