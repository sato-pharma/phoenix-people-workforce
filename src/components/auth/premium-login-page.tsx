"use client";

import type { startAuthentication as StartAuthentication } from "@simplewebauthn/browser";
import { Check, Eye, EyeOff, Fingerprint, LockKeyhole, ShieldCheck, UserRound } from "lucide-react";
import { FormEvent, useEffect, useMemo, useState } from "react";

import { PhoenixHall } from "@/components/auth/auth-poster";
import styles from "@/components/auth/auth-poster.module.css";
import { Refusal } from "@/components/auth/refusal";
import { SecondStepQrCode } from "@/components/auth/second-step-qr-code";
import {
  clearSessionActivity,
  markSessionActivity,
  phoenixSessionTimeoutReason,
} from "@/lib/auth/client-session";
import { resolveLandingPathForRole } from "@/lib/auth/landing";
import { safeReturnUrl } from "@/lib/auth/safe-return-url";
import { currentCairoTimeHM } from "@/lib/i18n/format";
import { BreakableCode } from "@/components/ui/breakable-code";

const rememberedLoginIdKey = "phoenix_remembered_login_id";
const loginIdRequiredMessage = "Enter your HR ID, login ID or Sato email.";
const maxLoginIdLength = 120;
const maxPasswordLength = 1024;
const passwordRequiredMessage = "Enter your password.";

const loginErrorMessages: Record<string, string> = {
  invalid_credentials: "Invalid login or password.",
  // "above", never "below" (owner, 6 Dec 2026): the message box is drawn UNDER the link it names.
  password_setup_required: "Set your password first using “Set or reset my password” above, then sign in.",
  rate_limited: "Too many failed login attempts. Please try again later.",
  // A no-script sign-in from a blocked address — the same sentence as BLOCKED_SIGN_IN_MESSAGE in
  // src/lib/auth/ip-blocklist.ts (pinned by tests/system-audit-routes-access.test.ts).
  network_blocked: "Sign-in from this network has been blocked. Ask HR to lift it.",
  // The same sentence as TEMPORARY_PASSWORD_EXPIRED_MESSAGE in src/lib/auth/temporary-password.ts (owner,
  // 6 Dec 2026; pinned equal by tests/temporary-password-sign-in.test.ts). It names the link above it.
  temporary_password_expired: "Your temporary password has expired. Choose a new one with “Set or reset my password” above.",
  sign_in_unavailable: "Sign-in is temporarily unavailable. Please try again in a few minutes.",
  second_step_invalid: "That code is not right. Sign in again and enter the next code.",
  second_step_required: "This account also needs a code from your authenticator app. Sign in again to enter it.",
  second_step_setup_required: "This account needs a second sign-in step. Sign in again to set it up.",
};

type LoginErrorField = "form" | "loginId" | "password" | "secondStepCode";

const secondStepCodeRequiredMessage = "Enter the 6-digit code from your authenticator app.";
// A 6-digit code, or a recovery code typed with its dash and stray spaces.
const maxSecondStepCodeLength = 40;

/** What the server hands over to set an authenticator app up (src/lib/auth/second-step-store.ts). */
type SecondStepSetup = {
  account: string;
  otpauthUri: string;
  secret: string;
  secretForTyping: string;
};

/**
 * Which part of the sign-in the card is showing. The second sign-in step (src/lib/auth/second-step.ts)
 * is asked of a Super Admin after the password: "code" for an account that is set up, "setup" for one
 * that is not, and "codes" once, right after a set-up, to show the ten recovery codes.
 */
type LoginView =
  | { kind: "password" }
  | { kind: "code" }
  | { kind: "setup"; setup: SecondStepSetup }
  | { kind: "codes"; codes: string[]; destination: string };

function isSecondStepSetup(value: unknown): value is SecondStepSetup {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.account === "string" &&
    typeof record.secret === "string" &&
    typeof record.secretForTyping === "string" &&
    typeof record.otpauthUri === "string" &&
    record.otpauthUri.startsWith("otpauth://totp/")
  );
}

export function PremiumLoginPage({ returnUrl }: { returnUrl?: string }) {
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<LoginErrorField | null>(null);
  const [isBiometricSubmitting, setIsBiometricSubmitting] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [secondStepCode, setSecondStepCode] = useState("");
  const [shakeError, setShakeError] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [trustDevice, setTrustDevice] = useState(true);
  const [view, setView] = useState<LoginView>({ kind: "password" });

  const greeting = useMemo(() => {
    // The Cairo hour, never the runtime's own local hour: /login is server-rendered, the server runs in
    // UTC and the browser in Cairo, so the raw clock names a different greeting on each side for three
    // hours at every boundary and React throws the whole tree away with a hydration mismatch.
    const hour = currentCairoTimeHM().hours;

    if (hour >= 5 && hour < 12) {
      return "Good morning";
    }

    if (hour >= 12 && hour < 18) {
      return "Good afternoon";
    }

    return "Good evening";
  }, []);

  function showLoginError(message: string, field: LoginErrorField = "form") {
    setError(message);
    setErrorField(field);
    setShakeError(true);
    window.setTimeout(() => setShakeError(false), 460);
  }

  function updateLoginId(value: string) {
    setLoginId(value);
    if (errorField === "loginId") {
      setError(null);
      setErrorField(null);
    }
  }

  function updatePassword(value: string) {
    setPassword(value);
    if (errorField === "password") {
      setError(null);
      setErrorField(null);
    }
  }

  function updateSecondStepCode(value: string) {
    setSecondStepCode(value);
    if (errorField === "secondStepCode") {
      setError(null);
      setErrorField(null);
    }
  }

  function backToPassword() {
    setSecondStepCode("");
    setError(null);
    setErrorField(null);
    setView({ kind: "password" });
  }

  useEffect(() => {
    const frames: number[] = [];
    const searchParams = new URLSearchParams(window.location.search);
    const loginError = searchParams.get("error");
    const loginReason = searchParams.get("reason");

    if (loginReason === phoenixSessionTimeoutReason) {
      clearSessionActivity();
      frames.push(window.requestAnimationFrame(() => {
        setError("Your session expired. Please sign in again.");
        setErrorField("form");
      }));
    }

    if (loginError && loginErrorMessages[loginError]) {
      frames.push(window.requestAnimationFrame(() => {
        setError(loginErrorMessages[loginError]);
        setErrorField("form");
      }));
    }

    const rememberedLoginId = safeLocalStorageGet(rememberedLoginIdKey);

    if (rememberedLoginId) {
      frames.push(window.requestAnimationFrame(() => {
        setLoginId(rememberedLoginId);
        setRemember(true);
      }));
    }

    return () => {
      frames.forEach((frame) => window.cancelAnimationFrame(frame));
    };
  }, []);

  // Only offer biometrics where the device actually has a built-in sensor it can verify the person
  // with — Face ID, Touch ID, a fingerprint reader, Windows Hello. On anything else the button
  // never renders, so nobody is shown a control that can only fail. Older browsers lack
  // PublicKeyCredential entirely, which the optional chain treats as "not available".
  useEffect(() => {
    let cancelled = false;

    window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.()
      .then((available) => {
        if (!cancelled) setBiometricAvailable(Boolean(available));
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleBiometricSignIn() {
    setError(null);
    setErrorField(null);
    setShakeError(false);
    setIsBiometricSubmitting(true);

    try {
      const optionsResponse = await fetch("/api/auth/biometric/login/options", {
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });

      if (!optionsResponse.ok) {
        const payload = (await optionsResponse.json().catch(() => null)) as
          | { message?: string }
          | null;
        showLoginError(payload?.message ?? "Biometric sign-in is unavailable. Use your password.");
        return;
      }

      const { options } = (await optionsResponse.json()) as { options: Parameters<typeof StartAuthentication>[0]["optionsJSON"] };
      // Loaded on demand: pulling @simplewebauthn/browser in at module scope put the
      // whole WebAuthn client in the login page's first JS payload, which only the
      // fingerprint button ever needs.
      const { startAuthentication } = await import("@simplewebauthn/browser");
      const assertion = await startAuthentication({ optionsJSON: options });

      const verifyResponse = await fetch("/api/auth/biometric/login/verify", {
        body: JSON.stringify({ response: assertion }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });

      if (!verifyResponse.ok) {
        const payload = (await verifyResponse.json().catch(() => null)) as
          | { message?: string }
          | null;
        showLoginError(
          payload?.message ?? "Biometric sign-in failed. Please sign in with your password.",
        );
        return;
      }

      const payload = (await verifyResponse.json()) as {
        redirectTo?: string;
        user?: { role?: string | null };
      };

      markSessionActivity();
      const urlReturnUrl = new URLSearchParams(window.location.search).get("returnUrl");
      const destination =
        safeReturnUrl(returnUrl) ??
        safeReturnUrl(urlReturnUrl) ??
        safeReturnUrl(payload.redirectTo) ??
        resolveLandingPathForRole(payload.user?.role);
      window.location.assign(destination);
    } catch (cancellation) {
      // Dismissing the Face ID / fingerprint sheet throws here. That is a normal thing to do, not
      // an error worth a red banner — leave the form exactly as it was so they can type instead.
      const name = (cancellation as { name?: string } | null)?.name ?? "";
      if (name !== "NotAllowedError" && name !== "AbortError") {
        showLoginError("Biometric sign-in failed. Please sign in with your password.");
      }
    } finally {
      setIsBiometricSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // The recovery codes are on screen: the session is already open, and the only way on is the
    // "I saved them" button. Enter must not sign in a second time.
    if (view.kind === "codes") return;

    const trimmedLoginId = loginId.trim();
    setError(null);
    setErrorField(null);
    setShakeError(false);

    if (!trimmedLoginId) {
      showLoginError(loginIdRequiredMessage, "loginId");
      return;
    }

    if (!password) {
      showLoginError(passwordRequiredMessage, "password");
      return;
    }

    const askingForCode = view.kind === "code" || view.kind === "setup";
    const typedCode = secondStepCode.trim();
    if (askingForCode && !typedCode) {
      showLoginError(secondStepCodeRequiredMessage, "secondStepCode");
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch("/api/auth/login", {
        body: JSON.stringify({
          loginId: trimmedLoginId,
          password,
          remember,
          ...(askingForCode ? { secondStepCode: typedCode, trustDevice } : {}),
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as
          | { error?: string; message?: string; redirectTo?: string; setup?: unknown }
          | null;

        // THE SECOND SIGN-IN STEP. The password was right and no session is open yet: the same form
        // is sent again with a code. The password stays in this page's memory only until then.
        if (payload?.error === "second_step_required") {
          setSecondStepCode("");
          setView({ kind: "code" });
          return;
        }
        if (payload?.error === "second_step_setup_required" && isSecondStepSetup(payload.setup)) {
          // A key waits 15 minutes for its code. A code typed after that is answered with a NEW key.
          const keyReplaced = view.kind === "setup";
          setSecondStepCode("");
          setView({ kind: "setup", setup: payload.setup });
          if (keyReplaced) {
            showLoginError(
              "That key was more than 15 minutes old, so this is a new one. Remove the old entry from your app and add this key.",
              "secondStepCode",
            );
          }
          return;
        }
        if (payload?.error === "second_step_invalid") {
          // During a set-up the key on this screen stays as it is: a refusal never carries a key.
          setSecondStepCode("");
          showLoginError(payload.message ?? "That code is not right. Try the next one.", "secondStepCode");
          return;
        }
        // Anything else (the password changed meanwhile, too many attempts) starts again from the top.
        if (askingForCode) {
          setSecondStepCode("");
          setView({ kind: "password" });
        }

        // The emailed TEMPORARY password was right (owner, 12 Nov 2026): no session yet — the person
        // chooses their own password first. Only ever the server's own /password-setup path.
        if (payload?.error === "choose_new_password" && payload.redirectTo?.startsWith("/password-setup/")) {
          window.location.assign(payload.redirectTo);
          return;
        }

        showLoginError(
          payload?.message ??
            "Credentials not recognized. Please check your HR ID or login ID and password.",
        );
        return;
      }

      const payload = (await response.json()) as {
        secondStep?: { recoveryCodes?: unknown };
        user?: { role?: string | null };
      };

      if (remember) {
        safeLocalStorageSet(rememberedLoginIdKey, trimmedLoginId);
      } else {
        safeLocalStorageRemove(rememberedLoginIdKey);
      }

      markSessionActivity();
      const urlReturnUrl = new URLSearchParams(window.location.search).get("returnUrl");
      const destination =
        safeReturnUrl(returnUrl) ?? safeReturnUrl(urlReturnUrl) ?? resolveLandingPathForRole(payload.user?.role);

      // A set-up was just finished: the ten recovery codes are shown now and can never be read again,
      // so the page stays here until the person says they saved them.
      const sentCodes = payload.secondStep?.recoveryCodes;
      const recoveryCodes = Array.isArray(sentCodes)
        ? sentCodes.filter((code): code is string => typeof code === "string")
        : [];
      if (recoveryCodes.length > 0) {
        setPassword("");
        setSecondStepCode("");
        setView({ kind: "codes", codes: recoveryCodes, destination });
        return;
      }
      window.location.assign(destination);
    } catch {
      showLoginError("Unable to sign in. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <PhoenixHall heading leaving={isSubmitting} peeking={showPassword} refused={shakeError}>
      <AccessPanel
        // The passkey button belongs to the first screen only: once a code is being asked, it is gone.
        biometricAvailable={biometricAvailable && view.kind === "password"}
        error={error}
        errorField={errorField}
        greeting={greeting}
        isBiometricSubmitting={isBiometricSubmitting}
        isSubmitting={isSubmitting}
        loginId={loginId}
        onBiometricSignIn={handleBiometricSignIn}
        onBackToPassword={backToPassword}
        onLoginIdChange={updateLoginId}
        onPasswordChange={updatePassword}
        onRecoveryCodesSaved={(destination) => window.location.assign(destination)}
        onRememberChange={setRemember}
        onSecondStepCodeChange={updateSecondStepCode}
        onSubmit={handleSubmit}
        onTogglePassword={() => setShowPassword((current) => !current)}
        onTrustDeviceChange={setTrustDevice}
        password={password}
        remember={remember}
        secondStepCode={secondStepCode}
        shakeError={shakeError}
        showPassword={showPassword}
        trustDevice={trustDevice}
        view={view}
      />
    </PhoenixHall>
  );
}

function safeLocalStorageGet(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeLocalStorageRemove(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore blocked storage; remembering the login ID is optional.
  }
}

function safeLocalStorageSet(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore blocked storage; successful login must not depend on local storage.
  }
}

function AccessPanel({
  biometricAvailable,
  error,
  errorField,
  greeting,
  isBiometricSubmitting,
  isSubmitting,
  loginId,
  onBackToPassword,
  onBiometricSignIn,
  onLoginIdChange,
  onPasswordChange,
  onRecoveryCodesSaved,
  onRememberChange,
  onSecondStepCodeChange,
  onSubmit,
  onTogglePassword,
  onTrustDeviceChange,
  password,
  remember,
  secondStepCode,
  shakeError,
  showPassword,
  trustDevice,
  view,
}: {
  biometricAvailable: boolean;
  error: string | null;
  errorField: LoginErrorField | null;
  greeting: string;
  isBiometricSubmitting: boolean;
  isSubmitting: boolean;
  loginId: string;
  onBackToPassword: () => void;
  onBiometricSignIn: () => void;
  onLoginIdChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onRecoveryCodesSaved: (destination: string) => void;
  onRememberChange: (value: boolean) => void;
  onSecondStepCodeChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onTogglePassword: () => void;
  onTrustDeviceChange: (value: boolean) => void;
  password: string;
  remember: boolean;
  secondStepCode: string;
  shakeError: boolean;
  showPassword: boolean;
  trustDevice: boolean;
  view: LoginView;
}) {
  const loginInvalid = errorField === "form" || errorField === "loginId";
  const passwordInvalid = errorField === "form" || errorField === "password";
  const onPasswordStep = view.kind === "password";
  const heading =
    view.kind === "codes"
      ? "Save your recovery codes"
      : view.kind === "setup"
        ? "Set up your second sign-in step"
        : view.kind === "code"
          ? "One more step"
          : greeting;
  const subheading =
    view.kind === "codes"
      ? "Each code signs you in once when you do not have your phone"
      : view.kind === "setup"
        ? "Your account needs an authenticator app as well as your password"
        : view.kind === "code"
          ? "Enter the code from your authenticator app"
          : "Sign in to your account";

  return (
    <form
      action="/api/auth/login"
      className={shakeError ? `${styles.form} login-card-shake` : styles.form}
      method="post"
      noValidate
      onSubmit={onSubmit}
    >
      <h2 className={view.kind === "setup" || view.kind === "codes" ? `${styles.heading} ${styles.longHeading}` : styles.heading}>{heading}</h2>
      <p className={styles.subheading}>{subheading}</p>

      {view.kind === "codes" ? (
        <RecoveryCodesStep codes={view.codes} onSaved={() => onRecoveryCodesSaved(view.destination)} />
      ) : null}

      {view.kind === "code" || view.kind === "setup" ? (
        <SecondStepFields
          code={secondStepCode}
          error={error}
          invalid={errorField === "form" || errorField === "secondStepCode"}
          isSubmitting={isSubmitting}
          onBackToPassword={onBackToPassword}
          onCodeChange={onSecondStepCodeChange}
          onTrustDeviceChange={onTrustDeviceChange}
          setup={view.kind === "setup" ? view.setup : null}
          trustDevice={trustDevice}
        />
      ) : null}

      {onPasswordStep ? (
        <>
          <div className={styles.slip}>
            <div className={styles.cell}>
              <label className={styles.label} htmlFor="login-id">HR ID, Login ID or Sato email</label>
              <div className={styles.field}>
                <UserRound aria-hidden="true" className={styles.icon} strokeWidth={1.45} />
                <input
                  aria-describedby={error ? "login-error" : undefined}
                  aria-invalid={loginInvalid}
                  autoComplete="username"
                  className={styles.input}
                  id="login-id"
                  maxLength={maxLoginIdLength}
                  name="loginId"
                  onChange={(event) => onLoginIdChange(event.target.value)}
                  placeholder="HR ID or name@satopharma.com"
                  required
                  type="text"
                  value={loginId}
                />
              </div>
            </div>
            <div className={styles.cell}>
              <label className={styles.label} htmlFor="login-password">Password</label>
              <div className={styles.field}>
                <LockKeyhole aria-hidden="true" className={styles.icon} strokeWidth={1.45} />
                <input
                  aria-describedby={error ? "login-error" : undefined}
                  aria-invalid={passwordInvalid}
                  autoComplete="current-password"
                  className={`${styles.input} ${styles.withShow}`}
                  id="login-password"
                  maxLength={maxPasswordLength}
                  name="password"
                  onChange={(event) => onPasswordChange(event.target.value)}
                  required
                  type={showPassword ? "text" : "password"}
                  value={password}
                />
                <button
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className={styles.show}
                  id="login-show-password"
                  type="button"
                  onClick={onTogglePassword}
                >
                  {showPassword ? <EyeOff aria-hidden="true" strokeWidth={1.6} /> : <Eye aria-hidden="true" strokeWidth={1.6} />}
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>
          </div>

          <div className={styles.row}>
            <TickBox checked={remember} id="remember-login" name="remember" onChange={onRememberChange}>
              Remember login ID
            </TickBox>
            <a className={styles.link} href="/password-reset">
              Set or reset my password
            </a>
          </div>

          <button className={styles.go} disabled={isSubmitting} type="submit">
            {isSubmitting ? "Signing in…" : "Sign in"}
          </button>
        </>
      ) : null}

      {error && (
        <Refusal id="login-error">{error}</Refusal>
      )}

      {biometricAvailable && (
        <button
          className={`${styles.quiet} ${styles.wide}`}
          disabled={isBiometricSubmitting || isSubmitting}
          onClick={onBiometricSignIn}
          type="button"
        >
          <Fingerprint aria-hidden="true" strokeWidth={1.6} />
          <span>{isBiometricSubmitting ? "Waiting for you…" : "Sign in with biometrics"}</span>
        </button>
      )}
    </form>
  );
}

/** The page's own check box: the real one stays under it for the keyboard, the form and a screen reader. */
function TickBox({ checked, children, id, name, onChange }: { checked: boolean; children: string; id: string; name: string; onChange: (value: boolean) => void }) {
  return (
    <label className={styles.tick} htmlFor={id}>
      <input checked={checked} className="sr-only" id={id} name={name} onChange={(event) => onChange(event.target.checked)} type="checkbox" value="true" />
      <span className={checked ? `${styles.box} ${styles.boxOn}` : styles.box}>
        {checked ? <Check aria-hidden="true" className="h-[84%] w-[84%]" strokeWidth={2.4} /> : null}
      </span>
      {children}
    </label>
  );
}

/** Copies text, and says so on the button for two seconds. A browser that refuses is left as it was. */
function useCopied(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);

  function copy(text: string) {
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => undefined);
  }

  return [copied, copy];
}

/**
 * The second sign-in step: the code field and, above it, for an account that is not set up yet, the key
 * to put into an authenticator app. The person scans the QR code with the phone (owner, 14 Nov 2026), or
 * types the key, copies it, or opens it straight in the app by its own link, which is what a phone
 * reading this page itself does best. The code and the link carry the same address.
 */
function SecondStepFields({
  code,
  error,
  invalid,
  isSubmitting,
  onBackToPassword,
  onCodeChange,
  onTrustDeviceChange,
  setup,
  trustDevice,
}: {
  code: string;
  error: string | null;
  invalid: boolean;
  isSubmitting: boolean;
  onBackToPassword: () => void;
  onCodeChange: (value: string) => void;
  onTrustDeviceChange: (value: boolean) => void;
  setup: SecondStepSetup | null;
  trustDevice: boolean;
}) {
  const [copied, copy] = useCopied();

  return (
    <>
      {setup ? (
        <ol className={styles.steps}>
          <li>
            <b>1. Open an authenticator app on your phone.</b>{" "}
            Google Authenticator and Microsoft Authenticator both work. Choose to add an account.
          </li>
          <li>
            <b>2. Scan this code with the app, or give it the key.</b>{" "}
            Type the key in, or open it in the app if you are reading this on the phone itself.
            <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-start">
              <SecondStepQrCode otpauthUri={setup.otpauthUri} />
              <div className="flex-1 [overflow-wrap:anywhere]">
                <span className={styles.key} data-second-step-key>
                  {setup.secretForTyping}
                </span>
                <span className="mt-2 block">Account name, if the app asks: {setup.account}</span>
                <span className="mt-3 flex flex-wrap gap-2">
                  <button className={styles.quiet} onClick={() => copy(setup.secret)} type="button">
                    {copied ? "Key copied" : "Copy the key"}
                  </button>
                  <a className={styles.quiet} href={setup.otpauthUri}>
                    Open in the app
                  </a>
                </span>
              </div>
            </div>
          </li>
          <li>
            <b>3. Type the 6-digit code the app now shows.</b>
          </li>
        </ol>
      ) : null}

      <div className={styles.slip}>
        <div className={styles.cell}>
          <label className={styles.label} htmlFor="login-second-step-code">
            {setup ? "Code from the app" : "Authenticator code"}
          </label>
          <div className={styles.field}>
            <ShieldCheck aria-hidden="true" className={styles.icon} strokeWidth={1.45} />
            <input
              aria-describedby={error ? "login-error" : undefined}
              aria-invalid={invalid}
              autoCapitalize="characters"
              autoComplete="one-time-code"
              autoCorrect="off"
              autoFocus
              className={`${styles.input} tracking-[0.14em]`}
              id="login-second-step-code"
              maxLength={maxSecondStepCodeLength}
              name="secondStepCode"
              onChange={(event) => onCodeChange(event.target.value)}
              placeholder="123456"
              spellCheck={false}
              type="text"
              value={code}
            />
          </div>
        </div>
      </div>

      {setup ? null : (
        <p className={styles.hint}>
          No phone with you? Type one of your recovery codes here instead. Each one works once.
        </p>
      )}

      <div className={styles.row}>
        <TickBox checked={trustDevice} id="login-trust-device" name="trustDevice" onChange={onTrustDeviceChange}>
          Do not ask on this browser for 30 days
        </TickBox>
        <button className={styles.link} onClick={onBackToPassword} type="button">
          Use a different account
        </button>
      </div>

      <button className={styles.go} disabled={isSubmitting} type="submit">
        {isSubmitting ? "Signing in…" : "Check the code and sign in"}
      </button>
    </>
  );
}

/** The ten recovery codes, shown once. The way on is the button; nothing here signs in again. */
function RecoveryCodesStep({ codes, onSaved }: { codes: string[]; onSaved: () => void }) {
  const [copied, copy] = useCopied();

  return (
    <>
      <p className={styles.steps}>
        You are signed in. Keep these ten codes somewhere safe that is not this phone or laptop: on paper, or in
        a password manager. They are shown only now.
      </p>
      <ul className={styles.codes} data-recovery-codes>
        {codes.map((code) => (
          <li className="[overflow-wrap:anywhere] font-mono text-base font-bold tracking-[0.06em]" key={code}>
            <BreakableCode value={code} />
          </li>
        ))}
      </ul>
      <button className={`${styles.quiet} ${styles.wide}`} onClick={() => copy(codes.join("\n"))} type="button">
        {copied ? "Codes copied" : "Copy the codes"}
      </button>
      <button className={`${styles.go} ${styles.goAlone}`} onClick={onSaved} type="button">
        I saved them. Continue
      </button>
    </>
  );
}
