# Checkpoints, a new look, cooler animation: design

Approved by the user on 2026-12-20 ("Go ahead"), as proposed in chat. Three jobs, done in this
order: checkpoints, then the look, then the animation.

## Why

The user wants the game to look and feel better: checkpoints that look real (police ones with a
police mobile, army ones with army vehicles, sandbags in the right place), a cooler interface,
and livelier animation.

What was wrong: all 5 checkpoints were army ones, drawn as three curved sandbag arcs at a random
angle around a crate. They ignored the street: arcs landed on grass, sidewalks and under house
roofs. No vehicles, no police. Nearly all interface text is fixed px, much of it 7-11 px; health
is a red bar with no number.

## 1. Checkpoints

- Placed on a straight stretch of a wide street (6 m or more), away from corners, lined up with
  the street.
- Concrete barriers in two rows across the whole street, each with a gap at the opposite side,
  so you zig-zag through on foot. Sandbag bunkers (a U open to the street) on each side, only on
  open ground beside the street, never on a building; a side with no room gets none. A sign.
- Barriers and sandbags are solid to walking and driving. Bullets fly over them (they are waist
  high). Claude's call.
- **Army** (5, on the roads out of town, away from the centre): 3 soldiers, an army truck parked
  at the curb, a crate of pistol rounds and shells (as now).
- **Police** (3, in the town centre, near the police station): 2 officers with pistols, a
  white-and-blue police mobile with flashing lights, a crate of pistol rounds.
- Both vehicles can be driven, like other cars (Claude's call, approved).
- An officer who falls drops pistol rounds and gets back up as one of them, in police blue.
- Saves made before this change still load: the run keeps going with the new checkpoints.
- Texts mention police and soldiers; the town map labels police and army checkpoints apart
  (label and colour, not colour alone).

## 2. The look

- One style for every panel: dark panel, thin amber edge, larger text that follows the
  browser's text size (rem), 14 px floor, line height 1.5 for body text.
- Health shown as a bar, a number and an icon. Every status: colour + word + icon.
- Two remembered settings: Text size (Normal / Large) and HUD (Full / Minimal).

## 3. Animation

- Fights first: zombies stagger back when hit and fall harder; muzzle flash and shell casings.
- Panels slide in instead of popping up.

## Non-goals

No new game rules beyond the above (no new weapons, no police AI beyond the soldiers' own).
