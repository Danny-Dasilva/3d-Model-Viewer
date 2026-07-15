// Template registry + manifest schema for the parametric model viewer.
//
// Manifest shape (see continuum research: configurator-ux):
//   { id, name, description, source: { kind: 'builtin'|'f3d'|'onshape' },
//     groups: [{key,label}], parameters: [{key,label,type,unit,min,max,step,
//     default,options,group,visibleWhen}], exports: ['stl','obj','glb'] }
//
// Builtin templates regenerate client-side (instant). f3d/onshape sources
// preview through a matching builtin builder and use the cloud connectors
// (app/api/aps/*, app/api/onshape/*) for true B-rep regeneration/export.

import { buildGridfinityBin, buildGridfinityBaseplate } from "./geometry/gridfinity";
import { buildNestBox } from "./geometry/nestbox";

const COLOR_OPTIONS = [
  { value: "yellow", label: "Amber" },
  { value: "blue", label: "Blue" },
  { value: "green", label: "Green" },
  { value: "gray", label: "Gray" },
  { value: "tan", label: "Tan" }
];

export const TEMPLATES = [
  {
    id: "gridfinity-bin",
    name: "Gridfinity Bin",
    description: "Standard Gridfinity storage bin (42mm grid, 7mm height units).",
    source: { kind: "builtin" },
    builder: buildGridfinityBin,
    groups: [
      { key: "size", label: "Size" },
      { key: "features", label: "Features" },
      { key: "appearance", label: "Appearance" }
    ],
    parameters: [
      { key: "gridX", label: "Grid width", type: "int", unit: "cells", min: 1, max: 6, step: 1, default: 2, group: "size" },
      { key: "gridY", label: "Grid depth", type: "int", unit: "cells", min: 1, max: 6, step: 1, default: 1, group: "size" },
      { key: "heightUnits", label: "Height", type: "int", unit: "U (7mm)", min: 2, max: 12, step: 1, default: 6, group: "size" },
      { key: "wallThickness", label: "Wall thickness", type: "number", unit: "mm", min: 0.8, max: 4, step: 0.1, default: 1.2, group: "size" },
      { key: "filled", label: "Solid (filled) bin", type: "bool", default: false, group: "features" },
      { key: "withLip", label: "Stacking lip", type: "bool", default: true, group: "features" },
      { key: "magnetHoles", label: "Magnet holes (Ø6.5)", type: "bool", default: true, group: "features" },
      { key: "divX", label: "Compartments X", type: "int", min: 1, max: 6, step: 1, default: 1, group: "features", visibleWhen: { filled: [false] } },
      { key: "divY", label: "Compartments Y", type: "int", min: 1, max: 6, step: 1, default: 1, group: "features", visibleWhen: { filled: [false] } },
      { key: "color", label: "Color", type: "enum", default: "yellow", options: COLOR_OPTIONS, group: "appearance" }
    ],
    exports: ["stl", "obj", "glb"]
  },
  {
    id: "gridfinity-baseplate",
    name: "Gridfinity Baseplate",
    description: "Socketed baseplate the bins click into.",
    source: { kind: "builtin" },
    builder: buildGridfinityBaseplate,
    groups: [
      { key: "size", label: "Size" },
      { key: "appearance", label: "Appearance" }
    ],
    parameters: [
      { key: "gridX", label: "Grid width", type: "int", unit: "cells", min: 1, max: 8, step: 1, default: 3, group: "size" },
      { key: "gridY", label: "Grid depth", type: "int", unit: "cells", min: 1, max: 8, step: 1, default: 2, group: "size" },
      { key: "color", label: "Color", type: "enum", default: "gray", options: COLOR_OPTIONS, group: "appearance" }
    ],
    exports: ["stl", "obj", "glb"]
  },
  {
    id: "nesting-box",
    name: "Nesting Box (Gridfiniti)",
    description:
      "Stackable nesting boxes on a 42mm slot module — reconstruction of the Gridfiniti Fusion 360 template.",
    source: { kind: "builtin" },
    builder: buildNestBox,
    groups: [
      { key: "size", label: "Size" },
      { key: "nesting", label: "Nesting" },
      { key: "features", label: "Features" },
      { key: "appearance", label: "Appearance" }
    ],
    parameters: [
      { key: "slotsWide", label: "Slots wide", type: "int", min: 1, max: 12, step: 1, default: 3, group: "size" },
      { key: "slotsDeep", label: "Slots deep", type: "int", min: 1, max: 12, step: 1, default: 2, group: "size" },
      { key: "slotsHigh", label: "Slots high", type: "int", min: 1, max: 6, step: 1, default: 1, group: "size" },
      { key: "slotDimension", label: "Slot size", type: "number", unit: "mm", min: 20, max: 100, step: 1, default: 42, group: "size" },
      { key: "wallThickness", label: "Wall thickness", type: "number", unit: "mm", min: 1, max: 8, step: 0.1, default: 2.4, group: "size" },
      { key: "cornerRadius", label: "Corner radius", type: "number", unit: "mm", min: 1, max: 12, step: 0.5, default: 5, group: "size" },
      { key: "nestingDepth", label: "Nesting depth", type: "number", unit: "mm", min: 0.5, max: 12, step: 0.1, default: 2.4, group: "nesting" },
      { key: "nestingRimWidth", label: "Rim width", type: "number", unit: "mm", min: 0.4, max: 6, step: 0.1, default: 1.2, group: "nesting" },
      { key: "nestingClearance", label: "Clearance", type: "number", unit: "mm", min: 0, max: 1, step: 0.05, default: 0.25, group: "nesting" },
      { key: "filled", label: "Solid (filled) block", type: "bool", default: false, group: "features" },
      { key: "magnetHoles", label: "Magnet holes", type: "bool", default: true, group: "features", visibleWhen: { filled: [false] } },
      { key: "magnetDiameter", label: "Magnet diameter", type: "number", unit: "mm", min: 2, max: 12, step: 0.5, default: 6.5, group: "features", visibleWhen: { magnetHoles: [true] } },
      { key: "magnetDepth", label: "Magnet depth", type: "number", unit: "mm", min: 1, max: 6, step: 0.1, default: 2.4, group: "features", visibleWhen: { magnetHoles: [true] } },
      { key: "color", label: "Color", type: "enum", default: "blue", options: COLOR_OPTIONS, group: "appearance" }
    ],
    exports: ["stl", "obj", "glb"]
  }
];

export function getTemplate(id) {
  return TEMPLATES.find((t) => t.id === id) || null;
}

export function defaultParams(template) {
  const params = {};
  for (const p of template.parameters) params[p.key] = p.default;
  return params;
}

/** Is a parameter currently visible given the other values? */
export function isParamVisible(param, values) {
  if (!param.visibleWhen) return true;
  return Object.entries(param.visibleWhen).every(([key, allowed]) =>
    allowed.includes(values[key])
  );
}

/** Clamp/coerce a raw input onto a parameter definition. */
export function coerceParam(param, raw) {
  if (param.type === "bool") return Boolean(raw);
  if (param.type === "enum") {
    return param.options.some((o) => o.value === raw) ? raw : param.default;
  }
  let n = Number(raw);
  if (!Number.isFinite(n)) return param.default;
  if (param.type === "int") n = Math.round(n);
  if (param.min !== undefined) n = Math.max(param.min, n);
  if (param.max !== undefined) n = Math.min(param.max, n);
  return n;
}

// --- .f3d ingestion: map recovered Fusion user parameters onto a template ---

// f3d user-parameter name → nesting-box template key ("Thiccness" spelling is
// verbatim from the source file).
const NESTBOX_F3D_MAP = {
  slotswide: "slotsWide",
  slotsdeep: "slotsDeep",
  slotshigh: "slotsHigh",
  slotdimension: "slotDimension",
  wallthiccness: "wallThickness",
  wallthickness: "wallThickness",
  nestingdepth: "nestingDepth",
  nestingrimwidth: "nestingRimWidth",
  nestingclearance: "nestingClearance",
  magnetdiameter: "magnetDiameter",
  magnetthiccness: "magnetDepth",
  magnetthickness: "magnetDepth",
  cornerradius: "cornerRadius"
};

/**
 * Given parameters recovered from an .f3d (parseF3d output), find the builtin
 * template that best reconstructs it.
 * @returns {{ template, values, matched: string[], unmatched: string[] } | null}
 */
export function matchF3dTemplate(f3dParameters) {
  const matched = [];
  const unmatched = [];
  const values = {};
  const template = getTemplate("nesting-box");
  for (const param of f3dParameters) {
    const key = NESTBOX_F3D_MAP[param.name.toLowerCase()];
    if (!key) {
      unmatched.push(param.name);
      continue;
    }
    matched.push(param.name);
    if (param.value === null || param.value === undefined) continue;
    // Guard against heuristic value/name misalignment in the .f3d scrape:
    // unit-less count parameters (slotsWide/Deep/High) must not swallow a
    // stray "42 mm"-style length that belongs to a neighboring parameter.
    const def = template.parameters.find((tp) => tp.key === key);
    const isLength = def?.unit === "mm";
    const hasLengthUnit = param.unit === "mm" || param.unit === "cm" || param.unit === "in";
    if (isLength !== hasLengthUnit) continue;
    values[key] = param.value;
  }
  if (matched.length < 3) return null;
  const coerced = {};
  for (const p of template.parameters) {
    coerced[p.key] = values[p.key] !== undefined ? coerceParam(p, values[p.key]) : p.default;
  }
  return { template, values: coerced, matched, unmatched };
}
