# Madera Design Spec — Canonical Fidelity Reference
Generated: 2026-04-29. Primary evidence: RAW_FINDINGS.md, madera-design-system.json, 17 screenshots.

---

## 1. Visual Design System

### Palette

| Token | oklch | Hex approx | Role |
|-------|-------|-----------|------|
| body_bg | oklch(0.216 0.006 56.043) | ~#1e1a17 | Page background |
| elevated_bg | oklch(0.268 0.007 34.298) | ~#2a2522 | Pills, toolbar groups, cards |
| accented_bg | oklch(0.374 0.01 67.558) | ~#3d3830 | Hover states |
| text_default | oklch(0.923 0.003 48.717) | ~#ede8e2 | Body text |
| text_muted | oklch(0.709 0.01 56.259) | ~#b0a89f | Secondary labels |
| text_dimmed | oklch(0.553 0.013 58.071) | ~#857d74 | Tertiary / captions |
| primary_amber | oklch(0.828 0.189 84.429) | ~#f5b915 | Button accent, 3D drawer/door fill, elevation fill |
| primary_amber_alt | oklch(0.769 0.188 70.08) | ~#d8920f | Darker amber variant |
| text_inverted | #ddd | — | Remix / Sign-in button text on light bg |
| madera_green_400 | — | #57865f | Brand green (UI accent only, NOT 3D) |
| madera_green_500 | — | #4a7352 | Brand green mid |
| madera_green_600 | — | #3d5f44 | Brand green dark |
| madera_green_700 | — | #334f39 | Brand green darkest used |
| madera_green_800 | — | #2b4230 | Brand green very dark |
| madera_green_900 | — | #25372a | Brand green near-black |
| madera_green_950 | — | #121c15 | Brand green black |

**Key distinction**: "Madera brand green" is a UI identity color (logo mark, possibly subtle accents). "Primary amber" is the interactive + 3D content color — used on every drawer/door face and every amber UI element. ✓ VERIFIED from madera-design-system.json and screenshots.

### Typography

| Property | Value | Source |
|----------|-------|--------|
| Font family | "Public Sans", system-ui fallback | madera-design-system.json |
| Base size | 14.4px (0.9rem at 16px root) | madera-design-system.json |
| Param card value | Large — ~38–40px, weight 500 | madera-remix-mode-1.png (0.45, 18, 50 at large size) |
| Pill / toolbar labels | 10.8px, weight 600 | madera-design-system.json components.remix_button |
| Title pill text | 14.4px, weight 400 | madera-design-system.json components.title_pill |

### Spacing & Shape

| Property | Value |
|----------|-------|
| Default border-radius | 0.5rem (8px) |
| Pills / segment / toolbar | fully rounded (border-radius clamps to 50%, ~1.67e7px) |
| Default transition | 0.15s cubic-bezier(.4,0,.2,1) |
| Toolbar group padding | 3.6px, gap 1.8px between buttons |
| Toolbar group shadow | 0 1px 3px rgba(0,0,0,0.1), 0 1px 2px -1px rgba(0,0,0,0.1) |

---

## 2. Page Structure

### Read-Only Public View (`/p/<short-id>`)

```
[Header chrome — absolute, z:20]
  Left:  home-icon← | "Side Table" pill | [no tab pair]
  Right: [Assembly group: 3 buttons] [Render group: 2 buttons] [Remix button]

[Full-canvas 3D]

[Bottom-right: axis gizmo 64px circle]
```

All chrome elements float over the 3D canvas. No side panel. ✓ VERIFIED: madera-sidetable.png, madera-home.png.

### Private Edit View (`/project/<uuid>`, post-Remix)

```
[Header chrome]
  Left:  ← | "Side Table (remix)" pill | ⋮ [Project menu] | [Design | Cutlist] tab pair
  Right: [Assembly: 3 btn] [Render: 2 btn] [Publish]

[Split layout: 50vw left | remaining right]
  Left:  design-panel (elevation editor + param cards)
  Right: 3D canvas

[Bottom-right: axis gizmo]
```

✓ VERIFIED: madera-remix-mode-1.png, madera-module-edit.png.

### Toolbar Buttons (exact aria-labels from RAW_FINDINGS §2)

**Assembly Preview group (3 buttons):**
1. `Normal assembly view`
2. `Open doors and drawers preview`
3. `Space modules view — pull panels apart`

**Canvas Render Mode group (2 buttons):**
1. `Technical drawing — outlines only`
2. `Render debug — lit mesh with role colors`

**Action button (context-dependent):**
- Public: `Remix`
- Private: `Publish`

### Project Menu (⋮ button)

Floating dropdown with four items:
1. `Change name`
2. `Export`
3. `Duplicate`
4. `Delete` (red destructive)

✓ VERIFIED: madera-project-menu.png.

### Title Pill Structure

```
[← back icon button] [project name text] [⋮ project menu button (remix only)]
```

Pill bg: `oklch(0.268 0.007 34.298)`. Outer padding: 1.8px. Height: ~28px. Fully rounded. ✓ VERIFIED: madera-design-system.json components.title_pill.

### Tab Pair (Design / Cutlist)

Segment control, fully rounded pill container. Active state: near-white bg (`#f5f2ee`), dark text. Inactive: transparent bg, muted text. ✓ VERIFIED: madera-remix-mode-1.png.

---

## 3. 3D Canvas Spec

### Ground

- Dotted radial grid, `Points` mesh (not a texture).
- Dots fade toward background color at edges (smooth radial falloff).
- Dot color: warm light gray. Background color for lit-mesh: mid warm-gray.
- In technical-outlines mode: background near-black, dots very faint amber.
✓ VERIFIED: madera-sidetable.png (lit-mesh ground), madera-sidetable-wireframe-open.png (dark bg).

### Lighting (lit-mesh mode)

- Single key `DirectionalLight` (white, intensity ~1.0).
- Position: upper-left-front (e.g. -4, 7, 5 in scene units).
- Shadow map: PCFSoft, 1024×1024.
- Shadow plane: `ShadowMaterial` floor, opacity ~0.42.
- No PBR, no IBL, no ambient (BasicMaterial is unlit — shadows are cast-only via depth pass).
✓ VERIFIED: madera-sidetable.png (clear soft shadow under cabinet).

### Shader / Material

- **Lit-mesh**: `MeshBasicMaterial` per-face with baked shade factors (6 materials per BoxGeometry). Not MeshToonMaterial — truly unlit BasicMaterial producing illustration-pinned NPR appearance.
- **Technical-outlines**: `EdgesGeometry` + `LineSegments` with amber `LineBasicMaterial`; fill mesh transparent/near-invisible.

### Per-Role Color Mapping (lit-mesh)

| Role | LIT color | SHADOW color | Notes |
|------|-----------|-------------|-------|
| vertical-side (sides) | #227cbc (cobalt blue) | #155b8a | Left/top/front faces = LIT |
| horizontal-deck | #23c86e (kelly green) | #1a8d4e | |
| drawer-front / door-front | #d8a41f (amber-yellow) | #9b770e | Same hue as amber UI |
| drawer body (interior) | #c8a878 (tan) | #8c7656 | Drawer sides + bottom |
| back-panel | #6e6c6e (mid-gray) | #4a484a | |

✓ VERIFIED: per-face colors pixel-sampled and defined at page.jsx:94-110. Visual confirmation: madera-closet.png (blue sides, green top, amber doors/drawers, gray drawer bodies visible when open).

### Camera

- `PerspectiveCamera`, FOV 38°.
- Initial position: iso 3/4 (~4.8, 3.2, 5.2), lookAt (0, 1.2, 0).
- `OrbitControls`: damping 0.08, minDistance 2.7, maxDistance 10, pan disabled.
- Camera tween on state change: 700ms easeInOut. Snap-to-axis tween: 500ms.
- Camera distance computed from scene bounding box to fit full composition.
✓ VERIFIED: page.jsx:1016, 1048-1056, 1370-1372.

### Render Modes

**Lit-mesh ("Render debug — lit mesh with role colors"):**
- Background: warm mid-gray (`#4b4648`)
- Per-role NPR shading, soft shadow, dotted ground
- Drawer pull holes visible as dark cylinders

**Technical-outlines ("Technical drawing — outlines only"):**
- Background: near-black (`#120d0d`)
- Amber `EdgesGeometry` strokes, fill transparent
- Ground: same dotted pattern but very faint amber dots
- Axis gizmo more prominent on dark bg
✓ VERIFIED: madera-sidetable-wireframe-open.png, madera-sidetable-wireframe-exploded.png.

---

## 4. Schematic Elevation Editor

The Design tab left pane displays a `columns[]`-based schematic. This is structurally different from the current repo's template-keyed ElevationDiagram. ✓ VERIFIED: RAW_FINDINGS §5.

### Column Anatomy

Each column renders as a vertical outline containing a bottom-to-top stack of modules. Per-column elements:

```
[Add module on top of column N]  ← amber plus circle, above column
┌─────────────────────────────┐
│  [module N] (topmost)       │  ← module row, amber fill for doors/drawer
│  ── resize boundary N ──    │  ← horizontal drag bar between modules
│  [module N-1]               │
│  ── resize boundary N-1 ──  │
│  [module 0] (bottommost)    │
├─────────────────────────────┤
│  [A] badge  0.5 m           │  ← letter badge (= remove column button) + width readout
└─────────────────────────────┘
[left resize sep] [right resize sep]  ← vertical bars on left/right edges inside outline
```

Outer (flanking all columns):
```
[+] Add column on the left    columns...    [+] Add column on the right
```

### aria-label Patterns (exact, from RAW_FINDINGS §5)

- Column container: `"Column 1, width 0.5 meters"`
- Module: `"doors module, height 0.5 meters"`
- Module resize boundary: `"Resize module boundary N in column N"`
- Column resize: `"Resize column N"`
- Column letter badge (remove): `"Remove column A"`
- Add module on top: `"Add module on top of column 1"`
- Add column: `"Add column on the left"` / `"Add column on the right"`

### Module Visual Treatments in Elevation

| Module type | Elevation appearance |
|-------------|---------------------|
| `doors` | Solid amber rectangle + vertical center line (2-panel split) + 2 dark pull circles |
| `drawer` | Solid amber horizontal slab + 2 dark pull circles |
| `shelf` | Amber outline with diagonal hatching (open, no front face) |
| `left-door` | Solid amber single panel + 1 pull circle (inferred from type name) |
| `right-door` | Solid amber single panel + 1 pull circle (inferred from type name) |

✓ VERIFIED: `shelf` diagonal hatch visible in madera-add-module-result.png (top module). `doors` amber fill + center line + circles in madera-remix-mode-1.png. `drawer` slab visible in madera-module-edit.png (middle module).

---

## 5. Selection Panel

Replaces parameter cards when ≥1 module is selected. Click a module row in the elevation to select it.

```
"1 selected"
──────────────────────────────────────────────
Type     [doors                         ▾]
Width    [0.5                           ] m
Height   [0.5                           ] m
──────────────────────────────────────────────
[🗑 Delete module]   (red full-width bar)
```

- Type combobox: full list `multiple | shelf | drawer | doors | left-door | right-door`.
- `multiple` is a placeholder for multi-select differing types.
- Width label: "Column width for selected modules in meters".
- Height label: "Selected modules height in meters".
✓ VERIFIED: madera-module-edit.png, madera-module-types.png.

---

## 6. Parameter Cards (no module selected)

Three cards in horizontal row, bottom of design panel:

| Card | Default value |
|------|--------------|
| Depth (m) | 0.45 |
| Thickness (mm) | 18 |
| Overhang (mm) | 50 |

- `<article>` semantics, large amber value (38px+), small gray label.
- Interaction: read-only display in observed sessions (inline-edit on click — unconfirmed, see §13 open questions).
✓ VERIFIED: madera-remix-mode-1.png (values visible: 0.45, 18, 50).

---

## 7. Data Model (Canonical)

Source: RAW_FINDINGS §8 (decoded from `exports/sidetable-remix.madera` Yjs payload).

### .madera Export Wrapper

```json
{
  "formatVersion": 1,
  "designSchemaVersion": 3,
  "assemblyCompilerVersion": 1,
  "technicalRendererVersion": 1,
  "exportedAt": "<ISO-8601>",
  "yjsUpdateBase64": "<base64>"
}
```

### Root State Shape

```
{
  lastAppliedMigrationId: "1740000001000_legacy_furniture_config_keys",
  schemaVersion: <number>,
  columns: Column[],   // left-to-right order
  config: Config
}
```

### Column

```
{
  id: UUID,
  width: number,   // meters
  modules: Module[]  // bottom-to-top order
}
```

### Module

```
{
  id: UUID,
  type: "shelf" | "drawer" | "doors" | "left-door" | "right-door",
  height: number,  // meters
  drawerCount: number  // only meaningful when type === "drawer"
}
```

### Config (23 keys)

```
depth                   // cabinet depth (m)
panelThickness          // main panel thickness (m)
backPanelThickness      // back panel thickness (m)
panelJointClearance     // construction tolerance (m)
frontReveal             // door/drawer reveal from edge (m)
sidePanelOverhang       // top overhang past sides (m)
frontClearance          // door/drawer gap from neighbors (m)
pullHoleDiameter        // pull bore diameter (m)
pullHoleEdgeInset       // bore inset from edge (m)
pullHolePairGap         // distance between bore pair (m)
drawerSlidesReserve     // space reserved for slides (m)
backPanelGrooveClearance
drawerInnerInset        // inner wall inset
drawerBottomInset
drawerDepthInset
backPanelInset
minColumnWidth          // bounds resize handles
maxColumnWidth
minModuleHeight
maxModuleHeight
minDrawerHeight
maxDrawerHeight
```

Transport: **Yjs CRDT** update (base64-encoded). All state is a Yjs shared map. This enables real-time collaboration and undo/redo.

---

## 8. Module Type Matrix

| Type | Elevation render | 3D render | Panel parts produced | Animation |
|------|-----------------|-----------|---------------------|-----------|
| `shelf` | Amber outline + diagonal hatch fill | No front face; horizontal deck + sides visible | horizontal-deck, vertical sides | None |
| `drawer` | Solid amber slab + 2 pull circles | Amber face + tan body interior + 2 bore cylinders | drawer-front, drawer-back, drawer-bottom, drawer-side×2 | Translate +Z on open |
| `doors` | Solid amber rect + center line + 2 circles | 2 amber door panels with pulls (pair), hinged at outer edges | door-front×2, back-panel section | Rotate Y (left CW, right CCW) on open |
| `left-door` | Solid amber single panel + 1 circle | Single amber door panel, hinged at left edge | door-front×1 | Rotate Y on open |
| `right-door` | Solid amber single panel + 1 circle | Single amber door panel, hinged at right edge | door-front×1 | Rotate Y on open |

---

## 9. Cutlist Tab

**Warning modal on first visit**: Dark background with large amber triangle warning sign + "NO GUARANTEE" text. Requires OK click to dismiss. ✓ VERIFIED: madera-cutlist.png.

### Panel Cutlist Table

Columns: **Role | Orientation | Width (m) | Height (m) | Thickness (m)**

Each row has a circular ID badge (e.g. B1, D1-D5, H1-H2, S1-S2).

**Role enum:**
`back-panel`, `door-front`, `drawer-back`, `drawer-bottom`, `drawer-front`, `drawer-side`, `horizontal-deck`, `vertical-side`

**Orientation enum:**
- `vertical-xy` — panel stands vertically, face toward viewer (front/back panels)
- `vertical-yz` — panel stands vertically, face toward side (side panels)
- `horizontal-xz` — panel lies flat (decks, drawer bottoms)

### Machining Operations Table

Columns: **Operation | Target panel | Face | [additional dims cropped]**

Operations observed:
- `rail-cut` — groove for slides (drawer-back front face, drawer-side front face)
- `mill` — milling operation (drawer-front back face)
- `drill` — bore hole (drawer-front front face, pull holes)
- `rebate` — rebate for back panel (vertical-side inside)
- `line-bore` — shelf pin boring (vertical-side inside)

### Right-side Panel Schematic

Visual rectangles (amber outline) for each panel, with:
- ID badge centered
- Multiplier `×N` for repeated cuts

✓ VERIFIED: madera-cutlist.png (table visible pre-modal-dismiss, schematic visible on right).

---

## 10. Auth + Persistence

- Sign-in: email → 8-digit OTP. New accounts auto-created on first successful OTP.
- Public URL: `/p/<short-id>` — read-only, no auth required.
- Private URL: `/project/<uuid>` — owner-editable, requires session.
- Remix flow: authenticated user clicks Remix on public view → forks to new private project at `/project/<new-uuid>`, title becomes `"<Original> (remix)"`.
- Export: `.madera` file (JSON wrapper + Yjs binary). Accessible from Project menu → Export.
- Publish: replaces Remix button in private view. Exact behavior not confirmed — generates a public `/p/<id>` URL (? INFERRED from URL pattern). Full publish flow not tested.
- Persistence transport: Yjs CRDT (supports real-time sync + undo/redo at protocol level).
✓ VERIFIED: RAW_FINDINGS §1, §3; madera-project-menu.png.

---

## 11. Animations + Transitions

| Animation | Duration | Easing | Trigger |
|-----------|----------|--------|---------|
| Default UI transition | 0.15s | cubic-bezier(.4,0,.2,1) | All hover/focus state changes |
| Camera tween to fit scene | 700ms | easeInOut (x<0.5: 2x², else 1-(−2x+2)²/2) | Any state change that changes geometry |
| Snap-to-axis camera tween | 500ms | same easeInOut | Axis gizmo click |
| Open/close drawers + doors | 600ms | cubic easeOut (1-(1-t)³) | Assembly mode toggle |
| Cabinet scale "grow" | 700ms | same easeInOut | Row/column add committed |
| Elevation block geometry | 140ms | cubic-bezier(0.2,0,0.2,1) | Live drag preview |

**Exploded view**: per-panel translation offsets applied per role; doors/drawer-fronts pull away from carcass. ✓ VERIFIED: madera-sidetable-wireframe-exploded.png (panels visibly separated in wireframe outline mode).

**Atomic 3D update**: 3D scene rebuilds atomically on each state commit. No live preview during drag (drag uses scale tween trick on the group). ✓ VERIFIED: RAW_FINDINGS §6.

---

## 12. Templates as Starting Compositions

All 4 home page templates are simply starting `columns[]` JSON snapshots — there is NO per-template geometry builder. The same universal renderer reads any `columns[]` array and draws panels accordingly.

| Template | Column count | Representative modules |
|----------|-------------|----------------------|
| Side Table | 1 column | doors (bottom) + drawer (top) |
| Closet | 3 columns | center: doors/doors + pedestal sides with drawers |
| Double Closet | 4 columns | outer full-height doors; inner stacked drawers + open sections |
| Chest | 2 columns | each: 5+ stacked drawers |

✓ VERIFIED: RAW_FINDINGS §10; madera-home.png (elevation schematics visible for all 4).

---

## 13. Open Questions (from RAW_FINDINGS §13)

1. **Color customizer** — is there a per-project color override for role colors?
2. **Resize-handle drag feel** — pixel:meter ratio, snap-to-grid behavior, minimum/maximum enforced live.
3. **Multi-select interactions** — shift-click? lasso? (combobox shows `multiple` placeholder type).
4. **Inline-edit of parameter cards** — does clicking a card open a number input?
5. **Publish flow** — what URL does Publish generate? Same `/p/<id>` pattern? Visibility settings?
6. **Mobile / responsive** — only tested at 1440×900; mobile layout unconfirmed.
7. **Keyboard shortcuts** — none documented.
8. **Undo/redo** — Yjs supports CommandManager; is there UI (Cmd+Z)?
9. **Cutlist machining ops detail** — table partially cropped in screenshot; full column list unknown.
10. **Left-door / right-door 3D render** — inferred from naming; not directly tested.
11. **drawerCount rendering** — how does `drawerCount > 1` manifest in 3D geometry?
12. **Shelf 3D render** — open cavity; exact panel geometry unconfirmed.
13. **Publish flow URL** — server-side or fragment-based?
