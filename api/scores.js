const crypto = require("node:crypto");

const MAX_SCORE = 50;

// In-memory fallback for local development or environments without blob storage credentials
let memoryStore = { topScores: [], names: [] };

function getDayKey(dateInput) {
  const date = new Date(dateInput ?? NaN);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function filterTodayScores(scores, now = new Date()) {
  const today = getDayKey(now);
  return scores.filter((s) => getDayKey(s.date) === today);
}

function _resetMemoryStore(initial = { topScores: [], names: [] }) {
  memoryStore = initial;
}

function sortTopScores(scores) {
  return [...scores]
    .sort((a, b) => b.score - a.score || new Date(a.date) - new Date(b.date))
    .slice(0, 10);
}

function mergeUniqueNames(names) {
  const seen = new Map();
  for (const name of names) {
    const trimmed = name.trim();
    const key = trimmed.toLowerCase();
    if (trimmed && !seen.has(key)) seen.set(key, trimmed);
  }
  return [...seen.values()].sort(
    (a, b) =>
      a.localeCompare(b, "en", { sensitivity: "base" }) || a.localeCompare(b),
  );
}

function validateScoreEntry(entry) {
  if (!entry || typeof entry.name !== "string") return null;
  const name = entry.name.replace(/<[^>]*>/g, "").trim();
  if (name.length < 1 || name.length > 25) return null;

  const { score, streak } = entry;
  if (!Number.isInteger(score) || score < 1 || score > MAX_SCORE) return null;
  if (!Number.isInteger(streak) || streak < 0 || streak > score) return null;

  const accuracy = parseFloat(entry.accuracy);
  if (!(accuracy >= 0 && accuracy <= 100)) return null;

  return { name, score, accuracy: `${accuracy}%`, streak };
}

const CLIENT_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

// Origins allowed to POST besides the host serving the request (the hub site
// proxies production from a different host). Extend via ALLOWED_ORIGINS
// (comma-separated origins).
const DEFAULT_ALLOWED_ORIGINS = ["https://mike.pullen.dev"];

const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_TRACKED = 1000;

// Best-effort per-instance limiter: serverless instances don't share memory,
// so this blunts bursts but is not a global guarantee.
const rateLimitHits = new Map();

function _resetRateLimits() {
  rateLimitHits.clear();
}

function headerValue(req, name) {
  return (req.headers[name] ?? "").split(",")[0].trim();
}

function isAllowedOrigin(req) {
  let originUrl;
  try {
    originUrl = new URL(headerValue(req, "origin"));
  } catch {
    return false;
  }
  if (originUrl.protocol !== "https:" && originUrl.protocol !== "http:") {
    return false;
  }

  const hosts = [
    headerValue(req, "host"),
    headerValue(req, "x-forwarded-host"),
  ];
  if (hosts.includes(originUrl.host)) return true;

  const extra = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  return [...DEFAULT_ALLOWED_ORIGINS, ...extra].includes(originUrl.origin);
}

function getClientKey(req) {
  return (
    headerValue(req, "x-forwarded-for") ||
    headerValue(req, "x-real-ip") ||
    req.socket?.remoteAddress ||
    "unknown"
  );
}

function checkRateLimit(req, now = Date.now()) {
  if (rateLimitHits.size >= RATE_LIMIT_MAX_TRACKED) {
    for (const [key, entry] of rateLimitHits) {
      if (now - entry.start >= RATE_LIMIT_WINDOW_MS) rateLimitHits.delete(key);
    }
    if (rateLimitHits.size >= RATE_LIMIT_MAX_TRACKED) rateLimitHits.clear();
  }

  const key = getClientKey(req);
  let entry = rateLimitHits.get(key);
  if (!entry || now - entry.start >= RATE_LIMIT_WINDOW_MS) {
    entry = { start: now, count: 0 };
    rateLimitHits.set(key, entry);
  }
  entry.count += 1;
  if (entry.count > RATE_LIMIT_MAX) {
    return {
      limited: true,
      retryAfter: Math.max(
        1,
        Math.ceil((entry.start + RATE_LIMIT_WINDOW_MS - now) / 1000),
      ),
    };
  }
  return { limited: false, retryAfter: 0 };
}

function sendJson(res, statusCode, data) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(data));
}

async function parseBody(req) {
  if (req.body && typeof req.body === "object") {
    return req.body;
  }
  if (typeof req.body === "string" && req.body.length > 0) {
    if (req.body.length > 16384) return null;
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  if (typeof req.on !== "function") {
    return null;
  }
  return new Promise((resolve) => {
    let raw = "";
    let tooLarge = false;
    req.on("data", (chunk) => {
      if (tooLarge) return;
      raw += chunk;
      if (raw.length > 16384) {
        tooLarge = true;
        raw = "";
      }
    });
    req.on("end", () => {
      if (tooLarge) {
        return resolve(null);
      }
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve(null);
      }
    });
    req.on("error", () => resolve(null));
  });
}

const SNAPSHOT_RE = /^scores-(\d+)(?:-[A-Za-z0-9_-]+)?\.json$/;
const SNAPSHOTS_KEPT = 2;

function snapshotTime(blob) {
  return Number(blob.pathname.match(SNAPSHOT_RE)[1]);
}

function sortSnapshots(blobs) {
  return blobs
    .filter((b) => SNAPSHOT_RE.test(b.pathname))
    .sort((a, b) => snapshotTime(b) - snapshotTime(a));
}

function selectPrunableSnapshots(blobs, now) {
  return sortSnapshots(blobs)
    .slice(SNAPSHOTS_KEPT)
    .filter((b) => snapshotTime(b) < now)
    .map((b) => b.url);
}

async function blobRequest(token, path, { headers, ...options } = {}) {
  const res = await fetch(new URL(path, "https://blob.vercel-storage.com/"), {
    ...options,
    headers: {
      authorization: `Bearer ${token}`,
      "x-api-version": "7",
      ...headers,
    },
  });
  if (!res.ok) throw new Error(`Blob request failed: status ${res.status}`);
  return res;
}

async function listSnapshots(token) {
  const res = await blobRequest(token, "?limit=50&prefix=scores");
  return res.json();
}

async function fetchBlobScores(token) {
  const { blobs, hasMore } = await listSnapshots(token);
  if (hasMore) {
    throw new Error("Blob list has more than one page of snapshots");
  }
  const [latest] = sortSnapshots(blobs);
  if (!latest) return { topScores: [], names: [] };

  const res = await fetch(latest.url, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Blob fetch failed: status ${res.status}`);
  return res.json();
}

async function uploadBlobScores(token, store) {
  const now = Date.now();
  await blobRequest(token, `scores-${now}.json`, {
    method: "PUT",
    headers: {
      "x-add-random-suffix": "0",
      "x-content-type": "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify(store),
  });

  try {
    const { blobs } = await listSnapshots(token);
    const urls = selectPrunableSnapshots(blobs, now);
    if (urls.length > 0) {
      await blobRequest(token, "delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ urls }),
      });
    }
  } catch (err) {
    console.warn("scores: cleanup error", err);
  }
}

async function readStore(token) {
  const { topScores, names } = token
    ? await fetchBlobScores(token)
    : memoryStore;
  return {
    topScores: sortTopScores(filterTodayScores(topScores)),
    names: mergeUniqueNames([...names, ...topScores.map((s) => s.name)]),
  };
}

async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Allow", "GET, POST, OPTIONS");
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, OPTIONS");
    return sendJson(res, 405, { error: "Method not allowed" });
  }

  let validated;
  let id;
  if (req.method === "POST") {
    if (!isAllowedOrigin(req)) {
      return sendJson(res, 403, { error: "Forbidden origin" });
    }
    const limit = checkRateLimit(req);
    if (limit.limited) {
      res.setHeader("Retry-After", String(limit.retryAfter));
      return sendJson(res, 429, { error: "Too many requests" });
    }
    const body = await parseBody(req);
    validated = validateScoreEntry(body);
    if (!validated) {
      return sendJson(res, 400, { error: "Invalid score entry" });
    }
    // A client-supplied id makes a Retry after a lost response idempotent.
    id =
      typeof body.id === "string" && CLIENT_ID_RE.test(body.id)
        ? body.id
        : crypto.randomUUID();
  }

  const token =
    process.env.SCORES_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
  let store;
  try {
    store = await readStore(token);
  } catch (err) {
    console.error(`scores: read failed on ${req.method}`, err);
    return sendJson(res, 502, { error: "Could not read leaderboard" });
  }
  if (req.method === "GET") return sendJson(res, 200, store);

  if (!store.topScores.some((s) => s.id === id)) {
    const entry = { ...validated, id, date: new Date().toISOString() };
    store = {
      topScores: sortTopScores([...store.topScores, entry]),
      names: mergeUniqueNames([...store.names, entry.name]),
    };
    if (token) {
      try {
        await uploadBlobScores(token, store);
      } catch (err) {
        console.error("scores: blob write failed", err);
        return sendJson(res, 502, { error: "Could not save score" });
      }
    } else {
      memoryStore = store;
    }
  }
  return sendJson(res, 200, { success: true, ...store, savedId: id });
}

module.exports = handler;
Object.assign(module.exports, {
  getDayKey,
  filterTodayScores,
  mergeUniqueNames,
  validateScoreEntry,
  isAllowedOrigin,
  checkRateLimit,
  _resetRateLimits,
  selectPrunableSnapshots,
  _resetMemoryStore,
});
