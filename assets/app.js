/* Page behaviour: search, live refresh from the sheet, click tracking, image name matching, theme. */
(function () {
  'use strict';
  var S = window.WYS, D;
  try { D = JSON.parse(document.getElementById('wys-data').textContent); } catch (e) { return; }

  var list = document.getElementById('list'), spot = document.getElementById('spot'),
      stats = document.getElementById('stats'), input = document.getElementById('q');
  var today = S.iso(new Date());

  /* ---------- theme ---------- */
  var themeBtn = document.getElementById('theme');
  if (themeBtn) themeBtn.addEventListener('click', function () {
    var next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    window.setTheme(next);
    try { localStorage.setItem('theme', next); } catch (e) {}
  });

  /* ---------- analytics (does nothing if blocked) ---------- */
  var GA_DEBUG = /[?&]ga_debug/.test(location.search);
  function track(name, params) {
    try {
      if (typeof gtag !== 'function') return;
      params = params || {};
      params.transport_type = 'beacon';
      if (GA_DEBUG) params.debug_mode = true;
      gtag('event', name, params);
    } catch (e) {}
  }
  function onProductClick(e) {
    var a = e.target.closest && e.target.closest('a[data-url]');
    if (!a) return;
    if (e.type === 'auxclick' && e.button !== 1) return;
    track('product_click', {
      product_name: a.getAttribute('data-title'), product_url: a.getAttribute('data-url'),
      product_date: a.getAttribute('data-date') || '', position: +a.getAttribute('data-pos'),
      must_buy: a.getAttribute('data-must'), category: a.getAttribute('data-cat') || '',
      search_term: input ? input.value.trim().toLowerCase().slice(0, 60) : ''
    });
  }
  ['click', 'auxclick'].forEach(function (t) {
    if (list) list.addEventListener(t, onProductClick);
    if (spot) spot.addEventListener(t, onProductClick);
  });
  Array.prototype.forEach.call(document.querySelectorAll('.follow a'), function (el) {
    el.addEventListener('click', function () { track('follow_click', { network: el.getAttribute('aria-label') }); });
  });

  /* ---------- image names: matched ignoring capitals, spaces, hyphens ---------- */
  var MAP_KEY = 'imgmap2', MAP_TTL = 6 * 3600 * 1000, MISS_WAIT = 5 * 60 * 1000, mapPromise = null;
  function cleanPath(path) {
    path = (path || '').trim();
    if (!path || /^(https?:|data:|\/\/)/i.test(path)) return path;
    path = path.replace(/^\.?\//, '');
    return path.indexOf('/') < 0 ? 'images/' + path : path;
  }
  function readCache() {
    try { var c = JSON.parse(localStorage.getItem(MAP_KEY)); if (c && c.m && Date.now() - c.t < MAP_TTL) return c; } catch (e) {}
    return null;
  }
  function getJSON(u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
  function freshMap() {
    if (mapPromise) return mapPromise;
    var repo = D.repo;
    if (!repo) return (mapPromise = Promise.resolve({}));
    mapPromise = getJSON('https://api.github.com/repos/' + repo + '/contents/images')
      .then(function (l) {
        if (!Array.isArray(l)) throw new Error('bad list');
        return l.filter(function (f) { return f.type === 'file'; }).map(function (f) { return 'images/' + f.name; });
      })
      .catch(function () {
        return getJSON('https://data.jsdelivr.com/v1/package/gh/' + repo + '@main/flat').then(function (d) {
          return (d.files || []).map(function (f) { return f.name.replace(/^\//, ''); }).filter(function (n) { return /^images\//i.test(n); });
        });
      })
      .then(function (names) {
        var m = {};
        names.forEach(function (n) { m[S.norm(n)] = n; });
        if (names.length) { try { localStorage.setItem(MAP_KEY, JSON.stringify({ t: Date.now(), m: m })); } catch (e) {} }
        return m;
      })
      .catch(function () { return {}; });
    return mapPromise;
  }
  function resolveImg(raw) {
    var path = cleanPath(raw);
    if (!path || /^(https?:|data:|\/\/)/i.test(path)) return path;
    var c = readCache();
    return D.rel + ((c && c.m[S.norm(path)]) || path);
  }
  function fixImg(img) {
    var raw = img.getAttribute('data-raw');
    if (!raw) { img.remove(); return; }
    var st = +img.getAttribute('data-fix') || 0;
    img.setAttribute('data-fix', st + 1);
    var path = cleanPath(raw), key = S.norm(path);
    function swap(m) {
      var f = m && m[key];
      if (f && D.rel + f !== img.getAttribute('src')) { img.src = D.rel + f; return true; }
      return false;
    }
    var c = readCache();
    if (st === 0 && c && swap(c.m)) return;
    if (st <= 1) {
      if (c && Date.now() - c.t < MISS_WAIT) { img.remove(); return; }
      freshMap().then(function (m) { if (!swap(m)) img.remove(); });
      return;
    }
    img.remove();
  }
  document.addEventListener('error', function (e) {
    var t = e.target;
    if (!t || t.tagName !== 'IMG') return;
    if (t.classList.contains('brand')) { t.hidden = true; var w = document.querySelector('.wordmark'); if (w) w.hidden = false; }
    else if (t.classList.contains('must')) t.remove();
    else if (t.closest('.media')) fixImg(t);
  }, true);
  document.addEventListener('load', function (e) {
    if (e.target && e.target.tagName === 'IMG') e.target.classList.add('ready');
  }, true);
  function wire(root) {
    Array.prototype.forEach.call(root.querySelectorAll('.media img'), function (i) {
      if (i.complete) { if (i.naturalWidth) i.classList.add('ready'); else fixImg(i); }
    });
  }

  /* ---------- drawing ---------- */
  function ctx() { return { rel: D.rel, today: today, mustSrc: D.mustSrc, img: resolveImg, eager: 4 }; }
  function filtered() {
    var q = input ? input.value.trim().toLowerCase() : '';
    return D.products.filter(function (p) {
      if (D.category && S.slugify(p.category) !== D.category) return false;
      return !q || (p.title + ' ' + p.description + ' ' + p.category).toLowerCase().indexOf(q) > -1;
    });
  }
  function draw() {
    var q = input ? input.value.trim() : '';
    list.innerHTML = S.gridHTML(filtered(), ctx(), q ? 'No products match “' + q + '”.' : 'No picks yet. Check back soon.');
    wire(list);
  }
  function drawExtras() {
    var pool = D.category ? D.products.filter(function (p) { return S.slugify(p.category) === D.category; }) : D.products;
    if (stats) stats.innerHTML = S.statsHTML(pool, ctx());
    if (spot) {
      var top = null;
      D.products.forEach(function (p) { if (p.must && !top) top = p; });
      spot.innerHTML = S.spotHTML(top, ctx());
      wire(spot);
    }
  }
  // Keep the "New" badge right even when the page was built on an earlier day
  function fixNew() {
    Array.prototype.forEach.call(document.querySelectorAll('.item[data-date]'), function (a) {
      var m = a.querySelector('.media'), b = m && m.querySelector('.badge');
      var isNew = a.getAttribute('data-date') === today;
      if (isNew && !b && m) { var s = document.createElement('span'); s.className = 'badge'; s.textContent = 'New'; m.appendChild(s); }
      if (!isNew && b) b.remove();
    });
  }

  if (list) {
    if (D.products.length) { wire(document); fixNew(); } else if (!list.querySelector('.skel')) { draw(); }

    var timer;
    if (input) input.addEventListener('input', function () {
      draw();
      clearTimeout(timer);
      timer = setTimeout(function () {
        var q = input.value.trim().toLowerCase();
        if (q.length > 1) track('site_search', { search_term: q.slice(0, 60), results: list.querySelectorAll('.item').length });
      }, 900);
    });

    // Live refresh: pick up sheet changes made since the page was built
    if (D.sheetCsvUrl) {
      fetch(D.sheetCsvUrl, { cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
        .then(function (t) {
          var fresh = S.sortProducts(S.fromCSV(t, D.amazonTag));
          if (!fresh.length) return;
          if (JSON.stringify(fresh) === JSON.stringify(D.products)) return;
          D.products = fresh;
          draw(); drawExtras();
        })
        .catch(function () {
          if (!D.products.length) {
            list.innerHTML = '<p class="note">Couldn’t load products right now. Please try again in a moment.</p>';
          }
        });
    }
  }
})();
