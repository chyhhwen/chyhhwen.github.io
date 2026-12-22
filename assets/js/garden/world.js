// 花園本體：地形、水、每個地方的建築、樹和小東西，全部用程式蓋出來。只算資料，在 worker 裡跑。
// 每個地方的位置在 places.js；要加新的地方，在那裡加一筆，再到這裡寫一個 build 函式。
import { Grid, Pen, KIND, material, random, hash, noise, fbm, smooth, clamp } from './kit.js';
import { GLASS, WATER, newMesh, meshGrid, finishMesh, groupQuads, propFromBoxes, bakeLight } from './mesh.js';
import { SITES, WALK } from './places.js';

const { GRASS, LEAF, PINE, LAMP, GLOW, WINDOW, BARE, AWARD, SIGN } = KIND;

/* ── 材質 ─────────────────────────────────────────────────────────────────────────── */
const leaf = (tone, species) => material('#' + [tone * 255, species * 127, 0].map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''), LEAF);
export const M = {
  grass: material('#94663f', GRASS),
  dirt: material('#8f623f'), dirt2: material('#7c5335'), dirt3: material('#a0734c'),
  rock: material('#70748a'), rock2: material('#5c6076'), rock3: material('#868a9c'),
  stone: material('#a6a8b2'), stone2: material('#878a98'), stone3: material('#c2c3ca'),
  sand: material('#dcc793', BARE),
  path: material('#d8c9aa', BARE), path2: material('#c8b692', BARE), path3: material('#e6dac0', BARE),
  soil: material('#6d4731', BARE), soil2: material('#5b3a28', BARE),
  wood: material('#b67f4f'), wood2: material('#96623c'), wood3: material('#6a4530'), plank: material('#c2905f', BARE), plank2: material('#ad7c4e', BARE),
  bark: material('#6f4c3a'), bark2: material('#5d3f32'), twig: material('#7d5a45'),
  plaster: material('#f3eadb'), white: material('#faf6ee'), cream: material('#f6efe0'), black: material('#262530'), char: material('#3a3c4a'),
  red: material('#d9432c'), red2: material('#b93522'), redBare: material('#d9432c', BARE), gold: material('#efb93a'), gold2: material('#c98f24'),
  brick: material('#b84c33'), brick2: material('#a4402a'), brick3: material('#c65c40'), mortar: material('#e6cfb2'),
  tile: material('#a93d2b'), tile2: material('#93321f'), slate: material('#46536a'), slate2: material('#394459'), slate3: material('#56647d'),
  green: material('#1f7f52'), green2: material('#196843'), leafy: material('#5da650'), leafy2: material('#7cc065'), orange: material('#ef8a2d'), orange2: material('#d8701e'),
  wheat: material('#e6bd55'), wheat2: material('#cf9f3c'), pink: material('#f29ab5'), purple: material('#b8afcf'), purple2: material('#948bad'), rope: material('#d9b67c'), rope2: material('#b08f58'),
  box: material('#cf9f63'), box2: material('#e2ba84'), box3: material('#a9793f'), boxIn: material('#5e4126'),
  yarn: material('#d4574e'), yarn2: material('#ee8a7f'), blue: material('#3d6fb4'), blue2: material('#2f578f'), metal: material('#8693a4'), metal2: material('#6b7788'),
  board: material('#2f5f4c', BARE), chalk: material('#dfe9e0', BARE),
  chessW: material('#d9bd8c', BARE), chessB: material('#8a5a3a', BARE), rug: material('#efe0bf', BARE), rug2: material('#d4574e', BARE),
  night: material('#363348'), night2: material('#2a273a'), night3: material('#454159'),
  skin: material('#e9ba95'), hair: material('#211c20'), jacket: material('#f0bd1e'), jacket2: material('#d09c10'), khaki: material('#a1967e'), khaki2: material('#8a806a'),
  signY: material('#ffc928', SIGN), signR: material('#ea4427', SIGN),
  lamp: material('#ffc977', LAMP), lampRed: material('#ff7a4d', LAMP), window: material('#ffc36a', WINDOW),
  spotPink: material('#ff6fae', LAMP), spotCyan: material('#5fd8ff', LAMP), spotGold: material('#ffd34d', LAMP),
  tileP: material('#ff6fae', SIGN), tileC: material('#5fd8ff', SIGN), tileG: material('#ffd34d', SIGN),
  crystal: material('#a774ff', GLOW), crystal2: material('#c9a2ff', GLOW), lattice: material('#54e6e0', GLOW), ember: material('#ffb347', GLOW),
  glass: material('#cfeaf0', GLASS), water: material('#3aa3c4', WATER),
  pine: material('#2f7355', PINE), pine2: material('#3c8662', PINE), bamboo: material('#8dbb59', PINE), bamboo2: material('#6f9f48', PINE), bush: material('#4d9457', PINE), bush2: material('#5fa964', PINE),
};
const LEAVES = [0, 1, 2].map((sp) => [0.25, 0.5, 0.75, 1].map((t) => leaf(t, sp)));
const AWARDS = Array.from({ length: 12 }, (_, i) => material('#ffd08a', AWARD, i));

const pick = (...list) => (x, y, z) => list[Math.floor(hash(x, y, z) * list.length)];
const rocky = pick(M.rock, M.rock, M.rock2, M.rock3);
const earthy = pick(M.dirt, M.dirt, M.dirt2, M.dirt3);
const paving = pick(M.path, M.path, M.path2, M.path3);
const stony = pick(M.stone, M.stone, M.stone2, M.stone3);
const darkStone = pick(M.night, M.night, M.night2, M.night3);
/** 磚牆：每塊 3 格長、一格高，隔行錯開 */
const bricks = (x, y, z) => {
  const run = Math.floor((x + z + (y & 1 ? 1 : 0) + 300) / 3);
  return [M.brick, M.brick2, M.brick3, M.brick][Math.floor(hash(run, y, 9) * 4)];
};

/* ── 地形 ─────────────────────────────────────────────────────────────────────────── */
export const GRID = { nx: 244, ny: 122, nz: 176, ox: 124, oy: 46, oz: 88 };
const A = 100;
const B = 74;

/** 離島中心多遠：小於 1 在島上，1 是岸邊 */
export function rim(x, z) {
  const a = Math.atan2(z / B, x / A);
  const wobble = 1 + 0.05 * Math.sin(3 * a + 0.7) + 0.035 * Math.sin(5 * a + 2.1) + 0.02 * Math.sin(9 * a + 4) + (noise(x * 0.09, z * 0.09, 5) - 0.5) * 0.08;
  return Math.hypot(x / A, z / B) / wobble;
}

const STREAM = [[22, 8], [30, 20], [33, 36], [36, 52], [39, 66], [41, 84]];
function streamDistance(x, z) {
  let best = Infinity;
  for (let i = 0; i < STREAM.length - 1; i++) {
    const [ax, az] = STREAM[i];
    const [bx, bz] = STREAM[i + 1];
    const t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2));
    best = Math.min(best, Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t));
  }
  return best;
}
/** 離水多遠：小於 0 是水裡 */
function shore(x, z) {
  const pond = (Math.hypot((x - 12) / 17, (z - 1) / 10.5) - 1) * 11 + (noise(x * 0.16, z * 0.16, 8) - 0.5) * 3;
  const stream = streamDistance(x, z) - 2.7 + (noise(x * 0.2, z * 0.2, 11) - 0.5) * 1.2;
  return Math.min(pond, stream);
}

/** 草皮頂面的高度（整數） */
function groundHeight(x, z) {
  const d = rim(x, z);
  let h = fbm(x * 0.05 + 9, z * 0.05, 3) * 3.4 - 1.1;
  h += 8 * smooth(30, 11, Math.hypot(x + 34, z + 52)); // 黑塔的小山
  h += 6.5 * smooth(-42, -60, z); //                     後面的山脊，大字站在上面
  h -= 2 * smooth(0.9, 1, d);
  for (const { x: sx, z: sz, flat } of SITES) {
    if (!flat) continue;
    const [rx, rz, fh] = flat;
    const k = Math.max(Math.abs(x - sx) / rx, Math.abs(z - sz) / rz);
    h += (fh - h) * smooth(1.5, 1, k);
  }
  h += -h * smooth(7, 2, shore(x, z));
  return Math.round(h);
}

function buildTerrain(g) {
  const height = new Int8Array(g.nx * g.nz).fill(-128);
  for (let z = -g.oz; z < g.nz - g.oz; z++) {
    for (let x = -g.ox; x < g.nx - g.ox; x++) {
      const d = rim(x, z);
      if (d >= 1) continue;
      const wet = shore(x, z);
      const h = groundHeight(x, z);
      height[(z + g.oz) * g.nx + x + g.ox] = wet < 0 ? -1 : h;
      // 島的底部：中間厚、邊緣薄，掛著一根一根的岩石
      const spike = Math.max(0, noise(x * 0.17, z * 0.17, 21) - 0.45) * 24;
      const bottom = -Math.round(5 + 25 * Math.max(0, 1 - d * d) ** 0.7 * (0.6 + 0.7 * fbm(x * 0.06, z * 0.06, 31)) + spike * (1 - d * d));
      for (let y = bottom; y < h; y++) {
        const depth = h - 1 - y;
        let m;
        if (wet < 0) {
          if (y > -2) continue;
          m = y === -2 ? M.water : y > -5 ? M.sand : rocky(x, y, z);
        } else if (depth === 0) m = wet < 1.1 && h <= 0 ? M.sand : M.grass;
        else if (depth < 4 + hash(x, z) * 2) m = earthy(x, y, z);
        else m = Math.floor(y / 5 + noise(x * 0.05, z * 0.05, 2) * 2) % 3 === 0 ? M.rock2 : rocky(x, y, z);
        g.set(x, y, z, m);
      }
    }
  }
  // 小溪流到島的邊緣就變成瀑布
  for (let z = 50; z < 86; z++) {
    for (let x = 28; x < 52; x++) {
      if (streamDistance(x, z) > 2.4 || rim(x, z) < 1 || !(g.get(x, -2, z - 1) === M.water || g.get(x, -2, z - 2) === M.water)) continue;
      if (rim(x, z - 1) < 1) for (let y = -44; y <= -2; y++) g.set(x, y, z, M.water);
    }
  }
  return height;
}

/* ── 小東西（1 格 = 0.25 個方塊，跟貓的像素一樣大） ─────────────────────────────────── */
const ball = (r, paint, squash = 1) => {
  const g = new Grid(r * 2 + 2, r * 2 + 2, r * 2 + 2, r + 1, 1, r + 1);
  new Pen(g).ball(0, r * squash, 0, r, r * squash, r, paint);
  return g;
};
const PROPS = {
  cabbage: () => propFromBoxes([[-4, 0, -3, 8, 2, 6, M.leafy], [-3, 0, -4, 6, 2, 8, M.leafy], [-3, 1, -3, 6, 3, 6, M.leafy2], [-2, 4, -2, 4, 1, 4, M.leafy2]]),
  carrot: () => propFromBoxes([[-1, 0, -1, 2, 1, 2, M.orange], [-1, 1, 0, 1, 4, 1, M.leafy], [1, 1, 0, 1, 3, 1, M.leafy2], [0, 1, -2, 1, 5, 1, M.leafy], [0, 1, 1, 1, 3, 1, M.leafy2], [-2, 3, 0, 1, 2, 1, M.leafy]]),
  wheat: () => propFromBoxes([-3, -1, 1, 3].flatMap((x, i) => [[x, 0, (i * 5) % 4 - 2, 1, 6 + (i % 2), 1, M.wheat2], [x, 5 + (i % 2), (i * 5) % 4 - 2, 1, 3, 2, M.wheat]])),
  pumpkin: () => propFromBoxes([[-4, 0, -3, 8, 5, 6, M.orange], [-3, 0, -4, 6, 5, 8, M.orange], [-3, 1, -3, 6, 5, 6, M.orange2], [0, 6, 0, 1, 2, 1, M.green]]),
  tuft: () => propFromBoxes([[0, 0, 0, 1, 3, 1, M.leafy], [2, 0, 1, 1, 2, 1, M.leafy2], [-2, 0, 0, 1, 2, 1, M.leafy2], [1, 0, -2, 1, 4, 1, M.leafy]]),
  flower: (m = M.pink) => propFromBoxes([[0, 0, 0, 1, 3, 1, M.leafy], [-1, 3, 0, 3, 1, 1, m], [0, 3, -1, 1, 1, 3, m], [0, 4, 0, 1, 1, 1, M.gold]]),
  pot: () => propFromBoxes([[-5, 0, -5, 10, 7, 10, M.brick3], [-6, 7, -6, 12, 2, 12, M.brick], [-4, 9, -4, 8, 6, 8, M.bush], [-6, 11, -3, 12, 5, 6, M.bush2], [-3, 11, -6, 6, 5, 12, M.bush], [-3, 16, -3, 6, 3, 6, M.bush2]]),
  // 貓跳台、紙箱、毛線球：照 Yarncat 的樣子
  catTree: () => propFromBoxes([[-11, 0, -8, 22, 3, 16, M.purple], [-10, 0, -9, 20, 2, 18, M.purple2], ...Array.from({ length: 12 }, (_, i) => [-2, 3 + i, -2, 4, 1, 4, i % 2 ? M.rope : M.rope2]), [-13, 15, -9, 26, 3, 18, M.purple], [-12, 16, -10, 24, 1, 20, M.purple2]]),
  carton: () => propFromBoxes([[-12, 0, -9, 24, 1, 18, M.box3], [-12, 0, -9, 24, 13, 1, M.box], [-12, 0, 8, 24, 13, 1, M.box], [-12, 0, -8, 1, 13, 16, M.box], [11, 0, -8, 1, 13, 16, M.box], [-11, 1, -8, 22, 1, 16, M.boxIn], [-12, 11, 9, 24, 2, 4, M.box2], [-12, 13, -10, 24, 8, 1, M.box2], [-16, 11, -8, 4, 2, 16, M.box2], [12, 11, -8, 4, 2, 16, M.box2], [3, 3, 9, 3, 2, 1, M.box3], [2, 6, 9, 1, 1, 1, M.box3], [4, 7, 9, 1, 1, 1, M.box3], [6, 6, 9, 1, 1, 1, M.box3]]),
  yarnBall: () => ball(11, (x, y, z) => ((x * 2 + y + z * 3 + 90) % 5 < 2 ? M.yarn2 : M.yarn)),
  speaker: () => {
    const g = new Grid(18, 34, 16, 9, 0, 8);
    const p = new Pen(g).box(-9, 0, -8, 8, 33, 6, M.char);
    for (const [cy, r] of [[9, 6.6], [24, 4.6]]) {
      for (let x = -9; x < 9; x++) for (let y = 0; y < 34; y++) {
        const d = Math.hypot(x + 0.5, y + 0.5 - cy);
        if (d < r) p.set(x, y, d < r * 0.35 ? 7 : 6, d > r - 1.2 ? M.metal : d < r * 0.35 ? M.metal2 : M.black);
      }
    }
    return g;
  },
  mic: () => propFromBoxes([[-5, 0, -5, 10, 1, 10, M.black], [-1, 1, -1, 1, 21, 1, M.metal], [-2, 22, -2, 3, 4, 3, M.metal2], [-2, 26, -2, 3, 3, 3, M.black]]),
  mailbox: (m, m2) => propFromBoxes([[-9, 0, -7, 18, 3, 14, M.stone2], [-8, 3, -6, 16, 22, 12, m], [-7, 25, -5, 14, 2, 10, m], [-5, 27, -3, 10, 1, 6, m2], [-8, 21, 6, 16, 2, 2, m2], [-6, 18, 6, 5, 2, 1, M.black], [1, 18, 6, 5, 2, 1, M.black], [-4, 9, 6, 8, 6, 1, M.white], [-3, 13, 7, 6, 1, 1, m2], [-3, 11, 7, 4, 1, 1, m2]]),
  padlock: () => propFromBoxes([[-7, 0, -3, 14, 12, 6, M.gold], [-6, 1, 3, 12, 10, 1, M.gold2], [-1, 4, 4, 2, 4, 1, M.black], [-1, 7, 4, 2, 2, 1, M.black], [-5, 12, -1, 3, 7, 3, M.metal], [2, 12, -1, 3, 7, 3, M.metal], [-5, 19, -1, 10, 3, 3, M.metal]]),
  crate: (fruit, fruit2) => propFromBoxes([[-8, 0, -6, 16, 6, 12, M.wood], [-9, 1, -7, 18, 1, 14, M.wood2], [-9, 4, -7, 18, 1, 14, M.wood2], ...[-6, -2, 2].flatMap((x, i) => [-5, -1, 2].map((z, j) => [x, 6, z, 3, 3 - ((i + j) % 2), 3, (i + j) % 2 ? fruit2 : fruit]))]),
  coins: () => propFromBoxes([[-5, 0, -2, 4, 7, 4, M.gold], [0, 0, -3, 4, 4, 4, M.gold], [1, 0, 2, 4, 9, 4, M.gold2], [5, 0, -3, 4, 2, 4, M.gold]]),
  vault: () => {
    const g = new Grid(34, 34, 30, 17, 0, 15);
    const p = new Pen(g).box(-16, 0, -14, 15, 1, 11, M.metal2).box(-15, 2, -13, 14, 31, 10, M.metal);
    for (let x = -16; x < 16; x++) for (let y = 2; y < 32; y++) {
      const d = Math.hypot(x + 0.5, y - 16.5);
      if (d < 12.5) p.set(x, y, 11, d > 11 ? M.metal2 : d > 9.6 ? M.metal : M.char);
      if (d < 9.2 && (x + 100) % 4 < 1 && (y + 100) % 4 < 1) p.box(x, y, 12, x, y, 12, M.lattice);
      else if (d < 9.2 && ((x + 100) % 4 < 1 || (y + 100) % 4 < 1)) p.set(x, y, 11, M.blue2);
    }
    return g;
  },
  blackboard: () => {
    const g = new Grid(46, 40, 8, 23, 0, 4);
    const p = new Pen(g).box(-20, 0, 0, -18, 12, 1, M.wood2).box(17, 0, 0, 19, 12, 1, M.wood2);
    p.box(-22, 10, 0, 21, 38, 1, M.wood).box(-20, 12, 1, 19, 36, 2, M.board).box(-20, 10, 2, 19, 10, 4, M.wood);
    return g;
  },
  bench: () => propFromBoxes([[-14, 6, -4, 28, 2, 9, M.wood], [-12, 0, -3, 2, 6, 7, M.wood3], [10, 0, -3, 2, 6, 7, M.wood3], [-14, 10, -5, 28, 5, 1, M.wood], [-12, 8, -5, 2, 3, 1, M.wood3], [10, 8, -5, 2, 3, 1, M.wood3]]),
  scarecrow: () => propFromBoxes([[-1, 0, -1, 2, 18, 2, M.wood3], [-9, 15, -1, 18, 2, 2, M.wood3], [-4, 10, -2, 8, 9, 4, M.blue], [-8, 14, -2, 4, 4, 4, M.blue], [4, 14, -2, 4, 4, 4, M.blue], [-3, 19, -3, 6, 6, 6, M.rope], [-2, 21, 3, 1, 1, 1, M.black], [1, 21, 3, 1, 1, 1, M.black], [-6, 25, -6, 12, 1, 12, M.wheat2], [-3, 26, -3, 6, 2, 6, M.wheat], [-10, 14, -1, 2, 1, 1, M.wheat], [8, 14, -1, 2, 1, 1, M.wheat]]),
  // 照片裡的樣子：黃外套、卡其色工作褲、白鞋，兩腳站開
  me: () => propFromBoxes([
    [-7, 0, -2, 5, 2, 8, M.white], [2, 0, -2, 5, 2, 8, M.white],
    [-7, 2, -2, 5, 8, 5, M.khaki], [2, 2, -2, 5, 8, 5, M.khaki], [-6, 10, -2, 5, 6, 5, M.khaki], [1, 10, -2, 5, 6, 5, M.khaki], [-8, 9, -1, 1, 4, 3, M.khaki2], [7, 9, -1, 1, 4, 3, M.khaki2],
    [-6, 15, -3, 12, 3, 7, M.khaki2],
    [-7, 18, -3, 14, 14, 7, M.jacket], [-7, 17, -3, 14, 1, 7, M.jacket2], [-1, 18, 4, 1, 13, 1, M.jacket2],
    [-10, 20, -2, 3, 11, 5, M.jacket], [7, 20, -2, 3, 11, 5, M.jacket], [-9, 18, 1, 3, 4, 5, M.jacket], [6, 18, 1, 3, 4, 5, M.jacket], [-6, 18, 4, 3, 3, 2, M.skin], [3, 18, 4, 3, 3, 2, M.skin],
    [-5, 30, -5, 10, 4, 4, M.jacket], [-4, 29, -4, 8, 1, 3, M.jacket2], [-5, 32, -3, 10, 2, 7, M.jacket],
    [-4, 34, -3, 8, 8, 7, M.skin], [-5, 36, -1, 1, 3, 2, M.skin], [4, 36, -1, 1, 3, 2, M.skin],
    [-4, 36, -4, 8, 6, 2, M.hair], [-5, 39, -4, 10, 5, 8, M.hair], [-4, 44, -3, 8, 1, 6, M.hair], [-4, 40, 4, 8, 3, 1, M.hair],
    [-3, 37, 4, 1, 2, 1, M.black], [2, 37, 4, 1, 2, 1, M.black],
  ]),
  // 參加競賽用的那種小車機器人
  robot: () => propFromBoxes([[-9, 0, -8, 4, 5, 16, M.black], [5, 0, -8, 4, 5, 16, M.black], [-10, 1, -6, 1, 3, 12, M.metal2], [9, 1, -6, 1, 3, 12, M.metal2], [-5, 3, -7, 10, 5, 14, M.metal], [-4, 8, -5, 8, 6, 8, M.blue], [-3, 14, -4, 6, 5, 6, M.white], [-2, 16, 2, 1, 1, 1, M.lattice], [1, 16, 2, 1, 1, 1, M.lattice], [0, 19, -1, 1, 3, 1, M.metal2], [0, 22, -1, 1, 1, 1, M.lampRed], [4, 10, -1, 2, 2, 8, M.metal2], [3, 8, 6, 1, 4, 3, M.gold], [6, 8, 6, 1, 4, 3, M.gold]]),
};

/* ── 常用的組件 ───────────────────────────────────────────────────────────────────── */
const WARM = [1, 0.56, 0.2];

function world() {
  const g = new Grid(GRID.nx, GRID.ny, GRID.nz, GRID.ox, GRID.oy, GRID.oz);
  const height = buildTerrain(g);
  // 每棟建築、每棵樹一個編號：鏡頭被擋住的時候，著色器可以讓整個東西一塊一塊散掉
  g.owner = new Uint8Array(g.data.length);
  const objects = [];
  const own = (site, draw) => {
    objects.push({ site });
    g.tag = objects.length;
    draw();
    g.tag = 0;
  };
  const emitters = [];
  const props = [];
  const pen = new Pen(g);
  const ground = (x, z) => height[(Math.round(z) + g.oz) * g.nx + Math.round(x) + g.ox];

  const light = (p, x, y, z, power = 2.2, radius = 18, rgb = WARM, order) => {
    const [wx, wy, wz] = p.world(x, y, z);
    emitters.push({ x: wx + 0.5, y: wy + 0.5, z: wz + 0.5, rgb, power, radius, order });
  };
  /** 把小東西擺到 p 的 (x, y, z)；yaw 是弧度 */
  const put = (p, grid, x, y, z, yaw = 0, scale = 0.25, snow = true) => {
    const [ox, oy, oz] = p.o;
    const t = (p.turn * Math.PI) / 2;
    const wx = x * Math.cos(t) - z * Math.sin(t);
    const wz = x * Math.sin(t) + z * Math.cos(t);
    props.push({ grid, snow, tag: g.tag, place: { scale, x: ox + wx, y: oy + y, z: oz + wz, yaw: yaw - t } });
  };

  const stoneLantern = (p, m = M.lamp, order) => {
    p.box(-1, 0, -1, 1, 0, 1, M.stone2).box(0, 1, 0, 0, 3, 0, M.stone).box(-1, 4, -1, 1, 4, 1, M.stone);
    p.box(-1, 5, -1, 1, 6, 1, M.stone2).box(0, 5, -1, 0, 6, 1, m).box(-1, 5, 0, 1, 6, 0, m);
    p.box(-2, 7, -1, 2, 7, 1, M.stone2).box(-1, 7, -2, 1, 7, 2, M.stone2).box(-1, 8, -1, 1, 8, 1, M.stone).set(0, 9, 0, M.stone3);
    light(p, 0, 5.5, 0, order === undefined ? 2.4 : 3.2, order === undefined ? 17 : 19, WARM, order);
  };
  const paperLantern = (p, side = 1) => {
    p.box(0, 0, 0, 0, 9, 0, M.wood3).box(0, 9, 0, 2 * side, 9, 0, M.wood3).set(2 * side, 8, 0, M.black);
    p.box(2 * side - 1, 5, -1, 2 * side + 1, 7, 1, M.lampRed).set(2 * side, 4, 0, M.gold);
    light(p, 2 * side, 6, 0, 2.2, 17, [1, 0.42, 0.16]);
  };

  /** 斜坡上樹幹底下補到地面 */
  const root = (p) => {
    for (const y of [-1, -2]) for (const x of [0, 1]) for (const z of [0, 1]) if (!p.get(x, y, z)) p.set(x, y, z, M.bark2);
  };
  const tree = (x, z, { species = 0, size = 1, seed = 1 } = {}) => {
    const r = random(seed * 977 + 13);
    const p = pen.at(Math.round(x), ground(x, z), Math.round(z));
    const h = Math.round((6 + r() * 3) * size);
    const R = (4.6 + r() * 1.2) * size;
    root(p);
    p.box(0, 0, 0, 1, h, 1, (a, b, c) => (hash(a, b, c + seed) < 0.4 ? M.bark2 : M.bark));
    p.box(-1, 0, 0, 2, 0, 1, M.bark2).box(0, 0, -1, 1, 0, 2, M.bark2);
    const tones = LEAVES[species];
    const paint = (a, b, c) => tones[clamp(Math.floor((b - h) / (R * 0.55) + hash(a, b, c + seed) * 1.6), 0, 3)];
    const blobs = [[0, h + R * 0.75, 0, R], [R * 0.75, h + R * 0.25, R * 0.3, R * 0.68], [-R * 0.7, h + R * 0.4, -R * 0.25, R * 0.72], [R * 0.05, h + R * 0.15, -R * 0.75, R * 0.62], [-R * 0.15, h + R * 0.2, R * 0.75, R * 0.64]];
    for (const [bx, by, bz, br] of blobs) {
      const reach = Math.hypot(bx, bz);
      if (reach > 1) p.line([[0, h - 2, 0], [Math.round(bx * 0.8), Math.round(by), Math.round(bz * 0.8)]], M.twig);
      p.ball(bx + 1, by, bz + 1, br, br * 0.82, br, paint, 0.34, seed);
    }
  };
  const pine = (x, z, size = 1, seed = 1) => {
    const p = pen.at(Math.round(x), ground(x, z), Math.round(z));
    const H = Math.round((17 + (seed % 4) * 2) * size);
    root(p);
    p.box(0, 0, 0, 1, 5, 1, M.bark2);
    for (let y = 4; y <= H; y++) {
      const t = (y - 4) / (H - 4);
      const r = (1 - t) * 5.6 * size * (0.72 + 0.4 * (1 - ((y - 4) % 4) / 4)) + 0.6;
      p.cylinder(1, 1, r, y, y, (a, b, c) => (hash(a, b, c + seed) < 0.45 ? M.pine2 : M.pine));
    }
  };
  const bamboo = (x, z, n, seed = 1) => {
    const r = random(seed * 31 + 7);
    for (let i = 0; i < n; i++) {
      const bx = Math.round(x + (r() - 0.5) * 11);
      const bz = Math.round(z + (r() - 0.5) * 8);
      if (rim(bx, bz) > 0.95 || g.get(bx, ground(bx, bz) - 1, bz) !== M.grass) continue;
      const p = pen.at(bx, ground(bx, bz), bz);
      const H = 15 + Math.floor(r() * 9);
      p.box(0, 0, 0, 0, H, 0, (a, b) => (b % 4 === 0 ? M.bamboo2 : M.bamboo));
      for (let k = 0; k < 7; k++) {
        const y = Math.round(H * (0.5 + r() * 0.5));
        const [dx, dz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(r() * 4)];
        p.box(dx, y, dz, dx * 3, y, dz * 3, r() < 0.5 ? M.bush2 : M.bamboo2);
      }
    }
  };
  const bush = (x, z, r = 2, seed = 1) => pen.at(Math.round(x), ground(x, z), Math.round(z)).ball(0.5, r * 0.45, 0.5, r, r * 0.8, r, (a, b, c) => (hash(a, b, c + seed) < 0.4 ? M.bush2 : M.bush), 0.3, seed);
  const boulder = (x, z, r = 2, seed = 1) => pen.at(Math.round(x), ground(x, z), Math.round(z)).ball(0.5, r * 0.3, 0.5, r, r * 0.75, r * 0.85, stony, 0.35, seed);

  /** 屋頂：從外往內一層一層縮；lift：四個角翹起來幾格 */
  const hipRoof = (p, half, y, layers, a, b, { step = 1, lift = 0, inset = 1 } = {}) => {
    for (let k = 0; k < layers; k++) {
      const h = half - k * inset;
      for (let x = -h; x <= h; x++) for (let z = -h; z <= h; z++) {
        const edge = Math.max(Math.abs(x), Math.abs(z)) === h;
        const corner = Math.max(0, Math.min(Math.abs(x), Math.abs(z)) - (h - 3));
        const up = k < 2 ? Math.min(lift, corner) : 0;
        if (k < layers - 1 && Math.max(Math.abs(x), Math.abs(z)) < h - inset - 1) continue;
        p.box(x, y + k * step, z, x, y + k * step + step - 1 + up, z, edge && k === 0 ? b : (x + z) % 3 === 0 ? b : a);
      }
    }
  };

  /* ── 每個地方 ───────────────────────────────────────────────────────────────────── */
  const site = Object.fromEntries(SITES.map((s) => [s.id, s]));
  const at = (id, turn = 0) => {
    const s = site[id];
    return pen.at(s.x, s.flat?.[2] ?? 0, s.z, turn);
  };

  const build = {
    // 山脊上的大字：小赤（自己點的粗體，一個像素三格）
    letters(p) {
      const xiao = ['.....##.....', '.....##.....', '.....##.....', '.##..##..##.', '.##..##..##.', '.##..##..##.', '##...##...##', '##...##...##', '##...##...##', '.....##.....', '..#####.....', '...###......'];
      const chi = ['.....##.....', '.##########.', '.##########.', '.....##.....', '.....##.....', '############', '############', '...##..##...', '.#.##..##.#.', '##.##..##.##', '#.##...##..#', '.##...###...'];
      p.at(-37, 0, 0).bitmap(xiao, { '#': M.signY }, 3, 4);
      p.at(2, 0, 0).bitmap(chi, { '#': M.signR }, 3, 4);
      for (const x of [-30, -19, -7, 6, 18, 31]) {
        p.box(x - 1, 0, 7, x + 1, 0, 8, M.black).box(x - 1, 1, 7, x + 1, 1, 7, M.lamp);
        light(p, x, 7, 7, 3, 32);
      }
    },

    // VOXEL：三塊田、鳥居，中間飄著一個草地方塊（會轉的那個在 actors.js）
    field(p) {
      const rows = [['wheat', -16], ['cabbage', -5], ['pumpkin', 6]];
      for (const [crop, x0] of rows) {
        p.box(x0, -1, -1, x0 + 8, -1, 10, (x) => (x & 1 ? M.soil : M.soil2));
        const grid = PROPS[crop]();
        const every = crop === 'wheat' ? 1.5 : crop === 'cabbage' ? 2.6 : 3.6;
        for (let z = 0.3; z < 11; z += every) for (let x = x0 + 1; x < x0 + 8.6; x += every) {
          if (hash(Math.round(x * 4), Math.round(z * 4), x0) < 0.12) continue;
          put(p, crop !== 'wheat' && hash(Math.round(x), Math.round(z), 5) < 0.3 ? PROPS.carrot() : grid, x + 0.2, 0, z, hash(Math.round(x * 3), Math.round(z * 3)) * 6);
        }
      }
      const t = p.at(-1, 0, -9);
      for (const x of [-7, 6]) t.box(x, 0, 0, x + 1, 12, 1, M.red).box(x - 1, 0, -1, x + 2, 1, 2, M.black);
      t.box(-10, 9, 0, 9, 10, 1, M.red).box(-11, 13, -1, 10, 14, 2, M.red).box(-12, 15, -1, 11, 15, 2, M.black).box(-13, 15, 0, 12, 16, 1, M.black).box(-1, 11, 0, 1, 12, 1, M.gold);
      put(p, PROPS.scarecrow(), 17.5, 0, -2, -0.5, 0.36);
      for (let x = -19; x <= 17; x += 4) p.box(x, 0, 13, x, 2, 13, M.wood2);
      p.box(-19, 1, 13, 17, 1, 13, M.wood);
      paperLantern(p.at(-19, 0, -3), 1);
      paperLantern(p.at(16, 0, 11), -1);
      light(t, 0, 7, 0, 1.6, 16, [0.6, 0.9, 0.5]);
      p.box(12, 0, -8, 15, 2, -6, M.wood).box(12, 3, -8, 15, 3, -6, M.wood2).set(13, 2, -5, M.gold).set(14, 2, -5, M.gold);
    },

    // 貓棋盤：32 × 32 的棋盤，貓在 actors.js 裡走一盤真的棋
    chess(p) {
      p.box(-19, 0, -19, 18, 0, 18, M.wood3).box(-18, 1, -18, 17, 1, 17, M.wood2);
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) p.box(-16 + i * 4, 1, -16 + j * 4, -13 + i * 4, 1, -13 + j * 4, (i + j) % 2 ? M.chessB : M.chessW);
      for (const [x, z] of [[-18, -18], [17, -18], [-18, 17], [17, 17]]) {
        p.box(x, 2, z, x, 3, z, M.wood3).box(x - 1, 4, z - 1, x + 1, 5, z + 1, M.lamp).box(x - 1, 6, z - 1, x + 1, 6, z + 1, M.wood3);
        light(p, x, 5, z, 3.4, 24);
      }
    },

    // 永夜之塔：最後一盞燈在塔頂
    tower(p) {
      p.cylinder(0.5, 0.5, 12, -2, 0, darkStone).cylinder(0.5, 0.5, 10.4, 1, 1, darkStone);
      const r = (y) => 7.8 - y * 0.07 + (y > 30 ? (y - 30) * 0.42 : 0) + (y % 9 === 0 ? 0.8 : 0);
      p.cylinder(0.5, 0.5, r, 2, 36, darkStone);
      for (let a = 0; a < 8; a++) {
        const cx = Math.cos((a * Math.PI) / 4 + 0.39);
        const cz = Math.sin((a * Math.PI) / 4 + 0.39);
        p.line([[Math.round(cx * 9), 0, Math.round(cz * 9)], [Math.round(cx * 7.4), 12, Math.round(cz * 7.4)], [Math.round(cx * 6), 28, Math.round(cz * 6)]], M.night3);
        if (a % 2 === 0) for (const y of [9, 18, 27]) {
          const w = r(y) - 0.2;
          const x = Math.round(Math.cos((a * Math.PI) / 4) * w);
          const z = Math.round(Math.sin((a * Math.PI) / 4) * w);
          p.box(x - (z ? 0 : 0), y, z, x, y + 3, z, M.window);
          light(p, Math.round(x * 1.35), y + 1, Math.round(z * 1.35), 1.3, 12, [1, 0.5, 0.2]);
        }
      }
      for (let a = 0; a < 12; a++) p.box(Math.round(Math.cos((a * Math.PI) / 6) * 8), 37, Math.round(Math.sin((a * Math.PI) / 6) * 8), Math.round(Math.cos((a * Math.PI) / 6) * 8), 39 + (a % 3 === 0 ? 2 : 0), Math.round(Math.sin((a * Math.PI) / 6) * 8), M.night2);
      p.cylinder(0.5, 0.5, 3.2, 37, 37, M.gold2).cylinder(0.5, 0.5, 4.2, 38, 39, M.gold, 1.4);
      light(p, 0, 43, 0, 8, 34, [1, 0.52, 0.16]);
      p.box(-2, 1, 7, 3, 7, 9, M.night2).box(-1, 1, 8, 2, 5, 10, M.crystal).box(0, 6, 8, 1, 6, 10, M.crystal);
      light(p, 0, 4, 13, 2.6, 17, [0.55, 0.3, 1]);
      for (const [x, z, h] of [[-10, 6, 5], [-12, 3, 3], [10, 5, 6], [12, 2, 3], [9, -8, 5], [-9, -9, 7]]) {
        p.box(x, -1, z, x, h, z, M.crystal).box(x + 1, -1, z, x + 1, h - 2, z, M.crystal2).box(x, -1, z + 1, x, h - 3, z + 1, M.crystal2);
        light(p, x, h, z + 1, 1.5, 12, [0.6, 0.34, 1]);
      }
      p.box(-15, -1, 9, -14, 7, 9, M.bark2).line([[-14, 5, 9], [-10, 9, 9]], M.bark2).line([[-15, 6, 9], [-18, 10, 8]], M.bark2).line([[-15, 7, 9], [-14, 12, 11]], M.bark2);
    },

    // 毛球貓：一台大螢幕，工作列上走著牠；旁邊是跳台、紙箱和毛線球
    yarn(p) {
      p.cylinder(0.5, 1.5, 12.5, -1, -1, (x, y, z) => { const d = Math.hypot(x, z - 1); return d > 11.2 || (d > 8 && d < 9) ? M.rug2 : M.rug; });
      p.box(-5, 0, -9, 5, 0, -5, M.char).box(-1, 1, -8, 1, 4, -7, M.char);
      p.box(-13, 4, -8, 13, 20, -6, M.char).box(-12, 5, -5, 12, 19, -5, M.black).box(-12, 5, -6, 12, 19, -6, M.black);
      p.box(-12, 5, -5, 12, 19, -5, 0);
      light(p, 0, 11, -1, 2.6, 20, [0.42, 0.72, 1]);
      put(p, PROPS.catTree(), 9.5, 0, 2.5, -0.25, 0.3);
      put(p, PROPS.carton(), -9.5, 0, 3, 0.3, 0.3);
      put(p, PROPS.yarnBall(), -14.5, 0, 9, 0.4, 0.27);
      const thread = new Grid(90, 2, 60, 45, 0, 30);
      const tp = new Pen(thread);
      let last = null;
      for (let t = 0; t <= 1; t += 0.004) {
        const q = [Math.round(-38 + t * 74), 0, Math.round(Math.sin(t * 9) * 9 * (1 - t * 0.4) + 8)];
        if (last) tp.line([last, q], M.yarn);
        last = q;
      }
      put(p, thread, -3, 0, 6, 0, 0.25, false);
      paperLantern(p.at(15, 0, -5), -1);
    },

    // 溫室：裡面的分子在 actors.js。前面一排玻璃管，水柱的高度就是那裡的壓力（pipes.js）
    glass(p) {
      p.walls(-11, 0, -8, 11, 1, 8, bricks).box(-10, -1, -7, 10, -1, 7, M.path);
      p.walls(-11, 2, -8, 11, 9, 8, M.glass);
      for (const x of [-11, 11]) for (const z of [-8, 8]) p.box(x, 2, z, x, 9, z, M.white);
      for (let k = 0; k <= 8; k++) {
        const y = 10 + Math.round(k * 0.62);
        for (const z of [-8 + k, 8 - k]) p.box(-11, y, z, 11, y, z, (x) => (k === 0 || k === 8 || x === -11 || x === 11 ? M.white : M.glass));
        for (const x of [-11, 11]) p.box(x, 10, -7 + k, x, y, 7 - k, M.glass);
      }
      p.box(-2, 0, 8, 2, 1, 8, 0);
      for (const [x, z] of [[-8.5, -5.5], [8.5, -5.5], [-8.5, 5], [8.5, 5]]) put(p, PROPS.pot(), x, 0, z, x, 0.3, false);
      p.set(-6, 9, 0, M.lamp).set(6, 9, 0, M.lamp);
      light(p, -5, 7, 0, 3, 20, [1, 0.78, 0.5]);
      light(p, 5, 7, 0, 3, 20, [1, 0.78, 0.5]);
    },

    // 玻璃管：水從右邊的水塔流到左邊的水槽，五根直管裡的水柱一根比一根低（水柱在 actors.js）
    pipes(p) {
      for (const [x, z] of [[18, -3], [23, -3], [18, 2], [23, 2]]) p.box(x, 0, z, x, 7, z, M.wood3);
      p.box(18, 4, -3, 23, 4, 2, M.wood2);
      p.cylinder(21, 0, 3.7, 7, 13, (x, y, z) => (y === 8 || y === 12 ? M.metal2 : (x + z) % 2 ? M.wood : M.wood2));
      p.cylinder(21, 0, (y) => 4.4 - (y - 14) * 1.3, 14, 16, (x) => (x % 2 ? M.tile : M.tile2));
      const L = 150;
      const g = new Grid(L + 4, 64, 14, 2, 0, 7);
      const q = new Pen(g);
      const tube = (r0, r1, m) => { for (let x = r0[0]; x < r1[0]; x++) for (let y = -6; y < 6; y++) for (let z = -6; z < 6; z++) { const d = Math.hypot(y + 0.5, z + 0.5); if (d <= m.r && d > m.r - m.t) q.set(x, 12 + y, z, m.m); } };
      tube([0], [L], { r: 4.6, t: 1.1, m: M.glass });
      for (const x of [0, 30, 60, 90, 120, 148]) tube([x], [x + 2], { r: 6, t: 1.9, m: M.metal });
      for (const x of [15, 45, 75, 105, 135]) {
        for (let y = 16; y < 56; y++) for (let i = -3; i < 3; i++) for (let k = -3; k < 3; k++) {
          const d = Math.hypot(i + 0.5, k + 0.5);
          if (d <= 3.1 && d > 2) q.set(x + i, y, k, M.glass);
        }
        q.box(x - 3, 56, -3, x + 2, 56, 2, M.metal).box(x - 4, 16, -4, x + 3, 17, 3, M.metal2);
      }
      put(p, g, -18, 1, 0, 0, 0.25, false);
      for (let x = -17; x <= 17; x += 7.5) p.box(Math.round(x), 0, 0, Math.round(x), 1, 0, M.stone2);
      p.box(-24, 0, -3, -18, 2, 3, M.stone2).box(-23, 1, -2, -19, 2, 2, M.water).box(-19, 3, -1, -18, 4, 0, M.metal);
    },

    // KTV 舞台
    stage(p) {
      p.box(-14, 0, -9, 13, 2, 7, M.wood3).box(-14, 2, -9, 13, 2, 7, (x, y, z) => (z % 2 ? M.plank2 : M.plank));
      p.box(-4, 0, 8, 3, 0, 9, M.wood2).box(-4, 1, 8, 3, 1, 8, M.wood2);
      for (let x = -13; x <= 12; x += 3) p.set(x, 1, 8, M.lamp);
      p.box(-13, 3, -9, 12, 17, -8, M.night2).box(-11, 5, -8, 10, 15, -8, M.black);
      for (const x of [-15, 14]) p.box(x, 0, -8, x, 21, -8, M.metal2).box(x, 0, 5, x, 21, 5, M.metal2).box(x, 21, -8, x, 21, 5, M.metal2);
      p.box(-15, 21, 5, 14, 21, 5, M.metal).box(-15, 21, -8, 14, 21, -8, M.metal);
      [[-11, M.spotPink, [1, 0.2, 0.5]], [-5, M.spotCyan, [0.15, 0.7, 1]], [1, M.spotGold, [1, 0.65, 0.15]], [7, M.spotPink, [1, 0.2, 0.5]], [12, M.spotCyan, [0.15, 0.7, 1]]].forEach(([x, m, c]) => {
        p.box(x - 1, 19, 4, x, 20, 6, M.black).box(x - 1, 18, 4, x, 18, 5, m);
        light(p, x, 13, 3, 3.6, 21, c);
      });
      light(p, 0, 10, -3, 2.4, 18, [0.5, 0.6, 1]);
      put(p, PROPS.speaker(), -11.6, 3, 1, 0.35, 0.28, false);
      put(p, PROPS.speaker(), 11.6, 3, 1, -0.35, 0.28, false);
      put(p, PROPS.mic(), 0.5, 3, 4, 0, 0.26, false);
      for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) p.box(-8 + i * 3, -1, 11 + j * 3, -6 + i * 3, -1, 13 + j * 3, [M.tileP, M.tileC, M.tileG][(i + j) % 3]);
    },

    // 紅磚鐘樓（顯示真的台灣時間）、台灣的綠紅郵筒、兩面日曆
    post(p) {
      const t = p.at(-9, 0, -4);
      t.box(-5, 0, -5, 5, 1, 5, M.stone2).box(-4, 2, -4, 4, 25, 4, (x, y, z) => (y % 6 === 1 ? M.cream : bricks(x, y, z)));
      for (const y of [9]) t.box(-1, y, 4, 1, y + 3, 4, M.window).box(-1, y, -4, 1, y + 3, -4, M.window).box(4, y, -1, 4, y + 3, 1, M.window);
      t.box(-1, 2, 4, 1, 5, 4, M.wood3);
      t.box(-5, 17, -5, 5, 24, 5, M.cream).box(-5, 18, 5, 5, 23, 5, M.black).box(-5, 25, -5, 5, 25, 5, M.stone2);
      hipRoof(t, 6, 26, 6, M.green, M.green2, { step: 1 });
      t.box(0, 32, 0, 0, 35, 0, M.gold);
      light(t, 0, 10, 8, 1.8, 15);
      light(t, 0, 20, 9, 2, 16, [1, 0.8, 0.55]);
      put(p, PROPS.mailbox(M.green, M.green2), 3, 0, 5.5, -0.12, 0.3);
      put(p, PROPS.mailbox(M.red, M.red2), 8.8, 0, 5.5, -0.12, 0.3);
      put(p, PROPS.padlock(), 9.2, 0, 9.4, -0.3, 0.3);
      for (const x of [3, 13]) {
        const c = p.at(x, 0, -6);
        c.box(-3, 0, 0, -3, 3, 0, M.wood3).box(3, 0, 0, 3, 3, 0, M.wood3).box(-4, 3, 0, 4, 11, 0, M.wood).box(-4, 12, -1, 4, 12, 1, M.wood3);
      }
      paperLantern(p.at(-14, 0, 6), 1);
      light(p, 9, 7, -2, 1.8, 16, [1, 0.75, 0.45]);
    },

    // 市集：K 線牆、兩個攤位，還有放後量子密碼的保險庫
    market(p) {
      p.box(-12, 0, -8, -11, 10, -8, M.wood3).box(11, 0, -8, 12, 10, -8, M.wood3).box(-14, 10, -9, 14, 25, -8, M.char).box(-15, 26, -10, 15, 26, -7, M.wood3).box(-15, 9, -9, 15, 9, -7, M.wood3);
      for (const y of [13, 17, 21]) p.box(-14, y, -8, 14, y, -8, M.slate2);
      // [開, 高, 低, 收]：台股紅漲綠跌
      const k = [[5, 7, 4, 6], [6, 8, 6, 8], [8, 9, 6, 7], [7, 7, 4, 5], [5, 6, 4, 6], [6, 9, 6, 9], [9, 11, 8, 10], [10, 10, 7, 8], [8, 12, 8, 11], [11, 13, 10, 13], [13, 14, 11, 12], [12, 15, 12, 15]];
      k.forEach(([o, hi, lo, c], i) => {
        const m = c >= o ? M.redBare : M.green;
        const x = -13 + i * 2 + (i > 5 ? 1 : 0);
        p.box(x, lo + 8, -7, x, hi + 8, -7, m).box(x, Math.min(o, c) + 8, -7, x + 1, Math.max(o, c) + 8, -6, m);
      });
      for (const x of [-10, 0, 10]) light(p, x, 18, -3, 2.4, 18, [1, 0.75, 0.5]);
      for (const [x, a, b] of [[-9, M.red, M.white], [2, M.blue, M.white]]) {
        const s = p.at(x, 0, 2);
        for (const [i, j] of [[-5, -3], [4, -3], [-5, 3], [4, 3]]) s.box(i, 0, j, i, 8, j, M.wood3);
        s.box(-5, 0, 2, 4, 3, 3, M.wood).box(-5, 3, 1, 4, 3, 3, M.wood2);
        for (let z = -4; z <= 5; z++) s.box(-6, 10 - Math.floor((z + 4) / 3), z, 5, 10 - Math.floor((z + 4) / 3), z, (q) => ((q + 60) % 4 < 2 ? a : b));
        s.set(0, 7, 0, M.lamp).set(0, 8, 0, M.black);
        light(s, 0, 6, 1, 2.6, 16);
      }
      put(p, PROPS.crate(M.orange, M.orange2), -11.5, 4, 4, 0, 0.26, false);
      put(p, PROPS.crate(M.leafy, M.leafy2), -7, 4, 4, 0, 0.26, false);
      put(p, PROPS.crate(M.red, M.yarn2), -9.5, 0, 7, 0.2, 0.26);
      put(p, PROPS.coins(), 0, 4, 4, 0.2, 0.28, false);
      put(p, PROPS.coins(), 4, 4, 3.8, 1.8, 0.28, false);
      put(p, PROPS.vault(), 12.5, 0, 3.5, -0.35, 0.27);
      light(p, 11, 4, 8, 1.6, 12, [0.15, 0.8, 0.8]);
    },

    // 三層塔：三部 Rust 課，一層一部
    pagoda(p) {
      p.box(-10, 0, -10, 10, 0, 10, M.stone2).box(-9, 1, -9, 9, 1, 9, M.stone);
      p.box(-3, 0, 11, 3, 0, 11, M.stone2);
      let y = 2;
      [[7, 7, 11], [6, 6, 10], [5, 6, 9]].forEach(([h, tall, eave], i) => {
        p.box(-h, y, -h, h, y + tall - 1, h, M.plaster);
        for (const x of [-h, h]) for (const z of [-h, h]) p.box(x, y, z, x, y + tall - 1, z, M.red);
        for (const x of [-h + 4, h - 4]) for (const s of [-1, 1]) p.box(x, y, s * h, x, y + tall - 1, s * h, M.red).box(s * h, y, x, s * h, y + tall - 1, x, M.red);
        p.walls(-h, y + tall - 1, -h, h, y + tall - 1, h, M.red);
        for (const s of [-1, 1]) {
          p.box(-1, y + 1, s * h, 1, y + tall - 3, s * h, i ? M.window : M.wood3).box(s * h, y + 1, -1, s * h, y + tall - 3, 1, M.window);
          if (h > 5) for (const x of [-h + 2, h - 2]) p.box(x, y + 2, s * h, x, y + tall - 3, s * h, M.window);
        }
        light(p, 0, y + 3, h + 3, 2.4, 16);
        light(p, h + 3, y + 3, 0, 1.4, 13);
        light(p, -h - 3, y + 3, 0, 1.4, 13);
        y += tall;
        p.walls(-h - 2, y, -h - 2, h + 2, y, h + 2, M.red2);
        hipRoof(p, eave, y + 1, 3, M.slate, M.slate2, { lift: 2 });
        for (const x of [-eave, eave]) for (const z of [-eave, eave]) p.set(x, y, z, M.gold);
        p.box(-h + 1, y + 1, -h + 1, h - 1, y + 3, h - 1, M.slate2);
        y += 4;
      });
      hipRoof(p, 6, y, 6, M.slate, M.slate3, { step: 1 });
      p.box(0, y + 5, 0, 0, y + 13, 0, M.gold).box(-1, y + 7, -1, 1, y + 7, 1, M.gold).box(-1, y + 9, -1, 1, y + 9, 1, M.gold);
      for (const x of [-9, 9]) stoneLantern(p.at(x, 0, 12));
    },

    // 紅磚厝：燕尾脊、紅瓦。院子裡有黑板（擦黑板的機器人在 actors.js）
    home(p) {
      p.box(-15, -1, -1, 15, -1, 11, (x, y, z) => ((x + z) & 1 ? M.path2 : pick(M.path, M.path3)(x, y, z)));
      p.box(-13, 0, -9, 13, 1, -1, M.stone2).box(-13, 2, -9, 13, 9, -1, bricks);
      p.box(-13, 2, -1, 13, 2, -1, M.cream).box(-13, 9, -1, 13, 9, -1, M.cream);
      for (const x of [-13, -5, 5, 13]) p.box(x, 2, -1, x, 9, -1, M.cream);
      p.box(-2, 1, -1, 2, 7, -1, M.wood3).box(-1, 1, -1, 1, 6, -1, M.red2).set(1, 4, 0, M.gold);
      for (const x of [-9, 9]) p.box(x - 2, 4, -1, x + 2, 7, -1, M.cream).box(x - 1, 4, -1, x + 1, 7, -1, M.window).box(x, 4, -1, x, 7, -1, M.wood3);
      for (let k = 0; k <= 5; k++) {
        const tiles = (x) => (x & 1 ? M.tile : M.tile2);
        p.box(-15, 10 + k, -11 + k, 15, 10 + k, -11 + k, tiles).box(-15, 10 + k, 1 - k, 15, 10 + k, 1 - k, tiles);
        p.box(-13, 10 + k, -10 + k, 13, 10 + k, -k, k < 5 ? bricks : tiles);
      }
      for (let x = -17; x <= 17; x++) {
        const lift = Math.round(Math.max(0, Math.abs(x) - 9) ** 1.7 / 7);
        p.box(x, 15 + lift, -5, x, 16 + lift, -5, M.cream).set(x, 17 + lift, -5, M.tile);
      }
      for (const x of [-4, 4]) { p.box(x, 7, 0, x, 8, 0, M.lampRed); light(p, x, 6, 2, 2.4, 17, [1, 0.42, 0.16]); }
      light(p, -9, 5, 3, 1.8, 14);
      light(p, 9, 5, 3, 1.8, 14);
      put(p, PROPS.pot(), -13.4, 0, 2, 0, 0.3);
      put(p, PROPS.pot(), 13.6, 0, 2, 1, 0.3);
      put(p, PROPS.blackboard(), -10.5, 0, 6.6, 0.42, 0.25);
      put(p, PROPS.robot(), 9.5, 0, 6.5, -0.5, 0.27);
      put(p, PROPS.bench(), 14, 0, 9, -1.2, 0.25);
    },

    // 伸出島外的平台，看得到整片天空
    deck(p) {
      p.box(-15, -1, -6, 12, -1, 6, (x, y, z) => (z % 3 === 0 ? M.plank2 : M.plank));
      p.box(-15, -2, -5, 12, -2, -5, M.wood3).box(-15, -2, 5, 12, -2, 5, M.wood3);
      for (const x of [-14, -7]) for (const z of [-5, 5]) p.line([[x, -3, z], [x + 9, -12, z]], M.wood3);
      for (let x = -15; x <= 9; x += 6) for (const z of [-6, 6]) p.box(x, 0, z, x, 3, z, M.wood3);
      for (const z of [-6, 6]) p.box(-15, 3, z, 9, 3, z, M.wood2);
      for (const z of [-6, 6]) {
        p.box(-15, 0, z, -15, 5, z, M.wood3).box(-16, 6, z - 1, -14, 8, z + 1, M.lamp).box(-16, 9, z - 1, -14, 9, z + 1, M.wood3);
        light(p, -15, 7, z, 2.8, 20);
      }
      put(p, PROPS.me(), -11.5, 0, 0.6, -Math.PI / 2, 0.22);
    },
  };
  for (const id of Object.keys(build)) own(id, () => build[id](at(id)));

  /* ── 步道、拱橋、獎項石燈籠 ─────────────────────────────────────────────────────── */
  const marks = [];
  const route = smoothRoute(marks);
  for (const [x, z] of route) {
    for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
      const cx = Math.round(x) + dx;
      const cz = Math.round(z) + dz;
      if (Math.hypot(cx - x, cz - z) > 1.7 + noise(cx * 0.4, cz * 0.4, 17) * 1.1) continue;
      const h = ground(cx, cz);
      if (g.get(cx, h - 1, cz) === M.grass) g.set(cx, h - 1, cz, hash(cx, cz, 3) < 0.09 ? M.grass : paving(cx, h, cz));
    }
  }
  own('bridge', () => { for (let x = 28; x <= 45; x++) {
    const t = (x - 28) / 17;
    const y = Math.round(Math.sin(t * Math.PI) * 3.2);
    const z0 = Math.round(promenade(x)) - 2;
    pen.box(x, y - 1, z0, x, y - 1, z0 + 4, x % 2 ? M.plank : M.plank2);
    for (const z of [z0 - 1, z0 + 5]) {
      pen.box(x, y - 1, z, x, y, z, M.red2);
      pen.set(x, y + 3, z, M.red);
      if (x % 4 === 0) pen.box(x, y, z, x, y + 4, z, M.red).set(x, y + 5, z, M.gold);
    }
  } });
  AWARD_SPOTS.forEach(([x, z], i) => own('awards', () => stoneLantern(pen.at(x, ground(x, z), z), AWARDS[i], i)));

  /* ── 樹、草叢、花 ───────────────────────────────────────────────────────────────── */
  TREES.forEach(([x, z, species, size], i) => own('tree', () => tree(x, z, { species, size, seed: i + 1 })));
  PINES.forEach(([x, z, size], i) => own('tree', () => pine(x, z, size, i + 1)));
  BAMBOO.forEach(([x, z, n], i) => own('tree', () => bamboo(x, z, n, i + 1)));
  const r = random(20261222);
  const free = (x, z, room = 1) => {
    if (rim(x, z) > 0.94 || shore(x, z) < 1.5) return false;
    const h = ground(x, z);
    for (let dx = -room; dx <= room; dx++) for (let dz = -room; dz <= room; dz++) {
      if (ground(x + dx, z + dz) !== h || g.get(x + dx, h - 1, z + dz) !== M.grass || g.get(x + dx, h, z + dz)) return false;
    }
    return true;
  };
  for (let i = 0; i < 900; i++) {
    const x = Math.round((r() - 0.5) * 196);
    const z = Math.round((r() - 0.5) * 146);
    const kind = r();
    if (kind < 0.05 && free(x, z, 2)) bush(x, z, 1.8 + r() * 1.2, i);
    else if (kind < 0.075 && free(x, z, 2)) boulder(x, z, 1.4 + r() * 1.6, i);
    else if (kind < 0.8 && free(x, z)) {
      const grid = kind < 0.62 ? PROPS.tuft() : PROPS.flower([M.pink, M.gold, M.white, M.yarn2][Math.floor(r() * 4)]);
      props.push({ grid, snow: false, place: { scale: 0.25, x: x + r(), y: ground(x, z), z: z + r(), yaw: r() * 6 } });
    }
  }

  // 每個東西的範圍：[x0, x1, y0, y1, z0, z1]
  objects.forEach((o) => (o.box = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity]));
  for (let i = 0; i < g.data.length; i++) {
    const o = objects[g.owner[i] - 1];
    if (!o) continue;
    const c = i % g.layer;
    [(c % g.nx) - g.ox, Math.floor(i / g.layer) - g.oy, Math.floor(c / g.nx) - g.oz].forEach((v, k) => {
      o.box[k * 2] = Math.min(o.box[k * 2], v);
      o.box[k * 2 + 1] = Math.max(o.box[k * 2 + 1], v + 1);
    });
  }
  return { grid: g, emitters, props, route, marks, objects };
}

/* ── 位置表 ───────────────────────────────────────────────────────────────────────── */
/** 前面那條燈籠步道：z 跟著島的邊緣彎 */
export const promenade = (x) => 57 - ((x - 4) / 62) ** 2 * 11;
const AWARD_SPOTS = Array.from({ length: 12 }, (_, i) => {
  let x = Math.round(60 - i * 8.6);
  if (x > 26 && x < 47) x += x > 36 ? 3 : -2; // 避開拱橋
  return [x, Math.round(promenade(x)) + 4];
});
/** 會變色的樹：[x, z, 樹種, 大小] */
const TREES = [
  [-40, 12, 0, 1.15], [-84, 14, 0, 1], [-44, -36, 0, 1], [-12, -24, 0, 0.9], [32, -14, 0, 0.95], [26, 26, 0, 1.1], [44, 26, 0, 0.9], [86, 14, 0, 1],
  [-78, 36, 1, 0.95], [-34, 22, 1, 0.9], [36, -47, 1, 0.7], [60, -14, 1, 0.9], [14, 44, 1, 0.9], [-50, 56, 1, 0.85],
  [-86, -30, 2, 0.9], [-58, -46, 2, 1.05], [76, -34, 2, 1], [90, -18, 2, 0.8], [-32, 42, 2, 0.8], [80, 40, 2, 0.8],
];
const PINES = [[-66, -40, 1], [-50, -54, 0.9], [-16, -44, 0.85], [70, -52, 0.8], [84, 26, 0.95], [-90, 2, 0.9], [-70, 52, 0.8]];
const BAMBOO = [[82, 32, 16], [66, 12, 12], [-52, -34, 10], [-88, -10, 10]];

/** 貓走的路：照 WALK 的點繞成平滑的曲線，每半格取一點 */
export function smoothRoute(marks = []) {
  const out = [];
  const P = WALK.points;
  for (let i = 0; i < P.length - 1; i++) {
    const [a, b, c, d] = [P[Math.max(0, i - 1)], P[i], P[i + 1], P[Math.min(P.length - 1, i + 2)]];
    const n = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) * 2));
    marks.push(out.length);
    for (let s = 0; s < n; s++) {
      const t = s / n;
      out.push([0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t)));
    }
  }
  marks.push(out.length);
  out.push(P[P.length - 1].slice(0, 2));
  return out;
}

/** 蓋好整座花園，回傳可以直接丟給顯示卡的資料 */
export function buildWorld() {
  const w = world();
  const g = w.grid;
  const out = newMesh(90000);
  meshGrid(g, out);
  for (const { grid, place, snow, tag } of w.props) meshGrid(grid, out, place, snow, tag);

  // 路上每一點的高度：找最接近前一點的地面，再稍微磨平
  let y = 0;
  const solid = (x, h, z) => {
    const m = g.get(x, h, z);
    return m !== 0 && m !== M.water;
  };
  const heights = w.route.map(([x, z]) => {
    const [ix, iz] = [Math.floor(x), Math.floor(z)];
    let best = null;
    for (let h = Math.round(y) + 3; h >= y - 4; h--) {
      if (!solid(ix, h, iz) && solid(ix, h - 1, iz)) {
        best = h;
        break;
      }
    }
    return (y = best ?? y);
  });
  const route = new Float32Array(w.route.length * 3);
  w.route.forEach(([x, z], i) => {
    let sum = 0;
    let n = 0;
    for (let k = Math.max(0, i - 2); k <= Math.min(heights.length - 1, i + 2); k++) {
      sum += heights[k];
      n++;
    }
    route.set([x, sum / n, z], i * 3);
  });

  const mesh = finishMesh(out);
  return { mesh, groups: groupQuads(mesh.solid), light: bakeLight(g, w.emitters), route, marks: w.marks, objects: w.objects };
}
