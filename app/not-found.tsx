import type { Metadata } from "next";
import Image from "next/image";

import { PageNotFound } from "@/components/ui/page-not-found";
import { systemAssets, systemIdentity } from "@/config/system-settings";

export const metadata: Metadata = { title: `Page not found · ${systemIdentity.appName}` };

// Any address no route answers. It opens outside both shells, so it carries the brand itself.
export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-phx-paper px-4 py-10">
      <div className="w-full max-w-2xl">
        <div className="flex justify-center bg-black px-6 py-5">
          <Image alt={systemIdentity.logoAlt} className="h-auto w-40" height={288} priority src={systemAssets.adminSidebarLockup} width={640} />
        </div>
        <PageNotFound />
      </div>
    </main>
  );
}
