"use client";

// Recruitment — where a job post is going, and the QR code that comes with it (Job Posts, step 6).
//
// ONE CHOICE, NOT TWO. Naming the place and asking for a code would be two ticks for one thing, and the
// second would be forgotten. Choosing the place is what puts the code on the picture.
//
// 🔴 NOTHING LEAVES THIS CARD BEFORE THE SERVER HAS WRITTEN THE ADVERT DOWN. The code shown is worked out
// in the browser, but the link copied and the picture saved wait for the server's answer.

import { Link2, Plus, QrCode } from "lucide-react";
import { useMemo, useState } from "react";

import { adminRecessedDepthClassName } from "@/components/admin/admin-design-tokens";
import { QrImage, saveQrImage } from "@/components/devices/qr-image";
import { postJson } from "@/components/recruitment/recruitment-fetch";
import { FormError, FormField } from "@/components/ui/form-kit";
import { phxButtonAccentClassName, phxButtonGhostClassName, phxFieldClassName, phxSelectClassName } from "@/components/ui/form-tokens";
import { saveFailureMessage } from "@/lib/http/connection-words";
import { encodeQrText } from "@/lib/qr/qr-code";
import { printedAreaName } from "@/lib/recruitment/job-posts/area-names";
import { BreakableCode } from "@/components/ui/breakable-code";

export type PostPlace = { code: string; name: string };

type AdvertRequest = { area: string | null; areaNoun: "area" | "region"; areas: string[]; line: string | null; postedIn: string; title: string };

type Props = {
  places: PostPlace[] | null;
  value: string;
  onChange: (code: string) => void;
  /** The advert as it stands: this job, these areas, this place. Null until a place and a title are there. */
  advert: { code: string; link: string } | null;
  request: AdvertRequest;
  fileStem: string;
  canPublish: boolean;
  /** A link or a code was handed over, so the list of adverts has a new row. */
  onMade: () => void;
};

export function JobPostPlacePicker({ places, value, onChange, advert, request, fileStem, canPublish, onMade }: Props) {
  const [added, setAdded] = useState<PostPlace[]>([]);
  const [newPlace, setNewPlace] = useState("");
  const [busy, setBusy] = useState<"add" | "link" | "qr" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Said about one advert only: change the job, the area or the place and the words go with it.
  const [done, setDone] = useState<{ code: string; link: string; copied: boolean } | null>(null);

  const all = useMemo(() => [...(places ?? []), ...added].sort((a, b) => a.name.localeCompare(b.name)), [places, added]);
  const chosen = all.find((place) => place.code === value);
  const where = request.area ? [request.area] : request.areas;
  // The code saved on its own may be printed small or get worn, so it takes the stronger correction.
  const drawn = useMemo(() => (advert ? encodeQrText(advert.link, { errorCorrection: "M" }) : null), [advert]);
  const said = done && advert && done.code === advert.code ? done : null;

  async function add() {
    const name = newPlace.replace(/\s+/g, " ").trim();
    if (!name) return;
    const known = all.find((place) => place.name.toLowerCase() === name.toLowerCase());
    if (known) {
      onChange(known.code);
      setNewPlace("");
      return;
    }
    setBusy("add");
    setError(null);
    try {
      const data = await postJson("/api/recruitment/job-post-channels", { channels: [{ name }] });
      const made = (data.created as PostPlace[] | undefined)?.[0];
      if (!made) {
        setError("That place is on the list but switched off. Turn it back on in Hiring, Advertise, then choose it here.");
        return;
      }
      setAdded((current) => [...current, { code: made.code, name: made.name }]);
      onChange(made.code);
      setNewPlace("");
    } catch (err) {
      setError(saveFailureMessage(err, "The place could not be added."));
    } finally {
      setBusy(null);
    }
  }

  async function take(what: "link" | "qr") {
    setBusy(what);
    setError(null);
    try {
      const made = (await postJson("/api/recruitment/job-posts/adverts", request)) as { code?: string; link?: string };
      if (!made.code || !made.link) throw new Error("The WhatsApp code could not be made.");
      onMade();
      if (what === "qr") {
        saveQrImage(encodeQrText(made.link, { errorCorrection: "M" }), [request.title, ...where.map(printedAreaName)].join(", "), `${fileStem}-qr-code.png`);
        return;
      }
      const copied = await navigator.clipboard.writeText(made.link).then(
        () => true,
        () => false,
      );
      setDone({ code: made.code, copied, link: made.link });
    } catch (err) {
      setError(saveFailureMessage(err, "The WhatsApp code could not be made."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4 p-4">
      <FormField
        hint="Puts a WhatsApp QR code on the post. Each job, area and place has its own code, so you see which post every CV came from."
        htmlFor="job-post-place"
        label="Place"
      >
        <select className={phxSelectClassName} id="job-post-place" onChange={(event) => onChange(event.target.value)} value={value}>
          <option value="">No QR code on this post</option>
          {all.map((place) => (
            <option key={place.code} value={place.code}>
              {place.name}
            </option>
          ))}
        </select>
      </FormField>
      {places === null ? <p className="text-xs font-semibold text-amber-700">The list of places could not be read. Reload the page to try again.</p> : null}

      <FormField hint="For example, a poster at one university or a page not on the list." htmlFor="job-post-new-place" label="Another place">
        <div className="flex flex-wrap gap-2">
          <input
            className={`${phxFieldClassName} min-w-0 grow basis-48`}
            id="job-post-new-place"
            maxLength={80}
            onChange={(event) => setNewPlace(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              void add();
            }}
            value={newPlace}
          />
          <button className={phxButtonGhostClassName} disabled={busy !== null || !newPlace.trim()} onClick={add} type="button">
            <Plus aria-hidden className="h-4 w-4" /> {busy === "add" ? "Adding…" : "Add"}
          </button>
        </div>
      </FormField>

      {advert && drawn && chosen ? (
        <div className={`flex flex-wrap items-start gap-4 border border-slate-200 bg-slate-50 p-3 ${adminRecessedDepthClassName}`}>
          <div className="w-32 shrink-0">
            <QrImage code={drawn} label={`QR code for ${request.title}, posted in ${chosen.name}`} />
          </div>
          <div className="min-w-0 grow basis-56 space-y-3">
            {/* A phone's own dropdown cuts a long name off, so there it is printed in full. */}
            <p className="break-words text-sm font-bold text-slate-900 sm:hidden">
              <span dir="auto">{chosen.name}</span>
            </p>
            <p className="text-sm leading-relaxed text-slate-700">
              Scanning it opens WhatsApp with “Applying for {request.title}” already typed. Nobody can scan a picture on their own phone, so paste the link into the words of an online post too.
              {canPublish ? " The careers page gets the post without the code." : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              <button className={phxButtonAccentClassName} disabled={busy !== null} onClick={() => take("link")} type="button">
                <Link2 aria-hidden className="h-4 w-4" /> {busy === "link" ? "Copying…" : "Copy the link"}
              </button>
              <button className={phxButtonGhostClassName} disabled={busy !== null} onClick={() => take("qr")} type="button">
                <QrCode aria-hidden className="h-4 w-4" /> {busy === "qr" ? "Saving…" : "Save the code alone"}
              </button>
            </div>
            <div aria-live="polite" role="status">
              {said?.copied ? <p className="text-xs font-semibold text-emerald-700">Link copied.</p> : null}
              {said && !said.copied ? (
                <p className="text-xs font-semibold text-slate-700">
                  Your browser did not allow copying. Select it here: <span className="select-all [overflow-wrap:anywhere] font-normal"><BreakableCode value={said.link} /></span>
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      <FormError>{error}</FormError>
    </div>
  );
}
