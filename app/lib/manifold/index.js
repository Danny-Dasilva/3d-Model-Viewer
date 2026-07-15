// Lazy manifold-3d WASM loader + Manifold → three.js geometry bridge.
//
// The WASM module is loaded on demand (first export) via dynamic import so the
// ~1MB payload never enters the initial bundle. In the browser the .wasm is
// fetched from /public (see next.config note); in Node the default
// import.meta.url resolution finds it next to manifold.js.

import * as THREE from "three";

let modulePromise = null;

/**
 * Resolve the singleton Manifold toplevel (setup() already run). Safe to call
 * repeatedly — the underlying WASM instance is created exactly once.
 * @returns {Promise<import('manifold-3d').ManifoldToplevel>}
 */
export function getManifoldModule() {
  if (!modulePromise) {
    modulePromise = (async () => {
      const { default: Module } = await import("manifold-3d");
      const options = {};
      // In the browser, serve the wasm as a static asset from /public so we
      // don't depend on webpack emitting it next to a hashed chunk.
      if (typeof window !== "undefined") {
        options.locateFile = (path) => (path.endsWith(".wasm") ? "/manifold.wasm" : path);
      }
      const wasm = await Module(options);
      wasm.setup();
      return wasm;
    })().catch((err) => {
      modulePromise = null; // allow a later retry
      throw err;
    });
  }
  return modulePromise;
}

/**
 * Convert a Manifold solid (Z-up, mm) into a THREE.BufferGeometry in the
 * three.js Y-up frame (rotate −90° about X so +Z → +Y), matching the display
 * builders' "resting on y=0" convention.
 * @param {import('manifold-3d').Manifold} manifold
 * @returns {THREE.BufferGeometry}
 */
export function manifoldToGeometry(manifold) {
  const mesh = manifold.getMesh();
  const { numProp, vertProperties, triVerts } = mesh;

  // Extract just the xyz positions (first 3 of numProp channels per vertex).
  const vertCount = vertProperties.length / numProp;
  const positions = new Float32Array(vertCount * 3);
  for (let v = 0; v < vertCount; v += 1) {
    positions[v * 3] = vertProperties[v * numProp];
    positions[v * 3 + 1] = vertProperties[v * numProp + 1];
    positions[v * 3 + 2] = vertProperties[v * numProp + 2];
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(triVerts), 1));
  geometry.rotateX(-Math.PI / 2); // Z-up → Y-up
  geometry.computeVertexNormals();
  return geometry;
}
