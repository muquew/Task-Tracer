// Apply persisted theme before first paint (key shared with v5: `theme`).
// Externalized from index.html so the CSP can keep script-src 'self'
// with no inline-script hashes.
(function () {
  try {
    var t = localStorage.getItem('theme');
    var dark =
      t === 'dark' ||
      (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  } catch (e) {
    document.documentElement.dataset.theme = 'light';
  }
})();
