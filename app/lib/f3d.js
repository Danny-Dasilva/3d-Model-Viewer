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

// A bare unit token that Fusion writes between a marker and the parameter name.
const UNIT_RE = /^(mm|cm|in|deg)$/;
// A geometry/feature context run. A numeric run directly preceded by one of these
// is a sketch/feature dimension (e.g. "5 mm" after "Sketch"), NOT a user-parameter
// value — the classic cross-boundary trap that made nestingDepth mine "5 mm".
const FEATURE_RE = /^(fx:|Sketch|Extrude|Revolve|Sweep|Loft|Fillet|Chamfer|Mirror|Pattern|Hole|Thread|Shell|Draft|Rib|Web|Coil|Pipe|Thicken|Split|Combine|Move|Plane|Axis)\b/i;
const DIMENSION_RE = /Dimension/i;
const isFeatureCtx = (s) => FEATURE_RE.test(s) || DIMENSION_RE.test(s);
const isNumericRun = (s) => VALUE_RE.test(s) && /\d/.test(s);
const isExprRun = (s) => /[*/]/.test(s) || / [+-] /.test(s) || /^-[A-Za-z]/.test(s);

/**
 * Classify a parameter name into a unit class from its naming convention.
 * Counts (slotsWide/High/Deep, *Count) must never carry a length unit; length
 * params (*Width/*Depth/*Diameter/*Thiccness/*Dimension/...) expect mm.
 * @param {string} name
 * @returns {'count'|'length'|'angle'|'unknown'}
 */
function unitClassOf(name) {
  if (/^slots(Wide|High|Deep)$/i.test(name) || /(Count|Qty|Number|Num)$/i.test(name)
      || /^num[A-Z]/.test(name)) return 'count';
  if (/(Angle|Rotation)$/i.test(name)) return 'angle';
  if (/(Width|Depth|Diameter|Thicc?ness|Dimension|Radius|Height|Fillet|Clearance|Length|Offset|Distance|Gap|Margin)$/i.test(name)) return 'length';
  return 'unknown';
}

/**
 * Unit class of a resolved value's unit token.
 * @param {string|null} unit
 * @returns {'count'|'length'|'angle'}
 */
function valueClassOf(unit) {
  if (!unit) return 'count'; // unitless -> count / ratio
  if (unit === 'deg') return 'angle';
  return 'length'; // mm | cm | in
}

/**
 * Parse a Fusion 360 .f3d file entirely in the browser.
 *
 * @param {ArrayBuffer} buf - Raw bytes of the .f3d file.
 * @returns {Promise<{
 *   ok: boolean,
 *   error?: string,
 *   previewPng: Uint8Array | null,
 *   parameters: Array<{name: string, value: number|null, unit: string|null, raw: string|null, confidence: number}>,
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
 * Layout (observed in real .f3d BulkStreams). Names are first listed as a
 * contiguous definition block of identifier runs (interleaved with internal dNN
 * ids) that precedes the first geometry blob — this gives the authoritative
 * order. Each user parameter then has one 'User Parameter' marker record laid out
 * as:  [value] 'User Parameter' [unit] [name]  — the resolved value precedes the
 * marker, the name follows it.
 *
 * The previous greedy scan bled across record boundaries (binding one record's
 * value to a neighbor's name) and had no exclusivity, so magnetDiameter grabbed
 * 2.4 while 6.5 was orphaned. This replacement segments by markers, collects both
 * the before-marker and after-name numeric candidates per record (excluding
 * sketch/feature dimensions and operator expressions), and resolves a strict
 * one-to-one assignment: values are keyed by byte offset so each binds at most
 * one name, count-class names can never take a length value, and a
 * constraint-propagation solve binds the fully-forced (single-candidate) names
 * first so a contested neighbor is left unbound rather than stealing a value.
 *
 * @param {Array<{text: string, offset: number}>} runs
 * @returns {{parameters: Array<object>, expressions: string[]}}
 */
function mineParameters(runs) {
  const n = runs.length;

  // 1. Authoritative name order: identifiers before the first geometry blob run.
  let blobIdx = runs.findIndex((r) => /BREP\.|\.smb/i.test(r.text));
  if (blobIdx < 0) blobIdx = n;
  const order = [];
  const defIndex = new Map();
  const paramSet = new Set();
  for (let i = 0; i < blobIdx; i++) {
    const t = runs[i].text;
    if (isName(t) && !paramSet.has(t)) { defIndex.set(t, order.length); paramSet.add(t); order.push(t); }
  }

  // 2. Marker segmentation: one record per 'User Parameter' marker, bounded by
  //    its neighbors. The name is the first identifier after the marker (past the
  //    bare unit token); value candidates are drawn strictly within the record.
  const markerIdxs = [];
  for (let i = 0; i < n; i++) if (runs[i].text === USER_PARAM_MARKER) markerIdxs.push(i);

  const records = [];
  for (let m = 0; m < markerIdxs.length; m++) {
    const markerIdx = markerIdxs[m];
    const prevMi = m > 0 ? markerIdxs[m - 1] : -1;
    const nextMi = m + 1 < markerIdxs.length ? markerIdxs[m + 1] : n;

    // Name: first identifier run after the marker (skipping a bare unit token).
    let nameIdx = -1;
    for (let k = markerIdx + 1; k < nextMi; k++) {
      const t = runs[k].text;
      if (UNIT_RE.test(t)) continue;
      if (isName(t)) { nameIdx = k; break; }
    }
    if (nameIdx < 0) continue;
    records.push({ markerIdx, nameIdx, prevMi, nextMi, name: runs[nameIdx].text });
  }

  // 3. Per-record value candidates (before-marker + after-name), one-to-one keyed
  //    by byte offset. Each candidate carries a score; feature-context numerics
  //    (sketch dimensions) and operator expressions are rejected.
  //
  // The layout packs a parameter's value tightly against its marker/name, so the
  // scan windows are deliberately narrow: a numeric only counts as this record's
  // value when it sits within a few runs and a small byte gap of the anchor. That
  // is what stops a distant feature-block numeric (e.g. a Sweep's "1.00") from
  // masquerading as nestingClearance's value.
  const MAX_GAP = 4000; // score-normalization ceiling
  const BEFORE_GAP = 160; // bytes: value directly precedes the marker
  const AFTER_GAP = 260; // bytes: value directly follows the name
  const STEP_CAP = 4; // runs to look past intervening noise before giving up
  const scanBack = (fromIdx, stopIdx, refOffset) => {
    for (let k = fromIdx, steps = 0; k > stopIdx && steps < STEP_CAP; k--, steps++) {
      if (refOffset - runs[k].offset > BEFORE_GAP) break;
      const t = runs[k].text;
      if (!isNumericRun(t) || isExprRun(t)) continue;
      if (k > 0 && isFeatureCtx(runs[k - 1].text)) continue; // sketch dimension
      return k;
    }
    return -1;
  };
  const scanFwd = (fromIdx, stopIdx, refOffset) => {
    for (let k = fromIdx, steps = 0; k < stopIdx && steps < STEP_CAP; k++, steps++) {
      if (runs[k].offset - refOffset > AFTER_GAP) break;
      const t = runs[k].text;
      if (!isNumericRun(t) || isExprRun(t)) continue;
      if (k > 0 && isFeatureCtx(runs[k - 1].text)) continue; // sketch dimension
      return k;
    }
    return -1;
  };

  const makeCandidate = (runIdx, relation, rec) => {
    const run = runs[runIdx];
    const parsed = parseValue(run.text.trim());
    const nameClass = unitClassOf(rec.name);
    const valClass = valueClassOf(parsed.unit);
    // Hard rule: a count never carries a length unit (kills slotsDeep <- "42 mm").
    if (nameClass === 'count' && valClass === 'length') return null;
    const refOffset = relation === 'before' ? runs[rec.markerIdx].offset : run.offset;
    const byteDist = Math.abs(refOffset - run.offset);
    const agree = nameClass !== 'unknown' && nameClass === valClass;
    const lengthMismatch = nameClass === 'length' && valClass !== 'length';
    const score = (relation === 'before' ? 1.0 : 0.7)
      - Math.min(byteDist, MAX_GAP) / MAX_GAP * 0.3
      + (agree ? 0.25 : 0)
      - (lengthMismatch ? 0.3 : 0);
    return {
      key: run.offset, raw: run.text.trim(), value: parsed.value, unit: parsed.unit,
      relation, score, agree, lengthMismatch,
    };
  };

  for (const rec of records) {
    const cands = [];
    const bIdx = scanBack(rec.markerIdx - 1, rec.prevMi, runs[rec.markerIdx].offset);
    if (bIdx >= 0) { const c = makeCandidate(bIdx, 'before', rec); if (c) cands.push(c); }
    const aIdx = scanFwd(rec.nameIdx + 1, rec.nextMi, runs[rec.nameIdx].offset);
    if (aIdx >= 0 && (bIdx < 0 || runs[aIdx].offset !== runs[bIdx].offset)) {
      const c = makeCandidate(aIdx, 'after', rec); if (c) cands.push(c);
    }
    rec.cands = cands;
  }

  // 4. One-to-one assignment by constraint propagation. Each round, every record
  //    that currently has exactly one available candidate (a forced binding) is
  //    assigned as a batch — resolving intra-batch collisions by score — before
  //    any multi-candidate record competes. This keeps a singly-valued name (its
  //    only value taken by a neighbor before it could bind) from being starved:
  //    nestingDepth and nestingClearance each claim their unique value while the
  //    doubly-valued nestingRimWidth is deferred and ends up unbound. When no
  //    forced record remains, the single highest-scoring candidate is assigned.
  const usedKeys = new Set();
  const assigned = new Map(); // record -> candidate
  const pending = new Set(records);
  while (pending.size) {
    const avail = new Map(); // record -> available candidates
    for (const rec of pending) {
      const a = rec.cands.filter((c) => !usedKeys.has(c.key));
      if (a.length) avail.set(rec, a);
    }
    if (!avail.size) break; // remaining records have no options -> null

    const forced = [...avail.entries()]
      .filter(([, a]) => a.length === 1)
      .map(([rec, a]) => ({ rec, cand: a[0] }))
      .sort((x, y) => y.cand.score - x.cand.score);
    if (forced.length) {
      for (const { rec, cand } of forced) {
        if (usedKeys.has(cand.key)) continue; // claimed by a higher-score peer
        assigned.set(rec, cand);
        usedKeys.add(cand.key);
        pending.delete(rec);
      }
      continue;
    }

    // No forced record: take the globally best-scoring available candidate.
    let bestRec = null, bestCand = null;
    for (const [rec, a] of avail) {
      const b = a.reduce((p, q) => (q.score > p.score ? q : p));
      if (!bestCand || b.score > bestCand.score) { bestRec = rec; bestCand = b; }
    }
    assigned.set(bestRec, bestCand);
    usedKeys.add(bestCand.key);
    pending.delete(bestRec);
  }

  // Collect resolved bindings; register any marker names missing from the def
  // block, keeping definition order as the primary sort.
  const boundByName = new Map(); // name -> candidate
  for (const rec of records) {
    if (!paramSet.has(rec.name)) { defIndex.set(rec.name, order.length); paramSet.add(rec.name); order.push(rec.name); }
    const cand = assigned.get(rec);
    if (cand && !boundByName.has(rec.name)) boundByName.set(rec.name, cand);
  }

  // 5. Expression strings + any parameter names they reference.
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

  // 6. Assemble parameters in definition order, each with a scrape confidence.
  const parameters = order.map((name) => {
    const cand = boundByName.get(name) || null;
    if (!cand) return { name, value: null, unit: null, raw: null, confidence: 0 };
    const wasUnique = records.some((r) => r.name === name
      && r.cands.length === 1 && r.cands[0].key === cand.key);
    let confidence = 0.4
      + (cand.relation === 'before' ? 0.35 : 0.2)
      + (cand.agree ? 0.2 : 0)
      - (cand.lengthMismatch ? 0.25 : 0)
      + (wasUnique ? 0.1 : 0);
    confidence = Math.max(0, Math.min(1, confidence));
    return {
      name,
      value: cand.value,
      unit: cand.unit,
      raw: cand.raw,
      confidence: Math.round(confidence * 100) / 100,
    };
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
