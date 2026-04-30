# Delta Plan — Current Cabinet Repo vs Madera Fidelity
Generated: 2026-04-29. Source: app/page.jsx (full read), app/globals.css (full read), madera-design-spec.md, RAW_FINDINGS.md.

---

## 1. Architectural Delta

### The Fundamental Schema Mismatch

**Current repo schema** (app/page.jsx:141-147, 153-155):
```js
DEFAULT_LAYOUTS = {
  drawers:    { cols: 4, rows: 1, depth: 0.45, thicknessMm: 18, overhangMm: 20 },
  chest:      { cols: 2, rows: 5, ... },
  openCloset: { cols: 5, rows: 1, ... },
  closet:     { cols: 1, rows: 1, ... },
  sideTable:  { cols: 1, rows: 3, ... }
}
cabinets = [{ id, template: "drawers", layout: { cols, rows, depth, thicknessMm, overhangMm } }]
```

This model is a **template-keyed parameterization**: `cols` and `rows` are integer multipliers that scale baked geometry inside 5 separate builder functions. The shape of the furniture is determined entirely by which template is selected.

**Madera canonical schema** (RAW_FINDINGS §8):
```
{
  columns: [
    {
      id: UUID,
      width: 0.5,  // meters, per-column
      modules: [
        { id: UUID, type: "doors", height: 0.5, drawerCount: 1 },
        { id: UUID, type: "drawer", height: 0.3, drawerCount: 1 }
      ]  // bottom-to-top
    }
  ],
  config: { depth, panelThickness, backPanelThickness, ...23 keys total }
}
```

This model is **composition-first**: every column has its own width; every module has its own type and height. The 3D renderer is a single universal function that iterates `columns[]` and dispatches per-module-type sub-renderers. Any furniture shape is representable — no template binding.

### Consequence: Every Builder is Wrong by Design

The 5 template-specific builders hard-code proportional relationships that are implicit in the template:

- `buildDrawers` (page.jsx:1481): `bayW = 1.55`, `h = 2.4 + (rows-1)*0.45` — rows maps to a height formula, not to actual module heights.
- `buildChest` (page.jsx:1536): `rowH = 0.38`, per-col drawer geometry baked at `drawerCount = Math.min(rows, 5)`.
- `buildSideTable` (page.jsx:1679): single column, hardcoded 4 deck Y-positions (`th/2, 1.05, 1.7`), drawer at y=1.32, doors at y=0.55.
- `buildCloset` (page.jsx:1622): complex compound geometry (main carcass + 2 pedestals), `sx = cols / defaultCols` scaling multiplier.
- `buildOpenCloset` (page.jsx:1583): multi-bay open shelving, per-bay geometry baked.

None of these can represent arbitrary `columns[]/modules[]` compositions. Adding a `shelf` module type to the current Side Table is not possible. Changing a `drawer` to `doors` in the Closet's pedestal is not possible. These are architectural dead ends.

Similarly, `getElevationBlocks` + `getSideTableBlocks` + `getChestBlocks` + `getOpenClosetBlocks` + `getClosetBlocks` (page.jsx:1946-2059+) all encode per-template schematic logic. They can grow existing templates but cannot render an arbitrary `columns[]` tree.

### What Survives

| Component | Status | Why |
|-----------|--------|-----|
| Three.js scene setup (renderer, camera, lights, OrbitControls) | KEEP | Solid, matches Madera's scene config closely |
| `applyOpenAmount` (page.jsx:1446) | KEEP | Exact pattern Madera uses (`userData.kind`, `.maxAngle`, `.maxOffset`) |
| Camera tween machinery (camTweenRef, easeInOut) | KEEP | 700ms easeInOut already proved correct |
| `createDotGrid` (page.jsx:1880) | KEEP | Matches Madera's dotted radial ground |
| `createShadowPlane` (page.jsx:1911) | KEEP | Soft shadow plane matches visual |
| `getFaceMaterials` + per-face NPR shading (page.jsx:113-139) | KEEP | NPR colors pixel-matched to Madera screenshots |
| Plus-handle CSS (globals.css:356-402) | KEEP | Adapt for column-level controls |
| Param card CSS + typography (globals.css:442-468) | KEEP | 38px amber value matches Madera exactly |
| `addBox` / `addDrawer` / `addDoor` / `addSmallBore` (page.jsx:1722-1835) | KEEP (refactor) | These are sub-renderers; wire them into a universal column iterator |
| Scale-tween refs (cabinetScaleCurrentRef etc.) | KEEP | Useful for animated geometry commits |
| `defaultPoseFor` (page.jsx:1459) | KEEP | Camera fitting logic |

| Component | Status | Why |
|-----------|--------|-----|
| `buildDrawers` (page.jsx:1481) | DELETE | Template-specific, non-generalizable |
| `buildChest` (page.jsx:1536) | DELETE | Template-specific |
| `buildOpenCloset` (page.jsx:1583) | DELETE | Template-specific |
| `buildCloset` (page.jsx:1622) | DELETE | Template-specific |
| `buildSideTable` (page.jsx:1679) | DELETE | Template-specific |
| `buildTemplate` (page.jsx:1470) | DELETE | Replaced by universal column iterator |
| `getElevationBlocks` + all sub-builders (page.jsx:1946-2059+) | DELETE | Replaced by column-and-module tree component |
| `DEFAULT_LAYOUTS` (page.jsx:141) | DELETE | Replaced by starter JSON snapshots in new schema |
| `templates` array (page.jsx:22) | DELETE | Templates become starter `columns[]` JSON |
| `DesignPanel` with plus-handle drag (page.jsx:521-746) | REPLACE | New column-tree editor |
| `ElevationDiagram` (page.jsx:761-807) | REPLACE | New per-column module-row renderer |
| `estimateCabinetWidth` (page.jsx:947) | REPLACE | Width now read directly from `column.width` sum |
| cabinets[] schema with `template` key | REPLACE | New `columns[]/modules[]` schema |

---

## 2. Phased Migration Plan

### Phase M1 — Data Model Rewrite

**Goal**: Replace the `cabinets[]` / `DEFAULT_LAYOUTS` schema with the canonical `{columns, config}` Madera schema.

**What to create**:
```ts
// New state shape in Home component
interface Module {
  id: string;        // uuid
  type: "shelf" | "drawer" | "doors" | "left-door" | "right-door";
  height: number;    // meters
  drawerCount: number;
}

interface Column {
  id: string;        // uuid
  width: number;     // meters
  modules: Module[]; // bottom-to-top
}

interface CabinetConfig {
  depth: number;              // default: 0.45
  panelThickness: number;     // default: 0.018
  backPanelThickness: number; // default: 0.004
  frontReveal: number;
  sidePanelOverhang: number;
  frontClearance: number;
  pullHoleDiameter: number;
  pullHolePairGap: number;
  drawerSlidesReserve: number;
  minColumnWidth: number;
  maxColumnWidth: number;
  minModuleHeight: number;
  maxModuleHeight: number;
  minDrawerHeight: number;
  maxDrawerHeight: number;
  // ... remaining config keys
}

interface ProjectState {
  columns: Column[];
  config: CabinetConfig;
}
```

**Starter compositions** (replace DEFAULT_LAYOUTS):
```js
const STARTERS = {
  sideTable: {
    columns: [{ id: uuid(), width: 0.5, modules: [
      { id: uuid(), type: "doors", height: 0.5, drawerCount: 0 },
      { id: uuid(), type: "drawer", height: 0.3, drawerCount: 1 }
    ]}],
    config: DEFAULT_CONFIG
  },
  chest: {
    columns: [
      { id: uuid(), width: 0.4, modules: Array(5).fill(null).map(() => ({ type: "drawer", height: 0.17, drawerCount: 1 })) },
      { id: uuid(), width: 0.4, modules: Array(5).fill(null).map(() => ({ type: "drawer", height: 0.17, drawerCount: 1 })) }
    ],
    config: DEFAULT_CONFIG
  },
  // ... closet, double-closet
}
```

**Migration shim**: if existing localStorage state has `template` key, convert to nearest `columns[]` equivalent on load.

**Complexity**: Moderate. Pure state/schema refactor with no visual change in Phase M1 alone.

---

### Phase M2 — Module-Type Renderer

**Goal**: Replace the 5 template-specific builders with a single universal `buildColumns(group, columns, config, mode, openAmount)` function.

**Architecture**:
```js
function buildColumns(group, columns, config, mode, openAmount) {
  const totalWidth = columns.reduce((sum, col) => sum + col.width, 0);
  let cursorX = -totalWidth / 2;
  
  columns.forEach((column) => {
    const colGroup = new THREE.Group();
    colGroup.position.x = cursorX + column.width / 2;
    group.add(colGroup);
    
    // Outer carcass panels for this column
    renderColumnCarcass(colGroup, column, config, mode);
    
    // Per-module dispatch
    let moduleY = config.panelThickness; // bottom deck top surface
    column.modules.forEach((module) => {
      switch (module.type) {
        case "drawer":    renderDrawer(colGroup, module, column, config, mode, openAmount, moduleY); break;
        case "doors":     renderDoors(colGroup, module, column, config, mode, openAmount, moduleY); break;
        case "left-door": renderLeftDoor(colGroup, module, column, config, mode, openAmount, moduleY); break;
        case "right-door":renderRightDoor(colGroup, module, column, config, mode, openAmount, moduleY); break;
        case "shelf":     renderShelf(colGroup, module, column, config, mode, moduleY); break;
      }
      moduleY += module.height;
    });
    
    cursorX += column.width;
  });
}
```

Sub-renderers reuse `addBox`, `addDrawer`, `addDoor`, `addSmallBore` primitives already in the repo.

**Key geometry mapping** (from config):
- Column outer height = `columns.modules.reduce((s, m) => s + m.height, 0) + 2 * config.panelThickness`
- Drawer front height = `module.height - config.frontClearance * 2`
- Door pair: left panel at `column.width / 4` left of center, right panel at right, hinged at outer edges

**Complexity**: Moderate-to-complex. Requires mapping all 23 config keys to geometry formulas.

---

### Phase M3 — Schematic Elevation Editor v2

**Goal**: Replace `DesignPanel` + `ElevationDiagram` with a column-and-modules tree renderer.

**New component tree**:
```
<DesignPanel>
  <div class="elevation-outer">
    <button class="add-column-left">+</button>
    {columns.map((col, i) => (
      <ColumnEditor key={col.id} column={col} index={i} />
    ))}
    <button class="add-column-right">+</button>
  </div>
  {selectedModuleIds.length > 0
    ? <SelectionPanel ... />
    : <ParameterCards ... />
  }
</DesignPanel>

<ColumnEditor>
  <div class="column-resize-left" />           // vertical resize separator
  <div class="column-outline">
    <button class="add-module-top">+</button>  // top plus
    {column.modules.slice().reverse().map((mod, i) => (  // top-to-bottom visual
      <ModuleRow key={mod.id} module={mod} onClick={selectModule} />
      <div class="resize-boundary" />           // between each module
    ))}
  </div>
  <div class="column-resize-right" />          // vertical resize separator
  <button class="column-badge">{letter}</button> // A/B/C = remove column
  <span class="column-width">{col.width.toFixed(2)} m</span>
</ColumnEditor>
```

**Plus-handle CSS**: Existing `.plus-handle` CSS and amber styling reuse cleanly. New: `.column-badge` (letter circle = remove button), `.resize-boundary` (horizontal bar between modules), `.column-resize-sep` (vertical bar at column edges).

**Drag interactions**:
- Column resize separator: pointer drag → update `column.width`; clamp to `config.minColumnWidth` / `maxColumnWidth`
- Module resize boundary: pointer drag → redistribute heights between adjacent modules; clamp to `minModuleHeight`/`maxModuleHeight`
- Module row click: select module (show SelectionPanel)

**Complexity**: Complex. New component tree, new drag handlers for column/module resize.

---

### Phase M4 — Module Selection Edit Panel

**Goal**: When ≥1 module is selected, replace parameter cards with the Type/Width/Height/Delete form.

```jsx
function SelectionPanel({ selectedModules, columns, onTypeChange, onWidthChange, onHeightChange, onDelete }) {
  const allSameType = selectedModules.every(m => m.type === selectedModules[0].type);
  
  return (
    <div class="selection-panel">
      <span>{selectedModules.length} selected</span>
      <label>Type
        <select value={allSameType ? selectedModules[0].type : "multiple"} onChange={onTypeChange}>
          <option value="multiple">multiple</option>
          <option value="shelf">shelf</option>
          <option value="drawer">drawer</option>
          <option value="doors">doors</option>
          <option value="left-door">left-door</option>
          <option value="right-door">right-door</option>
        </select>
      </label>
      <label>Width <input type="number" step="0.01" /> m</label>
      <label>Height <input type="number" step="0.01" /> m</label>
      <button class="delete-module-btn" onClick={onDelete}>Delete module</button>
    </div>
  );
}
```

Click on module row → select (add to `selectedModuleIds`). Click blank area → deselect. Multi-select via shift-click (v2; defer to v1 if desired).

**Complexity**: Low-moderate. New form component wired to state.

---

### Phase M5 — Render Modes

**Goal**: Implement both Madera render modes with correct mode-switching.

Current repo already has `renderMode === "wire"` (amber `EdgesGeometry`) and `renderMode === "solid"` (NPR per-face). Gaps:

1. Rename "solid" → "lit-mesh" / "render-debug" to match Madera's aria-label.
2. Add "exploded" as an assembly mode separate from render mode.
3. Ensure background color switches correctly: lit-mesh → `#4b4648`, technical-outlines → `#120d0d`.
4. Wire toolbar buttons to exact aria-labels from the spec.
5. Add the 3-button assembly group (Normal / Open / Exploded) separate from the 2-button render mode group.

Current toolbar has a single "Open/close" toggle; Madera has three discrete assembly states. Current toolbar has Preview/Wireframe; Madera has the lit-mesh/technical-outlines pair.

**Complexity**: Low. CSS/state rename + toolbar restructure.

---

### Phase M6 — Three Assembly Modes

**Goal**: Implement Normal / Open / Exploded as three discrete states.

- **Normal** (`openAmount = 0`): all drawers/doors closed.
- **Open** (`openAmount = 1`): all drawers/doors at full travel.
- **Exploded** (`openAmount = 1` + per-role translation offsets): panels pull apart with gaps.

Current repo has Normal and Open (via `openCurrentRef`/`openTargetRef` tween). Exploded is new.

**Exploded implementation**:
```js
function applyExplodedOffset(group, config) {
  group.traverse((node) => {
    const u = node.userData;
    if (!u?.role) return;
    switch (u.role) {
      case "top-deck":     node.position.y += 0.15; break;
      case "bottom-deck":  node.position.y -= 0.05; break;
      case "back-panel":   node.position.z -= 0.18; break;
      case "vertical-side": node.position.x += u.side === "left" ? -0.12 : 0.12; break;
      // drawer/door fronts already handled by openAmount=1
    }
  });
}
```

Requires tagging each mesh with `userData.role` at build time in Phase M2.

**Complexity**: Low-moderate. Requires role-tagging in builder + offset function.

---

### Phase M7 — Cutlist v2

**Goal**: Derive `{Role, Orientation, W, H, T}` per panel from `columns[]/modules[]` + config geometry.

**Approach**: a pure function `deriveCutlist(columns, config) → Panel[]`.

Each column contributes:
- 2 × `vertical-side` (left/right): H = total column height, W = config.depth, T = config.panelThickness
- 1 × `horizontal-deck` (bottom): W = column.width - 2*T, D = config.depth
- 1 × `horizontal-deck` (top): same
- 1 × `back-panel`: W = column.width, H = total column height, T = config.backPanelThickness

Per module of type `drawer`:
- 1 × `drawer-front`: W = column.width - 2*T - config.frontReveal*2, H = module.height - config.frontClearance*2
- 2 × `drawer-side`
- 1 × `drawer-back`
- 1 × `drawer-bottom`

Per module of type `doors`:
- 2 × `door-front` (left-panel, right-panel)

Per module of type `shelf`:
- 1 × `horizontal-deck` (the shelf panel itself)

**Machining ops**: derive from panel roles using known operations per role (rail-cut for drawer-side/back, drill for pull holes, rebate for back-panel groove, line-bore for shelf pins).

**Complexity**: Complex. Requires precise geometry formulas from all 23 config keys.

---

### Phase M8 — Project Chrome

**Goal**: Add title-pill rename, project menu, Design/Cutlist tab pair matching Madera chrome.

**What to add**:
1. `⋮` Project menu button in title pill (private/edit view only).
2. Project menu dropdown: `Change name | Export | Duplicate | Delete`.
3. `Export` action: serialize `{columns, config}` to `.madera`-format JSON wrapper (Yjs optional; plain JSON suffices for v1).
4. Title click/rename: inline-edit on the title pill text.
5. Separate Design/Cutlist tab pair from the title pill (currently in same pill in our repo; Madera has them as a separate segment control).
6. Toolbar restructure: 3+2 button groups with correct aria-labels.
7. `Publish` button (in place of current wireframe mode icon-button).

**Complexity**: Low-moderate. UI chrome; no new data structures.

---

### Phase M9 — Persistence + Publish (optional)

**Goal**: State survives refresh; projects shareable.

**Minimum viable**:
- `localStorage` serialization of `{columns, config}` as JSON. Auto-save on every state change.
- URL fragment encoding: `#state=<base64(JSON)>` for sharable read-only links. No server required.

**Full Madera parity** (requires server):
- Yjs + WebSocket provider for CRDT state.
- `/project/<uuid>` private routes.
- `/p/<short-id>` public read-only routes.
- Server-side Publish flow.

**Complexity**: Fragment-only = low. Full server = high. Scope decision for user.

---

## 3. What Survives from Current Repo

| File | Component | What Survives |
|------|-----------|--------------|
| app/page.jsx:79-139 | palette, LIT_COLORS, SHADOW_COLORS, getFaceMaterials | Entire NPR palette system |
| app/page.jsx:1011-1212 | ThreeCabinet scene setup + animate loop | Everything: renderer, camera, lights, OrbitControls, tween machinery |
| app/page.jsx:1446-1457 | `applyOpenAmount` | Verbatim |
| app/page.jsx:1459-1468 | `defaultPoseFor` | Verbatim (update to use column width sum) |
| app/page.jsx:1722-1835 | `addBox`, `addDrawer`, `addDoor`, `addDoorPair`, `addSmallBore` | Primitive renderers, reused in M2 module sub-renderers |
| app/page.jsx:1880-1923 | `createDotGrid`, `createShadowPlane` | Verbatim |
| app/page.jsx:394-519 | `AxisGizmo` | Verbatim |
| app/globals.css | `.title-pill`, `.segment`, `.tool-strip`, `.icon-button` | Verbatim |
| app/globals.css | `.plus-handle`, `.plus-handle.is-dragging`, `.is-armed` | Reuse with structural adjustments |
| app/globals.css | `.param-card`, `.param-card strong` (38px amber value) | Verbatim |
| app/globals.css | `.elevation-block` amber fill/outline colors | Extend for new module types |
| app/globals.css | `.elev-caption-badge` | Verbatim (column letter badge) |
| app/globals.css | All hover/transition/focus-ring rules | Verbatim |

---

## 4. What Gets Deleted

| Component | Location | Replacement |
|-----------|----------|------------|
| `buildDrawers` | page.jsx:1481-1534 | `buildColumns` universal iterator (M2) |
| `buildChest` | page.jsx:1536-1581 | same |
| `buildOpenCloset` | page.jsx:1583-1620 | same |
| `buildCloset` | page.jsx:1622-1677 | same |
| `buildSideTable` | page.jsx:1679-1720 | same |
| `buildTemplate` dispatcher | page.jsx:1470-1479 | same |
| `getElevationBlocks` | page.jsx:1946-2023 | Column-tree elevation component (M3) |
| `getSideTableBlocks` | page.jsx:2039+ | same |
| `getChestBlocks` | nearby | same |
| `getOpenClosetBlocks` | nearby | same |
| `getClosetBlocks` | nearby | same |
| `scaleHorizontalAroundCenter` | nearby | same |
| `DEFAULT_LAYOUTS` | page.jsx:141-147 | `STARTERS` JSON snapshots in new schema |
| `templates` array | page.jsx:22-28 | Starter compositions |
| `DesignPanel` (current) | page.jsx:521-746 | New column-tree DesignPanel (M3) |
| `ElevationDiagram` | page.jsx:761-807 | Column-tree elevation (M3) |
| `estimateCabinetWidth` | page.jsx:947-967 | Width from `columns[].width` sum |
| `cabinets[]` state with `template` | page.jsx:153-155 | `{columns, config}` state |
| `setActiveTemplate` | page.jsx:181 | Replaced by starter selector |
| `updateLayout` (patch-based) | page.jsx:191 | Column/module-level mutations |
| `insertCabinet` / `removeActive` | page.jsx:199-221 | `insertColumn` / `removeColumn` |

---

## 5. Risk Register

| Risk | Severity | Mitigation |
|------|----------|-----------|
| **Geometry formula accuracy** — deriving exact panel sizes from all 23 config keys requires careful measurement against Madera's cutlist output | High | Start from observed Side Table cutlist (RAW_FINDINGS §7) to back-calculate formulas; validate against the exported `.madera` cutlist for the same project |
| **Yjs bundle size** — `yjs` npm package is ~50kB gzipped; adds to Next.js bundle | Medium | Use localStorage JSON serialization for v1 (Phase M9 minimum viable); add Yjs only when real-time collaboration or undo/redo are required |
| **Schema migration** — any existing persisted projects (localStorage) use old `{cols, rows, template}` shape | Low-medium | Write a migration shim that converts old shape to nearest starter composition on load; delete migration shim after a single release cycle |
| **Full visual rewrite scope** — Phases M1-M4 collectively touch almost every component | High | Execute phases sequentially, keep the old builders running in parallel until M2 is proven correct, then delete |
| **Module resize drag feel** — pixel:meter ratio and snap behavior for column/module resize is unconfirmed (RAW_FINDINGS §13 open question 2) | Medium | Implement with configurable scale factor; probe live app or user-test to calibrate |
| **cutlist machining ops** — full column list unknown (screenshot cropped) | Low | Use observed operations (rail-cut, drill, rebate, line-bore, mill) as baseline; flag in UI that machining ops are approximate |
| **left-door / right-door 3D geometry** — not directly tested in screenshots | Low | Implement as single-panel variant of `addDoor`; hinged at left edge vs right edge |
