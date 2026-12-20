# FilZ: accounts, cloud saves and Continue

Agreed with the user on 2026-12-20. Firebase project `filz-c10f6` is already set up (see the end).

## Why

The game is going online. Players who sign in keep their game on their account, so it follows
them to another browser or device. Players who do not want an account keep playing offline with
just a username, as they do today. Both can leave a run and pick it up later. Co-op comes after
this, as its own piece of work.

## What the player sees

- **Start screen, first choice:** **Play offline** (just a username, kept in this browser, as
  today) or **Sign in** (email and password, or Google). Signed-in players see their name and a
  Sign out link.
- **Second choice:** **Single player** or **Co-op**. Co-op shows "coming next" until it exists.
- **Continue:** when there is an unfinished run, the start screen shows
  **Continue: Day 1 · 13:20** above New game. Starting a new game over a saved one asks first.
- **Profile follows the account:** username, look, role choice, settings (volume, keys and so
  on) and best day. The first time someone signs in, the game offers to bring their offline
  profile and saved run onto the account.

## Rules

- **Passwords never touch the game.** Firebase's sign-in handles them; the game only learns who
  the player is. Each player can read and change only their own profile and save (database
  rules, already published).
- **One saved run per player.** Saved on its own every minute of real time, when pausing, and
  when quitting to the menu. Dying or winning deletes it.
- **What a save holds:** the player (place, health, hunger, thirst, bag, clothes and gear, hands,
  ammo, role), the day and time, the outbreak and camp state (rescue phase, flare, hold time),
  doors and windows (open, shut, boarded, broken), which containers were searched and what is
  left in them, things on the ground, the vehicles (place, fuel, damage), checkpoints and
  soldiers, and the zombies. Zombies come back near where they were, not each one exactly
  (Claude's call, to keep saves small).
- **Offline players** keep their save in this browser only (localStorage). It is lost if the
  browser data is cleared; signed-in saves are not.
- **Offline play keeps working with no internet.** Firebase is loaded only when someone picks
  Sign in. If it cannot load, the game says so and offline play still works.

## Non-goals (for this piece)

- Co-op or multiplayer play (next piece, designed with the user first).
- Putting the game on the internet (Firebase Hosting needs the user's OK first).
- Several save slots, leaderboards, friends.
- Email verification, password reset beyond Firebase's own reset email, account deletion
  screen (a Firebase reset email link is offered; the rest can come later).

## Approaches considered

1. **Firebase (chosen by the user).** Sign-in and Firestore database, free Spark plan, always on.
2. Supabase: rejected by the user; its free projects pause after 7 days without use.
3. Own server with a database: more work and hosting to pay for or run; no benefit yet.

How the save is built (Claude's call): the town and its loot come from a seed, so a save stores
the seed and the home house and then only what changed since the run began. This keeps a save
far under Firestore's 1 MB document limit and makes offline and cloud saves the same data.

## Already set up in Firebase (2026-12-20)

- Project `filz-c10f6`, web app "FilZ web"; config in `js/firebase-config.js`.
- Sign-in: Email/Password and Google (support email: the user's Gmail, their choice).
- Allowed addresses: localhost, 127.0.0.1, filz-c10f6.firebaseapp.com, filz-c10f6.web.app.
- Firestore in asia-southeast1 (Singapore), production mode, rules from `firestore.rules`:
  `players/{uid}` (profile) and `players/{uid}/saves/{id}` (the run) are owner-only.
- Firebase web SDK 13.5.1 from gstatic.com, loaded on demand.

## Left to the builder

- Exact autosave moments beyond the three above, the save format, and how each system
  (map, vehicles, soldiers, camp, zombies) writes and reads its part.
- Sign-in screen layout within the existing start panel style.
- Error wording for sign-in failures (wrong password, no internet, popup blocked).
