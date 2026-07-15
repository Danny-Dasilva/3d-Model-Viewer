// Parametric Gridfinity bin + baseplate builders (spec-accurate profiles).
// Sources: gridfinity.xyz specification + kennetek/gridfinity-rebuilt-openscad
// standard.scad. All dimensions in millimeters, Y-up, model resting on y=0.
//
// Key spec numbers:
//   42 × 42 grid pitch, 7mm height unit, 41.5 base-top square, r 3.75,
//   base profile chamfer stack 0.8 / 1.8 / 2.15 (total 4.75, 2.95 inset),
//   stacking lip 4.4 tall, magnet holes Ø6.5 × 2.4 deep at ±13 (26mm apart).

import * as THREE from "three";
import {
  roundedRectShape,
  circleHole,
  roundedRectHole,
  footprintLoop,
  pushStrip,
  pushCap,
  pushAnnulus,
  geometryFromPositions,
  platedCapGeometry
} from "./util";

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

/** Blind bore drilled upward from an underside face (opening faces -Y). */
function boreUpGeometry(cx, cz, radius, depth, yBottom) {
  const positions = [];
  const segs = 24;
  const yTop = yBottom + depth;
  for (let i = 0; i < segs; i += 1) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const x0 = cx + radius * Math.cos(a0);
    const z0 = cz + radius * Math.sin(a0);
    const x1 = cx + radius * Math.cos(a1);
    const z1 = cz + radius * Math.sin(a1);
    // inward-facing wall
    positions.push(x0, yBottom, z0, x1, yBottom, z1, x1, yTop, z1);
    positions.push(x0, yBottom, z0, x1, yTop, z1, x0, yTop, z0);
    // ceiling disk facing down
    positions.push(cx, yTop, cz, x0, yTop, z0, x1, yTop, z1);
  }
  return geometryFromPositions(positions);
}

function mesh(geometry, matKey, explode) {
  const m = new THREE.Mesh(geometry);
  m.userData.matKey = matKey;
  if (explode) m.userData.explode = explode;
  m.castShadow = true;
  return m;
}

/** One base foot (shared geometry, translated per cell by the caller). */
function footGeometry(magnetHoles) {
  const positions = [];
  const profile = [
    { inset: BASE_INSET, y: 0 },
    { inset: 2.15, y: 0.8 },
    { inset: 2.15, y: 2.6 },
    { inset: 0, y: BASE_H }
  ];
  const loops = profile.map((p) =>
    footprintLoop(CELL_TOP, CELL_TOP, CELL_R, p.inset, p.y)
  );
  for (let i = 0; i < loops.length - 1; i += 1) {
    pushStrip(positions, loops[i], loops[i + 1]);
  }
  const walls = geometryFromPositions(positions);

  // Bottom cap — with optional magnet holes punched through it.
  const w = CELL_TOP - 2 * BASE_INSET;
  const shape = roundedRectShape(w, w, CELL_R - BASE_INSET);
  if (magnetHoles) {
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        shape.holes.push(circleHole(sx * MAGNET_POS, sy * MAGNET_POS, MAGNET_R));
      }
    }
  }
  const cap = platedCapGeometry(shape, 0, false);
  return { walls, cap };
}

/**
 * Stacking lip ring: outer wall H→H+4.4, narrow flat top, chamfered recess
 * so another bin's foot nests in. Recess walls face INTO the recess.
 */
function pushLip(positions, W, D, R, H, filled, wallInset) {
  const out = (inset, y) => footprintLoop(W, D, R, inset, y);
  const topFlat = 0.7;
  const recessInset = 2.6; // mirrors the base 2.15 chamfer + clearance
  // outer wall up
  pushStrip(positions, out(0, H), out(0, H + LIP_H));
  // flat top rim
  pushAnnulus(positions, out(0, H + LIP_H), out(topFlat, H + LIP_H), true);
  // chamfer down-in (upper-outer → lower-inner: faces up into the recess)
  pushStrip(positions, out(topFlat, H + LIP_H), out(recessInset, H + LIP_H - 1.9));
  // vertical recess wall (built downward so it faces the recess center)
  pushStrip(positions, out(recessInset, H + LIP_H - 1.9), out(recessInset, H + 0.7));
  if (filled) {
    pushCap(positions, out(recessInset, H + 0.7), true);
  } else if (wallInset >= recessInset) {
    pushAnnulus(positions, out(recessInset, H + 0.7), out(wallInset, H + 0.7), true);
  } else {
    // Lip overhangs the cavity: 45° support flare from recess edge down-out
    // to the cavity wall (an overhang ceiling — faces down into the cavity).
    const drop = recessInset - wallInset;
    pushStrip(positions, out(recessInset, H + 0.7), out(wallInset, H + 0.7 - drop));
  }
}

/**
 * Gridfinity bin.
 * @param {object} p
 *   gridX, gridY (int cells), heightUnits (int, 7mm units), filled (bool),
 *   wallThickness (mm), withLip (bool), magnetHoles (bool),
 *   divX, divY (int compartments), color (palette key)
 * @returns {THREE.Group} parts in mm with userData.matKey / userData.explode
 */
export function buildGridfinityBin(p) {
  const gridX = Math.max(1, Math.round(p.gridX ?? 2));
  const gridY = Math.max(1, Math.round(p.gridY ?? 1));
  const units = Math.max(2, Math.round(p.heightUnits ?? 6));
  const filled = Boolean(p.filled);
  const wt = Math.min(Math.max(p.wallThickness ?? 1.2, 0.8), 6);
  const withLip = p.withLip !== false;
  const magnets = Boolean(p.magnetHoles);
  const divX = Math.max(1, Math.round(p.divX ?? 1));
  const divY = Math.max(1, Math.round(p.divY ?? 1));
  const matKey = p.color || "yellow";

  const group = new THREE.Group();
  const W = gridX * PITCH - GAP;
  const D = gridY * PITCH - GAP;
  const H = units * UNIT_H;

  // --- base feet, one per cell ------------------------------------------
  const { walls: footWalls, cap: footCap } = footGeometry(magnets);
  for (let i = 0; i < gridX; i += 1) {
    for (let j = 0; j < gridY; j += 1) {
      const cx = (i - (gridX - 1) / 2) * PITCH;
      const cz = (j - (gridY - 1) / 2) * PITCH;
      const foot = mesh(footWalls.clone(), matKey, [0, -22, 0]);
      foot.position.set(cx, 0, cz);
      group.add(foot);
      const cap = mesh(footCap.clone(), matKey, [0, -22, 0]);
      cap.position.set(cx, 0, cz);
      group.add(cap);
      if (magnets) {
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const bore = mesh(
              boreUpGeometry(
                sx * MAGNET_POS,
                sz * MAGNET_POS,
                MAGNET_R,
                MAGNET_DEPTH,
                0
              ),
              matKey,
              [0, -22, 0]
            );
            bore.userData.shadeScale = 0.45;
            bore.position.set(cx, 0, cz);
            group.add(bore);
          }
        }
      }
    }
  }
  footWalls.dispose();
  footCap.dispose();

  // --- body ----------------------------------------------------------------
  const positions = [];
  const out = (inset, y) => footprintLoop(W, D, CELL_R, inset, y);
  // underside of the body slab (visible between/around feet)
  pushCap(positions, out(0, BASE_H), false);
  // outer wall
  pushStrip(positions, out(0, BASE_H), out(0, H));

  const floorTop = BASE_H + 2.05; // spec bridge height above the base profile

  if (filled) {
    if (withLip) {
      pushLip(positions, W, D, CELL_R, H, true, wt);
    } else {
      pushCap(positions, out(0, H), true);
    }
  } else if (withLip) {
    pushLip(positions, W, D, CELL_R, H, false, wt);
  } else {
    pushAnnulus(positions, out(0, H), out(wt, H), true);
  }

  const body = mesh(geometryFromPositions(positions), matKey, null);
  group.add(body);

  if (!filled) {
    // Inner cavity wall + floor as a separate piece.
    const cav = [];
    const cavTopY = withLip && wt < 2.6 ? H + 0.7 - (2.6 - wt) : H;
    // built downward so the wall faces the cavity center
    pushStrip(cav, out(wt, cavTopY), out(wt, floorTop));
    pushCap(cav, out(wt, floorTop), true);
    const cavity = mesh(geometryFromPositions(cav), matKey, null);
    group.add(cavity);

    // dividers
    const innerW = W - 2 * wt;
    const innerD = D - 2 * wt;
    const divT = 1.2;
    const divH = H - floorTop - (withLip ? 0.4 : 0);
    for (let i = 1; i < divX; i += 1) {
      const x = -innerW / 2 + (innerW / divX) * i;
      const g = new THREE.BoxGeometry(divT, divH, innerD);
      g.translate(x, floorTop + divH / 2, 0);
      group.add(mesh(g, matKey, [0, 30, 0]));
    }
    for (let j = 1; j < divY; j += 1) {
      const z = -innerD / 2 + (innerD / divY) * j;
      const g = new THREE.BoxGeometry(innerW, divH, divT);
      g.translate(0, floorTop + divH / 2, z);
      group.add(mesh(g, matKey, [0, 30, 0]));
    }
  }

  return group;
}

/**
 * Gridfinity baseplate: plate with one inverted-profile socket per cell.
 * @param {object} p gridX, gridY, color
 */
export function buildGridfinityBaseplate(p) {
  const gridX = Math.max(1, Math.round(p.gridX ?? 3));
  const gridY = Math.max(1, Math.round(p.gridY ?? 2));
  const matKey = p.color || "gray";

  const group = new THREE.Group();
  const W = gridX * PITCH;
  const D = gridY * PITCH;
  const T = BASE_H + 0.25; // plate height: socket profile + thin floor

  const openW = CELL_TOP + GAP; // 42.0 socket opening
  const openR = CELL_R + 0.25;

  // top cap with per-cell rounded-square openings
  const topShape = roundedRectShape(W, D, 4);
  const centers = [];
  for (let i = 0; i < gridX; i += 1) {
    for (let j = 0; j < gridY; j += 1) {
      const cx = (i - (gridX - 1) / 2) * PITCH;
      const cz = (j - (gridY - 1) / 2) * PITCH;
      centers.push([cx, cz]);
      // shape-space y maps to -z (footprintLoop convention)
      topShape.holes.push(roundedRectHole(cx, -cz, openW, openW, openR));
    }
  }
  group.add(mesh(platedCapGeometry(topShape, T, true), matKey, null));

  // plate outer wall + bottom
  const plate = [];
  const out = (inset, y) => footprintLoop(W, D, 4, inset, y);
  pushStrip(plate, out(0, 0), out(0, T));
  pushCap(plate, out(0, 0), false);
  group.add(mesh(geometryFromPositions(plate), matKey, null));

  // per-cell socket: inverted base profile descending from the opening.
  // Strips are built downward so they face into the socket.
  const socketPositions = [];
  const cell = (inset, y) => footprintLoop(openW, openW, openR, inset, y);
  const sock = [];
  pushStrip(sock, cell(0, T), cell(2.15, T - 2.15));
  pushStrip(sock, cell(2.15, T - 2.15), cell(2.15, T - 3.95));
  pushStrip(sock, cell(2.15, T - 3.95), cell(2.95, T - BASE_H));
  pushCap(sock, cell(2.95, T - BASE_H), true);
  for (const [cx, cz] of centers) {
    for (let k = 0; k < sock.length; k += 3) {
      socketPositions.push(sock[k] + cx, sock[k + 1], sock[k + 2] + cz);
    }
  }
  const sockets = mesh(geometryFromPositions(socketPositions), matKey, null);
  sockets.userData.shadeScale = 0.8;
  group.add(sockets);

  return group;
}
