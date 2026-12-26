// A GitHub read that FAILED is asked again before a merge is refused for it. Until 26 Dec 2026 one lost
// read was a refusal: 73 in a week, 46 pull requests, every one of them merged later by the same command
// (docs/repeat-audit-2026-12-19.md, "The weekly audit of 26 December"). An ANSWER is never asked again,
// so a red, running or missing check is refused on the first read exactly as before.
//
// 🔴 THE WHOLE HOOK HAS 90 s, AND A HOOK THAT RUNS OUT LETS THE MERGE THROUGH. So no retry starts or runs
// past GH_RETRY_WINDOW_MS from the first read; the reads after it still have their own 20 s each.
export const GH_READ_TIMEOUT_MS = 20000;
export const GH_RETRY_DELAYS_MS = [1000, 3000];
export const GH_RETRY_WINDOW_MS = 25000;
const GH_RETRY_MIN_MS = 3000;

/** GitHub (or gh) answered, and the same question gets the same answer: no access, no such thing, no quota. */
const ANSWERED = /HTTP 4(?!08|29)\d\d|Could not resolve to an? |rate limit|gh auth login|authentication|maxBuffer|not recognized as|no pull requests found/i;

/** Why a gh call failed, in one line: its own error text, never only "Command failed: gh …". */
export function ghFailure(error, stderr = '') {
  if (error?.killed) return `no answer within ${Math.round(GH_READ_TIMEOUT_MS / 1000)} s`;
  const said = String(stderr).split('\n').map((l) => l.trim()).filter(Boolean)[0];
  return said || (/maxBuffer/.test(String(error?.message)) ? String(error.message) : `gh exited ${error?.code ?? 'with an error'} and said nothing`);
}

/**
 * Runs `read(timeoutMs)` and asks again after a failure that may pass. `read` rejects with an error whose
 * message is `ghFailure`'s line. Rejects with the last failure and how many times it was asked.
 */
export async function readWithRetry(read, { startedAt, label = '', now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const left = () => startedAt + GH_RETRY_WINDOW_MS - now();
  let timeout = GH_READ_TIMEOUT_MS;
  for (let asked = 1; ; asked++) {
    try {
      return await read(timeout);
    } catch (e) {
      const why = String(e?.message ?? e);
      const wait = GH_RETRY_DELAYS_MS[asked - 1];
      if (wait === undefined || ANSWERED.test(why) || left() < wait + GH_RETRY_MIN_MS) {
        throw new Error(`${why}; asked ${asked === 1 ? 'once' : `${asked} times`}${label ? `: ${label}` : ''}`);
      }
      await sleep(wait);
      timeout = Math.min(GH_READ_TIMEOUT_MS, left());
    }
  }
}
