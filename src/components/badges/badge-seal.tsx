import { badgeRosette } from "@/lib/badges/rosette";

/**
 * A badge's own seal, engraved from its signature: large on the certificate, small beside it on the profile page,
 * the same figure in both, in the flat gold of badge-sheet.css. The small one lays fewer lines, so it stays a drawing and not a disc.
 */
export function BadgeSeal({ className, seed, small = false }: { className: string; seed: string; small?: boolean }) {
  const rings = small ? badgeRosette(seed).slice(0, 2) : badgeRosette(seed);
  return (
    <svg aria-hidden className={`phx-badge-seal shrink-0 ${className}`} fill="none" stroke="var(--badge-gold)" strokeLinejoin="round" viewBox="-100 -100 200 200">
      {rings.map((ring, index) => {
        const copies = small ? ring.copies / 2 : ring.copies;
        return (
          <g key={index} strokeWidth={small ? 1.9 : 0.55}>
            {Array.from({ length: copies }, (_, copy) => (
              <path d={ring.path} key={copy} pathLength={1} transform={copy ? `rotate(${((copy * ring.step * ring.copies) / copies).toFixed(3)})` : undefined} />
            ))}
          </g>
        );
      })}
      <path d="M-11 1l7.5 7.5L11.5-8" pathLength={1} strokeWidth={small ? 6 : 2.6} />
    </svg>
  );
}
