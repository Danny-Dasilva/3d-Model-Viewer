// Derived model metrics computed from built geometry (mm scale).
// Volume uses the signed-tetrahedron sum — exact for closed shells, and a
// good approximation for this app's mostly-closed triangle-soup parts.

import * as THREE from "three";

const PLA_G_PER_CM3 = 1.24;

/** Signed volume contribution of one triangle against the origin. */
function signedTetraVolume(a, b, c) {
  return a.dot(new THREE.Vector3().crossVectors(b, c)) / 6;
}

/**
 * Total enclosed volume of every mesh in a group, in cm³ (input mm).
 * @param {THREE.Object3D} group built template group (mm, world matrices current)
 */
export function groupVolumeCm3(group) {
  group.updateMatrixWorld(true);
  let total = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  group.traverse((child) => {
    if (!child.isMesh) return;
    const pos = child.geometry.attributes.position;
    if (!pos) return;
    const index = child.geometry.index;
    const count = index ? index.count : pos.count;
    let meshVol = 0;
    for (let i = 0; i < count; i += 3) {
      const i0 = index ? index.getX(i) : i;
      const i1 = index ? index.getX(i + 1) : i + 1;
      const i2 = index ? index.getX(i + 2) : i + 2;
      a.fromBufferAttribute(pos, i0);
      b.fromBufferAttribute(pos, i1);
      c.fromBufferAttribute(pos, i2);
      meshVol += signedTetraVolume(a, b, c);
    }
    // Meshes are built in place (identity local transforms except position);
    // translation does not change enclosed volume, scale is uniform 1 here.
    total += Math.abs(meshVol);
  });
  return total / 1000; // mm³ → cm³
}

/**
 * Compute display metrics for a template + params without touching the scene.
 * @returns {{ volumeCm3: number, weightG: number, triangles: number }}
 */
export function computeMetrics(template, params) {
  const group = template.builder(params);
  let triangles = 0;
  group.traverse((child) => {
    if (child.isMesh) {
      const pos = child.geometry.attributes.position;
      triangles += pos ? Math.floor((child.geometry.index?.count ?? pos.count) / 3) : 0;
    }
  });
  const volumeCm3 = groupVolumeCm3(group);
  const weightG = volumeCm3 * PLA_G_PER_CM3;
  // dispose the throwaway group
  group.traverse((child) => {
    if (child.isMesh) child.geometry.dispose();
  });
  return { volumeCm3, weightG, triangles };
}
