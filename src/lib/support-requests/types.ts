// Employee HR support requests — shared types and status set.
//
// Split out from service.ts on purpose: this file has NO server-only imports (no
// Supabase admin client, no notifications/email-templates -> employee-directory chain),
// so client components (SupportRequestsWorkspace) can import SUPPORT_REQUEST_STATUSES as
// a real value without pulling service.ts's server-only dependency chain into the browser
// bundle. service.ts re-exports everything here for its own (server-side) consumers.

export const SUPPORT_REQUEST_STATUSES = ["Pending", "In Progress", "Resolved", "Closed"] as const;
export type SupportRequestStatus = (typeof SUPPORT_REQUEST_STATUSES)[number];

/**
 * Where HR reviews support requests (app/(admin)/admin/support-requests/page.tsx) — the address
 * behind the button on every "New HR support request" notice.
 *
 * It was "/admin/notifications" until 23 Dec 2026, an address with no page (only
 * /admin/notifications/email, /email-tracking and /telegram exist), so the button opened Not Found.
 * Notices stored before then still carry the old address; `notificationHrefForViewerRole`
 * (src/lib/notifications/hrefs.ts) sends them here when they are read. It lives in this file, which
 * imports nothing, so that reader can take it without pulling in the service.
 */
export const SUPPORT_ADMIN_REVIEW_URL = "/admin/support-requests";

/**
 * One file on a request, as a page sees it. `fileId` opens the stored file through
 * /api/support/requests/<id>/attachments/<fileId>; it is null for an entry that holds a name only
 * (the form sent names and no files until 7 Dec 2026), which a page shows as never uploaded.
 */
export type SupportRequestAttachment = {
  fileId: string | null;
  name: string;
  size: number;
  type: string;
};

/** What the form sends for each file it already uploaded to its slot. */
export type SupportRequestAttachmentUpload = {
  name: string;
  path: string;
};

export type SupportRequestRow = {
  attachments: SupportRequestAttachment[];
  category: string;
  createdAt: string;
  description: string;
  employeeName: string;
  hrId: string;
  id: string;
  status: "Pending" | "In Progress" | "Resolved" | "Closed";
  subcategory: string | null;
  subject: string;
};

export type CreateSupportRequestInput = {
  attachments?: SupportRequestAttachmentUpload[];
  category: string;
  description: string;
  employeeName: string;
  hrId: string;
  subcategory?: string | null;
  subject: string;
};

export type SupportRequestListFilter = {
  limit?: number;
  status?: SupportRequestStatus | "all";
};

export type SupportNotificationStatus = {
  errored: boolean;
  fellBackToSuperAdmin: boolean;
  recipientCount: number;
};

export type CreateSupportRequestResult = {
  notification: SupportNotificationStatus;
  row: SupportRequestRow;
};
