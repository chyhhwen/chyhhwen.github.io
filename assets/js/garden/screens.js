// 花園裡用 2D canvas 畫的面：毛球貓的螢幕、KTV 的歌詞、鐘樓的時間、兩面日曆、黑板。
// 每一面自己一張小 canvas，一個點就是畫面上一格像素，所以跟方塊的顆粒一樣大。
import { CanvasTexture, NearestFilter, LinearFilter, SRGBColorSpace, PlaneGeometry, Mesh } from '../../vendor/three/three.webgpu.js';
import { screenMaterial } from './materials.js';

const DIGITS = { 0: '757', 1: '262', 2: '617', 3: '717', 4: '571', 5: '747', 6: '757', 7: '711', 8: '757', 9: '757' };
const GLYPHS = {
  0: ['###', '#.#', '#.#', '#.#', '###'], 1: ['.#.', '##.', '.#.', '.#.', '###'], 2: ['###', '..#', '###', '#..', '###'], 3: ['###', '..#', '###', '..#', '###'], 4: ['#.#', '#.#', '###', '..#', '..#'],
  5: ['###', '#..', '###', '..#', '###'], 6: ['###', '#..', '###', '#.#', '###'], 7: ['###', '..#', '..#', '.#.', '.#.'], 8: ['###', '#.#', '###', '#.#', '###'], 9: ['###', '#.#', '###', '..#', '###'],
};

/** 用點陣畫數字；k 是一格幾個點 */
function digits(ctx, text, x, y, k, color) {
  ctx.fillStyle = color;
  for (const ch of text) {
    const g = GLYPHS[ch];
    if (g) g.forEach((row, j) => [...row].forEach((c, i) => c === '#' && ctx.fillRect(x + i * k, y + j * k, k, k)));
    x += (DIGITS[ch] ? 4 : 2) * k;
  }
}
const rects = (ctx, list, x, y, flip = 1) => {
  for (const [a, b, w, h, c] of list) {
    ctx.fillStyle = c;
    ctx.fillRect(flip > 0 ? x + a : x - a - w, y + b, w, h);
  }
};

/** 毛球貓：Yarncat 的走路姿勢（side view），帶外框 */
function yarncat(ctx, x, y, f, flip) {
  const [F, D, W, E, G, P, O] = ['#808a9c', '#5c6577', '#f1eee8', '#262530', '#9fcf6e', '#e79aa5', '#262530'];
  const s = [0, 1, 0, -1][f % 4];
  const sw = f % 2;
  const parts = [[-11, -10, 2, 3], [-12 + sw, -13, 2, 3], [-11 + sw, -15, 2, 2], [-8 + s, -4, 2, 4], [-5 - s, -4, 2, 4], [2 - s, -4, 2, 4], [5 + s, -4, 2, 4], [-10, -10, 16, 6], [4, -15, 8, 7], [4, -17, 2, 2], [9, -17, 2, 2]];
  rects(ctx, parts.flatMap(([a, b, w, h]) => [[a - 1, b, w + 2, h, O], [a, b - 1, w, h + 2, O]]), x, y, flip);
  rects(ctx, parts.map((r) => [...r, F]), x, y, flip);
  rects(ctx, [[-6, -10, 1, 3, D], [-3, -10, 1, 3, D], [0, -10, 1, 2, D], [-7, -5, 11, 1, W], [-8 + s, -1, 2, 1, W], [-5 - s, -1, 2, 1, W], [2 - s, -1, 2, 1, W], [5 + s, -1, 2, 1, W], [8, -11, 4, 3, W], [9, -13, 1, 1, G], [9, -12, 1, 1, E], [11, -11, 1, 1, P], [5, -16, 1, 1, P], [10, -16, 1, 1, P]], x, y, flip);
}

const DRAW = {
  // 桌面：幾個視窗，貓在工作列上來回走
  yarncat(ctx, W, H, t) {
    const sky = ['#79c2ea', '#8fd0ee', '#a9dcef', '#c4e7ee'];
    sky.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(0, (i * H) / 4, W, H / 4 + 1); });
    ctx.fillStyle = '#5da650';
    for (let x = 0; x < W; x++) { const h = Math.round(8 + Math.sin(x * 0.07) * 5 + Math.sin(x * 0.19) * 2); ctx.fillRect(x, H - 9 - h, 1, h); }
    rects(ctx, [[8, 7, 46, 30, '#262530'], [9, 8, 44, 28, '#f6efe0'], [9, 8, 44, 5, '#3d6fb4'], [49, 9, 3, 3, '#e79aa5'], [12, 16, 30, 2, '#808a9c'], [12, 20, 36, 2, '#c4c8d2'], [12, 24, 33, 2, '#c4c8d2'], [12, 28, 20, 2, '#c4c8d2']], 0, 0);
    rects(ctx, [[62, 13, 30, 22, '#262530'], [63, 14, 28, 20, '#2f3447'], [63, 14, 28, 4, '#d8452e'], [66, 21, 12, 1, '#9fcf6e'], [66, 24, 18, 1, '#f0bd1e'], [66, 27, 9, 1, '#5fd8ff']], 0, 0);
    ctx.fillStyle = '#1c2233';
    ctx.fillRect(0, H - 9, W, 9);
    [['#5fd8ff', 4], ['#f0bd1e', 12], ['#d8452e', 20], ['#9fcf6e', 28]].forEach(([c, x]) => { ctx.fillStyle = c; ctx.fillRect(x, H - 7, 5, 5); });
    const now = new Date(Date.now() + 8 * 3600e3);
    digits(ctx, `${String(now.getUTCHours()).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')}`, W - 20, H - 7, 1, '#f6efe0');
    const lap = (W - 36) * 2;
    const s = Math.floor(t * 11) % lap;
    const right = s < lap / 2;
    yarncat(ctx, 18 + (right ? s : lap - s), H - 9, Math.floor(t * 6), right ? 1 : -1);
  },
  // KTV：聲波、跟著唱變色的歌詞
  ktv(ctx, W, H, t) {
    ctx.fillStyle = '#1a1030';
    ctx.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x += 3) {
      const v = Math.abs(Math.sin(x * 0.21 + t * 3.1) * Math.sin(x * 0.083 - t * 2.3));
      const h = Math.round(2 + v * 13);
      ctx.fillStyle = `hsl(${(x * 2.2 + t * 40) % 360} 90% 66%)`;
      ctx.fillRect(x, 13 - (h >> 1), 2, h);
    }
    const line = [...'唱到天亮'];
    ctx.font = '12px "Cubic 11"';
    ctx.textBaseline = 'top';
    const p = (t * 1.6) % (line.length + 3);
    const x0 = Math.round((W - line.length * 13) / 2);
    line.forEach((ch, i) => {
      ctx.fillStyle = i < p ? '#ffd34d' : '#ffffff';
      ctx.fillText(ch, x0 + i * 13, 24);
    });
    ctx.fillStyle = '#54406f';
    ctx.fillRect(10, H - 5, W - 20, 2);
    ctx.fillStyle = '#ff6fae';
    ctx.fillRect(10, H - 5, Math.round((W - 20) * ((t * 0.02) % 1)), 2);
  },
  // 鐘樓：真的台灣時間
  clock(ctx, W, H, t, s) {
    ctx.fillStyle = '#1d1b28';
    ctx.fillRect(0, 0, W, H);
    const h = Math.floor(s.hours) % 24;
    const m = Math.floor((s.hours % 1) * 60);
    digits(ctx, String(h).padStart(2, '0'), 5, 7, 2, '#ffc977');
    digits(ctx, String(m).padStart(2, '0'), 25, 7, 2, '#ffc977');
    if (Math.floor(t * 2) % 2) { ctx.fillStyle = '#ffc977'; ctx.fillRect(21, 9, 2, 2); ctx.fillRect(21, 13, 2, 2); }
  },
  // 左邊是 Google 日曆，右邊是 Outlook：紙飛機飛到，右邊才會多一格
  calendarA(ctx, W, H, t, s) { calendar(ctx, W, H, '#4285f4', s, 9); },
  calendarB(ctx, W, H, t, s) { calendar(ctx, W, H, '#1f6fb8', s, Math.floor(t / 2.4) % 10); },
  // 黑板：寫好字，機器人從左擦到右，再寫一次
  board(ctx, W, H, t) {
    ctx.fillStyle = '#2f5f4c';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#e4ede4';
    ctx.font = '24px "Cubic 11"';
    ctx.textBaseline = 'top';
    ctx.fillText('下課！', 6, 6);
    ctx.fillRect(6, 36, 40, 1);
    for (let i = 0; i < 3; i++) for (let x = 6; x < [62, 48, 56][i]; x++) if ((x * 7 + i * 13) % 11 > 2) ctx.fillRect(x, 42 + i * 6, 1, 2);
    const { x, row, done } = eraserAt(t);
    ctx.fillStyle = '#2f5f4c';
    ctx.fillRect(0, 0, W, row * 20);
    ctx.fillRect(row % 2 ? x * W : 0, row * 20, row % 2 ? W : x * W, 20);
    if (done) ctx.fillRect(0, 0, W, H);
  },
};
function calendar(ctx, W, H, color, s, events) {
  ctx.fillStyle = '#fbfaf5';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, 8);
  digits(ctx, String(s.now.month), 3, 2, 1, '#ffffff');
  const cols = 7;
  const today = s.now.day;
  for (let d = 1; d <= 28; d++) {
    const x = 2 + ((d - 1) % cols) * 4.7;
    const y = 11 + Math.floor((d - 1) / cols) * 5;
    ctx.fillStyle = d === today ? '#d8452e' : '#dfe3ea';
    ctx.fillRect(Math.round(x), y, 3, 3);
  }
  const colors = ['#f0bd1e', '#5da650', '#d8452e', '#3d6fb4'];
  for (let i = 0; i < Math.min(events, 6); i++) {
    ctx.fillStyle = colors[i % 4];
    ctx.fillRect(2 + ((i * 11) % 6) * 5, 11 + ((i * 3) % 4) * 5, 8, 3);
  }
}

/** 機器人擦到哪裡：一排一排來回，擦完停一下 */
export function eraserAt(t) {
  const T = 16;
  const k = (t % T) / T;
  const p = Math.min(1, Math.max(0, (k - 0.3) / 0.45)) * 3;
  const row = Math.min(2, Math.floor(p));
  const f = p >= 3 ? 1 : p % 1;
  return { row, x: row % 2 ? 1 - f : f, done: p >= 3 };
}

/** [名字, canvas 寬高, 左下角 x y z, 寬, 高, 在哪個地方, 會不會自己亮, 一秒畫幾次, 在哪一站附近才畫] */
const SCREENS = [
  ['yarncat', 100, 60, [-34, 5, -12.95], 25, 15, 'yarn', true, 8, 'yarncat'],
  ['ktv', 88, 44, [46, 7, -46.95], 22, 11, 'stage', true, 10, 'ktv'],
  ['clock', 44, 24, [64, 19, -3.95], 11, 6, 'post', true, 2, 'post'],
  ['calendarA', 36, 32, [77, 4, -10.95], 9, 8, 'post', false, 2, 'post'],
  ['calendarB', 36, 32, [87, 4, -10.95], 9, 8, 'post', false, 2, 'post'],
  ['board', 80, 60, null, 10, 6, 'home', false, 12, 'about'],
];

export function makeScreens(scene, blackboard, parts) {
  const list = SCREENS.map(([name, w, h, at, sw, sh, site, glows, fps, stop]) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const map = new CanvasTexture(canvas);
    Object.assign(map, { minFilter: LinearFilter, magFilter: NearestFilter, colorSpace: SRGBColorSpace, generateMipmaps: false });
    const mesh = new Mesh(new PlaneGeometry(sw, sh), screenMaterial(map, !glows));
    if (at) {
      mesh.position.set(at[0] + sw / 2, at[1] + sh / 2, at[2]);
      scene.add(mesh);
      parts.push([site, mesh]);
    } else {
      mesh.position.set(0, 6, 0.77);
      blackboard.add(mesh);
    }
    return { name, ctx, w, h, map, fps, stop, last: -1 };
  });
  return (t, state, near) => {
    for (const s of list) {
      const frame = Math.floor(t * (near(s.stop) ? s.fps : 0.5));
      if (frame === s.last) continue;
      s.last = frame;
      DRAW[s.name](s.ctx, s.w, s.h, t, state);
      s.map.needsUpdate = true;
    }
  };
}
