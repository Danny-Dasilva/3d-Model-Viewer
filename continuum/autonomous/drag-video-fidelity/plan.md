# Plan — drag-video-fidelity

## Goal

Make the design-view drag (plus handles around the elevation diagram) behave **exactly** like the reference video at `4IWJdxG8ZsbU1ct9.mp4` — visually and interactionally. Current implementation is functional but unverified vs the source.

## Non-goals (this task)

- Floorplan view rebuild (researched but not implemented unless approval extends scope).
- Cutlist aggregation across `cabinets[]`.
- Other audit items (camera bob, tab crossfade, builder parameterization).

## Milestones

### M1: research (5 parallel workers, all `depends: []`)

| Worker | Slice |
|---|---|
| VAL-R1 | drag-behavior: initiation → preview → commit |
| VAL-R2 | design-view anatomy: colors, sizes, typography |
| VAL-R3 | current-impl audit: page.jsx + globals.css deltas |
| VAL-R4 | drag motion timing: frame-by-frame easing/snap |
| VAL-R5 | floorplan + parameter cards |

Each worker writes:
- Bloks card via `bloks new card` or `bloks learn` (atomic, one finding per card).
- Full markdown to `.claude/cache/agents/drag-video-fidelity/{worker}/output.md` (frontmatter mandatory).
- Report JSON to `continuum/autonomous/drag-video-fidelity/reports/{worker}.json`.

### M2: spec-approval (gate)

Orchestrator synthesizes 5 reports into a single drag-spec.md. Presents key deltas via AskUserQuestion. User approves direction or adjusts. **No code is written until VAL-A1 = passed.**

### M3: drag-impl

After approval: 1 implementation worker (single file, `app/page.jsx` + `app/globals.css`). Bash+python3 heredoc edits per CLAUDE.md / handoff (Edit tool blocked). TDD: failing visual assertion → implementation → verify chunk serves 200, then visual confirm.

## Risk register (lightweight premortem)

| Risk | Mitigation |
|---|---|
| Workers spawn parallel writes to same bloks deck | OK — `bloks learn` is concurrency-safe (atomic file appends). |
| Worker tries to edit code | Bounds say `tdd: false` + `commit_after: false` for research; explicit "do not edit, do not call fast_edit" in prompt. |
| Hires frames only cover 4 timestamps | Workers may extract more via `ffmpeg -i 4IWJdxG8ZsbU1ct9.mp4 -vf "select=eq(n,N)"` to `/tmp/cabinet_hires/`. |
| User doesn't approve and direction shifts | Approval gate is mandatory — no implementation work wasted. |
| Implementation worker hits Edit-tool block | Prompt explicitly mandates Bash+python3 heredoc workaround per handoff. |

## Lifecycle

Workers never touch contract.json. Orchestrator updates `worker` field on dispatch and `status`/`evidence` on report receipt during VALIDATE.
