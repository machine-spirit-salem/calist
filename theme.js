// Applies the chosen theme before the page is drawn. Without a choice, it follows the device.
(() => {
  const root = document.documentElement;
  const device = matchMedia('(prefers-color-scheme: dark)');
  let chosen = null;
  try { chosen = localStorage.getItem('calist.theme'); } catch { /* storage blocked */ }
  const isDark = () => (chosen ? chosen === 'dark' : device.matches);
  const apply = () => {
    root.dataset.theme = isDark() ? 'dark' : 'light';
    for (const b of document.querySelectorAll('[data-theme-switch]')) {
      const label = isDark() ? 'Use light theme' : 'Use dark theme';
      b.title = label;
      b.setAttribute('aria-label', label);
    }
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', isDark() ? '#12171f' : '#eef2f6');
  };
  apply();
  device.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', apply);
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[data-theme-switch]')) return;
    chosen = isDark() ? 'light' : 'dark';
    try { localStorage.setItem('calist.theme', chosen); } catch { /* storage blocked */ }
    apply();
  });
})();
