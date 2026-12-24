"use client";

// Recruitment — the job posts that carry a QR code, and the people each one brought (Job Posts page).
//
// It reads on its own, after the page: the builder above never waits for it, and a read that fails says so
// rather than showing an empty list.

import { QrCode, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";

import { adminSoftDepthClassName } from "@/components/admin/admin-design-tokens";
import { getJson } from "@/components/recruitment/recruitment-fetch";
import { RecruitmentEmptyState, RecruitmentPanel } from "@/components/recruitment/recruitment-premium";
import { phxButtonGhostClassName } from "@/components/ui/form-tokens";
import { cairoDate } from "@/lib/format/cairo-datetime";
import { printedAreaName } from "@/lib/recruitment/job-posts/area-names";
import type { AdvertResult } from "@/lib/recruitment/job-posts/adverts";

const FIRST_SHOWN = 20;
const headCellClassName = "px-4 py-2.5 text-left text-phx-2xs font-black uppercase tracking-[0.12em]";
const bodyCellClassName = "px-4 py-3 align-top";

/** What the job is and where: the title on its own line, its areas and line under it. */
function Post({ advert }: { advert: AdvertResult }) {
  const where = [...advert.areas.map(printedAreaName), ...(advert.line ? [`${advert.line} line`] : [])].join(", ");
  return (
    <>
      <span className="block break-words font-bold text-slate-900">{advert.title}</span>
      <span className="block break-words text-xs text-slate-600">{where || "No area named"}</span>
    </>
  );
}

export function JobPostAdvertList({ made }: { made: number }) {
  const [adverts, setAdverts] = useState<AdvertResult[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [asked, setAsked] = useState(0);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let live = true;
    getJson("/api/recruitment/job-posts/adverts")
      .then((data) => {
        if (!live) return;
        setAdverts(data.adverts as AdvertResult[]);
        setFailed(false);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [made, asked]);

  const shown = adverts ? (all ? adverts : adverts.slice(0, FIRST_SHOWN)) : [];
  return (
    <RecruitmentPanel
      count={adverts?.length ? adverts.length : null}
      description="Chats are the people whose WhatsApp message came from the post. CVs are the candidates traced to it."
      icon={<QrCode aria-hidden className="h-4 w-4" />}
      title="Posts with a QR code"
    >
      {failed ? (
        <div className="flex flex-wrap items-center gap-3 px-4 py-3">
          <p className="text-sm font-semibold text-amber-700">{adverts ? "This list could not be refreshed, so it may be out of date." : "This list could not be read just now."}</p>
          <button className={phxButtonGhostClassName} onClick={() => setAsked((count) => count + 1)} type="button">
            <RefreshCw aria-hidden className="h-4 w-4" /> Try again
          </button>
        </div>
      ) : null}
      {!adverts && !failed ? <p className="px-4 py-6 text-sm text-slate-600">Reading the posts…</p> : null}
      {adverts && !adverts.length ? (
        <RecruitmentEmptyState
          icon={<QrCode aria-hidden className="h-5 w-5" />}
          message="Choose where you will post it in step 6, then download the picture or copy the link. The post appears here with the people it brings."
          title="No post carries a QR code yet"
        />
      ) : null}
      {shown.length ? (
        <>
          <table className="hidden w-full table-fixed md:table">
            <colgroup>
              <col className="w-[34%]" />
              <col className="w-[30%]" />
              <col className="w-[10%]" />
              <col className="w-[10%]" />
              <col className="w-[16%]" />
            </colgroup>
            <thead>
              <tr className="border-b border-slate-300">
                <th className={headCellClassName}>Job post</th>
                <th className={headCellClassName}>Posted in</th>
                <th className={headCellClassName}>Chats</th>
                <th className={headCellClassName}>CVs</th>
                <th className={headCellClassName}>Last made</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((advert) => (
                <tr className="text-sm text-slate-700 transition-colors hover:bg-orange-50/40" key={advert.code}>
                  <td className={bodyCellClassName}>
                    <Post advert={advert} />
                  </td>
                  <td className={`${bodyCellClassName} break-words`}>
                    <span dir="auto">{advert.place}</span>
                  </td>
                  <td className={`${bodyCellClassName} font-bold tabular-nums text-slate-900`}>{advert.chats}</td>
                  <td className={`${bodyCellClassName} font-bold tabular-nums text-slate-900`}>{advert.candidates}</td>
                  <td className={`${bodyCellClassName} tabular-nums`}>{cairoDate(advert.lastMadeAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="space-y-3 p-3 md:hidden">
            {shown.map((advert) => (
              <div className={`border border-slate-200 bg-white p-3 text-sm ${adminSoftDepthClassName}`} key={advert.code}>
                <Post advert={advert} />
                <dl className="mt-2 grid grid-cols-3 gap-x-3 gap-y-2 text-xs">
                  <div className="col-span-3">
                    <dt className="text-slate-500">Posted in</dt>
                    <dd className="break-words font-bold text-slate-900">
                      <span dir="auto">{advert.place}</span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Chats</dt>
                    <dd className="font-bold tabular-nums text-slate-900">{advert.chats}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">CVs</dt>
                    <dd className="font-bold tabular-nums text-slate-900">{advert.candidates}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Last made</dt>
                    <dd className="font-bold tabular-nums text-slate-900">{cairoDate(advert.lastMadeAt)}</dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>
          {adverts && adverts.length > FIRST_SHOWN ? (
            <div className="border-t border-slate-200 px-4 py-3">
              <button className={phxButtonGhostClassName} onClick={() => setAll((current) => !current)} type="button">
                {all ? `Show the newest ${FIRST_SHOWN}` : `Show all ${adverts.length}`}
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </RecruitmentPanel>
  );
}
