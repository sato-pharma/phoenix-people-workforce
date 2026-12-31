import { phxButtonPrimaryClassName, phxLabelClassName, phxSelectClassName } from "@/components/ui/form-tokens";
import { utcDate } from "@/lib/format/cairo-datetime";
import { TOPIC_LABELS, weekLabel, type NewsRow } from "@/lib/market-watch/rules";
import type { MarketWatchPage } from "@/lib/market-watch/service";
import { NEWS_TOPICS } from "@/lib/market-watch/types";

function Story({ story }: { story: NewsRow }) {
  return (
    <li className="border-b border-slate-200 p-3 last:border-b-0">
      <a className="block break-words text-left text-sm font-bold leading-6 text-slate-900 underline-offset-2 hover:underline" dir="auto" href={story.url} lang={story.language} rel="noreferrer" target="_blank">
        {story.title}
      </a>
      {story.summary ? (
        <p className="mt-1 break-words text-sm leading-6 text-slate-600" dir="auto" lang={story.language}>
          {story.summary}
        </p>
      ) : null}
      <p className="mt-1 break-words text-xs text-slate-500">
        {utcDate(story.day)} · {story.source}
        {story.alsoIn.length > 0 ? " · Also in " : ""}
        {story.alsoIn.map((other, index) => (
          <span key={other.source}>
            {index > 0 ? ", " : ""}
            <a className="underline underline-offset-2" href={other.url} rel="noreferrer" target="_blank">
              {other.source}
            </a>
          </span>
        ))}
      </p>
    </li>
  );
}

/** One week of stories by subject, the ones that name no product of ours. The words are the paper's own. */
export function NewsBoard({ data, basePath }: { data: MarketWatchPage; basePath: string }) {
  const { filters, stories, weeks } = data;
  return (
    <section className="space-y-4">
      <p className="text-sm text-slate-600">Medicine news in Egypt that names no product of ours. A story that names one is under that product.</p>
      {weeks.length > 1 ? (
        <form action={basePath} className="flex flex-wrap items-end gap-3" key={filters.week} method="get">
          <input name="view" type="hidden" value="market" />
          <label className="block min-w-0 grow sm:grow-0">
            <span className={phxLabelClassName}>Week</span>
            <select className={phxSelectClassName} defaultValue={filters.week} name="week">
              {weeks.map((week) => (
                <option key={week} value={week}>
                  {weekLabel(week)}
                </option>
              ))}
            </select>
          </label>
          <button className={phxButtonPrimaryClassName} type="submit">
            Show
          </button>
        </form>
      ) : (
        <p className="text-sm font-bold text-slate-700">{weekLabel(filters.week)}</p>
      )}
      {stories.length === 0 ? <p className="border border-slate-200 bg-white p-6 text-sm text-slate-600">No news has been read for this week yet. Phoenix reads it every morning and afternoon.</p> : null}
      <div className="grid grid-cols-1 items-start gap-4 @4xl:grid-cols-2">
        {NEWS_TOPICS.map((topic) => {
          const rows = stories.filter((story) => story.topic === topic);
          if (rows.length === 0) return null;
          return (
            <section className="border border-slate-200 bg-white" key={topic}>
              <h2 className="flex items-baseline justify-between gap-3 border-b border-slate-300 px-3 py-2 text-base font-black text-slate-900">
                {TOPIC_LABELS[topic]}
                <span className="text-sm font-bold tabular-nums text-slate-500">{rows.length}</span>
              </h2>
              <ul>
                {rows.map((story) => (
                  <Story key={story.url} story={story} />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </section>
  );
}
