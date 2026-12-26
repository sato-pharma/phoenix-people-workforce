import Link from "next/link";
import { redirect } from "next/navigation";

import {
  pageHeaderDescriptionClassName,
  pageHeaderKickerClassName,
  pageHeaderRailClassName,
  pageHeaderRuleClassName,
  pageHeaderTitleClassName,
} from "@/components/admin/admin-design-tokens";
import { PharmacyMasterWorkspace } from "@/components/pharmacy-master/pharmacy-master-workspace";
import { PharmacyRegisterFilters } from "@/components/pharmacy-master/pharmacy-register-filters";
import { PharmacyRegisterChecks, PharmacyRegisterSources } from "@/components/pharmacy-master/pharmacy-register-evidence";
import { PharmacyRegisterList } from "@/components/pharmacy-master/pharmacy-register-list";
import { PharmacyRegisterPages } from "@/components/pharmacy-master/pharmacy-register-pages";
import { PharmacyRegisterQuestions } from "@/components/pharmacy-master/pharmacy-register-questions";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { canAccessPharmacyMaster } from "@/lib/pharmacy-master/pharmacy-matching";
import { readRegisterQuery, registerHref, type RegisterQuery, type RegisterTab } from "@/lib/pharmacy-register/register-view";
import { countRegister, countRegisterQuestions, loadRegisterPharmacies, loadRegisterQuestions, loadRegisterTerritories, loadWitnessSources, PHARMACIES_A_PAGE, QUESTIONS_A_PAGE } from "@/lib/pharmacy-register/server/register-reads";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const ABOUT: Readonly<Record<RegisterTab, string>> = {
  pharmacies: "Every pharmacy found in two or more distributor lists, once, with its Sato code and what each list calls it. New codes join by themselves every night.",
  confirm: "Two names that may be one pharmacy, with too little to be certain, the likeliest first. They stay apart until you answer. A new pair Phoenix is at least 97% sure of is linked by itself at night.",
  marketing: "Marketing pharmacies that may be recorded twice. This is a report only; nothing changes here.",
};

// One pharmacy to a row, with every distributor's code of it and its Sato code (owner, 24 Dec 2026). The pairs Phoenix is
// not certain of wait on "To confirm" for the Super Admin. "Marketing duplicates" is the read-only report that was here before.
export default async function PharmacyMasterPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await resolveAccessContextFromPage();
  if (!canAccessPharmacyMaster(access)) redirect("/");
  const query = readRegisterQuery(await searchParams);
  const counts = await countRegister();

  return (
    <div className="space-y-5 p-4 sm:p-8">
      <div className="relative pb-4">
        <span aria-hidden="true" className={`absolute inset-x-0 bottom-0 ${pageHeaderRuleClassName}`} />
        <div className="relative min-w-0 space-y-1.5 pl-3.5">
          <span aria-hidden="true" className={pageHeaderRailClassName} />
          <p className={pageHeaderKickerClassName}>Master Data</p>
          <h1 className={pageHeaderTitleClassName}>Pharmacy Master</h1>
          <p className={pageHeaderDescriptionClassName}>
            {ABOUT[query.tab]}
          </p>
        </div>
      </div>
      <nav aria-label="Pharmacy Master" className="flex flex-wrap gap-2">
        <Tab query={query} tab="pharmacies" label="Pharmacies" count={counts.pharmacies} />
        <Tab query={query} tab="confirm" label="To confirm" count={counts.questions} />
        <Tab query={query} tab="marketing" label="Marketing duplicates" />
      </nav>
      {query.tab === "marketing" ? <PharmacyMasterWorkspace /> : <Register canAnswer={await canAccess(access, "customer_identity", "update")} query={query} />}
    </div>
  );
}

function Tab({ query, tab, label, count }: { query: RegisterQuery; tab: RegisterTab; label: string; count?: number }) {
  const open = query.tab === tab;
  return (
    <Link
      aria-current={open ? "page" : undefined}
      className={cn("border px-3 py-2 text-phx-xs font-black uppercase tracking-wide transition", open ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-600 hover:border-slate-400")}
      href={registerHref(query, { tab })}
    >
      {label} {count === undefined ? null : <span className="opacity-70">{count.toLocaleString("en-US")}</span>}
    </Link>
  );
}

async function Register({ query, canAnswer }: { query: RegisterQuery; canAnswer: boolean }) {
  const territories = await loadRegisterTerritories();
  if (query.tab === "confirm") {
    const [{ questions, total }, counts, sources] = await Promise.all([loadRegisterQuestions(query, territories), countRegisterQuestions(query, territories), loadWitnessSources()]);
    return (
      <div className="space-y-4">
        <PharmacyRegisterFilters key={registerHref(query)} query={query} territories={territories} withSearch={false} />
        <PharmacyRegisterChecks counts={counts} query={query} />
        <PharmacyRegisterQuestions canAnswer={canAnswer} questions={questions} />
        <PharmacyRegisterPages pageSize={QUESTIONS_A_PAGE} query={query} total={total} />
        <PharmacyRegisterSources sources={sources} />
      </div>
    );
  }
  const { pharmacies, total } = await loadRegisterPharmacies(query, territories);
  return (
    <div className="space-y-4">
      <PharmacyRegisterFilters key={registerHref(query)} query={query} territories={territories} withSearch />
      <p className="text-sm font-bold text-slate-600">
        {total.toLocaleString("en-US")} {total === 1 ? "pharmacy" : "pharmacies"}
      </p>
      <PharmacyRegisterList canAnswer={canAnswer} pharmacies={pharmacies} />
      <PharmacyRegisterPages pageSize={PHARMACIES_A_PAGE} query={query} total={total} />
    </div>
  );
}
