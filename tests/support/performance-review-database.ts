import type { Row, StandIn } from "./postgrest-stand-in.ts";

/** Four published CNS closings for the Performance Review's own tests, on the shared stand-in. Made-up figures. */
export const REVIEW_MONTHS = ["2026-08", "2026-09", "2026-10", "2026-11"] as const;
export const REVIEW_LINE = "CNS";

const unitsOf = (period: unknown): number => Number(String(period).slice(-2)) * 10;

export function reviewDatabase(): StandIn {
  const product = (code: string, line: string, price: number): Row => ({
    active: true, factory_price: price, family: code, family_code: code, line, normalized_line: line.toLowerCase(), product_code: code, product_name: code, source: "test",
  });
  const sale = (id: number, period: string, distributor: string, area: string, qty: number): Row => ({
    area_code: area, batch_id: `b-${period}`, brick_id: null, client_code: `C-${id}`, discount: 0, distributor_code: distributor, id,
    invoice_period: period, is_direct: false, official_line: REVIEW_LINE, product_code: "CN001", qty, region_code: "R1", row_number: id, value: qty * 20,
  });
  return {
    rpc: {
      phx_closing_distributor_product: (args) => ["A1", "A2"].map((area, n) => ({
        area_code: area, distributor_code: n ? "Office" : "PS", product_code: "CN001", region_code: "R1", units: unitsOf(args.p_period) + n, value: (unitsOf(args.p_period) + n) * 20,
      })),
      phx_monthly_closing_direct: () => [],
      phx_monthly_store_split_net: () => [
        { area_code: "A1", line_code: "cns", net_effective_units: 3, net_qty: 3, product_code: "CN001" },
        { area_code: "A2", line_code: "cns", net_effective_units: -3, net_qty: -3, product_code: "CN001" },
      ],
      phx_monthly_targets: (args) => [{ area_code: "A1", line_code: "cns", period: args.p_period, product_code: "CN001", target_units: 100, target_value: 2000 }],
      phx_sos_geography_version: () => 7,
    },
    tables: {
      au_v_line_area_map: [], au_v_line_area_map_all: [], au_v_org_tree: [], au_v_seat_occupancy_all: [],
      au_v_regions: [{ region_code: "R1", region_name: "Region 1" }],
      employees: [],
      monthly_closing_publications: REVIEW_MONTHS.map((period, id) => ({ id, normalized_line: "cns", period, unpublished_at: null })),
      sos_even_split_customers: [], sos_even_split_roster: [],
      source_of_sales_areas: ["A1", "A2"].map((area) => ({ active: true, area_code: area, area_name: `Area ${area}`, region_code: "R1" })),
      source_of_sales_blocks: [], source_of_sales_bricks: [], source_of_sales_customer_map: [], source_of_sales_distributors: [],
      source_of_sales_import_batches: REVIEW_MONTHS.map((period) => ({ id: `b-${period}`, period, status: "validated" })),
      source_of_sales_import_rows: REVIEW_MONTHS.flatMap((period, n) => [
        sale(n * 10 + 1, period, "PS", "A1", 60), sale(n * 10 + 2, period, "PS", "A2", 20), sale(n * 10 + 3, period, "Office", "A1", 40),
      ]),
      source_of_sales_product_price_history: [],
      source_of_sales_products: [product("CN001", "CNS", 20), product("PE001", "Pedia", 10)],
      source_of_sales_regions: [{ active: true, region_code: "R1", region_name: "Region 1" }],
    },
  };
}
