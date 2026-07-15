// Dependency-free, browser-side Fusion 360 .f3d inspector.
//
// A .f3d file is a ZIP archive. This module parses the archive without any
// external dependencies (no JSZip/pako) by reading the End Of Central Directory
// record, walking the central directory, and slicing local file data. Stored
// (method 0) entries are read directly; deflated (method 8) entries are inflated
// via the browser-native DecompressionStream('deflate-raw').
//
// From the extracted entries it pulls: the largest PNG preview, user parameters
// and expressions from the design BulkStream (stored as UTF-16LE strings), the
// number of design configurations and bodies, and a best-effort document name.

const TEXT_DECODER_UTF16 = new TextDecoder('utf-16le');

// Identifier / value / noise heuristics for BulkStream string mining.
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const INTERNAL_ID_RE = /^d\d+$/; // Fusion internal dimension ids like d70, d111
const VALUE_RE = /^-?[\d.]+ ?(mm|cm|in|deg)?$/;
const NOISE_NAMES = new Set([
  'User', 'Parameter', 'Sketch', 'Design', 'Component', 'Body', 'Bodies',
  'mm', 'cm', 'in', 'deg', 'inch', 'true', 'false', 'Active', 'Fusion',
  'XY', 'XZ', 'YZ', 'Origin', 'Root',
]);
const USER_PARAM_MARKER = 'User Parameter';
const isName = (s) => IDENT_RE.test(s) && !INTERNAL_ID_RE.test(s) && !NOISE_NAMES.has(s);

/**
 * Parse a Fusion 360 .f3d file entirely in the browser.
 *
 * @param {ArrayBuffer} buf - Raw bytes of the .f3d file.
 * @returns {Promise<{
 *   ok: boolean,
 *   error?: string,
 *   previewPng: Uint8Array | null,
 *   parameters: Array<{name: string, value: number|null, unit: string|null, raw: string|null}>,
 *   expressions: string[],
 *   configurationCount: number,
 *   bodyCount: number,
 *   entries: Array<{name: string, size: number}>,
 *   docName: string | null
 * }>} Parsed result. Never throws; on hard failure returns { ok:false, error }.
 */
export async function parseF3d(buf) {
  const result = {
    ok: false,
    previewPng: null,
    parameters: [],
    expressions: [],
    configurationCount: 0,
    bodyCount: 0,
    entries: [],
    docName: null,
  };
  try {
    const bytes = new Uint8Array(buf);
    const central = readCentralDirectory(bytes);
    if (!central.length) {
      return { ...result, error: 'no ZIP central directory found' };
    }

    result.entries = central.map((e) => ({ name: e.name, size: e.size }));
    result.configurationCount = central.filter((e) => /\.dsgcfg$/i.test(e.name)).length;
    result.bodyCount = central.filter((e) => /\.smb[a-z]*$/i.test(e.name)).length;

    // Pick the largest PNG preview.
    const previewEntry = central
      .filter((e) => /\/Previews\/.*\.png$/i.test(e.name))
      .sort((a, b) => b.size - a.size)[0];
    if (previewEntry) {
      try {
        result.previewPng = await extractEntry(bytes, previewEntry);
      } catch { /* preview is optional */ }
    }

    // Mine parameters/expressions/docName from the design BulkStream.
    const bulkEntry = central.find((e) => /Design.*\/BulkStream\.dat$/i.test(e.name))
      || central.find((e) => /BulkStream\.dat$/i.test(e.name));
    if (bulkEntry) {
      try {
        const bulk = await extractEntry(bytes, bulkEntry);
        const runs = extractUtf16Runs(bulk);
        const mined = mineParameters(runs);
        result.parameters = mined.parameters;
        result.expressions = mined.expressions;
        result.docName = guessDocName(runs);
      } catch { /* leave partial results */ }
    }

    result.ok = true;
    return result;
  } catch (err) {
    return { ...result, error: String(err && err.message ? err.message : err) };
  }
}

// ---------------------------------------------------------------------------
// ZIP parsing
// ---------------------------------------------------------------------------

/**
 * Read the ZIP central directory by locating the End Of Central Directory
 * record in the trailing bytes, then walking each central-directory header.
 * @param {Uint8Array} bytes
 * @returns {Array<{name: string, method: number, size: number, compSize: number, localOffset: number}>}
 */
function readCentralDirectory(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Scan the last 64KB (+22 min record) backwards for the EOCD signature.
  const scanStart = Math.max(0, bytes.length - (0x10000 + 22));
  let eocd = -1;
  for (let i = bytes.length - 22; i >= scanStart; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return [];

  const entryCount = view.getUint16(eocd + 10, true);
  let ptr = view.getUint32(eocd + 16, true); // central directory offset
  const entries = [];
  for (let n = 0; n < entryCount && ptr + 46 <= bytes.length; n++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break; // PK\x01\x02
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const size = view.getUint32(ptr + 24, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOffset = view.getUint32(ptr + 42, true);
    const name = bytesToString(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    entries.push({ name, method, size, compSize, localOffset });
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/**
 * Extract and decompress a single entry's data, honoring the local header's
 * own extra-field length (which can differ from the central directory).
 * @param {Uint8Array} bytes
 * @param {{name: string, method: number, compSize: number, localOffset: number}} entry
 * @returns {Promise<Uint8Array>}
 */
async function extractEntry(bytes, entry) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const lo = entry.localOffset;
  if (view.getUint32(lo, true) !== 0x04034b50) { // PK\x03\x04
    throw new Error('bad local header for ' + entry.name);
  }
  const nameLen = view.getUint16(lo + 26, true);
  const extraLen = view.getUint16(lo + 28, true);
  const dataStart = lo + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compSize;
  const slice = bytes.subarray(dataStart, dataEnd);
  if (entry.method === 0) return slice;
  if (entry.method === 8) return inflateRaw(slice);
  throw new Error('unsupported compression method ' + entry.method);
}

/**
 * Inflate raw DEFLATE data using the browser-native DecompressionStream.
 * @param {Uint8Array} slice
 * @returns {Promise<Uint8Array>}
 */
async function inflateRaw(slice) {
  // Copy into a standalone buffer so Blob receives exactly this region.
  const copy = slice.slice();
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const out = await new Response(stream).arrayBuffer();
  return new Uint8Array(out);
}

// ---------------------------------------------------------------------------
// String mining
// ---------------------------------------------------------------------------

/**
 * Extract UTF-16LE string runs (printable ASCII alternating with 0x00) along
 * with their starting byte offset.
 * @param {Uint8Array} data
 * @returns {Array<{text: string, offset: number}>}
 */
function extractUtf16Runs(data) {
  const runs = [];
  const n = data.length;
  let i = 0;
  while (i + 1 < n) {
    // A UTF-16LE printable char is [0x20..0x7e] followed by 0x00.
    if (data[i] >= 0x20 && data[i] <= 0x7e && data[i + 1] === 0x00) {
      const start = i;
      let j = i;
      while (j + 1 < n && data[j] >= 0x20 && data[j] <= 0x7e && data[j + 1] === 0x00) {
        j += 2;
      }
      const text = TEXT_DECODER_UTF16.decode(data.subarray(start, j));
      if (text.length >= 2) runs.push({ text, offset: start });
      i = j + 2;
    } else {
      i++;
    }
  }
  return runs;
}

/**
 * Mine user parameters and expressions from ordered UTF-16 string runs.
 *
 * Fusion stores the authoritative user-parameter names as a contiguous block of
 * identifier runs (interleaved with internal dNN dimension ids) that precedes the
 * first geometry blob (BREP/.smb). Numeric values live in separate records of the
 * form [name][value]['User Parameter'] scattered among model-feature noise. We use
 * the definition block for names and the marker records for values, then union in
 * any additional names referenced by expression strings.
 *
 * @param {Array<{text: string, offset: number}>} runs
 * @returns {{parameters: Array<object>, expressions: string[]}}
 */
function mineParameters(runs) {
  // 1. Authoritative name list: identifiers before the first geometry blob run.
  let blobIdx = runs.findIndex((r) => /BREP\.|\.smb/i.test(r.text));
  if (blobIdx < 0) blobIdx = runs.length;
  const order = [];
  const paramSet = new Set();
  for (let i = 0; i < blobIdx; i++) {
    const t = runs[i].text;
    if (isName(t) && !paramSet.has(t)) { paramSet.add(t); order.push(t); }
  }
  const looseFallback = paramSet.size === 0;

  const rawByName = new Map(); // name -> raw value string

  // 2. Attach values from [name][value]['User Parameter'] marker records.
  for (let idx = 0; idx < runs.length; idx++) {
    if (runs[idx].text !== USER_PARAM_MARKER) continue;
    const markerOffset = runs[idx].offset;

    // The value (if any) is the run immediately before the marker: a string that
    // carries a digit but is not itself a parameter name.
    let value = null;
    const prev = runs[idx - 1];
    if (prev && prev.text !== USER_PARAM_MARKER && /\d/.test(prev.text)
        && !paramSet.has(prev.text)) {
      value = prev.text.trim();
    }

    // The name is the nearest preceding known parameter (within 6 runs / 400 bytes).
    // Restricting to the known set avoids grabbing model-feature dimensions
    // (TaperAngle, Side1Offset, ...) that also sit near markers.
    let name = null;
    for (let k = idx - 1; k >= 0 && k >= idx - 6; k--) {
      if (markerOffset - runs[k].offset > 400) break;
      const t = runs[k].text;
      if (paramSet.has(t)) { name = t; break; }
      if (looseFallback && isName(t)) { name = t; break; }
    }
    if (!name) continue;
    if (looseFallback && !paramSet.has(name)) { paramSet.add(name); order.push(name); }
    if (value && !rawByName.has(name)) rawByName.set(name, value);
  }

  // 3. Expression strings + any parameter names they reference.
  const expressions = [];
  const seenExpr = new Set();
  for (const run of runs) {
    const s = run.text;
    if (s === USER_PARAM_MARKER) continue;
    // Real expressions use spaced operators or a leading unary minus; this
    // excludes GUIDs and file names whose hyphens are never space-delimited.
    if (!/[*/]/.test(s) && !/ [+-] /.test(s) && !/^-[A-Za-z]/.test(s)) continue;
    const idents = s.match(/[A-Za-z_][A-Za-z0-9_]*/g) || [];
    const refs = idents.filter((t) => isName(t));
    if (!refs.length) continue;
    if (!seenExpr.has(s)) { seenExpr.add(s); expressions.push(s); }
    for (const ref of refs) {
      if (!paramSet.has(ref)) { paramSet.add(ref); order.push(ref); }
    }
  }

  // 4. Assemble parameters in first-seen order.
  const parameters = order.map((name) => {
    const raw = rawByName.get(name) || null;
    const parsed = parseValue(raw);
    return { name, value: parsed.value, unit: parsed.unit, raw };
  });

  return { parameters, expressions };
}

/**
 * Parse a value string like "2.4 mm" into a numeric value + unit.
 * @param {string|null} raw
 * @returns {{value: number|null, unit: string|null}}
 */
function parseValue(raw) {
  if (!raw) return { value: null, unit: null };
  const m = raw.trim().match(/^(-?[\d.]+)\s*(mm|cm|in|deg)?$/);
  if (!m) return { value: null, unit: null };
  const num = Number(m[1]);
  return { value: Number.isFinite(num) ? num : null, unit: m[2] || null };
}

/**
 * Best-effort guess of the document display name: the longest early string that
 * contains a space and does not look like a Fusion feature/dimension label.
 * Returns null when nothing convincing is found (the name often lives only in the
 * external file name).
 * @param {Array<{text: string, offset: number}>} runs
 * @returns {string|null}
 */
function guessDocName(runs) {
  const SYSTEM = /User Parameter|Parameter|Configuration|BulkStream|MetaStream|Dimension|Pattern|Sketch|Extrude|Material|Offset|Angle|Distance|Fillet|Chamfer|Mirror|Revolve|Sweep|Loft/i;
  let best = null;
  const limit = Math.min(runs.length, 400);
  for (let i = 0; i < limit; i++) {
    const s = runs[i].text.trim();
    if (!s.includes(' ') || s.length < 5 || s.length > 60) continue;
    if (SYSTEM.test(s)) continue;
    if (VALUE_RE.test(s)) continue;
    if (!/^[\x20-\x7e]+$/.test(s)) continue;
    if (!/[A-Za-z]/.test(s)) continue;
    if (!best || s.length > best.length) best = s;
  }
  return best;
}

/**
 * Decode an ASCII/UTF-8 byte range to a string (used for ZIP entry names).
 * @param {Uint8Array} sub
 * @returns {string}
 */
function bytesToString(sub) {
  let out = '';
  for (let i = 0; i < sub.length; i++) out += String.fromCharCode(sub[i]);
  try { return decodeURIComponent(escape(out)); } catch { return out; }
}
