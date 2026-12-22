// 花園的材質（three.js 的 TSL，會自動變成 WebGPU 或 WebGL 2 的著色器）。
//
// 每個頂點帶著 info = (種類, 是不是露天, 額外資料)，種類的意思見 kit.js 的 KIND。
// 太陽（晚上是月亮）用 three.js 的平行光加陰影；天光和燈光查 mesh.js 預先算好的 3D 貼圖。
import {
  Color, Vector3, Vector4, Data3DTexture, LinearFilter, RGBAFormat, RGFormat, UnsignedByteType, SRGBColorSpace, DoubleSide,
  MeshLambertNodeMaterial, MeshBasicNodeMaterial, SpriteNodeMaterial,
} from '../../vendor/three/three.webgpu.js';
import {
  Fn, If, uniform, uniformArray, attribute, varying, property, texture, texture3D, float, uint, vec2, vec3, vec4, uv, instanceIndex, hash,
  positionWorld, positionLocal, normalWorldGeometry, cameraPosition, screenUV, screenCoordinate,
  mix, smoothstep, step, select, floor, fract, min, max, sin, cos, pow, length, dot, fwidth, normalize, clamp,
} from '../../vendor/three/three.tsl.js';
import { CELL, LAMP_RANGE } from './mesh.js';

/** 會變的東西都放這裡，index.js 每一格更新 */
export const U = {
  time: uniform(0),
  top: uniform(new Color()), mid: uniform(new Color()), low: uniform(new Color()),
  amb: uniform(new Color()), gnd: uniform(new Color()), cloud: uniform(new Color()), shade: uniform(new Color()),
  sun: uniform(new Vector3(0, 1, 0)), sunColor: uniform(new Color()),
  lamp: uniform(0), star: uniform(0),
  from: uniform(new Vector4(0, 0, 0, 1)), to: uniform(new Vector4(0, 0, 0, 1)), wave: uniform(new Vector3(0, 0, 999)), // 換季：從 (x, z) 往外擴散到半徑 wave.z
  build: uniform(0), //  開場：0 還沒蓋、1 蓋好了
  pop: uniform(0), //    開場的最後，貓和棋子才蹦出來
  awards: uniform(0), // 亮了幾盞獎項石燈籠
  fade: uniformArray(new Array(128).fill(0), 'float'), // 每棟建築散掉多少（擋住鏡頭的時候）
  mist: uniform(new Vector4(0, 0.5, 0, 0)), // 文字後面的霧：從哪裡到哪裡、多濃、方向（0 左到右、1 下到上）
  veil: uniform(new Vector4(1, 1, 1, 0)), //  霧要多濃、什麼顏色，字才看得清楚（sky.js 算的）
  orb: uniform(new Vector4(0, 0, 1, 0)), //   天上的太陽或月亮：螢幕位置 (x, y)、半徑（都用螢幕高度算）、亮度
  orbColor: uniform(new Color()), aspect: uniform(1),
};

const lin = (hex) => vec3(...new Color(hex).toArray());
/** 整數座標 → 0–1 的固定亂數（跟 kit.js 的 hash 不同，這個在顯示卡上跑） */
const cellHash = Fn(([p, seed]) => {
  const q = p.add(2048).toVar();
  const h = uint(q.x).mul(73856093).bitXor(uint(q.y).mul(19349663)).bitXor(uint(q.z).mul(83492791)).bitXor(uint(seed).mul(2654435761)).toVar();
  h.assign(h.bitXor(h.shiftRight(13)).mul(1274126177));
  h.assign(h.bitXor(h.shiftRight(16)));
  return float(h.bitAnd(65535)).div(65535);
});

/** 天空：由上到下三個顏色。頁面沒有 3D 的時候用 CSS 畫同樣的漸層 */
const skyColor = Fn(([y]) => mix(mix(U.top, U.mid, smoothstep(0, 0.55, y)), U.low, smoothstep(0.42, 1, y)));
/** 文字那一邊的天空加一層薄霧（濃度是 sky.js 算的），往另一邊慢慢散掉，才看不出交界 */
export const veiledSky = Fn(([uv]) => {
  const along = mix(uv.x, uv.y.oneMinus(), U.mist.w);
  return mix(skyColor(uv.y), U.veil.xyz, U.veil.w.mul(U.mist.z).mul(smoothstep(1.15, U.mist.x.add(0.08), along)));
});

/* ── 每個方塊的顏色 ───────────────────────────────────────────────────────────────── */
/** 四季的權重：換季的波浪掃過之後才變 */
const seasonAt = (p) => {
  const d = length(p.xz.sub(U.wave.xy)).add(cellHash(vec3(floor(p.x.div(2)), 3, floor(p.z.div(2))), 7).mul(14));
  return mix(U.from, U.to, step(d, U.wave.z));
};
const bySeason = (w, spring, summer, autumn, winter) => spring.mul(w.x).add(summer.mul(w.y)).add(autumn.mul(w.z)).add(winter.mul(w.w));

export function lightVolume({ size, volume, awards }, grid) {
  const make = (data, format) => {
    const t = new Data3DTexture(data, ...size);
    Object.assign(t, { format, type: UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter, unpackAlignment: 1, needsUpdate: true });
    return t;
  };
  const a = make(volume, RGBAFormat);
  const b = make(awards, RGFormat);
  const scale = vec3(...size.map((n) => 1 / (n * CELL)));
  const origin = vec3(grid.ox, grid.oy, grid.oz);
  /** p：世界座標 → { lamp: 燈光, sky: 看得到多少天空 } */
  return (p) => {
    const at = p.add(origin).mul(scale);
    const v = texture3D(a, at).level(0);
    const w = texture3D(b, at).level(0);
    const lit = smoothstep(0, 1, U.awards.sub(w.g.mul(255 / 20)));
    const lamp = v.rgb.mul(v.rgb).mul(LAMP_RANGE).mul(U.lamp).add(lin('#ffb46a').mul(w.r.mul(w.r)).mul(LAMP_RANGE).mul(lit).mul(U.lamp.mul(0.85).add(0.15)));
    return { lamp, sky: v.a };
  };
}

/** 天光 + 燈光，乘上本色。太陽另外由 three.js 算 */
const ambient = (albedo, light, n, ao) => {
  const sky = mix(U.gnd, U.amb, n.y.mul(0.5).add(0.5)).mul(light.sky.mul(0.86).add(0.14)).mul(n.x.abs().mul(0.08).oneMinus());
  return albedo.mul(sky.add(light.lamp)).mul(ao);
};

/** 開場：從島中間往外、由下往上，一塊一塊出現 */
const built = (cell) => {
  const order = length(cell.xz).div(125).mul(0.62).add(cell.y.add(40).div(110).mul(0.24)).add(cellHash(cell, 5).mul(0.14));
  return order.lessThan(U.build.mul(1.02));
};

/**
 * 方塊的材質。moving：會動的東西（貓、棋子），紋理不能跟著世界座標跑，也不積雪。
 * loose：可以一塊一塊出現、散掉的版本。顯示卡畫這種比較慢，所以只有開場、正在散開、冬天的樹才用
 */
export function blockMaterial(volume, { moving = false, loose = false } = {}) {
  const m = new MeshLambertNodeMaterial();
  const info = varying(attribute('info', 'vec4'), 'vInfo');
  const raw = attribute('color', 'vec4');
  const paint = varying(pow(raw.rgb, vec3(2.2)), 'vPaint');
  const shade = varying(raw.a, 'vShade');
  const n = normalWorldGeometry;
  const p = positionWorld;

  // 這一點的本色和自己發的光：畫本色的時候算好，後面算天光、燈光再拿來用
  const gAlbedo = property('vec3', 'gAlbedo');
  const gGlow = property('vec3', 'gGlow');
  const ao = shade.mul(0.62).add(0.38);

  m.colorNode = Fn(() => {
    const kind = info.x.mul(255).add(0.5).floor().toVar();
    const open = info.y.mul(255).toVar();
    const is = (k) => kind.equal(k);
    const albedo = paint.toVar();
    const glow = vec3(0).toVar();

    if (!moving) {
      const inside = p.sub(n.mul(0.02)).toVar();
      const block = floor(inside).toVar();
      const pixel = floor(inside.mul(4)).toVar();
      const foot = length(fwidth(p)).toVar(); // 螢幕上一個點蓋到多大的範圍；太遠就不畫細節，才不會閃
      const nearPixel = smoothstep(0.34, 0.12, foot);
      const nearBlock = smoothstep(1.7, 0.5, foot);
      const hb = cellHash(block, 1).toVar();
      const hp = mix(float(0.5), cellHash(pixel, 2), nearPixel).toVar();
      const top = n.y.greaterThan(0.5);
      const side = n.y.abs().lessThan(0.5);
      const season = seasonAt(block).toVar();
      const row = fract(inside.y).mul(4).floor(); // 側面由下往上第幾排像素（0–3）
      const column = cellHash(vec3(pixel.x, block.y, pixel.z), 3);

      albedo.mulAssign(hb.sub(0.5).mul(0.12).mul(nearBlock).add(hp.sub(0.5).mul(0.13)).add(1));

      // 草皮
      If(is(1), () => {
        const t = hb.mul(0.55).add(hp.mul(0.45)).toVar();
        const patch = cellHash(vec3(floor(block.x.div(5)), 1, floor(block.z.div(5))), 9).mul(0.35);
        const g = clamp(t.mul(0.75).add(patch), 0, 1);
        const grass = bySeason(season, mix(lin('#6fb54a'), lin('#a6dc68'), g), mix(lin('#4b9a44'), lin('#82c95a'), g), mix(lin('#a58f42'), lin('#dcb95c'), g), mix(lin('#86a878'), lin('#a9c496'), g));
        If(top, () => { albedo.assign(grass); }).ElseIf(side.and(row.greaterThanEqual(select(column.greaterThan(0.45), 2, 3))), () => { albedo.assign(grass.mul(0.86)); });
      });
      // 會變色的樹
      If(is(2), () => {
        const t = clamp(paint.r.pow(1 / 2.2).mul(0.8).add(hp.sub(0.5).mul(0.42)), 0, 1);
        const species = paint.g.pow(1 / 2.2);
        const cherry = bySeason(season, mix(lin('#d8628f'), lin('#ffd9e6'), t), mix(lin('#2f7f3e'), lin('#8fce5e'), t), mix(lin('#a32a1c'), lin('#f58a3c'), t), mix(lin('#a9bccf'), lin('#eef5fc'), t));
        const ginkgo = bySeason(season, mix(lin('#6fae3a'), lin('#cfe584'), t), mix(lin('#4a943a'), lin('#a3d45a'), t), mix(lin('#d6901a'), lin('#ffe368'), t), mix(lin('#b3bfcb'), lin('#f2f6fb'), t));
        const camphor = bySeason(season, mix(lin('#3f8d45'), lin('#a4d468'), t), mix(lin('#2a7440'), lin('#72b555'), t), mix(lin('#4f8040'), lin('#a9b355'), t), mix(lin('#3a7350'), lin('#86b283'), t));
        albedo.assign(select(species.lessThan(0.25), cherry, select(species.lessThan(0.75), ginkgo, camphor)));
        glow.assign(albedo.mul(U.sunColor).mul(0.05)); // 葉子會透光
      });

      // 地上偶爾有花瓣、落葉
      const litter = open.greaterThan(0.5).and(top).and(is(7).or(kind.lessThan(1.5)));
      If(litter.and(hp.greaterThan(select(is(1), 0.972, 0.991))).and(nearPixel.greaterThan(0.5)), () => {
        albedo.assign(mix(albedo, bySeason(season, lin('#ffb7cf'), albedo.mul(1.06), select(hb.greaterThan(0.5), lin('#e2632c'), lin('#f0b93a')), albedo), season.x.add(season.z)));
      });

      // 冬天：露天的頂面積雪，側面上緣垂一點下來
      const snowy = season.w.greaterThan(0.5).and(open.greaterThan(0.5)).and(kind.lessThan(3.5));
      const drip = side.and(row.greaterThanEqual(select(column.greaterThan(0.62), 1, select(column.greaterThan(0.25), 2, 3))));
      If(snowy.and(top.or(drip)), () => {
        albedo.assign(mix(lin('#d9e6f4'), lin('#fbfdff'), hp.mul(0.5).add(hb.mul(0.5))));
      });

      // 方塊的邊線，近看才看得到
      const edge = min(fract(inside), fract(inside).oneMinus()).add(n.abs().mul(9));
      const line = smoothstep(0.075, 0.02, min(edge.x, min(edge.y, edge.z))).mul(smoothstep(0.075, 0.03, foot));
      albedo.mulAssign(line.mul(0.13).oneMinus());

      // 窗戶：白天映著天空，晚上透出燈光
      If(is(6), () => {
        const pane = min(edge.x, min(edge.y, edge.z)).greaterThan(0.1);
        const wink = cellHash(floor(p.div(vec3(5, 6, 5))), 4).mul(0.35).add(0.75);
        albedo.assign(mix(lin('#31415f'), U.mid.mul(0.75), 0.35));
        glow.assign(lin('#ffb14e').mul(U.lamp.mul(select(pane, 1.7, 0.7)).mul(wink)));
      });
    }
    If(is(4), () => { glow.assign(paint.mul(U.lamp.mul(2.6).add(0.12))); });
    If(is(5), () => { glow.assign(paint.mul(U.lamp.mul(1.5).add(0.55))); });
    If(is(8), () => {
      const lit = smoothstep(0, 1, U.awards.sub(info.z.mul(255)));
      albedo.assign(mix(lin('#54525c'), paint, lit));
      glow.assign(lin('#ffb055').mul(lit).mul(U.lamp.mul(2.4).add(0.9)));
    });
    If(is(11), () => { glow.assign(paint.mul(mix(0.24, 0.36, U.lamp))); });
    gAlbedo.assign(albedo);
    gGlow.assign(glow);
    return albedo.mul(ao.mul(0.55).add(0.45));
  })();
  m.emissiveNode = ambient(gAlbedo, volume(p.add(n.mul(0.9))), n, ao).add(gGlow);
  if (moving) m.positionNode = positionLocal.mul(U.pop);
  if (loose) {
    const block = floor(p.sub(n.mul(0.02)));
    // 冬天落葉樹掉一半的葉子，看得到樹枝
    const bare = info.x.mul(255).add(0.5).floor().equal(2).and(paint.g.pow(1 / 2.2).lessThan(0.75)).and(seasonAt(block).w.greaterThan(0.5)).and(cellHash(block, 6).lessThan(0.6));
    const gone = varying(U.fade.element(uint(attribute('info', 'vec4').w.mul(255).add(0.5))), 'vGone');
    m.maskNode = built(block).and(bare.not()).and(cellHash(block, 8).mul(0.98).add(0.01).greaterThan(gone));
  }
  return m;
}

/* ── 水和玻璃 ─────────────────────────────────────────────────────────────────────── */
export function waterMaterial(volume) {
  const m = new MeshLambertNodeMaterial({ transparent: true });
  const n = normalWorldGeometry;
  const p = positionWorld;
  const flat = n.y.greaterThan(0.5);
  const season = seasonAt(floor(p.sub(n.mul(0.02))));
  const ice = season.w;

  const cell = floor(p.mul(2)).div(2);
  const t = floor(U.time.mul(5)).div(5); // 水紋一格一格動，像像素動畫
  const ripple = sin(cell.x.mul(0.9).add(cell.z.mul(0.5)).add(t.mul(1.3))).add(sin(cell.z.mul(1.3).sub(cell.x.mul(0.35)).add(t.mul(0.9)))).mul(0.5);
  const glint = step(0.86, ripple).mul(step(0.35, cellHash(vec3(cell.mul(2).x, 0, cell.mul(2).z), 12)));
  const pond = mix(lin('#2b86a8'), lin('#57bcd0'), ripple.mul(0.5).add(0.5).mul(3).floor().div(3)).add(glint.mul(0.5));
  const frozen = mix(lin('#b9d9e8'), lin('#e9f4fb'), step(0.42, cellHash(vec3(floor(p.x), 0, floor(p.z)), 14)).mul(0.6)).mul(1.02);
  // 瀑布：一條一條往下掉的水
  const lane = floor(p.x.add(p.z).mul(2));
  const fall = fract(cellHash(vec3(lane, 1, 2), 13).add(floor(p.y.add(U.time.mul(18)).mul(1)).div(19)));
  const foam = step(0.62, fall);
  const falling = mix(lin('#4fb2cf'), lin('#f4fbff'), foam.mul(0.85));

  const albedo = select(flat, mix(pond, frozen, ice), falling);
  const light = volume(p.add(n));
  m.colorNode = albedo.mul(0.85);
  m.emissiveNode = ambient(albedo, light, n, float(1)).add(U.mid.mul(select(flat, 0.1, 0)));
  m.opacityNode = select(flat, mix(float(0.86), float(0.97), ice), mix(0.72, 0.95, foam));
  m.maskNode = built(floor(p.sub(n.mul(0.02))));
  return m;
}

export function glassMaterial(volume) {
  const m = new MeshLambertNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
  const n = normalWorldGeometry;
  const p = positionWorld;
  const view = normalize(cameraPosition.sub(p));
  const rim = pow(dot(n, view).abs().oneMinus(), 2);
  const light = volume(p.add(n));
  const shine = step(0.93, fract(p.x.add(p.y).add(p.z).mul(0.075))); // 玻璃上斜斜的反光
  m.colorNode = lin('#dff3f2');
  m.emissiveNode = ambient(lin('#d5efef'), light, n, float(1)).mul(0.8).add(U.mid.mul(0.2));
  m.opacityNode = float(0.07).add(rim.mul(0.26)).add(shine.mul(0.16));
  const gone = varying(U.fade.element(uint(attribute('info', 'vec4').w.mul(255).add(0.5))), 'vGone');
  m.maskNode = built(floor(p)).and(cellHash(floor(p.sub(n.mul(0.02))), 8).mul(0.98).add(0.01).greaterThan(gone));
  return m;
}

/** 玻璃管裡的水：比玻璃實一點，有一段一段的亮紋沿著管子流 */
export function flowMaterial(speed = 6) {
  const m = new MeshBasicNodeMaterial({ transparent: true });
  const p = positionWorld;
  const band = step(0.72, fract(p.x.mul(0.28).add(U.time.mul(speed * 0.1))));
  m.colorNode = mix(lin('#2f9fd6'), lin('#9fe2f5'), band.mul(0.7)).mul(U.amb.r.mul(0.5).add(0.5)).add(lin('#1a6fa0').mul(U.lamp.mul(0.5)));
  m.opacityNode = float(0.9);
  return m;
}

/* ── 天空裡的東西 ─────────────────────────────────────────────────────────────────── */
export const background = Fn(() => {
  const base = veiledSky(screenUV).toVar();
  // 星星：3 個螢幕點一格，亮度各自閃
  const cell = floor(screenCoordinate.xy.div(3)).toVar();
  const h = cellHash(vec3(cell.x, cell.y, 1), 21).toVar();
  const twinkle = sin(U.time.mul(h.mul(900).fract().mul(2.2).add(0.6)).add(h.mul(6000))).mul(0.35).add(0.65);
  const star = step(0.9975, h).mul(twinkle).mul(U.star).mul(smoothstep(1.05, 0.25, screenUV.y));
  base.addAssign(vec3(0.9, 0.95, 1).mul(star));
  // 太陽或月亮：用大像素畫，月亮有幾塊暗的
  const grid = floor(screenUV.mul(vec2(U.aspect, 1)).sub(U.orb.xy.mul(vec2(U.aspect, 1))).mul(150)).add(0.5).div(150).toVar();
  const d = length(grid).div(U.orb.z).toVar();
  const crater = step(length(grid.div(U.orb.z).sub(vec2(-0.3, -0.25))), 0.24).add(step(length(grid.div(U.orb.z).sub(vec2(0.32, 0.2))), 0.3)).add(step(length(grid.div(U.orb.z).sub(vec2(-0.1, 0.52))), 0.17));
  base.assign(mix(base, U.orbColor.mul(crater.mul(U.star).mul(-0.16).add(1)), step(d, 1).mul(U.orb.w)));
  base.addAssign(U.orbColor.mul(smoothstep(3.6, 0.6, d)).mul(U.orb.w).mul(0.16));
  return vec4(base, 1);
});

/** 方塊雲：頂面亮、底下暗，越遠越融進天空 */
export function cloudMaterial() {
  const m = new MeshBasicNodeMaterial({ fog: false });
  const n = normalWorldGeometry;
  const p = positionWorld;
  const face = n.y.mul(0.5).add(0.5);
  const sun = max(dot(n, U.sun), 0).mul(0.35).add(0.82);
  const body = mix(U.shade, U.cloud, smoothstep(0.1, 0.95, face)).mul(sun);
  const far = smoothstep(420, 900, length(cameraPosition.sub(p))).mul(0.7).add(0.1);
  const sink = smoothstep(-52, -92, p.y).mul(0.85); // 雲的底部融進下面的天空
  m.colorNode = mix(body, veiledSky(screenUV), max(far, sink));
  return m;
}

/** 飄在空中的小方塊：春天花瓣、夏夜螢火蟲、秋天落葉、冬天雪 */
export function driftMaterial() {
  const m = new SpriteNodeMaterial({ transparent: true, depthWrite: false });
  const id = float(instanceIndex);
  const h = (k) => hash(id.mul(17).add(k));
  const box = vec3(230, 76, 180);
  const place = vec2(h(1), h(3)).sub(0.5).mul(box.xz);
  const w = mix(U.from, U.to, step(length(place.sub(U.wave.xy)), U.wave.z)); // 四季的權重
  const blink = smoothstep(0.1, 1, sin(U.time.mul(h(10).mul(1.6).add(0.7)).add(h(11).mul(6.28))));
  const firefly = w.y.mul(U.lamp).mul(blink);

  m.positionNode = Fn(() => {
    const fall = w.x.mul(3.2).add(w.z.mul(4)).add(w.w.mul(5.5)).mul(h(9).mul(0.5).add(0.75));
    const fx = fract(h(1).add(U.time.mul(w.y.oneMinus()).mul(2.4 / 230)));
    const fy = fract(h(2).sub(U.time.mul(fall).div(76)));
    const sway = w.y.mul(3).add(2);
    const y = mix(fy.mul(76).sub(6), h(2).mul(13).add(1.5).add(sin(U.time.mul(h(6).mul(1.4).add(0.4))).mul(1.6)), w.y); // 螢火蟲只在草叢附近
    return vec3(
      fx.sub(0.5).mul(230).add(sin(U.time.mul(h(4).add(0.5)).add(h(5).mul(6.28))).mul(sway)),
      y,
      h(3).sub(0.5).mul(180).add(cos(U.time.mul(h(7).add(0.4)).add(h(8).mul(6.28))).mul(sway)),
    );
  })();
  // 冬天全部都是雪；秋天、春天少一點；夏天只有四分之一
  const many = step(h(13), w.w.add(w.x.mul(0.6)).add(w.z.mul(0.5)).add(w.y.mul(0.25)));
  m.scaleNode = w.x.mul(0.62).add(w.z.mul(0.72)).add(w.w.mul(0.5)).add(firefly.mul(0.55)).mul(h(12).mul(0.5).add(0.7)).mul(many).mul(smoothstep(0.7, 1, U.build));
  const day = U.amb.mul(0.9).add(U.sunColor.mul(0.35));
  const tone = h(14);
  const petal = mix(lin('#ffc2d6'), lin('#ff9dbd'), tone).mul(w.x);
  const leaf = mix(lin('#e8572c'), lin('#f5bd3d'), step(0.5, tone)).mul(w.z);
  m.colorNode = petal.add(leaf).add(lin('#ffffff').mul(w.w)).mul(day).add(lin('#f2ff8a').mul(firefly.mul(3)));
  m.opacityNode = w.y.oneMinus().mul(0.95).add(firefly);
  return m;
}

/** 螢幕、鐘面、黑板這些用 2D canvas 畫的東西。lit：黑板和日曆不會自己亮，跟著天光走 */
export function screenMaterial(map, lit = false) {
  const m = new MeshBasicNodeMaterial();
  const c = texture(map, uv()).rgb;
  m.colorNode = lit ? c.mul(U.amb.add(U.sunColor.mul(0.22)).add(lin('#ffb46a').mul(U.lamp.mul(0.4)))) : c.mul(U.lamp.mul(0.5).add(0.85));
  m.maskNode = U.build.greaterThan(0.8);
  return m;
}

/** 舞台的光束 */
export function beamMaterial(uColor) {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
  m.colorNode = uColor;
  m.opacityNode = pow(uv().y, 1.6).mul(U.lamp.mul(0.2).add(0.04));
  return m;
}

export const setColor = (u, [r, g, b], k = 1) => u.value.setRGB(r, g, b, SRGBColorSpace).multiplyScalar(k);
