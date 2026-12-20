# Combat moves: bash and the silent knife kill

Approved by the user on 2026-12-20 ("sounds right, build it"). Their words: "when holding a gun,
and aiming, it buttstroke ... when a long gun is equipped. then if handgun or melee, it push the
zombies, or it hit with the gun. then when sneaking behind the zombie, with knife, it can kill
silently."

## Why

Close up, a gun only shoots and a blade only swings. Players need a way to make room without a
loud shot, and sneaking should pay off with a quiet kill.

## Bash: its own key (V, rebindable; BASH on touch)

The user picked the key over an automatic bash, so the shotgun still fires point-blank.

| In your hand | Move | Damage | Knock back | Down for |
|---|---|---|---|---|
| A long gun (shotgun) | Buttstroke: the stock swung forward | 1 | 1.1 m | 1.4 s |
| Pistol | Pistol-whip: a chop with the gun | 1 | 0.6 m | 0.9 s |
| A melee weapon, or nothing | Shove with both hands | 0 | 1.0 m | 1.0 s |

- Hits every zombie within 1.25 m in front of you, like a swing. A bash breaks a grab.
- About as loud as a punch (3.5 m; the pistol-whip 3 m). Quicker than a swing (0.35 s), with 0.6 s
  before the next. It stops a reload. No bash while driving or dead.

## The silent knife kill

You are sneaking (C), the kitchen knife is in your hand, and a zombie that has not seen you is
within reach with its back to you (you are more than 100° off the way it faces). Then your
normal attack (click while aiming, or Space) is a takedown: it dies at once and makes no sound for
the dead to hear. Any other time the knife stabs as now.

## Animations

Each move has its own: the stock thrust (gun turned, both hands driving it forward), the pistol
chop (arm up, then down), the two-handed push (also with a weapon in hand), and the takedown (one
hand forward over its mouth, the knife hand stabbing once). The dead fall as they do now.

## Approaches

- **Chosen:** a separate `bash()` beside `attack()` and `fire()` in game.js; the takedown is a
  branch at the top of `attack()`; animation timers on the player, drawn in drawPlayer.
- Rejected: an automatic bash when close (the user chose the key); a takedown on its own key (one
  more key to learn, and the stab is already the knife's move).

## Calls Claude made

- The numbers in the table, the 100° back arc and the 0.6 s wait between bashes.
- Only the kitchen knife takes them down silently (the user said "knife"), not the machete.
- A short toast after your first silent kill ("Silent kill. None of them heard it."), so players
  know it worked; the help lists V and the takedown.
