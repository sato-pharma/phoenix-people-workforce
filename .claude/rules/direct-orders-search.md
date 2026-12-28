---
paths:
  - "src/lib/direct-orders/service.ts"
  - "src/components/direct-orders/{distributor-customer-picker,pharmacy-combo-box}.tsx"
  - "tests/{direct-order-search,direct-orders-arabic-search}*"
  - "supabase/migrations/*direct_order*search*"
  - "docs/direct-order-search-speed.md"
---

# Module memory — Direct orders — the customer search

**Scope:** How a rep finds the pharmacy or customer for a direct order: phx_search_direct_order_customers, its short-probe key index, word-by-word name matching and its speed.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **A ONE- OR TWO-CHARACTER PROBE IN `phx_search_direct_order_customers` IS ANSWERED FROM THE `phx_direct_order_search_keys` GIN INDEX — THE PROBE BOUND (`{1,2}`), THE KEY FUNCTION'S LONGEST PIECE (2) AND THE `c:`/`n:` PREFIXES MOVE TOGETHER, NEVER ALONE** (16 Oct 2026; a trigram index cannot narrow under 3 characters, so `'10'` re-checked all 81,016 rows at ~2 s). A bound longer than the pieces returns an empty list that reads as "no such customer". The short alphabet is digits, ASCII letters and U+0621..U+064A — never `%`, `_` or `\`. `phx_normalize_arabic`'s removal class is NOT widened to reach a letter (the probe empties and every row matches). The search stays `SECURITY INVOKER`. Pinned by `tests/direct-order-search-short-probe-fast-path.test.ts`. Account: `docs/direct-order-search-speed.md`.
- 🔴 **A TYPED NAME IS MATCHED WORD BY WORD — EVERY WORD ANYWHERE IN THE NAME, ANY ORDER, صيدلية/دكتور AND A LEADING ال LEFT OUT — AND `old_match` STAYS THE FIRST RANKING KEY** (owner, 19 Nov 2026: a rep typing "صيدلية رياض" got 0 rows). `old_match` keeps every answer the old whole-text test gave, in its old order, ahead of the extra matches. The one-word arm's name test stands alone on `p.lead`: a `p.norm is not null` beside it doubles the time. The service asks SQL for 100 rows and cuts to the caller's limit after the area filter. `phx_normalize_arabic` is not touched (three indexes). Pinned by `tests/direct-order-search-short-probe-fast-path.test.ts`. Account: `docs/direct-order-search-speed.md`, "The name is matched word by word".
- 🔴 **THE "MY VENUE IS NOT IN THE DATABASE" FORM FINDS A CUSTOMER BY CODE AS WELL AS BY NAME, AND ITS SCOPE IS ASKED OF THE DATABASE BEFORE THE LIMIT** (owner, 28 Dec 2026: a manager typed an Ibn Sina code off an invoice and got "No pharmacy matches"). `searchDistributorCustomers` asks three questions together — name, the exact code, part of a code — each from `customersInScope()`, never a fresh read of the table. `typedCustomerCode` folds Arabic digits; `mergeCodeAndNameMatches` puts the very code first, leading zeros ignored. An unnamed customer is offered to a code search only, labelled "(no name on file)". 🔴 Any Ibn Sina choice searches ALL its lists (`customerListsToSearch`; his word, same day: "Search all Ibn Sina"): they share one numbering, one row per customer, and the pick writes the list he is really in, because sales match on that pair. No other company is widened: EP-PHS and EG-BR number their own. Pinned by `tests/direct-order-search-by-code.test.ts`.
- 🔴 **THE ORDERS LIST SEARCH NEVER PUTS A LIST OF MATCHING IDS IN ITS QUERY — THE DATABASE FOLLOWS THE ORDER TO ITS PHARMACY** (28 Dec 2026: Finance typed "h", 208 pharmacies and 226 names went into the address, past 16 KB the read fails and the page is an error). `listDirectOrderOperationalPage` joins the pharmacy as `searched_pharmacy`, filters the join, and keeps orders where it `not.is.null`; people are listed only when they have raised an order (`findRequesterHrIdsMatchingSearch`). There is no "too many matches" refusal any more. The scope predicate stays its own condition beside the search. Pinned by `tests/direct-orders-operational-query.test.ts`.
- 🔴 **A PAGE NUMBER PAST THE END OF THE ORDERS LIST SHOWS THE LAST REAL PAGE, NEVER AN ERROR AND NEVER AN EMPTY LIST** (owner, 28 Dec 2026: "Fix the old links"). PostgREST refuses such a page with `PGRST103`, or answers no rows when it starts exactly at the total. `listDirectOrderOperationalPage` then asks ITSELF for page 1 and the last page, so the scope and the filters are the same ones, and returns the page it really shows, which the screen's numbers and buttons read. Any other error is still thrown; never answer one from a second query. Pinned by `tests/direct-orders-page-past-the-end.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (1):** `.claude/module-notes/direct-orders-search.md` — open it before acting on anything this module's notes may cover.
