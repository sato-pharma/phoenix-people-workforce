/**
 * What a whole-page dashboard shows while its own code is on the way.
 *
 * The heavy dashboards are fetched after the page opens (`dynamic(…, { ssr: false })`), and until 24 Dec 2026
 * eleven of them drew NOTHING until then: Customer Count stood as a title over an empty page for more than ten
 * seconds on a slow link, which reads as a broken page, not a loading one. Four figures and a table, the shape
 * nearly all of them open on, in the page's own flat greys. No import of its own, so it costs the first
 * download nothing.
 */
export function DashboardLoading() {
  return (
    <div className="space-y-4" role="status">
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((tile) => (
          <div className="space-y-3 border border-slate-200 bg-white p-4" key={tile}>
            <div className="h-3 w-20 animate-pulse bg-slate-200" />
            <div className="h-6 w-24 animate-pulse bg-slate-200" />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="space-y-4 border border-slate-200 bg-white p-4 sm:p-5">
        <div className="h-4 w-40 animate-pulse bg-slate-200" />
        {[0, 1, 2, 3, 4, 5].map((row) => (
          <div className="h-3 animate-pulse bg-slate-100" key={row} />
        ))}
      </div>
    </div>
  );
}
