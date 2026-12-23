import { Suspense } from "react";

/**
 * Shown to the person deciding a leave request when Quality needs the same person on one of its days
 * (owner, 24 Dec 2026). It warns and never blocks; the sentence is built by src/lib/vacation/aegis-days.ts.
 * It arrives on its own, so an AEGIS that is slow never holds up the page that decides the request.
 */
async function Notice({ note }: { note: Promise<string | null> }) {
  const message = await note;
  if (!message) return null;
  return (
    <div className="border border-amber-300 bg-amber-50 p-3" role="status">
      <p className="text-xs font-bold uppercase tracking-[0.12em] text-amber-800">On an audit or training day</p>
      <p className="mt-1.5 break-words text-sm font-semibold text-amber-900">{message}</p>
    </div>
  );
}

export function AegisDaysNotice({ note }: { note: Promise<string | null> }) {
  return (
    <Suspense fallback={null}>
      <Notice note={note} />
    </Suspense>
  );
}
