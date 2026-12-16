const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");

const html = readFileSync(join(__dirname, "..", "index.html"), "utf8");
const css = readFileSync(join(__dirname, "..", "operations.css"), "utf8");
const app = readFileSync(join(__dirname, "..", "app.js"), "utf8");
const operations = readFileSync(join(__dirname, "..", "operations.js"), "utf8");
const sw = readFileSync(join(__dirname, "..", "sw.js"), "utf8");
const sidebar =
  html.match(/<aside class="dashboard-sidebar"[\s\S]*?<\/aside>/)?.[0] ?? "";
const bottomNav =
  html.match(/<nav class="bottom-nav"[\s\S]*?<\/nav>/)?.[0] ?? "";
const moreStart = html.indexOf('<section class="more-sheet"');
const moreEnd = html.indexOf("<!-- Setup banner", moreStart);
const moreSheet =
  moreStart >= 0 && moreEnd >= 0 ? html.slice(moreStart, moreEnd) : "";
const expectedViews = [
  "calendar",
  "damage",
  "data",
  "divisi",
  "engine",
  "irrigator",
  "outstanding",
  "overview",
  "performance",
  "severity",
  "spareparts",
  "sumur",
];
const tabs = (markup) =>
  [...markup.matchAll(/data-tab="([^"]+)"/g)].map((match) => match[1]);

test("desktop sidebar keeps all dashboard pages grouped and directly reachable", () => {
  assert.ok(sidebar, "desktop sidebar exists");
  assert.match(sidebar, /aria-label="Navigasi utama dashboard"/);
  assert.deepEqual(tabs(sidebar).sort(), expectedViews);
  assert.equal(new Set(tabs(sidebar)).size, 12);
  for (const group of [
    "Ringkasan",
    "Operasional",
    "Analisis",
    "Aset",
    "Pengadaan",
    "Laporan",
  ]) {
    assert.ok(sidebar.includes(`>${group}<`), `sidebar group ${group} exists`);
  }
  assert.doesNotMatch(html, /id="tabNav"|id="mobileTabs"|class="[^"]*tab-btn/);
});

test("mobile uses four quick links and a complete accessible More sheet", () => {
  assert.ok(bottomNav, "mobile bottom navigation exists");
  assert.deepEqual(tabs(bottomNav), [
    "overview",
    "outstanding",
    "performance",
    "spareparts",
  ]);
  assert.equal((bottomNav.match(/class="bottom-item/g) ?? []).length, 5);
  assert.match(
    bottomNav,
    /id="moreBtn"[^>]*aria-controls="moreSheet"[^>]*aria-expanded="false"/,
  );
  assert.ok(moreSheet, "mobile all-pages sheet exists");
  assert.deepEqual(tabs(moreSheet).sort(), expectedViews);
  assert.match(moreSheet, /role="dialog" aria-modal="true"/);
  assert.match(moreSheet, /id="moreClose"/);
  assert.match(bottomNav, /id="badgeOpenBottom"/);
});

test("navigation badges stay available and synchronized on desktop and mobile", () => {
  const badges = [
    "open",
    "damage",
    "divisi",
    "severity",
    "engine",
    "irrigator",
    "sumur",
    "spareparts",
  ];
  for (const badge of badges) {
    assert.match(sidebar, new RegExp(`data-nav-badge="${badge}"`));
    assert.match(moreSheet, new RegExp(`data-nav-badge="${badge}"`));
  }
  assert.match(bottomNav, /id="badgeOpenBottom"[^>]*data-nav-badge="open"/);
  assert.match(app, /querySelectorAll\(`\[data-nav-badge=/);
  assert.match(operations, /querySelectorAll\('\[data-nav-badge="open"\]'\)/);
});

test("HTML asset URLs and service-worker cache use the same release version", () => {
  const version = html.match(/window\.APP_VERSION="(v\d+)"/)?.[1];
  assert.ok(version, "application version is declared");
  assert.match(sw, new RegExp(`pg2-dashboard-${version}`));
  for (const asset of [
    "assets/tailwind.css",
    "config.js",
    "operations.css",
    "ops-metrics.js",
    "app.js",
    "operations.js",
  ]) {
    assert.ok(html.includes(`${asset}?v=${version.slice(1)}`), `${asset} is cache-busted`);
  }
});

test("responsive navigation reserves desktop content space and mobile safe-area room", () => {
  assert.match(css, /@media \(min-width: 901px\)/);
  assert.match(css, /@media \(max-width: 900px\)/);
  assert.match(css, /margin-left: 284px/);
  assert.match(
    css,
    /padding-bottom: calc\(108px \+ env\(safe-area-inset-bottom\)\)/,
  );
});
