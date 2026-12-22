// 在畫面出現之前先跑（所以是一般 <script>，而且很小）：先把天色塗好、決定要不要開 3D，
// 網頁才不會先閃一下錯的樣子。什麼都不會傳出瀏覽器。
(() => {
  const root = document.documentElement;
  root.classList.replace('no-js', 'js');

  let fx = 'on';
  try {
    const saved = localStorage.getItem('chi:3d');
    if (saved === 'on' || saved === 'off') fx = saved;
    else if (matchMedia('(prefers-reduced-motion: reduce)').matches) fx = 'off';
  } catch {
    /* 無痕模式之類的情況不能存東西：用預設值 */
  }
  const params = new URLSearchParams(location.search);
  if (params.get('fx') === 'off') fx = 'off';
  root.dataset.fx = fx;

  // 3D 要用的檔案比較大，現在就開始下載，不用等其他程式讀到才發現
  if (fx === 'on') {
    for (const file of ['vendor/three/three.core.js', 'vendor/three/three.webgpu.js', 'vendor/three/three.tsl.js', 'js/garden/index.js']) {
      document.head.append(Object.assign(document.createElement('link'), { rel: 'modulepreload', href: `assets/${file}` }));
    }
  }

  // ?hour=18&season=autumn 可以直接打開某個時間的花園
  const hour = parseFloat(params.get('hour'));
  const season = params.get('season');
  Sky.asked = {
    hours: hour >= 0 && hour < 24 ? hour : undefined,
    season: Sky.SEASONS.includes(season) ? season : undefined,
  };
  Sky.paint(Sky.at(Sky.asked));
})();
