"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";

import { AdminCallout } from "@/components/admin/admin-design-system";
import { SatoslimPanel } from "@/components/admin/satoslim/satoslim-panel";
import { askConfirm } from "@/components/ui/ask";
import { CheckTile, FormField } from "@/components/ui/form-kit";
import { phxButtonPrimaryClassName, phxFieldClassName } from "@/components/ui/form-tokens";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import { SATOSLIM_REORDER_COST_USD, SATOSLIM_REORDER_TEMPLATE } from "@/lib/satoslim-orders/whatsapp/reorder-shape";
import { SATOSLIM_REORDER_CAP_MAX, type SatoslimSettings } from "@/lib/satoslim-orders/whatsapp/rules";

import { EarlierBuyersTile, PaidMessageWords, SubmitToMetaButton } from "./satoslim-earlier-buyers-tile";
import { satoslimWhatsAppCall } from "./satoslim-whatsapp-api";
import { standingWords, type MetaStanding } from "./satoslim-whatsapp-template-words";

type Forecast = { buyers: number; cap: number; costUsd: number; earlierWaiting: number };
type Busy = null | "form" | "reorder" | "earlier" | "submit" | "cap";

function forecastWords(forecast: Forecast | null, error: string | null): string {
  if (error) return `The buyers due a reminder could not be counted: ${error}`;
  if (!forecast) return "Counting the buyers due a reminder.";
  const buyers = forecast.buyers === 1 ? "1 buyer" : `${forecast.buyers.toLocaleString("en-US")} buyers`;
  return `Next 30 days: about ${buyers}, about $${forecast.costUsd.toFixed(2)} (${SATOSLIM_REORDER_COST_USD} US dollars each). Counted from the buyers who have confirmed so far; new ones add to it.`;
}

/** The address page, the reorder reminder (owner, 31 Dec 2026) and the message to earlier buyers (1 Jan 2027): a switch each, all off at first. */
export function SatoslimWhatsAppExtrasPanel({ initialSettings }: { initialSettings: SatoslimSettings }) {
  const [settings, setSettings] = React.useState(initialSettings);
  const [cap, setCap] = React.useState(String(initialSettings.reorderDailyCap));
  const [busy, setBusy] = React.useState<Busy>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [standing, setStanding] = React.useState<MetaStanding | null>(null);
  const [earlierStanding, setEarlierStanding] = React.useState<MetaStanding | null>(null);
  const [metaError, setMetaError] = React.useState<string | null>(null);
  const [forecast, setForecast] = React.useState<Forecast | null>(null);
  const [forecastError, setForecastError] = React.useState<string | null>(null);

  const readStanding = React.useCallback(
    () =>
      satoslimWhatsAppCall<{ earlier?: MetaStanding; reorder?: MetaStanding }>("template")
        .then((json) => {
          setStanding(json.reorder ?? null);
          setEarlierStanding(json.earlier ?? null);
        })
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
    <SatoslimPanel title="The address page, the reorder reminder and earlier buyers" description="Three extras, each with its own switch. All are off until you turn them on.">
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
              next ? "The address page is ON. The next buyer who must change the address gets its button." : "The address page is OFF. The buyer types the address, as before, and the pages already sent are closed.",
            )
          }
        >
          <span className="min-w-0 text-sm">
            <span className="block font-bold text-slate-900">{settings.addressFormEnabled ? "Address page ON" : "Address page OFF — the buyer types the address"}</span>
            <span className="block text-slate-600">
              A buyer who presses Change, or writes that the address is wrong, gets a button in the chat that opens our own page: governorate, area, street and building, landmark. It is free, works for one day and is answered once. The new address goes to the order on Easy Orders as a private note and stands beside the typed one in the orders export.
            </span>
          </span>
          {busy === "form" ? <Loader2 className="ml-auto h-4 w-4 shrink-0 animate-spin" /> : null}
        </CheckTile>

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

        <PaidMessageWords body={SATOSLIM_REORDER_TEMPLATE.body} title="What the buyer reads before the boxes run out" />

        <EarlierBuyersTile
          cap={settings.reorderDailyCap}
          countError={forecastError}
          metaError={metaError}
          on={settings.earlierEnabled}
          onToggle={(next) =>
            void press(
              "earlier",
              "settings",
              { earlierEnabled: next },
              next ? "The message to earlier buyers is ON. It starts once Meta has approved it." : "The message to earlier buyers is OFF. Nobody of months ago is written to.",
            )
          }
          saving={busy === "earlier"}
          standing={earlierStanding}
          waiting={forecast?.earlierWaiting ?? null}
        />

        <div className="flex flex-wrap items-end gap-3">
          <FormField hint={`From 1 to ${SATOSLIM_REORDER_CAP_MAX}. Both messages also stop once 150 chats were started in 24 hours, so the order confirmations always go.`} htmlFor="satoslim-reorder-cap" label="Most of these messages in one day">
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
        <div className="flex flex-wrap gap-3">
          {([["reorder", standing, "Submit the reorder reminder to Meta"], ["earlier", earlierStanding, "Submit the message to earlier buyers to Meta"]] as const).map(([which, its, label]) => (
            <SubmitToMetaButton busy={busy !== null} key={which} label={label} onPress={() => void press("submit", "template", { which }, "Submitted to Meta for review.", readStanding)} standing={its} submitting={busy === "submit"} />
          ))}
        </div>
      </div>
    </SatoslimPanel>
  );
}
