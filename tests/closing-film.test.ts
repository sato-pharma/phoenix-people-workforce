import assert from "node:assert/strict";

import { filmDressFor } from "../scripts/closing-film/dress.ts";
import { filmHtml } from "../scripts/closing-film/stage.ts";
import { filmTimes } from "../scripts/closing-film/times.ts";
import { buildClosingFilm, ClosingFilmRefused, FILM_LINES } from "../src/lib/sales/closing-film/film.ts";

// A film is forwarded and kept, so it may only ever say what was PUBLISHED. These hold the refusals, the
// months it may be compared with, and that every figure on screen is the closing's own.

type Input = Parameters<typeof buildClosingFilm>[0];

const region = (regionCode: string, label: string, salesValue: number, targetValue: number | null) => ({ label, regionCode, salesValue, targetValue });
const area = (areaCode: string, regionCode: string, salesValue: number) => ({ areaCode, regionCode, salesValue });

function input(change: { review?: Record<string, unknown>; published?: Input["published"]; line?: string; regionOf?: Input["regionOf"] } = {}): Input {
  return {
    line: change.line ?? "CNS",
    period: "2026-11",
    placeOf: (code) => (code === "A9" ? null : [31.2, 30.1]),
    published: change.published ?? [
      { period: "2026-11", publishedAt: "2026-12-09T22:30:00Z", sales: 1000 },
      { period: "2026-10", publishedAt: "2026-11-10T10:00:00Z", sales: 800 },
      { period: "2026-09", publishedAt: "2026-10-10T10:00:00Z", sales: 900 },
      { period: "2026-08", publishedAt: "2026-09-10T10:00:00Z", sales: 700 },
    ],
    regionOf: change.regionOf ?? ((code) => ({ A1: "R1", A2: "R2", A3: "R2" })[code] ?? null),
    review: {
      areas: [area("A1", "R1", 500), area("A9", "R1", 100), area("A2", "R2", 400), area("A3", "R2", 0)],
      families: [{ family: "Tebofortin", salesValue: 250 }, { family: "Dopaminict", salesValue: 750 }, { family: "Quiet", salesValue: 0 }],
      line: "CNS",
      months: ["2026-08", "2026-09", "2026-10", "2026-11"],
      period: "2026-11",
      // August now reads 650, and was published at 700.
      productValueByMonth: [{ perMonth: [650, 900, 500, 1000] }, { perMonth: [null, null, 300, null] }],
      regions: [region("R2", "Delta <2>", 400, null), region("R1", "Giza", 600, 1200)],
      totals: { salesValue: 1000, targetValue: 1250 },
      ...change.review,
    } as unknown as Input["review"],
  };
}

const refuses = (change: Parameters<typeof input>[0], words: RegExp) =>
  assert.throws(() => buildClosingFilm(input(change)), (error: unknown) => error instanceof ClosingFilmRefused && words.test(error.message), `${words}`);

export function runClosingFilmTests() {
  const film = buildClosingFilm(input());

  // 1. The closing's own figures, and the Cairo day it was published (22:30 UTC is already the 10th).
  assert.equal(film.achievement, 0.8);
  assert.equal(film.publishedOn, "10 December 2026");
  assert.deepEqual(film.products.map((product) => [product.name, product.share]), [["Dopaminect", 0.75], ["Tebofortin", 0.25]]);

  // 2. The months stop at the first that no longer reads what was published, never skip over it.
  assert.deepEqual(film.months.map((month) => [month.month, month.sales]), [["September", 900], ["October", 800], ["November", 1000]]);
  assert.equal(film.growth?.toFixed(2), "0.25");
  const alone = buildClosingFilm(input({ published: [{ period: "2026-11", publishedAt: "2026-12-10T10:00:00Z", sales: 1000 }, { period: "2026-10", publishedAt: "2026-11-10T10:00:00Z", sales: 790 }] }));
  assert.equal(alone.growth, null);
  assert.equal(alone.months.length, 1);

  // 3. A region with no target says so and goes last; an area with no pin or no sales is never drawn at a guess.
  assert.deepEqual(film.regions.map((one) => [one.name, one.achievement, one.places.length]), [["Giza", 0.5, 1], ["Delta <2>", null, 1]]);

  // 4. What it refuses to make.
  refuses({ published: [] }, /not published/);
  refuses({ review: { line: "Pedia" } }, /answered with Pedia/);
  refuses({ review: { period: "2026-10" } }, /answered with CNS 2026-10/);
  refuses({ review: { totals: { salesValue: 1000, targetValue: null } } }, /no target/);
  refuses({ review: { totals: { salesValue: 0, targetValue: 1250 } } }, /no sales/);
  refuses({ published: [{ period: "2026-11", publishedAt: "2026-12-10T10:00:00Z", sales: 1002 }] }, /published at 1002 EGP/);
  refuses({ review: { regions: [region("R1", "Giza", 600, 1200)] } }, /regions of CNS November 2026 add up to 600/);
  refuses({ review: { families: [{ family: "Tebofortin", salesValue: 990 }] } }, /products of CNS November 2026 add up to 990/);

  // The closing falls back to plain geography when the organogram cannot be read, and the total still adds up.
  refuses({ regionOf: (code) => (code === "A2" ? "R9" : null) }, /without the month's own regions/);
  refuses({ review: { regions: [region("R2", "R2", 400, null), region("R1", "Giza", 600, 1200)] } }, /without the month's own regions/);

  // 5. On screen: every figure, names escaped, nothing read from outside the film's own folder, nothing cut short.
  for (const { label } of FILM_LINES) {
    const html = filmHtml({ ...film, line: label }, filmDressFor(label));
    for (const said of ["80.0%", "+25.0%", "against October", "Short by", "Delta &lt;2&gt;", "No target", "Monthly Closing published on 10 December 2026", "Boundaries: OCHA and CAPMAS"]) {
      assert.ok(html.includes(said), `${label}: "${said}" is not in the film`);
    }
    assert.doesNotMatch(html, /Delta <2>/);
    assert.doesNotMatch(html.replaceAll("http://www.w3.org/2000/svg", ""), /https?:\/\//);
    assert.doesNotMatch(html, /…|text-overflow|border-radius|\bunits?\b/i);
    // The rolled figure comes to rest on the published digits.
    const rest = [...html.matchAll(/<u data-turns="\d+">(?:<s>\d<\/s>)*<s>(\d)<\/s><\/u>/g)].map((match) => match[1]).join("");
    assert.equal(rest, "1000");
  }

  // 6. With no month to compare, that scene is left out and the film is shorter by exactly it.
  const html = filmHtml(alone, filmDressFor("CNS"));
  assert.doesNotMatch(html, /id="months"|against /);
  assert.ok(filmTimes(alone).end < filmTimes(film).end);
}
