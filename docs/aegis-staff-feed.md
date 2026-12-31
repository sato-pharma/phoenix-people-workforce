# The AEGIS staff feed

`GET /api/integrations/aegis/staff`: the one place Phoenix tells AEGIS who works at Sato Pharma.

## What it is for

AEGIS is Sato Pharma's quality management system. It is kept fully apart from Phoenix: its own code,
database, sign-in and hosting. Each night AEGIS pulls this list, compares it with the night before and
turns each difference into a **joiner**, **mover** or **leaver** event, which assigns the right SOP
training. EDA's inspection found that HR did not tell pharmacovigilance about staff changes, and this
feed is part of the fix.

**This link runs one way.** Phoenix publishes the list and AEGIS reads it. Nothing comes back through it:
the route is GET only and writes nothing. What Phoenix reads from AEGIS (its messages to people) is another
link, asked for by Phoenix, with its own token: `docs/aegis-in-phoenix.md`.

## Who is in

- **Every active employee**, by the directory's own rule (`isActiveDirectoryEmployee`): `active` or
  `on_leave`, shown on the organogram, and a real person. Vacancies, placeholders and system accounts
  are never in the list.
- **Someone serving a notice period** (resignation recorded, last working day still ahead) is still at
  work, so they appear as `active` with their `leavingDate` already filled in. AEGIS sees the leaver
  coming before the day.
- **Every leaver** (`resigned`, `terminated`, `not_renewed`) whose leaving date is within the last
  12 months, as `left`. The leaving date is the later of the last working date and the resignation
  date. After 12 months the person drops out of the list.
- **Not in the list:** a departure with no date recorded, `inactive`, and `declined_offer` (never
  started). If someone simply disappears from the list, AEGIS should treat them as a leaver with an
  unknown date.

## The fields

The answer is `{ generatedAt, employees: [...] }`. `generatedAt` is an ISO timestamp, and each person
carries **exactly** these nine fields and nothing else:

| Field | What it is |
| --- | --- |
| `hrId` | The Phoenix HR id, as stored. HR ids are mixed case, so AEGIS must match them case-insensitively. |
| `fullName` | The full name in English. |
| `workEmail` | The company email, or `null`. |
| `jobTitle` | The job title on the employee record. |
| `department` | The department name, or `null`. |
| `managerHrId` | The manager's own HR id, or `null`. |
| `status` | `active` or `left`. |
| `joiningDate` | The hire date, `YYYY-MM-DD`. |
| `leavingDate` | The leaving date, `YYYY-MM-DD`, or `null` for someone who is not leaving. |

No salary, phone, national ID, address or personal email is ever in the answer. The database read
itself does not select those columns (data protection: the payload is kept minimal).

## The token

- AEGIS sends `Authorization: Bearer <token>`. The token is the Railway variable
  **`AEGIS_STAFF_FEED_TOKEN`**, which belongs to this feed alone. Use a long random value, for example
  32 random bytes.
- Phoenix hashes the presented token and the configured one with SHA-256 and compares the two hashes
  in constant time.
- An unset variable, a missing header and a wrong token all get the same bare `401` with an empty
  body.
- Every call is metered by the share-link rate limiter (`assertShareLinkRate`): 60 an hour per
  address and 60 an hour per presented token, counted **before** the token is compared, so a `429`
  says nothing about whether a token is real. If the limiter cannot be read, the feed answers `503`
  rather than run unmetered.
- A failed read answers `500` with a fixed sentence, never the cause. AEGIS should keep its last list
  and try again the next night.

**Setting the token in production is the owner's decision.** Until it is set, the feed answers 401 to
everyone.

## The second feed on this token

`GET /api/integrations/aegis/training` answers who passed a training course, for the quality system's own training record. It
goes through the same door (`answerAegisFeed`), with the same limits and refusals: `docs/training-courses.md`, "AEGIS".

## Where it lives

- Route: `app/api/integrations/aegis/staff/route.ts`
- Rules and read: `src/lib/employees/aegis-staff-feed.ts`
- Access declaration: `src/lib/security/access-registry.ts` (`machine-token`, GET only)
- Test: `tests/aegis-staff-feed.test.ts`, registered in `tests/run-tests.ts`
