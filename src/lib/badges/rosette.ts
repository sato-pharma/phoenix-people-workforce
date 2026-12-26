// The engraved rosette on a badge's public page (owner, 26 Dec 2026: "premium polish godmode more"). A line figure
// of the kind banknotes carry, drawn from the badge's own signature: the same badge always draws the same rosette,
// and another badge draws another. It is an ornament. What proves the badge is the signature check itself.

export type RosetteRing = {
  /** How many times the line is laid, each turned a little further. */
  copies: number;
  path: string;
  /** Degrees between one copy and the next. */
  step: number;
};

const COPIES = 6;

/** Three rings, widest first, inside a 200 by 200 box whose middle is 0,0. */
export function badgeRosette(signature: string): RosetteRing[] {
  // FNV-1a, walked on for as many numbers as the figure needs. No crypto: nothing rests on it.
  let state = 0x811c9dc5;
  for (const letter of signature) state = Math.imul(state ^ letter.charCodeAt(0), 0x01000193) >>> 0;
  const next = () => {
    state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) >>> 0;
    state = (state ^ (state >>> 12)) >>> 0;
    return state / 0x1_0000_0000;
  };
  return [
    { depth: 21, least: 8, middle: 76 },
    { depth: 17, least: 6, middle: 52 },
    { depth: 9, least: 5, middle: 33 },
  ].map(({ depth, least, middle }) => {
    const petals = least + Math.floor(next() * 5);
    const second = 0.1 + next() * 0.35;
    const lean = next() * Math.PI * 2;
    const points = petals * 18;
    let path = "";
    for (let index = 0; index < points; index += 1) {
      const turn = (index / points) * Math.PI * 2;
      const reach = middle + (depth / (1 + second)) * (Math.sin(petals * turn) + second * Math.sin(2 * petals * turn + lean));
      path += `${index ? "L" : "M"}${(reach * Math.cos(turn)).toFixed(1)} ${(reach * Math.sin(turn)).toFixed(1)}`;
    }
    return { copies: COPIES, path: `${path}Z`, step: Number((360 / petals / COPIES).toFixed(3)) };
  });
}
