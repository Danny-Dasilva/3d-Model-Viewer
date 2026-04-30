# Madera reverse-engineering — raw findings (live app captures, 2026-04-29)

Direct evidence from https://madera.app via Playwright. Ground-truth notes for the synthesis worker.

## 1. Auth

- Public landing at `/` shows 4 example projects (Closet, Double Closet, Chest, Side Table). No auth.
- Public read-only project URL pattern: `/p/<short-id>` (e.g. `/p/a9urxqjgj4ellf2`). No auth.
- Private (owner) URL pattern: `/project/<uuid>`. Requires email sign-in.
- Sign-in is **email + 8-digit one-time code**. New accounts auto-created. Two-step modal: "Sign in with email" → "Enter your code".
- Clicking "Remix" on a public project AS AN AUTHENTICATED USER forks it into a new private project at `/project/<new-uuid>` with title `"<Original> (remix)"`.
- Test account used: `heliothryxaurita@gmail.com` (provided by user).

## 2. Top-level chrome (read-only public view)

- Title pill, top-left: home-icon link + project name (e.g. "Side Table").
- Top-right toolbar (refs from snapshot):
  - Group "Assembly preview" (3 buttons): `Normal assembly view` / `Open doors and drawers preview` / `Space modules view — pull panels apart`.
  - Group "Canvas render mode" (2 buttons): `Technical drawing — outlines only` / `Render debug — lit mesh with role colors`.
  - `Remix` button.
- Bottom-right: rotating axis gizmo (3 colored balls + linkage lines, looks like blue/green/red on axis tips with a center sphere).

## 3. Top-level chrome (remix / private edit view)

Adds vs read-only:
- Title pill: `<name> (remix)` heading + `⋮` "Project menu" button.
- Tab pair next to title: `Design` / `Cutlist`.
- Right side: same 3+2 toolbar groups + `Publish` button (replaces Remix).
- Layout switches to **split**: left half is the design panel (elevation editor), right half is the 3D canvas.
- Bottom of left half: parameter cards strip (Depth m / Thickness mm / Overhang mm).

Project menu options: `Change name` / `Export` / `Duplicate` / `Delete` (red).

## 4. Render modes — visual specs

### Lit-mesh ("Render debug" — DEFAULT)

- Background: warm mid-gray dotted plane.
- Toon shader: solid cel bands. No PBR / no specular.
- Per-role palette (sampled from screenshots):
  - **Sides / verticals**: bright cobalt-blue (~#1c8ad9 or similar — cel-shaded with one shadow band).
  - **Decks / horizontals**: kelly-green (~#3cb24a, cel-shaded).
  - **Drawer fronts / door fronts**: amber-yellow (~#f5b915, ~#f5c623, cel-shaded).
  - **Drawer body interior** (sides + bottom): light gray (~#c4c4c4).
  - **Top edge / accent on sides**: a slim dark-blue band along the top edge.
- Drawer pull holes: visible as small dark circles (2 per drawer).
- Door pull holes: 1 per door.
- Ground: dotted radial grid that fades at the edges.

### Technical-outlines (wireframe)

- Background: very dark warm-near-black.
- Edges: amber line strokes only, no fill, no shading.
- Ground: same dotted radial pattern but rendered in faint amber.
- Axis gizmo bottom-right is more visible against the dark bg.

## 5. Edit UI — Design tab

Left pane: **schematic elevation editor**. Built bottom-up from a `columns[]` array. Each column has:
- A vertical stack of **modules** (drawer / doors / shelf / left-door / right-door).
- A **horizontal resize separator** between adjacent modules (`button "Resize module boundary N in column 1"` — small horizontal bar).
- A **plus handle on top** of each column (`button "Add module on top of column 1"`).
- A **vertical resize separator on its left and right sides** (`separator "Resize column 1"` — small vertical bar inside the column outline at left/right edges).
- A **letter badge** below the column (`button "Remove column A"` — the badge IS the remove button) showing `A`/`B`/`C`/etc.
- A **width readout** below the badge (e.g. `0.5 m`).

Outer (across all columns):
- `button "Add column on the left"` + `button "Add column on the right"` plus handles at the leftmost / rightmost edges.

Visible cell typography (from accessibility tree):
- Column container `aria-label="Column 1, width 0.5 meters"`.
- Module aria-label: `<type> module, height <X> meters` (e.g. `doors module, height 0.5 meters`).
- Resize boundaries `Resize module boundary N in column N` and `Resize column N`.

### Module type palette (from the type combobox)

`multiple` (placeholder for multi-select differing types) / `shelf` / `drawer` / `doors` / `left-door` / `right-door`.

### Module visual treatments in elevation diagram

- **doors**: solid amber rectangle with vertical line down the middle (2-panel split) + 2 small dark circles (door pulls).
- **drawer**: solid amber horizontal slab + 2 small dark circles (drawer pull pair).
- **shelf**: amber outline with hatched/diagonal-stripe overlay (open compartment, no front face).
- **left-door** / **right-door**: solid amber single panel + 1 dark circle (single pull). (Inferred from naming — not directly tested.)

### Selection panel (replaces parameter cards when 1+ modules selected)

Header: `<N> selected`. Form:
- **Type**: combobox (full type list above).
- **Width**: textbox `Column width for selected modules in meters` (m suffix).
- **Height**: textbox `Selected modules height in meters` (m suffix).
- **Delete module**: red bottom-bar button (with trash icon).

### Parameter cards (visible when no module selected)

Three cards in a horizontal row:
- `Depth (m)` — value `0.45`.
- `Thickness (mm)` — value `18`.
- `Overhang (mm)` — value `50`.

Card styling: `<article>` element, large value typography. Static-looking but the underlying state is project config (see schema, §8). **No stepper UI** — values are read-only here (probably an inline-edit on click, but I didn't trip that interaction — confirm via additional probing or by reading the JS).

## 6. 3D canvas (right pane in remix; full canvas in read-only)

The 3D canvas mirrors the columns/modules state. It:
- Updates atomically when a column is added or a module is added (no live preview during drag of resize handles tested yet).
- Camera position changes with the composition's bounding box.
- Three assembly modes (Normal closed / Open / Exploded) animate the scene; Exploded pulls panels apart with gaps.

## 7. Cutlist tab

- Warning modal on first visit: "NO GUARANTEE … work in progress … verify before manufacturing".
- **Panel cutlist** table — every wood part as a row:
  - Columns: Role / Orientation / Width / Height / Thickness (all in meters).
  - Each row has a circular ID badge (B1, B2, B3, O1, O2, D1-D5, H1, H2, H3, S1, S2 for the default Side Table).
  - Roles observed: `back-panel`, `door-front`, `drawer-back`, `drawer-bottom`, `drawer-front`, `drawer-side`, `horizontal-deck`, `vertical-side`.
  - Orientations: `vertical-xy`, `vertical-yz`, `horizontal-xz`.
- **Machining operations** table below: operation type (`rail-cut`), Target panel, Face (`front` / `back`), and additional dims columns (cropped in screenshot).
- Right side: visual schematic of each panel (rectangles outlined in amber) with the ID badge + multiplier `×N`.

## 8. Canonical state schema (decoded from `.madera` export)

`.madera` export is JSON wrapping a base64-encoded **Yjs CRDT update**:

```json
{
  "formatVersion": 1,
  "designSchemaVersion": 3,
  "assemblyCompilerVersion": 1,
  "technicalRendererVersion": 1,
  "exportedAt": "2026-04-29T21:40:02.887Z",
  "yjsUpdateBase64": "<base64 yjs binary>"
}
```

Yjs payload contains a single root map (likely `furniture`) with these keys (extracted directly from binary string table):

### Top-level state

- `lastAppliedMigrationId`: e.g. `1740000001000_legacy_furniture_config_keys`
- `schemaVersion`
- `columns`: array of column maps (in left-to-right order)
- `config`: map of project-wide cabinet construction parameters

### Per-column

- `id`: UUID
- `width`: number, meters
- `modules`: array of module maps (in bottom-to-top order)

### Per-module

- `id`: UUID
- `type`: one of `shelf`, `drawer`, `doors`, `left-door`, `right-door`
- `height`: number, meters
- `drawerCount`: number (only meaningful for `type === "drawer"`)

### `config` object (project-wide)

```
depth, panelThickness, backPanelThickness, panelJointClearance,
frontReveal, sidePanelOverhang, frontClearance,
pullHoleDiameter, pullHoleEdgeInset, pullHolePairGap,
drawerSlidesReserve, backPanelGrooveClearance,
drawerInnerInset, drawerBottomInset, drawerDepthInset, backPanelInset,
minColumnWidth, maxColumnWidth,
minModuleHeight, maxModuleHeight,
minDrawerHeight, maxDrawerHeight
```

Most are construction tolerances (millimeters / meters, units inferred per name). The min/max values bound the resize handles in the editor.

## 9. Design system tokens (from getComputedStyle on root)

Saved in full at `madera-design-system.json`. Key tokens:

- Font: `"Public Sans"` (Google font), default sans-serif fallback.
- Text base size: 14.4px.
- Body bg: `oklch(0.216 0.006 56.043)` (dark warm-neutral).
- Elevated bg (pills, cards): `oklch(0.268 0.007 34.298)`.
- Accented bg (hover): `oklch(0.374 0.01 67.558)`.
- Text default: `oklch(0.923 0.003 48.717)`.
- Text muted: `oklch(0.709 0.01 56.259)`.
- Text dimmed: `oklch(0.553 0.013 58.071)`.
- Primary amber: `oklch(0.828 0.189 84.429)`.
- Madera brand green family: `#57865f` / `#4a7352` / `#3d5f44` / `#334f39` / `#2b4230` / `#25372a` / `#121c15`.
- Pills: fully rounded (border-radius `1.67e7px` clamps to circle).
- Default radius: `0.5rem`.
- Default transition: `0.15s cubic-bezier(.4,0,.2,1)`.
- Tailwind v4 + Nuxt UI tokens (oklch palette).
- Inverted bg accent (used for Remix/Sign-in primary buttons): `#ddd` light bg with dark inverted text — bright contrast pop.

## 10. Templates as starting compositions (not bespoke geometry)

Every template visible on the home page is **just a starting `columns[]` snapshot**:

- **Side Table**: 1 column, modules bottom-to-top: doors / drawer (default seed had 1 of each).
- **Closet**: 3 columns. Center column tall with stacked sections (doors over doors plus a top section). Side columns shorter (pedestals with drawers).
- **Double Closet**: 4 columns wide. 2 outer columns with full-height doors; 2 inner columns with stacked drawer over open shelves with doors.
- **Chest**: 2 columns side-by-side, each with a vertical stack of `drawer × 5+`.

There is **NO per-template builder logic**. Same composition primitives produce all 4. The 3D renderer reads `(column.width, column.modules[].type, .height, .drawerCount)` and draws panels accordingly. This is the single biggest divergence from the current cabinet repo.

## 11. Three.js setup hints

From the visual evidence + the schema:
- Lit-mesh uses a true cel/toon shader (probably MeshToonMaterial with a custom 2-step gradient OR per-face MeshBasicMaterial array per the prior session's NPR work).
- One key directional light from upper-front.
- Soft shadow plane on floor (visible under cabinets).
- Dotted ground = a separate Points mesh (matches our `createDotGrid` approach).
- Camera is iso 3/4 with OrbitControls. Camera bounds depend on scene bbox.
- `Open doors and drawers preview` mode opens drawers/doors via a per-mesh `openAmount` (matches our `applyOpenAmount` ref pattern).
- `Space modules` exploded view applies translation offsets per role.

## 12. Pre-existing artifacts in this directory

- `madera-design-system.json`: full CSS variable + computed-style dump.
- `exports/sidetable-remix.madera`: the JSON+yjs export of the test Side Table remix.
- `screenshots/`: 17 PNG captures covering home, all 4 templates, both render modes, all 3 assembly modes, the remix gate, code entry, the project menu, the cutlist + warning modal, the module edit panel, and the type combobox open.

## 13. Things NOT yet observed (gaps the synthesis worker should flag)

- Color customizer behavior (palette in role colors — is there a per-project color override?).
- Resize-handle drag actual feel (pixel:meter ratio, snap behavior).
- Multi-select interactions (shift-click / lasso?).
- Inline-edit of parameter card values (Depth / Thickness / Overhang).
- Publish flow (what URL does it generate? Public-shareable settings?).
- Mobile / responsive layout (only tested at 1440×900).
- Keyboard shortcuts.
- Undo/redo (Yjs would support this — is there UI?).
- Cutlist machining ops detail (table got cropped in screenshot).
