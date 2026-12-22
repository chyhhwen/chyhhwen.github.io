// 花園裡會動的東西：帶路的貓、棋盤上的對局、分子、水柱、舞台、紙飛機、螃蟹、擦黑板的機器人。
import {
  BufferGeometry, BufferAttribute, Mesh, Group, BoxGeometry, CylinderGeometry, Color, Vector3,
} from '../../vendor/three/three.webgpu.js';
import { uniform } from '../../vendor/three/three.tsl.js';
import { U, blockMaterial, flowMaterial, beamMaterial } from './materials.js';
import { makeScreens, eraserAt } from './screens.js';
import { STOPS, WALK } from './places.js';

export function geometry(d) {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(d.position, 3));
  g.setAttribute('normal', new BufferAttribute(d.normal, 4, true));
  g.setAttribute('color', new BufferAttribute(d.color, 4, true));
  g.setAttribute('info', new BufferAttribute(d.info, 4, true));
  g.setIndex(new BufferAttribute(d.index, 1));
  return g;
}

const ease = (t) => t * t * (3 - 2 * t);
const turnTo = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

// 1858 年巴黎歌劇院的那盤棋（Morphy 對 Karl 公爵和 Isouard 伯爵），17 步將死
const GAME = 'e2e4 e7e5 g1f3 d7d6 d2d4 c8g4 d4e5 g4f3 d1f3 d6e5 f1c4 g8f6 f3b3 d8e7 b1c3 c7c6 c1g5 b7b5 c3b5 c6b5 c4b5 b8d7 e1c1 a8d8 d1d7 d8d7 h1d1 e7e6 b5d7 f6d7 b3b8 d7b8 d1d8'.split(' ');

export function makeActors({ scene, cast, volume, route, marks }) {
  const parts = []; // [屬於哪個地方, 物件]：建築散掉的時候，上面的東西也要藏起來
  const material = blockMaterial(volume, { moving: true });
  const geo = (d) => (d.geo ??= geometry(d));
  const make = (d, parent = scene) => {
    const m = new Mesh(geo(d), material);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const at = (m, x, y, z, yaw = 0) => {
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    return m;
  };
  const updates = []; // [在哪一站附近才需要動, 函式(t, dt)]

  /* ── 一隻貓：好幾個姿勢疊在一起，一次只顯示一個 ─────────────────────────────────── */
  const makeCat = (name, x = 0, y = 0, z = 0, yaw = 0) => {
    const c = cast[name];
    const group = at(new Group(), x, y, z, yaw);
    const poses = [...c.walk, ...c.sit, c.loaf].map((d) => make(d, group));
    const show = (i) => poses.forEach((p, k) => (p.visible = k === i));
    show(4);
    scene.add(group);
    return { group, show };
  };
  const WALKING = 0;
  const SITTING = 4;
  const LOAF = 6;

  /* ── 帶路的貓 ───────────────────────────────────────────────────────────────────── */
  const lead = makeCat('grey');
  const N = route.length / 3;
  const stopMark = STOPS.map((s) => marks[WALK.at[s.id]]);
  const point = (s, out) => {
    const i = Math.min(N - 2, Math.max(0, Math.floor(s)));
    const f = Math.min(1, Math.max(0, s - i));
    return out.set(...[0, 1, 2].map((k) => route[i * 3 + k] + (route[i * 3 + 3 + k] - route[i * 3 + k]) * f));
  };
  const catAt = { s: stopMark[0], yaw: -0.5, moved: 0, rest: 1, hop: 0 };
  const here = new Vector3();
  const ahead = new Vector3();
  const updateLead = (t, dt, view, camera) => {
    const i = Math.min(STOPS.length - 1, Math.floor(view));
    const j = Math.min(STOPS.length - 1, i + 1);
    const goal = stopMark[i] + (stopMark[j] - stopMark[i]) * ease(view - i);
    let gap = goal - catAt.s;
    if (Math.abs(gap) > 260) {
      catAt.s = goal - Math.sign(gap) * 90; // 一口氣捲太遠就抄近路
      gap = goal - catAt.s;
    }
    const step = Math.sign(gap) * Math.min(Math.abs(gap), Math.min(150, 16 + Math.abs(gap) * 1.6) * dt);
    catAt.s += step;
    point(catAt.s, here);
    lead.group.position.copy(here);
    const moving = Math.abs(gap) > 0.6;
    catAt.rest = moving ? 0 : catAt.rest + dt;
    if (moving) {
      point(catAt.s + Math.sign(gap) * 3, ahead);
      if (ahead.distanceToSquared(here) > 0.01) catAt.yaw = turnTo(catAt.yaw, Math.atan2(-(ahead.z - here.z), ahead.x - here.x), Math.min(1, dt * 10));
      catAt.moved += Math.abs(step);
      lead.show(WALKING + (Math.floor(catAt.moved / 2.6) % 4));
    } else {
      // 停下來就坐好，看著你
      const face = Math.atan2(-(camera.position.z - here.z), camera.position.x - here.x);
      catAt.yaw = turnTo(catAt.yaw, face, Math.min(1, dt * 4));
      if (catAt.rest > 0.25) lead.show(SITTING + (Math.sin(t * 1.9) > 0.985 || Math.sin(t * 0.7) > 0.998 ? 1 : 0));
    }
    catAt.hop = Math.max(0, catAt.hop - dt * 2.2);
    lead.group.position.y += Math.abs(Math.sin(catAt.hop * Math.PI)) * 3;
    lead.group.rotation.y = catAt.yaw;
  };

  /* ── 其他的貓：各自待在喜歡的地方 ───────────────────────────────────────────────── */
  makeCat('cream', -5, 43, -60, -1.2).show(LOAF);
  const lookout = makeCat('orange', 34, 43, -60, -1.7);
  const napping = makeCat('orange', -12.4, 5.4, -5.4, -1.9);
  napping.show(LOAF);
  const boxed = makeCat('tuxedo', -31.4, 0.5, -5.2, -1.2);
  const band = [['orange', 50, -36, -1.75], ['tuxedo', 57.5, -37.5, -1.57], ['cream', 65, -36, -1.35]].map(([n, x, z, yaw]) => makeCat(n, x, 5, z, yaw));
  updates.push([null, (t) => {
    lookout.show(SITTING + (Math.sin(t * 1.3 + 2) > 0.98 ? 1 : 0));
    boxed.show(SITTING + (Math.sin(t * 1.1 + 4) > 0.98 ? 1 : 0));
  }]);
  parts.push(['yarn', napping.group], ['yarn', boxed.group], ...band.map((c) => ['stage', c.group]));
  updates.push(['ktv', (t) => band.forEach((c, i) => {
    const beat = (t * 2.1 + i * 0.5) % 1;
    c.group.position.y = 5 + Math.abs(Math.sin(beat * Math.PI)) * 1.1;
    c.group.rotation.z = Math.sin(t * 6.6 + i * 2) * 0.09;
    c.show(SITTING + (beat < 0.3 ? 1 : 0));
  })]);

  /* ── 棋盤 ───────────────────────────────────────────────────────────────────────── */
  const square = (sq, out) => out.set(-80 + (sq.charCodeAt(0) - 97) * 4, 2, -28 + (8 - sq[1]) * 4);
  const back = 'rnbqkbnr';
  const men = [];
  for (let f = 0; f < 8; f++) {
    const file = String.fromCharCode(97 + f);
    for (const [side, r, k] of [['w', 1, back[f]], ['w', 2, 'p'], ['b', 8, back[f]], ['b', 7, 'p']]) {
      const m = make(cast.chess[side + k]);
      m.rotation.y = side === 'w' ? Math.PI : 0;
      parts.push(['chess', m]);
      men.push({ m, home: file + r, sq: file + r, gone: 0, from: null, start: 0 });
    }
  }
  const game = { move: -1, next: 1.5, over: 0 };
  const A = new Vector3();
  const B = new Vector3();
  updates.push(['chess', (t, dt) => {
    game.next -= dt;
    if (game.next <= 0) {
      if (++game.move >= GAME.length) {
        game.move = -1;
        men.forEach((p) => Object.assign(p, { sq: p.home, gone: 0, from: null }));
        game.next = 1.6;
      } else {
        const mv = GAME[game.move];
        const [from, to] = [mv.slice(0, 2), mv.slice(2)];
        const taken = men.find((p) => p.sq === to);
        if (taken) Object.assign(taken, { sq: null, gone: 0.001, last: to });
        const go = (a, b) => { const p = men.find((q) => q.sq === a); if (p) Object.assign(p, { sq: b, from: a, start: t }); };
        go(from, to);
        if (mv === 'e1c1') go('a1', 'd1'); // 王車易位
        game.next = game.move === GAME.length - 1 ? 6 : 1.45;
      }
    }
    for (const p of men) {
      if (p.gone) {
        p.gone = Math.min(1, p.gone + dt * 2.4);
        square(p.last, p.m.position);
        const k = Math.max(0, p.gone - 0.45) / 0.55;
        p.m.scale.setScalar(Math.max(0.001, 1 - k));
        p.m.position.y += k * 3;
        p.m.visible = p.gone < 1;
        continue;
      }
      p.m.visible = true;
      p.m.scale.setScalar(1);
      if (!p.sq) continue;
      square(p.sq, B);
      const k = p.from ? Math.min(1, (t - p.start) / 0.62) : 1;
      if (k < 1) {
        square(p.from, A);
        p.m.position.lerpVectors(A, B, ease(k));
        p.m.position.y += Math.sin(k * Math.PI) * 4.2;
      } else {
        p.m.position.copy(B);
        p.from = null;
      }
    }
  }]);

  /* ── VOXEL 的草地方塊、咖啡因分子 ───────────────────────────────────────────────── */
  const block = at(make(cast.block), -57, 13, 37);
  parts.push(['field', block]);
  updates.push([null, (t) => { block.rotation.y = t * 0.45; block.position.y = 13 + Math.sin(t * 1.1) * 0.7; }]);
  const molecule = at(make(cast.molecule), 2, 7.6, -42);
  parts.push(['glass', molecule]);
  updates.push([null, (t) => { molecule.rotation.set(Math.sin(t * 0.4) * 0.3, Math.sin(t * 0.5) * 0.95 - 0.15, 0); }]);

  /* ── 玻璃管裡的水：流動有阻力，越往下游水柱越低；流量大小慢慢變，五根一起動 ─────────── */
  const flow = flowMaterial(7);
  const water = (w, h, d) => {
    const m = new Mesh(new BoxGeometry(w, h, d), flow);
    scene.add(m);
    return m;
  };
  const main = at(water(37, 1.5, 1.5), 20.7, 4, -26);
  const columns = [15, 45, 75, 105, 135].map((x) => at(water(0.85, 1, 0.85), 2 + x * 0.25, 5, -26));
  parts.push(...[main, ...columns].map((m) => ['pipes', m]));
  updates.push(['chem', (t) => {
    const q = 0.72 + 0.28 * Math.sin(t * 0.55);
    columns.forEach((m, i) => {
      const h = 9.2 - q * q * (1.1 + (4 - i) * 1.62) + Math.sin(t * 5 + i) * 0.04;
      m.scale.y = h;
      m.position.y = 4.6 + h / 2;
    });
  }]);

  /* ── 舞台光束 ───────────────────────────────────────────────────────────────────── */
  const beams = [[46, '#ff6fae'], [52, '#5fd8ff'], [58, '#ffd34d'], [64, '#ff6fae'], [69, '#5fd8ff']].map(([x, c], i) => {
    const g = new CylinderGeometry(0.5, 3.6, 17, 12, 1, true);
    g.translate(0, -8.5, 0);
    const m = new Mesh(g, beamMaterial(uniform(new Color(c))));
    m.position.set(x, 20.5, -35);
    m.renderOrder = 1e4 + 3;
    scene.add(m);
    parts.push(['stage', m]);
    return { m, i };
  });
  updates.push(['ktv', (t) => beams.forEach(({ m, i }) => m.rotation.set(0.22 + Math.sin(t * 0.9 + i * 1.7) * 0.2, 0, Math.sin(t * 0.7 + i * 2.1) * 0.34))]);

  /* ── 紙飛機：從 Google 日曆飛到 Outlook ─────────────────────────────────────────── */
  const planes = [0, 1, 2].map(() => make(cast.plane));
  parts.push(...planes.map((m) => ['post', m]));
  updates.push(['post', (t) => planes.forEach((m, i) => {
    const k = ((t / 2.4 + i / 3) % 1 + 1) % 1;
    m.position.set(81 + k * 10.5, 9 + Math.sin(k * Math.PI) * 5.5, -9 + Math.sin(k * Math.PI) * 3.5);
    m.rotation.set(0, -Math.cos(k * Math.PI) * 0.3, Math.cos(k * Math.PI) * 0.75);
    m.scale.setScalar(Math.min(1, Math.min(k, 1 - k) * 9) + 0.001);
  })]);

  /* ── 螃蟹在塔前面橫著走 ─────────────────────────────────────────────────────────── */
  const crabs = cast.crab.map((d) => make(d));
  updates.push(['rust', (t) => {
    const x = 66 + Math.sin(t * 0.42) * 6.6;
    const f = Math.floor(t * 5) % 2;
    crabs.forEach((m, i) => { m.visible = i === f; at(m, x, 3, 36.4); });
  }]);

  /* ── 黑板和機器人 ───────────────────────────────────────────────────────────────── */
  const board = at(new Group(), -20.5, 0, 39.6, 0.42);
  scene.add(board);
  parts.push(['home', board]);
  const eraser = make(cast.eraser, board);
  updates.push(['about', (t) => {
    const e = eraserAt(t);
    eraser.position.set(-4.4 + e.x * 8.8, 8.1 - e.row * 2, 0.8);
  }]);
  const screens = makeScreens(scene, board, parts);

  /* ── 摸貓 ───────────────────────────────────────────────────────────────────────── */
  const pet = () => { catAt.hop = 1; };

  let ran = false;
  /** gone(site)：那個地方是不是散掉了 */
  const update = (t, dt, view, camera, sky, gone) => {
    // 開場：地都長好了，會動的東西才蹦出來（稍微超過一點再彈回來）
    const k = Math.min(1, Math.max(0, (U.build.value - 0.8) / 0.2)) - 1;
    U.pop.value = Math.max(0.001, 1 + 2.7 * k ** 3 + 1.7 * k * k);
    const ready = k > -1;
    const near = (id) => id === null || Math.abs(STOPS.findIndex((s) => s.id === id) - view) < 1.1 || view < 0.6;
    for (const [id, fn] of updates) if (!ran || near(id)) fn(t, dt);
    for (const [site, m] of parts) if (site !== 'chess') m.visible = ready && !gone(site);
      else if (gone(site)) m.visible = false;
    updateLead(t, dt, view, camera);
    screens(t, sky, near);
    ran = true;
  };
  /** 貓直接到位，不用走過去 */
  const settle = (view) => {
    const i = Math.min(STOPS.length - 1, Math.floor(view));
    catAt.s = stopMark[i] + (stopMark[Math.min(STOPS.length - 1, i + 1)] - stopMark[i]) * ease(view - i);
    catAt.rest = 1;
  };
  return { update, pet, settle, cat: lead.group };
}
