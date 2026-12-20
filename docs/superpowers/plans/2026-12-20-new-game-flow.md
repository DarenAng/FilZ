# New Game Flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new game goes start screen → role screen → intro → map → play, and the start-screen trailer shows only highlights.

**Architecture:** Two new game states, `role` and `intro`, between `start` and `map` (main.js actions and keys, ui.js cards). A new `js/intro.js` module drives the free camera and the caption lines, like `js/trailer.js` does.

**Tech Stack:** Vanilla JS classic scripts, Canvas 2D, Node vm tests (`tests/harness.js`).

**Spec:** docs/superpowers/specs/2026-12-20-new-game-flow-design.md

## Global Constraints

- All player-facing text in English, plain words.
- No git commits or branches: the user commits on request and pushes themselves.
- Continue (a saved run) skips role, intro and map, as today.
- The saved run is cleared only when the new run is made (role screen Next), never on New game alone.
- Touch play works: every step has a tappable button; keys are Enter (next), Esc (back or skip).
- Test in Claude's own tab (tab-4, localhost:5173); restore any localStorage key touched.

## Review Focus

1. Back from the role screen after "New game" over a saved run: the save must still be there (Continue shows).
2. Enter held or pressed twice quickly: must not skip both the roll result and the intro by accident (one step per press).
3. The intro on a phone held upright (375×812): the lines fit, Skip is reachable.
4. Try again after death: lands on the role screen, character kept, no stale die from the last run.
5. Leaving the intro: the camera follows you again (free camera cleared, demo view off).

---

### Task 1: Intro module

**Files:** Create `js/intro.js`, `tests/intro_test.js`; Modify `tests/harness.js` (GAME_FILES += `js/intro.js`), `index.html` (script after trailer.js).

**Interfaces:**
- Produces: `Intro.LINES` (4 × `{at, kicker?, line, sub?}`), `Intro.LEN` (seconds), `Intro.lineAt(t) → index or -1`, `Intro.camAt(k, from, to) → {x, y, zoom}` (eased), `Intro.begin(game)`, `Intro.tick(dt) → true when finished`, `Intro.stop()`, `Intro.skip()`.

- [ ] Step 1: tests `lineAt` (−1 before the first line, each line at its `at`, last line holds to the end), `camAt` (k=0 → from, k=1 → to, eased middle between), `LEN ≥ 14`.
- [ ] Step 2: run `node tests/intro_test.js` → FAIL (Intro not defined).
- [ ] Step 3: implement; begin sets `game.demo = true`, makes the caption element in the overlay, sets `renderer.free`; stop clears `renderer.free`, `game.demo = false`, snaps the camera to the player.
- [ ] Step 4: run → PASS; all suites pass.

### Task 2: Flow, cards, keys, trailer highlights

**Files:** Modify `js/main.js`, `js/ui.js`, `js/trailer.js`, `css/style.css`.

- [ ] Start card: no role line; button **Next** (Enter); `setName` on a first name opens the editor.
- [ ] `role` state: `roleCard` (all roles, info, Back, Next); `pickRole` works in `role`.
- [ ] `beginRun`: clear the saved run, new game, roll; force role → `roll`, else → `intro`. Roll card button **Next** → `intro`.
- [ ] `intro` state: overlay without the dark backdrop; Intro ticks each frame; done or skipped → `map`.
- [ ] `restart` → `role`. Keys: role Enter/Esc, roll Enter, intro Enter/Esc/Space.
- [ ] Trailer: drop the `morning` and `checkpoint` shots; first line reworded.
- [ ] Verify in the browser: every step, Back keeps the save, Try again, phone size, no console errors.

### Task 3: Docs

- [ ] README (how a game starts), docs/design.md (the flow), memory note.
