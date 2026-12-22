// 方塊 → 網格，以及預先算好的光。只算資料，在 worker 裡跑。
//
// 網格：只留露在外面的面，同色、同明暗的面合成一大片（greedy meshing），角落另外算陰影（AO）。
// 光：把整座島切成 2 格一個的小格，存兩種光：
//   - 天光：這一格看得到多少天空（從 21 個方向掃過去）
//   - 燈光：每一盞燈照得到哪裡、多亮，會被牆擋住
// 著色器照位置去查，貓走進燈下就會變亮，而且畫面上有幾盞燈都不影響速度。
import { KIND, MATERIALS, Grid } from './kit.js';

/* ── 會自己長大的頂點緩衝 ─────────────────────────────────────────────────────────── */
class Buffers {
  constructor(quads = 4096) {
    this.quads = 0;
    this.alloc(quads);
  }

  alloc(quads) {
    const old = this.position ? [this.position, this.normal, this.color, this.info] : null;
    this.capacity = quads;
    this.position = new Float32Array(quads * 12);
    this.normal = new Int8Array(quads * 16);
    this.color = new Uint8Array(quads * 16);
    this.info = new Uint8Array(quads * 16);
    if (old) [this.position, this.normal, this.color, this.info].forEach((a, i) => a.set(old[i]));
  }

  /** corners：四個角 [x, y, z] 攤平成 12 個數字；ao：四個角的明暗 0–3 */
  quad(corners, nx, ny, nz, rgb, ao, kind, flag, extra, tag) {
    if (this.quads === this.capacity) this.alloc(this.capacity * 2);
    const q = this.quads++;
    // 明暗不對稱時換一條對角線切，角落的陰影才不會出現鋸齒狀的亮痕
    const turn = ao[0] + ao[2] < ao[1] + ao[3] ? 1 : 0;
    for (let i = 0; i < 4; i++) {
      const k = (i + turn) & 3;
      const p = q * 12 + i * 3;
      const v = q * 16 + i * 4;
      this.position[p] = corners[k * 3];
      this.position[p + 1] = corners[k * 3 + 1];
      this.position[p + 2] = corners[k * 3 + 2];
      this.normal[v] = Math.round(nx * 127);
      this.normal[v + 1] = Math.round(ny * 127);
      this.normal[v + 2] = Math.round(nz * 127);
      this.color[v] = rgb[0];
      this.color[v + 1] = rgb[1];
      this.color[v + 2] = rgb[2];
      this.color[v + 3] = ao[k] * 85;
      this.info[v] = kind;
      this.info[v + 1] = flag;
      this.info[v + 2] = extra;
      this.info[v + 3] = tag;
    }
  }

  finish() {
    const n = this.quads;
    const index = new Uint32Array(n * 6);
    for (let q = 0; q < n; q++) index.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
    return {
      quads: n,
      index,
      position: this.position.slice(0, n * 12),
      normal: this.normal.slice(0, n * 16),
      color: this.color.slice(0, n * 16),
      info: this.info.slice(0, n * 16),
    };
  }
}

/* ── 網格 ─────────────────────────────────────────────────────────────────────────── */
export const GLASS = 9; // 玻璃和水另外畫，不會擋住後面的面，也不算進角落陰影
export const WATER = 10;
const seeThrough = (m) => m === 0 || MATERIALS[m].kind === GLASS || MATERIALS[m].kind === WATER;

/**
 * grid 裡的方塊接到 out = { solid, glass, water }。
 * place：{ scale, x, y, z, yaw }，小東西用比較細的格子做，再縮小擺進世界。
 * snow：露天的頂面要不要積雪。tag：屬於哪棟建築（grid 自己有記的話就照 grid 的）
 */
export function meshGrid(grid, out, place = null, snow = true, tag = 0) {
  const { nx, ny, nz, data, layer, owner } = grid;
  const N = [nx, ny, nz];
  const stride = [1, layer, nx];
  const n = data.length;

  const opaque = new Uint8Array(n);
  let lo = ny;
  let hi = 0;
  const top = new Int16Array(layer).fill(-1); // 每一直行最高的實心方塊
  for (let y = 0, i = 0; y < ny; y++) {
    for (let c = 0; c < layer; c++, i++) {
      if (!data[i]) continue;
      if (y < lo) lo = y;
      if (y > hi) hi = y;
      if (!seeThrough(data[i])) {
        opaque[i] = 1;
        top[c] = y;
      }
    }
  }

  const s = place?.scale ?? 1;
  const cos = Math.cos(place?.yaw ?? 0);
  const sin = Math.sin(place?.yaw ?? 0);
  const px = place?.x ?? 0;
  const py = place?.y ?? 0;
  const pz = place?.z ?? 0;
  const corners = new Float32Array(12);
  const ao = [3, 3, 3, 3];

  for (let axis = 0; axis < 3; axis++) {
    const ua = (axis + 1) % 3;
    const va = (axis + 2) % 3;
    const nu = N[ua];
    const nv = N[va];
    const su = stride[ua];
    const sv = stride[va];
    const sa = stride[axis];
    const mask = new Int32Array(nu * nv);
    const from = axis === 1 ? lo : 0;
    const to = axis === 1 ? hi : N[axis] - 1;
    const vLo = va === 1 ? lo : 0;
    const vHi = va === 1 ? hi + 1 : nv;
    const uLo = ua === 1 ? lo : 0;
    const uHi = ua === 1 ? hi + 1 : nu;

    for (const sign of [1, -1]) {
      for (let k = from; k <= to; k++) {
        const outside = sign > 0 ? k === N[axis] - 1 : k === 0;
        let any = false;
        for (let v = vLo; v < vHi; v++) {
          for (let u = uLo; u < uHi; u++) {
            const i = k * sa + u * su + v * sv;
            const m = data[i];
            let key = 0;
            if (m) {
              const j = outside ? -1 : i + sign * sa;
              const next = j < 0 ? 0 : data[j];
              // 隔壁是別棟建築的話也要畫，那棟散掉的時候才不會破洞
              const behind = j >= 0 && owner && opaque[j] && owner[j] !== owner[i];
              const clear = opaque[i] ? j < 0 || !opaque[j] || behind : next === 0;
              if (clear) {
                // 四個角各看旁邊三格，有東西就暗一點
                let code = 255;
                if (j >= 0 && !behind) {
                  const u0 = u > 0 ? opaque[j - su] : 0;
                  const u1 = u < nu - 1 ? opaque[j + su] : 0;
                  const v0 = v > 0 ? opaque[j - sv] : 0;
                  const v1 = v < nv - 1 ? opaque[j + sv] : 0;
                  if (u0 | u1 | v0 | v1 || (u > 0 && v > 0 && opaque[j - su - sv]) || (u < nu - 1 && v > 0 && opaque[j + su - sv]) || (u > 0 && v < nv - 1 && opaque[j - su + sv]) || (u < nu - 1 && v < nv - 1 && opaque[j + su + sv])) {
                    const c00 = u > 0 && v > 0 ? opaque[j - su - sv] : 0;
                    const c10 = u < nu - 1 && v > 0 ? opaque[j + su - sv] : 0;
                    const c11 = u < nu - 1 && v < nv - 1 ? opaque[j + su + sv] : 0;
                    const c01 = u > 0 && v < nv - 1 ? opaque[j - su + sv] : 0;
                    const a00 = u0 && v0 ? 0 : 3 - u0 - v0 - c00;
                    const a10 = u1 && v0 ? 0 : 3 - u1 - v0 - c10;
                    const a11 = u1 && v1 ? 0 : 3 - u1 - v1 - c11;
                    const a01 = u0 && v1 ? 0 : 3 - u0 - v1 - c01;
                    code = a00 | (a10 << 2) | (a11 << 4) | (a01 << 6);
                  }
                }
                const column = i % layer;
                const open = snow && opaque[i] && ((i / layer) | 0) >= top[column] ? 1 : 0;
                key = m | (code << 12) | (open << 20) | ((owner ? owner[i] : tag) << 21);
                any = true;
              }
            }
            mask[u + v * nu] = key;
          }
        }
        if (!any) continue;

        for (let v = vLo; v < vHi; v++) {
          for (let u = uLo; u < uHi; ) {
            const key = mask[u + v * nu];
            if (!key) {
              u++;
              continue;
            }
            const code = (key >> 12) & 255;
            const a00 = code & 3;
            const a10 = (code >> 2) & 3;
            const a11 = (code >> 4) & 3;
            const a01 = (code >> 6) & 3;
            let w = 1;
            let h = 1;
            if (a00 === a10 && a01 === a11) while (u + w < uHi && mask[u + w + v * nu] === key) w++;
            if (a00 === a01 && a10 === a11) {
              grow: while (v + h < vHi) {
                for (let q = 0; q < w; q++) if (mask[u + q + (v + h) * nu] !== key) break grow;
                h++;
              }
            }
            for (let q = 0; q < h; q++) mask.fill(0, u + (v + q) * nu, u + w + (v + q) * nu);

            const mat = MATERIALS[key & 0xfff];
            const target = mat.kind === GLASS ? out.glass : mat.kind === WATER ? out.water : out.solid;
            const base = [0, 0, 0];
            base[axis] = k + (sign > 0 ? 1 : 0);
            // 逆時針（從外面看）：正面 00 10 11 01，反面 00 01 11 10
            const order = sign > 0 ? [[0, 0, a00], [w, 0, a10], [w, h, a11], [0, h, a01]] : [[0, 0, a00], [0, h, a01], [w, h, a11], [w, 0, a10]];
            order.forEach(([du, dv, light], c) => {
              base[ua] = u + du;
              base[va] = v + dv;
              const x = (base[0] - grid.ox) * s;
              const y = (base[1] - grid.oy) * s;
              const z = (base[2] - grid.oz) * s;
              corners[c * 3] = x * cos + z * sin + px;
              corners[c * 3 + 1] = y + py;
              corners[c * 3 + 2] = -x * sin + z * cos + pz;
              ao[c] = light;
            });
            const d = [0, 0, 0];
            d[axis] = sign;
            target.quad(corners, d[0] * cos + d[2] * sin, d[1], -d[0] * sin + d[2] * cos, mat.rgb, ao, mat.kind, (key >> 20) & 1, mat.extra, (key >> 21) & 127);
            u += w;
          }
        }
      }
    }
  }
  return out;
}

/**
 * 把面照「屬於哪棟建築、在島的哪一區」排好，只動索引、不動頂點。
 * 回傳每一組的範圍，畫的時候可以各自決定要不要畫、用哪種材質、先畫誰。
 */
export function groupQuads(mesh, size = 42) {
  const groups = new Map();
  for (let q = 0; q < mesh.quads; q++) {
    const p = q * 12;
    const tag = mesh.info[q * 16 + 3];
    const key = tag || 1000 + Math.floor(mesh.position[p] / size + 10) * 40 + Math.floor(mesh.position[p + 2] / size + 10);
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { tag, list: [], box: [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity] }));
    g.list.push(q);
    for (let v = 0; v < 12; v++) {
      const k = v % 3;
      g.box[k * 2] = Math.min(g.box[k * 2], mesh.position[p + v]);
      g.box[k * 2 + 1] = Math.max(g.box[k * 2 + 1], mesh.position[p + v]);
    }
  }
  let at = 0;
  return [...groups.values()].map(({ tag, list, box }) => {
    const start = at;
    for (const q of list) {
      mesh.index.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], at);
      at += 6;
    }
    return { tag, box, start, count: at - start };
  });
}

export const newMesh = (quads) => ({ solid: new Buffers(quads), glass: new Buffers(256), water: new Buffers(1024) });
export const finishMesh = (out) => ({ solid: out.solid.finish(), glass: out.glass.finish(), water: out.water.finish() });

/** 單獨一個小東西的網格（貓、機器人、棋子……） */
export function meshProp(grid, scale = 1) {
  const out = newMesh(1024);
  meshGrid(grid, out, { scale, x: 0, y: 0, z: 0, yaw: 0 }, false);
  return out.solid.finish();
}

/** 用一組長方體做一個小東西：[x, y, z, 寬, 高, 深, 材質] */
export function propFromBoxes(boxes) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const [x, y, z, w, h, d] of boxes) {
    [x, y, z].forEach((v, i) => (lo[i] = Math.min(lo[i], v)));
    [x + w, y + h, z + d].forEach((v, i) => (hi[i] = Math.max(hi[i], v)));
  }
  const g = new Grid(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], -lo[0], -lo[1], -lo[2]);
  for (const [x, y, z, w, h, d, m] of boxes) {
    for (let j = y; j < y + h; j++) for (let k = z; k < z + d; k++) for (let i = x; i < x + w; i++) g.set(i, j, k, m);
  }
  return g;
}

/* ── 預先算好的光 ─────────────────────────────────────────────────────────────────── */
export const CELL = 2;
/** 燈光存成 0–255 之前除以這個數；著色器乘回來 */
export const LAMP_RANGE = 3;

/** 從哪些方向看天空：[x, y, z, 份量]。下面也給一點，因為島是浮著的，天空在下面也看得到 */
const DIRECTIONS = [[0, 1, 0, 1.1]];
for (let i = 0; i < 8; i++) {
  const a = (i * Math.PI) / 4;
  DIRECTIONS.push([Math.cos(a) * 0.62, 0.78, Math.sin(a) * 0.62, 0.95]);
  DIRECTIONS.push([Math.cos(a + 0.39) * 0.92, 0.38, Math.sin(a + 0.39) * 0.92, 0.62]);
  if (i % 2) DIRECTIONS.push([Math.cos(a) * 0.86, -0.5, Math.sin(a) * 0.86, 0.26]);
}

/** emitters：{ x, y, z, rgb: [0–1 線性], power, radius, order? }。有 order 的是獎項石燈籠，另外存一份 */
export function bakeLight(grid, emitters) {
  const nx = Math.ceil(grid.nx / CELL);
  const ny = Math.ceil(grid.ny / CELL);
  const nz = Math.ceil(grid.nz / CELL);
  const N = [nx, ny, nz];
  const S = [1, nx * nz, nx];
  const total = nx * ny * nz;

  // 每一小格有多實（0 空、1 滿）；玻璃和水只擋一點點
  const solid = new Float32Array(total);
  for (let y = 0, i = 0; y < grid.ny; y++) {
    for (let z = 0; z < grid.nz; z++) {
      const row = (y >> 1) * S[1] + (z >> 1) * nx;
      for (let x = 0; x < grid.nx; x++, i++) {
        const m = grid.data[i];
        if (!m) continue;
        const kind = MATERIALS[m].kind;
        solid[row + (x >> 1)] += kind === GLASS || kind === WATER ? 0.012 : kind === KIND.LEAF || kind === KIND.PINE ? 0.07 : kind === KIND.LAMP || kind === KIND.AWARD || kind === KIND.GLOW ? 0.02 : 0.125;
      }
    }
  }

  // 天光：一個方向一個方向，從外面一層一層往裡推，被擋住的就少一點
  const sky = new Float32Array(total);
  let weights = 0;
  for (const [dx, dy, dz, weight] of DIRECTIONS) {
    weights += weight;
    const d = [dx, dy, dz];
    const major = Math.abs(dx) > Math.abs(dy) ? (Math.abs(dx) > Math.abs(dz) ? 0 : 2) : Math.abs(dy) > Math.abs(dz) ? 1 : 2;
    const b = (major + 1) % 3;
    const c = (major + 2) % 3;
    const step = Math.sign(d[major]);
    const fb = d[b] / Math.abs(d[major]);
    const fc = d[c] / Math.abs(d[major]);
    const nb = N[b];
    const nc = N[c];
    let prev = new Float32Array(nb * nc).fill(1);
    let next = new Float32Array(nb * nc);
    const ob = Math.floor(fb);
    const oc = Math.floor(fc);
    const tb = fb - ob;
    const tc = fc - oc;
    for (let q = 0; q < N[major]; q++) {
      const slice = step > 0 ? N[major] - 1 - q : q;
      for (let ic = 0; ic < nc; ic++) {
        const c0 = ic + oc;
        const c1 = c0 + 1;
        const in0 = c0 >= 0 && c0 < nc;
        const in1 = c1 >= 0 && c1 < nc;
        for (let ib = 0; ib < nb; ib++) {
          const b0 = ib + ob;
          const b1 = b0 + 1;
          const l = b0 >= 0 && b0 < nb;
          const r = b1 >= 0 && b1 < nb;
          const v =
            ((in0 && l ? prev[b0 + c0 * nb] : 1) * (1 - tb) + (in0 && r ? prev[b1 + c0 * nb] : 1) * tb) * (1 - tc) +
            ((in1 && l ? prev[b0 + c1 * nb] : 1) * (1 - tb) + (in1 && r ? prev[b1 + c1 * nb] : 1) * tb) * tc;
          const i = slice * S[major] + ib * S[b] + ic * S[c];
          sky[i] += v * weight;
          next[ib + ic * nb] = v * Math.max(0, 1 - solid[i]);
        }
      }
      [prev, next] = [next, prev];
    }
  }
  for (let i = 0; i < total; i++) sky[i] /= weights;

  // 燈光：從每一盞燈往四周走，中間隔著東西就照不到
  const lamp = new Float32Array(total * 3);
  const award = new Float32Array(total);
  const order = new Uint8Array(total);
  for (const e of emitters) {
    const ex = (e.x + grid.ox) / CELL - 0.5;
    const ey = (e.y + grid.oy) / CELL - 0.5;
    const ez = (e.z + grid.oz) / CELL - 0.5;
    const R = e.radius / CELL;
    const from = [ex, ey, ez].map((v) => Math.max(0, Math.floor(v - R)));
    const to = [ex, ey, ez].map((v, i) => Math.min(N[i] - 1, Math.ceil(v + R)));
    for (let y = from[1]; y <= to[1]; y++) {
      for (let z = from[2]; z <= to[2]; z++) {
        for (let x = from[0]; x <= to[0]; x++) {
          const dx = x - ex;
          const dy = y - ey;
          const dz = z - ez;
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (dist > R) continue;
          let through = 1;
          const steps = Math.floor(dist);
          for (let k = 1; k < steps && through > 0.02; k++) {
            const t = k / dist;
            const i = Math.round(ey + dy * t) * S[1] + Math.round(ez + dz * t) * nx + Math.round(ex + dx * t);
            through *= Math.max(0, 1 - solid[i] * 1.1);
          }
          if (through <= 0.02) continue;
          const edge = 1 - (dist / R) ** 2;
          const light = (e.power * through * edge * edge) / (1 + (dist * dist) / 5);
          const i = y * S[1] + z * nx + x;
          if (e.order === undefined) {
            lamp[i * 3] += e.rgb[0] * light;
            lamp[i * 3 + 1] += e.rgb[1] * light;
            lamp[i * 3 + 2] += e.rgb[2] * light;
          } else if (light > award[i]) {
            award[i] = light;
            order[i] = e.order;
          }
        }
      }
    }
  }

  // 讓光稍微散開（像牆面反光），再往實心的格子裡補一層，貼著牆查的時候才不會變暗
  const spread = (a, ch, amount) => {
    const src = a.slice();
    for (let y = 0; y < ny; y++) {
      for (let z = 0; z < nz; z++) {
        for (let x = 0; x < nx; x++) {
          const i = y * S[1] + z * nx + x;
          const inside = solid[i] > 0.5;
          for (let k = 0; k < ch; k++) {
            let sum = 0;
            let n = 0;
            const add = (j) => {
              if (solid[j] <= 0.5) {
                sum += src[j * ch + k];
                n++;
              }
            };
            if (x > 0) add(i - 1);
            if (x < nx - 1) add(i + 1);
            if (y > 0) add(i - S[1]);
            if (y < ny - 1) add(i + S[1]);
            if (z > 0) add(i - nx);
            if (z < nz - 1) add(i + nx);
            if (!n) continue;
            a[i * ch + k] = inside ? sum / n : src[i * ch + k] * (1 - amount) + (sum / n) * amount;
          }
        }
      }
    }
  };
  spread(lamp, 3, 0.45);
  spread(lamp, 3, 0.3);
  spread(award, 1, 0.3);
  spread(sky, 1, 0.15);

  const volume = new Uint8Array(total * 4);
  const awards = new Uint8Array(total * 2);
  for (let i = 0; i < total; i++) {
    for (let k = 0; k < 3; k++) volume[i * 4 + k] = Math.min(255, Math.sqrt(lamp[i * 3 + k] / LAMP_RANGE) * 255);
    volume[i * 4 + 3] = Math.min(255, sky[i] * 255);
    awards[i * 2] = Math.min(255, Math.sqrt(award[i] / LAMP_RANGE) * 255);
    awards[i * 2 + 1] = order[i] * 20;
  }
  // 3D 貼圖的順序是 x 最快、再來 y、最後 z；這裡存的是 x、z、y，要換一下
  const swap = (src, ch) => {
    const dst = new Uint8Array(src.length);
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) {
      const a = (y * S[1] + z * nx) * ch;
      dst.set(src.subarray(a, a + nx * ch), (z * ny + y) * nx * ch);
    }
    return dst;
  };
  return { size: [nx, ny, nz], volume: swap(volume, 4), awards: swap(awards, 2) };
}
