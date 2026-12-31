import type { Mention } from "@/lib/market-watch/types";
import { cn } from "@/lib/utils";

/** Which product of ours a notice or a headline touches, and why Phoenix thinks so. */
export function Mentions({ mentions }: { mentions: readonly Mention[] }) {
  return (
    <>
      {mentions.map((mention) => (
        <span className={cn("block break-words text-xs leading-5", mention.kind === "ours" ? "font-bold text-rose-700" : "text-slate-600")} key={mention.productName}>
          {mention.kind === "ours" ? `Our product, ${mention.productName}` : `Competes with ${mention.productName}${mention.ingredient ? `, same ingredient: ${mention.ingredient}` : ""}`}
        </span>
      ))}
    </>
  );
}
