// 蓋方塊世界的工具：格子、材質表、基本形狀、亂數。只算資料，不碰畫面，所以可以在 worker 裡跑。
//
// 座標：方塊 (x, y, z) 佔 [x, x+1] × [y, y+1] × [z, z+1]。x 往東、y 往上、z 往南（朝鏡頭）。
// y = 0 是草地上面的第一層，草皮本身在 y = -1。

/** 材質的種類，著色器照這個決定怎麼畫（materials.js） */
export const KIND = {
  PLAIN: 0, //   一般方塊，上面露天的話冬天會積雪
  GRASS: 1, //   草皮：頂面跟著季節變色，側面是土，上緣垂一排草
  LEAF: 2, //    會變色的樹：顏色的 r 是深淺、g 是樹種（0 櫻／楓、0.5 銀杏、1 樟）
  PINE: 3, //    四季常綠
  LAMP: 4, //    燈：天黑會亮
  GLOW: 5, //    一直亮著的東西（螢幕、水晶、火）
  WINDOW: 6, //  窗戶：白天是玻璃，晚上透出燈光
  BARE: 7, //    不積雪（棋盤、舞台、走道）
  AWARD: 8, //   獎項石燈籠：照順序一盞一盞亮，info.z 是第幾盞
  SIGN: 11, //   招牌大字：白天鮮豔，晚上微微發亮（9、10 是玻璃和水，見 mesh.js）
};

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** 材質表：編號 0 是空氣 */
export const MATERIALS = [null];
export function material(hex, kind = KIND.PLAIN, extra = 0) {
  MATERIALS.push({ rgb: rgb(hex), kind, extra });
  return MATERIALS.length - 1;
}

/** 固定種子的亂數：每次打開花園長得一樣 */
export function random(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 整數座標 → 0–1 的固定亂數 */
export function hash(x, y, z = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 平滑的 2D 雜訊，0–1 */
export function noise(x, y, seed = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, seed);
  const b = hash(xi + 1, yi, seed);
  const c = hash(xi, yi + 1, seed);
  const d = hash(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export const fbm = (x, y, seed = 0) => noise(x, y, seed) * 0.6 + noise(x * 2.1, y * 2.1, seed + 1) * 0.28 + noise(x * 4.3, y * 4.3, seed + 2) * 0.12;

export const clamp = (v, lo = 0, hi = 1) => Math.min(Math.max(v, lo), hi);
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** 一塊方塊空間。ox, oy, oz：世界座標 (0, 0, 0) 在陣列裡的位置 */
export class Grid {
  constructor(nx, ny, nz, ox = 0, oy = 0, oz = 0) {
    Object.assign(this, { nx, ny, nz, ox, oy, oz });
    this.layer = nx * nz;
    this.data = new Uint16Array(nx * ny * nz);
    // 要記每一格屬於哪棟建築的話，把 owner 換成 Uint8Array，畫之前先設好 tag（見 world.js）
    this.owner = null;
    this.tag = 0;
  }

  has(x, y, z) {
    x += this.ox;
    y += this.oy;
    z += this.oz;
    return x >= 0 && y >= 0 && z >= 0 && x < this.nx && y < this.ny && z < this.nz;
  }

  index(x, y, z) {
    return (y + this.oy) * this.layer + (z + this.oz) * this.nx + x + this.ox;
  }

  get(x, y, z) {
    return this.has(x, y, z) ? this.data[this.index(x, y, z)] : 0;
  }

  set(x, y, z, m) {
    if (!this.has(x, y, z)) return;
    const i = this.index(x, y, z);
    // 蓋在地面上的（地板、田）算地面的，建築散掉的時候留著
    if (this.owner) this.owner[i] = m && (!this.data[i] || this.owner[i]) ? this.tag : 0;
    this.data[i] = m;
  }
}

/**
 * 在格子上畫東西的筆。at(x, y, z, turn) 換原點和方向（turn：順時針轉幾個 90 度），
 * 所以每個東西都可以在自己的座標裡畫，再擺到任何地方。
 * 材質可以給編號，或 (x, y, z) => 編號 的函式（座標是自己的座標），用來做花紋。
 */
export class Pen {
  constructor(grid, x = 0, y = 0, z = 0, turn = 0) {
    this.grid = grid;
    this.o = [x, y, z];
    this.turn = ((turn % 4) + 4) % 4;
  }

  at(x, y, z, turn = 0) {
    const [wx, wy, wz] = this.world(x, y, z);
    return new Pen(this.grid, wx, wy, wz, this.turn + turn);
  }

  /** 自己的座標 → 世界座標（方塊） */
  world(x, y, z) {
    const [ox, oy, oz] = this.o;
    if (this.turn === 0) return [ox + x, oy + y, oz + z];
    if (this.turn === 1) return [ox - z, oy + y, oz + x];
    if (this.turn === 2) return [ox - x, oy + y, oz - z];
    return [ox + z, oy + y, oz - x];
  }

  set(x, y, z, m) {
    const [a, b, c] = this.world(x, y, z);
    this.grid.set(a, b, c, typeof m === 'function' ? m(x, y, z) : m);
    return this;
  }

  get(x, y, z) {
    return this.grid.get(...this.world(x, y, z));
  }

  /** 從一角到另一角（都包含）填滿 */
  box(x0, y0, z0, x1, y1, z1, m) {
    if (x0 > x1) [x0, x1] = [x1, x0];
    if (y0 > y1) [y0, y1] = [y1, y0];
    if (z0 > z1) [z0, z1] = [z1, z0];
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.set(x, y, z, m);
    return this;
  }

  /** 只有四面牆的箱子（沒有頂和底） */
  walls(x0, y0, z0, x1, y1, z1, m) {
    this.box(x0, y0, z0, x1, y1, z0, m).box(x0, y0, z1, x1, y1, z1, m);
    return this.box(x0, y0, z0, x0, y1, z1, m).box(x1, y0, z0, x1, y1, z1, m);
  }

  /** 圓柱，半徑可以是 (y) => r。hollow：牆厚，不給就是實心 */
  cylinder(cx, cz, r, y0, y1, m, hollow = 0) {
    const R = Math.ceil(typeof r === 'function' ? Math.max(r(y0), r(y1), r((y0 + y1) / 2)) + 2 : r) + 1;
    for (let y = y0; y <= y1; y++) {
      const ry = typeof r === 'function' ? r(y) : r;
      for (let z = Math.floor(cz - R); z <= cz + R; z++) {
        for (let x = Math.floor(cx - R); x <= cx + R; x++) {
          const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
          if (d <= ry && (!hollow || d > ry - hollow)) this.set(x, y, z, m);
        }
      }
    }
    return this;
  }

  /** 橢球；rough：表面凹凸的程度 */
  ball(cx, cy, cz, rx, ry, rz, m, rough = 0, seed = 0) {
    for (let y = Math.floor(cy - ry - 1); y <= cy + ry + 1; y++) {
      for (let z = Math.floor(cz - rz - 1); z <= cz + rz + 1; z++) {
        for (let x = Math.floor(cx - rx - 1); x <= cx + rx + 1; x++) {
          const d = Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry, (z + 0.5 - cz) / rz);
          if (d + (rough ? (hash(x, y * 7 + seed, z) - 0.5) * rough : 0) <= 1) this.set(x, y, z, m);
        }
      }
    }
    return this;
  }

  /** 粗的折線：一路畫小方塊 */
  line(points, m, w = 1, h = w) {
    for (let i = 0; i < points.length - 1; i++) {
      const [a, b] = [points[i], points[i + 1]];
      const n = Math.ceil(Math.max(...a.map((v, k) => Math.abs(b[k] - v)))) || 1;
      for (let s = 0; s <= n; s++) {
        const [x, y, z] = a.map((v, k) => Math.round(v + ((b[k] - v) * s) / n));
        this.box(x, y, z, x + w - 1, y + h - 1, z + w - 1, m);
      }
    }
    return this;
  }

  /** 點陣圖：rows 由上往下，每個字元查 colors；k 是一個像素幾格、depth 是厚度 */
  bitmap(rows, colors, k = 1, depth = 1) {
    rows.forEach((row, j) => {
      [...row].forEach((ch, i) => {
        const m = colors[ch];
        if (m) this.box(i * k, (rows.length - 1 - j) * k, 0, i * k + k - 1, (rows.length - j) * k - 1, depth - 1, m);
      });
    });
    return this;
  }
}
