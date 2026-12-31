import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { brickNeighbours, fairShareList, shareRange, suggestFairShare, type FairShareArea, type FairShareBrick } from "@/lib/territory-management/fair-share";

import { stripComments } from "./support/comment-strip.ts";

/**
 * Item 221 of the free integrations (25 Dec 2026): bricks that could change area so each area holds a fair share.
 * 🔴 It suggests and moves nothing; a vacant area is never in it (the reference-list golden rule); AM, PM and pharmacies
 * are never one sum; an area is never broken apart.
 */
const STEP = 0.05; // About 5 km.

const brick = (brickId: string, areaCode: string, row: number, column: number, pm: number): FairShareBrick => ({
  areaCode,
  brickId,
  brickName: `Brick ${brickId}`,
  counts: { AM: pm * 2, PM: pm, Pharmacy: 1 },
  lat: 30 + row * STEP,
  lng: 31 + column * STEP,
});
const area = (areaCode: string, vacant = false): FairShareArea => ({ areaCode, areaName: `Area ${areaCode}`, vacant });

export function runTerritoryFairShareTests() {
  // A row of six bricks: four belong to a crowded area, two to a light one beside it.
  const row = [brick("1", "A", 0, 0, 30), brick("2", "A", 0, 1, 20), brick("3", "A", 0, 2, 20), brick("4", "A", 0, 3, 20), brick("5", "B", 0, 4, 10), brick("6", "B", 0, 5, 20)];
  assert.deepEqual(brickNeighbours(row)[1].sort(), [0, 2], "a brick stands beside the next one, never past it");
  const answer = suggestFairShare({ areas: [area("A"), area("B")], bricks: row, list: "PM" });
  assert.deepEqual(answer.moves.map((move) => [move.brickName, move.fromArea, move.toArea]), [["Brick 4", "Area A", "Area B"]], "the brick at the border crosses, and no other");
  assert.deepEqual([shareRange(answer.areas, "before", "PM"), shareRange(answer.areas, "after", "PM")], [{ largest: 90, smallest: 30 }, { largest: 70, smallest: 50 }]);
  const sum = (when: "after" | "before", list: "AM" | "PM" | "Pharmacy") => answer.areas.reduce((total, entry) => total + entry[when][list], 0);
  for (const list of ["AM", "PM", "Pharmacy"] as const) assert.equal(sum("after", list), sum("before", list), `no ${list} customer is lost or made`);
  assert.deepEqual(suggestFairShare({ areas: [area("B"), area("A")], bricks: [...row].reverse(), list: "PM" }).moves, answer.moves, "the same areas always get the same answer");

  // 🔴 A vacant area gives nothing and takes nothing, and is named.
  const withVacant = suggestFairShare({ areas: [area("A"), area("B", true)], bricks: row, list: "PM" });
  assert.deepEqual([withVacant.moves, withVacant.leftOut, withVacant.areas.map((entry) => entry.areaCode)], [[], ["Area B"], ["A"]]);

  // 🔴 A crossing that would cut the giving area in two is refused, however fair its figures.
// Brick 2 joins 1 to 3 and is the only one beside area B, so it is the one that would level the two.
  const chain = [brick("1", "A", -0.3, 0, 40), brick("2", "A", 0, 1, 20), brick("3", "A", -0.3, 2, 30), brick("4", "B", 1, 1, 10)];
  assert.deepEqual(brickNeighbours(chain), [[1], [0, 2, 3], [1], [1]]);
  assert.deepEqual(suggestFairShare({ areas: [area("A"), area("B")], bricks: chain, list: "PM" }).moves, [], "the middle brick holds the area together");

  // An area keeps its main brick, and an even line is left alone.
  assert.ok(!answer.moves.some((move) => move.brickId === "1"));
  assert.deepEqual(suggestFairShare({ areas: [area("A"), area("B")], bricks: [brick("1", "A", 0, 0, 10), brick("2", "B", 0, 1, 10)], list: "PM" }).moves, []);
  assert.deepEqual([fairShareList("AM"), fairShareList("Pharmacy"), fairShareList("everything"), fairShareList(null)], ["AM", "Pharmacy", "PM", "PM"]);

  // It writes nothing, and only the Super Admin asks.
  const route = stripComments(readFileSync("app/api/territory-management/fair-share/route.ts", "utf8"));
  assert.deepEqual([...route.matchAll(/export (?:async )?function (\w+)/g)].map((match) => match[1]), ["GET"]);
  assert.ok(route.indexOf('access.role !== "Super Admin"') > 0 && route.indexOf('access.role !== "Super Admin"') < route.indexOf("loadFairShare("));
  const server = stripComments(readFileSync("src/lib/territory-management/fair-share-server.ts", "utf8"));
  assert.ok(!/\.(?:insert|update|upsert|delete|rpc)\(/.test(server), "the suggestion reads and never writes");
}
