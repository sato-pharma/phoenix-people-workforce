"use client";

import { useEffect, useState } from "react";

import {
  PortalDesktopTable,
  PortalEmptyState,
  PortalRecordCard,
  PortalRecordFields,
  PortalResponsiveDataList,
  PortalSection,
} from "@/components/employee-portal/portal-primitives";
import { askConfirm } from "@/components/ui/ask";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-kit";
import { LoadingSpinner } from "@/components/ui/loading-state";
import { ZoomablePhoto } from "@/components/ui/zoomable-photo";
import { cairoDate } from "@/lib/format/cairo-datetime";
import type { CodeSuggestionPage, CodeSuggestionRow, CodeSuggestionShop } from "@/lib/marketing-requests/code-suggestions";

/**
 * Typed pharmacy codes that are in no distributor's list, each beside the pharmacy it was probably meant for (owner,
 * 26 Dec 2026, "Build the suggestion"). The shop's own photo, its address and the reason stand on the row, because the
 * person pressing is judging whether the two are one pharmacy; Phoenix never decides that.
 */

const ADDRESS = "/api/marketing-requests/pharmacy-code-suggestions";

type Change = { action: "confirm"; book: string; codeId: string; shopCode: string } | { action: "leave"; codeId: string };

const shopLabel = (shop: CodeSuggestionShop) => `${shop.distributorName} ${shop.code}`;
const typedCode = (row: CodeSuggestionRow) => `${row.vendorName} ${row.enteredCode}`;

function typedLine(row: CodeSuggestionRow): string {
  return `${row.typedBy ? `Typed by ${row.typedBy}` : "Typed"} on ${cairoDate(row.typedAt)}`;
}

export function MarketingPharmacyCodeSuggestionsPanel() {
  const [page, setPage] = useState<CodeSuggestionPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(ADDRESS, { cache: "no-store" });
        const payload = await response.json();
        if (cancelled) return;
        if (!response.ok) setError(payload.message ?? "Could not read the typed codes and their suggestions.");
        else setPage(payload as CodeSuggestionPage);
      } catch {
        if (!cancelled) setError("Could not read the typed codes and their suggestions.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function send(change: Change) {
    setBusyId(change.codeId);
    setError(null);
    setDone(null);
    try {
      const response = await fetch(ADDRESS, { body: JSON.stringify(change), headers: { "Content-Type": "application/json" }, method: "PATCH" });
      const payload = await response.json();
      if (!response.ok) {
        setError(payload.message ?? "Could not change the code.");
        return;
      }
      setPage(payload.page as CodeSuggestionPage);
      setDone(payload.done ?? null);
    } catch {
      setError("Could not change the code.");
    } finally {
      setBusyId(null);
    }
  }

  async function use(row: CodeSuggestionRow, shop: CodeSuggestionShop) {
    const question =
      `Is ${row.pharmacyName} this pharmacy?\n\n${shopLabel(shop)} · ${shop.name}${shop.address ? `\n${shop.address}` : ""}\n\n`
      + `Its code changes from ${typedCode(row)}. Its doctors and requests stay with it.`;
    if (await askConfirm(question, { title: "Pharmacy code", confirmLabel: "Use this pharmacy" })) {
      await send({ action: "confirm", book: shop.book, codeId: row.codeId, shopCode: shop.code });
    }
  }

  async function leave(row: CodeSuggestionRow) {
    if (await askConfirm(`Leave ${row.pharmacyName} with ${typedCode(row)}?\n\nIt leaves this list, and its sales stay uncounted until a list holds that code.`, { title: "Pharmacy code", confirmLabel: "Leave as typed" })) {
      await send({ action: "leave", codeId: row.codeId });
    }
  }

  function shops(row: CodeSuggestionRow) {
    return (
      <ul className="divide-y divide-slate-100">
        {row.shops.map((shop, at) => (
          <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-2 first:pt-0 last:pb-0" key={shopLabel(shop)}>
            <div className="min-w-40 flex-1 basis-56">
              <p className="break-words font-semibold text-slate-950">
                <bdi>{shop.name}</bdi>
              </p>
              <p className="break-words text-xs tabular-nums text-slate-700">{`${shopLabel(shop)}${shop.brickName ? ` · ${shop.brickName}` : ""}`}</p>
              {shop.address ? <p className="break-words text-xs text-slate-500"><bdi>{shop.address}</bdi></p> : null}
              <p className="break-words text-xs text-slate-500">{`Why: ${shop.reasons.join(", ")}.`}</p>
              {shop.heldBy ? (
                <p className="break-words text-xs font-semibold text-amber-800">
                  Another Marketing pharmacy, <bdi>{shop.heldBy}</bdi>, already has this code.
                </p>
              ) : null}
            </div>
            <Button
              className="shrink-0"
              disabled={busyId !== null}
              onClick={() => void use(row, shop)}
              size="sm"
              type="button"
              variant={row.standsOut && at === 0 ? "default" : "outline"}
            >
              {busyId === row.codeId ? <LoadingSpinner /> : "Use this pharmacy"}
            </Button>
          </li>
        ))}
      </ul>
    );
  }

  const photo = (row: CodeSuggestionRow, size: string) =>
    row.photo ? (
      <ZoomablePhoto
        alt={`Photo of ${row.pharmacyName}`}
        caption={`${row.pharmacyName} · ${cairoDate(row.photo.capturedAt)}`}
        className={`${size} bg-slate-50 object-contain`}
        lazy
        src={row.photo.signedUrl}
      />
    ) : (
      <span className="text-xs text-slate-500">No photo of this pharmacy</span>
    );

  const leaveButton = (row: CodeSuggestionRow) => (
    <Button disabled={busyId !== null} onClick={() => void leave(row)} size="sm" type="button" variant="outline">
      Leave as typed
    </Button>
  );

  const fit = (row: CodeSuggestionRow) =>
    row.standsOut ? <Badge variant="success">One pharmacy fits</Badge> : <Badge variant="warning">{row.shops.length > 1 ? "Several fit" : "Only a likeness"}</Badge>;

  return (
    <PortalSection
      actions={page ? <Badge className="shrink-0 whitespace-nowrap" variant="neutral">{`${page.suggestions.length} to confirm`}</Badge> : null}
      description="A rep typed these codes and no distributor's list holds them, so their sales are not counted. Phoenix looked for the pharmacy by its name, the typed number and the place, and changes nothing until you press."
      eyebrow="Marketing Control"
      title="Typed codes and the pharmacy they were meant for"
    >
      <div className="grid gap-3 p-4 sm:p-5">
        <FormError>{error}</FormError>
        {done ? (
          <p className="border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900" role="status">
            {done}
          </p>
        ) : null}
        {page === null && !error ? (
          <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-500">
            <LoadingSpinner /> Looking for the pharmacies…
          </span>
        ) : null}
        {page ? (
          <PortalResponsiveDataList
            breakpoint="lg"
            empty={<PortalEmptyState message="Every typed code is in a distributor's list, or no pharmacy fits it." title="Nothing to confirm" />}
            getKey={(row) => row.codeId}
            items={page.suggestions}
            renderCard={(row) => (
              <PortalRecordCard actions={leaveButton(row)} meta={typedLine(row)} status={fit(row)} title={<bdi>{row.pharmacyName}</bdi>}>
                <PortalRecordFields
                  fields={[
                    { label: "Typed code", value: typedCode(row) },
                    { label: "Doctor", value: row.doctors.length > 0 ? <bdi>{row.doctors.join("، ")}</bdi> : "None recorded" },
                  ]}
                />
                <div className="mt-3">{photo(row, "h-64 w-48")}</div>
                <div className="mt-3 text-sm">{shops(row)}</div>
              </PortalRecordCard>
            )}
            renderTable={() => (
              <PortalDesktopTable
                breakpoint="lg"
                cols={
                  <colgroup>
                    <col className="w-[24%]" />
                    <col className="w-[18%]" />
                    <col className="w-[44%]" />
                    <col className="w-[14%]" />
                  </colgroup>
                }
              >
                <thead className="bg-slate-50 text-phx-xs font-black uppercase tracking-[0.12em] text-slate-500">
                  <tr>
                    <th className="px-3 py-3">Typed for</th>
                    <th className="px-3 py-3">Photo</th>
                    <th className="px-3 py-3">Pharmacy it fits</th>
                    <th className="px-3 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white text-sm">
                  {page.suggestions.map((row) => (
                    <tr className="align-top" key={row.codeId}>
                      <td className="break-words px-3 py-3">
                        <span className="block font-semibold text-slate-950">
                          <bdi>{row.pharmacyName}</bdi>
                        </span>
                        <span className="block tabular-nums text-slate-700">{typedCode(row)}</span>
                        <span className="block text-xs text-slate-500">{typedLine(row)}</span>
                        {row.doctors.length > 0 ? (
                          <span className="block text-xs text-slate-500">
                            For <bdi>{row.doctors.join("، ")}</bdi>
                          </span>
                        ) : null}
                        <span className="mt-2 block">{fit(row)}</span>
                      </td>
                      <td className="px-3 py-3">{photo(row, "h-40 w-full max-w-32")}</td>
                      <td className="px-3 py-3">{shops(row)}</td>
                      <td className="px-3 py-3 text-right">{leaveButton(row)}</td>
                    </tr>
                  ))}
                </tbody>
              </PortalDesktopTable>
            )}
          />
        ) : null}
        {page && page.unplaced.length > 0 ? (
          <p className="break-words text-xs text-slate-500">
            {"No pharmacy of the lists fits these yet: "}
            {page.unplaced.map((code, at) => (
              <span key={code.codeId}>
                {at > 0 ? ", " : ""}
                <bdi>{code.pharmacyName}</bdi>
                {` (${code.vendorName} ${code.enteredCode}${code.reason === "no_place" ? ", no location to look around" : ""})`}
              </span>
            ))}
            .
          </p>
        ) : null}
      </div>
    </PortalSection>
  );
}
