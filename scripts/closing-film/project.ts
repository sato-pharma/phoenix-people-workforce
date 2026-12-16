/** Writes the HyperFrames project one film is rendered from. Nothing in it points outside its own folder. */

import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import sharp from "sharp";

import type { ClosingFilm } from "@/lib/sales/closing-film/film";

import { filmDressFor, HOUSE_FILES, type FilmPack } from "./dress";
import { filmHtml } from "./stage";

/** A still grain, the same on every frame and every run: it keeps the field's long radial from banding in video. */
async function grain(): Promise<Buffer> {
  const SIZE = 512;
  const pixels = Buffer.alloc(SIZE * SIZE * 4);
  let seed = 20261216;
  for (let at = 0; at < pixels.length; at += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const light = seed >>> 31 === 1 ? 255 : 0;
    pixels[at] = pixels[at + 1] = pixels[at + 2] = light;
    pixels[at + 3] = (seed >>> 16) & 0xff;
  }
  return sharp(pixels, { raw: { channels: 4, height: SIZE, width: SIZE } }).png().toBuffer();
}

/** The pack as it ships, or cut along its own outline when the file still carries its backdrop. */
async function packPicture(pack: FilmPack): Promise<Buffer> {
  if (!pack.trim) return sharp(pack.file).png().toBuffer();
  const { height, width } = await sharp(pack.file).metadata();
  const shape = (outline: NonNullable<FilmPack["trim"]>, ink: string) =>
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><polygon fill="${ink}" points="${outline.map((point) => point.join(",")).join(" ")}"/></svg>`);
  const layers: Parameters<ReturnType<typeof sharp>["composite"]>[0] = [{ blend: "dest-in", input: shape(pack.trim, "#000") }];
  if (pack.face) layers.push({ blend: "dest-over", input: shape(pack.face, "#f3f5f7") });
  const cut = await sharp(pack.file).ensureAlpha().composite(layers).png().toBuffer();
  const xs = pack.trim.map((point) => point[0]);
  const ys = pack.trim.map((point) => point[1]);
  const left = Math.floor(Math.min(...xs));
  const top = Math.floor(Math.min(...ys));
  return sharp(cut).extract({ height: Math.ceil(Math.max(...ys)) - top, left, top, width: Math.ceil(Math.max(...xs)) - left }).png().toBuffer();
}

export async function writeFilmProject(film: ClosingFilm, folder: string): Promise<void> {
  const dress = filmDressFor(film.line);
  const assets = path.join(folder, "assets");
  mkdirSync(assets, { recursive: true });
  for (const [name, from] of Object.entries(HOUSE_FILES)) copyFileSync(from, path.join(assets, name));
  for (const [index, pack] of dress.packs.entries()) writeFileSync(path.join(assets, `pack-${index}.png`), await packPicture(pack));
  if ("file" in dress.texture) copyFileSync(dress.texture.file, path.join(assets, "texture.svg"));
  else writeFileSync(path.join(assets, "texture.svg"), dress.texture.svg);
  writeFileSync(path.join(assets, "grain.png"), await grain());
  writeFileSync(path.join(folder, "index.html"), filmHtml(film, dress));
}
