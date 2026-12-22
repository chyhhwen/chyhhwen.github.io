// 花園的天色：把「台灣現在幾點、幾月」換成太陽位置、季節和一整套顏色。
//
// 一般 <script>（不是模組），在畫面出現前先跑，所以網頁一打開顏色就是對的，不會閃一下。
// 頁面（CSS 變數）和 3D 花園（光線、霧、雲）都讀這裡，兩邊才會同一個天色。
(() => {
  const RAD = Math.PI / 180;
  const LAT = 23.7; //  台灣大約的緯度、經度
  const LON = 121;

  /** 台灣時間（UTC+8，沒有日光節約）：{ hours, month, day, dayOfYear } */
  function taiwan(date = new Date()) {
    const t = new Date(date.getTime() + 8 * 3600e3);
    const year = t.getUTCFullYear();
    return {
      hours: t.getUTCHours() + t.getUTCMinutes() / 60 + t.getUTCSeconds() / 3600,
      year,
      month: t.getUTCMonth() + 1,
      day: t.getUTCDate(),
      weekday: t.getUTCDay(),
      dayOfYear: Math.floor((Date.UTC(year, t.getUTCMonth(), t.getUTCDate()) - Date.UTC(year, 0, 0)) / 864e5),
    };
  }

  /** 太陽的高度角和方位角（度；方位 0 = 北、90 = 東、180 = 南、270 = 西） */
  function sun(hours, dayOfYear) {
    const g = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (hours - 12) / 24);
    const decl =
      0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g);
    const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    const ha = ((hours * 60 + eqTime + 4 * (LON - 120)) / 4 - 180) * RAD;
    const lat = LAT * RAD;
    const s = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha);
    const alt = Math.asin(Math.max(-1, Math.min(1, s)));
    const az = Math.atan2(-Math.sin(ha), Math.tan(decl) * Math.cos(lat) - Math.sin(lat) * Math.cos(ha));
    return { alt: alt / RAD, az: (az / RAD + 360) % 360 };
  }

  const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
  const SEASON_NAMES = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' };
  /** 3–5 月春、6–8 月夏、9–11 月秋、12–2 月冬 */
  const seasonOf = (month) => SEASONS[Math.floor(((month + 9) % 12) / 3)];

  // 每一列是一個太陽高度角的樣子，中間的高度照比例混色。
  // top / mid / low：天空由上到下。light：太陽（晚上是月亮）的顏色和強度。amb / gnd：天光、從下面反上來的光。
  // lamp：燈亮多少。star：星星。cloud / shade：雲的亮面和暗面。
  const KEYS = [
    { alt: -90, top: '#070c24', mid: '#101a42', low: '#26346b', light: '#a9c0ff', power: 0.8, amb: '#6a80cc', ambPower: 0.52, gnd: '#2c3468', lamp: 1, star: 1, cloud: '#4a5a9a', shade: '#232d5c' },
    { alt: -13, top: '#0a1130', mid: '#18245a', low: '#38457f', light: '#a9c0ff', power: 0.72, amb: '#6c84cf', ambPower: 0.54, gnd: '#343c72', lamp: 1, star: 0.9, cloud: '#55649f', shade: '#2a3466' },
    { alt: -6, top: '#17214f', mid: '#3a3f7c', low: '#a4688c', light: '#b7a7e6', power: 0.42, amb: '#7d84cc', ambPower: 0.62, gnd: '#5a4a78', lamp: 0.95, star: 0.4, cloud: '#9a7fb0', shade: '#454a86' },
    { alt: -1.5, top: '#2f3c78', mid: '#8a6a9e', low: '#f2a07f', light: '#ff9a72', power: 0.75, amb: '#a499cc', ambPower: 0.78, gnd: '#8a6a80', lamp: 0.75, star: 0.08, cloud: '#f0a593', shade: '#75659a' },
    { alt: 4, top: '#5d86bd', mid: '#c8b3bd', low: '#ffcf9a', light: '#ffa45c', power: 2.1, amb: '#a9b4d6', ambPower: 0.86, gnd: '#a98a80', lamp: 0.3, star: 0, cloud: '#ffd9b8', shade: '#a698b6' },
    { alt: 14, top: '#63a5da', mid: '#b3d3e2', low: '#ffe6bd', light: '#ffd092', power: 2.9, amb: '#b7c9de', ambPower: 0.92, gnd: '#b0a48e', lamp: 0.05, star: 0, cloud: '#fff3df', shade: '#b4bfd2' },
    { alt: 32, top: '#5aabe6', mid: '#9fd4f0', low: '#e4f4f6', light: '#fff0d2', power: 3.2, amb: '#b9d2e8', ambPower: 1, gnd: '#a8b096', lamp: 0, star: 0, cloud: '#ffffff', shade: '#bdd3e6' },
    { alt: 90, top: '#4fa4e6', mid: '#98d2f2', low: '#def3f8', light: '#fff6e2', power: 3.3, amb: '#b9d4ea', ambPower: 1.02, gnd: '#a8b498', lamp: 0, star: 0, cloud: '#ffffff', shade: '#bad4ea' },
  ];

  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const hex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
  const lerp = (a, b, t) => a + (b - a) * t;
  const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const luminance = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const KEYS_RGB = KEYS.map((k) => Object.fromEntries(Object.entries(k).map(([n, v]) => [n, typeof v === 'string' ? rgb(v) : v])));

  /** 太陽高度角 → 整套顏色（0–1 的 sRGB 陣列和數字） */
  function palette(alt) {
    let i = KEYS_RGB.findIndex((k) => alt <= k.alt);
    if (i < 1) i = i === 0 ? 1 : KEYS_RGB.length - 1;
    const a = KEYS_RGB[i - 1];
    const b = KEYS_RGB[i];
    const t = Math.max(0, Math.min(1, (alt - a.alt) / (b.alt - a.alt)));
    const out = {};
    for (const n in a) out[n] = Array.isArray(a[n]) ? mix(a[n], b[n], t) : lerp(a[n], b[n], t);
    return out;
  }

  /** 某個時刻的完整狀態。hours、season 沒給就用現在的台灣時間 */
  function at({ hours, season, date } = {}) {
    const now = taiwan(date);
    const h = hours ?? now.hours;
    const s = season ?? seasonOf(now.month);
    // 自己換季節的時候，日出日落也跟著換成那一季中間的日子
    const doy = season && season !== seasonOf(now.month) ? { spring: 105, summer: 196, autumn: 288, winter: 15 }[season] : now.dayOfYear;
    const pos = sun(h, doy);
    const colors = palette(pos.alt);
    return { hours: h, season: s, now, ...pos, colors, ...veilFor(colors) };
  }

  // 文字直接寫在天空上。先看要用深色字還是淺色字，對比不夠的時候（主要是黃昏）在文字後面加一層薄霧，
  // 讓對比至少 6 : 1。3D 的畫面和 CSS 的背景都照這個濃度。
  const PALE = rgb('#fff4e6');
  const NAVY = rgb('#121a36');
  const step = (a, b, x) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  function veilFor(c) {
    const [top, mid, low] = [c.top, c.mid, c.low].map(luminance);
    const sky = [0.08, 0.2, 0.35, 0.5, 0.65, 0.8, 0.92].map((y) => lerp(lerp(top, mid, step(0, 0.55, y)), low, step(0.42, 1, y)));
    const min = Math.min(...sky);
    const max = Math.max(...sky);
    const forDark = Math.max(0, (0.345 - min) / (luminance(PALE) - min));
    const forLight = Math.max(0, (max - 0.1) / (max - luminance(NAVY)));
    return forLight < forDark ? { dark: true, veil: forLight, veilColor: NAVY } : { dark: false, veil: forDark, veilColor: PALE };
  }

  /** 把天色寫進 CSS 變數 */
  function paint(state, root = document.documentElement) {
    const { colors: c, dark } = state;
    const st = root.style;
    st.setProperty('--sky-top', hex(c.top));
    st.setProperty('--sky-mid', hex(c.mid));
    st.setProperty('--sky-low', hex(c.low));
    st.setProperty('--veil', `rgb(${state.veilColor.map((v) => Math.round(v * 255)).join(' ')} / ${state.veil.toFixed(3)})`);
    root.dataset.light = dark ? 'night' : 'day';
    root.dataset.season = state.season;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', hex(c.top));
  }

  globalThis.Sky = { SEASONS, SEASON_NAMES, taiwan, sun, seasonOf, palette, at, paint, hex };
})();
