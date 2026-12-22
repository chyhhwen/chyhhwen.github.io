// 3D 花園的舞台：顯示卡、光線、鏡頭、畫質控制。頁面（main.js）只告訴它「看到第幾站」和「文字佔了哪裡」。
//
// three.js 的 WebGPURenderer 在沒有 WebGPU 的瀏覽器會自動改用 WebGL 2。
// 所有檔案都在這個網站自己的網域裡，沒有 CDN、沒有第三方請求。
import {
  WebGPURenderer, PerspectiveCamera, Scene, Mesh, InstancedMesh, Sprite, BoxGeometry, DirectionalLight, PCFShadowMap, NoToneMapping,
  RenderPipeline, BufferGeometry, Sphere, Matrix4, Vector3, Color, SRGBColorSpace, HalfFloatType,
} from '../../vendor/three/three.webgpu.js';
import {
  Fn, pass, uniform, screenUV, screenCoordinate, mix, smoothstep, fog, positionWorld, cameraPosition, vec4, exp, dot, fract, vec2, sRGBTransferOETF, length,
} from '../../vendor/three/three.tsl.js';
import { bloom } from '../../vendor/three/addons/BloomNode.js';
import { U, setColor, veiledSky, lightVolume, blockMaterial, waterMaterial, glassMaterial, cloudMaterial, driftMaterial, background } from './materials.js';
import { makeActors, geometry } from './actors.js';
import { STOPS, LABELS } from './places.js';
import { random } from './kit.js';

const RAD = Math.PI / 180;
const FOV = 24;
const GRID = { ox: 124, oy: 46, oz: 88 }; // 跟 world.js 的 GRID 一樣
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const glide = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/** 在 worker 裡蓋花園；瀏覽器不能用模組 worker 就在這裡蓋 */
function build() {
  return new Promise((resolve, reject) => {
    const here = () => Promise.all([import('./world.js'), import('./cast.js')]).then(([w, c]) => resolve({ world: w.buildWorld(), cast: c.buildCast() }), reject);
    try {
      const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        worker.terminate();
        resolve(data);
      };
      worker.onerror = (e) => {
        e.preventDefault?.();
        worker.terminate();
        here();
      };
    } catch {
      here();
    }
  });
}

export async function mountGarden(canvas, { forceWebGL = false, highQuality = false, sky, onLost } = {}) {
  const building = build();
  const renderer = new WebGPURenderer({ canvas, forceWebGL, antialias: false });
  await renderer.init();
  const backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  renderer.toneMapping = NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const small = Math.min(screen.width, screen.height) < 700;
  const quality = { dpr: Math.min(devicePixelRatio || 1, highQuality ? 2 : small ? 1.5 : 1.75), least: small ? 0.9 : 0.75, shadow: small ? 1536 : 3072 };

  const { world, cast } = await building;
  const scene = new Scene();
  scene.backgroundNode = background();
  const camera = new PerspectiveCamera(FOV, 1, 20, 1500);

  /* ── 霧：越往下越濃，島的底部融進天空 ───────────────────────────────────────────── */
  const deep = smoothstep(-12, -52, positionWorld.y).mul(0.95);
  const reach = uniform(420); // 從主角後面才開始起霧；手機上鏡頭比較遠，要跟著往後
  const far = smoothstep(reach, reach.add(680), length(cameraPosition.sub(positionWorld))).mul(0.5);
  scene.fogNode = fog(veiledSky(screenUV), deep.max(far));

  /* ── 太陽（晚上是月亮） ─────────────────────────────────────────────────────────── */
  const light = new DirectionalLight(0xffffff, 3);
  light.castShadow = true;
  light.shadow.mapSize.set(quality.shadow, quality.shadow);
  Object.assign(light.shadow.camera, { left: -128, right: 128, top: 104, bottom: -104, near: 10, far: 620 });
  light.shadow.bias = -0.0006;
  light.shadow.normalBias = 0.18;
  light.shadow.radius = 1.6;
  scene.add(light, light.target);

  /* ── 島 ─────────────────────────────────────────────────────────────────────────── */
  const volume = lightVolume(world.light, GRID);
  const add = (d, material, order, receive) => {
    const m = new Mesh(geometry(d), material);
    m.receiveShadow = receive;
    m.renderOrder = order;
    m.frustumCulled = false;
    scene.add(m);
  };
  add(world.mesh.water, waterMaterial(volume), 1e4, true);
  add(world.mesh.glass, glassMaterial(volume), 1e4 + 1, false);

  // 島切成一塊一塊：每棟建築、每棵樹一塊，地面每 42 格一塊。平常用快的材質，正在出現或散掉的才換成慢的
  const tight = blockMaterial(volume);
  const loose = blockMaterial(volume, { loose: true });
  const whole = geometry(world.mesh.solid);
  const pieces = world.groups.map(({ tag, box, start, count }) => {
    const g = new BufferGeometry();
    for (const name of ['position', 'normal', 'color', 'info']) g.setAttribute(name, whole.getAttribute(name));
    g.setIndex(whole.index);
    g.setDrawRange(start, count);
    const center = new Vector3((box[0] + box[1]) / 2, (box[2] + box[3]) / 2, (box[4] + box[5]) / 2);
    g.boundingSphere = new Sphere(center, Math.hypot(box[1] - box[0], box[3] - box[2], box[5] - box[4]) / 2);
    const mesh = new Mesh(g, loose);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    return { mesh, tag, center, tree: world.objects[tag - 1]?.site === 'tree' };
  });
  const sortPieces = () => {
    let swaps = 6; // 換材質要重新準備，一格最多換幾塊，才不會卡一下
    const winter = U.to.value.w > 0 || U.from.value.w > 0;
    for (const p of pieces) {
      const gone = p.tag ? fade[p.tag] : 0;
      p.mesh.visible = gone < 1;
      const want = U.build.value < 1 || gone > 0 || (p.tree && winter) ? loose : tight;
      if (p.mesh.material !== want && (want === loose || swaps-- > 0)) p.mesh.material = want;
      p.mesh.renderOrder = p.center.distanceTo(camera.position); // 近的先畫，後面被擋住的就不用算
    }
  };

  /* ── 雲：一朵是好幾個方塊，慢慢往東飄 ───────────────────────────────────────────── */
  const r = random(7);
  const puffs = [];
  for (let i = 0; i < 46; i++) {
    const low = i < 26;
    const a = r() * Math.PI * 2;
    const reach = low ? 70 + r() * 210 : 230 + r() * 260;
    const c = { x: Math.cos(a) * reach * 1.25, y: low ? -44 - r() * 42 : -36 - r() * 60, z: Math.sin(a) * reach - 30, v: 0.6 + r() * 0.9, parts: [] };
    const n = 5 + Math.floor(r() * 6);
    const s = low ? 1 : 1.6;
    for (let k = 0; k < n; k++) {
      const u = (k / (n - 1)) * 2 - 1;
      const h = (1 - u * u) * 9 + 4 + r() * 4;
      c.parts.push([u * 26 * s + (r() - 0.5) * 6, h * 0.5 * s * 0.8, (r() - 0.5) * 16 * s, (12 + r() * 10) * s, h * s, (11 + r() * 9) * s]);
    }
    puffs.push(c);
  }
  const clouds = new InstancedMesh(new BoxGeometry(1, 1, 1), cloudMaterial(), puffs.reduce((n, c) => n + c.parts.length, 0));
  clouds.frustumCulled = false;
  scene.add(clouds);
  const mat = new Matrix4();
  const moveClouds = (t) => {
    let i = 0;
    for (const c of puffs) {
      const x = ((((c.x + t * c.v + 420) % 840) + 840) % 840) - 420;
      for (const [px, py, pz, w, h, d] of c.parts) {
        mat.makeScale(w, h, d);
        mat.setPosition(Math.round(x * 4) / 4 + px, c.y + py, c.z + pz);
        clouds.setMatrixAt(i++, mat);
      }
    }
    clouds.instanceMatrix.needsUpdate = true;
  };

  /* ── 花瓣、螢火蟲、落葉、雪 ─────────────────────────────────────────────────────── */
  const drift = new Sprite(driftMaterial());
  drift.count = small ? 700 : 1500;
  drift.frustumCulled = false;
  drift.renderOrder = 1e4 + 4;
  scene.add(drift);

  const actors = makeActors({ scene, cast, volume, route: world.route, marks: world.marks });

  /* ── 後製：光暈、文字後面的霧、把太亮的地方壓回來、抖色（漸層才不會一條一條） ─────────── */
  const scenePass = pass(scene, camera, { samples: 4, type: HalfFloatType });
  const image = scenePass.getTextureNode();
  const glow = uniform(0.3);
  const bloomPass = bloom(image, glow, 0.55, 0.95);
  const finish = (withBloom) => Fn(() => {
    const c = (withBloom ? image.rgb.add(bloomPass.rgb) : image.rgb).toVar();
    const along = mix(screenUV.x, screenUV.y.oneMinus(), U.mist.w);
    const haze = smoothstep(U.mist.y, U.mist.x, along).mul(U.mist.z);
    c.assign(mix(c, veiledSky(screenUV), haze));
    const over = c.sub(0.74).max(0);
    c.assign(c.min(0.74).add(exp(over.div(-0.26)).oneMinus().mul(0.26)));
    const noise = fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189)).sub(0.5).div(255);
    return vec4(sRGBTransferOETF(c).add(noise), 1);
  })();
  const pipeline = new RenderPipeline(renderer);
  pipeline.outputColorTransform = false;
  pipeline.outputNode = finish(true);

  /* ── 天色和季節 ─────────────────────────────────────────────────────────────────── */
  let current = sky;
  const seasons = ['spring', 'summer', 'autumn', 'winter'];
  const oneHot = (v, s) => v.set(...seasons.map((k) => (k === s ? 1 : 0)));
  let seasonNow = sky.season;
  oneHot(U.from.value, seasonNow);
  oneHot(U.to.value, seasonNow);
  let wave = 1;
  const sunDir = new Vector3();
  const tint = new Color();
  const setSky = (state) => {
    current = state;
    const c = state.colors;
    for (const k of ['top', 'mid', 'low', 'cloud', 'shade']) setColor(U[k], c[k]);
    setColor(U.amb, c.amb, c.ambPower);
    setColor(U.gnd, c.gnd, c.ambPower);
    const [vr, vg, vb] = tint.setRGB(...state.veilColor, SRGBColorSpace).toArray();
    U.veil.value.set(vr, vg, vb, state.veil);
    U.lamp.value = c.lamp;
    U.star.value = c.star;
    // 太陽下山之後換月亮；交接的時候光最弱，看不出方向換了
    const day = state.alt > -5;
    const alt = day ? clamp(state.alt, 9, 56) : 40;
    const az = ((day ? state.az : 215) - 26) * RAD;
    sunDir.set(Math.sin(az) * Math.cos(alt * RAD), Math.sin(alt * RAD), -Math.cos(az) * Math.cos(alt * RAD));
    U.sun.value.copy(sunDir);
    light.position.copy(sunDir).multiplyScalar(300);
    light.color.setRGB(...c.light, SRGBColorSpace);
    light.intensity = c.power * clamp(Math.abs(state.alt + 5) / 2.5, 0.15, 1);
    U.sunColor.value.copy(light.color).multiplyScalar(light.intensity / Math.PI);
    glow.value = lerp(0.12, small ? 0.42 : 0.62, c.lamp);
    if (state.season !== seasonNow) {
      U.from.value.copy(U.to.value);
      seasonNow = state.season;
      oneHot(U.to.value, seasonNow);
      wave = 0;
    }
    light.shadow.needsUpdate = true;
  };

  /* ── 鏡頭 ───────────────────────────────────────────────────────────────────────── */
  const size = { w: 1, h: 1 };
  /** 頁面給的：t 看到第幾站（可以有小數）；rect 主角要放在畫面哪一塊（0–1）；mist 文字後面的霧 */
  const goal = { t: 0, rect: [0, 0, 1, 1], mist: [0, 0.5, 0, 0], awards: 0 };
  const now = { t: 0, rect: [0, 0, 1, 1], mist: [0, 0.5, 0, 0], awards: 0, map: 0 };
  const orbit = { on: false, az: -14, el: 38, zoom: 1, vaz: 0 };
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  const look = new Vector3();

  const shot = (t) => {
    const i = clamp(Math.floor(t), 0, STOPS.length - 1);
    const a = STOPS[i];
    const b = STOPS[Math.min(STOPS.length - 1, i + 1)];
    const f = glide(clamp(t - i));
    const travel = Math.hypot(...a.look.map((v, k) => v - b.look[k]));
    const arc = Math.sin(f * Math.PI) * clamp(travel / 70);
    return {
      look: a.look.map((v, k) => lerp(v, b.look[k], f)),
      rx: Math.exp(lerp(Math.log(a.rx ?? a.r), Math.log(b.rx ?? b.r), f)) * (1 + arc * 0.35),
      ry: Math.exp(lerp(Math.log(a.ry ?? a.r), Math.log(b.ry ?? b.r), f)) * (1 + arc * 0.35),
      az: lerp(a.az, b.az, f),
      el: lerp(a.el, b.el, f) + arc * 7,
      orb: [0, 1, 2].map((k) => lerp((a.orb ?? [1.2, -0.3, 0.06])[k], (b.orb ?? [1.2, -0.3, 0.06])[k], f)),
    };
  };
  const overview = { look: [-2, 4, -2], rx: 118, ry: 74 };

  /* ── 誰擋住主角，誰就散掉 ───────────────────────────────────────────────────────── */
  const fade = U.fade.array;
  const right = new Vector3();
  const up = new Vector3();
  const ahead = new Vector3();
  const corner = new Vector3();
  const clearView = (dt, rx, ry, d) => {
    ahead.copy(look).sub(camera.position).normalize();
    right.crossVectors(ahead, up.set(0, 1, 0)).normalize();
    up.crossVectors(right, ahead);
    const i = Math.floor(now.t);
    const keep = [...(STOPS[i]?.site ?? []), ...(now.t > i ? STOPS[i + 1]?.site ?? [] : [])];
    const clear = STOPS[Math.round(now.t)]?.clear ?? [];
    const busy = rx < 62 && now.map < 0.3;
    world.objects.forEach((o, k) => {
      let hide = 0;
      if (busy && clear.includes(o.site)) hide = 1;
      else if (busy && !keep.includes(o.site)) {
        const [x0, x1, y0, y1, z0, z1] = o.box;
        const depth = corner.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).sub(camera.position).dot(ahead);
        if (depth < d - rx * 0.3) {
          // 把這個東西的範圍投影到主角那一面，看蓋掉多少
          let [a0, a1, b0, b1] = [Infinity, -Infinity, Infinity, -Infinity];
          for (let c = 0; c < 8; c++) {
            corner.set(c & 1 ? x1 : x0, c & 2 ? y1 : y0, c & 4 ? z1 : z0).sub(camera.position);
            const s = d / Math.max(6, corner.dot(ahead));
            const a = corner.dot(right) * s;
            const b = corner.dot(up) * s;
            a0 = Math.min(a0, a);
            a1 = Math.max(a1, a);
            b0 = Math.min(b0, b);
            b1 = Math.max(b1, b);
          }
          const w = Math.min(a1, rx * 0.95) - Math.max(a0, -rx * 0.95);
          const h = Math.min(b1, ry * 0.95) - Math.max(b0, -ry * 0.6);
          const share = w > 0 && h > 0 ? (w * h) / (rx * ry) : 0;
          if (depth < 6 || share > (o.hiding ? 0.012 : 0.04)) hide = 1; // 散掉之後要讓開很多才會回來，不會來回閃
        }
      }
      o.hiding = hide;
      fade[k + 1] = clamp(fade[k + 1] + (hide ? dt : -dt) * 2);
      o.gone = fade[k + 1] > 0.5;
    });
  };
  const goneSites = (site) => world.objects.some((o) => o.site === site && o.gone);

  const placeCamera = (time, dt = 0) => {
    const s = shot(now.t);
    const m = glide(now.map);
    const rect = now.rect.map((v, i) => lerp(v, [0.02, 0.06, 0.98, 0.94][i], m));
    look.set(...s.look.map((v, i) => lerp(v, overview.look[i], m)));
    const rx = lerp(s.rx, overview.rx / orbit.zoom, m);
    const ry = lerp(s.ry, overview.ry / orbit.zoom, m);
    const az = (lerp(s.az, orbit.az, m) + (Math.sin(time * 0.21) * 1.3 + pointer.sx * 3.2) * (1 - m)) * RAD;
    const el = (lerp(s.el, orbit.el, m) + (Math.sin(time * 0.17) * 0.5 - pointer.sy * 1.6) * (1 - m)) * RAD;
    const focal = 0.5 / Math.tan((FOV * RAD) / 2);
    const w = ((rect[2] - rect[0]) * size.w) / size.h;
    const h = rect[3] - rect[1];
    const d = Math.max((focal * rx * 2) / w, (focal * ry * 2) / h);
    camera.position.set(look.x + Math.sin(az) * Math.cos(el) * d, look.y + Math.sin(el) * d, look.z + Math.cos(az) * Math.cos(el) * d);
    camera.lookAt(look);
    camera.near = Math.max(4, d - 330);
    camera.far = d + 900;
    reach.value = Math.max(420, d + 60);
    camera.setViewOffset(size.w, size.h, (0.5 - (rect[0] + rect[2]) / 2) * size.w, (0.5 - (rect[1] + rect[3]) / 2) * size.h, size.w, size.h);
    clearView(dt, rx, ry, d);
    U.mist.value.set(now.mist[0], now.mist[1], now.mist[2] * (1 - m), now.mist[3]);
    U.aspect.value = size.w / size.h;
    // 天上的太陽或月亮
    const low = current.alt > -5 && current.alt < 26;
    const night = current.alt <= -7;
    const tall = clamp((1.1 - U.aspect.value) / 0.5); // 直的畫面比較窄，太陽、月亮要小一點、讓開中間的人
    const rise = s.orb[1] + (low ? (12 - current.alt) * 0.006 : 0);
    U.orb.value.set(lerp(s.orb[0], 0.8, tall), lerp(rise, rise * 0.7 + 0.03, tall), s.orb[2] * (low ? 1.15 : 1) * lerp(1, 0.6, tall), night || low ? 1 - m : 0);
    U.orbColor.value.setRGB(...(night ? [0.98, 0.95, 0.84] : current.colors.light), SRGBColorSpace).multiplyScalar(night ? 0.76 : 1.5);
  };

  const resize = () => {
    size.w = Math.max(1, canvas.clientWidth);
    size.h = Math.max(1, canvas.clientHeight);
    renderer.setPixelRatio(quality.dpr);
    renderer.setSize(size.w, size.h, false);
    camera.aspect = size.w / size.h;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(canvas);
  resize();
  setSky(sky);

  /* ── 每一格 ─────────────────────────────────────────────────────────────────────── */
  let active = false;
  let last = 0;
  let time = 0;
  let started = 0;
  let frames = 0;
  let slow = 0;
  let shadowTick = 0;
  let labels = null;
  const v = new Vector3();
  light.shadow.autoUpdate = false;

  const frame = (ms) => {
    const gapMs = last ? ms - last : 16;
    last = ms;
    const dt = Math.min(0.05, gapMs / 1000);
    time += dt;
    U.time.value = time;
    const follow = (rate) => 1 - Math.exp(-dt * rate);
    const k = follow(5.5);
    now.t = Math.abs(goal.t - now.t) > 2.2 ? goal.t - Math.sign(goal.t - now.t) * 2.2 : lerp(now.t, goal.t, k);
    if (Math.abs(goal.t - now.t) < 0.0004) now.t = goal.t;
    now.rect = now.rect.map((a, i) => lerp(a, goal.rect[i], k));
    now.mist = now.mist.map((a, i) => (i === 3 ? goal.mist[3] : lerp(a, goal.mist[i], k)));
    now.awards = lerp(now.awards, goal.awards, follow(4));
    now.map = clamp(now.map + (orbit.on ? dt : -dt) * 1.1);
    U.awards.value = now.awards;
    pointer.sx = lerp(pointer.sx, pointer.x, follow(3));
    pointer.sy = lerp(pointer.sy, pointer.y, follow(3));
    if (Math.abs(orbit.vaz) > 0.01) {
      orbit.az += orbit.vaz * dt;
      orbit.vaz *= Math.exp(-dt * 3);
    }
    if (U.build.value < 1) U.build.value = clamp((time - started) / 2.6);
    if (wave < 1) wave = clamp(wave + dt / 1.7);
    U.wave.value.set(look.x, look.z, wave * wave * 290 + wave * 10);
    if (wave === 1) U.from.value.copy(U.to.value);

    placeCamera(time, dt);
    sortPieces();
    moveClouds(time);
    actors.update(time, dt, now.t, camera, current, goneSites);
    // 影子隔一格更新一次就夠；換天色、開場的時候每格更新
    if (++shadowTick % 2 === 0 || U.build.value < 1 || wave < 1) light.shadow.needsUpdate = true;
    pipeline.render();

    if (labels && now.map > 0.02) {
      labels(LABELS.map(([id, x, y, z]) => {
        v.set(x, y, z).project(camera);
        return [id, (v.x * 0.5 + 0.5) * size.w, (-v.y * 0.5 + 0.5) * size.h, now.map];
      }));
    }

    // 畫質控制：連續太慢就降解析度，再不行就關掉光暈
    if (!highQuality && ++frames > 60 && !document.hidden) {
      slow = gapMs > 24 && gapMs < 400 ? slow + 1 : Math.max(0, slow - 0.5);
      if (slow > 24) {
        slow = 0;
        frames = 0;
        if (quality.dpr > quality.least) {
          quality.dpr = Math.max(quality.least, quality.dpr * 0.82);
          resize();
        } else if (glow.value) {
          pipeline.outputNode = finish(false);
          pipeline.needsUpdate = true;
          glow.value = 0;
        }
      }
    }
  };

  const setActive = (on) => {
    if (on === active) return;
    active = on;
    last = 0;
    renderer.setAnimationLoop(on ? frame : null);
  };
  document.addEventListener('visibilitychange', () => {
    if (active) renderer.setAnimationLoop(document.hidden ? null : frame);
    last = 0;
  });

  // 顯示卡中途罷工（驅動更新、記憶體不夠）：停下來，讓頁面改放圖片
  const lost = renderer.onDeviceLost;
  renderer.onDeviceLost = (info) => {
    lost.call(renderer, info);
    setActive(false);
    onLost?.(info.message);
  };

  U.build.value = 0;
  placeCamera(0);
  if (pieces[0]) pieces[0].mesh.material = tight; // 兩種材質都先編好，第一次換的時候才不會卡
  await renderer.compileAsync(scene, camera).catch(() => {});
  started = time;

  return {
    backend,
    stops: STOPS.map((s) => s.id),
    goal,
    /** 不用慢慢移過去，直接到位（一開頁、重新整理的時候） */
    jump() {
      Object.assign(now, { t: goal.t, rect: [...goal.rect], mist: [...goal.mist], awards: goal.awards });
      placeCamera(time, 9);
      actors.settle(now.t);
    },
    /** 開場動畫直接跳到蓋好 */
    finishBuild() {
      U.build.value = 1;
    },
    /** 貓在畫面上的位置和大小（看不到就是 null） */
    catOnScreen() {
      v.copy(actors.cat.position);
      v.y += 3;
      const d = v.distanceTo(camera.position);
      v.project(camera);
      if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || v.z > 1) return null;
      const r = Math.max(26, (3.4 * size.h) / (2 * Math.tan((FOV * RAD) / 2) * d));
      return { x: (v.x * 0.5 + 0.5) * size.w, y: (0.5 - v.y * 0.5) * size.h, r };
    },
    pointer,
    orbit,
    setSky,
    setActive,
    pet: actors.pet,
    onLabels: (fn) => (labels = fn),
    /** 截圖用：停在固定的時間 */
    still(seconds) {
      time = seconds;
      wave = 1;
      U.build.value = 1;
      placeCamera(time, 9);
      for (let i = 0; i < 12; i++) frame(last + 50);
    },
    stats: () => ({ dpr: quality.dpr, calls: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles }),
  };
}
