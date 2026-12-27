/**
 * Production Planner — the server half of "When to order".
 *
 * The selling pace is read from the PUBLISHED monthly closing and from nowhere else: the closing engine's
 * own rows (`loadAchievementRange`, the ones Sales vs Target reads), kept only for a (line, month) that is
 * published (`isSalesPeriodReleased`). One product code at a time, so units of different products are never
 * added.
 *
 * Who sees the boxes sold: the people with full control of the planner. The read-only readers get the
 * dates and the batches, which are what the screen is for, and `monthlySales` comes back null.
 */
import { writeAuditLog } from "@/lib/admin/audit";
import type { AccessContext } from "@/lib/auth/permissions";
import { hrIdForStorage } from "@/lib/hr-id";
import { isSalesPeriodReleased, loadSalesReleaseKeys } from "@/lib/sales/unpublished-sales-access";
import { loadAchievementRange, SALES_VS_TARGET_FLOOR } from "@/lib/sales/vs-target";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { assertProductionPlanningWrite } from "./access";
import { resolveProductionPlanningLevel } from "./access-db";
import {
  batchesSoldPerMonthMicro,
  boxesSoldPerMonth,
  ORDER_TIMING_CEILING_DAYS,
  ORDER_TIMING_MONTHS,
  ORDER_TIMING_SAFETY_DAYS,
  orderTimingFor,
  shownBatches,
  sortOrderTiming,
  type MonthlySale,
} from "./order-timing";
import { ProductionPlanningInputError } from "./rules";
import { computeOneRunRequirements, loadProductionPlanningData, PRODPLAN_TABLES, type ProductionPlanningData } from "./service";
import { coerceProductionPlanningLanguage, productionPlanningStrings } from "./strings";
import type { WireOrderTiming } from "./wire";

const SALES_CODE = /^[A-Z]{2}[0-9]{3}$/;

function cairoToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
}

/** The closing's own rows, and which (line, month) is published. One read serves every product. */
async function loadClosingSales(today: string) {
  const [rows, releaseKeys] = await Promise.all([
    loadAchievementRange(SALES_VS_TARGET_FLOOR, today.slice(0, 7)),
    loadSalesReleaseKeys(),
  ]);
  return { releaseKeys, rows };
}

type ClosingSales = Awaited<ReturnType<typeof loadClosingSales>>;

/** The product's last published months, oldest first. A month its line has not published is left out. */
function publishedMonthlySales({ releaseKeys, rows }: ClosingSales, salesCode: string): MonthlySale[] {
  const byPeriod = new Map<string, number>();
  for (const row of rows) {
    if (row.productCode !== salesCode || !isSalesPeriodReleased(row.period, row.lineCode, releaseKeys)) continue;
    byPeriod.set(row.period, (byPeriod.get(row.period) ?? 0) + row.actualUnits);
  }
  return [...byPeriod]
    .map(([period, units]) => ({ period, units }))
    .sort((a, b) => a.period.localeCompare(b.period))
    .slice(-ORDER_TIMING_MONTHS);
}

export async function getProductionOrderTiming(
  access: AccessContext,
  input: { readonly productId: string | null },
): Promise<WireOrderTiming> {
  const data = await loadProductionPlanningData(access);
  const product = data.products.find((candidate) => candidate.id === input.productId) ?? data.products[0] ?? null;
  const today = cairoToday();
  return timingFor(data, product, product?.salesProductCode ? await loadClosingSales(today) : null, today);
}

/** Every product's answer, in the planner's own order: the tab's figures, with the planner and the closing read once. */
export async function getEveryProductionOrderTiming(
  access: AccessContext,
): Promise<Array<{ nameAr: string; nameEn: string; timing: WireOrderTiming }>> {
  const today = cairoToday();
  const data = await loadProductionPlanningData(access);
  const closing = data.products.some((product) => product.salesProductCode) ? await loadClosingSales(today) : null;
  return data.products.map((product) => ({
    nameAr: product.nameAr,
    nameEn: product.nameEn,
    timing: timingFor(data, product, closing, today),
  }));
}

function timingFor(
  data: ProductionPlanningData,
  product: ProductionPlanningData["products"][number] | null,
  closing: ClosingSales | null,
  today: string,
): WireOrderTiming {
  const safetyDays = data.settings.reorderSafetyDays ?? ORDER_TIMING_SAFETY_DAYS;
  const base: WireOrderTiming = {
    batchesPerMonth: null,
    boxesPerBatch: null,
    boxesPerMonth: null,
    canWrite: data.level === "full",
    monthlySales: null,
    monthsCounted: 0,
    productId: product?.id ?? null,
    rows: [],
    safetyDays,
    salesProductCode: product?.salesProductCode ?? null,
    sharedWith: [],
  };
  if (!product?.salesProductCode || !closing) return base;

  const { run, requirements } = computeOneRunRequirements(data, product.id);
  const months = publishedMonthlySales(closing, product.salesProductCode);
  const pace = batchesSoldPerMonthMicro(months, run.totalBoxes);
  const showsSales = data.level === "full";
  const answer: WireOrderTiming = {
    ...base,
    boxesPerBatch: String(run.totalBoxes),
    monthlySales: showsSales ? months.map((month) => ({ period: month.period, units: Math.round(month.units) })) : null,
    monthsCounted: months.length,
    sharedWith: data.products
      .filter((other) => other.id !== product.id && other.salesProductCode === product.salesProductCode)
      .map((other) => ({ nameAr: other.nameAr, nameEn: other.nameEn })),
  };
  if (pace === null) return answer;

  const rows = requirements
    // Only what Sato buys, and only what the formula (or a recorded run) gives an amount for.
    .filter((row) => row.contributesToBuyList && row.coverRunsMicro !== null && row.neededPerRunQty > BigInt(0))
    .map((row) => {
      const timing = orderTimingFor({
        batchesPerMonthMicro: pace,
        coverRunsMicro: row.coverRunsMicro ?? BigInt(0),
        leadTimeDays: row.leadTimeDays,
        safetyDays,
        today,
      });
      return {
        ...timing,
        code: row.code,
        coverBatches: shownBatches(row.coverRunsMicro ?? BigInt(0), 1),
        leadTimeDays: row.leadTimeDays,
        materialId: row.materialId,
        nameAr: row.nameAr,
        nameEn: row.nameEn,
        overCeiling: timing.daysLeft >= ORDER_TIMING_CEILING_DAYS,
      };
    });

  return {
    ...answer,
    batchesPerMonth: shownBatches(pace, 2),
    boxesPerMonth: showsSales ? String(boxesSoldPerMonth(months)) : null,
    rows: sortOrderTiming(rows),
  };
}

/** The two figures behind the tab: the product's code in the closing, and the safety days. */
export async function saveProductionOrderTiming(
  access: AccessContext,
  body: Record<string, unknown>,
): Promise<{ ok: true }> {
  const level = await resolveProductionPlanningLevel(access);
  assertProductionPlanningWrite(access, level);
  const errors = productionPlanningStrings(coerceProductionPlanningLanguage(body.lang)).errors;
  const productId = typeof body.productId === "string" ? body.productId.trim() : "";
  const code = typeof body.salesProductCode === "string" ? body.salesProductCode.trim().toUpperCase() : "";
  const daysText = typeof body.safetyDays === "string" ? body.safetyDays.trim() : "";
  if (!productId) throw new ProductionPlanningInputError(errors.productNotFound, "productId");
  if (code !== "" && !SALES_CODE.test(code)) {
    throw new ProductionPlanningInputError(errors.salesCodeUnknown, "salesProductCode");
  }
  if (!/^\d{1,3}$/.test(daysText) || Number(daysText) > 365) {
    throw new ProductionPlanningInputError(errors.safetyDaysInvalid, "safetyDays");
  }

  const db = getSupabaseAdmin();
  const [product, settings, sold] = await Promise.all([
    db.from(PRODPLAN_TABLES.products).select("id, sales_product_code").eq("id", productId).maybeSingle(),
    db.from(PRODPLAN_TABLES.settings).select("reorder_safety_days").eq("id", 1).maybeSingle(),
    code === ""
      ? Promise.resolve({ data: [{ product_code: code }], error: null })
      : db.from("source_of_sales_products").select("product_code").eq("product_code", code).limit(1),
  ]);
  if (product.error || settings.error || sold.error) {
    throw new Error("Could not read the planner's order timing settings.");
  }
  if (!product.data) throw new ProductionPlanningInputError(errors.productNotFound, "productId");
  if ((sold.data ?? []).length === 0) {
    throw new ProductionPlanningInputError(errors.salesCodeUnknown, "salesProductCode");
  }

  const now = new Date().toISOString();
  const hrId = hrIdForStorage(access.hrId);
  const login = access.loginId ?? hrId ?? "unknown";
  const [savedProduct, savedSettings] = await Promise.all([
    db
      .from(PRODPLAN_TABLES.products)
      .update({ sales_product_code: code === "" ? null : code, updated_at: now })
      .eq("id", productId),
    db
      .from(PRODPLAN_TABLES.settings)
      .update({ reorder_safety_days: Number(daysText), updated_by_hr_id: hrId, updated_by_login: login, updated_at: now })
      .eq("id", 1),
  ]);
  if (savedProduct.error || savedSettings.error) throw new Error("Could not save the order timing settings.");

  await writeAuditLog({
    actorLoginId: login,
    entityType: "production_product",
    entityId: productId,
    oldValues: {
      reorderSafetyDays: settings.data?.reorder_safety_days ?? null,
      salesProductCode: product.data.sales_product_code ?? null,
    },
    newValues: { reorderSafetyDays: Number(daysText), salesProductCode: code === "" ? null : code },
    summary: `Production planner: order timing — closing code ${code || "none"}, safety days ${daysText}`,
  });
  return { ok: true };
}
