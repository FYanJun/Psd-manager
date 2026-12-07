import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

test("Bits UI migration preserves business menus, account tabs and import/export choices", { timeout: 60000 }, async (context) => {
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
      context.skip("Playwright is unavailable; set PLAYWRIGHT_MODULE_PATH for interaction checks");
      return;
    }
  }

  const cacheDir = await mkdtemp(join(tmpdir(), "psd-manager-bits-migration-"));
  const entryId = "\0bits-migration-test";
  const source = [
    'import { createClassComponent } from "svelte/legacy";',
    'import Fixture from "/tests/fixtures/BitsMigrationFixture.svelte";',
    'import "/src/styles/tokens.css";',
    'import "/src/styles/themes.css";',
    'import "/src/styles/dialogs.css";',
    'import "/src/styles/device-detail.css";',
    'const calls = [];',
    'const component = createClassComponent({ component: Fixture, target: document.body, props: { record: (...args) => calls.push(args) } });',
    'window.selectTest = { calls, update: patch => component.$set(patch), destroy: () => component.$destroy() };',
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
        name: "bits-migration-test",
        resolveId: id => id === entryId ? entryId : undefined,
        load: id => id === entryId ? source : undefined,
        configureServer(instance) {
          instance.middlewares.use((request, response, next) => {
            if (request.url !== "/bits-migration-test") return next();
            response.setHeader("Content-Type", "text/html; charset=utf-8");
            response.end('<style>* { box-sizing: border-box; }</style><script type="module" src="/@id/__x00__bits-migration-test"></script>');
          });
        },
      }],
    });
    await server.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 1024, height: 720 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(server.resolvedUrls.local[0] + "bits-migration-test");
    await page.waitForFunction(() => Boolean(window.selectTest));
    const origin = page.locator("#menu-origin");
    await origin.click();
    const menu = page.getByRole("menu", { name: "操作菜单" });
    await menu.waitFor();
    const edit = page.getByRole("menuitem", { name: "编辑设备信息" });
    await page.waitForFunction(() => document.activeElement?.textContent?.includes("编辑设备信息"));
    await edit.press("End");
    await page.getByRole("menuitem", { name: "设备排序" }).press("Enter");
    await page.getByRole("menuitemradio", { name: "按设备名称" }).waitFor();
    await page.getByRole("menuitemradio", { name: "按设备名称" }).click();
    await menu.waitFor({ state: "hidden" });
    assert.deepEqual(await page.evaluate(() => window.selectTest.calls), [["sort", "nameAsc"]]);
    await page.waitForFunction(() => document.activeElement?.id === "menu-origin");
    await origin.click();
    await menu.waitFor();
    await page.getByRole("menuitem", { name: "复制设备信息" }).press("Enter");
    await menu.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.id === "menu-origin");

    await origin.click();
    await menu.waitFor();
    await page.getByRole("menuitem", { name: "编辑设备信息" }).press("Escape");
    await menu.waitFor({ state: "hidden" });
    assert.equal(await origin.evaluate(element => element === document.activeElement), true);
    await origin.click();
    await menu.waitFor();
    await page.getByRole("menuitem", { name: "编辑设备信息" }).press("Tab");
    await menu.waitFor({ state: "hidden" });
    assert.equal(await origin.evaluate(element => element === document.activeElement), true);
    await origin.click();
    await menu.waitFor();
    await page.locator("#outside").click();
    await menu.waitFor({ state: "hidden" });
    assert.equal(await page.locator("#outside").evaluate(element => element === document.activeElement), true);
    await page.locator("#context-region").click({ button: "right", position: { x: 80, y: 40 } });
    await menu.waitFor();
    await page.locator("#context-region").click({ button: "right", position: { x: 380, y: 10 } });
    await menu.waitFor();
    await page.getByRole("menuitem", { name: "复制设备信息" }).click();
    await menu.waitFor({ state: "hidden" });
    assert.deepEqual(await page.evaluate(() => window.selectTest.calls), [["sort", "nameAsc"], ["copy"], ["copy"]]);

    await page.evaluate(() => window.selectTest.update({ mode: "tabs" }));
    const alpha = page.getByRole("tab", { name: /alpha/ });
    const beta = page.getByRole("tab", { name: /beta/ });
    const panel = page.getByRole("tabpanel", { name: /beta/ });
    await alpha.waitFor();
    assert.equal(await alpha.getAttribute("aria-selected"), "true");
    await alpha.press("ArrowDown");
    await page.waitForFunction(() => document.querySelector("#account-tab-2")?.getAttribute("aria-selected") === "true");
    assert.equal(await beta.evaluate(element => element === document.activeElement), true);
    assert.equal(await alpha.getAttribute("aria-selected"), "false");
    assert.equal(await beta.getAttribute("aria-selected"), "true");
    await panel.waitFor();
    assert.equal(await beta.getAttribute("aria-controls"), await panel.getAttribute("id"));
    assert.equal(await panel.getAttribute("aria-labelledby"), await beta.getAttribute("id"));
    assert.deepEqual(await page.evaluate(() => window.selectTest.calls.filter(([name]) => name === "account")), [["account", "2"]]);
    const alphaCheckbox = page.getByRole("checkbox", { name: "选择账号 alpha", exact: true });
    assert.equal(await alphaCheckbox.evaluate(element => element.tagName), "BUTTON");
    await alphaCheckbox.click();
    assert.equal(await alphaCheckbox.isChecked(), true);
    assert.equal(await beta.getAttribute("aria-selected"), "true");
    assert.equal(await alpha.getAttribute("aria-selected"), "false");
    assert.deepEqual(await page.evaluate(() => window.selectTest.calls.filter(([name]) => name === "account")), [["account", "2"]]);
    assert.deepEqual(await page.evaluate(() => window.selectTest.calls.filter(([name]) => name === "batch")), [["batch", 1]]);
    await alphaCheckbox.press("Space");
    assert.equal(await alphaCheckbox.isChecked(), false);
    assert.equal(await beta.getAttribute("aria-selected"), "true");
    assert.deepEqual(await page.evaluate(() => window.selectTest.calls.filter(([name]) => name === "batch")), [["batch", 1], ["batch", 1]]);
    await page.getByRole("button", { name: "全选账号", exact: true }).click();
    assert.equal(await alphaCheckbox.isChecked(), true);
    assert.equal(await page.getByRole("checkbox", { name: "选择账号 beta", exact: true }).isChecked(), true);
    await page.getByRole("button", { name: "清空选择", exact: true }).click();
    assert.equal(await alphaCheckbox.isChecked(), false);
    assert.equal(await page.getByRole("checkbox", { name: "选择账号 beta", exact: true }).isChecked(), false);
    assert.equal(await beta.getAttribute("aria-selected"), "true");
    await beta.press("Home");
    await page.waitForFunction(() => document.querySelector("#account-tab-1")?.getAttribute("aria-selected") === "true");
    assert.equal(await alpha.evaluate(element => element === document.activeElement), true);
    assert.equal(await beta.getAttribute("aria-selected"), "false");
    const alphaPanel = page.getByRole("tabpanel", { name: /alpha/ });
    await alphaPanel.waitFor();
    assert.equal(await alpha.getAttribute("aria-controls"), await alphaPanel.getAttribute("id"));
    assert.equal(await alphaPanel.getAttribute("aria-labelledby"), await alpha.getAttribute("id"));
    assert.deepEqual(await page.evaluate(() => window.selectTest.calls.filter(([name]) => name === "account")), [["account", "2"], ["account", "1"]]);

    for (const theme of ["light", "dark"]) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      const backgrounds = () => page.locator(".account-row").evaluateAll(rows => rows.map(row => getComputedStyle(row).backgroundColor));
      const initial = await backgrounds();
      assert.notEqual(initial[1], initial[2], `${theme}: alternating unselected rows`);
      assert.notEqual(initial[0], initial[1], `${theme}: selection differs from stripe`);
      await beta.click();
      const switched = await backgrounds();
      assert.equal(switched[1], initial[0], `${theme}: even row retains selected background`);
      assert.equal(switched[0], switched[2], `${theme}: odd rows share base background`);
      await alpha.click();
      assert.deepEqual(await backgrounds(), initial, `${theme}: stripes return after deselection`);
    }

    await page.evaluate(() => window.selectTest.update({ mode: "import" }));
    const replace = page.getByRole("radio", { name: /全部覆盖/ });
    assert.equal(await page.getByRole("radiogroup").getAttribute("data-orientation"), "horizontal");
    await page.getByRole("radio", { name: /仅新增/ }).press("ArrowRight");
    assert.equal(await replace.getAttribute("aria-checked"), "true");
    await replace.click();
    assert.deepEqual(await page.evaluate(() => window.selectTest.calls.filter(([name]) => name === "import")), [["import", "replace"]]);
    await page.evaluate(() => window.selectTest.update({ mode: "export" }));
    await page.getByRole("radio", { name: /JSON/ }).press("ArrowRight");
    assert.equal(await page.getByRole("radio", { name: "YAML", exact: true }).getAttribute("aria-checked"), "true");
    assert.equal(await page.getByText("Excel 仅导出「设备账号」工作表", { exact: false }).count(), 0);
    await page.getByRole("radio", { name: "YAML", exact: true }).press("ArrowRight");
    assert.equal(await page.getByRole("radio", { name: "Excel（XLSX）", exact: true }).getAttribute("aria-checked"), "true");
    assert.equal(await page.getByText("Excel 仅导出「设备账号」工作表", { exact: false }).isVisible(), true);
    await page.getByRole("button", { name: "导出配置", exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.selectTest.calls.filter(([name]) => name === "export")), [["export", "xlsx"]]);
    await page.evaluate(() => window.selectTest.update({ mode: "history" }));
    const historyValues = page.locator(".history-password-pair strong");
    await historyValues.first().waitFor();
    assert.equal(await historyValues.count(), 2);
    assert.equal(await historyValues.first().getAttribute("data-value-tooltip"), null);
    assert.equal(await historyValues.nth(1).getAttribute("data-value-tooltip"), null);
    await historyValues.first().hover();
    assert.equal(await page.getByRole("tooltip").count(), 0);
    await page.getByRole("button", { name: "显示旧密码", exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll(".history-password-pair strong")].every(element => Boolean(element.dataset.valueTooltip)));
    await historyValues.first().hover();
    await page.getByRole("tooltip").waitFor();
    assert.equal((await page.getByRole("tooltip").textContent()).trim(), "Old-History-Password-0123456789");
    await historyValues.nth(1).hover();
    await page.waitForFunction(() => document.querySelector('[role="tooltip"]')?.textContent?.trim() === "New-History-Password-9876543210");
    await page.evaluate(() => window.selectTest.update({ historyRevealed: false }));
    await page.waitForFunction(() => !document.querySelector(".history-password-pair [data-value-tooltip]"));
    await page.getByRole("tooltip").waitFor({ state: "hidden" });
    assert.equal(await page.locator(".history-password-pair").textContent().then(text => text.includes("History-Password")), false);
    await page.setViewportSize({ width: 1600, height: 720 });
    await page.evaluate(() => window.selectTest.update({ historyRevealed: true, historyWidth: 1200 }));
    await page.waitForFunction(() => [...document.querySelectorAll(".history-password-pair strong")].every(element => element.scrollWidth <= element.clientWidth && !element.hasAttribute("data-value-tooltip")));
    assert.equal(await page.locator(".history-password-pair [data-value-tooltip]").count(), 0);
    await page.evaluate(() => window.selectTest.update({ historyWidth: 400 }));
    await page.waitForFunction(() => document.querySelectorAll(".history-password-pair [data-value-tooltip]").length === 2);
    await page.evaluate(() => window.selectTest.update({ historyPassword: "old", historyNewPassword: "new" }));
    await page.waitForFunction(() => !document.querySelector(".history-password-pair [data-value-tooltip]"));
    await historyValues.first().hover();
    assert.equal(await page.getByRole("tooltip").count(), 0);
    await page.evaluate(() => window.selectTest.update({ historyPassword: "Old-History-Password-0123456789", historyNewPassword: "" }));
    await page.waitForFunction(() => document.querySelectorAll(".history-password-pair [data-value-tooltip]").length === 1);
    await historyValues.first().hover();
    await page.getByRole("tooltip").waitFor();
    await page.evaluate(() => window.selectTest.update({ mode: "menu" }));
    await page.getByRole("tooltip").waitFor({ state: "hidden" });
    assert.equal(await page.locator(".history-password-pair").count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
