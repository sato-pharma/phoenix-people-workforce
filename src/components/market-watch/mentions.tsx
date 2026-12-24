import type { Mention } from "@/lib/market-watch/types";

/** Which product of ours a notice or a headline touches, and why Phoenix thinks so. */
export function Mentions({ mentions }: { mentions: readonly Mention[] }) {
  return (
    <>
      {mentions.map((mention) => (
        <span className="mt-1 block break-words text-xs" key={mention.productName}>
          <span className={mention.kind === "ours" ? "font-black text-rose-700" : "font-black text-orange-700"}>
            {mention.kind === "ours" ? `Our product: ${mention.productName}` : `Competitor of ${mention.productName}`}
          </span>
          {mention.kind === "competitor" ? <span className="text-slate-600">. {mention.why}</span> : null}
        </span>
      ))}
    </>
  );
}
