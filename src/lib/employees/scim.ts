import { systemDeployment } from "@/config/system-settings";
import { todayInCairo } from "@/lib/date-only";
import {
  aegisStaffMembers,
  aegisTokenMatches,
  loadAegisStaffRows,
  type AegisStaffMember,
  type AegisStaffRow,
} from "@/lib/employees/aegis-staff-feed";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { toApiError } from "@/lib/http/api-errors";
import { logCronUnauthorized, logError, logWarning } from "@/lib/observability/log";
import { assertShareLinkRate, shareLinkRateRefusal } from "@/lib/share-links/token-hash";

/**
 * The staff list in SCIM 2.0 (RFC 7643 and 7644), the form Google Workspace, Microsoft Entra and most sign-in systems
 * already speak: `GET /api/scim/v2/Users`, `/Users/<HR id>`, `/ServiceProviderConfig`, `/ResourceTypes`, `/Schemas`.
 *
 *  - READ ONLY. A system asks who works here and who has left; nothing it sends changes Phoenix. There is no other method
 *    on the route, and ServiceProviderConfig says so.
 *  - WHO IS IN AND WHAT IS READ ARE THE AEGIS FEED'S OWN RULES (`aegis-staff-feed.ts`), called and not copied: active
 *    staff, somebody serving notice still active, leavers of the last 12 months as `active: false`, never a vacancy. No
 *    salary, phone, national id or address is read, so none can be asked for.
 *  - ITS OWN TOKEN, `SCIM_READ_TOKEN`, never AEGIS's: one system's token can be changed without the other. Unset, missing
 *    and wrong all answer 401, and every call is metered before the token is compared.
 */

export const SCIM_JOB = "scim/v2";

/** A sign-in system asks every 20 to 40 minutes, a page at a time. */
export const SCIM_RATE = { addressLimit: 240, linkLimit: 240, scope: "scim_read" } as const;

export const SCIM_PAGE = 100;
export const SCIM_PAGE_MAX = 200;

const USER = "urn:ietf:params:scim:schemas:core:2.0:User";
const ENTERPRISE = "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User";
const LIST = "urn:ietf:params:scim:api:messages:2.0:ListResponse";
const ERROR = "urn:ietf:params:scim:api:messages:2.0:Error";
const BASE = `${systemDeployment.productionUrl}/api/scim/v2`;

const HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  "Content-Type": "application/scim+json; charset=utf-8",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

export type ScimUser = {
  schemas: string[];
  id: string;
  externalId: string;
  userName: string;
  active: boolean;
  displayName?: string;
  name?: { formatted: string };
  title?: string;
  emails?: Array<{ primary: true; type: "work"; value: string }>;
  meta: { location: string; resourceType: "User" };
  [ENTERPRISE]: { employeeNumber: string; department?: string; manager?: { $ref: string; value: string } };
};

const locationOf = (hrId: string) => `${BASE}/Users/${encodeURIComponent(hrId)}`;

/** One person as SCIM words them. A field Phoenix does not hold is left out, never sent empty. */
export function scimUser(member: AegisStaffMember): ScimUser {
  return {
    schemas: [USER, ENTERPRISE],
    id: member.hrId,
    externalId: member.hrId,
    // Required and unique: the work email, or the HR id of somebody who has none yet.
    userName: member.workEmail ?? member.hrId,
    active: member.status === "active",
    ...(member.fullName ? { displayName: member.fullName, name: { formatted: member.fullName } } : {}),
    ...(member.jobTitle ? { title: member.jobTitle } : {}),
    ...(member.workEmail ? { emails: [{ primary: true as const, type: "work" as const, value: member.workEmail }] } : {}),
    meta: { location: locationOf(member.hrId), resourceType: "User" },
    [ENTERPRISE]: {
      employeeNumber: member.hrId,
      ...(member.department ? { department: member.department } : {}),
      ...(member.managerHrId ? { manager: { $ref: locationOf(member.managerHrId), value: member.managerHrId } } : {}),
    },
  };
}

export type ScimFilter = (user: ScimUser) => boolean;

/**
 * The filters a sign-in system sends to find one person: `<field> eq "<value>"` on userName, id, externalId,
 * emails.value and employeeNumber, and `active eq true`. Null for anything else, so a filter Phoenix does not understand
 * is refused and never answered with everybody.
 */
export function parseScimFilter(raw: string): ScimFilter | null {
  const match = /^\s*([A-Za-z0-9:._[\]"= ]+?)\s+eq\s+(?:"([^"]*)"|(true|false))\s*$/i.exec(raw);
  if (!match) return null;
  const field = match[1].toLowerCase();
  const flag = match[3]?.toLowerCase();
  if (field === "active") {
    const wanted = flag ?? match[2]?.toLowerCase();
    return wanted === "true" || wanted === "false" ? (user) => user.active === (wanted === "true") : null;
  }
  const value = match[2];
  if (value === undefined) return null;
  const same = value.trim().toLowerCase();
  const key = canonicalHrIdKey(value);
  switch (field) {
    case "username":
      return (user) => user.userName.toLowerCase() === same;
    case "emails.value":
    case "emails":
    case 'emails[type eq "work"].value':
      return (user) => user.emails?.[0]?.value.toLowerCase() === same;
    case "id":
    case "externalid":
    case "employeenumber":
    case `${ENTERPRISE.toLowerCase()}:employeenumber`:
      return (user) => Boolean(key) && canonicalHrIdKey(user.id) === key;
    default:
      return null;
  }
}

function wholeNumber(raw: string | null, fallback: number): number | null {
  if (raw === null || raw.trim() === "") return fallback;
  return /^-?\d{1,9}$/.test(raw.trim()) ? Number(raw) : null;
}

const attribute = (name: string, type: "boolean" | "complex" | "string", more: Record<string, unknown> = {}) => ({
  caseExact: false,
  multiValued: false,
  mutability: "readOnly",
  name,
  required: false,
  returned: "default",
  type,
  uniqueness: "none",
  ...more,
});

const SCHEMAS = [
  {
    attributes: [
      attribute("userName", "string", { required: true, uniqueness: "server" }),
      attribute("name", "complex", { subAttributes: [attribute("formatted", "string")] }),
      attribute("displayName", "string"),
      attribute("title", "string"),
      attribute("active", "boolean"),
      attribute("emails", "complex", {
        multiValued: true,
        subAttributes: [attribute("value", "string"), attribute("type", "string"), attribute("primary", "boolean")],
      }),
    ],
    description: "A person who works at Sato Pharma, or left in the last 12 months.",
    id: USER,
    name: "User",
  },
  {
    attributes: [
      attribute("employeeNumber", "string"),
      attribute("department", "string"),
      attribute("manager", "complex", { subAttributes: [attribute("value", "string"), attribute("$ref", "string")] }),
    ],
    description: "The department and the manager.",
    id: ENTERPRISE,
    name: "EnterpriseUser",
  },
] as const;

const RESOURCE_TYPES = [
  {
    description: "Employees",
    endpoint: "/Users",
    id: "User",
    meta: { location: `${BASE}/ResourceTypes/User`, resourceType: "ResourceType" },
    name: "User",
    schema: USER,
    schemaExtensions: [{ required: true, schema: ENTERPRISE }],
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:ResourceType"],
  },
] as const;

const SERVICE_PROVIDER = {
  authenticationSchemes: [{ description: "A bearer token issued by Phoenix.", name: "Bearer token", type: "oauthbearertoken" }],
  bulk: { maxOperations: 0, maxPayloadSize: 0, supported: false },
  changePassword: { supported: false },
  etag: { supported: false },
  filter: { maxResults: SCIM_PAGE_MAX, supported: true },
  meta: { location: `${BASE}/ServiceProviderConfig`, resourceType: "ServiceProviderConfig" },
  patch: { supported: false },
  schemas: ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
  sort: { supported: false },
} as const;

function answer(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { headers: { ...HEADERS, ...extra }, status });
}

function refuse(status: number, detail: string, scimType?: string): Response {
  return answer({ detail, schemas: [ERROR], ...(scimType ? { scimType } : {}), status: String(status) }, status);
}

function list(resources: readonly unknown[], startIndex = 1, total = resources.length): Response {
  return answer({ itemsPerPage: resources.length, Resources: resources, schemas: [LIST], startIndex, totalResults: total });
}

export type ScimDeps = {
  loadRows?: () => Promise<AegisStaffRow[]>;
  meter?: (request: Request, presented: string) => Promise<void>;
  now?: () => Date;
  token: string | undefined;
};

const UNAUTHORIZED = () =>
  answer({ detail: "A valid bearer token is needed.", schemas: [ERROR], status: "401" }, 401, { "WWW-Authenticate": "Bearer" });

export const SCIM_FAILED = "The staff list could not be read. Please try again later.";

/** The whole door, with its token, limiter and read passed in so a test can drive every answer. */
export async function handleScimRequest(request: Request, path: readonly string[], deps: ScimDeps): Promise<Response> {
  const authorization = request.headers.get("authorization") ?? "";
  const presented = authorization.startsWith("Bearer ") ? authorization.slice("Bearer ".length).trim() : "";
  try {
    await (deps.meter ?? ((from, token) => assertShareLinkRate(from, token, SCIM_RATE)))(request, presented);
  } catch (error) {
    return shareLinkRateRefusal(error, "json");
  }
  if (!deps.token?.trim()) {
    logWarning("The SCIM staff list was asked for while SCIM_READ_TOKEN is unset", {
      labels: { event: "scim_not_configured", job: SCIM_JOB },
    });
    return UNAUTHORIZED();
  }
  if (!aegisTokenMatches(presented, deps.token)) {
    logCronUnauthorized(SCIM_JOB, request);
    return UNAUTHORIZED();
  }

  const [resource = "", id, ...rest] = path;
  if (rest.length > 0) return refuse(404, "There is nothing at this address.");
  switch (resource) {
    case "ServiceProviderConfig":
      return id === undefined ? answer(SERVICE_PROVIDER) : refuse(404, "There is nothing at this address.");
    case "ResourceTypes": {
      if (id === undefined) return list(RESOURCE_TYPES);
      const found = RESOURCE_TYPES.find((entry) => entry.id === id);
      return found ? answer(found) : refuse(404, "There is no such resource type.");
    }
    case "Schemas": {
      if (id === undefined) return list(SCHEMAS);
      const found = SCHEMAS.find((entry) => entry.id === id);
      return found ? answer(found) : refuse(404, "There is no such schema.");
    }
    case "Users":
      break;
    default:
      return refuse(404, "There is nothing at this address.");
  }

  const params = new URL(request.url).searchParams;
  const rawFilter = params.get("filter");
  const filter = rawFilter?.trim() ? parseScimFilter(rawFilter) : () => true;
  if (!filter) return refuse(400, "Only one field with eq is supported: userName, id, externalId, emails.value, employeeNumber or active.", "invalidFilter");
  const startIndex = wholeNumber(params.get("startIndex"), 1);
  const count = wholeNumber(params.get("count"), SCIM_PAGE);
  if (startIndex === null || count === null) return refuse(400, "startIndex and count must be whole numbers.", "invalidValue");

  try {
    const now = (deps.now ?? (() => new Date()))();
    const members = aegisStaffMembers(await (deps.loadRows ?? loadAegisStaffRows)(), todayInCairo(now));
    if (id !== undefined) {
      const key = canonicalHrIdKey(id);
      const member = key ? members.find((entry) => canonicalHrIdKey(entry.hrId) === key) : undefined;
      return member ? answer(scimUser(member)) : refuse(404, "Nobody with this id works here, or left in the last 12 months.");
    }
    const users = members.map(scimUser).filter(filter);
    // RFC 7644 3.4.2.4: below 1 reads as 1, and a negative count reads as 0.
    const from = Math.max(1, startIndex);
    const page = Math.min(SCIM_PAGE_MAX, Math.max(0, count));
    return list(users.slice(from - 1, from - 1 + page), from, users.length);
  } catch (error) {
    logError("The SCIM staff list failed", { error, labels: { event: "scim_failed", job: SCIM_JOB } });
    const status = toApiError(error, SCIM_FAILED).status === 503 ? 503 : 500;
    return refuse(status, SCIM_FAILED);
  }
}
