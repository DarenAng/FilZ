# Checkpoints Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Real checkpoints: across the street, barriers and sandbag bunkers in the right places,
3 police checkpoints with a police mobile, 5 army ones with an army truck.

**Architecture:** `placeCheckpoints` (js/soldiers.js) picks straight stretches of wide streets
from `map.roads`, builds each checkpoint in street coordinates (f along, s across), turns its
barrier and sandbag tiles into `T.BARRIER` (solid), parks a vehicle in `map.vehicles`, and posts
soldiers or officers. The map is rebuilt on every new game, so tile changes need no undo.
Drawing (js/render.js) skips the striped roadblock art on checkpoint tiles and draws the pieces.

**Tech Stack:** vanilla JS classic scripts, Canvas 2D, Node vm tests (`tests/harness.js`).

**Spec:** docs/superpowers/specs/2026-12-20-checkpoints-look-animation-design.md

## Global Constraints

- Player-facing text in English. Same seed, same checkpoints (Continue rebuilds from the seed).
- Saves from before this change (`RunSave.VERSION` unchanged) still load.
- Nothing is committed or deployed unless the user asks.

## Review Focus

- A street too narrow, or a bunker side with a house: nothing may land on a building tile.
- You can always walk through a checkpoint on foot (the zig-zag gap), and zombies can too.
- An old save: its checkpoint soldiers must not be teleported to the old layout's spots.
- Bullets cross barriers; walking and driving do not.
- Fewer good spots than wanted: the game still starts (fewer checkpoints, not an endless loop).

---

### Task 1: Layout across the street

**Files:** Modify `js/soldiers.js` (CHECKPOINT, placeCheckpoints, new `checkpointSpot`,
`buildCheckpoint`), `js/game.js` (bullets fly over `T.BARRIER`). Test: `tests/checkpoint_test.js`.

**Produces:** each checkpoint `cp = { kind: 'army'|'police', x, y, angle (street direction),
hw (half the street width), pieces: [{ kind: 'barrier'|'sandbag', x0, y0, x1, y1 }], tiles:
[tile index], crate, vehicle, spawnT, place }`; `map.cpTiles` (Set of tile indices).

Tests: `piecesNeverOnABuilding`, `barriersSpanTheStreet` (each row blocks all but a gap of at
least 2 m), `walkThroughOnFoot` (BFS over `blocksMove` from 8 m before to 8 m after, staying
within 12 m), `bulletsFlyOverBarriers`, `sameSeedSameCheckpoints`.

### Task 2: Police and army

**Files:** `js/config.js` (VEHICLE_TYPES `police`, `truck`), `js/soldiers.js` (kinds, counts,
centre rule, officers, drops, toasts), `js/evac.js` unchanged.

Tests: `threePoliceFiveArmy`, `policeNearTheCentre` (police within 240 m of the police station,
army beyond it), `aVehicleAtEach` (police -> 'police', army -> 'truck', parked: its tiles are
`T.VEHICLE`), `officersAndSoldiers` (2 officers with `police: true`, 3 soldiers),
`officerDropsRounds`.

### Task 3: Saves

**Files:** `js/save.js` (`layout: 2`; checkpoint and checkpoint-soldier data restored only when
the save's layout matches; zombie `uniform` kept as `'police'` or `true`).

Tests: `saveKeepsCheckpoints`, `oldSaveLeavesNewPostsAlone`, `risenOfficerStaysPolice`.

### Task 4: Drawing and texts

**Files:** `js/render.js` (pieces, signs, the two vehicles, light bar and its glow at night,
officers in police blue with pistols, risen officer colour), `js/picker.js` + `js/ui.js` (town
map: "Police" / "Army" labels and legend), `js/game.js`, `js/intro.js`, `js/ui.js` (texts).

Check in the game: one police and one army checkpoint by day and night, the town map, no console
errors; all test suites pass.
