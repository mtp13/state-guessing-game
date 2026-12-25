const MAX_STRIKES = 3;

function shuffleStates(states, rng = Math.random) {
  const shuffled = [...states];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

function createGameState(mode, queue) {
  return {
    mode,
    queue,
    score: 0,
    attempts: 0,
    streak: 0,
    maxStreak: 0,
    strikes: 0,
    outcome: null,
    history: {},
  };
}

function getTarget(gameState) {
  return gameState.queue[gameState.score];
}

function evaluateGuess(gameState, stateId) {
  const target = getTarget(gameState);
  gameState.attempts += 1;

  if (stateId === target.id) {
    gameState.score += 1;
    gameState.streak += 1;
    gameState.maxStreak = Math.max(gameState.maxStreak, gameState.streak);
    gameState.history[target.id] = "correct";
    if (gameState.score === gameState.queue.length) {
      gameState.outcome = "completed";
    }
    return true;
  }

  gameState.streak = 0;
  if (gameState.mode === "challenge") {
    gameState.strikes += 1;
    if (gameState.strikes === MAX_STRIKES) {
      gameState.outcome = "three_strikes";
      gameState.history[target.id] = "revealed";
    }
  }
  return false;
}

function calculateAccuracy(correctCount, attempts) {
  if (attempts === 0) return "100%";
  return `${Math.round((correctCount / attempts) * 100)}%`;
}

function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (err) {
    console.warn(`Could not save ${key}:`, err);
  }
}

function parsePracticeBest(raw) {
  const best = parseInt(raw, 10);
  return best > 0 ? best : null;
}

const SOUNDS = {
  click: {
    wave: "sine",
    volume: 0.08,
    notes: [{ from: 400, to: 80, start: 0, duration: 0.04 }],
  },
  correct: {
    wave: "triangle",
    volume: 0.12,
    notes: [
      { from: 587.33, start: 0, duration: 0.12 },
      { from: 880, start: 0.08, duration: 0.25 },
    ],
  },
  incorrect: {
    wave: "sawtooth",
    volume: 0.08,
    notes: [{ from: 140, to: 90, start: 0, duration: 0.16 }],
  },
  victory: {
    wave: "triangle",
    volume: 0.12,
    notes: [523.25, 659.25, 783.99, 1046.5].map((from, i) => ({
      from,
      start: i * 0.1,
      duration: 0.35,
    })),
  },
  "game-over": {
    wave: "sawtooth",
    volume: 0.12,
    notes: [160, 130, 95].map((from, i) => ({
      from,
      start: i * 0.12,
      duration: 0.35,
    })),
  },
};

let audioCtx = null;
let isMuted = false;

function playSound(name) {
  if (isMuted || !window.AudioContext) return;
  audioCtx ??= new AudioContext();
  if (audioCtx.state === "suspended") audioCtx.resume();

  const { wave, volume, notes } = SOUNDS[name];
  for (const { from, to, start, duration } of notes) {
    const begin = audioCtx.currentTime + start;
    const end = begin + duration;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(from, begin);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, end);
    gain.gain.setValueAtTime(volume, begin);
    gain.gain.exponentialRampToValueAtTime(0.001, end);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(begin);
    osc.stop(end);
  }
}

let confettiAnimationId = null;

function stopConfetti(canvas) {
  if (confettiAnimationId) {
    cancelAnimationFrame(confettiAnimationId);
    confettiAnimationId = null;
  }
  canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
}

function startConfetti(canvas) {
  stopConfetti(canvas);

  const ctx = canvas.getContext("2d");
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const count = 90;
  const colors = [
    "#10b981",
    "#3b82f6",
    "#f59e0b",
    "#ec4899",
    "#8b5cf6",
    "#06b6d4",
  ];
  const particles = [];

  for (let i = 0; i < count; i++) {
    particles.push({
      x: canvas.width * 0.5 + (Math.random() - 0.5) * 300,
      y: canvas.height * 0.4 + (Math.random() - 0.5) * 150,
      vx: (Math.random() - 0.5) * 12,
      vy: Math.random() * -12 - 3,
      size: Math.random() * 7 + 4,
      color: colors[Math.floor(Math.random() * colors.length)],
      rotation: Math.random() * 360,
      rotSpeed: (Math.random() - 0.5) * 6,
      gravity: 0.3,
      opacity: 1,
    });
  }

  const startTime = Date.now();

  function tick() {
    const elapsed = Date.now() - startTime;
    if (elapsed > 4500) {
      stopConfetti(canvas);
      return;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let active = false;

    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.gravity;
      p.rotation += p.rotSpeed;
      if (elapsed > 2500) {
        p.opacity = Math.max(0, p.opacity - 0.015);
      }

      if (p.opacity > 0 && p.y < canvas.height + 40) {
        active = true;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate((p.rotation * Math.PI) / 180);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = p.opacity;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 1.4);
        ctx.restore();
      }
    }

    if (active) {
      confettiAnimationId = requestAnimationFrame(tick);
    } else {
      stopConfetti(canvas);
    }
  }

  confettiAnimationId = requestAnimationFrame(tick);
}

const STORAGE_KEY = "state_game_high_scores";
const NAMES_STORAGE_KEY = "state_game_player_names";
const MODE_STORAGE_KEY = "state_game_mode";
const MUTED_STORAGE_KEY = "state_game_muted";
const PLAYER_NAME_STORAGE_KEY = "state_game_player_name";
const PRACTICE_BEST_STORAGE_KEY = "state_game_practice_best_guesses";
const LEADERBOARD_SIZE = 10;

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

function readStoredList(key, isValid) {
  try {
    const list = JSON.parse(readStorage(key));
    return Array.isArray(list) ? list.filter(isValid) : [];
  } catch {
    return [];
  }
}

function getStoredNames() {
  return readStoredList(NAMES_STORAGE_KEY, (name) => typeof name === "string");
}

function rememberNames(names) {
  writeStorage(
    NAMES_STORAGE_KEY,
    JSON.stringify(mergeUniqueNames([...getStoredNames(), ...names])),
  );
}

function sortScores(scores) {
  return [...scores].sort(
    (a, b) =>
      b.score - a.score ||
      parseFloat(b.accuracy) - parseFloat(a.accuracy) ||
      new Date(a.date) - new Date(b.date),
  );
}

function getStoredScores() {
  const scores = readStoredList(
    STORAGE_KEY,
    (s) => typeof s?.name === "string" && typeof s.score === "number",
  );
  return sortScores(filterTodayScores(scores));
}

// Today's stored scores that are missing from `scores` failed to upload, so
// they are kept.
function storeScores(scores) {
  const unsynced = getStoredScores().filter(
    (stored) => !scores.some((s) => s.id === stored.id),
  );
  const merged = sortScores([...scores, ...unsynced]).slice(
    0,
    LEADERBOARD_SIZE,
  );
  writeStorage(STORAGE_KEY, JSON.stringify(merged));
  return merged;
}

async function requestScores(options) {
  const res = await fetch("./api/scores", options);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { topScores, names } = await res.json();
  rememberNames(names);
  return storeScores(topScores);
}

async function fetchScores() {
  try {
    return await requestScores();
  } catch (err) {
    console.warn("Leaderboard unavailable, using local scores:", err);
    return getStoredScores();
  }
}

async function submitScore(entry) {
  rememberNames([entry.name]);
  try {
    const scores = await requestScores({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(entry),
    });
    return { scores, success: true };
  } catch (err) {
    console.warn("Could not upload the score, keeping it locally:", err);
    return { scores: storeScores([entry]), success: false };
  }
}

function qualifiesForTop10(scores, score) {
  if (score === 0) return false;
  return (
    scores.length < LEADERBOARD_SIZE ||
    score > scores[LEADERBOARD_SIZE - 1].score
  );
}

function updatePlayerNamesDatalist(datalist, scores) {
  const names = mergeUniqueNames([
    ...getStoredNames(),
    ...scores.map((s) => s.name),
  ]);
  datalist.replaceChildren(...names.map((name) => new Option("", name)));
}

function renderLeaderboardTable(tableBody, scores, highlightId) {
  tableBody.replaceChildren();
  if (scores.length === 0) {
    const cell = tableBody.insertRow().insertCell();
    cell.colSpan = 5;
    cell.className = "leaderboard-empty";
    cell.textContent = "No scores yet. Be the first!";
    return;
  }

  scores.forEach(({ id, name, score, accuracy, date }, i) => {
    const row = tableBody.insertRow();
    if (id === highlightId) row.className = "highlight-row";
    const values = [
      i + 1,
      name,
      score,
      accuracy,
      new Date(date).toLocaleDateString(),
    ];
    for (const value of values) row.insertCell().textContent = value;
    row.cells[0].className = "rank-cell";
  });
}

// Close a dialog on a backdrop click, but only if the press also started there.
function bindDismiss(dialog, close) {
  let pressedOnBackdrop = false;
  dialog.addEventListener("pointerdown", (e) => {
    pressedOnBackdrop = e.target === dialog;
  });
  dialog.addEventListener("click", (e) => {
    const dismiss = pressedOnBackdrop && e.target === dialog;
    pressedOnBackdrop = false;
    if (dismiss) close();
  });
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });
}

function bindDomElements() {
  const byId = (id) => document.getElementById(id);
  return {
    modeToggle: document.querySelector(".mode-toggle"),
    modeButtons: [...document.querySelectorAll(".mode-btn")],
    soundToggleBtn: byId("sound-toggle"),
    leaderboardBtn: byId("leaderboard-btn"),
    restartBtn: byId("restart-btn"),
    promptCard: byId("prompt-card"),
    promptCompletedActions: byId("prompt-completed-actions"),
    viewResultsBtn: byId("view-results-btn"),
    newGameBtn: byId("new-game-btn"),
    targetStateName: byId("target-state-name"),
    currentRound: byId("current-round"),
    totalRounds: byId("total-rounds"),
    strikesCard: byId("strikes-card"),
    strikesCount: byId("strikes-count"),
    strikePips: [...document.querySelectorAll(".strike-pips .pip")],
    guessesCard: byId("guesses-card"),
    guessesCount: byId("guesses-count"),
    bestScore: byId("best-score"),
    scoreCount: byId("score-count"),
    streakCount: byId("streak-count"),
    accuracyRate: byId("accuracy-rate"),
    progressBar: byId("progress-bar"),
    statusLive: byId("status-live"),
    gameOverModal: byId("game-over-modal"),
    gameOverCard: document.querySelector("#game-over-modal .modal-card"),
    closeGameOverBtn: byId("close-game-over-btn"),
    reviewMapBtn: byId("review-map-btn"),
    gameOverTitle: byId("game-over-title"),
    gameOverSummary: byId("game-over-summary"),
    practiceBestBanner: byId("practice-best-banner"),
    saveScoreForm: byId("save-score-form"),
    playerNameInput: byId("player-name"),
    playerNamesList: byId("player-names-list"),
    submitScoreBtn: byId("submit-score-btn"),
    gameOverLeaderboardSection: byId("game-over-leaderboard-section"),
    gameOverLeaderboardBody: byId("game-over-leaderboard-body"),
    leaderboardModal: byId("leaderboard-modal"),
    leaderboardCard: document.querySelector("#leaderboard-modal .modal-card"),
    closeLeaderboardTopBtn: byId("close-leaderboard-top-btn"),
    leaderboardTableBody: byId("leaderboard-table-body"),
    closeLeaderboardBtn: byId("close-leaderboard-btn"),
    playAgainBtn: byId("play-again-btn"),
    finalStatLabels: [...document.querySelectorAll(".final-stat-label")],
    finalScore: byId("final-score"),
    finalAccuracy: byId("final-accuracy"),
    finalStreak: byId("final-streak"),
    confettiCanvas: byId("confetti-canvas"),
    sceneCanvas: byId("scene"),
    mapSvg: document.querySelector(".map-container svg"),
    pads: [...document.querySelectorAll(".pad")],
    statePaths: [...document.querySelectorAll(".state")],
  };
}

function setStatus(element, status) {
  if (status) element.dataset.status = status;
  else delete element.dataset.status;
}

function render(dom, gameState, best) {
  const { score, attempts, strikes, outcome, history } = gameState;
  const total = gameState.queue.length;
  const isPractice = gameState.mode === "practice";
  const isStruckOut = outcome === "three_strikes";

  dom.strikesCard.hidden = isPractice;
  dom.guessesCard.hidden = !isPractice;
  dom.guessesCount.textContent = attempts;
  dom.strikesCount.textContent = `${strikes} / ${MAX_STRIKES}`;
  dom.strikePips.forEach((pip, i) => {
    pip.toggleAttribute("data-active", i < strikes);
  });
  dom.bestScore.textContent = best;
  dom.scoreCount.textContent = score;
  dom.streakCount.textContent = gameState.streak;
  dom.accuracyRate.textContent = calculateAccuracy(score, attempts);
  dom.currentRound.textContent = Math.min(score + 1, total);
  dom.totalRounds.textContent = total;
  dom.progressBar.max = total;
  dom.progressBar.value = score;

  if (outcome) {
    dom.targetStateName.textContent = isStruckOut ? "Game Over" : "All Done!";
  } else {
    dom.targetStateName.textContent = getTarget(gameState).name;
  }
  dom.promptCard.toggleAttribute("data-completed", outcome !== null);
  dom.promptCompletedActions.hidden = outcome === null;

  for (const path of dom.statePaths) {
    const status = history[path.id];
    setStatus(path, status);
    path.removeAttribute("aria-disabled");
    path.setAttribute("aria-label", path.dataset.name);
    if (status) {
      const note = status === "correct" ? "already found" : status;
      path.setAttribute("aria-disabled", "true");
      path.setAttribute("aria-label", `${path.dataset.name}, ${note}`);
    }
  }
  for (const pad of dom.pads) setStatus(pad, history[pad.dataset.for]);
}

function renderResults(dom, gameState) {
  const { score, attempts } = gameState;
  const total = gameState.queue.length;
  const isPractice = gameState.mode === "practice";
  const isStruckOut = gameState.outcome === "three_strikes";

  const labels = isPractice
    ? ["Total Guesses", "Accuracy", "States Found"]
    : ["Final Score", "Accuracy", "Best Streak"];
  dom.finalStatLabels.forEach((label, i) => {
    label.textContent = labels[i];
  });
  const found = `${score} / ${total}`;
  dom.finalScore.textContent = isPractice ? attempts : found;
  dom.finalAccuracy.textContent = calculateAccuracy(score, attempts);
  dom.finalStreak.textContent = isPractice ? found : gameState.maxStreak;

  dom.gameOverTitle.textContent = isStruckOut
    ? "Game Over (3 Strikes)"
    : "Map Completed!";
  if (isPractice) {
    dom.gameOverSummary.textContent = `Great job! You found all ${total} states at your own pace.`;
  } else if (isStruckOut) {
    dom.gameOverSummary.textContent = `You found ${score} of ${total} states before getting 3 strikes.`;
  } else {
    dom.gameOverSummary.textContent = `Perfect! You identified all ${total} states.`;
  }

  dom.practiceBestBanner.hidden = !isPractice;
  dom.gameOverLeaderboardSection.hidden = isPractice;
  if (isPractice) {
    dom.practiceBestBanner.textContent = gameState.isNewBest
      ? `🎉 New Personal Best: ${attempts} guesses!`
      : `Personal Best: ${gameState.practiceBest} guesses (This run: ${attempts})`;
  }
}

const HUD_POP = [
  { transform: "scale(1)" },
  { transform: "scale(1.7)", offset: 0.35 },
  { transform: "scale(1)" },
];
const HUD_ENTER = [
  { transform: "translateY(0.6em)", opacity: 0 },
  { transform: "none", opacity: 1 },
];
const HUD_SHAKE = [-9, 8, -6, 4, 0].map((x) => ({
  transform: `translateX(${x}px)`,
}));

function initializeApp() {
  const dom = bindDomElements();
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let leaderboard = getStoredScores();
  let activeMode =
    readStorage(MODE_STORAGE_KEY) === "practice" ? "practice" : "challenge";
  let gameState = createGameState(activeMode, shuffleStates(STATES));
  let resultsTimer = null;
  let scene = null;

  function setMuted(muted) {
    isMuted = muted;
    dom.soundToggleBtn.setAttribute("aria-pressed", String(muted));
  }

  function updateModeButtons() {
    for (const button of dom.modeButtons) {
      const isActive = button.dataset.mode === activeMode;
      button.setAttribute("aria-checked", String(isActive));
      button.tabIndex = isActive ? 0 : -1;
    }
  }

  function getBest() {
    if (activeMode === "challenge") return leaderboard[0]?.score ?? 0;
    return parsePracticeBest(readStorage(PRACTICE_BEST_STORAGE_KEY)) ?? "--";
  }

  function setLeaderboard(scores) {
    leaderboard = scores;
    dom.bestScore.textContent = getBest();
    updatePlayerNamesDatalist(dom.playerNamesList, scores);
  }

  function announceStatus(message) {
    dom.statusLive.textContent = message;
  }

  function celebrate() {
    if (scene) scene.celebrate();
    else if (!reducedMotion.matches) startConfetti(dom.confettiCanvas);
  }

  function endCelebration() {
    scene?.calm();
    stopConfetti(dom.confettiCanvas);
  }

  function animateHud(elements, keyframes, duration) {
    if (reducedMotion.matches) return;
    for (const element of elements) {
      element.animate(keyframes, { duration, easing: "ease-out" });
    }
  }

  function startNewGame() {
    clearTimeout(resultsTimer);
    endCelebration();
    dom.gameOverModal.close();
    gameState = createGameState(activeMode, shuffleStates(STATES));
    render(dom, gameState, getBest());
  }

  function handleRestart() {
    playSound("click");
    startNewGame();
    announceStatus(`Game restarted. Find ${getTarget(gameState).name}.`);
  }

  function requestModeSwitch(mode) {
    if (mode === activeMode) return;
    const inProgress = !gameState.outcome && gameState.attempts > 0;
    if (
      inProgress &&
      !window.confirm(
        "Switching modes will restart your current game. Continue?",
      )
    ) {
      return;
    }
    activeMode = mode;
    writeStorage(MODE_STORAGE_KEY, mode);
    updateModeButtons();
    startNewGame();
    announceStatus(
      `Switched to ${mode === "practice" ? "Practice" : "Challenge"} mode. Find ${getTarget(gameState).name}.`,
    );
  }

  function recordPracticeBest() {
    const previous = parsePracticeBest(readStorage(PRACTICE_BEST_STORAGE_KEY));
    const { attempts } = gameState;
    gameState.isNewBest = previous === null || attempts < previous;
    gameState.practiceBest = gameState.isNewBest ? attempts : previous;
    if (gameState.isNewBest) writeStorage(PRACTICE_BEST_STORAGE_KEY, attempts);
  }

  function openResults() {
    clearTimeout(resultsTimer);
    dom.leaderboardModal.close();
    renderResults(dom, gameState);

    const canSave =
      gameState.mode === "challenge" &&
      !gameState.scoreSaved &&
      qualifiesForTop10(leaderboard, gameState.score);
    dom.saveScoreForm.hidden = !canSave;
    dom.submitScoreBtn.disabled = false;
    dom.submitScoreBtn.textContent = "Save Score";
    dom.playerNameInput.value ||= readStorage(PLAYER_NAME_STORAGE_KEY) ?? "";
    renderLeaderboardTable(dom.gameOverLeaderboardBody, leaderboard);

    dom.gameOverModal.showModal();
    dom.gameOverCard.scrollTop = 0;
    (canSave ? dom.playerNameInput : dom.closeGameOverBtn).focus();
  }

  function closeResults() {
    playSound("click");
    endCelebration();
    dom.gameOverModal.close();
    announceStatus("Game over dialog dismissed. Reviewing completed map.");
    dom.viewResultsBtn.focus();
  }

  function flashIncorrect(path, duration) {
    path.dataset.status = "incorrect";
    setTimeout(() => {
      setStatus(path, gameState.history[path.id]);
    }, duration);
  }

  function handleCorrect(stateId, name) {
    const isFinished = gameState.outcome !== null;
    playSound("correct");
    if (isFinished && gameState.mode === "practice") recordPracticeBest();
    render(dom, gameState, getBest());
    scene?.correct(stateId);
    animateHud([dom.scoreCount, dom.streakCount], HUD_POP, 450);
    animateHud([dom.targetStateName], HUD_ENTER, 420);

    if (!isFinished) {
      announceStatus(
        `Correct! That was ${name}. Next, find ${getTarget(gameState).name}.`,
      );
      return;
    }
    playSound("victory");
    celebrate();
    const feat =
      gameState.mode === "practice"
        ? `completed the map in ${gameState.attempts} guesses`
        : "finished the map";
    announceStatus(`Correct! That was ${name}. Congratulations, you ${feat}!`);
    resultsTimer = setTimeout(
      openResults,
      scene && !reducedMotion.matches ? 4200 : 0,
    );
  }

  function handleIncorrect(stateId, target) {
    const path = dom.statePaths.find((p) => p.id === stateId);
    const { name } = path.dataset;
    render(dom, gameState, getBest());
    scene?.wrong(stateId);
    animateHud([dom.promptCard], HUD_SHAKE, 450);
    animateHud(
      dom.strikePips.slice(0, gameState.strikes).slice(-1),
      HUD_POP,
      450,
    );

    if (gameState.outcome) {
      playSound("game-over");
      scene?.reveal(target.id);
      flashIncorrect(path, 1200);
      announceStatus(
        `Incorrect. That was ${name}. Three strikes! The correct location of ${target.name} is highlighted on the map.`,
      );
      resultsTimer = setTimeout(openResults, 1200);
    } else {
      playSound("incorrect");
      flashIncorrect(path, 700);
      announceStatus(`Incorrect. That was ${name}. Find ${target.name}.`);
    }
  }

  function handleStateSelection(stateId) {
    if (gameState.outcome || gameState.history[stateId]) return;
    const target = getTarget(gameState);
    if (evaluateGuess(gameState, stateId)) handleCorrect(stateId, target.name);
    else handleIncorrect(stateId, target);
  }

  function openLeaderboard() {
    playSound("click");
    renderLeaderboardTable(dom.leaderboardTableBody, leaderboard);
    dom.leaderboardModal.showModal();
    dom.leaderboardCard.scrollTop = 0;
  }

  function closeLeaderboard() {
    playSound("click");
    dom.leaderboardModal.close();
    dom.leaderboardBtn.focus();
  }

  async function handleSaveScore(e) {
    e.preventDefault();
    const name = dom.playerNameInput.value.trim();
    if (!name) return;
    writeStorage(PLAYER_NAME_STORAGE_KEY, name);
    dom.submitScoreBtn.disabled = true;
    dom.submitScoreBtn.textContent = "Saving...";

    const game = gameState;
    // A Retry sends the same id, so the server never records a score twice.
    game.entry ??= {
      id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      score: game.score,
      accuracy: calculateAccuracy(game.score, game.attempts),
      streak: game.maxStreak,
      date: new Date().toISOString(),
    };
    const entry = { ...game.entry, name };
    const { scores, success } = await submitScore(entry);
    game.scoreSaved = success;
    setLeaderboard(scores);
    if (game !== gameState) return;

    renderLeaderboardTable(dom.gameOverLeaderboardBody, scores, entry.id);
    if (!success) {
      dom.submitScoreBtn.disabled = false;
      dom.submitScoreBtn.textContent = "Retry";
      announceStatus(
        "Could not save score to online leaderboard. Saved locally.",
      );
    } else if (scores.some((s) => s.id === entry.id)) {
      dom.submitScoreBtn.textContent = "Saved!";
      announceStatus("Score saved successfully to top 10 leaderboard!");
    } else {
      dom.submitScoreBtn.textContent = "Recorded";
      announceStatus("Score recorded, but did not qualify for the top 10.");
    }
  }

  dom.soundToggleBtn.addEventListener("click", () => {
    setMuted(!isMuted);
    writeStorage(MUTED_STORAGE_KEY, isMuted);
    playSound("click");
  });
  dom.leaderboardBtn.addEventListener("click", openLeaderboard);
  dom.closeLeaderboardBtn.addEventListener("click", closeLeaderboard);
  dom.closeLeaderboardTopBtn.addEventListener("click", closeLeaderboard);
  bindDismiss(dom.leaderboardModal, closeLeaderboard);
  dom.closeGameOverBtn.addEventListener("click", closeResults);
  dom.reviewMapBtn.addEventListener("click", closeResults);
  bindDismiss(dom.gameOverModal, closeResults);
  dom.viewResultsBtn.addEventListener("click", () => {
    playSound("click");
    if (gameState.outcome === "completed") celebrate();
    openResults();
  });
  for (const button of [dom.newGameBtn, dom.restartBtn, dom.playAgainBtn]) {
    button.addEventListener("click", handleRestart);
  }
  dom.saveScoreForm.addEventListener("submit", handleSaveScore);

  for (const button of dom.modeButtons) {
    button.addEventListener("click", () => {
      requestModeSwitch(button.dataset.mode);
    });
  }
  dom.modeToggle.addEventListener("keydown", (e) => {
    if (!/^Arrow(Left|Up|Right|Down)$/.test(e.key)) return;
    e.preventDefault();
    const other = dom.modeButtons.find((b) => b !== document.activeElement);
    requestModeSwitch(other.dataset.mode);
    dom.modeButtons.find((b) => b.dataset.mode === activeMode).focus();
  });

  for (const path of dom.statePaths) {
    path.addEventListener("click", () => handleStateSelection(path.id));
    path.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        handleStateSelection(path.id);
      }
    });
  }
  for (const pad of dom.pads) {
    pad.addEventListener("click", () => handleStateSelection(pad.dataset.for));
  }

  setMuted(readStorage(MUTED_STORAGE_KEY) === "true");
  updateModeButtons();
  render(dom, gameState, getBest());
  setLeaderboard(leaderboard);
  announceStatus(`Game started. Find ${getTarget(gameState).name}.`);
  fetchScores().then(setLeaderboard);

  import("./scene/scene.js")
    .then(({ createScene }) => {
      scene = createScene(dom.sceneCanvas, dom.mapSvg);
      document.body.dataset.scene = "ready";
    })
    .catch((err) => {
      console.warn("3D map unavailable, using the flat map:", err);
    });
}

if (typeof document !== "undefined") {
  initializeApp();
}

if (typeof module !== "undefined") {
  module.exports = {
    shuffleStates,
    createGameState,
    evaluateGuess,
    calculateAccuracy,
    parsePracticeBest,
    getDayKey,
    filterTodayScores,
    mergeUniqueNames,
    sortScores,
    qualifiesForTop10,
  };
}
