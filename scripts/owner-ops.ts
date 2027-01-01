// scripts/owner-ops.ts
// ---------------------------------------------------------------------------
// THE OWNER'S DESK JOBS, DONE FROM THE APP'S OWN CODE — never through a screen, his Chrome or the
// spare laptop's dev server (owner, 25 Nov 2026; memory note
// `when-he-says-do-it-claude-does-it-from-the-code`; recipes: docs/owner-operations-recipes.md).
//
// WHY A COMMITTED SCRIPT. Until 25 Nov 2026 these jobs were curl calls with dev-auth headers to the
// spare laptop's dev server, and they failed whenever its Wi-Fi dropped (22:44 that night). A scratch
// script that builds a Super Admin viewer was refused by Claude Code's safety check on 9 Oct 2026, so
// the durable form is this reviewed one.
//
// WHAT IT DOES, PER JOB — the same function the route handler calls, nothing written by hand:
//   link-doctor   createMarketingValidationRecord   (POST /api/marketing-requests/validation)
//   merge-venues  mergeMarketingVenue               (POST /api/marketing-requests/venue-merge)
//   merge-customers mergeMarketingCustomers         (POST /api/marketing-requests/customer-merge)
//                 The screen's merge asks "are you sure?" in a browser OK box, which the app's browser
//                 pane closes unanswered, so the press never reached the server (26 Nov 2026). The owner's
//                 word in chat is the decision; this sends it through the same function and its refusals.
//   finish-crm-proof completeCustomersFromCrmProof (the hourly marketing-list-check pass runs the same one)
//                 Completes a customer waiting on "Not Usable Yet" from his doctor's Phoenix CRM validation, as
//                 the customer's owner. First used 15 Dec 2026 for two of one rep's customers.
//   remove-customer-pharmacy removePharmacyFromMarketingCustomer (the Customer Check page's "Remove")
//                 Switches one pharmacy off one customer, with the reason in the link's notes and the audit.
//                 First used for the customers holding one pharmacy twice through two venue copies.
//   rename-marketing-customer updateMarketingCustomerDetails (the Customer Check page's name edit)
//                 The marketing request form keeps its own copy of a customer's name, so rename-crm-customer
//                 does not reach it. The speciality and phone on file are sent back as they are. First used
//                 24 Dec 2026 for a Nasr City account a rep had mistyped, on the owner's "Fix the spelling".
//   pin-pharmacy  the desk-entry pin: captured_latitude/longitude/at on marketing_pharmacies with
//                 evidence_status 'pending' (no shop photo). No route writes this; the 25 Nov pins were
//                 one hand UPDATE, so it is done here with that UPDATE's own guard (no pin yet) plus a
//                 live venue and a coordinate inside Egypt.
//   load-crm-list importListTemplate                (POST /api/phoenix-crm/list/template/import)
//                 The territory's own template is built (buildListTemplateFor, the download the SFE
//                 gets), the body's rows are written into it, and the filled sheet is handed to the
//                 upload's own function — so every check of that upload runs (the seat marker, the
//                 row rules, the database's same-name skip). Customers land "to validate" for the rep.
//   start-tablet-agent startPositionAgentOnTablet       (no screen calls it; nobody can open the app)
//                 Headwind's own runApp push to a tablet that already carries the position agent. The
//                 app has no icon, no notification and no screen, so nobody can start it by hand, and
//                 Android keeps an app that has never run in the stopped state where not even
//                 BOOT_COMPLETED reaches it: until something starts it once, the tablet says nothing to
//                 Phoenix. Refused when that tablet's own app list does not carry the agent.
//   tablet-agents / bind-tablet-agent / revoke-tablet-agent
//                 listPositionAgents · bindPositionAgent · revokePositionAgent (26 Nov 2026). The rep
//                 tablets' own Phoenix Position app enrols itself at a token door; nothing but the
//                 install's own id says which tablet it is, and no screen asks. These three list the
//                 installs, say which tablet one belongs to (stamping the fixes it already sent), and
//                 take one out of service — each through the same `company_devices / approve` check the
//                 Headwind routes use, and each audited.
//   match-app-version matchHeadwindVersionsToFiles     (no screen calls it; it was a hand-typed number)
//                 Reads the real versionName/versionCode out of the APK each of an app's Headwind
//                 version rows points at — by ranged requests, never an 81 MB download — and puts any
//                 row that disagrees with its own file back in place. A row claiming a build its file
//                 is not makes every tablet re-download that file at every check-in for ever, and the
//                 tablet server now re-fetches a floating app by itself, so the row can rot unwatched.
//                 Refuses when the file is a different package: that would hand the fleet another app.
//   lock-rep-tablets setHeadwindRestrictions / lockRepTablets   (owner, 26 Nov 2026: protect the tablet
//                 "without irritating the usage"). Puts the full rep lock set on all three rep sets of
//                 rules (3, 4, 5) — Wi-Fi off, aeroplane mode, the mobile network's settings, network
//                 reset, side-loading and force-stop — on top of the six they already carry, and says
//                 what each one costs the rep. It only ever ADDS. `no_install_apps` and `no_config_wifi`
//                 are refused by name, and mobile data is reported as what no Android lock can hold.
//   end-insurance-cover updateMedicalInsuranceMember (owner, 27 Nov 2026: "End the three resigned
//                 employees' insurance cover"). Ends each named employee's cover on the day and with the
//                 reason the Add/Remove screen gives; refuses anyone the screen does not list to remove.
//   reinstate-insurance-cover updateMedicalInsuranceMember action "reinstate" (owner, 27 Nov 2026: B-76
//                 was not on To remove because his cover was ended before Libano-Suisse was sent the deletion;
//                 his MCQ answer "Only bring back these three"). The register's own "Put back", for the employee's
//                 one ended row on the policy in force; refused when there is none or more than one.
//   sync-insurance-master syncEmployeeMasterFromMedicalInsurance   (owner, 27 Nov 2026: "synchronize from
//                 medical insurance module to employee master the needed data"). The Libano-Suisse card
//                 number goes onto the Employee Master; national ID, birth date, gender and mobile only where
//                 the master is blank. Differences are listed, never written. Each write names B-10 to the
//                 history log itself (it sets the actor headers), so this one is NOT unattributed.
//   file-hiring-documents attachHiringDocumentFiles   (POST /api/hiring-documents/files, Scan & Upload)
//                 (owner, 30 Nov 2026: "these are [PD-0043] hiring documents put them in her records").
//                 Files a joiner's photographed papers against her checklist, one polished A4 PDF per paper
//                 in colour, and ticks the paper submitted. A paper already on file is refused unless "add".
//   hiring-facts  saveHiringPackEmployeeFacts · saveHiringPackProfile   (PUT /api/hiring-pack/<hrId>[/facts])
//                 The facts read off those papers (Arabic name, insurance number, nationality, address,
//                 birthplace, education, the labour registration certificate), only the fields named; the
//                 Employee Master ones ride the same whole-record save (hiringFactsEmployeeMutation).
//   seat-in-building seatWaitingCustomersInVenue     (the Super Admin's door; Place checks' "Named on a timetable" calls it)
//                 Customers still waiting, with hours and no place, are seated in an approved building
//                 at its own point; the building's timetable is then read for each, and only the ones it
//                 NAMES are validated (phoenix_crm_settle_venue_timetable). It never validates by itself.
//   add-camera-boards addCameraBoardsToVenue   (owner, 22 Dec 2026, three photos of St. Mary's boards sent with no
//                 location: "validate those for [one rep,] CNS line and remove them then from camera
//                 reviews"). The boards become the building's own next timetable photos.
//   confirm-seated confirmSeatedCustomers         (Place checks' Approve, one per seat, for a customer the board
//                 could not validate). No comment, so the rep is sent none.
//   close-camera-items decideCameraItem "rejected" (Camera reviews' own Reject on a WAITING item: archived with the
//                 reason, nothing recorded; an item that recorded a visit or a place is refused here, because
//                 there the same press deletes what it recorded).
//   enter-missed-visits enterMissedVisit              (POST /api/phoenix-crm/missed-records, the day page's
//                 "Enter a missed record" panel; owner, 30 Nov 2026: "add those visits to ghoneim pedia alex
//                 records" — a rep's paper sheet). One single visit per row, entered as the rep's own, with no
//                 location (capture_source 'admin', "Entered by the Super Admin"). Every row is first checked
//                 against the panel's own form (loadMissedRecordForm): the customer on the list, not visited
//                 that day. The visit id is derived from seat, day and customer, so a re-run enters nothing twice.
//   replace-venue-codes replaceDirectOrderPharmacyCodes   (PUT /api/direct-orders/pharmacies/registry, the
//                 registry's code edit; owner, 6 Dec 2026: "exchange the EGD code with 1559824" on B-12's
//                 حمزة السيد اللبودي). The list given becomes the venue's whole code set; a venue merged away
//                 is refused (its codes live on the survivor). The proof reads the code rows back.
//   change-manager bulkUpdateEmployees([hrId], { managerHrId }, owner as actor)   (owner, 14 Dec 2026: the
//                 QPPV moved to report to the CEO). First the manager checks the Employee Master's save runs
//                 on a manager change (assertManagerAssignable: found, active, on the organogram, not the
//                 employee), then a PATCH of manager_hr_id alone, carrying x-phoenix-actor-* so
//                 employee_change_log names B-10 — the one job here whose history row is NOT unattributed.
//                 Leave and excuse requests still waiting on the OLD manager are listed, never moved.
//   record-resignation resignEmployeeAndOpenVacancy   (POST /api/employees/<hrId>/resign, Employee Master's
//                 Resign; owner, 17 Dec 2026: "I marked [PD-0013] as resignation and she is showing in the
//                 organogram" — the save had been refused by her own cancelled resignation's vacancy code).
//                 It stays submitted: review, approve and complete are his own presses. No notice is sent.
//   part-time     setEmployeeWorkHalf({ hrId, workHalf }, owner as actor)   (owner, 17 Dec 2026: "CN-0017
//                 GIZA CNS REP IS PART TIMER LIKE AI-0020 PART TIME PM ONLY", then "save the part-time change
//                 as an owner job"). No screen edits work_half. A PATCH of contract_type and work_half together,
//                 named to employee_change_log like change-manager. Half-day deductions already raised for the
//                 half the contract leaves out are listed, never decided.
//
// WHO IT ACTS AS. B-10, the owner, built the way a real signed-in request is: his live
// app_auth_users row (active, not a test account, role read strictly), his employee lifecycle gate,
// then createAccessContext({ source: "session" }) — so every domain check (assertMarketingControlAccess,
// assertMarketingOnBehalfAccess, the Super Admin decision rule) runs exactly as on the screen. The proof
// read opens the EMPLOYEE's own draft workspace the same way, as her.
//
//   restore-crm-validation restoreValidation (+ editCustomerName with --name)
//                 Place checks' "Approve it after all" (POST /api/phoenix-crm/validation-reviews/restore),
//                 then the Super Admin's name edit (POST /api/phoenix-crm/customer-name). First used
//                 5 Dec 2026 for CN-0013's hospital, rejected for its name and renamed on his word.
//   approve-crm-validation decideValidationReview   (POST /api/phoenix-crm/validation-reviews, "Approve")
//                 A validation still waiting on Place checks, approved as his press does. First used 14 Dec 2026
//                 for B-143's Dr Ahmed Saeed El-Kabouly (Alexandria 3), whose door sign is his father's
//                 clinic, on the owner's "Approve it after all" (Phoenix Support PS-1008).
//   reject-crm-validation decideValidationReview   (the same route, "Reject")
//                 A validation still waiting on Place checks, sent back with one of the fixed reasons, as his
//                 press does. First used 24 Dec 2026 for seven of CN-0001's doctors in one hospital, named on
//                 none of its photos, on the owner's "Send back the 7".
//   approve-offplan-visit decideUnplannedVisit   (POST /api/phoenix-crm/visits/unplanned, the Team tab's "Approve")
//                 One off-plan visit approved as the Administrator at the step it waits at, one step per run.
//                 First used 21 Dec 2026 for AI-0016's four visits (Anti Infective, 20–21 Dec), whose
//                 manager step he had approved, on the owner's "approve the 4 [AI-0016] visits after it ships".
//   approve-crm-building decideSharedPlace   (POST /api/phoenix-crm/validation-reviews/shared-place, "Approve")
//   crm-building-no-timetable setSharedPlaceNoTimetable   (POST …/shared-place/no-timetable)
//                 A building approved, and a building declared to have no timetable (a screen marker that
//                 validates nobody). First used 14 Dec 2026 for CN-0011's مستشفى مكه التخصصي, on the
//                 owner's "No-timetable exception" (Phoenix Support PS-1007).
//   move-crm-place movePlace                         (the place-move screen's "coordinates from a map")
//                 A customer's one active place moved to a map point, with the reason. First used 17 Dec 2026
//                 for AI-0020's Dr Ismail El-Galil: pinned in Basyoun, his clinic is in El-Delgamoun.
//   remove-crm-pharmacy administerCustomerPotential (the potential section's Super Admin "Remove" on a linked
//                 pharmacy, POST /api/phoenix-crm/list/potential/administer). First used 17 Dec 2026 for CN-0016
//                 (CNS Kafr El-Sheikh): five Desouk pharmacies she typed by hand as "direct order" on 16 Dec,
//                 before the picker offered the Ibn Sina and Pharma Overseas shops. The proof is her own picker.
//   support-reply replyToSupportTicket   (POST /api/admin/support-bot/reply, the desk's Send)
//                 The owner's reply on a ticket handed to him, behind the desk's own gate (supportChatDesk). The
//                 dry run never calls the sender (the fence holds database writes, not a Telegram send); --apply
//                 runs under railway run, where the support bot's key lives. First used 14 Dec 2026 for PS-1007
//                 and PS-1008, on the owner's "Send both".
//   crm-same-customer answerLineLookalike   (POST /api/phoenix-crm/validation-reviews/line-lookalikes)
//                 The "Same customer, other line" card's "Same customer": a waiting row validated from the
//                 place another line's rep photographed for the same doctor. First used 5 Dec 2026 for three
//                 of PD-0038's Pedia doctors in Port Said - Domiat, on the owner's "Approve the 3".
//   approve-crm-full-name decideHeldFullName   (POST /api/phoenix-crm/full-names)
//                 "Approve" on a held full name: the doctor takes the three names his rep wrote. First used
//                 8 Dec 2026 for B-91's Dr Hisham Helmy Abdel Ghaffar in Menoufia 2, on the owner's
//                 "approve the full name".
//   crm-photo-watch / crm-photo-apply armAdminPhotoValidation / applyAdminPhotoValidation
//                 (POST /api/phoenix-crm/list/places/admin-photo) "Validate with my photo" on the rep's own refused photo:
//                 the watch waits for her live reading, then the apply validates in her name. First used
//                 12 Dec 2026 for PD-0026's Dr Al-Sayed Ali Sahaba in Behira 1 (no readable sign).
//   refuse-crm-full-name decideHeldFullName   (the same route)
//                 "Refuse" on a held full name: the doctor keeps the name he has and the held one is dropped.
//                 First used 8 Dec 2026 on the owner's "clean the screen, approve what is to be approved,
//                 reject what is to be rejected", for the held names that were not a doctor's name.
//   rename-crm-customer editCustomerName   (POST /api/phoenix-crm/customer-name)
//                 The Super Admin's own name edit on Place checks, with no decision attached. First used
//                 8 Dec 2026 for two of AI-0005's doctors whose names ended in their speciality,
//                 on the owner's "remove the speciality word from …".
//   enter-request-visits previewNamedVisits / enterTickedNamedVisits   (the Dispute Center's "Visits named in
//                 this request" box; owner, 5 Dec 2026: "find them in their list, add them, count them as
//                 visits", then "there must be confirmation first"). Without --customers it LISTS what each
//                 accepted request's words find on the person's own list and enters nothing; with --request and
//                 --customers it enters ONLY those keys, the ones he ticked, through the missed-record doors.
//                 The visit id comes from the request and the customer, so a re-run enters nothing twice.
//   remove-pushed-day removeDayReviewDeduction   (no screen offers it: the Deductions screen can only clear)
//                 Takes back a day deducted by hand on Daily Deductions: the row is retired, so it leaves
//                 the Deductions screen and the employee's own Deductions page. First used 8 Dec 2026 for
//                 the half day of 7 November pushed to six reps of one district, on the owner's "remove
//                 the deduction i put" — he had already set each to "Do Not Take Action", which stops the
//                 charge and leaves the row showing.
//   payroll-deduction saveStep on "p2_manual_deductions"   (PUT /api/automated-payroll/runs/<id>/steps/<step>,
//                 the grid's Save on Part 2's "Any more deductions?"). One employee's whole figure on that
//                 step with its reason, sent with the step's own revision and the proposal the step showed,
//                 so the save's every check runs (the run hold, the stale-screen refusal, "nothing
//                 negative"). Refused when the step already shows another figure for her. First used
//                 9 Dec 2026 for a Medical Rep's November sick leave (15 days at 25% of base), on the
//                 owner's "implement this calculation for her".
//   make-film / film-file  phoenix_make_film · phoenix_film_status (the ChatGPT connector's own film tools)
//                 Orders a narrated film from a script file, and says where the newest one stands or saves
//                 the finished MP4. The film server renders it as the owner. First used 15 Dec 2026 on his
//                 "make the Phoenix at a glance film in Egyptian Arabic".
//
// 🔴 A DRY RUN UNLESS `--apply` IS ON THE COMMAND LINE. The dry run is the app's own test-account fence
// (scripts/lib/owner-ops-fence.ts): the job runs fully, every write it tries is listed and answered
// without being sent, and no e-mail, Telegram or push leaves. `--apply` also refuses a tree behind
// origin/main (scripts/lib/tree-is-current.ts) — stale domain code would write by stale rules.
//
// It opens no direct Postgres connection; everything goes through the Supabase client the app uses.
// The history logs record these writes unattributed: there is no request to carry the actor headers
// (src/lib/supabase/request-actor.ts) — the marketing rows' own *_by_hr_id columns still name B-10.
//
// Run (from the repo root, never through pnpm in a worktree):
//   node --env-file-if-exists=.env.local --experimental-strip-types --experimental-specifier-resolution=node \
//     --import ./tests/register-alias-loader.mjs scripts/owner-ops.ts <job> <flags> [--apply]
// ---------------------------------------------------------------------------

import fs from "node:fs";

import { OWNER_OPS_FLAGS, OWNER_OPS_USAGE, parseHiringFactsBody, parseMissedVisitsBody, parseOwnerOpsArgs, writesOverAnotherFigure, type OwnerOpsPlan } from "./lib/owner-ops-args.ts";
import { installOwnerOpsDryRunFence, type FencedWrite } from "./lib/owner-ops-fence.ts";
import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";

// A flag this script does not know is refused, never ignored — `--aply` must not run a dry run while
// the caller believes it wrote (scripts/lib/refuse-arguments.mjs).
refuseUnknownFlags({
  name: "owner-ops",
  entry: import.meta.url,
  known: [...OWNER_OPS_FLAGS],
  hints: ["run with --help for the jobs and their flags"],
});

/** The owner. Every job acts as him; the spare's dev-auth headers named the same person. */
const OWNER_LOGIN_ID = "B-10";

const KNOWN_PROJECTS: Record<string, string> = {
  ozucdzovmcqvepbozvqf: "PRODUCTION",
  cifwmndunmlxjhyjugxa: "STAGING",
};

type AccessContext = import("@/lib/auth/permissions").AccessContext;

function fail(message: string, code = 1): never {
  console.error(`owner-ops: ${message}`);
  process.exit(code);
}

function errorText(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    return code ? `${error.message} [${String(code)}]` : error.message;
  }
  if (error && typeof error === "object" && "message" in error) return String((error as { message: unknown }).message);
  return String(error);
}

/**
 * The signed-in person, built from the same rows a real session is checked against
 * (src/lib/auth/server.ts resolveSessionState): an active, non-test login, its role read strictly, and
 * the linked employee still employed. Anything else is refused — never a fabricated context.
 */
async function liveAccessContext(loginOrHrId: string): Promise<{ access: AccessContext; label: string }> {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const { createAccessContext, parseRoleStrict } = await import("@/lib/auth/permissions");
  const { evaluateEmployeeLifecycleGate } = await import("@/lib/auth/session-lifecycle");
  const { currentCairoDateOnlyIso } = await import("@/lib/i18n/format");
  const supabase = getSupabaseAdmin();
  const columns = "login_id, hr_id, role, is_active, is_test_persona";

  type AuthRow = { login_id: string; hr_id: string | null; role: string | null; is_active: boolean | null; is_test_persona: boolean | null };
  const byLogin = await supabase.from("app_auth_users").select(columns).eq("login_id", loginOrHrId);
  if (byLogin.error) throw byLogin.error;
  let rows = (byLogin.data ?? []) as AuthRow[];
  if (rows.length === 0) {
    const byHrId = await supabase.from("app_auth_users").select(columns).eq("hr_id", loginOrHrId).eq("is_active", true);
    if (byHrId.error) throw byHrId.error;
    rows = (byHrId.data ?? []) as AuthRow[];
  }
  if (rows.length !== 1) throw new Error(`${loginOrHrId}: expected one login, found ${rows.length}`);
  const row = rows[0]!;
  if (row.is_test_persona === true) throw new Error(`${loginOrHrId} is a test account — it never writes as the person it shows`);
  if (row.is_active !== true) throw new Error(`${loginOrHrId}: the login is switched off`);
  const role = parseRoleStrict(row.role);

  let name = row.hr_id ?? row.login_id;
  if (row.hr_id) {
    const employee = await supabase
      .from("employees")
      .select("employment_status, last_working_date, full_name, nickname")
      .eq("hr_id", row.hr_id)
      .maybeSingle();
    if (employee.error) throw employee.error;
    if (employee.data) {
      const data = employee.data as { employment_status: string | null; last_working_date: string | null; full_name: string | null; nickname: string | null };
      const gate = evaluateEmployeeLifecycleGate({
        lookupFailed: false,
        employmentStatus: data.employment_status,
        lastWorkingDate: data.last_working_date,
        todayCairo: currentCairoDateOnlyIso(),
      });
      if (!gate.allowed) throw new Error(`${row.hr_id} is no longer employed (${gate.reason ?? "refused"})`);
      name = data.nickname?.trim() || data.full_name?.trim() || name;
    }
  }

  return {
    access: createAccessContext({ hrId: row.hr_id, loginId: row.login_id, role, source: "session" }),
    label: `${name} (${row.hr_id ?? row.login_id}) — ${role}`,
  };
}

/** The employees who hold a doctor linked to any of these pharmacies — whose screen the change reaches. */
async function employeesLinkedTo(pharmacyIds: string[]): Promise<string[]> {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const supabase = getSupabaseAdmin();
  const links = await supabase.from("marketing_customer_pharmacies").select("customer_id").in("pharmacy_id", pharmacyIds).eq("active", true);
  if (links.error) throw links.error;
  const customerIds = [...new Set(((links.data ?? []) as Array<{ customer_id: string }>).map((row) => row.customer_id))];
  if (customerIds.length === 0) return [];
  const customers = await supabase.from("marketing_customers").select("owner_hr_id").in("id", customerIds).eq("active", true);
  if (customers.error) throw customers.error;
  return [...new Set(((customers.data ?? []) as Array<{ owner_hr_id: string | null }>).map((row) => row.owner_hr_id).filter((id): id is string => Boolean(id)))];
}

/**
 * THE PROOF READ — the employee's own draft workspace (GET /api/marketing-requests/drafts as her):
 * the doctors she can raise a request for and the pharmacies offered under each. `focus` narrows it to
 * the doctors this run touched (by name) or the doctors holding the pharmacies it touched (by id).
 */
async function proofRead(hrId: string, focus: { doctorNames?: string[]; pharmacyIds?: string[] }): Promise<void> {
  const { getMarketingRequestDraftWorkspace } = await import("@/lib/marketing-requests/service");
  const { access, label } = await liveAccessContext(hrId);
  const workspace = await getMarketingRequestDraftWorkspace(access);
  const names = new Set((focus.doctorNames ?? []).map((name) => name.trim()));
  const pharmacyIds = new Set(focus.pharmacyIds ?? []);
  const customers = workspace.customers.filter((customer) => {
    if (names.has(customer.displayName.trim())) return true;
    return (workspace.pharmaciesByCustomer[customer.id] ?? []).some((option) => pharmacyIds.has(option.pharmacyId));
  });
  console.log(`\nPROOF — ${label}: draft workspace, ${workspace.customers.length} doctor(s) in all`);
  if (customers.length === 0) {
    console.log("  none of the doctors or pharmacies this run touched is in it");
    return;
  }
  for (const customer of customers) {
    const options = workspace.pharmaciesByCustomer[customer.id] ?? [];
    console.log(`  ${customer.displayName}  (${options.length} pharmacy option(s))`);
    for (const option of options) {
      const mark = pharmacyIds.has(option.pharmacyId) ? "  <- this run" : "";
      const code = option.distributorName ? `${option.distributorName} ${option.pharmacyCode}` : "no distributor code";
      console.log(`    - ${option.pharmacyName}  [${code}]  ${option.pharmacyId}${mark}`);
    }
  }
}

/**
 * Refuse a new-doctor entry when the employee already holds an active doctor of the same NAME that the
 * app will not join. Since #784 the desk save itself joins a doctor held under the same Phoenix CRM
 * customer (only his pharmacies are written), so a CRM-id match is left to the app and only announced;
 * a same-name doctor held under no or another CRM id is still minted again, so that one is refused here.
 * The fix is to send that entry with "existingCustomerId", which adds the pharmacies to the doctor on file.
 */
async function refuseDoctorAlreadyHeld(onBehalfOf: string, customers: Array<Record<string, unknown>>): Promise<void> {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const { hrIdForStorage } = await import("@/lib/hr-id");
  const owner = hrIdForStorage(onBehalfOf) ?? onBehalfOf;
  const held = await getSupabaseAdmin()
    .from("marketing_customers")
    .select("id, customer_code, display_name, phoenix_crm_customer_id")
    .eq("owner_hr_id", owner)
    .eq("active", true)
    .is("merged_into_customer_id", null);
  if (held.error) throw held.error;
  const rows = (held.data ?? []) as Array<{ id: string; customer_code: string | null; display_name: string; phoenix_crm_customer_id: string | null }>;
  const clashes: string[] = [];
  for (const entry of customers) {
    if (String(entry.existingCustomerId ?? "").trim()) continue;
    const crmId = String(entry.crmCustomerId ?? "").trim();
    const name = String(entry.displayName ?? "").trim();
    const joined = crmId ? rows.find((row) => row.phoenix_crm_customer_id === crmId) : undefined;
    if (joined) {
      console.log(`  ${name || crmId}: already held as ${joined.id} (${joined.customer_code ?? "no code"}) — the app joins it, only the pharmacies are written`);
      continue;
    }
    const same = rows.filter((row) => name && row.display_name.trim() === name);
    if (same.length > 0) {
      clashes.push(`${name || crmId}: already held as ${same.map((row) => `${row.id} (${row.customer_code ?? "no code"})`).join(", ")}`);
    }
  }
  if (clashes.length > 0) {
    throw new Error(
      `${onBehalfOf} already holds ${clashes.length === 1 ? "this doctor" : "these doctors"} — saving again would make a second copy.\n  `
      + `${clashes.join("\n  ")}\n  Put "existingCustomerId": "<that id>" in the customer entry to add the pharmacies to the doctor on file.`,
    );
  }
}

async function runLinkDoctor(plan: Extract<OwnerOpsPlan, { job: "link-doctor" }>, owner: AccessContext) {
  if (!fs.existsSync(plan.bodyPath)) fail(`--body ${plan.bodyPath}: no such file`, 2);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(fs.readFileSync(plan.bodyPath, "utf8")) as Record<string, unknown>;
  } catch (error) {
    fail(`--body ${plan.bodyPath} is not JSON: ${errorText(error)}`, 2);
  }
  const onBehalfOf = typeof body.onBehalfOfHrId === "string" ? body.onBehalfOfHrId.trim() : "";
  if (!onBehalfOf) fail("the body has no onBehalfOfHrId — this job is the Super Admin desk entry FOR an employee", 2);
  const customers = Array.isArray(body.customers) ? (body.customers as Array<Record<string, unknown>>) : [];
  const doctorNames = customers.map((customer) => String(customer.displayName ?? "")).filter(Boolean);
  console.log(`For: ${onBehalfOf} — ${customers.length} doctor(s): ${doctorNames.join(", ") || "(none named)"}`);

  // 🔴 A DOCTOR SHE ALREADY HOLDS IS NAMED, NEVER SAVED AGAIN. Before #784 the save minted a new doctor
  // row for every entry without existingCustomerId — that is how Dr Osman El Sherify and his four
  // pharmacies were saved twice for PD-0028 on 25 Nov 2026 23:12. The app now joins a doctor held
  // under the same CRM customer; a same-name doctor under no or another CRM id is still refused here.
  await refuseDoctorAlreadyHeld(onBehalfOf, customers);

  const { createMarketingValidationRecord } = await import("@/lib/marketing-requests/service");
  const rows = await createMarketingValidationRecord(body as never, owner);
  console.log(`\nThe app accepted it: ${rows.length} link row(s)`);
  for (const row of rows) {
    const code = row.distributorName && row.distributorCode
      ? `${row.distributorName} ${row.distributorCode.distributorPharmacyCode}`
      : "no distributor code";
    console.log(`  ${row.customer.displayName}  ->  ${row.pharmacy.displayName}  [${code}]  ${row.validationStatus}`);
  }
  return { employees: [onBehalfOf], focus: { doctorNames } };
}

async function runMergeVenues(plan: Extract<OwnerOpsPlan, { job: "merge-venues" }>, owner: AccessContext) {
  const { mergeMarketingVenue } = await import("@/lib/marketing-requests/service");
  const employees = plan.employeeHrId ? [plan.employeeHrId] : await employeesLinkedTo([plan.survivorId, plan.loserId]);
  console.log(`Keep ${plan.survivorId}, fold in ${plan.loserId}. Reason: ${plan.reason}`);
  const result = await mergeMarketingVenue(owner, { survivorId: plan.survivorId, loserId: plan.loserId, reason: plan.reason });
  console.log("\nThe app accepted it:");
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === "number") console.log(`  ${key}: ${value}`);
  }
  return { employees, focus: { pharmacyIds: [plan.survivorId, plan.loserId] } };
}

type MergeCustomerRow = {
  active: boolean; area_id: string | null; customer_code: string; customer_type: string; display_name: string;
  id: string; line_id: string | null; merged_into_customer_id: string | null; validation_status: string;
};

async function readMergeCustomers(ids: string[]): Promise<Map<string, MergeCustomerRow & { links: number; requests: number }>> {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const supabase = getSupabaseAdmin();
  const rows = await supabase
    .from("marketing_customers")
    .select("id, customer_code, display_name, customer_type, line_id, area_id, validation_status, active, merged_into_customer_id")
    .in("id", ids);
  if (rows.error) throw rows.error;
  const out = new Map<string, MergeCustomerRow & { links: number; requests: number }>();
  for (const row of (rows.data ?? []) as MergeCustomerRow[]) {
    const links = await supabase.from("marketing_customer_pharmacies").select("id", { count: "exact", head: true }).eq("customer_id", row.id).eq("active", true);
    if (links.error) throw links.error;
    const requests = await supabase.from("marketing_requests").select("id", { count: "exact", head: true }).eq("customer_id", row.id);
    if (requests.error) throw requests.error;
    out.set(row.id, { ...row, links: links.count ?? 0, requests: requests.count ?? 0 });
  }
  return out;
}

function describeMergeCustomer(label: string, row: (MergeCustomerRow & { links: number; requests: number }) | undefined): string {
  if (!row) return `  ${label}: not found`;
  const state = row.merged_into_customer_id ? `merged into ${row.merged_into_customer_id}` : row.active ? "live" : "switched off";
  return `  ${label}: ${row.display_name} · ${row.customer_code} · ${row.customer_type} · ${row.validation_status} · ${state} · ${row.links} live pharmacy link(s) · ${row.requests} request(s)`;
}

async function runMergeCustomers(plan: Extract<OwnerOpsPlan, { job: "merge-customers" }>, owner: AccessContext) {
  const { mergeMarketingCustomers } = await import("@/lib/marketing-requests/customer-merge");
  const before = await readMergeCustomers([plan.survivorId, plan.retiredId]);
  console.log("Before:");
  console.log(describeMergeCustomer("stays  ", before.get(plan.survivorId)));
  console.log(describeMergeCustomer("retired", before.get(plan.retiredId)));
  console.log(`Reason: ${plan.reason}`);
  const result = await mergeMarketingCustomers(owner, {
    carryEvidence: false,
    reason: plan.reason,
    retiredId: plan.retiredId,
    survivorId: plan.survivorId,
  });
  console.log("\nThe app accepted it:");
  for (const [key, value] of Object.entries(result ?? {})) console.log(`  ${key}: ${String(value)}`);

  // PROOF — read back, not the function's own report. On a dry run the merge ran inside a rolled-back
  // transaction, so this shows the rows as they still are.
  const after = await readMergeCustomers([plan.survivorId, plan.retiredId]);
  console.log("\nPROOF — the two rows now:");
  console.log(describeMergeCustomer("stays  ", after.get(plan.survivorId)));
  console.log(describeMergeCustomer("retired", after.get(plan.retiredId)));
  if (plan.apply && after.get(plan.retiredId)?.merged_into_customer_id !== plan.survivorId) {
    // Exit 3, never a refusal: the write has already happened, and "refused" would read as "nothing changed".
    console.error("\nPROOF FAILED — the merge reported success but the retired row does not point at the one that stays.");
    process.exitCode = 3;
  }
  return { employees: [], focus: {}, proofDone: true };
}

/** Every waiting customer named, completed by its owner's own save; the rows are read back as the proof. */
async function runFinishCrmProof(plan: Extract<OwnerOpsPlan, { job: "finish-crm-proof" }>) {
  const { completeCustomersFromCrmProof } = await import("@/lib/marketing-requests/crm-doctor-completion");
  const outcomes = await completeCustomersFromCrmProof({ customerCodes: plan.customerCodes });
  for (const code of plan.customerCodes) {
    const outcome = outcomes.find((row) => row.customerCode === code);
    const said = outcome ? `${outcome.displayName} (owner ${outcome.ownerHrId}): ${outcome.result}${outcome.reason ? ` — ${outcome.reason}` : ""}` : "not ready: already has a photo, no Phoenix CRM doctor, rejected, or a second copy";
    console.log(`  ${code}  ${said}`);
  }
  if (outcomes.filter((row) => row.result === "completed").length !== plan.customerCodes.length) process.exitCode = 3;
  return { employees: [...new Set(outcomes.map((row) => row.ownerHrId))], focus: { doctorNames: outcomes.map((row) => row.displayName) } };
}

type CustomerLinkRow = { active: boolean; distributor_code_id: string | null; id: string; pharmacy_id: string; validation_status: string };

async function readCustomerLinks(customerId: string) {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const supabase = getSupabaseAdmin();
  const customer = await supabase.from("marketing_customers").select("display_name, customer_code, active").eq("id", customerId).maybeSingle();
  if (customer.error) throw customer.error;
  const links = await supabase
    .from("marketing_customer_pharmacies")
    .select("id, pharmacy_id, distributor_code_id, validation_status, active")
    .eq("customer_id", customerId)
    .eq("active", true);
  if (links.error) throw links.error;
  const rows = (links.data ?? []) as CustomerLinkRow[];
  const venues = rows.length
    ? await supabase.from("marketing_pharmacies").select("id, display_name, pharmacy_code").in("id", [...new Set(rows.map((row) => row.pharmacy_id))])
    : { data: [], error: null };
  if (venues.error) throw venues.error;
  const names = new Map(((venues.data ?? []) as Array<{ display_name: string; id: string; pharmacy_code: string }>).map((v) => [v.id, `${v.display_name} · ${v.pharmacy_code}`]));
  return { customer: customer.data as { active: boolean; customer_code: string; display_name: string } | null, links: rows, names };
}

function describeCustomerLinks(read: Awaited<ReturnType<typeof readCustomerLinks>>, removedPharmacyId: string) {
  if (!read.customer) return "  customer: not found";
  const lines = [`  ${read.customer.display_name} · ${read.customer.customer_code} · ${read.links.length} live pharmacy link(s)`];
  for (const link of read.links) {
    lines.push(`    ${link.pharmacy_id === removedPharmacyId ? "→ " : "  "}${read.names.get(link.pharmacy_id) ?? link.pharmacy_id} · ${link.validation_status}`);
  }
  return lines.join("\n");
}

async function runRemoveCustomerPharmacy(plan: Extract<OwnerOpsPlan, { job: "remove-customer-pharmacy" }>, owner: AccessContext) {
  const { removePharmacyFromMarketingCustomer } = await import("@/lib/marketing-requests/customer-edit");
  const before = await readCustomerLinks(plan.customerId);
  console.log("Before (→ is the pharmacy coming off):");
  console.log(describeCustomerLinks(before, plan.pharmacyId));
  console.log(`Reason: ${plan.reason}`);
  const result = await removePharmacyFromMarketingCustomer(owner, plan.customerId, { pharmacyId: plan.pharmacyId, reason: plan.reason });
  console.log(`\nThe app accepted it: ${result.linksRemoved} link(s) switched off`);

  // PROOF — read back, not the function's own report.
  const after = await readCustomerLinks(plan.customerId);
  console.log("\nPROOF — the customer's live pharmacies now:");
  console.log(describeCustomerLinks(after, plan.pharmacyId));
  if (plan.apply && after.links.some((link) => link.pharmacy_id === plan.pharmacyId)) {
    // Exit 3, never a refusal: the write has already happened, and "refused" would read as "nothing changed".
    console.error("\nPROOF FAILED — the app reported the pharmacy removed but a live link to it is still on the customer.");
    process.exitCode = 3;
  }
  return { employees: [], focus: {}, proofDone: true };
}

/** The customer's name, and the contact whose speciality and phone the page's edit writes with it. */
async function readCustomerDetails(customerId: string) {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const supabase = getSupabaseAdmin();
  const customer = await supabase.from("marketing_customers").select("display_name, customer_code, owner_hr_id").eq("id", customerId).maybeSingle();
  if (customer.error) throw customer.error;
  // The same contact updateMarketingCustomerDetails writes: the first live one.
  const contacts = await supabase
    .from("marketing_customer_contacts")
    .select("specialty, mobile_number")
    .eq("customer_id", customerId)
    .neq("active", false)
    .order("created_at", { ascending: true })
    .limit(1);
  if (contacts.error) throw contacts.error;
  return {
    customer: customer.data as { customer_code: string; display_name: string; owner_hr_id: string | null } | null,
    contact: ((contacts.data ?? [])[0] ?? null) as { mobile_number: string | null; specialty: string | null } | null,
  };
}

async function runRenameMarketingCustomer(plan: Extract<OwnerOpsPlan, { job: "rename-marketing-customer" }>, owner: AccessContext) {
  const { updateMarketingCustomerDetails } = await import("@/lib/marketing-requests/customer-edit");
  const before = await readCustomerDetails(plan.customerId);
  if (!before.customer) throw new Error(`no marketing customer ${plan.customerId}`);
  console.log(`${before.customer.customer_code}:  ${before.customer.display_name}  ->  ${plan.name}`);
  // The edit writes all three fields together, so the two he did not ask about go back as they stand.
  await updateMarketingCustomerDetails(owner, plan.customerId, {
    displayName: plan.name,
    mobileNumber: before.contact?.mobile_number ?? null,
    speciality: before.contact?.specialty ?? null,
  });

  // PROOF — read back, not the function's own report; then the owner's request form, below.
  const after = await readCustomerDetails(plan.customerId);
  console.log(`\nThe name on file now: ${after.customer?.display_name ?? "not found"}`);
  const kept = after.contact?.specialty === before.contact?.specialty && after.contact?.mobile_number === before.contact?.mobile_number;
  if (plan.apply && (after.customer?.display_name !== plan.name || !kept)) {
    // Exit 3, never a refusal: the write has already happened, and "refused" would read as "nothing changed".
    console.error("\nPROOF FAILED — the name, speciality or phone on file is not what this run meant to leave.");
    process.exitCode = 3;
  }
  const holder = before.customer.owner_hr_id;
  return { employees: holder ? [holder] : [], focus: { doctorNames: [plan.name, before.customer.display_name] }, proofDone: !holder };
}

async function readVenueCodes(pharmacyId: string) {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const supabase = getSupabaseAdmin();
  const venue = await supabase
    .from("direct_order_pharmacies")
    .select("id, pharmacy_name, active, verification_status, area_code, created_by_hr_id, merged_into_pharmacy_id")
    .eq("id", pharmacyId)
    .maybeSingle();
  if (venue.error) throw venue.error;
  const codes = await supabase
    .from("direct_order_pharmacy_distributor_codes")
    .select("distributor_code, customer_code, mapped_brick_id, mapped_area_code")
    .eq("pharmacy_id", pharmacyId)
    .order("distributor_code");
  if (codes.error) throw codes.error;
  return {
    venue: venue.data as {
      active: boolean; area_code: string | null; created_by_hr_id: string | null; merged_into_pharmacy_id: string | null;
      pharmacy_name: string; verification_status: string | null;
    } | null,
    codes: (codes.data ?? []) as Array<{ customer_code: string; distributor_code: string; mapped_area_code: string | null; mapped_brick_id: string | null }>,
  };
}

function describeVenueCodes(read: Awaited<ReturnType<typeof readVenueCodes>>): string {
  if (read.codes.length === 0) return "    (no codes)";
  return read.codes
    .map((code) => `    ${code.distributor_code}:${code.customer_code} · ${code.mapped_brick_id ? `brick ${code.mapped_brick_id}, area ${code.mapped_area_code ?? "?"}` : "not on the distributor's customer list"}`)
    .join("\n");
}

async function runReplaceVenueCodes(plan: Extract<OwnerOpsPlan, { job: "replace-venue-codes" }>, owner: AccessContext) {
  const { replaceDirectOrderPharmacyCodes } = await import("@/lib/direct-orders/service");
  const before = await readVenueCodes(plan.pharmacyId);
  if (!before.venue) throw new Error("that direct-order venue does not exist");
  if (before.venue.merged_into_pharmacy_id) {
    throw new Error(`"${before.venue.pharmacy_name}" was merged into ${before.venue.merged_into_pharmacy_id} — its codes live there`);
  }
  const { venue } = before;
  if (plan.codes.length === 0 && venue.active) {
    throw new Error(`"${venue.pharmacy_name}" is active — --codes none only frees the codes of a switched-off copy`);
  }
  // The app deletes the old codes BEFORE it inserts the new ones, in two calls, and the database lets one
  // venue hold a code (unique distributor + customer code). A code another venue holds would fail the
  // insert after the delete and leave this venue with no code at all — so it is refused here, first.
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  for (const code of plan.codes) {
    const held = await getSupabaseAdmin()
      .from("direct_order_pharmacy_distributor_codes")
      .select("pharmacy_id")
      .eq("distributor_code", code.distributorCode)
      .eq("customer_code", code.customerCode)
      .neq("pharmacy_id", plan.pharmacyId)
      .limit(1);
    if (held.error) throw held.error;
    const holder = (held.data ?? [])[0] as { pharmacy_id: string } | undefined;
    if (holder) {
      throw new Error(`${code.distributorCode}:${code.customerCode} is held by venue ${holder.pharmacy_id} — free it there first (--codes none on a switched-off copy)`);
    }
  }
  console.log(`Venue: ${venue.pharmacy_name} · ${venue.active ? "active" : "switched off"} · ${venue.verification_status ?? "no status"} · area ${venue.area_code ?? "?"} · added by ${venue.created_by_hr_id ?? "?"}`);
  console.log("Codes now:");
  console.log(describeVenueCodes(before));
  console.log(`Codes after: ${plan.codes.map((code) => `${code.distributorCode}:${code.customerCode}`).join(", ") || "none"}`);

  await replaceDirectOrderPharmacyCodes(owner, { pharmacyId: plan.pharmacyId, distributorCodes: plan.codes });
  console.log("\nThe app accepted it.");

  // PROOF — read back, not the function's own report.
  const after = await readVenueCodes(plan.pharmacyId);
  console.log("\nPROOF — the venue's codes now:");
  console.log(describeVenueCodes(after));
  const wanted = plan.codes.map((code) => `${code.distributorCode}:${code.customerCode}`).sort().join(",");
  const held = after.codes.map((code) => `${code.distributor_code}:${code.customer_code}`).sort().join(",");
  if (plan.apply && wanted !== held) {
    // Exit 3, never a refusal: the write has already happened, and "refused" would read as "nothing changed".
    console.error(`\nPROOF FAILED — the venue holds ${held || "no codes"}, not ${wanted}.`);
    process.exitCode = 3;
  }
  return { employees: [], focus: {}, proofDone: true };
}

async function runPinPharmacy(plan: Extract<OwnerOpsPlan, { job: "pin-pharmacy" }>, owner: AccessContext) {
  const isDryRun = !plan.apply;
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const { hrIdForStorage } = await import("@/lib/hr-id");
  const supabase = getSupabaseAdmin();
  const current = await supabase
    .from("marketing_pharmacies")
    .select("id, display_name, active, merged_into_pharmacy_id, captured_latitude, captured_longitude, evidence_status, validation_status")
    .eq("id", plan.pharmacyId)
    .maybeSingle();
  if (current.error) throw current.error;
  const venue = current.data as {
    active: boolean; captured_latitude: number | null; captured_longitude: number | null; display_name: string;
    evidence_status: string | null; merged_into_pharmacy_id: string | null; validation_status: string | null;
  } | null;
  if (!venue) throw new Error("that pharmacy does not exist");
  if (venue.merged_into_pharmacy_id) throw new Error(`"${venue.display_name}" was merged into ${venue.merged_into_pharmacy_id} — pin that one`);
  if (!venue.active) throw new Error(`"${venue.display_name}" is switched off`);
  if (venue.captured_latitude !== null || venue.captured_longitude !== null) {
    throw new Error(`"${venue.display_name}" already has a pin (${venue.captured_latitude}, ${venue.captured_longitude}) — this job only fills an empty one`);
  }
  console.log(`Pin "${venue.display_name}" at ${plan.latitude}, ${plan.longitude} (evidence ${venue.evidence_status ?? "none"} -> pending)`);

  const now = new Date().toISOString();
  // Every actor column is written in the stored casing, never access.hrId's comparison key.
  const actor = hrIdForStorage(owner.hrId);
  const write = await supabase
    .from("marketing_pharmacies")
    .update({
      captured_at: now,
      captured_latitude: plan.latitude,
      captured_longitude: plan.longitude,
      evidence_status: "pending",
      location_source: null,
      updated_at: now,
      updated_by_hr_id: actor,
    })
    .eq("id", plan.pharmacyId)
    // The same guard the 25 Nov hand UPDATE carried: never over a pin someone set in between.
    .is("captured_latitude", null)
    .select("id, display_name, captured_latitude, captured_longitude, evidence_status, validation_status");
  if (write.error) throw write.error;
  const written = (write.data ?? []) as Array<Record<string, unknown>>;
  if (written.length !== 1) throw new Error(`expected one row pinned, the database answered ${written.length}`);
  console.log(`\nThe pin row${isDryRun ? " as the database would hold it" : ""}: ${JSON.stringify(written[0])}`);

  const employees = plan.employeeHrId ? [plan.employeeHrId] : await employeesLinkedTo([plan.pharmacyId]);
  return { employees, focus: { pharmacyIds: [plan.pharmacyId] } };
}

/** One row of the load-crm-list body, in the template's own column keys. */
type CrmListRow = Partial<Record<"listType" | "name" | "speciality" | "grade" | "potentialGrade" | "phone" | "daysAndHours" | "whereToFind" | "note", string>>;

/**
 * Write rows under a sheet's header, column by column as the header names them. The header is found the
 * way the upload finds it — a row holding every required label — so a template that grows a preamble
 * line still fills.
 */
function fillSheetRows(
  sheet: import("exceljs").Worksheet,
  columns: ReadonlyArray<{ key: string; label: string; aliases: readonly string[] }>,
  required: readonly string[],
  rows: ReadonlyArray<Record<string, string | undefined>>,
  fold: (value: unknown) => string,
  cellText: (value: import("exceljs").CellValue) => string,
): void {
  let header: { rowNumber: number; at: Map<string, number> } | null = null;
  for (let rowNumber = 1; rowNumber <= Math.min(40, sheet.rowCount) && !header; rowNumber += 1) {
    const at = new Map<string, number>();
    const row = sheet.getRow(rowNumber);
    for (let column = 1; column <= Math.max(columns.length, sheet.columnCount); column += 1) {
      const text = fold(cellText(row.getCell(column).value));
      const match = columns.find((entry) => fold(entry.label) === text || entry.aliases.includes(text));
      if (match && !at.has(match.key)) at.set(match.key, column);
    }
    if (required.every((key) => at.has(key))) header = { rowNumber, at };
  }
  if (!header) throw new Error(`the sheet "${sheet.name}" has no header row this job can fill`);
  // The first row under the header whose named cells are all empty — the template ships formatted blank
  // rows, so `rowCount` would put the rows hundreds of lines down, past where an SFE would type.
  const isEmpty = (rowNumber: number) =>
    [...header!.at.values()].every((column) => cellText(sheet.getRow(rowNumber).getCell(column).value).trim() === "");
  let next = header.rowNumber + 1;
  while (!isEmpty(next)) next += 1;
  for (const entry of rows) {
    while (!isEmpty(next)) next += 1;
    const row = sheet.getRow(next);
    for (const [key, column] of header.at) {
      const value = entry[key];
      if (value !== undefined && value !== "") row.getCell(column).value = value;
    }
    row.commit();
    next += 1;
  }
}

/**
 * Customers onto a rep's Phoenix CRM list as "to validate", and hours onto customers already waiting —
 * through the SFE's own list-template upload (importListTemplate), never a hand insert. The PLACE is
 * never written: the rep captures it at the door, which is how the customer is validated.
 */
async function runLoadCrmList(plan: Extract<OwnerOpsPlan, { job: "load-crm-list" }>, owner: AccessContext) {
  if (!fs.existsSync(plan.bodyPath)) fail(`--body ${plan.bodyPath}: no such file`, 2);
  let body: { customers?: CrmListRow[]; hours?: CrmListRow[] };
  try {
    body = JSON.parse(fs.readFileSync(plan.bodyPath, "utf8")) as typeof body;
  } catch (error) {
    fail(`--body ${plan.bodyPath} is not JSON: ${errorText(error)}`, 2);
  }
  const customers = Array.isArray(body.customers) ? body.customers : [];
  const hours = Array.isArray(body.hours) ? body.hours : [];
  if (customers.length === 0 && hours.length === 0) fail("the body has neither customers nor hours", 2);

  // The route's own gate, then the route's own viewer.
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "approve");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);

  const { buildListTemplateFor, importListTemplate } = await import("@/lib/phoenix-crm/server/list-template");
  const rules = await import("@/lib/phoenix-crm/list-template-rules");
  const { excelCellText, loadExcelWorkbook } = await import("@/lib/uploads/exceljs-rows");

  const template = await buildListTemplateFor(viewer, plan.seatId, false);
  console.log(`Territory: ${plan.seatId} — ${customers.length} customer(s) to add, hours for ${hours.length} already waiting`);
  for (const row of customers) console.log(`  + ${row.listType ?? "?"}  ${row.name ?? "?"}  ${row.speciality ?? ""}  ${row.daysAndHours ?? ""}`);
  for (const row of hours) console.log(`  ~ ${row.listType ?? "?"}  ${row.name ?? "?"}  hours ${row.daysAndHours ?? ""}`);

  const workbook = await loadExcelWorkbook(new Uint8Array(template.buffer).buffer);
  const customerSheet = workbook.getWorksheet(rules.TEMPLATE_SHEET) ?? workbook.worksheets[0];
  if (!customerSheet) throw new Error("the template has no customer sheet");
  if (customers.length > 0) {
    fillSheetRows(customerSheet, rules.TEMPLATE_COLUMNS, rules.TEMPLATE_REQUIRED_KEYS, customers, rules.foldHeader, excelCellText);
  }
  if (hours.length > 0) {
    const existing = workbook.getWorksheet(rules.TEMPLATE_EXISTING_SHEET);
    if (!existing) throw new Error(`the template has no "${rules.TEMPLATE_EXISTING_SHEET}" sheet for the hours`);
    fillSheetRows(existing, rules.TEMPLATE_EXISTING_COLUMNS, ["listType", "name", "daysAndHours"], hours, rules.foldHeader, excelCellText);
  }
  const filled = Buffer.from(await workbook.xlsx.writeBuffer());

  const form = new FormData();
  form.set("file", new File([filled], template.fileName, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  form.set("seatId", plan.seatId);
  const result = await importListTemplate(viewer, form);
  console.log(`\nThe app accepted it: ${result.loaded} customer(s) loaded, hours set for ${result.hoursSet}, ${result.refused.length} row(s) refused or skipped`);
  for (const refusal of result.refused) console.log(`  row ${refusal.row}: ${refusal.reason}`);

  if (plan.apply) {
    // The route's own audit line, word for word.
    const { writeAuditLog } = await import("@/lib/admin/audit");
    await writeAuditLog({
      actorLoginId: owner.loginId ?? null,
      entityId: result.seatId,
      entityType: "phoenix_crm_list_template_import",
      summary: `Loaded ${result.loaded} customer(s) onto the Phoenix CRM list for ${result.seatId} from a sheet (${result.refused.length} row(s) refused, days and hours set for ${result.hoursSet})`,
    });
  }

  // PROOF — the territory's rows for every name this run named, as the database holds them now. A proof
  // that cannot be read is exit 3, never a refusal: on --apply the write has already happened.
  try {
    await crmListProof(plan, customers, hours);
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

async function crmListProof(plan: Extract<OwnerOpsPlan, { job: "load-crm-list" }>, customers: CrmListRow[], hours: CrmListRow[]) {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const names = [...new Set([...customers, ...hours].map((row) => String(row.name ?? "").trim()).filter(Boolean))];
  const proof = await getSupabaseAdmin()
    .from("phoenix_crm_customers")
    .select("id, list_type, name, speciality, status, origin, intake_where, intake_timings, created_at")
    .eq("seat_id", plan.seatId)
    .eq("is_test", false)
    .in("name", names);
  if (proof.error) throw proof.error;
  console.log(`\nPROOF — ${plan.seatId}: the rows named by this run${plan.apply ? "" : " (as they are NOW — the dry run changed nothing)"}`);
  for (const row of (proof.data ?? []) as Array<Record<string, unknown>>) {
    const timings = Array.isArray(row.intake_timings) ? `${row.intake_timings.length} sitting(s)` : "no hours";
    console.log(`  ${String(row.list_type)}  ${String(row.name)}  ${String(row.speciality ?? "")}  ${String(row.status)}  ${String(row.origin)}  ${timings}  ${String(row.intake_where ?? "")}  ${String(row.id)}`);
  }
}

/**
 * Waiting customers seated in an approved building that has a timetable, through
 * seatWaitingCustomersInVenue — the board then validates only those it names. The runner first reads the
 * building and every customer and says what the database would refuse, because a dry run's fenced RPC
 * never reaches the database's own checks.
 */
async function runSeatInBuilding(plan: Extract<OwnerOpsPlan, { job: "seat-in-building" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "approve");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");

  const building = await getSupabaseAdmin()
    .from("phoenix_crm_shared_places")
    .select("id, name, kind, status, seat_id, is_test, schedule_photo_path")
    .eq("id", plan.buildingId)
    .maybeSingle();
  if (building.error) throw building.error;
  const venue = building.data as Record<string, unknown> | null;
  if (!venue) fail(`--building ${plan.buildingId}: no such building`, 1);
  console.log(`Building: ${String(venue.name)} (${String(venue.kind)}, ${String(venue.status)}) on ${String(venue.seat_id)} — timetable ${venue.schedule_photo_path ? "on file" : "MISSING"}`);
  const preflight = await seatInBuildingRows(plan);
  const problems: string[] = [];
  if (String(venue.seat_id) !== plan.seatId) problems.push(`the building is on ${String(venue.seat_id)}, not ${plan.seatId}`);
  if (venue.status !== "active") problems.push(`the building is ${String(venue.status)}, not approved`);
  if (!venue.schedule_photo_path) problems.push("the building has no timetable on file");
  for (const id of plan.customerIds) {
    const row = preflight.customers.get(id);
    if (!row) problems.push(`${id}: no such customer`);
    else if (String(row.seat_id) !== plan.seatId) problems.push(`${String(row.name)}: on ${String(row.seat_id)}, not ${plan.seatId}`);
    else if (row.status !== "pending") problems.push(`${String(row.name)}: ${String(row.status)}, not waiting`);
    else if (row.list_type !== "AM" && row.list_type !== "PM") problems.push(`${String(row.name)}: a pharmacy`);
    else if ((preflight.places.get(id) ?? []).length > 0) problems.push(`${String(row.name)}: already has a place (move it instead)`);
    else if (!Array.isArray(row.intake_timings) || row.intake_timings.length === 0) problems.push(`${String(row.name)}: no hours`);
    else console.log(`  + ${String(row.list_type)}  ${String(row.name)}  ${(row.intake_timings as unknown[]).length} sitting(s)  ${id}`);
  }
  if (problems.length > 0) fail(`the database would refuse this seating:\n  ${problems.join("\n  ")}`, 1);

  const { seatWaitingCustomersInVenue } = await import("@/lib/phoenix-crm/server/place-move");
  const result = await seatWaitingCustomersInVenue(viewer, {
    seatId: plan.seatId,
    sharedPlaceId: plan.buildingId,
    customerIds: plan.customerIds,
    reason: plan.reason,
  });
  console.log(`\nThe app ${plan.apply ? "seated" : "would seat"} ${plan.apply ? result.seated.length : plan.customerIds.length} customer(s) in ${result.sharedPlaceName}; the board validated ${result.validated}`);

  if (plan.apply) {
    const { writeAuditLog } = await import("@/lib/admin/audit");
    await writeAuditLog({
      actorLoginId: owner.loginId ?? null,
      entityId: plan.buildingId,
      entityType: "phoenix_crm_seat_waiting_in_venue",
      summary: `Seated ${result.seated.length} waiting customer(s) in ${result.sharedPlaceName} on ${plan.seatId}; the timetable validated ${result.validated}`,
    });
  }

  try {
    const after = await seatInBuildingRows(plan);
    console.log(`\nPROOF — the customers as the database holds them now${plan.apply ? "" : " (the dry run changed nothing)"}`);
    for (const id of plan.customerIds) {
      const row = after.customers.get(id);
      const place = (after.places.get(id) ?? []).find((entry) => entry.shared_place_id === plan.buildingId);
      const verdict = place?.schedule_check && typeof place.schedule_check === "object" ? String((place.schedule_check as Record<string, unknown>).verdict ?? "") : "not read";
      console.log(`  ${String(row?.name ?? id)}  ${String(row?.status ?? "?")}  validated ${String(row?.validated_at ?? "—")}  place ${place ? String(place.id) : "none"}  board: ${place ? verdict : "—"}`);
    }
  } catch (error) {
    console.error(`
PROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

async function seatInBuildingRows(plan: { customerIds: string[] }) {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const customers = await getSupabaseAdmin()
    .from("phoenix_crm_customers")
    .select("id, name, seat_id, status, list_type, intake_timings, validated_at")
    .in("id", plan.customerIds);
  if (customers.error) throw customers.error;
  const places = await getSupabaseAdmin()
    .from("phoenix_crm_places")
    .select("id, customer_id, shared_place_id, schedule_check")
    .in("customer_id", plan.customerIds)
    .eq("status", "active");
  if (places.error) throw places.error;
  const byPlace = new Map<string, Array<Record<string, unknown>>>();
  for (const row of (places.data ?? []) as Array<Record<string, unknown>>) {
    const key = String(row.customer_id);
    byPlace.set(key, [...(byPlace.get(key) ?? []), row]);
  }
  return {
    customers: new Map(((customers.data ?? []) as Array<Record<string, unknown>>).map((row) => [String(row.id), row])),
    places: byPlace,
  };
}

/** The camera items this run names, as Camera reviews holds them, with the customer each was sent about. */
async function cameraItemRows(itemIds: string[]) {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const read = await getSupabaseAdmin()
    .from("phoenix_crm_camera_items")
    .select("id, seat_id, rep_hr_id, customer_id, outcome, decision, visit_id, validated_place_id")
    .in("id", itemIds);
  if (read.error) throw read.error;
  const rows = (read.data ?? []) as Array<Record<string, unknown>>;
  const names = await getSupabaseAdmin()
    .from("phoenix_crm_customers")
    .select("id, name")
    .in("id", rows.map((row) => row.customer_id).filter((id): id is string => typeof id === "string"));
  if (names.error) throw names.error;
  const nameOf = new Map(((names.data ?? []) as Array<Record<string, unknown>>).map((row) => [String(row.id), String(row.name)]));
  return new Map(rows.map((row) => [String(row.id), { ...row, name: nameOf.get(String(row.customer_id)) ?? "no customer" } as Record<string, unknown>]));
}

/** Every item is there and still waiting, or the run stops before anything is written. */
async function waitingCameraItems(itemIds: string[]) {
  const items = await cameraItemRows(itemIds);
  const problems: string[] = [];
  for (const id of itemIds) {
    const row = items.get(id);
    if (!row) problems.push(`${id}: no such camera item`);
    else if (row.outcome !== "waiting") problems.push(`${String(row.name)}: ${String(row.outcome)}, not waiting`);
    else console.log(`  ${String(row.name)}  ${String(row.seat_id)}  sent by ${String(row.rep_hr_id)}  ${id}`);
  }
  if (problems.length > 0) fail(`these items cannot be used:\n  ${problems.join("\n  ")}`, 1);
  return items;
}

/** The Super Admin's viewer behind the module's own gate, and the building the run names. */
async function buildingForCameraBoards(owner: AccessContext, buildingId: string) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "approve");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const before = await crmBuildingRows(buildingId);
  if (!before.building) fail(`--building ${buildingId}: no such building`, 1);
  console.log(`Building:\n${describeCrmBuilding(before)}`);
  return resolvePhoenixCrmViewer(owner);
}

/** Boards from the Phoenix Camera onto a building's timetable. The dry run stops before the photos are uploaded. */
async function runAddCameraBoards(plan: Extract<OwnerOpsPlan, { job: "add-camera-boards" }>, owner: AccessContext) {
  const viewer = await buildingForCameraBoards(owner, plan.buildingId);
  console.log("The boards sent about:");
  await waitingCameraItems(plan.itemIds);
  if (plan.apply) {
    const { addCameraBoardsToVenue } = await import("@/lib/phoenix-crm/server/camera-boards");
    console.log(`\nThe app added them: ${JSON.stringify(await addCameraBoardsToVenue(viewer, { sharedPlaceId: plan.buildingId, itemIds: plan.itemIds }))}`);
  } else {
    console.log(`\nWould add ${plan.itemIds.length} photo(s) to the building's timetable (addCameraBoardsToVenue). The dry run uploads nothing.`);
  }
  return proveCrmBuilding(plan);
}

/** Customers seated in the building whom its board did not validate. The dry run stops before the first approval. */
async function runConfirmSeated(plan: Extract<OwnerOpsPlan, { job: "confirm-seated" }>, owner: AccessContext) {
  const viewer = await buildingForCameraBoards(owner, plan.buildingId);
  const before = await seatInBuildingRows(plan);
  const problems: string[] = [];
  for (const id of plan.customerIds) {
    const row = before.customers.get(id);
    if (!row) problems.push(`${id}: no such customer`);
    else if (row.status !== "pending") problems.push(`${String(row.name)}: ${String(row.status)}, not waiting`);
    else if (!(before.places.get(id) ?? []).some((place) => place.shared_place_id === plan.buildingId)) problems.push(`${String(row.name)}: not seated in this building (seat-in-building first)`);
    else console.log(`  + ${String(row.list_type)}  ${String(row.name)}  ${id}`);
  }
  if (problems.length > 0) fail(`these customers cannot be confirmed:\n  ${problems.join("\n  ")}`, 1);
  if (plan.apply) {
    const { confirmSeatedCustomers } = await import("@/lib/phoenix-crm/server/camera-boards");
    const confirmed = await confirmSeatedCustomers(viewer, { sharedPlaceId: plan.buildingId, customerIds: plan.customerIds });
    console.log(`\nThe app approved ${confirmed.filter((entry) => entry.approved).length} of ${confirmed.length} seat(s)`);
  } else {
    console.log(`\nWould approve ${plan.customerIds.length} seat(s) (confirmSeatedCustomers). The dry run approves nothing.`);
  }
  try {
    const after = await seatInBuildingRows(plan);
    console.log(`\nPROOF — as the database holds it now${plan.apply ? "" : " (the dry run changed nothing)"}:`);
    for (const id of plan.customerIds) {
      const row = after.customers.get(id);
      console.log(`  ${String(row?.name ?? id)}  ${String(row?.status ?? "?")}  validated ${String(row?.validated_at ?? "—")}`);
    }
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

/** Waiting items out of Camera reviews, through its own Reject, one at a time. */
async function runCloseCameraItems(plan: Extract<OwnerOpsPlan, { job: "close-camera-items" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "update");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);
  const { decideCameraItem } = await import("@/lib/phoenix-crm/server/camera-items");
  console.log("Camera reviews holds:");
  await waitingCameraItems(plan.itemIds);
  if (plan.apply) {
    for (const id of plan.itemIds) await decideCameraItem(viewer, { id, decision: "rejected", note: plan.reason });
  } else {
    console.log(`\nWould take ${plan.itemIds.length} item(s) out of Camera reviews (decideCameraItem). The dry run decides nothing.`);
  }
  try {
    const after = await cameraItemRows(plan.itemIds);
    console.log(`\nPROOF — as the database holds it now${plan.apply ? "" : " (the dry run changed nothing)"}:`);
    for (const id of plan.itemIds) {
      const row = after.get(id);
      console.log(`  ${String(row?.name ?? id)}  ${String(row?.outcome ?? "?")}  decision ${String(row?.decision ?? "—")}`);
    }
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

/**
 * A visit id that is the same for the same seat, day and customer, in the uuid shape parseMissedVisit
 * accepts — so a second run of one sheet is answered "duplicate" by phoenix_crm_admin_enter_visit and
 * writes nothing, instead of being refused half-way as "already visited".
 */
async function missedVisitId(seatId: string, date: string, customerId: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  const hex = createHash("sha256").update(`owner-ops:enter-missed-visits:${seatId}:${date}:${customerId}`).digest("hex");
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Visits a rep made and did not record, entered through enterMissedVisit — the Super Admin's own panel.
 * The runner reads each day's panel form first (loadMissedRecordForm: the list as the panel offers it,
 * whether a plan was sent that day, who was already visited) and refuses the whole run before one write
 * when a row would be refused, because a dry run's fenced RPC never reaches the database's own checks.
 */
async function runEnterMissedVisits(plan: Extract<OwnerOpsPlan, { job: "enter-missed-visits" }>, owner: AccessContext) {
  const parsedBody = parseMissedVisitsBody(JSON.parse(fs.readFileSync(plan.bodyPath, "utf8")) as unknown);
  if (!parsedBody.ok) fail(`--body ${plan.bodyPath}: ${parsedBody.error}`, 2);
  const visits = parsedBody.visits;
  // The route's own gate (app/api/phoenix-crm/missed-records), narrowed again to the Super Admin alone in
  // territoryForMissedRecord.
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "update");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);
  const { loadMissedRecordForm, enterMissedVisit } = await import("@/lib/phoenix-crm/server/missed-records");

  const days = [...new Set(visits.map((visit) => visit.date))].sort();
  const forms = new Map<string, Awaited<ReturnType<typeof loadMissedRecordForm>>>();
  for (const day of days) forms.set(day, await loadMissedRecordForm(viewer, { seatId: plan.seatId, test: false, date: day }));
  const first = forms.get(days[0]!)!;
  console.log(`Territory: ${first.territory.name} (${plan.seatId}) — rep ${first.territory.repName ?? "?"}`);

  const problems: string[] = [];
  for (const day of days) {
    const form = forms.get(day)!;
    if (form.blockedReason) problems.push(`${day}: ${form.blockedReason}`);
    for (const activity of [form.dayActivity, ...form.dayActivities]) {
      if (activity && !activity.enteredByAdmin) console.log(`  ${day}: the rep recorded a day activity himself (${JSON.stringify(activity)})`);
    }
    console.log(`\n${day} — plan ${form.planSent ? "sent" : "NOT sent"} for this day`);
    for (const visit of visits.filter((entry) => entry.date === day)) {
      const customer = form.customers.find((option) => option.customerId === visit.customerId);
      if (!customer) {
        problems.push(`${day}: ${visit.sheetName ?? visit.customerId} is not on this territory's list`);
        continue;
      }
      if (customer.visited) problems.push(`${day}: ${customer.name} already has a visit that day`);
      console.log(
        `  ${visit.planned ? "planned  " : "UNPLANNED"} ${customer.listType.padEnd(8)} ${customer.name}`
          + `${customer.speciality ? ` (${customer.speciality})` : ""}${customer.pending ? " — not validated yet" : ""}`
          + `${customer.onSentPlan ? " — on the sent plan" : ""}${visit.sheetName ? `   ← sheet: ${visit.sheetName}` : ""}`,
      );
    }
  }
  if (problems.length > 0) fail(`the panel would refuse this entry:\n  ${problems.join("\n  ")}`, 1);

  const entered: string[] = [];
  let duplicates = 0;
  for (const visit of visits) {
    const id = await missedVisitId(plan.seatId, visit.date, visit.customerId);
    const result = await enterMissedVisit(viewer, {
      seatId: plan.seatId,
      test: false,
      id,
      customerId: visit.customerId,
      visitDate: visit.date,
      visitTime: visit.time ?? "",
      planned: visit.planned,
      kind: "single",
      picked: [],
      products: [],
      comment: visit.comment ?? "",
      reason: visit.reason ?? "",
    });
    if (result.duplicate) duplicates += 1;
    entered.push(id);
  }
  console.log(`\nThe app ${plan.apply ? "entered" : "would enter"} ${visits.length - duplicates} visit(s)${duplicates ? `; ${duplicates} were already entered by an earlier run` : ""}`);

  if (plan.apply) {
    const { writeAuditLog } = await import("@/lib/admin/audit");
    await writeAuditLog({
      actorLoginId: owner.loginId ?? null,
      entityId: plan.seatId,
      entityType: "phoenix_crm_missed_visits",
      summary: `Entered ${visits.length - duplicates} missed visit(s) for ${plan.seatId} on ${days.join(", ")} from the rep's paper sheet`,
    });
  }

  try {
    const { getSupabaseAdmin } = await import("@/lib/supabase/server");
    const after = await getSupabaseAdmin()
      .from("phoenix_crm_visits")
      .select("id, visit_date, list_type, kind, capture_source, entered_by_hr_id, rep_hr_id, is_unplanned, customer:phoenix_crm_customers(name)")
      .in("id", entered);
    if (after.error) throw after.error;
    const rows = (after.data ?? []) as Array<Record<string, unknown>>;
    console.log(`\nPROOF — ${rows.length} of ${entered.length} visit(s) on file${plan.apply ? "" : " (the dry run changed nothing)"}`);
    for (const row of rows.sort((left, right) => String(left.visit_date).localeCompare(String(right.visit_date)))) {
      const name = (row.customer as { name?: string } | null)?.name ?? "?";
      console.log(`  ${String(row.visit_date)}  ${String(row.list_type).padEnd(8)} ${name}  ${String(row.kind)} · ${String(row.capture_source)} · entered by ${String(row.entered_by_hr_id)} for ${String(row.rep_hr_id)}${row.is_unplanned ? " · unplanned" : ""}`);
    }
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

// ---------------------------------------------------------------------------------------------
// The rep tablets' own position agent (26 Nov 2026)
// ---------------------------------------------------------------------------------------------

/**
 * 🔴 THE SAME GATE THE SCREENS USE. Every Headwind route checks `company_devices / approve`
 * (app/api/devices/headwind/*), and these three jobs reach the same tables from the command line, so
 * they run that check as the owner rather than trusting that the command was typed by him.
 */
async function assertTabletDeskAccess(owner: AccessContext): Promise<void> {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "company_devices", "approve");
}

function describePositionAgent(agent: {
  installId: string; deviceNumber: string | null; model: string | null; manufacturer: string | null;
  androidVersion: string | null; agentVersion: string | null; locationPermission: string | null;
  firstSeenAt: string; lastSeenAt: string; lastFixAt: string | null; fixesReceived: number;
  boundAt: string | null; boundByHrId: string | null; revokedAt: string | null; revokedReason: string | null;
}): string {
  const hardware = [agent.manufacturer, agent.model].filter(Boolean).join(" ") || "model not reported";
  const state = agent.revokedAt
    ? `OUT OF SERVICE since ${agent.revokedAt}${agent.revokedReason ? ` — ${agent.revokedReason}` : ""}`
    : agent.deviceNumber
      ? `bound to ${agent.deviceNumber}${agent.boundByHrId ? ` by ${agent.boundByHrId}` : ""}`
      : "NOT BOUND to a tablet yet";
  return [
    `  ${agent.installId}  ${state}`,
    `      ${hardware} · Android ${agent.androidVersion ?? "?"} · agent ${agent.agentVersion ?? "?"} · location permission ${agent.locationPermission ?? "not said"}`,
    `      first hello ${agent.firstSeenAt} · last call ${agent.lastSeenAt} · ${agent.fixesReceived} fix(es)`
      + ` · last fix ${agent.lastFixAt ?? "none"}`,
  ].join("\n");
}

async function runTabletAgents(owner: AccessContext) {
  await assertTabletDeskAccess(owner);
  const { listPositionAgents } = await import("@/lib/devices/positions/agents");
  const agents = await listPositionAgents();
  console.log(`\n${agents.length} Phoenix Position install(s) have said hello:`);
  if (agents.length === 0) {
    console.log("  none — no tablet is running the app yet, or none has reached this server.");
  }
  for (const agent of agents) console.log(describePositionAgent(agent));
  return { employees: [], focus: {}, proofDone: true };
}

async function runStartTabletAgent(plan: Extract<OwnerOpsPlan, { job: "start-tablet-agent" }>, owner: AccessContext) {
  await assertTabletDeskAccess(owner);
  const { startPositionAgentOnTablet } = await import("@/lib/devices/positions/start");
  const { getAgentForDevice } = await import("@/lib/devices/positions/agents");

  const before = await getAgentForDevice(plan.deviceNumber);
  console.log(`\nBefore: ${before ? `${plan.deviceNumber} already has an install bound` : `no install is bound to ${plan.deviceNumber}`}`);
  if (before) console.log(describePositionAgent(before));

  const started = await startPositionAgentOnTablet({ deviceNumber: plan.deviceNumber }, OWNER_LOGIN_ID);
  console.log(`\n${started.message}`);

  // PROOF — the install list as the desk reads it. A hello takes as long as the tablet takes to
  // receive the message, so a run that shows nothing new here has not failed: read it again in a
  // minute with `tablet-agents`.
  const { listPositionAgents } = await import("@/lib/devices/positions/agents");
  const agents = await listPositionAgents();
  console.log(`\nPROOF — ${agents.length} install(s) have said hello:`);
  if (agents.length === 0) console.log("  none yet — the tablet has not received the message or has not run the app");
  for (const agent of agents) console.log(describePositionAgent(agent));
  return { employees: [], focus: {}, proofDone: true };
}

async function runBindTabletAgent(plan: Extract<OwnerOpsPlan, { job: "bind-tablet-agent" }>, owner: AccessContext) {
  await assertTabletDeskAccess(owner);
  const { bindPositionAgent, getPositionAgent, listAgentFixes } = await import("@/lib/devices/positions/agents");
  const before = await getPositionAgent(plan.installId);
  console.log(`\nBefore:`);
  console.log(before ? describePositionAgent(before) : `  ${plan.installId}: no install has said hello with that id`);
  const bound = await bindPositionAgent({ actor: OWNER_LOGIN_ID, deviceNumber: plan.deviceNumber, installId: plan.installId });
  console.log("\nThe app accepted it:");
  console.log(describePositionAgent(bound));

  // PROOF — the tablet's own trail, read the way the Tablet Dashboard reads it. On a dry run the write
  // was answered without being sent, so this shows the trail as it still is.
  const trail = await listAgentFixes(plan.deviceNumber, 5);
  console.log(`\nPROOF — ${plan.deviceNumber}'s agent trail as the tablet page reads it:`);
  if (trail.error) console.log(`  could not be read: ${trail.error}`);
  else if (trail.fixes.length === 0) console.log("  no fix carries this tablet's number yet");
  for (const fix of trail.fixes) {
    console.log(`  ${fix.recordedAt}  ${fix.latitude}, ${fix.longitude}  ±${fix.accuracyM ?? "?"} m  battery ${fix.batteryLevel ?? "?"}%${fix.mock ? "  MOCK" : ""}`);
  }
  if (plan.apply && bound.deviceNumber !== plan.deviceNumber) {
    // Exit 3, never a refusal: the write has already happened, and "refused" would read as "nothing changed".
    console.error("\nPROOF FAILED — the bind reported success but the row does not name that tablet.");
    process.exitCode = 3;
  }
  return { employees: [], focus: {}, proofDone: true };
}

async function runRevokeTabletAgent(plan: Extract<OwnerOpsPlan, { job: "revoke-tablet-agent" }>, owner: AccessContext) {
  await assertTabletDeskAccess(owner);
  const { revokePositionAgent, getPositionAgent } = await import("@/lib/devices/positions/agents");
  const before = await getPositionAgent(plan.installId);
  console.log(`\nBefore:`);
  console.log(before ? describePositionAgent(before) : `  ${plan.installId}: no install has said hello with that id`);
  console.log(`Reason: ${plan.reason}`);
  const revoked = await revokePositionAgent({ actor: OWNER_LOGIN_ID, installId: plan.installId, reason: plan.reason });
  console.log("\nThe app accepted it:");
  console.log(describePositionAgent(revoked));
  if (plan.apply && !revoked.revokedAt) {
    console.error("\nPROOF FAILED — the install reported out of service but the row still has no revoked time.");
    process.exitCode = 3;
  }
  return { employees: [], focus: {}, proofDone: true };
}

async function runMatchAppVersion(plan: Extract<OwnerOpsPlan, { job: "match-app-version" }>, owner: AccessContext) {
  await assertTabletDeskAccess(owner);
  const { matchHeadwindVersionsToFiles, readHeadwindApplicationRow } = await import("@/lib/devices/headwind/versions");

  const before = await readHeadwindApplicationRow(plan.applicationId);
  console.log(
    `\nBefore: app ${plan.applicationId} — ${before.name ?? before.pkg} asks for ${before.version ?? "?"} / versionCode ${before.versionCode ?? "?"}`,
  );

  // 🔴 A DRY RUN'S WRITES ARE ANSWERED AND NEVER SENT, so the function's own read-back would find the
  // row unchanged and refuse over a change nobody made. It is told not to prove, and the proof below
  // reports itself as NOT DONE rather than as a pass.
  const done = await matchHeadwindVersionsToFiles(
    { applicationId: plan.applicationId, proveStored: plan.apply },
    OWNER_LOGIN_ID,
  );
  console.log(`\n${done.message}`);
  for (const match of [...done.changed, ...done.level]) {
    console.log(
      `  version ${match.versionId}  ${match.was.version ?? "?"} / ${match.was.versionCode ?? "?"}` +
        ` ${match.level ? "=" : "→"} ${match.now.version} / ${match.now.versionCode}  ${match.url}`,
    );
  }

  if (!plan.apply) {
    console.log(
      "\nPROOF NOT DONE — nothing was sent, so the row still asks for what it asked for. " +
        "Run it again with --apply to move the row and read it back.",
    );
    return { employees: [], focus: {}, proofDone: true };
  }

  // PROOF — the rows as the server holds them now, read again from scratch.
  const after = await matchHeadwindVersionsToFiles({ applicationId: plan.applicationId }, OWNER_LOGIN_ID);
  console.log(`\nPROOF — read again: ${after.message}`);
  if (after.changed.length) {
    console.error("\nPROOF FAILED — a second read still found a row that disagrees with its own file.");
    process.exitCode = 3;
  }
  return { employees: [], focus: {}, proofDone: true };
}

async function runLockRepTablets(plan: Extract<OwnerOpsPlan, { job: "lock-rep-tablets" }>, owner: AccessContext) {
  await assertTabletDeskAccess(owner);
  const { lockRepTablets, resolveHeadwindRules, setHeadwindRestrictions } = await import("@/lib/devices/headwind/configurations");
  const { describeTabletLock, MOBILE_DATA_CANNOT_BE_HELD, REP_TABLET_LOCK_SET } = await import("@/lib/devices/headwind/restrictions");

  console.log("\nThe locks, and what each costs a rep:");
  for (const token of REP_TABLET_LOCK_SET) console.log(`  ${describeTabletLock(token)}`);
  console.log(`\n🔴 ${MOBILE_DATA_CANNOT_BE_HELD}`);

  const rules = await resolveHeadwindRules("rep");
  console.log(`\nBefore — ${rules.length} rep set(s) of rules: ${rules.map((set) => `${set.name} (${set.id})`).join(", ")}`);

  // The dry run's PUT is answered by the fence, so the read-back is told to stand down (it would find
  // the old locks and refuse over a change nobody made) and the proof says so instead of passing.
  const done = await lockRepTablets(OWNER_LOGIN_ID, fetch, process.env, undefined, plan.apply);
  console.log(`\n${plan.apply ? "Done on" : "Would be done on"}: ${done.reached.join(", ")}`);
  for (const result of done.results) {
    console.log(`  ${result.name}: ${result.added.length ? `adds ${result.added.join(", ")}` : "already carried them all"}`);
    console.log(`      ${plan.apply ? "now" : "would be"}: ${result.restrictions.join(",")}`);
  }

  if (!plan.apply) {
    console.log("\nPROOF NOT DONE — nothing was sent to the tablet server. Run it again with --apply to lock and read back.");
    return { employees: [], focus: {}, proofDone: true };
  }

  // PROOF — every rep set carries every lock, read back off the server.
  const after = await resolveHeadwindRules("rep");
  const missing: string[] = [];
  for (const set of after) {
    const { restrictions } = await setHeadwindRestrictions({ add: [], configurationId: set.id }, OWNER_LOGIN_ID);
    for (const token of REP_TABLET_LOCK_SET) if (!restrictions.includes(token)) missing.push(`${set.name}: ${token}`);
  }
  console.log(`\nPROOF — ${missing.length ? `NOT on ${missing.join("; ")}` : "every rep set of rules carries every lock, read back off the server"}`);
  if (missing.length) {
    console.error("\nPROOF FAILED — a lock is missing from a rep set of rules, so those tablets are not protected.");
    process.exitCode = 3;
  }
  return { employees: [], focus: {}, proofDone: true };
}

async function runSyncInsuranceMaster(plan: Extract<OwnerOpsPlan, { job: "sync-insurance-master" }>, owner: AccessContext) {
  const { syncEmployeeMasterFromMedicalInsurance } = await import("@/lib/medical-insurance/service");
  const { MASTER_SYNC_FIELD_LABELS } = await import("@/lib/medical-insurance/master-sync");
  const result = await syncEmployeeMasterFromMedicalInsurance(owner);
  const verb = plan.apply ? "Filled" : "Would fill";
  console.log(`\nPolicy ${result.policyNumber ?? "(not numbered yet)"}, monthly cost of ${result.costMonth}. ${verb} ${result.updated.length} employee record(s):`);
  for (const update of result.updated) console.log(`  ${update.name} (${update.hrId}) — ${update.lines.join("; ")}`);
  if (result.unpriced.length > 0) {
    console.log(`\nCost not written — the module cannot price someone on their row (${result.unpriced.length}):`);
    for (const item of result.unpriced) console.log(`  ${item.name} (${item.hrId}) — ${item.people} person(s) unpriced`);
  }
  if (result.unmatched.length > 0) {
    console.log(`\nCharged by the module under an HR id no employee record holds — nothing written for them (${result.unmatched.length}):`);
    for (const item of result.unmatched) console.log(`  "${item.hrId}" — EGP ${item.amount.toFixed(2)} a month`);
  }
  if (result.failed.length > 0) {
    console.log(`\nNot written (${result.failed.length}):`);
    for (const item of result.failed) console.log(`  ${item.name} (${item.hrId}) — ${item.error}`);
    process.exitCode = 1;
  }
  console.log(`\nDiffer on both sides — left for a person to settle (${result.differences.length}):`);
  for (const item of result.differences) {
    console.log(`  ${item.name} (${item.hrId}) — ${MASTER_SYNC_FIELD_LABELS[item.field]}: Employee Master ${item.master}, register ${item.register}`);
  }

  // The proof: the rows read back as the database holds them now.
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const hrIds = result.updated.map((update) => update.hrId);
  if (hrIds.length > 0) {
    const { data, error } = await getSupabaseAdmin()
      .from("employees")
      .select("hr_id, medical_insurance, medical_insurance_number, national_id, birth_date, gender, mobile_number")
      .in("hr_id", hrIds);
    if (error) throw new Error(`the proof read failed: ${error.message}`);
    console.log(`\nPROOF — the Employee Master rows as they are now${plan.apply ? "" : " (the dry run changed nothing)"}:`);
    for (const row of (data ?? []) as Array<Record<string, unknown>>) console.log(`  ${JSON.stringify(row)}`);
  }
  return { employees: [], focus: {}, proofDone: true };
}

async function runEndInsuranceCover(plan: Extract<OwnerOpsPlan, { job: "end-insurance-cover" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  const { getMedicalInsuranceView, updateMedicalInsuranceMember } = await import("@/lib/medical-insurance/service");
  // The same check the Add/Remove screen's PATCH makes before it ends anyone.
  await assertPermission(owner, "medical_insurance", "update");
  const view = await getMedicalInsuranceView();
  if (!view) throw new Error("there is no medical insurance policy in force");
  const removals = new Map(view.actions.filter((action) => action.kind === "remove" && action.memberId && action.hrId).map((action) => [action.hrId!.toUpperCase(), action]));
  const chosen = plan.hrIds.map((hrId) => ({ action: removals.get(hrId.toUpperCase()) ?? null, hrId }));
  const missing = chosen.filter((item) => !item.action).map((item) => item.hrId);
  // Never a guessed end day: someone the screen does not list to remove is not this job's to end.
  if (missing.length > 0) throw new Error(`the Add/Remove screen lists no removal for ${missing.join(", ")} — nothing was ended`);
  const verb = plan.apply ? "Ending" : "Would end";
  const memberIds: string[] = [];
  for (const { action } of chosen) {
    const item = action!;
    console.log(`  ${verb} ${item.name} (${item.hrId}) — cover ends ${item.effectiveOn}${item.voidFromStart ? " (voided from its first day)" : ""}: ${item.reason}`);
    await updateMedicalInsuranceMember(owner, item.memberId!, { action: "end", coverageEnd: item.effectiveOn, endReason: item.reason });
    memberIds.push(item.memberId!);
  }

  // The proof: each person's row, and their family's, as the register holds them now.
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const { data, error } = await getSupabaseAdmin()
    .from("medical_insurance_members")
    .select("hr_id, full_name, member_type, coverage_starts_on, coverage_ends_on, end_reason")
    .or(`id.in.(${memberIds.join(",")}),principal_member_id.in.(${memberIds.join(",")})`);
  if (error) throw new Error(`the proof read failed: ${error.message}`);
  console.log(`\nPROOF — the register rows as they are now${plan.apply ? "" : " (the dry run changed nothing)"}:`);
  for (const row of (data ?? []) as Array<Record<string, unknown>>) console.log(`  ${JSON.stringify(row)}`);
  return { employees: [], focus: {}, proofDone: true };
}

async function runReinstateInsuranceCover(plan: Extract<OwnerOpsPlan, { job: "reinstate-insurance-cover" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  const { updateMedicalInsuranceMember } = await import("@/lib/medical-insurance/service");
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  // The same check the register's PATCH makes before it puts anyone back.
  await assertPermission(owner, "medical_insurance", "update");
  const supabase = getSupabaseAdmin();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  const { data: policies, error: policyError } = await supabase
    .from("medical_insurance_policies")
    .select("id, starts_on, ends_on")
    .lte("starts_on", today)
    .gte("ends_on", today);
  if (policyError) throw new Error(`the policy read failed: ${policyError.message}`);
  if ((policies ?? []).length !== 1) throw new Error(`expected one policy in force on ${today}, found ${(policies ?? []).length} — nothing was put back`);
  const policyId = (policies![0] as { id: string }).id;
  const hrIds = plan.hrIds.map((hrId) => hrId.toUpperCase());
  const { data, error } = await supabase
    .from("medical_insurance_members")
    .select("id, hr_id, full_name, coverage_ends_on, end_reason")
    .eq("policy_id", policyId)
    .eq("member_type", "employee")
    .in("hr_id", hrIds)
    .not("coverage_ends_on", "is", null);
  if (error) throw new Error(`the register read failed: ${error.message}`);
  const rows = (data ?? []) as Array<{ id: string; hr_id: string; full_name: string; coverage_ends_on: string; end_reason: string | null }>;
  // Every name is settled before anything is written, so a refusal changes nobody.
  const chosen = hrIds.map((hrId) => ({ hrId, rows: rows.filter((row) => row.hr_id.toUpperCase() === hrId) }));
  const none = chosen.filter((item) => item.rows.length === 0).map((item) => item.hrId);
  if (none.length > 0) throw new Error(`no ended cover on the policy in force for ${none.join(", ")} — nothing was put back`);
  const many = chosen.filter((item) => item.rows.length > 1).map((item) => item.hrId);
  if (many.length > 0) throw new Error(`more than one ended row for ${many.join(", ")}, so which to put back is the register's call — nothing was put back`);
  const verb = plan.apply ? "Putting back" : "Would put back";
  const memberIds: string[] = [];
  for (const { rows: [row] } of chosen) {
    console.log(`  ${verb} ${row.full_name} (${row.hr_id}) — ended ${row.coverage_ends_on}: ${row.end_reason ?? "no reason"}`);
    await updateMedicalInsuranceMember(owner, row.id, { action: "reinstate" });
    memberIds.push(row.id);
  }
  const { data: proof, error: proofError } = await supabase
    .from("medical_insurance_members")
    .select("hr_id, full_name, member_type, coverage_starts_on, coverage_ends_on, end_reason")
    .or(`id.in.(${memberIds.join(",")}),principal_member_id.in.(${memberIds.join(",")})`);
  if (proofError) throw new Error(`the proof read failed: ${proofError.message}`);
  console.log(`
PROOF — the register rows as they are now${plan.apply ? "" : " (the dry run changed nothing)"}:`);
  for (const row of (proof ?? []) as Array<Record<string, unknown>>) console.log(`  ${JSON.stringify(row)}`);
  return { employees: [], focus: {}, proofDone: true };
}

type CrmRestoreRows = { review: Record<string, unknown> | null; place: Record<string, unknown> | null; customer: Record<string, unknown> | null };

async function crmRestoreRows(reviewId: string): Promise<CrmRestoreRows> {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const supabase = getSupabaseAdmin();
  const review = await supabase
    .from("phoenix_crm_validation_reviews")
    .select("id, status, seat_id, customer_id, place_id, refusal_reason, decided_by_hr_id, decided_at")
    .eq("id", reviewId)
    .maybeSingle();
  if (review.error) throw review.error;
  const row = review.data as Record<string, unknown> | null;
  if (!row) return { review: null, place: null, customer: null };
  const place = await supabase.from("phoenix_crm_places").select("id, status, retired_at, label").eq("id", String(row.place_id)).maybeSingle();
  if (place.error) throw place.error;
  const customer = await supabase
    .from("phoenix_crm_customers")
    .select("id, name, list_type, status, validated_at, seat_id")
    .eq("id", String(row.customer_id))
    .maybeSingle();
  if (customer.error) throw customer.error;
  return { review: row, place: place.data as Record<string, unknown> | null, customer: customer.data as Record<string, unknown> | null };
}

function describeCrmRestore(rows: CrmRestoreRows): string {
  const { review, place, customer } = rows;
  return [
    `  customer  ${String(customer?.name ?? "?")}  (${String(customer?.list_type ?? "?")}, ${String(customer?.status ?? "?")}, validated ${String(customer?.validated_at ?? "—")}) on ${String(customer?.seat_id ?? "?")}`,
    `  place     ${String(place?.status ?? "?")}${place?.retired_at ? ` (retired ${String(place.retired_at)})` : ""}`,
    `  review    ${String(review?.status ?? "?")}${review?.refusal_reason ? ` — refused as ${String(review.refusal_reason)}` : ""}, decided by ${String(review?.decided_by_hr_id ?? "—")} at ${String(review?.decided_at ?? "—")}`,
  ].join("\n");
}

/**
 * A rejected place approved after all, through Place checks' own restoreValidation (the route's gate first),
 * and with --name the customer renamed through the Super Admin's own editCustomerName afterwards — the edit
 * refuses a dropped customer, and the restore is what puts him back on the list. No note goes to the rep.
 */
async function runRestoreCrmValidation(plan: Extract<OwnerOpsPlan, { job: "restore-crm-validation" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "approve");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);
  const { restoreValidation } = await import("@/lib/phoenix-crm/server/validation-reviews");
  const { customerNameOf, editCustomerName } = await import("@/lib/phoenix-crm/server/customer-name-edit");

  const before = await crmRestoreRows(plan.reviewId);
  if (!before.review || !before.customer) fail(`--review ${plan.reviewId}: no such validation review`, 1);
  console.log(`Before:
${describeCrmRestore(before)}`);
  if (before.review.status !== "rejected") fail(`the review is ${String(before.review.status)}, not rejected — there is nothing to approve after all`, 1);
  // The edit's own rule for the name, read before anything is written (a PM doctor needs his full name).
  const name = plan.name === null ? null : customerNameOf(String(before.customer.list_type ?? ""), { name: plan.name });
  if (name !== null) console.log(`  name      ${String(before.customer.name)}  ->  ${name}`);

  const restored = await restoreValidation(viewer, { reviewId: plan.reviewId });
  console.log(`
The app ${plan.apply ? "approved" : "would approve"} it after all: validated ${restored.validated}${restored.waitingForBuilding ? ", waiting for its building" : ""}`);

  if (name !== null) {
    if (plan.apply) {
      const renamed = await editCustomerName(viewer, { customerId: String(before.customer.id), name });
      console.log(`The app ${renamed.changed ? "renamed" : "kept"} the customer: ${renamed.customerName}`);
    } else {
      // The edit refuses a dropped customer, and the dry run's restore was rolled back, so it is not sent.
      console.log(`Would then rename the customer to ${name} (editCustomerName, once the restore has put him back on the list)`);
    }
  }

  try {
    console.log(`
PROOF — as the database holds it now${plan.apply ? "" : " (the dry run changed nothing)"}:
${describeCrmRestore(await crmRestoreRows(plan.reviewId))}`);
  } catch (error) {
    console.error(`
PROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

/**
 * A validation still waiting for the Super Admin, approved through Place checks' own decideValidationReview (the
 * route's gate first). A rejected review is refused: taking a rejection back is restore-crm-validation.
 */
async function runApproveCrmValidation(plan: Extract<OwnerOpsPlan, { job: "approve-crm-validation" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "approve");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);
  const { decideValidationReview } = await import("@/lib/phoenix-crm/server/validation-reviews");

  const before = await crmRestoreRows(plan.reviewId);
  if (!before.review || !before.customer) fail(`--review ${plan.reviewId}: no such validation review`, 1);
  console.log(`Before:
${describeCrmRestore(before)}`);
  if (before.review.status !== "pending") fail(`the review is ${String(before.review.status)}, not waiting — ${before.review.status === "rejected" ? "use restore-crm-validation" : "there is nothing to approve"}`, 1);

  const decided = await decideValidationReview(viewer, { reviewId: plan.reviewId, decision: "approve" });
  console.log(`
The app ${plan.apply ? "approved" : "would approve"} it: ${decided.status}${decided.waitingForBuilding ? ", waiting for its building" : ""}`);

  try {
    console.log(`
PROOF — as the database holds it now${plan.apply ? "" : " (the dry run changed nothing)"}:
${describeCrmRestore(await crmRestoreRows(plan.reviewId))}`);
  } catch (error) {
    console.error(`
PROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

/**
 * Place checks' "Reject" on a validation still waiting for the Super Admin, through its own decideValidationReview
 * (the route's gate first). Only a review still waiting: an approval is taken back on its own row, by eye.
 */
async function runRejectCrmValidation(plan: Extract<OwnerOpsPlan, { job: "reject-crm-validation" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "approve");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);
  const { decideValidationReview } = await import("@/lib/phoenix-crm/server/validation-reviews");
  const { parseValidationRefusalReason, VALIDATION_REFUSAL_REASONS, validationRefusalLabel } = await import("@/lib/phoenix-crm/validation-feedback");

  const reason = parseValidationRefusalReason(plan.reason);
  if (!reason) fail(`--reason ${plan.reason}: choose one of ${VALIDATION_REFUSAL_REASONS.map((known) => known.key).join(", ")}`, 1);
  const before = await crmRestoreRows(plan.reviewId);
  if (!before.review || !before.customer) fail(`--review ${plan.reviewId}: no such validation review`, 1);
  console.log(`Before:\n${describeCrmRestore(before)}\n  reason    ${validationRefusalLabel(reason)}`);
  if (before.review.status !== "pending") fail(`the review is ${String(before.review.status)}, not waiting — there is nothing to reject`, 1);

  const decided = await decideValidationReview(viewer, { reviewId: plan.reviewId, decision: "reject", refusalReason: reason });
  console.log(`\nThe app ${plan.apply ? "rejected" : "would reject"} it: ${decided.status}`);

  try {
    console.log(`\nPROOF — as the database holds it now${plan.apply ? "" : " (the dry run changed nothing)"}:\n${describeCrmRestore(await crmRestoreRows(plan.reviewId))}`);
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

/** An off-plan visit as the database holds it: where it waits, who took each step, and its version. */
async function offPlanVisitRow(visitId: string): Promise<Record<string, unknown> | null> {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_unplanned_visits")
    .select(
      "visit_id, seat_id, rep_hr_id, visit_date, status, version, is_test, manager_decided_by_hr_id, manager_decided_at, " +
        "sfe_decided_by_hr_id, sfe_decided_at, customer:phoenix_crm_customers!customer_id(name)",
    )
    .eq("visit_id", visitId)
    .maybeSingle();
  if (error) throw error;
  return (data as Record<string, unknown> | null) ?? null;
}

function describeOffPlanVisit(row: Record<string, unknown> | null): string {
  if (!row) return "  (no such off-plan visit)";
  const customer = Array.isArray(row.customer) ? row.customer[0] : row.customer;
  const name = String((customer as Record<string, unknown> | null)?.name ?? "?");
  return [
    `  visit     ${name} on ${String(row.visit_date)}, ${String(row.rep_hr_id)} (${String(row.seat_id)})`,
    `  status    ${String(row.status)}, version ${String(row.version)}`,
    `  manager   ${String(row.manager_decided_by_hr_id ?? "—")} at ${String(row.manager_decided_at ?? "—")}`,
    `  SFE       ${String(row.sfe_decided_by_hr_id ?? "—")} at ${String(row.sfe_decided_at ?? "—")}`,
  ].join("\n");
}

/**
 * The Team tab's "Approve" on one off-plan visit, pressed as the Administrator through the route's own gate and
 * decideUnplannedVisit, at the step the visit waits at — one step per run, with the version it holds now, exactly
 * as his card sends it. A decided visit, a test visit and a recorded visit still waiting for him are refused.
 */
async function runApproveOffPlanVisit(plan: Extract<OwnerOpsPlan, { job: "approve-offplan-visit" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "approve");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);
  const { decideUnplannedVisit } = await import("@/lib/phoenix-crm/server/unplanned");

  const before = await offPlanVisitRow(plan.visitId);
  if (!before) fail(`--visit ${plan.visitId}: no such off-plan visit`, 1);
  console.log(`Before:\n${describeOffPlanVisit(before)}`);
  if (before.is_test === true) fail("this is a test-account visit; decide it from the Test accounts tab", 1);
  if (before.status !== "manager_pending" && before.status !== "sfe_pending") {
    fail(`the visit is ${String(before.status)}, not waiting at the manager's or SFE's step — there is nothing to approve`, 1);
  }

  const decided = await decideUnplannedVisit(viewer, { visitId: plan.visitId, decision: "approve", expectedVersion: Number(before.version) });
  console.log(`\nThe app ${plan.apply ? "approved" : "would approve"} the ${before.status === "manager_pending" ? "manager's" : "SFE"} step: now ${decided.status}`);

  try {
    console.log(`\nPROOF — as the database holds it now${plan.apply ? "" : " (the dry run changed nothing)"}:\n${describeOffPlanVisit(await offPlanVisitRow(plan.visitId))}`);
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

/** A building as the database holds it, with who is seated in it. */
async function crmBuildingRows(buildingId: string) {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const supabase = getSupabaseAdmin();
  const building = await supabase
    .from("phoenix_crm_shared_places")
    .select("id, name, kind, seat_id, status, decided_by_hr_id, decided_at, timetable_exempt_at, timetable_exempt_by_hr_id, schedule_photo_path")
    .eq("id", buildingId)
    .maybeSingle();
  if (building.error) throw building.error;
  const seated = await supabase.from("phoenix_crm_places").select("customer_id, status").eq("shared_place_id", buildingId);
  if (seated.error) throw seated.error;
  return { building: building.data as Record<string, unknown> | null, seated: (seated.data ?? []) as Array<Record<string, unknown>> };
}

function describeCrmBuilding(read: Awaited<ReturnType<typeof crmBuildingRows>>): string {
  const row = read.building;
  if (!row) return "  no such building";
  return [
    `  building  ${String(row.name)} · ${String(row.kind)} · ${String(row.seat_id)} · ${String(row.status)}`,
    `            decided ${row.decided_at ? `${String(row.decided_at)} by ${String(row.decided_by_hr_id ?? "—")}` : "not yet"}`,
    `            timetable ${row.schedule_photo_path ? "on file" : "none on file"}; no-timetable marker ${row.timetable_exempt_at ? `set ${String(row.timetable_exempt_at)} by ${String(row.timetable_exempt_by_hr_id ?? "—")}` : "not set"}`,
    `            seated    ${read.seated.length} place(s), ${read.seated.filter((place) => place.status === "active").length} active`,
  ].join("\n");
}

/** Place checks' Approve on a building, through its own decideSharedPlace (the route's gate first). */
async function runApproveCrmBuilding(plan: Extract<OwnerOpsPlan, { job: "approve-crm-building" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "approve");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);
  const { decideSharedPlace } = await import("@/lib/phoenix-crm/server/shared-places");

  const before = await crmBuildingRows(plan.buildingId);
  if (!before.building) fail(`--building ${plan.buildingId}: no such building`, 1);
  console.log(`Before:
${describeCrmBuilding(before)}`);

  const decided = await decideSharedPlace(viewer, { sharedPlaceId: plan.buildingId, decision: "approve" });
  console.log(`
The app ${plan.apply ? "approved" : "would approve"} ${decided.name}: ${decided.status}`);
  return proveCrmBuilding(plan);
}

/** The Super Admin's "This building has no timetable", through its own setSharedPlaceNoTimetable (the route's gate first). */
async function runCrmBuildingNoTimetable(plan: Extract<OwnerOpsPlan, { job: "crm-building-no-timetable" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "update");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);
  const { setSharedPlaceNoTimetable } = await import("@/lib/phoenix-crm/server/failing-timetables");

  const before = await crmBuildingRows(plan.buildingId);
  if (!before.building) fail(`--building ${plan.buildingId}: no such building`, 1);
  console.log(`Before:
${describeCrmBuilding(before)}`);

  const declared = await setSharedPlaceNoTimetable(viewer, { sharedPlaceId: plan.buildingId, declared: true });
  console.log(`
The app ${plan.apply ? "declared" : "would declare"} that ${declared.name} has no timetable`);
  return proveCrmBuilding(plan);
}

async function proveCrmBuilding(plan: { apply: boolean; buildingId: string }) {
  try {
    console.log(`
PROOF — as the database holds it now${plan.apply ? "" : " (the dry run changed nothing)"}:
${describeCrmBuilding(await crmBuildingRows(plan.buildingId))}`);
  } catch (error) {
    console.error(`
PROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

/** A Phoenix Support ticket as the desk reads it, with its last few messages. */
async function supportTicketRows(ticketNumber: number) {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const supabase = getSupabaseAdmin();
  const ticket = await supabase
    .from("support_bot_conversations")
    .select("id, ticket_number, person_name, status, language, summary")
    .eq("ticket_number", ticketNumber)
    .maybeSingle();
  if (ticket.error) throw ticket.error;
  const row = ticket.data as Record<string, unknown> | null;
  if (!row) return { ticket: null, messages: [] as Array<Record<string, unknown>> };
  const messages = await supabase
    .from("support_bot_messages")
    .select("author, direction, send_error, created_at")
    .eq("conversation_id", String(row.id))
    .order("created_at", { ascending: false })
    .limit(3);
  if (messages.error) throw messages.error;
  return { ticket: row, messages: (messages.data ?? []) as Array<Record<string, unknown>> };
}

/**
 * The owner's reply on a handed-over ticket, through the desk's own gate and its own replyToSupportTicket. The
 * dry run stops before the sender: the test-account fence holds database writes, not a Telegram send.
 */
async function runSupportReply(plan: Extract<OwnerOpsPlan, { job: "support-reply" }>, owner: AccessContext) {
  const { supportChatDesk } = await import("@/app/api/admin/support-bot/_lib/http");
  const desk = await supportChatDesk(owner);
  if (desk.forbidden || !desk.actor) fail("the Phoenix Support desk refused this account", 1);
  const { SUPPORT_OWNER_REPLY_MAX } = await import("@/lib/support-bot/rules");
  const { readFileSync } = await import("node:fs");
  const replyText = readFileSync(plan.textPath, "utf8").replace(/\r\n/g, "\n").trim();
  if (!replyText) fail(`--text-file ${plan.textPath} is empty`, 2);
  if (replyText.length > SUPPORT_OWNER_REPLY_MAX) fail(`the reply is ${replyText.length} characters; one message holds ${SUPPORT_OWNER_REPLY_MAX}`, 2);

  const before = await supportTicketRows(plan.ticketNumber);
  if (!before.ticket) fail(`PS-${plan.ticketNumber}: no such ticket`, 1);
  console.log(`Ticket PS-${plan.ticketNumber} · ${String(before.ticket.person_name)} · ${String(before.ticket.status)} · ${String(before.ticket.language)}
  ${String(before.ticket.summary ?? "")}
Reply (${replyText.length} characters):
${replyText}`);
  if (before.ticket.status !== "handed_over") fail(`the ticket is ${String(before.ticket.status)}, not with the owner — nothing is sent`, 1);
  if (!plan.apply) {
    console.log("\nWould send it under the owner's name. The dry run never calls the sender.");
    return { employees: [] as string[], focus: {}, proofDone: true };
  }

  const { replyToSupportTicket } = await import("@/lib/support-bot/admin");
  const result = await replyToSupportTicket({ actor: desk.actor, conversationId: String(before.ticket.id), text: replyText });
  console.log(`\nThe desk answered: ${JSON.stringify(result)}`);
  try {
    const after = await supportTicketRows(plan.ticketNumber);
    console.log(`
PROOF — the ticket's last messages, newest first:
${after.messages.map((message) => `  ${String(message.created_at)} ${String(message.direction)} ${String(message.author)}${message.send_error ? ` NOT DELIVERED: ${String(message.send_error)}` : ""}`).join("\n")}`);
  } catch (error) {
    console.error(`
PROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

/** Both customers of a "Same customer" pair as the database holds them, with any active place. */
async function crmSameCustomerRows(ids: string[]) {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const supabase = getSupabaseAdmin();
  const [customers, places, answers] = await Promise.all([
    supabase.from("phoenix_crm_customers").select("id, name, list_type, status, speciality, seat_id, validated_by_hr_id, validated_at").in("id", ids),
    supabase.from("phoenix_crm_places").select("id, customer_id, point_source, brick_name, address").in("customer_id", ids).eq("status", "active"),
    supabase.from("phoenix_crm_line_lookalike_answers").select("waiting_customer_id, source_customer_id, answer, decided_by_hr_id").in("waiting_customer_id", ids),
  ]);
  for (const result of [customers, places, answers]) if (result.error) throw result.error;
  return { customers: customers.data ?? [], places: places.data ?? [], answers: answers.data ?? [] };
}

function describeCrmSameCustomer(read: Awaited<ReturnType<typeof crmSameCustomerRows>>, ids: string[]): string {
  return ids
    .map((id, index) => {
      const row = read.customers.find((customer) => String(customer.id) === id);
      if (!row) return `  ${index === 0 ? "waiting" : "source "}  ${id}: no such customer`;
      const places = read.places.filter((place) => String(place.customer_id) === id);
      const answer = read.answers.find((held) => String(held.waiting_customer_id) === id);
      return [
        `  ${index === 0 ? "waiting" : "source "}  ${String(row.name)} · ${String(row.list_type)} · ${String(row.speciality ?? "no speciality")} · ${String(row.seat_id)} · ${String(row.status)}`,
        `           validated ${row.validated_at ? `${String(row.validated_at)} in ${String(row.validated_by_hr_id ?? "—")}'s name` : "no"}`,
        ...places.map((place) => `           place ${String(place.point_source)} · ${String(place.brick_name ?? "no brick")} · ${String(place.address ?? "")}`),
        ...(answer ? [`           answered ${String(answer.answer)} by ${String(answer.decided_by_hr_id)}`] : []),
      ].join("\n");
    })
    .join("\n");
}

/**
 * The "Same customer, other line" card's "Same customer", through its own answerLineLookalike (the route's gate
 * first): the waiting row is validated from the other line's places after every guard is asked again; two rows both
 * validated are joined on one point instead. The runner writes no row itself.
 */
async function runCrmSameCustomer(plan: Extract<OwnerOpsPlan, { job: "crm-same-customer" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "approve");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);
  const { answerLineLookalike } = await import("@/lib/phoenix-crm/server/line-lookalikes");

  const ids = [plan.waitingCustomerId, plan.sourceCustomerId];
  const before = await crmSameCustomerRows(ids);
  console.log(`Before:
${describeCrmSameCustomer(before, ids)}`);
  // Two rows BOTH validated are the card's other mode, "Same customer — join them": nobody is validated, and the
  // weaker row's place moves onto the other's point.
  const join = ids.every((id) => before.customers.some((customer) => String(customer.id) === id && Boolean(customer.validated_at)));
  const saved = await answerLineLookalike(viewer, { answer: "same", waitingCustomerId: plan.waitingCustomerId, sourceCustomerId: plan.sourceCustomerId, ...(join ? { mode: "join" } : {}) });
  console.log(`
The app ${plan.apply ? "saved" : "would save"} "Same customer": ${join ? "two validated rows joined" : `validated ${saved.validated}`}`);

  try {
    console.log(`
PROOF — as the database holds it now${plan.apply ? "" : " (the dry run changed nothing)"}:
${describeCrmSameCustomer(await crmSameCustomerRows(ids), ids)}`);
  } catch (error) {
    console.error(`
PROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

/** One customer's name and whatever full name is held on it, as the database holds them. */
async function crmHeldFullNameRow(customerId: string) {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_customers")
    .select("id, name, list_type, status, speciality, seat_id, full_name_held, full_name_held_at, full_name_held_by_hr_id, full_name_held_score")
    .eq("id", customerId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

function describeCrmHeldFullName(row: Awaited<ReturnType<typeof crmHeldFullNameRow>>, customerId: string): string {
  if (!row) return `  ${customerId}: no such customer`;
  const score = row.full_name_held_score === null || row.full_name_held_score === undefined ? "not scored" : `${String(row.full_name_held_score)}%`;
  const held = row.full_name_held
    ? `held: ${String(row.full_name_held)} · since ${String(row.full_name_held_at ?? "—")} · written by ${String(row.full_name_held_by_hr_id ?? "—")} · board match ${score}`
    : "held: nothing";
  return `  ${String(row.name)} · ${String(row.list_type)} · ${String(row.speciality ?? "no speciality")} · ${String(row.seat_id)} · ${String(row.status)}\n  ${held}`;
}

/**
 * The Super Admin's own name edit on Place checks, through its own editCustomerName (the route's gate first): one
 * customer renamed with no decision attached, the list keeping the old and the new name. The name is read through
 * the edit's own rule before anything is sent, and the same-name guard is never switched off. A customer with a full
 * name still held is refused here: that one is decided first. The runner writes no row itself; no note reaches the rep.
 */
async function runRenameCrmCustomer(plan: Extract<OwnerOpsPlan, { job: "rename-crm-customer" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "approve");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);
  const { customerNameOf, editCustomerName } = await import("@/lib/phoenix-crm/server/customer-name-edit");

  const before = await crmHeldFullNameRow(plan.customerId);
  console.log(`Before:\n${describeCrmHeldFullName(before, plan.customerId)}`);
  if (!before) throw new Error(`no customer ${plan.customerId}`);
  if (before.status === "dropped") throw new Error(`${String(before.name)} has left the list — the name edit refuses a dropped customer`);
  if (before.full_name_held) throw new Error(`${String(before.name)} has a full name held (${String(before.full_name_held)}) — decide it first`);
  const name = customerNameOf(String(before.list_type ?? ""), { name: plan.name });
  console.log(`  name      ${String(before.name)}  ->  ${name}`);

  if (plan.apply) {
    const renamed = await editCustomerName(viewer, { customerId: plan.customerId, name });
    console.log(`\nThe app ${renamed.changed ? "renamed" : "kept"} the customer: ${renamed.customerName}`);
  } else {
    console.log(`\nWould rename the customer to ${name} (editCustomerName). The dry run sends nothing; the same-name guard answers on --apply.`);
  }

  try {
    const after = await crmHeldFullNameRow(plan.customerId);
    console.log(`\nPROOF — as the database holds it now${plan.apply ? "" : " (the dry run changed nothing)"}:\n${describeCrmHeldFullName(after, plan.customerId)}`);
    if (plan.apply && String(after?.name) !== name) {
      console.error(`\nPROOF FAILED — the customer does not read "${name}"`);
      process.exitCode = 3;
    }
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

/** A customer and his active places, as the database holds them. */
async function crmMoveRows(customerId: string) {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const supabase = getSupabaseAdmin();
  const customer = await supabase.from("phoenix_crm_customers").select("id, name, seat_id, status, list_type, is_test").eq("id", customerId).maybeSingle();
  if (customer.error) throw customer.error;
  const places = await supabase
    .from("phoenix_crm_places")
    .select("id, lat, lon, address, brick_name, area_name, point_source, shared_place_id, moved_at, moved_by_hr_id, move_reason")
    .eq("customer_id", customerId)
    .eq("status", "active");
  if (places.error) throw places.error;
  return { customer: customer.data as Record<string, unknown> | null, places: (places.data ?? []) as Array<Record<string, unknown>> };
}

function describeCrmMove(read: Awaited<ReturnType<typeof crmMoveRows>>): string {
  const row = read.customer;
  if (!row) return "  no such customer";
  return [
    `  customer  ${String(row.name)} · ${String(row.list_type)} · ${String(row.seat_id)} · ${String(row.status)}`,
    ...read.places.map((place) =>
      `  place     ${String(place.id)} · ${String(place.lat)}, ${String(place.lon)} · ${String(place.brick_name ?? "no brick")} · ${String(place.area_name ?? "no area")} · ${String(place.point_source)}\n            ${String(place.address ?? "no address")}${place.moved_at ? `\n            moved ${String(place.moved_at)} by ${String(place.moved_by_hr_id)}: ${String(place.move_reason)}` : ""}`,
    ),
  ].join("\n");
}

/**
 * A validated place moved to a point from a map, through the place-move screen's own movePlace. The runner writes
 * no row itself. 🔴 A dry run's fenced call never reaches the database, so the place is found and the new point's
 * brick and area are read here first, and movePlace runs on --apply alone.
 */
async function runMoveCrmPlace(plan: Extract<OwnerOpsPlan, { job: "move-crm-place" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "approve");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);
  const { distanceMeters, isUsableFix } = await import("@/lib/phoenix-crm/geo");
  const { seatAreaCodes } = await import("@/lib/phoenix-crm/server/trusted-point");
  const { resolvePlaceLocation } = await import("@/lib/phoenix-crm/server/place-location");

  const before = await crmMoveRows(plan.customerId);
  console.log(`Before:\n${describeCrmMove(before)}`);
  if (!before.customer) throw new Error(`no customer ${plan.customerId}`);
  if (before.customer.is_test) throw new Error("this is a test customer");
  if (before.places.length !== 1) throw new Error(`${String(before.customer.name)} has ${before.places.length} active places — this job moves a customer's one place`);
  const place = before.places[0]!;
  if (place.shared_place_id) throw new Error("he is seated in a building — the building's point is his, so move the building or seat him elsewhere");
  if (!isUsableFix(plan.latitude, plan.longitude)) throw new Error(`${plan.latitude}, ${plan.longitude} is not a point inside Egypt`);

  const seatId = String(before.customer.seat_id);
  const point = { lat: plan.latitude, lon: plan.longitude, accuracyMeters: null };
  const areaCodes = await seatAreaCodes(seatId);
  const location = await resolvePlaceLocation(point, { areaCodes });
  console.log(`\nNew point: ${point.lat}, ${point.lon} — ${distanceMeters({ lat: Number(place.lat), lon: Number(place.lon) }, point)} m from the saved one\n${JSON.stringify(location, null, 1)}`);

  if (plan.apply) {
    const { movePlace } = await import("@/lib/phoenix-crm/server/place-move");
    const moved = await movePlace(viewer, { seatId, placeId: String(place.id), target: "coordinates", lat: point.lat, lon: point.lon, reason: plan.reason });
    console.log(`\nThe app moved the place: ${moved.placeId} at ${moved.movedAt}`);
  } else {
    console.log(`\nWould move the place there (movePlace), reason: ${plan.reason}`);
  }

  try {
    const after = await crmMoveRows(plan.customerId);
    console.log(`\nPROOF — as the database holds it now${plan.apply ? "" : " (the dry run changed nothing)"}:\n${describeCrmMove(after)}`);
    if (plan.apply && (Number(after.places[0]?.lat) !== point.lat || Number(after.places[0]?.lon) !== point.lon)) {
      console.error("\nPROOF FAILED — the place is not at the new point");
      process.exitCode = 3;
    }
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

type CrmLinkRow = Record<string, unknown>;

/** The link, its doctor and who linked it — read again for the proof. */
async function crmPharmacyLinkRows(linkId: string): Promise<{ link: CrmLinkRow | null; customer: CrmLinkRow | null }> {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const supabase = getSupabaseAdmin();
  const link = await supabase
    .from("phoenix_crm_customer_pharmacy_links")
    .select("id, customer_id, seat_id, is_test, origin, source_kind, pharmacy_key, pharmacy_name, direct_order, direct_order_pharmacy_id, sato_code, pharma_overseas_code, ibn_sina_code, linked_by_hr_id, linked_at, removed_at, removed_by_hr_id")
    .eq("id", linkId)
    .maybeSingle();
  if (link.error) throw link.error;
  if (!link.data) return { link: null, customer: null };
  const customer = await supabase.from("phoenix_crm_customers").select("id, name, list_type, status, seat_id").eq("id", String((link.data as CrmLinkRow).customer_id)).maybeSingle();
  if (customer.error) throw customer.error;
  return { link: link.data as CrmLinkRow, customer: (customer.data as CrmLinkRow | null) ?? null };
}

function describeCrmPharmacyLink(rows: { link: CrmLinkRow | null; customer: CrmLinkRow | null }): string {
  const { link, customer } = rows;
  if (!link) return "  (no such link)";
  const codes = [link.sato_code ? `Sato ${String(link.sato_code)}` : null, link.pharma_overseas_code ? `PS ${String(link.pharma_overseas_code)}` : null, link.ibn_sina_code ? `IS ${String(link.ibn_sina_code)}` : null].filter(Boolean);
  return [
    `  doctor    ${String(customer?.name ?? "?")} (${String(customer?.list_type ?? "?")}, ${String(customer?.status ?? "?")}) on ${String(link.seat_id)}`,
    `  pharmacy  ${String(link.pharmacy_name)} — ${String(link.origin)}${link.direct_order === true ? ", marked direct order" : ""}, ${codes.length ? codes.join(", ") : "no code"}`,
    `  linked    by ${String(link.linked_by_hr_id)} at ${String(link.linked_at)}`,
    `  removed   ${link.removed_at ? `by ${String(link.removed_by_hr_id)} at ${String(link.removed_at)}` : "no — still linked"}`,
  ].join("\n");
}

/**
 * A pharmacy linked to a PM doctor, removed through the potential section's own administerCustomerPotential (the
 * administer route's gate first): the link is stamped removed_at, never deleted. The runner writes no row itself.
 * The proof is the doctor's pharmacy section opened AS THE REP WHO LINKED IT (loadCustomerPotential, the same read
 * as GET /api/phoenix-crm/list/potential) — what is still linked and what the picker now offers him.
 */
async function runRemoveCrmPharmacy(plan: Extract<OwnerOpsPlan, { job: "remove-crm-pharmacy" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "approve");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);
  const { administerCustomerPotential, loadCustomerPotential } = await import("@/lib/phoenix-crm/server/customer-potential");

  const before = await crmPharmacyLinkRows(plan.linkId);
  console.log(`Before:\n${describeCrmPharmacyLink(before)}`);
  if (!before.link || !before.customer) throw new Error(`--link ${plan.linkId}: no such pharmacy link`);
  if (before.link.is_test === true) throw new Error("this is a test link — the test rows have their own clearer");
  // A removed link is never removed twice; its dry run is the proof read alone (the doctor's picker as it stands).
  if (before.link.removed_at && plan.apply) throw new Error("this pharmacy is already removed from the doctor");

  const seatId = String(before.link.seat_id);
  const customerId = String(before.link.customer_id);
  if (before.link.removed_at) {
    console.log("\nAlready removed — nothing to do; the proof below is the doctor's picker as it stands");
  } else if (plan.apply) {
    const done = await administerCustomerPotential(viewer, { seatId, test: false, customerId, action: "remove_pharmacy", linkId: plan.linkId });
    console.log(`\nThe app ${done.done} the pharmacy from the doctor`);
  } else {
    console.log("\nWould remove the pharmacy from the doctor (administerCustomerPotential, remove_pharmacy)");
  }

  try {
    const after = await crmPharmacyLinkRows(plan.linkId);
    console.log(`\nPROOF — as the database holds it now${plan.apply ? "" : " (the dry run changed nothing)"}:\n${describeCrmPharmacyLink(after)}`);
    if (plan.apply && !after.link?.removed_at) {
      console.error("\nPROOF FAILED — the link is still active");
      process.exitCode = 3;
    }
    const rep = await liveAccessContext(String(before.link.linked_by_hr_id));
    const repViewer = await resolvePhoenixCrmViewer(rep.access);
    const view = await loadCustomerPotential(repViewer, { seatId, test: "0", customerId });
    console.log(`\nThe doctor's pharmacies, opened as ${rep.label}:`);
    console.log(`  linked (${view.pharmacies.length}): ${view.pharmacies.map((entry) => `${entry.name}${entry.directOrder ? " [direct order]" : ""}${entry.waitingForSatoCode ? " — waiting for a Sato code" : ""}`).join(" · ") || "none"}`);
    console.log(`  room for ${view.slotsLeft} more; the picker offers ${view.can.link ? view.recommended.length : 0}:`);
    for (const entry of view.can.link ? view.recommended : []) console.log(`    ${entry.name} — ${entry.distanceMeters} m${entry.aboutDistance ? " (about)" : ""} — ${entry.sourceText}${entry.satoCode ? `, Sato ${entry.satoCode}` : ""}`);
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

/**
 * "Refuse" on a held full name, through the same decideHeldFullName (the route's gate first): the doctor keeps the
 * name he has and the held one is dropped; the database stamps what was refused and when. The runner writes no row
 * itself, and no note reaches the rep. 🔴 A dry run's fenced call never reaches the database's own "nothing is
 * held" refusal, so it is asked here first, for both runs.
 */
async function runRefuseCrmFullName(plan: Extract<OwnerOpsPlan, { job: "refuse-crm-full-name" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "approve");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);
  const { decideHeldFullName } = await import("@/lib/phoenix-crm/server/full-name-reviews");

  const before = await crmHeldFullNameRow(plan.customerId);
  console.log(`Before:\n${describeCrmHeldFullName(before, plan.customerId)}`);
  if (!before) throw new Error(`no customer ${plan.customerId}`);
  if (!before.full_name_held) throw new Error(`${String(before.name)} has no full name held — there is nothing to refuse`);
  const held = String(before.full_name_held);
  const kept = String(before.name);

  const decided = await decideHeldFullName(viewer, { customerId: plan.customerId, decision: "reject" });
  console.log(`\nThe app ${plan.apply ? "refused" : "would refuse"} the held full name: ${held} — the doctor keeps ${kept} (${decided.decision})`);

  try {
    const after = await crmHeldFullNameRow(plan.customerId);
    console.log(`\nPROOF — as the database holds it now${plan.apply ? "" : " (the dry run changed nothing)"}:\n${describeCrmHeldFullName(after, plan.customerId)}`);
    if (plan.apply && (after?.full_name_held || String(after?.name) !== kept)) {
      console.error(`\nPROOF FAILED — the customer does not read "${kept}" with nothing held`);
      process.exitCode = 3;
    }
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

/**
 * "Approve" on a held full name, through its own decideHeldFullName (the route's gate first): the doctor takes the
 * name his rep wrote, exactly as held. The runner writes no row itself. 🔴 A dry run's fenced call never reaches the
 * database's own "nothing is held" refusal, so it is asked here first, for both runs.
 */
async function runApproveCrmFullName(plan: Extract<OwnerOpsPlan, { job: "approve-crm-full-name" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "approve");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);
  const { decideHeldFullName } = await import("@/lib/phoenix-crm/server/full-name-reviews");

  const before = await crmHeldFullNameRow(plan.customerId);
  console.log(`Before:\n${describeCrmHeldFullName(before, plan.customerId)}`);
  if (!before) throw new Error(`no customer ${plan.customerId}`);
  if (!before.full_name_held) throw new Error(`${String(before.name)} has no full name held — there is nothing to approve`);
  const held = String(before.full_name_held);

  const decided = await decideHeldFullName(viewer, { customerId: plan.customerId, decision: "approve" });
  console.log(`\nThe app ${plan.apply ? "approved" : "would approve"} the full name as held: ${held} (${decided.decision}, corrected ${decided.corrected ? "yes" : "no"})`);

  try {
    const after = await crmHeldFullNameRow(plan.customerId);
    console.log(`\nPROOF — as the database holds it now${plan.apply ? "" : " (the dry run changed nothing)"}:\n${describeCrmHeldFullName(after, plan.customerId)}`);
    // A dropped customer keeps his old name by the database's own rule; every other one must now carry the held name.
    if (plan.apply && (after?.full_name_held || (after?.status !== "dropped" && String(after?.name) !== held))) {
      console.error(`\nPROOF FAILED — the customer does not read "${held}" with nothing held`);
      process.exitCode = 3;
    }
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

/** The customer and his open "Validate with my photo" watch, as the database holds them now. */
async function crmPhotoWatchRows(customerId: string) {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const admin = getSupabaseAdmin();
  const [customer, watches, places] = await Promise.all([
    admin.from("phoenix_crm_customers").select("id, name, list_type, status, seat_id, validated_at, validated_by_hr_id").eq("id", customerId).maybeSingle(),
    admin
      .from("phoenix_crm_admin_photo_validations")
      .select("id, status, photo_path, armed_at, watch_until, rep_hr_id, rep_lat, rep_lon, rep_accuracy_meters, rep_captured_at, rep_source, place_id")
      .eq("customer_id", customerId)
      .order("armed_at", { ascending: false })
      .limit(3),
    admin.from("phoenix_crm_places").select("id, status, lat, lon, brick_name, area_name, created_by_hr_id, admin_photo_by_hr_id, created_at").eq("customer_id", customerId).eq("status", "active"),
  ]);
  for (const answer of [customer, watches, places]) if (answer.error) throw answer.error;
  return { customer: customer.data, watches: watches.data ?? [], places: places.data ?? [] };
}

function describeCrmPhotoWatch(rows: Awaited<ReturnType<typeof crmPhotoWatchRows>>, customerId: string): string {
  if (!rows.customer) return `  ${customerId}: no such customer`;
  const c = rows.customer;
  const lines = [`  ${String(c.list_type)}  ${String(c.name)}  ${String(c.status)}  seat ${String(c.seat_id)}  validated ${c.validated_at ? `${String(c.validated_at)} by ${String(c.validated_by_hr_id ?? "")}` : "no"}`];
  for (const w of rows.watches) {
    const reading = w.rep_lat === null ? "no reading yet" : `reading ${String(w.rep_lat)}, ${String(w.rep_lon)} ±${String(w.rep_accuracy_meters ?? "?")} m by ${String(w.rep_hr_id)} at ${String(w.rep_captured_at)} (${String(w.rep_source)})`;
    lines.push(`  watch ${String(w.id)}  ${String(w.status)}  until ${String(w.watch_until)}  ${reading}`);
  }
  for (const p of rows.places) lines.push(`  place ${String(p.id)}  ${String(p.lat)}, ${String(p.lon)}  ${String(p.brick_name ?? "")} · ${String(p.area_name ?? "")}  by ${String(p.created_by_hr_id)}${p.admin_photo_by_hr_id ? `, photo ${String(p.admin_photo_by_hr_id)}` : ""}`);
  return lines.join("\n");
}

/**
 * "Validate with my photo", step 1, through its own armAdminPhotoValidation (the route's gate first). The photo is
 * one the territory's OWN rep took in the app — a refused capture leaves it in storage — so the place is never
 * judged on a picture from anywhere else; the watch then waits for her live reading (30 minutes) and validates
 * nobody by itself. The runner writes no row itself.
 */
async function runCrmPhotoWatch(plan: Extract<OwnerOpsPlan, { job: "crm-photo-watch" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "update");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);
  const { armAdminPhotoValidation } = await import("@/lib/phoenix-crm/server/admin-photo");
  const { PHOENIX_CRM_PHOTO_BUCKET } = await import("@/lib/phoenix-crm/server/photos");
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");

  const before = await crmPhotoWatchRows(plan.customerId);
  console.log(`Before:\n${describeCrmPhotoWatch(before, plan.customerId)}`);
  if (!before.customer) throw new Error(`no customer ${plan.customerId}`);
  const seatId = String(before.customer.seat_id);
  if (!plan.photoPath.startsWith(`${seatId}/`)) throw new Error(`the photo ${plan.photoPath} is not from the customer's own territory ${seatId}`);
  const slot = await getSupabaseAdmin().from("phoenix_crm_photo_uploads").select("issued_to_hr_id, seat_id, purpose, issued_at").eq("path", plan.photoPath).maybeSingle();
  if (slot.error) throw slot.error;
  if (!slot.data) throw new Error(`no photo slot was ever issued for ${plan.photoPath}`);
  const issuedTo = String(slot.data.issued_to_hr_id ?? "").trim().toUpperCase();
  if (issuedTo === String(owner.hrId ?? "").trim().toUpperCase()) throw new Error("that photo is one the Super Admin uploaded, not the rep's own");
  console.log(`  photo     ${plan.photoPath}, taken in the app by ${issuedTo} at ${String(slot.data.issued_at)}`);

  const download = await getSupabaseAdmin().storage.from(PHOENIX_CRM_PHOTO_BUCKET).download(plan.photoPath);
  if (download.error) throw download.error;
  const bytes = Buffer.from(await download.data.arrayBuffer());
  const state = await armAdminPhotoValidation(viewer, { customerId: plan.customerId, imageDataUrl: `data:image/jpeg;base64,${bytes.toString("base64")}` });
  console.log(`\nThe app ${plan.apply ? "opened" : "would open"} the watch: ${state.watch ? `${state.watch.status}, until ${state.watch.watchUntilText}` : "none"}`);

  try {
    const after = await crmPhotoWatchRows(plan.customerId);
    console.log(`\nPROOF — as the database holds it now${plan.apply ? "" : " (the dry run changed nothing)"}:\n${describeCrmPhotoWatch(after, plan.customerId)}`);
    if (plan.apply && !after.watches.some((w) => w.status === "watching" || w.status === "captured")) {
      console.error("\nPROOF FAILED — no open watch for this customer");
      process.exitCode = 3;
    }
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

/**
 * "Validate with my photo", step 3, through its own applyAdminPhotoValidation: the customer is validated on the
 * watched photo and the rep's own reading, in the rep's name. Refused by the app while no reading has arrived.
 */
async function runCrmPhotoApply(plan: Extract<OwnerOpsPlan, { job: "crm-photo-apply" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "update");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(owner);
  const { applyAdminPhotoValidation } = await import("@/lib/phoenix-crm/server/admin-photo");

  const before = await crmPhotoWatchRows(plan.customerId);
  console.log(`Before:\n${describeCrmPhotoWatch(before, plan.customerId)}`);
  const open = before.watches.find((w) => w.status === "watching" || w.status === "captured");
  if (!open) throw new Error("this customer has no open watch — run crm-photo-watch first");

  const applied = await applyAdminPhotoValidation(viewer, open.id);
  console.log(`\nThe app ${plan.apply ? "validated" : "would validate"} ${applied.customerName}: ${applied.event}, ${applied.location.brickName ?? ""} · ${applied.location.areaName ?? ""}`);

  try {
    const after = await crmPhotoWatchRows(plan.customerId);
    console.log(`\nPROOF — as the database holds it now${plan.apply ? "" : " (the dry run changed nothing)"}:\n${describeCrmPhotoWatch(after, plan.customerId)}`);
    if (plan.apply && (after.customer?.status !== "active" || after.places.length === 0)) {
      console.error("\nPROOF FAILED — the customer is not active with a place");
      process.exitCode = 3;
    }
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-01" → "Tue 1 Dec 2026". A calendar day, so it is read as written, never shifted by a zone. */
function calendarDayText(iso: string): string {
  const day = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(day.getTime())) return iso;
  return `${WEEKDAYS[day.getUTCDay()]} ${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]} ${day.getUTCFullYear()}`;
}

function describeNamedVisitProposal(proposal: import("@/lib/private-calendar/named-visits").NamedVisitProposal): string {
  const lines = [`${calendarDayText(proposal.date)} · ${proposal.employeeName ?? proposal.employeeHrId} (${proposal.employeeHrId}) · request ${proposal.disputeId}`];
  if (proposal.status === "skipped") {
    lines.push(`  not read: ${proposal.why ?? "no reason given"}`);
    return lines.join("\n");
  }
  if (proposal.status === "failed") {
    lines.push(`  FAILED to read the list: ${proposal.why ?? "no reason given"}`);
    return lines.join("\n");
  }
  if (proposal.detailText) lines.push(`  their words: ${proposal.detailText.replace(/\s+/g, " ").trim()}`);
  const stateText = { already_visited: "already visited that day", can_enter: "CAN ENTER", entered: "entered from this request", needs_address: "vacant, no address on file" } as const;
  for (const item of proposal.items) {
    const facts = [item.onPlan ? "on that day's plan" : "NOT on that day's plan", ...(item.pending ? ["not validated yet — counts once validated"] : [])];
    lines.push(`  [${stateText[item.state]}] ${item.key} · ${item.name}${item.speciality ? ` · ${item.speciality}` : ""} · ${facts.join(" · ")} · from "${item.phrase}"`);
  }
  for (const item of proposal.ambiguous) lines.push(`  "${item.phrase}" fits more than one on the list, not offered: ${item.names.join(" / ")}`);
  if (proposal.notOnList.length > 0) lines.push(`  not on the list: ${proposal.notOnList.join(" · ")}`);
  if (lines.length === (proposal.detailText ? 2 : 1)) lines.push("  names nobody on the list");
  return lines.join("\n");
}

function describeTickedOutcome(outcome: import("@/lib/private-calendar/named-visits").NamedVisitOutcome, apply: boolean): string {
  const lines = [`${calendarDayText(outcome.date)} · ${outcome.employeeName ?? outcome.employeeHrId} (${outcome.employeeHrId}) · request ${outcome.disputeId}`];
  if (outcome.entered.length > 0) {
    const names = outcome.entered.map((visit) => `${visit.name}${visit.pending ? " (not validated yet — counts once validated)" : ""}`);
    lines.push(`  ${apply ? "ENTERED" : "would enter"} ${outcome.entered.length}: ${names.join(" · ")}`);
  }
  if (outcome.enteredEarlier.length > 0) lines.push(`  entered from this request before: ${outcome.enteredEarlier.join(" · ")}`);
  if (outcome.alreadyVisited.length > 0) lines.push(`  already visited that day, kept as it is: ${outcome.alreadyVisited.join(" · ")}`);
  if (outcome.needsAddress.length > 0) lines.push(`  vacant territory with no address on file, left out: ${outcome.needsAddress.join(" · ")}`);
  for (const item of outcome.failed) lines.push(`  FAILED ${item.name}: ${item.error}`);
  return lines.join("\n");
}

/**
 * The Dispute Center box, from the runner. Without --customers it LISTS what each accepted request's words find
 * on the person's own list and enters nothing (owner, 5 Dec 2026: "there must be confirmation first"). With
 * --request and --customers it enters only those keys — the ones he ticked — and --apply is what writes. The
 * proof is the list again, after the write: each visit entered must now read "entered from this request".
 */
async function runEnterRequestVisits(plan: Extract<OwnerOpsPlan, { job: "enter-request-visits" }>, owner: AccessContext) {
  // The missed-record doors' own gate (app/api/phoenix-crm/missed-records), narrowed to the Super Admin
  // again inside each door; the request read asks the review desk's own Super Admin rule.
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "phoenix_crm", "update");
  const { listAcceptedWholeDayDisputes } = await import("@/lib/private-calendar/disputes");
  const { enterTickedNamedVisits, previewNamedVisits } = await import("@/lib/private-calendar/named-visit-entry");

  const requests = await listAcceptedWholeDayDisputes(owner, { requestId: plan.requestId, employeeHrId: plan.employeeHrId });
  if (plan.requestId && requests.length === 0) fail(`--request ${plan.requestId}: not an accepted review request about a whole day`, 1);

  if (!plan.customerKeys) {
    const scope = plan.requestId ? "this request" : plan.employeeHrId ? `${plan.employeeHrId}'s accepted requests` : "every accepted request";
    console.log(`Accepted whole-day review requests (${scope}): ${requests.length}`);
    let skipped = 0;
    let offered = 0;
    for (const request of requests) {
      const proposal = await previewNamedVisits(owner, request);
      if (proposal.status === "skipped" && !plan.requestId) {
        skipped += 1;
        continue;
      }
      offered += proposal.items.filter((item) => item.state === "can_enter").length;
      console.log(`\n${describeNamedVisitProposal(proposal)}`);
      if (proposal.status === "failed") process.exitCode = 1;
    }
    if (skipped > 0) console.log(`\n${skipped} request(s) name no visit to read (training, meeting, several days, or filed before the reason list).`);
    console.log(`\n${offered} visit(s) could be entered. NOTHING was entered: only the ones the owner ticks are, with --request <id> --customers <key,key> --apply.`);
    return { employees: [] as string[], focus: {}, proofDone: true };
  }

  const request = requests[0]!;
  const outcome = await enterTickedNamedVisits(owner, request, plan.customerKeys);
  console.log(`\n${describeTickedOutcome(outcome, plan.apply)}`);
  if (outcome.failed.length > 0) {
    console.error(`${outcome.failed.length} ticked visit(s) FAILED — read the FAILED lines above; what was entered stays.`);
    process.exitCode = 1;
  }
  if (plan.apply && outcome.entered.length > 0) {
    try {
      const again = await previewNamedVisits(owner, request);
      const onFile = new Set(again.items.filter((item) => item.state === "entered").map((item) => item.name));
      const expected = outcome.entered.map((visit) => visit.name);
      const missing = expected.filter((name) => !onFile.has(name));
      console.log("\nPROOF — the list again, after the write:");
      console.log(`  ${expected.length - missing.length} of ${expected.length} visit(s) read "entered from this request"${missing.length ? ` — NOT ON FILE: ${missing.join(" · ")}` : ""}`);
      if (missing.length > 0) process.exitCode = 3;
    } catch (error) {
      console.error(`\nPROOF NOT READ — ${errorText(error)}`);
      process.exitCode = 3;
    }
  }
  return { employees: [] as string[], focus: {}, proofDone: true };
}

function describeDeskClaim(claim: import("@/lib/outstation/approvals/types").DeskClaim): string {
  return `claim ${claim.requestId} · ${claim.employeeName} (${claim.hrId ?? "no HR id"}) · ${claim.from} → ${claim.to} · ${claim.tripStart} to ${claim.tripEnd} · EGP ${claim.total} · ${claim.standing}${claim.decidedAt ? ` · decided ${claim.decidedAt}` : ""}${claim.locked ? " · LOCKED by payroll" : ""}`;
}

async function runRejectExpense(plan: { apply: boolean; reason: string; requestId: number }, owner: AccessContext) {
  const { loadDeskClaims } = await import("@/lib/outstation/approvals/queue");
  const { decideDeskClaims } = await import("@/lib/outstation/approvals/decide");
  // Read as the desk reads it, so the press carries the claim's own version (a claim that moved since
  // is refused by the same check a stale screen meets).
  const before = (await loadDeskClaims(owner, [plan.requestId])).get(plan.requestId);
  if (!before) throw new Error(`Expense Approvals shows no claim ${plan.requestId} to this owner — nothing was rejected`);
  console.log(`  ${plan.apply ? "Rejecting" : "Would reject"} ${describeDeskClaim(before)}`);
  console.log(`  Reason the employee reads: ${plan.reason}`);
  const [outcome] = await decideDeskClaims(owner, [{ action: "reject", comment: plan.reason, requestId: plan.requestId, revision: before.revision }]);
  if (!outcome) throw new Error("the desk answered nothing for this claim");
  // A dry run's writes never land, so the desk's own re-read finds the claim unchanged and answers
  // "not saved": that answer proves nothing either way, and the writes listed below are the reading.
  if (!plan.apply) console.log(`  (dry run: the desk's re-read cannot see a write the fence held back, so its "${outcome.code}" is not a verdict)`);
  else if (outcome.code !== "saved") throw new Error(`the desk answered ${outcome.code}: ${outcome.message ?? "no message"}`);
  const after = (await loadDeskClaims(owner, [plan.requestId])).get(plan.requestId);
  console.log(`
PROOF — the claim as it stands now${plan.apply ? "" : " (the dry run changed nothing)"}:`);
  console.log(`  ${after ? describeDeskClaim(after) : "could not be re-read"}${after?.hrComment ? ` · comment: ${after.hrComment}` : ""}`);
  return { employees: [], focus: {}, proofDone: true };
}

/** The History row's Approve on a claim he had rejected (decided-change.ts). Never a waiting or an approved one. */
async function runApproveRejectedExpense(plan: { apply: boolean; reason: string; requestId: number }, owner: AccessContext) {
  const { loadDeskClaims } = await import("@/lib/outstation/approvals/queue");
  const { decideDeskClaims } = await import("@/lib/outstation/approvals/decide");
  const before = (await loadDeskClaims(owner, [plan.requestId])).get(plan.requestId);
  if (!before) throw new Error(`Expense Approvals shows no claim ${plan.requestId} to this owner — nothing was approved`);
  if (before.standing !== "rejected") throw new Error(`${describeDeskClaim(before)} — it is not rejected, so this job leaves it alone`);
  console.log(`  ${plan.apply ? "Approving" : "Would approve"} in full ${describeDeskClaim(before)}`);
  console.log(`  It was rejected with: ${before.hrComment || "no reason"}`);
  console.log(`  Payout month: ${before.payoutYear ?? "?"}-${before.payoutMonth ?? "?"}`);
  for (const check of before.verdict.checks) if (check.answer !== "pass") console.log(`  CHECK ${check.label} — ${check.answer}: ${check.sentence}`);
  console.log(`  Note kept on the claim: ${plan.reason}`);
  const [outcome] = await decideDeskClaims(owner, [{ action: "approve", comment: plan.reason, requestId: plan.requestId, revision: before.revision }]);
  if (!outcome) throw new Error("the desk answered nothing for this claim");
  // Held back by the fence, the approval reads "has not reached payroll": a real refusal names its own reason
  // (the payroll month is confirmed or ran, the claim moved) and lists no write below.
  if (!plan.apply) console.log(`  The desk answered ${outcome.code}: ${outcome.message ?? "no message"} (a dry run's write never lands, so "has not reached payroll" is expected)`);
  else if (outcome.code !== "saved") throw new Error(`the desk answered ${outcome.code}: ${outcome.message ?? "no message"}`);
  const after = (await loadDeskClaims(owner, [plan.requestId])).get(plan.requestId);
  console.log(`\nPROOF — the claim as it stands now${plan.apply ? "" : " (the dry run changed nothing)"}:`);
  console.log(`  ${after ? describeDeskClaim(after) : "could not be re-read"}${after?.hrComment ? ` · comment: ${after.hrComment}` : ""}`);
  return { employees: [], focus: {}, proofDone: true };
}

type ManagerChangeEmployee = { hr_id: string; full_name: string | null; nickname: string | null; manager_hr_id: string | null; employment_status: string | null };

/** The employee's row as the Employee Master holds it, in whatever spelling the id is stored under. */
async function managerChangeEmployee(hrId: string): Promise<ManagerChangeEmployee> {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const { hrIdLookupKeys } = await import("@/lib/hr-id");
  const { data, error } = await getSupabaseAdmin()
    .from("employees")
    .select("hr_id, full_name, nickname, manager_hr_id, employment_status")
    .in("hr_id", hrIdLookupKeys(hrId));
  if (error) throw new Error(`the employee could not be read: ${error.message}`);
  const rows = (data ?? []) as ManagerChangeEmployee[];
  if (rows.length !== 1) throw new Error(rows.length === 0 ? `${hrId}: no such employee` : `${hrId}: ${rows.length} employee rows answer to this HR id`);
  return rows[0]!;
}

/**
 * Leave and excuse requests of this employee still waiting, that hold `managerHrId` as their manager.
 * The change does not move them: each request keeps the manager it was raised under.
 */
async function requestsStillWithManager(employeeHrId: string, managerHrId: string) {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const { canonicalHrIdKey, hrIdLookupKeys } = await import("@/lib/hr-id");
  const { EXCUSE_OPEN_STATUSES, LEAVE_OPEN_STATUSES } = await import("@/lib/approvals/urgent-whatsapp-rules");
  const keys = hrIdLookupKeys(employeeHrId);
  const held = (row: Record<string, unknown>) => canonicalHrIdKey(String(row.manager_hr_id ?? "")) === canonicalHrIdKey(managerHrId);
  const leave = await getSupabaseAdmin()
    .from("v2_vacation_requests")
    .select("id, vacation_type, start_date, end_date, status, manager_hr_id")
    .in("employee_hr_id", keys)
    .in("status", [...LEAVE_OPEN_STATUSES]);
  if (leave.error) throw new Error(`the leave requests could not be read: ${leave.error.message}`);
  const excuses = await getSupabaseAdmin()
    .from("v2_excuse_requests")
    .select("id, excuse_date, excuse_type, status, manager_hr_id")
    .in("employee_hr_id", keys)
    .in("status", [...EXCUSE_OPEN_STATUSES]);
  if (excuses.error) throw new Error(`the excuse requests could not be read: ${excuses.error.message}`);
  return {
    leave: ((leave.data ?? []) as Array<Record<string, unknown>>).filter(held),
    excuses: ((excuses.data ?? []) as Array<Record<string, unknown>>).filter(held),
  };
}

async function runChangeManager(plan: Extract<OwnerOpsPlan, { job: "change-manager" }>, owner: AccessContext) {
  // The gates of the Employee Master's own save (POST /api/employees): the permission, then the edit scope.
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "employees", "update");
  const { assertCanEditEmployeeRecord } = await import("@/lib/employees/edit-scope");
  await assertCanEditEmployeeRecord(owner, plan.hrId);
  const { assertManagerAssignable, bulkUpdateEmployees } = await import("@/lib/employees/employee-directory");
  const { canonicalHrIdKey, hrIdForStorage, hrIdLookupKeys } = await import("@/lib/hr-id");
  const { namesByHrId } = await import("@/lib/employees/names-by-hr-id");

  const before = await managerChangeEmployee(plan.hrId);
  const oldManagerHrId = before.manager_hr_id ? hrIdForStorage(before.manager_hr_id) : null;
  const names = await namesByHrId([before.hr_id, plan.managerHrId, oldManagerHrId]);
  const person = (hrId: string | null) => (hrId ? `${names.get(hrId) ?? "not an employee"} (${hrId})` : "nobody");
  console.log(`Employee: ${person(hrIdForStorage(before.hr_id))} — ${before.employment_status ?? "no status"}`);
  console.log(`  reports to now: ${person(oldManagerHrId)}`);
  console.log(`  ${plan.apply ? "moving to" : "would move to"}: ${person(plan.managerHrId)}`);
  if (canonicalHrIdKey(oldManagerHrId) === canonicalHrIdKey(plan.managerHrId)) {
    throw new Error(`${person(hrIdForStorage(before.hr_id))} already reports to ${person(plan.managerHrId)} — nothing to change`);
  }
  // The checks upsertEmployee runs on a manager change, before anything is written.
  await assertManagerAssignable(plan.managerHrId, before.hr_id);

  // Read before the write: once it lands, nothing on these rows tells them apart from the rest.
  const waiting = oldManagerHrId ? await requestsStillWithManager(before.hr_id, oldManagerHrId) : { leave: [], excuses: [] };

  // The stored spelling, so the PATCH's hr_id filter meets the row; the owner as the actor, so the
  // history log names him — a script has no request to carry it (src/lib/supabase/request-actor.ts).
  const actor = { actorLoginId: owner.loginId ?? null, actorHrId: hrIdForStorage(owner.hrId) };
  const rows = await bulkUpdateEmployees([before.hr_id], { managerHrId: plan.managerHrId }, actor);
  if (plan.apply && rows.length !== 1) throw new Error(`the save matched ${rows.length} employee rows, not one`);
  console.log(`\nThe app ${plan.apply ? "wrote" : "would write"} manager_hr_id ${oldManagerHrId ?? "(none)"} -> ${plan.managerHrId}, as ${actor.actorHrId ?? actor.actorLoginId ?? "nobody"}`);

  console.log(`\nStill waiting on ${person(oldManagerHrId)} — left with that manager, not moved: ${waiting.leave.length + waiting.excuses.length}`);
  for (const row of waiting.leave) {
    console.log(`  leave ${String(row.id)} · ${String(row.vacation_type)} · ${String(row.start_date)} to ${String(row.end_date)} · ${String(row.status)}`);
  }
  for (const row of waiting.excuses) {
    console.log(`  excuse ${String(row.id)} · ${String(row.excuse_type)} · ${String(row.excuse_date)} · ${String(row.status)}`);
  }

  try {
    const after = await managerChangeEmployee(plan.hrId);
    const { getSupabaseAdmin } = await import("@/lib/supabase/server");
    const log = await getSupabaseAdmin()
      .from("employee_change_log")
      .select("changed_at, change_kind, actor_hr_id, actor_login_id, actor_source, changed_fields, old_values, new_values")
      .in("employee_hr_id", hrIdLookupKeys(before.hr_id))
      .order("changed_at", { ascending: false })
      .limit(1);
    if (log.error) throw new Error(`employee_change_log could not be read: ${log.error.message}`);
    const newest = ((log.data ?? []) as Array<Record<string, unknown>>)[0];
    const value = (side: unknown) => (side && typeof side === "object" ? String((side as Record<string, unknown>).manager_hr_id ?? "—") : "—");
    console.log(`\nPROOF — the employee as the database holds them now${plan.apply ? "" : " (the dry run changed nothing)"}`);
    console.log(`  manager_hr_id: ${after.manager_hr_id ?? "(none)"} — ${person(after.manager_hr_id ? hrIdForStorage(after.manager_hr_id) : null)}`);
    if (!newest) {
      console.log("  employee_change_log: no row for this employee");
    } else {
      const fields = Array.isArray(newest.changed_fields) ? (newest.changed_fields as unknown[]).map(String) : [];
      console.log(`  newest employee_change_log row: ${String(newest.changed_at)} · ${String(newest.change_kind)} · actor ${String(newest.actor_hr_id ?? newest.actor_login_id ?? "unattributed")} (${String(newest.actor_source)})`);
      console.log(`    changed_fields: ${fields.join(", ") || "none"} · manager_hr_id ${value(newest.old_values)} -> ${value(newest.new_values)}`);
    }
    if (plan.apply) {
      const landed = canonicalHrIdKey(after.manager_hr_id) === canonicalHrIdKey(plan.managerHrId);
      const logged = Boolean(newest)
        && canonicalHrIdKey(String(newest!.actor_hr_id ?? "")) === canonicalHrIdKey(actor.actorHrId)
        && Array.isArray(newest!.changed_fields) && (newest!.changed_fields as unknown[]).includes("manager_hr_id")
        && canonicalHrIdKey(value(newest!.new_values)) === canonicalHrIdKey(plan.managerHrId);
      if (!landed || !logged) {
        // Written already, so never exit 1 ("refused"): 3 says look, do not re-run.
        console.error(`\nPROOF DOES NOT MATCH — ${landed ? "" : "the row does not hold the new manager; "}${logged ? "" : "the newest history row is not this change under the owner"}`);
        process.exitCode = 3;
      }
    }
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [], focus: {}, proofDone: true };
}

/** The employee, the newest resignation and the seat spans, as the database holds them. */
async function resignationFacts(hrId: string) {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const { hrIdLookupKeys } = await import("@/lib/hr-id");
  const supabase = getSupabaseAdmin();
  const keys = hrIdLookupKeys(hrId);
  const employee = await supabase
    .from("employees")
    .select("hr_id, employment_status, last_working_date, organogram_visible, payroll_eligible")
    .in("hr_id", keys)
    .maybeSingle();
  if (employee.error) throw employee.error;
  if (!employee.data) throw new Error(`${hrId} is not an employee`);
  const resignation = await supabase
    .from("employee_resignations")
    .select("id, status, last_working_date, vacancy_id")
    .in("employee_hr_id", keys)
    .order("created_at", { ascending: false })
    .limit(1);
  if (resignation.error) throw resignation.error;
  return {
    employee: employee.data as { hr_id: string; employment_status: string | null; last_working_date: string | null; organogram_visible: boolean | null; payroll_eligible: boolean | null },
    resignation: ((resignation.data ?? []) as Array<{ id: string; status: string | null; last_working_date: string | null; vacancy_id: number | null }>)[0] ?? null,
  };
}

async function runRecordResignation(plan: Extract<OwnerOpsPlan, { job: "record-resignation" }>, owner: AccessContext) {
  // The three gates of POST /api/employees/<hrId>/resign, in its order.
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "employees", "update");
  await assertPermission(owner, "resignations", "create");
  await assertPermission(owner, "vacancies", "create");
  const { hrIdForStorage } = await import("@/lib/hr-id");
  const { namesByHrId } = await import("@/lib/employees/names-by-hr-id");
  const before = await resignationFacts(plan.hrId);
  const name = (await namesByHrId([before.employee.hr_id])).get(before.employee.hr_id) ?? before.employee.hr_id;
  console.log(`Employee: ${name} (${before.employee.hr_id}) — ${before.employee.employment_status ?? "no status"}`);
  console.log(`  newest resignation on file: ${before.resignation ? `${before.resignation.status} · last day ${before.resignation.last_working_date}` : "none"}`);
  if (String(before.employee.employment_status ?? "").toLowerCase() !== "active") {
    throw new Error(`${name} is ${before.employee.employment_status ?? "without a status"}, not active — nothing to record`);
  }

  const { resignEmployeeAndOpenVacancy } = await import("@/lib/resignations/service");
  const actor = hrIdForStorage(owner.hrId) ?? OWNER_LOGIN_ID;
  const resignation = {
    employeeHrId: before.employee.hr_id,
    effectiveDate: plan.lastWorkingDate,
    employeeStatus: "resigned",
    lastWorkingDate: plan.lastWorkingDate,
    submittedDate: plan.lastWorkingDate,
  };
  const result = await resignEmployeeAndOpenVacancy(before.employee.hr_id, resignation, actor, owner, { suppressWorkflowNotification: true });
  if (plan.apply) {
    // The route seals every recorded resignation the same way; stampRecord never throws.
    const { stampRecord } = await import("@/lib/documents/trusted-timestamp");
    await stampRecord({ record: { employeeHrId: before.employee.hr_id, recordedBy: actor, resignation }, subjectId: before.employee.hr_id, subjectType: "resignation" });
  }
  console.log(`\nThe app ${plan.apply ? "recorded" : "would record"} it: last day ${plan.lastWorkingDate}, vacancy ${result.vacancyCode}, submitted — no notice sent`);

  try {
    const after = await resignationFacts(plan.hrId);
    console.log(`\nPROOF — as the database holds it now${plan.apply ? "" : " (the dry run changed nothing)"}`);
    console.log(`  employee: ${JSON.stringify(after.employee)}`);
    console.log(`  resignation: ${JSON.stringify(after.resignation)}`);
    const landed = after.employee.employment_status === "resigned" && after.employee.organogram_visible === false
      && after.resignation?.status === "submitted" && after.resignation.last_working_date === plan.lastWorkingDate;
    if (plan.apply && !landed) {
      console.error("\nPROOF DOES NOT MATCH — read the rows above; do not re-run.");
      process.exitCode = 3;
    }
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [], focus: {}, proofDone: true };
}

type WorkHalfEmployee = { hr_id: string; contract_type: string | null; work_half: string | null; employment_status: string | null };

async function workHalfEmployee(hrId: string): Promise<WorkHalfEmployee> {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const { hrIdLookupKeys } = await import("@/lib/hr-id");
  const { data, error } = await getSupabaseAdmin()
    .from("employees")
    .select("hr_id, contract_type, work_half, employment_status")
    .in("hr_id", hrIdLookupKeys(hrId));
  if (error) throw new Error(`the employee could not be read: ${error.message}`);
  const rows = (data ?? []) as WorkHalfEmployee[];
  if (rows.length !== 1) throw new Error(rows.length === 0 ? `${hrId}: no such employee` : `${hrId}: ${rows.length} employee rows answer to this HR id`);
  return rows[0]!;
}

/** Live half-day deductions raised for a missing half the new contract does not cover. Deciding them is the owner's. */
async function deductionsForHalfNotOwed(employeeHrId: string, workHalf: WorkHalfPlan["workHalf"]): Promise<string[]> {
  const { halfOutsideContract } = await import("@/lib/deductions/half-day-rule");
  const notOwed = halfOutsideContract(workHalf);
  if (!notOwed) return [];
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const { hrIdLookupKeys } = await import("@/lib/hr-id");
  const { data, error } = await getSupabaseAdmin()
    .from("deductions_candidates")
    .select("month_key, dates, evidence, locked_at")
    .in("employee_hr_id", hrIdLookupKeys(employeeHrId))
    .eq("source_system", "crm_half_day")
    .is("superseded_at", null)
    .order("month_key", { ascending: true });
  if (error) throw new Error(`the deductions could not be read: ${error.message}`);
  return ((data ?? []) as Array<{ month_key: string; dates: unknown; evidence: unknown; locked_at: string | null }>)
    .filter((row) => (row.evidence as { missingHalf?: unknown } | null)?.missingHalf === notOwed)
    .map((row) => `${Array.isArray(row.dates) ? row.dates.map(String).join(", ") : "no day"} · missing ${notOwed} · payroll month ${row.month_key}${row.locked_at ? " · locked" : ""}`)
    .sort();
}

type WorkHalfPlan = Extract<OwnerOpsPlan, { job: "part-time" }>;

async function runPartTime(plan: WorkHalfPlan, owner: AccessContext) {
  // The gates of the Employee Master's own save (POST /api/employees): the permission, then the edit scope.
  const { assertPermission } = await import("@/lib/auth/permissions");
  await assertPermission(owner, "employees", "update");
  const { assertCanEditEmployeeRecord } = await import("@/lib/employees/edit-scope");
  await assertCanEditEmployeeRecord(owner, plan.hrId);
  const { employeeWorkHalfColumns, setEmployeeWorkHalf } = await import("@/lib/employees/employee-directory");
  const { canonicalHrIdKey, hrIdForStorage, hrIdLookupKeys } = await import("@/lib/hr-id");
  const { namesByHrId } = await import("@/lib/employees/names-by-hr-id");

  const before = await workHalfEmployee(plan.hrId);
  const wanted = employeeWorkHalfColumns(plan.workHalf);
  const pattern = (row: { contract_type: string | null; work_half: string | null }) => `${row.contract_type ?? "no contract type"} · ${row.work_half ?? "no half"}`;
  const name = (await namesByHrId([before.hr_id])).get(before.hr_id) ?? "no name on file";
  console.log(`Employee: ${name} (${hrIdForStorage(before.hr_id)}) — ${before.employment_status ?? "no status"}`);
  console.log(`  works now: ${pattern(before)}`);
  console.log(`  ${plan.apply ? "changing to" : "would change to"}: ${pattern(wanted)}`);
  if (before.contract_type === wanted.contract_type && before.work_half === wanted.work_half) {
    throw new Error(`${name} is already ${pattern(wanted)} — nothing to change`);
  }

  const raised = await deductionsForHalfNotOwed(before.hr_id, plan.workHalf);
  const actor = { actorLoginId: owner.loginId ?? null, actorHrId: hrIdForStorage(owner.hrId) };
  await setEmployeeWorkHalf({ hrId: before.hr_id, workHalf: plan.workHalf }, actor);
  console.log(`\nThe app ${plan.apply ? "wrote" : "would write"} ${pattern(wanted)}, as ${actor.actorHrId ?? actor.actorLoginId ?? "nobody"}`);
  console.log(`\nDeductions already raised for the half this contract leaves out — left for the owner to decide: ${raised.length}`);
  for (const line of raised) console.log(`  ${line}`);

  try {
    const after = await workHalfEmployee(plan.hrId);
    const { getSupabaseAdmin } = await import("@/lib/supabase/server");
    const log = await getSupabaseAdmin()
      .from("employee_change_log")
      .select("changed_at, actor_hr_id, actor_login_id, changed_fields, old_values, new_values")
      .in("employee_hr_id", hrIdLookupKeys(before.hr_id))
      .order("changed_at", { ascending: false })
      .limit(1);
    if (log.error) throw new Error(`employee_change_log could not be read: ${log.error.message}`);
    const newest = ((log.data ?? []) as Array<{ changed_at: string; actor_hr_id: string | null; actor_login_id: string | null; changed_fields: unknown; old_values: Record<string, unknown> | null; new_values: Record<string, unknown> | null }>)[0];
    const fields = Array.isArray(newest?.changed_fields) ? newest.changed_fields.map(String) : [];
    console.log(`\nPROOF — the employee as the database holds them now${plan.apply ? "" : " (the dry run changed nothing)"}`);
    console.log(`  ${pattern(after)}`);
    if (!newest) {
      console.log("  employee_change_log: no row for this employee");
    } else {
      console.log(`  newest employee_change_log row: ${newest.changed_at} · actor ${newest.actor_hr_id ?? newest.actor_login_id ?? "unattributed"} · changed_fields: ${fields.join(", ") || "none"}`);
      console.log(`    work_half ${String(newest.old_values?.work_half ?? "—")} -> ${String(newest.new_values?.work_half ?? "—")} · contract_type ${String(newest.old_values?.contract_type ?? "—")} -> ${String(newest.new_values?.contract_type ?? "—")}`);
    }
    if (plan.apply) {
      const landed = after.contract_type === wanted.contract_type && after.work_half === wanted.work_half;
      // Only a column that really moved is in the history row: a half can change under the same contract type.
      const moved = (["contract_type", "work_half"] as const).filter((column) => before[column] !== wanted[column]);
      const logged = Boolean(newest)
        && canonicalHrIdKey(newest!.actor_hr_id ?? "") === canonicalHrIdKey(actor.actorHrId)
        && moved.every((column) => fields.includes(column) && newest!.new_values?.[column] === wanted[column]);
      if (!landed || !logged) {
        // Written already, so never exit 1 ("refused"): 3 says look, do not re-run.
        console.error(`\nPROOF DOES NOT MATCH — ${landed ? "" : "the row does not hold the new working pattern; "}${logged ? "" : "the newest history row is not this change under the owner"}`);
        process.exitCode = 3;
      }
    }
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [], focus: {}, proofDone: true };
}

/** The live hand-pushed rows of these people on that day, as the proof read lists them. */
async function livePushedDays(hrIds: string[], date: string): Promise<string[]> {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const { data, error } = await getSupabaseAdmin()
    .from("deductions_candidates")
    .select("employee_hr_id, employee_name, estimated_amount, source_record_id")
    .eq("source_system", "daily_day_review")
    .in("source_record_id", hrIds.map((hrId) => `day-review:${hrId}:${date}`))
    .is("superseded_at", null);
  if (error) throw new Error(`the live rows could not be re-read: ${error.message}`);
  return ((data ?? []) as Array<Record<string, unknown>>).map(
    (row) => `${String(row.employee_name ?? row.employee_hr_id)} (${String(row.employee_hr_id)}) · EGP ${String(row.estimated_amount ?? "no figure")}`,
  );
}

async function runRemovePushedDay(plan: Extract<OwnerOpsPlan, { job: "remove-pushed-day" }>, owner: AccessContext) {
  const { removeDayReviewDeduction } = await import("@/lib/daily-deductions/day-review-service");
  const refusals: string[] = [];
  for (const hrId of plan.hrIds) {
    try {
      for (const removed of await removeDayReviewDeduction({ access: owner, date: plan.date, employeeHrId: hrId })) {
        console.log(
          `  ${plan.apply ? "Removed" : "Would remove"}: ${removed.employeeName} (${removed.employeeHrId}) · ${removed.date} · EGP ${removed.amount ?? "no figure"} · payroll month ${removed.payrollMonthKey} · it stood at "${removed.decisionStatus}"`,
        );
      }
    } catch (error) {
      refusals.push(`${hrId}: ${errorText(error)}`);
      console.log(`  NOT removed — ${hrId}: ${errorText(error)}`);
    }
  }
  const left = await livePushedDays(plan.hrIds, plan.date);
  console.log(`
PROOF — hand-pushed days still live for these people on ${plan.date}${plan.apply ? "" : " (the dry run changed nothing)"}: ${left.length}`);
  for (const line of left) console.log(`  ${line}`);
  if (refusals.length > 0) throw new Error(`${refusals.length} of ${plan.hrIds.length} could not be removed — ${refusals.join(" | ")}`);
  return { employees: [], focus: {}, proofDone: true };
}

/** "1,750.00" — money as the payroll screens print it. */
function egp(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 }) : "nothing";
}

async function runPayrollDeduction(plan: Extract<OwnerOpsPlan, { job: "payroll-deduction" }>, owner: AccessContext) {
  const payroll = await import("@/lib/automated-payroll/run-service");
  const STEP = "p2_manual_deductions" as const;
  const FIELD = "manualOtherDeductions";
  const period = { month: plan.month, year: plan.year };
  const label = `${plan.year}-${String(plan.month).padStart(2, "0")}`;
  const run = await payroll.getRunForPeriod(owner, period);
  if (!run) throw new Error(`there is no payroll run for ${label} — nothing was saved`);
  console.log(`  Run ${run.id} for ${label}, phase "${run.phase}"`);

  // Read as the grid reads it: the row, what the step proposes for her, and the revision the save carries.
  const view = await payroll.getStepRecommendation(owner, run.id, STEP);
  const rowOf = (rows: typeof view.rows) => rows.find((row) => row.hrId.toUpperCase() === plan.hrId);
  const before = rowOf(view.rows);
  if (!before) {
    const addable = view.candidates.some((candidate) => candidate.hrId.toUpperCase() === plan.hrId);
    throw new Error(
      addable
        ? `${plan.hrId} is not on "Any more deductions?" yet, only on its Add employee list — add her on the screen first; nothing was saved`
        : `${plan.hrId} is not on "Any more deductions?" of this run — nothing was saved`,
    );
  }
  if (before.readOnly) throw new Error(`${before.fullName}'s row on this step is read-only (${before.readOnlyNote ?? "no note"}) — nothing was saved`);
  const shown = before.values[FIELD] ?? 0;
  console.log(`  ${before.fullName} (${before.hrId}) — the step shows EGP ${egp(shown)}, proposes EGP ${egp(before.recommended[FIELD] ?? 0)}, reason: ${before.reason?.trim() || "none"}`);
  // The amount is her WHOLE figure on the step: never written over another one (writesOverAnotherFigure).
  if (writesOverAnotherFigure(shown, plan.amount)) {
    throw new Error(`the step already shows EGP ${egp(shown)} for ${before.fullName}; this job never writes over a figure — nothing was saved`);
  }
  console.log(`  ${plan.apply ? "Saving" : "Would save"} EGP ${egp(plan.amount)}, reason "${plan.reason}"`);
  await payroll.saveStep(
    owner,
    run.id,
    STEP,
    [{ hrId: before.hrId, reason: plan.reason, recommended: before.recommended, values: { [FIELD]: plan.amount } }],
    "inline",
    { expectedRevision: view.revision, revisionSource: "screen" },
  );

  console.log(`\nPROOF — as the run reads now${plan.apply ? "" : " (the dry run changed nothing)"}:`);
  try {
    const after = rowOf((await payroll.getStepRecommendation(owner, run.id, STEP)).rows);
    console.log(`  the step: EGP ${egp(after?.values[FIELD])}, reason: ${after?.reason?.trim() || "none"}`);
    const history = (await payroll.getDraftCellHistory(owner, run.id, before.hrId)).filter((change) => change.stepKey === STEP);
    for (const change of history.slice(-4)) {
      console.log(`  history: ${change.column} ${change.oldValue ?? "empty"} -> ${change.newValue ?? "empty"} by ${change.changedByName ?? change.changedBy ?? "unknown"} (${change.writeReason ?? "no reason"}) at ${change.changedAt}`);
    }
    const assembled = (await payroll.previewAssembledRowsForPeriod(owner, period)).find((entry) => entry.row.hrId.toUpperCase() === plan.hrId);
    if (!assembled) console.log("  the month's assembled rows do not carry her");
    else {
      const row = assembled.row;
      console.log(`  the month: salary EGP ${egp(row.monthSalary)} = Part 1 EGP ${egp(row.firstPart)} + Part 2 EGP ${egp(row.secondPart)}; other deductions EGP ${egp(row.otherDeductions)}, total deductions EGP ${egp(row.totalDeductions)}${assembled.onHold ? " · ON HOLD" : ""}`);
    }
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [], focus: {}, proofDone: true };
}

/** The content types the hiring-documents bucket takes, by file extension (file-storage.ts). */
const HIRING_FILE_TYPES: Record<string, string> = {
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".webp": "image/webp",
};

function readJsonBody(bodyPath: string): unknown {
  if (!fs.existsSync(bodyPath)) fail(`--body ${bodyPath}: no such file`, 2);
  try {
    return JSON.parse(fs.readFileSync(bodyPath, "utf8")) as unknown;
  } catch (error) {
    fail(`--body ${bodyPath} is not JSON: ${errorText(error)}`, 2);
  }
}

async function readEmployeeLabel(hrId: string): Promise<string> {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const { data, error } = await getSupabaseAdmin()
    .from("employees")
    .select("hr_id, full_name, nickname")
    .eq("hr_id", hrId)
    .maybeSingle();
  if (error) throw new Error(`could not read ${hrId}: ${error.message}`);
  if (!data) throw new Error(`${hrId} is not an employee`);
  const row = data as { full_name: string; nickname: string | null };
  return `${row.nickname || row.full_name} (${hrId})`;
}

async function runFileHiringDocuments(plan: Extract<OwnerOpsPlan, { job: "file-hiring-documents" }>, owner: AccessContext) {
  const { assertPermission } = await import("@/lib/auth/permissions");
  const { attachHiringDocumentFiles } = await import("@/lib/hiring-documents/service");
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  // The same check Scan & Upload's POST /api/hiring-documents/files makes before it files anything.
  await assertPermission(owner, "employee_documents", "update");
  console.log(`For: ${await readEmployeeLabel(plan.hrId)}`);

  const body = readJsonBody(plan.bodyPath) as { documents?: unknown };
  const entries = Array.isArray(body.documents) ? (body.documents as Array<Record<string, unknown>>) : [];
  if (entries.length === 0) fail('the body names no paper: {"documents":[{"document":"…","files":["…"]}]}', 2);

  const { data: definitions, error: definitionError } = await getSupabaseAdmin()
    .from("hiring_document_definitions")
    .select("id, name")
    .eq("is_active", true);
  if (definitionError) throw new Error(`could not read the checklist: ${definitionError.message}`);
  const checklist = (definitions ?? []) as Array<{ id: string; name: string }>;

  const { data: onFile, error: onFileError } = await getSupabaseAdmin()
    .from("hiring_document_files")
    .select("document_id")
    .eq("employee_hr_id", plan.hrId);
  if (onFileError) throw new Error(`could not read the files on record: ${onFileError.message}`);
  const papersOnFile = new Set(((onFile ?? []) as Array<{ document_id: string }>).map((row) => row.document_id));

  // Every entry is checked BEFORE the first file is stored: a bad fourth paper must not leave three filed.
  const jobs: Array<{ id: string; name: string; mode: "scan" | "upload"; pages: Array<{ bytes: Buffer; contentType: string; fileName: string }> }> = [];
  for (const entry of entries) {
    const wanted = String(entry.document ?? "").trim();
    const match = checklist.filter((row) => row.id === wanted.toLowerCase() || row.name.trim().toLowerCase() === wanted.toLowerCase());
    if (match.length !== 1) fail(`"${wanted}" is ${match.length === 0 ? "not a paper on the checklist" : "more than one paper"}; the checklist has: ${checklist.map((row) => row.name).join(" · ")}`, 2);
    const definition = match[0]!;
    if (jobs.some((job) => job.id === definition.id)) fail(`${definition.name} is named twice`, 2);
    if (papersOnFile.has(definition.id) && entry.add !== true) {
      fail(`${definition.name} already has a file on record — leave it, or set "add": true to file these beside it`, 2);
    }
    const mode = entry.mode === "upload" ? "upload" : entry.mode === undefined || entry.mode === "scan" ? "scan" : null;
    if (!mode) fail(`${definition.name}: mode must be "scan" or "upload"`, 2);
    const files = Array.isArray(entry.files) ? (entry.files as unknown[]).map((file) => String(file)) : [];
    if (files.length === 0) fail(`${definition.name}: name at least one file`, 2);
    const pages = files.map((filePath) => {
      const extension = filePath.slice(filePath.lastIndexOf(".")).toLowerCase();
      const contentType = HIRING_FILE_TYPES[extension];
      if (!contentType) fail(`${filePath}: hiring documents are PDF, JPG, PNG or WEBP`, 2);
      if (!fs.existsSync(filePath)) fail(`${filePath}: no such file`, 2);
      return { bytes: fs.readFileSync(filePath), contentType, fileName: filePath.split(/[\\/]/).pop() ?? "document" };
    });
    jobs.push({ id: definition.id, mode, name: definition.name, pages });
  }

  const verb = plan.apply ? "Filing" : "Would file";
  for (const job of jobs) {
    console.log(`  ${verb} ${job.name}: ${job.pages.length} page(s) by ${job.mode}${job.mode === "scan" ? " (one A4 PDF, colour)" : ""}`);
    const filed = await attachHiringDocumentFiles(owner, {
      documentId: job.id,
      employeeHrId: plan.hrId,
      mode: job.mode,
      pages: job.pages,
      scanMode: job.mode === "scan" ? "colour" : undefined,
      uploadedByHrId: owner.hrId ?? null,
    });
    for (const file of filed) console.log(`    ${file.fileName}${file.pageCount ? `, ${file.pageCount} page(s)` : ""}`);
  }

  // The proof: every paper on her checklist that has a file, and its tick, as the database holds them now.
  const [{ data: files, error: filesError }, { data: statuses, error: statusError }] = await Promise.all([
    getSupabaseAdmin().from("hiring_document_files").select("document_id, file_name, page_count, size_bytes, source, uploaded_at").eq("employee_hr_id", plan.hrId).order("uploaded_at"),
    getSupabaseAdmin().from("hiring_document_statuses").select("document_id, status").eq("employee_hr_id", plan.hrId),
  ]);
  if (filesError || statusError) {
    console.error(`\nPROOF NOT READ — ${(filesError ?? statusError)!.message}`);
    process.exitCode = 3;
    return { employees: [], focus: {}, proofDone: true };
  }
  const names = new Map(checklist.map((row) => [row.id, row.name]));
  const ticks = new Map(((statuses ?? []) as Array<{ document_id: string; status: string }>).map((row) => [row.document_id, row.status]));
  console.log(`\nPROOF — her papers with a file on record${plan.apply ? "" : " (the dry run changed nothing)"}:`);
  for (const row of (files ?? []) as Array<{ document_id: string; file_name: string; page_count: number | null; size_bytes: number | null; source: string; uploaded_at: string }>) {
    const kb = row.size_bytes ? `${Math.round(row.size_bytes / 1024)} KB` : "";
    console.log(`  ${names.get(row.document_id) ?? row.document_id} — ${row.file_name} (${row.source}${row.page_count ? `, ${row.page_count} page(s)` : ""}${kb ? `, ${kb}` : ""}) — checklist: ${ticks.get(row.document_id) ?? "pending"}`);
  }
  return { employees: [], focus: {}, proofDone: true };
}

async function runHiringFacts(plan: Extract<OwnerOpsPlan, { job: "hiring-facts" }>, owner: AccessContext) {
  const parsed = parseHiringFactsBody(readJsonBody(plan.bodyPath));
  if (!parsed.ok) fail(`--body: ${parsed.error}`, 2);
  const { facts, master, profile } = parsed.body;
  const { assertPermission } = await import("@/lib/auth/permissions");
  const service = await import("@/lib/hiring-pack/service");
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  // The hiring pack's own saves check employee_documents:update (PUT /api/hiring-pack/<hrId> and /facts).
  await assertPermission(owner, "employee_documents", "update");
  console.log(`For: ${await readEmployeeLabel(plan.hrId)}`);

  const before = await service.getHiringPack(plan.hrId);
  const hasMaster = Object.keys(master).length > 0;
  if (hasMaster && before.employee.departed) fail("the Employee Master fields are not saved for someone who has left", 1);
  const verb = plan.apply ? "Saving" : "Would save";
  const show = (section: string, values: Record<string, string | null>, old: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(values)) {
      console.log(`  ${verb} ${section}.${key}: ${JSON.stringify(old[key] ?? null)} → ${JSON.stringify(value)}`);
    }
  };

  if (Object.keys(facts).length > 0 || hasMaster) {
    const employee = before.employee;
    // Everything the facts form shows, as it is on record, with only the named fields changed. No base
    // salary is sent, so the pay on record is kept (resolveFactsCompensationFields); the line is sent as it is.
    const factsInput = {
      baseSalary: null,
      birthDate: employee.birthDate,
      fullName: employee.fullName,
      hireDate: employee.hireDate,
      jobTitle: employee.jobTitle,
      lineId: employee.lineId,
      mobileNumber: employee.mobileNumber,
      nameAr: employee.nameAr,
      nationalId: employee.nationalId,
      residenceAddress: employee.residenceAddress,
      socialInsuranceNumber: employee.socialInsuranceNumber,
      workEmail: employee.workEmail,
      ...facts,
    };
    show("facts", facts, employee as unknown as Record<string, unknown>);
    if (!hasMaster) {
      await service.saveHiringPackEmployeeFacts(plan.hrId, factsInput, owner.hrId ?? null);
    } else {
      // The Employee Master fields ride the same whole-record save, built by the same function the facts
      // save uses, so every field not named here is carried through from the row on file.
      const { getEmployeeDirectory, upsertEmployee } = await import("@/lib/employees/employee-directory");
      const { hrIdForStorage, hrIdsMatch } = await import("@/lib/hr-id");
      const current = (await getEmployeeDirectory()).employees.find((row) => hrIdsMatch(row.hrId, plan.hrId));
      if (!current) throw new Error(`${plan.hrId} is not in the employee directory`);
      show("master", master, current as unknown as Record<string, unknown>);
      await upsertEmployee({ ...service.hiringFactsEmployeeMutation(current, factsInput), ...master }, { actorHrId: hrIdForStorage(owner.hrId) });
    }
  }

  if (Object.keys(profile).length > 0) {
    // The STORED profile, never the pack's: the pack's profile carries what auto-fill derives at print
    // time, and saving that would freeze a derived value as though HR had typed it.
    const { data: storedRow, error } = await getSupabaseAdmin().from("employee_hiring_profile").select("*").eq("hr_id", plan.hrId).maybeSingle();
    if (error) throw new Error(`could not read the stored hiring profile: ${error.message}`);
    const stored = storedRow ? service.mapProfile(storedRow as never) : service.emptyProfile(plan.hrId);
    show("profile", profile, stored as unknown as Record<string, unknown>);
    await service.saveHiringPackProfile(plan.hrId, { ...stored, ...profile }, owner.hrId ?? null);
  }

  // The proof: the pack as the papers will read it now, and what it still lacks.
  try {
    const after = await service.getHiringPack(plan.hrId);
    const pick = (source: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.map((key) => [key, source[key] ?? null]));
    console.log(`\nPROOF — her hiring pack as it reads now${plan.apply ? "" : " (the dry run changed nothing)"}:`);
    console.log(`  facts:   ${JSON.stringify(pick(after.employee as unknown as Record<string, unknown>, Object.keys(facts)))}`);
    console.log(`  profile: ${JSON.stringify(pick(after.profile as unknown as Record<string, unknown>, Object.keys(profile)))}`);
    if (hasMaster) {
      const { data } = await getSupabaseAdmin().from("employees").select(["hr_id", "birth_place", "qualification", "university_name", "college_major", "senior_year", "kaab_elamaal_number", "kaab_elamaal_issuer", "kaab_elamaal_issue_date", "probation_end_date"].join(",")).eq("hr_id", plan.hrId).maybeSingle();
      console.log(`  master:  ${JSON.stringify(data)}`);
    }
    console.log(`  still missing: ${after.gaps.map((gap) => `${gap.labelEn}${gap.blocking ? " (blocks printing)" : ""}`).join(", ") || "nothing"}`);
  } catch (error) {
    console.error(`\nPROOF NOT READ — ${errorText(error)}`);
    process.exitCode = 3;
  }
  return { employees: [], focus: {}, proofDone: true };
}

/** Orders a film through the connector's own tool, so its page checks and its three-films limit apply. */
async function runMakeFilm(plan: Extract<OwnerOpsPlan, { job: "make-film" }>, owner: AccessContext) {
  const { z } = await import("zod");
  const { filmScriptShape } = await import("@/lib/chatgpt-connector/films/script");
  const { makeFilmTool } = await import("@/lib/chatgpt-connector/tools/films");
  const parsed = z.object(filmScriptShape).strict().safeParse(JSON.parse(fs.readFileSync(plan.bodyPath, "utf8")));
  if (!parsed.success) fail(`--body: ${parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`, 2);
  const answer = await makeFilmTool.run(owner, parsed.data);
  console.log(`\n${answer.summary}`);
  return { employees: [] as string[], focus: {}, proofDone: true };
}

/** Where the owner's newest film stands, and the finished MP4 on this computer when a file is named. */
async function runFilmFile(plan: Extract<OwnerOpsPlan, { job: "film-file" }>, owner: AccessContext) {
  const { filmStatusTool } = await import("@/lib/chatgpt-connector/tools/films");
  const answer = await filmStatusTool.run(owner, {});
  console.log(`\n${answer.summary}`);
  if (!plan.outPath) return { employees: [] as string[], focus: {}, proofDone: true };
  const { readFilmJob } = await import("@/lib/chatgpt-connector/films/jobs");
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const job = await readFilmJob(owner, undefined);
  if (job?.status !== "done" || !job.file_id) fail("the newest film is not finished, so there is no file to save", 1);
  const supabase = getSupabaseAdmin();
  const { JOB_EXPORTS_BUCKET } = await import("@/lib/background-jobs/service");
  const file = await supabase.from("connector_files").select("storage_path").eq("id", job.file_id).single();
  if (file.error) throw file.error;
  const body = await supabase.storage.from(JOB_EXPORTS_BUCKET).download(String(file.data.storage_path));
  if (body.error) throw body.error;
  // "wx": a film already on the disk is never overwritten.
  fs.writeFileSync(plan.outPath, Buffer.from(await body.data.arrayBuffer()), { flag: "wx" });
  console.log(`Saved: ${plan.outPath}`);
  return { employees: [] as string[], focus: {}, proofDone: true };
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(OWNER_OPS_USAGE);
    return;
  }
  const parsed = parseOwnerOpsArgs(argv);
  if (!parsed.ok) {
    console.error(`owner-ops: REFUSED — ${parsed.error}\n`);
    console.error(OWNER_OPS_USAGE);
    process.exit(2);
  }
  const plan = parsed.plan;

  const ref = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/^https:\/\//, "").split(".")[0] ?? "";
  const database = KNOWN_PROJECTS[ref];
  if (!database) fail(`the database in this environment (${ref || "none"}) is neither production nor staging — load .env.local`, 2);

  // 🔴 Before ANY domain module is imported: a module that keeps `fetch` at import keeps the fenced one.
  const fenced: FencedWrite[] = [];
  if (plan.apply) {
    const { assertTreeIsCurrent } = await import("./lib/tree-is-current.ts");
    assertTreeIsCurrent("owner-ops");
  } else {
    installOwnerOpsDryRunFence(fenced);
  }

  console.log(`owner-ops ${plan.job} — ${plan.apply ? "APPLYING: this writes" : "DRY RUN: the job runs through the app's own checks and nothing is written"}`);
  console.log(`Database: ${database} (${ref})`);
  const owner = await liveAccessContext(OWNER_LOGIN_ID);
  console.log(`Acting as: ${owner.label}`);

  let outcome: { employees: string[]; focus: { doctorNames?: string[]; pharmacyIds?: string[] }; proofDone?: boolean } | null = null;
  let refused: string | null = null;
  try {
    if (plan.job === "link-doctor") outcome = await runLinkDoctor(plan, owner.access);
    else if (plan.job === "merge-venues") outcome = await runMergeVenues(plan, owner.access);
    else if (plan.job === "merge-customers") outcome = await runMergeCustomers(plan, owner.access);
    else if (plan.job === "finish-crm-proof") outcome = await runFinishCrmProof(plan);
    else if (plan.job === "remove-customer-pharmacy") outcome = await runRemoveCustomerPharmacy(plan, owner.access);
    else if (plan.job === "rename-marketing-customer") outcome = await runRenameMarketingCustomer(plan, owner.access);
    else if (plan.job === "load-crm-list") outcome = await runLoadCrmList(plan, owner.access);
    else if (plan.job === "seat-in-building") outcome = await runSeatInBuilding(plan, owner.access);
    else if (plan.job === "add-camera-boards") outcome = await runAddCameraBoards(plan, owner.access);
    else if (plan.job === "confirm-seated") outcome = await runConfirmSeated(plan, owner.access);
    else if (plan.job === "close-camera-items") outcome = await runCloseCameraItems(plan, owner.access);
    else if (plan.job === "enter-missed-visits") outcome = await runEnterMissedVisits(plan, owner.access);
    else if (plan.job === "tablet-agents") outcome = await runTabletAgents(owner.access);
    else if (plan.job === "start-tablet-agent") outcome = await runStartTabletAgent(plan, owner.access);
    else if (plan.job === "bind-tablet-agent") outcome = await runBindTabletAgent(plan, owner.access);
    else if (plan.job === "revoke-tablet-agent") outcome = await runRevokeTabletAgent(plan, owner.access);
    else if (plan.job === "match-app-version") outcome = await runMatchAppVersion(plan, owner.access);
    else if (plan.job === "lock-rep-tablets") outcome = await runLockRepTablets(plan, owner.access);
    else if (plan.job === "sync-insurance-master") outcome = await runSyncInsuranceMaster(plan, owner.access);
    else if (plan.job === "end-insurance-cover") outcome = await runEndInsuranceCover(plan, owner.access);
    else if (plan.job === "reinstate-insurance-cover") outcome = await runReinstateInsuranceCover(plan, owner.access);
    else if (plan.job === "reject-expense") outcome = await runRejectExpense(plan, owner.access);
    else if (plan.job === "approve-rejected-expense") outcome = await runApproveRejectedExpense(plan, owner.access);
    else if (plan.job === "remove-pushed-day") outcome = await runRemovePushedDay(plan, owner.access);
    else if (plan.job === "payroll-deduction") outcome = await runPayrollDeduction(plan, owner.access);
    else if (plan.job === "make-film") outcome = await runMakeFilm(plan, owner.access);
    else if (plan.job === "film-file") outcome = await runFilmFile(plan, owner.access);
    else if (plan.job === "change-manager") outcome = await runChangeManager(plan, owner.access);
    else if (plan.job === "record-resignation") outcome = await runRecordResignation(plan, owner.access);
    else if (plan.job === "part-time") outcome = await runPartTime(plan, owner.access);
    else if (plan.job === "file-hiring-documents") outcome = await runFileHiringDocuments(plan, owner.access);
    else if (plan.job === "hiring-facts") outcome = await runHiringFacts(plan, owner.access);
    else if (plan.job === "restore-crm-validation") outcome = await runRestoreCrmValidation(plan, owner.access);
    else if (plan.job === "approve-crm-validation") outcome = await runApproveCrmValidation(plan, owner.access);
    else if (plan.job === "reject-crm-validation") outcome = await runRejectCrmValidation(plan, owner.access);
    else if (plan.job === "approve-offplan-visit") outcome = await runApproveOffPlanVisit(plan, owner.access);
    else if (plan.job === "approve-crm-building") outcome = await runApproveCrmBuilding(plan, owner.access);
    else if (plan.job === "crm-building-no-timetable") outcome = await runCrmBuildingNoTimetable(plan, owner.access);
    else if (plan.job === "support-reply") outcome = await runSupportReply(plan, owner.access);
    else if (plan.job === "enter-request-visits") outcome = await runEnterRequestVisits(plan, owner.access);
    else if (plan.job === "crm-same-customer") outcome = await runCrmSameCustomer(plan, owner.access);
    else if (plan.job === "approve-crm-full-name") outcome = await runApproveCrmFullName(plan, owner.access);
    else if (plan.job === "refuse-crm-full-name") outcome = await runRefuseCrmFullName(plan, owner.access);
    else if (plan.job === "crm-photo-watch") outcome = await runCrmPhotoWatch(plan, owner.access);
    else if (plan.job === "crm-photo-apply") outcome = await runCrmPhotoApply(plan, owner.access);
    else if (plan.job === "rename-crm-customer") outcome = await runRenameCrmCustomer(plan, owner.access);
    else if (plan.job === "move-crm-place") outcome = await runMoveCrmPlace(plan, owner.access);
    else if (plan.job === "remove-crm-pharmacy") outcome = await runRemoveCrmPharmacy(plan, owner.access);
    else if (plan.job === "replace-venue-codes") outcome = await runReplaceVenueCodes(plan, owner.access);
    else outcome = await runPinPharmacy(plan, owner.access);
  } catch (error) {
    refused = errorText(error);
  }

  if (!plan.apply) {
    console.log(`\nWrites the dry run answered without sending (${fenced.length}):`);
    for (const write of fenced) console.log(`  ${write.method} ${write.target}${write.detail ? `  ${write.detail}` : ""}`);
  }

  if (refused) {
    console.error(`\nREFUSED by the app — nothing ${plan.apply ? "further was" : "would be"} written: ${refused}`);
    process.exitCode = 1;
    return;
  }

  const employees = outcome?.employees ?? [];
  if (employees.length === 0 && !outcome?.proofDone) {
    console.log("\nPROOF — no employee holds a doctor linked to this pharmacy, so no workspace to open (pass --employee).");
  }
  // A proof that could not be read is exit 3, never 1: on --apply the write has already happened, and
  // "refused" would read as "nothing changed".
  if (!plan.apply && employees.length > 0) console.log("\n(The proof below is the workspace as it is NOW — the dry run changed nothing.)");
  for (const hrId of employees) {
    try {
      await proofRead(hrId, outcome!.focus);
    } catch (error) {
      console.error(`\nPROOF NOT READ — ${hrId}'s workspace did not open: ${errorText(error)}`);
      process.exitCode = 3;
    }
  }
  console.log(plan.apply ? "\nWritten." : "\nDry run — nothing was written. Add --apply to write.");
}

await main();
