/**
 * What each line's film wears: that line's own identity (`.claude/skills/<line>-identity`), with the covered
 * and short colours its ranking workbook already gives a meaning (`closing-ranking-dress.ts`).
 */

import path from "node:path";

import { rankingDressFor } from "@/lib/sales/closing-ranking-dress";

const SKILLS = path.join(".claude", "skills");

/**
 * Cut out of its ground, nothing inside the trim touched. `ratio` is width over height, after the trim.
 * `trim` is the carton's own outline in the file's pixels, for a file that still carries some of its backdrop.
 * `face` is a panel whose white was lost with the backdrop, so on a white sheet the carton has no top: it is
 * given its paper back, under the artwork.
 */
type Outline = ReadonlyArray<readonly [number, number]>;
export type FilmPack = { file: string; ratio: number; trim?: Outline; face?: Outline };

export type FilmDress = {
  /** The identity's four field stops. */
  field: readonly [string, string, string, string];
  base: string;
  covered: string;
  short: string;
  seamLeft: string;
  seamRight: string;
  eyebrow: string;
  /** Egypt on the field: its top, its lit edge and the thickness under it. Flat, opaque. */
  land: string;
  landEdge: string;
  landSide: string;
  /** The line's mark, one ink. */
  mark: string;
  /** The field texture: a file of the identity's, or its own drawing inline. */
  texture: { file: string } | { svg: string };
  textureOpacity: number;
  packs: readonly FilmPack[];
};

const GINKGO = '<svg viewBox="0 0 220 192" fill="currentColor" aria-hidden="true"><path d="M110 150L15.7 106.1A104 104 0 0 1 104.6 46.1L110 96L115.4 46.1A104 104 0 0 1 204.3 106.1Z"/><rect x="106.5" y="146" width="7" height="40"/></svg>';
const HEXAGONS = '<svg viewBox="0 0 240 200" fill="currentColor" aria-hidden="true"><polygon points="118,38 171.7,69 171.7,131 118,162 64.3,131 64.3,69"/><polygon points="38,16 67.4,33 67.4,67 38,84 8.6,67 8.6,33"/><polygon points="204,114 233.4,131 233.4,165 204,182 174.6,165 174.6,131"/></svg>';
const DIAMOND = '<svg viewBox="0 0 200 200" fill="currentColor" aria-hidden="true"><polygon points="100,38 162,100 100,162 38,100"/></svg>';

/** The Anti Infective arcs, as its reference sheet draws them: red from one lower corner, blue from the other. */
function arcs(): string {
  const set = (cx: number, ink: string) => Array.from({ length: 11 }, (_, ring) =>
    `<circle cx="${cx}" cy="1170" r="${330 + ring * 85}" stroke="${ink}" opacity="${(0.42 - ring * 0.035).toFixed(3)}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="1920" height="1080" fill="none" stroke-width="1.7">${set(-60, "#d20000")}${set(1980, "#0384db")}</svg>`;
}

const pack = (line: string, file: string, ratio: number): FilmPack => ({ file: path.join(SKILLS, `${line}-identity`, "assets", file), ratio });

const INTENS_TRIM = [[336.7, 0], [968.7, 71.3], [976.7, 83.3], [978, 106.7], [930.7, 394.7], [923.3, 400], [291.3, 318.7], [268.7, 273.3]] as const;
const FORTE_TRIM = [[331.3, 0.7], [951.3, 70], [958, 78.7], [959.3, 100], [912.7, 386.7], [906, 392.7], [286, 312.7], [264, 269.3]] as const;
const ROYAFLOXACIN_TRIM = [[8, 384], [697, 0], [1047, 305], [1026, 450], [349, 886], [28, 528]] as const;
const ROYAFLOXACIN_FACE = [[8, 384], [697, 0], [1047, 305], [342, 746]] as const;
const SAGINKGO_TRIM = [[76, 403], [796, 0], [1199, 376], [1176, 540], [446, 994], [85, 578]] as const;

const LOOKS: Readonly<Record<string, Pick<FilmDress, "field" | "land" | "landEdge" | "landSide" | "mark" | "packs" | "texture" | "textureOpacity">>> = {
  "Anti Infective": {
    field: ["#0b3685", "#052462", "#001641", "#000a26"],
    land: "#1b4a9c",
    landEdge: "#6d97da",
    landSide: "#03143c",
    mark: DIAMOND,
    packs: [
      { ...pack("anti-infective", "royafloxacin-500-carton.png", 1039 / 886), face: ROYAFLOXACIN_FACE, trim: ROYAFLOXACIN_TRIM },
      { ...pack("anti-infective", "saginkgo-120-carton.png", 1123 / 994), trim: SAGINKGO_TRIM },
    ],
    texture: { svg: arcs() },
    textureOpacity: 1,
  },
  CNS: {
    field: ["#2f6b33", "#1d5226", "#0f3a1a", "#04210f"],
    land: "#3d7d42",
    landEdge: "#9ccb93",
    landSide: "#06270f",
    mark: GINKGO,
    packs: [
      pack("cns", "tebofortin-max-240-carton.png", 0.9),
      { ...pack("cns", "tebofortin-intens-120-carton.png", 711 / 400), trim: INTENS_TRIM },
      { ...pack("cns", "tebofortin-forte-80-carton.png", 696 / 393), trim: FORTE_TRIM },
      pack("cns", "conviban-trio-carton.png", 3.0303),
    ],
    texture: { file: path.join(SKILLS, "cns-identity", "assets", "connectome-sheet.svg") },
    textureOpacity: 0.26,
  },
  Pedia: {
    field: ["#1c7f6c", "#136356", "#0a4645", "#032427"],
    land: "#2b8d7a",
    landEdge: "#94dccb",
    landSide: "#04292b",
    mark: HEXAGONS,
    packs: [
      pack("pedia", "lacto-advanced-pair-cans.png", 1.0086),
      pack("pedia", "ivyronc-syrup-pack.png", 0.7328),
      pack("pedia", "guamusin-sachet-pack.png", 1.443),
    ],
    texture: { file: path.join(SKILLS, "pedia-identity", "assets", "hexfield-sheet.svg") },
    textureOpacity: 0.26,
  },
};

const hex = (argb: string) => `#${argb.slice(2).toLowerCase()}`;

export function filmDressFor(line: string): FilmDress {
  const look = LOOKS[line];
  const colours = rankingDressFor(line)?.colours;
  if (!look || !colours) throw new Error(`${line} has no identity to film in.`);
  return {
    ...look,
    base: hex(colours.base),
    covered: hex(colours.covered),
    eyebrow: hex(colours.eyebrow),
    seamLeft: hex(colours.seamLeft),
    seamRight: hex(colours.seamRight),
    short: hex(colours.short),
  };
}

/** The house marks and the two typefaces, shared by the three lines. */
export const HOUSE_FILES = {
  "arabic.png": path.join(SKILLS, "cns-identity", "assets", "sato-arabic-navy.png"),
  "inter.woff2": path.join(SKILLS, "cns-identity", "assets", "fonts", "UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7.woff2"),
  "logo.png": path.join(SKILLS, "cns-identity", "assets", "sato-pharma-reverse.png"),
  "playfair.woff2": path.join(SKILLS, "cns-identity", "assets", "fonts", "nuFiD-vYSZviVYUb_rj3ij__anPXDTzYgA.woff2"),
} as const;
