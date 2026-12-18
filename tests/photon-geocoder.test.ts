import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { EGYPT_BBOX, photonGeocodePlace, photonSearchUrl, pickPhotonPlace } from "../src/lib/geocoding/photon.ts";

import { stripComments } from "./support/comment-strip.ts";

/**
 * Photon, the free OpenStreetMap geocoder (owner, 15 Dec 2026: "Photon geocoder"). It is the outstation
 * destination map's last backup after Google, and nothing else's: only a place-level answer inside Egypt is
 * taken, a failure is null and never a throw, and the paths whose pins move money or territory never call it.
 */
export async function runPhotonGeocoderTests(): Promise<void> {
  const town = { geometry: { coordinates: [30.84, 27.73] as [number, number] }, properties: { osm_key: "place", osm_value: "town", countrycode: "EG" } };
  const shop = { geometry: { coordinates: [31.2, 30.0] as [number, number] }, properties: { osm_key: "shop", osm_value: "pharmacy", countrycode: "EG" } };
  const abroad = { geometry: { coordinates: [35.5, 33.9] as [number, number] }, properties: { osm_key: "place", osm_value: "city", countrycode: "LB" } };
  const outsideBox = { geometry: { coordinates: [40, 20] as [number, number] }, properties: { osm_key: "place", osm_value: "city" } };

  assert.deepEqual(pickPhotonPlace([town]), { lat: 27.73, lng: 30.84 }, "Mallawi, a town in Egypt, is taken as [lat, lng] from Photon's [lng, lat]");
  assert.deepEqual(pickPhotonPlace([shop, abroad, outsideBox, town]), { lat: 27.73, lng: 30.84 }, "a shop that shares the name, a place abroad and a point outside Egypt are passed over for the town");
  assert.equal(pickPhotonPlace([shop]), null, "a shop is never a destination's pin");
  assert.equal(pickPhotonPlace([abroad]), null, "an answer in another country is refused");
  assert.equal(pickPhotonPlace([outsideBox]), null, "an answer outside Egypt's box is refused even with no country code");
  assert.equal(pickPhotonPlace([{ geometry: {}, properties: { osm_key: "place" } }]), null, "an answer with no point is skipped");
  assert.equal(pickPhotonPlace([]), null);

  const url = new URL(photonSearchUrl("Mallawi"));
  assert.equal(url.origin + url.pathname, "https://photon.komoot.io/api/");
  assert.equal(url.searchParams.get("q"), "Mallawi");
  assert.equal(url.searchParams.get("bbox"), EGYPT_BBOX.join(","), "the search is held to Egypt's box");
  assert.equal(url.searchParams.get("limit"), "5", "a few answers, never a bulk request");

  let asked = 0;
  const answering = (async () => {
    asked += 1;
    return new Response(JSON.stringify({ features: [town] }), { status: 200 });
  }) as unknown as typeof fetch;
  assert.deepEqual(await photonGeocodePlace("Mallawi", answering), { lat: 27.73, lng: 30.84 });
  assert.equal(await photonGeocodePlace("   ", answering), null, "an empty name asks nothing");
  assert.equal(asked, 1, "and the server was not asked for it");
  const down = (async () => new Response("busy", { status: 503 })) as unknown as typeof fetch;
  assert.equal(await photonGeocodePlace("Mallawi", down), null, "a server that answers an error leaves the caller where it was");
  const broken = (async () => {
    throw new Error("network");
  }) as unknown as typeof fetch;
  assert.equal(await photonGeocodePlace("Mallawi", broken), null, "a network failure is null, never a throw");

  // Display only: the destination map asks it after Google, and the money and territory paths never do.
  const destination = stripComments(readFileSync("src/lib/outstation/destination-geocode.ts", "utf8"));
  assert.match(destination, /photonGeocodePlace\(entry\.key\)/, "the outstation destination map asks Photon for what Google could not place");
  assert.match(destination, /geocode_provider: provider/, "and records which geocoder placed each destination");
  const callers: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) {
        if (entry !== "node_modules") walk(path);
      } else if (/\.(ts|tsx)$/.test(entry) && path.replace(/\\/g, "/") !== "src/lib/geocoding/photon.ts") {
        if (/@\/lib\/geocoding\/photon|geocoding\/photon\.ts/.test(readFileSync(path, "utf8"))) callers.push(path.replace(/\\/g, "/"));
      }
    }
  };
  walk("src");
  walk("app");
  assert.deepEqual(callers, ["src/lib/outstation/destination-geocode.ts"], "the destination map is Photon's only caller — no residence, pharmacy or brick pin, which move money or territory, ever asks it");
}
