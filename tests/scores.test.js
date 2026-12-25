const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const app = require("../app.js");
const handler = require("../api/scores.js");
const {
  getDayKey,
  filterTodayScores,
  mergeUniqueNames,
  validateScoreEntry,
  selectPrunableSnapshots,
  isAllowedOrigin,
  checkRateLimit,
  _resetMemoryStore,
  _resetRateLimits,
} = handler;

const ENTRY = { name: "Alice", score: 45, accuracy: "90%", streak: 8 };

beforeEach(() => {
  delete process.env.SCORES_READ_WRITE_TOKEN;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  _resetMemoryStore();
  _resetRateLimits();
});

async function request(method, { body, streamBody, headers } = {}) {
  const req = Object.assign(new EventEmitter(), {
    method,
    body,
    headers: {
      host: "game.example.com",
      origin: "https://game.example.com",
      "x-forwarded-for": "203.0.113.7",
      ...headers,
    },
  });
  if (streamBody) {
    process.nextTick(() => {
      req.emit("data", Buffer.from(streamBody));
      req.emit("end");
    });
  }
  const res = {
    headers: {},
    setHeader(key, value) {
      this.headers[key.toLowerCase()] = value;
    },
    end(data) {
      this.body = data && JSON.parse(data);
    },
  };
  await handler(req, res);
  return res;
}

function mockBlobStore(t, { files = {}, hasMore = false, failOn } = {}) {
  process.env.SCORES_READ_WRITE_TOKEN = "mock-token";
  const reply = (data) => ({ ok: true, status: 200, json: async () => data });
  t.mock.method(console, "error", () => {});
  t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async (input, options = {}) => {
    const url = new URL(input);
    const path = url.pathname.slice(1);
    let action = options.method ?? (path ? "DOWNLOAD" : "LIST");
    if (path === "delete") action = "DELETE";
    if (action === failOn) return { ok: false, status: 503 };
    if (action === "PUT") {
      files[path] = JSON.parse(options.body);
      return reply({});
    }
    if (action === "DELETE") {
      for (const target of JSON.parse(options.body).urls) {
        delete files[new URL(target).pathname.slice(1)];
      }
      return reply(null);
    }
    if (path) return reply(files[path]);
    const blobs = Object.keys(files).map((pathname) => ({
      pathname,
      url: `https://store.example/${pathname}`,
    }));
    return reply({ blobs, hasMore });
  });
  return files;
}

test("mergeUniqueNames trims, dedupes case-insensitively and sorts", () => {
  const names = ["Zara", "  Alice ", "bob", "ALICE", "Bob", "  "];
  assert.deepEqual(mergeUniqueNames(names), ["Alice", "bob", "Zara"]);
  assert.deepEqual(app.mergeUniqueNames(names), mergeUniqueNames(names));
});

test("validateScoreEntry strips tags and normalises a valid entry", () => {
  assert.deepEqual(
    validateScoreEntry({
      name: "  <script>alert(1)</script>Sam ",
      score: 48,
      accuracy: 96,
      streak: 15,
      extra: true,
    }),
    { name: "alert(1)Sam", score: 48, accuracy: "96%", streak: 15 },
  );
  assert.ok(validateScoreEntry({ ...ENTRY, name: "A".repeat(25) }));
});

test("validateScoreEntry rejects invalid entries", () => {
  for (const change of [
    { name: undefined },
    { name: "   " },
    { name: "<div></div>" },
    { name: "A".repeat(26) },
    { score: 0 },
    { score: 9.5 },
    { score: 51 },
    { score: "45" },
    { streak: -1 },
    { streak: 46 },
    { accuracy: undefined },
    { accuracy: "" },
    { accuracy: -1 },
    { accuracy: "105%" },
  ]) {
    assert.equal(
      validateScoreEntry({ ...ENTRY, ...change }),
      null,
      JSON.stringify(change),
    );
  }
  assert.equal(validateScoreEntry(null), null);
  assert.equal(validateScoreEntry("text"), null);
});

test("OPTIONS lists the allowed methods and other methods get a 405", async () => {
  const options = await request("OPTIONS");
  assert.equal(options.statusCode, 204);
  assert.equal(options.headers.allow, "GET, POST, OPTIONS");
  assert.equal((await request("DELETE")).statusCode, 405);
});

test("without a token, POST records a score that GET returns", async () => {
  assert.deepEqual((await request("GET")).body, { topScores: [], names: [] });
  assert.equal(
    (await request("POST", { body: { ...ENTRY, name: "" } })).statusCode,
    400,
  );

  const saved = await request("POST", { streamBody: JSON.stringify(ENTRY) });
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.body.success, true);
  const [score] = saved.body.topScores;
  assert.equal(score.name, "Alice");
  assert.equal(score.id, saved.body.savedId);

  const { body } = await request("GET");
  assert.deepEqual(body, { topScores: [score], names: ["Alice"] });
});

test("the board holds ten scores, and ties go to the earlier one", async () => {
  const date = new Date().toISOString();
  const topScores = Array.from({ length: 10 }, (_, i) => ({
    ...ENTRY,
    id: `score-${i}`,
    score: 50 - i,
    date,
  }));
  _resetMemoryStore({ topScores, names: [] });

  const tied = await request("POST", { body: { ...ENTRY, score: 41 } });
  assert.deepEqual(tied.body.topScores, topScores);

  const better = await request("POST", { body: { ...ENTRY, score: 42 } });
  assert.equal(better.body.topScores.length, 10);
  assert.equal(better.body.topScores[9].id, better.body.savedId);
});

test("a repeated client id does not record the score twice", async () => {
  const body = { ...ENTRY, id: "local_1700000000000_abc123" };
  await request("POST", { body });
  const retry = await request("POST", { body });
  assert.equal(retry.body.success, true);
  assert.equal(retry.body.savedId, body.id);
  assert.equal(retry.body.topScores.length, 1);
});

test("with a token, scores are stored as snapshots and old ones are pruned", async (t) => {
  const old = { ...ENTRY, id: "old", name: "Veteran", date: "2020-01-01" };
  const files = mockBlobStore(t, {
    files: {
      "scores-1000.json": { topScores: [], names: ["Stale"] },
      "scores-2000.json": { topScores: [], names: ["Stale"] },
      "scores-3000.json": { topScores: [old], names: ["Earlier"] },
      "other.json": {},
    },
  });

  const { body } = await request("POST", { body: ENTRY });
  assert.deepEqual(
    body.topScores.map((s) => s.name),
    ["Alice"],
  );
  assert.deepEqual(body.names, ["Alice", "Earlier", "Veteran"]);

  const kept = Object.keys(files).filter((name) => name !== "other.json");
  assert.equal(kept.length, 2);
  assert.ok(kept.includes("scores-3000.json"));
  assert.ok("other.json" in files);
  const { topScores, names } = body;
  assert.deepEqual((await request("GET")).body, { topScores, names });
});

test("an unreadable store gives a 502 and is never overwritten", async (t) => {
  for (const problem of [
    { failOn: "LIST" },
    { failOn: "DOWNLOAD" },
    { hasMore: true },
  ]) {
    const stored = { "scores-1.json": { topScores: [], names: ["Sam"] } };
    const files = mockBlobStore(t, { files: { ...stored }, ...problem });
    assert.equal((await request("GET")).statusCode, 502);
    assert.equal((await request("POST", { body: ENTRY })).statusCode, 502);
    assert.deepEqual(files, stored);
    t.mock.restoreAll();
  }
});

test("a failed write gives a 502, but a failed prune does not", async (t) => {
  mockBlobStore(t, { failOn: "PUT" });
  assert.equal((await request("POST", { body: ENTRY })).statusCode, 502);
  t.mock.restoreAll();

  const files = Object.fromEntries(
    [1, 2, 3].map((n) => [`scores-${n}.json`, { topScores: [], names: [] }]),
  );
  mockBlobStore(t, { files, failOn: "DELETE" });
  assert.equal((await request("POST", { body: ENTRY })).statusCode, 200);
});

test("selectPrunableSnapshots spares a concurrent newer write", () => {
  const blobs = [
    "scores.json",
    "scores-2500.json",
    "scores-2400.json",
    "scores-2300-abc_1.json",
    "scores-1900.json",
    "scores-1000-xyz.json",
  ].map((pathname) => ({ pathname, url: pathname }));
  assert.deepEqual(selectPrunableSnapshots(blobs, 2000), [
    "scores-1900.json",
    "scores-1000-xyz.json",
  ]);
});

test("the board resets at midnight in Chicago, on the server and in the browser", () => {
  const days = {
    "2026-01-01T05:59:59Z": "2025-12-31",
    "2026-01-01T06:00:00Z": "2026-01-01",
    "2026-07-04T04:59:59Z": "2026-07-03",
    "2026-07-04T05:00:00Z": "2026-07-04",
    "not-a-date": "",
  };
  for (const [date, key] of Object.entries(days)) {
    assert.equal(getDayKey(date), key, date);
    assert.equal(app.getDayKey(date), key, date);
  }
  const scores = Object.keys(days).map((date) => ({ date }));
  const now = new Date("2026-07-04T12:00:00Z");
  const today = [{ date: "2026-07-04T05:00:00Z" }];
  assert.deepEqual(filterTodayScores(scores, now), today);
  assert.deepEqual(app.filterTodayScores(scores, now), today);
});

test("isAllowedOrigin accepts same-host and configured origins only", (t) => {
  process.env.ALLOWED_ORIGINS = "https://extra.example, https://other.example";
  t.after(() => delete process.env.ALLOWED_ORIGINS);
  const host = "game.example.com";
  for (const [expected, headers] of [
    [true, { host, origin: "https://game.example.com" }],
    [true, { host, origin: "https://mike.pullen.dev" }],
    [true, { host, origin: "https://other.example" }],
    [
      true,
      {
        host,
        origin: "https://proxy.example.org",
        "x-forwarded-host": "proxy.example.org",
      },
    ],
    [false, { host, origin: "https://evil.example" }],
    [false, { host, origin: "ftp://game.example.com" }],
    [false, { host, origin: "null" }],
    [false, { host }],
  ]) {
    assert.equal(
      isAllowedOrigin({ headers }),
      expected,
      JSON.stringify(headers),
    );
  }
});

test("a POST from another origin is refused and not recorded", async () => {
  const headers = { origin: "https://evil.example" };
  const refused = await request("POST", { body: ENTRY, headers });
  assert.equal(refused.statusCode, 403);
  assert.deepEqual((await request("GET")).body.topScores, []);
});

test("checkRateLimit allows 5 per window per client, then resets", () => {
  const reqA = { headers: { "x-forwarded-for": "198.51.100.1" } };
  const reqB = { headers: { "x-forwarded-for": "198.51.100.2" } };
  const start = 1_000_000;
  for (let i = 0; i < 5; i++) {
    assert.equal(checkRateLimit(reqA, start).limited, false);
  }
  assert.deepEqual(checkRateLimit(reqA, start + 10_000), {
    limited: true,
    retryAfter: 50,
  });
  assert.equal(checkRateLimit(reqB, start + 10_000).limited, false);
  assert.equal(checkRateLimit(reqA, start + 60_000).limited, false);
});

test("the sixth POST in a minute gets a 429 with Retry-After", async () => {
  for (let i = 0; i < 5; i++) await request("POST", { body: ENTRY });
  const limited = await request("POST", { body: ENTRY });
  assert.equal(limited.statusCode, 429);
  assert.ok(Number(limited.headers["retry-after"]) >= 1);
  assert.equal((await request("GET")).statusCode, 200);
});
