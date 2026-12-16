/**
 * The monthly closing film: one PUBLISHED closing, one line, about half a minute, as an MP4.
 *
 * Reads the closing (production, read-only), writes the film's project, has the spare laptop render it with
 * HyperFrames, brings the MP4 back and checks it. Writes nothing to the database and sends nothing to anyone.
 *
 *   node --env-file=.env.local --experimental-strip-types --experimental-specifier-resolution=node \
 *     --import ./tests/register-alias-loader.mjs scripts/closing-film.ts --line=CNS --period=2026-11
 *
 *   --line=<CNS|Anti Infective|Pedia>   left out: every line that published the month
 *   --period=<yyyy-mm>                  required
 *   --out=<folder>                      default: Videos\Closing films
 *
 * Setting the spare up, and what the film may say: docs/closing-film.md.
 */

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { ClosingFilmRefused, FILM_LINES } from "@/lib/sales/closing-film/film";
import { loadClosingFilm, loadPublishedMonths } from "@/lib/sales/closing-film/server";

import { writeFilmProject } from "./closing-film/project.ts";
import { filmTimes } from "./closing-film/times.ts";
import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";
import { assertTreeIsCurrent } from "./lib/tree-is-current.ts";

refuseUnknownFlags({ entry: import.meta.url, known: ["--line", "--out", "--period"], name: "closing-film" });

const SPARE = "phoenix-spare";
const ON_SPARE = "closing-film";

function usage(why: string): never {
  console.error(`closing-film: ${why}\n  scripts/closing-film.ts --period=2026-11 [--line="${FILM_LINES.map((line) => line.label).join("|")}"] [--out=<folder>]`);
  process.exit(2);
}

const given = new Map(process.argv.slice(2).map((argument) => {
  const at = argument.indexOf("=");
  if (!argument.startsWith("--") || at < 0) usage(`"${argument}" is not --name=value`);
  return [argument.slice(2, at), argument.slice(at + 1)] as const;
}));
const period = given.get("period") ?? usage("--period is required");
if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) usage(`"${period}" is not a month`);
const asked = given.get("line");
if (asked !== undefined && !FILM_LINES.some((line) => line.label === asked)) usage(`there is no monthly closing for "${asked}"`);
const out = path.resolve(given.get("out") || path.join(os.homedir(), "Videos", "Closing films"));

// The figures are recomputed by the code in this folder, so an old folder would film an old rule.
assertTreeIsCurrent("closing-film");

const wait = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/** Every command sent here can be sent twice: 255 is ssh's own word for a connection that dropped, and it is tried again. */
async function onSpare(command: string, input?: Buffer): Promise<string> {
  for (let attempt = 1; ; attempt += 1) {
    const ran = spawnSync("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=10", SPARE, command], { input, maxBuffer: 1 << 28 });
    if (ran.status === 0) return `${ran.stdout}`.trim();
    if (ran.status !== 255 || attempt === 6) throw new Error(`The spare laptop answered ${ran.status ?? ran.error?.message}: ${`${ran.stderr ?? ""}`.trim().slice(-800)}`);
    await wait(10);
  }
}

/** Runs on its own over there, so the minutes a render takes never hang on one connection. */
async function renderOnSpare(there: string): Promise<void> {
  const tool = `node ~/${ON_SPARE}/node_modules/.bin/hyperframes`;
  const job = `export HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1; ${tool} check && ${tool} render --quality delivery --workers 1 -o film.mp4; echo $? > ended`;
  await onSpare(`cd ${there} && { [ -e started ] || { touch started; nohup setsid bash -c '${job}' >job.log 2>&1 </dev/null & }; }`);
  for (let minutes = 0; minutes < 30; minutes += 0.25) {
    const ended = await onSpare(`cat ${there}/ended 2>/dev/null || true`);
    if (ended === "0") return;
    if (ended !== "") throw new Error(`The render stopped: ${await onSpare(`tail -c 1500 ${there}/job.log`)}`);
    await wait(15);
  }
  throw new Error(`The render is still going after 30 minutes. It is in ${there} on the spare laptop.`);
}

async function film(line: string): Promise<string> {
  const closing = await loadClosingFilm(line, period);
  const name = `${line}-${closing.month}-${closing.year}-film`.toLowerCase().replaceAll(" ", "-");
  const project = mkdtempSync(path.join(os.tmpdir(), "closing-film-"));
  const mp4 = path.join(out, `${name}.mp4`);
  try {
    await writeFilmProject(closing, project);
    const there = `~/${ON_SPARE}/film/${name}`;
    await onSpare(`rm -rf ${there} && mkdir -p ${there} && tar -xf - -C ${there} && cp ~/${ON_SPARE}/node_modules/gsap/dist/gsap.min.js ${there}/assets/`, execFileSync("tar", ["-C", project, "-cf", "-", "."], { maxBuffer: 1 << 28 }));
    console.log(`${line}: rendering on the spare laptop`);
    await renderOnSpare(there);

    const seen = JSON.parse(await onSpare(`ffprobe -v error -show_entries stream=codec_name,width,height -show_entries format=duration -of json ${there}/film.mp4`)) as {
      format: { duration: string };
      streams: Array<{ codec_name: string; height: number; width: number }>;
    };
    const seconds = Number(seen.format.duration);
    const [picture] = seen.streams;
    if (picture.codec_name !== "h264" || picture.width !== 1920 || picture.height !== 1080 || Math.abs(seconds - filmTimes(closing).end) > 0.2) {
      throw new Error(`${line} came back as ${picture.codec_name} ${picture.width}x${picture.height}, ${seconds} s, and that is not the film that was asked for.`);
    }
    mkdirSync(out, { recursive: true });
    for (let attempt = 1; ; attempt += 1) {
      const copied = spawnSync("scp", ["-q", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", `${SPARE}:${ON_SPARE}/film/${name}/film.mp4`, mp4]);
      if (copied.status === 0) break;
      if (attempt === 6) throw new Error(`The film is made, and it could not be copied from the spare laptop: ${`${copied.stderr ?? ""}`.trim().slice(-300)}`);
      await wait(10);
    }
    const sum = (await onSpare(`sha256sum ${there}/film.mp4`)).split(" ")[0];
    if (createHash("sha256").update(readFileSync(mp4)).digest("hex") !== sum) throw new Error(`${mp4} is not the file the spare laptop made. Run it again.`);
    await onSpare(`rm -rf ${there}`);
    return `${line}: ${Math.round(closing.sales).toLocaleString("en-US")} of ${Math.round(closing.target).toLocaleString("en-US")} EGP, ${seconds.toFixed(0)} s\n  ${mp4}`;
  } finally {
    rmSync(project, { force: true, recursive: true });
  }
}

let refused = 0;
for (const { label } of FILM_LINES) {
  if (asked !== undefined && asked !== label) continue;
  if (asked === undefined && !(await loadPublishedMonths(label)).some((month) => month.period === period)) {
    console.log(`${label}: ${period} is not published, so it has no film`);
    continue;
  }
  try {
    console.log(await film(label));
  } catch (error) {
    refused += 1;
    console.error(error instanceof ClosingFilmRefused ? `${label}: not made. ${error.message}` : error);
  }
}
process.exit(refused > 0 ? 1 : 0);
