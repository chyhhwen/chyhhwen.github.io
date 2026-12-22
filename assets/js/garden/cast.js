// 會動的東西：帶路的貓、棋盤上的貓、分子、螃蟹……只做形狀，怎麼動在 actors.js。
//
// 貓的造型和配色來自 Yarncat 的像素貓、P2P 西洋棋的貓棋子。
// Required Notice: Copyright chyhhwen (https://github.com/chyhhwen)
// 貓的美術授權：PolyForm Noncommercial 1.0.0，跟這個網站其他程式碼不同。
import { Grid, Pen, KIND, material } from './kit.js';
import { meshProp, propFromBoxes } from './mesh.js';
import { M } from './world.js';

/* ── 帶路的貓：側面照 standPose、正面照貓棋子的臉，做成真正的 3D ───────────────────── */
const coat = ({ F, D, W, G }) => ({
  F: material(F), D: material(D), W: material(W), G: material(G), E: material('#262530'), P: material('#e79aa5'), B: material('#f096a0'), Y: material('#d8452e'), A: material('#f0bd1e', KIND.GLOW),
});
const COATS = {
  grey: coat({ F: '#808a9c', D: '#5c6577', W: '#f1eee8', G: '#9fcf6e' }),
  orange: coat({ F: '#e39a52', D: '#b66d2e', W: '#fbf1e2', G: '#9fcf6e' }),
  tuxedo: coat({ F: '#4a4a58', D: '#3b3b48', W: '#f1eee8', G: '#e8c547' }),
  cream: coat({ F: '#f6efe0', D: '#ddd0b6', W: '#ffffff', G: '#6ab8e6' }),
};

/** 頭：(x, y) 是左下角，臉朝 +x */
const head = (c, x, y, shut) => [
  [x, y, -4, 8, 7, 9, c.F],
  [x + 2, y + 7, -4, 2, 2, 2, c.F], [x + 2, y + 7, 3, 2, 2, 2, c.F], [x + 3, y + 7, -4, 1, 1, 1, c.P], [x + 3, y + 7, 4, 1, 1, 1, c.P], //            耳朵
  [x, y + 6, -2, 8, 1, 1, c.D], [x, y + 6, 0, 8, 1, 1, c.D], [x, y + 6, 2, 8, 1, 1, c.D], //                                                     額頭的斑紋
  [x + 7, y + 4, -2, 1, 1, 1, shut ? c.F : c.G], [x + 7, y + 3, -2, 1, 1, 1, c.E], [x + 7, y + 4, 2, 1, 1, 1, shut ? c.F : c.G], [x + 7, y + 3, 2, 1, 1, 1, c.E],
  [x + 7, y + 2, -3, 1, 1, 1, c.B], [x + 7, y + 2, 3, 1, 1, 1, c.B],
  [x + 8, y + 1, -1, 1, 2, 3, c.W], [x + 8, y + 2, 0, 1, 1, 1, c.P],
];
const collar = (c, x, y) => [[x, y, -4, 7, 1, 9, c.Y], [x + 7, y - 1, 0, 1, 1, 1, c.A]];

const walkCat = (c, f) => {
  const s = [0, 2, 0, -2][f];
  const lift = [0, 1, 0, 1][f];
  const legs = [[-9 + s, -3, f === 1], [-9 - s, 2, f === 3], [3 - s, -3, f === 3], [3 + s, 2, f === 1]];
  return propFromBoxes([
    [-12, 7 + lift, -1, 3, 2, 2, c.F], [-13, 8 + lift, -1, 2, 5, 2, c.F], [-12 + (f % 2), 13 + lift, -1, 2, 3, 2, c.F], [-13, 10 + lift, -1, 2, 1, 2, c.D],
    ...legs.flatMap(([x, z, up]) => [[x, up ? 1 : 0, z, 3, 5, 2, c.F], [x, up ? 1 : 0, z, 3, 1, 2, c.W]]),
    [-10, 4 + lift, -3, 15, 6, 7, c.F], [-8, 4 + lift, -2, 11, 1, 5, c.W], [4, 5 + lift, -2, 1, 3, 5, c.W],
    ...[-7, -4, -1].map((x) => [x, 7 + lift, -3, 1, 3, 7, c.D]),
    ...head(c, 3, 9 + lift, false), ...collar(c, 3, 9 + lift),
  ]);
};
const sitCat = (c, shut, look = 0) => propFromBoxes([
  [-9, 0, -3, 9, 6, 7, c.F], [-8, 0, -4, 8, 5, 9, c.F], [-7, 2, -4, 1, 3, 9, c.D], [-4, 2, -4, 1, 3, 9, c.D],
  [-4, 0, -3, 6, 11, 7, c.F], [-4, 7, -3, 1, 3, 7, c.D], [2, 2, -1, 1, 8, 3, c.W],
  [1, 0, -3, 3, 4, 2, c.F], [1, 0, 2, 3, 4, 2, c.F], [1, 0, -3, 3, 1, 2, c.W], [1, 0, 2, 3, 1, 2, c.W],
  [-11, 0, 3, 2, 2, 4, c.F], [-10, 0, 5, 9, 2, 2, c.F], [-2, 0, 5, 2, 2, 2, c.D],
  ...head(c, -3, 11 + look, shut), ...collar(c, -3, 11),
]);
const loafCat = (c) => propFromBoxes([
  [-10, 0, -4, 17, 6, 9, c.F], [-9, 6, -3, 14, 2, 7, c.F], [-7, 6, -3, 1, 2, 7, c.D], [-4, 6, -3, 1, 2, 7, c.D], [-10, 0, 4, 14, 2, 2, c.D],
  ...head(c, 2, 3, true),
]);

/* ── 棋盤上的貓：把貓棋子的圖層長出厚度（做法跟 P2P 西洋棋的 3D 棋盤一樣） ─────────── */
const KITTEN = [
  [[[6, -3, 3, 2, 'F'], [8, -7, 2, 5, 'F'], [-5, -8, 11, 8, 'F'], [-4, -15, 9, 7, 'F'], [-4, -17, 2, 2, 'F'], [3, -17, 2, 2, 'F']],
    [[-3, -16, 1, 1, 'P'], [3, -16, 1, 1, 'P'], [-2, -13, 1, 1, 'G'], [-2, -12, 1, 1, 'E'], [2, -13, 1, 1, 'G'], [2, -12, 1, 1, 'E'], [-3, -11, 1, 1, 'B'], [3, -11, 1, 1, 'B'], [-1, -11, 3, 2, 'W'], [0, -11, 1, 1, 'P'], [-1, -8, 3, 6, 'W'], [-3, -1, 2, 1, 'W'], [2, -1, 2, 1, 'W']],
    [[0, -15, 1, 3, 'Mk'], [-2, -15, 1, 2, 'Mk'], [2, -15, 1, 2, 'Mk'], [-1, -7, 3, 1, 'Mk'], [-2, -5, 5, 1, 'Mk'], [-1, -3, 3, 1, 'Mk'], [8, -7, 2, 2, 'W']]],
];
const SIT = [
  [[[7, -3, 3, 2, 'F'], [8, -8, 2, 6, 'F'], [-7, -6, 15, 6, 'F'], [-4, -15, 9, 10, 'F']],
    [[-1, -12, 3, 7, 'W'], [-6, -5, 1, 3, 'Mk'], [6, -5, 1, 3, 'Mk'], [0, -4, 1, 4, 'D'], [-3, -1, 3, 1, 'W'], [1, -1, 3, 1, 'W']],
    [[-1, -12, 3, 1, 'Mk'], [-2, -10, 5, 1, 'Mk'], [-2, -8, 5, 1, 'Mk'], [-1, -6, 3, 1, 'Mk'], [8, -8, 2, 2, 'W']]],
  [[[-5, -21, 11, 8, 'F'], [-5, -23, 2, 2, 'F'], [4, -23, 2, 2, 'F']],
    [[-4, -22, 1, 1, 'P'], [4, -22, 1, 1, 'P'], [-2, -19, 1, 1, 'G'], [-2, -18, 1, 1, 'E'], [2, -19, 1, 1, 'G'], [2, -18, 1, 1, 'E'], [-3, -17, 1, 1, 'B'], [3, -17, 1, 1, 'B'], [-1, -17, 3, 2, 'W'], [0, -17, 1, 1, 'P']],
    [[0, -21, 1, 4, 'Mk'], [-2, -21, 1, 3, 'Mk'], [2, -21, 1, 3, 'Mk']]],
];
const CROWN = [[[-3, -24, 7, 3, 'Au'], [-3, -26, 1, 2, 'Au'], [3, -26, 1, 2, 'Au'], [0, -29, 1, 5, 'Au'], [-1, -28, 3, 1, 'Au']], [[-1, -23, 3, 1, 'Gm']], []];
const BOW = [[[-5, -26, 4, 4, 'Rb'], [2, -26, 4, 4, 'Rb'], [-1, -25, 3, 4, 'Rb']], [[-3, -25, 1, 2, 'Rd'], [3, -25, 1, 2, 'Rd']]];
const ROOK = [
  [[[-12, -21, 4, 9, 'K'], [8, -21, 4, 9, 'K'], [-11, -17, 22, 4, 'Kd']], [[-10, -16, 20, 3, 'Ki']]],
  [[[-4, -19, 9, 6, 'F'], [-4, -21, 2, 2, 'F'], [3, -21, 2, 2, 'F']], [[-3, -20, 1, 1, 'P'], [3, -20, 1, 1, 'P'], [-2, -17, 1, 1, 'G'], [-2, -16, 1, 1, 'E'], [2, -17, 1, 1, 'G'], [2, -16, 1, 1, 'E'], [-3, -15, 1, 1, 'B'], [3, -15, 1, 1, 'B'], [0, -15, 1, 1, 'P']], [[0, -19, 1, 4, 'Mk'], [-2, -19, 1, 3, 'Mk'], [2, -19, 1, 3, 'Mk']]],
  [[[-12, -13, 24, 13, 'K']], [[-12, -11, 24, 1, 'Kd'], [3, -6, 3, 2, 'Kd'], [2, -8, 1, 1, 'Kd'], [4, -9, 1, 1, 'Kd'], [6, -8, 1, 1, 'Kd']]],
];
const BISHOP = [
  [[[4, -3, 12, 3, 'Tc'], [3, -3, 14, 2, 'Tc'], [8, -22, 4, 19, 'Ts'], [5, -25, 10, 3, 'Tc'], [4, -24, 12, 1, 'Tc']], Array.from({ length: 9 }, (_, i) => [8, -21 + i * 2, 4, 1, 'Tr'])],
  [[[-7, -9, 2, 4, 'F'], [-9, -6, 2, 3, 'F'], [-4, -4, 2, 4, 'F'], [0, -4, 2, 4, 'F'], [-5, -15, 8, 11, 'F'], [-2, -22, 8, 7, 'F'], [-2, -24, 2, 2, 'F'], [3, -24, 2, 2, 'F'], [3, -16, 5, 2, 'F'], [3, -11, 5, 2, 'F']],
    [[0, -14, 3, 9, 'W'], [3, -18, 3, 2, 'W'], [5, -18, 1, 1, 'P'], [-3, -13, 1, 3, 'Mk'], [-3, -9, 1, 2, 'Mk'], [-1, -23, 1, 1, 'P'], [4, -23, 1, 1, 'P'], [-4, -1, 2, 1, 'W'], [0, -1, 2, 1, 'W'], [3, -21, 1, 1, 'G'], [3, -20, 1, 1, 'E'], [2, -19, 1, 1, 'B'], [7, -16, 1, 2, 'W'], [7, -11, 1, 2, 'W']]],
];
const KNIGHT = [
  [[[0, -16, 2, 11, 'F']], [], [[0, -16, 2, 3, 'W']], { z: -10 }],
  [[[-4, -10, 9, 7, 'F'], [-5, -5, 3, 5, 'F'], [3, -5, 3, 5, 'F']], [[-5, -1, 3, 1, 'W'], [3, -1, 3, 1, 'W']], [[-3, -9, 2, 1, 'Mk'], [2, -9, 2, 1, 'Mk'], [-3, -7, 2, 1, 'Mk'], [2, -7, 2, 1, 'Mk']], { z: -6 }],
  [[[-4, -15, 9, 9, 'F']], [[-1, -13, 3, 6, 'W']], [[-2, -14, 5, 1, 'Mk'], [-2, -12, 5, 1, 'Mk']], { z: 0 }],
  [[[-4, -22, 9, 7, 'F'], [-4, -24, 2, 2, 'F'], [3, -24, 2, 2, 'F']], [[-3, -23, 1, 1, 'P'], [3, -23, 1, 1, 'P'], [-2, -20, 1, 1, 'G'], [-2, -19, 1, 1, 'E'], [2, -20, 1, 1, 'G'], [2, -19, 1, 1, 'E'], [-3, -18, 1, 1, 'B'], [3, -18, 1, 1, 'B'], [-1, -18, 3, 2, 'W'], [0, -18, 1, 1, 'P']], [[0, -22, 1, 3, 'Mk'], [-2, -22, 1, 2, 'Mk'], [2, -22, 1, 2, 'Mk']], { z: 5 }],
  ...[-4, 2].map((x) => [[[x, -13, 3, 3, 'F']], [[x, -13, 3, 3, 'W'], [x + 1, -12, 1, 1, 'P']], [], { z: 9, half: 7 }]),
];
const PIECES = { k: [...SIT, CROWN], q: [...SIT, BOW], r: ROOK, b: BISHOP, n: KNIGHT, p: KITTEN };
const SHARED = { B: '#f096a0', P: '#e79aa5', Au: '#f6cf4e', Gm: '#e05a5a', Rb: '#f6a0c0', Rd: '#d87a98', Ts: '#ddb07a', Tr: '#a4743e' };
const SIDES = {
  w: { ...SHARED, F: '#f6efe0', D: '#ddd0b6', W: '#ffffff', G: '#6ab8e6', E: '#262530', Mk: '#ddd0b6', K: '#f6efe0', Kd: '#ddd0b6', Ki: '#a8987a', Tc: '#f6efe0' },
  b: { ...SHARED, F: '#44435a', D: '#2d2c38', W: '#84839c', G: '#f6cf4e', E: '#c9952c', Mk: '#2d2c38', K: '#504f66', Kd: '#34333f', Ki: '#1f1e27', Tc: '#504f66' },
};

/** 圖層 → 方塊。離輪廓越遠越厚，像把剪紙充氣，貓才會圓圓的 */
function inflate(layers, pal) {
  const g = new Grid(40, 34, 40, 20, 0, 20);
  for (const [parts, det, back = det, { z: dz = 0, half } = {}] of layers) {
    const draw = (rects) => {
      const map = new Map();
      for (const [x, y, w, h, c] of rects) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) map.set(`${i},${j}`, c);
      return map;
    };
    const body = draw(parts);
    const front = draw(det);
    const rear = draw(back);
    const depth = new Map();
    let edge = [...body.keys()];
    for (let d = 1; edge.length; d++) {
      const near = edge.filter((k) => {
        const [x, y] = k.split(',').map(Number);
        return [[0, -1], [-1, 0], [0, 1], [1, 0]].some(([a, b]) => {
          const n = `${x + a},${y + b}`;
          return !body.has(n) || (depth.has(n) && depth.get(n) < d);
        });
      });
      near.forEach((k) => depth.set(k, d));
      edge = edge.filter((k) => !depth.has(k));
    }
    for (const [k, c] of body) {
      const [x, y] = k.split(',').map(Number);
      const h = half ?? Math.min(6, Math.ceil(depth.get(k) * 1.5));
      for (let z = -h; z < h; z++) g.set(x, -y - 1, z + dz, pal[(z === h - 1 ? front : z === -h ? rear : null)?.get(k) ?? c]);
    }
  }
  return g;
}

/* ── 其他 ─────────────────────────────────────────────────────────────────────────── */
const ball = (r, m) => {
  const g = new Grid(r * 2 + 2, r * 2 + 2, r * 2 + 2, r + 1, r + 1, r + 1);
  new Pen(g).ball(0, 0, 0, r, r, r, m);
  return g;
};

/** VOXEL 的草地方塊：放大到 16 × 16 個像素，看得出貼圖 */
function grassBlock() {
  const n = 16;
  const g = new Grid(n, n, n, 8, 8, 8);
  const grass = ['#8ccf5e', '#79bd50', '#9ddc6c'].map((c) => material(c));
  const h = (x, y, z) => Math.abs(Math.imul(x * 73 + y * 179 + z * 283 + 11, 2654435761) >>> 24);
  for (let y = 0; y < n; y++) for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    if (x % 15 && y % 15 && z % 15) continue;
    const fringe = 12 - (h(x, 0, z) % 3);
    g.set(x - 8, y - 8, z - 8, y >= fringe ? grass[h(x, y, z) % 3] : [M.dirt, M.dirt2, M.dirt3, M.dirt][h(x, y, z) % 4]);
  }
  return g;
}

/** 咖啡因：C8H10N4O2，兩個環連在一起，加上三個甲基。[元素, x, y, 接到哪幾個] */
const CAFFEINE = [
  ['N', -1.2, 0.7], ['C', 0, 1.4], ['N', 1.2, 0.7], ['C', 1.2, -0.7], ['C', 0, -1.4], ['C', -1.2, -0.7],
  ['N', 2.52, -1.14], ['C', 3.33, 0], ['N', 2.52, 1.14],
  ['O', 0, 2.65], ['O', -2.3, -1.35], ['C', -2.5, 1.45], ['C', 0, -2.9], ['C', 3, 2.5],
];
const BONDS = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [3, 6], [6, 7], [7, 8], [8, 2], [1, 9], [5, 10], [0, 11], [4, 12], [8, 13]];
function molecule() {
  const colors = { C: material('#4c5468'), N: material('#3f7be0'), O: material('#e0452e'), H: material('#f5f5f0'), bond: material('#c9ced8') };
  const s = 5.4;
  const g = new Grid(58, 50, 26, 29, 25, 13);
  const p = new Pen(g);
  // 環上的 N、C 對調成真的咖啡因：N1、N3 在六元環，N7、N9 在五元環
  const at = CAFFEINE.map(([e, x, y]) => [e, (x - 0.5) * s, y * s]);
  for (const [a, b] of BONDS) {
    const [, ax, ay] = at[a];
    const [, bx, by] = at[b];
    p.line([[Math.round(ax), Math.round(ay), 0], [Math.round(bx), Math.round(by), 0]], colors.bond, 2);
  }
  at.forEach(([e, x, y], i) => {
    if (i >= 11) for (const [dx, dy, dz] of [[Math.sign(x) * 3.6, 2, 3], [Math.sign(x) * 3.6, 2, -3], [0, Math.sign(y) * 5, 0]]) p.ball(x + dx, y + dy, dz, 1.9, 1.9, 1.9, colors.H);
    p.ball(x + 0.5, y + 0.5, 0.5, 3.4, 3.4, 3.4, colors[e]);
  });
  p.ball(at[7][1] + 5, at[7][2], 0, 1.9, 1.9, 1.9, colors.H);
  return g;
}

/** Rust 的螃蟹 */
const crab = (f) => {
  const [o, d, w, e] = [material('#f0672b'), material('#c94c17'), material('#ffffff'), material('#262530')];
  const leg = f ? 1 : 0;
  return propFromBoxes([
    [-8, 3, -5, 16, 6, 10, o], [-6, 9, -4, 12, 2, 8, o], [-7, 3, -6, 14, 3, 12, d], [-5, 11, -2, 2, 2, 2, o], [-1, 11, -2, 2, 2, 2, o], [3, 11, -2, 2, 2, 2, o],
    [-4, 6, 5, 3, 4, 1, w], [1, 6, 5, 3, 4, 1, w], [-3, 6, 6, 1, 2, 1, e], [2, 6, 6, 1, 2, 1, e],
    ...[-1, 1].flatMap((s) => [-3, 0, 3].map((z, i) => [s > 0 ? 8 : -11, (i + leg) % 2, z - 1, 3, 4, 2, d])),
    [-13, 6 + leg, 3, 5, 5, 4, o], [8, 7 - leg, 3, 5, 5, 4, o], [-12, 9 + leg, 6, 3, 2, 1, d], [9, 10 - leg, 6, 3, 2, 1, d],
  ]);
};

/** 做好所有會動的東西 */
export function buildCast() {
  const cat = (name, scale = 0.3) => {
    const c = COATS[name];
    return { walk: [0, 1, 2, 3].map((f) => meshProp(walkCat(c, f), scale)), sit: [meshProp(sitCat(c, false), scale), meshProp(sitCat(c, true), scale)], loaf: meshProp(loafCat(c), scale) };
  };
  const chess = {};
  for (const side of ['w', 'b']) {
    const pal = Object.fromEntries(Object.entries(SIDES[side]).map(([k, v]) => [k, material(v)]));
    for (const k of Object.keys(PIECES)) chess[side + k] = meshProp(inflate(PIECES[k], pal), 0.19);
  }
  const paper = material('#fbfaf5');
  return {
    grey: cat('grey'), orange: cat('orange'), tuxedo: cat('tuxedo'), cream: cat('cream'),
    chess,
    block: meshProp(grassBlock(), 0.42),
    molecule: meshProp(molecule(), 0.25),
    crab: [meshProp(crab(0), 0.2), meshProp(crab(1), 0.2)],
    eraser: meshProp(propFromBoxes([[-3, -2, 0, 6, 4, 2, material('#e9e4da')], [-2, -1, 2, 4, 2, 2, M.metal], [-1, 0, 4, 2, 1, 1, M.lampRed]]), 0.25),
    plane: meshProp(propFromBoxes([[-3, 0, 0, 7, 1, 1, paper], [-3, 0, -2, 4, 1, 5, paper], [-3, 0, -3, 2, 1, 7, paper], [-3, -1, 0, 6, 1, 1, M.stone3]]), 0.28),
    lid: meshProp(propFromBoxes([[-2, -2, 0, 4, 4, 1, M.metal]]), 0.25),
    cube: meshProp(propFromBoxes([[0, 0, 0, 1, 1, 1, paper]]), 1),
  };
}

/** 收集所有 ArrayBuffer，丟給主執行緒時不用複製 */
export function transferables(value, out = []) {
  if (ArrayBuffer.isView(value)) out.push(value.buffer);
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => transferables(v, out));
  return out;
}
