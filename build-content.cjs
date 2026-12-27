/*
  Runs on Vercel at every deploy ("node build-content.cjs").
  1. Copies the static site into /dist
  2. Reads PUBLISHED blog posts and web stories from Supabase
  3. Writes their pages into /dist, and updates the blog list, web stories list, home page and sitemap

  If Supabase is not set up yet, the site is simply copied as it is.
  If Supabase is set up but cannot be reached, the build STOPS, so the old live site stays online.
*/
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const DIST = path.join(ROOT, "dist");
const SITE = "https://www.rupeevo.com";
const NAME = "Rupeevo";
const EXCLUDE = new Set(["dist", "node_modules", ".git", ".vercel", "templates", "supabase", "api",
  "build-content.cjs", "package.json", "package-lock.json", "README.md", "fixture.json"]);

process.on("unhandledRejection", (e) => {
  console.error("BUILD ERROR:", e && e.message ? e.message : e);
  process.exit(1);
});

/* ---------- helpers ---------- */
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const dateText = (iso) => new Date(iso).toLocaleDateString("en-IN",
  { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
const dateIso = (iso) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
const isHttps = (u) => typeof u === "string" && /^https:\/\//i.test(u.trim());

function copyStatic() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });
  for (const name of fs.readdirSync(ROOT)) {
    if (EXCLUDE.has(name)) continue;
    fs.cpSync(path.join(ROOT, name), path.join(DIST, name), { recursive: true });
  }
}

function write(rel, content) {
  const full = path.join(DIST, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

/* ---------- HTML sanitizer for blog bodies (allow-list) ---------- */
const ALLOWED = {
  p: [], h2: [], h3: [], h4: [], strong: [], b: [], em: [], i: [], u: [], br: [], hr: [],
  ul: [], ol: [], li: [], blockquote: [], a: ["href", "title"], img: ["src", "alt", "title"],
  figure: [], figcaption: [], span: [], div: [], code: [], pre: [],
};
const safeUrl = (u) => /^(https?:|mailto:|tel:|\/|#)/i.test(u.trim());

function sanitize(html) {
  html = String(html || "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe|object|embed|noscript|form|svg|math)\b[\s\S]*?<\/\1\s*>/gi, "");
  return html.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, (m, rawName, attrs) => {
    const name = rawName.toLowerCase();
    if (!(name in ALLOWED)) return "";
    if (m.startsWith("</")) return `</${name}>`;
    let out = "";
    const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
    let a;
    while ((a = re.exec(attrs))) {
      const an = a[1].toLowerCase();
      const val = a[2] !== undefined ? a[2] : a[3] !== undefined ? a[3] : a[4] !== undefined ? a[4] : "";
      if (!ALLOWED[name].includes(an)) continue;
      if ((an === "href" || an === "src") && !safeUrl(val)) continue;
      out += ` ${an}="${esc(val.replace(/&amp;/g, "&"))}"`;
    }
    if (name === "a") out += ' rel="noopener"';
    if (name === "img") out += ' loading="lazy"';
    return `<${name}${out}>`;
  });
}

/* ---------- templates (made by build.py) ---------- */
const tpl = (n) => fs.readFileSync(path.join(ROOT, "templates", n), "utf8");
let HEAD, HEADER, FOOTER, CTA, STATIC_POSTS;

function page({ title, desc, urlPath, inner, headExtra = "" }) {
  let head = HEAD.replace(/\{\{TITLE\}\}/g, esc(title)).replace(/\{\{DESC\}\}/g, esc(desc)).replace(/\{\{PATH\}\}/g, urlPath);
  if (urlPath.startsWith("/blog/")) head = head.replace('property="og:type" content="website"', 'property="og:type" content="article"');
  if (headExtra) head = head.replace("</head>", headExtra + "\n</head>");
  return head + HEADER + inner + FOOTER;
}

// Version shared assets so the enquiry and print controls use their matching scripts and styles.
const scriptVersion = require("node:crypto").createHash("sha256")
  .update(fs.readFileSync(path.join(ROOT, "main.js"))).digest("hex").slice(0, 12);

const styleVersion = require("node:crypto").createHash("sha256")
  .update(fs.readFileSync(path.join(ROOT, "style.css"))).digest("hex").slice(0, 12);

function preparePage(html, route) {
  html = html.replace('href="/style.css"', `href="/style.css?v=${styleVersion}"`);
  html = html.replace('href="/market-watch.css"', `href="/market-watch.css?v=${styleVersion}"`);
  html = html.replace('href="/images/favicon.svg"', `href="/images/favicon.svg?v=${styleVersion}"`);
  html = html.replace(/aria-selected="(true|false)" data-type=/g, 'aria-pressed="$1" data-type=');
  const isBlog = route === "/blog" || route.startsWith("/blog/");

  // Reuse one script version across the site.
  html = html.replace('<script src="/main.js">', `<script src="/main.js?v=${scriptVersion}">`);
  // Keep the public support link usable for readers and crawlers without JavaScript.
  html = html.replaceAll('<a href="mailto:support@rupeevo.com">support@rupeevo.com</a>',
    '<!--email_off--><a href="mailto:support@rupeevo.com">support@rupeevo.com</a><!--/email_off-->');
  if (!html.includes('property="og:image"')) {
    html = html.replace("</head>", '<meta property="og:image" content="https://www.rupeevo.com/images/rupeevo-car-finance.webp">\n</head>');
  }
  if (!isBlog && route !== "/used-car-loan") return html;
  if (route.startsWith("/blog/") && !/<meta\b[^>]*\bname=["'](?:robots|googlebot)["']/i.test(html)) {
    html = html.replace("</head>", '<meta name="robots" content="max-image-preview:large">\n</head>');
  }
  return html.replace('<link href="https://fonts.googleapis.com/css2?',
    '<link media="print" data-blog-fonts href="https://fonts.googleapis.com/css2?');
}

const productRoutes = new Map([
  ["/new-car-loan", "new-car"],
  ["/used-car-loan", "used-car"],
  ["/loan-against-car", "car-against"],
  ["/top-up-loan", "top-up"],
  ["/car-loan-balance-transfer", "balance-transfer"],
  ["/personal-loan", "personal"],
  ["/business-loan", "business"],
  ["/home-loan", "home"],
  ["/blog/what-is-a-top-up-loan", "top-up"],
  ["/blog/used-car-loan-documents-checklist", "used-car"]
]);

function prepareEnquiries(html, route) {
  // Carry a single, unambiguous in-article enquiry choice into the common buttons.
  const enquiry = /href="(?:https:\/\/www\.rupeevo\.com)?\/contact\?loan=(new-car|used-car|car-against|top-up|balance-transfer|personal|business|home)#apply"/g;
  let loan = productRoutes.get(route);
  if (!loan && route.startsWith("/blog/")) {
    const products = new Set(Array.from(html.matchAll(enquiry), match => match[1]));
    if (products.size === 1) loan = products.values().next().value;
  }
  if (loan) html = html.replaceAll('href="/contact#apply"', 'href="/contact?loan=' + loan + '#apply"');
  html = html.replaceAll("Jhandewalan Extb, New Delhi - 55", "Jhandewalan Extn, New Delhi")
    .replaceAll("Jhandewalan Extn, New Delhi - 11055", "Jhandewalan Extn, New Delhi");
  return html.replace('<p class="foot-note">Contact: <a href="tel:+918766386613">+91 8766386613</a></p>',
    '<p class="foot-note">Calls · <a href="tel:+918766386613">+91 8766386613</a></p>\n' +
    '      <p class="foot-note">WhatsApp · <a href="https://wa.me/918766386613" rel="noopener noreferrer">+91 8766386613</a></p>');
}

// Static product pages and CMS pages share the same public navigation.
function applySiteHeaders(directory, template, footer) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      applySiteHeaders(file, template, footer);
      continue;
    }
    if (!entry.name.endsWith(".html")) continue;
    const html = fs.readFileSync(file, "utf8");
    if (!html.includes('<header class="site-header">')) continue;
    const route = "/" + path.relative(DIST, file).split(path.sep).join("/").replace(/\.html$/, "").replace(/^index$/, "");
    const header = template.replace(/href="(\/[^"]*)"/g, (attr, href) => {
      if (href === route) return attr + ' aria-current="page"';
      if (href !== "/" && route.startsWith(href + "/")) return attr + ' aria-current="location"';
      return attr;
    });
    const pageHtml = html
      .replace(/<footer class="site-footer">[\s\S]*?<\/footer>/, () => footer)
      .replace(/<header class="site-header">[\s\S]*?<\/header>/, () => header);
    fs.writeFileSync(file, preparePage(prepareEnquiries(pageHtml, route), route));
  }
}

const pageHero = (h1, lead, crumbs) =>
  `<section class="page-hero"><div class="wrap"><p class="crumbs">${crumbs}</p><h1>${esc(h1)}</h1><p class="lead">${esc(lead)}</p></div></section>\n`;

/* ---------- blog ---------- */
function blogPostPage(p) {
  const url = `${SITE}/blog/${p.slug}`;
  const cover = isHttps(p.cover_url) ? `<img src="${esc(p.cover_url)}" alt="${esc(p.title)}" width="1200" height="800" decoding="async">` : "";
  const ld = {
    "@context": "https://schema.org", "@type": "Article", headline: p.title,
    description: p.description || "", datePublished: p.published_at,
    dateModified: p.updated_at || p.published_at, mainEntityOfPage: url,
    image: isHttps(p.cover_url) ? [p.cover_url] : undefined,
    author: { "@type": "Organization", name: NAME },
    publisher: { "@type": "Organization", name: NAME, logo: { "@type": "ImageObject", url: `${SITE}/images/logo-192.png` } },
  };
  const headExtra =
    (isHttps(p.cover_url) ? `<meta property="og:image" content="${esc(p.cover_url)}">\n` : "") +
    `<meta property="article:published_time" content="${esc(p.published_at)}">\n` +
    `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>`;
  // Let readers start the opening paragraph while the cover downloads.
  let body = sanitize(p.body);
  // Keep citations readable when the original source URL is retired.
  if (p.slug === "india-market-brief-2026-12-14") {
    body = body.replace(
      '<a href="https://sbi.bank.in/web/personal-banking/loans/auto-loans/certified-pre-owned-car-loan" rel="noopener">SBI certified pre-owned car loan eligibility and repayment terms</a>',
      '<em>Source — State Bank of India, Certified Pre Owned Car Loan, eligibility and repayment terms as checked on 14 December 2026</em>'
    );
  }
  if (p.slug === "india-market-brief-2026-12-12") {
    body = body.replace(
      '<a href="https://parivahan.gov.in/parivahan/sites/default/files/DownloadForm/form%2035.pdf" rel="noopener">Parivahan’s Form 35</a>',
      '<a href="https://mparivahan.parivahan.gov.in/mstatic/english/rc-info-hp-termination.html" rel="noopener">Parivahan’s hypothecation termination and Form 35 guidance</a>'
    );
  }
  const intro = body.match(/^\s*<p>[\s\S]*?<\/p>/);
  const productLink = /href="(?:https:\/\/www\.rupeevo\.com)?\/contact[?]loan=used-car#apply"/.test(body) && !body.includes('/used-car-loan"')
    ? '<p><a href="/used-car-loan">Estimate your used car loan EMI and upfront costs</a></p>' : "";
  const article = intro ? intro[0] + cover + body.slice(intro[0].length) : cover + body;
  const inner = pageHero(p.title, `Published by Rupeevo · ${dateText(p.published_at)}`,
      '<a href="/">Home</a> / <a href="/blog">Blog</a> / Article') +
    `<section class="section"><div class="wrap"><article class="prose">${article}${productLink}
  <p class="note">Want to see what a loan would cost you? <a class="link" href="/emi-calculator">Open the EMI calculator</a></p>
</article></div></section>\n` + CTA;
  return page({ title: `${p.title} | ${NAME}`, desc: p.description || p.title, urlPath: `/blog/${p.slug}`, inner, headExtra });
}

function blogListPage(blogs) {
  const rows = blogs.map((p) =>
    `<li><h2><a href="/blog/${p.slug}">${esc(p.title)}</a></h2><p>${esc(p.description)}</p><a class="link" href="/blog/${p.slug}">Read article</a></li>`).join("");
  const inner = pageHero("Blog", "Guides on car loans, EMIs and personal loans in plain language.", '<a href="/">Home</a> / Blog') +
    `<section class="section"><div class="wrap faq-wrap"><ul class="post-list" style="margin-top:0">${rows}</ul></div></section>\n`;
  return page({ title: `Blog | ${NAME}`, desc: "Guides on car loans, EMI and personal loans in plain language.", urlPath: "/blog", inner });
}

/* ---------- web stories (AMP) ---------- */
const AMP_BOILERPLATE =
  '<style amp-boilerplate>body{-webkit-animation:-amp-start 8s steps(1,end) 0s 1 normal both;-moz-animation:-amp-start 8s steps(1,end) 0s 1 normal both;-ms-animation:-amp-start 8s steps(1,end) 0s 1 normal both;animation:-amp-start 8s steps(1,end) 0s 1 normal both}@-webkit-keyframes -amp-start{from{visibility:hidden}to{visibility:visible}}@-moz-keyframes -amp-start{from{visibility:hidden}to{visibility:visible}}@-ms-keyframes -amp-start{from{visibility:hidden}to{visibility:visible}}@-o-keyframes -amp-start{from{visibility:hidden}to{visibility:visible}}@keyframes -amp-start{from{visibility:hidden}to{visibility:visible}}</style><noscript><style amp-boilerplate>body{-webkit-animation:none;-moz-animation:none;-ms-animation:none;animation:none}</style></noscript>';

const STORY_CSS =
  "amp-story{font-family:'Helvetica Neue',Arial,sans-serif;color:#fff}" +
  "amp-story-page{background:#000}" +
  ".bgfill{background:linear-gradient(160deg,#d0121b,#101010)}" +
  ".shade{background:linear-gradient(to top,rgba(0,0,0,.88),rgba(0,0,0,0) 62%)}" +
  "amp-story-grid-layer.txt{align-content:end;padding:24px 24px 72px}" +
  ".txt h1,.txt h2{font-size:34px;line-height:1.08;font-weight:800;margin:0 0 12px}" +
  ".txt p{font-size:19px;line-height:1.4;margin:0}" +
  ".tag{display:inline-block;background:#d0121b;border-radius:6px;color:#fff;font-weight:700;font-size:13px;letter-spacing:.08em;text-transform:uppercase;padding:6px 10px;margin:0 0 14px}";

function storyPage(p) {
  const url = `${SITE}/web-stories/${p.slug}`;
  const slides = (Array.isArray(p.slides) ? p.slides : []).filter((s) => s && (s.image || s.heading || s.text));
  const poster = isHttps(p.cover_url) ? p.cover_url : (slides[0] && isHttps(slides[0].image) ? slides[0].image : "");
  if (!poster || !slides.length) return null;

  const pages = slides.map((s, i) => {
    const img = isHttps(s.image)
      ? `<amp-img src="${esc(s.image)}" layout="fill" object-fit="cover" alt="${esc(s.heading || p.title)}"></amp-img>` : "";
    const hTag = i === 0 ? "h1" : "h2";
    const text =
      (i === 0 ? `<span class="tag" animate-in="fade-in" animate-in-duration="0.4s">${esc(NAME)}</span>` : "") +
      (s.heading ? `<${hTag} animate-in="fly-in-bottom" animate-in-duration="0.6s">${esc(s.heading)}</${hTag}>` : "") +
      (s.text ? `<p animate-in="fly-in-bottom" animate-in-delay="0.2s" animate-in-duration="0.6s">${esc(s.text)}</p>` : "");
    const last = i === slides.length - 1;
    const outlink = last && isHttps(p.cta_url)
      ? `\n  <amp-story-page-outlink layout="nodisplay"><a href="${esc(p.cta_url)}">${esc(p.cta_text || "Learn more")}</a></amp-story-page-outlink>` : "";
    return `<amp-story-page id="page-${i + 1}">
  <amp-story-grid-layer template="fill"${img ? "" : ' class="bgfill"'}>${img}</amp-story-grid-layer>
  <amp-story-grid-layer template="fill" class="shade"></amp-story-grid-layer>
  <amp-story-grid-layer template="vertical" class="txt">${text}</amp-story-grid-layer>${outlink}
</amp-story-page>`;
  }).join("\n");

  return `<!doctype html>
<html amp lang="en">
<head>
<meta charset="utf-8">
<script async src="https://cdn.ampproject.org/v0.js"></script>
<script async custom-element="amp-story" src="https://cdn.ampproject.org/v0/amp-story-1.0.js"></script>
<title>${esc(p.title)} | ${NAME}</title>
<link rel="canonical" href="${url}">
<meta name="viewport" content="width=device-width,minimum-scale=1,initial-scale=1">
<meta name="description" content="${esc(p.description || p.title)}">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:type" content="article">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${esc(poster)}">
<link rel="icon" href="/images/favicon.svg" type="image/svg+xml">
${AMP_BOILERPLATE}
<style amp-custom>${STORY_CSS}</style>
</head>
<body>
<amp-story standalone title="${esc(p.title)}" publisher="${NAME}" publisher-logo-src="${SITE}/images/logo-192.png" poster-portrait-src="${esc(poster)}">
${pages}
</amp-story>
</body>
</html>
`;
}

function storiesListPage(stories) {
  const cards = stories.map((p) => {
    const poster = isHttps(p.cover_url) ? p.cover_url : (p.slides.find((s) => isHttps(s.image)) || {}).image;
    return `<a class="story-card" href="/web-stories/${p.slug}"><img src="${esc(poster)}" alt="" loading="lazy"><span>${esc(p.title)}</span></a>`;
  }).join("");
  const body = stories.length
    ? `<div class="story-cards">${cards}</div>` : `<p class="muted">Stories will appear here soon.</p>`;
  const inner = pageHero("Web stories", "Quick visual stories on car loans, EMI and personal loans.", '<a href="/">Home</a> / Web stories') +
    `<section class="section"><div class="wrap">${body}</div></section>\n`;
  return page({ title: `Web stories | ${NAME}`, desc: "Quick visual stories on car loans, EMI and personal loans.", urlPath: "/web-stories", inner });
}

function keyProblem(k) {
  if (/^sb_secret_/.test(k)) return "This is a SECRET key.";
  const parts = String(k).split(".");
  if (parts.length === 3) {
    try {
      const role = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")).role;
      if (role === "service_role") return "This is the service_role key.";
    } catch (e) { /* not a readable JWT */ }
  }
  return "";
}

/* ---------- main ---------- */
async function loadPosts() {
  if (process.env.CONTENT_FIXTURE) {
    return JSON.parse(fs.readFileSync(process.env.CONTENT_FIXTURE, "utf8"));
  }
  const cfgPath = path.join(ROOT, "supabase-config.json");
  if (!fs.existsSync(cfgPath)) return null;
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8")); }
  catch (e) {
    console.error("STOP: supabase-config.json is not valid JSON (" + e.message + "). Keep the quotes and commas exactly as in the example: two lines, a comma after the first one only.");
    process.exit(1);
  }
  if (!cfg.url || !cfg.anonKey || /YOUR/i.test(cfg.url + cfg.anonKey)) return null;

  // Safety: a secret key must never sit in this public file
  const bad = keyProblem(cfg.anonKey);
  if (bad) {
    console.error("STOP: supabase-config.json has the wrong key. " + bad + "\n" +
      "Put only the PUBLISHABLE key (sb_publishable_...) or the legacy anon key there, then rotate the key you pasted by mistake in Supabase (Settings > API Keys).");
    process.exit(1);
  }

  const endpoint = `${cfg.url.replace(/\/$/, "")}/rest/v1/posts?select=*&status=eq.published&order=published_at.desc,id.desc`;
  // New publishable keys (sb_publishable_...) are not JWTs, so they go in the apikey header only.
  const headers = { apikey: cfg.anonKey };
  if (/^eyJ/.test(cfg.anonKey)) headers.Authorization = `Bearer ${cfg.anonKey}`;
  const rows = [];
  for (;;) {
    let res;
    try { res = await fetch(endpoint + "&limit=500&offset=" + rows.length, { headers }); }
    catch (e) {
      console.error(`STOP: cannot reach Supabase at ${cfg.url}. Check the Project URL in supabase-config.json (it must look like https://xxxx.supabase.co). (${e.message})`);
      process.exit(1);
    }
    if (!res.ok) {
      const text = await res.text();
      let hint = "";
      if (res.status === 401 || /invalid api key/i.test(text)) hint = "The key in supabase-config.json is wrong or incomplete. Copy the Publishable key again from Supabase > Connect.";
      else if (res.status === 404 || /PGRST205|Could not find the table/i.test(text)) hint = "The posts table does not exist in this Supabase project. Run supabase/schema.sql in the SQL Editor of THIS project.";
      else if (res.status === 403 || /permission denied/i.test(text)) hint = "Permission denied. Re-run supabase/schema.sql so the read rules exist.";
      console.error(`STOP: Supabase answered ${res.status}. ${hint}\nDetails: ${text.slice(0, 300)}`);
      process.exit(1);
    }
    const batch = await res.json();
    if (!Array.isArray(batch)) throw new Error("Invalid published post response");
    if (!batch.length) return rows;
    rows.push(...batch);
  }
}

(async function main() {
  console.log("Step 1: copying site files");
  copyStatic();
  console.log("Step 2: reading posts from Supabase");

  let rows;
  try {
    rows = await loadPosts();
  } catch (err) {
    console.error("Could not read posts from Supabase. Stopping so the live site is not changed.\n", err.message);
    process.exit(1);
  }
  if (rows === null) rows = [];

  const needed = ["head.html", "header.html", "footer.html", "cta.html", "static-posts.json", "featured-stories.json"];
  const missing = needed.filter((f) => !fs.existsSync(path.join(ROOT, "templates", f)));
  if (missing.length) {
    console.error("STOP: these files are missing from the 'templates' folder in your GitHub repo: " + missing.join(", ") +
      ". Restore the templates folder, then redeploy.");
    process.exit(1);
  }
  console.log("Step 3: building blog and web story pages");
  HEAD = tpl("head.html"); HEADER = tpl("header.html"); FOOTER = tpl("footer.html"); CTA = tpl("cta.html");
  STATIC_POSTS = JSON.parse(tpl("static-posts.json"));

  const blogs = [], stories = [];
  for (const p of rows) {
    if (!p || !SLUG_RE.test(p.slug || "") || !p.title || !p.published_at) { console.warn("Skipped a post with missing data:", p && p.slug); continue; }
    if (p.kind === "blog") blogs.push(p);
    else if (p.kind === "story") { p.slides = Array.isArray(p.slides) ? p.slides : []; stories.push(p); }
  }

  blogs.forEach((p) => write(`blog/${p.slug}.html`, blogPostPage(p)));
  const okStories = [];
  const featuredStories = JSON.parse(tpl("featured-stories.json"));
  const publishedStorySlugs = new Set(stories.map((p) => p.slug));
  const storyFeed = [...stories, ...featuredStories.filter((p) => !publishedStorySlugs.has(p.slug))];
  storyFeed.forEach((p) => {
    const html = storyPage(p);
    if (!html) { console.warn("Story skipped (needs a cover image and at least one slide):", p.slug); return; }
    write(`web-stories/${p.slug}.html`, html);
    okStories.push(p);
  });

  // Briefs use the Indian publication date. Closing reports use the exchange session date.
  const reports = blogs.filter(p => /^india-market-(brief|close)-\d{4}-\d{2}-\d{2}$/.test(p.slug))
    .sort((a, b) => b.slug.slice(-10).localeCompare(a.slug.slice(-10)));
  const briefs = reports.filter(p => p.slug.startsWith("india-market-brief-"));
  const wraps = reports.filter(p => p.slug.startsWith("india-market-close-"));
  const listReports = (items) => `<ul class="mw-report-list">${items.map(p => {
    const date = p.slug.slice(-10);
    return `<li><time datetime="${date}">${esc(dateText(date))}</time><h3><a href="/blog/${p.slug}">${esc(p.title)}</a></h3><p>${esc(p.description)}</p></li>`;
  }).join("")}</ul>`;
  const marketFile = path.join(DIST, "market-watch.html");
  const guide = blogs.find(p => p.slug === "rbi-repo-rate-car-loan-emi");
  let market = fs.readFileSync(marketFile, "utf8").replace("<!--BORROWER_GUIDE-->",
    guide ? '<a href="/blog/rbi-repo-rate-car-loan-emi">When does a repo cut change my EMI?</a>' : "");
  if (briefs.length) {
    const section = `<section class="mw-section wrap mw-wrap-section" id="daily-brief" aria-labelledby="daily-brief-title">
      <h2 id="daily-brief-title">India markets and car finance</h2>
      ${listReports(briefs.slice(0, 3))}
      <a href="/market-watch/archive">All market updates</a>
    </section>`;
    market = market.replace("<!--DAILY_BRIEF_LINK-->", '<a href="#daily-brief">Daily updates</a>')
      .replace("<!--DAILY_BRIEFS-->", () => section);
  }
  if (wraps.length) {
    market = market.replace(/<!--MARKET_WRAPS_START-->[\s\S]*?<!--MARKET_WRAPS_END-->/,
      () => '<h3>Closing reports</h3>' + listReports(wraps.slice(0, 5)) + '<a href="/market-watch/archive">All market updates</a>');
  }
  fs.writeFileSync(marketFile, market, "utf8");
  write("market-wrap-releases.json", JSON.stringify(wraps.slice(0, 14).map(p => p.slug)));
  const archive = '<div class="mw"><section class="mw-section wrap"><p><a href="/market-watch">India markets</a> / Archive</p><h1>Indian stock market and car finance updates</h1>' +
    (reports.length ? listReports(reports) : '<p>The archive begins with the first published market update.</p>') + '</section></div>';
  write("market-watch/archive.html", page({ title:"Indian stock market and car finance updates | Rupeevo",
    desc:"Read dated market recaps, banking and auto news, and practical guides to car loan costs in India.",
    urlPath:"/market-watch/archive", inner:archive, headExtra:'<link rel="stylesheet" href="/market-watch.css">' }));

  // Blog list: database posts first, then the sample articles that ship with the site
  const dbSlugs = new Set(blogs.map((b) => b.slug));
  const samples = STATIC_POSTS.filter((s) => !dbSlugs.has(s.slug)).map((s) => ({ slug: s.slug, title: s.title, description: s.desc, cover_url: s.cover_url }));
  write("blog.html", blogListPage([...blogs, ...samples]));
  write("web-stories.html", storiesListPage(okStories));

  // Feature published CMS entries first, followed by the built-in guides.
  const latest = [...blogs, ...samples].slice(0, 3).map((p) => {
    const photo = isHttps(p.cover_url) ? `<img src="${esc(p.cover_url)}" alt="" loading="lazy" width="540" height="312">` : "";
    return `<article class="editorial-card">${photo}<div><h3><a href="/blog/${p.slug}">${esc(p.title)}</a></h3><p>${esc(p.description)}</p></div></article>`;
  }).join("\n");
  const latestStories = okStories.slice(0, 3).map((p) => {
    const poster = isHttps(p.cover_url) ? p.cover_url : p.slides.find((s) => isHttps(s.image)).image;
    return `<a class="editorial-story" href="/web-stories/${p.slug}"><img src="${esc(poster)}" alt="" width="260" height="340" loading="lazy"><span>${esc(p.title)}</span></a>`;
  }).join("\n");
  const homePath = path.join(DIST, "index.html");
  const home = fs.readFileSync(homePath, "utf8")
    .replace(/<!--BLOG_LATEST_START-->[\s\S]*?<!--BLOG_LATEST_END-->/, () => `<!--BLOG_LATEST_START-->${latest}<!--BLOG_LATEST_END-->`)
    .replace(/<!--STORIES_START-->[\s\S]*?<!--STORIES_END-->/, () => `<!--STORIES_START-->${latestStories}<!--STORIES_END-->`);
  fs.writeFileSync(homePath, home, "utf8");

  // Sitemap
  const smPath = path.join(DIST, "sitemap.xml");
  let sm = fs.readFileSync(smPath, "utf8");
  const existingUrls = new Set(Array.from(sm.matchAll(/<loc>([^<]+)<\/loc>/g), (match) => match[1]));
  // Listing modification dates follow content updates, including later CMS publishes.
  function updateListing(route, rows) {
    const latest = rows.map(p => dateIso(p.updated_at || p.published_at)).sort().pop();
    if (!latest) return;
    const loc = `<loc>${SITE}${route}</loc>`;
    const start = sm.indexOf(loc + "<lastmod>");
    if (start < 0) return;
    const offset = start + loc.length + "<lastmod>".length;
    const current = sm.slice(offset, offset + 10);
    if (latest > current) sm = sm.slice(0, offset) + latest + sm.slice(offset + 10);
  }
  updateListing("/blog", blogs);
  updateListing("/web-stories", okStories);
  updateListing("/", blogs.concat(okStories));
  const add = [
    ...(reports.length ? [{ loc: "/market-watch/archive", d: reports[0].published_at }] : []),
    ...blogs.map((p) => ({ loc: `/blog/${p.slug}`, d: p.updated_at || p.published_at })),
    ...okStories.map((p) => ({ loc: `/web-stories/${p.slug}`, d: p.updated_at || p.published_at })),
  ].filter((u) => !existingUrls.has(`${SITE}${u.loc}`)).map((u) => `  <url><loc>${SITE}${u.loc}</loc><lastmod>${dateIso(u.d)}</lastmod></url>\n`).join("");
  sm = sm.replace("</urlset>", add + "</urlset>");
  fs.writeFileSync(smPath, sm, "utf8");

  applySiteHeaders(DIST, HEADER.slice(0, HEADER.indexOf("</header>") + "</header>".length),
    FOOTER.slice(FOOTER.indexOf('<footer class="site-footer">'), FOOTER.indexOf("</footer>") + "</footer>".length));
  console.log(`Built ${blogs.length} blog post(s) and ${okStories.length} web story(ies).`);
})();
