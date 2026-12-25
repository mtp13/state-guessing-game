const test = require("node:test");
const assert = require("node:assert/strict");
const { STATES } = require("../states-data.js");
const {
  shuffleStates,
  createGameState,
  evaluateGuess,
  calculateAccuracy,
  parsePracticeBest,
  sortScores,
  qualifiesForTop10,
} = require("../app.js");

const TX = { id: "TX", name: "Texas" };
const CA = { id: "CA", name: "California" };

test("shuffleStates reorders a copy and keeps every state", () => {
  const original = [...STATES];
  const shuffled = shuffleStates(original, () => 0);
  assert.deepEqual(original, STATES);
  assert.notDeepEqual(shuffled, original);
  assert.deepEqual(new Set(shuffled), new Set(original));
});

test("a correct guess scores and advances, and the last one completes the map", () => {
  const game = createGameState("challenge", [TX, CA]);

  assert.equal(evaluateGuess(game, "TX"), true);
  assert.equal(game.score, 1);
  assert.equal(game.streak, 1);
  assert.equal(game.outcome, null);
  assert.deepEqual(game.history, { TX: "correct" });

  assert.equal(evaluateGuess(game, "CA"), true);
  assert.equal(game.score, 2);
  assert.equal(game.outcome, "completed");
});

test("a wrong guess resets the streak but keeps the best streak and the target", () => {
  const game = createGameState("challenge", [TX, CA]);
  evaluateGuess(game, "TX");

  assert.equal(evaluateGuess(game, "GA"), false);
  assert.equal(game.score, 1);
  assert.equal(game.attempts, 2);
  assert.equal(game.streak, 0);
  assert.equal(game.maxStreak, 1);
  assert.deepEqual(game.history, { TX: "correct" });
});

test("the third wrong guess ends a Challenge game and reveals the target", () => {
  const game = createGameState("challenge", [TX, CA]);
  evaluateGuess(game, "FL");
  evaluateGuess(game, "NY");
  assert.equal(game.strikes, 2);
  assert.equal(game.outcome, null);

  evaluateGuess(game, "WA");
  assert.equal(game.strikes, 3);
  assert.equal(game.outcome, "three_strikes");
  assert.deepEqual(game.history, { TX: "revealed" });
});

test("Practice mode allows any number of wrong guesses", () => {
  const game = createGameState("practice", [TX]);
  for (const id of ["GA", "AL", "NC", "SC"]) evaluateGuess(game, id);
  assert.equal(game.strikes, 0);
  assert.equal(game.outcome, null);

  evaluateGuess(game, "TX");
  assert.equal(game.attempts, 5);
  assert.equal(game.outcome, "completed");
});

test("calculateAccuracy rounds, and is 100% before the first guess", () => {
  assert.equal(calculateAccuracy(0, 0), "100%");
  assert.equal(calculateAccuracy(0, 5), "0%");
  assert.equal(calculateAccuracy(2, 3), "67%");
});

test("parsePracticeBest reads the stored value and rejects junk", () => {
  assert.equal(parsePracticeBest("60"), 60);
  for (const raw of [null, "", "junk", "0", "-5"]) {
    assert.equal(parsePracticeBest(raw), null, String(raw));
  }
});

test("sortScores ranks by score, then accuracy, then the earlier date", () => {
  const entry = (id, score, accuracy, day) => ({
    id,
    score,
    accuracy,
    date: `2026-01-0${day}T12:00:00Z`,
  });
  const sorted = sortScores([
    entry("late", 50, "96%", 3),
    entry("low", 20, "100%", 1),
    entry("early", 50, "96%", 2),
    entry("accurate", 50, "100%", 4),
  ]);
  assert.deepEqual(
    sorted.map((s) => s.id),
    ["accurate", "early", "late", "low"],
  );
});

test("qualifiesForTop10 needs a point, and must beat tenth place on a full board", () => {
  const full = Array.from({ length: 10 }, (_, i) => ({ score: 20 - i }));
  assert.equal(qualifiesForTop10([], 0), false);
  assert.equal(qualifiesForTop10([], 1), true);
  assert.equal(qualifiesForTop10(full, 11), false);
  assert.equal(qualifiesForTop10(full, 12), true);
});
