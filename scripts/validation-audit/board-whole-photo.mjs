// node whole.mjs <out> <tile…> : whole photos side by side, 700 high
import { readFileSync } from "node:fs"; import { createRequire } from "node:module";
const sharp = createRequire("F:/Phoenix Workforce/phoenix-workforce/package.json")("sharp"); sharp.cache(false); sharp.concurrency(1);
const Z = JSON.parse(readFileSync("zoom.json", "utf8")); const [out, ...a] = process.argv.slice(2); const parts = []; let x = 0;
for (const n of a) { const im = await sharp(`img/${Z[n].file}`).rotate().normalise().resize({ height: 1200 }).toBuffer({ resolveWithObject: true }); parts.push({ input: Buffer.from(`<svg width="${im.info.width}" height="30"><rect width="100%" height="100%" fill="#fff"/><text x="6" y="24" font-size="24" fill="#c00">${n}</text></svg>`), left: x, top: 0 }, { input: im.data, left: x, top: 30 }); x += im.info.width + 6; }
await sharp({ create: { width: x, height: 1230, channels: 3, background: "#000" } }).composite(parts).jpeg({ quality: 88 }).toFile(out); console.log(out, x);
