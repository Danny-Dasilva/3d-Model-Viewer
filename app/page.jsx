"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  ArrowLeft,
  Atom,
  Box,
  Copy,
  Download,
  Edit3,
  Layers,
  List,
  Maximize2,
  MoreVertical,
  Palette,
  PenTool,
  Plus,
  RotateCcw,
  Trash2,
  Upload
} from "lucide-react";

const templates = [
  { id: "drawers", name: "Drawers" },
  { id: "chest", name: "Chest" },
  { id: "openCloset", name: "Open Closet" },
  { id: "closet", name: "Closet" },
  { id: "sideTable", name: "Side Table" }
];

// Per-role orientation lookup. Used by both the cutlist table and the SVG drawing.
const ROLE_ORIENTATION = {
  "back-panel": "vertical-xy",
  "vertical-side": "vertical-yz",
  "horizontal-deck": "horizontal-xz",
  "drawer-back": "vertical-xy",
  "drawer-bottom": "horizontal-xz",
  "drawer-front": "vertical-xy",
  "drawer-side": "vertical-yz",
  "door-front": "vertical-xy"
};

// Per-role ID prefix for the grouped panel IDs (B1, O1, D1, H1, S1, ...).
const ROLE_ID_PREFIX = {
  "back-panel": "B",
  "door-front": "O",
  "drawer-back": "D",
  "drawer-bottom": "D",
  "drawer-front": "D",
  "drawer-side": "D",
  "horizontal-deck": "H",
  "vertical-side": "S"
};

const ROLE_GROUP_ORDER = [
  "back-panel",
  "door-front",
  "drawer-back",
  "drawer-bottom",
  "drawer-front",
  "drawer-side",
  "horizontal-deck",
  "vertical-side"
];

const round3 = (n) => Math.round(n * 1000) / 1000;

// Pixel-sampled directly from the reference mp4 (858×720 hires extraction).
// `palette` holds the canonical LIT-face colors. With MeshBasicMaterial the
// final pixel = exactly these RGBs, no lighting modulation.
const palette = {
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

// LIT vs SHADOW per material — illustration-pinned NPR shading. Each face of
// every BoxGeometry gets one of these by world-axis normal: upper / left /
// front faces are LIT, lower / right / back faces are SHADOW.
const LIT_COLORS = {
  blue:      "#227cbc",
  green:     "#23c86e",
  yellow:    "#d8a41f",
  gray:      "#6e6c6e",
  tan:       "#c8a878",
  wirePanel: "#241a12"
};
const SHADOW_COLORS = {
  // Same hue, ~70% lightness, saturation preserved or boosted slightly.
  blue:      "#155b8a",
  green:     "#1a8d4e",
  yellow:    "#9b770e",
  gray:      "#4a484a",
  tan:       "#8c7656",
  wirePanel: "#1a140e"
};

const _faceMatCache = new Map();
function getFaceMaterials(key) {
  if (_faceMatCache.has(key)) return _faceMatCache.get(key);
  const pair = {
    lit: new THREE.MeshBasicMaterial({ color: LIT_COLORS[key] || LIT_COLORS.gray }),
    shadow: new THREE.MeshBasicMaterial({ color: SHADOW_COLORS[key] || SHADOW_COLORS.gray })
  };
  _faceMatCache.set(key, pair);
  return pair;
}

// Wireframe-mode-only edge color.
const edgePalette = {
  wirePanel: "#d8a41f"
};

// Per-face shade factors for true NPR shading: each face's color is BAKED at
// material-creation time, no runtime N·L. BoxGeometry's six face groups ship
// in this order: +x, -x, +y, -y, +z, -z. Lit faces (top + front) keep full
// saturation; sides/back/bottom darken progressively for 3D legibility.
const FACE_SHADE = [
  0.86, // +x right
  0.86, // -x left
  1.00, // +y top   (lit)
  0.62, // -y bottom
  1.00, // +z front (lit)
  0.80  // -z back
];

// DEPRECATED in M1, will be removed in M2 — kept ONLY because the legacy
// adapter (legacyAdapt) still feeds {cols, rows, depth, thicknessMm, overhangMm}
// to the 5 template-specific builders + getElevationBlocks*. The new universal
// renderer (M2) consumes columns[]/config directly.
const DEFAULT_LAYOUTS = {
  drawers:    { cols: 4, rows: 1, depth: 0.45, thicknessMm: 18, overhangMm: 20 },
  chest:      { cols: 2, rows: 5, depth: 0.45, thicknessMm: 18, overhangMm: 20 },
  openCloset: { cols: 5, rows: 1, depth: 0.40, thicknessMm: 18, overhangMm: 20 },
  closet:     { cols: 1, rows: 1, depth: 0.45, thicknessMm: 18, overhangMm: 20 },
  sideTable:  { cols: 1, rows: 3, depth: 0.40, thicknessMm: 18, overhangMm: 24 }
};

// === Madera schema (M1) — canonical state shape ===
// See continuum/madera-fidelity/madera-design-spec.md §7.

const MODULE_TYPES = ["shelf", "drawer", "doors", "left-door", "right-door"];

const DEFAULT_CONFIG = {
  // Cabinet construction defaults (meters unless noted).
  // These match the values observed in the .madera export from Side Table.
  depth: 0.45,
  panelThickness: 0.018,
  backPanelThickness: 0.004,
  panelJointClearance: 0.0005,
  frontReveal: 0.002,
  sidePanelOverhang: 0.020,
  frontClearance: 0.001,
  pullHoleDiameter: 0.005,
  pullHoleEdgeInset: 0.020,
  pullHolePairGap: 0.060,
  drawerSlidesReserve: 0.012,
  backPanelGrooveClearance: 0.004,
  drawerInnerInset: 0.012,
  drawerBottomInset: 0.012,
  drawerDepthInset: 0.020,
  backPanelInset: 0.008,
  minColumnWidth: 0.20,
  maxColumnWidth: 1.20,
  minModuleHeight: 0.05,
  maxModuleHeight: 1.50,
  minDrawerHeight: 0.07,
  maxDrawerHeight: 0.40
};

// Generate stable ids without bringing in a uuid library — crypto.randomUUID is in modern browsers + node.
function uuid() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return "mod-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

// Starter compositions — one per existing template. Replace DEFAULT_LAYOUTS.
// Each starter is a complete project state (columns + config) that the universal renderer (M2)
// will consume directly. For M1, the legacy adapter (below) maps these back to old layout shapes.
function makeStarter(templateId) {
  const c = { ...DEFAULT_CONFIG };
  switch (templateId) {
    case "drawers":
      // 1 column, 4 stacked drawers (matches old DEFAULT_LAYOUTS.drawers cols=1, rows=4 effective).
      return {
        templateId,
        name: "Drawers",
        columns: [
          { id: uuid(), width: 0.6, modules: Array.from({ length: 4 }, () => ({
              id: uuid(), type: "drawer", height: 0.18, drawerCount: 1
          })) }
        ],
        config: c
      };
    case "chest":
      // 2 banks of 5 stacked drawers each (matches old DEFAULT_LAYOUTS.chest cols=2, rows=5).
      return {
        templateId,
        name: "Chest",
        columns: Array.from({ length: 2 }, () => ({
          id: uuid(), width: 0.45, modules: Array.from({ length: 5 }, () => ({
            id: uuid(), type: "drawer", height: 0.18, drawerCount: 1
          }))
        })),
        config: c
      };
    case "openCloset":
      // 5 vertical cubby columns over a single drawer row.
      return {
        templateId,
        name: "Open Closet",
        columns: Array.from({ length: 5 }, () => ({
          id: uuid(), width: 0.30, modules: [
            { id: uuid(), type: "drawer", height: 0.18, drawerCount: 1 },
            { id: uuid(), type: "shelf", height: 0.85, drawerCount: 0 }
          ]
        })),
        config: c
      };
    case "closet":
      // Pinned to live madera.app /project/233ab2ed-7efb-4ac6-b5cb-cea95470e4a3 cutlist:
      // 4 columns A=0.6m drawer*2 / B=1.2m doors+doors / C=0.6m drawer*2 / D=0.45m left-door.
      // Module order is bottom-to-top.
      return {
        templateId,
        name: "Closet",
        columns: [
          { id: uuid(), width: 0.6, modules: [
            { id: uuid(), type: "drawer", height: 0.5, drawerCount: 2 }
          ]},
          { id: uuid(), width: 1.2, modules: [
            { id: uuid(), type: "doors", height: 1.2,   drawerCount: 1 },
            { id: uuid(), type: "doors", height: 0.486, drawerCount: 1 }
          ]},
          { id: uuid(), width: 0.6, modules: [
            { id: uuid(), type: "drawer", height: 0.5, drawerCount: 2 }
          ]},
          { id: uuid(), width: 0.45, modules: [
            { id: uuid(), type: "left-door", height: 0.3, drawerCount: 1 }
          ]}
        ],
        config: c
      };
    case "sideTable":
    default:
      // 1 column, doors on bottom + drawer on top (Madera's actual Side Table starter).
      return {
        templateId: "sideTable",
        name: "Side Table",
        columns: [
          { id: uuid(), width: 0.50, modules: [
            { id: uuid(), type: "doors",  height: 0.50, drawerCount: 0 },
            { id: uuid(), type: "drawer", height: 0.142, drawerCount: 1 }
          ]}
        ],
        config: c
      };
  }
}

export const SAMPLE_PROJECTS = {
  "cab-closet":        { templateId: "closet",       name: "Closet" },
  "cab-double-closet": { templateId: "doubleCloset", name: "Double Closet" },
  "cab-chest":         { templateId: "chest",        name: "Chest" },
  "cab-side-table":    { templateId: "sideTable",    name: "Side Table" }
};

export function loadSampleProject(shortId) {
  const sample = SAMPLE_PROJECTS[shortId];
  if (!sample) return null;
  return { id: shortId, ...makeStarter(sample.templateId), name: sample.name };
}

export { makeStarter };

// ─────────────────────────────────────────────────────────────────────────────
// deriveCutlist(columns, config)
// Pure function. Walks columns[]/modules[] + config and produces a cutlist:
//   { panels: [{ id, role, orientation, width, height, thickness, qty }, ...],
//     ops:    [{ operation, panel, face, diameter?, depth, width, length, through, qty }, ...] }
// Panels are grouped by (role, width, height, thickness) and ID'd by role-prefix sequence.
// ─────────────────────────────────────────────────────────────────────────────
function deriveCutlist(columns, config) {
  const c = config;
  const rawPanels = []; // before grouping
  const opsRaw = [];

  for (const column of columns) {
    const totalColH = column.modules.reduce((s, m) => s + m.height, 0);

    // Carcass: 2x vertical-side, 1x top-deck, 1x bottom-deck, 1x back-panel.
    rawPanels.push(
      { role: "vertical-side", width: c.depth, height: totalColH, thickness: c.panelThickness },
      { role: "vertical-side", width: c.depth, height: totalColH, thickness: c.panelThickness },
      { role: "horizontal-deck", width: column.width - 2 * c.panelThickness, height: c.depth, thickness: c.panelThickness },
      { role: "horizontal-deck", width: column.width - 2 * c.panelThickness, height: c.depth, thickness: c.panelThickness },
      { role: "back-panel", width: column.width, height: totalColH, thickness: c.backPanelThickness }
    );

    // Per-module parts.
    for (const m of column.modules) {
      if (m.type === "drawer") {
        const dc = Math.max(1, m.drawerCount || 1);
        const drawerH = m.height / dc;
        for (let i = 0; i < dc; i++) {
          rawPanels.push(
            { role: "drawer-front", width: column.width - 2 * c.panelThickness - 2 * c.frontReveal, height: drawerH - 2 * c.frontClearance, thickness: c.panelThickness },
            { role: "drawer-back", width: column.width - 2 * c.panelThickness - c.drawerInnerInset * 2, height: drawerH * 0.7, thickness: c.panelThickness },
            { role: "drawer-side", width: c.depth - c.drawerDepthInset, height: drawerH * 0.7, thickness: c.panelThickness },
            { role: "drawer-side", width: c.depth - c.drawerDepthInset, height: drawerH * 0.7, thickness: c.panelThickness },
            { role: "drawer-bottom", width: column.width - 2 * c.panelThickness - c.drawerInnerInset * 2, height: c.depth - c.drawerDepthInset, thickness: c.backPanelThickness }
          );
        }
      } else if (m.type === "doors") {
        rawPanels.push(
          { role: "door-front", width: column.width / 2 - c.frontReveal, height: m.height - 2 * c.frontClearance, thickness: c.panelThickness },
          { role: "door-front", width: column.width / 2 - c.frontReveal, height: m.height - 2 * c.frontClearance, thickness: c.panelThickness }
        );
      } else if (m.type === "left-door" || m.type === "right-door") {
        rawPanels.push(
          { role: "door-front", width: column.width - 2 * c.frontReveal, height: m.height - 2 * c.frontClearance, thickness: c.panelThickness }
        );
      } else if (m.type === "shelf") {
        rawPanels.push(
          { role: "horizontal-deck", width: column.width - 2 * c.panelThickness, height: c.depth, thickness: c.panelThickness }
        );
      }
    }
  }

  // ── Group identical panels by (role, w, h, thickness). Round to 3 decimals.
  const groupKey = (p) => `${p.role}|${round3(p.width)}|${round3(p.height)}|${round3(p.thickness)}`;
  const groupMap = new Map();
  for (const p of rawPanels) {
    const key = groupKey(p);
    const existing = groupMap.get(key);
    if (existing) existing.qty += 1;
    else groupMap.set(key, {
      role: p.role,
      orientation: ROLE_ORIENTATION[p.role] || "vertical-xy",
      width: round3(p.width),
      height: round3(p.height),
      thickness: round3(p.thickness),
      qty: 1
    });
  }

  // ── Sort: by role (canonical order), then by (width desc, height desc) for stable IDs.
  const grouped = Array.from(groupMap.values()).sort((a, b) => {
    const ai = ROLE_GROUP_ORDER.indexOf(a.role);
    const bi = ROLE_GROUP_ORDER.indexOf(b.role);
    if (ai !== bi) return ai - bi;
    if (b.width !== a.width) return b.width - a.width;
    return b.height - a.height;
  });

  // ── Assign sequential IDs per role-prefix.
  const prefixCounter = {};
  const panels = grouped.map((p) => {
    const prefix = ROLE_ID_PREFIX[p.role] || "X";
    prefixCounter[prefix] = (prefixCounter[prefix] || 0) + 1;
    return { id: `${prefix}${prefixCounter[prefix]}`, ...p };
  });

  // ── Derive machining ops per panel.
  for (const p of panels) {
    if (p.role === "drawer-back" || p.role === "drawer-bottom" || p.role === "drawer-front" || p.role === "drawer-side" || p.role === "horizontal-deck" || p.role === "vertical-side") {
      // rail-cut on front + back face. Length = the longer panel side.
      const length = round3(Math.max(p.width, p.height));
      opsRaw.push(
        { operation: "rail-cut", panel: p.id, face: "front", diameter: "—", depth: 0.005, width: 0.021, length, through: "no", qty: p.qty },
        { operation: "rail-cut", panel: p.id, face: "back",  diameter: "—", depth: 0.005, width: 0.021, length, through: "no", qty: p.qty }
      );
    }
    if (p.role === "door-front" || p.role === "drawer-front") {
      // 2 pull-holes per panel × panel qty.
      opsRaw.push({
        operation: "through-hole",
        panel: p.id,
        face: "front",
        diameter: c.pullHoleDiameter,
        depth: c.panelThickness,
        width: c.pullHoleDiameter,
        length: c.pullHoleDiameter,
        through: "yes",
        qty: 2 * p.qty
      });
    }
  }

  // Round numeric fields on ops for display.
  const ops = opsRaw.map((o) => ({
    ...o,
    diameter: typeof o.diameter === "number" ? round3(o.diameter) : o.diameter,
    depth: round3(o.depth),
    width: round3(o.width),
    length: round3(o.length)
  }));

  return { panels, ops };
}

// Legacy adapter: derive the OLD `{ id, template, layout }` shape from the NEW
// `{ id, templateId, columns, config }` shape. M1 keeps the 5 builders +
// getElevationBlocks* unchanged; they still consume the legacy shape via
// projects.map(legacyAdapt). M2 deletes this and switches to the universal renderer.
function legacyAdapt(project) {
  // M1: derive legacy {cols, rows} from DEFAULT_LAYOUTS so the existing 5 builders +
  // getElevationBlocks* render the exact same geometry they did pre-M1. The new
  // {columns, modules} schema is canonical from M2 onward; this adapter is throwaway.
  const fallback = DEFAULT_LAYOUTS[project.templateId];
  const cols = fallback?.cols ?? project.columns.length;
  const rows = fallback?.rows ?? Math.max(...project.columns.map((col) => col.modules.length));
  const layout = {
    cols,
    rows,
    depth: project.config.depth,                              // m
    thicknessMm: Math.round(project.config.panelThickness * 1000),
    overhangMm: Math.round(project.config.sidePanelOverhang * 1000)
  };
  return { id: project.id, template: project.templateId, layout };
}

let _cabinetIdSeq = 1;
const nextCabinetId = () => `c${++_cabinetIdSeq}`;

export function Editor({ project: initialProject, mode = "private" }) {
  // M1: state is now an array of "projects" (Madera schema). The legacy adapter
  // (legacyAdapt, defined above) maps these back to the old {id, template, layout}
  // shape so the 5 builders + getElevationBlocks* keep rendering unchanged.
  const STORAGE_KEY = "cabinet:projects-v1";
  const seed = initialProject ?? { id: "c1", ...makeStarter("closet") };
  const [projects, setProjects] = useState(() => {
    if (typeof window === "undefined") return [seed];
    // Public read-only mode: never load from localStorage; show only the passed project.
    if (mode === "public") return [seed];
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [seed];
      const parsed = JSON.parse(raw);
      const migrated = (parsed.projects || []).map((p) =>
        p.columns ? p : { id: p.id, ...makeStarter(p.template ?? p.templateId ?? "closet") }
      );
      return migrated.length ? migrated : [seed];
    } catch {
      return [seed];
    }
  });
  const [activeId, setActiveId] = useState(() => {
    if (typeof window === "undefined") return seed.id;
    if (mode === "public") return seed.id;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return seed.id;
      const parsed = JSON.parse(raw);
      return parsed.activeId || seed.id;
    } catch { return seed.id; }
  });
  const [tab, setTab] = useState("design");
  const [renderMode, setRenderMode] = useState("solid");
  const [openTarget, setOpenTarget] = useState(0);
  const [exploded, setExploded] = useState(false);
  const [selectedPart, setSelectedPart] = useState(null);
  const [selectedModuleIds, setSelectedModuleIds] = useState([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);

  const activeProject = projects.find((p) => p.id === activeId) ?? projects[0];
  const activeTemplate = activeProject.templateId;

  // Persist projects + activeId to localStorage on change.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (mode === "public") return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ projects, activeId, schemaVersion: 1 }));
    } catch {}
  }, [projects, activeId, mode]);

  // Mount-only: hydrate from #state=... URL fragment if present.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const hash = window.location.hash;
    if (!hash.startsWith("#state=")) return;
    try {
      const decoded = JSON.parse(atob(decodeURIComponent(hash.slice(7))));
      if (decoded.project) {
        setProjects([decoded.project]);
        setActiveId(decoded.project.id);
        history.replaceState(null, "", window.location.pathname);
      }
    } catch (e) { console.warn("Failed to load shared state:", e); }
  }, []);

  // Build a shareable URL embedding the active project as base64-encoded JSON.
  const getShareUrl = () => {
    const data = btoa(JSON.stringify({ project: activeProject, schemaVersion: 1 }));
    return `${location.origin}${location.pathname}#state=${encodeURIComponent(data)}`;
  };

  // Legacy-shape feed for the unchanged ThreeCabinet + DesignPanel.
  const legacyCabinets = projects.map(legacyAdapt);
  const legacyActive = legacyCabinets.find((c) => c.id === activeId) ?? legacyCabinets[0];

  const isCutlist = tab === "cutlist";
  const isWire = renderMode === "wire";

  const cameraRef = useRef(null);
  const controlsRef = useRef(null);
  const snapRequestRef = useRef(null);

  const showSolid = () => setRenderMode("solid");
  const showWire = () => setRenderMode("wire");
  const toggleOpen = () => setOpenTarget((t) => (t > 0 ? 0 : 1));
  const toggleExploded = () => setExploded((v) => !v);
  const goNormal = () => {
    setExploded(false);
    setOpenTarget(0);
  };
  const handleResetView = () => snapRequestRef.current?.("reset");
  const handleSnapAxis = (key) => snapRequestRef.current?.(key);
  const handleBack = () => {
    setProjects([{ id: "c1", ...makeStarter("closet") }]);
    setActiveId("c1");
  };
  const handleOpenLink = () => setRenderMode("wire");

  const renameProject = (newName) => {
    setProjects((prev) =>
      prev.map((p) => (p.id === activeId ? { ...p, name: newName } : p))
    );
  };

  const exportActive = () => {
    const wrapper = {
      formatVersion: 1,
      designSchemaVersion: 3,
      assemblyCompilerVersion: 1,
      technicalRendererVersion: 1,
      exportedAt: new Date().toISOString(),
      yjsUpdateBase64: btoa(JSON.stringify({
        furniture: {
          schemaVersion: 3,
          lastAppliedMigrationId: "1740000001000_legacy_furniture_config_keys",
          columns: activeProject.columns,
          config: activeProject.config
        }
      }))
    };
    const blob = new Blob([JSON.stringify(wrapper, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(activeProject.name || "project").replace(/\s+/g, "-")}.madera`;
    a.click();
    URL.revokeObjectURL(url);
    setMenuOpen(false);
  };

  const duplicateActive = () => {
    const clone = structuredClone(activeProject);
    const newId = nextCabinetId();
    clone.id = newId;
    clone.name = `${clone.name || "Project"} (copy)`;
    clone.columns = clone.columns.map((col) => ({
      ...col,
      id: uuid(),
      modules: col.modules.map((m) => ({ ...m, id: uuid() }))
    }));
    setProjects((prev) => [...prev, clone]);
    setActiveId(newId);
    setMenuOpen(false);
  };

  const deleteActive = () => {
    if (!window.confirm("Delete this project?")) return;
    if (projects.length > 1) {
      removeActive();
    } else {
      setProjects([{ id: "c1", ...makeStarter("closet") }]);
      setActiveId("c1");
    }
    setMenuOpen(false);
  };

  const onPublish = () => {
    const url = getShareUrl();
    navigator.clipboard.writeText(url).then(() => alert("Share link copied to clipboard."));
  };

  // Public viewers fork the current project into a new private route. The new
  // /project/[uuid] page seeds a fresh Closet for now — TODO: pass remix payload
  // via URL fragment so the forked project keeps the original's columns/config.
  const onRemix = () => {
    if (typeof window === "undefined") return;
    window.location.assign(`/project/${uuid()}`);
  };

  const setActiveTemplate = (templateId) => {
    setProjects((prev) =>
      prev.map((p) =>
        p.id === activeId
          ? { id: p.id, ...makeStarter(templateId) }
          : p
      )
    );
  };

  // Back-compat: existing param-card writes patch the legacy shape
  // ({ depth, thicknessMm, overhangMm, rows, cols }). Map these onto the
  // canonical schema (config.* + columns[]).
  const updateLayout = (patch) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeId) return p;
        let nextConfig = p.config;
        if (patch.depth !== undefined) {
          nextConfig = { ...nextConfig, depth: patch.depth };
        }
        if (patch.thicknessMm !== undefined) {
          nextConfig = { ...nextConfig, panelThickness: patch.thicknessMm * 0.001 };
        }
        if (patch.overhangMm !== undefined) {
          nextConfig = { ...nextConfig, sidePanelOverhang: patch.overhangMm * 0.001 };
        }
        let nextColumns = p.columns;
        // rows patch: append/remove a default drawer module from each column.
        if (patch.rows !== undefined) {
          const targetRows = Math.max(1, patch.rows | 0);
          nextColumns = nextColumns.map((col) => {
            let modules = col.modules.slice();
            while (modules.length < targetRows) {
              modules.push({ id: uuid(), type: "drawer", height: 0.18, drawerCount: 1 });
            }
            while (modules.length > targetRows) {
              modules.pop();
            }
            return { ...col, modules };
          });
        }
        // cols patch: append/remove a default-shaped column at the end.
        if (patch.cols !== undefined) {
          const targetCols = Math.max(1, patch.cols | 0);
          const sample = nextColumns[0];
          nextColumns = nextColumns.slice();
          while (nextColumns.length < targetCols) {
            const seed = sample ?? { width: 0.6, modules: [] };
            nextColumns.push({
              id: uuid(),
              width: seed.width,
              modules: seed.modules.map((m) => ({ ...m, id: uuid() }))
            });
          }
          while (nextColumns.length > targetCols) {
            nextColumns.pop();
          }
        }
        return { ...p, config: nextConfig, columns: nextColumns };
      })
    );
  };

  const insertCabinet = (where) => {
    const templateId = activeProject?.templateId ?? "drawers";
    const id = nextCabinetId();
    const created = { id, ...makeStarter(templateId) };
    setProjects((prev) => {
      const idx = prev.findIndex((p) => p.id === activeId);
      const at = where === "left" ? idx : idx + 1;
      return [...prev.slice(0, at), created, ...prev.slice(at)];
    });
    setActiveId(id);
  };

  const removeActive = () => {
    if (projects.length <= 1) return;
    const idx = projects.findIndex((p) => p.id === activeId);
    const next = projects.filter((p) => p.id !== activeId);
    setProjects(next);
    setActiveId(next[Math.max(0, idx - 1)].id);
  };

  // === Column-tree mutators ===
  const addColumn = (where) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeId) return p;
        const sample = p.columns[where === "left" ? 0 : p.columns.length - 1] ?? {
          width: 0.6,
          modules: [{ type: "drawer", height: 0.18, drawerCount: 1 }]
        };
        const newCol = {
          id: uuid(),
          width: sample.width,
          modules: sample.modules.map((m) => ({ ...m, id: uuid() }))
        };
        const cols = where === "left" ? [newCol, ...p.columns] : [...p.columns, newCol];
        return { ...p, columns: cols };
      })
    );
  };

  const removeColumn = (columnId) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeId) return p;
        if (p.columns.length <= 1) return p;
        const removed = p.columns.find((c) => c.id === columnId);
        if (removed) {
          const removedIds = new Set(removed.modules.map((m) => m.id));
          setSelectedModuleIds((sel) => sel.filter((id) => !removedIds.has(id)));
        }
        return { ...p, columns: p.columns.filter((c) => c.id !== columnId) };
      })
    );
  };

  const addModule = (columnId) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeId) return p;
        return {
          ...p,
          columns: p.columns.map((c) =>
            c.id === columnId
              ? {
                  ...c,
                  modules: [
                    ...c.modules,
                    { id: uuid(), type: "drawer", height: 0.2, drawerCount: 1 }
                  ]
                }
              : c
          )
        };
      })
    );
  };

  const updateColumn = (columnId, patch) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeId) return p;
        return {
          ...p,
          columns: p.columns.map((c) => (c.id === columnId ? { ...c, ...patch } : c))
        };
      })
    );
  };

  const updateModule = (columnId, moduleId, patch) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeId) return p;
        return {
          ...p,
          columns: p.columns.map((c) =>
            c.id === columnId
              ? {
                  ...c,
                  modules: c.modules.map((m) => (m.id === moduleId ? { ...m, ...patch } : m))
                }
              : c
          )
        };
      })
    );
  };

  const deleteSelectedModules = () => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeId) return p;
        const filtered = p.columns
          .map((c) => ({
            ...c,
            modules: c.modules.filter((m) => !selectedModuleIds.includes(m.id))
          }))
          .filter((c) => c.modules.length > 0);
        const next = filtered.length > 0
          ? filtered
          : [
              {
                id: uuid(),
                width: 0.6,
                modules: [
                  { id: uuid(), type: "drawer", height: 0.2, drawerCount: 1 }
                ]
              }
            ];
        return { ...p, columns: next };
      })
    );
    setSelectedModuleIds([]);
  };

  return (
    <main className="page-shell">
      <div className="app-frame">
        <AppChrome
          activeProject={activeProject}
          mode={mode}
          tab={tab}
          renderMode={renderMode}
          openOn={openTarget > 0}
          exploded={exploded}
          menuOpen={menuOpen}
          renaming={renaming}
          onTabChange={setTab}
          onShowSolid={showSolid}
          onShowWire={showWire}
          onNormal={goNormal}
          onToggleOpen={toggleOpen}
          onToggleExploded={toggleExploded}
          onBack={handleBack}
          onOpenMenu={() => setMenuOpen((v) => !v)}
          onCloseMenu={() => setMenuOpen(false)}
          onStartRename={() => { setRenaming(true); setMenuOpen(false); }}
          onCommitRename={(name) => { renameProject(name); setRenaming(false); }}
          onCancelRename={() => setRenaming(false)}
          onExport={exportActive}
          onDuplicate={duplicateActive}
          onDelete={deleteActive}
          onPublish={onPublish}
          onRemix={onRemix}
        />
        <div className="axis-gizmo-floating">
          <AxisGizmo cameraRef={cameraRef} onSnapAxis={handleSnapAxis} />
        </div>

        {isCutlist ? (
          <CutlistView selectedPart={selectedPart} onSelectPart={setSelectedPart} project={activeProject} />
        ) : mode === "public" ? (
          // Public read-only mode: full-canvas 3D, no design panel.
          <section className="design-layout public">
            <ThreeCabinet
              projects={projects}
              activeId={activeId}
              renderMode={renderMode}
              openTarget={openTarget}
              exploded={exploded}
              split={false}
              cameraRef={cameraRef}
              controlsRef={controlsRef}
              snapRequestRef={snapRequestRef}
            />
          </section>
        ) : (
          <section className="design-layout split">
            <ColumnTreeDesignPanel
              columns={activeProject.columns}
              config={activeProject.config}
              selectedModuleIds={selectedModuleIds}
              onSelectModule={(id, additive) =>
                setSelectedModuleIds((prev) => {
                  if (additive) {
                    return prev.includes(id)
                      ? prev.filter((x) => x !== id)
                      : [...prev, id];
                  }
                  return prev.length === 1 && prev[0] === id ? [] : [id];
                })
              }
              onClearSelection={() => setSelectedModuleIds([])}
              onAddColumn={(where) => addColumn(where)}
              onRemoveColumn={(columnId) => removeColumn(columnId)}
              onAddModule={(columnId) => addModule(columnId)}
              onUpdateColumn={(columnId, patch) => updateColumn(columnId, patch)}
              onUpdateModule={(columnId, moduleId, patch) =>
                updateModule(columnId, moduleId, patch)
              }
              onDeleteSelected={() => deleteSelectedModules()}
            />
            <ThreeCabinet
              projects={projects}
              activeId={activeId}
              renderMode={renderMode}
              openTarget={openTarget}
              exploded={exploded}
              split={true}
              cameraRef={cameraRef}
              controlsRef={controlsRef}
              snapRequestRef={snapRequestRef}
            />
          </section>
        )}
      </div>
    </main>
  );
}

function AppChrome({
  activeProject,
  mode = "private",
  tab,
  renderMode,
  openOn,
  exploded,
  menuOpen,
  renaming,
  onTabChange,
  onShowSolid,
  onShowWire,
  onNormal,
  onToggleOpen,
  onToggleExploded,
  onBack,
  onOpenMenu,
  onCloseMenu,
  onStartRename,
  onCommitRename,
  onCancelRename,
  onExport,
  onDuplicate,
  onDelete,
  onPublish,
  onRemix
}) {
  const isPublic = mode === "public";
  const [draftName, setDraftName] = useState(activeProject?.name ?? "");
  useEffect(() => {
    if (renaming) setDraftName(activeProject?.name ?? "");
  }, [renaming, activeProject?.name]);

  return (
    <header className="chrome">
      <div className="chrome-left">
        <div className="title-pill">
          <button
            type="button"
            className="title-pill-btn"
            aria-label="Back to default template"
            onClick={onBack}
          >
            <ArrowLeft size={13} strokeWidth={2.3} />
          </button>
          {renaming ? (
            <input
              autoFocus
              className="title-pill-name-input"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={() => onCommitRename(draftName.trim() || (activeProject?.name ?? "Project"))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                } else if (e.key === "Escape") {
                  onCancelRename();
                }
              }}
              aria-label="Project name"
            />
          ) : (
            <span className="title-pill-name">{activeProject?.name ?? "Project"}</span>
          )}
          {!isPublic && (
            <>
              <button
                type="button"
                className="title-pill-btn"
                aria-label="Project menu"
                onClick={onOpenMenu}
              >
                <MoreVertical size={12} strokeWidth={2.1} />
              </button>
              <ProjectMenu
                open={menuOpen}
                onClose={onCloseMenu}
                onRename={onStartRename}
                onExport={onExport}
                onDuplicate={onDuplicate}
                onDelete={onDelete}
              />
            </>
          )}
        </div>
        <div className="segment">
          <button
            className={tab === "design" ? "active" : ""}
            type="button"
            onClick={() => onTabChange("design")}
          >
            Design
          </button>
          <button
            className={tab === "cutlist" ? "active" : ""}
            type="button"
            onClick={() => onTabChange("cutlist")}
          >
            Cutlist
          </button>
        </div>
      </div>

      <div className="chrome-right">
        <div className="tool-strip assembly" role="group" aria-label="Assembly preview">
          <IconButton
            icon={<Box size={14} />}
            title="Normal assembly view"
            active={!openOn && !exploded}
            onClick={onNormal}
          />
          <IconButton
            icon={<Layers size={14} />}
            title="Open doors and drawers preview"
            active={openOn && !exploded}
            onClick={onToggleOpen}
          />
          <IconButton
            icon={<Atom size={14} />}
            title="Space modules view — pull panels apart"
            active={exploded}
            onClick={onToggleExploded}
          />
        </div>
        <div className="tool-strip render" role="group" aria-label="Canvas render mode">
          <IconButton
            icon={<PenTool size={14} />}
            title="Technical drawing — outlines only"
            active={renderMode === "wire"}
            onClick={onShowWire}
          />
          <IconButton
            icon={<Palette size={14} />}
            title="Render debug — lit mesh with role colors"
            active={renderMode === "solid"}
            onClick={onShowSolid}
          />
        </div>
        {isPublic ? (
          <button
            type="button"
            className="action-pill"
            onClick={onRemix}
            aria-label="Remix"
          >
            <Upload size={13} /> <span>Remix</span>
          </button>
        ) : (
          <button
            type="button"
            className="action-pill"
            onClick={onPublish}
            aria-label="Publish"
          >
            <Upload size={13} /> <span>Publish</span>
          </button>
        )}
      </div>
    </header>
  );
}

function ProjectMenu({ open, onClose, onRename, onExport, onDuplicate, onDelete }) {
  useEffect(() => {
    if (!open) return undefined;
    const onDocDown = (e) => {
      const el = e.target;
      if (el && el.closest && el.closest(".project-menu")) return;
      if (el && el.closest && el.closest('[aria-label="Project menu"]')) return;
      onClose();
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <ul className="project-menu" role="menu">
      <li>
        <button className="project-menu-item" onClick={onRename}>
          <Edit3 size={13} />
          <span>Change name</span>
        </button>
      </li>
      <li>
        <button className="project-menu-item" onClick={onExport}>
          <Download size={13} />
          <span>Export</span>
        </button>
      </li>
      <li>
        <button className="project-menu-item" onClick={onDuplicate}>
          <Copy size={13} />
          <span>Duplicate</span>
        </button>
      </li>
      <li className="separator"></li>
      <li>
        <button className="project-menu-item is-destructive" onClick={onDelete}>
          <Trash2 size={13} />
          <span>Delete</span>
        </button>
      </li>
    </ul>
  );
}

function IconButton({ title, icon, active, onClick }) {
  return (
    <button
      aria-label={title}
      className={active ? "icon-button active" : "icon-button"}
      title={title}
      type="button"
      onClick={onClick}
    >
      {icon}
    </button>
  );
}

function AxisGizmo({ cameraRef, onSnapAxis }) {
  const containerRef = useRef(null);
  const onSnapRef = useRef(onSnapAxis);
  useEffect(() => {
    onSnapRef.current = onSnapAxis;
  }, [onSnapAxis]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const SIZE = 64;
    const scene = new THREE.Scene();
    const cam = new THREE.OrthographicCamera(-1.4, 1.4, 1.4, -1.4, 0.1, 10);
    cam.position.set(0, 0, 4);
    cam.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(SIZE, SIZE, false);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);
    Object.assign(renderer.domElement.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      cursor: "pointer"
    });

    const gizmo = new THREE.Group();
    scene.add(gizmo);

    const COLORS = { x: 0x3497c7, y: 0xe0ad18, z: 0x29dc76, core: 0xf5f2ee };
    const AXES = [
      { key: "+x", dir: new THREE.Vector3(1, 0, 0), color: COLORS.x, solid: true },
      { key: "-x", dir: new THREE.Vector3(-1, 0, 0), color: COLORS.x, solid: false },
      { key: "+y", dir: new THREE.Vector3(0, 1, 0), color: COLORS.y, solid: true },
      { key: "-y", dir: new THREE.Vector3(0, -1, 0), color: COLORS.y, solid: false },
      { key: "+z", dir: new THREE.Vector3(0, 0, 1), color: COLORS.z, solid: true },
      { key: "-z", dir: new THREE.Vector3(0, 0, -1), color: COLORS.z, solid: false }
    ];

    const capGeom = new THREE.SphereGeometry(0.18, 16, 16);
    const capMeshes = [];
    const lineMeshes = [];

    AXES.forEach((axis) => {
      const lineGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        axis.dir.clone().multiplyScalar(0.95)
      ]);
      const line = new THREE.Line(
        lineGeom,
        new THREE.LineBasicMaterial({ color: axis.color, transparent: true, opacity: 0.9 })
      );
      gizmo.add(line);
      lineMeshes.push(line);

      const cap = new THREE.Mesh(
        capGeom,
        new THREE.MeshBasicMaterial({
          color: axis.color,
          transparent: true,
          opacity: axis.solid ? 1.0 : 0.35
        })
      );
      cap.position.copy(axis.dir);
      cap.userData.axisKey = axis.key;
      gizmo.add(cap);
      capMeshes.push(cap);
    });

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 16, 16),
      new THREE.MeshBasicMaterial({ color: COLORS.core })
    );
    gizmo.add(core);

    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const onClick = (event) => {
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, cam);
      const hits = raycaster.intersectObjects(capMeshes, false);
      if (hits.length > 0) onSnapRef.current?.(hits[0].object.userData.axisKey);
    };
    renderer.domElement.addEventListener("click", onClick);

    const tmpQuat = new THREE.Quaternion();
    let frameId;
    const animate = () => {
      const mainCam = cameraRef?.current;
      if (mainCam) {
        mainCam.getWorldQuaternion(tmpQuat).invert();
        gizmo.quaternion.copy(tmpQuat);
      }
      renderer.render(scene, cam);
      frameId = requestAnimationFrame(animate);
    };
    animate();

    return () => {
      cancelAnimationFrame(frameId);
      renderer.domElement.removeEventListener("click", onClick);
      capGeom.dispose();
      core.geometry.dispose();
      core.material.dispose();
      lineMeshes.forEach((l) => { l.geometry.dispose(); l.material.dispose(); });
      capMeshes.forEach((m) => m.material.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [cameraRef]);

  return (
    <div
      className="axis-gizmo"
      ref={containerRef}
      aria-label="Camera axis gizmo"
      role="img"
    />
  );
}

function DesignPanel({
  activeTemplate,
  layout,
  cabinetCount,
  cabinetIndex,
  onInsertCabinet,
  onRemoveActive,
  onLayoutChange
}) {
  const label = templates.find((template) => template.id === activeTemplate)?.name;
  const cols = layout?.cols ?? 1;
  const rows = layout?.rows ?? 1;
  const maxRows = 6;
  const minRows = 1;
  const maxCols = 4;
  const minCols = 1;

  // Drag state lives in a ref (so window listeners never read stale values),
  // mirrored to React state only for re-render. Tick bumps when the ref changes.
  const [drag, setDrag] = useState(null);
  const dragRef = useRef(null);
  const THRESHOLD = 36;
  const CLICK_SLOP = 4;

  const startDrag = (dir) => (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    // No early-out at limits: shrink gestures (inward drags) must stay
    // available even when the opposite limit is hit. The commit branch
    // decides grow vs shrink based on the SIGN of `distance`.
    e.preventDefault();
    const originX = e.clientX;
    const originY = e.clientY;

    // Capture latest handlers/state into the listener closure so window
    // listeners always see fresh values without depending on React event lifecycle.
    // `onInsertCabinet` and `onRemoveActive` stay as callable props (the X
    // button still uses onRemoveActive); we just don't bind them to drag commit.
    const currentRows = rows;
    const currentCols = cols;
    const handleLayoutChange = onLayoutChange;

    const initial = { dir, dx: 0, dy: 0 };
    dragRef.current = { ...initial, originX, originY };
    setDrag(initial);

    const onMove = (ev) => {
      const dx = ev.clientX - originX;
      const dy = ev.clientY - originY;
      if (dragRef.current) {
        dragRef.current.dx = dx;
        dragRef.current.dy = dy;
      }
      setDrag({ dir, dx, dy });
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };

    const onUp = (ev) => {
      cleanup();
      const meta = dragRef.current;
      if (!meta) return;
      const dx = ev.clientX - originX;
      const dy = ev.clientY - originY;
      const distance =
        dir === "top" ? -dy
        : dir === "left" ? -dx
        : dir === "right" ? dx
        : 0;
      const moved = Math.abs(dx) > CLICK_SLOP || Math.abs(dy) > CLICK_SLOP;
      // Click (no real movement) OR drag past threshold (in either direction)
      // both commit. Mid-range drag (movement > slop but |distance| < THRESHOLD)
      // cancels. Outward drag = positive distance = grow; inward drag = negative
      // distance = shrink. A pure click defaults to grow.
      const commit = !moved || Math.abs(distance) > THRESHOLD;
      if (commit) {
        if (dir === "top") {
          if (distance > 0 && currentRows < maxRows) {
            handleLayoutChange({ rows: currentRows + 1 });
          } else if (distance < 0 && currentRows > minRows) {
            handleLayoutChange({ rows: currentRows - 1 });
          } else if (!moved && currentRows < maxRows) {
            handleLayoutChange({ rows: currentRows + 1 });
          }
        } else if (dir === "left" || dir === "right") {
          if (distance > 0 && currentCols < maxCols) {
            handleLayoutChange({ cols: currentCols + 1 });
          } else if (distance < 0 && currentCols > minCols) {
            handleLayoutChange({ cols: currentCols - 1 });
          } else if (!moved && currentCols < maxCols) {
            handleLayoutChange({ cols: currentCols + 1 });
          }
        }
      }
      dragRef.current = null;
      setDrag(null);
    };

    const onCancel = () => {
      cleanup();
      dragRef.current = null;
      setDrag(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  // Cleanup if the component unmounts mid-drag.
  useEffect(() => () => { dragRef.current = null; }, []);

  // Signed distance: positive = outward (grow), negative = inward (shrink).
  // ElevationDiagram needs the sign so previewRows/previewCols can fractionally
  // decrease during inward drags.
  const distance = drag
    ? drag.dir === "top" ? -drag.dy
    : drag.dir === "left" ? -drag.dx
    : drag.dir === "right" ? drag.dx
    : 0
    : 0;
  const dragActive = Math.abs(distance) > 4;
  const past = Math.abs(distance) > THRESHOLD;
  const dragPreview = dragActive ? { dir: drag.dir, distance, past } : null;

  const handleStyle = (dir) => {
    if (!drag || drag.dir !== dir) return undefined;
    if (dir === "top")
      return { transform: `translate(-50%, calc(-50% + ${drag.dy}px))` };
    if (dir === "left")
      return { transform: `translate(calc(-50% + ${drag.dx}px), -50%)` };
    if (dir === "right")
      return { transform: `translate(calc(50% + ${drag.dx}px), -50%)` };
    return undefined;
  };

  return (
    <aside className="design-panel">
      <div className={`elevation-wrap${drag ? " is-dragging" : ""}`}>
        <button
          className={`plus-handle top${drag?.dir === "top" ? " is-dragging" : ""}${past && drag?.dir === "top" ? " is-armed" : ""}`}
          type="button"
          aria-label="Drag up to add a row, or down to remove one"
          onPointerDown={startDrag("top")}
          style={handleStyle("top")}
        >
          <Plus size={13} />
        </button>
        <button
          className={`plus-handle left${drag?.dir === "left" ? " is-dragging" : ""}${past && drag?.dir === "left" ? " is-armed" : ""}`}
          type="button"
          aria-label="Drag left to add a cabinet on the left"
          onPointerDown={startDrag("left")}
          style={handleStyle("left")}
        >
          <Plus size={13} />
        </button>
        <button
          className={`plus-handle right${drag?.dir === "right" ? " is-dragging" : ""}${past && drag?.dir === "right" ? " is-armed" : ""}`}
          type="button"
          aria-label="Drag right to add a cabinet on the right"
          onPointerDown={startDrag("right")}
          style={handleStyle("right")}
        >
          <Plus size={13} />
        </button>
        {cabinetCount > 1 && (
          <button
            className="elevation-remove"
            type="button"
            aria-label="Remove this cabinet from design"
            onClick={onRemoveActive}
          >
            <Plus size={11} style={{ transform: "rotate(45deg)" }} />
          </button>
        )}
        <ElevationDiagram
          templateId={activeTemplate}
          layout={layout}
          dragPreview={dragPreview}
        />
        <div className="elevation-caption">
          <span className="elev-caption-badge">
            {String.fromCharCode(65 + (cabinetIndex ?? 0))}
          </span>
          <span>{(layout?.depth ?? 0).toFixed(1)} m</span>
        </div>
      </div>

      <div className="parameter-dock">
        <ParamCard
          label="Depth"
          unit="m"
          value={layout?.depth ?? 0.45}
          step={0.05}
          min={0.2}
          max={0.8}
          format={(v) => v.toFixed(2)}
          onChange={(v) => onLayoutChange({ depth: v })}
        />
        <ParamCard
          label="Thickness"
          unit="mm"
          value={layout?.thicknessMm ?? 18}
          step={1}
          min={6}
          max={36}
          format={(v) => String(Math.round(v))}
          onChange={(v) => onLayoutChange({ thicknessMm: v })}
        />
        <ParamCard
          label="Overhang"
          unit="mm"
          value={layout?.overhangMm ?? 20}
          step={1}
          min={0}
          max={60}
          format={(v) => String(Math.round(v))}
          onChange={(v) => onLayoutChange({ overhangMm: v })}
        />
      </div>
    </aside>
  );
}
function ParamCard({ label, unit, value, format }) {
  // Read-only display per video reference: small label + large amber value.
  // Stepper buttons removed (D3); value typography defined in .param-card strong.
  return (
    <div className="param-card">
      <span>
        {label} ({unit})
      </span>
      <strong>{format ? format(value) : value}</strong>
    </div>
  );
}

function ColumnTreeDesignPanel({
  columns,
  config,
  selectedModuleIds,
  onSelectModule,
  onClearSelection,
  onAddColumn,
  onRemoveColumn,
  onAddModule,
  onUpdateColumn,
  onUpdateModule,
  onDeleteSelected,
}) {
  // Ref-based drag state — avoids React re-renders during drag motion.
  const dragRef = useRef(null);
  // Px-per-meter elevation scale, clamped so the column tree fits the panel.
  const totalWidthM = columns.reduce((s, c) => s + c.width, 0);
  const maxColHeightM = Math.max(
    0.05,
    ...columns.map((c) => c.modules.reduce((s, m) => s + m.height, 0))
  );
  // Target the design-panel pane (50vw, minus padding + add-column buttons).
  const innerW = typeof window !== "undefined" ? window.innerWidth : 1280;
  const availColsPx = innerW * 0.5 - 220; // 50vw - padding - rail-padding - add-buttons
  const horizScale = totalWidthM > 0 ? Math.floor(availColsPx / totalWidthM) : 200;
  const vertScale = maxColHeightM > 0 ? Math.floor(420 / maxColHeightM) : 200;
  const SCALE = Math.max(70, Math.min(200, horizScale, vertScale));

  const selectedModules = [];
  for (const col of columns) {
    for (const mod of col.modules) {
      if (selectedModuleIds.includes(mod.id)) {
        selectedModules.push({ module: mod, column: col });
      }
    }
  }
  const hasSelection = selectedModules.length > 0;

  // Column-width drag handler. `side` is "left" or "right" — left edge mutates
  // width with -Δ (drag inward = shrink), right edge with +Δ.
  const startColumnDrag = (e, col, side, idx) => {
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: "column",
      colId: col.id,
      side,
      startX: e.clientX,
      startWidth: col.width,
    };
  };

  const onColumnDragMove = (e) => {
    const drag = dragRef.current;
    if (!drag || drag.kind !== "column") return;
    const dxPx = e.clientX - drag.startX;
    const sign = drag.side === "left" ? -1 : 1;
    const dM = (dxPx * sign) / SCALE;
    const next = Math.max(
      config.minColumnWidth,
      Math.min(config.maxColumnWidth, drag.startWidth + dM)
    );
    onUpdateColumn(drag.colId, { width: next });
  };

  const endDrag = (e) => {
    const drag = dragRef.current;
    if (!drag) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    dragRef.current = null;
  };

  // Module boundary drag — k is index in the *visual* (top-to-bottom) list,
  // 0 < k < modules.length. The "above" module visually = modules[len-1-k]
  // (since modules[] is bottom-to-top). The "below" module = modules[len-k].
  const startBoundaryDrag = (e, col, k, idx) => {
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const aboveIdx = col.modules.length - 1 - (k - 1); // visual top neighbor
    const belowIdx = col.modules.length - 1 - k;       // visual bottom neighbor
    const above = col.modules[aboveIdx];
    const below = col.modules[belowIdx];
    dragRef.current = {
      kind: "boundary",
      colId: col.id,
      aboveId: above.id,
      belowId: below.id,
      startY: e.clientY,
      startAbove: above.height,
      startBelow: below.height,
      aboveType: above.type,
      belowType: below.type,
    };
  };

  const clampForType = (h, type) => {
    if (type === "drawer") {
      return Math.max(config.minDrawerHeight, Math.min(config.maxDrawerHeight, h));
    }
    return Math.max(config.minModuleHeight, Math.min(config.maxModuleHeight, h));
  };

  const onBoundaryDragMove = (e) => {
    const drag = dragRef.current;
    if (!drag || drag.kind !== "boundary") return;
    const dyPx = e.clientY - drag.startY;
    // Dragging DOWN shrinks the visual top neighbor and grows the bottom.
    const dM = dyPx / SCALE;
    const total = drag.startAbove + drag.startBelow;
    let nextAbove = clampForType(drag.startAbove - dM, drag.aboveType);
    let nextBelow = total - nextAbove;
    // Re-clamp bottom; if bottom would violate, fix by adjusting above.
    const clampedBelow = clampForType(nextBelow, drag.belowType);
    if (clampedBelow !== nextBelow) {
      nextBelow = clampedBelow;
      nextAbove = total - nextBelow;
    }
    onUpdateModule(drag.colId, drag.aboveId, { height: nextAbove });
    onUpdateModule(drag.colId, drag.belowId, { height: nextBelow });
  };

  const onDragMove = (e) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.kind === "column") onColumnDragMove(e);
    else if (drag.kind === "boundary") onBoundaryDragMove(e);
  };

  return (
    <aside
      className="design-panel column-tree-panel"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClearSelection();
      }}
    >
      <div className="elevation-wrap column-tree">
        <div className="column-rail">
          <button
            className="add-column-edge left"
            type="button"
            aria-label="Add column on the left"
            onClick={(e) => {
              e.stopPropagation();
              onAddColumn("left");
            }}
          >
            <Plus size={14} />
          </button>
          <div className="columns">
            {columns.map((col, idx) => {
              const colHeightM = col.modules.reduce((s, m) => s + m.height, 0);
              const visual = col.modules.slice().reverse();
              return (
                <div
                  key={col.id}
                  className="column-cell"
                  style={{ width: `${col.width * SCALE}px` }}
                >
                  <button
                    className="add-module-top"
                    type="button"
                    aria-label={`Add module on top of column ${idx + 1}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onAddModule(col.id);
                    }}
                  >
                    <Plus size={13} />
                  </button>
                  <div
                    className="column-outline"
                    style={{ height: `${colHeightM * SCALE}px` }}
                    role="group"
                    aria-label={`Column ${idx + 1}, width ${col.width.toFixed(2)} meters`}
                  >
                    <button
                      type="button"
                      className="column-resize-handle left"
                      aria-label={`Resize column ${idx + 1}`}
                      onPointerDown={(e) => startColumnDrag(e, col, "left", idx)}
                      onPointerMove={onDragMove}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                      onClick={(e) => e.stopPropagation()}
                    />
                    <button
                      type="button"
                      className="column-resize-handle right"
                      aria-label={`Resize column ${idx + 1}`}
                      onPointerDown={(e) => startColumnDrag(e, col, "right", idx)}
                      onPointerMove={onDragMove}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                      onClick={(e) => e.stopPropagation()}
                    />
                    {visual.map((mod, k) => {
                      const isSel = selectedModuleIds.includes(mod.id);
                      const className = `module-row module-${mod.type}${
                        isSel ? " selected" : hasSelection ? " dimmed" : ""
                      }`;
                      return (
                        <Fragment key={mod.id}>
                          {k > 0 && (
                            <button
                              type="button"
                              className="module-boundary-handle"
                              aria-label={`Resize module boundary ${k} in column ${idx + 1}`}
                              onPointerDown={(e) => startBoundaryDrag(e, col, k, idx)}
                              onPointerMove={onDragMove}
                              onPointerUp={endDrag}
                              onPointerCancel={endDrag}
                              onClick={(e) => e.stopPropagation()}
                            />
                          )}
                          <button
                            className={className}
                            type="button"
                            aria-label={`${mod.type} module, height ${mod.height} meters`}
                            aria-pressed={isSel}
                            style={{ flexBasis: `${(mod.height / colHeightM) * 100}%` }}
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectModule(mod.id, e.shiftKey);
                            }}
                          >
                            <ModuleDecor module={mod} />
                          </button>
                        </Fragment>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <button
            className="add-column-edge right"
            type="button"
            aria-label="Add column on the right"
            onClick={(e) => {
              e.stopPropagation();
              onAddColumn("right");
            }}
          >
            <Plus size={14} />
          </button>
        </div>
        <div className="column-captions">
          {columns.map((col, idx) => (
            <div
              key={col.id}
              className="column-caption"
              style={{ width: `${col.width * SCALE}px` }}
            >
              <button
                type="button"
                className="column-badge"
                aria-label={`Remove column ${String.fromCharCode(65 + idx)}`}
                disabled={columns.length <= 1}
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveColumn(col.id);
                }}
              >
                {String.fromCharCode(65 + idx)}
              </button>
              <span>{(+col.width).toFixed(2).replace(/\.?0+$/, "")} m</span>
            </div>
          ))}
        </div>
      </div>

      {hasSelection ? (
        <SelectionPanel
          selectedModules={selectedModules}
          config={config}
          onTypeChange={(type) =>
            selectedModules.forEach(({ column, module }) =>
              onUpdateModule(column.id, module.id, { type })
            )
          }
          onWidthChange={(w) =>
            selectedModules.forEach(({ column }) =>
              onUpdateColumn(column.id, { width: w })
            )
          }
          onHeightChange={(h) =>
            selectedModules.forEach(({ column, module }) =>
              onUpdateModule(column.id, module.id, { height: h })
            )
          }
          onDrawerCountChange={(n) =>
            selectedModules.forEach(({ column, module }) =>
              onUpdateModule(column.id, module.id, { drawerCount: n })
            )
          }
          onDelete={onDeleteSelected}
        />
      ) : (
        <div className="parameter-dock">
          <ParamCard
            label="Depth"
            unit="m"
            value={config.depth}
            format={(v) => v.toFixed(2)}
          />
          <ParamCard
            label="Thickness"
            unit="mm"
            value={Math.round(config.panelThickness * 1000)}
            format={(v) => String(Math.round(v))}
          />
          <ParamCard
            label="Overhang"
            unit="mm"
            value={Math.round(config.sidePanelOverhang * 1000)}
            format={(v) => String(Math.round(v))}
          />
        </div>
      )}
    </aside>
  );
}

function ModuleDecor({ module: mod }) {
  const t = mod.type;
  if (t === "drawer") {
    const n = Math.max(1, mod.drawerCount | 0);
    return (
      <div className="module-deco drawer">
        {Array.from({ length: n }).map((_, i) => (
          <div key={i} className="drawer-face">
            <span className="dot" />
            <span className="dot" />
          </div>
        ))}
      </div>
    );
  }
  if (t === "doors") {
    return (
      <div className="module-deco doors">
        <div className="door-leaf">
          <span className="dot" />
        </div>
        <div className="door-leaf">
          <span className="dot" />
        </div>
      </div>
    );
  }
  if (t === "left-door") {
    return (
      <div className="module-deco left-door">
        <span className="dot" />
      </div>
    );
  }
  if (t === "right-door") {
    return (
      <div className="module-deco right-door">
        <span className="dot" />
      </div>
    );
  }
  return <div className="module-deco shelf" />;
}

function SelectionPanel({
  selectedModules,
  config,
  onTypeChange,
  onWidthChange,
  onHeightChange,
  onDrawerCountChange,
  onDelete,
}) {
  const first = selectedModules[0]?.module;
  const firstCol = selectedModules[0]?.column;
  const allSameType = selectedModules.every((s) => s.module.type === first?.type);
  const allSameWidth = selectedModules.every((s) => s.column.width === firstCol?.width);
  const allSameHeight = selectedModules.every((s) => s.module.height === first?.height);
  const allSameDrawers = selectedModules.every(
    (s) => s.module.drawerCount === first?.drawerCount
  );
  const isDrawerType = allSameType && first?.type === "drawer";
  const heightMin = isDrawerType ? config.minDrawerHeight : config.minModuleHeight;
  const heightMax = isDrawerType ? config.maxDrawerHeight : config.maxModuleHeight;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  return (
    <article className="selection-panel">
      <h2>{selectedModules.length} selected</h2>
      <dl>
        <dt>Type</dt>
        <dd>
          <select
            value={allSameType ? first.type : "__multiple"}
            onChange={(e) => onTypeChange(e.target.value)}
          >
            {!allSameType && <option value="__multiple">multiple</option>}
            <option value="shelf">shelf</option>
            <option value="drawer">drawer</option>
            <option value="doors">doors</option>
            <option value="left-door">left-door</option>
            <option value="right-door">right-door</option>
          </select>
        </dd>
        <dt>Width</dt>
        <dd>
          <div className="input-with-unit">
            <input
              type="number"
              step="0.01"
              min={config.minColumnWidth}
              max={config.maxColumnWidth}
              placeholder={allSameWidth ? undefined : "mixed"}
              value={allSameWidth ? firstCol.width : ""}
              onChange={(e) => {
                const raw = parseFloat(e.target.value);
                if (Number.isNaN(raw)) return;
                onWidthChange(clamp(raw, config.minColumnWidth, config.maxColumnWidth));
              }}
              aria-label="Column width for selected modules in meters"
            />
            <span>m</span>
          </div>
        </dd>
        <dt>Height</dt>
        <dd>
          <div className="input-with-unit">
            <input
              type="number"
              step="0.01"
              min={heightMin}
              max={heightMax}
              placeholder={allSameHeight ? undefined : "mixed"}
              value={allSameHeight ? first.height : ""}
              onChange={(e) => {
                const raw = parseFloat(e.target.value);
                if (Number.isNaN(raw)) return;
                onHeightChange(clamp(raw, heightMin, heightMax));
              }}
              aria-label="Selected modules height in meters"
            />
            <span>m</span>
          </div>
        </dd>
        {isDrawerType && (
          <>
            <dt>Drawers</dt>
            <dd>
              <input
                type="number"
                min="1"
                max="6"
                step="1"
                placeholder={allSameDrawers ? undefined : "mixed"}
                value={allSameDrawers ? first.drawerCount : ""}
                onChange={(e) => {
                  const raw = parseInt(e.target.value, 10);
                  if (Number.isNaN(raw)) return;
                  onDrawerCountChange(clamp(raw, 1, 6));
                }}
                aria-label="Number of drawers in selected modules"
              />
            </dd>
          </>
        )}
      </dl>
      <button type="button" className="delete-module" onClick={onDelete}>
        Delete module
      </button>
    </article>
  );
}

function ElevationDiagram({ templateId, layout, dragPreview }) {
  // We render a live, fractionally-scaled elevation while the user drags any
  // edge handle. Top drags stretch/shrink the diagram vertically (rows),
  // left/right drags stretch/shrink it horizontally (cols). On commit the
  // parent reducer snaps to an integer row/col count and the diagram redraws
  // at the new committed size. No phantom rectangle.
  //
  // `dragPreview.distance` is SIGNED (positive = outward = grow, negative =
  // inward = shrink). We map it to a -1..1 fraction so previewRows /
  // previewCols animate continuously to the next integer in either direction.
  const THRESHOLD = 36;
  const { previewRows, previewCols } = useMemo(() => {
    const baseRows = layout?.rows ?? 1;
    const baseCols = layout?.cols ?? 1;
    if (!dragPreview) return { previewRows: baseRows, previewCols: baseCols };
    const t = Math.max(-1, Math.min(1, dragPreview.distance / THRESHOLD));
    if (dragPreview.dir === "top") {
      return { previewRows: Math.max(1, baseRows + t), previewCols: baseCols };
    }
    if (dragPreview.dir === "left" || dragPreview.dir === "right") {
      return { previewRows: baseRows, previewCols: Math.max(1, baseCols + t) };
    }
    return { previewRows: baseRows, previewCols: baseCols };
  }, [layout, dragPreview]);

  const blocks = useMemo(
    () => getElevationBlocks(templateId, layout, previewRows, previewCols),
    [templateId, layout, previewRows, previewCols]
  );

  return (
    <div className={`elevation elevation-${templateId}`}>
      {blocks.map((block, index) => (
        <span
          key={`${block.kind}-${index}`}
          className={`elevation-block ${block.kind}`}
          style={{
            left: `${block.x}%`,
            top: `${block.y}%`,
            width: `${block.w}%`,
            height: `${block.h}%`
          }}
        />
      ))}
    </div>
  );
}

function PanelDrawing({ panel, large = false, showHoles = true }) {
  // Render a static SVG technical drawing of a panel: amber-stroke rectangle,
  // optional pull-hole markers for door/drawer fronts. Aspect ratio mirrors
  // the panel's real proportions (width:height in millimetres).
  const wMm = Math.max(1, Number(panel.width) * 1000);
  const hMm = Math.max(1, Number(panel.height) * 1000);
  const isFront = panel.role === "door-front" || panel.role === "drawer-front";
  const stroke = large ? 6 : 3;
  return (
    <svg
      className="panel-drawing"
      viewBox={`0 0 ${wMm} ${hMm}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      <rect
        x={stroke / 2}
        y={stroke / 2}
        width={wMm - stroke}
        height={hMm - stroke}
        fill="none"
        stroke="currentColor"
        strokeWidth={stroke}
      />
      {isFront && showHoles ? (() => {
        const r = Math.max(6, Math.min(wMm, hMm) * 0.014);
        const cx1 = wMm * 0.42, cx2 = wMm * 0.58, cy = hMm * 0.18;
        // Render as hole rings: dark ring + transparent center, simulating drilled bore.
        return (
          <>
            <circle cx={cx1} cy={cy} r={r}        fill="#19130a" stroke="currentColor" strokeWidth={Math.max(1, r * 0.18)} />
            <circle cx={cx1} cy={cy} r={r * 0.45} fill="#0a0805" />
            <circle cx={cx2} cy={cy} r={r}        fill="#19130a" stroke="currentColor" strokeWidth={Math.max(1, r * 0.18)} />
            <circle cx={cx2} cy={cy} r={r * 0.45} fill="#0a0805" />
          </>
        );
      })() : null}
    </svg>
  );
}

function CutlistView({ selectedPart, onSelectPart, project }) {
  const { panels, ops } = useMemo(
    () => deriveCutlist(project.columns, project.config),
    [project.columns, project.config]
  );
  const selected = panels.find((row) => row.id === selectedPart);

  // First-visit NO GUARANTEE warning.
  const [warnDismissed, setWarnDismissed] = useState(true);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const dismissed = sessionStorage.getItem("cabinet:cutlist-warning-dismissed");
    if (!dismissed) setWarnDismissed(false);
  }, []);
  const dismissWarning = () => {
    if (typeof window !== "undefined") {
      sessionStorage.setItem("cabinet:cutlist-warning-dismissed", "1");
    }
    setWarnDismissed(true);
  };

  return (
    <section className="cutlist-view">
      <div className="cutlist-table-pane">
        <h2>Panel cutlist</h2>
        <div className="data-table panel-table" role="table" aria-label="Panel cutlist">
          <div className="table-row table-head" role="row">
            <span>Group ID</span>
            <span>Role</span>
            <span>Orientation</span>
            <span>Width</span>
            <span>Height</span>
            <span>Thickness</span>
            <span>Qty</span>
          </div>
          {panels.map((row) => (
            <button
              key={row.id}
              className={row.id === selectedPart ? "table-row selected" : "table-row"}
              type="button"
              onClick={() => onSelectPart(row.id)}
            >
              <span className="part-id">{row.id}</span>
              <span>{row.role}</span>
              <span>{row.orientation}</span>
              <span>{row.width.toFixed(3)}</span>
              <span>{row.height.toFixed(3)}</span>
              <span>{row.thickness.toFixed(3)}</span>
              <span>{row.qty}</span>
            </button>
          ))}
        </div>

        <h2>Machining operations</h2>
        <div className="data-table machining-table" role="table" aria-label="Machining operations">
          <div className="table-row table-head" role="row">
            <span>Operation</span>
            <span>Target panel</span>
            <span>Face</span>
            <span>Diameter</span>
            <span>Depth</span>
            <span>Width</span>
            <span>Length</span>
            <span>Through</span>
            <span>Qty</span>
          </div>
          {ops.map((row, index) => {
            const target = panels.find((p) => p.id === row.panel);
            return (
              <button
                type="button"
                className="table-row machining-row"
                key={`${row.operation}-${row.panel}-${index}`}
                onClick={target ? () => onSelectPart(target.id) : undefined}
              >
                <span>{row.operation}</span>
                <span>{row.panel}</span>
                <span>{row.face}</span>
                <span>{typeof row.diameter === "number" ? row.diameter.toFixed(3) : row.diameter}</span>
                <span>{row.depth.toFixed(3)}</span>
                <span>{row.width.toFixed(3)}</span>
                <span>{row.length.toFixed(3)}</span>
                <span>{row.through}</span>
                <span>{row.qty}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="nest-pane">
        {selected ? (
          <FocusedPart part={selected} onClose={() => onSelectPart(null)} />
        ) : (
          <NestBoard panels={panels} onSelectPart={onSelectPart} selectedPart={selectedPart} />
        )}
      </div>

      {!warnDismissed ? (
        <div className="cutlist-warning-overlay" role="dialog" aria-label="Cutlist warning">
          <button type="button" className="cutlist-warning-card" onClick={dismissWarning}>
            <strong>NO GUARANTEE</strong>
            <p>This cutlist is approximate. Verify all dimensions against your build before cutting material.</p>
            <span>OK</span>
          </button>
        </div>
      ) : null}
    </section>
  );
}

function NestBoard({ panels, onSelectPart, selectedPart }) {
  // Flow-grid of panel cards. Each card shows a static amber-line technical
  // drawing of the panel at its true aspect ratio, plus a `× N` quantity
  // multiplier in the top-left and a small white ID badge inside the bottom-left.
  return (
    <div className="nest-board">
      {panels.map((panel) => (
        <button
          key={panel.id}
          type="button"
          className={`nest-part${panel.id === selectedPart ? " is-selected" : ""}`}
          onClick={() => onSelectPart(panel.id)}
        >
          <div className="nest-qty">{`× ${panel.qty}`}</div>
          <div className="nest-drawing">
            <PanelDrawing panel={panel} />
          </div>
          <span className="nest-id">{panel.id}</span>
        </button>
      ))}
    </div>
  );
}

function PartPreview({ part }) {
  const containerRef = useRef(null);
  const frameRef = useRef(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 20);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    const group = new THREE.Group();
    // Panel dimensions in scene units = panel meters (no upscale; we move
    // the camera to match instead, so PerspectiveCamera math behaves naturally).
    const width = Number(part.width);
    const height = Number(part.height);
    const depth = Math.max(Number(part.thickness), 0.005);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);
    scene.add(group);

    if (part.role === "door-front" || part.role === "drawer-front") {
      // Real through-holes on the panel — for door-front, only one hole near
      // an inner edge. For drawer-front, two holes flanking center.
      const previewHoleR = Math.max(0.012, Math.min(width, height) * 0.025);
      const holes = part.role === "drawer-front"
        ? [
            { x: -width * 0.18, y: height * 0.30, radius: previewHoleR },
            { x:  width * 0.18, y: height * 0.30, radius: previewHoleR }
          ]
        : [
            { x: width * 0.32, y: 0, radius: previewHoleR }
          ];
      addPanelWithHoles(group, {
        position: [0, 0, 0],
        size: [width, height, depth],
        material: "wirePanel"
      }, holes, "wire");
    } else {
      addBox(group, {
        position: [0, 0, 0],
        size: [width, height, depth],
        material: "wirePanel"
      }, "wire");
    }

    // Frame the panel comfortably: distance scales with the panel's longest dimension
    // so a tall door (1.2 m) and a small drawer-back (0.2 m) both fit without clipping.
    // FOV = 38° → half-tan ≈ 0.345; we want the panel to fill ~70% of the frame.
    const longest = Math.max(width, height);
    const distance = (longest / 0.70) / (2 * Math.tan(38 * Math.PI / 360)) + depth + 0.4;
    camera.position.set(distance * 0.32, distance * 0.18, distance);
    camera.lookAt(0, 0, 0);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.target.set(0, 0, 0);

    const resize = () => {
      renderer.setSize(container.clientWidth, container.clientHeight, false);
      camera.aspect = Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1);
      camera.updateProjectionMatrix();
    };

    const animate = () => {
      group.rotation.y += 0.003;
      controls.update();
      renderer.render(scene, camera);
      frameRef.current = requestAnimationFrame(animate);
    };

    resize();
    animate();
    window.addEventListener("resize", resize);

    return () => {
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(frameRef.current);
      controls.dispose();
      disposeObject(group);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [part]);

  return <div className="part-preview" ref={containerRef} />;
}

function FocusedPart({ part, onClose }) {
  return (
    <div className="focused-part">
      <div className="focused-actions">
        <button type="button" aria-label="Reset preview">
          <RotateCcw size={13} />
        </button>
        <button type="button" aria-label="Maximize preview">
          <Maximize2 size={13} />
        </button>
        <button type="button" aria-label="Close preview" onClick={onClose}>
          <List size={13} />
        </button>
      </div>
      <div className="focused-drawing-wrap">
        <PartPreview part={part} />
      </div>
      <div className="part-meta">
        <span className="part-id">{part.id}</span>
        <span>{part.role}</span>
        <span>
          {Number(part.width).toFixed(3)} x {Number(part.height).toFixed(3)} x {Number(part.thickness).toFixed(3)} m
        </span>
        <span>{`× ${part.qty}`}</span>
      </div>
    </div>
  );
}

function estimateProjectWidth(project) {
  // Sum of column widths (meters). Canonical Madera scene-unit = 1 m.
  return project.columns.reduce((sum, col) => sum + col.width, 0);
}

function estimateProjectHeight(project) {
  // Max column height (meters) + 2x panel thickness for top/bottom decks.
  const t = project.config.panelThickness;
  return project.columns.reduce(
    (max, col) => Math.max(max, col.modules.reduce((s, m) => s + m.height, 0) + 2 * t),
    0
  );
}

function ThreeCabinet({
  projects,
  activeId,
  renderMode,
  openTarget,
  exploded,
  split,
  cameraRef,
  controlsRef,
  snapRequestRef
}) {
  const containerRef = useRef(null);
  const groupRef = useRef(null);
  const sceneRef = useRef(null);
  const rendererRef = useRef(null);
  const frameRef = useRef(null);
  const openCurrentRef = useRef(0);
  const openTargetRef = useRef(0);
  const openTweenStartRef = useRef(0);
  const openTweenFromRef = useRef(0);
  // Exploded tween: mirrors open tween (700ms easeInOut). When `exploded` toggles,
  // applyExplodedOffset(group, explodedCurrent) runs each frame to translate carcass
  // panels along their natural axes (top/bottom decks vertically, back panel along Z,
  // side panels along X). Additive with applyOpenAmount — both apply simultaneously,
  // matching madera.app's exploded view (drawers slide AND panels separate).
  const explodedCurrentRef = useRef(0);
  const explodedTargetRef = useRef(0);
  const explodedTweenStartRef = useRef(0);
  const explodedTweenFromRef = useRef(0);
  const camTweenRef = useRef(null);
  // Scale-tween refs: when the rebuild useEffect detects the cabinet's
  // bounding-box height changed (e.g. new row added via top-drag), we set
  // group.scale.y to (oldH/newH) and tween it back to 1 over 700ms in sync
  // with the camera tween so the user sees the piece grow into place.
  const cabinetScaleCurrentRef = useRef(1);
  const cabinetScaleTargetRef = useRef(1);
  const cabinetScaleStartRef = useRef(0);
  const cabinetScaleFromRef = useRef(1);
  // Same idea on the X axis — fires when a left/right drag commits a col
  // change. The two tweens run independently (different from/to scalars) but
  // start at the same performance.now() so the camera + scale.y + scale.x
  // motions land in lockstep.
  const cabinetScaleXCurrentRef = useRef(1);
  const cabinetScaleXTargetRef = useRef(1);
  const cabinetScaleXStartRef = useRef(0);
  const cabinetScaleXFromRef = useRef(1);
  const prevCabinetHeightsRef = useRef(new Map()); // cabinetId -> last height
  const prevCabinetWidthsRef = useRef(new Map());  // cabinetId -> last width
  const projectsRef = useRef(projects);
  const renderModeRef = useRef(renderMode);
  const splitRef = useRef(split);
  // Refs to the two pre-built dot grids; the rebuild useEffect (different
  // closure scope) reads them to toggle .visible when renderMode flips.
  const groundSolidRef = useRef(null);
  const groundWireRef = useRef(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    const group = new THREE.Group();
    // Build BOTH dot grids at init; toggle .visible based on renderMode each
    // rebuild. Avoids per-mode geometry churn (no dispose/rebuild on flip).
    const groundSolid = createDotGrid(12, 0.32, "solid");
    const groundWire = createDotGrid(12, 0.32, "wire");
    groundSolidRef.current = groundSolid;
    groundWireRef.current = groundWire;
    const shadowPlane = createShadowPlane();

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // BasicMaterial is unlit — Hemisphere/Ambient lights are irrelevant.
    // Keep only the DirectionalLight for its shadow camera; the depth pass
    // that builds the shadow map is material-agnostic, so the unlit cabinets
    // still cast clean shadows onto the ShadowMaterial floor below.
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.0);
    keyLight.position.set(-4, 7, 5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -8;
    keyLight.shadow.camera.right = 8;
    keyLight.shadow.camera.top = 8;
    keyLight.shadow.camera.bottom = -8;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 25;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);
    scene.add(group);
    scene.add(shadowPlane);
    scene.add(groundSolid);
    scene.add(groundWire);
    // Initial visibility — wire grid hidden until renderMode flips. The
    // rebuild useEffect (where scene.background flips) toggles these.
    groundWire.visible = false;

    camera.position.set(4.8, 3.2, 5.2);
    camera.lookAt(0, 1.2, 0);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 1.15, 0);
    controls.minDistance = 2.7;
    controls.maxDistance = 10;
    controls.enablePan = false;

    cameraRef.current = camera;
    controlsRef.current = controls;

    const AXIS_DIRS = {
      "+x": new THREE.Vector3(1, 0, 0),
      "-x": new THREE.Vector3(-1, 0, 0),
      "+y": new THREE.Vector3(0, 1, 0),
      "-y": new THREE.Vector3(0, -1, 0),
      "+z": new THREE.Vector3(0, 0, 1),
      "-z": new THREE.Vector3(0, 0, -1)
    };
    const easeInOut = (x) =>
      x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;

    snapRequestRef.current = (key) => {
      if (key === "reset") {
        const pose = defaultPoseFor(projectsRef.current, renderModeRef.current, splitRef.current);
        camTweenRef.current = {
          fromPos: camera.position.clone(),
          toPos: pose.pos.clone(),
          fromTgt: controls.target.clone(),
          toTgt: pose.target.clone(),
          t0: performance.now(),
          dur: 700
        };
        return;
      }
      const dir = AXIS_DIRS[key];
      if (!dir) return;
      const dist = camera.position.distanceTo(controls.target);
      const eps = key === "+y" || key === "-y" ? 0.0001 : 0;
      const toPos = controls.target
        .clone()
        .add(
          new THREE.Vector3(dir.x, dir.y, dir.z + eps)
            .normalize()
            .multiplyScalar(dist)
        );
      camTweenRef.current = {
        fromPos: camera.position.clone(),
        toPos,
        fromTgt: controls.target.clone(),
        toTgt: controls.target.clone(),
        t0: performance.now(),
        dur: 500
      };
    };

    const resize = () => {
      const { clientWidth, clientHeight } = container;
      renderer.setSize(clientWidth, clientHeight, false);
      camera.aspect = Math.max(clientWidth, 1) / Math.max(clientHeight, 1);
      camera.updateProjectionMatrix();
    };

    const animate = () => {
      // Camera tween
      if (camTweenRef.current) {
        const tw = camTweenRef.current;
        const t = Math.min(1, (performance.now() - tw.t0) / tw.dur);
        const k = easeInOut(t);
        camera.position.lerpVectors(tw.fromPos, tw.toPos, k);
        controls.target.lerpVectors(tw.fromTgt, tw.toTgt, k);
        if (t >= 1) camTweenRef.current = null;
      }

      // Open tween (drawers/doors)
      if (openCurrentRef.current !== openTargetRef.current) {
        const elapsed = performance.now() - openTweenStartRef.current;
        const t = Math.min(1, elapsed / 600);
        const eased = 1 - Math.pow(1 - t, 3);
        openCurrentRef.current =
          openTweenFromRef.current +
          (openTargetRef.current - openTweenFromRef.current) * eased;
        if (t >= 1) openCurrentRef.current = openTargetRef.current;
        applyOpenAmount(groupRef.current, openCurrentRef.current);
      }

      // Exploded tween (carcass panels translated along their natural axes).
      // 700ms easeInOut to match the camera tween. Runs as a separate scene
      // traversal — applyExplodedOffset visits userData.role nodes (carcass
      // pieces) while applyOpenAmount visits userData.kind nodes (drawers/
      // doors). The two operate on disjoint sets, so they compose cleanly.
      if (explodedCurrentRef.current !== explodedTargetRef.current) {
        const t = Math.min(
          1,
          (performance.now() - explodedTweenStartRef.current) / 700
        );
        const k = easeInOut(t);
        explodedCurrentRef.current =
          explodedTweenFromRef.current +
          (explodedTargetRef.current - explodedTweenFromRef.current) * k;
        if (t >= 1) explodedCurrentRef.current = explodedTargetRef.current;
        applyExplodedOffset(groupRef.current, explodedCurrentRef.current);
      }

      // Cabinet scale tween (drives the "grow piece" motion on commit).
      // Runs in parallel with the 700ms camera tween so the piece appears
      // to grow into its new size as the camera glides — both motions feel
      // synchronized and intentional. Y-axis tween fires when row count
      // commits; X-axis tween fires when col count commits. Both run in
      // parallel and are seeded at the same performance.now().
      if (cabinetScaleCurrentRef.current !== cabinetScaleTargetRef.current) {
        const t = Math.min(
          1,
          (performance.now() - cabinetScaleStartRef.current) / 700
        );
        const k = easeInOut(t);
        cabinetScaleCurrentRef.current =
          cabinetScaleFromRef.current +
          (cabinetScaleTargetRef.current - cabinetScaleFromRef.current) * k;
        if (t >= 1) cabinetScaleCurrentRef.current = cabinetScaleTargetRef.current;
        const root = groupRef.current;
        if (root) {
          root.children.forEach((cabGroup) => {
            if (cabGroup?.userData?.kind === "cabinet") {
              cabGroup.scale.y = cabinetScaleCurrentRef.current;
            }
          });
        }
      }

      if (cabinetScaleXCurrentRef.current !== cabinetScaleXTargetRef.current) {
        const t = Math.min(
          1,
          (performance.now() - cabinetScaleXStartRef.current) / 700
        );
        const k = easeInOut(t);
        cabinetScaleXCurrentRef.current =
          cabinetScaleXFromRef.current +
          (cabinetScaleXTargetRef.current - cabinetScaleXFromRef.current) * k;
        if (t >= 1) cabinetScaleXCurrentRef.current = cabinetScaleXTargetRef.current;
        const root = groupRef.current;
        if (root) {
          root.children.forEach((cabGroup) => {
            if (cabGroup?.userData?.kind === "cabinet") {
              cabGroup.scale.x = cabinetScaleXCurrentRef.current;
            }
          });
        }
      }

      controls.update();
      renderer.render(scene, camera);
      frameRef.current = requestAnimationFrame(animate);
    };

    resize();
    animate();
    window.addEventListener("resize", resize);
    const resizeObserver = new ResizeObserver(() => resize());
    resizeObserver.observe(container);

    groupRef.current = group;
    sceneRef.current = scene;
    rendererRef.current = renderer;

    return () => {
      window.removeEventListener("resize", resize);
      resizeObserver.disconnect();
      cancelAnimationFrame(frameRef.current);
      controls.dispose();
      disposeObject(group);
      disposeObject(groundSolid);
      disposeObject(groundWire);
      renderer.dispose();
      renderer.domElement.remove();
      cameraRef.current = null;
      controlsRef.current = null;
      if (snapRequestRef) snapRequestRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Track latest props for the snap('reset') closure.
  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);
  useEffect(() => {
    renderModeRef.current = renderMode;
  }, [renderMode]);
  useEffect(() => {
    splitRef.current = split;
  }, [split]);

  // Trigger open tween when target changes.
  useEffect(() => {
    if (openCurrentRef.current === openTarget) return;
    openTweenFromRef.current = openCurrentRef.current;
    openTargetRef.current = openTarget;
    openTweenStartRef.current = performance.now();
  }, [openTarget]);

  // Trigger exploded tween when `exploded` toggles. Mirrors openTarget effect:
  // seeds from current value so a mid-tween toggle reverses smoothly rather
  // than jumping. Target is 1 when exploded, 0 when collapsed.
  useEffect(() => {
    const target = exploded ? 1 : 0;
    if (explodedCurrentRef.current === target) return;
    explodedTweenFromRef.current = explodedCurrentRef.current;
    explodedTargetRef.current = target;
    explodedTweenStartRef.current = performance.now();
  }, [exploded]);

  // Rebuild scene whenever the cabinet composition or render mode/split changes.
  useEffect(() => {
    const group = groupRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    const renderer = rendererRef.current;
    if (!group || !scene || !camera || !controls || !renderer) return;

    // PRE-REBUILD: capture each cabinet's current bounding-box height AND
    // width keyed by cabinetId so we can compare to post-rebuild dimensions
    // and animate the "piece growing" from old size to new size on commit.
    // Reset scale to 1 first so the measurement reflects un-tweened geometry.
    const heightBefore = new Map();
    const widthBefore = new Map();
    group.children.forEach((cabGroup) => {
      if (cabGroup?.userData?.kind !== "cabinet") return;
      const id = cabGroup.userData.cabinetId;
      const prevScaleY = cabGroup.scale.y;
      const prevScaleX = cabGroup.scale.x;
      cabGroup.scale.y = 1;
      cabGroup.scale.x = 1;
      const bbox = new THREE.Box3().setFromObject(cabGroup);
      cabGroup.scale.y = prevScaleY;
      cabGroup.scale.x = prevScaleX;
      const h = bbox.max.y - bbox.min.y;
      const w = bbox.max.x - bbox.min.x;
      if (Number.isFinite(h) && h > 0) heightBefore.set(id, h);
      if (Number.isFinite(w) && w > 0) widthBefore.set(id, w);
    });

    clearGroup(group);

    // Lay projects out left-to-right, centered on origin, with a small gap.
    // Each project is one Madera-schema cabinet (columns[]+config). The universal
    // renderer (buildColumns) walks columns and per-module dispatches to the
    // 5 module-type renderers (drawer, doors, left-door, right-door, shelf).
    const widths = projects.map(estimateProjectWidth);
    const gap = 0.1;
    const totalW = widths.reduce((a, b) => a + b, 0) + Math.max(0, widths.length - 1) * gap;
    let cursor = -totalW / 2;
    projects.forEach((project, i) => {
      const w = widths[i];
      const sub = new THREE.Group();
      sub.position.x = cursor + w / 2;
      sub.userData = { kind: "cabinet", cabinetId: project.id };
      group.add(sub);
      buildColumns(sub, project, renderMode, 1);
      cursor += w + gap;
    });

    // Apply current open state to position drawers/doors visibly.
    applyOpenAmount(group, openCurrentRef.current);
    // Apply current exploded state so newly-built carcass panels sit at their
    // exploded offsets immediately (avoids a one-frame snap to zero before the
    // animate loop catches up after a rebuild).
    applyExplodedOffset(group, explodedCurrentRef.current);

    // POST-REBUILD: measure new heights AND widths, find the first cabinet
    // whose dimensions changed, and seed scale tweens. Geometry is built
    // bottom-anchored at y=0 (scale.y grows upward from floor) and centered
    // at x=0 (scale.x grows symmetrically left+right around center).
    const now = performance.now();
    let scaleYFrom = 1;
    let scaleXFrom = 1;
    let didChangeY = false;
    let didChangeX = false;
    group.children.forEach((cabGroup) => {
      if (cabGroup?.userData?.kind !== "cabinet") return;
      const id = cabGroup.userData.cabinetId;
      const prevH = heightBefore.get(id);
      const prevW = widthBefore.get(id);
      const bbox = new THREE.Box3().setFromObject(cabGroup);
      const newH = bbox.max.y - bbox.min.y;
      const newW = bbox.max.x - bbox.min.x;
      if (
        prevH !== undefined &&
        Number.isFinite(newH) &&
        newH > 0 &&
        Math.abs(prevH - newH) > 0.01 &&
        !didChangeY
      ) {
        scaleYFrom = prevH / newH;
        didChangeY = true;
      }
      if (
        prevW !== undefined &&
        Number.isFinite(newW) &&
        newW > 0 &&
        Math.abs(prevW - newW) > 0.01 &&
        !didChangeX
      ) {
        scaleXFrom = prevW / newW;
        didChangeX = true;
      }
      prevCabinetHeightsRef.current.set(id, newH);
      prevCabinetWidthsRef.current.set(id, newW);
    });

    if (didChangeY) {
      cabinetScaleFromRef.current = scaleYFrom;
      cabinetScaleCurrentRef.current = scaleYFrom;
      cabinetScaleTargetRef.current = 1;
      cabinetScaleStartRef.current = now;
      group.children.forEach((cabGroup) => {
        if (cabGroup?.userData?.kind === "cabinet") cabGroup.scale.y = scaleYFrom;
      });
    } else {
      cabinetScaleCurrentRef.current = 1;
      cabinetScaleTargetRef.current = 1;
      group.children.forEach((cabGroup) => {
        if (cabGroup?.userData?.kind === "cabinet") cabGroup.scale.y = 1;
      });
    }

    if (didChangeX) {
      cabinetScaleXFromRef.current = scaleXFrom;
      cabinetScaleXCurrentRef.current = scaleXFrom;
      cabinetScaleXTargetRef.current = 1;
      cabinetScaleXStartRef.current = now;
      group.children.forEach((cabGroup) => {
        if (cabGroup?.userData?.kind === "cabinet") cabGroup.scale.x = scaleXFrom;
      });
    } else {
      cabinetScaleXCurrentRef.current = 1;
      cabinetScaleXTargetRef.current = 1;
      group.children.forEach((cabGroup) => {
        if (cabGroup?.userData?.kind === "cabinet") cabGroup.scale.x = 1;
      });
    }

    const isWire = renderMode === "wire";
    scene.background = new THREE.Color(isWire ? palette.black : palette.bg);
    renderer.setClearColor(isWire ? palette.black : palette.bg, 1);
    // Toggle dot-grid visibility (no dispose/rebuild — both were built at init).
    if (groundSolidRef.current) groundSolidRef.current.visible = !isWire;
    if (groundWireRef.current) groundWireRef.current.visible = isWire;

    // Tween camera to a pose that fits the whole composition.
    // Synchronize: camera + scale.x + scale.y all start at the same `now`
    // so the three motions resolve in lockstep.
    const pose = defaultPoseFor(projects, renderMode, split);
    camTweenRef.current = {
      fromPos: camera.position.clone(),
      toPos: pose.pos.clone(),
      fromTgt: controls.target.clone(),
      toTgt: pose.target.clone(),
      t0: now,
      dur: 700
    };
  }, [projects, renderMode, split]);

  return <div className="three-stage" ref={containerRef} />;
}

function applyOpenAmount(group, amount) {
  if (!group) return;
  group.traverse((node) => {
    const u = node.userData;
    if (!u || !u.kind) return;
    if (u.kind === "door") {
      node.rotation.y = u.maxAngle * amount;
    } else if (u.kind === "drawer") {
      node.position.z = u.maxOffset * amount;
    }
  });
}

// Per-role displacement (meters) applied at full exploded amount (1.0).
// Mirrors the offsets visible in continuum/madera-fidelity/captured-2026-04-30/
// 06-closet-remix-design-exploded.png — top deck up, bottom deck down,
// back panel pushed back along -Z, side panels pushed apart along X.
// Tuned to match live madera.app exploded offsets (see
// .claude/cache/exploded-offsets.md for the inspection-derived constants).
const EXPLODED_OFFSETS = {
  "top-deck":            { x: 0, y:  0.11, z: 0 },
  "bottom-deck":         { x: 0, y: -0.11, z: 0 },
  "back-panel":          { x: 0, y: 0, z: -0.1625 },
  "vertical-side-left":  { x: -0.16, y: 0, z: 0 },
  "vertical-side-right": { x:  0.16, y: 0, z: 0 }
};

function applyExplodedOffset(group, amount) {
  // Walks the scene and translates every carcass panel mesh by its per-role
  // offset scaled by `amount` (0..1). Each mesh stores its as-built local
  // position in userData.basePos so we set position = basePos + offset*amount
  // every frame — idempotent and drift-free across repeated invocations.
  if (!group) return;
  group.traverse((node) => {
    const u = node.userData;
    if (!u || !u.role || !u.basePos) return;
    const key = u.side ? u.role + "-" + u.side : u.role;
    const off = EXPLODED_OFFSETS[key];
    if (!off) return;
    node.position.set(
      u.basePos[0] + off.x * amount,
      u.basePos[1] + off.y * amount,
      u.basePos[2] + off.z * amount
    );
  });
}

function defaultPoseFor(projects, renderMode, split) {
  // Compose a camera distance that comfortably frames the whole multi-project scene.
  // All units are real meters (Madera canonical). Camera distance scales with the
  // total composition extent (sum of column widths + per-project gap), and the
  // lookAt target sits at half the tallest project height.
  const projectGap = 0.1;
  const widths = projects.map(estimateProjectWidth);
  const heights = projects.map(estimateProjectHeight);
  const totalW = widths.reduce((a, b) => a + b, 0) + Math.max(0, widths.length - 1) * projectGap;
  const tallest = heights.length > 0 ? Math.max(...heights) : 1;
  // Distance: enough to fit the wider of (width, 2x height). Scene units = meters,
  // typical cabinet width 0.5–2 m, height 0.7–2.4 m, so camera sits ~3–6 m back.
  const span = Math.max(totalW, tallest * 1.6);
  const distance = Math.max(2.6, span * 1.4 + 1.6);
  const pos = new THREE.Vector3(distance * 0.55, tallest * 0.85 + 0.6, distance * 0.65);
  const target = new THREE.Vector3(0, tallest * 0.5, 0);
  if (renderMode === "wire") pos.multiplyScalar(split ? 1.14 : 1);
  return { pos, target };
}

// === M2 universal renderer (Madera schema) =============================
// Walks `project.columns[]` left-to-right (already positioned by the caller's
// `cursor`), then each column's `modules[]` bottom-to-top. Per module type,
// dispatches to a small renderer that produces the geometry. All bodies that
// animate (drawers, doors) get userData.kind + userData.maxAngle/maxOffset
// so applyOpenAmount(group, openAmount) keeps working unchanged.
//
// Units: REAL METERS. Madera canonical scene-unit = 1 m. This differs from the
// pre-M2 builders, which used scaled-up display units (~2.4×). The camera
// distance in defaultPoseFor adapts to the smaller bbox.

function buildColumns(group, project, mode, openAmount) {
  const cfg = project.config;
  const totalWidth = project.columns.reduce((s, c) => s + c.width, 0);
  let cursorX = -totalWidth / 2;

  for (const column of project.columns) {
    const colGroup = new THREE.Group();
    colGroup.position.x = cursorX + column.width / 2;
    colGroup.userData = { kind: "column", id: column.id };
    group.add(colGroup);

    renderColumnCarcass(colGroup, column, cfg, mode);
    renderColumnModules(colGroup, column, cfg, mode, openAmount);

    cursorX += column.width;
  }
}

function columnInteriorHeight(column) {
  // Sum of module heights (interior cavity height between bottom and top decks).
  return column.modules.reduce((sum, m) => sum + m.height, 0);
}

function renderColumnCarcass(colGroup, column, cfg, mode) {
  // Outer carcass for one column:
  //   - Left + right vertical sides (full outer height, including top/bottom decks)
  //   - Bottom deck + top deck (between sides)
  //   - Back panel (thin, inset)
  // Each panel mesh is tagged with userData.role (and .side for verticals) so
  // applyExplodedOffset can translate them per-role when exploded mode is on.
  // userData.basePos captures the as-built local position so each frame can
  // compute basePos + roleOffset(amount) without drift across re-applications.
  const W = column.width;
  const interior = columnInteriorHeight(column);
  const t = cfg.panelThickness;
  const tb = cfg.backPanelThickness;
  const D = cfg.depth;
  const H = interior + 2 * t; // total outer height
  // Side panels overhang forward of the carcass front face by `sidePanelOverhang`.
  // They translate +Z by half the overhang and grow length (Z-axis) by the full overhang.
  const sideOver = cfg.sidePanelOverhang || 0;
  const sideD = D + sideOver;
  const sideZ = sideOver / 2;

  // Left side (vertical-yz plane), full outer height.
  const leftSide = addBox(colGroup, {
    position: [-W / 2 + t / 2, H / 2, sideZ],
    size: [t, H, sideD],
    material: "blue"
  }, mode);
  tagCarcassPart(leftSide, "vertical-side", "left");
  // Right side.
  const rightSide = addBox(colGroup, {
    position: [W / 2 - t / 2, H / 2, sideZ],
    size: [t, H, sideD],
    material: "blue"
  }, mode);
  tagCarcassPart(rightSide, "vertical-side", "right");
  // Bottom deck (horizontal-xz), inset between sides.
  const bottomDeck = addBox(colGroup, {
    position: [0, t / 2, 0],
    size: [W - 2 * t, t, D],
    material: "green"
  }, mode);
  tagCarcassPart(bottomDeck, "bottom-deck");
  // Top deck.
  const topDeck = addBox(colGroup, {
    position: [0, H - t / 2, 0],
    size: [W - 2 * t, t, D],
    material: "green"
  }, mode);
  tagCarcassPart(topDeck, "top-deck");
  // Back panel — thin, inset from the back face by cfg.backPanelInset.
  const backPanel = addBox(colGroup, {
    position: [0, H / 2, -D / 2 + tb / 2 + cfg.backPanelInset],
    size: [W - 2 * t, H - 2 * t, tb],
    material: "gray"
  }, mode);
  tagCarcassPart(backPanel, "back-panel");
}

function tagCarcassPart(mesh, role, side) {
  // Attach role + side + a copy of the as-built local position. The animate
  // loop reads basePos and applies role-specific offsets each frame so the
  // panel can return cleanly to its origin when amount=0 (no accumulated drift).
  mesh.userData = {
    ...(mesh.userData || {}),
    role,
    side,
    basePos: [mesh.position.x, mesh.position.y, mesh.position.z]
  };
}

function renderColumnModules(colGroup, column, cfg, mode, openAmount) {
  // Modules stack bottom-to-top inside the carcass cavity. Carcass already
  // provides the bottom + top decks; modules occupy the space between them.
  const t = cfg.panelThickness;
  let y = t; // top surface of bottom deck = bottom of first module cavity
  column.modules.forEach((m, slotIndex) => {
    const ctx = { module: m, column, cfg, y, slotIndex, mode, openAmount };
    switch (m.type) {
      case "drawer":     renderDrawer(colGroup, ctx); break;
      case "doors":      renderDoors(colGroup, ctx); break;
      case "left-door":  renderSingleDoor(colGroup, ctx, "left"); break;
      case "right-door": renderSingleDoor(colGroup, ctx, "right"); break;
      case "shelf":      renderShelf(colGroup, ctx); break;
      default:
        if (typeof console !== "undefined") console.warn("[buildColumns] unknown module type:", m.type);
        break;
    }
    y += m.height;
  });
}

function renderDrawer(colGroup, ctx) {
  // Drawer module: when drawerCount > 1, subdivide the module's allocated
  // Y range into N stacked drawer sub-units (bottom-to-top), each with its
  // own animated drawerGroup, amber face, tan body, and pair of pull bores.
  // 2D and 3D must agree: the closet starter has columns with drawerCount=2
  // — both views must show 2 stacked drawer faces.
  const { module: m, column, cfg, y, mode, openAmount } = ctx;
  const W = column.width;
  const t = cfg.panelThickness;
  const D = cfg.depth;
  const reveal = cfg.frontReveal;

  const drawerCount = Math.max(1, Math.floor(m.drawerCount || 1));
  const subHeight = m.height / drawerCount;
  // Drawer max travel = depth - drawerDepthInset on each end (back gap + front gap).
  const maxOffset = Math.max(0.05, D - 2 * cfg.drawerDepthInset);
  const frontW = W - 2 * reveal - 2 * t; // inside the column sides
  const frontT = t; // panel thickness
  const faceZ = D / 2 - frontT / 2 - cfg.frontClearance;

  for (let i = 0; i < drawerCount; i++) {
    const subY = y + i * subHeight; // bottom of this sub-drawer's Y range
    const frontH = subHeight - 2 * reveal;
    const faceCenterY = subY + subHeight / 2;

    // Each sub-drawer wraps in its own group so applyOpenAmount animates
    // them independently (and uniformly — they share maxOffset).
    const drawerGroup = new THREE.Group();
    drawerGroup.position.set(0, 0, maxOffset * openAmount);
    drawerGroup.userData = { kind: "drawer", maxOffset };
    colGroup.add(drawerGroup);

    // Drawer face (amber).
    addBox(drawerGroup, {
      position: [0, faceCenterY, faceZ],
      size: [frontW, Math.max(frontH, 0.02), frontT],
      material: "yellow"
    }, mode);

    // Drawer body — tan interior box, recessed inside the carcass when closed.
    const bodyW = frontW - 2 * cfg.drawerInnerInset;
    const bodyH = frontH - cfg.drawerBottomInset - cfg.drawerSlidesReserve;
    const bodyD = D - cfg.drawerDepthInset - frontT - cfg.frontClearance;
    const bodyCenterY = faceCenterY - cfg.drawerSlidesReserve / 2;
    const bodyCenterZ = faceZ - frontT / 2 - bodyD / 2 - 0.001;
    addBox(drawerGroup, {
      position: [0, bodyCenterY, bodyCenterZ],
      size: [Math.max(bodyW, 0.05), Math.max(bodyH, 0.04), Math.max(bodyD, 0.05)],
      material: mode === "wire" ? "wirePanel" : "tan"
    }, mode);

    // 2 pull bores on the drawer face, paired horizontally near the top edge.
    const boreY = faceCenterY + frontH / 2 - cfg.pullHoleEdgeInset;
    const boreZ = faceZ + frontT / 2 + 0.001;
    const halfPair = cfg.pullHolePairGap / 2;
    addSmallBore(drawerGroup, -halfPair, boreY, boreZ, mode);
    addSmallBore(drawerGroup,  halfPair, boreY, boreZ, mode);
  }
}

function renderDoors(colGroup, ctx) {
  // Pair of swing doors hinged at the outer edges. Each door swings outward:
  // left door rotates negative Y, right door rotates positive Y.
  // The openAngle is set on each door's Group; applyOpenAmount overwrites
  // rotation.y per frame from userData.maxAngle.
  const { module: m, column, cfg, y, mode, openAmount } = ctx;
  const W = column.width;
  const t = cfg.panelThickness;
  const D = cfg.depth;
  const reveal = cfg.frontReveal;
  const gap = reveal; // small center gap between doors

  // Each panel covers half the inside width minus reveal/2 for the center gap.
  const panelW = (W - 2 * t - 2 * reveal - gap) / 2;
  const panelH = m.height - 2 * reveal;
  const panelT = t;
  const yMid = y + m.height / 2;
  // Z of the front face of the doors, slightly outside the carcass.
  const frontZ = D / 2 + cfg.frontClearance;

  // Build left door (hinged at left side of column interior).
  const leftHingeX = -W / 2 + t;
  buildDoorPanel(colGroup, {
    hingeX: leftHingeX,
    side: "left",
    panelW,
    panelH,
    panelT,
    yMid,
    frontZ,
    cfg,
    mode,
    openAmount
  });
  // Right door (hinged at right side of column interior).
  const rightHingeX = W / 2 - t;
  buildDoorPanel(colGroup, {
    hingeX: rightHingeX,
    side: "right",
    panelW,
    panelH,
    panelT,
    yMid,
    frontZ,
    cfg,
    mode,
    openAmount
  });
}

function renderSingleDoor(colGroup, ctx, side) {
  // One full-width door, hinged on the named side.
  const { module: m, column, cfg, y, mode, openAmount } = ctx;
  const W = column.width;
  const t = cfg.panelThickness;
  const D = cfg.depth;
  const reveal = cfg.frontReveal;

  const panelW = W - 2 * t - 2 * reveal;
  const panelH = m.height - 2 * reveal;
  const panelT = t;
  const yMid = y + m.height / 2;
  const frontZ = D / 2 + cfg.frontClearance;
  const hingeX = side === "left" ? -W / 2 + t : W / 2 - t;
  buildDoorPanel(colGroup, {
    hingeX,
    side,
    panelW,
    panelH,
    panelT,
    yMid,
    frontZ,
    cfg,
    mode,
    openAmount
  });
}

function buildDoorPanel(colGroup, opts) {
  // Internal helper: creates one door Group hinged at hingeX, swinging by
  // ±90° on open. The door panel sits at localX = +/- panelW/2 so the hinge
  // is at the panel edge. userData.kind = "door" + maxAngle drives the tween.
  const {
    hingeX, side, panelW, panelH, panelT, yMid, frontZ, cfg, mode, openAmount
  } = opts;
  const sideSign = side === "left" ? -1 : 1;
  const maxAngle = sideSign * (Math.PI * 0.48); // ~86° swing
  const doorGroup = new THREE.Group();
  doorGroup.position.set(hingeX, yMid, frontZ - panelT / 2);
  doorGroup.rotation.y = maxAngle * openAmount;
  doorGroup.userData = { kind: "door", maxAngle };
  colGroup.add(doorGroup);

  // Place the panel so its hinge edge aligns with the group's origin.
  const localX = side === "left" ? panelW / 2 : -panelW / 2;
  // Single pull bore near the inner (free) edge of the door, mid-height.
  // Hole position is in PANEL-LOCAL coords (panel center = origin), so it's
  // ±(panelW/2 - inset) regardless of which side the panel sits at.
  const inset = cfg.pullHoleEdgeInset;
  const holePanelX = side === "left" ? (panelW / 2 - inset) : -(panelW / 2 - inset);
  const doorHoleR = 0.012;
  addPanelWithHoles(doorGroup, {
    position: [localX, 0, 0],
    size: [Math.max(panelW, 0.02), panelH, panelT],
    material: "yellow"
  }, [{ x: holePanelX, y: 0, radius: doorHoleR }], mode);
}

function renderShelf(colGroup, ctx) {
  // Open compartment — no front face. The carcass already provides side
  // panels + top/bottom decks; this just emits an internal divider deck at
  // the TOP of the module cavity (so adjacent modules are separated).
  // Skip if this shelf is the topmost module (carcass top deck already sits
  // there) — detected by ctx.y + module.height being effectively the inside top.
  const { module: m, column, cfg, y, mode } = ctx;
  const W = column.width;
  const t = cfg.panelThickness;
  const D = cfg.depth;
  const interior = columnInteriorHeight(column);
  const isTopmost = (y + m.height + 0.0001) >= interior;
  if (isTopmost) return; // carcass top deck handles this case
  // Internal shelf board at the top of this module's cavity.
  const deckY = y + m.height;
  addBox(colGroup, {
    position: [0, deckY - t / 2, cfg.backPanelInset / 2],
    size: [W - 2 * t, t, D - cfg.backPanelInset],
    material: "green"
  }, mode);
}

function addPanelWithHoles(parent, spec, holes, mode) {
  // Like addBox but produces an ExtrudeGeometry with circular through-holes
  // punched in the front face. Holes are real geometry — the side-wall
  // material wraps the hole interior so you see the drilled cylinder, and
  // light passes through to whatever is behind. Use this for door fronts and
  // drawer fronts that have pull bores.
  const [w, h, t] = spec.size;
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, -h / 2);
  shape.lineTo(w / 2, -h / 2);
  shape.lineTo(w / 2, h / 2);
  shape.lineTo(-w / 2, h / 2);
  shape.lineTo(-w / 2, -h / 2);

  for (const hole of holes) {
    const path = new THREE.Path();
    path.absarc(hole.x, hole.y, hole.radius, 0, Math.PI * 2, true);
    shape.holes.push(path);
  }

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: t,
    bevelEnabled: false,
    curveSegments: 24
  });
  // ExtrudeGeometry extrudes from z=0 to z=t; recenter so the panel straddles
  // the requested position[2] just like BoxGeometry does.
  geometry.translate(0, 0, -t / 2);

  let materials;
  if (mode === "wire") {
    materials = new THREE.MeshBasicMaterial({
      color: spec.material === "wirePanel" ? "#241a12" : "#171111",
      transparent: true,
      opacity: spec.material === "wirePanel" ? 0.12 : 0.035,
      depthWrite: false
    });
  } else {
    // ExtrudeGeometry exposes 2 material groups: 0 = front+back cap faces,
    // 1 = side walls (including the inside walls of every hole). Pin lit
    // amber to the cap and a darker shadow tone to the walls so holes read
    // as dark drilled cylinders.
    const { lit, shadow } = getFaceMaterials(spec.material);
    materials = [lit, shadow];
  }

  const mesh = new THREE.Mesh(geometry, materials);
  mesh.position.set(spec.position[0], spec.position[1], spec.position[2]);
  mesh.castShadow = mode === "solid";
  parent.add(mesh);

  if (mode === "wire") {
    const edgeGeometry = new THREE.EdgesGeometry(geometry, 1);
    const edgeMaterial = new THREE.LineBasicMaterial({
      color: palette.amber,
      transparent: true,
      opacity: 0.94
    });
    const edges = new THREE.LineSegments(edgeGeometry, edgeMaterial);
    mesh.add(edges);
  }

  return mesh;
}

function addBox(parent, spec, mode) {
  const geometry = new THREE.BoxGeometry(spec.size[0], spec.size[1], spec.size[2]);

  let materials;
  if (mode === "wire") {
    materials = new THREE.MeshBasicMaterial({
      color: spec.material === "wirePanel" ? "#241a12" : "#171111",
      transparent: true,
      opacity: spec.material === "wirePanel" ? 0.12 : 0.035,
      depthWrite: false
    });
  } else {
    // Per-face NPR shading. Light pinned to upper-left-front (illustration
    // style — does NOT follow camera), so right/bottom/back faces stay SHADOW
    // regardless of viewing angle, and left/top/front faces stay LIT.
    // BoxGeometry face order: [+X right, -X left, +Y top, -Y bottom, +Z front, -Z back]
    const { lit, shadow } = getFaceMaterials(spec.material);
    materials = [shadow, lit, lit, shadow, lit, shadow];
  }

  const mesh = new THREE.Mesh(geometry, materials);
  mesh.position.set(spec.position[0], spec.position[1], spec.position[2]);
  // Cast shadows even with MeshBasicMaterial — shadow casting uses the depth
  // pass, which doesn't read the visible material's lighting model.
  mesh.castShadow = mode === "solid";
  parent.add(mesh);

  if (mode === "wire") {
    const edgeGeometry = new THREE.EdgesGeometry(geometry, 1);
    const edgeMaterial = new THREE.LineBasicMaterial({
      color: palette.amber,
      transparent: true,
      opacity: 0.94
    });
    const edges = new THREE.LineSegments(edgeGeometry, edgeMaterial);
    mesh.add(edges);
  }

  return mesh;
}

function addDrawer(parent, x, y, frontZ, width, height, depth, mode, openOffset) {
  // Wrap the whole drawer (face + body + bores) in a group so applyOpenAmount can
  // translate it in z. The group's z is set to maxOffset at build (since we always
  // build at openAmount=1 in ThreeCabinet); applyOpenAmount then scales to current.
  const drawerGroup = new THREE.Group();
  drawerGroup.position.set(0, 0, openOffset);
  drawerGroup.userData = { kind: "drawer", maxOffset: openOffset };
  parent.add(drawerGroup);

  // Drawer face with through-drilled pull holes. Holes are passed in
  // panel-local coordinates (panel center = origin in mesh frame).
  const drawerHoleR = 0.012;
  addPanelWithHoles(
    drawerGroup,
    {
      position: [x, y, frontZ + 0.04],
      size: [width, height, 0.08],
      material: "yellow"
    },
    [
      { x: -width * 0.09, y: height * 0.12, radius: drawerHoleR },
      { x:  width * 0.09, y: height * 0.12, radius: drawerHoleR }
    ],
    mode
  );
  // Drawer body — recessed deeply enough that it's hidden inside the cabinet
  // when closed. Light-tan wood tone (matches the video's drawer interiors).
  addBox(
    drawerGroup,
    {
      position: [x, y - 0.02, frontZ - depth * 0.30],
      size: [width - 0.16, height - 0.1, depth * 0.40],
      material: mode === "wire" ? "wirePanel" : "tan"
    },
    mode
  );
}

function addDoorPair(parent, centerX, y, frontZ, width, height, mode, openAmount) {
  const gap = 0.025;
  const half = width / 2 - gap;
  addDoor(parent, centerX - width / 4, y, frontZ, half, height, "left", mode, openAmount);
  addDoor(parent, centerX + width / 4, y, frontZ, half, height, "right", mode, openAmount);
}

function addDoor(parent, centerX, y, frontZ, width, height, side, mode, openAmount) {
  const hingeX = side === "left" ? centerX - width / 2 : centerX + width / 2;
  const doorGroup = new THREE.Group();
  doorGroup.position.set(hingeX, y, frontZ + 0.045);
  const sideSign = side === "left" ? -1 : 1;
  const maxAngle = sideSign * openAmount * Math.PI * 0.48;
  doorGroup.rotation.y = maxAngle;
  doorGroup.userData = { kind: "door", maxAngle };
  parent.add(doorGroup);

  const localX = side === "left" ? width / 2 : -width / 2;
  addBox(
    doorGroup,
    {
      position: [localX, 0, 0],
      size: [width, height, 0.07],
      material: "yellow"
    },
    mode
  );
  addSmallBore(doorGroup, localX + (side === "left" ? width * 0.32 : -width * 0.32), 0.18, 0.055, mode);
}

function addSmallBore(parent, x, y, z, mode) {
  // Pull hole = two concentric flat disks rendered just in front of the face
  // surface. Outer disk is dark amber-edged; inner disk is near-black to
  // simulate a drilled bore. The caller passes `z` already positioned to be
  // slightly in front of the face front (e.g. faceFront + 0.001 m), so we
  // just nudge the inner disk an extra 0.0005 m forward to win depth-test
  // and visibly nest inside the outer disk.
  const outerR = 0.020;
  const innerR = 0.009;
  const ringGeom = new THREE.CircleGeometry(outerR, 28);
  const ringMat = new THREE.MeshBasicMaterial({
    color: mode === "wire" ? palette.amberSoft : "#1a1208"
  });
  const ring = new THREE.Mesh(ringGeom, ringMat);
  ring.position.set(x, y, z);
  parent.add(ring);

  const innerGeom = new THREE.CircleGeometry(innerR, 22);
  const innerMat = new THREE.MeshBasicMaterial({
    color: mode === "wire" ? "#241a12" : "#070504"
  });
  const inner = new THREE.Mesh(innerGeom, innerMat);
  inner.position.set(x, y, z + 0.0005);
  parent.add(inner);
}

function makeMaterial(key, mode) {
  if (mode === "wire") {
    return new THREE.MeshBasicMaterial({
      color: key === "wirePanel" ? "#241a12" : "#171111",
      transparent: true,
      opacity: key === "wirePanel" ? 0.12 : 0.035,
      depthWrite: false
    });
  }

  const colors = {
    blue: palette.blue,
    green: palette.green,
    yellow: palette.yellow,
    gray: palette.gray,
    wirePanel: "#201815"
  };

  // True NPR: array of six MeshBasicMaterial, one per BoxGeometry face group.
  // Each material's color is pre-multiplied by FACE_SHADE so lit faces (top +
  // front) keep FULL saturation while side/back/bottom darken progressively.
  // No N·L, no ambient — BasicMaterial is unlit. That's why the colors pop.
  const base = new THREE.Color(colors[key] || colors.gray);
  return FACE_SHADE.map(
    (factor) =>
      new THREE.MeshBasicMaterial({
        color: base.clone().multiplyScalar(factor)
      })
  );
}

function edgeFor(material) {
  const colors = {
    blue: "#096a84",
    green: "#0e8549",
    yellow: "#241b08",
    gray: "#4d4a47",
    wirePanel: palette.amber
  };
  return colors[material] || "#222";
}

function createDotGrid(size, step, mode = "solid") {
  const positions = [];
  const colors = [];
  // In solid mode, dots fade from a warm tan toward the medium-gray bg.
  // In wire mode, dots fade from a faint amber tint toward palette.black so
  // the floor reads as deep matte black with a subtle warm center glow.
  const isWire = mode === "wire";
  const bg = new THREE.Color(isWire ? palette.black : palette.bg);
  const dot = new THREE.Color(isWire ? "#3a2a16" : "#cdc8c2");
  const radius = size * 0.5;
  // Smooth radial fade: 1 at origin → 0 beyond `radius`. Lerps the dot color
  // toward the background color so dots near the edge dissolve into the floor.
  for (let x = -size / 2; x <= size / 2; x += step) {
    for (let z = -size / 2; z <= size / 2; z += step) {
      const dist = Math.sqrt(x * x + z * z);
      if (dist > radius) continue;
      const t = 1 - dist / radius;
      const fade = t * t; // ease-in falloff
      const c = bg.clone().lerp(dot, fade);
      positions.push(x, -0.035, z);
      colors.push(c.r, c.g, c.b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const material = new THREE.PointsMaterial({
    size: 0.025,
    vertexColors: true,
    transparent: true,
    opacity: 0.92
  });
  return new THREE.Points(geometry, material);
}

function createShadowPlane() {
  // Larger plane so multi-cabinet compositions don't have visible shadow edges.
  const geometry = new THREE.PlaneGeometry(40, 40);
  const material = new THREE.ShadowMaterial({
    color: "#000000",
    opacity: 0.42,
    transparent: true
  });
  const plane = new THREE.Mesh(geometry, material);
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = -0.045;
  plane.receiveShadow = true;
  return plane;
}

function clearGroup(group) {
  while (group.children.length > 0) {
    const child = group.children.pop();
    disposeObject(child);
  }
}

function disposeObject(object) {
  object.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (Array.isArray(child.material)) {
        child.material.forEach((material) => material.dispose());
      } else {
        child.material.dispose();
      }
    }
  });
}

function getElevationBlocks(templateId, layout, previewRows, previewCols) {
  const colsBase = layout?.cols ?? 1;
  const rowsBase = layout?.rows ?? 1;
  // `previewRows` and `previewCols` may be fractional during a live drag
  // (e.g. 1.42 rows or 3.6 cols). Builders treat them as floating-point
  // counts and scale the outline geometry continuously, while integer-derived
  // elements (drawer count, divider count) keep the committed values so we
  // don't rebuild structure mid-drag.
  const rows = typeof previewRows === "number" ? previewRows : rowsBase;
  const cols = typeof previewCols === "number" ? previewCols : colsBase;
  if (templateId === "drawers") {
    const total = Math.max(2, cols);
    const colsCommitted = Math.max(2, colsBase);
    const sideBays = colsCommitted >= 4 ? 2 : 0;
    const innerStartX = 8;
    const innerEndX = 92;
    const bayPx = (innerEndX - innerStartX) / total;
    // Outline grows upward as rows fractionally increases past the default.
    // At defaultRows the outline matches the legacy {y:17, h:64} so drawers
    // pinned to its bottom (y=52..74) keep their original positions.
    const defaultRows = DEFAULT_LAYOUTS.drawers?.rows ?? 1;
    const extra = Math.max(0, rows - defaultRows);
    const baseTop = 17;
    const baseH = 64;
    const voidUnit = 12;
    const outlineY = Math.max(2, baseTop - extra * voidUnit);
    const outlineH = Math.min(94, baseH + extra * voidUnit);
    const innerBottom = outlineY + outlineH; // keep drawers anchored to bottom
    const blocks = [{ x: 6, y: outlineY, w: 88, h: outlineH, kind: "outline" }];
    // Use committed cols for the bay COUNT (we don't add/remove bays mid-drag),
    // but each bay's pixel WIDTH uses the live (possibly fractional) `total`
    // so the diagram stretches/shrinks continuously.
    for (let c = 0; c < colsCommitted; c += 1) {
      const bx = innerStartX + c * bayPx;
      const isSide = sideBays > 0 && (c < sideBays / 2 || c >= colsCommitted - sideBays / 2);
      if (isSide) {
        // Side door spans most of the outline (preserves legacy y=19..74).
        blocks.push({
          x: bx + bayPx * 0.1,
          y: outlineY + 2,
          w: bayPx * 0.8,
          h: outlineH - 9,
          kind: "door"
        });
      } else {
        // Drawer cells: use the COMMITTED row count (rowsBase) so structure
        // doesn't morph mid-drag; only the outline grows.
        const cellRows = Math.max(2, rowsBase + 1);
        const cellBottom = innerBottom - 7; // legacy: 81 - 7 = 74
        const stride = 11;                  // legacy cellH at default
        const cellTop = cellBottom - cellRows * stride;
        for (let r = 0; r < cellRows; r += 1) {
          blocks.push({
            x: bx + bayPx * 0.1,
            y: cellTop + r * stride,
            w: bayPx * 0.8,
            h: stride - 1,
            kind: "drawer"
          });
        }
      }
    }
    return blocks;
  }
  if (templateId === "sideTable") {
    return getSideTableBlocks(rows, cols);
  }
  if (templateId === "chest") {
    return getChestBlocks(rows, cols);
  }
  if (templateId === "openCloset") {
    return getOpenClosetBlocks(rows, cols);
  }
  if (templateId === "closet") {
    return getClosetBlocks(rows, cols);
  }
  return getElevationBlocksLegacy(templateId);
}

// Layout-aware elevation block builders for the non-drawers templates.
// Each grows its outline upward as `rows` exceeds the template default,
// stacking empty void rows above the existing geometry. `cols` (optional)
// controls horizontal scale: single-column templates (SideTable, Closet)
// width-scale uniformly; multi-column templates (Chest, OpenCloset)
// replicate the column structure.
function scaleHorizontalAroundCenter(block, scale) {
  // Keep the block centered at 50 horizontally. width % grows with scale.
  const cx = block.x + block.w / 2;
  const newW = block.w * scale;
  const newX = cx + (cx - 50) * (scale - 1) - block.w * (scale - 1) / 2;
  return { ...block, x: newX, w: newW };
}

function getSideTableBlocks(rows, cols) {
  const defaultRows = DEFAULT_LAYOUTS.sideTable.rows; // 3
  const defaultCols = DEFAULT_LAYOUTS.sideTable.cols; // 1
  const r = Math.max(1, rows);
  const c = Math.max(1, cols ?? defaultCols);
  const extra = Math.max(0, r - defaultRows);
  // Outline extends upward by `extra` units of voidUnit each.
  const baseTop = 10; // legacy outline.y for sharedTall
  const baseHeight = 78; // legacy outline.h
  const voidUnit = 14; // each extra row prepends a void band of this %
  const outlineY = Math.max(2, baseTop - extra * voidUnit * 0.6);
  const outlineH = Math.min(94, baseHeight + extra * voidUnit * 0.6);
  const blocks = [{ x: 18, y: outlineY, w: 64, h: outlineH, kind: "outline" }];
  // Bottom of cabinet stays anchored at outline bottom; existing layout shifted up.
  const innerBottom = outlineY + outlineH;
  const drawerY = innerBottom - 30;
  const doorY = innerBottom - 18;
  blocks.push({ x: 22, y: outlineY + 4, w: 56, h: drawerY - (outlineY + 4) - 2, kind: "void" });
  blocks.push({ x: 22, y: drawerY, w: 56, h: 11, kind: "drawer" });
  blocks.push({ x: 22, y: doorY, w: 27, h: 16, kind: "door" });
  blocks.push({ x: 51, y: doorY, w: 27, h: 16, kind: "door" });
  // Single-col template: apply uniform horizontal width-scale around the
  // center (50) so the diagram visibly widens or narrows during left/right drag.
  const scale = c / defaultCols;
  if (Math.abs(scale - 1) > 0.001) {
    return blocks.map((b) => scaleHorizontalAroundCenter(b, scale));
  }
  return blocks;
}

function getChestBlocks(rows, cols) {
  const defaultRows = DEFAULT_LAYOUTS.chest.rows; // 5
  const defaultCols = DEFAULT_LAYOUTS.chest.cols; // 2
  const r = Math.max(1, rows);
  const c = Math.max(1, cols ?? defaultCols);
  const extra = Math.max(0, r - defaultRows);
  const baseOutline = { x: 9, y: 18, w: 82, h: 63 };
  const voidUnit = 6;
  const outlineY = Math.max(2, baseOutline.y - extra * voidUnit);
  const outlineH = Math.min(94, baseOutline.h + extra * voidUnit);
  const blocks = [{ x: baseOutline.x, y: outlineY, w: baseOutline.w, h: outlineH, kind: "outline" }];
  // Multi-column scaling: replicate the per-bank drawer column structure
  // across `c` cols (fractional during drag). The two original drawer banks
  // sat at x=13 and x=53 (center 31 + 71, w=34) inside an x=9..91 outline.
  // Generalize: each col occupies (innerW / c) horizontal slots.
  const innerLeft = baseOutline.x + 4;        // 13
  const innerRight = baseOutline.x + baseOutline.w - 4; // 87
  const innerW = innerRight - innerLeft;       // 74
  const colW = innerW / c;
  const drawerCount = Math.min(r, defaultRows);
  const drawerH = 9;
  const stride = 11;
  const stackH = drawerCount * stride;
  const drawerTop = outlineY + outlineH - stackH - 2;
  // Use floor(c) for the integer col-count we actually paint; fractional
  // partial col would otherwise produce a half-bay that looks broken.
  const cInt = Math.max(1, Math.floor(c + 0.0001));
  const paintColW = innerW / cInt;
  for (let col = 0; col < cInt; col += 1) {
    const colLeft = innerLeft + col * paintColW;
    for (let i = 0; i < drawerCount; i += 1) {
      blocks.push({
        x: colLeft + paintColW * 0.04,
        y: drawerTop + i * stride,
        w: paintColW * 0.92,
        h: drawerH,
        kind: "drawer"
      });
    }
  }
  // Empty void band fills the upper region created by extra rows.
  if (extra > 0) {
    blocks.push({ x: 13, y: outlineY + 4, w: 74, h: drawerTop - (outlineY + 4) - 2, kind: "void" });
  }
  return blocks;
}

function getOpenClosetBlocks(rows, cols) {
  const defaultRows = DEFAULT_LAYOUTS.openCloset.rows; // 1
  const defaultCols = DEFAULT_LAYOUTS.openCloset.cols; // 5
  const r = Math.max(1, rows);
  const c = Math.max(1, cols ?? defaultCols);
  const extra = Math.max(0, r - defaultRows);
  const baseOutline = { x: 7, y: 15, w: 86, h: 66 };
  const voidUnit = 8;
  const outlineY = Math.max(2, baseOutline.y - extra * voidUnit);
  const outlineH = Math.min(94, baseOutline.h + extra * voidUnit);
  const blocks = [{ x: baseOutline.x, y: outlineY, w: baseOutline.w, h: outlineH, kind: "outline" }];
  // Generalize to `cInt` columns. Default geometry: 5 cubbies, divider stride
  // 17.2, drawer at x = 9 + i*17 with w=14. Stride = baseOutline.w / cInt.
  const cInt = Math.max(1, Math.floor(c + 0.0001));
  const colStride = baseOutline.w / cInt;
  // Vertical dividers across full new height (cInt+1 dividers).
  for (let i = 0; i <= cInt; i += 1) {
    blocks.push({
      x: baseOutline.x + i * colStride,
      y: outlineY,
      w: 0.8,
      h: outlineH,
      kind: "divider"
    });
  }
  // Drawers anchored to the bottom row (one per cubby).
  const drawerY = outlineY + outlineH - 14;
  const drawerInset = colStride * 0.12;
  for (let i = 0; i < cInt; i += 1) {
    blocks.push({
      x: baseOutline.x + i * colStride + drawerInset,
      y: drawerY,
      w: colStride - drawerInset * 2,
      h: 12,
      kind: "drawer"
    });
  }
  return blocks;
}

function getClosetBlocks(rows, cols) {
  const defaultRows = DEFAULT_LAYOUTS.closet.rows; // 1
  const defaultCols = DEFAULT_LAYOUTS.closet.cols; // 1
  const r = Math.max(1, rows);
  const c = Math.max(1, cols ?? defaultCols);
  const extra = Math.max(0, r - defaultRows);
  const baseOutline = { x: 28, y: 8, w: 44, h: 78 };
  const voidUnit = 7;
  const outlineY = Math.max(2, baseOutline.y - extra * voidUnit);
  const outlineH = Math.min(96, baseOutline.h + extra * voidUnit);
  const blocks = [{ x: baseOutline.x, y: outlineY, w: baseOutline.w, h: outlineH, kind: "outline" }];
  // Door pair fills the main cavity; grows with outline.
  const doorTop = outlineY + 4;
  const doorH = outlineH - 12;
  blocks.push({ x: 31, y: doorTop, w: 18, h: doorH, kind: "door" });
  blocks.push({ x: 51, y: doorTop, w: 18, h: doorH, kind: "door" });
  // Pedestal drawers stay anchored near bottom.
  const pedY = outlineY + outlineH - 22;
  blocks.push({ x: 3, y: pedY, w: 22, h: 19, kind: "drawer" });
  blocks.push({ x: 75, y: pedY, w: 22, h: 19, kind: "drawer" });
  // Single-col template: uniform horizontal width-scale around 50% so the
  // diagram visibly widens during a left/right outward drag.
  const scale = c / defaultCols;
  if (Math.abs(scale - 1) > 0.001) {
    return blocks.map((b) => scaleHorizontalAroundCenter(b, scale));
  }
  return blocks;
}

function getElevationBlocksLegacy(templateId) {
  const sharedTall = [
    { x: 18, y: 10, w: 64, h: 78, kind: "outline" },
    { x: 22, y: 14, w: 56, h: 47, kind: "void" },
    { x: 22, y: 63, w: 56, h: 11, kind: "drawer" },
    { x: 22, y: 76, w: 27, h: 16, kind: "door" },
    { x: 51, y: 76, w: 27, h: 16, kind: "door" }
  ];

  if (templateId === "chest") {
    return [
      { x: 9, y: 18, w: 82, h: 63, kind: "outline" },
      ...Array.from({ length: 5 }, (_, index) => ({
        x: 13,
        y: 22 + index * 11,
        w: 34,
        h: 9,
        kind: "drawer"
      })),
      ...Array.from({ length: 5 }, (_, index) => ({
        x: 53,
        y: 22 + index * 11,
        w: 34,
        h: 9,
        kind: "drawer"
      }))
    ];
  }
  if (templateId === "openCloset") {
    return [
      { x: 7, y: 15, w: 86, h: 66, kind: "outline" },
      ...Array.from({ length: 6 }, (_, index) => ({
        x: 7 + index * 17.2,
        y: 15,
        w: 0.8,
        h: 66,
        kind: "divider"
      })),
      ...Array.from({ length: 5 }, (_, index) => ({
        x: 9 + index * 17,
        y: 67,
        w: 14,
        h: 12,
        kind: "drawer"
      }))
    ];
  }
  if (templateId === "closet") {
    return [
      { x: 28, y: 8, w: 44, h: 78, kind: "outline" },
      { x: 31, y: 12, w: 18, h: 67, kind: "door" },
      { x: 51, y: 12, w: 18, h: 67, kind: "door" },
      { x: 3, y: 64, w: 22, h: 19, kind: "drawer" },
      { x: 75, y: 64, w: 22, h: 19, kind: "drawer" }
    ];
  }
  if (templateId === "drawers") {
    return [
      { x: 6, y: 17, w: 88, h: 64, kind: "outline" },
      { x: 9, y: 19, w: 20, h: 55, kind: "door" },
      { x: 71, y: 19, w: 20, h: 55, kind: "door" },
      { x: 34, y: 52, w: 15, h: 11, kind: "drawer" },
      { x: 52, y: 52, w: 15, h: 11, kind: "drawer" },
      { x: 34, y: 65, w: 15, h: 11, kind: "drawer" },
      { x: 52, y: 65, w: 15, h: 11, kind: "drawer" }
    ];
  }
  return sharedTall;
}

// === Home gallery (default export of /) ===
function MiniElevation({ templateId }) {
  const starter = makeStarter(templateId);
  const totalWidth = starter.columns.reduce((acc, col) => acc + col.width, 0);
  const totalHeight = Math.max(
    ...starter.columns.map((col) =>
      col.modules.reduce((acc, m) => acc + (m.height ?? 0), 0)
    )
  );
  if (totalWidth <= 0 || totalHeight <= 0) {
    return <div className="mini-elev" />;
  }
  const VBW = 200;
  const VBH = 140;
  const PAD = 8;
  const innerW = VBW - PAD * 2;
  const innerH = VBH - PAD * 2;
  const scale = Math.min(innerW / totalWidth, innerH / totalHeight);
  const drawnW = totalWidth * scale;
  const drawnH = totalHeight * scale;
  const offsetX = (VBW - drawnW) / 2;
  const offsetY = (VBH - drawnH) / 2 + (innerH - drawnH);
  let cursorX = offsetX;
  const rects = [];
  starter.columns.forEach((col, ci) => {
    const colW = col.width * scale;
    let cursorY = offsetY + drawnH;
    col.modules.forEach((mod, mi) => {
      const modH = (mod.height ?? 0) * scale;
      cursorY -= modH;
      rects.push(
        <rect
          key={`${ci}-${mi}`}
          x={cursorX}
          y={cursorY}
          width={colW}
          height={modH}
          fill="none"
          stroke="#d8a41f"
          strokeWidth="1.2"
          rx="1"
        />
      );
    });
    cursorX += colW;
  });
  return (
    <svg className="mini-elev" viewBox={`0 0 ${VBW} ${VBH}`} aria-hidden="true">
      {rects}
    </svg>
  );
}

export default function HomePage() {
  return (
    <main className="home-shell">
      <header className="home-header">
        <div className="home-brand">
          <svg className="home-logo" viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
            <circle cx="11" cy="16" r="4" fill="currentColor" />
            <circle cx="21" cy="16" r="4" fill="currentColor" />
          </svg>
          <h1>Madera</h1>
          <p>Simple furniture builder</p>
        </div>
        <button className="signin-pill" type="button" aria-label="Sign in">Sign in</button>
      </header>
      <section className="home-gallery">
        {Object.entries(SAMPLE_PROJECTS).map(([shortId, info]) => (
          <a key={shortId} href={`/p/${shortId}`} className="home-card">
            <div className="home-card-preview">
              <MiniElevation templateId={info.templateId} />
            </div>
            <h2 className="home-card-name">{info.name}</h2>
          </a>
        ))}
      </section>
      <div className="home-import">
        <input type="file" accept=".madera" id="madera-file" />
        <label htmlFor="madera-file">Choose File</label>
      </div>
    </main>
  );
}
