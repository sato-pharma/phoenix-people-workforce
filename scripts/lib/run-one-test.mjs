// `run-ts.mjs --test <file …>`: loads each test file and runs the `run…` functions it exports, the way
// tests/run-tests.ts does. A test file here only DEFINES its test, so running the file by itself passes
// without testing anything; a file that exports no such function is therefore a failure, never a pass.
import path from "node:path";
import { pathToFileURL } from "node:url";

let failed = 0;
for (const file of process.argv.slice(2)) {
  const name = path.basename(file);
  const started = Date.now();
  try {
    const tests = Object.entries(await import(pathToFileURL(file).href)).filter(([key, fn]) => /^run[A-Z]/.test(key) && typeof fn === "function");
    if (!tests.length) throw new Error("it exports no run… function, so nothing was tested");
    for (const [, run] of tests) await run();
    console.log(`PASS ${name} (${tests.map(([key]) => key).join(", ")}) ${Date.now() - started} ms`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name} ${Date.now() - started} ms`);
    console.error(error);
  }
}
process.exit(failed ? 1 : 0); // a test can leave a timer or a socket open
