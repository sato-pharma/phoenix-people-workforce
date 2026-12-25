/**
 * The three kinds of data a backup holds, and how each is named and coloured.
 *
 * 🔴 IMPORTS NOTHING, ON PURPOSE. The reset card on the Data Backup page is a browser component and
 * took this constant from `data-backup.ts`, which streams a workbook through `node:events` and
 * `node:stream`. The live build drops what is unused, but the dev server cannot build it at all, and
 * from the moment anyone opened that page it answered every page with an error (25 Dec 2026).
 * Guarded by tests/client-bundle-server-leak.test.ts.
 */
export const MODULE_META = {
  sales: { label: "Source of Sales", tabColor: "F97316", headerFill: "F97316" },
  weekly: { label: "Weekly Sales", tabColor: "3B82F6", headerFill: "3B82F6" },
  marketing: { label: "Marketing Requests", tabColor: "10B981", headerFill: "10B981" },
} as const;
