# The Christmas dress, until 10 January 2027

The owner asked for it on 25 December 2026: red then green, gold balls in a row, a tree with 2027 on it and a little snow, "from
the login screen and until employee portal and admin portal and everything everywhere", then "we don't have to build from
scratch. The current, and we can edit". And: "you will remove it automatic without me saying to you on … 10 JAN 27".

## How it ends

`src/lib/theme/season.ts` holds the dates. The end is `2027-01-10T00:00:00+02:00`, the first moment of the tenth in Cairo.

- The server asks on every page (`app/layout.tsx`) and writes one attribute, `data-season="christmas"`, on `<html>`.
- A page left open over that midnight takes the attribute off by itself (`src/components/layout/season-provider.tsx`).
- With the attribute gone nothing of it is drawn or fetched. No deploy, no job and no person is needed.
- It does not come back the next Christmas: that is his to ask for (new dates in `season.ts`, and a new year on the tree).

Offers, joining forms, shared reports, printed pages and the public pages never wear it (`PLAIN_PATHS`).

## Where each part lives

| Part | File |
| --- | --- |
| Colours, gold balls on the bars, the tree in the menus, the snow | `src/styles/season-christmas.css` |
| The sign-in hall: his tree and gifts, the 2027 tree, the balls, the crimson button | the end of `src/components/auth/auth-poster.module.css` |
| The phoenix in Papa Noel's hat, beard and green shirt | `wearing()` in `src/lib/ui/living-phoenix-figures.ts` |
| The hat's ball and the beard swinging after his head | `swingAfter` and `poseWorn` in `src/lib/ui/living-phoenix-pose.ts` |
| The admin menu's logo with the hat | `CHRISTMAS_MENU_LOGO`, in `src/components/layout/sidebar.tsx`; the folded menu keeps his wings |
| Pictures | `public/brand/season/` |
| Everybody's photo in the hat and the green jumper | `src/lib/employees/season-photos.ts` and `dressedPhotoFor` in `src/lib/employees/employee-photo.ts` |

A component that must know asks `useSeason()`. Do not read the clock anywhere else.

The green of a ticked box or a radio is written inside `@layer components`, the layer `app/globals.css` draws its orange in.
An `!important` in a layer beats one outside every layer, so written outside, the green lost and every tick stayed orange
(found on Notification Settings, 26 December 2026).

## The colours, and why buttons are green

Orange words and lines are crimson, orange edges are gold, menus and table heads are fir green, the admin bar is crimson. An
orange **button** is fir green, never red: a red button in Phoenix means "delete". Status colours, the delete red and the approve
green are as they were. A map keeps its real colours and paper keeps everything.

## The phoenix's clothes

All of it is made from the owner's own pictures (153 to 167) by the scripts beside them in
`F:\Phoenix Workforce\Phoenix Bird Pictures`:

- `noel_cut.py <cuts>` cuts the hat and the shirt; `noel_wear.py <repo> <cuts> desk|phone` dresses each bird;
- `noel_hall.py <repo>` makes the hall, the trees, the balls and the snow; `noel_menu.py <repo> <preview>` the menu logo.

Each bird has three files. The still picture has him whole. The row of heads has **four**, the one eye to eye first, without what
hangs from them. The `-wear` file has what swings, one row a piece (the hat's tail and ball, then the beard), one paper a head.
A piece turns round the point it hangs from (`hangs`) by an angle that grows away from it (`holds`): zero where it is fastened,
so there is no seam. The hat's tail passes behind the two heads that face the person and in front of the two that look away.

"When he moves, it moves": only a **change** in the head's speed sets a piece swinging, and it settles by itself.

Pinned by `tests/season-christmas.test.ts` and `tests/living-phoenix.test.ts`.

## Everybody's photo

"All the photos of people, all of them … a decoration on the profile photo" (25 Dec 2026), then: "every image must be tailored
… not one template … each photo fit for the person in it", no full beard, "the small Douglas", and snow behind them.

- **The photo a person sent is never touched.** The dressed picture is a second file in the same private bucket, in the folder
  `season-christmas-2026`, named by the person and by the photo it was made from. Put up a new photo and it is shown as it is:
  no picture was made from it. Remove the photo and its picture is never asked for.
- **An address asks for it** with `wear=christmas`; the route gives it only while the season lasts, and only to who may see the
  photo itself. Whatever does not ask gets the photo: the insurer's file, the milestone cards and their framing box, and the two
  places a photo is changed (My profile, and Profile photo on an employee's record).
- **How each one is made**, on the laptop, no photo sent anywhere: his face, hair, scarf, clothes and hands are told apart; his own
  clothes become the green knit with their own folds, laid on his own shoulders; the hat is measured on his own head and leans
  with it; a man gets the small white Douglas on his own mouth; a scarf stays the scarf it is; a plain studio wall becomes the
  winter evening and a real place keeps its place, with snow in it. Every picture was looked at by eye.
- The pictures of the hat, the Douglas, the jumper, the evening and the snow are the owner's (177 to 187).

## Everybody's own card

"Make a button in the system … to export a Christmas card with their photos and New Year decoration and uniform and Sato logo and
Phoenix logo … premium polish, .jpg and .pdf export" (26 Dec 2026).

- **The thought:** his tree is full of gold balls, and one gold frame hangs among them. The person's photo is in it.
- **Where it opens:** the tree in the admin top bar, "My Christmas card" in both account menus, and one line on the portal's home
  until this browser has saved the card. All of them ask `useSeason()` or `seasonNow`, so they go on 10 January with the rest.
  A page that draws that line calls `void christmasCardSaved()` first of all: asked later, Next refuses the cookie of a person
  who has already left, and files it as an error.
- **It is only ever your own.** `GET /api/christmas-card?format=jpg|pdf` draws the card of the person signed in; nothing in the
  address names anybody. It writes nothing, and after the season it answers 410.
- **What is on it:** the photo in the hat and the jumper; a photo put up after Christmas has no such copy, so it is shown as it
  is; with no photo the phoenix stands in the frame. A wide photo is cut round the hat (`hatFocus`). A long name is drawn smaller.
- **The files:** a picture of 1800 by 2700, and one page of 10 by 15 cm, both from `src/lib/christmas-card/card.ts` through the one
  Chromium helper. The scene, the gold 2027 and the bird are his own pictures, put together by `noel_card.py`,
  `noel_card_2027.py` and `noel_card_bird.py` beside them. A new scene means a new `card-scene.webp` and a new `CARD_OPENING`.

Pinned by `tests/christmas-card.test.ts`.
