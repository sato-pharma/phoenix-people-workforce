/**
 * /aegis — the one page of AEGIS inside Phoenix (src/lib/aegis/, docs/aegis-in-phoenix.md).
 *
 * A message of AEGIS opened from the bell or the phone lands here with its number: whoever already has an
 * AEGIS password goes straight on to it, and everybody else first chooses one. Opened by itself it holds the
 * way to AEGIS and the way to choose a password. It shows nothing of AEGIS: that is read there, after signing in.
 */
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { phxButtonPrimaryClassName, phxFormBlockHeaderClassName, phxFormPanelClassName } from "@/components/ui/form-tokens";
import { systemIdentity } from "@/config/system-settings";
import { aegisDoorOf, aegisMessageNumber } from "@/lib/aegis/door";
import { loadAegisLink } from "@/lib/aegis/link";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { cn } from "@/lib/utils";

import { AegisPassword } from "./password";

export const metadata: Metadata = { title: `AEGIS · ${systemIdentity.appName}` };
export const dynamic = "force-dynamic";

type PageProps = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

const headingClassName = "text-lg font-bold text-slate-900";
const textClassName = "mt-2 text-sm leading-relaxed text-slate-600";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-start justify-center bg-slate-50 px-4 py-10 sm:items-center">
      <section className={cn(phxFormPanelClassName, "w-full max-w-lg")}>
        <header className={phxFormBlockHeaderClassName}>
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">AEGIS</span>
          <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Quality system</span>
        </header>
        <div className="px-5 py-6">{children}</div>
      </section>
    </main>
  );
}

export default async function AegisPage({ searchParams }: PageProps) {
  const message = aegisMessageNumber((await searchParams)?.m);
  const door = aegisDoorOf({ access: await resolveAccessContextFromPage(), link: await loadAegisLink(), message });

  if (door.kind === "signed_out") redirect(`/login?returnUrl=${encodeURIComponent(message ? `/aegis?m=${message}` : "/aegis")}`);
  if (door.kind === "go") redirect(door.open);
  if (door.kind === "not_connected") {
    return (
      <Shell>
        <h1 className={headingClassName}>AEGIS is not connected yet</h1>
        <p className={textClassName}>Ask Quality for the way in.</p>
      </Shell>
    );
  }
  if (door.kind === "not_the_person") {
    return (
      <Shell>
        <h1 className={headingClassName}>This opens from your own account only</h1>
        <p className={textClassName}>AEGIS is signed in to by the person themself. Leave this view, then open the page again.</p>
      </Shell>
    );
  }

  const first = door.mayChoose && door.signsIn === false;
  return (
    <Shell>
      {first ? (
        <>
          <h1 className={headingClassName}>Choose your AEGIS password</h1>
          <p className={textClassName}>
            AEGIS is where Sato Pharma keeps its procedures, your training and the quality reports. It has its own password. Type your{" "}
            {systemIdentity.appName} password to show it is you, and the next page lets you choose the AEGIS one.
          </p>
          <AegisPassword />
          <p className="mt-6 border-t border-slate-200 pt-4 text-sm text-slate-600">
            You already have one?{" "}
            <a className="font-bold text-slate-900 underline" href={door.open} rel="noreferrer">
              Open AEGIS
            </a>
          </p>
        </>
      ) : (
        <>
          <h1 className={headingClassName}>{message ? "Your message is in AEGIS" : "Open AEGIS"}</h1>
          <p className={textClassName}>
            Sign in there with your HR ID and your AEGIS password.
            {door.mayChoose ? null : " If you have no AEGIS password, ask Quality."}
          </p>
          {/* A plain link: AEGIS is another system, on its own address. */}
          <a className={cn(phxButtonPrimaryClassName, "mt-5")} href={door.open} rel="noreferrer">
            Open AEGIS
          </a>
          {door.mayChoose ? (
            <details className="mt-6 border-t border-slate-200 pt-4">
              <summary className="cursor-pointer text-sm font-bold text-slate-700">Forgot your AEGIS password?</summary>
              <p className={textClassName}>Type your {systemIdentity.appName} password to show it is you, and choose a new one for AEGIS.</p>
              <AegisPassword />
            </details>
          ) : null}
        </>
      )}
    </Shell>
  );
}
