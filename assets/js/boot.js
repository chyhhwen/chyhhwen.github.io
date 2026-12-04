// Runs before first paint (tiny and render-blocking on purpose): flags JS support and restores the
// visitor's 3D preference, so the page never flashes the wrong state. Nothing leaves the browser.
(() => {
  const root = document.documentElement;
  root.classList.replace('no-js', 'js');
  let fx = 'on';
  try {
    const saved = localStorage.getItem('chi:3d');
    if (saved === 'on' || saved === 'off') fx = saved;
    else if (matchMedia('(prefers-reduced-motion: reduce)').matches) fx = 'off';
  } catch {
    /* storage blocked (private mode etc.): keep the default */
  }
  if (new URLSearchParams(location.search).get('fx') === 'off') fx = 'off';
  root.dataset.fx = fx;
})();
