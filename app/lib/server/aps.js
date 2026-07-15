/**
 * Autodesk Platform Services (APS) server-side helper.
 *
 * Wraps 2-legged OAuth, OSS bucket + signed-S3 object upload, and the
 * Model Derivative v2 translation pipeline. Every call is server-only:
 * the client never sees APS credentials. All functions throw on upstream
 * failure so route handlers can translate the error into a 502 response.
 *
 * No external dependencies — uses global fetch and node:crypto only.
 */

const APS_BASE = "https://developer.api.autodesk.com";

/** Default 2-legged scopes needed for OSS upload + Model Derivative. */
const APS_SCOPES = [
  "data:read",
  "data:write",
  "data:create",
  "bucket:create",
  "bucket:read",
  "code:all"
].join(" ");

/**
 * True when both APS credentials are present in the environment.
 * @returns {boolean}
 */
export function apsConfigured() {
  return Boolean(process.env.APS_CLIENT_ID && process.env.APS_CLIENT_SECRET);
}

/**
 * Base64url-encode a string (URN-safe, no padding).
 * @param {string} value
 * @returns {string}
 */
export function toBase64Url(value) {
  return Buffer.from(value, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

// Best-effort per-instance token cache. Survives across requests within one
// warm serverless instance; a cold start simply mints a fresh token.
let _token = null; // { accessToken: string, exp: number(ms epoch) }
let _tokenPromise = null; // in-flight mint shared by concurrent callers

/**
 * Fetch (and cache) a 2-legged client-credentials token.
 * Refreshes ~60s before expiry.
 * @param {string} [scope]
 * @returns {Promise<string>} bearer access token
 */
export async function getApsToken(scope = APS_SCOPES) {
  const now = Date.now();
if (_token && now < _token.exp - 60_000) return _token.accessToken;
// De-dupe concurrent mints: all callers at cold start / expiry share one
// in-flight request instead of each fetching their own token.
  if (_tokenPromise) return _tokenPromise;

  _tokenPromise = (async () => {
  const basic = Buffer.from(
    `${process.env.APS_CLIENT_ID}:${process.env.APS_CLIENT_SECRET}`
  ).toString("base64");

  const res = await fetch(`${APS_BASE}/authentication/v2/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${basic}`
    },
    body: new URLSearchParams({ grant_type: "client_credentials", scope }),
    cache: "no-store"
  });

  if (!res.ok) {
    throw new Error(`APS token ${res.status}: ${await res.text()}`);
  }

  const json = await res.json();
  _token = {
    accessToken: json.access_token,
    exp: Date.now() + json.expires_in * 1000
  };
  return _token.accessToken;
})();

  try {
    return await _tokenPromise;
  } finally {
    _tokenPromise = null;
  }
}

/**
 * Ensure an OSS bucket exists. A 409 (already owned) is treated as success.
 * @param {string} bucketKey  globally-unique, lowercase bucket key
 * @param {string} [policyKey] transient|temporary|persistent
 * @returns {Promise<void>}
 */
export async function ensureBucket(bucketKey, policyKey = "persistent") {
  const token = await getApsToken();
  const res = await fetch(`${APS_BASE}/oss/v2/buckets`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ bucketKey, policyKey }),
    cache: "no-store"
  });

  // 200 created, 409 already exists (possibly owned by us) — both fine.
  if (res.ok || res.status === 409) return;
  throw new Error(`APS ensureBucket ${res.status}: ${await res.text()}`);
}

/**
 * Upload a buffer to OSS via the signed-S3 flow:
 *   GET signeds3upload → PUT to S3 → POST completion.
 * @param {string} bucketKey
 * @param {string} objectKey
 * @param {Buffer|Uint8Array} buffer
 * @returns {Promise<{objectId: string, objectKey: string, urn: string}>}
 *          urn is the base64url-encoded objectId for Model Derivative.
 */
export async function uploadObject(bucketKey, objectKey, buffer) {
  const token = await getApsToken();
  const encodedKey = encodeURIComponent(objectKey);
  const base = `${APS_BASE}/oss/v2/buckets/${bucketKey}/objects/${encodedKey}/signeds3upload`;

  // 1. Request a signed S3 upload URL.
  const signRes = await fetch(base, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store"
  });
  if (!signRes.ok) {
    throw new Error(`APS signeds3upload ${signRes.status}: ${await signRes.text()}`);
  }
  const signJson = await signRes.json();
  const uploadUrl = signJson.urls?.[0];
  const uploadKey = signJson.uploadKey;
  if (!uploadUrl || !uploadKey) {
    throw new Error("APS signeds3upload: missing urls/uploadKey in response");
  }

  // 2. PUT the bytes directly to S3 (no APS auth header on the S3 URL).
  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    body: buffer,
    cache: "no-store"
  });
  if (!putRes.ok) {
    throw new Error(`APS S3 PUT ${putRes.status}: ${await putRes.text()}`);
  }

  // 3. Finalize the upload.
  const completeRes = await fetch(base, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ uploadKey }),
    cache: "no-store"
  });
  if (!completeRes.ok) {
    throw new Error(`APS upload completion ${completeRes.status}: ${await completeRes.text()}`);
  }
  const completeJson = await completeRes.json();
  const objectId = completeJson.objectId;
  if (!objectId) {
    throw new Error("APS upload completion: missing objectId in response");
  }

  return { objectId, objectKey, urn: toBase64Url(objectId) };
}

/**
 * Submit a Model Derivative translation job.
 * @param {string} urnBase64  base64url-encoded source object URN
 * @param {Array<{type: string, views?: string[], advanced?: object}>} formats
 * @returns {Promise<object>} the job response JSON
 */
export async function submitTranslation(urnBase64, formats = [{ type: "obj" }]) {
  const token = await getApsToken();
  const res = await fetch(`${APS_BASE}/modelderivative/v2/designdata/job`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "x-ads-force": "true"
    },
    body: JSON.stringify({
      input: { urn: urnBase64 },
      output: { formats }
    }),
    cache: "no-store"
  });

  if (!res.ok) {
    throw new Error(`APS translation job ${res.status}: ${await res.text()}`);
  }
  return res.json();
}

/**
 * Fetch the translation manifest (poll this until status === "success").
 * @param {string} urnBase64
 * @returns {Promise<object>} manifest JSON
 */
export async function getManifest(urnBase64) {
  const token = await getApsToken();
  const res = await fetch(
    `${APS_BASE}/modelderivative/v2/designdata/${urnBase64}/manifest`,
    { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
  );
  if (!res.ok) {
    throw new Error(`APS manifest ${res.status}: ${await res.text()}`);
  }
  return res.json();
}

/**
 * Resolve a signed, time-limited download URL for a single derivative.
 * Uses the Model Derivative signedcookies endpoint (redirect suppressed so
 * we can read the signed URL rather than follow it).
 * @param {string} urnBase64
 * @param {string} derivativeUrn  the derivative's child urn from the manifest
 * @returns {Promise<string>} a signed download URL
 */
export async function getDerivativeDownloadUrl(urnBase64, derivativeUrn) {
  const token = await getApsToken();
  const url =
    `${APS_BASE}/modelderivative/v2/designdata/${urnBase64}/manifest/` +
    `${encodeURIComponent(derivativeUrn)}/signedcookies`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "manual",
    cache: "no-store"
  });

  // The endpoint 302-redirects to the CDN download URL.
  const location = res.headers.get("location");
  if (location) return location;

  if (!res.ok) {
    throw new Error(`APS derivative url ${res.status}: ${await res.text()}`);
  }
  // Some responses inline the URL in a JSON body instead of a redirect.
  const json = await res.json().catch(() => null);
  if (json?.url) return json.url;
  throw new Error("APS derivative url: no download location returned");
}

/**
 * Fetch the raw bytes of a derivative (convenience wrapper around
 * getDerivativeDownloadUrl for streaming back through a route handler).
 * @param {string} urnBase64
 * @param {string} derivativeUrn
 * @returns {Promise<Response>} the upstream fetch Response (stream body)
 */
export async function fetchDerivative(urnBase64, derivativeUrn) {
  const downloadUrl = await getDerivativeDownloadUrl(urnBase64, derivativeUrn);
  const res = await fetch(downloadUrl, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`APS derivative download ${res.status}: ${await res.text()}`);
  }
  return res;
}

/**
 * Derive the default bucket key when APS_BUCKET is unset.
 * Uses the first 12 chars of a lowercased client id for uniqueness.
 * @returns {string}
 */
export function defaultBucketKey() {
  if (process.env.APS_BUCKET) return process.env.APS_BUCKET;
  const prefix = (process.env.APS_CLIENT_ID || "aps")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 12);
  return `${prefix}-parametric-viewer`;
}
