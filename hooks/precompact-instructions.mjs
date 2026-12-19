#!/usr/bin/env node
// PreCompact: hands the compaction its summary format (owner, 19 Dec 2026: "Move them").
// The format used to sit in ~/.claude/CLAUDE.md as "## Compact Instructions" (1,206 chars), so every
// request carried it although only the compaction reads it (~300 est. tokens x ~61,700 requests a
// week). Claude Code uses a PreCompact hook's stdout, exit 0, as instructions for the summary
// (docs: hooks, PreCompact; under 10,000 chars). Edit the WORDS in compact-instructions.txt, never here.
// compact-summary-log.mjs (PostCompact) records template "rule-four" when a summary follows them.
// It never blocks a compaction: any failure prints the short fallback and exits 0.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'compact-instructions.txt');
const FALLBACK = 'COMPACT INSTRUCTIONS — owner: these REPLACE the default summary format. Analysis five short lines at most; summary about 8,000 characters, never over 10,000. Only four headings, one-line bullets: His words (word for word, Cairo times), Open items (real targets), Proven (with one "- WITHDRAWN — <claim>; <what is true instead>" line for every claim taken back), Next step.';

let text;
try { text = readFileSync(FILE, 'utf8').trim(); } catch { text = ''; }
process.stdout.write(`${text || FALLBACK}\n`);
process.exit(0);
