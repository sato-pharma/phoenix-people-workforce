/**
 * The phones each account saves its visits from, on HR's Suspicious page (owner, 26 Dec 2026). First the ones that wait for
 * his answer, each with its latest visits and why it is not taken for theirs; then every phone already answered. Tables on
 * a laptop, cards on a phone.
 *
 * 🔴 Under `components/admin` for the reason `suspicious-visits-view.tsx` gives, and never on a manager's copy.
 */

import { AccountPhoneAnswer } from "@/components/admin/account-phone-answer";
import { AdminTableShell } from "@/components/admin/admin-design-system";
import { PagedRows } from "@/components/ui/paged-rows";
import type { AccountPhoneRow } from "@/lib/phoenix-crm/server/visit-phones";

const STATUS_WORDS = { own: "Theirs", not_own: "Not theirs", waiting: "Waiting for your answer" } as const;

function Who({ row }: { row: AccountPhoneRow }) {
  return (
    <>
      <p className="text-sm font-bold text-slate-900">{row.person}</p>
      {row.territory ? <p className="text-xs text-slate-500">{row.territory}</p> : null}
    </>
  );
}

function Phone({ row }: { row: AccountPhoneRow }) {
  return (
    <div className="space-y-1">
      <p className="text-sm font-bold text-slate-900">{row.phone}</p>
      <p className="text-xs leading-5 text-slate-500">{row.seen}</p>
      {row.own ? <p className="text-xs leading-5 text-slate-500">Their own: {row.own}.</p> : null}
    </div>
  );
}

function Visits({ row }: { row: AccountPhoneRow }) {
  if (row.visits.length === 0 && !row.asked) return <p className="text-sm text-slate-500">No visit to show.</p>;
  return (
    <div className="space-y-3">
      {row.asked ? (
        <div className="space-y-1">
          <p className="text-sm font-semibold text-slate-900">{row.asked}: asked to open Phoenix CRM</p>
          <p className="text-sm leading-6 text-slate-700">
            {row.status === "own"
              ? "It is on their list, and it does not open there. Say it is theirs to move their fingerprint to it, or let them in without one."
              : "It stays closed for them on this phone until you answer. If you say it is theirs, it becomes the one phone their fingerprint opens it on."}
          </p>
        </div>
      ) : null}
      {row.visits.map((visit) => (
        <div className="space-y-1" key={visit.id}>
          <p className="break-words text-sm font-semibold text-slate-900">
            {visit.at}: {visit.customer}
          </p>
          <p className="text-sm leading-6 text-slate-700">{visit.why}</p>
        </div>
      ))}
      {row.more > 0 ? <p className="text-xs text-slate-500">And {row.more} more {row.more === 1 ? "visit" : "visits"} before these.</p> : null}
    </div>
  );
}

const Answer = ({ row }: { row: AccountPhoneRow }) => <AccountPhoneAnswer asked={row.asked !== null} exempt={row.exempt} key={`${row.status}|${row.asked}|${row.exempt}`} phoneId={row.id} status={row.status} />;

function Whose({ row }: { row: AccountPhoneRow }) {
  return (
    <div className="space-y-1">
      <p className="text-sm font-semibold text-slate-900">{STATUS_WORDS[row.status]}</p>
      {row.holdsKey ? <p className="text-xs leading-5 text-slate-500">Opens Phoenix CRM with their fingerprint.</p> : null}
      {row.exempt ? <p className="text-xs leading-5 text-slate-500">Opens Phoenix CRM without a fingerprint.</p> : null}
    </div>
  );
}

export function AccountPhonesView({ waiting, answered }: { waiting: readonly AccountPhoneRow[]; answered: readonly AccountPhoneRow[] }) {
  const people = new Set(waiting.map((row) => `${row.person}|${row.territory}`)).size;
  return (
    <>
      <AdminTableShell
        description={
          waiting.length === 0
            ? "None waiting. Phoenix looks at the phone behind every visit, and asks you when it is not on the person's list."
            : `${waiting.length} ${waiting.length === 1 ? "phone" : "phones"} used with the ${people === 1 ? "sign-in of 1 person" : `sign-ins of ${people} people`}. A visit saved from one counts. It can be a new phone or a borrowed one, so ask first. Nobody but you sees it.`
        }
        title="Phones waiting for your answer"
      >
        {waiting.length === 0 ? null : (
          <PagedRows
            belongsTo="other-phones"
            cols={[
              { label: "Who", percent: 17 },
              { label: "Phone", percent: 25 },
              { label: "What happened", percent: 38 },
              { label: "Your answer", percent: 20 },
            ]}
            pageSize={10}
            rows={waiting.map((row) => ({
              card: (
                <div className="space-y-3">
                  <Who row={row} />
                  <Phone row={row} />
                  <div className="border-t border-slate-100 pt-3">
                    <Visits row={row} />
                  </div>
                  <Answer row={row} />
                </div>
              ),
              cells: (
                <>
                  <td className="px-5 py-4">
                    <Who row={row} />
                  </td>
                  <td className="px-5 py-4">
                    <Phone row={row} />
                  </td>
                  <td className="px-5 py-4">
                    <Visits row={row} />
                  </td>
                  <td className="px-5 py-4">
                    <Answer row={row} />
                  </td>
                </>
              ),
              key: row.id,
            }))}
          />
        )}
      </AdminTableShell>
      {answered.length === 0 ? null : (
        <AdminTableShell description="The latest three phones Phoenix takes for each person's own, and every phone you said is not theirs. Each visit from a phone that is not theirs is sent to you." title="Registered phones">
          <PagedRows
            belongsTo="registered-phones"
            cols={[
              { label: "Who", percent: 25 },
              { label: "Phone", percent: 40 },
              { label: "Whose", percent: 15 },
              { label: "Change it", percent: 20 },
            ]}
            pageSize={10}
            rows={answered.map((row) => ({
              card: (
                <div className="space-y-3">
                  <Who row={row} />
                  <Phone row={row} />
                  <Whose row={row} />
                  <Answer row={row} />
                </div>
              ),
              cells: (
                <>
                  <td className="px-5 py-4">
                    <Who row={row} />
                  </td>
                  <td className="px-5 py-4">
                    <Phone row={row} />
                  </td>
                  <td className="px-5 py-4">
                    <Whose row={row} />
                  </td>
                  <td className="px-5 py-4">
                    <Answer row={row} />
                  </td>
                </>
              ),
              key: row.id,
            }))}
          />
        </AdminTableShell>
      )}
    </>
  );
}
