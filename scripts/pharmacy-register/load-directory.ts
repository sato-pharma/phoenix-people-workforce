/**
 * Puts a guide that is a PDF, read by `read-pdf-directories.py`, among the pharmacy register's public lists.
 *
 *   node scripts/run-ts.mjs --env scripts/pharmacy-register/load-directory.ts eds|commerce_syndicate <entries.json> [--save]
 *
 * It counts and writes nothing without `--save`. `--env` is PRODUCTION.
 */
import { readFileSync } from "node:fs";

import { DIRECTORIES, keepEntries, type DirectoryEntry, type DirectorySource } from "@/lib/pharmacy-register/directories";
import { saveDirectory } from "@/lib/pharmacy-register/server/witness-sources";
import { refuseUnknownFlags } from "../lib/refuse-arguments.mjs";

refuseUnknownFlags({ name: "load-directory", entry: import.meta.url, known: ["--save"] });

const [source, from, save] = process.argv.slice(2);
if (!(source in DIRECTORIES) || !from) throw new Error("Give the list's name and the file of its entries.");
const entries = keepEntries(JSON.parse(readFileSync(from, "utf8")) as DirectoryEntry[]);
console.log(`${DIRECTORIES[source as DirectorySource].title}: ${entries.length} pharmacies`, entries.slice(0, 3));
if (save === "--save") console.log("saved", await saveDirectory(source as DirectorySource, entries, 0));
process.exit(0);
