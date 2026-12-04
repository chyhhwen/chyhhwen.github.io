/**
 * 小赤 — page interactions. No dependencies, no network calls.
 * The WebGPU stage (./scene.js + self-hosted three.js) is imported on demand.
 */
const root = document.documentElement;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
const params = new URLSearchParams(location.search);
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

/* ---------- 3D stage ---------------------------------------------------------------------------- */
const canvas = $('[data-stage]');
const fxToggle = $('[data-fx-toggle]');
let stage = null;
let loading = null;

const hud = (key, text) => $$(`[data-hud="${key}"]`).forEach((el) => (el.textContent = text));

const can3D = () => {
  if ('gpu' in navigator) return true;
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
};

function loadStage() {
  loading ??= (async () => {
    if (!canvas || !can3D()) throw new Error('WebGPU / WebGL 2 not available');
    const { mountStage } = await import('./scene.js');
    stage = await mountStage(canvas, { forceWebGL: params.has('webgl'), highQuality: params.has('hq') });
    hud('renderer', stage.backend);
    hud('count', stage.count.toLocaleString('en-US'));
    root.classList.add('stage-ready');
    if (root.dataset.fx !== 'on') stage.setActive(false);
  })().catch((err) => {
    console.info('[小赤] 3D stage unavailable, showing the CSS fallback.', err?.message ?? err);
    root.classList.add('no-3d');
    hud('renderer', 'CSS');
    if (fxToggle) {
      fxToggle.disabled = true;
      fxToggle.title = '這個瀏覽器不支援 WebGPU / WebGL 2';
    }
  });
  return loading;
}

function setFx(on) {
  const apply = () => {
    root.dataset.fx = on ? 'on' : 'off';
    fxToggle?.setAttribute('aria-pressed', String(on));
  };
  if (document.startViewTransition && !reduceMotion.matches) document.startViewTransition(apply);
  else apply();
  try {
    localStorage.setItem('chi:3d', on ? 'on' : 'off');
  } catch {
    /* ignore */
  }
  if (on) loadStage().then(() => stage?.setActive(true));
  else stage?.setActive(false);
}

fxToggle?.setAttribute('aria-pressed', String(root.dataset.fx === 'on'));
fxToggle?.addEventListener('click', () => setFx(root.dataset.fx !== 'on'));
if (root.dataset.fx === 'on') loadStage();

/* ---------- navigation ---------------------------------------------------------------------------- */
const nav = $('[data-nav]');
const navLinks = $$('.nav__links a, .menu a');
const menu = $('#menu');

const spy = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const hash = `#${entry.target.id}`;
      navLinks.forEach((a) => (a.hash === hash ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
    }
  },
  { rootMargin: '-45% 0px -50% 0px' },
);
$$('main > section[id]').forEach((s) => spy.observe(s));

if (menu) {
  menu.addEventListener('click', (e) => {
    if (!e.target.closest('a')) return;
    menu.classList.remove('is-open');
    try {
      menu.hidePopover?.();
    } catch {
      /* already hidden */
    }
  });
  // Very old browsers without the Popover API: toggle a class instead.
  if (!('showPopover' in HTMLElement.prototype)) {
    $$('[popovertarget="menu"]').forEach((btn) => btn.addEventListener('click', () => menu.classList.toggle('is-open')));
  }
}

/* ---------- hero role scramble ---------------------------------------------------------------------- */
const role = $('[data-roles]');
if (role && !reduceMotion.matches) {
  const words = role.dataset.roles.split(',');
  const noise = '＃＠％＆＊＋＝／＜＞０１';
  let index = 0;
  const scramble = (to) => {
    const from = role.textContent;
    const len = Math.max(from.length, to.length);
    const total = 22;
    let frame = 0;
    const tick = () => {
      frame++;
      let out = '';
      for (let i = 0; i < len; i++) {
        const settle = total * 0.35 + (i / len) * total * 0.65;
        if (frame >= settle) out += to[i] ?? '';
        else out += noise[(Math.random() * noise.length) | 0];
      }
      role.textContent = out;
      if (frame < total) requestAnimationFrame(tick);
      else role.textContent = to;
    };
    requestAnimationFrame(tick);
  };
  setInterval(() => {
    if (document.hidden) return;
    index = (index + 1) % words.length;
    scramble(words[index]);
  }, 2800);
}

/* ---------- count-up stats ---------------------------------------------------------------------------- */
const counters = $$('[data-count]');
if (!reduceMotion.matches) {
  counters.forEach((el) => (el.textContent = '0'));
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        io.unobserve(entry.target);
        const el = entry.target;
        const end = Number(el.dataset.count);
        const t0 = performance.now();
        const tick = (now) => {
          const p = Math.min(1, (now - t0) / 1400);
          el.textContent = String(Math.round(end * (1 - (1 - p) ** 4)));
          if (p < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }
    },
    { threshold: 0.6 },
  );
  counters.forEach((el) => io.observe(el));
}

/* ---------- reveal fallback (browsers without CSS scroll-driven animations) --------------------------- */
if (!CSS.supports('animation-timeline: view()')) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-in');
        io.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px' },
  );
  $$('.reveal').forEach((el) => io.observe(el));
}

/* ---------- 3D tilt, spotlight & magnetic buttons (mouse / trackpad only) ------------------------------ */
if (finePointer.matches && !reduceMotion.matches) {
  $$('[data-tilt]').forEach((el) => {
    let raf = 0;
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.style.setProperty('--rx', `${((0.5 - y) * 9).toFixed(2)}deg`);
        el.style.setProperty('--ry', `${((x - 0.5) * 11).toFixed(2)}deg`);
        el.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
        el.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
      });
    });
    el.addEventListener('pointerleave', () => {
      cancelAnimationFrame(raf);
      el.style.setProperty('--rx', '0deg');
      el.style.setProperty('--ry', '0deg');
    });
  });

  $$('[data-magnetic]').forEach((el) => {
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      el.style.setProperty('--tx', `${((e.clientX - r.left - r.width / 2) * 0.22).toFixed(1)}px`);
      el.style.setProperty('--ty', `${((e.clientY - r.top - r.height / 2) * 0.32).toFixed(1)}px`);
    });
    el.addEventListener('pointerleave', () => {
      el.style.setProperty('--tx', '0px');
      el.style.setProperty('--ty', '0px');
    });
  });
}

/* ---------- scroll-linked UI: nav state, progress bar, timeline ----------------------------------------- */
const progress = $('.progress');
const cssScrollTimeline = CSS.supports('animation-timeline: scroll()');
const timeline = $('[data-timeline]');
const yearGroups = $$('.tl-year');
const yearDisplay = $('[data-year-display]');
let currentYear = '';

function onScrollFrame() {
  nav?.classList.toggle('is-scrolled', scrollY > 12);

  if (progress && !cssScrollTimeline) {
    const max = document.documentElement.scrollHeight - innerHeight;
    progress.style.setProperty('--p', max > 0 ? (scrollY / max).toFixed(4) : '0');
  }

  if (timeline) {
    const mid = innerHeight * 0.5;
    const r = timeline.getBoundingClientRect();
    timeline.style.setProperty('--tl', Math.min(1, Math.max(0, (mid - r.top) / r.height)).toFixed(4));
    let current = yearGroups[0];
    for (const g of yearGroups) if (g.getBoundingClientRect().top < mid) current = g;
    if (current && current.dataset.year !== currentYear) {
      currentYear = current.dataset.year;
      yearGroups.forEach((g) => g.classList.toggle('is-current', g === current));
      if (yearDisplay) {
        yearDisplay.textContent = currentYear;
        yearDisplay.classList.remove('is-flip');
        void yearDisplay.offsetWidth; // restart the CSS animation
        yearDisplay.classList.add('is-flip');
      }
    }
  }
}

let ticking = false;
addEventListener(
  'scroll',
  () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      onScrollFrame();
    });
  },
  { passive: true },
);
addEventListener('resize', onScrollFrame, { passive: true });
onScrollFrame();

/* ---------- misc ------------------------------------------------------------------------------------------ */
$$('[data-this-year]').forEach((el) => (el.textContent = String(new Date().getFullYear())));

console.log(
  '%c小赤%c  WebGPU particles · self-hosted · no trackers · no cookies',
  'color:#ff4d2e;font:900 22px serif',
  'color:#8a92a3;font:12px monospace',
);
