import { FileText, Paperclip } from "lucide-react";

import { formatSupportAttachmentSize, supportAttachmentHref } from "@/lib/support-requests/attachment-rules";
import type { SupportRequestAttachment } from "@/lib/support-requests/types";

/**
 * A support request's files, each one a link that opens it (7 Dec 2026). Drawn on HR's queue — the
 * admin page and the HR portal's Support Requests — and on the requester's own Request Support list.
 * The link goes to the route that checks the viewer is the requester or HR before it signs anything,
 * so showing it here grants nothing. An entry with no file id holds a name only (sent before the
 * upload existed) and says so, rather than offering a link that cannot open.
 */
export function SupportRequestAttachmentList({
  attachments,
  requestId,
}: {
  attachments: SupportRequestAttachment[];
  requestId: string;
}) {
  if (attachments.length === 0) return null;
  return (
    <div className="min-w-0">
      <p className="text-phx-sm font-bold uppercase tracking-wider text-slate-400">
        {attachments.length} attachment{attachments.length === 1 ? "" : "s"}
      </p>
      <ul className="mt-1 grid gap-1">
        {attachments.map((file, index) => {
          const size = formatSupportAttachmentSize(file.size);
          return (
            <li className="flex min-w-0 items-start gap-1.5 text-phx-sm" key={file.fileId ?? `${file.name}-${index}`}>
              {file.fileId ? (
                <>
                  <Paperclip aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  {/* A phone camera's file name is one unbroken token: it wraps anywhere, never cut. */}
                  <a
                    className="min-w-0 font-semibold text-sky-700 underline-offset-2 [overflow-wrap:anywhere] hover:underline"
                    href={supportAttachmentHref(requestId, file.fileId)}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    {file.name}
                    {size ? <span className="ml-1 font-normal tabular-nums text-slate-400">{size}</span> : null}
                  </a>
                </>
              ) : (
                <>
                  <FileText aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300" />
                  <span className="min-w-0 text-slate-500 [overflow-wrap:anywhere]">
                    {file.name}
                    <span className="ml-1 text-slate-400">(name only, the file was not uploaded)</span>
                  </span>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
