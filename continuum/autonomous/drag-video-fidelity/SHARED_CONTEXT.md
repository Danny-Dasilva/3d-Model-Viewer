# Shared briefing — all 5 research workers READ THIS FIRST

## Project root (NOT cwd)

`/Users/dannydasilva/Documents/personal/cabinet`

The orchestrator's cwd is the videonest python repo, but ALL files you read live in the cabinet repo. Use absolute paths.

## Reference materials

| Path | Type | What |
|---|---|---|
| `/Users/dannydasilva/Documents/personal/cabinet/4IWJdxG8ZsbU1ct9.mp4` | mp4 | Source reference video |
| `/tmp/cabinet_hires/hires_01.png` … `hires_04.png` | 858×720 PNG | Hires sparse keyframes (best for color sampling) |
| `/tmp/cabinet_video_frames/f12_001.jpg` … `f12_107.jpg` | ~12fps JPG | Full timeline (best for motion/timing) |
| `/Users/dannydasilva/Documents/personal/cabinet/.claude/cache/agents/` | dir | 13 prior audit reports (use as input, do not duplicate) |
| `/Users/dannydasilva/Documents/personal/cabinet/app/page.jsx` | source | 1813-line React+Three.js app (DesignPanel ~530-820, ElevationDiagram ~770-820, globals.css references) |
| `/Users/dannydasilva/Documents/personal/cabinet/app/globals.css` | source | `.plus-handle`, `.elevation-block`, `.cabinet-card-canvas` rules |

## What state of the video to focus on

Per the existing `frame-inventory` audit, the **design view** with **plus handles** is visible from frame `f12_020` onwards. Specifically:

- f12_020: MODE FLIP — wireframe split view begins
- f12_021–023: split design view with yellow elevation diagram + plus handles, drawer animation right pane
- f12_024–027: at-rest split view
- f12_028–035: re-centered split with parameter cards `0.45 / 18 / 20` visible
- f12_036+: single-pane wireframe (Chest)

Frames f12_021–035 are the highest-signal range for the design view + plus handles. The cursor moves over plus handles in this range.

## Pixel-sample / re-extract recipe

```bash
# Single pixel
magick /tmp/cabinet_hires/hires_02.png -format '%[pixel:p{X,Y}]' info:

# Dominant N colors in a region
magick /tmp/cabinet_hires/hires_02.png -crop 200x200+100+50 -resize 80x80 -colors 8 -unique-colors -depth 8 txt:- | head -20

# Re-extract a fresh hires frame at index N from the mp4
ffmpeg -y -i /Users/dannydasilva/Documents/personal/cabinet/4IWJdxG8ZsbU1ct9.mp4 \
  -vf "select=eq(n,30),scale=858:720" -vsync 0 /tmp/cabinet_hires/hires_n30.png
```

## Output protocol — MANDATORY

You write **two** outputs:

### 1. Markdown body

Path: `/Users/dannydasilva/Documents/personal/cabinet/.claude/cache/agents/drag-video-fidelity/{your-worker-id}/output.md`

First 5 lines MUST be frontmatter:

```yaml
---
status: complete | partial | blocked
summary: One sentence under 50 words
files_modified: none
---
```

Then the full markdown. Be telegraphic but specific — file paths, line numbers, hex codes, frame numbers.

### 2. Report JSON

Path: `/Users/dannydasilva/Documents/personal/cabinet/continuum/autonomous/drag-video-fidelity/reports/{your-worker-id}.json`

Schema (every field present, null if no data):

```json
{
  "task": "your assertion text",
  "assertion": "VAL-Rx",
  "result": "success | partial | blocked",
  "implemented": "what you discovered (1-3 sentences)",
  "remaining": "",
  "tests": null,
  "checks": [
    {"action": "ffmpeg extracted frames f12_021..035", "observed": "yellow plus handles visible at 4 positions"},
    {"action": "magick pixel-sampled hires_02.png at (12,40)", "observed": "rgb(216, 192, 36)"}
  ],
  "bloks_used": [],
  "corrections": [],
  "discoveries": [
    {"lib": "cabinet-design-view", "finding": "Plus handles render as filled yellow circles, not rect+icon", "bloks_cmd": "bloks new card 'design-view-plus-handle-shape' --tags cabinet,design-view"}
  ],
  "issues": [],
  "conventions": []
}
```

### 3. Bloks cards (atomic)

Run `bloks new card "<short title>" --tags cabinet,design-view,<your-slice>` (or `bloks learn cabinet "<finding>"`) for **each** discrete finding. One finding = one card. Five findings = five `bloks new` invocations. Do not batch.

If `bloks` is unavailable, note `bloks_used: []` and skip — the markdown body remains the source of truth.

### 4. Return to main context

Last message MUST be **only**:

```
Status: <status>
Output: .claude/cache/agents/drag-video-fidelity/<worker>/output.md
Report: continuum/autonomous/drag-video-fidelity/reports/<worker>.json
Summary: <one or two sentences>
```

Under 100 words. No detailed findings in the return — they go in the output file.

## Hard constraints

- **DO NOT EDIT CODE.** This is a research worker. Read-only.
- **DO NOT call fast_edit / Edit / fastedit MCP tools** — they are blocked in this environment and not relevant for research anyway.
- **DO NOT touch `contract.json`** — orchestrator owns that file.
- **DO NOT duplicate prior audit work.** Read `.claude/cache/agents/{frame-inventory,design-panel,animations-transitions,...}/output.md` first to avoid restating what's already known. Cite + extend.
- **Cite evidence.** Every claim gets a file:line, frame number, or hex code. Use ✓ VERIFIED markers per the project's claim-verification rule.
