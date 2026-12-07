import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

test("ModalFrame preserves nested focus, single Escape close, Tab looping and owned editable menu keyboard", { timeout: 60000 }, async (context) => {
  const require = createRequire(import.meta.url);
  let chromium;
  try {
    chromium = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright")).chromium;
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error;
    try { chromium = require("playwright").chromium; }
    catch (missing) {
      if (missing.code !== "MODULE_NOT_FOUND") throw missing;
      context.skip("Playwright is unavailable; set PLAYWRIGHT_MODULE_PATH for interaction checks");
      return;
    }
  }

  const cacheDir = await mkdtemp(join(tmpdir(), "psd-manager-modal-frame-"));
  const entryId = "\0modal-frame-test";
  const source = [
    'import { createClassComponent } from "svelte/legacy";',
    'import Fixture from "/tests/fixtures/ModalFrameFixture.svelte";',
    'import "/src/styles.css";',
    'const calls = []; let component; let rejectRootClose = false;',
    'const update = patch => component.$set(patch);',
    'const close = layer => { calls.push(["close", layer]); if (layer === "root" && rejectRootClose) return; update({ [layer === "root" ? "rootOpen" : layer === "nested" ? "nested" : "menuOpen"]: false }); };',
    'component = createClassComponent({ component: Fixture, target: document.body, props: { close, openRoot: () => update({ rootOpen: true }), openNested: () => update({ nested: true }) } });',
    'window.addEventListener("keydown", event => { if (event.key === "Escape" && !event.defaultPrevented) calls.push(["globalEscape"]); });',
    'window.modalTest = { calls, removeRoot: () => update({ rootOpen: false }), openMenu: () => update({ menuOpen: true }), setCanClose: rootCanClose => update({ rootCanClose }), rejectClose: reject => { rejectRootClose = reject; }, destroy: () => component.$destroy() };',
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
        name: "modal-frame-test",
        resolveId: id => id === entryId ? entryId : undefined,
        load: id => id === entryId ? source : undefined,
        configureServer(instance) {
          instance.middlewares.use((request, response, next) => {
            if (request.url !== "/modal-frame-test") return next();
            response.setHeader("Content-Type", "text/html; charset=utf-8");
            response.end('<script type="module" src="/@id/__x00__modal-frame-test"></script>');
          });
        },
      }],
    });
    await server.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const root = page.getByRole("dialog", { name: "主弹窗", exact: true });
    const nested = page.getByRole("dialog", { name: "嵌套弹窗", exact: true });
    const focusIs = async (id) => page.waitForFunction(expected => document.activeElement?.id === expected, id);
    const openRoot = async () => {
      await page.goto(server.resolvedUrls.local[0] + "modal-frame-test");
      await page.waitForFunction(() => Boolean(window.modalTest));
      await page.getByRole("button", { name: "入口", exact: true }).click();
      await root.waitFor();
      await focusIs("root-input");
    };
    const openMenu = async () => {
      await page.locator("#menu-context").focus();
      await page.locator("#menu-context").evaluate(input => input.setSelectionRange(1, 5));
      await page.evaluate(() => window.modalTest.openMenu());
      await page.getByRole("menu", { name: "操作菜单" }).waitFor();
    };

    await context.test("title, slots, modal classes and close callback survive one close click", async () => {
      await openRoot();
      assert.equal(await root.getAttribute("aria-modal"), "true");
      assert.equal(await root.getAttribute("aria-labelledby"), "root-title");
      assert.ok(await root.getAttribute("data-modal-id"));
      assert.match(await root.getAttribute("class"), /\bmodal\b/);
      assert.equal(await root.locator(".modal-header h2#root-title").innerText(), "主弹窗");
      assert.equal(await root.locator("#open-nested").count(), 1);
      await root.getByRole("button", { name: "关闭弹窗", exact: true }).click();
      await root.waitFor({ state: "detached" });
      await focusIs("open-root");
      assert.deepEqual(await page.evaluate(() => window.modalTest.calls), [["close", "root"]]);
    });

    await context.test("nested Tab loops in its own dialog and one Escape returns to its opener", async () => {
      await openRoot();
      await page.locator("#open-nested").click();
      await nested.waitFor();
      await focusIs("nested-input");
      assert.equal(await page.getByRole("dialog").count(), 2);
      await page.keyboard.press("Tab");
      await focusIs("nested-last");
      await page.keyboard.press("Tab");
      const closeButton = nested.getByRole("button", { name: "关闭弹窗", exact: true });
      assert.equal(await closeButton.evaluate(button => button === document.activeElement), true);
      await page.keyboard.press("Shift+Tab");
      await focusIs("nested-last");
      await page.keyboard.press("Escape");
      await nested.waitFor({ state: "detached" });
      await focusIs("open-nested");
      assert.equal(await root.count(), 1);
      assert.deepEqual(await page.evaluate(() => window.modalTest.calls), [["close", "nested"]]);
      await page.keyboard.press("Escape");
      await root.waitFor({ state: "detached" });
      await focusIs("open-root");
      assert.deepEqual(await page.evaluate(() => window.modalTest.calls), [["close", "nested"], ["close", "root"]]);
    });

    await context.test("a guarded modal stays visible through close click and Escape until its owner permits dismissal", async () => {
      await openRoot();
      await page.evaluate(() => window.modalTest.setCanClose(false));
      const closeButton = root.getByRole("button", { name: "关闭弹窗", exact: true });
      await closeButton.evaluate(button => button.click());
      await page.keyboard.press("Escape");
      assert.equal(await root.isVisible(), true);
      assert.deepEqual(await page.evaluate(() => window.modalTest.calls), []);
      await page.evaluate(() => window.modalTest.setCanClose(true));
      await closeButton.click();
      await root.waitFor({ state: "detached" });
      await focusIs("open-root");
      assert.deepEqual(await page.evaluate(() => window.modalTest.calls), [["close", "root"]]);
    });

    await context.test("a close callback that keeps its business state open cannot leave the dialog hidden", async () => {
      await openRoot();
      await page.evaluate(() => window.modalTest.rejectClose(true));
      await root.getByRole("button", { name: "关闭弹窗", exact: true }).click();
      assert.equal(await root.isVisible(), true);
      await page.keyboard.press("Escape");
      assert.equal(await root.isVisible(), true);
      assert.deepEqual(await page.evaluate(() => window.modalTest.calls), [["close", "root"], ["close", "root"]]);
      await page.evaluate(() => window.modalTest.rejectClose(false));
      await page.keyboard.press("Escape");
      await root.waitFor({ state: "detached" });
      await focusIs("open-root");
    });

    await context.test("nested close button calls only its callback once and restores parent focus", async () => {
      await openRoot();
      await page.locator("#open-nested").click();
      await nested.waitFor();
      await focusIs("nested-input");
      await nested.getByRole("button", { name: "关闭弹窗", exact: true }).click();
      await nested.waitFor({ state: "detached" });
      await focusIs("open-nested");
      assert.equal(await root.count(), 1);
      assert.deepEqual(await page.evaluate(() => window.modalTest.calls), [["close", "nested"]]);
    });

    await context.test("removing the underlying dialog preserves the nested layer's current focus", async () => {
      await openRoot();
      await page.locator("#open-nested").click();
      await nested.waitFor();
      await page.locator("#nested-last").focus();
      await page.evaluate(() => window.modalTest.removeRoot());
      await root.waitFor({ state: "detached" });
      await focusIs("nested-last");
      assert.equal(await nested.isVisible(), true);
      assert.deepEqual(await page.evaluate(() => window.modalTest.calls), []);
    });

    await context.test("external owned editing menu preserves selection and accepts arrow focus and Escape", async () => {
      await openRoot();
      await openMenu();
      const menu = page.getByRole("menu", { name: "操作菜单" });
      assert.equal(await menu.getAttribute("data-modal-owner"), await root.getAttribute("data-modal-id"));
      assert.equal(await menu.evaluate(element => Boolean(element.closest("[data-modal-id]"))), false);
      await focusIs("menu-context");
      assert.deepEqual(await page.locator("#menu-context").evaluate(input => [input.selectionStart, input.selectionEnd]), [1, 5]);
      await page.keyboard.press("ArrowDown");
      await focusIs("edit-first");
      await page.keyboard.press("ArrowDown");
      await focusIs("edit-last");
      await page.keyboard.press("ArrowUp");
      await focusIs("edit-first");
      await page.keyboard.press("Escape");
      await menu.waitFor({ state: "detached" });
      await focusIs("menu-context");
      assert.equal(await root.count(), 1);
      assert.deepEqual(await page.evaluate(() => window.modalTest.calls), [["close", "menu"]]);
    });

    await context.test("Tab leaves the owned editing menu through its origin without closing the dialog", async () => {
      await openRoot();
      await openMenu();
      await page.keyboard.press("ArrowDown");
      await focusIs("edit-first");
      await page.keyboard.press("Tab");
      await page.getByRole("menu").waitFor({ state: "detached" });
      await focusIs("menu-context");
      assert.equal(await root.count(), 1);
      assert.deepEqual(await page.evaluate(() => window.modalTest.calls), [["close", "menu"]]);
    });

    await context.test("Escape from the editing origin closes only its menu before the dialog", async () => {
      await openRoot();
      await openMenu();
      await focusIs("menu-context");
      await page.keyboard.press("Escape");
      await page.getByRole("menu").waitFor({ state: "detached" });
      await focusIs("menu-context");
      assert.equal(await root.count(), 1);
      assert.deepEqual(await page.evaluate(() => window.modalTest.calls), [["close", "menu"]]);
      await page.keyboard.press("Escape");
      await root.waitFor({ state: "detached" });
      await focusIs("open-root");
      assert.deepEqual(await page.evaluate(() => window.modalTest.calls), [["close", "menu"], ["close", "root"]]);
    });

    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
