"use client";

import { LockKeyhole } from "lucide-react";
import { useState } from "react";

import { AuthPoster } from "@/components/auth/auth-poster";
import styles from "@/components/auth/auth-poster.module.css";
import { Refusal } from "@/components/auth/refusal";
import { markSessionActivity } from "@/lib/auth/client-session";
import { resolveLandingPathForRole } from "@/lib/auth/landing";
import { formatHrIdForDisplay } from "@/lib/hr-id";
import { saveFailureMessage } from "@/lib/http/connection-words";

type Props = {
  /**
   * Where the form posts when the page's scripts never ran (src/lib/auth/password-setup-no-script.ts) —
   * Safari before 16.4 cannot parse Next.js's runtime, so on an iOS 15 iPhone this is the only submit
   * there is. Built on the server, because the helper sits beside code the browser bundle must not load.
   */
  action: string;
  /**
   * ALREADY FORMATTED, by the server component that renders this form.
   *
   * It used to be the raw `expiresAt` instant, formatted here with
   * `Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" })`.
   * The zone was pinned, so this was NOT the UTC-vs-Cairo bug — it was a subtler one. `dateStyle`
   * and `timeStyle` are the most ICU-version-sensitive options `Intl` has: they resolve through
   * locale data that changes between CLDR releases, and en-GB's abbreviated September became
   * "Sept" in CLDR 42. The server (Node 24, ICU 78) rendered "1 Sept 2026, 20:01" while a reader
   * on Samsung Internet 20 (Chrome 106, ICU 71) rendered "1 Sep 2026, 20:01", and React threw
   * hydration error #418 over the one missing character.
   *
   * Formatting on the server and passing the finished string down removes the whole class of
   * failure rather than one instance of it: the browser no longer calls `Intl` here at all, so no
   * difference in ICU data, locale resolution or clock between the two engines can make the server
   * HTML and the hydrated render disagree. This page is the FIRST screen a new employee ever sees,
   * before they have a session, so it is the worst possible place to spend a flicker.
   *
   * `null` renders no expiry line at all — an unparseable timestamp must degrade to a missing
   * line, never to "Invalid Date" and never to a blank screen.
   */
  expiryLabel: string | null;
  hrId: string | null;
  /** A refusal carried back from a native form post, already turned into Phoenix's own words. */
  initialError?: string | null;
  loginId: string;
  name: string;
  purpose: "reset" | "setup";
  /**
   * True when the person arrived by signing in with the emailed TEMPORARY password (owner, 12 Nov 2026):
   * once their own password is saved they are signed in with it and taken inside their account. If that
   * sign-in does not go through, the ordinary "Password saved — go to sign in" screen is shown instead.
   */
  signInAfter?: boolean;
  token: string;
};

export function PasswordSetupForm({
  action,
  expiryLabel,
  hrId,
  initialError = null,
  loginId,
  name,
  purpose,
  signInAfter = false,
  token,
}: Props) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(initialError);
  const [isSaving, setIsSaving] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const displayLoginId = formatHrIdForDisplay(hrId) ?? loginId;

  // The full sign-in route, with the password the person just chose: every gate it applies still runs.
  async function signInWithNewPassword(newPassword: string): Promise<boolean> {
    try {
      const response = await fetch("/api/auth/login", {
        body: JSON.stringify({ loginId, password: newPassword }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!response.ok) return false;
      const payload = (await response.json().catch(() => null)) as { user?: { role?: string | null } } | null;
      markSessionActivity();
      window.location.assign(resolveLandingPathForRole(payload?.user?.role));
      return true;
    } catch {
      return false;
    }
  }

  async function submitForm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSaving(true);

    try {
      const response = await fetch(`/api/auth/password-setup/${encodeURIComponent(token)}`, {
        body: JSON.stringify({ confirmPassword, password }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });

      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      if (!response.ok) {
        throw new Error(payload?.message ?? "Password setup failed.");
      }

      if (signInAfter && (await signInWithNewPassword(password))) return;

      setIsComplete(true);
      setPassword("");
      setConfirmPassword("");
    } catch (submitError) {
      setError(saveFailureMessage(submitError, "Password setup failed."));
    } finally {
      setIsSaving(false);
    }
  }

  if (isComplete) {
    return (
      <AuthPoster
        title="Password saved"
        words={
          <p>
            Your password is ready. Sign in with <b>{displayLoginId}</b> and the password you just created.
          </p>
        }
      >
        <a className={`${styles.go} ${styles.goLink}`} href="/login">
          Go to sign in
        </a>
      </AuthPoster>
    );
  }

  return (
    <AuthPoster
      leaving={isSaving}
      refused={error !== null}
      title={signInAfter ? "Choose your own password" : purpose === "setup" ? "Create your password" : "Reset your password"}
      words={
        <>
          {signInAfter ? (
            <p>
              Welcome, {name}. You signed in with a temporary password. Choose your own password to open your account — the temporary one stops working once you save.
            </p>
          ) : (
            <p>
              {name} will sign in with <b>{displayLoginId}</b> after this step.
            </p>
          )}
          {expiryLabel && !signInAfter ? <p>This link works once and expires on {expiryLabel} Cairo time.</p> : null}
        </>
      }
    >
      {/* A real method, action and field names: without them a press on a phone whose scripts never
          ran reloads this screen with nothing saved (src/lib/auth/password-setup-no-script.ts). */}
      <form action={action} method="post" onSubmit={submitForm}>
        <div className={styles.slip}>
          <div className={styles.cell}>
            <label className={styles.label} htmlFor="new-password">New password</label>
            <div className={styles.field}>
              <LockKeyhole aria-hidden="true" className={styles.icon} strokeWidth={1.6} />
              <input
                className={styles.input}
                autoComplete="new-password"
                id="new-password"
                name="password"
                onChange={(event) => setPassword(event.target.value)}
                placeholder="At least 8 characters"
                type="password"
                value={password}
              />
            </div>
          </div>
          <div className={styles.cell}>
            <label className={styles.label} htmlFor="confirm-password">Confirm password</label>
            <div className={styles.field}>
              <LockKeyhole aria-hidden="true" className={styles.icon} strokeWidth={1.6} />
              <input
                className={styles.input}
                autoComplete="new-password"
                id="confirm-password"
                name="confirmPassword"
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Repeat the same password"
                type="password"
                value={confirmPassword}
              />
            </div>
          </div>
        </div>
        <button className={styles.go} disabled={isSaving} type="submit">
          {isSaving ? "Saving…" : signInAfter ? "Save and open my account" : purpose === "setup" ? "Create password" : "Reset password"}
        </button>
        {error ? <Refusal>{error}</Refusal> : null}
      </form>
    </AuthPoster>
  );
}
