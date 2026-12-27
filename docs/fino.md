# Fino (فينو)

Fino is the phoenix who stands at the foot of the screen. A person presses the bird, asks a question in Arabic or English,
and gets the answer from their own data. The owner asked for it on 27 December 2026: a live assistant on each account's own
data, free, with no AI. He was put live for the owner's account first.

## What he answers

`src/lib/fino/questions.ts` is the whole list. Every question names the page it is answered from, and
`src/lib/fino/service.ts` asks that page's OWN function, as the signed-in person. Fino works out no figure and holds no
rule of any module. `SOURCES[id].may` is the same gate the page asks, and it is asked twice: once to build the list, and
again before every answer, so a question asked by hand gives nothing more.

A person's name typed in the box opens their card (`@<HR ID>`), for somebody the viewer's employee directory already shows.

A question he has no answer to is kept only when the person presses Enter on it, thirty a day at most. That list
(`fino_missed_questions`) is where the next questions come from.

## Adding a question, or a seat

1. Add the line to `FINO_QUESTIONS`: both languages, the page, its address, and the other words that find it.
2. Add its `SOURCES` entry: the page's own gate in `may`, the page's own loader in `answer`. A failed read throws.
3. Write the answer in `answers.ts` as a pure function, both languages, and say in words what could not be read.
4. For a new seat, widen `finoIsOnFor` (`src/lib/fino/access.ts`) once its questions are built and the owner names it.
   The drawing holds the questions of all 17 jobs (`output/one-box-drawing/questions-by-job.md`, not in git).

## The morning news

`fino_people` keeps one row a person: the figures of the last day they came (ids and counts, no name and no amount). The
first opening of a day reads the figures again and compares. A page that is slow or fails is NAMED as not read and keeps
its old figure, so it is never compared as a zero and he never says that nothing changed over it. If no page answered, the
day is not kept and the next opening asks again. A kept line is given back only while the person may open its question. The very first day has nothing to compare, so the news starts the day after.

## How he stands and moves

`src/lib/fino/place.ts` is pure: where he stands, and where his words, his news and his box go beside him, for every
screen. He can be carried with the mouse or a finger. He is always on the ground: let go in the air he falls, and he is
upset about it. Only left and right are remembered, in that browser (`fino.place.v1`). The arrow keys move him too, and
"Put Fino back in his corner" is in his box.

He starts only after the page has loaded and is idle. If anything of his fails, he is not there and the page is untouched.
With less movement asked for in the system settings he stands still. He is never on another person's screen (View as Seat,
a test account).

## His drawings

`public/fino/art`: `h-*` are heads, `p-b_*` whole bodies, `p-n_*` bodies without the head, `fire-*` the words in fire. The
browser keeps them for a year, so a changed drawing goes in under a NEW name, and `tests/fino.test.ts` refuses a drawing
the engine asks for and the folder does not hold. The owner's own pictures and every prompt are in
`F:\Phoenix Workforce\Phoenix Bird Pictures`, from number 230 on.
