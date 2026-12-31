"use client";

// REP DEVELOPMENT — THE SETTINGS TAB (owner, 9 Dec 2026: "make a settings tab to control such rules";
// "setting page for administrator and [the Training Manager]"). The Training Manager and the Super Admin change four
// rules here, and nobody else is sent the tab:
//
//   the days that make a field coaching visit overdue
//   the channels a reminder travels on, and whether the weekly list goes out
//   each line's focus products and the share of sales value they should reach
//   the pharmacy visits a working day asks for
//
// The rules are read when the tab is first opened and saved whole in one press. The server decides
// again who may read or save (service.ts, canChangeRepDevelopmentSettings) and refuses a rule that
// does not fit, in words shown here. A product is always shown by its NAME, never its code.

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { X } from "lucide-react";

import { ApprovalRoutes } from "@/components/approval-charts/approval-routes";
import { SurveyPanel } from "@/components/coaching/skills-survey/skills-survey-parts";
import {
  CheckTile,
  FormActions,
  FormError,
  FormField,
  phxButtonGhostClassName,
  phxButtonPrimaryClassName,
  phxFieldClassName,
} from "@/components/ui/form-kit";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { APPROVAL_CHART_TAB } from "@/lib/approval-charts/tabs";
import type { RepDevelopmentSettingsView } from "@/lib/coaching/rep-development/service";
import {
  COACHING_OVERDUE_DAYS_MAX,
  COACHING_OVERDUE_DAYS_MIN,
  FOCUS_PRODUCTS_MAX,
  PHARMACY_CALLS_PER_DAY_MAX,
  repDevelopmentLines,
  type RepDevelopmentLineCode,
  type RepDevelopmentSettings,
} from "@/lib/coaching/rep-development/settings";
import { appraisalKpis, fieldCoachingTitle, repDevelopmentTabs } from "@/lib/coaching/rep-development/vocabulary";
import { saveFailureMessage } from "@/lib/http/connection-words";
import { replyMessage } from "@/lib/http/reply-words";

import { FieldCoachingBoard } from "./field-coaching-board";
import { RailNote, formatSignedDay } from "./rep-development-parts";

const SETTINGS_API = "/api/coaching/rep-development/settings";

// ─── The views of the list page ───────────────────────────────────────────────
// Which one is open is the address's own #board, #settings or #approvals, so a tab is a link: it can be shared, the
// browser's Back leaves it, and nothing is asked of the server to switch.

const SETTINGS_HASH = "#settings";
const BOARD_HASH = "#board";
const APPROVALS_HASH = "#approvals";

function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

const viewTabClassName = "relative px-4 py-2 text-phx-xs font-black uppercase tracking-wide transition";

/**
 * The list page with its tabs: the list; the Field coaching board for the Training Manager and the
 * managers above the District Managers (owner, 13 Dec 2026); and the Settings for the Training
 * Manager and the Super Admin. A tab's panel is read only when it is opened. Everyone who opens the list
 * also gets the chart of how a report is signed (owner, 25 Dec 2026).
 */
export function RepDevelopmentViews({
  children,
  board = false,
  settings = false,
}: {
  children: ReactNode;
  /** The Field coaching tab (canOpenFieldCoachingBoard). */
  board?: boolean;
  /** The Settings tab (canChangeRepDevelopmentSettings). */
  settings?: boolean;
}) {
  const hash = useSyncExternalStore(
    subscribeToHash,
    () => window.location.hash,
    () => "",
  );
  const view = settings && hash === SETTINGS_HASH ? "settings" : board && hash === BOARD_HASH ? "board" : hash === APPROVALS_HASH ? "approvals" : "list";
  const tab = (label: string, href: string, active: boolean) => (
    <a
      aria-current={active ? "page" : undefined}
      className={`${viewTabClassName} ${active ? "bg-orange-50 text-slate-900" : "text-slate-500 hover:bg-slate-50 hover:text-slate-800"}`}
      href={href}
    >
      {active ? <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] bg-orange-500" /> : null}
      {label}
    </a>
  );
  return (
    <div className="min-w-0 space-y-4">
      <nav aria-label="Rep Development" className="flex min-w-0 flex-wrap items-stretch border border-slate-200 bg-white">
        {tab("Medical Representatives", "#list", view === "list")}
        {board ? tab("Field coaching", BOARD_HASH, view === "board") : null}
        {settings ? tab("Settings", SETTINGS_HASH, view === "settings") : null}
        {tab(APPROVAL_CHART_TAB.coaching, APPROVALS_HASH, view === "approvals")}
      </nav>
      {view === "settings" ? (
        <RepDevelopmentSettingsPanel />
      ) : view === "board" ? (
        <FieldCoachingBoard />
      ) : view === "approvals" ? (
        <ApprovalRoutes chart="coaching" />
      ) : (
        children
      )}
    </div>
  );
}

type SettingsRead = { view: RepDevelopmentSettingsView } | { problem: string };

async function readSettings(): Promise<SettingsRead> {
  try {
    const response = await fetch(SETTINGS_API, { cache: "no-store" });
    const body = (await response.json().catch(() => ({}))) as { data?: RepDevelopmentSettingsView; error?: string };
    if (!response.ok || !body.data) return { problem: body.error ?? "The settings could not be read." };
    return { view: body.data };
  } catch {
    return { problem: "The settings could not be read. Please try again." };
  }
}

/** What is being typed: numbers stay text until they are saved, so an empty box stays empty. */
type Draft = {
  overdueDays: string;
  pharmacyCallsPerDay: string;
  reminders: RepDevelopmentSettings["reminders"];
  focus: Record<RepDevelopmentLineCode, { productCodes: string[]; targetSharePct: string }>;
};

function numberText(value: number | null): string {
  return value === null ? "" : String(value);
}

function draftFrom(settings: RepDevelopmentSettings): Draft {
  const focus = {} as Draft["focus"];
  for (const line of repDevelopmentLines) {
    const measure = settings.focusProducts[line.code];
    focus[line.code] = { productCodes: [...measure.productCodes], targetSharePct: numberText(measure.targetSharePct) };
  }
  return {
    focus,
    overdueDays: numberText(settings.coachingOverdueDays),
    pharmacyCallsPerDay: numberText(settings.pharmacyCallsPerDay),
    reminders: { ...settings.reminders },
  };
}

/** The draft as the server reads it. A number is sent as typed, so the server can refuse it in words. */
function settingsFrom(draft: Draft) {
  const focusProducts = {} as Record<RepDevelopmentLineCode, { productCodes: string[]; targetSharePct: string | null }>;
  for (const line of repDevelopmentLines) {
    const entry = draft.focus[line.code];
    focusProducts[line.code] = { productCodes: entry.productCodes, targetSharePct: entry.targetSharePct.trim() || null };
  }
  return {
    coachingOverdueDays: draft.overdueDays.trim() || null,
    focusProducts,
    pharmacyCallsPerDay: draft.pharmacyCallsPerDay.trim() || null,
    reminders: draft.reminders,
  };
}

function kpiName(key: string): string {
  return appraisalKpis.find((kpi) => kpi.key === key)?.name ?? key;
}

function SectionHeading({ children }: { children: string }) {
  return (
    <h3 className="flex items-center gap-2 text-phx-xs font-black uppercase tracking-[0.14em] text-slate-900">
      <span aria-hidden className="h-3 w-1 shrink-0 bg-orange-500" />
      <span className="break-words">{children}</span>
    </h3>
  );
}

export function RepDevelopmentSettingsPanel() {
  const [view, setView] = useState<RepDevelopmentSettingsView | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const show = (read: SettingsRead) => {
    if ("problem" in read) {
      setLoadError(read.problem);
      return;
    }
    setLoadError(null);
    setView(read.view);
    setDraft(draftFrom(read.view.settings));
  };

  useEffect(() => {
    let open = true;
    void readSettings().then((read) => {
      if (open) show(read);
    });
    return () => {
      open = false;
    };
  }, []);

  if (loadError) {
    return (
      <SurveyPanel title="Settings">
        <FormError>{loadError}</FormError>
        <button className={`${phxButtonGhostClassName} mt-3`} onClick={() => void readSettings().then(show)} type="button">
          Try again
        </button>
      </SurveyPanel>
    );
  }
  if (!view || !draft) {
    return (
      <SurveyPanel title="Settings">
        <p aria-live="polite" className="text-sm text-slate-600">
          Reading the settings.
        </p>
      </SurveyPanel>
    );
  }

  const change = (patch: Partial<Draft>) => {
    setSaved(false);
    setDraft({ ...draft, ...patch });
  };
  const changeFocus = (line: RepDevelopmentLineCode, patch: Partial<Draft["focus"][RepDevelopmentLineCode]>) =>
    change({ focus: { ...draft.focus, [line]: { ...draft.focus[line], ...patch } } });
  const changeReminder = (key: keyof Draft["reminders"], next: boolean) => change({ reminders: { ...draft.reminders, [key]: next } });

  const save = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const response = await fetch(SETTINGS_API, {
        body: JSON.stringify({ settings: settingsFrom(draft) }),
        headers: { "Content-Type": "application/json" },
        method: "PUT",
      });
      const body = (await response.json().catch(() => ({}))) as { data?: RepDevelopmentSettingsView; error?: string };
      if (!response.ok || !body.data) throw new Error(replyMessage(body, "The settings could not be saved."));
      setView(body.data);
      setDraft(draftFrom(body.data.settings));
      setSaved(true);
    } catch (cause) {
      setError(saveFailureMessage(cause, "The settings could not be saved. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  const anyChannel = draft.reminders.bell || draft.reminders.telegram || draft.reminders.email;

  return (
    <SurveyPanel
      lead="The rules Rep Development works by. Only the Training Manager and the Administrator see this tab, and a change applies from the moment it is saved."
      title="Settings"
    >
      <div className="@container min-w-0 space-y-6">
        <p className="text-sm text-slate-600">
          {view.updatedAt
            ? `Last saved ${formatSignedDay(view.updatedAt)}${view.updatedByName ? ` by ${view.updatedByName}` : ""}.`
            : "Not saved yet: these are the starting rules."}
        </p>

        <section className="min-w-0 space-y-3">
          <SectionHeading>{`Overdue ${fieldCoachingTitle}`}</SectionHeading>
          <div className="grid grid-cols-1 gap-3 @min-[620px]:grid-cols-2">
            <FormField
              hint={`A Medical Representative with no field coaching visit for more than this many days is marked overdue on the list, and writing the next report becomes the District Manager's next step. ${COACHING_OVERDUE_DAYS_MIN} to ${COACHING_OVERDUE_DAYS_MAX}. Leave it empty for no overdue mark.`}
              htmlFor="rep-development-overdue-days"
              label="Days without a field coaching visit"
            >
              <input
                className={phxFieldClassName}
                id="rep-development-overdue-days"
                inputMode="numeric"
                onChange={(event) => change({ overdueDays: event.target.value })}
                placeholder="No overdue mark"
                type="text"
                value={draft.overdueDays}
              />
            </FormField>
          </div>
        </section>

        <section className="min-w-0 space-y-3">
          <SectionHeading>Reminders</SectionHeading>
          <p className="text-sm leading-6 text-slate-600">
            A District Manager is told when a step is waiting on that manager. The Training Manager is told when a Medical Representative
            acknowledges a {fieldCoachingTitle}.
            {view.canSetAppraisalRules ? " The Administrator is told when an appraisal is shared and waits for the HR / L&D signature." : ""} A Medical Representative is told nothing until Rep Development is opened to the reps. A notice
            names the rep, the form and the step, never a score or a comment.
          </p>
          <div className="grid grid-cols-1 gap-2 @min-[620px]:grid-cols-3">
            <CheckTile checked={draft.reminders.bell} onChange={(next) => changeReminder("bell", next)}>
              Bell in Phoenix
            </CheckTile>
            <CheckTile checked={draft.reminders.telegram} onChange={(next) => changeReminder("telegram", next)}>
              Telegram
            </CheckTile>
            <CheckTile checked={draft.reminders.email} onChange={(next) => changeReminder("email", next)}>
              Email
            </CheckTile>
          </div>
          <CheckTile checked={draft.reminders.weeklyDigest} onChange={(next) => changeReminder("weeklyDigest", next)}>
            Send the weekly list: every Saturday morning, each District Manager receives what is waiting on that manager
            {view.canSetAppraisalRules ? ", and the Administrator the appraisals to sign" : ""}
          </CheckTile>
          {!anyChannel ? <RailNote tone="orange">All three channels are off: nothing is sent, the weekly list included.</RailNote> : null}
        </section>

        {/* The two measures that only score the appraisal: shown to whoever the appraisal is open to (service.ts). */}
        {view.canSetAppraisalRules ? (
          <section className="min-w-0 space-y-3">
            <SectionHeading>{`Focus products · ${kpiName("focus_products_share")}`}</SectionHeading>
            <p className="text-sm leading-6 text-slate-600">
              For each line, choose its focus products and the share of a rep&apos;s sales value they should reach. The {repDevelopmentTabs.appraisal}
              {" "}then scores this KPI from the published Monthly Closing. A line left empty stays &ldquo;Not scored yet&rdquo;. An appraisal
              keeps the products it was read with until its sales are read again.
            </p>
            <div className="grid grid-cols-1 gap-3 @min-[900px]:grid-cols-3">
              {view.lines.map((line) => {
                const entry = draft.focus[line.code];
                const chosen = new Set(entry.productCodes);
                const nameOf = new Map(line.products.map((product) => [product.code, product.name]));
                const offered = line.products.filter((product) => !chosen.has(product.code));
                const full = entry.productCodes.length >= FOCUS_PRODUCTS_MAX;
                return (
                  <div className="min-w-0 space-y-3 border border-slate-200 bg-white p-3" key={line.code}>
                    <p className="break-words text-sm font-black text-slate-900">{line.name}</p>
                    {entry.productCodes.length === 0 ? (
                      <p className="text-xs text-slate-500">No focus product chosen.</p>
                    ) : (
                      <ul className="space-y-1">
                        {entry.productCodes.map((code) => {
                          const name = nameOf.get(code) ?? "A product no longer on the list";
                          return (
                            <li className="flex items-start justify-between gap-2 border border-slate-200 px-2 py-1.5 text-xs" key={code}>
                              <span className="min-w-0 break-words font-bold text-slate-900">{name}</span>
                              <button
                                aria-label={`Remove ${name} from ${line.name}`}
                                className="shrink-0 text-slate-500 transition hover:text-rose-700"
                                onClick={() => changeFocus(line.code, { productCodes: entry.productCodes.filter((item) => item !== code) })}
                                type="button"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    <FormField hint={full ? `A line holds up to ${FOCUS_PRODUCTS_MAX} focus products.` : undefined} label="Add a focus product">
                      <SearchableSelect
                        aria-label={`Add a focus product to ${line.name}`}
                        className="w-full"
                        disabled={full || offered.length === 0}
                        onValueChange={(code) => {
                          if (code && !chosen.has(code)) changeFocus(line.code, { productCodes: [...entry.productCodes, code] });
                        }}
                        placeholder={offered.length === 0 ? "Every product is chosen" : "Search by product name"}
                        value=""
                      >
                        <option value="">{offered.length === 0 ? "Every product is chosen" : "Search by product name"}</option>
                        {offered.map((product) => (
                          <option key={product.code} value={product.code}>
                            {product.name}
                          </option>
                        ))}
                      </SearchableSelect>
                    </FormField>
                    <FormField
                      hint="Percent of the rep's sales value, 1 to 100."
                      htmlFor={`rep-development-focus-share-${line.code}`}
                      label="Target share"
                    >
                      <input
                        className={phxFieldClassName}
                        id={`rep-development-focus-share-${line.code}`}
                        inputMode="decimal"
                        onChange={(event) => changeFocus(line.code, { targetSharePct: event.target.value })}
                        placeholder="Not set"
                        type="text"
                        value={entry.targetSharePct}
                      />
                    </FormField>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        {view.canSetAppraisalRules ? (
          <section className="min-w-0 space-y-3">
            <SectionHeading>{`Pharmacy visits · ${kpiName("pharmacy_coverage")}`}</SectionHeading>
            <div className="grid grid-cols-1 gap-3 @min-[620px]:grid-cols-2">
              <FormField
                hint={`The pharmacy visits a working day asks of a Medical Representative, up to ${PHARMACY_CALLS_PER_DAY_MAX}. The appraisal scores the rep's pharmacy visits against it over the rep's own working days. Leave it empty and the KPI stays "Not scored yet". Stock checks are not measured.`}
                htmlFor="rep-development-pharmacy-calls"
                label="Pharmacy visits a working day"
              >
                <input
                  className={phxFieldClassName}
                  id="rep-development-pharmacy-calls"
                  inputMode="decimal"
                  onChange={(event) => change({ pharmacyCallsPerDay: event.target.value })}
                  placeholder="Not set"
                  type="text"
                  value={draft.pharmacyCallsPerDay}
                />
              </FormField>
            </div>
          </section>
        ) : null}

        <FormError>{error}</FormError>
        {saved ? <RailNote tone="emerald">Settings saved.</RailNote> : null}
        <FormActions
          right={
            <button className={phxButtonPrimaryClassName} disabled={saving} onClick={() => void save()} type="button">
              {saving ? "Saving" : "Save settings"}
            </button>
          }
        />
      </div>
    </SurveyPanel>
  );
}
