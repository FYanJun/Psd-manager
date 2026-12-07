import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

test("global data tooltips delegate real targets and lifecycle to Bits UI", { timeout: 90000 }, async (context) => {
  const require = createRequire(import.meta.url);
  let chromium;
  for (const candidate of process.env.PLAYWRIGHT_MODULE_PATH
    ? [process.env.PLAYWRIGHT_MODULE_PATH]
    : [join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"), "playwright"]) {
    try {
      chromium = require(candidate).chromium;
      break;
    } catch (error) {
      if (error.code !== "MODULE_NOT_FOUND" || process.env.PLAYWRIGHT_MODULE_PATH) throw error;
    }
  }
  if (!chromium) {
    context.skip("Playwright is unavailable; set PLAYWRIGHT_MODULE_PATH for interaction checks");
    return;
  }

  const cacheDir = await mkdtemp(join(tmpdir(), "psd-manager-global-tooltip-"));
  const entryId = "\0global-tooltip-test";
  const source = [
    'import { createClassComponent } from "svelte/legacy";',
    'import Fixture from "/tests/fixtures/GlobalTooltipFixture.svelte";',
    'import "/src/styles/tokens.css";',
    'import "/src/styles/themes.css";',
    'const calls = [];',
    'const component = createClassComponent({ component: Fixture, target: document.body, props: { onAction: (name) => calls.push(name) } });',
    'window.tooltipTest = { calls, update: (patch) => component.$set(patch), destroy: () => component.$destroy() };',
  ].join("\n");
  let server;
  let browser;
  try {
    server = await createServer({
      configFile: false,
      cacheDir,
      appType: "custom",
      logLevel: "error",
      server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
      optimizeDeps: { noDiscovery: true, include: [] },
      plugins: [svelte(), {
        name: "global-tooltip-test",
        resolveId: (id) => id === entryId ? entryId : undefined,
        load: (id) => id === entryId ? source : undefined,
        configureServer(instance) {
          instance.middlewares.use((request, response, next) => {
            if (request.url !== "/global-tooltip-test") return next();
            response.setHeader("Content-Type", "text/html; charset=utf-8");
            response.end('<style>* { box-sizing: border-box; }</style><script type="module" src="/@id/__x00__global-tooltip-test"></script>');
          });
        },
      }],
    });
    await server.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 1024, height: 800 } });
    await page.addInitScript(() => {
      const tracked = new WeakMap();
      const addListener = EventTarget.prototype.addEventListener;
      const removeListener = EventTarget.prototype.removeEventListener;
      const listenerKey = (type, options) => `${type}:${typeof options === "boolean" ? options : Boolean(options?.capture)}`;
      EventTarget.prototype.addEventListener = function (type, listener, options) {
        if (listener) {
          let targetListeners = tracked.get(this);
          if (!targetListeners) {
            targetListeners = new Map();
            tracked.set(this, targetListeners);
          }
          const key = listenerKey(type, options);
          let listeners = targetListeners.get(key);
          if (!listeners) {
            listeners = new Set();
            targetListeners.set(key, listeners);
          }
          listeners.add(listener);
        }
        return addListener.call(this, type, listener, options);
      };
      EventTarget.prototype.removeEventListener = function (type, listener, options) {
        tracked.get(this)?.get(listenerKey(type, options))?.delete(listener);
        return removeListener.call(this, type, listener, options);
      };
      window.tooltipListenerCounts = (element) => Object.fromEntries(
        ["pointerenter", "pointermove", "pointerleave", "focus", "blur"].map((type) => [type, tracked.get(element)?.get(`${type}:false`)?.size ?? 0]),
      );
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const tooltip = page.getByRole("tooltip");

    async function reset() {
      await page.goto(server.resolvedUrls.local[0] + "global-tooltip-test");
      await page.waitForFunction(() => Boolean(window.tooltipTest));
      await page.waitForFunction(() => document.querySelector("#icon-tooltip")?.hasAttribute("data-tooltip-trigger"));
    }

    async function update(patch) {
      await page.evaluate((value) => window.tooltipTest.update(value), patch);
    }

    async function expectTooltip(text) {
      await tooltip.waitFor();
      await page.waitForFunction((value) => document.querySelector('[role="tooltip"]')?.textContent?.trim() === value, text);
      assert.equal(await tooltip.count(), 1);
    }

    await context.test("visible labels and complete values stay quiet; only clipped content and disabled reasons qualify", async () => {
      await reset();
      for (const id of ["labeled-tooltip", "complete-tooltip"]) {
        await page.locator(`#${id}`).hover();
        await page.waitForTimeout(800);
        assert.equal(await tooltip.count(), 0);
        assert.equal(await page.locator(`#${id}`).getAttribute("data-tooltip-trigger"), null);
      }
      await page.locator("#reason-tooltip").hover();
      await expectTooltip("请先选择设备");
      await page.mouse.move(900, 700);
      await page.locator("#value-tooltip").hover();
      await expectTooltip("完整连接地址.example.test/path");
      await page.locator("#value-tooltip").evaluate(el => { el.style.width = "500px"; });
      await tooltip.waitFor({ state: "detached" });
      await page.waitForFunction(() => !document.querySelector("#value-tooltip").hasAttribute("data-tooltip-trigger"));
      await page.locator("#value-tooltip").evaluate(el => { el.style.width = "80px"; });
      await page.waitForFunction(() => document.querySelector("#value-tooltip").hasAttribute("data-tooltip-trigger"));
      await page.locator("#labeled-tooltip span").evaluate(el => { el.style.display = "none"; });
      await page.waitForFunction(() => document.querySelector("#labeled-tooltip").hasAttribute("data-tooltip-trigger"));
      await page.locator("#labeled-tooltip").hover();
      await expectTooltip("保存");
      await page.locator("#labeled-tooltip span").evaluate(el => { el.style.display = ""; });
      await tooltip.waitFor({ state: "detached" });
    });

    await context.test("brief pointer travel stays quiet and switching targets always waits again", async () => {
      await reset();
      await page.locator("#icon-tooltip").hover();
      await page.waitForTimeout(250);
      assert.equal(await tooltip.count(), 0);
      await page.mouse.move(900, 700);
      await page.waitForTimeout(750);
      assert.equal(await tooltip.count(), 0);
      await page.locator("#icon-tooltip").hover();
      await expectTooltip("复制设备名称");
      await page.locator("#changing-tooltip").hover();
      await page.waitForTimeout(250);
      assert.equal(await tooltip.count(), 0);
      await expectTooltip("显示密码");
      await page.evaluate(() => window.dispatchEvent(new Event("blur")));
      await tooltip.waitFor({ state: "detached" });
    });

    await context.test("actual icon buttons own the trigger, accessible description and anchor", async () => {
      await reset();
      const button = page.getByRole("button", { name: "复制设备名称", exact: true });
      await button.locator("svg").hover();
      await expectTooltip("复制设备名称");
      assert.equal(await button.getAttribute("aria-label"), "复制设备名称");
      assert.equal(await button.getAttribute("type"), "button");
      assert.equal(await button.getAttribute("tabindex"), "0");
      assert.equal(await button.getAttribute("data-state"), "caller-state");
      const descriptionId = await tooltip.getAttribute("id");
      assert.deepEqual((await button.getAttribute("aria-describedby")).split(/\s+/), ["tooltip-hint", descriptionId]);
      assert.equal(await page.locator("[data-tooltip-trigger]:not([data-tooltip]):not([data-value-tooltip])").count(), 0);
      assert.equal(await page.locator('[data-tooltip-trigger][hidden], button[hidden]').count(), 0);
      assert.equal(await page.locator("#value-tooltip").getAttribute("tabindex"), null);
      assert.equal(await page.locator("#disabled-tooltip").isDisabled(), true);
      await page.waitForFunction(() => {
        const triggerBounds = document.querySelector("#icon-tooltip").getBoundingClientRect();
        const tooltipBounds = document.querySelector('[role="tooltip"]').getBoundingClientRect();
        return tooltipBounds.width > 0 && tooltipBounds.top >= triggerBounds.bottom
          && Math.abs((tooltipBounds.left + tooltipBounds.width / 2) - (triggerBounds.left + triggerBounds.width / 2)) < 2;
      });
      await button.click();
      await tooltip.waitFor({ state: "detached" });
      assert.deepEqual(await page.evaluate(() => window.tooltipTest.calls), ["copy"]);
      assert.equal(await button.getAttribute("aria-describedby"), "tooltip-hint");
    });

    await context.test("keyboard focus and Escape preserve focus and button activation", async () => {
      await reset();
      await page.mouse.move(900, 700);
      await page.keyboard.press("Tab");
      const button = page.locator("#icon-tooltip");
      assert.equal(await button.evaluate((element) => element === document.activeElement), true);
      await expectTooltip("复制设备名称");
      await button.press("Escape");
      await tooltip.waitFor({ state: "detached" });
      assert.equal(await button.evaluate((element) => element === document.activeElement), true);
      assert.equal(await button.getAttribute("aria-describedby"), "tooltip-hint");
      await page.keyboard.press("Tab");
      await expectTooltip("显示密码");
      await page.locator("#changing-tooltip").press("Enter");
      await tooltip.waitFor({ state: "detached" });
      assert.deepEqual(await page.evaluate(() => window.tooltipTest.calls), ["toggle"]);
    });

    await context.test("viewport rows retain keyboard and pointer tooltips after scrolling into view", async () => {
      await reset();
      const first = page.locator("#scroll-tooltip");
      const row = page.locator("#offscreen-row-tooltip");
      const scrollContainer = page.locator("#tooltip-scroll-container");
      assert.equal(await row.getAttribute("data-tooltip-trigger"), null);
      await first.focus();
      await page.keyboard.press("Tab");
      assert.equal(await row.evaluate(element => element === document.activeElement), true);
      await expectTooltip("很长的测试设备名称");
      await page.keyboard.press("Escape");
      await tooltip.waitFor({ state: "detached" });

      await scrollContainer.evaluate(element => { element.scrollTop = 0; });
      await page.locator("#after-tooltip").focus();
      await page.waitForFunction(() => !document.querySelector("#offscreen-row-tooltip").hasAttribute("data-tooltip-trigger"));
      await row.scrollIntoViewIfNeeded();
      await page.waitForFunction(() => document.querySelector("#offscreen-row-tooltip").hasAttribute("data-tooltip-trigger"));
      await row.hover();
      await expectTooltip("很长的测试设备名称");
      await scrollContainer.evaluate(element => { element.scrollTop = 0; });
      await tooltip.waitFor({ state: "detached" });
      await page.waitForFunction(() => !document.querySelector("#offscreen-row-tooltip").hasAttribute("data-tooltip-trigger"));
    });

    await context.test("disabled targets retain explanations without losing native disabled state", async () => {
      await reset();
      const button = page.locator("#disabled-tooltip");
      await button.locator("svg").hover();
      await expectTooltip("请先选择设备");
      assert.equal(await button.isDisabled(), true);
      assert.equal(await button.getAttribute("data-state"), "disabled-by-caller");
      assert.equal(await button.getAttribute("aria-label"), "删除设备");
      await button.evaluate((element) => element.click());
      assert.deepEqual(await page.evaluate(() => window.tooltipTest.calls), []);
      await page.locator("#value-tooltip").hover();
      await expectTooltip("完整连接地址.example.test/path");
      assert.equal(await page.locator("#value-tooltip").getAttribute("role"), null);
      assert.equal(await page.locator("#value-tooltip").getAttribute("tabindex"), null);
    });

    await context.test("native disabled state can change without disabling its explanatory tooltip", async () => {
      await reset();
      const button = page.locator("#changing-tooltip");
      await button.hover();
      await expectTooltip("显示密码");
      await update({ targetDisabled: true, tooltipText: "当前操作不可用" });
      await expectTooltip("当前操作不可用");
      assert.equal(await button.isDisabled(), true);
      assert.equal(await button.getAttribute("aria-label"), "当前操作不可用");
      await page.mouse.move(900, 700);
      await tooltip.waitFor({ state: "detached" });
      await button.hover();
      await expectTooltip("当前操作不可用");
      await button.evaluate((element) => element.click());
      assert.deepEqual(await page.evaluate(() => window.tooltipTest.calls), []);
      await update({ targetDisabled: false });
      assert.equal(await button.isDisabled(), false);
      await button.click();
      await tooltip.waitFor({ state: "detached" });
      assert.deepEqual(await page.evaluate(() => window.tooltipTest.calls), ["toggle"]);
    });

    await context.test("changing text and dynamically inserted or removed targets stay current", async () => {
      await reset();
      await page.locator("#changing-tooltip").hover();
      await expectTooltip("显示密码");
      await update({ tooltipText: "隐藏密码" });
      await expectTooltip("隐藏密码");
      assert.equal(await page.locator("#changing-tooltip").getAttribute("aria-label"), "隐藏密码");
      await update({ showDynamic: true });
      await page.waitForFunction(() => document.querySelector("#dynamic-tooltip")?.hasAttribute("data-tooltip-trigger"));
      await page.locator("#dynamic-tooltip").hover();
      await expectTooltip("动态提示");
      await update({ dynamicText: "更新后的动态提示" });
      await expectTooltip("更新后的动态提示");
      await update({ dynamicText: "" });
      await tooltip.waitFor({ state: "detached" });
      assert.equal(await page.locator("#dynamic-tooltip").getAttribute("data-tooltip-trigger"), null);
      await update({ dynamicText: "重新出现的提示" });
      await page.waitForFunction(() => document.querySelector("#dynamic-tooltip")?.hasAttribute("data-tooltip-trigger"));
      await page.mouse.move(900, 700);
      await page.locator("#dynamic-tooltip").hover();
      await expectTooltip("重新出现的提示");
      await page.evaluate(() => { window.removedTooltipTarget = document.querySelector("#dynamic-tooltip"); });
      await update({ showDynamic: false });
      await tooltip.waitFor({ state: "detached" });
      assert.deepEqual(await page.evaluate(() => ({
        description: window.removedTooltipTarget.getAttribute("aria-describedby"),
        trigger: window.removedTooltipTarget.hasAttribute("data-tooltip-trigger"),
        listeners: window.tooltipListenerCounts(window.removedTooltipTarget),
      })), {
        description: "tooltip-hint", trigger: false,
        listeners: { pointerenter: 0, pointermove: 0, pointerleave: 0, focus: 0, blur: 0 },
      });
    });

    await context.test("description merging removes only the tooltip's own ID across close and teardown", async () => {
      await reset();
      const button = page.locator("#icon-tooltip");
      await button.hover();
      await expectTooltip("复制设备名称");
      const tooltipId = await tooltip.getAttribute("id");
      await button.evaluate((element) => {
        element.setAttribute("aria-describedby", `${element.getAttribute("aria-describedby")} caller-added-description`);
      });
      await page.mouse.move(900, 700);
      await tooltip.waitFor({ state: "detached" });
      assert.equal(await button.getAttribute("aria-describedby"), "tooltip-hint caller-added-description");
      assert.ok(!(await button.getAttribute("aria-describedby")).split(/\s+/).includes(tooltipId));
      await button.hover();
      await expectTooltip("复制设备名称");
      const descriptions = (await button.getAttribute("aria-describedby")).split(/\s+/);
      assert.equal(descriptions.length, new Set(descriptions).size);
      assert.ok(descriptions.includes("tooltip-hint") && descriptions.includes("caller-added-description"));
      await update({ showTooltip: false });
      await tooltip.waitFor({ state: "detached" });
      assert.equal(await button.getAttribute("aria-describedby"), "tooltip-hint caller-added-description");
    });

    await context.test("repeated updates and enable cycles leave one Bits listener per event and no duplicates", async () => {
      await reset();
      const button = page.locator("#changing-tooltip");
      for (const text of ["第一条提示", "第二条提示", "第三条提示"]) {
        await update({ tooltipText: text, showDynamic: true });
        await button.hover();
        await expectTooltip(text);
        assert.deepEqual(await button.evaluate((element) => window.tooltipListenerCounts(element)), {
          pointerenter: 1, pointermove: 1, pointerleave: 1, focus: 1, blur: 1,
        });
        await button.click();
        await tooltip.waitFor({ state: "detached" });
        await update({ enabled: false, showDynamic: false });
        await page.waitForFunction(() => !document.querySelector("#changing-tooltip").hasAttribute("data-tooltip-trigger"));
        assert.deepEqual(await button.evaluate((element) => window.tooltipListenerCounts(element)), {
          pointerenter: 0, pointermove: 0, pointerleave: 0, focus: 0, blur: 0,
        });
        await update({ enabled: true });
        await page.waitForFunction(() => document.querySelector("#changing-tooltip").hasAttribute("data-tooltip-trigger"));
        await page.mouse.move(900, 700);
      }
      assert.deepEqual(await page.evaluate(() => window.tooltipTest.calls), ["toggle", "toggle", "toggle"]);
    });

    await context.test("long text wraps inside the viewport", async () => {
      await reset();
      const text = "很长的动态提示".repeat(30);
      await update({ tooltipText: text });
      await page.locator("#changing-tooltip").hover();
      await expectTooltip(text);
      const bounds = await tooltip.boundingBox();
      assert.ok(bounds.width <= 320 && bounds.height > 30);
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 1024);
    });

    await context.test("scrolling and resizing close the Bits-owned tooltip", async () => {
      await reset();
      await page.locator("#scroll-tooltip").hover();
      await expectTooltip("滚动容器内提示");
      await page.locator("#tooltip-scroll-container").evaluate((element) => { element.scrollTop = 50; });
      await tooltip.waitFor({ state: "detached" });
      await page.locator("#icon-tooltip").hover();
      await expectTooltip("复制设备名称");
      await page.setViewportSize({ width: 900, height: 800 });
      await tooltip.waitFor({ state: "detached" });
      await page.setViewportSize({ width: 1024, height: 800 });
    });

    await context.test("disabling and unmounting restore caller attributes and remove trigger listeners", async () => {
      await reset();
      const generated = page.getByTestId("generated-id-tooltip");
      await generated.hover();
      await expectTooltip("无原始 ID 的目标");
      assert.ok(await generated.getAttribute("id"));
      await update({ enabled: false });
      await tooltip.waitFor({ state: "detached" });
      await page.waitForFunction(() => document.querySelectorAll("[data-tooltip-trigger]").length === 0);
      assert.equal(await generated.getAttribute("id"), null);
      assert.equal(await page.locator("#icon-tooltip").getAttribute("aria-describedby"), "tooltip-hint");
      assert.equal(await page.locator("#disabled-tooltip").isDisabled(), true);
      await page.locator("#icon-tooltip").click();
      assert.deepEqual(await page.evaluate(() => window.tooltipTest.calls), ["copy"]);
      assert.equal(await tooltip.count(), 0);
      await update({ enabled: true });
      await page.waitForFunction(() => document.querySelector("#icon-tooltip")?.hasAttribute("data-tooltip-trigger"));
      await page.mouse.move(900, 700);
      await generated.hover();
      await expectTooltip("无原始 ID 的目标");
      await update({ showTooltip: false });
      await tooltip.waitFor({ state: "detached" });
      await page.waitForFunction(() => document.querySelectorAll("[data-tooltip-trigger]").length === 0);
      assert.equal(await generated.getAttribute("id"), null);
      await page.locator("#changing-tooltip").hover();
      assert.equal(await tooltip.count(), 0);
      await page.locator("#changing-tooltip").click();
      assert.deepEqual(await page.evaluate(() => window.tooltipTest.calls), ["copy", "toggle"]);
      await page.evaluate(() => window.tooltipTest.destroy());
      assert.equal(await tooltip.count(), 0);
    });

    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
