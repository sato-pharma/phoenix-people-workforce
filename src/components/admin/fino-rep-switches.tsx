"use client";

import { useState } from "react";

import { phxButtonGhostClassName, phxFieldClassName, phxFormErrorClassName, phxFormPanelClassName } from "@/components/ui/form-tokens";
import { Switch } from "@/components/ui/switch";
import type { FinoRep } from "@/lib/fino/asked-shape";
import { countOf } from "@/lib/i18n/format";

/** Fino on or off for each medical rep, saved on the press. The route checks who is pressing. */
export function FinoRepSwitches({ reps }: { reps: FinoRep[] }) {
  const [on, setOn] = useState<ReadonlyMap<string, boolean>>(() => new Map(reps.map((rep) => [rep.hrId, rep.on])));
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState("");
  const [failed, setFailed] = useState<string | null>(null);
  const isOn = (rep: FinoRep) => on.get(rep.hrId) ?? rep.on;
  const off = reps.filter((rep) => !isOn(rep));

  const put = (hrId: string, value: boolean) => setOn((now) => new Map(now).set(hrId, value));
  async function press(rep: FinoRep, value: boolean) {
    if (saving.has(rep.hrId)) return;
    setFailed(null);
    setSaving((now) => new Set(now).add(rep.hrId));
    put(rep.hrId, value);
    try {
      const response = await fetch("/api/admin/fino-switch", {
        body: JSON.stringify({ hrId: rep.hrId, on: value }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!response.ok) throw new Error(String(response.status));
    } catch {
      put(rep.hrId, !value);
      setFailed(`Fino was not turned ${value ? "on" : "off"} for ${rep.name}. Please try again.`);
    } finally {
      setSaving((now) => {
        const next = new Set(now);
        next.delete(rep.hrId);
        return next;
      });
    }
  }

  const words = find.trim().toLowerCase();
  const shown = words ? reps.filter((rep) => `${rep.name} ${rep.area ?? ""}`.toLowerCase().includes(words)) : reps;
  return (
    <section aria-label="Fino for each rep" className={phxFormPanelClassName}>
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-slate-900">Fino for each rep</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {off.length ? `On for ${reps.length - off.length} of ${countOf(reps.length, "rep")}. Off for ${off.map((rep) => rep.name).join(", ")}.` : `On for all ${countOf(reps.length, "rep")}.`}
          </p>
        </div>
        <button aria-controls="fino-reps" aria-expanded={open} className={phxButtonGhostClassName} onClick={() => setOpen(!open)} type="button">
          {open ? "Hide the reps" : "Turn on or off"}
        </button>
      </div>
      {failed ? (
        <p className={`${phxFormErrorClassName} mx-4 mb-4`} role="alert">
          {failed}
        </p>
      ) : null}
      {open ? (
        <div className="@container border-t border-slate-200 p-4" id="fino-reps">
          <input aria-label="Find a rep" className={`${phxFieldClassName} max-w-sm`} onChange={(event) => setFind(event.target.value)} placeholder="Find a rep or an area" type="search" value={find} />
          {shown.length ? (
            <ul className="mt-3 grid grid-cols-1 gap-x-6 @[40rem]:grid-cols-2 @[64rem]:grid-cols-3">
              {shown.map((rep) => (
                <li className="flex min-h-12 items-center justify-between gap-3 border-b border-slate-100 py-2" key={rep.hrId}>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-slate-900">{rep.name}</span>
                    {rep.area ? <span className="block text-xs text-slate-500">{rep.area}</span> : null}
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span aria-hidden="true" className="text-xs font-semibold text-slate-600">
                      {isOn(rep) ? "On" : "Off"}
                    </span>
                    <Switch checked={isOn(rep)} label={`Fino for ${rep.name}`} onChange={(value) => void press(rep, value)} />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-slate-600">No rep matches these words.</p>
          )}
        </div>
      ) : null}
    </section>
  );
}
