"use client";

import Link from "next/link";
import { Fragment, useState } from "react";

import { AdminTableShell } from "@/components/admin/admin-design-system";
import { FormField } from "@/components/ui/form-kit";
import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxFieldClassName } from "@/components/ui/form-tokens";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { rowDetailToggleProps, TableRowDetail } from "@/components/ui/table-row-detail";
import { FINO_ASKED_PATH, finoAskedHref, type FinoAskedFilter, type FinoAskedRow, type KeptAnswer } from "@/lib/fino/asked-shape";
import { countOf } from "@/lib/i18n/format";

/** The Super Admin's page of what people ask Fino, whatever their job. The page checks who is reading; nothing here is a boundary. */

const HEAD = "px-3 py-2.5 text-left text-xs font-bold text-slate-600";
const CELL = "min-w-0 break-words px-3 py-3 align-top";

export function FinoQuestionsFilters({ filter, jobs, people }: { filter: FinoAskedFilter; jobs: string[]; people: Array<{ hrId: string; name: string }> }) {
  const [person, setPerson] = useState(filter.person ?? "");
  const [job, setJob] = useState(filter.job ?? "");
  const [show, setShow] = useState<string>(filter.show);
  const filtered = Boolean(filter.person || filter.job || filter.from || filter.to || filter.show !== "all");
  return (
    <form action={FINO_ASKED_PATH} className="grid grid-cols-1 items-end gap-3 border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-3" method="get">
      <FormField htmlFor="fino-person" label="Person">
        <SearchableSelect id="fino-person" name="person" onValueChange={setPerson} value={person}>
          <option value="">Everybody</option>
          {people.map(({ hrId, name }) => (
            <option key={hrId} value={hrId}>
              {name}
            </option>
          ))}
        </SearchableSelect>
      </FormField>
      <FormField htmlFor="fino-job" label="Job">
        <SearchableSelect id="fino-job" name="job" onValueChange={setJob} value={job}>
          <option value="">Every job</option>
          {jobs.map((title) => (
            <option key={title} value={title}>
              {title}
            </option>
          ))}
        </SearchableSelect>
      </FormField>
      <FormField htmlFor="fino-show" label="Answer">
        <SearchableSelect id="fino-show" name="show" onValueChange={setShow} value={show}>
          <option value="all">All questions</option>
          <option value="answered">Answered</option>
          <option value="none">Not answered</option>
        </SearchableSelect>
      </FormField>
      <FormField htmlFor="fino-from" label="From">
        <input className={phxFieldClassName} defaultValue={filter.from ?? ""} id="fino-from" name="from" type="date" />
      </FormField>
      <FormField htmlFor="fino-to" label="To">
        <input className={phxFieldClassName} defaultValue={filter.to ?? ""} id="fino-to" name="to" type="date" />
      </FormField>
      <div className="flex flex-wrap items-center gap-2">
        <button className={phxButtonPrimaryClassName} type="submit">
          Show
        </button>
        {filtered ? (
          <a className={phxButtonGhostClassName} href={FINO_ASKED_PATH}>
            Clear
          </a>
        ) : null}
      </div>
    </form>
  );
}

function Who({ row }: { row: FinoAskedRow }) {
  return (
    <>
      <p className="text-sm font-bold text-slate-900">{row.person}</p>
      {row.job ? <p className="text-xs text-slate-600">{row.job}</p> : null}
      {row.area ? <p className="text-xs text-slate-500">{row.area}</p> : null}
      <p className="mt-1 text-xs tabular-nums text-slate-500">{row.at}</p>
    </>
  );
}

function Question({ row }: { row: FinoAskedRow }) {
  return (
    <>
      <p className="text-start text-sm font-semibold text-slate-900" dir="auto">
        {row.asked}
      </p>
      {row.typed ? (
        <p className="mt-1 text-xs text-slate-500">
          Typed: <bdi>{row.typed}</bdi>
        </p>
      ) : null}
    </>
  );
}

const NOT_ANSWERED = {
  none: "Fino had no ready answer.",
  unread: "Fino could not read the page, and said so.",
};

function Answer({ row }: { row: FinoAskedRow }) {
  if (!row.answer) return <p className="text-sm font-semibold text-rose-700">{NOT_ANSWERED[row.outcome === "unread" ? "unread" : "none"]}</p>;
  return (
    <>
      <p className="text-start text-sm font-semibold text-slate-900" dir="auto">
        {row.answer.h}
      </p>
      {row.answer.s ? (
        <p className="mt-0.5 text-start text-sm leading-6 text-slate-600" dir="auto">
          {row.answer.s}
        </p>
      ) : null}
    </>
  );
}

const hasMore = (answer: KeptAnswer | null): answer is KeptAnswer => Boolean(answer && (answer.rows.length || answer.d || answer.steps?.length));

function More({ onPress, open, row }: { onPress: () => void; open: boolean; row: FinoAskedRow }) {
  if (!hasMore(row.answer)) return null;
  const lines = row.answer.rows.length;
  return (
    <button className="mt-1 min-h-10 text-left text-sm font-semibold text-sky-700 underline md:min-h-0" onClick={onPress} type="button" {...rowDetailToggleProps(`answer-${row.id}`, open)}>
      {open ? "Hide the rest" : lines ? `Show the ${countOf(lines, "line")} they saw` : "Show the rest"}
    </button>
  );
}

/** The table and the advice under the headline, in the direction it was read. */
function Rest({ answer, ar }: { answer: KeptAnswer; ar: boolean }) {
  return (
    <div className="@container space-y-3" dir={ar ? "rtl" : "ltr"}>
      {answer.rows.length ? (
        <>
          <table className="hidden w-full table-fixed border border-slate-200 bg-white text-sm @[40rem]:table">
            <thead>
              <tr className="bg-slate-50">
                {answer.cols.map((col, index) => (
                  <th className="px-3 py-2 text-start text-xs font-bold text-slate-600" key={index}>
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {answer.rows.map((cells, line) => (
                <tr className="border-t border-slate-100" key={line}>
                  {cells.map((cell, index) => (
                    <td className="break-words px-3 py-2 text-start align-top text-slate-800" key={index}>
                      <bdi>{cell}</bdi>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="divide-y divide-slate-200 border border-slate-200 bg-white @[40rem]:hidden">
            {answer.rows.map((cells, line) => (
              <li className="space-y-1 px-3 py-2.5" key={line}>
                {cells.map((cell, index) => (
                  <p className="flex flex-wrap justify-between gap-x-4 text-sm" key={index}>
                    <span className="text-slate-500">{answer.cols[index]}</span>
                    <bdi className="font-semibold text-slate-900">{cell}</bdi>
                  </p>
                ))}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {answer.steps?.length ? (
        <ul className="space-y-1.5 border border-slate-200 bg-white px-3 py-2.5 text-sm leading-6 text-slate-800">
          {answer.steps.map(([mark, line], index) => (
            <li className="flex gap-2 text-start" key={index}>
              {mark && mark !== "h" ? <span className="shrink-0 font-bold text-slate-500">{mark}</span> : null}
              <bdi className={mark === "h" ? "font-bold" : undefined}>{line}</bdi>
            </li>
          ))}
        </ul>
      ) : null}
      {answer.d ? (
        <div className="border-s-2 border-orange-500 ps-3 text-sm">
          <p className="font-bold text-slate-900">{answer.d[0]}</p>
          <p className="text-slate-700">{answer.d[1]}</p>
        </div>
      ) : null}
    </div>
  );
}

const stars = (row: FinoAskedRow) => (row.stars === null ? "Not rated" : `${row.stars} of 5`);

export function FinoQuestionsList({ board, filter }: { board: { pages: number; rows: FinoAskedRow[]; total: number }; filter: FinoAskedFilter }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const press = (id: string) =>
    setOpen((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <AdminTableShell description="Press a line's link to see the whole answer as the person saw it." title={countOf(board.total, "question")}>
      {board.rows.length === 0 ? (
        <p className="px-5 py-8 text-sm text-slate-600">No question matches these filters.</p>
      ) : (
        <>
          <table className="hidden w-full table-fixed md:table">
            <colgroup>
              <col className="w-[21%]" />
              <col className="w-[28%]" />
              <col />
              <col className="w-[7rem]" />
            </colgroup>
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50">
                <th className={HEAD}>Person</th>
                <th className={HEAD}>Question</th>
                <th className={HEAD}>Answer</th>
                <th className={HEAD}>Rating</th>
              </tr>
            </thead>
            <tbody>
              {board.rows.map((row) => (
                <Fragment key={row.id}>
                  <tr>
                    <td className={CELL}>
                      <Who row={row} />
                    </td>
                    <td className={CELL}>
                      <Question row={row} />
                    </td>
                    <td className={CELL}>
                      <Answer row={row} />
                      <More onPress={() => press(row.id)} open={open.has(row.id)} row={row} />
                    </td>
                    <td className={`${CELL} text-sm tabular-nums text-slate-700`}>{stars(row)}</td>
                  </tr>
                  {open.has(row.id) && row.answer ? (
                    <TableRowDetail colSpan={4} id={`answer-${row.id}`}>
                      <Rest answer={row.answer} ar={row.ar} />
                    </TableRowDetail>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
          <ul className="divide-y divide-slate-200 md:hidden">
            {board.rows.map((row) => (
              <li className="space-y-2 px-4 py-4" key={row.id}>
                <Who row={row} />
                <Question row={row} />
                <div className="border-l-2 border-slate-300 pl-3">
                  <Answer row={row} />
                  <More onPress={() => press(row.id)} open={open.has(row.id)} row={row} />
                </div>
                {open.has(row.id) && row.answer ? (
                  <div id={`answer-${row.id}`}>
                    <Rest answer={row.answer} ar={row.ar} />
                  </div>
                ) : null}
                <p className="text-xs text-slate-500">Rating: {stars(row)}</p>
              </li>
            ))}
          </ul>
        </>
      )}
      {board.pages > 1 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm text-slate-700">
          <span className="tabular-nums">
            Page {filter.page} of {board.pages}
          </span>
          <span className="flex gap-2">
            {filter.page > 1 ? (
              <Link className={phxButtonGhostClassName} href={finoAskedHref(filter, filter.page - 1)}>
                Newer
              </Link>
            ) : null}
            {filter.page < board.pages ? (
              <Link className={phxButtonGhostClassName} href={finoAskedHref(filter, filter.page + 1)}>
                Older
              </Link>
            ) : null}
          </span>
        </div>
      ) : null}
    </AdminTableShell>
  );
}
