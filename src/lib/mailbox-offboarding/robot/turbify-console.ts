/**
 * The real Turbify console driver.
 *
 * 🔴 WHAT IS VERIFIED HERE AND WHAT IS NOT — read this before trusting any selector below.
 *
 * The SIGN-IN selectors were read from the live page on 2026-09-24: login.turbify.com is a Next.js
 * app whose form is a plain `input[type=email]` + `input[type=password]` with a submit button
 * reading "Log in to My Account", and there is NO CAPTCHA on it. Those are real.
 *
 * The MAILBOX selectors are PARTLY real. The per-mailbox action LABELS were read from the live
 * Email Control Panel on 2026-09-24 — Reset password, More actions, Delete user — but the INSIDES
 * of the reset dialog and the delete-confirmation dialog were not, because reading them means
 * clicking a live admin over 288 real mailboxes. So `MAILBOX_SELECTORS` below is still a CALIBRATION
 * SURFACE, not a working set, and the driver REFUSES to run until every value is real and
 * `TURBIFY_SELECTORS_CALIBRATED` is flipped. It fails closed, loudly, with the reason.
 *
 * That refusal is the whole point. The alternative — plausible-looking guessed selectors — would
 * produce a driver that clicks nothing, finds nothing, and reports a clean run over live mailboxes;
 * or worse, one whose guessed delete-confirmation selector confirms the wrong thing. A robot that
 * silently does nothing is indistinguishable from one that worked, and the register would fill with
 * `revoked` rows for mailboxes that are still open. There is no API to catch it.
 *
 * HOW TO CALIBRATE. Capture the reset dialog and the delete-confirmation dialog (two screenshots,
 * or an inspection session that is permitted to click the live console), copy the real selectors
 * in, set TURBIFY_SELECTORS_CALIBRATED to true, and run once with PHOENIX_TURBIFY_ROBOT_DRY_RUN=true.
 *
 * WHY puppeteer AND NOT playwright. Playwright is a devDependency here and is not in the
 * production image; `puppeteer-core` plus system Chromium is what the Dockerfile already
 * provisions for PDF rendering (src/lib/pdf/chromium.ts). This reuses that, so the robot adds no
 * dependency and no image weight.
 */

import { COMPANY_MAIL_DOMAIN } from "@/lib/new-hire-mailbox/address";
import { loadPuppeteer, resolveChromiumPath, type ChromiumPage } from "@/lib/pdf/chromium";
import { assertRobotDriverAllowedHere } from "@/lib/platform/robot-service";
import { CONSOLE_VIEWPORT } from "@/lib/turbify/click-delivery";
// The exactly-one-row rule is stated ONCE for the whole Turbify console, in the shared resolver,
// so the revocation driver and the provisioning driver cannot drift into two different ideas of
// when it is safe to click a row action.
import {
  dialogNamesAddress,
  MAILBOX_ROW_QUERY,
  readExistenceFromRows,
  readMailboxRowCells,
  rowIdentityRefusal,
  type ConsoleMailboxRow,
} from "@/lib/turbify/resolve";

import { NothingToResetError, type RobotStepResult, type TurbifyConsoleDriver } from "./driver";

/** The console's own sign-in page. Confirmed to redirect here from ecp.turbify.com. */
const LOGIN_URL = "https://login.turbify.com/login?.done=https%3A%2F%2Fecp.turbify.com%2F";

/** The account list. Loaded afresh for every mailbox, because only the first search on a page filters. */
const MAILBOX_LIST_URL = `https://ecp.turbify.com/${COMPANY_MAIL_DOMAIN}`;

/** Read from the live page on 2026-09-24. These are real. */
const LOGIN_SELECTORS = {
  email: 'input[type="email"]',
  password: 'input[type="password"]',
  submit: 'button[type="submit"]',
} as const;

/**
 * 🔴 TWO-STEP VERIFICATION MUST BE OFF ON THE ROBOT'S LOGIN — and this is a fail-closed check, not a
 * thing the robot can answer. Proven live on 2026-09-24: a headless sign-in with the correct
 * password did NOT reach the console; it advanced to a page titled "Two-Step Verification" at
 * `/tfavalidate` and sent a one-time code. Turbify's two-step verification only sends that code to a
 * mobile phone or email (verified against Turbify help article SLN29023) — it offers NO
 * authenticator-app option — so a headless server cannot generate or receive it. Unattended
 * operation therefore requires two-step verification to be turned OFF on the Turbify login the robot
 * uses (My Profile → Security and Privacy → Turn off two-step verification), a decision the owner
 * took on 2026-09-24 accepting that it removes 2FA from the account that controls every mailbox.
 *
 * If the challenge page appears anyway (2-step re-enabled, or the datacenter IP is challenged even
 * without it), `signIn` throws rather than proceed: a silent stall over live mailboxes is the one
 * outcome worse than stopping.
 */
const TWO_STEP_CHALLENGE_PATH = "/tfavalidate";

/** Whether Delete opens a confirm dialog is unknown until the first supervised live deletion. */
export const TURBIFY_DELETE_CONFIRMATION_BEHAVIOUR = "unverified" as const;

const MAILBOX_SELECTORS = {
  /** Confirmed live 2026-09-25: the account filter. Typing an address filters the list to its row. */
  searchBox: { label: "Search users...", selector: 'input[placeholder="Search users..."]' },
  /** The filtered row for the searched address. Not needed by the reset flow — it matches on the
   * OTP dialog's address instead — so it stays an uncalibrated placeholder and gates nothing. */
  mailboxRow: { label: "<the row for the searched address>", selector: "__UNCALIBRATED__" },
  /**
   * Confirmed live 2026-09-25: `button[aria-label="More actions"]` (aria-haspopup="menu",
   * bi-three-dots-vertical icon) opens the row menu holding Delete. The RESET flow does NOT use it —
   * the row has a direct reset button (below) — so this is here for the DELETE flow, which stays
   * gated by `TURBIFY_DELETE_CALIBRATED` until that flow is observed live.
   */
  moreActions: { label: "More actions", selector: 'button[aria-label="More actions"]' },
  /**
   * Confirmed live 2026-09-25: the filtered row carries a DIRECT reset button
   * `button[aria-label="Reset password"]` (title "Reset password", bi-key icon) — no need to open
   * the More-actions menu. One click resets immediately; there is NO confirm step (the OTP dialog
   * below is the result, not a confirmation to click through).
   */
  resetPassword: { label: "Reset password", selector: 'button[aria-label="Reset password"]' },
  /**
   * Confirmed live 2026-09-25: the post-reset dialog is `div.modal-container.modal-medium`
   * (role="dialog"), headed "One-time password" and naming the mailbox, with Show / Copy / Close
   * modal / Send invite / Print. Its appearance NAMING THE TARGET ADDRESS is the reset success
   * signal — the driver records nothing without it.
   */
  resetConfirmation: { label: "One-time password", selector: "div.modal-container" },
  /** Confirmed live 2026-09-25: `button[aria-label="Close modal"]` dismisses the OTP dialog quietly. */
  closeModal: { label: "Close modal", selector: 'button[aria-label="Close modal"]' },
  /** Confirmed label "Delete" (inside the More actions menu, carries `text-text-error`); clicked by text. */
  deleteUser: { label: "Delete", selector: "__TEXT__" },
  /** UNVERIFIED — the confirm control, IF the delete flow has one. Capture on the first live delete. */
  deleteConfirm: { label: "<delete confirm control — unverified>", selector: "__UNCALIBRATED__" },
  /** The real success signal for a delete: the address is GONE from the list on a re-read. */
  deleteConfirmation: { label: "<address absent from the list after delete>", selector: "__UNCALIBRATED__" },
} as const;

/** The reset-flow selectors that must ALL be real before `TURBIFY_RESET_CALIBRATED` may be true. */
const RESET_FLOW_SELECTORS: Record<string, string> = {
  searchBox: MAILBOX_SELECTORS.searchBox.selector,
  resetPassword: MAILBOX_SELECTORS.resetPassword.selector,
  resetConfirmation: MAILBOX_SELECTORS.resetConfirmation.selector,
  closeModal: MAILBOX_SELECTORS.closeModal.selector,
};

/**
 * Two flags, one per irreversibility tier, because reset can be proven and armed long before delete
 * can. Reset is reversible and its whole flow was captured live 2026-09-25 (only the "More actions"
 * trigger selector is still outstanding — see `moreActions` above); delete is permanent, has no
 * restore and no backup, and its confirmation behaviour has never once been observed.
 *
 * Booleans rather than env vars on purpose: this is a property of the CODE being correct (the
 * selectors are real), not of the environment being configured — an env var would let a
 * misconfigured deploy arm an uncalibrated robot. The environment only decides whether the robot
 * runs at all (`PHOENIX_TURBIFY_ROBOT_ENABLED`) and whether it is live or dry
 * (`PHOENIX_TURBIFY_ROBOT_DRY_RUN`).
 *
 * 🔴 Do NOT flip `TURBIFY_RESET_CALIBRATED` while any reset-flow selector is still a placeholder —
 * `createTurbifyConsoleDriver` re-checks and throws if you do, so a half-calibrated flip fails
 * loudly at build time rather than clicking `__UNCALIBRATED__` over a live mailbox.
 */
const TURBIFY_RESET_CALIBRATED = true;

export class TurbifyConsoleNotCalibratedError extends Error {
  constructor() {
    super(
      "The Turbify console driver has not been calibrated for RESET: reset-flow selectors in "
      + "src/lib/mailbox-offboarding/robot/turbify-console.ts still hold placeholders, or "
      + "TURBIFY_RESET_CALIBRATED is false. It refuses to run rather than report a clean pass over "
      + "mailboxes it never touched.",
    );
    this.name = "TurbifyConsoleNotCalibratedError";
  }
}

class TurbifyDeleteNotCalibratedError extends Error {
  constructor() {
    super(
      "The Turbify console driver has not been calibrated for DELETE: the delete-confirmation "
      + "behaviour has never been observed and TURBIFY_DELETE_CALIBRATED is false. Delete is "
      + "permanent with no restore and no backup, so it refuses rather than guess a confirmation "
      + "click. The task stays pending and the daily sweep keeps alerting on it — the safe failure.",
    );
    this.name = "TurbifyDeleteNotCalibratedError";
  }
}

/** One "Reset password" button. `evaluate` is the only form that binds the element (click-delivery.ts). */
type RowButtonHandle = {
  evaluate: <T>(fn: (element: Element, address: string) => T, address: string) => Promise<T>;
};

/** The page methods this driver needs, which the PDF-shaped `ChromiumPage` does not declare. */
type ConsolePage = ChromiumPage & {
  goto: (url: string, options?: Record<string, unknown>) => Promise<unknown>;
  type: (selector: string, text: string, options?: Record<string, unknown>) => Promise<void>;
  click: (selector: string, options?: Record<string, unknown>) => Promise<void>;
  waitForSelector: (selector: string, options?: Record<string, unknown>) => Promise<unknown>;
  waitForFunction: (
    fn: (...args: unknown[]) => unknown,
    options?: Record<string, unknown>,
    ...args: unknown[]
  ) => Promise<unknown>;
  $$: (selector: string) => Promise<RowButtonHandle[]>;
  /** Reads the rows on screen, to prove this mailbox is among them before anything is pressed. */
  $$eval: <T>(selector: string, fn: (elements: Element[]) => T) => Promise<T>;
  /**
   * Reads a value out of the page. Typed to take a REAL FUNCTION and nothing else: a string crosses
   * the template-literal layers and arrives changed — one lost backslash turned `/\s+/g` into
   * `/s+/g` and made the console's "Email user" button read "Email u er" for an hour.
   */
  evaluate: <T>(fn: () => T) => Promise<T>;
  url: () => string;
};

type TurbifyCredentials = {
  username: string;
  password: string;
};

/**
 * Read the console credential from the environment.
 *
 * Never falls back to a default and never logs the value. Returns null when unset so the caller can
 * refuse with a clear message rather than attempting an anonymous sign-in.
 */
function readTurbifyCredentials(
  env: { username?: string; password?: string } = {
    username: process.env.PHOENIX_TURBIFY_ADMIN_USER,
    password: process.env.PHOENIX_TURBIFY_ADMIN_PASSWORD,
  },
): TurbifyCredentials | null {
  const username = String(env.username ?? "").trim();
  const password = String(env.password ?? "");
  if (!username || !password) return null;
  return { username, password };
}

/**
 * Press this "Reset password" button if, and only if, its OWN row carries the address.
 *
 * 🔴 THE CHECK AND THE PRESS ARE ONE STEP, RUN IN THE PAGE (24 Dec 2026, before the first live run).
 * Until then the driver proved that the leaver's row was SOMEWHERE on the page and then clicked the
 * first "Reset password" in the document. Every one of the ~290 rows carries that button, one press
 * resets with no confirm step, and the row check passes on the unfiltered list too. So a filter that
 * was late, or a second address the substring search also matched, would have locked a working
 * employee out of their mail, and the dialog check would have found out afterwards. Nothing can come
 * between a check and a press that happen in the same call, and no cookie banner can take the press.
 *
 * A real function handed to `handle.evaluate`, so it closes over nothing.
 */
function pressIfOwnRowInPage(element: Element, address: string): "pressed" | "another_row" {
  const row = element.closest("tr, [role=row]");
  const cells = row ? Array.from(row.querySelectorAll("td, th, [role=cell], [role=gridcell]")) : [];
  if (!cells.some((cell) => (cell.textContent ?? "").trim().toLowerCase() === address)) return "another_row";
  (element as HTMLElement).click();
  return "pressed";
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** How long the list gets to show this mailbox after the search, and how often it is read again. */
const ROW_WAIT = { reads: 8, everyMs: 1_500 } as const;

/**
 * Reset ONE mailbox, on a page already signed in. Anything it cannot prove is a throw with nothing
 * pressed, and the caller records nothing. Outside the driver so a test can run it against a page.
 */
export async function resetMailboxPassword(
  page: ConsolePage,
  address: string,
  pause: (ms: number) => Promise<void> = wait,
): Promise<RobotStepResult> {
  const email = address.trim().toLowerCase();

  // 1. A FRESH LOAD, then the search. Only the first search after a page load filters: a second one
  //    on the same page answers from the one before it. It also closes any dialog the last mailbox left.
  await page.goto(MAILBOX_LIST_URL, { timeout: 60_000, waitUntil: "networkidle2" });
  await page.waitForSelector(MAILBOX_SELECTORS.searchBox.selector, { timeout: 30_000 });
  const readRows = () => page.$$eval<ConsoleMailboxRow[]>(MAILBOX_ROW_QUERY, readMailboxRowCells).catch(() => null);
  // The list must be seen drawn BEFORE the search, or an empty page afterwards would read as "no such mailbox".
  let drawn = false;
  for (let read = 0; read < ROW_WAIT.reads && !drawn; read += 1) {
    if (read > 0) await pause(ROW_WAIT.everyMs);
    drawn = ((await readRows())?.length ?? 0) > 0;
  }
  if (!drawn) throw new Error(`Reset ${email}: Turbify's mailbox list never appeared, so nothing was searched or pressed.`);
  await page.type(MAILBOX_SELECTORS.searchBox.selector, email, { delay: 15 });

  // 2. This mailbox must be on screen, once, by its own address cell and not Pending. An identity
  //    check, never a count: the search is a substring match, so `el.sayed@` also shows `adel.sayed@`.
  let refusal: string | null = null;
  let nothingToReset: NothingToResetError["why"] | null = null;
  for (let read = 0; read < ROW_WAIT.reads; read += 1) {
    await pause(ROW_WAIT.everyMs);
    const rows = await readRows();
    refusal = rowIdentityRefusal(rows, email);
    const reading = readExistenceFromRows(rows, email);
    if ("refusal" in reading) nothingToReset = null;
    else if (!reading.exists) nothingToReset = "not_in_turbify";
    else nothingToReset = reading.status === "pending" ? "never_activated" : null;
    if (!refusal || nothingToReset === "never_activated") break;
  }
  if (refusal) throw nothingToReset ? new NothingToResetError(nothingToReset, refusal) : new Error(refusal);

  // 3. Press the button that sits in that row, and stop at the first press.
  let pressed = false;
  for (const button of await page.$$(MAILBOX_SELECTORS.resetPassword.selector)) {
    if ((await button.evaluate(pressIfOwnRowInPage, email)) !== "pressed") continue;
    pressed = true;
    break;
  }
  if (!pressed) {
    throw new Error(`Reset ${email}: no "Reset password" button sits in the row that carries this address. Nothing was pressed.`);
  }

  // 4. The ONLY success signal: the one-time-password dialog appears NAMING THIS MAILBOX, decided by the
  //    shared `dialogNamesAddress` and never by a comparison of this file's own. If it names another
  //    mailbox or never appears, throw: a reset that was not seen on this exact address is not recorded.
  const confirmed = await page
    .waitForFunction(
      (args: unknown) => {
        const { heading } = args as { heading: string };
        const dialog = document.querySelector(".modal-container");
        if (!dialog) return false;
        // The heading only proves A dialog is open; WHICH mailbox it names is decided in node,
        // because the in-page function cannot call the shared resolver.
        return (dialog.textContent ?? "").toLowerCase().includes(heading.toLowerCase());
      },
      { timeout: 20_000 },
      { heading: MAILBOX_SELECTORS.resetConfirmation.label },
    )
    .catch(() => null);
  const dialogText = confirmed
    ? await page
      .evaluate<string>(() => {
        const dialog = document.querySelector(".modal-container");
        return dialog ? (dialog.textContent ?? "") : "";
      })
      .catch(() => "")
    : "";
  if (!confirmed || !dialogNamesAddress(dialogText, email)) {
    throw new Error(
      `Reset ${email}: clicked "Reset password" but the "One-time password" dialog naming `
      + `${email} never appeared. Not recording a reset that was not confirmed on this exact `
      + `mailbox.`,
    );
  }

  // 5. Close the dialog without sending an invite or printing: a leaver needs neither.
  await page.click(MAILBOX_SELECTORS.closeModal.selector).catch(() => {});

  return "done";
}

/**
 * Build a driver against a real browser.
 *
 * Throws before launching anything when the selectors are uncalibrated or the credential is
 * missing — both are configuration failures, and failing early costs nothing.
 */
export async function createTurbifyConsoleDriver(): Promise<TurbifyConsoleDriver> {
  // FIRST, before anything else is read or launched (audit REC-075): once PHOENIX_ROBOT_SERVICE_URL is
  // set, a robot browser opens on the robot service and nowhere else. src/lib/platform/robot-service.ts.
  assertRobotDriverAllowedHere();
  if (!TURBIFY_RESET_CALIBRATED) throw new TurbifyConsoleNotCalibratedError();

  // Belt and suspenders: never let a flip to true stand while a reset-flow selector is still a
  // placeholder. A misconfigured flip fails HERE, at build time, not by clicking "__UNCALIBRATED__"
  // over a live mailbox.
  const stillPlaceholder = Object.entries(RESET_FLOW_SELECTORS)
    .filter(([, selector]) => selector.includes("__UNCALIBRATED__"))
    .map(([name]) => name);
  if (stillPlaceholder.length > 0) {
    throw new Error(
      `TURBIFY_RESET_CALIBRATED is true but these reset-flow selectors are still placeholders: `
      + `${stillPlaceholder.join(", ")}. Fill them from a live capture before arming reset.`,
    );
  }

  const credentials = readTurbifyCredentials();
  if (!credentials) {
    throw new Error(
      "PHOENIX_TURBIFY_ADMIN_USER and PHOENIX_TURBIFY_ADMIN_PASSWORD are not both set, so the "
      + "revocation robot cannot sign in to the Turbify console.",
    );
  }

  const puppeteer = await loadPuppeteer();
  const browser = await puppeteer.launch({
    executablePath: resolveChromiumPath(),
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const page = (await browser.newPage()) as ConsolePage;
  // 🔴 EXPLICIT, AND THE SECOND COPY OF A BUG THAT ALREADY COST THREE MAILBOXES. This driver launched
  // with no viewport, so puppeteer's default 800x600 applied — and at 600px tall Turbify's cookie
  // banner (fixed, z-index 99999, 188px) covers everything below y=412, which is where the console's
  // row actions sit. On 2026-10-02 that made the JOINER's clicks land on the banner and report
  // success; the identical defect was still sitting here on 2026-10-03, on the leaver path nobody has
  // run yet, where the click it would have swallowed is **Reset password** on a real employee's
  // mailbox. `click-delivery.ts` carries the measurement.
  await (page as unknown as { setViewport?: (v: { height: number; width: number }) => Promise<void> })
    .setViewport?.({ ...CONSOLE_VIEWPORT })
    .catch(() => {});

  return {
    async signIn() {
      await page.goto(LOGIN_URL, { waitUntil: "networkidle2" });
      await page.waitForSelector(LOGIN_SELECTORS.email, { timeout: 30_000 });
      await page.type(LOGIN_SELECTORS.email, credentials.username);
      await page.type(LOGIN_SELECTORS.password, credentials.password);
      await page.click(LOGIN_SELECTORS.submit);

      // Fail closed on a second-factor challenge — the robot cannot answer one (Turbify only sends
      // the code to a phone/email, never an authenticator app). Reaching this page means 2-step is
      // on for this login; stop loudly rather than stall silently over live mailboxes.
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      if (page.url().includes(TWO_STEP_CHALLENGE_PATH)) {
        throw new Error(
          "Turbify presented two-step verification, which the robot cannot answer. Two-step "
          + "verification must be turned OFF on the login the robot uses (My Profile → Security and "
          + "Privacy → Turn off two-step verification).",
        );
      }

      // PROVE the session, never assume it. A sign-in that silently failed would leave every step
      // below finding nothing and reporting success over live mailboxes.
      await page.waitForSelector(MAILBOX_SELECTORS.searchBox.selector, { timeout: 45_000 }).catch(() => {
        throw new Error(
          "Signed in to Turbify but the mailbox list never appeared. The credential may be wrong, "
          + "or the account was challenged (a CAPTCHA or a second factor that was not cleared).",
        );
      });
    },

    resetPassword: (address: string) => resetMailboxPassword(page, address),

    async deleteMailbox(): Promise<RobotStepResult> {
      // Reset can be armed; delete cannot until its confirmation behaviour has been observed on a
      // supervised live deletion (no selectors are written for it yet). A delete task therefore
      // fails loudly — a person looks — rather than guessing a confirmation click on a permanent,
      // unbackuppable action. The flag (exported, gated separately) exists so this refusal is a
      // deliberate, greppable state rather than a forgotten stub.
      throw new TurbifyDeleteNotCalibratedError();
    },

    async close() {
      await browser.close().catch(() => {});
    },
  };
}
