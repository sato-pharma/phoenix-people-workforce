#!/usr/bin/env node
// Would this branch publish a memory note? The same question bash-guard C20 asks before a push, asked AFTER the commit,
// so it can stand inside one commit-and-push command: C12 rewrites that shape with this check, then the secret scan,
// between the two, and C20 stands down for that one command. (Until 24 Dec 2026 it asked the opposite: whether the
// branch carried a FRESH public copy of the notes. The owner took the notes out of this public repository.)
//
//   node scripts/check-cloud-mirror.mjs [--root <checkout>]
//
// Exit 0: no commit still to be pushed adds or changes a note. Exit 1: one does, with its name and the way out. Pinned by tests/secret-scan-push-guard.test.ts.
import { resolve } from 'node:path';
import { notesInUnpushedCommits, privateNotesRefusal } from './lib/private-notes.mjs';
import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";

refuseUnknownFlags({ name: "check-cloud-mirror", entry: import.meta.url, known: ["--root"] });

const at = process.argv.indexOf('--root');
const root = resolve(at > -1 && process.argv[at + 1] ? process.argv[at + 1] : process.cwd());

const files = notesInUnpushedCommits(root);
if (!files.length) process.exit(0);
console.error(`${privateNotesRefusal(files)}\n(The commit is made; the push did not run.)`);
process.exit(1);
