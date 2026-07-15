// NPR (illustration-pinned) shading system, generalized from the cabinet
// configurator's BoxGeometry-only face materials to arbitrary BufferGeometry.
// Colors are BAKED into vertex colors at build time — materials stay unlit
// (MeshBasicMaterial) so the final pixel equals the authored RGB exactly.

import * as THREE from "three";
import * as BufferGeometryUtils from "three/examples/jsm/utils/BufferGeometryUtils.js";

export const palette = {
  amber: "#d8a41f",
  amberSoft: "#ffd040",
  black: "#120d0d",
  panelBlack: "#171313",
  blue: "#227cbc",
  green: "#23c86e",
  yellow: "#d8a41f",
  gray: "#6e6c6e",
  bg: "#4b4648"
};

// Canonical LIT-face colors per material key (matches the cabinet app).
export const LIT_COLORS = {
  blue: "#227cbc",
  green: "#23c86e",
  yellow: "#d8a41f",
  gray: "#6e6c6e",
  tan: "#c8a878",
  wirePanel: "#241a12"
};

// Per-axis shade factors (from the cabinet app's FACE_SHADE): upper/front/left
// faces read as LIT, bottom darkest, back and right in between. Slanted faces
// (chamfers) blend between neighbors for a smooth CAD-illustration look.
const AXIS_SHADE = {
  px: 0.62, // +x right (shadow)
  nx: 0.86, // -x left
  py: 1.0, // +y top (lit)
  ny: 0.55, // -y bottom
  pz: 1.0, // +z front (lit)
  nz: 0.8 // -z back
};

export const edgePalette = {
  blue: "#096a84",
  green: "#0e8549",
  yellow: "#241b08",
  gray: "#4d4a47",
  tan: "#5c4a2e",
  bore: "#241b08",
  wirePanel: palette.amber
};

/** Shade factor for a world-space normal — |n| weighted mix of axis factors. */
export function shadeForNormal(n) {
  const ax = Math.abs(n.x);
  const ay = Math.abs(n.y);
  const az = Math.abs(n.z);
  const sum = ax + ay + az || 1;
  const fx = n.x >= 0 ? AXIS_SHADE.px : AXIS_SHADE.nx;
  const fy = n.y >= 0 ? AXIS_SHADE.py : AXIS_SHADE.ny;
  const fz = n.z >= 0 ? AXIS_SHADE.pz : AXIS_SHADE.nz;
  return (ax * fx + ay * fy + az * fz) / sum;
}

/**
 * Bake axis-normal NPR shading into vertex colors on ANY BufferGeometry.
 * Returns a non-indexed clone with a `color` attribute; original untouched.
 * @param {THREE.BufferGeometry} geometry
 * @param {THREE.Matrix4} worldMatrix mesh.matrixWorld (call updateMatrixWorld first)
 * @param {string} baseHex LIT color for this part (e.g. LIT_COLORS.yellow)
 * @param {number} shadeScale optional extra multiplier (bores use ~0.5)
 */
export function bakeAxisNPR(geometry, worldMatrix, baseHex, shadeScale = 1) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const pos = g.attributes.position;
  const normalMat = new THREE.Matrix3().getNormalMatrix(worldMatrix);
  const base = new THREE.Color(baseHex);
  const colors = new Float32Array(pos.count * 3);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const n = new THREE.Vector3();
  const col = new THREE.Color();

  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    n.crossVectors(ab, ac).applyMatrix3(normalMat).normalize();
    const f = shadeForNormal(n) * shadeScale;
    col.copy(base).multiplyScalar(f);
    for (let k = 0; k < 3; k += 1) {
      colors[(i + k) * 3 + 0] = col.r;
      colors[(i + k) * 3 + 1] = col.g;
      colors[(i + k) * 3 + 2] = col.b;
    }
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

const _solidMat = new THREE.MeshBasicMaterial({ vertexColors: true });
const _wireFillMat = new THREE.MeshBasicMaterial({
  color: palette.panelBlack,
  transparent: true,
  opacity: 0.92
});

export function solidMaterial() {
  return _solidMat;
}

export function wireFillMaterial() {
  return _wireFillMat;
}

/**
 * Crisp CAD edge overlay: weld the (non-indexed) display geometry back into an
 * indexed one so EdgesGeometry sees real silhouettes instead of triangulation
 * noise, then threshold at ~26°.
 */
export function makeEdgeLines(geometry, colorHex, thresholdAngle = 26) {
  const welded = BufferGeometryUtils.mergeVertices(geometry.clone(), 1e-4);
  const edges = new THREE.EdgesGeometry(welded, thresholdAngle);
  welded.dispose();
  const line = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({ color: colorHex })
  );
  line.raycast = () => {};
  return line;
}

export function disposeObject(object) {
  object.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => {
          if (m !== _solidMat && m !== _wireFillMat) m.dispose();
        });
      } else if (child.material !== _solidMat && child.material !== _wireFillMat) {
        child.material.dispose();
      }
    }
  });
}

export function clearGroup(group) {
  while (group.children.length > 0) {
    const child = group.children.pop();
    disposeObject(child);
  }
}
