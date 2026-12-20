/* Shared by the build script (Node) and the page (browser). No dependencies. */
(function (root) {
  'use strict';
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function slugify(s) {
    return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }
  // Lowercase and ignore spaces, hyphens and underscores, so image names match loosely
  function norm(p) {
    var d = String(p || '');
    try { d = decodeURIComponent(d); } catch (e) {}
    return d.toLowerCase().replace(/[\s_-]+/g, '');
  }

  function parseCSV(text) {
    var rows = [], row = [], cell = '', q = false, i, c;
    for (i = 0; i < text.length; i++) {
      c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') q = false;
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  function pad(n) { return String(n).padStart(2, '0'); }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function toISO(s) {
    s = String(s || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    var m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
    if (m) {
      var a = +m[1], b = +m[2], day = a, mon = b;
      if (b > 12 && a <= 12) { day = b; mon = a; }   // clearly month-first
      return m[3] + '-' + pad(mon) + '-' + pad(day);
    }
    var d = new Date(s);
    return isNaN(d) ? '' : iso(d);
  }
  function fmtDate(s) {
    var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? (+m[3]) + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1] : '';
  }
  function dayNum(s) {
    var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : NaN;
  }

  // Adds your Amazon Associates tag to amazon.* links that don't already have one
  function tagUrl(u, tag) {
    if (!tag || !/^https?:\/\/([^\/]+\.)?amazon\./i.test(u) || /[?&]tag=/.test(u)) return u;
    return u + (u.indexOf('?') < 0 ? '?' : '&') + 'tag=' + encodeURIComponent(tag);
  }

  function fromCSV(text, tag) {
    var rows = parseCSV(text);
    var head = (rows.shift() || []).map(function (h) { return h.trim().toLowerCase().replace(/\s+/g, ''); });
    function cell(r, n) { var i = head.indexOf(n); return i < 0 ? '' : String(r[i] || '').trim(); }
    return rows.map(function (r) {
      return {
        date: toISO(cell(r, 'date')), title: cell(r, 'title'), image: cell(r, 'image'), url: tagUrl(cell(r, 'url'), tag),
        must: /^(y|yes|true|1|x|must)/i.test(cell(r, 'mustbuy')),
        category: cell(r, 'category'), description: cell(r, 'description')
      };
    }).filter(function (p) { return p.title && p.url; });
  }
  // Newest first; rows with the same date keep their sheet order
  function sortProducts(list) {
    return list.map(function (p, i) { return [p, i]; }).sort(function (a, b) {
      if (a[0].date !== b[0].date) return a[0].date < b[0].date ? 1 : -1;
      return a[1] - b[1];
    }).map(function (x) { return x[0]; });
  }

  /* ---------- HTML pieces (same markup on the server and in the browser) ---------- */
  function dataAttrs(p, pos) {
    return ' data-title="' + esc(p.title) + '" data-url="' + esc(p.url) + '" data-pos="' + pos +
      '" data-must="' + (p.must ? 'yes' : 'no') + '" data-date="' + esc(p.date) + '" data-cat="' + esc(p.category) + '"';
  }
  function imgTag(p, ctx, eager) {
    var src = ctx.img(p.image);
    if (!src) return '';
    return '<img src="' + esc(src) + '" data-raw="' + esc(p.image) + '" alt="' + esc(p.title) +
      '" width="400" height="400" loading="' + (eager ? 'eager' : 'lazy') + '" decoding="async">';
  }
  /* Product card. Design adapted from Uiverse.io (credit at the top of assets/style.css).
     Classes use the "uv-" prefix so they cannot clash with other styles. */
  function cardHTML(p, i, ctx) {
    var isNew = p.date && p.date === ctx.today;
    return '<a class="item uv-card" href="' + esc(p.url) + '" target="_blank" rel="sponsored noopener noreferrer"' + dataAttrs(p, i + 1) + '>' +
      '<div class="uv-wrap">' +
        '<div class="uv-image media">' + imgTag(p, ctx, i < (ctx.eager || 0)) + '</div>' +
        '<div class="uv-content">' +
          '<p class="uv-title">' + esc(p.title) + '</p>' +
          (p.description ? '<p class="uv-desc">' + esc(p.description) + '</p>' : '') +
        '</div>' +
        '<span class="uv-btn">View product</span>' +
      '</div>' +
      (p.category ? '<span class="uv-tag">' + esc(p.category) + '</span>' : '') +
      (isNew ? '<span class="uv-new">New</span>' : '') +
      (p.must && ctx.mustSrc ? '<img class="must" src="' + esc(ctx.mustSrc) + '" alt="Must buy" width="108" height="37">' : '') +
      '</a>';
  }
  function gridHTML(items, ctx, emptyText) {
    if (!items.length) return '<p class="note">' + esc(emptyText || 'No picks yet. Check back soon.') + '</p>';
    return '<div class="grid">' + items.map(function (p, i) { return cardHTML(p, i, ctx); }).join('') + '</div>';
  }
  function spotHTML(p, ctx) {
    if (!p) return '';
    var a = dataAttrs(p, 0) + ' href="' + esc(p.url) + '" target="_blank" rel="sponsored noopener noreferrer"';
    return '<section class="spot" aria-label="Top pick">' +
      '<a class="media"' + a + '>' + imgTag(p, ctx, true) + '</a>' +
      '<div class="body"><span class="tag">Top pick</span>' +
        '<h2><a' + a + '>' + esc(p.title) + '</a></h2>' +
        (p.description ? '<p>' + esc(p.description) + '</p>' : '') +
        (p.date ? '<p class="when">Added ' + esc(fmtDate(p.date)) + '</p>' : '') +
        '<a class="btn"' + a + '>View product <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>' +
      '</div></section>';
  }
  function statsHTML(products, ctx) {
    var n = products.length, latest = '', week = 0, t = dayNum(ctx.today);
    products.forEach(function (p) {
      if (p.date && p.date > latest) latest = p.date;
      var d = dayNum(p.date);
      if (!isNaN(d) && !isNaN(t) && t - d >= 0 && t - d < 7) week++;
    });
    var h = '<li><b>' + n + '</b> ' + (n === 1 ? 'pick' : 'picks') + '</li>';
    if (week) h += '<li><b>' + week + '</b> added this week</li>';
    if (latest) h += '<li>Updated <b>' + esc(fmtDate(latest)) + '</b></li>';
    return n ? h : '';
  }

  var api = {
    esc: esc, slugify: slugify, norm: norm, parseCSV: parseCSV, iso: iso, toISO: toISO, fmtDate: fmtDate,
    tagUrl: tagUrl, fromCSV: fromCSV, sortProducts: sortProducts, cardHTML: cardHTML, gridHTML: gridHTML,
    spotHTML: spotHTML, statsHTML: statsHTML
  };
  root.WYS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
