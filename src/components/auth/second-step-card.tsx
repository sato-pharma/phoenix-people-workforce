"use client";

import { KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";

import { SecondStepQrCode } from "@/components/auth/second-step-qr-code";
import { Card } from "@/components/ui/card";
import { FormError, FormField } from "@/components/ui/form-kit";
import {
  phxButtonAccentClassName,
  phxButtonDangerClassName,
  phxButtonGhostClassName,
  phxButtonPrimaryClassName,
  phxFieldClassName,
} from "@/components/ui/form-tokens";
import { stableEnGbFormatter } from "@/lib/format/cairo-datetime";
import { BreakableCode } from "@/components/ui/breakable-code";

/**
 * THE SECOND SIGN-IN STEP, on a Super Admin's own profile (src/lib/auth/second-step.ts; the route is
 * /api/auth/second-step). Set it up without waiting for the next password sign-in, make new recovery
 * codes, forget the remembered browsers, move to a new phone, and reset another Super Admin's step.
 *
 * Every key and code this card shows comes back from the server once and lives only in this card's
 * memory: nothing is written to the browser's storage.
 */

type Status = { recoveryCodesLeft: number; setUp: boolean; setUpAt: string | null; trustedDevices: number };
type OtherAccount = { loginId: string; name: string; setUp: boolean };
type Setup = { account: string; otpauthUri: string; secret: string; secretForTyping: string };
/** A change waiting for the person's password. */
type PasswordAsk =
  | { action: "begin_setup"; title: string }
  | { action: "new_recovery_codes"; title: string }
  | { action: "reset"; title: string }
  | { action: "reset_other"; loginId: string; title: string };

// Owner rule: every time shown to a person is Africa/Cairo local, never raw UTC.
const cairoDate = stableEnGbFormatter({ day: "2-digit", month: "short", timeZone: "Africa/Cairo", year: "numeric" });

function formatCairoDate(value: string | null) {
  if (!value) return "";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "" : cairoDate.format(parsed);
}

async function post(body: Record<string, unknown>) {
  const response = await fetch("/api/auth/second-step", {
    body: JSON.stringify(body),
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  return { ok: response.ok, payload };
}

function messageOf(payload: Record<string, unknown> | null, fallback: string) {
  return typeof payload?.message === "string" ? payload.message : fallback;
}

type StatusRead = { failure: string } | { others: OtherAccount[]; status: Status };

const LOAD_FAILED = "Could not load your second sign-in step.";

/**
 * The status read, in ONE place for the first load, the reload after a change and "Try again".
 * It never throws and never answers nothing: a refusal (401, 403, 429, 500), an answer with no status
 * in it and a network failure all come back as a `failure` line the card shows. The server's own
 * `message` is used when it sent one.
 */
async function readStatus(): Promise<StatusRead> {
  try {
    const response = await fetch("/api/auth/second-step", { credentials: "same-origin" });
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok || !payload?.status) return { failure: messageOf(payload, LOAD_FAILED) };
    return { others: (payload.others as OtherAccount[] | undefined) ?? [], status: payload.status as Status };
  } catch {
    return { failure: LOAD_FAILED };
  }
}

export function SecondStepCard() {
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [others, setOthers] = useState<OtherAccount[]>([]);
  const [password, setPassword] = useState("");
  const [passwordAsk, setPasswordAsk] = useState<PasswordAsk | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [status, setStatus] = useState<Status | null>(null);

  // A failed read SAYS SO: the spinner stops and the card shows the failure with "Try again". What the
  // card already showed stays as it was, and every button still answers for itself.
  const showRead = useCallback((read: StatusRead) => {
    if ("failure" in read) {
      setLoadError(read.failure);
    } else {
      setLoadError(null);
      setStatus(read.status);
      setOthers(read.others);
    }
    setLoaded(true);
  }, []);

  const refresh = useCallback(async () => {
    showRead(await readStatus());
  }, [showRead]);

  // The first read, as a promise chain so every setState lands inside a callback (the same shape as
  // BiometricDevicesCard beside it). readStatus never rejects, so the chain needs no catch.
  useEffect(() => {
    let active = true;
    void readStatus().then((read) => {
      if (active) showRead(read);
    });
    return () => {
      active = false;
    };
  }, [showRead]);

  function retryLoad() {
    setLoadError(null);
    setLoaded(false);
    void refresh();
  }

  function copy(text: string) {
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => undefined);
  }

  async function run(work: () => Promise<void>) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await work();
    } catch {
      setError("A network error occurred. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  // The key is handed over only against the password: a browser left signed in cannot start a set-up.
  async function beginSetup(currentPassword: string) {
    const { ok, payload } = await post({ action: "begin_setup", password: currentPassword });
    if (!ok || !payload?.setup) {
      setError(messageOf(payload, "Could not start the set-up."));
      return;
    }
    setCode("");
    setSetup(payload.setup as Setup);
  }

  async function finishSetup(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      const { ok, payload } = await post({ action: "finish_setup", code: code.trim() });
      if (!ok || !Array.isArray(payload?.recoveryCodes)) {
        setError(messageOf(payload, "That code is not right. Try the next one."));
        return;
      }
      setSetup(null);
      setCode("");
      setRecoveryCodes(payload.recoveryCodes as string[]);
      await refresh();
    });
  }

  async function confirmWithPassword(event: FormEvent) {
    event.preventDefault();
    const ask = passwordAsk;
    if (!ask) return;
    await run(async () => {
      const typedPassword = password;
      const { ok, payload } = await post({
        action: ask.action,
        password: typedPassword,
        ...(ask.action === "reset_other" ? { loginId: ask.loginId } : {}),
      });
      if (!ok) {
        setError(messageOf(payload, "That change could not be made."));
        return;
      }
      setPassword("");
      setPasswordAsk(null);
      if (ask.action === "begin_setup") {
        if (payload?.setup) {
          setCode("");
          setSetup(payload.setup as Setup);
        } else {
          setError("Could not start the set-up.");
        }
      }
      if (ask.action === "new_recovery_codes" && Array.isArray(payload?.recoveryCodes)) {
        setRecoveryCodes(payload.recoveryCodes as string[]);
      }
      if (ask.action === "reset") {
        // Straight into a new set-up, so the account is not left without its second step.
        await beginSetup(typedPassword);
      }
      if (ask.action === "reset_other") {
        setNotice("Done. That account will be asked to set up again at its next password sign-in.");
      }
      await refresh();
    });
  }

  async function forgetDevices() {
    await run(async () => {
      const { ok, payload } = await post({ action: "forget_devices" });
      if (!ok) {
        setError(messageOf(payload, "Could not forget the remembered browsers."));
        return;
      }
      setNotice("Done. Every browser will be asked for a code at its next password sign-in.");
      await refresh();
    });
  }

  return (
    <Card className="mt-6 border border-gray-200 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.06)] sm:p-6">
      <div className="mb-4 flex items-center gap-2">
        <span className="inline-flex border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-phx-xs font-semibold uppercase tracking-wider text-orange-600">
          Security
        </span>
        <span className="text-phx-xs font-medium text-slate-500">Second sign-in step</span>
      </div>

      <p className="text-sm text-slate-600">
        A Super Admin account needs a code from an authenticator app as well as its password. A browser that
        gave a code is not asked again for 30 days. Signing in with a passkey is not asked for a code.
      </p>

      {!loaded && (
        <p className="mt-4 flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading
        </p>
      )}

      {loaded && loadError && (
        <div className="mt-4">
          <FormError>{loadError}</FormError>
          <div className="mt-3">
            <button className={phxButtonGhostClassName} disabled={busy} onClick={retryLoad} type="button">
              Try again
            </button>
          </div>
        </div>
      )}

      {loaded && status && !status.setUp && !setup && !recoveryCodes && (
        <div className="mt-4 border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          Not set up yet. Your next password sign-in will ask you to set it up, or you can do it now.
          <div className="mt-3">
            <button
              className={phxButtonPrimaryClassName}
              disabled={busy}
              onClick={() => setPasswordAsk({ action: "begin_setup", title: "Set up your second sign-in step" })}
              type="button"
            >
              <KeyRound className="h-4 w-4" /> Set it up now
            </button>
          </div>
        </div>
      )}

      {setup && (
        <form className="mt-4 space-y-4 border border-slate-200 bg-slate-50 p-4" onSubmit={finishSetup}>
          <ol className="space-y-3 text-sm leading-6 text-slate-700">
            <li>
              <span className="font-bold text-slate-900">1. Open an authenticator app on your phone.</span> Google
              Authenticator and Microsoft Authenticator both work. Choose to add an account.
            </li>
            <li>
              <span className="font-bold text-slate-900">2. Scan this code with the app, or give it the key.</span> Type
              the key in, or open it in the app if you are reading this on the phone itself.
              <div className="mt-2 flex flex-col gap-4 sm:flex-row sm:items-start">
                <span className="block self-start border border-slate-300">
                  <SecondStepQrCode otpauthUri={setup.otpauthUri} />
                </span>
                <div className="flex-1 [overflow-wrap:anywhere]">
                  <span className="block break-words border border-slate-300 bg-white px-3 py-2 font-mono text-base font-bold tracking-[0.08em] text-slate-900">
                    {setup.secretForTyping}
                  </span>
                  <span className="mt-1 block text-slate-500">Account name, if the app asks: {setup.account}</span>
                  <span className="mt-2 flex flex-wrap gap-2">
                    <button className={phxButtonGhostClassName} onClick={() => copy(setup.secret)} type="button">
                      {copied ? "Copied" : "Copy the key"}
                    </button>
                    <a className={phxButtonGhostClassName} href={setup.otpauthUri}>
                      Open in the app
                    </a>
                  </span>
                </div>
              </div>
            </li>
          </ol>
          <FormField htmlFor="second-step-card-code" label="3. The 6-digit code the app now shows" required>
            <input
              autoComplete="one-time-code"
              className={phxFieldClassName}
              id="second-step-card-code"
              inputMode="numeric"
              maxLength={12}
              onChange={(event) => setCode(event.target.value)}
              value={code}
            />
          </FormField>
          <div className="flex flex-wrap gap-2">
            <button className={phxButtonAccentClassName} disabled={busy || !code.trim()} type="submit">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Finish the set-up
            </button>
            <button className={phxButtonGhostClassName} disabled={busy} onClick={() => setSetup(null)} type="button">
              Not now
            </button>
          </div>
        </form>
      )}

      {recoveryCodes && (
        <div className="mt-4 space-y-3 border border-slate-200 bg-slate-50 p-4">
          <p className="text-sm font-bold text-slate-900">Save your ten recovery codes</p>
          <p className="text-sm text-slate-600">
            Each one signs you in once when you do not have your phone. Keep them on paper or in a password
            manager. They are shown only now, and any older codes have stopped working.
          </p>
          <ul className="grid grid-cols-2 gap-2 border border-slate-300 bg-white p-3">
            {recoveryCodes.map((recoveryCode) => (
              <li className="[overflow-wrap:anywhere] font-mono text-sm font-bold text-slate-900" key={recoveryCode}>
                <BreakableCode value={recoveryCode} />
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button className={phxButtonGhostClassName} onClick={() => copy(recoveryCodes.join("\n"))} type="button">
              {copied ? "Copied" : "Copy the codes"}
            </button>
            <button className={phxButtonPrimaryClassName} onClick={() => setRecoveryCodes(null)} type="button">
              I saved them
            </button>
          </div>
        </div>
      )}

      {loaded && status?.setUp && !setup && (
        <>
          <ul className="mt-4 space-y-1 border border-gray-200 bg-slate-50/70 px-3 py-2.5 text-sm text-slate-700">
            <li className="flex items-center gap-2 font-semibold text-slate-800">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" /> Set up
              {formatCairoDate(status.setUpAt) ? ` on ${formatCairoDate(status.setUpAt)}` : ""}
            </li>
            <li>Recovery codes left: {status.recoveryCodesLeft} of 10</li>
            <li>Browsers remembered: {status.trustedDevices}</li>
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className={phxButtonGhostClassName}
              disabled={busy}
              onClick={() => setPasswordAsk({ action: "new_recovery_codes", title: "Make ten new recovery codes" })}
              type="button"
            >
              Make new recovery codes
            </button>
            <button className={phxButtonGhostClassName} disabled={busy || status.trustedDevices === 0} onClick={forgetDevices} type="button">
              Forget remembered browsers
            </button>
            <button
              className={phxButtonGhostClassName}
              disabled={busy}
              onClick={() => setPasswordAsk({ action: "reset", title: "Move to a new phone" })}
              type="button"
            >
              Move to a new phone
            </button>
          </div>
        </>
      )}

      {loaded && others.length > 0 && (
        <div className="mt-5">
          <p className="text-phx-xs font-semibold uppercase tracking-wider text-slate-500">Other Super Admin accounts</p>
          <ul className="mt-2 space-y-2">
            {others.map((other) => (
              <li
                className="flex flex-wrap items-center justify-between gap-3 border border-gray-200 bg-slate-50/70 px-3 py-2.5"
                key={other.loginId}
              >
                <span className="text-sm">
                  <span className="block font-semibold text-slate-800">{other.name}</span>
                  <span className="block text-phx-xs text-slate-500">{other.setUp ? "Set up" : "Not set up yet"}</span>
                </span>
                {other.setUp && (
                  <button
                    className={phxButtonGhostClassName}
                    disabled={busy}
                    onClick={() =>
                      setPasswordAsk({ action: "reset_other", loginId: other.loginId, title: `Reset the second step of ${other.name}` })
                    }
                    type="button"
                  >
                    Reset, their phone is lost
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {passwordAsk && (
        <form className="mt-4 space-y-3 border border-slate-200 bg-slate-50 p-4" onSubmit={confirmWithPassword}>
          <p className="text-sm font-bold text-slate-900">{passwordAsk.title}</p>
          {passwordAsk.action === "begin_setup" && (
            <p className="text-sm text-slate-600">
              Your password first, so nobody else at this browser can put their own phone on your account. The
              key for your authenticator app is on the next screen.
            </p>
          )}
          {passwordAsk.action === "reset" && (
            <p className="text-sm text-slate-600">
              The key in your old phone stops working, and so do your recovery codes and remembered browsers.
              You set up the new phone on the next screen. Your passkeys stay: check the devices under
              Biometric sign-in and remove any you do not recognise.
            </p>
          )}
          {passwordAsk.action === "reset_other" && (
            <p className="text-sm text-slate-600">
              Their authenticator key, recovery codes and remembered browsers are removed. Their next password
              sign-in asks them to set up again. Their passkeys stay, and only they can see and remove them,
              from their own profile.
            </p>
          )}
          <FormField htmlFor="second-step-card-password" label="Your password" required>
            <input
              autoComplete="current-password"
              className={phxFieldClassName}
              id="second-step-card-password"
              onChange={(event) => setPassword(event.target.value)}
              type="password"
              value={password}
            />
          </FormField>
          <div className="flex flex-wrap gap-2">
            <button
              className={
                passwordAsk.action === "new_recovery_codes" || passwordAsk.action === "begin_setup"
                  ? phxButtonPrimaryClassName
                  : phxButtonDangerClassName
              }
              disabled={busy || !password}
              type="submit"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Confirm
            </button>
            <button
              className={phxButtonGhostClassName}
              disabled={busy}
              onClick={() => {
                setPassword("");
                setPasswordAsk(null);
              }}
              type="button"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <FormError className="mt-4">{error}</FormError>
      {notice && <p className="mt-4 border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{notice}</p>}
    </Card>
  );
}
