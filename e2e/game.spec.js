const { test, expect } = require("./csp-fixture");
const AxeBuilder = require("@axe-core/playwright").default;

test.describe("US State Guessing Game E2E & Accessibility", () => {
  let consoleErrors = [];
  let pageErrors = [];
  let cspViolations = [];

  test.beforeEach(async ({ page }, testInfo) => {
    consoleErrors = [];
    pageErrors = [];
    cspViolations = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });

    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener("securitypolicyviolation", (e) => {
        window.__cspViolations.push(
          `${e.violatedDirective}: ${e.blockedURI || "inline"}`,
        );
      });
    });

    await page.route("**/api/scores*", async (route) => {
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON() || {};
        const serverEntry = {
          id: body.id,
          name: body.name,
          score: body.score,
          accuracy: body.accuracy,
          streak: body.streak,
          date: new Date().toISOString(),
        };
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            savedId: body.id,
            topScores: [serverEntry],
            names: [body.name],
          }),
        });
      } else {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            topScores: [
              {
                id: "initial-alex-id",
                name: "Alex",
                score: 25,
                accuracy: "75%",
                streak: 8,
                date: "2026-10-18T10:00:00.000Z",
              },
            ],
            names: ["Alex"],
          }),
        });
      }
    });

    if (!testInfo.tags.includes("@3d")) {
      await page.route("**/scene/scene.js", (route) =>
        route.fulfill({
          contentType: "text/javascript",
          body: 'export const createScene = () => { throw new Error("3D is off"); };',
        }),
      );
    }
  });

  // States overlap or are tiny, so guesses skip the pointer hit test.
  async function guess(page, kind) {
    const target = await page.locator("#target-state-name").textContent();
    const selector =
      kind === "right"
        ? `.state[data-name="${target}"]`
        : `.state:not([data-name="${target}"], [data-status="correct"])`;
    const id = await page.locator(selector).first().getAttribute("id");
    await page.locator(`#${id}`).dispatchEvent("click");
    return page.locator(`#${id}`);
  }

  // A 0-point game can't be saved, so score one point before striking out.
  async function scoreOnePointThenStrikeOut(page) {
    await guess(page, "right");
    for (let i = 0; i < 3; i++) await guess(page, "wrong");
    await expect(page.locator("#game-over-modal")).toBeVisible();
  }

  async function expectNoAxeViolations(page) {
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(violations).toEqual([]);
  }

  test.afterEach(async ({ page }) => {
    const violations = await page
      .evaluate(() => window.__cspViolations || [])
      .catch(() => []);
    cspViolations.push(...violations);

    expect(consoleErrors, "Expected zero console.error messages").toEqual([]);
    expect(pageErrors, "Expected zero uncaught page errors").toEqual([]);
    expect(cspViolations, "Expected zero CSP violations").toEqual([]);
  });

  test("accessibility: zero axe violations in light, dark, mid-game, game over and leaderboard @3d", async ({
    page,
  }) => {
    await page.goto("./");
    await expectNoAxeViolations(page);
    await page.emulateMedia({ colorScheme: "dark" });
    await expectNoAxeViolations(page);
    await page.emulateMedia({ colorScheme: "light" });

    await guess(page, "right");
    await guess(page, "wrong");
    await expect(page.locator("#strikes-count")).toHaveText("1 / 3");
    await expectNoAxeViolations(page);

    await guess(page, "wrong");
    await guess(page, "wrong");
    await expect(page.locator("#save-score-form")).toBeVisible();
    await expectNoAxeViolations(page);

    await page.locator("#play-again-btn").click();
    await page.locator("#leaderboard-btn").click();
    await expect(page.locator("#close-leaderboard-top-btn")).toBeFocused();
    await expectNoAxeViolations(page);
  });

  test("gameplay: a right guess scores and moves on, and mute is remembered", async ({
    page,
  }) => {
    await page.goto("./");
    const live = page.locator("#status-live");
    await expect(live).toContainText("Game started. Find");
    await expect(page.locator("#total-rounds")).toHaveText("50");

    const state = await guess(page, "right");
    const name = await state.getAttribute("data-name");
    await expect(page.locator("#score-count")).toHaveText("1");
    await expect(page.locator("#streak-count")).toHaveText("1");
    await expect(page.locator("#current-round")).toHaveText("2");
    await expect(page.locator("#progress-bar")).toHaveAttribute("value", "1");
    await expect(state).toHaveAttribute("data-status", "correct");
    await expect(state).toHaveAttribute("aria-disabled", "true");
    await expect(state).toHaveAttribute("aria-label", `${name}, already found`);
    await expect(live).toContainText(`Correct! That was ${name}`);
    await expect(page.locator("#target-state-name")).not.toHaveText(name);

    const mute = page.getByRole("button", { name: "Mute sound" });
    await expect(mute).toHaveAttribute("aria-pressed", "false");
    await mute.click();
    await page.reload();
    await expect(mute).toHaveAttribute("aria-pressed", "true");
  });

  test("3D map: starts under the CSP, and a tap pad guesses its small state @3d", async ({
    page,
  }) => {
    await page.goto("./");
    await expect(page.locator("body")).toHaveAttribute("data-scene", "ready");

    await page.locator('.pad[data-for="RI"]').click();
    await expect(page.locator("#status-live")).toContainText(
      "That was Rhode Island",
    );

    const foundId = await page.evaluate(() => {
      const isFound = (id) =>
        document.getElementById(id).dataset.status === "correct";
      while (!isFound("CO") && !isFound("WY")) {
        const name = document.getElementById("target-state-name").textContent;
        document
          .querySelector(`.state[data-name="${name.trim()}"]`)
          .dispatchEvent(new MouseEvent("click", { bubbles: true }));
      }
      return isFound("CO") ? "CO" : "WY";
    });
    const found = page.locator(`#${foundId}`);
    await found.hover();
    await expect(found).toHaveCSS("fill", "rgba(0, 0, 0, 0)");
  });

  test("gameplay: the third wrong guess reveals the target and ends the game", async ({
    page,
  }) => {
    await page.goto("./");
    const target = await page.locator("#target-state-name").textContent();
    const targetState = page.locator(`.state[data-name="${target}"]`);
    const activePips = page.locator(".strike-pips .pip[data-active]");

    const wrong = await guess(page, "wrong");
    await expect(page.locator("#strikes-count")).toHaveText("1 / 3");
    await expect(activePips).toHaveCount(1);
    await expect(page.locator("#target-state-name")).toHaveText(target);
    await expect(page.locator("#status-live")).toContainText(
      `Incorrect. That was ${await wrong.getAttribute("data-name")}`,
    );
    await guess(page, "wrong");

    // The leaderboard is opened before the results are due.
    await wrong.evaluate((state) => {
      state.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      document.getElementById("leaderboard-btn").click();
    });
    await expect(activePips).toHaveCount(3);
    await expect(targetState).toHaveAttribute("data-status", "revealed");

    const modal = page.locator("#game-over-modal");
    await expect(modal).toBeVisible();
    await expect(page.locator("#leaderboard-modal")).toBeHidden();
    await expect(wrong).not.toHaveAttribute("data-status");
    await expect(page.locator("#game-over-title")).toHaveText(
      "Game Over (3 Strikes)",
    );

    await page.locator("#play-again-btn").click();
    await expect(modal).toBeHidden();
    await expect(page.locator("#strikes-count")).toHaveText("0 / 3");
    await expect(activePips).toHaveCount(0);
    await expect(targetState).not.toHaveAttribute("data-status");
  });

  test("practice: wrong guesses never end the game, and the best run is remembered", async ({
    page,
  }) => {
    await page.goto("./");
    await guess(page, "right");
    page.once("dialog", (dialog) => dialog.dismiss());
    await page.locator("#mode-practice-btn").click();
    await expect(page.locator("#score-count")).toHaveText("1");
    page.once("dialog", (dialog) => dialog.accept());
    await page.locator("#mode-challenge-btn").press("ArrowRight");
    await expect(page.locator("#mode-practice-btn")).toBeFocused();
    await expect(page.locator("#score-count")).toHaveText("0");

    for (let i = 0; i < 4; i++) await guess(page, "wrong");
    await expect(page.locator("#guesses-count")).toHaveText("4");
    await page.evaluate(() => {
      const target = document.getElementById("target-state-name");
      for (let i = 0; i < 50; i++) {
        document
          .querySelector(`.state[data-name="${target.textContent}"]`)
          .dispatchEvent(new MouseEvent("click", { bubbles: true }));
      }
    });

    await expect(page.locator("#practice-best-banner")).toContainText(
      "New Personal Best: 54 guesses",
    );
    await expect(page.locator("#final-streak")).toHaveText("50 / 50");
    await expect(page.locator("#save-score-form")).toBeHidden();
    await expect(page.locator("#game-over-leaderboard-section")).toBeHidden();
    await expectNoAxeViolations(page);

    await page.reload();
    await expect(page.locator("#guesses-card")).toBeVisible();
    await expect(page.locator("#best-score")).toHaveText("54");
  });

  test("leaderboard: suggests names, saves a score once and highlights it", async ({
    page,
  }) => {
    await page.goto("./");
    await expect(page.locator("#player-names-list option")).toHaveAttribute(
      "value",
      "Alex",
    );
    await scoreOnePointThenStrikeOut(page);
    await expect(page.locator("#player-name")).toBeFocused();

    await page.locator("#player-name").fill("Taylor");
    await page.locator("#submit-score-btn").click();
    await expect(page.locator("#submit-score-btn")).toHaveText("Saved!");
    await expect(
      page.locator("#game-over-leaderboard tr.highlight-row"),
    ).toContainText("Taylor");
    await expect(page.locator("#status-live")).toContainText(
      "Score saved successfully",
    );

    // Issue #6: after saving, reviewing results must not allow saving again
    await page.locator("#review-map-btn").click();
    await expect(page.locator("#game-over-modal")).toBeHidden();
    await page.locator("#view-results-btn").click();
    await expect(page.locator("#game-over-modal")).toBeVisible();
    await expect(page.locator("#save-score-form")).toBeHidden();
  });

  test("leaderboard: a save that ends after a new game started leaves that game saveable", async ({
    page,
  }) => {
    let finishSave;
    const held = new Promise((resolve) => (finishSave = resolve));
    await page.route("**/api/scores*", async (route) => {
      if (route.request().method() === "POST") await held;
      await route.fallback();
    });
    await page.goto("./");
    await scoreOnePointThenStrikeOut(page);
    await page.locator("#player-name").fill("Taylor");
    await page.locator("#submit-score-btn").click();
    await page.locator("#play-again-btn").click();

    const saved = page.waitForResponse(
      (response) => response.request().method() === "POST",
    );
    finishSave();
    await (await saved).finished();
    await expect(
      page.locator('#player-names-list option[value="Taylor"]'),
    ).toBeAttached();

    await scoreOnePointThenStrikeOut(page);
    await expect(page.locator("#save-score-form")).toBeVisible();
  });

  test("leaderboard: a failed save can be retried, and is listed once", async ({
    page,
  }) => {
    let isDown = true;
    await page.route("**/api/scores*", async (route) => {
      if (route.request().method() === "POST" && !isDown) {
        await route.fallback();
      } else if (route.request().method() === "POST") {
        await route.fulfill({
          status: 502,
          contentType: "application/json",
          body: JSON.stringify({
            error: "Could not save score",
          }),
        });
      } else {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ topScores: [], names: [] }),
        });
      }
    });

    await page.goto("./");

    await scoreOnePointThenStrikeOut(page);

    await page.locator("#player-name").fill("Taylor");
    await page.locator("#submit-score-btn").click();

    const submitBtn = page.locator("#submit-score-btn");
    await expect(submitBtn).toHaveText("Retry");
    await expect(submitBtn).not.toBeDisabled();
    await expect(page.locator("#status-live")).toContainText(
      "Could not save score",
    );

    isDown = false;
    await submitBtn.click();
    await expect(submitBtn).toHaveText("Saved!");
    await expect(page.locator("#game-over-leaderboard-body tr")).toHaveCount(1);

    // Browser logs "Failed to load resource: the server responded with a status of 502" to console on 502
    consoleErrors = consoleErrors.filter((msg) => !msg.includes("502"));
  });
  test("fallback: the game plays without WebGL or Web Audio @3d", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      delete window.AudioContext;
      const { getContext } = HTMLCanvasElement.prototype;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        return type === "2d" ? getContext.call(this, type, ...rest) : null;
      };
    });
    await page.goto("./");
    await scoreOnePointThenStrikeOut(page);
    await expect(page.locator("#score-count")).toHaveText("1");
    await expect(page.locator("body")).not.toHaveAttribute("data-scene");
    // three.js logs an error when it cannot create a WebGL context.
    consoleErrors = consoleErrors.filter((msg) => !msg.includes("WebGL"));
  });

  // Touch screens held sideways: an opened folding phone (near-square) gets a
  // compact stack, a phone (long and short) gets a side column. Either way the
  // page fits the screen with no scrolling and the map gets the spare height.
  for (const [label, width, height, minMapShare] of [
    ["folding phone opened, landscape", 1000, 760, 0.6],
    ["phone, landscape @3d", 844, 390, 0.85],
  ]) {
    test.describe(`layout: ${label}`, () => {
      test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

      test("fits the screen and the map fills the spare height", async ({
        page,
      }) => {
        await page.goto("./");
        await expect(page.locator(".state").first()).toBeVisible();

        const fit = await page.evaluate(() => ({
          scrollHeight: document.documentElement.scrollHeight,
          scrollWidth: document.documentElement.scrollWidth,
          innerHeight: window.innerHeight,
          innerWidth: window.innerWidth,
        }));
        expect(fit.scrollHeight).toBeLessThanOrEqual(fit.innerHeight + 1);
        expect(fit.scrollWidth).toBeLessThanOrEqual(fit.innerWidth + 1);

        const map = await page.locator(".map-container").boundingBox();
        expect(map.y + map.height).toBeLessThanOrEqual(height + 1);
        expect(map.height).toBeGreaterThanOrEqual(height * minMapShare);
        await expect(page.locator("#target-state-name")).toBeInViewport();

        await guess(page, "right");
        await expect(page.locator(".map-container svg")).toBeInViewport({
          ratio: 1,
        });
        await expect(page.locator("#score-count")).toHaveText("1");
      });
    });
  }
});
