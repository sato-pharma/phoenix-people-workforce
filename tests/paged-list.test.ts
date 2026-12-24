import assert from "node:assert/strict";
import { pageToShow } from "../src/components/ui/use-paged-list.ts";

export function runPagedListTests() {
  const rows = Array.from({ length: 120 }, (_, id) => ({ id }));

  assert.equal(pageToShow({ belongsTo: rows, page: 0 }, rows, rows.length, 50), 0, "a list opens at its first page");
  assert.equal(
    pageToShow({ belongsTo: rows, page: 2 }, [...rows], rows.length, 50),
    2,
    "🔴 a new array of the same rows is the same list: Brick Coverage rebuilds it on every render, and Next never left page 1",
  );
  assert.equal(pageToShow({ belongsTo: rows, page: 2 }, [...rows].reverse(), rows.length, 50), 0, "a new sort opens at page 1");
  assert.equal(pageToShow({ belongsTo: rows, page: 2 }, rows.slice(0, 60), 60, 50), 0, "a search opens at page 1");
  assert.equal(
    pageToShow({ belongsTo: "pending|", page: 2 }, "pending|", 60, 50),
    1,
    "a decision that empties the last page shows the page before it, never a blank one",
  );
  assert.equal(pageToShow({ belongsTo: "pending|", page: 2 }, "ready|", 120, 50), 0, "another filter opens at page 1");
  assert.equal(pageToShow({ belongsTo: rows, page: 0 }, [], 0, 50), 0, "an empty list has one page");
  assert.equal(pageToShow({ belongsTo: "all", page: 0 }, "cns", 86, 10, 43), 4, "a link that names one rep opens on that rep's page");
  assert.equal(pageToShow({ belongsTo: "all", page: 0 }, "cns", 86, 10, -1), 0, "a rep who is not on this list opens it at page 1");
  assert.equal(pageToShow({ belongsTo: "cns", page: 6 }, "cns", 86, 10, 43), 6, "and the reader can still turn away from it");
}
