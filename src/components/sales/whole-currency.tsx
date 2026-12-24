import { currencyParts } from "@/lib/sales/format";

/** An amount for a narrow table cell: "EGP" may sit on the line above, the digits never split. */
export function WholeCurrency({ value }: { value: number }) {
  const { digits, unit } = currencyParts(value);
  return (
    <>
      <span className="whitespace-nowrap">{unit}</span> <span className="whitespace-nowrap">{digits}</span>
    </>
  );
}
