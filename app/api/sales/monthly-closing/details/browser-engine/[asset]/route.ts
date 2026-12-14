import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";

import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import {
  DUCKDB_ENGINE_ASSETS,
  duckDbDistCandidates,
  isDuckDbEngineAsset,
} from "@/lib/export/duckdb-engine-assets";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { canOpenClosingDetailsPage } from "@/lib/sales/closing-details-page-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The in-browser DuckDB engine for Monthly Closing → Details → "Filter in browser", served from our
// own origin so the Content-Security-Policy needs no CDN host. Four fixed files, named in
// DUCKDB_ENGINE_ASSETS; any other name is a 404, so no request can read anything else off the disk.
// It is software, not data, but it is still served only to the readers of the page that uses it.
// Traced into the production image by next.config.ts (outputFileTracingIncludes); every fs call here
// carries /*turbopackIgnore: true*/ so the tracer does not follow a path built at run time across the
// whole of node_modules.

async function locate(asset: string): Promise<string | null> {
  const nodeModules = join(process.cwd(), "node_modules");
  const pnpmEntries = await readdir(/*turbopackIgnore: true*/ join(nodeModules, ".pnpm")).catch(() => [] as string[]);
  for (const dist of duckDbDistCandidates(nodeModules, pnpmEntries, join)) {
    const file = join(dist, asset);
    const found = await stat(/*turbopackIgnore: true*/ file).catch(() => null);
    if (found?.isFile()) return file;
  }
  return null;
}

export async function GET(request: Request, { params }: { params: Promise<{ asset: string }> }) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "sales", "export");
    if (!canOpenClosingDetailsPage(access.role)) {
      return NextResponse.json({ success: false, error: "Forbidden." }, { status: 403 });
    }

    const { asset } = await params;
    if (!isDuckDbEngineAsset(asset)) {
      return NextResponse.json({ success: false, error: "Not found." }, { status: 404 });
    }
    const file = await locate(asset);
    if (!file) {
      return NextResponse.json({ success: false, error: "The in-browser engine is not installed on this server." }, { status: 404 });
    }
    const { size } = await stat(/*turbopackIgnore: true*/ file);
    return new Response(Readable.toWeb(createReadStream(/*turbopackIgnore: true*/ file)) as unknown as ReadableStream<Uint8Array>, {
      headers: {
        // The URL carries the package version (?v=), so a cached copy is never a stale engine.
        "Cache-Control": "private, max-age=31536000, immutable",
        "Content-Length": String(size),
        "Content-Type": DUCKDB_ENGINE_ASSETS[asset],
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (isForbiddenError(error)) {
      return NextResponse.json(
        { success: false, error: clientSafeErrorMessage(error, "Forbidden.") },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { success: false, error: clientSafeErrorMessage(error, "Failed to load the in-browser engine.") },
      { status: 500 },
    );
  }
}
