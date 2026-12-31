import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { loadMovedBricks } from "@/lib/sales/master-data/moved-bricks";
import { loadSalesReferenceData } from "@/lib/sales/monthly-distributor-import";
import { aiSuggest, hasAiKey, type AiUnknown } from "@/lib/sales/normalizer/ai-suggest";
import { teachesFreeSteps } from "@/lib/sales/normalizer/customer-map-teaching";
import { loadActiveCustomerMap } from "@/lib/sales/normalizer/customer-suggest";
import { suggestProducts } from "@/lib/sales/normalizer/product-suggest";
import { bricksFromSamePharmacy, distributorsToRead, type SamePharmacyQuestion } from "@/lib/sales/normalizer/same-pharmacy-brick";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin, toQueryError } from "@/lib/supabase/server";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Suggest-only: match unknown item / territory NAMES to Phoenix products / bricks. No DB write; only
// names and item codes are sent to the AI (no customer data).
//
// Products run the shared pipeline in product-suggest.ts: a sister distributor's mapping of the same
// item code, then the same name mapped anywhere, then the one product of the same strength, and only
// then the AI — shown every product with the names distributors already use for it. Each answer comes
// back as {raw, code, confidence, source, reason}. The free steps need no AI key. Territories go
// straight to the AI, unchanged.
//
// "pharmacy" is Sales Upload's own question about a file it stopped: which of these pharmacies already
// have a brick at another distributor (same-pharmacy-brick.ts). It asks no AI and needs no key.
export async function POST(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "sales", "import");

    const body = (await request.json().catch(() => ({}))) as { distributorCode?: string; kind?: "pharmacy" | "product" | "territory"; unknowns?: AiUnknown[] };
    if (body.kind === "pharmacy") {
      const questions = (Array.isArray(body.unknowns) ? body.unknowns : [])
        .map((u) => u as Partial<SamePharmacyQuestion>)
        .filter((u): u is SamePharmacyQuestion => Boolean(u?.raw) && (u.type === "customer" || u.type === "territory"));
      if (questions.length === 0) return NextResponse.json({ success: true, data: { suggestions: [] } });
      const pharmacyDistributor = String(body.distributorCode ?? "");
      const [refs, movedBricks] = await Promise.all([loadSalesReferenceData({ includeCustomerBricks: false }), loadMovedBricks()]);
      const lists = distributorsToRead(questions, pharmacyDistributor, refs.distributors.map((d) => d.code));
      if (lists?.length === 0) return NextResponse.json({ success: true, data: { suggestions: [] } });
      const known = await loadActiveCustomerMap(lists ? { distributors: lists } : {});
      const suggestions = bricksFromSamePharmacy(questions, {
        bricks: new Map((refs.bricks ?? []).filter((b) => !movedBricks.has(b.brickId)).map((b) => [b.brickId, { areaName: b.areaName, brickName: b.brickName }])),
        distributorCode: pharmacyDistributor,
        distributorNames: new Map(refs.distributors.map((d) => [d.code.trim().toUpperCase(), d.name])),
        // A weak guess someone saved unreviewed must not come back as evidence.
        known: known.filter((row) => teachesFreeSteps(row)).map((row) => ({
          address: String(row.address ?? ""),
          brickId: String(row.brick_id ?? "").trim(),
          customerCode: String(row.customer_code ?? ""),
          customerName: String(row.customer_name ?? ""),
          distributorCode: String(row.distributor_code ?? ""),
        })),
      });
      return NextResponse.json({ success: true, data: { suggestions } });
    }
    const kind = body.kind === "territory" ? "territory" : "product";
    if (kind === "territory" && !hasAiKey()) {
      return NextResponse.json(
        { success: false, error: "AI is not configured. Add an OPENAI_API_KEY (or compatible) or an ANTHROPIC_API_KEY to enable suggestions." },
        { status: 400 },
      );
    }
    const unknowns = (Array.isArray(body.unknowns) ? body.unknowns : []).filter((u) => u && u.raw).slice(0, 300);
    if (unknowns.length === 0) return NextResponse.json({ success: true, data: { suggestions: [] } });

    if (kind === "product") {
      const distributorCode = String(body.distributorCode ?? "").trim();
      // Paged: one read stops at a fixed row count with no error, and the mapping table only grows.
      const [refs, aliasRows] = await Promise.all([
        loadSalesReferenceData({ includeCustomerBricks: false }),
        fetchAllRows<{ alias: string | null; distributor_code: string | null; product_code: string | null }>(
          () => getSupabaseAdmin().from("source_of_sales_product_aliases").select("alias,distributor_code,product_code").eq("active", true),
          "id",
        ).catch((error: unknown) => {
          throw new Error(`Could not read the product mappings: ${toQueryError(error).message}`);
        }),
      ]);
      const aliases = aliasRows.map((row) => ({
        alias: String(row.alias ?? ""),
        distributorCode: String(row.distributor_code ?? ""),
        productCode: String(row.product_code ?? ""),
      }));
      const suggestions = await suggestProducts(
        unknowns.map((u) => ({ raw: u.raw, rawName: u.rawName })),
        {
          aliases,
          catalog: refs.products.map((p) => ({ code: p.productCode, family: p.family, line: p.line, name: p.productName })),
          distributorCode,
          distributorNames: new Map(refs.distributors.map((d) => [d.code.trim().toUpperCase(), d.name])),
        },
        hasAiKey() ? (items, candidates) => aiSuggest("product", items, candidates) : null,
      );
      return NextResponse.json({ success: true, data: { suggestions } });
    }

    const [refs, movedBricks] = await Promise.all([
      loadSalesReferenceData({ includeCustomerBricks: false }),
      kind === "territory" ? loadMovedBricks() : Promise.resolve(new Map<string, string>()),
    ]);
    // A brick kept only as history after a move is never an answer: it credits the area it left.
    const candidates = (refs.bricks ?? []).filter((b) => !movedBricks.has(b.brickId)).map((b) => ({ code: b.brickId, label: b.brickName }));

    const suggestions = await aiSuggest(kind, unknowns, candidates);
    return NextResponse.json({ success: true, data: { suggestions } });
  } catch (error) {
    if (isForbiddenError(error)) {
      return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "Forbidden.") }, { status: 403 });
    }
    return NextResponse.json(
      { success: false, error: clientSafeErrorMessage(error, "AI suggestion failed.") },
      { status: 500 },
    );
  }
}
