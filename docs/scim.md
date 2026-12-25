# The staff list in SCIM 2.0

`GET /api/scim/v2/…` answers who works at Sato Pharma in SCIM 2.0 (RFC 7643, RFC 7644), the form Google Workspace,
Microsoft Entra, Okta and most sign-in systems already read. Code: `src/lib/employees/scim.ts`. Built 25 December 2026.

**It is off.** `SCIM_READ_TOKEN` is unset, so every call answers 401. No system reads it today: AEGIS keeps its own nightly
list (`docs/aegis-staff-feed.md`), which already opens a joiner's account and closes a leaver's.

| Address | Answer |
| --- | --- |
| `/Users` | A page of people. `startIndex` from 1, `count` 100 by default and 200 at most |
| `/Users/<HR id>` | One person |
| `/ServiceProviderConfig`, `/ResourceTypes`, `/Schemas` | What this door can do |

- **Read only.** GET is the only method. Nothing a caller sends changes Phoenix.
- **Who is in** is the AEGIS feed's rule, called and not copied: active staff, somebody serving notice still active, and
  leavers of the last 12 months as `active: false`. Never a vacancy.
- **Fields:** HR id, English name, work email, job title, department, manager, active or not. Never pay, phone, address or
  national id: the database read does not select them.
- **`userName`** is the work email, or the HR id of somebody who has none yet.
- **Filters:** one field with `eq` (`userName`, `id`, `externalId`, `emails.value`, `employeeNumber`, `active`). Anything
  else answers 400 `invalidFilter`, never the whole list.
- **To open it** for a system: set `SCIM_READ_TOKEN` in production (the owner's decision), then give that system the address
  `https://phoenix-hr.satopharma.com/api/scim/v2` and the token.
