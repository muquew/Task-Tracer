// Apply persisted theme + accent before first paint (keys shared
// with v5: `theme`, `accent`). Externalized from index.html so the
// CSP can keep script-src 'self' with no inline-script hashes.
(function () {
  var BG = {
    light: '#f6f2ea',
    dark: '#171512',
    paper: '#f8efdb',
    night: '#101827',
    contrast: '#ffffff',
  };
  try {
    var t = localStorage.getItem('theme');
    var resolved =
      t === 'light' || t === 'dark' || t === 'paper' || t === 'night' || t === 'contrast'
        ? t
        : matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light';
    var dark = resolved === 'dark' || resolved === 'night';
    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.scheme = dark ? 'dark' : 'light';
    var accent = localStorage.getItem('accent');
    document.documentElement.dataset.accent =
      accent === 'amber' || accent === 'indigo' || accent === 'rose' || accent === 'slate'
        ? accent
        : 'pine';
    // Persisted preference wins over the media-scoped theme-color
    // metas in index.html: point both at the resolved color so the
    // browser chrome matches the first paint.
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i += 1) {
      metas[i].setAttribute('content', BG[resolved]);
    }
  } catch (e) {
    document.documentElement.dataset.theme = 'light';
    document.documentElement.dataset.scheme = 'light';
    document.documentElement.dataset.accent = 'pine';
  }
})();
