"use client";

import { useState, type FormEvent } from "react";

import { phxButtonPrimaryClassName, phxFormErrorClassName, phxLabelClassName } from "@/components/ui/form-tokens";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * Asks for the Phoenix password and goes on to AEGIS with the address /api/aegis/entry answers. A script
 * navigation, because the site's CSP (`form-action 'self'`) blocks a form that leaves for another site.
 */
export function AegisPassword() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/aegis/entry", {
        body: JSON.stringify({ password: String(new FormData(form).get("password") ?? "") }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const body = (await response.json().catch(() => null)) as { message?: string; url?: string } | null;
      if (response.ok && body?.url) {
        // The ticket is good for two minutes and one use, so it does not stay in this tab's history.
        window.location.replace(body.url);
        return;
      }
      setError(body?.message ?? "Phoenix could not do this now. Try again in a minute.");
    } catch {
      setError("Phoenix could not be reached. Check the connection and try again.");
    }
    form.reset();
    setBusy(false);
  }

  return (
    <form className="mt-5" onSubmit={go}>
      <label className={phxLabelClassName} htmlFor="phoenix-password">
        Your Phoenix password
      </label>
      <Input autoComplete="current-password" id="phoenix-password" maxLength={200} name="password" required type="password" />
      {error ? (
        <p className={cn(phxFormErrorClassName, "mt-3")} role="alert">
          {error}
        </p>
      ) : null}
      <button className={cn(phxButtonPrimaryClassName, "mt-4")} disabled={busy} type="submit">
        {busy ? "Checking" : "Go on to AEGIS"}
      </button>
    </form>
  );
}
