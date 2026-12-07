import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

test("type picker keyboard navigation, filtering and selection keep one owner", { timeout: 60000 }, async (context) => {
  const require = createRequire(import.meta.url);
  let chromium;
  try {
    chromium = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright")).chromium;
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error;
    try {
      chromium = require("playwright").chromium;
    } catch (missing) {
      if (missing.code !== "MODULE_NOT_FOUND") throw missing;
      context.skip("Playwright is unavailable; install it externally or set PLAYWRIGHT_MODULE_PATH for interaction checks");
      return;
    }
  }

  const cacheDir = await mkdtemp(join(tmpdir(), "psd-manager-type-picker-"));
  const entryId = "\0type-picker-test";
  const source = [
    'import { createClassComponent } from "svelte/legacy";',
    'import Fixture from "/tests/fixtures/TypePickerFixture.svelte";',
    'import "/src/styles/tokens.css";',
    'import "/src/styles/dialogs.css";',
    'import "/src/styles/themes.css";',
    'const serverType = { uuid: "server", label: "服务器", iconText: "服", color: "blue" };',
    'const routerType = { uuid: "router", label: "路由器", iconText: "路", color: "green" };',
    "const calls = [];",
    "let props = { selectedValue: serverType.label,",
    '  options: [serverType, routerType], scope: "device", optionsId: "device-type-options", open: false,',
    '  onToggle: (scope) => calls.push(["toggle", scope]),',
    '  onSelect: (value) => calls.push(["select", value]),',
    '  close: () => calls.push(["close"]),',
    "};",
    "function update(patch) { props = { ...props, ...patch }; component.$set(patch); }",
    'const component = createClassComponent({ component: Fixture, target: document.getElementById("picker-root"), props });',
    'window.addEventListener("keydown", event => { if (event.key === "Escape" && !event.defaultPrevented) calls.push(["globalEscape"]); });',
    "window.pickerTest = { update, calls, destroy: () => component.$destroy() };",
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
        name: "type-picker-test",
        resolveId: id => id === entryId ? entryId : undefined,
        load: id => id === entryId ? source : undefined,
        configureServer(instance) {
          instance.middlewares.use((request, response, next) => {
            if (request.url !== "/type-picker-test") return next();
            response.setHeader("Content-Type", "text/html; charset=utf-8");
            response.end('<div id="picker-root" style="width:320px"></div><button id="after">后续操作</button><script type="module" src="/@id/__x00__type-picker-test"></script>');
          });
        },
      }],
    });
    await server.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(server.resolvedUrls.local[0] + "type-picker-test");
    await page.waitForFunction(() => Boolean(window.pickerTest)).catch(error => { throw new Error(errors.join("\n") || error.message); });
    const trigger = page.getByRole("button", { name: "设备类型", exact: true });
    const search = page.getByRole("combobox", { name: "搜索设备类型" });
    assert.equal(await search.evaluate(element => getComputedStyle(element).fontSize), "14px");
    for (const theme of ["light", "dark", "system"]) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      await search.focus();
      assert.deepEqual(await search.evaluate(element => {
        const style = getComputedStyle(element);
        return [style.borderTopWidth, style.boxShadow, style.backgroundColor, style.minHeight];
      }), ["0px", "none", "rgba(0, 0, 0, 0)", "0px"]);
    }
    await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
    await search.press("ArrowDown");
    await page.getByRole("listbox", { name: "设备类型" }).waitFor();
    assert.equal(await page.getByRole("listbox").getAttribute("id"), "device-type-options");
    assert.equal(await page.getByRole("option").count(), 2);
    assert.equal(await page.getByRole("option", { name: /服务器/ }).getAttribute("aria-selected"), "true");
    assert.equal(await page.getByRole("listbox").evaluate(element => element.closest(".modal") === null), true);
    assert.equal(await search.evaluate(element => element === document.activeElement), true);
    await search.press("End");
    assert.equal(await search.getAttribute("aria-activedescendant"), await page.getByRole("option", { name: /路由器/ }).getAttribute("id"));
    await search.press("Home");
    assert.equal(await search.getAttribute("aria-activedescendant"), await page.getByRole("option", { name: /服务器/ }).getAttribute("id"));
    await search.press("End");
    await search.press("Enter");
    assert.deepEqual(await page.evaluate(() => window.pickerTest.calls.filter(([name]) => name === "select")), [["select", "路由器"]]);
    assert.deepEqual(await page.evaluate(() => window.pickerTest.calls.filter(([name]) => name === "toggle")), [["toggle", "device"]]);
    assert.equal(await trigger.getAttribute("aria-expanded"), "false");
    await search.press("ArrowDown");
    await search.press("Escape");
    assert.equal(await search.evaluate(element => element === document.activeElement), true);
    assert.equal(await trigger.getAttribute("aria-expanded"), "false");
    await trigger.locator("svg").click();
    await search.fill("路由");
    assert.equal(await page.getByRole("option").count(), 1);
    assert.equal(await page.locator("#picker-search").innerText(), "路由");
    await page.getByRole("button", { name: "清空输入" }).click();
    assert.equal(await search.inputValue(), "");
    assert.equal(await page.getByRole("option").count(), 2);
    assert.equal(await search.evaluate(element => element === document.activeElement), true);
    await search.fill("不匹配");
    assert.equal(await page.getByRole("option").count(), 0);
    assert.match(await page.getByRole("listbox").innerText(), /没有匹配的设备类型/);
    await search.press("Tab");
    assert.equal(await trigger.getAttribute("aria-expanded"), "false");
    await page.evaluate(() => window.pickerTest.update({
      open: true,
      search: "",
      showCount: true,
      options: [
        { uuid: "server", label: "服务器", iconText: "服", color: "blue", count: 0 },
        { uuid: "router", label: "路由器", iconText: "路", color: "green", count: 3 },
      ],
    }));
    assert.match(await page.getByRole("listbox").innerText(), /0 台设备/);
    assert.match(await page.getByRole("listbox").innerText(), /3 台设备/);
    const anchorBounds = await page.locator(".type-combo-trigger").boundingBox();
    const menuBounds = await page.getByRole("listbox").boundingBox();
    assert.ok(Math.abs(anchorBounds.width - menuBounds.width) < 2);
    await page.getByRole("heading", { name: "类型候选回归" }).click();
    await page.waitForFunction(() => document.querySelector('[role="combobox"]').getAttribute("aria-expanded") === "false");
    assert.equal(await search.getAttribute("aria-expanded"), "false");
    await page.evaluate(() => window.pickerTest.update({ acceptChanges: false, selectedValue: "服务器", open: true }));
    await page.getByRole("option", { name: /路由器/ }).click();
    assert.equal(await search.inputValue(), "服务器");
    await trigger.locator("svg").click();
    assert.equal(await page.getByRole("option", { name: /服务器/ }).getAttribute("aria-selected"), "true");
    assert.notEqual(await page.getByRole("option", { name: /路由器/ }).getAttribute("aria-selected"), "true");
    await search.press("Escape");
    await page.evaluate(() => window.pickerTest.update({
      acceptChanges: true, flushSelection: true, selectedValue: "服务器", open: true,
    }));
    await page.getByRole("option", { name: /路由器/ }).click();
    await page.waitForFunction(() => document.querySelector('[role="combobox"]').getAttribute("aria-expanded") === "false");
    await page.evaluate(() => window.pickerTest.update({ open: true }));
    await page.getByRole("listbox").waitFor();
    const toggleCountBeforeEscape = await page.evaluate(() => window.pickerTest.calls.filter(([name]) => name === "toggle").length);
    await search.press("Escape");
    await page.waitForFunction(() => document.querySelector('[role="combobox"]').getAttribute("aria-expanded") === "false");
    assert.equal(await page.evaluate(() => window.pickerTest.calls.filter(([name]) => name === "toggle").length), toggleCountBeforeEscape + 1);
    await page.evaluate(() => window.pickerTest.update({
      acceptChanges: true,
      flushSelection: false,
      open: true,
      selectedValue: "类型 0",
      options: Array.from({ length: 30 }, (_, index) => ({ uuid: "type-" + index, label: "类型 " + index, iconText: "类", color: "blue" })),
    }));
    await search.press("End");
    await page.waitForFunction(() => {
      const viewport = document.querySelector(".type-combo-list");
      const highlighted = document.querySelector(".type-combo-option[data-highlighted]");
      if (!viewport || !highlighted) return false;
      const bounds = viewport.getBoundingClientRect();
      const item = highlighted.getBoundingClientRect();
      return highlighted.getAttribute("data-value") === "类型 29" && viewport.scrollTop > 0
        && item.top >= bounds.top && item.bottom <= bounds.bottom + 1;
    });
    await page.evaluate(() => window.pickerTest.destroy());
    assert.equal(await page.getByRole("listbox").count(), 0);
    assert.equal(await page.getByRole("dialog").count(), 0);
    assert.deepEqual(await page.evaluate(() => window.pickerTest.calls.filter(([name]) => name === "close" || name === "globalEscape")), []);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
