// Runs Phoenix Ranks' own nightly rebuild on production, once, by hand. Prints no secret.
const res = await fetch("https://phoenix-hr.satopharma.com/api/cron/rep-ranks", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` }, signal: AbortSignal.timeout(280_000) });
const text = await res.text();
console.log(res.status, text.slice(0, 900));
process.exitCode = res.ok ? 0 : 1;
