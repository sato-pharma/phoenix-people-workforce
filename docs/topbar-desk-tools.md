# The admin topbar's desk tools

The calculator, the calendar, the notes pad and the employee quick card sit together in the admin
topbar, in that order, before the zoom control. The owner asked for the calendar on 9 December 2026
("in admin account beside the calculator add a calendar that can be pinned opened"). Later that day
he picked the other three from a list: a working-days counter, a notes pad, an employee quick card,
and date add / subtract.

All four load their panel on first use, never with the page (`src/components/layout/lazy-topbar-panel.tsx`,
`tests/topbar-lazy-panels.test.ts`).

## The pin, and the frame

- **One pin per tool**, kept by its button in this browser's localStorage under `phoenix.<tool>.pinned`
  (`calendar`, `notes`, `employee-card`). `createDeskPin` and `useDeskTool` in
  `src/components/layout/desk-tool.tsx` hold it. The calendar keeps the key it shipped with, so a
  calendar pinned before the shared pin still opens pinned.
- **Pinned** means it opens with every page and nothing outside closes it. Only its own close button
  or its topbar button does that, and closing it takes the pin out.
- **Unpinned** it is a popover: a press outside it, or Escape, closes it. The press is watched, never
  stopped. A press on the tool's own button (`data-desk-tool-trigger="<tool>"`) is left to that button.
- **One frame**, `src/components/layout/desk-panel-frame.tsx`, holds the drag, the pin and close
  buttons, the popover listeners and a portal to `document.body`. Each tool remembers where it was
  left under `phoenix.<tool>.position`. The first time, it lands in its own slot: the calculator's
  corner is slot 0, and each slot after it is one panel further left (calendar 1, notes 2, card 3).
- **Phones:** the notes and card buttons are `hidden sm:inline-flex`. On a phone the admin topbar's
  right side already ends at 363 of 375 px, and one more button would be a sideways scroll.

## The calendar's two date tabs

The calendar has three tabs: **Month · Count days · Add days**. The arithmetic is in
`src/lib/desk-calendar/working-days.ts`. Like `month-grid.ts`, it uses UTC fields only and never `Intl`.

- **Count days** counts calendar days, weekend days, public holidays that fall on working days, and
  working days. "Count the first day too" counts both ends, the way leave is counted; turned off, it is
  "how long until". A holiday that falls on the weekend is never taken off twice.
- **Add days** moves a date by calendar days, working days, weeks or months. Months stop at a shorter
  month's last day, and the tab says so.
- **The weekend** is Friday by default. That is the company's default weekly-off policy
  (`defaultWeeklyOffPolicy` in `src/lib/vacation/service.ts`: Friday off, Saturday working). The other
  choice is Friday + Saturday. The choice is remembered under `phoenix.calendar.weekend`.
  `addBusinessDays` in the same service uses Friday + Saturday. The counter does not read it.
- **Public holidays** come from `GET /api/vacations/national-holidays`, the same list as the Vacation
  Request form's National Holidays tab, one month per call. The route needs the `leave:read` key.
  - A month that fails is SAID under the answer and asked again next time. It is never cached as
    empty.
  - A month the public calendar did not answer for (`calendarReachable: false`) is said too.
  - A span over 36 months fetches nothing and says that it counts weekends only.

## The employee quick card

- `GET /api/employees/quick-card?q=` uses the same read check as `GET /api/employees`. It returns at most
  eight cards and never a directory row.
- Who a seat finds is `quickCardPeopleForAccess` (`src/lib/employees/quick-card-access.ts`), shared with
  "Save contact": the people its own employee directory shows it. Five seats are the
  exception: Talent Acquisition (`HR Resourcing`; owner, 15 Dec 2026: "whatever she puts in the search
  only her name appears") and, the same day, the CEO, the Finance Manager, the SFE Manager and the Financial
  Advisor. None of them has personnel records, so that filter returned their own row alone; the card now finds everyone who
  works here for them, and no leavers, which is what the full organogram already shows the first four. The
  Financial Advisor has no company chart, so the contacts are new to that seat; the owner was told so and
  asked for it. Their Employee Master and every record behind it are unchanged.
- The Employee 360 link is left off a card whose report would refuse the viewer. Talent Acquisition opens
  medical reps only, the CEO and the SFE Manager the whole field force, the Finance Manager
  and the Financial Advisor nobody.
- `toQuickCard` (`src/lib/employees/quick-card.ts`) copies the card's fields by name: the display name
  (never the legal full name), the HR ID, the title, the department, line and area, the manager, the
  status, the hire date with length of service, a probation end still ahead, and an Employee 360 link.
  No pay, bank or national ID is copied. The work email and the mobile are (owner, 9 Dec 2026: "show
  email and mobile number clickable") — a `mailto:` and a `tel:` link, built on the server; the
  personal email never is.
- An Egyptian mobile shows and dials as `01…`: `toDialableLocalMobile` (`src/lib/reports/organogram-whatsapp.ts`)
  puts back a leading 0 a spreadsheet import ate. A number it cannot read is shown as stored.
- Search matches an HR ID however it is typed (`b10`, `B 10`), any part of a name (accents and dashes
  ignored), and the start of each word. At the same score, current staff come before leavers.
- A leaver's service runs to the last working day. A `historical_payroll_record`, `declined_offer` or
  `system_placeholder` row is not current.

## The notes pad

The text is kept in this browser's localStorage under `phoenix.notes.text`. It is not sent to the
server, not shared and not backed up, and the pad says so. It saves itself after a short pause, and
at once on close or when the page is left. It is not the HR Reminders module's shared notes.

## Tests

`tests/desk-calendar.test.ts` (the pin, the frame, the topbar order), `tests/desk-working-days.test.ts`,
`tests/employee-quick-card.test.ts` and `tests/topbar-lazy-panels.test.ts`.
