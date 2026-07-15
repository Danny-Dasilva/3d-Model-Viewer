// Guaranteed-manifold solid builders for the parametric templates.
//
// These mirror the PARAMETER semantics of app/lib/geometry/{gridfinity,nestbox}.js
// but produce watertight manifold-3d solids via real boolean operations
// (union feet/body/lip, subtract cavity/magnet/socket volumes) instead of the
// unwelded triangle-soup shells the display path emits. Exact visual parity is
// NOT a goal; parameter fidelity and manifoldness are.
//
// Everything is built Z-up, resting on z=0, in millimeters. The cross-sections
// live in the XY plane and extrude along +Z. Conversion to the three.js Y-up
// frame happens in manifoldToGeometry() (index.js).
//
// The rounded-rect sampling is ported verbatim from geometry/util.js
// (roundedRectLoopXY) so this module stays standalone — no geometry/ imports.
//
// Boolean-union contacts must OVERLAP, not merely touch: a purely coplanar
// contact (feet-top meeting body-bottom, socket rims meeting at a shared knife
// edge) leaves disjoint components. Small deliberate overlaps/gaps below keep
// every result a single watertight manifold.

// --- shared Gridfinity spec constants (see geometry/gridfinity.js) -----------
const PITCH = 42;
const CELL_TOP = 41.5; // base foot top square
const CELL_R = 3.75;
const BASE_H = 4.75; // 0.8 + 1.8 + 2.15
const BASE_INSET = 2.95; // 0.8 + 2.15
const UNIT_H = 7;
const GAP = 0.5; // bin-to-bin clearance (0.25/side)
const LIP_H = 4.4;
const MAGNET_R = 3.25; // Ø6.5 fit hole for 6mm magnets
const MAGNET_DEPTH = 2.4;
const MAGNET_POS = 13; // ± from cell center (26mm spacing)

const CORNER_SEGS = 6; // samples per 90° arc (matches util.js)
const CYL_SEGS = 24;
const WELD = 0.2; // overlap depth that forces coplanar unions to fuse

/**
 * CCW sampled rounded-rect loop in XY centered at origin. Ported from
 * geometry/util.js roundedRectLoopXY; returns [x, y] pairs for a Manifold
 * SimplePolygon. Point count is constant so the clamping mirrors util.js.
 */
function roundedRectLoop(w, h, r) {
  const rr = Math.max(Math.min(r, w / 2 - 0.01, h / 2 - 0.01), 0.01);
  const cx = w / 2 - rr;
  const cy = h / 2 - rr;
  const corners = [
    { x: cx, y: -cy, a0: -Math.PI / 2 },
    { x: cx, y: cy, a0: 0 },
    { x: -cx, y: cy, a0: Math.PI / 2 },
    { x: -cx, y: -cy, a0: Math.PI }
  ];
  const pts = [];
  for (const c of corners) {
    for (let i = 0; i <= CORNER_SEGS; i += 1) {
      const a = c.a0 + (i / CORNER_SEGS) * (Math.PI / 2);
      pts.push([c.x + rr * Math.cos(a), c.y + rr * Math.sin(a)]);
    }
  }
  return pts;
}

/** A rounded-rect CrossSection (w × h, corner radius r) centered at origin. */
function section(mod, w, h, r) {
  return new mod.CrossSection(roundedRectLoop(w, h, r));
}

/** Straight rounded-rect prism spanning z0..z1. */
function prism(mod, w, h, r, z0, z1) {
  return section(mod, w, h, r).extrude(z1 - z0).translate(0, 0, z0);
}

/**
 * Tapered square prism spanning z0..z1: cross-section starts as a square of
 * side `sBot` (radius `rBot`) at z0 and is uniformly scaled to side `sTop` at
 * z1 (approximates the constant-margin base chamfers — square feet/sockets
 * only, so a scalar scaleTop is adequate).
 */
function taperedSquare(mod, sBot, rBot, sTop, z0, z1) {
  // scaleTop MUST be a Vec2 — a bare scalar only scales X in the WASM binding,
  // yielding a non-square (and disjoint) taper.
  const s = sTop / sBot;
  return section(mod, sBot, sBot, rBot)
    .extrude(z1 - z0, 0, 0, [s, s])
    .translate(0, 0, z0);
}

/** Vertical cylinder from z0..z1 at (cx, cy). */
function cylinder(mod, radius, z0, z1, cx, cy) {
  return mod.Manifold.cylinder(z1 - z0, radius, radius, CYL_SEGS).translate(
    cx,
    cy,
    z0
  );
}

/** Cell-center offsets for a gridX × gridY layout, centered on the origin. */
function cellCenters(gridX, gridY, pitch) {
  const centers = [];
  for (let i = 0; i < gridX; i += 1) {
    for (let j = 0; j < gridY; j += 1) {
      centers.push([
        (i - (gridX - 1) / 2) * pitch,
        (j - (gridY - 1) / 2) * pitch
      ]);
    }
  }
  return centers;
}

/**
 * One Gridfinity base foot (solid), centered at origin, resting on z=0.
 * Reproduces the 0.8 / 1.8 / 2.15 chamfer stack as three unioned segments.
 */
function footManifold(mod) {
  const sBottom = CELL_TOP - 2 * BASE_INSET; // 35.6 at z=0
  const sMid = CELL_TOP - 2 * 2.15; // 37.2 at the vertical section
  const seg1 = taperedSquare(mod, sBottom, CELL_R - BASE_INSET, sMid, 0, 0.8);
  const seg2 = prism(mod, sMid, sMid, CELL_R - 2.15, 0.8, 2.6);
  const seg3 = taperedSquare(mod, sMid, CELL_R - 2.15, CELL_TOP, 2.6, BASE_H);
  return mod.Manifold.union([seg1, seg2, seg3]);
}

/**
 * Gridfinity bin. Mirrors buildGridfinityBin(p) parameter semantics.
 * @returns {Manifold} watertight solid, Z-up, resting on z=0.
 */
export function buildBinManifold(mod, p = {}) {
  const gridX = Math.max(1, Math.round(p.gridX ?? 2));
  const gridY = Math.max(1, Math.round(p.gridY ?? 1));
  const units = Math.max(2, Math.round(p.heightUnits ?? 6));
  const filled = Boolean(p.filled);
  const wt = Math.min(Math.max(p.wallThickness ?? 1.2, 0.8), 6);
  const withLip = p.withLip !== false;
  const magnets = Boolean(p.magnetHoles);
  const divX = Math.max(1, Math.round(p.divX ?? 1));
  const divY = Math.max(1, Math.round(p.divY ?? 1));

  const W = gridX * PITCH - GAP;
  const D = gridY * PITCH - GAP;
  const H = units * UNIT_H;
  const floorTop = BASE_H + 2.05; // spec bridge height above the base profile

  // --- feet + body slab (slab bites into the feet tops so they fuse) --------
  const foot = footManifold(mod);
  const solids = [];
  for (const [cx, cy] of cellCenters(gridX, gridY, PITCH)) {
    solids.push(foot.translate(cx, cy, 0));
  }
  solids.push(prism(mod, W, D, CELL_R, BASE_H - WELD, H));
  let solid = mod.Manifold.union(solids);

  // --- cavity (open bins) ----------------------------------------------------
  if (!filled) {
    const cavity = prism(mod, W - 2 * wt, D - 2 * wt, CELL_R - wt, floorTop, H + 0.01);
    solid = solid.subtract(cavity);

    // dividers, sunk into the floor to avoid a coplanar boolean face
    const innerW = W - 2 * wt;
    const innerD = D - 2 * wt;
    const divT = 1.2;
    const divTop = withLip ? H - 0.4 : H;
    const divZ0 = floorTop - WELD;
    const divs = [];
    for (let i = 1; i < divX; i += 1) {
      const x = -innerW / 2 + (innerW / divX) * i;
      divs.push(prism(mod, divT, innerD, 0.01, divZ0, divTop).translate(x, 0, 0));
    }
    for (let j = 1; j < divY; j += 1) {
      const z = -innerD / 2 + (innerD / divY) * j;
      divs.push(prism(mod, innerW, divT, 0.01, divZ0, divTop).translate(0, z, 0));
    }
    if (divs.length) solid = mod.Manifold.union([solid, ...divs]);
  }

  // --- stacking lip: raised outer rim with a nesting recess ------------------
  if (withLip) {
    const recessInset = 2.6; // inner face of the lip (wider than the wall)
    const lipOuter = prism(mod, W, D, CELL_R, H - WELD, H + LIP_H);
    const lipVoid = prism(
      mod,
      W - 2 * recessInset,
      D - 2 * recessInset,
      CELL_R - recessInset,
      H - WELD,
      H + LIP_H + 0.01
    );
    const lipRing = lipOuter.subtract(lipVoid);
    solid = mod.Manifold.union([solid, lipRing]);
  }

  // --- magnet bores drilled up from each foot underside ----------------------
  if (magnets) {
    const bores = [];
    for (const [cx, cy] of cellCenters(gridX, gridY, PITCH)) {
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          bores.push(
            cylinder(mod, MAGNET_R, -0.01, MAGNET_DEPTH, cx + sx * MAGNET_POS, cy + sy * MAGNET_POS)
          );
        }
      }
    }
    solid = solid.subtract(mod.Manifold.union(bores));
  }

  return solid;
}

/**
 * Gridfinity baseplate. Mirrors buildGridfinityBaseplate(p): a plate with one
 * inverted base-profile socket per cell.
 * @returns {Manifold}
 */
export function buildBaseplateManifold(mod, p = {}) {
  const gridX = Math.max(1, Math.round(p.gridX ?? 3));
  const gridY = Math.max(1, Math.round(p.gridY ?? 2));

  const W = gridX * PITCH;
  const D = gridY * PITCH;
  const T = BASE_H + 0.25; // plate thickness: socket profile + thin floor
  // Socket opening. The spec value (CELL_TOP + GAP = 42) exactly tiles the
  // 42mm pitch, leaving a zero-thickness knife edge between neighbours that
  // splits the plate into pieces. Trim 0.4mm so a real (thin) shared wall
  // remains and the plate stays a single manifold.
  const openW = CELL_TOP + GAP - 0.4; // 41.6 socket opening
  const openR = CELL_R + 0.25; // 4.0

  let solid = prism(mod, W, D, 4, 0, T);

  // Inverted socket profile (negative of the foot), descending from the top.
  const sTop = openW; // at z=T
  const sMid = openW - 2 * 2.15;
  const sBot = openW - 2 * 2.95;
  const sockets = [];
  for (const [cx, cy] of cellCenters(gridX, gridY, PITCH)) {
    const segC = taperedSquare(mod, sBot, openR - 2.95, sMid, T - BASE_H, T - 3.95);
    const segB = prism(mod, sMid, sMid, openR - 2.15, T - 3.95, T - 2.15);
    const segA = taperedSquare(mod, sMid, openR - 2.15, sTop, T - 2.15, T + 0.01);
    sockets.push(mod.Manifold.union([segC, segB, segA]).translate(cx, cy, 0));
  }
  solid = solid.subtract(mod.Manifold.union(sockets));

  return solid;
}

/**
 * Nesting box (Gridfiniti). Mirrors buildNestBox(p): open-top box on a slot
 * module with a stepped nesting recess at the wall top and a foot plug beneath.
 * @returns {Manifold}
 */
export function buildNestboxManifold(mod, p = {}) {
  const slotsWide = Math.max(1, Math.round(p.slotsWide ?? 3));
  const slotsDeep = Math.max(1, Math.round(p.slotsDeep ?? 2));
  const slotsHigh = Math.max(1, Math.round(p.slotsHigh ?? 1));
  const slot = Math.min(Math.max(p.slotDimension ?? 42, 20), 100);
  const clearance = Math.min(Math.max(p.nestingClearance ?? 0.25, 0), 2);
  const wt = Math.min(Math.max(p.wallThickness ?? 2.4, 1), 8);
  const nestDepth = Math.min(Math.max(p.nestingDepth ?? 2.4, 0.5), 12);
  const rimWidth = Math.min(Math.max(p.nestingRimWidth ?? 1.2, 0.4), wt - 0.4);
  const magnets = Boolean(p.magnetHoles);
  const magnetR = Math.min(Math.max((p.magnetDiameter ?? 6.5) / 2, 1), 8);
  const magnetDepth = Math.min(Math.max(p.magnetDepth ?? 2.4, 0.5), 8);
  const filled = Boolean(p.filled);
  const r = Math.min(Math.max(p.cornerRadius ?? 5, 1), slot / 3);

  const W = slotsWide * slot - 2 * clearance;
  const D = slotsDeep * slot - 2 * clearance;
  const H = slotsHigh * slot - nestDepth; // recovered Fusion expression

  const stepInset = Math.max(wt - rimWidth, 0.6);
  const plugInset = stepInset + clearance;

  // foot plug (protrudes below the body, biting up into it) + body block
  const plug = prism(mod, W - 2 * plugInset, D - 2 * plugInset, Math.max(r - plugInset, 0.05), 0, nestDepth + WELD);
  const body = prism(mod, W, D, r, nestDepth, H);
  let solid = mod.Manifold.union([plug, body]);

  if (filled) {
    // recessed center plateau (a plug from above nests into it)
    const pocket = prism(
      mod,
      W - 2 * stepInset,
      D - 2 * stepInset,
      Math.max(r - stepInset, 0.05),
      H - nestDepth,
      H + 0.01
    );
    solid = solid.subtract(pocket);
  } else {
    const floorTop = nestDepth + wt;
    const cavity = prism(mod, W - 2 * wt, D - 2 * wt, Math.max(r - wt, 0.05), floorTop, H - nestDepth + 0.01);
    const recess = prism(
      mod,
      W - 2 * stepInset,
      D - 2 * stepInset,
      Math.max(r - stepInset, 0.05),
      H - nestDepth,
      H + 0.01
    );
    solid = solid.subtract(mod.Manifold.union([cavity, recess]));

    if (magnets) {
      const mx = W / 2 - wt - magnetR - 2;
      const mz = D / 2 - wt - magnetR - 2;
      if (mx > magnetR && mz > magnetR) {
        const bores = [];
        for (const sx of [-1, 1]) {
          for (const sy of [-1, 1]) {
            bores.push(cylinder(mod, magnetR, floorTop - 0.01, floorTop + magnetDepth, sx * mx, sy * mz));
          }
        }
        solid = solid.subtract(mod.Manifold.union(bores));
      }
    }
  }

  return solid;
}

/** template.id → manifold builder. */
export const MANIFOLD_BUILDERS = {
  "gridfinity-bin": buildBinManifold,
  "gridfinity-baseplate": buildBaseplateManifold,
  "nesting-box": buildNestboxManifold
};
