/**
 * Onshape REST API server-side helper.
 *
 * Implements API-key HMAC-SHA256 request signing and thin wrappers around the
 * configuration + STL/glTF export endpoints. Signing and secrets stay on the
 * server; the browser only ever talks to same-origin route handlers.
 *
 * No external dependencies — uses global fetch and node:crypto only.
 */

import crypto from "node:crypto";

/**
 * True when both Onshape API keys are present in the environment.
 * @returns {boolean}
 */
export function onshapeConfigured() {
  // Disabled by default: requires an explicit ONSHAPE_ENABLED=true opt-in on
  // top of the API keys so a deployed instance never exposes the connector
  // unintentionally.
  return (
    process.env.ONSHAPE_ENABLED === "true" &&
    Boolean(process.env.ONSHAPE_ACCESS_KEY && process.env.ONSHAPE_SECRET_KEY)
  );
}

/** Resolve the Onshape base URL (no trailing slash). */
function baseUrl() {
  return (process.env.ONSHAPE_BASE_URL || "https://cad.onshape.com").replace(/\/+$/, "");
}

/**
 * Generate a random alphanumeric nonce (>=16 chars) for a single request.
 * @param {number} [len]
 * @returns {string}
 */
function makeNonce(len = 25) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) out += chars[bytes[i] % chars.length];
  return out;
}

/**
 * Build the signed request headers for one Onshape call.
 * The string-to-sign is the six fields joined by "\n", lowercased:
 *   method, nonce, date, contentType, path, query
 * @param {string} method   uppercase HTTP method
 * @param {string} path     URL pathname (no query)
 * @param {string} query    query string without leading "?"
 * @param {string} contentType
 * @param {string} accept
 * @returns {Record<string, string>}
 */
function signHeaders(method, path, query, contentType, accept) {
  const nonce = makeNonce();
  const date = new Date().toUTCString();

  const stringToSign = `${method}\n${nonce}\n${date}\n${contentType}\n${path}\n${query}\n`.toLowerCase();

  const signature = crypto
    .createHmac("sha256", process.env.ONSHAPE_SECRET_KEY)
    .update(stringToSign)
    .digest("base64");

  return {
    Date: date,
    "On-Nonce": nonce,
    "Content-Type": contentType,
    Accept: accept,
    Authorization: `On ${process.env.ONSHAPE_ACCESS_KEY}:HmacSHA256:${signature}`
  };
}

/**
 * Perform a signed Onshape API request. Handles 307 redirects (common for
 * export endpoints) by re-signing a fresh Authorization header against the
 * redirect target, whose path/query differ from the original.
 *
 * @param {string} method  HTTP method (GET, POST, ...)
 * @param {string} path    API path beginning with "/api/..."
 * @param {object} [opts]
 * @param {Record<string, string|number|boolean>} [opts.query]
 * @param {object} [opts.body]     JSON body (POST/PUT)
 * @param {string} [opts.accept]   Accept header (default application/json)
 * @param {number} [opts.maxRedirects]
 * @returns {Promise<Response>} the final fetch Response
 */
export async function onshapeFetch(method, path, opts = {}) {
  const { query, body, accept = "application/json", maxRedirects = 5 } = opts;
  const upperMethod = method.toUpperCase();
  const contentType = "application/json";

  const queryString = query
    ? new URLSearchParams(
        Object.fromEntries(
          Object.entries(query)
            .filter(([, v]) => v !== undefined && v !== null && v !== "")
            .map(([k, v]) => [k, String(v)])
        )
      ).toString()
    : "";

  let url = `${baseUrl()}${path}${queryString ? `?${queryString}` : ""}`;
  const requestBody = body !== undefined ? JSON.stringify(body) : undefined;

  for (let redirect = 0; redirect <= maxRedirects; redirect++) {
    const parsed = new URL(url);
    const query0 = parsed.search.replace(/^\?/, "");
    const headers = signHeaders(upperMethod, parsed.pathname, query0, contentType, accept);

    const res = await fetch(url, {
      method: upperMethod,
      headers,
      body: requestBody,
      redirect: "manual",
      cache: "no-store"
    });

    // 3xx redirects keep method + body; re-sign against the new URL and retry.
    if (res.status === 307 || res.status === 308 || res.status === 302 || res.status === 301) {
      const location = res.headers.get("location");
      if (!location) return res;
      url = new URL(location, url).toString();
      continue;
    }
    return res;
  }
  throw new Error("Onshape request exceeded maximum redirects");
}

/**
 * Fetch the configuration definition (parameters + options) of an element.
 * @param {string} did   document id
 * @param {string} wvmType  "w" | "v" | "m"
 * @param {string} wvmId  workspace/version/microversion id
 * @param {string} eid   element id
 * @returns {Promise<object>} configuration parameters JSON
 */
export async function getConfiguration(did, wvmType, wvmId, eid) {
  const res = await onshapeFetch(
    "GET",
    `/api/v6/elements/d/${did}/${wvmType}/${wvmId}/e/${eid}/configuration`
  );
  if (!res.ok) {
    throw new Error(`Onshape getConfiguration ${res.status}: ${await res.text()}`);
  }
  return res.json();
}

/**
 * Encode a chosen set of parameter values into an Onshape configuration string.
 * @param {string} did
 * @param {string} eid
 * @param {Array<{parameterId: string, parameterValue: string}>} params
 * @returns {Promise<object>} { encodedId, queryParam, ... }
 */
export async function encodeConfiguration(did, eid, params) {
  const res = await onshapeFetch(
    "POST",
    `/api/v6/elements/d/${did}/e/${eid}/configurationencodings`,
    { body: { parameters: params, standardContentParametersId: "" } }
  );
  if (!res.ok) {
    throw new Error(`Onshape encodeConfiguration ${res.status}: ${await res.text()}`);
  }
  return res.json();
}

/**
 * Export a Part Studio as binary STL. Follows the 307 redirect to S3.
 * @param {string} did
 * @param {string} wvmType
 * @param {string} wvmId
 * @param {string} eid
 * @param {object} [opts]
 * @param {string} [opts.configuration]  encoded configuration query param
 * @param {string} [opts.units]          inch|millimeter|meter (default millimeter)
 * @returns {Promise<ArrayBuffer>} the STL bytes
 */
export async function exportStl(did, wvmType, wvmId, eid, opts = {}) {
  const { configuration, units = "millimeter" } = opts;
  const res = await onshapeFetch(
    "GET",
    `/api/v6/partstudios/d/${did}/${wvmType}/${wvmId}/e/${eid}/stl`,
    {
      query: { mode: "binary", units, scale: 1, configuration },
      accept: "application/vnd.onshape.v1+octet-stream"
    }
  );
  if (!res.ok) {
    throw new Error(`Onshape exportStl ${res.status}: ${await res.text()}`);
  }
  return res.arrayBuffer();
}

/**
 * Export a Part Studio as binary glTF (GLB). Follows the 307 redirect to S3.
 * @param {string} did
 * @param {string} wvmType
 * @param {string} wvmId
 * @param {string} eid
 * @param {object} [opts]
 * @param {string} [opts.configuration]  encoded configuration query param
 * @returns {Promise<ArrayBuffer>} the GLB bytes
 */
export async function exportGltf(did, wvmType, wvmId, eid, opts = {}) {
  const { configuration } = opts;
  const res = await onshapeFetch(
    "GET",
    `/api/v6/partstudios/d/${did}/${wvmType}/${wvmId}/e/${eid}/gltf`,
    {
      query: { configuration },
      accept: "model/gltf-binary"
    }
  );
  if (!res.ok) {
    throw new Error(`Onshape exportGltf ${res.status}: ${await res.text()}`);
  }
  return res.arrayBuffer();
}
