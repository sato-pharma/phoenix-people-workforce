"use client";

import { ShieldCheck, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { AuthPoster } from "@/components/auth/auth-poster";
import styles from "@/components/auth/auth-poster.module.css";
import { Refusal } from "@/components/auth/refusal";

type Step = "identifier" | "code";

const genericRequestMessage =
  "If that account exists, a 6-digit code has been sent to its Sato email. It expires in 15 minutes.";

export function PasswordResetRequestPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("identifier");
  const [identifier, setIdentifier] = useState("");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function requestCode(forIdentifier: string): Promise<boolean> {
    const response = await fetch("/api/auth/password-reset/request-code", {
      body: JSON.stringify({ identifier: forIdentifier }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const payload = (await response.json().catch(() => null)) as { message?: string } | null;
    if (response.status === 429) {
      setError(payload?.message ?? "Too many requests. Please wait a little and try again.");
      return false;
    }
    if (!response.ok) {
      setError(payload?.message ?? "Enter your HR ID or Sato email.");
      return false;
    }
    return true;
  }

  async function submitIdentifier(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = identifier.trim();
    if (!value) {
      setError("Enter your HR ID or Sato email.");
      return;
    }
    setError(null);
    setNotice(null);
    setIsSubmitting(true);
    try {
      if (await requestCode(value)) {
        setStep("code");
        setNotice(genericRequestMessage);
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function resendCode() {
    setError(null);
    setNotice(null);
    setIsSubmitting(true);
    try {
      if (await requestCode(identifier.trim())) {
        setNotice("A new code has been sent. The previous one no longer works.");
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function submitCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const digits = code.replace(/\D+/g, "");
    if (digits.length !== 6) {
      setError("Enter the 6-digit code from your email.");
      return;
    }
    setError(null);
    setNotice(null);
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/auth/password-reset/verify-code", {
        body: JSON.stringify({ code: digits, identifier: identifier.trim() }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as { message?: string; token?: string } | null;
      if (response.status === 429) {
        setError(payload?.message ?? "Too many attempts. Please wait a little and try again.");
        return;
      }
      if (!response.ok || !payload?.token) {
        setError(payload?.message ?? "That code is invalid or has expired. Request a new one.");
        return;
      }
      // The code proved the inbox — hand off to the existing set-password screen.
      router.push(`/password-setup/${encodeURIComponent(payload.token)}`);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthPoster
      refused={error !== null}
      title={step === "identifier" ? "Set or reset your password" : "Enter your code"}
      words={
        <p>
          {step === "identifier" ? "Enter your Sato email or HR ID. We’ll email a " : "We sent a "}
          <span className="whitespace-nowrap">6-digit</span>
          {step === "identifier"
            ? " code to your Sato mailbox so you can set a new password. "
            : " code to your Sato email. Enter it to set your new password. "}
          The code is valid for 15 minutes and can be used once.
        </p>
      }
    >
      {step === "identifier" ? (
        <form onSubmit={submitIdentifier}>
          <div className={styles.slip}>
            <div className={styles.cell}>
              <label className={styles.label} htmlFor="reset-identifier">Sato email or HR ID</label>
              <div className={styles.field}>
                <UserRound aria-hidden="true" className={styles.icon} strokeWidth={1.6} />
                <input
                  autoComplete="username"
                  autoFocus
                  className={styles.input}
                  id="reset-identifier"
                  inputMode="email"
                  maxLength={120}
                  onChange={(event) => setIdentifier(event.target.value)}
                  placeholder="name@satopharma.com"
                  value={identifier}
                />
              </div>
            </div>
          </div>
          <button className={styles.go} disabled={isSubmitting} type="submit">
            {isSubmitting ? "Sending…" : "Email me a code"}
          </button>
        </form>
      ) : (
        <form onSubmit={submitCode}>
          {notice ? <p className={styles.notice}>{notice}</p> : null}
          <div className={styles.slip}>
            <div className={styles.cell}>
              <label className={styles.label} htmlFor="reset-code">6-digit code</label>
              <div className={styles.field}>
                <ShieldCheck aria-hidden="true" className={styles.icon} strokeWidth={1.6} />
                <input
                  autoComplete="one-time-code"
                  autoFocus
                  className={`${styles.input} tracking-[0.3em]`}
                  id="reset-code"
                  inputMode="numeric"
                  maxLength={6}
                  onChange={(event) => setCode(event.target.value.replace(/\D+/g, ""))}
                  placeholder="123456"
                  value={code}
                />
              </div>
            </div>
          </div>
          <button className={styles.go} disabled={isSubmitting} type="submit">
            {isSubmitting ? "Checking…" : "Verify and continue"}
          </button>
          <div className={styles.row}>
            <button className={styles.link} disabled={isSubmitting} onClick={resendCode} type="button">
              Resend code
            </button>
            <button
              className={styles.link}
              onClick={() => {
                setStep("identifier");
                setCode("");
                setError(null);
                setNotice(null);
              }}
              type="button"
            >
              Use a different email
            </button>
          </div>
        </form>
      )}

      {error ? <Refusal>{error}</Refusal> : null}

      <p className={styles.row}>
        <a className={styles.link} href="/login">
          Back to sign in
        </a>
      </p>
    </AuthPoster>
  );
}
