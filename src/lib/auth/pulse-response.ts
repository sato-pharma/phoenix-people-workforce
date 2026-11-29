/** Keep the existing JSON body while allowing the heartbeat's headers and cookies to flush first. */
export function streamPulsePayload(
  heartbeat: Record<string, unknown>,
  loadExtras: () => Promise<Record<string, unknown>>,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const opening = JSON.stringify(heartbeat).slice(0, -1);
  let cancelled = false;

  return new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(opening));
    },
    async pull(controller) {
      try {
        const fields = JSON.stringify(await loadExtras()).slice(1, -1);
        if (!cancelled && fields) {
          controller.enqueue(encoder.encode(opening === "{" ? fields : `,${fields}`));
        }
      } catch (error) {
        console.error("Session pulse extras failed after heartbeat", error);
      }
      if (cancelled) return;
      controller.enqueue(encoder.encode("}"));
      controller.close();
    },
    cancel() {
      cancelled = true;
    },
  });
}
