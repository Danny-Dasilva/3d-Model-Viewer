# Drag Spec — synthesis of VAL-R1..R5

## TL;DR

The drag *mechanics* in the current code match the video (threshold, click-commit, preview block, no live 3D scaling, cancel snap-back, etc.). The video shows ONE concrete drag: top handle on Side Table, ~230ms gesture, atomic commit on pointerup that adds a row.

Two real problems surfaced:

1. **Functional bug (HIGH visibility):** Top-drag on **non-drawers** templates (sideTable, chest, openCloset, closet) increments `layout.rows` in state but **neither the 2D elevation diagram nor the 3D wireframe responds**. `buildSideTable`/`buildChest`/`buildOpenCloset`/`buildCloset` all ignore `layout.rows`; `getElevationBlocks` only handles `"drawers"`. So the drag the video demonstrates is **broken in our code** for every template the video showed it on.
2. **Visual deltas (MEDIUM-HIGH visibility) on param cards + caption:** ParamCard has a `[−][value][+]` stepper that does NOT exist in the video, and a CSS-specificity bug renders the value at 16px instead of the intended 38px. Caption shows `CircleDot · Side Table · 1×3` instead of the video's vertically-stacked `[A]` badge + `0.5 m` depth readout.

## Drag mechanics — what already matches

| Facet | Video | Code | Status |
|---|---|---|---|
| Handle shape | 26×26px amber circle, Plus icon | `globals.css:348-394` | ✓ |
| Threshold | ~36px upward (n70→n71 at 30fps) | `THRESHOLD=36` `page.jsx:537` | ✓ |
| Click-commits | Tap commits | `CLICK_SLOP=4` + `!moved` path | ✓ |
| 1:1 cursor tracking during drag | n70→n71 | `transform: translate(...)` per drag.dy | ✓ |
| Preview block onset | 4px | `dragActive = distance > 4` | ✓ |
| Preview growth | linear, continuous | `pct = distance / 4` | ✓ |
| `is-armed` style change at threshold | dashed→solid + handle pales | `is-armed` class flip | ✓ |
| 3D updates only on commit | 700ms camera tween, instant geometry rebuild | `onLayoutChange` in `onUp` only | ✓ |
| Cancel = instant + 140ms snap-back | n/a (not visibly demo'd, inferred) | `transition: transform 140ms` | ✓ |
| Handles present | top/left/right (no bottom) | `globals.css` | ✓ |

## Deltas — what does NOT match

### D1 — TOP-DRAG ON NON-DRAWERS HAS NO VISIBLE EFFECT (HIGH, the bug)

- **What happens:** `updateLayout({ rows: rows + 1 })` is called on commit; `layout.rows` updates in state.
- **What does NOT happen:**
  - `getElevationBlocks(template, layout)` for `template !== "drawers"` falls through to `getElevationBlocksLegacy` which returns hardcoded fixed blocks (`page.jsx:1704-1751`). 2D diagram doesn't grow.
  - `buildSideTable` `(page.jsx:1457)`, `buildChest`, `buildOpenCloset`, `buildCloset` don't take a `layout` param — they hardcode rows/cols/heights. 3D doesn't grow.
- **Video evidence:** n69 (2 rows) → n72 (3 rows after commit) — both 2D diagram AND 3D wireframe show the new row. Our app does neither.
- **Fix:** Parameterize `getElevationBlocks` + the 4 non-drawers builders to honor `layout.rows` (and ideally `layout.cols`, but rows is the only one the video drag binds to).

### D3 — PARAMCARD STEPPER UI DOES NOT EXIST IN VIDEO (HIGH)

- **Video:** Plain card — small label up top, large number below. No buttons.
- **Code:** `ParamCard` (`page.jsx:726-757`) renders `<button>−</button> <strong>{value}</strong> <button>+</button>`.
- **Fix:** Remove the stepper buttons; render label + value only. Keep `updateLayout` callable by other paths if needed.

### D4 — PARAMCARD VALUE RENDERS 16px, VIDEO IS ~38px (HIGH)

- **Code:** `.param-stepper strong` rule in `globals.css:793` overrides `.param-card strong` (which sets 38px). Removing the stepper structure auto-fixes this.
- **Fix:** Drops out of D3.

### D5/D6 — ELEVATION CAPTION CONTENT + LAYOUT (MEDIUM)

- **Video:** `[A]` letter badge + depth readout `0.5 m`, vertically stacked beneath the elevation diagram.
- **Code (`page.jsx:685`):** `<CircleDot/> Side Table · 1×3` rendered inline-flex side-by-side via `globals.css:400`.
- **Fix:** Replace the icon with a letter badge (probably "A" for the first cabinet, "B" for the second, etc., matching cabinet index), show depth `(layout.depth) m` instead of template-name + count, and switch the caption from inline-flex to vertical block layout.

### D2 — ELEVATION DIAGRAM REACTIVITY (MEDIUM, drops out of D1 fix)

- Currently only `"drawers"` template's `getElevationBlocks` reads `layout`. Once D1 is addressed, D2 is solved.

## What the video does NOT show / can't be verified

- Left/right handle drags — never demonstrated in the video. Current code handles them by `insertCabinet({ direction: "left"|"right" })` per the handoff, which is consistent with the video showing one cabinet at a time and treating side-handles as composition affordances. **No change needed unless user disagrees.**
- Floorplan / top-down view — does not exist anywhere in the video (per VAL-R5). **Out of scope.**
- Escape-key cancel — not in code, not in video. **Skip.**

## Implementation plan (after approval)

Single implementation worker, single commit, two file edits via Bash+python3 heredoc (Edit blocked).

### Phase 1 — Functional drag fix (D1/D2)

For each of `buildSideTable`, `buildChest`, `buildOpenCloset`, `buildCloset` in `app/page.jsx`:
- Accept `layout` param.
- Treat `layout.rows` as the row count for the bay grid.
- Existing hardcoded rows/heights become defaults from `DEFAULT_LAYOUTS`.

For `getElevationBlocks(template, layout)`:
- Add layout-aware paths for sideTable/chest/openCloset/closet (currently only `drawers`).
- Strategy: for sideTable, the elevation has 2 zones (upper void + lower drawer/door zone) — adding a row should split the upper zone into N segments OR add a new void row above. Decide per template; sideTable likely just stacks an additional empty/void row above current zones.

### Phase 2 — ParamCard rebuild (D3/D4)

`page.jsx` `ParamCard`:
- Remove `<button class="param-stepper-btn">` elements.
- Keep `<label>` + `<strong>{value}</strong>` (and unit suffix if present).

`globals.css`:
- Delete or repurpose `.param-stepper` rule block at line 793.
- Verify `.param-card strong { font-size: 38px; ... }` lands.

### Phase 3 — Caption (D5/D6)

`page.jsx` caption render:
- Replace `<CircleDot/>` with a small letter badge `<span class="elev-caption-badge">A</span>` (badge index = cabinet position in `cabinets[]`).
- Replace `Side Table · 1×3` with `{layout.depth.toFixed(1)} m`.
- Change caption layout to vertically stacked.

`globals.css`:
- New `.elev-caption-badge` rule: ~22×22px, dark fill, white letter, slight border-radius.
- Switch caption container from `display: inline-flex` to `display: flex; flex-direction: column; align-items: center`.

### Validation

- After each phase: `tail -4 /tmp/cabinet-dev.log` for clean compile, `curl …/chunks/app/page.js` for 200.
- After all phases: visual confirm at http://localhost:3010 (Drawers wireframe split mode, then switch to Side Table to verify drag actually grows the diagram + 3D).

### Rollback path

Single commit on `main`. If the user rejects the result, `git reset --hard HEAD~1` (with explicit confirm) restores the prior state captured in the handoff.
