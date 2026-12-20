'use strict';
// A* over the tile grid, used by zombies to reach a sound.
// Closed doors and windows count as walkable but costly: a zombie whose cheapest
// route runs through one walks up to it and bashes it down.

const Path = (() => {
  const DX = [1, -1, 0, 0, 1, 1, -1, -1];
  const DY = [0, 0, 1, -1, 1, -1, 1, -1];
  let size = 0;
  let g, came, seen, closed;
  let gen = 0;
  const heapN = [];
  const heapF = [];

  function ensure(n) {
    if (size === n) return;
    size = n;
    g = new Float32Array(n);
    came = new Int32Array(n);
    seen = new Uint32Array(n);
    closed = new Uint32Array(n);
  }

  function swap(a, b) {
    let t = heapN[a]; heapN[a] = heapN[b]; heapN[b] = t;
    t = heapF[a]; heapF[a] = heapF[b]; heapF[b] = t;
  }

  function push(n, f) {
    heapN.push(n);
    heapF.push(f);
    let i = heapN.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapF[p] <= heapF[i]) break;
      swap(i, p);
      i = p;
    }
  }

  function pop() {
    const top = heapN[0];
    const lastN = heapN.pop();
    const lastF = heapF.pop();
    if (heapN.length) {
      heapN[0] = lastN;
      heapF[0] = lastF;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heapN.length && heapF[l] < heapF[m]) m = l;
        if (r < heapN.length && heapF[r] < heapF[m]) m = r;
        if (m === i) break;
        swap(i, m);
        i = m;
      }
    }
    return top;
  }

  // Cost to step onto a tile, or -1 if it can never be crossed.
  function stepCost(map, x, y) {
    if (!map.inside(x, y)) return -1;
    const t = map.get(x, y);
    if (t === T.WALL || t === T.JUNGLE || t === T.TREE || t === T.FURN || t === T.VEHICLE || t === T.BARRIER) return -1;
    if (t === T.DOOR || t === T.WINDOW) {
      const o = map.opening(x, y);
      return o.isClosed() ? 4 + o.hp * 0.6 : 1;
    }
    if (t === T.PADDY) return 1.6;
    return 1;
  }

  function isOpeningTile(map, x, y) {
    const t = map.get(x, y);
    return t === T.DOOR || t === T.WINDOW;
  }

  function nearestOpen(map, x, y) {
    for (let r = 1; r <= 3; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (stepCost(map, x + dx, y + dy) === 1 || map.get(x + dx, y + dy) === T.PADDY) return { x: x + dx, y: y + dy };
        }
      }
    }
    return null;
  }

  function heuristic(x, y, gx, gy) {
    const dx = Math.abs(x - gx);
    const dy = Math.abs(y - gy);
    return Math.max(dx, dy) + 0.4142 * Math.min(dx, dy);
  }

  // Returns an array of tiles [{x, y}] from just after the start to the goal, or null.
  function find(map, sx, sy, gx, gy, maxExpand = 6000) {
    const W = map.w;
    ensure(W * map.h);
    sx = Math.floor(sx); sy = Math.floor(sy);
    gx = Math.floor(gx); gy = Math.floor(gy);
    if (stepCost(map, gx, gy) < 0) {
      const alt = nearestOpen(map, gx, gy);
      if (!alt) return null;
      gx = alt.x;
      gy = alt.y;
    }
    if (!map.inside(sx, sy)) return null;

    gen++;
    heapN.length = 0;
    heapF.length = 0;
    const start = sy * W + sx;
    const goal = gy * W + gx;
    g[start] = 0;
    seen[start] = gen;
    came[start] = -1;
    push(start, heuristic(sx, sy, gx, gy));

    let expanded = 0;
    while (heapN.length) {
      const cur = pop();
      if (closed[cur] === gen) continue;
      closed[cur] = gen;
      if (cur === goal) return rebuild(cur, start, W);
      if (++expanded > maxExpand) break;
      const cx = cur % W;
      const cy = (cur / W) | 0;
      for (let k = 0; k < 8; k++) {
        const dx = DX[k];
        const dy = DY[k];
        const nx = cx + dx;
        const ny = cy + dy;
        const c = stepCost(map, nx, ny);
        if (c < 0) continue;
        const ni = ny * W + nx;
        if (closed[ni] === gen) continue;
        if (dx && dy) {
          // No cutting corners, and never squeeze diagonally through a doorway.
          if (stepCost(map, cx + dx, cy) < 0 || stepCost(map, cx, cy + dy) < 0) continue;
          if (isOpeningTile(map, nx, ny) || isOpeningTile(map, cx + dx, cy) ||
              isOpeningTile(map, cx, cy + dy) || isOpeningTile(map, cx, cy)) continue;
        }
        const ng = g[cur] + c * (dx && dy ? 1.4142 : 1);
        if (seen[ni] !== gen || ng < g[ni]) {
          seen[ni] = gen;
          g[ni] = ng;
          came[ni] = cur;
          push(ni, ng + heuristic(nx, ny, gx, gy));
        }
      }
    }
    return null;
  }

  function rebuild(node, start, W) {
    const out = [];
    while (node !== start && node >= 0) {
      out.push({ x: node % W, y: (node / W) | 0 });
      node = came[node];
    }
    return out.reverse();
  }

  return { find, stepCost };
})();
