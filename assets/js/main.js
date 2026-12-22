// 頁面的互動。沒有用任何套件，也不會連到別的網站。
// 3D 花園（garden/）需要的時候才載入；這裡只負責告訴它「看到第幾站」「幾點、什麼季節」。
const root = document.documentElement;
const params = new URLSearchParams(location.search);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const portrait = matchMedia('(max-width: 760px), (max-width: 1000px) and (orientation: portrait)'); // 跟 main.css 一樣
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

/* ── 島上的時間和季節 ───────────────────────────────────────────────────── */
const asked = { ...Sky.asked };
let garden = null;
let sky = Sky.at(asked);

const clockTime = $('[data-clock-time]');
const clockSeason = $('[data-clock-season]');
const hourInput = $('[data-hour]');
const skyNote = $('[data-sky-note]');
const seasonButtons = $$('[data-season-set]');
const hhmm = (h) => `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;

function setSky() {
  sky = Sky.at(asked);
  Sky.paint(sky);
  garden?.setSky(sky);
  const time = hhmm(sky.hours);
  const season = Sky.SEASON_NAMES[sky.season];
  clockTime.textContent = time;
  clockSeason.textContent = `${season}天`;
  if (document.activeElement !== hourInput || asked.hours === undefined) hourInput.value = sky.hours;
  hourInput.setAttribute('aria-valuetext', time);
  seasonButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.seasonSet === sky.season)));
  const live = asked.hours === undefined && asked.season === undefined;
  skyNote.textContent = live ? '跟台灣同步，外面天黑，島上就天黑。' : '現在是你調的時間。';
}
setSky();
setInterval(() => {
  if (!document.hidden) setSky();
}, 20_000);

hourInput.addEventListener('input', () => {
  asked.hours = Number(hourInput.value);
  setSky();
});
seasonButtons.forEach((b) => b.addEventListener('click', () => {
  asked.season = b.dataset.seasonSet;
  setSky();
}));
$('[data-sky-live]').addEventListener('click', () => {
  asked.hours = asked.season = undefined;
  setSky();
});

/* ── 3D 花園 ────────────────────────────────────────────────────────────── */
const canvas = $('[data-garden]');
const fxToggle = $('[data-fx-toggle]');
let loading = null;

const can3D = () => {
  if ('gpu' in navigator) return true;
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
};

function loadGarden() {
  loading ??= (async () => {
    if (!can3D()) throw new Error('這個瀏覽器沒有 WebGPU，也沒有 WebGL 2');
    const [{ mountGarden }] = await Promise.all([
      import('./garden/index.js'),
      document.fonts.load('24px "Cubic 11"', '唱到天亮下課').catch(() => {}), // 舞台和黑板上的字
    ]);
    garden = await mountGarden(canvas, {
      sky,
      forceWebGL: params.has('webgl'),
      highQuality: params.has('hq'),
      onLost(why) {
        setMap(false);
        garden = null;
        usePictures(why);
      },
    });
    garden.setSky(sky);
    garden.onLabels(placeLabels);
    measure();
    garden.jump();
    if (scrollY > innerHeight * 0.5) garden.finishBuild(); // 不是從最上面開始看，就不用等開場
    root.classList.add('garden-ready');
    $('[data-loading]').hidden = true;
    follow();
  })().catch((err) => usePictures(err?.message ?? err));
  return loading;
}
function usePictures(why) {
  console.info('3D 花園開不起來，改放圖片。', why);
  root.classList.remove('garden-ready');
  root.classList.add('no-3d');
  fxToggle.hidden = true;
}

function setFx(on) {
  root.dataset.fx = on ? 'on' : 'off';
  fxToggle.textContent = on ? '關掉 3D' : '打開 3D';
  if (on) loadGarden().then(() => { measure(); follow(); });
  else garden?.setActive(false);
}
setFx(root.dataset.fx === 'on');
fxToggle.addEventListener('click', () => {
  const on = root.dataset.fx !== 'on';
  const near = $$('.stop, .index').find((s) => s.getBoundingClientRect().bottom > innerHeight * 0.4); // 版面高度會變，回到同一段
  setFx(on);
  near?.scrollIntoView({ behavior: 'instant', block: 'start' });
  try {
    localStorage.setItem('chi:3d', on ? 'on' : 'off');
  } catch {
    /* 不能存就算了 */
  }
});

/* ── 捲到哪裡，鏡頭就到哪裡 ─────────────────────────────────────────────── */
const stops = $$('[data-stop]');
const solids = $$('[data-solid]');
const parts = $$('main > section');
let keys = []; // [捲動位置, 第幾站, 畫面怎麼排]，中間照比例走

/** 文字佔了哪裡，主角就放在剩下的地方；霧剛好蓋到文字的邊 */
function viewFor(el) {
  const text = $('.stop__text', el).getBoundingClientRect();
  const hero = el.id === 'top';
  const h = canvas.clientHeight || innerHeight;
  if (portrait.matches) {
    if (hero) {
      const y = (text.top - el.getBoundingClientRect().top) / h;
      return { rect: [-0.02, 76 / h, 1.02, y - 0.02], mist: [1 - y, 1 - y + 0.14, 1, 1] };
    }
    const y = (innerHeight * 0.91 - text.height) / h - 0.015;
    return { rect: [0.03, 76 / h, 0.97, Math.min(0.5, Math.max(0.34, y))], mist: [0, 0.1, 0, 1] };
  }
  const edge = text.right / innerWidth;
  return hero ? { rect: [edge - 0.03, 0.08, 1.09, 1], mist: [edge - 0.06, edge + 0.07, 1, 0] } : { rect: [edge + 0.03, 0.09, 1, 0.97], mist: [edge - 0.03, edge + 0.17, 1, 0] };
}

function measure() {
  if (!garden) return;
  const vh = innerHeight;
  const at = (id) => garden.stops.indexOf(id);
  keys = [];
  for (const el of stops) {
    const ids = el.dataset.stop.split(' ');
    const box = el.getBoundingClientRect();
    const top = box.top + scrollY;
    const view = viewFor(el);
    if (ids.length > 1) {
      keys.push([top - vh * 0.1, at(ids[0]), view], [top + box.height - vh * 1.05, at(ids[1]), view]);
    } else if (portrait.matches) {
      const full = top + box.height - vh; // 卡片整張看得到的時候
      keys.push([full - vh * 0.34, at(ids[0]), view], [full + vh * 0.1, at(ids[0]), view]);
    } else {
      const text = $('.stop__text', el).getBoundingClientRect();
      const mid = text.top + scrollY + text.height / 2 - vh / 2;
      keys.push([mid - vh * 0.2, at(ids[0]), view], [mid + vh * 0.2, at(ids[0]), view]);
    }
  }
  keys[0][0] = Math.min(0, keys[0][0]);
  for (let i = 1; i < keys.length; i++) keys[i][0] = Math.max(keys[i][0], keys[i - 1][0] + 1);
}

const lamps = $$('[data-awards] li');
let lit = 0;

function follow() {
  // 目前在哪一段：導覽列畫線
  const line = innerHeight * 0.45;
  const current = parts.filter((s) => s.getBoundingClientRect().top <= line).at(-1)?.id;
  $$('[data-spy]').forEach((a) => {
    if (a.dataset.spy.split(' ').includes(current)) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  });

  if (!garden || root.dataset.fx !== 'on') return;
  const y = scrollY;
  let k = keys.findIndex(([at]) => at > y);
  if (k < 0) k = keys.length;
  const [a, b] = [keys[Math.max(0, k - 1)], keys[Math.min(keys.length - 1, k)]];
  const f = a === b ? 0 : Math.min(1, Math.max(0, (y - a[0]) / (b[0] - a[0])));
  const mix = (p, q) => p.map((v, i) => v + (q[i] - v) * f);
  const t = a[1] + (b[1] - a[1]) * f;
  const g = garden.goal;
  g.t = t;
  g.rect = mix(a[2].rect, b[2].rect);
  g.mist = mix(a[2].mist, b[2].mist);

  // 獎項石燈籠：走過一盞亮一盞
  const from = garden.stops.indexOf('awards');
  const progress = Math.min(1, Math.max(0, t - from + 0.12));
  lit = Math.max(progress * lamps.length * 1.05, t > from + 1 ? lamps.length : 0);
  g.awards = Math.min(lamps.length, lit);
  lamps.forEach((li, i) => li.classList.toggle('lit', i + 0.5 < lit));

  // 被作品清單整個蓋住的時候就不用畫
  const covered = solids.some((s) => {
    const r = s.getBoundingClientRect();
    return r.top <= 0 && r.bottom >= innerHeight;
  });
  garden.setActive(!covered || mapOpen);
}

let queued = false;
const queue = () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    follow();
  });
};
addEventListener('scroll', queue, { passive: true });
new ResizeObserver(() => {
  measure();
  queue();
}).observe(document.body);
addEventListener('resize', () => {
  measure();
  queue();
});

if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
  addEventListener('pointermove', (e) => {
    if (!garden) return;
    garden.pointer.x = (e.clientX / innerWidth) * 2 - 1;
    garden.pointer.y = (e.clientY / innerHeight) * 2 - 1;
    document.body.style.cursor = !mapOpen && onCat(e) ? 'pointer' : '';
  }, { passive: true });
}

/* ── 摸貓 ───────────────────────────────────────────────────────────────── */
function onCat(e) {
  if (!garden || root.dataset.fx !== 'on' || e.target.closest?.('a, button, input, [popover], .stop__text, [data-solid], .plate')) return null;
  const cat = garden.catOnScreen();
  return cat && Math.hypot(e.clientX - cat.x, e.clientY - cat.y) < cat.r ? cat : null;
}
const MEOWS = ['喵', '喵！', '呼嚕呼嚕', '喵～'];
document.addEventListener('click', (e) => {
  const cat = !mapOpen && onCat(e);
  if (!cat) return;
  garden.pet();
  $('.meow')?.remove();
  const bubble = document.createElement('div');
  bubble.className = 'meow';
  bubble.setAttribute('aria-hidden', 'true');
  bubble.textContent = MEOWS[Math.floor(Math.random() * MEOWS.length)];
  bubble.style.left = `${cat.x}px`;
  bubble.style.top = `${cat.y - cat.r}px`;
  bubble.addEventListener('animationend', () => bubble.remove());
  document.body.append(bubble);
});

/* ── 地圖 ───────────────────────────────────────────────────────────────── */
const PLACES = {
  voxel: 'VOXEL', chess: '西洋棋', tower: '永夜之塔', yarncat: '毛球貓', chem: '畫分子', ktv: 'KTV', post: '小工具', market: '貿易系統', rust: 'Rust 三部曲', awards: '獲獎', about: '關於我', contact: '坐一下',
};
const map = $('[data-map]');
const mapOpenButton = $('[data-map-open]');
const labels = Object.fromEntries(Object.entries(PLACES).map(([id, name]) => {
  const a = el('a');
  a.href = `#${id}`;
  a.append(el('span', '', name));
  $('[data-map-labels]').append(a);
  return [id, { a, w: 0, h: 0, shift: 0 }];
}));
let mapOpen = false;

/** 標籤疊在一起就錯開：小島後半邊的往上推、前半邊的往下推，再拉一條線指回原來的地方 */
function placeLabels(list) {
  const middle = list.reduce((sum, [, , y]) => sum + y, 0) / list.length;
  const placed = [];
  for (const way of [-1, 1]) {
    const side = list.filter(([, , y]) => (y < middle ? -1 : 1) === way).sort((p, q) => (p[2] - q[2]) * way);
    for (const [id, px, py] of side) {
      const label = labels[id];
      if (!label.w) [label.w, label.h] = [label.a.offsetWidth, label.a.offsetHeight];
      const { w, h } = label;
      const x = Math.min(innerWidth - w / 2 - 8, Math.max(w / 2 + 8, px));
      let y = Math.round(py);
      const beside = placed.filter((o) => Math.abs(o.x - x) < (o.w + w) / 2 + 4).sort((p, q) => (p.y - q.y) * way);
      for (const o of beside) if (Math.abs(o.y - y) < h + 4) y = o.y + (h + 4) * way; // 照順序一路讓過去，走一遍就夠
      placed.push({ x, y, w });
      label.shift += (y - py - label.shift) * 0.25;
      label.a.style.setProperty('--x', Math.round(x));
      label.a.style.setProperty('--y', Math.round(py + label.shift));
      label.a.style.setProperty('--line', Math.round(-label.shift));
    }
  }
}
function setMap(open) {
  if (!garden || open === mapOpen) return;
  mapOpen = open;
  map.hidden = !open;
  root.classList.toggle('is-map', open);
  $('#main').inert = $('.foot').inert = open;
  garden.orbit.on = open;
  if (open) {
    Object.assign(garden.orbit, portrait.matches ? { az: -14, el: 50, zoom: 1.15, vaz: 0 } : { az: -14, el: 40, zoom: 1, vaz: 0 });
    garden.goal.awards = lamps.length; // 看地圖的時候燈全部點亮
    garden.setActive(true);
    $('[data-map-close]').focus({ preventScroll: true });
  } else {
    mapOpenButton.focus({ preventScroll: true });
    follow();
  }
}
mapOpenButton.addEventListener('click', () => setMap(!mapOpen));
$('[data-map-close]').addEventListener('click', () => setMap(false));
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && mapOpen) setMap(false);
});
map.addEventListener('click', (e) => {
  if (e.target.closest('a')) setMap(false);
});
$$('.bar a').forEach((a) => a.addEventListener('click', () => setMap(false)));

let drag = null;
map.addEventListener('pointerdown', (e) => {
  if (e.target.closest('a, button')) return;
  drag = { x: e.clientX, y: e.clientY };
  map.setPointerCapture(e.pointerId);
  garden.orbit.vaz = 0;
});
map.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x;
  garden.orbit.az -= dx * 0.28;
  garden.orbit.vaz = -dx * 6;
  garden.orbit.el = Math.min(78, Math.max(14, garden.orbit.el + (e.clientY - drag.y) * 0.2));
  drag = { x: e.clientX, y: e.clientY };
});
for (const type of ['pointerup', 'pointercancel']) map.addEventListener(type, () => (drag = null));
map.addEventListener('wheel', (e) => {
  e.preventDefault();
  garden.orbit.zoom = Math.min(2.4, Math.max(0.8, garden.orbit.zoom * Math.exp(-e.deltaY * 0.0012)));
}, { passive: false });

/* ── 選單：點了連結就關起來 ─────────────────────────────────────────────── */
const menu = $('#menu');
menu.addEventListener('click', (e) => {
  if (e.target.closest('a')) menu.hidePopover();
});

/* ── 全部作品 ───────────────────────────────────────────────────────────── */
const LANGS = { JavaScript: '#e8c53a', TypeScript: '#3d7bc4', Rust: '#d9693a', HTML: '#e2583e', CSS: '#7a5cc4', PHP: '#7d86c2', Python: '#4a86c5', Java: '#c07a30', 'C#': '#4c9a4f', 'C++': '#d9628f' };
const DAY = 864e5;

function ago(date) {
  const now = sky.now;
  const today = Date.UTC(now.year, now.month - 1, now.day);
  const [y, m, d] = date.split('-').map(Number);
  const days = Math.round((today - Date.UTC(y, m - 1, d)) / DAY);
  if (days <= 0) return '今天更新';
  if (days === 1) return '昨天更新';
  if (days < 30) return `${days} 天前更新`;
  return y === now.year ? `${m} 月更新` : `${y} 年 ${m} 月更新`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}
function link(href, text) {
  const a = el('a', '', text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.append(el('span', 'sr', '（另開新分頁）'));
  return a;
}

async function loadIndex() {
  const list = $('[data-repos]');
  const get = (url) => fetch(url).then((r) => {
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  });
  const [data, notes] = await Promise.all([get('data/repos.json'), get('data/notes.json')]);
  const page = `https://github.com/${data.owner}/`;
  const works = data.repos.filter((r) => !notes.hide.includes(r.name)).map((r) => {
    const n = notes.repos[r.name] ?? {};
    const w = { ...r, title: n.title ?? r.name, kind: n.kind ?? '其他', text: n.text ?? r.description ?? '', site: n.site ?? r.homepage };
    w.words = [w.title, w.name, w.kind, w.text, w.language, n.words].filter(Boolean).join(' ').toLowerCase();
    return w;
  });

  const fresh = (w) => Date.UTC(sky.now.year, sky.now.month - 1, sky.now.day) - Date.parse(w.created) < 7 * DAY;
  const items = works.map((w) => {
    const li = el('li', `repo${fresh(w) ? ' repo--new' : ''}`);
    const h = el('h3');
    h.append(link(page + w.name, w.title));
    li.append(h);
    if (w.text) li.append(el('p', '', w.text));
    const meta = el('p', 'repo__meta');
    if (w.language) {
      const lang = el('span', 'repo__lang', w.language);
      if (LANGS[w.language]) lang.style.setProperty('--lang', LANGS[w.language]);
      meta.append(lang);
    }
    meta.append(el('span', '', ago(w.pushed)));
    if (w.site) meta.append(link(w.site, '打開來看'));
    li.append(meta);
    return li;
  });
  list.replaceChildren(...items);

  let kind = '';
  let all = false;
  const find = $('[data-find]');
  const more = $('[data-more]');
  const FIRST = 12;
  const show = () => {
    const words = find.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let count = 0;
    works.forEach((w, i) => {
      const match = (!kind || w.kind === kind) && words.every((q) => w.words.includes(q));
      if (match) count++;
      items[i].hidden = !match || (!all && count > FIRST);
    });
    more.hidden = all || count <= FIRST;
    more.textContent = `顯示全部 ${count} 個`;
    $('[data-empty]').hidden = count > 0;
  };
  const kinds = $('[data-kinds]');
  kinds.append(...['', ...notes.kinds.filter((k) => works.some((w) => w.kind === k))].map((k) => {
    const b = el('button', '', k || '全部');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(k === kind));
    b.addEventListener('click', () => {
      kind = k;
      $$('button', kinds).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      show();
    });
    return b;
  }));
  find.addEventListener('input', show);
  more.addEventListener('click', () => {
    const next = items.find((li) => li.hidden);
    all = true;
    show();
    $('a', next)?.focus({ preventScroll: true });
  });
  $('[data-index-tools]').hidden = false;
  $('[data-index-note]').textContent = `我在 GitHub 上公開的專案，一共 ${works.length} 個，最近更新的排前面。`;
  show();
}
loadIndex().catch((err) => console.info('作品清單讀不到，請改用 GitHub 的連結。', err?.message ?? err));

// 直接打開 #about 這種網址：清單長出來之後位置會變，再對準一次
const target = $(':target');
if (target) addEventListener('load', () => target.scrollIntoView({ behavior: 'instant' }), { once: true });
if (calm.matches) root.style.scrollBehavior = 'auto';
