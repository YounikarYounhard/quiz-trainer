(() => {
  const { key = 'quizhub.theme', defaultMode = 'auto' } = document.currentScript.dataset;
  const system = matchMedia('(prefers-color-scheme: dark)');
  let mode = defaultMode;
  function apply() {
    const dark = mode === 'dark' || (mode === 'auto' && system.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }
  window.themeMode = value => {
    if (value) {
      mode = value;
      try { localStorage.setItem(key, mode); } catch {}
      apply();
    }
    return mode;
  };
  system.addEventListener('change', apply);
  function syncTheme() {
    try { mode = localStorage.getItem(key) || defaultMode; } catch {}
    if (!['auto', 'light', 'dark'].includes(mode)) mode = defaultMode;
    apply();
  }
  window.addEventListener('pageshow', syncTheme);
  window.addEventListener('storage', event => { if (event.key === key || event.key === null) syncTheme(); });
  syncTheme();
})();
