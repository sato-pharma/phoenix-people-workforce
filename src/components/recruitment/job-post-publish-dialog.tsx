"use client";

import { ImageUp, Send, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { adminPanelHeaderClassName } from "@/components/admin/admin-design-tokens";
import { JobPostLinkedInLinkButton } from "@/components/recruitment/job-post-linkedin-link-button";
import { FormError, FormField } from "@/components/ui/form-kit";
import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxFieldClassName, phxSelectClassName, phxTextareaClassName } from "@/components/ui/form-tokens";
import { useDialogA11y } from "@/components/ui/use-dialog-a11y";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import { cn } from "@/lib/utils";
import { OWN_PICTURE_MAX_BYTES } from "@/lib/recruitment/job-posts/own-picture-limits";
import { postLocation, type JobPostPlaces } from "@/lib/recruitment/job-posts/templates";
import type { JobPostTitle, JobPostTitleDraft } from "@/lib/recruitment/job-posts/titles";
import { cardDescriptionEn, careersRouteForTitle, publishCard, publishCardViolations } from "@/lib/recruitment/job-posts/website-cards";

type Props = {
  areaNoun: "area" | "region";
  areas: string[];
  draft: JobPostTitleDraft;
  edits: Record<string, string>;
  line: string | null;
  /** The governorates of each area, so the card's starting location is the one the picture prints. */
  places: JobPostPlaces;
  saved: JobPostTitle;
  template: string;
  onArabicSaved: (arabic: { descriptionAr: string; titleAr: string }) => void;
  onClose: () => void;
};

/**
 * The one way a job post reaches the careers page: a person sees the picture, both titles, the location
 * and the apply form it reaches, and presses. English alone is enough: an Arabic field left empty shows the
 * English on the Arabic page (owner, 23 Dec 2026). Nothing fills the Arabic by machine.
 * The drawn picture can be swapped for the person's own (a hand-made PNG or JPEG, 4:5): the card then
 * carries that one, and the server checks its type and shape again.
 */
export function JobPostPublishDialog({ areaNoun, areas, draft, edits, line, places, saved, template, onArabicSaved, onClose }: Props) {
  const router = useRouter();
  const dialogRef = useDialogA11y<HTMLDivElement>({ onClose, open: true });
  const [area, setArea] = useState<string>(areas[0] ?? "");
  const [areaAr, setAreaAr] = useState("");
  const [titleAr, setTitleAr] = useState(saved.titleAr ?? "");
  const [descEn, setDescEn] = useState(() => cardDescriptionEn(draft));
  const [descAr, setDescAr] = useState(saved.descriptionAr ?? "");
  const [locationOverride, setLocationOverride] = useState<string | null>(null);
  const [picture, setPicture] = useState<string | null>(null);
  const [pictureError, setPictureError] = useState<string | null>(null);
  const [own, setOwn] = useState<{ dataUrl: string; name: string } | null>(null);
  const [ownError, setOwnError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ applyUrl: string; linkedInUrl: string | null; title: string } | null>(null);

  // Frozen when the dialog opens: the builder rebuilds these on every render, and the picture on show must
  // be the picture the press sends.
  const [frozen] = useState(() => ({ areaNoun, areas, edits, line, template, title: draft }));
  const post = useMemo(() => ({ ...frozen, area: area || null }), [frozen, area]);

  useEffect(() => {
    const controller = new AbortController();
    let url: string | null = null;
    fetch("/api/recruitment/job-posts/publish", {
      body: JSON.stringify({ ...post, mode: "preview" }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { message?: string };
          throw new Error(data.message ?? "The picture could not be drawn.");
        }
        url = URL.createObjectURL(await res.blob());
        setPicture(url);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setPictureError(readFailureMessage(err, "The picture could not be drawn."));
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [post]);

  const location = locationOverride ?? postLocation({ areas: area ? [area] : [], location: draft.location, places });
  const card = publishCard({ area: area || null, areaAr, descAr, descEn, location, title: draft.title, titleAr });
  const { titleEn } = card;
  const route = careersRouteForTitle(titleEn);
  const missing = publishCardViolations(card);

  function chooseOwn(file: File | undefined) {
    setOwnError(null);
    if (!file) return;
    if (file.type !== "image/png" && file.type !== "image/jpeg") {
      setOwnError("Choose a PNG or JPEG picture.");
      return;
    }
    if (file.size > OWN_PICTURE_MAX_BYTES) {
      setOwnError("The picture is larger than 8 MB. Save it smaller and choose it again.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        if (Math.abs(image.naturalWidth / image.naturalHeight - 0.8) > 0.01 || image.naturalWidth < 1080) {
          setOwnError(`The picture must be a 4:5 portrait of at least 1080 × 1350, like the drawn post. This one is ${image.naturalWidth} × ${image.naturalHeight}.`);
          return;
        }
        setOwn({ dataUrl: String(reader.result), name: file.name });
      };
      image.onerror = () => setOwnError("The picture could not be read. Choose a PNG or JPEG file.");
      image.src = String(reader.result);
    };
    reader.onerror = () => setOwnError("The picture could not be read. Choose a PNG or JPEG file.");
    reader.readAsDataURL(file);
  }

  async function publish() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/recruitment/job-posts/publish", {
        body: JSON.stringify({ ...post, areaAr, descAr, descEn, location, mode: "publish", ownPicture: own?.dataUrl ?? null, titleAr, titleId: saved.id }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as { applyUrl?: string; linkedInUrl?: string; message?: string; title?: string };
      if (!res.ok || !data.applyUrl) throw new Error(data.message ?? "The job post could not be published.");
      onArabicSaved({ descriptionAr: descAr.trim(), titleAr: titleAr.trim() });
      setDone({ applyUrl: data.applyUrl, linkedInUrl: data.linkedInUrl ?? null, title: data.title ?? titleEn });
      router.refresh();
    } catch (err) {
      setError(saveFailureMessage(err, "The job post could not be published."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/40 p-4">
      <div aria-labelledby="job-post-publish-title" aria-modal className="mx-auto w-full max-w-4xl bg-white" ref={dialogRef} role="dialog">
        <header className={`${adminPanelHeaderClassName} flex items-center justify-between gap-4 px-4 py-2.5 text-white`}>
          <h2 className="text-sm font-bold" id="job-post-publish-title">
            Publish to the careers page
          </h2>
          <button aria-label="Close" onClick={onClose} type="button">
            <X aria-hidden className="h-4 w-4" />
          </button>
        </header>
        {done ? (
          <div className="space-y-3 p-4 text-sm">
            <p className="font-semibold text-slate-800">“{done.title}” is on the careers page.</p>
            <p>
              <a className="font-semibold text-orange-700 underline" href={done.applyUrl} rel="noreferrer" target="_blank">
                Open its apply form
              </a>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {done.linkedInUrl ? <JobPostLinkedInLinkButton url={done.linkedInUrl} /> : null}
              <button className={phxButtonGhostClassName} onClick={onClose} type="button">
                Done
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
            <div className="min-w-0 space-y-2">
              {own ? (
                // eslint-disable-next-line @next/next/no-img-element -- the person's own file, read locally, not a site asset
                <img alt={`Your own picture for ${titleEn}`} className="w-full border border-slate-200" src={own.dataUrl} />
              ) : picture ? (
                // eslint-disable-next-line @next/next/no-img-element -- a local blob of the drawn post, not a site asset
                <img alt={`The job post picture for ${titleEn}`} className="w-full border border-slate-200" src={picture} />
              ) : pictureError ? (
                <FormError>{pictureError}</FormError>
              ) : (
                <div className="aspect-[4/5] w-full animate-pulse bg-slate-100" />
              )}
              <p className="text-xs font-semibold text-slate-700">One press makes one card for one area, with this picture.</p>
              <div className="flex flex-wrap items-center gap-2">
                <label className={cn(phxButtonGhostClassName, "cursor-pointer")}>
                  <ImageUp aria-hidden className="h-4 w-4" /> {own ? "Choose another picture" : "Use my own picture"}
                  <input
                    accept="image/png,image/jpeg"
                    className="sr-only"
                    disabled={busy}
                    onChange={(event) => {
                      chooseOwn(event.target.files?.[0]);
                      event.target.value = "";
                    }}
                    type="file"
                  />
                </label>
                {own ? (
                  <button className={phxButtonGhostClassName} disabled={busy} onClick={() => { setOwn(null); setOwnError(null); }} type="button">
                    Back to the drawn picture
                  </button>
                ) : null}
              </div>
              {own ? <p className="break-words text-xs text-slate-600">Your picture: {own.name}</p> : null}
              <FormError>{ownError}</FormError>
            </div>
            <div className="min-w-0 space-y-3">
              {areas.length > 1 ? (
                <FormField label={areaNoun === "region" ? "Which region" : "Which area"}>
                  <select className={phxSelectClassName} onChange={(event) => { setArea(event.target.value); setAreaAr(""); setLocationOverride(null); setPicture(null); setPictureError(null); setOwn(null); }} value={area}>
                    {areas.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </FormField>
              ) : null}
              <div className="text-sm">
                <p className="font-bold text-slate-800">{titleEn}</p>
                <p className={route ? "text-xs text-slate-600" : "text-xs font-semibold text-red-700"}>
                  {route ? `Applicants reach the ${route.label} form.` : "This title reaches no apply form, so it cannot be published."}
                </p>
              </div>
              <FormField label="Location">
                <input className={phxFieldClassName} onChange={(event) => setLocationOverride(event.target.value)} value={location} />
              </FormField>
              <FormField label="Description in English">
                <textarea className={phxTextareaClassName} onChange={(event) => setDescEn(event.target.value)} rows={12} value={descEn} />
              </FormField>
              <div className="space-y-3 border-t border-slate-200 pt-3">
                <div>
                  <p className="text-sm font-bold text-slate-800">Arabic, optional</p>
                  <p className="text-xs text-slate-600">Leave it empty and the Arabic page shows the English.</p>
                </div>
                <FormField label="Job title in Arabic">
                  <input className={phxFieldClassName} dir="rtl" onChange={(event) => setTitleAr(event.target.value)} value={titleAr} />
                </FormField>
                {area ? (
                  <FormField label={areaNoun === "region" ? "This region in Arabic" : "This area in Arabic"}>
                    <input className={phxFieldClassName} dir="rtl" onChange={(event) => setAreaAr(event.target.value)} value={areaAr} />
                  </FormField>
                ) : null}
                <FormField hint="One line for each point, starting with •. Head the two lists ما ستقوم به: and المطلوب:" label="Description in Arabic">
                  <textarea className={phxTextareaClassName} dir="rtl" onChange={(event) => setDescAr(event.target.value)} rows={4} value={descAr} />
                </FormField>
              </div>
              <FormError>{error}</FormError>
              {missing.length && !error ? <p className="text-xs font-semibold text-amber-700">{missing[0]}</p> : null}
              <div className="flex flex-wrap justify-end gap-2">
                <button className={phxButtonGhostClassName} disabled={busy} onClick={onClose} type="button">
                  Cancel
                </button>
                <button className={phxButtonPrimaryClassName} disabled={busy || missing.length > 0 || !(own || picture)} onClick={publish} type="button">
                  <Send aria-hidden className="h-4 w-4" /> {busy ? "Publishing…" : "Publish this card"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
