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
    // Persisted preference wins over the media-scoped theme-color
    // metas in index.html: point both at the resolved color so the
    // browser chrome matches the first paint.
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i += 1) {
      metas[i].setAttribute('content', dark ? '#171512' : '#f6f2ea');
    }
  } catch (e) {
    document.documentElement.dataset.theme = 'light';
  }
})();
