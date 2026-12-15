# The ChatGPT data connector

ChatGPT answers questions from live Phoenix data: an employee's record, attendance, leave, pay, a
representative's achievement for a quarter, targets, the field CRM. It can also build an Excel sheet or a
PDF from what it found. It reads Phoenix as the person who connected it and sees exactly what that
person's own Phoenix screens show.

## The owner's decisions (17 Nov 2026)

| Question | His answer |
| --- | --- |
| Where the data comes from | The live Phoenix app (`https://phoenix-hr.satopharma.com/api/mcp`) |
| What it may see | Everything his role can see, including bank details, ID numbers and medical information |
| Who may connect it | Him and the CEO only (`Super Admin`, `CEO`) |
| Who builds sheets and PDFs | Phoenix builds them, in the house identity |
| The raw database tables | Every table, every row and every character, for him and the CEO: "read every single table in the system, every single letter … answer me or Dr. Anwar". Only credentials stay out |
| The customer lists as a file | With names, not codes (17 Nov 2026: "export every doctor with names instead of codes via ChatGPT") — `phoenix_export_customer_list` |

He has also switched off model training in ChatGPT, so OpenAI does not use these conversations to train its models.

## How to connect it

1. In ChatGPT: **Settings → Apps & Connectors → Advanced → Developer mode** on. Then **Create** (add a custom connector).
2. Name it `Phoenix`. Set the MCP server URL to `https://phoenix-hr.satopharma.com/api/mcp`. Set authentication to **OAuth**.
3. ChatGPT registers itself and opens Phoenix's own page, `/connector/authorize`. Sign in to Phoenix if asked.
   The page says what ChatGPT will be able to do. Press **Allow**.
4. In a new chat, turn on the Phoenix connector and ask, for example: "What was Ibtissam's achievement last
   quarter?" or "Make me a sheet of everyone in Cairo on leave this week".

Any seat other than the owner or the CEO sees "ChatGPT cannot be connected from this account".

## What protects the data

- **Its own sign-in.** The connector uses OAuth 2.1 with PKCE and dynamic registration. Registration is
  accepted only for ChatGPT's own return addresses. A code works once and lasts two minutes. An access
  token lasts one hour. A refresh token lasts 30 days and works once. Presenting a spent refresh token
  again revokes the whole connection. Every code and token is stored only as a SHA-256 fingerprint.
- **A live check on every question.** Each call re-reads the account behind the token. If the account is
  switched off, the person has left, the role changed, or the password was changed or the account signed
  out everywhere (`session_version`), the connector stops and ChatGPT asks to sign in again.
- **The person's own permissions.** Every tool asserts the same permission and applies the same scope as
  the matching Phoenix page. Sales and target figures come only from the published monthly closing.
- **Read-only.** No tool changes, approves, sends or publishes anything.
- **Every table, for the owner and the CEO.** `phoenix_list_tables`, `phoenix_read_table` and
  `phoenix_export_table` read any public table or view. A read is one page of up to 1,000 rows; a page too big
  for one answer is shortened to whole rows, and the answer gives `next_offset` so the next read carries on. Nothing
  is cut mid-row. `phoenix_export_table` puts a whole table (up to 50,000 rows a file and 500,000 cells, so a
  table of 25 columns gives 20,000 rows a file and one of 200 columns 2,500; or what it can read in 15 seconds) in one
  Excel workbook and names the offset for the next file. If reading and building took over 30 seconds, nothing is saved and
  the answer says so (the call's own 40-second limit does not cancel work, so a late file would be an orphan a retry duplicates). A cell over Excel's limit (32,000
  characters) is shortened in the sheet and named in the answer. What stays out, always: passwords and their
  hashes, tokens, one-time and recovery codes, keys, the tables that hold them (sign-in links, share links,
  OAuth codes) and the session id in `app_sessions` (`src/lib/chatgpt-connector/tools/table-guard.ts`).
- **The customer lists, with names.** `phoenix_export_customer_list` (the owner and the CEO) puts every doctor
  (the AM and PM lists), every pharmacy, or both into one workbook: the medical rep and the district manager by
  name ("Vacant" where the territory has no rep), the line, region and area names, the status in words and the
  dates in Cairo time, with dropped customers on a second sheet. It can narrow to one line, to on-the-list or
  dropped, or to vacant territories only. Test rows never appear. It exists because `phoenix_export_table`
  copies seat ids and line codes as stored, and ChatGPT cannot open the file to put the names back. After a new
  tool ships, press **Refresh tools** in ChatGPT (Settings → Plugins → Phoenix) or ChatGPT keeps the old list
  and falls back to paging the raw table (17 Nov 2026).
- **Files only for the same person.** A sheet or PDF is kept in the private `job-exports` bucket. The
  link ChatGPT shows opens only in the same person's signed-in Phoenix session, for 7 days. Anyone else
  gets "not found".
- **An audit row for every question.** Each call writes an audit row with entity type `chatgpt_connector`,
  showing which tool ran, its small inputs, whether it answered and how long it took. The answer itself is
  never stored. Read the rows in the audit log screen.
- **Limits.** 120 questions a minute per connection. Each question is cut off after 40 seconds. An answer
  is cut, with a note, past 180,000 characters.

## Which ChatGPT callback may register

Registration is open to anyone, so a new registration may name only ChatGPT's stable callback
(`https://chatgpt.com/connector_platform_oauth_redirect`) or a per-connector callback
(`https://chatgpt.com/connector/oauth/<id>`) whose id is listed in the `PHOENIX_CHATGPT_CALLBACK_IDS` environment
variable (comma separated; ChatGPT's connector form shows the id). A stranger's own connector id is refused, so a
stranger cannot put a connection of theirs in front of the owner on the Allow page. A connection registered
before this rule keeps working. The Allow page also prints the return address and says the name is unverified.

That rule alone cannot keep a stranger out: the stable callback is every ChatGPT user's, and a connection
registered before the rule still exists. So once the owner's own connection is made, **lock the Allow page to it**:
the audit row written when he pressed Allow (entity type `chatgpt_connector`, summary "ChatGPT was allowed into
Phoenix as …") carries its `clientId` and `redirectUri`. List that id in the `PHOENIX_CHATGPT_CLIENT_IDS` environment
variable (comma separated). From then on only a listed client can reach the Allow page; any other is refused there
and again when Allow is pressed. A connection already allowed keeps working. Unset, every registered client can
reach Allow, as before. The same person re-adding the connector in ChatGPT gets a new client id and must list it.

## Sign-in text that names no account

A wrong sign-in name is stored as it was typed — a password pasted into the login-id box is stored as text — in
`auth_login_attempts.login_id` and in the `actor_login_id` and `entity_id` of an `auth_session` audit row. The table tools
read every table, so (owner, 18 Nov 2026) such text reads **"(not an account)"** instead: a real login id or HR id stays
visible, so "who failed to sign in" still works, and only text that proves nobody is hidden. An audit row's entity is masked
only when it is its actor's typed text; a blocked address and every other row stay as stored. The check lives in
`maskUnrecognizedIdentifiers` (`tools/table-guard.ts`), runs on every page of the reader and the export, and refuses the read
when the list of accounts cannot be loaded.

## Screenshots and videos (20 Nov 2026)

The owner asked for it in his words: "I WANT THE CINNECTER BE ABLE TO TAKE SCEEN SHOTS AND RE CORD
VIDEOS". He chose the live data connector over the masked staging inspector. Two tools do it, in
`src/lib/chatgpt-connector/tools/screens.ts`. Both seats, the owner and the CEO, can use them.

- **`phoenix_screenshot_page`** takes `{ path, viewport?, fullPage? }`. `path` is a page inside
  Phoenix, starting with `/`. The screen is desktop 1440, tablet 768 or mobile 390. A full-page capture
  stops at 12,000 pixels.
- **`phoenix_record_video`** takes `{ paths[1..3], viewport?, seconds? }`. It opens each page and scrolls it
  to the bottom, for about 16 seconds of video at most. `seconds` (2 to 16) is the length the person asked
  for, shared evenly by the pages; each page is held at its bottom until its share is used. Without it,
  each page is scrolled once and the video ends, so a short page gives a video of about 3 seconds (the
  owner's first "10-second video" of `/employees` came out 3.4 s, 20 Nov 2026). When slow pages leave too
  little time, the answer says it came out shorter than asked. ffmpeg joins the frames into an MP4
  (libx264), or a WebM when libx264 is missing.

**How a capture runs.** Chromium is the same browser the offer-letter PDFs use (`withChromiumSlot`). It
opens the page on this server's own loopback address: `http://127.0.0.1:$PORT`, or
`PHOENIX_CAPTURE_ORIGIN` when that is set. It signs in with a five-minute Phoenix session minted for the
person who asked (`browser/session.ts`). The session's user agent is "Phoenix ChatGPT connector capture",
and it is revoked when the capture ends, with reason `chatgpt_connector_capture`. So the picture shows
exactly what that person's own screen shows.

**What stops a capture from changing anything** (`browser/fence.ts`):

- The page path is checked before any browser opens. It must be inside Phoenix, never `/api`, never a
  page whose server render writes, and never a download, sign-out or cron address.
- Every request the page sends goes through the fence. Only GET and HEAD pass. Every other method, and
  every Server Action, is answered 204 and never reaches Phoenix, so a page that "saves" saved nothing.
  The answer counts each one it stopped.
- GETs that write are refused too: every API route and every page whose render writes, from the list
  built from source (`scripts/phoenix-inspect/generated/side-effect-routes.json`, traced into the image
  by `next.config.ts`), plus the inspector's never-touch paths. **If that list cannot be read, the fence
  fails closed and no capture runs.**
- Downloads are denied, pop-ups are closed and dialogs are dismissed. Requests to other sites are https
  only.

**The opener has a second caller (23 Nov 2026).** The expense case PDF
(`src/lib/outstation/approvals/case-pdf.ts`) opens its page through the same `openSignedInPage`, with
four optional settings: its own address, its own fence, its own session name and revoke reason, and
the non-GET address prefixes the page stub lets through (the map's call to Google). A capture gives
none of them, so nothing above changed, and the export's address is on the list a capture refuses.
Account: `docs/approvals-rebuild-2026-11.md`, "Export PDF".

**What comes back.** The picture or video is stored like the sheets and PDFs: a `connector_files` row
(the kinds `png`, `mp4` and `webm` were added by `20261120111031`) and a link that only the same
person opens, for 7 days. ChatGPT shows the result in the **capture viewer** (`browser/viewer.ts`,
`ui://phoenix/capture-v1.html`). It is an MCP Apps view, because ChatGPT does not show a tool's own image
block. The picture goes out as an image block. The video goes in the result's `_meta` (`phoenix/video`)
when it is 5 MB or less. Base64 never goes in the text ChatGPT reads. The viewer fetches nothing from
outside. Change the page, and bump the version in its URI.

**Settings.** `PHOENIX_FFMPEG_PATH` gives ffmpeg's path (default `ffmpeg`, installed in the runner image
by the `Dockerfile`). `PHOENIX_CAPTURE_ORIGIN` overrides the loopback address. When ffmpeg is missing,
the video tool says so and the screenshot tool still works.

## Films (20 Nov 2026)

The owner asked for narrated films of Phoenix to brand the system, up to twenty minutes each. First an
at-a-glance overview, then one episode per module (Recruitment, Sales, and so on). His choices were
masked data (made-up names and numbers, safe to post), a voice-over with captions, and episodes up to
twenty minutes. **ChatGPT writes the script and calls the tool. Phoenix renders the film in the
background and returns a private link.** No one in Phoenix makes the film by hand.

- **`phoenix_make_film`** takes `{ title, language? (en|ar), tone?, viewport?, scenes[1..80] }`.
  Each scene is a **title** card (the Phoenix black ground, the heading, the narration read over it) or a
  **page** (a live Phoenix page opened read-only and scrolled while the narration is read). A scene
  has a heading, up to 1,500 characters of narration, and for a page its `path`. `still: true` holds the camera on the
  top of a page instead of scrolling it, when what the voice speaks of is there. `seconds` (3 to 180)
  is optional and sets how long the scene lasts at least. Before anything is queued, every page scene
  must name a page. Each `path` goes through the same capture fence as the screenshots (its refusal goes
  back to ChatGPT word for word). The whole film must fit in twenty minutes by a reading estimate
  (2.5 words a second in English, 2.1 in Arabic). The tool then returns at once with a job id.
- **`phoenix_film_status`** takes `{ job_id? }` (the latest film when left out) and says queued,
  rendering (scene N of M), failed (and why), or ready with the link, the length and the size.

**Where it renders.** A timer on the **worker** service (`films/worker.ts`, started from
`instrumentation.ts`) takes one queued film at a time every 20 seconds. It runs only in a production build,
on Railway (`RAILWAY_ENVIRONMENT_NAME` set), on a process that runs background jobs
(`PHOENIX_PROCESS_ROLE` worker, or unset). Never on the page server, and never on a laptop's `next dev`,
whose `.env.local` points at production. On start it logs one `[films]` line saying whether it started
and, if not, why. Each film is rendered as the person who asked, re-checked live first (still active,
same role, same `session_version`). A password change or a sign-out everywhere stops a queued film.
A film that has not ended in 75 minutes is stopped. A job left rendering for 90 minutes is marked failed.
Each person may have 3 films waiting at once.

**How it is made** (`films/render.ts`).
1. **Voice** (`films/narration.ts`). Every film is read by **Charon**, the Google voice the owner picked on
   15 Dec 2026 ("use voice 5 for the Phoenix films") after rejecting the OpenAI voices the films had until
   then, whose engine OpenAI shuts on 6 Jan 2027. There is no voice to choose. `src/lib/ai/gemini-speech.ts`
   asks the live model he heard, `gemini-3.8-live`, and tells it to say the narration word for word, in
   everyday Egyptian when the film is in Arabic. All of it is recorded before the browser opens, two scenes
   at a time.
   - **Each take is checked.** It is played back to a second line of the same Google model
     (`listenWithGemini`), which writes down what was said, and that is compared with the script. Three words
     or more in a row added or missing, and the scene is recorded again, three takes at most; then the closest
     one is used. On 15 Dec 2026, 17 of 18 takes were word for word and one said its last phrase twice. When
     nobody can listen, the takes are used unchecked. Never Groq's Whisper: its free plan answers 100 requests
     a day for the whole of Phoenix, the reps' spoken notes included, and one film would use them up.
   - **A line has ended at `generationComplete`**, when all the sound is in. `turnComplete` comes only once the
     speech would have been played, up to a minute later on a long scene.
   - **A take that fails** (a dropped connection, a busy minute) is tried again after 5 seconds, then after 30.
   - **One voice for the whole film.** If `gemini-3.8-live` still refuses, `gemini-4-live` (Charon too) records
     the whole film from the start. If neither answers, the film is made with captions only and the status
     says so.
   - **Every scene at one loudness** (-16 LUFS, `segmentArgs`): takes of the same voice were up to 7 dB apart.
   - **The key** is `GEMINI_API_KEY`, and the film is made on the **worker** service, so the worker needs its
     own reference to it. Without it, every film comes out with captions only.
2. **Pictures.** A page is filmed only once nothing on it is still loading (`pageIsReady`: no grey bar, no
   spinner and no part that says it is busy, three looks in a row). It gets 60 seconds, then one more opening
   and 60 more, and after that it is filmed as it is and the status names it. The worker answers its own pages
   with nothing remembered: on 15 Dec 2026 the home page took 34 seconds where 17 were allowed, and three pages
   of the first film were grey bars. A page that has stopped answering altogether (15 seconds without a word,
   `pageAnswers`) ends the film with its name in the message. Each scene is filmed in the capture browser behind the GET-only fence, at up to 14
   frames a second. Each frame is held until the next one (`frameConcatList`) and written at 24 frames a
   second.
3. **Captions.** The narration is cut into cues of two lines at most (90 characters), by sentence,
   then at commas, then between words. Each cue is on screen for its share of the spoken length, and the
   last one ends with the voice (`splitCaptionCues`).
4. **Masking** (`films/page-script.ts`, `MASK_CORE`). Before a page's own code runs, every text it
   shows is rewritten, and rewritten again whenever the page changes it:
   - **Names:** every name of two words or more that Phoenix holds (`connector_film_mask_names()`) is
     swapped for a made-up name in the same script, the same one every time. The list holds the **short**
     names of staff too (the nickname, and the first two words of a longer name). Until 15 Dec 2026 it held
     the full legal names alone, and the screens print the short ones, so 141 staff were on no list.
     `FILM_KEEP` holds what the customer list has that is no person: the company's own name and two labels.
   - **Emails:** swapped for `personNNNN@example.com`.
   - **Numbers:** every run of three digits or more becomes a made-up number that keeps its place. An amount
     grows by 15% to 65%, by how much depends on its size, and a percentage is bent around 100. So a ranking
     still runs from the top down and a target not met is not shown as met. How far the numbers move is drawn
     anew for every film and written nowhere. Phone numbers, national ids and codes get random digits. Until
     15 Dec 2026 every number did, and the first film ranked 40, 58, 22.
   - **Short numbers:** one or two digits change too when they are money, a percentage or a shortened amount
     (EGP 27, 81%, 3.4M), and so do the digits of an HR id (B-10). The sign is also looked for in the text
     beside the number, because a screen often prints "81" and "%" as two pieces. A short number was always
     kept until 15 Dec 2026, and the second film showed the company's real net payroll. That film was never sent.
   - **Initials:** the letters in the box beside a masked name become those of the made-up name. When the two
     are the same letters the box is left alone. Until 15 Dec 2026 it was written again, the script answered its
     own change for ever, and the film stood still on Employees.
   - Kept as they are: real dates and times, years (1900–2099), 100 (the top of a scale), a medicine's strength
     (500 mg), the 360 of Employee 360 and Customer 360, a plain short count (Room 12), and a leave balance in
     quarter days (17.5 used), which has to add up with the days beside it. A hyphen, a slash or a colon beside
     a number does not make it a date, so a range like 450-500 is masked.
   - **Pictures:** every picture, video and embedded document is blurred, except the logos in `/brand/` and
     drawn icons. The rule names what is safe, never what is private. The blur sits in
     `document.adoptedStyleSheets`: a style tag in the page's head is thrown away when the app redraws the
     page, and the first film then showed three staff faces.
   - **Not reached:** a chart drawn on a canvas and text inside a picture. The tool says so, so watch
     the film before posting it.
5. **The file.** One MP4 is stored like every connector file: a `connector_files` row, a link only
   the same signed-in person opens, for 7 days.

**Downloading a big file.** A film can run to hundreds of megabytes. The download route hands any file
over `CONNECTOR_STREAM_DIRECT_BYTES` (24 MB, `files.ts`) by a ten-minute signed storage address (a 303),
after the same owner and expiry checks, instead of streaming it through the server's memory. Smaller
files stream as before.

**What it changes.** A film queues one `connector_film_jobs` row (migration `20261120123519`) and, when
done, one file. It changes no business data, sends nothing and publishes nothing.

## The kill switch

To end every ChatGPT connection at once, run this on production:

```sql
update public.connector_oauth_tokens set revoked_at = now(), revoked_reason = 'owner' where revoked_at is null;
```

There are two other ways. Changing the password, or signing out everywhere, ends that person's
connection. Removing the connector in ChatGPT does too.

## Where it lives

| Piece | File |
| --- | --- |
| The MCP door | `app/api/mcp/route.ts` |
| Sign-in (discovery, registration, token, revoke) | `app/.well-known/oauth-*`, `app/api/connector/oauth/*` |
| The consent page | `app/connector/authorize/` |
| File downloads | `app/api/connector/files/[id]/route.ts` |
| OAuth service and store | `src/lib/chatgpt-connector/oauth.ts`, `oauth-store.ts` |
| The live account check | `src/lib/chatgpt-connector/identity.ts` |
| The MCP server, audit and limits | `src/lib/chatgpt-connector/server.ts` |
| The tools, module by module | `src/lib/chatgpt-connector/tools/` |
| The sheet and PDF tools | `src/lib/chatgpt-connector/files.ts` |
| Screenshots and videos (fence, session, browser, viewer) | `src/lib/chatgpt-connector/browser/`, `tools/screens.ts` |
| Films (script, masking, render, queue, worker) | `src/lib/chatgpt-connector/films/`, `tools/films.ts` |
| Tables | `supabase/migrations/20261117130928_chatgpt_connector_oauth.sql`, `20261120111031_chatgpt_connector_capture_file_kinds.sql`, `20261120123519_connector_film_jobs.sql` |
| Tests | `tests/chatgpt-connector-oauth.test.ts`, `tests/chatgpt-connector-tools.test.ts`, `tests/chatgpt-connector-capture.test.ts`, `tests/chatgpt-connector-films.test.ts` |

To add a tool, put it in the right `tools/<module>.ts` file and use `defineTool`. Assert the page's own
permission, narrow the rows with the page's scope helper, and return `{ summary, data }`. Never add a
tool that writes.
