# Combat Moves Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A bash key (buttstroke, pistol-whip, shove) and a silent knife takedown from behind, each with its own animation.

**Architecture:** `BASH` numbers in config.js; `Game.bash()` and a takedown branch in `Game.attack()`; player timers `bashT`, `bashCd`, `bashKind`, `takedownT`; drawPlayer reads them. V joins KEY_ACTIONS (rebindable), BASH joins the touch buttons.

**Tech Stack:** Vanilla JS classic scripts, Canvas 2D, Node vm tests.

**Spec:** docs/superpowers/specs/2026-12-20-combat-moves-design.md

## Global Constraints

- Numbers exactly as the spec's table; back arc 100°; reach 1.25 m; bash 0.35 s, next after 0.6 s.
- No git commits or branches. Another session is editing main.js, ui.js, trailer.js and css right now: touch those only for the help text, with small edits.
- Player-facing text in English.

## Review Focus

1. Grabbed and bashing: the grab must break (you get free).
2. Sneaking with the knife in front of a zombie that sees you: a normal stab, not a takedown.
3. Bash while reloading the shotgun: the reload stops, the bash happens.
4. V while driving: nothing.
5. The takedown makes no noise a nearby zombie reacts to.

---

### Task 1: Bash (tests/combat_test.js)

- [ ] Tests: `bashKind` by hand (shotgun → butt, pistol → whip, knife/none → shove); a zombie in front takes the table's damage and stun and is pushed back; one behind you is not hit; a grab breaks; the cooldown blocks a second bash; it stops a reload; nothing while driving. Run → FAIL.
- [ ] Implement `BASH` (config.js), `Player.bashT/bashCd/bashKind`, timers in updatePlayer, `Game.bash()`, V in updatePlayer. Run → PASS, all suites pass.

### Task 2: Silent knife kill

- [ ] Tests: sneaking + knife + behind an unaware zombie → dead in one, no noise heard by a zombie 3 m away, kills +1; facing it (it sees you) → a normal stab (hp − 1); walking (not sneaking) → normal stab; machete → normal. Run → FAIL.
- [ ] Implement the branch at the top of `attack()`, `p.takedownT`, the first-time toast. Run → PASS.

### Task 3: Animations, key, touch, help

- [ ] drawPlayer: buttstroke, pistol chop, two-handed push with a weapon, takedown.
- [ ] KEY_ACTIONS `['v', 'Bash: buttstroke, pistol-whip or shove']`; TOUCH_NAMES v: 'BASH'; a touch button; help lines (sneak line mentions the knife takedown).
- [ ] Browser check: each move with each hand, the takedown, the editor tab row without "Tab", no console errors.
