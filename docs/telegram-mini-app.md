# The Telegram Mini App: Requests

A small Phoenix screen inside Telegram, opened by the **Requests** button beside the message box in the chat with
the Phoenix bot. Two halves, one page (`/telegram-app`):

| Half | Since | Who sees it |
| --- | --- | --- |
| Decide the leave and excuses waiting for you | 15 Dec 2026 | Whoever decides them |
| Ask for your own leave or excuse, and see where the last five requests stand | 24 Dec 2026 ("Build item 130") | Everyone whose Telegram is connected |

Whoever has something waiting sees it first; everyone else sees their own half first.

## What a person can do

- Press **Requests**, or type `/leave`, `/excuse`, or the plain word ("leave", "vacation", "اجازة", "اذن"). The bot
  answers with a button that opens that form. Nothing is ever filed from a sentence.
- **Leave:** Annual, Sick, Other, Compensatory Day; full day, AM or PM; the days tapped on a month; a note; the
  medical documents or the event photo. Before sending, the form says when the request will be filed as Emergency,
  when it is past 10:00 and will be unpaid, and when it is more than the balance left.
- **Excuse:** morning or afternoon and the day. Shown only to people whose job has excuses.
- The answer comes back in the same chat, as every leave decision already does.
- A request sent back for changes opens in Phoenix: editing one is not offered here.

## Security

- No Phoenix session. Every call carries Telegram's signed `initData`, checked against the bot's key and refused
  after an hour; the Telegram user must be ONE connected private chat with an active, non-test account.
- Nothing in the body can name another employee. The request is filed through the website's own
  `createVacationRequest` / `createExcuseRequest` as that person (`source: "session"`, so module locks apply).
- A file goes to a slot minted under that person's HR ID (`/api/telegram/mini-app/upload-url`), and the request
  accepts no other slot. Every slot named is cleared once the person is known, whether the request was filed or
  refused. What the page filled and never sent (a later photo failed, a refusal before that point, Back, the window
  closed) it gives back through `/api/telegram/mini-app/discard-uploads`. A phone that dies half way can still leave
  one behind, as the website's large files can; the folder is private and nothing opens it.
- "Not sent" is said only when nothing was sent. When Phoenix cannot tell, the screen says so and Back reads the last
  requests again, because a second excuse would be spent for good.
- 120 calls a minute per address, before any read (an office shares one); 12 requests, 24 uploads and 24 clean-ups a
  minute per person.
- The log keeps the kind and the outcome, never the days, the type, the note or the chat.

## The button and the commands

`ensureTelegramMiniAppMenuButton()` (`src/lib/notifications/telegram.ts`) puts the button's words, its address and
the bot's commands right, once per process, and only on the server the webhook is registered to. It runs on the first
one-tap notice, on the first `/leave`, and whenever the page is opened, so a new wording needs no hand step.

## Code

`src/lib/notifications/telegram-mini-app/`: `init-data.ts` (who opened it), `service.ts` (deciding), `ask.ts` (asking,
every read injected), `ask-server.ts` (the live reads and writes), `ask-words.ts` (what counts as asking in the chat).
Routes under `app/api/telegram/mini-app/`: `home`, `ask`, `upload-url`, `discard-uploads`, `approvals`, `decide`. Screen:
`src/components/telegram-mini-app/`. Tests: `tests/telegram-ask.test.ts`, `tests/telegram-mini-app.test.ts`.
