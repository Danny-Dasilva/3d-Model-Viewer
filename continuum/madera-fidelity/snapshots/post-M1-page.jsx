"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  ArrowLeft,
  Box,
  CircleDot,
  ExternalLink,
  Eye,
  Layers,
  List,
  Maximize2,
  Move3D,
  Plus,
  RotateCcw,
  Scissors,
  SlidersHorizontal
} from "lucide-react";

const templates = [
  { id: "drawers", name: "Drawers" },
  { id: "chest", name: "Chest" },
  { id: "openCloset", name: "Open Closet" },
  { id: "closet", name: "Closet" },
  { id: "sideTable", name: "Side Table" }
];

const panelRows = [
  ["B1", "back-panel", "vertical-y", "0.726", "0.276", "0.004", "2"],
  ["D1", "drawer-back", "vertical-y", "0.577", "0.098", "0.018", "10"],
  ["D2", "drawer-bottom", "horizontal-xz", "0.247", "0.377", "0.004", "10"],
  ["D3", "drawer-front", "vertical-xy", "0.774", "0.143", "0.018", "2"],
  ["D4", "drawer-front", "vertical-xy", "0.774", "0.143", "0.018", "2"],
  ["D5", "drawer-front", "vertical-xy", "0.774", "0.145", "0.018", "2"],
  ["D6", "drawer-front", "vertical-xy", "0.774", "0.145", "0.018", "2"],
  ["D7", "drawer-front", "vertical-xy", "0.774", "0.148", "0.018", "2"],
  ["D8", "drawer-side", "vertical-yz", "0.377", "0.098", "0.018", "10"],
  ["D9", "drawer-side", "vertical-yz", "0.377", "0.098", "0.018", "10"],
  ["H1", "horizontal-deck", "horizontal-xz", "0.774", "0.476", "0.018", "2"],
  ["H2", "horizontal-deck", "horizontal-xz", "0.778", "0.476", "0.018", "2"],
  ["S1", "vertical-side", "vertical-yz", "0.450", "0.850", "0.018", "1"],
  ["S2", "vertical-side", "vertical-yz", "0.450", "0.850", "0.018", "1"]
].map(([id, name, orientation, width, height, thickness, qty]) => ({
  id,
  name,
  orientation,
  width,
  height,
  thickness,
  qty
}));

const machiningRows = [
  // operation,    panel,           face,    diameter, depth,   width,   length,  through
  ["rail-cut",    "drawer-back",   "front", "0.005", "0.005", "0.004", "0.774", "no"],
  ["mill",        "drawer-front",  "back",  "0.005", "0.005", "0.080", "0.751", "yes"],
  ["rail-cut",    "drawer-side",   "front", "0.005", "0.005", "0.004", "0.377", "no"],
  ["rail-cut",    "drawer-side",   "front", "0.005", "0.005", "0.004", "0.377", "no"],
  ["drill",       "drawer-front",  "front", "0.006", "0.014", "0.006", "0.018", "yes"],
  ["drill",       "drawer-front",  "front", "0.006", "0.014", "0.006", "0.018", "yes"],
  ["rebate",      "vertical-side", "inside","0.004", "0.008", "0.004", "0.850", "no"],
  ["line-bore",   "vertical-side", "inside","0.003", "0.010", "0.005", "0.420", "yes"]
].map(([operation, panel, face, diameter, depth, width, length, through]) => ({
  operation,
  panel,
  face,
  diameter,
  depth,
  width,
  length,
  through
}));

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
        columns: Array.from({ length: 5 }, () => ({
          id: uuid(), width: 0.30, modules: [
            { id: uuid(), type: "drawer", height: 0.18, drawerCount: 1 },
            { id: uuid(), type: "shelf", height: 0.85, drawerCount: 0 }
          ]
        })),
        config: c
      };
    case "closet":
      // Central tower (doors over doors) + 2 pedestals with drawers.
      return {
        templateId,
        columns: [
          { id: uuid(), width: 0.35, modules: [
            { id: uuid(), type: "drawer", height: 0.18, drawerCount: 1 },
            { id: uuid(), type: "drawer", height: 0.18, drawerCount: 1 }
          ]},
          { id: uuid(), width: 0.80, modules: [
            { id: uuid(), type: "doors", height: 1.20, drawerCount: 0 },
            { id: uuid(), type: "doors", height: 0.50, drawerCount: 0 }
          ]},
          { id: uuid(), width: 0.35, modules: [
            { id: uuid(), type: "drawer", height: 0.18, drawerCount: 1 },
            { id: uuid(), type: "drawer", height: 0.18, drawerCount: 1 }
          ]}
        ],
        config: c
      };
    case "sideTable":
    default:
      // 1 column, doors on bottom + drawer on top (Madera's actual Side Table starter).
      return {
        templateId: "sideTable",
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

export default function Home() {
  // M1: state is now an array of "projects" (Madera schema). The legacy adapter
  // (legacyAdapt, defined above) maps these back to the old {id, template, layout}
  // shape so the 5 builders + getElevationBlocks* keep rendering unchanged.
  const [projects, setProjects] = useState(() => [
    { id: "c1", ...makeStarter("drawers") }
  ]);
  const [activeId, setActiveId] = useState("c1");
  const [tab, setTab] = useState("design");
  const [renderMode, setRenderMode] = useState("solid");
  const [openTarget, setOpenTarget] = useState(0);
  const [selectedPart, setSelectedPart] = useState(null);

  const activeProject = projects.find((p) => p.id === activeId) ?? projects[0];
  const activeTemplate = activeProject.templateId;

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
  const handleResetView = () => snapRequestRef.current?.("reset");
  const handleSnapAxis = (key) => snapRequestRef.current?.(key);
  const handleBack = () => {
    setProjects([{ id: "c1", ...makeStarter("drawers") }]);
    setActiveId("c1");
  };
  const handleOpenLink = () => setRenderMode("wire");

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

  return (
    <main className="page-shell">
      <div className="app-frame">
        <AppChrome
          activeTemplate={activeTemplate ?? "drawers"}
          tab={tab}
          renderMode={renderMode}
          openOn={openTarget > 0}
          onTemplateChange={setActiveTemplate}
          onTabChange={setTab}
          onShowSolid={showSolid}
          onShowWire={showWire}
          onOpenToggle={toggleOpen}
          onBack={handleBack}
          onOpenLink={handleOpenLink}
          onResetView={handleResetView}
          onSnapAxis={handleSnapAxis}
          cameraRef={cameraRef}
        />

        {isCutlist ? (
          <CutlistView selectedPart={selectedPart} onSelectPart={setSelectedPart} />
        ) : (
          <section className={isWire ? "design-layout split" : "design-layout"}>
            {isWire && (
              <DesignPanel
                activeTemplate={activeTemplate ?? "drawers"}
                layout={legacyActive?.layout}
                cabinetCount={projects.length}
                cabinetIndex={Math.max(0, projects.findIndex((p) => p.id === activeId))}
                onInsertCabinet={insertCabinet}
                onRemoveActive={removeActive}
                onLayoutChange={updateLayout}
              />
            )}
            <ThreeCabinet
              cabinets={legacyCabinets}
              activeId={activeId}
              renderMode={renderMode}
              openTarget={openTarget}
              split={isWire}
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
  activeTemplate,
  tab,
  renderMode,
  openOn,
  onTemplateChange,
  onTabChange,
  onShowSolid,
  onShowWire,
  onOpenToggle,
  onBack,
  onOpenLink,
  onResetView,
  onSnapAxis,
  cameraRef
}) {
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
          <select
            aria-label="Cabinet template"
            value={activeTemplate}
            onChange={(event) => onTemplateChange(event.target.value)}
          >
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="title-pill-btn"
            aria-label="Open detail (wireframe view)"
            onClick={onOpenLink}
          >
            <ExternalLink size={12} strokeWidth={2.1} />
          </button>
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
        <div className="tool-strip">
          <IconButton
            title="Reset view"
            icon={<Move3D size={14} />}
            active={false}
            onClick={onResetView}
          />
          <IconButton
            title="Preview"
            icon={<Eye size={14} />}
            active={renderMode === "solid"}
            onClick={onShowSolid}
          />
          <IconButton
            title="Wireframe"
            icon={<Box size={14} />}
            active={renderMode === "wire"}
            onClick={onShowWire}
          />
          <IconButton
            title="Open / close"
            icon={<Layers size={14} />}
            active={openOn}
            onClick={onOpenToggle}
          />
          <IconButton
            title="Cutlist"
            icon={<Scissors size={14} />}
            active={tab === "cutlist"}
            onClick={() => onTabChange("cutlist")}
          />
        </div>
        <AxisGizmo cameraRef={cameraRef} onSnapAxis={onSnapAxis} />
      </div>
    </header>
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

function CutlistView({ selectedPart, onSelectPart }) {
  const selected = panelRows.find((row) => row.id === selectedPart);

  return (
    <section className="cutlist-view">
      <div className="cutlist-table-pane">
        <h2>Panel cutlist</h2>
        <div className="data-table panel-table" role="table" aria-label="Panel cutlist">
          <div className="table-row table-head" role="row">
            <span>Part</span>
            <span>Name</span>
            <span>Orientation</span>
            <span>Width</span>
            <span>Height</span>
            <span>Thickness</span>
            <span>Qty</span>
          </div>
          {panelRows.map((row) => (
            <button
              key={row.id}
              className={row.id === selectedPart ? "table-row selected" : "table-row"}
              type="button"
              onClick={() => onSelectPart(row.id)}
            >
              <span className="part-id">{row.id}</span>
              <span>{row.name}</span>
              <span>{row.orientation}</span>
              <span>{row.width}</span>
              <span>{row.height}</span>
              <span>{row.thickness}</span>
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
          </div>
          {machiningRows.map((row, index) => {
            const target = panelRows.find((p) => p.name === row.panel);
            return (
              <button
                type="button"
                className="table-row machining-row"
                key={`${row.operation}-${index}`}
                onClick={target ? () => onSelectPart(target.id) : undefined}
              >
                <span>{row.operation}</span>
                <span>{row.panel}</span>
                <span>{row.face}</span>
                <span>{row.diameter}</span>
                <span>{row.depth}</span>
                <span>{row.width}</span>
                <span>{row.length}</span>
                <span>{row.through}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="nest-pane">
        {selected ? (
          <FocusedPart part={selected} onClose={() => onSelectPart(null)} />
        ) : (
          <NestBoard onSelectPart={onSelectPart} selectedPart={selectedPart} />
        )}
      </div>
    </section>
  );
}

function NestBoard({ onSelectPart, selectedPart }) {
  // Structured grid covering all 14 panels (B1, D1-D9, H1-H2, S1-S2).
  const order = panelRows.map((row) => row.id);
  const cols = 4;
  const rows = Math.ceil(order.length / cols);
  return (
    <div className="nest-board">
      {order.map((id, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        return (
          <button
            key={id}
            type="button"
            className={`nest-part${id === selectedPart ? " is-selected" : ""}`}
            style={{
              left: `calc(${(col / cols) * 100}% + 14px)`,
              top: `calc(${(row / rows) * 100}% + 14px)`,
              width: `calc(${100 / cols}% - 28px)`,
              height: `calc(${100 / rows}% - 28px)`
            }}
            onClick={() => onSelectPart(id)}
          >
            <span>{id}</span>
          </button>
        );
      })}
    </div>
  );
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
      <PartPreview part={part} />
      <div className="part-meta">
        <span className="part-id">{part.id}</span>
        <span>{part.name}</span>
        <span>
          {part.width} x {part.height} x {part.thickness} m
        </span>
      </div>
    </div>
  );
}

function estimateCabinetWidth(cabinet) {
  const { template, layout } = cabinet;
  if (template === "drawers") return Math.max(2, layout?.cols ?? 4) * 1.55;
  if (template === "chest") {
    const cols = Math.max(1, layout?.cols ?? DEFAULT_LAYOUTS.chest.cols);
    return (4.7 / DEFAULT_LAYOUTS.chest.cols) * cols;
  }
  if (template === "openCloset") {
    const cols = Math.max(1, layout?.cols ?? DEFAULT_LAYOUTS.openCloset.cols);
    return (5.6 / DEFAULT_LAYOUTS.openCloset.cols) * cols;
  }
  if (template === "closet") {
    const cols = Math.max(1, layout?.cols ?? DEFAULT_LAYOUTS.closet.cols);
    return 4.05 * (cols / DEFAULT_LAYOUTS.closet.cols);
  }
  if (template === "sideTable") {
    const cols = Math.max(1, layout?.cols ?? DEFAULT_LAYOUTS.sideTable.cols);
    return 1.16 * (cols / DEFAULT_LAYOUTS.sideTable.cols);
  }
  return 4.0;
}

function ThreeCabinet({
  cabinets,
  activeId,
  renderMode,
  openTarget,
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
  const cabinetsRef = useRef(cabinets);
  const renderModeRef = useRef(renderMode);
  const splitRef = useRef(split);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    const group = new THREE.Group();
    const ground = createDotGrid(12, 0.32);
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
    scene.add(ground);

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
        const pose = defaultPoseFor(cabinetsRef.current, renderModeRef.current, splitRef.current);
        camTweenRef.current = {
          fromPos: camera.position.clone(),
          toPos: pose.pos.clone(),
          fromTgt: controls.target.clone(),
          toTgt: pose.target.clone(),
          t0: performance.now(),
          dur: 500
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
      disposeObject(ground);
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
    cabinetsRef.current = cabinets;
  }, [cabinets]);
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

    // Lay cabinets out left-to-right, centered on origin, with a small gap.
    const widths = cabinets.map(estimateCabinetWidth);
    const gap = 0.1;
    const totalW = widths.reduce((a, b) => a + b, 0) + Math.max(0, widths.length - 1) * gap;
    let cursor = -totalW / 2;
    cabinets.forEach((cabinet, i) => {
      const w = widths[i];
      const sub = new THREE.Group();
      sub.position.x = cursor + w / 2;
      sub.userData = { kind: "cabinet", cabinetId: cabinet.id };
      group.add(sub);
      buildTemplate(sub, cabinet.template, renderMode, 1, cabinet.layout);
      cursor += w + gap;
    });

    // Apply current open state to position drawers/doors visibly.
    applyOpenAmount(group, openCurrentRef.current);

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

    // Tween camera to a pose that fits the whole composition.
    // Synchronize: camera + scale.x + scale.y all start at the same `now`
    // so the three motions resolve in lockstep.
    const pose = defaultPoseFor(cabinets, renderMode, split);
    camTweenRef.current = {
      fromPos: camera.position.clone(),
      toPos: pose.pos.clone(),
      fromTgt: controls.target.clone(),
      toTgt: pose.target.clone(),
      t0: now,
      dur: 700
    };
  }, [cabinets, renderMode, split]);

  return <div className="three-stage" ref={containerRef} />;
}

function PartPreview({ part }) {
  const containerRef = useRef(null);
  const frameRef = useRef(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 20);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    const group = new THREE.Group();
    const width = Number(part.width) * 3.4;
    const height = Number(part.height) * 3.4;
    const depth = Math.max(Number(part.thickness) * 6, 0.05);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);
    scene.add(group);
    scene.add(new THREE.AmbientLight(0xffffff, 0.8));

    addBox(group, {
      position: [0, 0, 0],
      size: [width, height, depth],
      material: "wirePanel"
    }, "wire");

    addSmallBore(group, -width * 0.22, height * 0.08, depth / 2 + 0.01, "wire");
    addSmallBore(group, width * 0.22, height * 0.08, depth / 2 + 0.01, "wire");

    camera.position.set(width * 0.46, height * 0.22, 5.2);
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

function defaultPoseFor(cabinets, renderMode, split) {
  // Compose a camera distance that comfortably frames the whole multi-cabinet scene.
  const widths = cabinets.map(estimateCabinetWidth);
  const totalW = widths.reduce((a, b) => a + b, 0) + Math.max(0, widths.length - 1) * 0.1;
  const distance = Math.max(7, totalW * 1.05 + 4);
  const pos = new THREE.Vector3(distance * 0.55, 3.6, distance * 0.65);
  const target = new THREE.Vector3(0, 1.2, 0);
  if (renderMode === "wire") pos.multiplyScalar(split ? 1.14 : 1);
  return { pos, target };
}

function buildTemplate(group, templateId, renderMode, openAmount, layout) {
  const builders = {
    drawers: buildDrawers,
    chest: buildChest,
    openCloset: buildOpenCloset,
    closet: buildCloset,
    sideTable: buildSideTable
  };
  builders[templateId](group, renderMode, openAmount, layout);
}

function buildDrawers(group, mode, openAmount, layout) {
  const cols = Math.max(2, Math.min(layout?.cols ?? 4, 8));
  const rows = Math.max(1, Math.min(layout?.rows ?? 1, 4));
  const bayW = 1.55;
  const totalW = cols * bayW;
  const h = 2.4 + (rows - 1) * 0.45;
  const d = layout?.depth ? Math.max(0.6, layout.depth * 2.4) : 1.15;
  const th = 0.08;
  const front = d / 2;

  // Divider x-positions: outer sides + (cols-1) inner dividers, evenly spaced.
  const dividerXs = [];
  for (let i = 0; i <= cols; i += 1) {
    dividerXs.push(-totalW / 2 + i * bayW);
  }

  // Per-bay info.
  const bays = [];
  for (let i = 0; i < cols; i += 1) {
    bays.push({
      x: (dividerXs[i] + dividerXs[i + 1]) / 2,
      w: dividerXs[i + 1] - dividerXs[i] - th,
      isSide: i === 0 || i === cols - 1
    });
  }

  // Back panel behind the sides.
  addBox(group, { position: [0, h / 2, -d / 2 - th / 2], size: [totalW, h, th], material: "gray" }, mode);
  // Full-height verticals (outer sides + inner dividers).
  dividerXs.forEach((x) => {
    addBox(group, { position: [x, h / 2, 0], size: [th, h, d], material: "blue" }, mode);
  });
  // Top + bottom decks inset between outer sides.
  addBox(group, { position: [0, h - th / 2, 0], size: [totalW - 2 * th, th, d], material: "green" }, mode);
  addBox(group, { position: [0, th / 2, 0], size: [totalW - 2 * th, th, d], material: "green" }, mode);

  bays.forEach((bay) => {
    if (bay.isSide) {
      // Side bay = full-height door pair.
      addDoorPair(group, bay.x, h / 2, front, bay.w, h - 2 * th - 0.04, mode, 0.18 * openAmount);
    } else {
      // Center bay = mid-shelf + 2 stacked drawers filling lower cavity (no float).
      const midShelfY = h / 2 - 0.1;
      const lowerTop = midShelfY - th / 2;
      const lowerBottom = th;
      const drawerH = (lowerTop - lowerBottom) / 2 - 0.004;
      const lowerY = lowerBottom + drawerH / 2 + 0.002;
      const upperY = lowerBottom + drawerH + drawerH / 2 + 0.006;
      addBox(group, { position: [bay.x, midShelfY, 0], size: [bay.w, th, d], material: "green" }, mode);
      addDrawer(group, bay.x, lowerY, front, bay.w - 0.13, drawerH, d, mode, openAmount * 0.55);
      addDrawer(group, bay.x, upperY, front, bay.w - 0.13, drawerH, d, mode, openAmount * 0.55);
    }
  });
}

function buildChest(group, mode, openAmount, layout) {
  const defaultRows = DEFAULT_LAYOUTS.chest.rows; // 5
  const defaultCols = DEFAULT_LAYOUTS.chest.cols; // 2
  const rows = Math.max(1, Math.min(layout?.rows ?? defaultRows, 12));
  const cols = Math.max(1, Math.min(layout?.cols ?? defaultCols, 6));
  const extraRows = Math.max(0, rows - defaultRows);
  const baseColW = 4.7 / defaultCols; // per-bay width at default cols
  const totalW = baseColW * cols;
  const baseH = 2.15;
  const rowH = 0.38;
  const h = baseH + extraRows * rowH;
  const d = 1.35;
  const th = 0.08;
  const front = d / 2;

  // Per-bay inner width (subtract 1 dividing thickness on each side of each bay
  // averaged across cols+1 verticals of total thickness).
  const totalDividerThickness = th * (cols + 1);
  const colW = (totalW - totalDividerThickness) / cols;

  // Back panel sits behind the sides.
  addBox(group, { position: [0, h / 2, -d / 2 - th / 2], size: [totalW, h, th], material: "gray" }, mode);
  // (cols + 1) verticals: outer sides + (cols-1) inner dividers.
  for (let i = 0; i <= cols; i += 1) {
    const x = -totalW / 2 + i * (totalW / cols);
    addBox(group, { position: [x, h / 2, 0], size: [th, h, d], material: "blue" }, mode);
  }
  // Per-bay top deck + dust rail.
  for (let i = 0; i < cols; i += 1) {
    const bayX = -totalW / 2 + (i + 0.5) * (totalW / cols);
    addBox(group, { position: [bayX, h - th / 2, 0], size: [colW, th, d], material: "green" }, mode);
    addBox(group, { position: [bayX, h + 0.13 / 2, -d * 0.42], size: [colW, 0.13, 0.08], material: "blue" }, mode);
  }
  // Continuous bottom deck inset between outer sides.
  addBox(group, { position: [0, th / 2, 0], size: [totalW - 2 * th, th, d], material: "green" }, mode);

  // Drawers fill the bottom defaultRows rows in EACH column.
  const drawerCount = Math.min(rows, defaultRows);
  for (let col = 0; col < cols; col += 1) {
    const bayX = -totalW / 2 + (col + 0.5) * (totalW / cols);
    for (let i = 0; i < drawerCount; i += 1) {
      const drawerY = 0.25 + i * rowH;
      addDrawer(group, bayX, drawerY, front, colW - 0.14, 0.33, d, mode, openAmount * (0.22 + i * 0.08));
    }
  }
}

function buildOpenCloset(group, mode, openAmount, layout) {
  const defaultRows = DEFAULT_LAYOUTS.openCloset.rows; // 1
  const defaultCols = DEFAULT_LAYOUTS.openCloset.cols; // 5
  const rows = Math.max(1, Math.min(layout?.rows ?? defaultRows, 6));
  const cols = Math.max(1, Math.min(layout?.cols ?? defaultCols, 8));
  const extraRows = Math.max(0, rows - defaultRows);
  const bayW = 5.6 / defaultCols; // keep per-cubby width constant; total grows with cols
  const totalW = bayW * cols;
  const baseH = 2.38;
  const extraRowH = 0.55;
  const h = baseH + extraRows * extraRowH;
  const d = 1.12;
  const th = 0.08;
  const front = d / 2;

  // Back panel sits behind the sides.
  addBox(group, { position: [0, h / 2, -d / 2 - th / 2], size: [totalW, h, th], material: "gray" }, mode);
  for (let i = 0; i <= cols; i += 1) {
    const x = -totalW / 2 + i * bayW;
    addBox(group, { position: [x, h / 2, 0], size: [th, h, d], material: "blue" }, mode);
  }
  // Continuous bottom deck inset between outer sides.
  addBox(group, { position: [0, th / 2, 0], size: [totalW - 2 * th, th, d], material: "green" }, mode);

  for (let i = 0; i < cols; i += 1) {
    const x = -totalW / 2 + bayW * i + bayW / 2;
    addBox(group, { position: [x, h - th / 2, 0], size: [bayW - th, th, d], material: "green" }, mode);
    addBox(group, { position: [x, 0.68, 0], size: [bayW - th, th, d], material: "green" }, mode);
    addDrawer(group, x, 0.26, front, bayW - 0.16, 0.38, d, mode, openAmount * 0.5);
    // Extra rows: empty void shelves stacked above the original top deck (h grows).
    for (let r = 0; r < extraRows; r += 1) {
      const y = baseH + r * extraRowH + extraRowH - th / 2;
      if (y < h - th) {
        addBox(group, { position: [x, y, 0], size: [bayW - th, th, d], material: "green" }, mode);
      }
    }
  }
}

function buildCloset(group, mode, openAmount, layout) {
  const defaultRows = DEFAULT_LAYOUTS.closet.rows; // 1
  const defaultCols = DEFAULT_LAYOUTS.closet.cols; // 1
  const rows = Math.max(1, Math.min(layout?.rows ?? defaultRows, 6));
  const cols = Math.max(1, Math.min(layout?.cols ?? defaultCols, 6));
  const extraRows = Math.max(0, rows - defaultRows);
  const extraRowH = 0.55;
  const baseMainH = 2.84;
  const mainH = baseMainH + extraRows * extraRowH;
  const mainCenterY = mainH / 2;
  const d = 1.15;
  const th = 0.08;
  const front = d / 2;
  // Single-col template: bake width-scale into the geometry. All horizontal
  // x positions and width sizes get multiplied by `sx`.
  const sx = cols / defaultCols;
  const carcassW = 1.9 * sx;
  const innerW = carcassW - 2 * th;

  // Main carcass back panel behind the sides.
  addBox(group, { position: [0, mainCenterY, -d / 2 - th / 2], size: [carcassW, mainH, th], material: "gray" }, mode);
  [-0.95 * sx, 0.95 * sx].forEach((x) => {
    addBox(group, { position: [x, mainCenterY, 0], size: [th, mainH, d], material: "blue" }, mode);
  });
  // Decks inset between sides; flush with side top/bottom planes.
  // Original three decks (bottom, mid, top) keep their relative positions; the
  // top deck rides at the new top, with extra empty shelves stacked above the mid.
  const topY = mainH - th / 2;
  const decks = [{ y: th / 2 }, { y: 1.48 }];
  for (let r = 0; r < extraRows; r += 1) {
    decks.push({ y: 1.48 + (r + 1) * extraRowH });
  }
  decks.push({ y: topY });
  decks.forEach(({ y }) => {
    addBox(group, { position: [0, y, 0], size: [innerW, th, d], material: "green" }, mode);
  });
  // Upper door pair tops out just under the new top deck.
  const upperDoorH = 1.32 + extraRows * extraRowH;
  const upperDoorY = topY - upperDoorH / 2 - 0.06;
  addDoorPair(group, 0, upperDoorY, front, 1.72 * sx, upperDoorH, mode, openAmount);
  addDoorPair(group, 0, 0.78, front, 1.72 * sx, 1.25, mode, openAmount * 0.72);

  // Pedestals — unchanged by row count, scaled horizontally with main carcass.
  const pedW = 1.2 * sx;
  const pedInnerW = pedW - 2 * th;
  const pedSideOffset = 0.6 * sx;
  [-1.75 * sx, 1.75 * sx].forEach((x) => {
    addBox(group, { position: [x, 0.42, -d / 2 - th / 2], size: [pedW, 0.84, th], material: "gray" }, mode);
    addBox(group, { position: [x - pedSideOffset, 0.42, 0], size: [th, 0.84, d], material: "blue" }, mode);
    addBox(group, { position: [x + pedSideOffset, 0.42, 0], size: [th, 0.84, d], material: "blue" }, mode);
    addBox(group, { position: [x, 0.84 - th / 2, 0], size: [pedInnerW, th, d], material: "green" }, mode);
    addBox(group, { position: [x, th / 2, 0], size: [pedInnerW, th, d], material: "green" }, mode);
    addDrawer(group, x, 0.58, front, 1.04 * sx, 0.36, d, mode, openAmount * 0.54);
    addDrawer(group, x, 0.2, front, 1.04 * sx, 0.32, d, mode, openAmount * 0.8);
  });
}

function buildSideTable(group, mode, openAmount, layout) {
  const defaultRows = DEFAULT_LAYOUTS.sideTable.rows; // 3
  const defaultCols = DEFAULT_LAYOUTS.sideTable.cols; // 1
  const rows = Math.max(1, Math.min(layout?.rows ?? defaultRows, 8));
  const cols = Math.max(1, Math.min(layout?.cols ?? defaultCols, 6));
  const extraRows = Math.max(0, rows - defaultRows);
  const extraRowH = 0.55;
  // Single-col template: scale width directly via a multiplier on `w` so the
  // 3D piece visibly widens during left/right drags. (No separate scale.x is
  // applied to the cabinet group — width is baked into the geometry.)
  const widthScale = cols / defaultCols;
  const w = 1.16 * widthScale;
  const baseH = 2.86;
  const h = baseH + extraRows * extraRowH;
  const d = 1.05;
  const th = 0.08;
  const front = d / 2;
  const innerW = w - 2 * th;

  // Back panel behind the sides.
  addBox(group, { position: [0, h / 2, -d / 2 - th / 2], size: [w, h, th], material: "gray" }, mode);
  [-w / 2, w / 2].forEach((x) => {
    addBox(group, { position: [x, h / 2, 0], size: [th, h, d], material: "blue" }, mode);
  });
  // Original 4 decks (bottom, drawer-bottom, drawer-top, top) keep absolute Y.
  // The very top deck rides at the new (taller) top; extra empty shelves stack
  // between the original top of the open-shelf cavity and the new top deck.
  const baseDecks = [th / 2, 1.05, 1.7];
  baseDecks.forEach((y) => {
    addBox(group, { position: [0, y, 0], size: [innerW, th, d], material: "green" }, mode);
  });
  for (let r = 0; r < extraRows; r += 1) {
    const y = (baseH - th / 2) + r * extraRowH;
    addBox(group, { position: [0, y, 0], size: [innerW, th, d], material: "green" }, mode);
  }
  // Top deck flush with new total height.
  addBox(group, { position: [0, h - th / 2, 0], size: [innerW, th, d], material: "green" }, mode);
  // Drawer in middle cavity.
  addDrawer(group, 0, 1.32, front, w - 0.17, 0.55, d, mode, openAmount * 0.5);
  // Doors in lower cavity (no overlap with drawer).
  addDoorPair(group, 0, 0.55, front, w - 0.16, 0.92, mode, openAmount * 0.45);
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

  // Drawer face (positions are LOCAL to drawerGroup, no openOffset added).
  addBox(
    drawerGroup,
    {
      position: [x, y, frontZ + 0.04],
      size: [width, height, 0.08],
      material: "yellow"
    },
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
  addSmallBore(drawerGroup, x - width * 0.09, y + height * 0.12, frontZ + 0.095, mode);
  addSmallBore(drawerGroup, x + width * 0.09, y + height * 0.12, frontZ + 0.095, mode);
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
  const geometry = new THREE.CylinderGeometry(0.027, 0.027, 0.026, 20);
  const material = new THREE.MeshBasicMaterial({
    color: mode === "wire" ? palette.amberSoft : "#2b2418"
  });
  const bore = new THREE.Mesh(geometry, material);
  bore.rotation.x = Math.PI / 2;
  bore.position.set(x, y, z);
  parent.add(bore);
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

function createDotGrid(size, step) {
  const positions = [];
  const colors = [];
  const bg = new THREE.Color(palette.bg);
  const dot = new THREE.Color("#cdc8c2");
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
