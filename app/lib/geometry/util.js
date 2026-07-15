// Low-level mesh construction helpers for parametric templates.
// Everything works in millimeters, Y-up, and produces plain BufferGeometry
// triangle soup (non-indexed) that the NPR baker can color per-face.

import * as THREE from "three";

const CORNER_SEGS = 6; // samples per 90° corner arc — constant so loops always match

/** THREE.Shape rounded rectangle centered at origin in the XY plane. */
export function roundedRectShape(w, h, r) {
  const rr = Math.max(Math.min(r, w / 2 - 0.01, h / 2 - 0.01), 0.01);
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + rr, -h / 2);
  s.lineTo(w / 2 - rr, -h / 2);
  s.absarc(w / 2 - rr, -h / 2 + rr, rr, -Math.PI / 2, 0, false);
  s.lineTo(w / 2, h / 2 - rr);
  s.absarc(w / 2 - rr, h / 2 - rr, rr, 0, Math.PI / 2, false);
  s.lineTo(-w / 2 + rr, h / 2);
  s.absarc(-w / 2 + rr, h / 2 - rr, rr, Math.PI / 2, Math.PI, false);
  s.lineTo(-w / 2, -h / 2 + rr);
  s.absarc(-w / 2 + rr, -h / 2 + rr, rr, Math.PI, Math.PI * 1.5, false);
  return s;
}

/** Circular hole path (clockwise, opposite the CCW outer contour). */
export function circleHole(cx, cy, radius) {
  const p = new THREE.Path();
  p.absarc(cx, cy, radius, 0, Math.PI * 2, true);
  return p;
}

/** Rounded-rect hole path (clockwise). */
export function roundedRectHole(cx, cy, w, h, r) {
  const pts = roundedRectLoopXY(w, h, r).map(
    (p) => new THREE.Vector2(p.x + cx, p.y + cy)
  );
  pts.reverse(); // clockwise
  const path = new THREE.Path();
  path.setFromPoints(pts);
  path.closePath();
  return path;
}

/**
 * Sampled CCW loop of a rounded rect in the XY plane, centered at origin.
 * The point count is constant (4 corners × (CORNER_SEGS+1)) for every (w,h,r),
 * so loops with different insets can be bridged with quad strips.
 */
export function roundedRectLoopXY(w, h, r) {
  const rr = Math.max(Math.min(r, w / 2 - 0.01, h / 2 - 0.01), 0.01);
  const cx = w / 2 - rr;
  const cy = h / 2 - rr;
  const corners = [
    { x: cx, y: -cy, a0: -Math.PI / 2 }, // bottom-right
    { x: cx, y: cy, a0: 0 }, // top-right
    { x: -cx, y: cy, a0: Math.PI / 2 }, // top-left
    { x: -cx, y: -cy, a0: Math.PI } // bottom-left
  ];
  const pts = [];
  for (const c of corners) {
    for (let i = 0; i <= CORNER_SEGS; i += 1) {
      const a = c.a0 + (i / CORNER_SEGS) * (Math.PI / 2);
      pts.push(new THREE.Vector2(c.x + rr * Math.cos(a), c.y + rr * Math.sin(a)));
    }
  }
  return pts;
}

/**
 * Loop of THREE.Vector3 for a rounded rect footprint (w × d) at height y,
 * inset by `inset` on all sides. Lives in the XZ plane (Y-up). CCW seen from +Y.
 */
export function footprintLoop(w, d, r, inset, y) {
  const loop = roundedRectLoopXY(w - 2 * inset, d - 2 * inset, r - inset);
  return loop.map((p) => new THREE.Vector3(p.x, y, -p.y));
}

/** Push a quad strip between two equal-length 3D loops onto `positions`. */
export function pushStrip(positions, loopA, loopB) {
  const n = loopA.length;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    const a0 = loopA[i];
    const a1 = loopA[j];
    const b0 = loopB[i];
    const b1 = loopB[j];
    // Two triangles, wound so the face normal points outward when loopB is
    // above loopA and both are CCW from +Y.
    positions.push(a0.x, a0.y, a0.z, a1.x, a1.y, a1.z, b1.x, b1.y, b1.z);
    positions.push(a0.x, a0.y, a0.z, b1.x, b1.y, b1.z, b0.x, b0.y, b0.z);
  }
}

/**
 * Push a flat cap that fills `loop` at its own Y, facing up (+Y) or down.
 * Uses ShapeUtils triangulation (loop must be CCW from +Y).
 */
export function pushCap(positions, loop, facingUp) {
  const pts2 = loop.map((p) => new THREE.Vector2(p.x, -p.z));
  const tris = THREE.ShapeUtils.triangulateShape(pts2, []);
  for (const t of tris) {
    const [i0, i1, i2] = facingUp ? [t[0], t[1], t[2]] : [t[2], t[1], t[0]];
    positions.push(
      loop[i0].x, loop[i0].y, loop[i0].z,
      loop[i1].x, loop[i1].y, loop[i1].z,
      loop[i2].x, loop[i2].y, loop[i2].z
    );
  }
}

/**
 * Push a flat annular cap between an outer and inner loop (equal counts,
 * both CCW from +Y, same Y). facingUp=true → visible from above.
 */
export function pushAnnulus(positions, outer, inner, facingUp) {
  const n = outer.length;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    const o0 = outer[i];
    const o1 = outer[j];
    const i0 = inner[i];
    const i1 = inner[j];
    if (facingUp) {
      positions.push(o0.x, o0.y, o0.z, o1.x, o1.y, o1.z, i1.x, i1.y, i1.z);
      positions.push(o0.x, o0.y, o0.z, i1.x, i1.y, i1.z, i0.x, i0.y, i0.z);
    } else {
      positions.push(o0.x, o0.y, o0.z, i1.x, i1.y, i1.z, o1.x, o1.y, o1.z);
      positions.push(o0.x, o0.y, o0.z, i0.x, i0.y, i0.z, i1.x, i1.y, i1.z);
    }
  }
}

/**
 * Sampled circle loop in shape space (XY), clockwise, matching the 24-segment
 * sampling of boreGeometry rings so cap holes weld shut against bore walls.
 */
export function circleLoopXY(cx, cy, radius, segs = 24) {
  const pts = [];
  for (let i = 0; i < segs; i += 1) {
    const a = (i / segs) * Math.PI * 2;
    pts.push(new THREE.Vector2(cx + radius * Math.cos(a), cy - radius * Math.sin(a)));
  }
  return pts;
}

/**
 * Flat cap with holes at height y, built from EXPLICIT sampled loops (shape
 * space XY, mapped to world (x, y, -Y)) so its boundary vertices coincide
 * with strip rings / bore walls and weld shut — unlike ShapeGeometry, which
 * resamples outlines. outer2D must be CCW.
 */
export function pushCapWithHoles(positions, outer2D, holes2D, y, facingUp) {
  const tris = THREE.ShapeUtils.triangulateShape(outer2D, holes2D);
  const all = outer2D.concat(...holes2D);
  for (const t of tris) {
    const [i0, i1, i2] = facingUp ? [t[0], t[1], t[2]] : [t[2], t[1], t[0]];
    positions.push(
      all[i0].x, y, -all[i0].y,
      all[i1].x, y, -all[i1].y,
      all[i2].x, y, -all[i2].y
    );
  }
}

/** Wrap a positions array into a BufferGeometry (non-indexed, no normals). */
export function geometryFromPositions(positions) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return g;
}

/**
 * Swept prism: stack of rings over a rounded-rect footprint. `profile` is an
 * ordered list of { inset, y } from bottom to top. Adds bottom + top caps.
 */
export function sweptPrism(w, d, r, profile) {
  const positions = [];
  const loops = profile.map((p) => footprintLoop(w, d, r, p.inset, p.y));
  pushCap(positions, loops[0], false);
  for (let i = 0; i < loops.length - 1; i += 1) {
    pushStrip(positions, loops[i], loops[i + 1]);
  }
  pushCap(positions, loops[loops.length - 1], true);
  return geometryFromPositions(positions);
}

/**
 * Flat plate from a THREE.Shape (with holes) lying in the XZ plane at
 * height y, facing up or down. Used for floors/caps that need round holes.
 */
export function platedCapGeometry(shape, y, facingUp) {
  const geo = new THREE.ShapeGeometry(shape, CORNER_SEGS * 4);
  geo.rotateX(facingUp ? -Math.PI / 2 : Math.PI / 2);
  geo.translate(0, y, 0);
  return geo;
}

/**
 * Blind bore visual: open cylinder wall + bottom disk, axis -Y from yTop.
 * Returns one merged geometry (positions only).
 */
export function boreGeometry(cx, cz, radius, depth, yTop) {
  const positions = [];
  const segs = 24;
  for (let i = 0; i < segs; i += 1) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const x0 = cx + radius * Math.cos(a0);
    const z0 = cz + radius * Math.sin(a0);
    const x1 = cx + radius * Math.cos(a1);
    const z1 = cz + radius * Math.sin(a1);
    const yb = yTop - depth;
    // inward-facing wall (visible when looking into the bore)
    positions.push(x0, yTop, z0, x1, yb, z1, x1, yTop, z1);
    positions.push(x0, yTop, z0, x0, yb, z0, x1, yb, z1);
    // bottom disk facing up
    positions.push(cx, yb, cz, x1, yb, z1, x0, yb, z0);
  }
  return geometryFromPositions(positions);
}
