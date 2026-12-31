"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Loader2, Send } from "lucide-react";

import { AdminCallout } from "@/components/admin/admin-design-system";
import { SatoslimPanel } from "@/components/admin/satoslim/satoslim-panel";
import { askConfirm } from "@/components/ui/ask";
import { CheckTile, FormField } from "@/components/ui/form-kit";
import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxFieldClassName } from "@/components/ui/form-tokens";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import { SATOSLIM_ADDRESS_FORM_NAME } from "@/lib/satoslim-orders/whatsapp/address-form";
import { SATOSLIM_REORDER_COST_USD, SATOSLIM_REORDER_TEMPLATE } from "@/lib/satoslim-orders/whatsapp/reorder-shape";
import { SATOSLIM_REORDER_CAP_MAX, type SatoslimSettings } from "@/lib/satoslim-orders/whatsapp/rules";

import { satoslimWhatsAppCall } from "./satoslim-whatsapp-api";
import { standingWords, SUBMITTABLE, type MetaStanding } from "./satoslim-whatsapp-template-words";

type Forecast = { buyers: number; cap: number; costUsd: number };
type Busy = null | "form" | "publish" | "reorder" | "submit" | "cap";

function forecastWords(forecast: Forecast | null, error: string | null): string {
  if (error) return `The buyers due a reminder could not be counted: ${error}`;
  if (!forecast) return "Counting the buyers due a reminder.";
  const buyers = forecast.buyers === 1 ? "1 buyer" : `${forecast.buyers.toLocaleString("en-US")} buyers`;
  return `Next 30 days: about ${buyers}, about $${forecast.costUsd.toFixed(2)} (${SATOSLIM_REORDER_COST_USD} US dollars each). Counted from the buyers who have confirmed so far; new ones add to it.`;
}

/** The address form and the reorder reminder (owner, 31 Dec 2026): each has its own switch, and both start off. */
export function SatoslimWhatsAppExtrasPanel({ initialSettings }: { initialSettings: SatoslimSettings }) {
  const [settings, setSettings] = React.useState(initialSettings);
  const [cap, setCap] = React.useState(String(initialSettings.reorderDailyCap));
  const [busy, setBusy] = React.useState<Busy>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [standing, setStanding] = React.useState<MetaStanding | null>(null);
  const [metaError, setMetaError] = React.useState<string | null>(null);
  const [forecast, setForecast] = React.useState<Forecast | null>(null);
  const [forecastError, setForecastError] = React.useState<string | null>(null);

  const readStanding = React.useCallback(
    () =>
      satoslimWhatsAppCall<{ reorder?: MetaStanding }>("template")
        .then((json) => setStanding(json.reorder ?? null))
        .catch((caught: unknown) => setMetaError(readFailureMessage(caught, String(caught)))),
    [],
  );
  const readForecast = React.useCallback(
    () =>
      satoslimWhatsAppCall<Forecast>("reorder")
        .then((json) => {
          setForecast(json);
          setForecastError(null);
        })
        .catch((caught: unknown) => setForecastError(readFailureMessage(caught, String(caught)))),
    [],
  );
  React.useEffect(() => {
    void readStanding();
    void readForecast();
  }, [readForecast, readStanding]);

  /** One press: the server's own settings come back, and its own sentence when it refuses. */
  async function press(which: Exclude<Busy, null>, path: string, body: Record<string, unknown>, done: string, after?: () => Promise<void>) {
    setBusy(which);
    setError(null);
    setNotice(null);
    try {
      const json = await satoslimWhatsAppCall<{ settings?: SatoslimSettings }>(path, { body });
      if (json.settings) {
        setSettings(json.settings);
        setCap(String(json.settings.reorderDailyCap));
      }
      setNotice(done);
      await after?.();
    } catch (caught) {
      setError(saveFailureMessage(caught, String(caught)));
    } finally {
      setBusy(null);
    }
  }

  const published = settings.addressFormId !== null && settings.addressFormName === SATOSLIM_ADDRESS_FORM_NAME;

  async function toggleReorder(next: boolean) {
    if (
      next &&
      !(await askConfirm(`Turn the reorder reminder ON? A buyer who confirmed gets ONE paid message shortly before the boxes run out, at most ${settings.reorderDailyCap} a day, between 10:00 and 21:00 only.`, {
        confirmLabel: "Turn on",
        title: "The reorder reminder",
      }))
    )
      return;
    await press(
      "reorder",
      "settings",
      { reorderEnabled: next },
      next ? "The reorder reminder is ON. It starts once Meta has approved its message." : "The reorder reminder is OFF. Nobody is reminded to order again.",
    );
  }

  const wantedCap = Number(cap);
  const capFits = Number.isInteger(wantedCap) && wantedCap >= 1 && wantedCap <= SATOSLIM_REORDER_CAP_MAX;

  return (
    <SatoslimPanel title="The address form and the reorder reminder" description="Two extras, each with its own switch. Both are off until you turn them on.">
      <div className="space-y-5 p-4 sm:p-5">
        {error ? (
          <AdminCallout tone="danger">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="break-words">{error}</span>
          </AdminCallout>
        ) : null}
        {notice ? (
          <AdminCallout tone="success">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="break-words">{notice}</span>
          </AdminCallout>
        ) : null}

        <CheckTile
          checked={settings.addressFormEnabled}
          onChange={(next) =>
            void press(
              "form",
              "settings",
              { addressFormEnabled: next },
              next
                ? published
                  ? "The address form is ON. The next buyer who must change the address gets it."
                  : "The switch is ON. Publish the form below: until then the buyer types the address, as before."
                : "The address form is OFF. The buyer types the address, as before.",
            )
          }
        >
          <span className="min-w-0 text-sm">
            <span className="block font-bold text-slate-900">{settings.addressFormEnabled ? "Address form ON" : "Address form OFF — the buyer types the address"}</span>
            <span className="block text-slate-600">
              A buyer who presses Change, or writes that the address is wrong, gets a small form inside the chat: governorate, area, street and building, landmark. It is free. The new address goes to the order on Easy Orders as a private note and stands beside the typed one in the orders export.
            </span>
            <span className="mt-1 block break-words text-slate-700">{published ? "The form is published on Meta." : "The form is not published yet."}</span>
          </span>
          {busy === "form" ? <Loader2 className="ml-auto h-4 w-4 shrink-0 animate-spin" /> : null}
        </CheckTile>
        {published ? null : (
          <button className={phxButtonGhostClassName} disabled={busy !== null} onClick={() => void press("publish", "address-form", {}, "The address form is published on Meta.")} type="button">
            {busy === "publish" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            Publish the address form
          </button>
        )}

        <CheckTile checked={settings.reorderEnabled} onChange={(next) => void toggleReorder(next)}>
          <span className="min-w-0 text-sm">
            <span className="block font-bold text-slate-900">{settings.reorderEnabled ? "Reorder reminder ON — one message before the boxes run out" : "Reorder reminder OFF — nobody is reminded to order again"}</span>
            <span className="block text-slate-600">
              One paid message for each confirmed order, 15 days a box after the buyer confirmed. Never to a buyer who cancelled, returned, ordered again, was told not to take it, wrote about a side effect or asked for no more messages. It needs the main switch on too.
            </span>
            <span className="mt-1 block break-words text-slate-700">{forecastWords(forecast, forecastError)}</span>
            <span className="mt-1 block text-slate-700">WhatsApp may refuse a marketing message for a food supplement.</span>
            <span className="mt-1 block break-words text-slate-700">{`Its message with Meta: ${standingWords(standing, metaError)}`}</span>
          </span>
          {busy === "reorder" ? <Loader2 className="ml-auto h-4 w-4 shrink-0 animate-spin" /> : null}
        </CheckTile>

        <div className="border border-slate-200 p-4">
          <p className="text-sm font-bold text-slate-900">What the buyer reads</p>
          <p className="mt-1 whitespace-pre-line break-words text-sm text-slate-700" dir="rtl">
            {SATOSLIM_REORDER_TEMPLATE.body}
          </p>
          <p className="mt-2 break-words text-sm text-slate-600">
            Two buttons under it: <bdi>{SATOSLIM_REORDER_TEMPLATE.buttons.again}</bdi> and <bdi>{SATOSLIM_REORDER_TEMPLATE.buttons.stop}</bdi>. {"{{1}}"} is the buyer&rsquo;s first name.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <FormField hint={`From 1 to ${SATOSLIM_REORDER_CAP_MAX}. Reminders also stop once 150 chats were started in 24 hours, so the order confirmations always go.`} htmlFor="satoslim-reorder-cap" label="Most reminders in one day">
            <input className={phxFieldClassName} id="satoslim-reorder-cap" inputMode="numeric" onChange={(event) => setCap(event.target.value)} value={cap} />
          </FormField>
          <button
            className={phxButtonPrimaryClassName}
            disabled={busy !== null || !capFits || wantedCap === settings.reorderDailyCap}
            onClick={() => void press("cap", "settings", { reorderDailyCap: wantedCap }, "The daily limit is saved.", readForecast)}
            type="button"
          >
            {busy === "cap" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Save the limit
          </button>
        </div>
        {standing && SUBMITTABLE.has(standing.status) ? (
          <button className={phxButtonGhostClassName} disabled={busy !== null} onClick={() => void press("submit", "template", { which: "reorder" }, "Submitted to Meta for review.", readStanding)} type="button">
            {busy === "submit" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            Submit the reorder reminder to Meta
          </button>
        ) : null}
      </div>
    </SatoslimPanel>
  );
}
