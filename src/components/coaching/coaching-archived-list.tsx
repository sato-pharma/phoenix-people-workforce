import { UserX } from "lucide-react";

import { adminPanelClassName } from "@/components/admin/admin-design-tokens";
import { Card } from "@/components/ui/card";
import { PagedRows } from "@/components/ui/paged-rows";
import { archivedRepName, archivedRepPlace, archivedScoreText } from "@/lib/coaching/archived-display";
import { formatDateOnly } from "@/lib/date-only";
import { cn } from "@/lib/utils";
import type { CoachingArchivedEvaluationRow } from "@/lib/coaching/archived";

const PAGE_SIZE = 25;

/** Rep, territory and grade name one person, and the date and the score one visit, so six facts are three columns. */
const COLUMNS = [
  { label: "Rep", percent: 22 },
  { label: "Coaching", percent: 18 },
  { label: "Coach notes", percent: 60 },
] as const;

const day = (row: CoachingArchivedEvaluationRow) =>
  formatDateOnly(row.coaching_date, "en-GB", { day: "2-digit", month: "short", year: "numeric" }, "Date not recorded");

function Person({ row }: { row: CoachingArchivedEvaluationRow }) {
  return (
    <>
      <p className="break-words font-black text-phx-ink">{archivedRepName(row) ?? "Name not recorded"}</p>
      {row.rep_code ? <p className="break-words text-xs text-phx-ink-faint">Grade {row.rep_code}</p> : null}
      <p className="break-words text-xs text-phx-ink-2">{archivedRepPlace(row) ?? "Area not recorded"}</p>
    </>
  );
}

function Notes({ row }: { row: CoachingArchivedEvaluationRow }) {
  const notes = [
    ["Develop", row.area_of_development],
    ["Strengths", row.strength_points],
    ["Remarks", row.general_remarks],
  ].filter(([, text]) => text);
  if (notes.length === 0) return <p className="text-phx-ink-soft">No notes written</p>;
  return (
    <div className="space-y-1.5 break-words">
      {notes.map(([label, text]) => (
        <p key={label}>
          <span className="font-bold text-phx-ink">{label}:</span> {text}
        </p>
      ))}
    </div>
  );
}

/** The whole width on a phone, where the notes in a table's third column were one word to a line. */
function PhoneCard({ row }: { row: CoachingArchivedEvaluationRow }) {
  return (
    <div className="text-sm text-phx-ink-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Person row={row} />
        </div>
        <div className="shrink-0 text-right">
          <p className="font-black text-phx-ink">{archivedScoreText(row)}</p>
          <p className="text-xs">{day(row)}</p>
          {row.coaching_year ? (
            <p className="text-xs text-phx-ink-faint">
              Q{row.coaching_quarter} {row.coaching_year}
            </p>
          ) : null}
        </div>
      </div>
      <div className="mt-3 border-t border-phx-line pt-3">
        <Notes row={row} />
      </div>
    </div>
  );
}

function TableCells({ row }: { row: CoachingArchivedEvaluationRow }) {
  return (
    <>
      <td className="break-words px-5 py-3 text-sm">
        <Person row={row} />
      </td>
      <td className="break-words px-5 py-3 text-sm text-phx-ink-2">
        {day(row)}
        {row.coaching_year ? (
          <span className="block text-xs text-phx-ink-faint">
            Q{row.coaching_quarter} {row.coaching_year}
          </span>
        ) : null}
        <span className="mt-1 block font-black text-phx-ink">{archivedScoreText(row)}</span>
      </td>
      <td className="break-words px-5 py-3 text-sm text-phx-ink-2">
        <Notes row={row} />
      </td>
    </>
  );
}

export function CoachingArchivedList({ rows }: { rows: CoachingArchivedEvaluationRow[] }) {
  if (rows.length === 0) {
    return (
      <Card className={cn(adminPanelClassName, "flex flex-col items-center gap-3 p-10 text-center")}>
        <UserX className="h-8 w-8 text-phx-ink-faint" />
        <p className="text-sm font-bold text-phx-ink">No archived evaluations yet</p>
        <p className="max-w-md text-sm text-phx-ink-soft">
          When you import a coaching workbook, evaluations for reps who have resigned (no matching active
          employee) are preserved here so the coach&apos;s scoring and notes are never lost.
        </p>
      </Card>
    );
  }

  return (
    <Card className={cn(adminPanelClassName, "overflow-hidden p-0")}>
      <PagedRows
        belongsTo="archived"
        cols={COLUMNS}
        pageSize={PAGE_SIZE}
        rows={rows.map((row) => ({ card: <PhoneCard row={row} />, cells: <TableCells row={row} />, key: row.id }))}
      />
    </Card>
  );
}
