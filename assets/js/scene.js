/**
 * 小赤 — WebGPU particle stage
 *
 * One GPU particle system (Three.js WebGPURenderer + TSL compute shaders) that morphs between six
 * shapes while the page scrolls: 赤 glyph → ringed orb → gear → galaxy → network → sunset sea.
 * Each shape is placed on an HTML element marked [data-anchor], so CSS decides where the 3D goes.
 * Three.js falls back to WebGL 2 by itself when WebGPU is not available.
 *
 * Everything is loaded from this site's own origin: no CDN, no third-party requests.
 */
import {
  WebGPURenderer, PerspectiveCamera, Scene, Color, Sprite, SpriteNodeMaterial, AdditiveBlending,
  RenderPipeline, Vector2, Vector3, Matrix3, Matrix4, Euler, Plane, Raycaster, NeutralToneMapping,
} from '../vendor/three/three.webgpu.js';
import {
  Fn, uniform, uniformArray, float, int, uint, vec2, vec3, color, hash, instanceIndex, instancedArray, cameraPosition,
  mix, smoothstep, step, select, sin, cos, sqrt, exp, pow, abs, floor, fract, uv, pass, mx_noise_vec3,
} from '../vendor/three/three.tsl.js';
import { bloom } from '../vendor/three/addons/BloomNode.js';

const TAU = Math.PI * 2;
const FOV = 40;
const CAM_Z = 12;
const TAN_HALF = Math.tan((FOV * Math.PI) / 360);
const VIS_H = 2 * CAM_Z * TAN_HALF; // visible height of the z = 0 plane, in world units

const SHAPES = ['glyph', 'orb', 'gear', 'galaxy', 'network', 'sea'];
const SEA = SHAPES.indexOf('sea'); // the sea fills the camera view; every other shape sits on an anchor box
const FILL = [0.95, 0.9, 0.95, 0.98, 0.95]; // shape size relative to its anchor box
const DUST = 0.08; // share of particles that float freely as ambient dust

// Sunset sea, in world units (the sea is laid out in camera space, not on an anchor box)
const SEA_Y = -1.5;
const D_NEAR = 3.5;
const D_FAR = 44;

/* ------------------------------------------------------------------------------------------------
 * CPU side: rasterise 赤 with the self-hosted display font and sample points from it
 * ---------------------------------------------------------------------------------------------- */
async function sampleGlyph(count) {
  const stack = '"Chi Display", "Noto Serif TC", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", serif';
  try {
    await document.fonts.load('900 200px "Chi Display"', '赤');
  } catch {
    /* fall back to system fonts */
  }

  const S = 384;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const draw = (ch, font) => {
    ctx.clearRect(0, 0, S, S);
    ctx.font = `900 ${Math.round(S * 0.84)}px ${font}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText(ch);
    const w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
    const h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    ctx.fillStyle = '#fff';
    ctx.fillText(ch, (S - w) / 2 + m.actualBoundingBoxLeft, (S - h) / 2 + m.actualBoundingBoxAscent);
    const { data } = ctx.getImageData(0, 0, S, S);
    let sum = 0;
    for (let i = 3; i < data.length; i += 4) sum += data[i];
    return { data, sum };
  };

  // A system without a CJK font draws 赤 as the same "tofu" box as an unassigned code point.
  let glyph = draw('赤', stack);
  const tofu = draw('\u{10FFFD}', stack);
  if (glyph.sum === 0 || Math.abs(glyph.sum - tofu.sum) / glyph.sum < 0.02) {
    glyph = draw('C', 'system-ui, sans-serif'); // "C" for chyhhwen
  }

  const { data } = glyph;
  const alpha = (x, y) => data[(y * S + x) * 4 + 3];
  const fill = [];
  const edge = [];
  for (let y = 1; y < S - 1; y++) {
    for (let x = 1; x < S - 1; x++) {
      if (alpha(x, y) < 128) continue;
      fill.push(x, y);
      if (alpha(x - 1, y) < 128 || alpha(x + 1, y) < 128 || alpha(x, y - 1) < 128 || alpha(x, y + 1) < 128) {
        edge.push(x, y);
      }
    }
  }

  // Front and back faces plus extruded edges: reads as a solid 3D glyph when it turns.
  const out = new Float32Array(count * 3);
  const T = 0.05;
  for (let i = 0; i < count; i++) {
    const onEdge = Math.random() < 0.3;
    const src = onEdge ? edge : fill;
    const j = (Math.random() * (src.length / 2)) | 0;
    out[i * 3] = (src[j * 2] + Math.random() - 0.5) / S - 0.5;
    out[i * 3 + 1] = 0.5 - (src[j * 2 + 1] + Math.random() - 0.5) / S;
    out[i * 3 + 2] = onEdge ? (Math.random() * 2 - 1) * T : (Math.random() < 0.5 ? -T : T) + (Math.random() - 0.5) * 0.012;
  }
  return out;
}

function scatter(count) {
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = Math.random() * 2 - 1;
    const a = Math.random() * TAU;
    const s = Math.sqrt(1 - u * u);
    const r = 7 + Math.random() * 11;
    out[i * 3] = Math.cos(a) * s * r;
    out[i * 3 + 1] = u * r * 0.6;
    out[i * 3 + 2] = Math.sin(a) * s * r - 3;
  }
  return out;
}

// The projects network: nodes on (and a few inside) a sphere, each linked to its three nearest
// neighbours. Only this small graph goes to the GPU, as two uniform arrays; each particle then picks
// its node, link or packet from hashes. (No per-particle buffers: WebGL 2's compute fallback can
// read at most four storage buffers, and the particle system already uses all four.)
function buildNetwork() {
  let seed = 0x2f6b1a; // mulberry32: the same network on every visit
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const nodes = [];
  const SHELL = 24;
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < SHELL; i++) {
    const y = 1 - (2 * (i + 0.5)) / SHELL;
    const r = Math.sqrt(1 - y * y);
    const R = 0.42 + (rand() - 0.5) * 0.08;
    nodes.push([Math.cos(i * golden) * r * R, y * R, Math.sin(i * golden) * r * R]);
  }
  for (let i = 0; i < 6; i++) {
    const u = rand() * 2 - 1;
    const ang = rand() * TAU;
    const R = 0.1 + rand() * 0.16;
    const s = Math.sqrt(1 - u * u);
    nodes.push([Math.cos(ang) * s * R, u * R, Math.sin(ang) * s * R]);
  }

  const d2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
  const links = new Map();
  nodes.forEach((p, i) => {
    nodes
      .map((q, j) => [j, d2(p, q)])
      .filter(([j]) => j !== i)
      .sort((x, y) => x[1] - y[1])
      .slice(0, 3)
      .forEach(([j]) => links.set(`${Math.min(i, j)}-${Math.max(i, j)}`, [Math.min(i, j), Math.max(i, j)]));
  });
  return { nodes, links: [...links.values()] };
}

/* ------------------------------------------------------------------------------------------------
 * GPU side: buffers, uniforms, the compute shader and the sprite material (all TSL)
 * ---------------------------------------------------------------------------------------------- */
function buildSystem(count, glyphPoints, network) {
  const positions = instancedArray(scatter(count), 'vec3');
  const velocities = instancedArray(count, 'vec3');
  const colors = instancedArray(count, 'vec3');
  const glyph = instancedArray(glyphPoints, 'vec3');
  const netNodes = uniformArray(network.nodes.map(([x, y, z]) => new Vector3(x, y, z)), 'vec3');
  const netLinks = uniformArray(network.links.map(([i, j]) => new Vector2(i, j)), 'vec2');
  const NODES = network.nodes.length;
  const LINKS = network.links.length;
  const PACKETS = 64;

  const U = {
    time: uniform(0),
    dt: uniform(1 / 60),
    damping: uniform(0.93),
    colorLerp: uniform(0.05),
    spring: uniform(9),
    noise: uniform(0.5),
    morph: uniform(0),
    from: SHAPES.map(() => uniform(0)),
    to: SHAPES.map(() => uniform(0)),
    rot: FILL.map(() => uniform(new Matrix3())),
    scale: FILL.map(() => uniform(1)),
    offset: FILL.map(() => uniform(new Vector3())),
    aspect: uniform(1),
    seaShift: uniform(0),
    dustSize: uniform(new Vector3(20, 12, 0)),
    rayO: uniform(new Vector3(0, 0, CAM_Z)),
    rayD: uniform(new Vector3(0, 0, -1)),
    pointerOn: uniform(0),
    pointerVel: uniform(new Vector3()),
    radius: uniform(1.1),
    repel: uniform(26),
    stir: uniform(2.2),
    shockO: uniform(new Vector3()),
    shockT: uniform(99),
    shockA: uniform(0),
    size: uniform(0.03),
    gain: uniform(1),
    // brightness of each shape relative to the others (the sea's entry also covers the dust)
    rel: SHAPES.map(() => uniform(1)),
  };

  const rnd = (seed) => hash(instanceIndex.add(uint(seed)));
  const dustMask = () => step(1 - DUST, rnd(17));

  const rotX = (v, a) => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return vec3(v.x, v.y.mul(c).sub(v.z.mul(s)), v.y.mul(s).add(v.z.mul(c)));
  };
  const rotZ = (v, a) => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return vec3(v.x.mul(c).sub(v.y.mul(s)), v.x.mul(s).add(v.y.mul(c)), v.z);
  };
  const place = (local, k) => U.rot[k].mul(local).mul(U.scale[k]).add(U.offset[k]);

  const wave = (x, z, t) =>
    sin(x.mul(0.55).add(z.mul(0.35)).add(t.mul(0.9))).mul(0.16)
      .add(sin(x.mul(-0.3).add(z.mul(0.8)).add(t.mul(1.3))).mul(0.1))
      .add(sin(x.mul(1.3).sub(z.mul(0.5)).add(t.mul(1.9))).mul(0.05))
      .add(sin(z.mul(1.7).add(x.mul(0.25)).add(t.mul(2.3))).mul(0.035));

  const update = Fn(() => {
    const pos = positions.element(instanceIndex);
    const vel = velocities.element(instanceIndex);
    const col = colors.element(instanceIndex);

    const r1 = rnd(1).toVar();
    const r2 = rnd(2).toVar();
    const r3 = rnd(3).toVar();
    const r4 = rnd(4).toVar();
    const r5 = rnd(5).toVar();
    const r6 = rnd(6).toVar();
    const dust = dustMask().toVar();
    const sparkle = step(0.95, rnd(7)).toVar();

    // Morph weights: every particle switches shape at its own moment, so shapes flow into each other.
    const lag = rnd(8).mul(0.45);
    const m = smoothstep(lag, lag.add(0.55), U.morph).toVar();
    const w = (k) => U.from[k].mul(m.oneMinus()).add(U.to[k].mul(m));

    // 0 — 赤 glyph (sampled on the CPU)
    const pGlyph = place(glyph.element(instanceIndex), 0);
    const cGlyph = mix(color('#ff2a12'), color('#ff9a3c'), r2.mul(r2)).mul(r3.mul(0.6).add(0.7));

    // 1 — ringed orb with latitude lines
    const u = r1.mul(2).sub(1);
    const uq = mix(u, floor(u.mul(9)).add(0.5).div(9), step(0.5, r6));
    const ph = r2.mul(TAU);
    const sxz = sqrt(float(1).sub(uq.mul(uq)));
    const shell = vec3(sxz.mul(cos(ph)), uq, sxz.mul(sin(ph))).mul(r3.mul(0.02).add(0.34));
    const ringR = mix(float(0.47), float(0.64), r3.mul(r3));
    const ring = rotZ(rotX(vec3(cos(ph).mul(ringR), r1.sub(0.5).mul(0.012), sin(ph).mul(ringR)), 1.12), -0.38);
    const isRing = step(0.7, r4);
    const pOrb = place(mix(shell, ring, isRing), 1);
    const cOrb = mix(
      mix(color('#bfdcff'), color('#ffffff'), r5).mul(0.6),
      mix(color('#ff4d2e'), color('#ffc06a'), r5).mul(1.1),
      isRing,
    );

    // 2 — gear (robotics): 10 teeth, a hub and five spokes, with crisp contours
    const TEETH = 10;
    const a = r1.mul(TAU);
    const f = fract(r1.mul(TEETH));
    const tooth = smoothstep(0.04, 0.14, f).mul(float(1).sub(smoothstep(0.46, 0.56, f)));
    const R = mix(float(0.4), float(0.5), tooth);
    const RIN = 0.27;
    const dir = vec2(cos(a), sin(a));
    const areaR = sqrt(mix(float(RIN * RIN), R.mul(R), r2));
    const edgeR = select(r3.lessThan(0.5), R, float(RIN));
    const body = dir.mul(select(r4.lessThan(0.34), edgeR, areaR));
    const hub = dir.mul(mix(float(0.07), float(0.13), r2));
    const sa = floor(r3.mul(5)).mul(TAU / 5).add(0.3);
    const sdir = vec2(cos(sa), sin(sa));
    const spoke = sdir.mul(mix(float(0.12), float(0.28), r2)).add(vec2(sdir.y.negate(), sdir.x).mul(r4.sub(0.5).mul(0.06)));
    const g2 = select(r5.lessThan(0.7), body, select(r5.lessThan(0.82), hub, spoke));
    const pGear = place(vec3(g2.x, g2.y, r6.sub(0.5).mul(0.08)), 2);
    const cGear = mix(mix(color('#ff6a26'), color('#ffb35c'), r2), color('#fff1e0'), step(0.88, rnd(9))).mul(0.5);

    // 3 — spiral galaxy (the journey), three arms and a bright core
    const arm = floor(r1.mul(3));
    const t = pow(r2, 0.75);
    const rad = t.mul(0.47).add(0.03);
    const gss = r3.add(r4).add(r5).sub(1.5);
    const ang = arm.mul(TAU / 3).add(rad.mul(9.5)).add(gss.mul(0.55).mul(float(1.2).sub(t)));
    const armP = vec3(cos(ang).mul(rad), gss.mul(0.035).mul(float(1).sub(t.mul(0.6))), sin(ang).mul(rad));
    const jit = vec3(r4.sub(0.5), r5.sub(0.5), r6.sub(0.5)).mul(t.mul(0.06).add(0.012));
    const cu = r3.mul(2).sub(1);
    const cph = r6.mul(TAU);
    const cs = sqrt(float(1).sub(cu.mul(cu)));
    const core = vec3(cs.mul(cos(cph)), cu.mul(0.5), cs.mul(sin(cph))).mul(r5.mul(r5).mul(0.11));
    const isCore = step(0.84, rnd(10));
    const pGal = place(mix(armP.add(jit), core, isCore), 3);
    const galArm = mix(mix(color('#fff0d6'), color('#ffb35c'), smoothstep(0.03, 0.22, rad)), color('#ff4d2e'), smoothstep(0.2, 0.5, rad));
    const cGal = mix(mix(galArm, color('#fff4e0'), isCore), color('#bcd7ff'), sparkle).mul(0.45);

    // 4 — network (projects): glowing nodes, links, and packets shuttling between the nodes
    const kind = rnd(40);
    const isNode = float(1).sub(step(0.2, kind)); // 20 % glow on the nodes
    const isPacket = step(0.93, kind); //            7 % ride in packets, the rest draw the links
    const gauss = (k) => rnd(k).add(rnd(k + 1)).add(rnd(k + 2)).sub(1.5).mul(2); // ≈ normal, sd 1
    const node = netNodes.element(int(floor(rnd(44).mul(NODES))));
    const pNode = node.add(vec3(gauss(45), gauss(48), gauss(51)).mul(pow(rnd(54), 4).mul(0.03).add(0.009)));
    const packet = uint(floor(rnd(55).mul(PACKETS))).mul(uint(5));
    const link = netLinks.element(int(floor(mix(rnd(56), hash(packet.add(uint(1))), isPacket).mul(LINKS))));
    const speed = hash(packet.add(uint(2))).mul(0.16).add(0.08).mul(isPacket);
    const phase = mix(rnd(57), hash(packet.add(uint(3))).add(rnd(58).sub(0.5).mul(0.03)), isPacket);
    const along = float(1).sub(abs(fract(phase.add(U.time.mul(speed))).mul(2).sub(1))); // ping-pong
    const jitter = vec3(rnd(59), rnd(60), rnd(61)).sub(0.5).mul(mix(float(0.004), float(0.012), isPacket));
    const pLink = mix(netNodes.element(int(link.x)), netNodes.element(int(link.y)), along).add(jitter);
    const pNet = place(mix(pLink, pNode, isNode), 4);
    const pulse = sin(U.time.mul(2.2).add(r6.mul(TAU))).mul(0.3).add(0.85);
    const cNet = mix(
      mix(color('#6f9be0').mul(0.45), color('#eaf4ff').mul(pulse.mul(0.8)), isNode),
      mix(color('#ff4d2e'), color('#ffc06a'), r5).mul(1.5),
      isPacket,
    );

    // 5 — sunset sea: a wave field filling the camera frustum, with a setting red sun (赤日)
    const sd = pow(r2, 0.85);
    const dist = float(1).div(mix(float(1 / D_NEAR), float(1 / D_FAR), sd));
    const sx = r1.mul(2).sub(1).mul(dist.mul(TAN_HALF).mul(U.aspect).mul(1.15));
    const sz = float(CAM_Z).sub(dist);
    const h = wave(sx, sz, U.time).toVar();
    const seaP = vec3(sx, h.add(SEA_Y).add(U.seaShift.mul(dist).mul(TAN_HALF)), sz);
    const dSun = D_FAR * 1.03;
    const sunR = dSun * TAN_HALF * 0.12;
    const sA = r1.mul(Math.PI);
    const sRr = sqrt(r2).mul(sunR);
    const sunP = vec3(cos(sA).mul(sRr), sin(sA).mul(sRr).add(U.seaShift.mul(dSun * TAN_HALF)).add(SEA_Y), CAM_Z - dSun);
    const isSun = step(0.955, rnd(11));
    const pSea = mix(seaP, sunP, isSun);
    // Near water is dark, the far water mirrors the sky; a warm glitter road runs from the sun to the viewer.
    const crest = smoothstep(0.02, 0.3, h);
    const glitterK = float(1.6).div(U.aspect).max(1).pow(0.6).mul(8); // keep the road narrow on portrait screens
    const glitter = exp(abs(sx.div(dist)).mul(glitterK).negate());
    const seaCol = mix(color('#0b2a5c'), color('#7cc6ff'), crest).mul(mix(float(0.16), float(1.1), sd));
    const warm = mix(color('#ff4a1c'), color('#ffb35c'), crest).mul(glitter.mul(crest.mul(1.3).add(0.15)).mul(mix(float(0.5), float(1.4), sd)));
    const sunCol = mix(color('#ffd08a'), color('#ff3216'), sqrt(r2)).mul(1.6);
    const cSea = mix(seaCol.mul(glitter.mul(-0.75).add(1)).add(warm), sunCol, isSun);

    // Ambient dust
    const dustP = vec3(r1.sub(0.5).mul(U.dustSize.x), r2.sub(0.5).mul(U.dustSize.y), r3.mul(9).sub(7));
    const cDust = mix(color('#8ea6c8'), color('#e3cfa6'), r4).mul(0.55);

    const shapeP = [pGlyph, pOrb, pGear, pGal, pNet, pSea];
    const shapeC = [cGlyph, cOrb, cGear, cGal, cNet, cSea];
    const sum = (f) => SHAPES.map((_, k) => f(k)).reduce((acc, v) => acc.add(v));
    const target = mix(sum((k) => shapeP[k].mul(w(k))), dustP, dust);
    const shapeCol = sum((k) => shapeC[k].mul(w(k)));
    const relW = sum((k) => U.rel[k].mul(w(k)));
    const tcol = mix(mix(shapeCol, color('#fff1e0'), sparkle.mul(0.55)).mul(relW), cDust.mul(U.rel[SEA]), dust);

    // Forces: spring to the target, curl-ish flow noise, pointer repulsion + stir, click shockwave
    const acc = target.sub(pos).mul(U.spring.mul(r6.mul(0.9).add(0.55))).toVar();
    const n = mx_noise_vec3(pos.mul(0.5).add(vec3(0, U.time.mul(0.09), U.time.mul(0.05))));
    acc.addAssign(n.mul(U.noise).mul(dust.mul(1.6).add(1)));

    const rel = pos.sub(U.rayO);
    const perp = rel.sub(U.rayD.mul(rel.dot(U.rayD)));
    const pd = perp.length().max(0.0001);
    const fall = float(1).sub(smoothstep(float(0), U.radius, pd));
    const f2 = fall.mul(fall).mul(U.pointerOn);
    acc.addAssign(perp.div(pd).mul(f2.mul(U.repel)));
    acc.addAssign(U.pointerVel.mul(f2.mul(U.stir)));

    const sv = pos.sub(U.shockO);
    const sl = sv.length().max(0.0001);
    const front = sl.sub(U.shockT.mul(7.5));
    acc.addAssign(sv.div(sl).mul(exp(front.mul(front).mul(-2.2)).mul(U.shockA)));

    vel.assign(vel.add(acc.mul(U.dt)).mul(U.damping));
    pos.addAssign(vel.mul(U.dt));
    col.assign(mix(col, tcol, U.colorLerp));
  });

  const compute = update().compute(count).setName('Stage particles');

  const material = new SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
  const posAttr = positions.toAttribute();
  material.positionNode = posAttr;
  const sizeR = hash(instanceIndex.add(uint(31)));
  // Beyond the z = 0 plane, grow sprites with distance so far particles (sea horizon, sun, dust)
  // never shrink below a pixel and vanish; very close ones shrink so they don't blow up into haze.
  const camDist = posAttr.sub(cameraPosition).length();
  const distScale = camDist.div(CAM_Z).max(1).mul(camDist.div(7.5).min(1));
  material.scaleNode = U.size.mul(sizeR.mul(sizeR).mul(1.4).add(0.5)).mul(mix(float(1), float(0.8), dustMask())).mul(distScale);
  const hot = smoothstep(1.5, 9, velocities.toAttribute().length());
  material.colorNode = colors.toAttribute().add(color('#ffb08a').mul(hot.mul(0.45))).mul(U.gain);
  material.opacityNode = float(1).sub(uv().sub(0.5).length().mul(2)).clamp(0, 1).pow(1.6);

  const sprite = new Sprite(material);
  sprite.count = count;
  sprite.frustumCulled = false;

  return { sprite, compute, U };
}

/* ------------------------------------------------------------------------------------------------
 * Stage: renderer, scroll choreography, pointer, quality governor
 * ---------------------------------------------------------------------------------------------- */
export async function mountStage(canvas, { forceWebGL = false, highQuality = false } = {}) {
  const renderer = new WebGPURenderer({ canvas, antialias: false, alpha: false, forceWebGL });
  await renderer.init();
  renderer.toneMapping = NeutralToneMapping;

  const isWebGPU = renderer.backend.isWebGPUBackend === true;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const small = Math.min(screen.width, screen.height) < 700;
  const strong = (navigator.hardwareConcurrency || 4) >= 8;
  let count;
  if (isWebGPU) count = coarse || small ? 1 << 15 : strong ? 1 << 17 : 1 << 16;
  else count = coarse || small ? 1 << 13 : 1 << 15;

  const scene = new Scene();
  scene.background = new Color('#06080d');
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 120);
  camera.position.set(0, 0, CAM_Z);

  const glyphPoints = await sampleGlyph(count);
  const { sprite, compute, U } = buildSystem(count, glyphPoints, buildNetwork());
  scene.add(sprite);
  let pipeline = null;
  const maxDpr = Math.min(devicePixelRatio || 1, coarse ? 1.5 : isWebGPU ? 1.75 : 1.25);
  let dpr = maxDpr;
  renderer.setPixelRatio(dpr);
  const enableBloom = () => {
    pipeline = new RenderPipeline(renderer);
    const scenePass = pass(scene, camera);
    const sceneColor = scenePass.getTextureNode('output');
    pipeline.outputNode = sceneColor.add(bloom(sceneColor, 0.75, 0.42, 0.08));
  };
  enableBloom();

  // --- layout: sections drive the morph, anchors place the shapes -------------------------------
  const sections = [...document.querySelectorAll('[data-scene]')]
    .map((el) => ({ el, shape: SHAPES.indexOf(el.dataset.scene), anchor: el.querySelector('[data-anchor]') || el }))
    .filter((s) => s.shape >= 0);
  let marks = [];
  let W = 1;
  let H = 1;
  let visW = VIS_H;

  // Shapes must look the same whatever the particle budget and the screen. Sprites keep a constant
  // size in CSS pixels; where particles are spread thinner than at the 1440 × 900 reference with
  // 2^17 particles (fewer of them, or a bigger shape), they grow a little and brighten so that
  // density × gain × size² — the light per pixel — stays the same, for every shape on its own.
  // CSS can still dim or boost a shape: set --fx-gain on its anchor (e.g. behind text on phones).
  const REF = { count: 1 << 17, sides: [543, 476, 380, 706, 380], screen: 1440 * 900, sprite: 2.68, gain: 0.26 };
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  const tune = () => {
    const budget = REF.count / count;
    const q = SHAPES.map((_, k) => (k === SEA ? budget * ((W * H) / REF.screen) : budget));
    const css = SHAPES.map(() => 1);
    for (const { shape, anchor } of sections) {
      css[shape] = clamp(parseFloat(getComputedStyle(anchor).getPropertyValue('--fx-gain')) || 1, 0.1, 3);
      if (shape === SEA) continue;
      const r = anchor.getBoundingClientRect();
      q[shape] = budget * ((Math.min(r.width, r.height) * FILL[shape]) / REF.sides[shape]) ** 2;
    }
    const anchored = q.filter((_, k) => k !== SEA);
    const qMean = clamp(anchored.reduce((x, y) => x + y) / anchored.length, 0.35, 8);
    U.size.value = (REF.sprite * qMean ** 0.25 * VIS_H) / H;
    U.gain.value = REF.gain * Math.sqrt(qMean);
    for (let k = 0; k < SHAPES.length; k++) U.rel[k].value = clamp(q[k] / qMean, 0.4, 2.5) * css[k];
  };

  const measure = () => {
    tune();
    const vh = innerHeight;
    const sy = scrollY;
    const yMin = vh / 2;
    const yMax = Math.max(yMin, document.documentElement.scrollHeight - vh / 2);
    marks = sections.map(({ el }) => {
      const r = el.getBoundingClientRect();
      const top = r.top + sy;
      const bottom = r.bottom + sy;
      const pad = Math.min(vh * 0.32, (bottom - top) / 2);
      const i = Math.min(Math.max(top + pad, yMin), yMax);
      const o = Math.min(Math.max(bottom - pad, i), yMax);
      return { i, o };
    });
  };

  const resize = () => {
    W = canvas.clientWidth || innerWidth;
    H = canvas.clientHeight || innerHeight;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    visW = VIS_H * camera.aspect;
    U.aspect.value = camera.aspect;
    U.dustSize.value.set(visW * 1.7, VIS_H * 1.7, 0);
    measure();
  };
  new ResizeObserver(resize).observe(canvas);
  new ResizeObserver(measure).observe(document.body);
  resize();

  const ease = (x) => x * x * (3 - 2 * x);
  const scrollTarget = () => {
    if (!marks.length) return 0;
    const y = scrollY + innerHeight / 2;
    for (let k = 0; k < marks.length - 1; k++) {
      if (y <= marks[k].o) return k;
      if (y < marks[k + 1].i) return k + ease((y - marks[k].o) / (marks[k + 1].i - marks[k].o));
    }
    return marks.length - 1;
  };

  const placeShape = (shape, anchor) => {
    const r = anchor.getBoundingClientRect();
    if (shape === SEA) {
      // The horizon sits on the top edge of the sea anchor.
      const horizonNdc = 1 - (2 * r.top) / H;
      U.seaShift.value = horizonNdc - SEA_Y / (D_FAR * TAN_HALF);
      return;
    }
    const cx = ((r.left + r.width / 2) / W) * 2 - 1;
    const cy = 1 - ((r.top + r.height / 2) / H) * 2;
    U.offset[shape].value.set((cx * visW) / 2, (cy * VIS_H) / 2, 0);
    U.scale[shape].value = Math.min((r.width / W) * visW, (r.height / H) * VIS_H) * FILL[shape];
  };

  // --- pointer & click shockwave ------------------------------------------------------------------
  const ndc = new Vector2();
  const raycaster = new Raycaster();
  const plane = new Plane(new Vector3(0, 0, 1), 0);
  const hit = new Vector3();
  const lastHit = new Vector3();
  const pointerVel = new Vector3();
  const velSample = new Vector3();
  let lastMove = -1e9;
  let hasHit = false;
  let shockPower = 0;

  addEventListener(
    'pointermove',
    (e) => {
      ndc.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
      lastMove = performance.now();
    },
    { passive: true },
  );
  document.documentElement.addEventListener('pointerleave', () => (lastMove = -1e9));
  addEventListener('blur', () => (lastMove = -1e9));
  addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target.closest('a, button, input, textarea, select, label, summary, [popover], [data-no-shock]')) return;
      ndc.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
      raycaster.setFromCamera(ndc, camera);
      if (raycaster.ray.intersectPlane(plane, hit)) {
        U.shockO.value.copy(hit);
        U.shockT.value = 0;
        shockPower = 75;
      }
    },
    { passive: true },
  );

  // --- frame loop ---------------------------------------------------------------------------------
  const euler = new Euler();
  const m4 = new Matrix4();
  const setRot = (k, x, y, z, order = 'XYZ') => {
    euler.set(x, y, z, order);
    U.rot[k].value.setFromMatrix4(m4.makeRotationFromEuler(euler));
  };

  let time = 0;
  let last = performance.now();
  let s = scrollTarget();
  let camX = 0;
  let camY = 0;
  let slowFrames = 0;
  let sampleTime = 0;
  let sampleFrames = 0;
  let firstFrame;
  const ready = new Promise((resolve) => (firstFrame = resolve));

  const frame = (now = performance.now()) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    time += dt;
    const simDt = Math.min(dt, 1 / 30);

    U.time.value = time;
    U.dt.value = simDt;
    U.damping.value = Math.exp(-4.2 * simDt);
    U.colorLerp.value = 1 - Math.exp(-3.2 * dt);

    // scroll → shape pair + morph
    s += (scrollTarget() - s) * (1 - Math.exp(-dt * 4.5));
    const from = Math.min(Math.floor(s), sections.length - 1);
    const to = Math.min(from + 1, sections.length - 1);
    U.morph.value = s - from;
    for (let k = 0; k < SHAPES.length; k++) {
      U.from[k].value = sections[from].shape === k ? 1 : 0;
      U.to[k].value = sections[to].shape === k ? 1 : 0;
    }
    placeShape(sections[from].shape, sections[from].anchor);
    if (to !== from) placeShape(sections[to].shape, sections[to].anchor);

    // gentle camera parallax that follows the pointer
    const pointerActive = now - lastMove < 2500;
    const follow = 1 - Math.exp(-dt * 2.5);
    camX += ((pointerActive ? ndc.x : 0) * 0.35 - camX) * follow;
    camY += ((pointerActive ? ndc.y : 0) * 0.22 - camY) * follow;
    camera.position.set(camX, camY, CAM_Z);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    // per-shape motion
    setRot(0, Math.sin(time * 0.41) * 0.06 - camY * 0.2, Math.sin(time * 0.33) * 0.3 + camX * 0.5, 0);
    setRot(1, 0.3, time * 0.22, 0.12);
    setRot(2, -0.35 + Math.sin(time * 0.3) * 0.08, Math.sin(time * 0.25) * 0.45, time * 0.32);
    setRot(3, 1.05, time * 0.1, 0.3, 'ZXY');
    setRot(4, 0.3 + Math.sin(time * 0.23) * 0.12 - camY * 0.3, time * 0.16 + camX * 0.6, 0.1);

    // pointer ray + velocity in world space
    raycaster.setFromCamera(ndc, camera);
    U.rayO.value.copy(raycaster.ray.origin);
    U.rayD.value.copy(raycaster.ray.direction);
    if (raycaster.ray.intersectPlane(plane, hit)) {
      if (hasHit && dt > 0) {
        velSample.copy(hit).sub(lastHit).divideScalar(dt).clampLength(0, 30);
        pointerVel.lerp(velSample, 1 - Math.exp(-dt * 10));
      }
      lastHit.copy(hit);
      hasHit = true;
    }
    pointerVel.multiplyScalar(Math.exp(-dt * 3));
    U.pointerVel.value.copy(pointerVel);
    U.pointerOn.value += ((pointerActive ? 1 : 0) - U.pointerOn.value) * (1 - Math.exp(-dt * 5));

    U.shockT.value += dt;
    U.shockA.value = shockPower * Math.exp(-U.shockT.value * 2.2);

    renderer.compute(compute);
    if (pipeline) pipeline.render();
    else renderer.render(scene, camera);

    if (firstFrame) {
      firstFrame();
      firstFrame = null;
    }

    // Quality governor: if frames are slow, lower the resolution, then drop the bloom pass.
    if (!highQuality && dt > 0) {
      sampleTime += dt;
      sampleFrames++;
      if (sampleTime > 1.5) {
        const avg = sampleTime / sampleFrames;
        sampleTime = 0;
        sampleFrames = 0;
        slowFrames = avg > 1 / 40 ? slowFrames + 1 : 0;
        if (slowFrames >= 1) {
          slowFrames = 0;
          if (dpr > 0.75) {
            dpr = Math.max(0.75, dpr - 0.25);
            renderer.setPixelRatio(dpr);
            renderer.setSize(W, H, false);
          } else if (pipeline) {
            pipeline.dispose?.();
            pipeline = null;
          }
        }
      }
    }
  };

  let active = true;
  renderer.setAnimationLoop(frame);
  await ready;

  return {
    backend: isWebGPU ? 'WebGPU' : 'WebGL 2',
    count,
    setActive(on) {
      if (on === active) return;
      active = on;
      last = performance.now();
      renderer.setAnimationLoop(on ? frame : null);
    },
  };
}
