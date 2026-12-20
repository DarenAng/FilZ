'use strict';
// Shared constants and data tables.
// These are classic scripts (so index.html also works when double-clicked):
// every top-level name here is visible to the other scripts.

const TILE = 32; // screen pixels per tile at zoom 1

const T = Object.freeze({
  GRASS: 0, ROAD: 1, DIRT: 2, FLOOR: 3, WALL: 4, DOOR: 5, WINDOW: 6,
  JUNGLE: 7, PADDY: 8, DIKE: 9, COURT: 10, FURN: 11, VEHICLE: 12, BARRIER: 13, TREE: 14,
  WATER: 15, PAVED: 16,
});

const PLAYER_CFG = {
  radius: 0.3,
  speed: { sneak: 1.7, walk: 3.3, run: 5.6 },
  maxHp: 100,
  grabbedSlow: 0.45,
  reach: 1.5,
};

const ZOMBIE_CFG = {
  radius: 0.32,
  wanderSpeed: 0.6,
  chaseSpeed: 1.85,
  nightBoost: 1.25,
  hp: 3,
  grabDps: 10,        // pounding at you in an open vehicle
  scratch: 5,         // health a second while one has hold of you (clothes take some of it)
  bite: 9,            // one bite, now and then while it holds you
  biteEvery: [1.4, 2.4],
  maxAlive: 90,
};

// The town is far bigger than one screen, so zombies are kept around you rather than
// everywhere at once: new ones shuffle in out of sight, and far-off wanderers drift away.
const POPULATION = {
  radius: 45,          // count the ones within this many tiles of you
  spawnMin: 26,        // new ones appear at least this far away (beyond your light)
  spawnMax: 44,
  despawn: 80,         // wanderers further than this quietly leave
  homeClear: 16,       // by day, none appear this close to home
  day: (day) => Math.min(60, 14 + day * 4),
  night: (day) => Math.min(80, 24 + day * 5),
};

// What zombies can see. They look the way they face; walls and closed doors block the view.
// lit: how far they see you at night with your flashlight on.
// What you can see: a cone the way you face, as far as the light reaches, and a little all
// round you (close enough to feel). Nothing behind you: listen for them instead.
const VIEW_CFG = {
  fov: 120,       // how wide you look, in degrees
  driveFov: 200,  // in a vehicle: windows and mirrors
  near: 1.6,      // this close you notice them from any side
  soft: 12,       // degrees of half-seen edge either side of the cone
  turn: 14,       // how fast your view turns to where you face
};

const ZOMBIE_SIGHT = {
  day: 14, dusk: 10, night: 6, lit: 11, // how far they can spot you, in tiles (1 tile = 1 m)
  fov: 120,      // how wide they look, in degrees
  sneak: 0.6,    // sneaking, they only spot you this fraction as far
  near: 1.8,     // this close, they notice you from any side
  notice: 0.9,   // seconds to spot you at middle distance (quicker close up or running)
  keep: 1.35,    // once chasing, they keep you in sight this much further
};

// No zombie hears anything further away than this, however loud.
const HEARING_RANGE = 20;

// How far each sound carries, in tiles, before walls soften it (never past HEARING_RANGE).
const NOISE = {
  walk: 2.8, run: 7, sneakWet: 1.4,
  door: 3.2, doorSneak: 1.5,
  search: 1.6, hammer: 12,
  shove: 3.5,
  shatter: 15, firecracker: 20,
  bashDoor: 10, bashWindow: 9, windowBreak: 15, doorBreak: 15,
  groan: 3, growl: 3.5, snarl: 4.5, hurt: 4,
  gunshot: 20, reload: 1.2,
  // Vehicles: the engine idles at 8 m and gets louder with speed (capped at 20 like everything else).
  engine: 8, enginePerSpeed: 0.8, engineStart: 12, horn: 20, crash: 15, carhit: 6,
};

// Vehicles. Sizes in metres (the body as drawn), speeds in m/s, turn in radians per second.
// Fuel is a share of the tank; fuelUse is how much of it one metre of driving burns.
const VEHICLE_TYPES = {
  jeepney:  { name: 'jeepney',  len: 5.0, wid: 2.0, maxSpeed: 11, accel: 3.0, brake: 9,  turn: 1.3, fuelUse: 1 / 2600, hp: 160, open: false },
  car:      { name: 'car',      len: 4.0, wid: 1.8, maxSpeed: 14, accel: 4.4, brake: 10, turn: 1.6, fuelUse: 1 / 3200, hp: 110, open: false },
  tricycle: { name: 'tricycle', len: 2.2, wid: 1.4, maxSpeed: 9,  accel: 4.0, brake: 8,  turn: 2.1, fuelUse: 1 / 4000, hp: 60,  open: true },
  // At the checkpoints (js/soldiers.js).
  police:   { name: 'police mobile', len: 4.4, wid: 1.9, maxSpeed: 15, accel: 4.6, brake: 10, turn: 1.6, fuelUse: 1 / 3000, hp: 130, open: false },
  truck:    { name: 'army truck', len: 6.4, wid: 2.4, maxSpeed: 10, accel: 2.4, brake: 7, turn: 1.0, fuelUse: 1 / 1800, hp: 280, open: false },
};
// How well a vehicle goes on each kind of ground (share of top speed).
const DRIVE_GRIP = {
  [T.ROAD]: 1, [T.PAVED]: 1, [T.COURT]: 0.9, [T.DIRT]: 0.75, [T.GRASS]: 0.6, [T.PADDY]: 0.3,
};

// V: hit with what is in your hand, up close. A long gun's stock (butt), a pistol (whip), or both
// hands (shove, also with a blade or club in hand). dmg in hits, knock in metres, stun in seconds.
const BASH = {
  time: 0.35, wait: 0.6, reach: 1.25, arc: 1.1,
  butt: { dmg: 1, knock: 1.1, stun: 1.4, noise: 3.5 },
  whip: { dmg: 1, knock: 0.6, stun: 0.9, noise: 3 },
  shove: { dmg: 0, knock: 1.0, stun: 1.0, noise: 3.5 },
};
// Sneaking up behind one with the knife: a silent kill. behind: how far round from where it faces
// you must be (radians); time: how long the takedown takes.
const TAKEDOWN = { reach: 1.3, behind: (100 * Math.PI) / 180, time: 0.6 };

const STEP_INTERVAL = { sneak: 0.62, walk: 0.45, run: 0.3 };

// Footstep loudness and walking speed by what is underfoot.
const TERRAIN_NOISE = {
  [T.GRASS]: 0.8, [T.ROAD]: 1, [T.DIRT]: 0.9, [T.FLOOR]: 1.1, [T.PADDY]: 1.8,
  [T.DIKE]: 0.85, [T.COURT]: 1.05, [T.DOOR]: 1.1, [T.WINDOW]: 1.3, [T.PAVED]: 1.05,
};
const TERRAIN_SPEED = { [T.PADDY]: 0.6 };

// Clock, in minutes after midnight. Day runs 06:00-20:00, night 20:00-06:00.
const TIME_CFG = {
  dayStart: 6 * 60, dusk: 18 * 60, night: 20 * 60,
  // One game minute every real second, day and night (the user asked for a slower clock):
  // a day takes 24 real minutes, the quiet morning before 2 pm about 7.5.
  dayRealSec: 840,   // 14 game hours of daylight
  nightRealSec: 600, // 10 game hours of night
  restBoost: 10,     // resting in bed: the night goes by in a minute
};

const GROUND_REACH = 1.8; // how close you must be to pick something up off the ground
const BAG_SIZE = 6;    // the bag (G); keys 1 and 2 are your two hands' weapons

// Your hunger and thirst, 0 (fine) to 100, climbing every game hour. At 100 they cost you health.
const NEEDS = {
  start: 10,
  hunger: 2.5,   // per game hour: about 60 a day
  thirst: 3.2,   // about 77 a day
  starve: 5,     // health lost per game hour at 100 hunger
  parched: 6,    // and at 100 thirst
  warn: 70,      // when you are told
};

const ITEMS = {
  sardines:    { name: 'Sardines', short: 'SARDINES', kind: 'food', food: 35, color: '#d9a441', desc: 'Canned sardines. A filling meal.' },
  noodles:     { name: 'Instant noodles', short: 'NOODLES', kind: 'food', food: 25, color: '#e6c24f', desc: 'Fine to eat dry.' },
  banana:      { name: 'Bananas', short: 'BANANAS', kind: 'food', food: 20, color: '#e8d35a', desc: 'A hand of bananas.' },
  water:       { name: 'Bottled water', short: 'WATER', kind: 'water', water: 45, color: '#6fb7d9', desc: 'Clean drinking water.' },
  medicine:    { name: 'Paracetamol', short: 'MEDICINE', kind: 'medicine', heal: 15, color: '#e46a6a', desc: 'Takes the edge off. Heals a little.' },
  bandage:     { name: 'Bandage', short: 'BANDAGE', kind: 'heal', heal: 35, color: '#ece4d2', desc: 'Patches you up.' },
  bottle:      { name: 'Empty bottle', short: 'BOTTLE', kind: 'throw', color: '#7fae8f', desc: 'Throw it. It shatters where it lands.' },
  firecracker: { name: 'Firecracker', short: 'FIRECRACKER', kind: 'throw', color: '#e0503c', desc: 'Throw it. A string of bangs pulls them in.' },
  plank:       { name: 'Plywood', short: 'PLYWOOD', kind: 'plank', color: '#b98a52', desc: 'Hold {e} at a window or door to board it up.' },
  gascan:      { name: 'Gas can', short: 'GAS CAN', kind: 'fuel', fuel: 0.5, color: '#c8432f', desc: 'Half a tank. Use it beside a vehicle or while driving.' },
  // Weapons go in a hand slot: 1 is the primary (a long gun), 2 the secondary (a sidearm), 3 the
  // melee weapon (a blade or a club). long: drawn longer when it lies on the ground.
  machete:     { name: 'Machete', short: 'MACHETE', kind: 'weapon', slot: 'melee', long: true, dmg: 2, noise: 4, color: '#c7ccd1', desc: 'A long blade. Two hits drop one.' },
  axe:         { name: 'Fire axe', short: 'FIRE AXE', kind: 'weapon', slot: 'melee', long: true, dmg: 2, noise: 5, stun: 1.4, knock: 1.4, color: '#c23b2a', desc: 'Heavy. Two hits drop one, and it knocks them back.' },
  pipe:        { name: 'Steel pipe', short: 'PIPE', kind: 'weapon', slot: 'melee', long: true, dmg: 1, noise: 5, stun: 1.6, color: '#9aa3ab', desc: 'Heavy and loud. Knocks them down for longer.' },
  knife:       { name: 'Kitchen knife', short: 'KNIFE', kind: 'weapon', slot: 'melee', dmg: 1, noise: 2, color: '#d9dcdf', desc: 'Quiet. Takes three stabs.' },
  // Guns: hold one (1 or 2), then click or press Space to shoot where the cursor is. R reloads.
  pistol:      { name: 'Pistol', short: 'PISTOL', kind: 'gun', slot: 'secondary', ammo: 'rounds', mag: 8, dmg: 2, pellets: 1, spread: 0.035,
                 range: 18, rate: 0.3, reload: 1.3, muzzle: 0.64, color: '#55595f',
                 desc: 'Two hits drop one. Every shot is heard 20 m away.' },
  shotgun:     { name: 'Shotgun', short: 'SHOTGUN', kind: 'gun', slot: 'primary', long: true, ammo: 'shells', mag: 5, dmg: 1, pellets: 7, spread: 0.2,
                 range: 11, rate: 0.85, reload: 0.5, perShell: true, muzzle: 0.82, color: '#7a5534',
                 desc: 'A spray of pellets. Up close it drops anything. Loud.' },
  // Clothes: Wear one from the bag and you have it on (what you had on goes in the bag, if you found it).
  hoodie:      { name: 'Gray hoodie', short: 'HOODIE', kind: 'clothes', wearSlot: 'top', wear: { jacket: 'hoodie', jacketColor: '#7a7e82' }, color: '#7a7e82', desc: 'A gray pullover hoodie.' },
  redhoodie:   { name: 'Red hoodie', short: 'HOODIE', kind: 'clothes', wearSlot: 'top', wear: { jacket: 'hoodie', jacketColor: '#9a3a32' }, color: '#9a3a32', desc: 'A red pullover hoodie.' },
  denim:       { name: 'Denim jacket', short: 'JACKET', kind: 'clothes', wearSlot: 'top', wear: { jacket: 'jacket', jacketColor: '#3b5a85' }, color: '#3b5a85', desc: 'A worn denim jacket.' },
  blackjacket: { name: 'Black jacket', short: 'JACKET', kind: 'clothes', wearSlot: 'top', wear: { jacket: 'jacket', jacketColor: '#2f3236' }, color: '#2f3236', desc: 'A black zip jacket.' },
  vest:        { name: 'Work vest', short: 'VEST', kind: 'clothes', wearSlot: 'vest', wear: { vestColor: '#d9b23a', vestStripes: true }, color: '#d9b23a', desc: 'A bright yellow work vest.' },
  tshirt:      { name: 'White T-shirt', short: 'T-SHIRT', kind: 'clothes', wearSlot: 'shirt', wear: { shirt: '#e8e4da', sleeves: 'short' }, color: '#e8e4da', desc: 'A plain white T-shirt.' },
  jersey:      { name: 'Basketball jersey', short: 'JERSEY', kind: 'clothes', wearSlot: 'shirt', wear: { shirt: '#d9b23a', sleeves: 'short' }, color: '#c9a22a', desc: 'A yellow jersey from the village league.' },
  jeans:       { name: 'Jeans', short: 'JEANS', kind: 'clothes', wearSlot: 'legs', wear: { pants: 'long', pantsColor: '#3b5a85' }, color: '#3b5a85', desc: 'Blue jeans.' },
  cargo:       { name: 'Cargo pants', short: 'CARGO', kind: 'clothes', wearSlot: 'legs', wear: { pants: 'long', pantsColor: '#5a6340' }, color: '#5a6340', desc: 'Olive cargo pants.' },
  shorts:      { name: 'Shorts', short: 'SHORTS', kind: 'clothes', wearSlot: 'legs', wear: { pants: 'shorts', pantsColor: '#b09a6a' }, color: '#b09a6a', desc: 'Khaki shorts.' },
  skirt:       { name: 'Skirt', short: 'SKIRT', kind: 'clothes', wearSlot: 'legs', wear: { pants: 'skirt', pantsColor: '#2a3550' }, color: '#2a3550', desc: 'A navy skirt.' },
  cap:         { name: 'Red cap', short: 'CAP', kind: 'clothes', wearSlot: 'head', wear: { hairStyle: 'cap', hair: '#b8483a' }, color: '#b8483a', desc: 'A red baseball cap.' },
  // Gear from the police, the army and the fire station: it keeps teeth and nails off you better.
  policevest:  { name: 'Police vest', short: 'VEST', kind: 'clothes', wearSlot: 'vest', wear: { vestColor: '#2b3a55', vestStripes: true }, color: '#2b3a55', desc: 'A dark blue duty vest.' },
  flakvest:    { name: 'Flak vest', short: 'FLAK VEST', kind: 'clothes', wearSlot: 'vest', wear: { vestColor: '#4a5233', vestStripes: false }, color: '#4a5233', desc: 'Heavy plates front and back.' },
  firecoat:    { name: 'Turnout coat', short: 'COAT', kind: 'clothes', wearSlot: 'top', wear: { jacket: 'jacket', jacketColor: '#c9a23a' }, color: '#c9a23a', desc: 'A firefighter\'s thick coat.' },
  camo:        { name: 'Camo pants', short: 'CAMO', kind: 'clothes', wearSlot: 'legs', wear: { pants: 'long', pantsColor: '#4f5a3a' }, color: '#4f5a3a', desc: 'Army trousers with deep pockets.' },
  helmet:      { name: 'Combat helmet', short: 'HELMET', kind: 'clothes', wearSlot: 'head', wear: { hairStyle: 'cap', hair: '#4a5233' }, color: '#4a5233', desc: 'A steel army helmet.' },
  firehelmet:  { name: 'Fire helmet', short: 'HELMET', kind: 'clothes', wearSlot: 'head', wear: { hairStyle: 'cap', hair: '#c23b2a' }, color: '#c23b2a', desc: 'A red firefighter\'s helmet.' },
  // Backpacks go on your back: each one makes the bag bigger.
  schoolbag:   { name: 'School backpack', short: 'BACKPACK', kind: 'clothes', wearSlot: 'back', pack: 2, wear: {}, color: '#3a6ea5', desc: 'A kid\'s school backpack.' },
  hikingpack:  { name: 'Hiking backpack', short: 'BACKPACK', kind: 'clothes', wearSlot: 'back', pack: 4, wear: {}, color: '#c0612b', desc: 'A big pack with a frame.' },
  rucksack:    { name: 'Military rucksack', short: 'RUCKSACK', kind: 'clothes', wearSlot: 'back', pack: 6, wear: {}, color: '#56603f', desc: 'An army pack. Holds a lot.' },
  // A watch on your wrist: you know the exact time only while you wear one.
  watch:       { name: 'Wristwatch', short: 'WATCH', kind: 'clothes', wearSlot: 'wrist', wear: {}, color: '#c9a646', desc: 'An old steel watch. While you wear a watch, you know the exact time.' },
  digiwatch:   { name: 'Digital watch', short: 'WATCH', kind: 'clothes', wearSlot: 'wrist', wear: {}, color: '#3a3d42', desc: 'A cheap digital watch. While you wear a watch, you know the exact time.' },
  // Head gear goes on over whatever is on your head.
  headlamp:    { name: 'Headlamp', short: 'HEADLAMP', kind: 'clothes', wearSlot: 'headgear', wear: {}, color: '#e0b84a', desc: 'A lamp on a strap. Your light ({b}) reaches further and wider.' },
  goggles:     { name: 'Safety goggles', short: 'GOGGLES', kind: 'clothes', wearSlot: 'headgear', wear: {}, color: '#9fc4d0', desc: 'Clear plastic goggles. They keep blood out of your eyes.' },
  faceshield:  { name: 'Face shield', short: 'SHIELD', kind: 'clothes', wearSlot: 'headgear', wear: {}, color: '#b8d4dc', desc: 'A clear visor over the whole face.' },
  // Leg gear goes on over your pants.
  kneepads:    { name: 'Knee pads', short: 'KNEE PADS', kind: 'clothes', wearSlot: 'leggear', wear: {}, color: '#3a3d42', desc: 'Hard plastic over the knees.' },
  thighpouch:  { name: 'Thigh pouch', short: 'POUCH', kind: 'clothes', wearSlot: 'leggear', wear: {}, color: '#56603f', desc: 'A pouch strapped to your leg.' },
  // On the camp's radio table once headquarters asks for it: fire it into the sky over the camp.
  flaregun:    { name: 'Flare gun', short: 'FLARE GUN', kind: 'flare', color: '#e06a2a', desc: 'One red flare. Fire it into the sky over the camp so the helicopter can find you.' },
  // Ammo goes in your pockets, not your bag.
  rounds:      { name: 'Pistol rounds', short: 'ROUNDS', kind: 'ammo', amount: [6, 12], color: '#c9a646', desc: 'For the pistol.' },
  shells:      { name: 'Shotgun shells', short: 'SHELLS', kind: 'ammo', amount: [3, 6], color: '#b8402f', desc: 'For the shotgun.' },
};

// What each piece of clothing does for you. scratch and bite: how much of a scratch or a bite it
// keeps off you (percent; what you wear adds up, to at most 75). pockets: more room in the bag.
// slow: heavy, so you move a little slower (a fraction off your speed). light: your flashlight
// reaches further and wider.
const CLOTHES_STATS = {
  hoodie: { scratch: 10, bite: 5 },
  redhoodie: { scratch: 10, bite: 5 },
  denim: { scratch: 20, bite: 10 },
  blackjacket: { scratch: 15, bite: 8 },
  vest: { scratch: 5, pockets: 1 },
  tshirt: { scratch: 3 },
  jersey: { scratch: 3 },
  jeans: { scratch: 12, bite: 6 },
  cargo: { scratch: 10, bite: 4, pockets: 1 },
  shorts: {},
  skirt: {},
  cap: { scratch: 3 },
  policevest: { scratch: 25, bite: 25, pockets: 1 },
  flakvest: { scratch: 30, bite: 35, slow: 0.05 },
  firecoat: { scratch: 35, bite: 30, slow: 0.05 },
  camo: { scratch: 14, bite: 8, pockets: 1 },
  helmet: { scratch: 10, bite: 10 },
  firehelmet: { scratch: 10, bite: 8 },
  schoolbag: {},
  hikingpack: {},
  rucksack: { slow: 0.02 },
  watch: {},
  digiwatch: {},
  headlamp: { light: 1 },
  goggles: { scratch: 4 },
  faceshield: { scratch: 8, bite: 6 },
  kneepads: { scratch: 5, bite: 4 },
  thighpouch: { pockets: 1 },
};
for (const [id, st] of Object.entries(CLOTHES_STATS)) ITEMS[id].stats = st;
// Your own clothes from the character editor count too, by what they are.
const OWN_CLOTHES_STATS = {
  hoodie: { scratch: 10, bite: 5 }, jacket: { scratch: 15, bite: 8 }, vest: { scratch: 5 },
  shirt: { scratch: 3 }, long: { scratch: 10, bite: 5 }, cap: { scratch: 3 },
};
const DEFENSE_MAX = 75;

// Who you were before it started. Police and military roles start armed, but you only get one if
// the die comes up 4 or higher (half the time); otherwise you get one of the everyday roles.
// kit: what you start with (guns come loaded, clothes and packs go on). perk: what changes in play.
const ROLES = {
  police:      { name: 'Police officer', force: true, group: 'Police', kit: ['pistol', 'policevest', 'watch'], ammo: { rounds: 24 },
                 perk: { aim: 0.6, crate: 2 },
                 perks: ['Steady aim: your shots spread 40% less.', 'Soldiers trust the badge: checkpoint crates give you twice the ammo.'] },
  marine:      { name: 'Marine', force: true, group: 'Military', kit: ['shotgun', 'knife', 'helmet', 'rucksack', 'watch'], ammo: { shells: 15 },
                 perk: { hp: 25, run: 1.1 },
                 perks: ['Tough: 125 health instead of 100.', 'Fit: runs 10% faster.'] },
  saf:         { name: 'Special Action Force', force: true, group: 'Military', kit: ['pistol', 'shotgun', 'flakvest', 'kneepads', 'watch'], ammo: { rounds: 16, shells: 10 },
                 perk: { reload: 0.6, aim: 0.75 },
                 perks: ['Fast hands: reloads 40% faster.', 'Trained aim: every gun spreads 25% less.'] },
  ranger:      { name: 'Scout Ranger', force: true, group: 'Military', note: 'the Musang', kit: ['pistol', 'machete', 'camo', 'rucksack', 'watch'], ammo: { rounds: 16 },
                 perk: { quiet: 0.6, seen: 0.75, blade: 1 },
                 perks: ['Quiet feet: your steps carry 40% less far.', 'Hard to spot: the dead see you from 25% closer.', 'Blade work: machete and knife hit one harder.'] },
  firefighter: { name: 'Firefighter', kit: ['axe', 'firecoat', 'firehelmet', 'headlamp'],
                 perk: { hp: 15, heavy: 1.5 },
                 perks: ['Tough: 115 health instead of 100.', 'Heavy hitter: the fire axe and steel pipe knock them down 50% longer.'] },
  nurse:       { name: 'Nurse', kit: ['bandage', 'bandage', 'medicine', 'watch'],
                 perk: { heal: 1.6 },
                 perks: ['Bandages and medicine heal 60% more.'] },
  mechanic:    { name: 'Mechanic', kit: ['pipe', 'gascan'],
                 perk: { carHurt: 0.6, fuel: 0.8 },
                 perks: ['Vehicles you drive take 40% less damage.', 'Vehicles use 20% less fuel.'] },
  engineer:    { name: 'Civil engineer', kit: ['plank', 'plank'],
                 perk: { boardHp: 2 },
                 perks: ['Builds it right: windows and doors you board up take twice the beating.'] },
  carpenter:   { name: 'Carpenter', kit: ['plank', 'plank', 'plank', 'goggles'],
                 perk: { boardFast: 0.5 },
                 perks: ['Boards up twice as fast.'] },
  mason:       { name: 'Mason', kit: ['pipe', 'kneepads'],
                 perk: { melee: 1, bag: 2 },
                 perks: ['Strong arms: every hit with a weapon lands one harder.', 'Used to heavy loads: two more bag slots.'] },
  fisher:      { name: 'Fisher', kit: ['knife', 'sardines', 'water'],
                 perk: { needs: 0.7 },
                 perks: ['Used to long days at sea: hunger and thirst grow 30% slower.'] },
  driver:      { name: 'Jeepney driver', kit: ['gascan', 'water'],
                 perk: { carSpeed: 1.15, fuel: 0.75 },
                 perks: ['Knows the streets: vehicles go 15% faster.', 'Vehicles use 25% less fuel.'] },
};
const ROLE_KEY = 'filz-role';
// The role you picked on the start screen, kept for next time.
const RoleChoice = {
  get() {
    try {
      const v = localStorage.getItem(ROLE_KEY);
      if (ROLES[v]) return v;
    } catch { /* no storage */ }
    return 'police';
  },
  set(id) {
    if (!ROLES[id]) return;
    try { localStorage.setItem(ROLE_KEY, id); } catch { /* private mode */ }
  },
};

// What a searched container can hold, by building type.
const LOOT = {
  house:    { rolls: [1, 2], table: [['sardines', 3], ['noodles', 3], ['water', 4], ['bottle', 3], ['bandage', 1.5], ['medicine', 0.7], ['plank', 1], ['machete', 0.5], ['knife', 0.8], ['gascan', 0.4], ['rounds', 0.3], ['pistol', 0.07], [null, 3]] },
  store:    { rolls: [1, 3], table: [['digiwatch', 0.3], ['headlamp', 0.3], ['sardines', 4], ['noodles', 5], ['water', 5], ['bottle', 2], ['firecracker', 1.3], ['gascan', 0.6], ['schoolbag', 0.3], [null, 1]] },
  pharmacy: { rolls: [1, 2], table: [['faceshield', 0.4], ['medicine', 5], ['bandage', 4], ['water', 1], ['shells', 0.3], [null, 1]] },
  market:   { rolls: [1, 2], table: [['digiwatch', 0.4], ['kneepads', 0.2], ['banana', 4], ['sardines', 2], ['water', 2], ['bottle', 2], ['machete', 1], ['knife', 0.8],
             ['tshirt', 0.6], ['jersey', 0.5], ['shorts', 0.5], ['cap', 0.5], ['hoodie', 0.3], ['schoolbag', 0.4], [null, 2]] },
  school:   { rolls: [1, 2], table: [['noodles', 2], ['water', 3], ['bottle', 3], ['bandage', 1], ['schoolbag', 1.5], [null, 3]] },
  chapel:   { rolls: [1, 2], table: [['water', 3], ['banana', 1], ['medicine', 0.8], ['bottle', 1], [null, 3]] },
  hall:     { rolls: [1, 2], table: [['bandage', 3], ['water', 2], ['plank', 2], ['firecracker', 1], ['medicine', 1], ['pipe', 1], ['rounds', 0.4], [null, 2]] },
  // By sign rather than type: the police station's lockers, and a bank guard's post.
  police:   { rolls: [1, 2], table: [['faceshield', 0.4], ['thighpouch', 0.4], ['watch', 0.3], ['pistol', 0.5], ['shotgun', 0.3], ['rounds', 4], ['shells', 3], ['bandage', 2], ['water', 1], ['policevest', 0.5], [null, 3]] },
  bank:     { rolls: [1, 2], table: [['shotgun', 0.5], ['shells', 2], ['rounds', 1], ['water', 1], [null, 3]] },
  health:   { rolls: [1, 2], table: [['faceshield', 0.5], ['medicine', 5], ['bandage', 4], [null, 1]] },
  hardware: { rolls: [1, 2], table: [['headlamp', 1], ['goggles', 1], ['kneepads', 0.8], ['plank', 6], ['pipe', 2], ['machete', 1.5], ['gascan', 1.5], ['bottle', 1], ['hikingpack', 0.4], [null, 1]] },
  eatery:   { rolls: [1, 2], table: [['sardines', 2], ['noodles', 2], ['banana', 1], ['water', 3], ['bottle', 2], ['knife', 1], [null, 1]] },
  // By room: in a house, and in the police and fire stations.
  kitchen:  { rolls: [1, 1], table: [['sardines', 3], ['noodles', 3], ['water', 4], ['bottle', 2.5], ['banana', 1], ['knife', 0.9], [null, 4]] },
  bath:     { rolls: [1, 1], table: [['bandage', 3], ['medicine', 1.4], [null, 3]] },
  // A bedroom wardrobe: mostly clothes.
  wardrobe: { rolls: [1, 2], table: [['watch', 0.5], ['digiwatch', 0.4], ['kneepads', 0.2], ['hoodie', 1.2], ['redhoodie', 0.8], ['denim', 1], ['blackjacket', 1], ['vest', 0.5], ['tshirt', 1.2], ['jersey', 0.8],
             ['jeans', 1.3], ['cargo', 0.8], ['shorts', 1.2], ['skirt', 0.8], ['cap', 0.8], ['bandage', 0.4], ['schoolbag', 0.4], ['hikingpack', 0.2], [null, 2.5]] },
  bedroom:  { rolls: [1, 1], table: [['watch', 0.5], ['digiwatch', 0.4], ['headlamp', 0.3], ['bandage', 1], ['medicine', 0.5], ['machete', 0.5], ['firecracker', 0.7], ['rounds', 0.35], ['pistol', 0.08], ['water', 0.8], ['schoolbag', 0.5], ['hikingpack', 0.15], [null, 4]] },
  living:   { rolls: [1, 1], table: [['bottle', 2], ['firecracker', 0.6], ['plank', 1], ['gascan', 0.4], ['water', 1], ['pipe', 0.3], [null, 4]] },
  office:   { rolls: [1, 1], table: [['water', 2], ['bandage', 1.5], ['rounds', 1], ['medicine', 0.5], [null, 3]] },
  lockers:  { rolls: [1, 2], table: [['thighpouch', 0.5], ['faceshield', 0.3], ['watch', 0.3], ['rounds', 3], ['shells', 2], ['bandage', 2], ['water', 1.5], ['pistol', 0.3], ['policevest', 0.6], ['rucksack', 0.2], [null, 3]] },
  armory:   { rolls: [1, 2], table: [['thighpouch', 0.5], ['kneepads', 0.5], ['watch', 0.3], ['rounds', 4], ['shells', 4], ['pistol', 0.6], ['shotgun', 0.4], ['flakvest', 0.3], ['helmet', 0.4], ['camo', 0.3], ['rucksack', 0.3], [null, 1]] },
  ammo:     { rolls: [1, 2], table: [['rounds', 3], ['shells', 3]] },
  fire:     { rolls: [1, 2], table: [['headlamp', 0.8], ['goggles', 0.4], ['faceshield', 0.4], ['axe', 0.6], ['bandage', 3], ['water', 2], ['gascan', 1], ['plank', 1], ['firecoat', 0.6], ['firehelmet', 0.6], [null, 2]] },
  // Hospital, clinic and pharmacy rooms.
  clinic:     { rolls: [1, 1], table: [['bandage', 3], ['medicine', 2], ['water', 1], [null, 3]] },
  medical:    { rolls: [1, 2], table: [['medicine', 4], ['bandage', 4], [null, 2]] },
  dispensary: { rolls: [1, 2], table: [['medicine', 6], ['bandage', 3], [null, 1]] },
  ward:       { rolls: [1, 1], table: [['water', 2], ['bandage', 2], ['medicine', 1], ['banana', 1], [null, 3]] },
  surgery:    { rolls: [1, 2], table: [['bandage', 5], ['medicine', 1], ['knife', 0.4], [null, 2]] },
};

const BUILDING_TYPES = {
  home:     { sign: null,                floor: 'wood',     containers: 0, kinds: ['cabinet'] },
  house:    { sign: null,                floor: 'wood',     containers: 3, kinds: ['cabinet', 'ref', 'drawer'] },
  store:    { sign: 'CORNER STORE',      floor: 'tile',     containers: 3, kinds: ['shelf'] },
  pharmacy: { sign: 'PHARMACY',          floor: 'tile',     containers: 4, kinds: ['shelf'] },
  market:   { sign: 'MARKET',            floor: 'concrete', containers: 3, kinds: ['stall'] },
  school:   { sign: 'ELEMENTARY SCHOOL', floor: 'tile',     containers: 4, kinds: ['locker'] },
  chapel:   { sign: 'CHAPEL',            floor: 'chapel',   containers: 1, kinds: ['cabinet'] },
  hall:     { sign: 'VILLAGE HALL',      floor: 'tile',     containers: 4, kinds: ['cabinet', 'desk'] },
  health:   { sign: 'HEALTH CENTER',     floor: 'tile',     containers: 3, kinds: ['cabinet'] },
  hardware: { sign: 'HARDWARE',          floor: 'concrete', containers: 5, kinds: ['rack'] },
  eatery:   { sign: 'EATERY',            floor: 'tile',     containers: 3, kinds: ['counter', 'ref'] },
};

const FURNITURE = {
  bed:     { label: 'bed',          color: '#6b4a2e' },
  cabinet: { label: 'cabinet',      color: '#7a5534' },
  ref:     { label: 'refrigerator', color: '#d5d9d3' },
  drawer:  { label: 'drawer',       color: '#8a6440' },
  shelf:   { label: 'shelf',        color: '#a77b4b' },
  stall:   { label: 'market stall', color: '#8d6a43' },
  locker:  { label: 'locker',       color: '#5f7a86' },
  desk:    { label: 'desk',         color: '#9b7a52' },
  altar:   { label: 'altar',        color: '#d9d2c0' },
  pew:     { label: 'pew',          color: '#6b4a2e' },
  rack:    { label: 'rack',         color: '#6d7378' },
  counter: { label: 'counter',      color: '#8f8a80' },
  table:   { label: 'table',        color: '#8a6440' },
  hoop:    { label: 'hoop',         color: '#c9c9c9' },
  tomb:    { label: 'tomb',         color: '#b9b4a8' },
  // Rooms in houses
  sofa:      { label: 'sofa',             color: '#7d5a4a' },
  tv:        { label: 'TV stand',         color: '#5a4330' },
  lowtable:  { label: 'coffee table',     color: '#8a6440' },
  dining:    { label: 'dining table',     color: '#8a6440' },
  stove:     { label: 'stove',            color: '#d7d4cc' },
  sink:      { label: 'kitchen sink',     color: '#b8b2a6' },
  toilet:    { label: 'toilet',           color: '#f0f0ec' },
  basin:     { label: 'medicine cabinet', color: '#f0f0ec' },
  drum:      { label: 'water drum',       color: '#2f6fb3' },
  wardrobe:  { label: 'wardrobe',         color: '#6b4a2e' },
  // The police station, the jail and the fire station
  bench:     { label: 'bench',            color: '#8a6440' },
  filing:    { label: 'filing cabinet',   color: '#7d858c' },
  bars:      { label: 'cell bars',        color: '#3a3f45' },
  cot:       { label: 'cot',              color: '#7d858c' },
  gunlocker: { label: 'gun locker',       color: '#3c4148' },
  ammobox:   { label: 'ammo box',         color: '#4e5a38' },
  firetruck: { label: 'fire truck',       color: '#c23b2a' },
  bunk:      { label: 'bunk bed',         color: '#6d7378' },
  gear:      { label: 'gear rack',        color: '#c9a64a' },
  hose:      { label: 'hose reel',        color: '#c23b2a' },
  hbed:      { label: 'hospital bed',     color: '#9aa3ab' },
  bedside:   { label: 'bedside cabinet',  color: '#d8d4ca' },
  ivstand:   { label: 'IV stand',         color: '#7d858c' },
  wheelchair:{ label: 'wheelchair',       color: '#3c4148' },
  exambed:   { label: 'exam table',       color: '#5f8fa8' },
  medcab:    { label: 'supply cabinet',   color: '#e8ece9' },
  medshelf:  { label: 'medicine shelf',   color: '#e8e4da' },
  medfridge: { label: 'medicine fridge',  color: '#f0f2f2' },
  optable:   { label: 'operating table',  color: '#3f7f8c' },
  cart:      { label: 'instrument cart',  color: '#c9cfd6' },
  monitor:   { label: 'heart monitor',    color: '#141619' },
  aisle:     { label: 'store shelf',      color: '#d9d4c8' },
  stockbox:  { label: 'boxes of stock',   color: '#b58a56' },
};

const BEST_KEY = 'filz.bestDay';
const HOME_KEY = 'filz.home.'; // + town id: the house you picked last time
