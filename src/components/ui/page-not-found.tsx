import { ArrowRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { phxButtonPrimaryClassName } from "@/components/ui/form-tokens";

/**
 * What an address with no page answers. The same words wherever it opens, because `notFound()` is also
 * how a page declines a viewer: it says the page was not found, and never why.
 *
 * "/" sends each role to its own home page, and a visitor who is not signed in to the sign-in page.
 */
export function PageNotFound() {
  return (
    <section className="@container border border-slate-200 border-t-[3px] border-t-[#f47b20] bg-white px-5 py-10 sm:px-10 sm:py-14">
      <div className="grid gap-8 @min-[560px]:grid-cols-[minmax(0,1fr)_auto] @min-[560px]:items-center">
        {/* The owner's own pictures: the stone is empty and a feather is still falling, the phoenix has already flown. */}
        <Image alt="" className="h-40 w-auto max-w-full justify-self-start object-contain @min-[560px]:order-last @min-[560px]:h-56" height={560} loading="eager" src="/brand/phoenix-bird/not-found.webp" unoptimized width={428} />
        <div className="min-w-0">
          <p className="text-phx-2xs font-black uppercase tracking-[0.22em] text-phx-accent-press">Page not found</p>
          <h1 className="mt-3 text-balance text-2xl font-black leading-tight tracking-tight text-slate-950 sm:text-3xl">There is no page at this address</h1>
          <p className="mt-3 max-w-xl text-pretty text-sm leading-6 text-slate-600">
            The link may be old, or a letter in the address may be missing. Nothing you saved is affected.
          </p>
          <Link className={`mt-7 ${phxButtonPrimaryClassName}`} href="/" prefetch={false}>
            Go to your home page
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </section>
  );
}
