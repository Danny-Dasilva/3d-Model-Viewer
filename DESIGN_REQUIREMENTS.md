# Design Requirements From `4IWJdxG8ZsbU1ct9.mp4`

The video shows a cabinet design and cutlist tool with a very compact CAD-style interface.

## Global Chrome

- Full viewport app with rounded dark toolbar pills.
- Top left pill contains a back arrow, active design name, and a small external/open icon.
- Adjacent segmented tabs switch between `Design` and `Cutlist`; the active tab is white.
- Top right has a compact row of circular icon buttons and a circular 3D axis gizmo.
- The pointer interactions in the recording imply quick switching between visual modes and templates.

## Design Mode

- Early frames use a mid-gray studio background with a dotted ground plane.
- Furniture is rendered as colorful cabinet assemblies:
  - blue side panels and vertical dividers,
  - green tops/shelves,
  - yellow drawer and door fronts,
  - gray interior backs.
- Templates shown in sequence:
  - `Drawers`: wide mixed wardrobe with tall side doors and center drawers.
  - `Chest`: two banks of stacked drawers.
  - `Open Closet`: wide open wardrobe with vertical cubbies and lower drawers.
  - `Closet`: tall central doors with lower side drawer blocks; doors and drawers can open.
  - `Side Table`: narrow tower with open upper space, drawer, and lower doors.
- Later design frames switch to a nearly black CAD background with amber edge rendering.
- Wireframe design view is split:
  - left elevation panel with a flat front diagram,
  - circular yellow plus handles around the diagram,
  - numeric parameter cards at the bottom for depth, thickness, and overhang,
  - right side 3D amber wireframe model over a dotted ground plane.
- Drawers and doors animate open or exploded in some views.

## Cutlist Mode

- The app appears centered in a light gray page with a dark rounded rectangle and soft shadow.
- Left side contains two dense data tables:
  - `Panel cutlist` with circular part IDs, part names, orientation, width, height, thickness, and quantity.
  - `Machining operations` with operation, target panel, face, diameter, depth, width, length, and through columns.
- Right side shows a nest/layout board with amber line drawings of panels, each with white circular ID badges.
- Selecting a panel row highlights it in yellow and opens a large focused 3D panel preview on the right.
- The preview has a thin yellow border, bottom-left selected part metadata, and tiny action icons.

## Implementation Targets

- Build the main cabinet scene in Three.js as real parametric geometry.
- Provide clickable templates, tab switching, render style switching, and open/exploded states.
- Match the palette, top controls, dotted ground, amber wireframe style, split design layout, and cutlist panel behavior.
