#!/usr/bin/env node
/*
 * Builds the whole site as plain HTML from your Google Sheet, so search engines and AI
 * assistants can read every product without running JavaScript.
 *
 * Runs in GitHub Actions every few hours (see .github/workflows/build.yml).
 * Edit site.config.json for names, links and text. Do not edit the generated files
 * (index.html, about/, privacy/, category/, sitemap.xml, robots.txt, llms.txt).
 *
 * Local use:  node build.mjs            (reads the sheet)
 *             SHEET_CSV_FILE=sample.csv node build.mjs
 *             BOOTSTRAP=1 node build.mjs  (empty shell that loads the sheet in the browser)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const S = require(path.join(ROOT, 'assets/shared.js'));
const { esc } = S;
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));
const SITE = (process.env.SITE_URL || cfg.siteUrl || '').replace(/\/+$/, '');
const BOOTSTRAP = !!process.env.BOOTSTRAP;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: cfg.timezone || 'Asia/Kolkata' }).format(new Date());

/* ---------- read the sheet ---------- */
async function loadCSV() {
  if (process.env.SHEET_CSV_FILE) return fs.readFileSync(process.env.SHEET_CSV_FILE, 'utf8');
  const res = await fetch(cfg.sheetCsvUrl, { headers: { 'cache-control': 'no-cache' } });
  if (!res.ok) throw new Error('Could not read the sheet (HTTP ' + res.status + '). Is it shared as "Anyone with the link"?');
  return res.text();
}
let products = [];
if (!BOOTSTRAP) {
  products = S.sortProducts(S.fromCSV(await loadCSV(), cfg.amazonTag));
  if (!products.length) {
    console.error('The sheet has no usable rows (each needs a title and url). Leaving the site as it is.');
    process.exit(1);
  }
}

/* ---------- files in the repo (matched ignoring capitals) ---------- */
function listFiles(dir) {
  try {
    return fs.readdirSync(path.join(ROOT, dir)).filter((f) => fs.statSync(path.join(ROOT, dir, f)).isFile())
      .map((f) => (dir ? dir + '/' + f : f));
  } catch { return []; }
}
const byNorm = new Map();
for (const f of [...listFiles(''), ...listFiles('images')]) byNorm.set(S.norm(f), f);
const findAsset = (name) => byNorm.get(S.norm('images/' + name)) || byNorm.get(S.norm(name)) || '';
const isAbs = (u) => /^(https?:|data:|\/\/)/i.test(u);
function resolveRaw(raw) {
  raw = (raw || '').trim();
  if (!raw || isAbs(raw)) return raw;
  let p = raw.replace(/^\.?\//, '');
  if (!p.includes('/')) p = 'images/' + p;
  return byNorm.get(S.norm(p)) || p;
}
const imgFor = (rel) => (raw) => { const r = resolveRaw(raw); return !r || isAbs(r) ? r : rel + r; };

/* ---------- categories ---------- */
const catMap = new Map();
for (const p of products) {
  const slug = S.slugify(p.category);
  if (!slug) continue;
  if (!catMap.has(slug)) catMap.set(slug, { slug, name: p.category, count: 0 });
  catMap.get(slug).count++;
}
const cats = [...catMap.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

/* ---------- page pieces ---------- */
const css = fs.readFileSync(path.join(ROOT, 'assets/style.css'), 'utf8');
const clientJS = fs.readFileSync(path.join(ROOT, 'assets/shared.js'), 'utf8') + '\n' + fs.readFileSync(path.join(ROOT, 'assets/app.js'), 'utf8');
const homeHref = (rel) => rel || './';

function header(rel, withSearch) {
  const brand = findAsset('header.png');
  return `<header class="top"><div class="in">
<a class="logo" href="${homeHref(rel)}" aria-label="${esc(cfg.name)} home">${brand ? `<img class="brand" src="${rel + brand}" alt="${esc(cfg.name)}" width="368" height="73">` : ''}<span class="wordmark"${brand ? ' hidden' : ''}>${esc(cfg.name)}</span></a>
${withSearch ? `<form class="search" role="search" onsubmit="return false"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="q" type="search" placeholder="Search products" aria-label="Search products" autocomplete="off" enterkeyhint="search"></form>` : ''}
<button class="theme" id="theme" type="button" aria-label="Switch light or dark theme"><svg class="moon" viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg><svg class="sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></button>
</div></header>`;
}

function chips(rel, active) {
  if (!cats.length) return '';
  const cur = (on) => (on ? ' aria-current="page"' : '');
  return `<nav class="chips" aria-label="Categories"><a class="chip" href="${homeHref(rel)}"${cur(active === '')}>All</a>` +
    cats.map((c) => `<a class="chip" href="${rel}category/${c.slug}/"${cur(active === c.slug)}>${esc(c.name)}</a>`).join('') + '</nav>';
}

function faqHTML() {
  if (!cfg.faq?.length) return '';
  return `<section class="sec" id="about-picks"><h2>About these picks</h2><div class="faq">${cfg.faq.map((f) => `<div><h3>${esc(f.q)}</h3><p>${esc(f.a)}</p></div>`).join('')}</div></section>`;
}
function joinHTML() {
  if (!cfg.whatsapp) return '';
  return `<section class="join"><div><h2>Get new picks on WhatsApp</h2><p>One message when something new is added.</p></div><a class="btn" href="${esc(cfg.whatsapp)}" target="_blank" rel="noopener noreferrer">Join the channel</a></section>`;
}
function footer(rel) {
  const social = [cfg.instagram && `<li><a href="${esc(cfg.instagram)}" target="_blank" rel="noopener noreferrer">Instagram</a></li>`,
    cfg.x && `<li><a href="${esc(cfg.x)}" target="_blank" rel="noopener noreferrer">X</a></li>`,
    cfg.whatsapp && `<li><a href="${esc(cfg.whatsapp)}" target="_blank" rel="noopener noreferrer">WhatsApp</a></li>`].filter(Boolean).join('');
  return `<footer class="foot"><div class="wrap"><div class="cols">
<div class="about-us"><h2>${esc(cfg.name)}</h2><p>${esc(cfg.description)}</p></div>
<div><h2>Browse</h2><ul><li><a href="${homeHref(rel)}">Latest picks</a></li>${cats.slice(0, 6).map((c) => `<li><a href="${rel}category/${c.slug}/">${esc(c.name)}</a></li>`).join('')}</ul></div>
<div><h2>About</h2><ul><li><a href="${rel}about/">About us</a></li><li><a href="${rel}about/#disclosure">Affiliate disclosure</a></li><li><a href="${rel}privacy/">Privacy policy</a></li><li><a href="${rel}sitemap.xml">Site map</a></li></ul></div>
<div><h2>Follow</h2><ul>${social}</ul></div>
</div><div class="legal"><span>${esc(cfg.disclosure)}</span><span>&copy; ${today.slice(0, 4)} ${esc(cfg.name)}${cfg.credit ? '. ' + esc(cfg.credit) : ''}</span></div></div></footer>`;
}
function followBar() {
  const ig = cfg.instagram ? `<a href="${esc(cfg.instagram)}" target="_blank" rel="noopener noreferrer" aria-label="Instagram"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg></a>` : '';
  const x = cfg.x ? `<a href="${esc(cfg.x)}" target="_blank" rel="noopener noreferrer" aria-label="X"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg></a>` : '';
  return `<nav class="follow" aria-label="Follow ${esc(cfg.name)}"><span>Follow for more</span>${ig}${x}</nav>`;
}

/* ---------- page shell ---------- */
function page({ file, rel, title, desc, canonicalPath, body, jsonld = [], category = '', listing = false, noindex = false }) {
  const must = findAsset('must-buy.png');
  const ph = findAsset('placeholder.png');
  const fav32 = findAsset('favicon-32.png'), fav64 = findAsset('favicon.png'), apple = findAsset('apple-touch-icon.png');
  const logo = findAsset('logo.png') || findAsset('header.png');
  const canonical = SITE + '/' + canonicalPath;
  const data = { rel, category, mustSrc: must ? rel + must : '', repo: cfg.repo, sheetCsvUrl: listing ? cfg.sheetCsvUrl : '', amazonTag: cfg.amazonTag || '', products: listing && !BOOTSTRAP ? products : [] };
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
${cfg.gaId ? `<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=${esc(cfg.gaId)}"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', '${esc(cfg.gaId)}');
</script>` : ''}
${cfg.adsenseClient ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(cfg.adsenseClient)}" crossorigin="anonymous"></script>` : ''}
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canonical)}">
${noindex ? '<meta name="robots" content="noindex">' : '<meta name="robots" content="index, follow, max-image-preview:large">'}
<meta name="theme-color" id="tc" content="#f3f5f9">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(cfg.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
${logo ? `<meta property="og:image" content="${esc(SITE + '/' + logo)}">` : ''}
<meta name="twitter:card" content="summary">
${fav32 ? `<link rel="icon" href="${rel + fav32}?v=2" type="image/png" sizes="32x32">` : ''}
${fav64 ? `<link rel="icon" href="${rel + fav64}?v=2" type="image/png" sizes="64x64">` : ''}
${apple ? `<link rel="apple-touch-icon" href="${rel + apple}?v=2">` : ''}
${ph && listing ? `<link rel="preload" as="image" href="${rel + ph}">` : ''}
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400;12..96,500;12..96,600;12..96,800&display=swap" rel="stylesheet">
<script>
(function () {
  var root = document.documentElement, saved = null, mq = window.matchMedia && matchMedia('(prefers-color-scheme: dark)');
  root.className += ' js';
  try { saved = localStorage.getItem('theme'); } catch (e) {}
  window.setTheme = function (t) {
    root.dataset.theme = t;
    var m = document.getElementById('tc');
    if (m) m.content = t === 'dark' ? '#0a0d12' : '#f3f5f9';
  };
  setTheme(saved || (mq && mq.matches ? 'dark' : 'light'));
  if (!saved && mq && mq.addEventListener) mq.addEventListener('change', function (e) {
    try { if (localStorage.getItem('theme')) return; } catch (x) {}
    setTheme(e.matches ? 'dark' : 'light');
  });
})();
</script>
<style>
:root { --ph: ${ph && listing ? `url("${rel + ph}")` : 'none'}; }
${css}
</style>
${jsonld.map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, '\\u003c')}</script>`).join('\n')}
</head>
<body${listing ? ' class="has-search"' : ''}>
<a class="skip" href="#main">Skip to content</a>
${header(rel, listing)}
<main id="main" class="wrap">
${body}
</main>
${footer(rel)}
${followBar()}
<script id="wys-data" type="application/json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
<script>
${clientJS}
</script>
</body>
</html>
`;
  write(file, html);
}
function write(file, content) {
  const full = path.join(ROOT, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

/* ---------- structured data ---------- */
const absImg = (p) => { const r = resolveRaw(p.image); return !r ? undefined : isAbs(r) ? r : SITE + '/' + r; };
const orgLD = () => ({
  '@context': 'https://schema.org', '@type': 'Organization', name: cfg.name, url: SITE + '/',
  ...(findAsset('logo.png') ? { logo: SITE + '/' + findAsset('logo.png') } : {}),
  sameAs: [cfg.instagram, cfg.x].filter(Boolean)
});
const siteLD = () => ({ '@context': 'https://schema.org', '@type': 'WebSite', name: cfg.name, url: SITE + '/' });
const listLD = (items, name) => ({
  '@context': 'https://schema.org', '@type': 'ItemList', name, numberOfItems: items.length,
  itemListElement: items.slice(0, 50).map((p, i) => ({
    '@type': 'ListItem', position: i + 1, name: p.title, url: p.url, ...(absImg(p) ? { image: absImg(p) } : {})
  }))
});
const faqLD = () => cfg.faq?.length ? {
  '@context': 'https://schema.org', '@type': 'FAQPage',
  mainEntity: cfg.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } }))
} : null;

/* ---------- home ---------- */
function ctxFor(rel) { return { rel, today, mustSrc: findAsset('must-buy.png') ? rel + findAsset('must-buy.png') : '', img: imgFor(rel), eager: 4 }; }
{
  const rel = '';
  const ctx = ctxFor(rel);
  const topPick = products.find((p) => p.must);
  const skeleton = '<div class="grid">' + '<div class="skel"></div>'.repeat(8) + '</div>';
  const body = `<section class="hero"><h1>${esc(cfg.h1)}</h1><p class="intro">${esc(cfg.intro)}</p><ul class="stats" id="stats">${S.statsHTML(products, ctx)}</ul></section>
<div id="spot">${topPick ? S.spotHTML(topPick, ctx) : ''}</div>
${chips(rel, '')}
<section class="sec" id="picks"><h2>Latest picks</h2><div id="list">${BOOTSTRAP ? skeleton : S.gridHTML(products, ctx)}</div></section>
${cats.length ? `<section class="sec" id="browse"><h2>Browse by category</h2><div class="cats">${cats.map((c) => `<a href="category/${c.slug}/"><b>${esc(c.name)}</b><span>${c.count} ${c.count === 1 ? 'pick' : 'picks'}</span></a>`).join('')}</div></section>` : ''}
${faqHTML()}
${joinHTML()}`;
  page({
    file: 'index.html', rel, title: cfg.title, desc: cfg.description, canonicalPath: '', body, listing: true,
    jsonld: [orgLD(), siteLD(), ...(products.length ? [listLD(products, 'Latest picks')] : []), faqLD()].filter(Boolean)
  });
}

/* ---------- category pages ---------- */
fs.rmSync(path.join(ROOT, 'category'), { recursive: true, force: true });
for (const c of cats) {
  const rel = '../../';
  const ctx = ctxFor(rel);
  const pool = products.filter((p) => S.slugify(p.category) === c.slug);
  const latest = pool.reduce((m, p) => (p.date > m ? p.date : m), '');
  const answer = `${pool.length} ${c.name.toLowerCase()} ${pool.length === 1 ? 'pick' : 'picks'} from ${cfg.name}${latest ? ', last updated ' + S.fmtDate(latest) : ''}. Tap a product to see it at the store.`;
  const body = `<section class="hero"><p class="crumbs"><a href="${rel}">Home</a> / ${esc(c.name)}</p><h1>${esc(c.name)} picks</h1><p class="answer">${esc(answer)}</p><ul class="stats" id="stats">${S.statsHTML(pool, ctx)}</ul></section>
${chips(rel, c.slug)}
<section class="sec"><div id="list">${S.gridHTML(pool, ctx)}</div></section>`;
  page({
    file: `category/${c.slug}/index.html`, rel, title: `${c.name} picks | ${cfg.name}`, desc: answer,
    canonicalPath: `category/${c.slug}/`, body, listing: true, category: c.slug,
    jsonld: [orgLD(), listLD(pool, `${c.name} picks`), {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
        { '@type': 'ListItem', position: 2, name: c.name, item: `${SITE}/category/${c.slug}/` }]
    }]
  });
}

/* ---------- about and privacy ---------- */
{
  const rel = '../';
  const contact = cfg.email ? `Email us at <a href="mailto:${esc(cfg.email)}">${esc(cfg.email)}</a>.` :
    `Message us on ${[cfg.instagram && `<a href="${esc(cfg.instagram)}">Instagram</a>`, cfg.x && `<a href="${esc(cfg.x)}">X</a>`].filter(Boolean).join(' or ')}.`;
  const sections = (cfg.about || []).map((s) => `<h2>${esc(s.h)}</h2><p>${esc(s.p)}</p>`).join('');
  page({
    file: 'about/index.html', rel, title: `About | ${cfg.name}`, desc: `About ${cfg.name}: what this site is, how we pick products and how we earn money.`,
    canonicalPath: 'about/', jsonld: [orgLD()],
    body: `<article class="prose"><h1>About ${esc(cfg.name)}</h1>${sections}
<h2 id="disclosure">How we earn money</h2><p>Some links on this site are affiliate links. If you buy through one, we may earn a commission at no extra cost to you. ${esc(cfg.disclosure)}</p>
<h2>Contact</h2><p>${contact}</p></article>`
  });
  page({
    file: 'privacy/index.html', rel, title: `Privacy policy | ${cfg.name}`, desc: `How ${cfg.name} uses analytics, advertising and affiliate links.`,
    canonicalPath: 'privacy/', jsonld: [orgLD()],
    body: `<article class="prose"><h1>Privacy policy</h1><p>Last updated ${esc(S.fmtDate(today))}.</p>
<h2>What we collect</h2><p>You don't need an account to use ${esc(cfg.name)}, and we don't ask you for personal details. We use Google Analytics to count visits and to see which pages and products are popular. It records things like the pages you view, the products you tap, your device type and your approximate location, and it may use cookies or similar technology.</p>
<h2>Advertising</h2><p>We show ads through Google AdSense. Google and its partners may use cookies to show ads, including ads based on your visits to this and other sites. You can manage ad personalisation at <a href="https://adssettings.google.com">adssettings.google.com</a> or opt out at <a href="https://www.aboutads.info">aboutads.info</a>.</p>
<h2>Affiliate links</h2><p>Product links go to other websites, such as Amazon. Those sites have their own privacy practices, which we don't control. Affiliate links may set a cookie so the seller can credit us for a purchase. ${esc(cfg.disclosure)}</p>
<h2>Your choices</h2><p>You can block or delete cookies in your browser settings. The site still works without them.</p>
<h2>Children</h2><p>${esc(cfg.name)} is not aimed at children.</p>
<h2>Contact</h2><p>${contact}</p></article>`
  });
}

/* ---------- sitemap, robots, llms.txt ---------- */
{
  const latest = products.reduce((m, p) => (p.date > m ? p.date : m), '') || today;
  const urls = [['', latest], ...cats.map((c) => [`category/${c.slug}/`, products.filter((p) => S.slugify(p.category) === c.slug).reduce((m, p) => (p.date > m ? p.date : m), '') || latest]),
    ['about/', today], ['privacy/', today]];
  write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map(([u, d]) => `  <url><loc>${esc(SITE + '/' + u)}</loc><lastmod>${d}</lastmod></url>`).join('\n') + '\n</urlset>\n');
  write('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
  write('llms.txt', `# ${cfg.name}\n\n> ${cfg.description}\n\n${cfg.name} shares a new product pick every day. Each product links to the seller's page. We don't sell products and we don't show prices.\n\n## Pages\n\n- [Latest picks](${SITE}/): every product, newest first\n${cats.map((c) => `- [${c.name}](${SITE}/category/${c.slug}/): ${c.count} ${c.count === 1 ? 'pick' : 'picks'}`).join('\n')}\n- [About us](${SITE}/about/): how the site works and how it earns money\n- [Privacy policy](${SITE}/privacy/)\n`);
}

console.log(`Built ${products.length} products, ${cats.length} categories${BOOTSTRAP ? ' (bootstrap shell)' : ''}.`);
