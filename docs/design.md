# FilZ: design notes (working draft)

## The feeling: "one more house"

> It's getting dark. Your bag is half full. The pharmacy is two streets away and you
> can hear them gathering. You are thirsty, and your last bottle of water is gone.
> Do you push on, or turn back while you still can?

Every trip outside is a bet between greed and safety. You need food and water to keep
going, so turning back always costs something.

## Setting

Nasugbu, Batangas, a real town in the Philippines, built from OpenStreetMap: the
town center around the plaza and the parish church, the public market, the municipal
hall, village halls, schools, corner stores, eateries, pharmacies and clinics, every
house where it really stands, creeks, parked jeepneys and tricycles, coconut trees.

**You start somewhere random (the user asked; it was a house you picked before).** Every run
starts in a random house within 400 m of the town center, with your bed. Near the market is busy and
dangerous; at the edge of town is quiet, but every pharmacy run is long. The home picker screen
is kept in the code (js/picker.js) but not used.

**Buildings and streets (the user asked: no zigzag walls, gaps between houses, only roofs from
outside, smooth streets with curbs).** Every building is laid square to the 1 m tiles: one at an
angle is turned about its middle (shrunk a little if it would sit on a street or a neighbour);
an odd shape with a slanted side or a curve becomes a rectangle of the same floor area. Each
building keeps at least one tile of ground between it and the next, so no two share a wall.
Roofs cover the inside walls too: from outside you see only roofs, and the one you walk into
lifts. Streets keep their tiles for play, but are drawn as smooth strokes along their real lines:
a concrete curb with a gutter along every paved street, plain edges on dirt tracks.

## Core rules

- **The zombies see and hear.** They look the way they face, in a 120° wedge: about 14 m
  by day, 10 m at dusk, 6 m at night, and only 60% as far if you sneak. Walls and closed
  doors block the view. Spotting you takes a moment (quicker close up or running), so you
  can duck out of sight in time; one that spots you snarls, which brings the others near it.
  Once it loses sight of you, it goes to where it last saw you. Nothing on screen says whether
  one has seen or heard you (the user asked: no sight cones, no marks, no red eyes); its snarl
  and the way it moves are the only clues.
- **They hear up to 20 m, never further.** Footsteps, doors, searching, hammering,
  fighting and coughing all make noise. Walls and closed doors muffle it. Only the loudest
  sounds (a firecracker, breaking glass, a door giving way) carry the full 20 m.
- **You see only ahead (the user asked).** A 120° view the way you face (200° from a vehicle),
  with a soft edge; behind you is dark unless something is within 1.6 m, or in your flashlight
  or headlights.
- **Sounds are heard, not drawn (the user asked to remove the circles).** Zombies groan, growl
  when they have your scent, snarl when they see you, and shuffle when close; you hear their
  voices up to 24 m, a little further than they can hear you.
- **Vehicles are solid (the user asked).** You, zombies and soldiers go round a parked car;
  only a car moving fast enough knocks into them instead.
- **Aiming.** Hold the right mouse button to aim: you face the cursor and cannot run, and
  only then does a left click punch, strike or shoot. Not aiming, you face where you walk.
  Space still attacks where you face. On a touch screen, tapping the street aims and attacks.
- **How you move decides how loud you are:** sneak (silent, slow), walk (quiet), run (loud).
  Rice paddies splash; grass is softer than concrete.
- **A zombie that touches you grabs on.** You can shove it off or strike it, but
  fighting is loud and brings more of them.
- **Bash (V), the user asked.** No shot: a long gun drives the stock in (1 damage, a long
  stun), a pistol chops with the gun (1 damage), a knife, club or empty hands shove (no
  damage, a stun). Each hits everything in front of you within 1.25 m, breaks a grab and
  stops a reload. It is heard about 3.5 m away, far quieter than a shot (20 m).
- **The silent kill, the user asked.** Sneaking, with the knife in hand, a strike on one
  within 1.3 m that hasn't seen you, from behind it, kills it at once and makes no sound.
  Seen, face to face, or not sneaking, it is an ordinary stab.
- **Guns, and their price.** A pistol (8 rounds, two hits drop one) and a shotgun (5 shells,
  a spray of pellets) can be found: the police armory's gun lockers always hold both, bank guards
  often left a shotgun, and now and then a house has a pistol. Ammo goes in your pockets.
  Every shot is as loud as a sound can be (20 m), so each one brings everything around you.
- **Rooms (the user asked).** Houses are split by 1 m inside walls with open doorways into
  a living room, kitchen, dining room, bedrooms and a bathroom, by size: under 24 m² of floor
  is one room, under 50 a main room and a bathroom, under 100 adds a kitchen and a bedroom,
  bigger houses get it all. Each room has its own floor (wood, kitchen tile, bathroom tile,
  office carpet, concrete) and its own furniture, set against walls and facing in; the
  furniture never cuts off a doorway or a corner. Loot follows the room (medicine in
  bathrooms, food in kitchens). Your home's furniture is decoration except one cabinet, so
  the prep checklist still sends you out. The police station has a front desk, offices,
  barred holding cells, a locker room and an armory (gun lockers, ammo boxes); the jail an
  office and cells; the fire station an engine bay with the fire truck (it always carries a
  fire axe), crew quarters and a bathroom. The hospital (OpenStreetMap marks "Ospital ng
  Nasugbu" as a point on the Rural Health Unit's building; the town builder now lets that point
  win, and names it Nasugbu Hospital) has a reception, exam room, dispensary, a ward with
  rows of beds (bedside cabinets and IV stands between them), an operating room and a
  bathroom; clinics a waiting room, exam room and dispensary; pharmacies a shop floor (counter
  one step out from the back wall, shop shelves with an aisle around them, medicine shelves),
  a stockroom and a bathroom. Dispensaries and stockrooms are the surest medicine in town.
  The fire axe is a primary weapon: two hits drop
  one, and it stuns and pushes them back further than the machete.
- **Your character (the user asked).** The start screen asks your username first; then it shows
  your face, a Change username link and an Edit button. The look can only be changed there: once
  a run starts you stay as you are (the user asked; the pause menu has no Edit button). A Body tab: skin (6), hair style
  (short, long, ponytail, bun, cap, shaved) and hair or cap color (8). A Clothes tab: shirt (8),
  sleeves (long or short: short shows your arms), jacket (none, hoodie, jacket, vest) and its
  color (8), pants, shorts or skirt and their color (8), shoes (4). Both with a preview that
  walks on the spot and turns; from above, pants show as a band at the hips, a skirt wider,
  a hoodie as the hood on your back, a jacket as a collar, a vest with the shirt at the shoulders. A Face tab (the user
  asked for a highly editable face): face shape (oval, round, square, long, heart), eyes (round,
  almond, big, narrow, tired) and eye color (6), eyebrows (thin, thick, arched, furrowed,
  worried) and their color (same as hair, or 9; the user asked), nose (normal, small, wide, long,
  crooked), mouth and ears. No smile (the user asked
  to remove it: it is an outbreak): straight, frown, gritted teeth, worried, out of breath,
  biting lip. A Shape tab of 16 sliders (the user asked to edit the chin, cheeks and so on):
  head width, forehead, cheeks, cheekbones, jaw, chin length, chin shape; eye size, spacing,
  height, tilt; brow height; nose size; mouth width, height; lips. 50 is the picked face shape;
  Random rolls them mostly near the middle. A Details tab: a beard (stubble, goatee, beard) and its
  color, and a mustache (thin, full, handlebar) with its own color (the user asked; same as
  hair, or 9 each), glasses, sunglasses, a face mask, a bandana or a plaster and its color (the
  user asked; "Default" keeps each thing's own color), and marks (freckles, scar, bruise,
  dirt, mole). The front-view face blinks. From above in town only what shows at the front of
  the head is drawn: glasses, a mask, a bandana, a beard. Random keeps most rolls
  clean-shaven and bare-faced. Saved in localStorage; looks only, no effect on play. The name
  replaces "You" on the health panel.
- **The inventory (the user asked for this layout).** You standing in the middle, drawn from
  the front in what you have on (clothes found or your own) with your face from the editor;
  boxes round you for head, head gear, jacket, vest, shirt (one side), backpack, watch, legs,
  leg gear (the other), the three weapons in a row under you (1 primary: long guns, 2
  secondary: sidearms, 3 melee: blades and clubs; the user asked for each new slot), and a line
  with your role and what your clothes keep off. The bag below as six boxes or more,
  each with a picture of the thing (drawn in code, js/icons.js; your own clothes in your colors).
  Right-click (a tap on a phone) opens a menu with the name, what it is and what you can do; there
  is no details box (the user asked). A double-click does the main thing at once. Boxes drag:
  onto you to wear or hold, into the bag to take off or put away, bag to bag to sort, out of the
  panel to drop, ground to bag or onto you; the ghost under the pointer says what letting go does.
- **The ground.** Dropping something from the bag or hand puts it on the floor where you
  stand (a gun keeps what is loaded in it). Within 1.8 m and in sight, the inventory shows
  it in "On the ground" boxes with Take and Take all; the hint line says what is there.
  Fallen soldiers leave 2–4 shotgun shells.
- **The look (the user asked for a cool UI, readable text and nothing told by colour alone).**
  Every panel and card has one style: dark, a thin amber edge, an amber tick in the corner,
  square-ish corners. Text sizes are in rem on one scale (0.875, 1, 1.125, 1.25, 1.5, 2, 2.75,
  3.25), never under 0.875rem (14 px at the browser's normal size), lines 1.5 apart; the
  widths of panels that hold text are in rem too, so bigger text makes them wider. Health is a
  heart, a bar, a number and a word (Fine 70+, Hurt 35+, Badly hurt), the panel pulsing red
  when badly hurt; the needs panel says Fine, Hungry, Thirsty, Starving or Parched with a tick,
  a warning sign or a cross. The guide counts what is done ("2 of 5 done"). Two settings, kept
  with the others: Text size (Normal, or Large: 125%) and HUD (Full, or Minimal: just the next
  step of the guide, no place name, no item line, no need bars; the word still warns). Claude's
  calls: on a phone the weapon boxes show the item's picture instead of its name (three fit
  beside the touch buttons); the touch buttons keep their size with Large text (labels stay at
  14 px) so they still fit; a phone held upright shows the two newest messages, under the
  needs panel; a short screen (500 px or less) folds the guide to its next step.
- **Fight animation (the user asked for cooler animation).** Drawing only; the rules did not
  change. A zombie that is hit slides back over a moment from where it stood, twists, its head
  snapping back, with a spatter of blood. A killed one falls faster (0.34 s), thrown 0.3 m back
  along the blow, lands with a thud of dust and a small squash. Each muzzle flash is a little
  different, with a white-hot core, sparks thrown forward and smoke drifting off. Casings fly
  out hot (white), turn brass, bounce smaller each time with a shadow under them, and roll to
  a stop; shotgun shells are red with a brass base. Cards slide in when they first show (not
  each time they are redrawn), the HUD slides in from the edges, the bag from the right, new
  messages from above. With "reduce motion" on in the system, the sliding and pulsing stop.
- **The pause menu (the user asked).** Settings: volume (80 is the old loudness), sound on or
  off, zoom, screen shake, text size, HUD, full screen. Controls: every key that can change, with a button per
  action; click, press the new key. Two actions never share a key: they swap. The mouse, the
  arrows, Enter and Esc stay fixed. Under it, the game still asks for its default keys; the key
  you press is turned into the default one while you play (not in the menus or the editor), so
  phone buttons and the game rules did not change. Hints and messages show your keys. Quit to
  menu asks first, then ends the run.
- **A new game, step by step (the user drew it).** Start screen (your character; the very first
  username opens the editor) → role screen (Back keeps a saved run, Next makes the run and rolls
  the die for police and military) → intro → the town map → play. Try again and Play again open
  the role screen. Continue skips all of it.
- **The intro (Claude's words and timing).** About 16 seconds over the new town on Day 1 at
  06:30, the camera coming down from over the town to your home, four lines: a quiet morning;
  the radio and the evacuation camp; 2 pm and the checkpoints; "Get ready. Then get out."
  Enter, Esc, Space or Skip skips it. The game's opening toasts stay for those who skip.
- **The start screen (the user asked).** A panel down the left. Beside it the game's highlights
  (the user asked: "show only the highlights"), played with the game itself in the town that is
  loaded: the dead coming up a long street, a checkpoint fight, a night at home with a
  flashlight, a drive at dusk through a few of them, the helicopter coming down at the camp,
  then the title. The quiet morning and the checkpoints are the intro's now. You cannot be hurt
  in it, it has no sound, and a new run builds a fresh town. No highlights on a phone held
  upright (no room beside the panel).
- **Thrown things are your best tool:** an empty bottle shatters where it lands; a firecracker
  goes off in a string of bangs and pulls a crowd.
- **Your needs (Migo, the sick brother, was taken out at the user's request).** You get
  hungry (about 60 a game day) and thirsty (about 77 a day) on 0–100 bars in the Needs
  panel. Food and water bring them down; at 70 you are told; at 100 you lose health
  (5 and 6 an hour) and can die of it. Bandages and paracetamol heal.
- **The bag is the only way to use things (the user asked).** No number keys for the bag:
  G (BAG on a phone) opens it, and food, water, bandages, medicine, gas, throwables and
  spare weapons are used from there. Q still throws a bottle or firecracker at the cursor.
- **Clothes are loot (the user asked).** Bedroom wardrobes hold mostly clothes (hoodies,
  jackets, a work vest, T-shirts, a jersey, jeans, cargo pants, shorts, a skirt, a cap); the
  market has a few. Wear one from the bag: it replaces that part of your outfit for the run
  (a found piece you had on goes back in the bag). Take off brings back your own.
- **Clothes have stats, backpacks add room (the user asked).** Each piece keeps off part of a
  zombie's scratches (5 a second while it holds you) and bites (9, every 1.4–2.4 s), up to 75%
  in all; some add pockets, the heaviest slow you a little. Police vests, flak vests, helmets,
  camouflage and fire coats come from the police station, its armory and the fire station.
  Backpacks (school bag +2, hiking pack +4, rucksack +6) go in their own slot and show on your
  back; one can only come off if the bag still fits without it. Vests have their own slot, so one
  goes on over a jacket (the user asked to wear both). Gear (the user asked for watch, head and
  leg slots): a watch (without one the clock shows only the part of the day: Claude's call for
  what a watch is for), a headlamp (light 17 m and wider instead of 13 m), goggles, a face
  shield, knee pads, a thigh pouch (+1 slot).
- **Roles (the user asked).** Picked on their own screen after the start screen: police officer, marine, Special Action
  Force, Scout Ranger, firefighter, nurse, mechanic, civil engineer, carpenter, mason, fisher,
  jeepney driver. Each has a kit and perks (README has the table). Police and military are a
  die roll when the run is made: 4 or higher (half the time) gets it; otherwise a random
  everyday role. They start with guns loaded and ammo in the bag.
- **Day, dusk, night.** Scavenge by day. Be home by dusk. At night more of them come out
  of the dark, drawn toward the noise you made near the house. Board up
  windows and doors with plywood and stay quiet until morning.
- **Loot does not come back.** Nearby houses empty out, so every day you have to go
  further for food and water.
- **Before it starts.** Day 1 begins quiet: no zombies until 2 pm (about 7.5 real minutes: the clock runs 1 game minute a real second).
  A checklist shows what a sensible person would grab: food and water, bandages or medicine,
  a weapon, plywood, fuel. Resting on your bed (R) makes the time pass faster.
- **The way out: the evacuation camp.** When the outbreak starts, the radio names a camp
  at a random open spot far across town (the user asked): at least 450 m from home, among the
  good spots at least 75% as far as the farthest one, so usually 550–900 m (a court, a plaza, a
  field by a road). It has a
  fence, sandbags at the gate, tents, a flag and six soldiers. Inside are supplies for
  whoever makes it: a weapon rack (a loaded shotgun, a loaded pistol, a machete), a medical
  box (bandages, paracetamol) and a food box (water, sardines, noodles, bananas). Each box
  hands out one thing per press of E and does not refill.
  An arrow at the screen edge and a panel show the way.
- **Soldiers and checkpoints.** Soldiers are people, not turrets: they walk about their post
  (inside the fence or the sandbags), turn and shoot what comes within 16 m (each about
  every 2 s, most hits in two shots), and back away from one that gets too close. The dead
  go for any soldier they see within 10 m and bite the ones they reach; a soldier who falls
  gets back up 8 s later as one of them, still in uniform.
- **Checkpoints (the user asked for police ones and real layouts).** Each sits across a
  straight stretch of a street 6 m wide or more, 10 m from any corner, lined up with it: two
  rows of concrete barriers 3 m each way from the middle, each with a 3 m gap at the other
  side, so you zig-zag through; sandbag bunkers (a U open to the street) on open ground beside
  it, never on a building, a shallower one where the sidewalk is narrow, none without room;
  a vehicle parked at the curb beyond a row; an ammo crate in the middle (refilled every
  60 s). Barriers and sandbags stop walking and driving; shots fly over them. Three police
  checkpoints within 240 m of the police station (two officers with pistols, a police mobile
  flashing red and blue while they are up, pistol rounds; an officer drops rounds and rises
  in police blue) and five army ones further out (three soldiers, an army truck, rounds and
  shells). 130 m apart, 110 m from home, 120 m from the camp; fewer if there is no room. The
  town map marks police ones with a blue diamond and army ones with an olive square, each
  labelled. Saves from before this layout keep their camp but not their checkpoint people.
  The gunfire draws the dead: while you are within 90 m of a manned checkpoint, two
  or three more come every 7–12 s, until about 5 + 2 per day are around it. More military,
  more zombies.
- **Calling the rescue (the user asked).** Inside the gate, nothing happens until you call
  headquarters on the radio table by the tents (3 s, E). Headquarters asks for a flare and the
  flare gun appears on the table; take it and fire it into the sky from inside the camp. The
  flare goes up red, lights the camp for 30 s, is as loud as a gunshot, and starts the countdown.
- **Holding the camp.** From the flare, the camp must last five minutes until the
  helicopter comes. Waves come from one side at a time, slowly getting bigger, and they head
  for the middle of the camp. The soldiers miss some shots and need two hits per
  zombie, so later waves get through to you; an ammo crate in the camp is refilled every
  25 s. The clock only runs while you stay near the camp, and dawn does not stop the fight.
  When it runs out the helicopter comes in over the rooftops and lands, and you win when you
  reach it and climb in (E).
- **You lose** if you die: bitten, or from hunger or thirst.

## Accounts and saves

- **Offline or signed in.** The first start asks: Single player (offline, a username, kept in this
  browser) or Sign in (email and password, or Google, through Firebase). Signed in, the
  profile (look, username, role, settings, best day, zoom) lives on the account. The first
  sign-in in a browser offers to bring the offline profile and run along; the offline copy
  stays either way and comes back on Sign out.
- **One save per player.** Saved every minute of play, on pause and on quitting to the menu.
  Continue picks it up exactly; New game asks first. Dying or winning deletes it, so a run
  still ends for good.
- **What a save holds.** The town's seed (it rebuilds the same loot, camp and checkpoints)
  plus what changed: you and your bag, open, broken or boarded doors and windows, searched
  furniture, every vehicle, items on the ground, the camp and checkpoints, soldiers, and the
  living zombies (they come back where they were, wandering). About 8 KB.
- **No internet** never stops play: Firebase only loads on Sign in, and if it cannot, the
  game says "No internet. You can still play offline." and keeps going offline.
- **Mode.** Single player now; Co-op shows as "coming next".

## Not in this first version

Co-op, choosing a town other than Nasugbu, crafting and cooking.

## How the town keeps the game fair

- Zombies are kept around you, not spread over the whole square kilometre: about
  18 within 45 m by day on day 1, more each day and more at night. New ones appear
  26–44 m away, out of sight; ones left far behind fade away.
- Fewer appear right around your home by day, so the house is a safe place to come back to.
- At nightfall a horde gathers 24–40 m from home and heads for your door and your neighbours'.
- The town always has at least 4 pharmacies, 3 hardware stores and 2 clinics.

## Approaches considered

1. **Browser game: HTML, CSS and JavaScript with a canvas (chosen).** Nothing to install,
   opens in any browser, and easy to share later.
2. Python with pygame: needs Python and pygame installed, harder to share.
3. Roblox: good for multiplayer later, but a much bigger setup for a first playable.
