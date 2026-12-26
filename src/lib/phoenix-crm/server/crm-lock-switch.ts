/**
 * The switch for Phoenix CRM's fingerprint lock, on the Settings tab (owner, 26 Dec 2026: "A switch only you see in Phoenix
 * CRM Settings: off, chosen reps or everyone").
 *
 * 🔴 IT IS HIS OWN PRESS. The lock ships off, and nobody else reaches either function: both ask `assertSettingsWriter`.
 *
 * 🔴 WHAT IT SHOWS IS WHAT THE DATABASE HOLDS THIS MOMENT, never the 30-second copy the rest of the module reads: a switch
 * that says "off" while reps are being asked is worse than none.
 *
 * It tells nobody. Turning it off forgets nothing: the ticks, the people he let in and every key stay as they are.
 *
 * Account: docs/phoenix-crm-lock.md, "Switching it on".
 */

import { validationError } from "@/lib/http/api-errors";
import { CRM_LOCK_MODES, crmLockSwitchProblem, type CrmLockRep, type CrmLockSwitchView } from "@/lib/phoenix-crm/lock-rules";
import { personKey, territoryName } from "@/lib/phoenix-crm/scope";
import { assertSettingsWriter, type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { readCrmLockSettingsNow, saveCrmLockSettings } from "@/lib/phoenix-crm/server/settings";

/** Everybody who holds a territory, once each, with every territory of theirs: a handover seat has two people, one person can hold two seats. */
function territoriesByPerson(viewer: PhoenixCrmViewer): Map<string, string[]> {
  const people = new Map<string, string[]>();
  for (const seat of viewer.org.territoryHolders) {
    const hrId = personKey(seat.occupantHrId);
    if (hrId) people.set(hrId, [...(people.get(hrId) ?? []), territoryName(seat)]);
  }
  return people;
}

export async function loadCrmLockSwitch(viewer: PhoenixCrmViewer): Promise<CrmLockSwitchView> {
  assertSettingsWriter(viewer);
  const people = territoriesByPerson(viewer);
  const [lock, names] = await Promise.all([readCrmLockSettingsNow(), loadPeopleNames(people.keys())]);
  const reps: CrmLockRep[] = [...people].map(([hrId, territories]) => ({
    hrId,
    name: nameOf(names, hrId),
    territory: territories.join(", "),
    named: lock.named.includes(hrId),
    letIn: lock.exempt.includes(hrId),
  }));
  reps.sort((left, right) => left.name.localeCompare(right.name, "en") || left.hrId.localeCompare(right.hrId, "en"));
  return { mode: lock.mode, reps };
}

export async function saveCrmLockSwitch(viewer: PhoenixCrmViewer, body: Record<string, unknown>): Promise<void> {
  assertSettingsWriter(viewer);
  const mode = CRM_LOCK_MODES.find((entry) => entry === body.mode);
  if (!mode) throw validationError("Reload the page and try again.");
  if (mode !== "named") {
    // The ticks stay as they were, so "chosen reps" comes back as he left it.
    await saveCrmLockSettings(viewer.hrId, { mode });
    return;
  }
  const ticked = Array.isArray(body.named) ? body.named.map((entry) => personKey(typeof entry === "string" ? entry : null)) : [];
  const named = [...new Set(ticked.filter((entry): entry is string => entry !== null))].sort();
  const { exempt } = await readCrmLockSettingsNow();
  const reps = [...territoriesByPerson(viewer).keys()].map((hrId) => ({ hrId }));
  const problem = crmLockSwitchProblem({ mode, named, exempt }, reps);
  if (problem) throw validationError(problem);
  await saveCrmLockSettings(viewer.hrId, { mode, named });
}
