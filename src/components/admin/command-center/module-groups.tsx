import {
  AlarmClock,
  BellRing,
  BookUser,
  CalendarRange,
  ChartColumnBig,
  Clock,
  Database,
  FileSpreadsheet,
  Fingerprint,
  Footprints,
  GraduationCap,
  Handshake,
  IdCard,
  Inbox,
  KeyRound,
  Landmark,
  Megaphone,
  Network,
  Percent,
  Plane,
  Radar,
  Repeat2,
  ScanSearch,
  Store,
  Target,
  TrendingUp,
  UserRound,
  Users,
  UsersRound,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";

import css from "@/components/admin/command-center/command-center.module.css";
import { Arrow } from "@/components/admin/command-center/command-center-words";
import { placesToGo, type PlaceGroup } from "@/lib/admin/command-center-board";
import { featherPath } from "@/lib/admin/seat-wings";

/** A page's own icon, by its address without the query. A page not named here takes its group's first. */
const ICONS: Record<string, LucideIcon> = {
  "/admin/field-sales/weekly-sales": CalendarRange,
  "/sales/weekly/dashboard": TrendingUp,
  "/sales/monthly-closing": ChartColumnBig,
  "/admin/field-sales/source-of-sales": Store,
  "/admin/field-sales/dsm-performance": Target,
  "/admin/field-sales/med-reps-performance": UserRound,
  "/admin/marketing-roi": Megaphone,
  "reps-plans": BookUser,
  "team-visits": Clock,
  coverage: Radar,
  "coverage-last-month": Radar,
  "frequency-last-month": Repeat2,
  "district-manager-plans": Users,
  "weekly-sheet": FileSpreadsheet,
  "roi-tracking": Percent,
  "visits-list": Footprints,
  "/admin/double-visit-analytics": Handshake,
  "/coaching/analytics": GraduationCap,
  "/employees": UsersRound,
  "/organogram": Network,
  "/admin/approvals-hub": Inbox,
  "/attendance": Fingerprint,
  "/admin/people-management": IdCard,
  "/admin/m-payroll": Wallet,
  "/admin/automated-payroll/finance": AlarmClock,
  "/admin/finance-command-center": Landmark,
  "/admin/outstation/expense-command": Plane,
  "/admin/needs-you": BellRing,
  "/admin/admin-tools": Wrench,
  "/admin/access-communication": KeyRound,
  "/admin/master-data": Database,
  "/admin/system-audit": ScanSearch,
};

const CREST = { width: 176, height: 96, feather: 88 };

/** A group's crest: one feather for each of its pages, and the page under the pointer lifts its own. */
function Crest({ count }: { count: number }) {
  const opens = Math.min(152, 25 * count);
  return (
    <svg aria-hidden="true" className={css.crest} viewBox={`0 0 ${CREST.width} ${CREST.height}`}>
      {[...Array(count).keys()].map((index) => {
        const at = count > 1 ? index / (count - 1) - 0.5 : 0;
        const length = Math.round(CREST.feather * (1 - 0.36 * Math.abs(at)) * 10) / 10;
        return (
          <g key={index} transform={`translate(${CREST.width / 2} ${CREST.height - 3}) rotate(${Math.round((at * opens - 90) * 10) / 10})`}>
            <g>
              <path d={featherPath(length, 21)} />
              <path d={`M5 0H${Math.round(length * 0.93)}`} />
            </g>
          </g>
        );
      })}
    </svg>
  );
}

function Group({ group }: { group: PlaceGroup }) {
  return (
    <section aria-labelledby={`cc-group-${group.key}`} className={css.group} data-group={group.key}>
      <header>
        <div>
          <h3 id={`cc-group-${group.key}`}>{group.title}</h3>
          <p>{group.note}</p>
        </div>
        <Crest count={group.places.length} />
      </header>
      <ul style={{ "--half": Math.ceil(group.places.length / 2) } as CSSProperties}>
        {group.places.map((place) => {
          const Icon = ICONS[place.key ?? place.href] ?? ChartColumnBig;
          return (
            <li key={place.href}>
              <Link href={place.href}>
                <span aria-hidden="true" className={css.tile}>
                  <Icon strokeWidth={1.7} />
                </span>
                <span>
                  <b>{place.label}</b>
                  <small>{place.note}</small>
                </span>
                <Arrow />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function PlacesToGo({ todayIso }: { todayIso: string }) {
  return (
    <nav aria-label="Every module" className={css.groups}>
      <h2>Every module, by what you are looking for</h2>
      <div>
        {placesToGo(todayIso).map((group) => (
          <Group group={group} key={group.key} />
        ))}
      </div>
    </nav>
  );
}
