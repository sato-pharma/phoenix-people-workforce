/**
 * Stand-in for `@aws-sdk/client-s3`, which this repo does not install.
 *
 * unzipper 0.12 (pinned under exceljs in pnpm-workspace.yaml for GHSA-2756-j7rr-9464) mentions the
 * S3 client inside `Open.s3_v3`, a reader for zip files stored in Amazon S3. The bundler resolves
 * that `require` at build time even though nothing calls it, so without this stand-in the
 * production build fails with "Module not found: Can't resolve '@aws-sdk/client-s3'" (main,
 * 8 Dec 2026, the #1001 merge). next.config.ts points the name here.
 *
 * Phoenix never reads zips from S3. If anything ever does, it fails loudly here instead of
 * silently doing nothing.
 */
function unavailable(): never {
  throw new Error("@aws-sdk/client-s3 is not installed: Phoenix does not read zip files from Amazon S3");
}

export class GetObjectCommand {
  constructor() {
    unavailable();
  }
}

export class HeadObjectCommand {
  constructor() {
    unavailable();
  }
}
