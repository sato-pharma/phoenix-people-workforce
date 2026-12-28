# Training courses: the video, the assessment, the certificate

Owner, 27 December 2026. Everybody who joins from **1 January 2027**, in the field or in the office, watches the
pharmacovigilance video (25 minutes, made by the QPPV) and passes its assessment **within the first month**. It is built inside
Phoenix: no separate learning system. Later courses (Phoenix's own guides, product knowledge by product and line, selling
skills) come only on his word, each as one more entry in `src/lib/training-courses/course.ts` on the same tables.

## What the person does

Page **My Training** (`/employee-portals/my-training`), in the menu only of people the course is for: by the
day they joined (`takesCourse`), or because the owner put them on it by name (`named.ts`, remembered for five minutes).

1. Three parts, in order: 8:46, 7:21 and 9:15. Each stops and goes on where it was left, on any device.
2. After the third, the assessment opens: true or false, marked on the server, pass mark 80% (the AEGIS mark), taken again as
   often as needed. Every attempt is kept with the paper as it was asked.
3. A pass goes on the person's training record and earns the "Training passed" badge: its public page is the certificate.

## What counts as watched

`src/lib/training-courses/watching.ts`, read by the browser and the server alike.

- Only a second played at **normal speed** counts. The player has no speed button; a browser that plays faster is recorded
  and those seconds have to be played again.
- A skip is recorded and leaves a hole. The part is finished only when all of it was watched, but for three seconds.
- The video stops when the person looks at another page.
- The browser sends what was played every ten seconds. The server never credits more seconds than have passed since it last
  heard from that person on that part, plus five.
- Kept per part: plays, skips, seconds skipped, seconds played fast, the top speed, and a line for each press
  (`training_watch_events`).

## Who is told

On the bell, on Telegram and by email with a zebra table. One email a notice, to the person, everybody else in copy.

| When | The person | The QPPV | Super Admin and HR Resourcing | The managers |
| --- | --- | --- | --- | --- |
| The video is finished | yes | yes | yes | |
| Each assessment, with its score | yes | yes | yes | |
| A reminder | yes | | | yes |
| The month is over and it is not finished | daily reminder | | once: start a written warning | daily reminder |

**Reminders** (`reminders.ts`, run at 10:06, 14:06 and 18:06 Cairo by `/api/cron/training-reminders`): once a week from the
first day; once a day in the last week of the month; three times a day in its last three days; once a day after it. Copied up
the line to the National Sales Manager; an office seat's go to the manager and that manager's manager. Never to the CEO.
The email names nobody as its subject, because one that does also copies that person's direct manager, whoever it is.

**The salary is never held** for an unfinished training: Labour Law 14 of 2025, Article 108. The owner chose the written warning.

**The month** starts on the day the person joined and ends the day before the same date of the next month. A record opened late
still gives seven days.

## The questions

They live **only in the database** (`training_questions`): this repository is public. The assessment opens once five are in;
until then nobody sees the others, and whoever finished the video is not reminded. A question is changed by setting the old
row's `is_active` to false and adding a new one; past attempts keep the paper they had.

## The video files

Private bucket `training-videos`, `pv-introduction/part-N.mp4`, opened by a signed address that lives two hours. The lengths in
`course.ts` are the files' own: a new file needs its new length there, or nobody can finish the part.

## Who reads the record

The QPPV by HR ID on **PV Training Evidence**; the Super Admin and the HR seats on **Badges** (`/admin/training-passes`). The
page **My Training** opens for them as a new joiner sees it, and saves nothing.

## AEGIS

A pass is filed in AEGIS, the quality system, as a training held outside it, with its score. AEGIS only reads: its nightly run
pulls `GET /api/integrations/aegis/training` on the staff feed's own token (`docs/aegis-staff-feed.md`), and nothing here ever
writes there. The feed carries the pass and the certificate's address, never a question, an answer or how it was watched.

Pinned by `tests/training-courses.test.ts`.
