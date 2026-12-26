import fs from "node:fs";
export const pairs = JSON.parse(fs.readFileSync(new URL("./pairs.json", import.meta.url), "utf8"));
const B = JSON.parse(fs.readFileSync(new URL("./bricks.json", import.meta.url), "utf8"));
const town = (p) => (p.l.brickId === p.r.brickId ? p.brick : `TWO BRICKS: A in ${B[p.l.brickId]?.[0]}, B in ${B[p.r.brickId]?.[0]}`);
const N = { IS: "IbnSina", PS: "Overseas", RM: "Ramco", SF: "Sofico", EG: "EGD", EP: "EPDA", EPPHS: "EPDAph", MC: "MEC", EZB: "Ezaby", DIRECTREQ: "Direct" };
const at = (a) => (a.length ? a.slice(0, 3).join(" ~ ") : "no address");
const side = (s) => `${N[s.company]}: ${s.name} @ ${at(s.addresses)}${s.group.length ? ` [+ ${s.group.slice(0, 3).map((g) => `${N[g.company]}: ${g.name} @ ${g.address && g.address !== g.name ? g.address : "-"}`).join(" ; ")}]` : ""}`;
export const line = (p) => `#${p.id} (${town(p)}${p.elsewhere >= 4 ? `; name in ${p.elsewhere} other bricks` : ""})\n A ${side(p.l)}\n B ${side(p.r)}${p.rivals.length ? `\n rivals(${p.rivals.length}): ${p.rivals.slice(0, 4).map((r) => `${N[r.company]}: ${r.name} @ ${r.address && r.address !== r.name ? r.address : "-"}`).join(" ; ")}` : ""}`;
