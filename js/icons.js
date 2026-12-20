'use strict';
// Little pictures of the things you carry and wear, for the inventory. Each is drawn once on a small
// canvas and kept as an image (ItemIcons.url). Clothes take a color, so your own clothes can be
// drawn in the colors you picked.

const ItemIcons = {
  cache: new Map(),

  // The picture for an item id (or a clothes shape: 'hoodie', 'jacket', 'vest', 'tshirt', 'jersey',
  // 'pants', 'cargo', 'shorts', 'skirt', 'cap'), as an image address.
  url(id, color) {
    const key = id + '|' + (color || '');
    if (this.cache.has(key)) return this.cache.get(key);
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const ctx = c.getContext('2d');
    ctx.scale(96, 96); // draw in 0..1
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const it = ITEMS[id];
    const shape = (it && it.icon) || CLOTHES_SHAPE[id] || id;
    const draw = ICON_DRAW[shape] || ICON_DRAW.box;
    draw(ctx, color || (it && it.color) || '#9aa3ab', it);
    const url = c.toDataURL();
    this.cache.set(key, url);
    return url;
  },
};

// Which picture each piece of clothing uses.
const CLOTHES_SHAPE = {
  hoodie: 'hoodie', redhoodie: 'hoodie', denim: 'jacket', blackjacket: 'jacket', vest: 'vest',
  tshirt: 'tshirt', jersey: 'jersey', jeans: 'pants', cargo: 'cargo', shorts: 'shorts', skirt: 'skirt', cap: 'cap',
  policevest: 'armor', flakvest: 'armor', firecoat: 'jacket', camo: 'cargo', helmet: 'helmet', firehelmet: 'helmet',
  schoolbag: 'backpack', hikingpack: 'backpack', rucksack: 'backpack',
};

// ---------- drawing helpers (all in 0..1 of the picture) ----------
function iconShade(hex, k) { return shadeColor(hex, k); }
function iconPath(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}
function iconFill(ctx, color, outline = 0.025) {
  ctx.fillStyle = color;
  ctx.fill();
  if (outline) {
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.lineWidth = outline;
    ctx.stroke();
  }
}
function iconRound(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
function iconLine(ctx, color, w, pts) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.stroke();
}
// Draw something long (a blade, a gun) along the diagonal, from bottom left to top right.
function iconDiagonal(ctx, fn) {
  ctx.save();
  ctx.translate(0.5, 0.5);
  ctx.rotate(-Math.PI / 4);
  fn();
  ctx.restore();
}

const ICON_DRAW = {
  box(ctx, color) {
    iconRound(ctx, 0.25, 0.25, 0.5, 0.5, 0.08);
    iconFill(ctx, color);
  },

  // ---------- food and water ----------
  sardines(ctx) {
    iconRound(ctx, 0.12, 0.28, 0.76, 0.44, 0.2);
    iconFill(ctx, '#c8ccd0');
    iconRound(ctx, 0.2, 0.36, 0.6, 0.28, 0.12);
    iconFill(ctx, '#d9a441', 0.015);
    // A fish on the label.
    ctx.beginPath();
    ctx.ellipse(0.47, 0.5, 0.15, 0.065, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#5f86a8';
    ctx.fill();
    iconPath(ctx, [[0.6, 0.5], [0.7, 0.43], [0.7, 0.57]]);
    ctx.fillStyle = '#5f86a8';
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(0.38, 0.49, 0.015, 0, Math.PI * 2);
    ctx.fill();
    // The ring pull.
    ctx.strokeStyle = '#8d9298';
    ctx.lineWidth = 0.025;
    ctx.beginPath();
    ctx.ellipse(0.2, 0.5, 0.05, 0.035, 0, 0, Math.PI * 2);
    ctx.stroke();
  },
  noodles(ctx) {
    iconPath(ctx, [[0.24, 0.34], [0.76, 0.34], [0.68, 0.86], [0.32, 0.86]]);
    iconFill(ctx, '#f3efe4');
    iconPath(ctx, [[0.255, 0.44], [0.745, 0.44], [0.725, 0.58], [0.275, 0.58]]);
    iconFill(ctx, '#c8432f', 0);
    // Noodles curling over the top.
    ctx.strokeStyle = '#e6c24f';
    ctx.lineWidth = 0.035;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(0.33 + i * 0.11, 0.3, 0.05, Math.PI, Math.PI * 2);
      ctx.stroke();
    }
    iconLine(ctx, '#b07a3a', 0.03, [[0.6, 0.12], [0.5, 0.36]]);
    iconLine(ctx, '#b07a3a', 0.03, [[0.7, 0.14], [0.56, 0.36]]);
  },
  banana(ctx) {
    for (const [dx, a] of [[-0.06, 0.15], [0.06, -0.1]]) {
      ctx.save();
      ctx.translate(0.5 + dx, 0.55);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(-0.3, -0.12);
      ctx.quadraticCurveTo(0, 0.32, 0.3, -0.14);
      ctx.quadraticCurveTo(0, 0.14, -0.3, -0.12);
      ctx.closePath();
      iconFill(ctx, '#e8d35a');
      iconLine(ctx, '#5b4a2a', 0.04, [[0.29, -0.14], [0.33, -0.2]]);
      ctx.restore();
    }
  },
  water(ctx) {
    iconRound(ctx, 0.43, 0.08, 0.14, 0.09, 0.02);
    iconFill(ctx, '#2f6fb0');
    iconPath(ctx, [[0.42, 0.17], [0.58, 0.17], [0.66, 0.3], [0.66, 0.88], [0.34, 0.88], [0.34, 0.3]]);
    iconFill(ctx, 'rgba(150, 205, 235, 0.85)');
    iconRound(ctx, 0.34, 0.46, 0.32, 0.2, 0);
    iconFill(ctx, '#3d8fd0', 0);
    iconLine(ctx, 'rgba(255,255,255,0.7)', 0.025, [[0.4, 0.32], [0.4, 0.42]]);
    iconLine(ctx, 'rgba(255,255,255,0.6)', 0.02, [[0.4, 0.7], [0.4, 0.82]]);
  },

  // ---------- healing ----------
  medicine(ctx) {
    iconRound(ctx, 0.18, 0.26, 0.64, 0.5, 0.05);
    iconFill(ctx, '#f3efe4');
    iconRound(ctx, 0.18, 0.26, 0.64, 0.13, 0.05);
    iconFill(ctx, '#e46a6a', 0);
    // A blister of pills.
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 2; j++) {
        ctx.beginPath();
        ctx.ellipse(0.32 + i * 0.18, 0.52 + j * 0.13, 0.055, 0.045, 0, 0, Math.PI * 2);
        iconFill(ctx, '#ffffff', 0.012);
      }
    }
  },
  bandage(ctx) {
    // A roll, and the end unrolled.
    iconRound(ctx, 0.46, 0.5, 0.38, 0.16, 0.03);
    iconFill(ctx, '#ece4d2');
    ctx.beginPath();
    ctx.arc(0.38, 0.48, 0.24, 0, Math.PI * 2);
    iconFill(ctx, '#ece4d2');
    ctx.beginPath();
    ctx.arc(0.38, 0.48, 0.09, 0, Math.PI * 2);
    iconFill(ctx, '#c9bfa8', 0.015);
    ctx.strokeStyle = 'rgba(120, 100, 80, 0.4)';
    ctx.lineWidth = 0.015;
    ctx.beginPath();
    ctx.arc(0.38, 0.48, 0.16, 0, Math.PI * 2);
    ctx.stroke();
    iconRound(ctx, 0.6, 0.53, 0.1, 0.1, 0.01);
    iconFill(ctx, '#e46a6a', 0);
  },

  // ---------- things to throw, build with, burn ----------
  bottle(ctx) {
    iconDiagonal(ctx, () => {
      iconRound(ctx, -0.05, -0.42, 0.1, 0.18, 0.02);
      iconFill(ctx, '#5d8f70');
      iconPath(ctx, [[-0.05, -0.25], [0.05, -0.25], [0.14, -0.1], [0.14, 0.4], [-0.14, 0.4], [-0.14, -0.1]]);
      iconFill(ctx, 'rgba(127, 174, 143, 0.9)');
      iconLine(ctx, 'rgba(255,255,255,0.55)', 0.025, [[-0.08, -0.05], [-0.08, 0.3]]);
    });
  },
  firecracker(ctx) {
    iconDiagonal(ctx, () => {
      iconRound(ctx, -0.1, -0.28, 0.2, 0.56, 0.04);
      iconFill(ctx, '#e0503c');
      iconRound(ctx, -0.1, -0.08, 0.2, 0.12, 0);
      iconFill(ctx, '#e8c24f', 0);
      ctx.strokeStyle = '#3a2a20';
      ctx.lineWidth = 0.025;
      ctx.beginPath();
      ctx.moveTo(0, -0.28);
      ctx.quadraticCurveTo(0.08, -0.36, 0.02, -0.42);
      ctx.stroke();
    });
    // A spark at the fuse.
    ctx.fillStyle = '#ffd36a';
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      iconLine(ctx, '#ffd36a', 0.02, [[0.78, 0.2], [0.78 + Math.cos(a) * 0.07, 0.2 + Math.sin(a) * 0.07]]);
    }
  },
  plank(ctx) {
    iconPath(ctx, [[0.14, 0.3], [0.86, 0.22], [0.86, 0.7], [0.14, 0.78]]);
    iconFill(ctx, '#c79a62');
    ctx.strokeStyle = 'rgba(110, 75, 40, 0.45)';
    ctx.lineWidth = 0.018;
    for (const y of [0.38, 0.5, 0.62]) {
      ctx.beginPath();
      ctx.moveTo(0.18, y + 0.02);
      ctx.bezierCurveTo(0.4, y - 0.04, 0.6, y + 0.03, 0.82, y - 0.06);
      ctx.stroke();
    }
    ctx.fillStyle = '#6b4a2e';
    for (const [x, y] of [[0.2, 0.34], [0.8, 0.27], [0.8, 0.65], [0.2, 0.73]]) {
      ctx.beginPath();
      ctx.arc(x, y, 0.018, 0, Math.PI * 2);
      ctx.fill();
    }
  },
  gascan(ctx) {
    iconPath(ctx, [[0.22, 0.3], [0.62, 0.3], [0.78, 0.44], [0.78, 0.88], [0.22, 0.88]]);
    iconFill(ctx, '#c8432f');
    iconRound(ctx, 0.3, 0.16, 0.26, 0.1, 0.04);
    iconFill(ctx, '#8f2b1f');
    iconLine(ctx, '#2a2d31', 0.05, [[0.68, 0.36], [0.82, 0.16]]);
    iconLine(ctx, 'rgba(0,0,0,0.25)', 0.03, [[0.3, 0.45], [0.7, 0.8]]);
    iconLine(ctx, 'rgba(0,0,0,0.25)', 0.03, [[0.7, 0.45], [0.3, 0.8]]);
  },

  // ---------- weapons ----------
  machete(ctx) {
    iconDiagonal(ctx, () => {
      iconRound(ctx, -0.05, 0.2, 0.1, 0.24, 0.03);
      iconFill(ctx, '#3a2a20');
      iconPath(ctx, [[-0.07, 0.2], [0.07, 0.2], [0.11, -0.3], [0.02, -0.44], [-0.07, -0.36]]);
      iconFill(ctx, '#c7ccd1');
      iconLine(ctx, 'rgba(255,255,255,0.7)', 0.015, [[0.06, 0.15], [0.09, -0.3]]);
    });
  },
  axe(ctx) {
    iconDiagonal(ctx, () => {
      iconRound(ctx, -0.04, -0.4, 0.08, 0.84, 0.03);
      iconFill(ctx, '#a0703c');
      iconPath(ctx, [[0.03, -0.38], [0.28, -0.44], [0.32, -0.2], [0.03, -0.24]]);
      iconFill(ctx, '#c23b2a');
      iconPath(ctx, [[-0.03, -0.36], [-0.16, -0.3], [-0.03, -0.26]]);
      iconFill(ctx, '#c23b2a');
      iconLine(ctx, '#d9dcdf', 0.03, [[0.3, -0.43], [0.33, -0.21]]);
    });
  },
  pipe(ctx) {
    iconDiagonal(ctx, () => {
      iconRound(ctx, -0.06, -0.42, 0.12, 0.84, 0.03);
      iconFill(ctx, '#9aa3ab');
      iconRound(ctx, -0.075, -0.42, 0.15, 0.08, 0.02);
      iconFill(ctx, '#7f888f');
      iconRound(ctx, -0.075, 0.34, 0.15, 0.08, 0.02);
      iconFill(ctx, '#7f888f');
      iconLine(ctx, 'rgba(255,255,255,0.5)', 0.02, [[-0.025, -0.3], [-0.025, 0.3]]);
    });
  },
  knife(ctx) {
    iconDiagonal(ctx, () => {
      iconRound(ctx, -0.055, 0.08, 0.11, 0.32, 0.04);
      iconFill(ctx, '#2a2d31');
      iconPath(ctx, [[-0.055, 0.08], [0.055, 0.08], [0.06, -0.2], [-0.02, -0.4], [-0.055, -0.3]]);
      iconFill(ctx, '#d9dcdf');
      ctx.fillStyle = '#c7ccd1';
      for (const y of [0.16, 0.3]) {
        ctx.beginPath();
        ctx.arc(0, y, 0.015, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  },
  pistol(ctx) {
    iconPath(ctx, [[0.14, 0.32], [0.84, 0.32], [0.84, 0.46], [0.5, 0.46], [0.46, 0.5], [0.44, 0.82], [0.26, 0.82], [0.3, 0.46], [0.14, 0.46]]);
    iconFill(ctx, '#55595f');
    iconRound(ctx, 0.14, 0.28, 0.7, 0.07, 0.02);
    iconFill(ctx, '#3a3d42', 0.015);
    ctx.strokeStyle = '#3a3d42';
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    ctx.arc(0.5, 0.54, 0.07, 0, Math.PI);
    ctx.stroke();
    iconLine(ctx, 'rgba(255,255,255,0.3)', 0.015, [[0.2, 0.38], [0.78, 0.38]]);
  },
  shotgun(ctx) {
    iconDiagonal(ctx, () => {
      iconRound(ctx, -0.035, -0.47, 0.07, 0.6, 0.02);
      iconFill(ctx, '#3a3d42');
      iconRound(ctx, -0.05, -0.12, 0.1, 0.2, 0.02);
      iconFill(ctx, '#7a5534');
      iconPath(ctx, [[-0.05, 0.1], [0.05, 0.1], [0.12, 0.46], [-0.08, 0.46]]);
      iconFill(ctx, '#7a5534');
      iconRound(ctx, -0.04, 0.06, 0.08, 0.06, 0.01);
      iconFill(ctx, '#2a2d31', 0.01);
    });
  },

  // ---------- ammo ----------
  rounds(ctx) {
    for (let i = 0; i < 3; i++) {
      const x = 0.28 + i * 0.17;
      iconRound(ctx, x, 0.4, 0.12, 0.42, 0.02);
      iconFill(ctx, '#c9a646');
      ctx.beginPath();
      ctx.moveTo(x, 0.4);
      ctx.quadraticCurveTo(x + 0.06, 0.16, x + 0.12, 0.4);
      ctx.closePath();
      iconFill(ctx, '#b07a3a');
    }
  },
  shells(ctx) {
    for (let i = 0; i < 3; i++) {
      const x = 0.22 + i * 0.2;
      iconRound(ctx, x, 0.2, 0.15, 0.48, 0.03);
      iconFill(ctx, '#b8402f');
      iconRound(ctx, x - 0.01, 0.66, 0.17, 0.14, 0.02);
      iconFill(ctx, '#c9a646');
      iconLine(ctx, 'rgba(255,255,255,0.35)', 0.02, [[x + 0.04, 0.26], [x + 0.04, 0.6]]);
    }
  },

  // ---------- clothes (in any color) ----------
  tshirt(ctx, color) { iconShirt(ctx, color, false); },
  jersey(ctx, color) {
    // Sleeveless, with a number on it.
    iconPath(ctx, [[0.3, 0.14], [0.4, 0.14], [0.45, 0.22], [0.55, 0.22], [0.6, 0.14], [0.7, 0.14], [0.74, 0.36], [0.72, 0.88], [0.28, 0.88], [0.26, 0.36]]);
    iconFill(ctx, color);
    ctx.fillStyle = iconShade(color, -0.45);
    ctx.font = '800 0.28px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('7', 0.5, 0.56);
  },
  hoodie(ctx, color) {
    iconShirt(ctx, color, true);
    // The hood behind the neck, the pocket and the strings.
    ctx.beginPath();
    ctx.ellipse(0.5, 0.17, 0.15, 0.09, 0, 0, Math.PI * 2);
    iconFill(ctx, iconShade(color, -0.2));
    iconRound(ctx, 0.36, 0.6, 0.28, 0.14, 0.04);
    iconFill(ctx, iconShade(color, -0.12), 0.015);
    iconLine(ctx, '#ece6d8', 0.02, [[0.46, 0.24], [0.45, 0.4]]);
    iconLine(ctx, '#ece6d8', 0.02, [[0.54, 0.24], [0.55, 0.4]]);
  },
  jacket(ctx, color) {
    iconShirt(ctx, color, true);
    // Open at the front: a shirt in the V, the collar, the zip.
    iconPath(ctx, [[0.42, 0.16], [0.58, 0.16], [0.52, 0.42], [0.48, 0.42]]);
    iconFill(ctx, '#e8e4da', 0);
    iconPath(ctx, [[0.38, 0.14], [0.47, 0.16], [0.47, 0.4]]);
    iconFill(ctx, iconShade(color, -0.25), 0.012);
    iconPath(ctx, [[0.62, 0.14], [0.53, 0.16], [0.53, 0.4]]);
    iconFill(ctx, iconShade(color, -0.25), 0.012);
    iconLine(ctx, 'rgba(0,0,0,0.4)', 0.015, [[0.5, 0.42], [0.5, 0.88]]);
  },
  vest(ctx, color) {
    iconPath(ctx, [[0.3, 0.14], [0.42, 0.14], [0.5, 0.36], [0.58, 0.14], [0.7, 0.14], [0.74, 0.36], [0.72, 0.88], [0.28, 0.88], [0.26, 0.36]]);
    iconFill(ctx, color);
    // Reflective stripes.
    for (const y of [0.52, 0.7]) {
      iconRound(ctx, 0.28, y, 0.44, 0.05, 0);
      iconFill(ctx, '#e8eef0', 0);
    }
    iconLine(ctx, 'rgba(0,0,0,0.35)', 0.015, [[0.5, 0.36], [0.5, 0.88]]);
  },
  pants(ctx, color) { iconPants(ctx, color, 0.9, false); },
  cargo(ctx, color) { iconPants(ctx, color, 0.9, true); },
  shorts(ctx, color) { iconPants(ctx, color, 0.56, false); },
  skirt(ctx, color) {
    iconRound(ctx, 0.3, 0.18, 0.4, 0.08, 0.02);
    iconFill(ctx, iconShade(color, -0.15));
    iconPath(ctx, [[0.31, 0.26], [0.69, 0.26], [0.8, 0.78], [0.2, 0.78]]);
    iconFill(ctx, color);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 0.015;
    for (const x of [0.38, 0.5, 0.62]) iconLine(ctx, 'rgba(0,0,0,0.25)', 0.015, [[x, 0.3], [x + (x - 0.5) * 0.5, 0.76]]);
  },
  // A protective vest: plates front and back, no reflective stripes.
  armor(ctx, color) {
    iconPath(ctx, [[0.3, 0.12], [0.42, 0.12], [0.5, 0.3], [0.58, 0.12], [0.7, 0.12], [0.76, 0.34], [0.74, 0.88], [0.26, 0.88], [0.24, 0.34]]);
    iconFill(ctx, color);
    iconRound(ctx, 0.33, 0.42, 0.34, 0.3, 0.04);
    iconFill(ctx, iconShade(color, -0.18), 0.012);
    for (const x of [0.36, 0.52]) {
      iconRound(ctx, x, 0.47, 0.12, 0.08, 0.02);
      iconFill(ctx, iconShade(color, 0.12), 0.01);
    }
  },
  helmet(ctx, color) {
    ctx.beginPath();
    ctx.ellipse(0.5, 0.6, 0.3, 0.3, 0, Math.PI, Math.PI * 2);
    ctx.closePath();
    iconFill(ctx, color);
    ctx.beginPath();
    ctx.ellipse(0.5, 0.6, 0.36, 0.06, 0, 0, Math.PI * 2);
    iconFill(ctx, iconShade(color, -0.25));
    iconLine(ctx, iconShade(color, 0.25), 0.02, [[0.5, 0.32], [0.5, 0.55]]);
  },
  // The flare gun: orange, with a fat barrel.
  flaregun(ctx, color) {
    iconRound(ctx, 0.16, 0.3, 0.68, 0.2, 0.05);
    iconFill(ctx, color);
    ctx.beginPath();
    ctx.arc(0.8, 0.4, 0.07, 0, Math.PI * 2);
    iconFill(ctx, '#2a2a2a', 0.012);
    iconPath(ctx, [[0.2, 0.48], [0.38, 0.48], [0.34, 0.82], [0.16, 0.82]]);
    iconFill(ctx, iconShade(color, -0.15));
    iconLine(ctx, '#2a2a2a', 0.035, [[0.42, 0.5], [0.46, 0.62], [0.38, 0.62]]);
  },
  // A watch: strap, case and face.
  watch(ctx, color) {
    iconRound(ctx, 0.4, 0.08, 0.2, 0.84, 0.06);
    iconFill(ctx, '#5a4632');
    ctx.beginPath();
    ctx.arc(0.5, 0.5, 0.2, 0, Math.PI * 2);
    iconFill(ctx, color);
    ctx.beginPath();
    ctx.arc(0.5, 0.5, 0.15, 0, Math.PI * 2);
    iconFill(ctx, '#f2eee4', 0.012);
    iconLine(ctx, '#2a2a2a', 0.022, [[0.5, 0.5], [0.5, 0.39]]);
    iconLine(ctx, '#2a2a2a', 0.022, [[0.5, 0.5], [0.58, 0.54]]);
  },
  digiwatch(ctx, color) {
    iconRound(ctx, 0.4, 0.08, 0.2, 0.84, 0.06);
    iconFill(ctx, '#26282b');
    iconRound(ctx, 0.3, 0.33, 0.4, 0.34, 0.07);
    iconFill(ctx, color);
    iconRound(ctx, 0.35, 0.4, 0.3, 0.2, 0.03);
    iconFill(ctx, '#9fb98a', 0.012);
    ctx.fillStyle = '#2a3322';
    ctx.font = 'bold 0.12px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('12:00', 0.5, 0.505);
  },
  headlamp(ctx, color) {
    ctx.beginPath();
    ctx.ellipse(0.5, 0.56, 0.34, 0.2, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#2a2a2a';
    ctx.lineWidth = 0.07;
    ctx.stroke();
    iconRound(ctx, 0.34, 0.5, 0.32, 0.26, 0.06);
    iconFill(ctx, color);
    ctx.beginPath();
    ctx.arc(0.5, 0.63, 0.08, 0, Math.PI * 2);
    iconFill(ctx, '#fff6d0', 0.015);
  },
  goggles(ctx, color) {
    iconLine(ctx, '#2a2a2a', 0.06, [[0.08, 0.5], [0.92, 0.5]]);
    for (const x of [0.32, 0.68]) {
      ctx.beginPath();
      ctx.ellipse(x, 0.5, 0.17, 0.13, 0, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.75;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#3a3d42';
      ctx.lineWidth = 0.04;
      ctx.stroke();
    }
  },
  faceshield(ctx, color) {
    iconRound(ctx, 0.2, 0.14, 0.6, 0.1, 0.03);
    iconFill(ctx, '#2a2a2a');
    iconRound(ctx, 0.22, 0.22, 0.56, 0.62, 0.12);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.55;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 0.025;
    ctx.stroke();
    iconLine(ctx, 'rgba(255,255,255,0.7)', 0.03, [[0.32, 0.32], [0.38, 0.6]]);
  },
  kneepads(ctx, color) {
    for (const x of [0.12, 0.54]) {
      iconRound(ctx, x, 0.22, 0.34, 0.56, 0.12);
      iconFill(ctx, color);
      iconRound(ctx, x + 0.06, 0.32, 0.22, 0.26, 0.08);
      iconFill(ctx, iconShade(color, 0.2), 0.012);
      iconLine(ctx, '#1e1f21', 0.04, [[x, 0.68], [x + 0.34, 0.68]]);
    }
  },
  thighpouch(ctx, color) {
    iconLine(ctx, '#2a2a2a', 0.06, [[0.14, 0.3], [0.86, 0.3]]);
    iconLine(ctx, '#2a2a2a', 0.06, [[0.14, 0.7], [0.86, 0.7]]);
    iconRound(ctx, 0.28, 0.18, 0.44, 0.66, 0.08);
    iconFill(ctx, color);
    iconRound(ctx, 0.28, 0.18, 0.44, 0.2, 0.08);
    iconFill(ctx, iconShade(color, -0.2), 0.012);
  },
  backpack(ctx, color) {
    iconLine(ctx, iconShade(color, -0.35), 0.05, [[0.36, 0.26], [0.42, 0.12], [0.58, 0.12], [0.64, 0.26]]); // the handle
    iconRound(ctx, 0.24, 0.22, 0.52, 0.66, 0.12);
    iconFill(ctx, color);
    iconRound(ctx, 0.3, 0.56, 0.4, 0.24, 0.06); // the front pocket
    iconFill(ctx, iconShade(color, -0.18), 0.012);
    iconRound(ctx, 0.24, 0.22, 0.52, 0.18, 0.12); // the flap
    iconFill(ctx, iconShade(color, 0.12), 0.012);
    iconLine(ctx, '#d9dcdf', 0.025, [[0.5, 0.36], [0.5, 0.44]]);
  },
  cap(ctx, color) {
    ctx.beginPath();
    ctx.ellipse(0.5, 0.56, 0.28, 0.24, 0, Math.PI, Math.PI * 2);
    ctx.closePath();
    iconFill(ctx, color);
    ctx.beginPath();
    ctx.ellipse(0.62, 0.58, 0.28, 0.07, 0, 0, Math.PI * 2);
    iconFill(ctx, iconShade(color, -0.25));
    ctx.beginPath();
    ctx.arc(0.5, 0.32, 0.035, 0, Math.PI * 2);
    iconFill(ctx, iconShade(color, 0.2), 0.012);
  },
};

// A shirt shape (long sleeves for jackets and hoodies).
function iconShirt(ctx, color, long) {
  const s = long
    ? [[0.32, 0.14], [0.68, 0.14], [0.9, 0.3], [0.92, 0.72], [0.8, 0.74], [0.74, 0.42], [0.72, 0.88], [0.28, 0.88], [0.26, 0.42], [0.2, 0.74], [0.08, 0.72], [0.1, 0.3]]
    : [[0.32, 0.14], [0.68, 0.14], [0.9, 0.3], [0.82, 0.44], [0.73, 0.38], [0.72, 0.88], [0.28, 0.88], [0.27, 0.38], [0.18, 0.44], [0.1, 0.3]];
  iconPath(ctx, s);
  iconFill(ctx, color);
  if (!long) {
    ctx.beginPath();
    ctx.arc(0.5, 0.14, 0.08, 0, Math.PI);
    iconFill(ctx, iconShade(color, -0.2), 0.012);
  }
}

// Pants down to len (0..1), with cargo pockets or not.
function iconPants(ctx, color, len, pockets) {
  iconPath(ctx, [[0.28, 0.12], [0.72, 0.12], [0.76, len], [0.54, len], [0.5, 0.36], [0.46, len], [0.24, len]]);
  iconFill(ctx, color);
  iconRound(ctx, 0.28, 0.12, 0.44, 0.07, 0.01);
  iconFill(ctx, iconShade(color, -0.2), 0.012);
  if (pockets) {
    iconRound(ctx, 0.25, 0.48, 0.13, 0.13, 0.02);
    iconFill(ctx, iconShade(color, -0.12), 0.012);
    iconRound(ctx, 0.62, 0.48, 0.13, 0.13, 0.02);
    iconFill(ctx, iconShade(color, -0.12), 0.012);
  }
}
