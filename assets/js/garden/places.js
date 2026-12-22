// 花園的地圖：每個地方在哪裡、鏡頭怎麼看、貓怎麼走。蓋房子（world.js）和鏡頭（stage.js）都讀這裡。

/** 地方：中心 (x, z)；flat = [x 半徑, z 半徑, 高度]，這一塊地會整平 */
export const SITES = [
  { id: 'letters', x: 14, z: -62, flat: [38, 4, 7] },
  { id: 'field', x: -58, z: 34, flat: [21, 17, 0] },
  { id: 'chess', x: -66, z: -14, flat: [21, 21, 0] },
  { id: 'tower', x: -34, z: -52, flat: [13, 13, 8] },
  { id: 'yarn', x: -22, z: -8, flat: [16, 13, 0] },
  { id: 'glass', x: 2, z: -42, flat: [14, 10, 1] },
  { id: 'pipes', x: 20, z: -26, flat: [24, 5, 0] },
  { id: 'stage', x: 57, z: -40, flat: [17, 13, 2] },
  { id: 'post', x: 78, z: -6, flat: [17, 12, 1] },
  { id: 'market', x: 50, z: 4, flat: [16, 11, 0] },
  { id: 'pagoda', x: 66, z: 28, flat: [13, 13, 1] },
  { id: 'home', x: -10, z: 33, flat: [18, 13, 0] },
  { id: 'deck', x: -99, z: 14, flat: [14, 8, 0] },
];

/**
 * 停靠點，照捲動的順序。id 對應 HTML 裡的 data-stop。
 * site：這一站的主角是哪些地方（不能散掉）。clear：一定要讓開的地方。look：鏡頭看的點。r：要放進畫面的半徑。az：鏡頭在哪一邊（度，0 = 正南，正的往東）。el：俯角
 */
export const STOPS = [
  { id: 'hero', look: [0, 3, 0], rx: 110, ry: 58, az: -14, el: 26, orb: [0.88, 0.16, 0.055] },
  { id: 'voxel', look: [-57, 6, 33], r: 20, az: 20, el: 23, site: ['field'] },
  { id: 'chess', look: [-66, 3, -13], r: 21, az: 28, el: 33, site: ['chess'] },
  { id: 'tower', look: [-34, 29, -52], r: 29, az: 16, el: 9, site: ['tower'], clear: ['yarn'] },
  { id: 'yarncat', look: [-21, 9, -5], r: 16, az: -12, el: 17, site: ['yarn'] },
  { id: 'chem', look: [13, 7, -33], r: 22, az: -10, el: 18, site: ['glass', 'pipes'] },
  { id: 'ktv', look: [57, 11, -38], r: 17, az: -18, el: 14, site: ['stage'] },
  { id: 'post', look: [79, 12, -6], r: 18, az: -16, el: 13, site: ['post'] },
  { id: 'market', look: [50, 12, 2], r: 18, az: -14, el: 16, site: ['market'] },
  { id: 'rust', look: [66, 20, 28], r: 25, az: -24, el: 12, site: ['pagoda'] },
  { id: 'awards', look: [52, 4, 50], r: 24, az: -26, el: 19, site: ['awards', 'bridge'] },
  { id: 'awardsEnd', look: [-26, 4, 56], r: 24, az: -20, el: 19, site: ['awards'] },
  { id: 'about', look: [-10, 7, 32], r: 19, az: -14, el: 16, site: ['home'], clear: ['awards'] },
  { id: 'contact', look: [-112, 6, 14], r: 17, az: 104, el: 7, site: ['deck'], orb: [0.7, 0.3, 0.09] },
];

/** 貓的路線。at：走到哪一個點算到了第幾個停靠點（照 STOPS 的順序） */
const path = [
  ['hero', -14, 47], [null, -30, 48], ['voxel', -38, 38], [null, -37, 24], [null, -43, 9], ['chess', -44, -4], [null, -42, -22], ['tower', -30, -34], [null, -24, -27], [null, -6, -20],
  [null, -4, -8], ['yarncat', -11, 3], [null, -4, -10], [null, 0, -21], ['chem', 14, -20], [null, 32, -21], ['ktv', 50, -24], [null, 63, -22], [null, 68, -8], ['post', 74, 8], [null, 64, 12],
  ['market', 45, 15], [null, 50, 20], [null, 51, 34], ['rust', 58, 42], ['awards', 58, 48], [null, 40, 53.3], [null, 20, 56.3], [null, 0, 57], [null, -18, 55.6], ['awardsEnd', -34, 52], [null, -28, 47], ['about', -8, 44], [null, -28, 47],
  [null, -36, 30], [null, -40, 16], [null, -62, 11], [null, -84, 13], ['contact', -108, 17.6],
];
export const WALK = {
  points: path.map(([, x, z]) => [x, z]),
  at: Object.fromEntries(path.map(([id], i) => [id, i]).filter(([id]) => id)),
};

/** 地圖模式的標籤釘在哪裡 */
export const LABELS = [
  ['voxel', -58, 20, 26], ['chess', -66, 10, -14], ['tower', -34, 56, -52], ['yarncat', -22, 24, -14], ['chem', 6, 20, -40], ['ktv', 57, 27, -42],
  ['post', 73, 38, -10], ['market', 50, 31, -4], ['rust', 66, 48, 28], ['awards', 6, 13, 60], ['about', -10, 21, 28], ['contact', -108, 14, 14],
];
