const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");

const html = readFileSync(
  require("node:path").join(__dirname, "..", "index.html"),
  "utf8",
);
const nav = html.match(/<nav id="tabNav"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";

test("dashboard navigation keeps all 12 views in a compact grouped bar", () => {
  assert.ok(nav, "main dashboard navigation exists");
  assert.match(
    html,
    /<nav id="tabNav"[^>]*aria-label="Navigasi utama dashboard"/,
  );
  assert.doesNotMatch(html, /class="[^"]*tab-btn/);
  assert.doesNotMatch(html, /id="mobileTabs"/);

  const views = [...nav.matchAll(/data-tab="([^"]+)"/g)].map(
    (match) => match[1],
  );
  assert.deepEqual([...views].sort(), [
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
  ]);
  assert.equal(
    new Set(views).size,
    views.length,
    "each dashboard view has one navigation link",
  );
});

test("navigation disclosures have controls and the mobile menu reports its state", () => {
  const controls = [...nav.matchAll(/aria-controls="([^"]+)"/g)].map(
    (match) => match[1],
  );
  assert.equal(controls.length, 4, "four grouped dropdowns are available");
  for (const id of controls)
    assert.match(nav, new RegExp(`id="${id}"[^>]*hidden`));

  assert.match(
    html,
    /id="navMenuToggle"[^>]*aria-expanded="false"[^>]*aria-controls="tabNav"/,
  );
  assert.match(html, /id="currentNavLabel"/);
  assert.match(html, /id="mobileOpenBadge"/);
});
