// "Gridfiniti" nesting-box builder — a visual reconstruction of the user's
// Fusion 360 template ("Gridfiniti base v3" / Gridfiniti Boxes Filled-in.f3d).
// Parameter names deliberately mirror the user parameters recovered from the
// .f3d archive: slotsWide / slotsDeep / slotsHigh / slotDimension /
// wallThiccness / nestingDepth / nestingRimWidth / nestingClearance /
// magnetDiameter / magnetThiccness.
//
// The system: open-top boxes on a 42mm slot module. The top of each wall has
// a stepped recess (`nestingRimWidth` wide, `nestingDepth` deep); the box
// above carries a matching foot plug on its underside that drops into that
// recess. Height follows the recovered Fusion expression
//   height = slotDimension * slotsHigh - nestingDepth
// so stacked boxes land exactly on the slot grid. All millimeters, Y-up.

import * as THREE from "three";
import {
  footprintLoop,
  pushStrip,
  pushCap,
  pushAnnulus,
  pushCapWithHoles,
  roundedRectLoopXY,
  circleLoopXY,
  geometryFromPositions,
  boreGeometry
} from "./util";

function mesh(geometry, matKey, explode) {
  const m = new THREE.Mesh(geometry);
  m.userData.matKey = matKey;
  if (explode) m.userData.explode = explode;
  m.castShadow = true;
  return m;
}

/**
 * @param {object} p
 *   slotsWide, slotsDeep (int slots), slotsHigh (int, height in slot units),
 *   slotDimension (mm, default 42), cornerRadius (mm),
 *   wallThickness, nestingDepth, nestingRimWidth, nestingClearance (mm),
 *   magnetHoles (bool), magnetDiameter, magnetDepth (mm),
 *   filled (bool — solid block instead of open box), color (palette key)
 * @returns {THREE.Group} parts in mm with userData.matKey / userData.explode
 */
export function buildNestBox(p) {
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
const matKey = p.color || "blue";

const W = slotsWide * slot - 2 * clearance;
const D = slotsDeep * slot - 2 * clearance;
const H = slotsHigh * slot - nestDepth; // recovered Fusion expression

// The wall-top recess starts `stepInset` in from the outer face and is
// `rimWidth` wide; the plug above is sized to drop into it with clearance.
const stepInset = Math.max(wt - rimWidth, 0.6);
const plugInset = stepInset + clearance;

const group = new THREE.Group();
const out = (inset, y) => footprintLoop(W, D, r, inset, y);

// --- bottom foot plug (nests into the recess of the box below) -----------
const lead = Math.min(0.8, nestDepth * 0.5);
const foot = [];
pushCap(foot, out(plugInset + lead, 0), false);
pushStrip(foot, out(plugInset + lead, 0), out(plugInset, lead));
pushStrip(foot, out(plugInset, lead), out(plugInset, nestDepth));
// underside ledge from the plug wall out to the body edge (faces down)
pushAnnulus(foot, out(0, nestDepth), out(plugInset, nestDepth), false);
group.add(mesh(geometryFromPositions(foot), matKey, [0, -18, 0]));

// --- body shell -----------------------------------------------------------
const body = [];
pushStrip(body, out(0, nestDepth), out(0, H));
if (filled) {
  // solid block: outer band + recessed inner plateau (still stackable)
  pushAnnulus(body, out(0, H), out(stepInset, H), true);
  pushStrip(body, out(stepInset, H), out(stepInset, H - nestDepth));
  pushCap(body, out(stepInset, H - nestDepth), true);
} else {
  // outer band of the wall top
  pushAnnulus(body, out(0, H), out(stepInset, H), true);
  // recess step wall (built downward so it faces the recess)
  pushStrip(body, out(stepInset, H), out(stepInset, H - nestDepth));
  // recess ledge the upper box rests on
  pushAnnulus(body, out(stepInset, H - nestDepth), out(wt, H - nestDepth), true);
}
group.add(mesh(geometryFromPositions(body), matKey, null));

  if (!filled) {
    // --- open cavity --------------------------------------------------------
    const floorTop = nestDepth + wt;
      const mx = W / 2 - wt - magnetR - 2;
      const mz = D / 2 - wt - magnetR - 2;
      const withMagnets = magnets && mx > magnetR && mz > magnetR;
      const cav = [];
    // inner wall built downward so it faces the cavity center
    pushStrip(cav, out(wt, H - nestDepth), out(wt, floorTop));
    if (withMagnets) {
      // Floor cap with real openings, triangulated from the SAME sampled
      // loops as the cavity wall ring and the bore walls so all seams weld.
      const floorOuter = roundedRectLoopXY(W - 2 * wt, D - 2 * wt, Math.max(r - wt, 0.02));
      const holes = [];
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          holes.push(circleLoopXY(sx * mx, -(sz * mz), magnetR));
        }
      }
      pushCapWithHoles(cav, floorOuter, holes, floorTop, true);
    } else {
      pushCap(cav, out(wt, floorTop), true);
    }
    group.add(mesh(geometryFromPositions(cav), matKey, null));

    // --- magnet bores in the floor corners ----------------------------------
    if (withMagnets) {
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const bore = mesh(
            boreGeometry(sx * mx, sz * mz, magnetR, magnetDepth, floorTop),
            matKey,
            null
          );
          bore.userData.shadeScale = 0.45;
          group.add(bore);
        }
      }
    }
  }

  return group;
}
