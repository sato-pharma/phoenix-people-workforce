import { adminPanelDepthClassName, adminPanelHeaderClassName } from "@/components/admin/admin-design-tokens";
import { PharmacyRegisterSeparate } from "@/components/pharmacy-master/pharmacy-register-separate";
import { companyName, type RegisterPharmacy, type RegisterShop } from "@/lib/pharmacy-register/register-view";
import { cn } from "@/lib/utils";
import { BreakableCode } from "@/components/ui/breakable-code";

const where = (pharmacy: RegisterPharmacy) => [pharmacy.brick, pharmacy.area, pharmacy.region].filter(Boolean).join(" · ");

/** Every pharmacy of a page with its Sato code and what each distributor calls it. A table on a desktop, cards on a phone. */
export function PharmacyRegisterList({ pharmacies, canAnswer }: { pharmacies: RegisterPharmacy[]; canAnswer: boolean }) {
  if (pharmacies.length === 0) {
    return <p className="border border-dashed border-slate-300 bg-white p-8 text-center text-sm font-semibold text-slate-500">No pharmacy fits this search.</p>;
  }
  return (
    <>
      <div className={cn("hidden border border-slate-200 bg-white lg:block", adminPanelDepthClassName)}>
        <table className="w-full table-fixed border-collapse text-left">
          <colgroup>
            <col className="w-[17%]" />
            <col className="w-[25%]" />
            <col className="w-[58%]" />
          </colgroup>
          <thead className={adminPanelHeaderClassName}>
            <tr className="text-phx-2xs font-black uppercase tracking-[0.12em]">
              <th className="px-3 py-2.5" scope="col">Sato code</th>
              <th className="px-3 py-2.5" scope="col">Pharmacy</th>
              <th className="px-3 py-2.5" scope="col">At each distributor</th>
            </tr>
          </thead>
          <tbody>
            {pharmacies.map((pharmacy) => (
              <tr className="border-t border-slate-200 align-top" key={pharmacy.id}>
                <td className="[overflow-wrap:anywhere] px-3 py-3 font-mono text-phx-xs font-black text-slate-900"><BreakableCode value={pharmacy.satoCode} /></td>
                <td className="px-3 py-3">
                  <PharmacyName pharmacy={pharmacy} />
                </td>
                <td className="px-3 py-3">
                  <Shops canAnswer={canAnswer} pharmacy={pharmacy} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="space-y-3 lg:hidden">
        {pharmacies.map((pharmacy) => (
          <li className={cn("border border-slate-200 bg-white p-3", adminPanelDepthClassName)} key={pharmacy.id}>
            <p className="[overflow-wrap:anywhere] font-mono text-phx-xs font-black text-slate-900"><BreakableCode value={pharmacy.satoCode} /></p>
            <PharmacyName pharmacy={pharmacy} />
            <div className="mt-2 border-t border-slate-200 pt-2">
              <Shops canAnswer={canAnswer} pharmacy={pharmacy} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function PharmacyName({ pharmacy }: { pharmacy: RegisterPharmacy }) {
  return (
    <>
      <p className="break-words text-left text-sm font-black text-slate-900" dir="auto">
        {pharmacy.name}
      </p>
      <p className="mt-0.5 break-words text-xs font-semibold text-slate-500">{where(pharmacy)}</p>
      {pharmacy.inTwoBricks ? <p className="mt-1 text-xs font-bold text-amber-700">Filed under different bricks</p> : null}
    </>
  );
}

function Shops({ pharmacy, canAnswer }: { pharmacy: RegisterPharmacy; canAnswer: boolean }) {
  // The code that is the pharmacy's own Sato code, and an only code, stay.
  const mayGo = (shop: RegisterShop) => canAnswer && pharmacy.shops.length > 1 && shop.customerCode.toUpperCase() !== pharmacy.satoCode;
  return (
    <ul className="divide-y divide-slate-100">
      {pharmacy.shops.map((shop) => (
        <li className="grid grid-cols-1 gap-x-3 gap-y-0.5 py-1.5 first:pt-0 last:pb-0 sm:grid-cols-[9.5rem_minmax(0,1fr)]" key={`${shop.company}|${shop.customerCode}`}>
          <p className="min-w-0 text-xs font-bold text-slate-600">
            {companyName(shop.company)}
            <span className="block [overflow-wrap:anywhere] font-mono font-black text-slate-900"><BreakableCode value={shop.customerCode} /></span>
          </p>
          <div className="flex min-w-0 flex-wrap items-start gap-x-3">
            <ShopText shop={shop} homeBrick={pharmacy.brick} />
            {mayGo(shop) ? <PharmacyRegisterSeparate codeKey={shop.codeKey} company={shop.company} shopName={shop.name ?? shop.customerCode} /> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function ShopText({ shop, homeBrick }: { shop: RegisterShop; homeBrick: string }) {
  return (
    <div className="min-w-0 flex-1 text-xs text-slate-600">
      <p className="break-words text-left font-semibold text-slate-900" dir="auto">
        {shop.name ?? "No name on its sheet"}
      </p>
      {shop.address ? (
        <p className="break-words text-left" dir="auto">
          {shop.address}
        </p>
      ) : null}
      {shop.brick !== homeBrick ? <p className="font-bold text-amber-700">Filed under {shop.brick}</p> : null}
      {shop.sureBy === null ? null : <p className="font-semibold text-slate-500">Linked by Phoenix, {Math.floor(shop.sureBy * 100)}% sure</p>}
    </div>
  );
}
