import { redirect } from "next/navigation";

import { assertSystemAdministratorWorkspaceAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { ALL_BACKUP_TABLES } from "@/lib/admin/data-backup";
import { MODULE_META } from "@/lib/admin/data-backup-modules";
import { DataBackupResetSection } from "@/components/admin/data-backup-reset-section";
import { AsyncBackupDownload } from "@/components/admin/async-backup-download";

import {
  pageHeaderDescriptionClassName,
  pageHeaderKickerClassName,
  pageHeaderRailClassName,
  pageHeaderRuleClassName,
  pageHeaderTitleClassName,
} from "@/components/admin/admin-design-tokens";
import { BreakableCode } from "@/components/ui/breakable-code";

export const dynamic = "force-dynamic";

type Scope = "all" | "sales" | "weekly" | "marketing";

function tableSummary(scope: Scope) {
  const rows = scope === "all" ? ALL_BACKUP_TABLES : ALL_BACKUP_TABLES.filter((t) => t.module === scope);
  const byModule: Record<string, string[]> = {};
  for (const t of rows) {
    (byModule[t.module] ??= []).push(t.name);
  }
  return { rows, byModule };
}

export default async function AdminDataBackupPage() {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) redirect("/login");

  try {
    assertSystemAdministratorWorkspaceAccess(access, "data backup");
  } catch {
    redirect("/admin");
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-8 p-6 sm:p-8">
      {/* Header */}
      <div className="relative pb-4">
        <span aria-hidden="true" className={`absolute inset-x-0 bottom-0 ${pageHeaderRuleClassName}`} />
        <div className="relative min-w-0 space-y-1.5 pl-3.5">
          <span aria-hidden="true" className={pageHeaderRailClassName} />
          <p className={pageHeaderKickerClassName}>System Administration</p>
          <h1 className={pageHeaderTitleClassName}>Data Backup</h1>
          <p className={pageHeaderDescriptionClassName}>
            Download a complete copy of each module&apos;s uploaded data and settings. Take the Excel file first: each table is its own colour-coded sheet. The JSON file is for other programs.
          </p>
        </div>
      </div>

      {/* Quick download — full backup */}
      <div className="border border-slate-900 bg-slate-950 p-5">
        <div className="mb-4 space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">Recommended</p>
          <h2 className="text-base font-bold text-white">Complete Backup — All Modules</h2>
          <p className="text-sm text-slate-400">
            {ALL_BACKUP_TABLES.length} tables across Source of Sales, Weekly Sales, and Marketing Requests in one file.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {/* The full all-modules export runs as a durable background job (built into
              Storage) so it never risks the Cloud Run request timeout / OOM on large data. */}
          <AsyncBackupDownload format="xlsx" label="XLSX — All Modules" variant="primary" />
          <AsyncBackupDownload format="json" label="JSON — all modules" variant="secondary" />
        </div>
        <p className="mt-2 text-xs text-slate-400">
          The complete backup is generated in the background — keep this page open; a download
          link appears when it&apos;s ready.
        </p>
      </div>

      {/* Per-module download cards */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Download by Module</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {(["sales", "weekly", "marketing"] as const).map((mod) => {
            const meta = MODULE_META[mod];
            const { rows, byModule } = tableSummary(mod);
            const tables = byModule[mod] ?? [];
            return (
              <div key={mod} className="border border-slate-200 bg-white p-4">
                <div
                  className="mb-3 h-1 w-8"
                  style={{ backgroundColor: `#${meta.headerFill}` }}
                />
                <p className="mb-1 text-sm font-bold text-slate-900">{meta.label}</p>
                <p className="mb-3 text-xs text-slate-500">{rows.length} tables</p>
                <div className="mb-4 space-y-0.5">
                  {tables.map((name) => (
                    <p key={name} className="text-xs text-slate-500">
                      {name}
                    </p>
                  ))}
                </div>
                <div className="flex flex-col gap-1.5">
                  <a
                    className="block border border-slate-900 bg-slate-900 px-3 py-1.5 text-center text-xs font-semibold text-white hover:bg-slate-800"
                    href={`/api/admin/data-backup?scope=${mod}&format=xlsx`}
                  >
                    XLSX
                  </a>
                  <a
                    className="block border border-slate-300 px-3 py-1.5 text-center text-xs font-semibold text-slate-600 hover:border-slate-500 hover:text-slate-900"
                    href={`/api/admin/data-backup?scope=${mod}&format=json`}
                  >
                    JSON
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* What's backed up — full table list */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Tables Included in Full Backup</h2>
        <div className="border border-slate-200 bg-white">
          <table className="w-full table-fixed border-collapse text-xs">
            <colgroup>
              <col className="w-[20%]" />
              <col className="w-[38%]" />
              <col className="w-[42%]" />
            </colgroup>
            <thead>
              <tr className="border-b border-slate-200 bg-slate-900 text-left text-white">
                <th className="px-3 py-2 font-semibold">Module</th>
                <th className="px-3 py-2 font-semibold">Table Name</th>
                <th className="px-3 py-2 font-semibold">Database Table</th>
              </tr>
            </thead>
            <tbody>
              {ALL_BACKUP_TABLES.map((t, i) => {
                const meta = MODULE_META[t.module];
                return (
                  <tr key={t.table} className={i % 2 === 0 ? "bg-white" : "bg-slate-50"}>
                    <td className="min-w-0 break-words px-3 py-1.5">
                      <span
                        className="inline-block h-2 w-2"
                        style={{ backgroundColor: `#${meta.tabColor}` }}
                      />
                      <span className="ml-1.5 text-slate-500">{meta.label}</span>
                    </td>
                    <td className="min-w-0 break-words px-3 py-1.5 font-medium text-slate-800">{t.name}</td>
                    <td className="min-w-0 [overflow-wrap:anywhere] px-3 py-1.5 font-mono text-slate-500"><BreakableCode value={t.table} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Footer note */}
      <p className="text-xs text-slate-400">
        Only a few backups can be downloaded each hour. The large ones (Source of Sales rows, Weekly Sales rows) can take 30 to 60 seconds. The Excel file has one sheet per table and a colour-coded contents sheet. The JSON file is one document.
      </p>

      {/* Reset section */}
      <div className="space-y-3 border-t border-slate-200 pt-6">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-red-600">Reset Module Data</h2>
          <p className="text-sm text-slate-600">
            Permanently delete uploaded/transactional data for a module after you have downloaded the backup.
            Configuration, master data, and mapping tables are preserved.
          </p>
        </div>
        <DataBackupResetSection />
      </div>
    </div>
  );
}
