// The pure rules repeat-guard.mjs applies, apart so a test can import them without running the hook.
// Account: docs/repeat-audit-2026-12-19.md.
import path from 'node:path';

export const CI_REPOLL_SECONDS = 120;
export const SOURCE_EXT = /\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts|json|md|mdx|sql|css|scss|ya?ml|ps1|psm1|py|sh|toml|html)$/i;

/** `/f/x` → `F:/x`; a relative path against `dir`. */
export function windowsPath(p, dir) {
  let s = String(p).replace(/^["']|["']$/g, '');
  const msys = s.match(/^\/([a-zA-Z])\/(.*)$/);
  if (msys) s = `${msys[1].toUpperCase()}:/${msys[2]}`;
  if (!/^[a-zA-Z]:[\\/]/.test(s) && dir) s = path.join(windowsPath(dir), s);
  return s.replace(/\\/g, '/');
}

/** R3: the file and Read range when `command` only reads one source file, else null. */
export function singleFileRead(command, cwd) {
  let cmd = String(command || '').trim();
  let dir = cwd;
  const cd = cmd.match(/^cd\s+("[^"]+"|'[^']+'|[^\s;&|]+)\s*(?:&&|;)\s*/);
  if (cd) {
    dir = cd[1];
    cmd = cmd.slice(cd[0].length).trim();
  }
  const FILE = `("[^"]+"|'[^']+'|[^\\s|;&<>$\`*?]+)`;
  const forms = [
    [new RegExp(`^cat\\s+${FILE}$`), () => ({})],
    [new RegExp(`^sed\\s+-n\\s+['"]?(\\d+)(?:,(\\d+))?p['"]?\\s+${FILE}$`), (m) => ({ offset: +m[1], limit: (m[2] ? +m[2] : +m[1]) - +m[1] + 1, file: m[3] })],
    [new RegExp(`^head(?:\\s+-n)?(?:\\s+-?(\\d+))?\\s+${FILE}$`), (m) => ({ offset: 1, limit: m[1] ? +m[1] : 10, file: m[2] })],
    [new RegExp(`^tail(?:\\s+-n)?\\s+-?(\\d+)\\s+${FILE}$`), (m) => ({ tail: +m[1], file: m[2] })],
    [new RegExp(`^(?:Get-Content|gc)\\s+(?:-Path\\s+)?${FILE}(?:\\s+-(?:TotalCount|Head|First)\\s+(\\d+))?$`, 'i'), (m) => ({ file: m[1], ...(m[2] ? { offset: 1, limit: +m[2] } : {}) })],
  ];
  for (const [re, pick] of forms) {
    const m = cmd.match(re);
    if (!m) continue;
    const got = pick(m);
    const file = got.file ?? m[1];
    if (!SOURCE_EXT.test(file.replace(/["']$/, '')) || /[\\/]tasks[\\/]/.test(file)) return null;
    return { ...got, file: windowsPath(file, dir) };
  }
  return null;
}

/** R2: the PR/run a foreground CI read is about ('watch' for a blocking watch), or null. */
export function ciReadKey(command) {
  const c = String(command || '');
  if (/\bgh\s+pr\s+merge\b|--log(?:-failed)?\b/.test(c)) return null;
  if (/\bgh\s+run\s+watch\b|\bgh\s+pr\s+checks\b[^\n;&|]*--watch\b/.test(c)) return 'watch';
  let m = c.match(/\bgh\s+pr\s+checks(?:\s+(\d+))?/);
  if (m) return `pr:${m[1] ?? 'current'}`;
  m = c.match(/\bgh\s+pr\s+view(?:\s+(\d+))?[^\n;&|]*statusCheckRollup/);
  if (m) return `pr:${m[1] ?? 'current'}`;
  m = c.match(/\bgh\s+run\s+view\s+(\d+)/);
  if (m) return `run:${m[1]}`;
  return null;
}
