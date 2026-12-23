import assert from "node:assert/strict";

// Called by the UI smoke test against its isolated database.
export async function checkInteractionMotion(browser, base, call, projectId) {
  const context = await browser.newContext({ viewport: { width: 390, height: 850 }, reducedMotion: "no-preference" });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.motionStarts = [];
      document.addEventListener("animationstart", event => window.motionStarts.push(event.animationName));
      document.addEventListener("transitionrun", event => {
        if (event.target?.matches(".human-toast") && event.propertyName === "opacity") {
          window.motionStarts.push(event.target.dataset.exiting === "true" ? "toast-exit" : "toast-enter");
        }
      });
    });
    const response = page.waitForResponse(res => res.url().endsWith("/actions") &&
      res.request().postDataJSON()?.action === "listHumanTasks" && res.ok());
    await page.goto(`${base}/?module=plan&project=${projectId}`);
    await response;
    const navButton = page.locator(".app-menu-toggle");
    const mobileMenu = page.locator("#app-module-menu");
    const cards = page.locator(".plan-scene-card");
    const first = cards.first().locator(":scope > summary");
    const second = cards.nth(1).locator(":scope > summary");
    const saw = name => page.waitForFunction(name => window.motionStarts.includes(name), name);

    await navButton.click();
    await saw("app-nav-reveal");
    assert.equal(await navButton.getAttribute("aria-expanded"), "true");
    await navButton.click();
    assert.equal(await mobileMenu.isVisible(), false);
    await navButton.press("Enter");
    assert.equal(await mobileMenu.getAttribute("data-motion"), "instant");
    assert.equal(await mobileMenu.evaluate(node => getComputedStyle(node).animationName), "none");
    await navButton.press("Enter");

    await first.click();
    await saw("scene-card-reveal");
    await cards.first().getByRole("button", { name: "编辑场景", exact: true }).waitFor();
    await second.press("Enter");
    assert.equal(await cards.first().getAttribute("open"), null);
    assert.equal(await cards.nth(1).locator(".scene-card-body").evaluate(node => getComputedStyle(node).animationName), "none");
    await second.press("Enter");

    await page.setViewportSize({ width: 1280, height: 900 });
    await first.hover();
    await page.waitForFunction(() => {
      const card = document.querySelector(".plan-scene-card");
      return card && getComputedStyle(card).transform === "matrix(1, 0, 0, 1, 0, -3)";
    });
    await first.evaluate(summary => {
      // Toggle again before the content can finish entering.
      const click = () => summary.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
      click();
      click();
    });
    assert.equal(await cards.first().getAttribute("open"), null);
    await page.setViewportSize({ width: 390, height: 850 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await navButton.click();
    assert.equal(await mobileMenu.evaluate(node => getComputedStyle(node).animationName), "none");
    await navButton.click();
    await first.click();
    assert.equal(await cards.first().locator(".scene-card-body").evaluate(node => getComputedStyle(node).animationName), "none");
    await first.click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "手机界面不能溢出");

    const { id: runId } = await call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: projectId, title: "界面动效验收" });
    await call("planRunSteps", { run_id: runId, steps: [{key: "first", title: "确认动效"}, {key: "reduced", title: "减少动态测试"}] });
    await call("claimRun", { id: runId, claimed_by: "界面冒烟" });
    await call("startRun", { id: runId });
    const toast = page.locator(".human-toast");
    const dismiss = toast.getByRole("button", { name: "关闭提示" });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await call("updateRunStep", { run_id: runId, key: "first", status: "waiting", note: "待确认" });
    await saw("toast-enter");
    // A reversal at zero opacity can cancel the transition without starting an exit.
    await toast.evaluate(node => Promise.all(node.getAnimations().map(animation => animation.finished)));
    await dismiss.evaluate(button => button.click());
    await saw("toast-exit");
    await toast.waitFor({ state: "detached" });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await call("updateRunStep", { run_id: runId, key: "reduced", status: "waiting", note: "待确认" });
    await toast.getByText("减少动态测试", { exact: true }).waitFor();
    assert.equal(await toast.evaluate(node => getComputedStyle(node).transitionDuration), "0s");
    await dismiss.click();
    await toast.waitFor({ state: "detached" });
  } finally {
    await context.close();
  }
}
