import Link from "next/link";

import type { YounisTab, YounisTeamTabs } from "@/lib/younis/rules";

/**
 * The hierarchy tabs (owner, 18 Dec 2026): a District Manager's team, one tab per rep; a wider viewer's lines, then
 * the chosen line's regions, then the chosen region's areas, then that area's reps. Plain links — the page reads the address and the server
 * looks the territory up in the viewer's own scope again, so a tab decides nothing. They wrap onto a second line on a
 * small screen rather than scroll sideways (the fits-the-screen golden rule).
 */
export function YounisTeamTabsBar({ basePath, month, tabs }: { basePath: string; month: string; tabs: YounisTeamTabs }) {
  const href = (params: Record<string, string>) => `${basePath}?${new URLSearchParams({ month, ...params }).toString()}`;
  const within = (line: string): Record<string, string> => (line ? { line } : {});
  return (
    <nav aria-label="Your team" className="space-y-3">
      {tabs.lines.length > 0 ? <TabRow label="Line" tabs={tabs.lines} to={(tab) => href({ line: tab.key })} showCount /> : null}
      {tabs.regions.length > 0 ? (
        <TabRow label="Region" tabs={tabs.regions} to={(tab) => href({ ...within(tabs.line), region: tab.key })} showCount />
      ) : null}
      {tabs.areas.length > 0 ? (
        <TabRow label="Area" tabs={tabs.areas} to={(tab) => href({ ...within(tabs.line), area: tab.key, region: tabs.region })} showCount />
      ) : null}
      {tabs.reps.length > 0 ? (
        <TabRow label={tabs.areas.length > 0 || tabs.regions.length > 0 || tabs.lines.length > 0 ? "Rep" : "Your team"} tabs={tabs.reps} to={(tab) => href({ seat: tab.key })} />
      ) : (
        <p className="text-sm text-slate-600">Nobody in your team holds a territory.</p>
      )}
    </nav>
  );
}

function TabRow({ label, showCount = false, tabs, to }: { label: string; showCount?: boolean; tabs: YounisTab[]; to: (tab: YounisTab) => string }) {
  return (
    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:items-start">
      <span className="pt-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">{label}</span>
      <ul className="flex min-w-0 flex-wrap gap-1.5">
        {tabs.map((tab) => (
          <li className="min-w-0" key={tab.key}>
            <Link
              aria-current={tab.selected ? "page" : undefined}
              className={`inline-flex max-w-full items-center gap-1.5 border px-3 py-1.5 text-[13px] font-semibold leading-tight transition-colors ${
                tab.selected
                  ? "border-[#0D1015] bg-[#0D1015] text-white"
                  : "border-slate-300 bg-white text-[#0D1015] hover:border-orange-500 hover:text-orange-700"
              }`}
              href={to(tab)}
              prefetch={false}
            >
              <span className="min-w-0 break-words">{tab.label}</span>
              {showCount ? <span className={`text-[11px] font-bold ${tab.selected ? "text-orange-300" : "text-slate-400"}`}>{tab.count}</span> : null}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
