import type { ClosingFilm } from "@/lib/sales/closing-film/film";

/** When each scene begins, in seconds. A line with fewer regions or no comparable month gets a shorter film. */
export type FilmTimes = { result: number; months: number | null; products: number; places: number; perRegion: number; close: number; end: number };

export function filmTimes(film: Pick<ClosingFilm, "growth" | "products" | "regions">): FilmTimes {
  const result = 3.6;
  const months = film.growth === null ? null : result + 5.4;
  const products = (months ?? result) + 5;
  // Long enough to read the ledger, and no still longer than three seconds.
  const places = Number((products + 4.5 + Math.min(6, film.products.length) * 0.2).toFixed(2));
  const perRegion = 0.75;
  const close = Number((places + 3.4 + film.regions.length * perRegion).toFixed(2));
  return { close, end: Number((close + 5).toFixed(2)), months, perRegion, places, products, result };
}
