# New game flow: character, role, intro, map, play

Approved by the user on 2026-12-20 ("sounds right, build it"), from their drawing:
load screen (character edit) → choose role → intro of the game → map shows → gameplay.

## Why

A new game should feel like a game's opening: make who you are, pick what you were, see what is
happening to the town, see the way out, then play. Today one start screen does everything and
there is no intro.

## The flow

1. **Start screen** (as now, the panel beside the trailer): the Single player / Co-op row, Sign in,
   your character. The role line leaves this screen. Start becomes **Next** (Enter).
   - Very first game: after you type your username, the character editor opens by itself.
     Change username later does not open it.
   - A saved run still shows **Continue**, which goes straight back into the run (no role, intro
     or map). **New game** still asks first; the saved run is only cleared once the new run is
     actually made (Next on the role screen), so backing out keeps it.
2. **Role screen** (new, a card): every role, police and military first (marked with the die),
   your last pick selected, its kit and perks shown. **Back** (Esc) returns to the start screen.
   **Next** (Enter) makes the run. Police or military: the die rolls on the next card (the roll
   card we have) and its button says Next. Everyday roles go straight on.
3. **Intro** (new, about 16 seconds): the town in the morning, the camera drifting from over the
   town down to your home, four lines one after another:
   - Day 1 · 06:40, "A quiet morning in Nasugbu."
   - "The radio says something is spreading, town to town." / "The army is opening an evacuation camp."
   - "By 2 pm it will be here." / "Soldiers are setting up checkpoints. They keep ammo crates."
   - "Get ready. Then get out."
   Enter, Esc or the Skip button skips it.
4. **Map**: "Your way out", as now. Go starts play.
5. **Play.**

**Try again** / **Play again** after a run ends opens the role screen, keeping your character.

## The trailer beside the start screen

The user, mid-build: "in this part, show only the highlights of the game". The trailer keeps only
the action: the dead reaching town, gunfire, the night siege, the drive, the camp and the
helicopter, then the title. The quiet morning and the checkpoint scenes go (the intro tells that
story now). The first scene's line no longer starts with "Then".

## Approaches

- **Chosen:** new game states `role` and `intro` between `start` and `map`, using the overlay
  cards the game already has; the intro is a small module like the trailer that moves the free
  camera over the new town and shows its lines.
- Rejected: a pre-recorded intro video (big download, goes stale when the town changes); making the
  intro a set of text cards with no town behind them (less of an opening).

## Calls Claude made (the user can change them)

- The intro's words (above), its length, and that it plays every new game but always skips.
- The role screen's Back goes to the start screen; a die once rolled is final (no Back on the roll card).
- The game's own opening toasts stay, for players who skip the intro.
- Co-op is still "coming next"; this flow is single player.
