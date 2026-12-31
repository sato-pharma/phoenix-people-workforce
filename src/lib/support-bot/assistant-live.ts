// Phoenix Support — the assistant's reads on the real services. The rules are assistant.ts, assistant-customers.ts
// and assistant-closing.ts (pure); the desk reaches this file through `SupportAssistantPorts`.
//
// 🔒 NO PORT THROWS. A read that fails is logged under its own event (through `supportLoggable`, never the person)
// and comes back as "could not be read" — `readable: false` — which Claude says as it is. Never an empty answer in
// its place: "that doctor is not on your List" and "your team sold nothing" would both be believed.
//
// The heavy services (the CRM List, the closing engine) are imported when a port is called, never when this file
// is, as self-service-live.ts does.

import { logError } from "@/lib/observability/log";
import type { SupportAssistantPorts } from "@/lib/support-bot/assistant";
import { supportClosingLines } from "@/lib/support-bot/assistant-closing";
import { supportCustomerFact, supportMatchCustomers, supportOwnListCustomers, type SupportListCustomer } from "@/lib/support-bot/assistant-customers";
import { writeSupportAssistantReply } from "@/lib/support-bot/assistant-reader";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { loadSupportAccessContext } from "@/lib/support-bot/self-service-live";
import { supportBotPhoenixUrl } from "@/lib/support-bot/telegram-api";

/** The Monthly Closing page in the portal, as its guide page links it (guides-performance.ts). */
export const SUPPORT_MONTHLY_CLOSING_PATH = "/employee-portals/monthly-closing";

/** The roles that never get the closing mode, whatever their bound says: a rep's own figures stay on his own page. */
const NOT_A_MANAGER = new Set(["Medical Rep"]);

/** The List row, cut to the fields the bot may use (assistant-customers.ts). */
function listCustomerOf(customer: {
  customerId: string;
  customerType: string | null;
  listType: string;
  locationCheck: "checking" | "not_confirmed" | null;
  name: string;
  places: ReadonlyArray<{ address: string | null }>;
  referenceContactCrmId: number | null;
  speciality: string | null;
  status: string;
  validateAgainReason: string | null;
}): SupportListCustomer {
  return {
    address: customer.places.find((place) => place.address)?.address ?? null,
    customerId: customer.customerId,
    customerType: customer.customerType,
    listType: customer.listType,
    locationCheck: customer.locationCheck,
    name: customer.name,
    referenceContactCrmId: customer.referenceContactCrmId,
    speciality: customer.speciality,
    status: customer.status,
    validateAgainReason: customer.validateAgainReason,
  };
}

export function liveSupportAssistant(): SupportAssistantPorts {
  return {
    async canAskClosing(hrId) {
      try {
        const access = await loadSupportAccessContext(hrId);
        if (!access || NOT_A_MANAGER.has(access.role)) return false;
        const { resolveVsTargetBound } = await import("@/lib/sales/vs-target-scope");
        const { performanceBoundFor } = await import("@/lib/employee-portal/sos-team-performance");
        const bound = performanceBoundFor(access.role, await resolveVsTargetBound(access));
        return bound.kind === "company" || bound.kind === "line" || bound.kind === "areas";
      } catch (error) {
        logError("Phoenix Support could not tell whether a person may ask about the closing — treating them as not a manager.", { error: supportLoggable(error), labels: { event: "support_bot_closing_role_failed" } });
        return false;
      }
    },

    async closingFacts(hrId) {
      const link = supportBotPhoenixUrl(SUPPORT_MONTHLY_CLOSING_PATH);
      try {
        const access = await loadSupportAccessContext(hrId);
        if (!access) return { lines: [], link, readable: false, scope: "" };
        const [{ loadPublishedClosingRowsForViewer }, targets, merges] = await Promise.all([
          import("@/lib/employee-portal/sos-team-performance"),
          import("@/lib/sales/monthly-targets"),
          import("@/lib/sales/closing-area-merges"),
        ]);
        const [{ boundKind, rows }, areaNames, employeeNames, productNames] = await Promise.all([
          loadPublishedClosingRowsForViewer(access),
          targets.loadAllCanonicalAreaNames(),
          targets.loadEmployeeNameMap(),
          targets.loadProductNameMap(),
        ]);
        if (boundKind !== "company" && boundKind !== "line" && boundKind !== "areas") return { lines: [], link, readable: false, scope: "" };
        const lines = supportClosingLines(rows, {
          area: (lineCode, areaCode, period) => merges.getMergedAreaName(lineCode, areaCode, period) ?? areaNames.get(areaCode) ?? "Unassigned area",
          employee: (id) => employeeNames.get(id) ?? "Unnamed employee",
          line: (code) => targets.lineName(code),
          product: (code) => productNames.get(code.toUpperCase()) ?? "Unnamed product",
          region: (code) => targets.regionName(code) || "Unassigned region",
        });
        const scope = boundKind === "company" ? "the whole company" : boundKind === "line" ? "your whole line" : "your own team's areas";
        return { lines, link, readable: true, scope };
      } catch (error) {
        logError("Phoenix Support could not read a manager's published closing — saying it could not be read.", { error: supportLoggable(error), labels: { event: "support_bot_closing_failed" } });
        return { lines: [], link, readable: false, scope: "" };
      }
    },

    async findCustomers(hrId, message, currentCustomerId) {
      try {
        const access = await loadSupportAccessContext(hrId);
        if (!access) return { matches: [], readable: false };
        const [{ resolvePhoenixCrmViewer }, { loadTerritoryList }] = await Promise.all([import("@/lib/phoenix-crm/server/access"), import("@/lib/phoenix-crm/server/list")]);
        // The List exactly as the rep's own screen reads it — blinded for a rep by the List itself.
        const viewer = await resolvePhoenixCrmViewer(access);
        const own = await supportOwnListCustomers(viewer, (seatId) => loadTerritoryList(viewer, seatId, false));
        if (!own) return { matches: [], readable: false };
        const customers = own.map(listCustomerOf);
        const named = message ? supportMatchCustomers(message, customers) : [];
        const current = currentCustomerId ? customers.find((customer) => customer.customerId === currentCustomerId) : undefined;
        const found = current && !named.some((customer) => customer.customerId === current.customerId) ? [...named, current] : named;
        return { matches: found.map((customer) => supportCustomerFact(customer, supportBotPhoenixUrl)), readable: true };
      } catch (error) {
        logError("Phoenix Support could not read a rep's List — guiding without the customer.", { error: supportLoggable(error), labels: { event: "support_bot_customer_list_failed" } });
        return { matches: [], readable: false };
      }
    },

    validationLink: () => supportBotPhoenixUrl("/employee-portals/field-crm/list"),

    async canUseGuide(hrId) {
      try {
        const access = await loadSupportAccessContext(hrId);
        return access?.role === "Medical Rep";
      } catch (error) {
        logError("Phoenix Support could not tell whether a person is a medical rep — answering with the fixed texts.", { error: supportLoggable(error), labels: { event: "support_bot_guide_role_failed" } });
        return false;
      }
    },

    pageLink: (path) => supportBotPhoenixUrl(path),

    write: writeSupportAssistantReply,
  };
}
