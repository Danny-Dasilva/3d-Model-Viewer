// Mesh export: rebuilds the template at 1 unit = 1 mm (detached from the
// scaled display scene) and hands the result to the three.js exporters.
// Binary STL is the primary slicer path; GLB keeps the baked NPR colors.

import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { bakeAxisNPR, LIT_COLORS, solidMaterial } from "./npr";

function download(data, filename, mime) {
  const blob = new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function safeName(name, ext) {
  const base = (name || "model").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "");
  return `${base || "model"}.${ext}`;
}

/** Build a fresh mm-scale group for export (world matrices baked). */
function buildExportGroup(template, params, { withColors = false } = {}) {
  const group = template.builder(params);
  group.updateMatrixWorld(true);
  if (withColors) {
    group.traverse((child) => {
      if (!child.isMesh) return;
      const base = LIT_COLORS[child.userData.matKey] || LIT_COLORS.gray;
      const shadeScale = child.userData.shadeScale ?? 1;
      const baked = bakeAxisNPR(child.geometry, child.matrixWorld, base, shadeScale);
      child.geometry.dispose();
      child.geometry = baked;
      child.material = solidMaterial();
    });
  }
  return group;
}

/**
 * Guaranteed-manifold export mesh via manifold-3d. Resolves to a THREE.Mesh
 * wrapping the watertight geometry, or null if the template has no manifold
 * builder. Throws on any WASM/boolean failure so the caller can fall back.
 * The WASM + builders are dynamically imported so they stay out of the main
 * bundle until an STL export is actually requested.
 */
async function buildManifoldMesh(template, params) {
  const [{ getManifoldModule, manifoldToGeometry }, { MANIFOLD_BUILDERS }] =
    await Promise.all([
      import("./manifold/index"),
      import("./manifold/builders")
    ]);
  const builder = MANIFOLD_BUILDERS[template.id];
  if (!builder) return null;
  const mod = await getManifoldModule();
  const solid = builder(mod, params);
  const status = solid.status?.(); // "NoError" on success
  if (status && status !== "NoError") {
    throw new Error(`manifold status ${status}`);
  }
  const geometry = manifoldToGeometry(solid);
  return new THREE.Mesh(geometry);
}

/**
 * Binary STL download (1 unit = 1 mm — slicer-ready). Tries the guaranteed-
 * manifold path first (real boolean solids); on any failure falls back to the
 * legacy triangle-soup exporter.
 */
export async function exportSTL(template, params, name) {
  let target;
  try {
    const mesh = await buildManifoldMesh(template, params);
    target = mesh || buildExportGroup(template, params);
  } catch (err) {
    console.warn("Manifold STL export failed; using soup fallback.", err);
    target = buildExportGroup(template, params);
  }
  const data = new STLExporter().parse(target, { binary: true });
  download(data, safeName(name, "stl"), "application/octet-stream");
}

/** ASCII OBJ download (mm). */
export function exportOBJ(template, params, name) {
  const group = buildExportGroup(template, params);
  const text = new OBJExporter().parse(group);
  download(text, safeName(name, "obj"), "text/plain");
}

/** Binary GLB download — preserves the baked NPR vertex colors. */
export function exportGLB(template, params, name) {
  const group = buildExportGroup(template, params, { withColors: true });
  new GLTFExporter().parse(
    group,
    (result) => {
      download(result, safeName(name, "glb"), "model/gltf-binary");
    },
    (err) => {
      console.error("GLB export failed", err);
    },
    { binary: true }
  );
}

export const EXPORTERS = {
  stl: { label: "STL (3D print)", run: exportSTL },
  obj: { label: "OBJ (mesh)", run: exportOBJ },
  glb: { label: "GLB (colored)", run: exportGLB }
};
