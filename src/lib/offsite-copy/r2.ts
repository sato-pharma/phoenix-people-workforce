import { createHash, createHmac } from "node:crypto";

/**
 * Cloudflare R2, spoken to through its S3-compatible API with AWS Signature Version 4, signed here with
 * Node's own crypto so no S3 library is installed (the repo stubs `@aws-sdk/client-s3` on purpose:
 * src/lib/build-stubs/aws-sdk-client-s3.ts). Three calls only: list, put, and the signing they share.
 *
 * Settings, all four on the WORKER service (Railway), never in the browser:
 *   R2_ACCOUNT_ID         the Cloudflare account id (the endpoint is https://<id>.r2.cloudflarestorage.com)
 *   R2_ACCESS_KEY_ID      an R2 API token's access key, "Object Read & Write" on the one bucket
 *   R2_SECRET_ACCESS_KEY  that token's secret
 *   R2_EVIDENCE_BUCKET    the bucket's name
 */

export const R2_ENV_NAMES = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_EVIDENCE_BUCKET"] as const;

export type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
};

export class R2RequestError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "R2RequestError";
    this.status = status;
  }
}

/** The four settings, or null when any is missing — the copy job then says R2 is not set up. */
export function readR2Config(env: Record<string, string | undefined> = process.env): R2Config | null {
  const accountId = env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = env.R2_EVIDENCE_BUCKET?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

const sha256Hex = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();

/** RFC 3986 encoding as SigV4 wants it: every byte but A-Z a-z 0-9 - _ . ~ is %XX. */
export function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** An object key as a URL path: each segment encoded, the slashes between them kept. */
export function encodeKeyPath(key: string): string {
  return key.split("/").map(encodeRfc3986).join("/");
}

export type SignedRequest = { url: string; headers: Record<string, string> };

/**
 * Signs one request. `path` is already encoded (it starts with "/<bucket>"); `query` is the raw
 * parameters. Exported so the test can check it against the AWS documentation's worked example.
 */
export function signR2Request(input: {
  config: Pick<R2Config, "accessKeyId" | "secretAccessKey">;
  host: string;
  method: "GET" | "PUT";
  path: string;
  query?: Record<string, string>;
  payloadHash: string;
  extraHeaders?: Record<string, string>;
  now?: Date;
  region?: string;
}): SignedRequest {
  const region = input.region ?? "auto";
  const stamp = (input.now ?? new Date()).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const day = stamp.slice(0, 8);
  const canonicalQuery = Object.entries(input.query ?? {})
    .map(([key, value]) => [encodeRfc3986(key), encodeRfc3986(value)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
  const headers: Record<string, string> = {
    host: input.host,
    "x-amz-content-sha256": input.payloadHash,
    "x-amz-date": stamp,
  };
  for (const [name, value] of Object.entries(input.extraHeaders ?? {})) headers[name.toLowerCase()] = value.trim();
  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map((name) => `${name}:${headers[name]}\n`).join("");
  const signedHeaders = names.join(";");
  const canonicalRequest = [input.method, input.path, canonicalQuery, canonicalHeaders, signedHeaders, input.payloadHash].join("\n");
  const scope = `${day}/${region}/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256Hex(canonicalRequest)].join("\n");
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${input.config.secretAccessKey}`, day), region), "s3"), "aws4_request");
  const signature = createHmac("sha256", signingKey).update(stringToSign).digest("hex");
  const outgoing: Record<string, string> = {};
  for (const name of names) if (name !== "host") outgoing[name] = headers[name];
  outgoing.authorization = `AWS4-HMAC-SHA256 Credential=${input.config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return {
    url: `https://${input.host}${input.path}${canonicalQuery ? `?${canonicalQuery}` : ""}`,
    headers: outgoing,
  };
}

const hostOf = (config: R2Config) => `${config.accountId}.r2.cloudflarestorage.com`;
const EMPTY_HASH = sha256Hex("");

/** Every key under `prefix` with its size — ListObjectsV2, a thousand at a time. */
export async function listR2Objects(config: R2Config, prefix: string): Promise<Map<string, number>> {
  const found = new Map<string, number>();
  let token: string | null = null;
  for (let page = 0; page < 10_000; page += 1) {
    const query: Record<string, string> = { "list-type": "2", "max-keys": "1000", prefix };
    if (token) query["continuation-token"] = token;
    const signed = signR2Request({ config, host: hostOf(config), method: "GET", path: `/${encodeRfc3986(config.bucket)}`, query, payloadHash: EMPTY_HASH });
    const response = await fetch(signed.url, { headers: signed.headers, method: "GET" });
    const body = await response.text();
    if (!response.ok) throw new R2RequestError(`R2 list answered ${response.status}: ${r2ErrorCode(body)}`, response.status);
    for (const block of body.match(/<Contents>[\s\S]*?<\/Contents>/g) ?? []) {
      const key = /<Key>([\s\S]*?)<\/Key>/.exec(block)?.[1];
      const size = Number(/<Size>(\d+)<\/Size>/.exec(block)?.[1] ?? Number.NaN);
      if (key !== undefined) found.set(decodeXml(key), Number.isFinite(size) ? size : -1);
    }
    const truncated = /<IsTruncated>true<\/IsTruncated>/.test(body);
    token = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(body)?.[1] ?? null;
    if (!truncated || !token) return found;
    token = decodeXml(token);
  }
  throw new Error("R2 list did not end after 10,000 pages");
}

/** Writes one object. R2 overwrites a key that already exists, so a retry is harmless. */
export async function putR2Object(config: R2Config, key: string, body: Uint8Array, contentType: string | null): Promise<void> {
  const extraHeaders: Record<string, string> = { "content-length": String(body.byteLength) };
  if (contentType) extraHeaders["content-type"] = contentType;
  const signed = signR2Request({
    config,
    host: hostOf(config),
    method: "PUT",
    path: `/${encodeRfc3986(config.bucket)}/${encodeKeyPath(key)}`,
    payloadHash: sha256Hex(body),
    extraHeaders,
  });
  const response = await fetch(signed.url, { body: Buffer.from(body), headers: signed.headers, method: "PUT" });
  if (!response.ok) throw new R2RequestError(`R2 put answered ${response.status}: ${r2ErrorCode(await response.text())}`, response.status);
}

/** The S3 error code only (NoSuchBucket, SignatureDoesNotMatch …) — never the whole body. */
function r2ErrorCode(body: string): string {
  return /<Code>([^<]{1,80})<\/Code>/.exec(body)?.[1] ?? "no error code";
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&");
}
