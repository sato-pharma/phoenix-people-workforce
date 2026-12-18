/** The Phoenix record with every block in use. EVERY PERSON AND FIGURE HERE IS INVENTED. */
import { writeFileSync } from "node:fs";

import type { PhoenixRecord } from "@/lib/pdf/phoenix-record/document";
import { renderPhoenixRecordPdf } from "@/lib/pdf/phoenix-record/pdf";

const LINES = ["Line A", "Line B", "Line C"];
const joined = [4, 6, 3, 5, 2, 7, 4, 3, 6, 8, 5, 2];
const left = [null, null, 1, 2, 3, 2, 4, 5, 1, 2, 3, 1];
const total = (values: readonly (number | null)[]) => values.reduce<number>((sum, value) => sum + (value ?? 0), 0);

const record: PhoenixRecord = {
  title: "A sample team report",
  date: "1 January 2030",
  status: "Sample",
  readAt: "1 Jan 2030, 09:00 Cairo",
  preparedBy: "Human Resources",
  headline: { plain: "60 people at work,", accent: "18 of them in their first year." },
  lead: "This is a specimen. Every person and every figure in it is invented, to show how the blocks sit on the page.",
  opening: [
    {
      kind: "figures",
      items: [
        { value: "60", label: "People at work", note: "32 women and 28 men" },
        { value: "48", label: "In the three lines", note: "40 reps and 8 managers" },
        { value: String(total(joined)), label: "Joined this year", note: "All twelve months" },
        { value: "24", label: "Reviews due", note: "By 31 January" },
      ],
    },
    {
      kind: "register",
      heading: "Read these first",
      actionLabel: "Next",
      items: [
        { title: "Six reviews are due this week", text: "Two in **each line**. All of them have a manager named.", action: "Book them before **7 January**." },
        { title: "August lost more people than it gained", text: "**5 left** and 3 joined. May was the only other month that ended smaller.", action: "Read chapter 02 before planning the summer." },
      ],
    },
  ],
  chapters: [
    {
      title: "Where people work",
      lead: "The three lines are close in size.",
      blocks: [
        {
          kind: "table",
          heading: "People at work, by line",
          columns: [
            { head: "Line", kind: "strong" },
            { head: "People", width: 20, kind: "number" },
            { head: "Relative size", width: 52 },
            { head: "Managers", width: 24, kind: "number" },
          ],
          rows: [
            ["Line A", "17", { bar: 1, lit: true }, "3"],
            ["Line B", "16", { bar: 16 / 17 }, "3"],
            ["Line C", "15", { bar: 15 / 17 }, "2"],
            ["Office", "12", { bar: 12 / 17 }, "4"],
          ],
          total: ["Everyone", "60", "", "12"],
          caption: "The largest line is in orange.",
        },
      ],
    },
    {
      title: "Who came and who left",
      blocks: [
        {
          kind: "columns",
          heading: "Joiners and leavers, month by month",
          series: ["Joined", "Left"],
          points: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map((label, index) => ({
            label,
            values: [joined[index], left[index]] as const,
          })),
          caption: `**${total(joined)}** joined and **${total(left)}** left. Each mark is one person.`,
        },
        { kind: "note", label: "Read with care", text: "Leavers were not recorded before March. A dash means no record, not nobody." },
      ],
    },
    {
      title: "Whose review is due",
      lead: "24 people, earliest first.",
      blocks: [
        { kind: "facts", items: [{ label: "Covers", value: "January 2030" }, { label: "Owner", value: "Each line manager" }, { label: "Closes", value: "31 January 2030" }] },
        {
          kind: "table",
          heading: "Review list",
          columns: [{ head: "Name", kind: "strong" }, { head: "Line", width: 40 }, { head: "Due", width: 36 }, { head: "Days left", width: 22, kind: "number" }],
          rows: Array.from({ length: 24 }, (_, index) => [
            { text: index === 4 ? "موظف تجريبي" : `Sample Person ${index + 1}`, detail: index % 9 === 3 ? "Sample job title" : undefined },
            LINES[index % 3],
            `${index + 2} Jan 2030`,
            { text: String(index + 1), key: index < 6 },
          ]),
          caption: "The six in orange are due this week.",
        },
      ],
    },
    {
      title: "How this was counted",
      blocks: [{ kind: "list", items: ["**People at work** are invented.", "**Joined** and **left** are invented too, and add up to the totals above."] }],
    },
  ],
};

const { pdf, pages } = await renderPhoenixRecordPdf(record);
writeFileSync(process.argv[2] ?? "phoenix-record-specimen.pdf", pdf);
console.log(`${pages} pages`);
