const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { STATES } = require("../states-data.js");

const rootDir = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");

function readPngHeader(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.toString("ascii", 12, 16), "IHDR");
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    colorType: buf.readUInt8(25),
  };
}

test("the map has one labelled path for each state and no hover titles", () => {
  const map = html.slice(html.indexOf('class="states"'));
  const paths = [
    ...map.matchAll(
      /<path\s+id="([A-Z]{2})"\s+data-name="([^"]+)"\s+class="state"\s+role="button"\s+tabindex="0"\s+aria-label="([^"]+)"/g,
    ),
  ].map(([, id, name, label]) => [id, name, label]);
  assert.equal(STATES.length, 50);
  assert.deepEqual(
    paths.sort(),
    STATES.map(({ id, name }) => [id, name, name]).sort(),
  );
  assert.doesNotMatch(map, /<title>/);
});

test("every small-state tap pad points at a real state", () => {
  const pads = [...html.matchAll(/class="pad" data-for="([^"]*)"/g)];
  assert.ok(pads.length > 0);
  for (const [, id] of pads) {
    assert.ok(
      STATES.some((state) => state.id === id),
      `Unknown state: ${id}`,
    );
  }
});

test("parsePath reads packed numbers, implicit repeats and islands", async () => {
  const { parsePath } = await import("../scene/shapes.js");
  assert.deepEqual(parsePath("m 10,10 5,0 v 5 h -5 z m 20,.5-4,0 0,4 z"), [
    [
      [10, 10],
      [15, 10],
      [15, 15],
      [10, 15],
    ],
    [
      [30, 10.5],
      [26, 10.5],
      [26, 14.5],
    ],
  ]);
  assert.throws(() => parsePath("m 0,0 c 1,1 2,2 3,3 z"), /Unsupported/);
});

test("keeps every in-page href and src relative (no root-anchored paths)", () => {
  const refs = [...html.matchAll(/\b(?:href|src)="([^"]*)"/g)].map((m) => m[1]);

  assert.ok(refs.length > 0, "Must have href/src references");
  for (const ref of refs) {
    assert.ok(!ref.startsWith("/"), `Root-anchored path found: ${ref}`);
  }
});

test("referenced static assets exist on disk", () => {
  const refs = [...html.matchAll(/\b(?:href|src)="([^"]*)"/g)].map((m) => m[1]);

  for (const ref of refs) {
    if (ref.startsWith("http://") || ref.startsWith("https://")) continue;
    const cleanPath = ref.split("?")[0].split("#")[0];
    const assetPath = path.join(rootDir, cleanPath);
    assert.ok(
      fs.existsSync(assetPath),
      `Referenced file missing: ${cleanPath}`,
    );
  }
});

test("no inline scripts, styles, or on* handlers in HTML", () => {
  assert.doesNotMatch(html, /\sstyle="/i, "No inline style attributes allowed");

  assert.doesNotMatch(
    html,
    /<style\b[^>]*>/i,
    "No inline <style> tags allowed",
  );

  // No inline event handlers like onclick=, onkeydown=
  assert.doesNotMatch(
    html,
    /\son[a-z]+="/i,
    "No inline on* event handlers allowed",
  );

  // No inline scripts: every <script> must have src="..."
  const scriptTags = [
    ...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi),
  ];
  for (const [, attrs, content] of scriptTags) {
    assert.match(attrs, /\bsrc="/, "Every <script> must have a src attribute");
    assert.equal(content.trim(), "", "No inline script content allowed");
  }
});

test("manifest.webmanifest is valid and icons exist with correct dimensions", () => {
  const raw = fs.readFileSync(
    path.join(rootDir, "manifest.webmanifest"),
    "utf8",
  );
  const manifest = JSON.parse(raw);

  assert.equal(manifest.name, "US State Guessing Game");
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.display, "standalone");
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);
  assert.ok(
    manifest.icons.some((icon) => icon.purpose === "maskable"),
    "Expected at least one maskable icon entry",
  );

  for (const icon of manifest.icons) {
    const iconPath = path.join(rootDir, icon.src);
    assert.ok(fs.existsSync(iconPath), `Missing icon file: ${icon.src}`);
    const { width, height } = readPngHeader(iconPath);
    assert.equal(
      `${width}x${height}`,
      icon.sizes,
      `Size mismatch for ${icon.src}`,
    );
  }

  // iOS apple-touch-icon must be 180x180
  const touchIcon = readPngHeader(path.join(rootDir, "icon-180.png"));
  assert.equal(touchIcon.width, 180);
  assert.equal(touchIcon.height, 180);
});

test("vercel.json deploys only master (branch names with / need **, not *)", () => {
  const config = JSON.parse(
    fs.readFileSync(path.join(rootDir, "vercel.json"), "utf8"),
  );
  assert.deepEqual(config.git?.deploymentEnabled, {
    master: true,
    "**": false,
  });
});
