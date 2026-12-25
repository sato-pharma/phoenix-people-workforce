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

A component that must know asks `useSeason()`. Do not read the clock anywhere else.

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
