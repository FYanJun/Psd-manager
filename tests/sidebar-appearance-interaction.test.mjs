import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

const rows = [
  { uuid: "all", label: "全部设备", iconText: "全", color: "blue", count: 2468 },
  { uuid: "empty", label: "空类型", iconText: "空", color: "green", count: 0 },
  { uuid: "long-cn", label: "这是一个验证省略布局的很长中文设备类型名称", iconText: "中", color: "blue", count: 1234 },
  { uuid: "long-en", label: "LongUnbrokenEnglishDeviceTypeNameForSidebarLayout", iconText: "EN", color: "green", count: 9999 },
];

test("SidebarPane keeps navigation and responsive appearance contracts", { timeout: 90000 }, async (context) => {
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

  const cacheDir = await mkdtemp(join(tmpdir(), "psd-sidebar-appearance-"));
  const entryId = "\0sidebar-appearance-test";
  const source = [
    'import { createClassComponent } from "svelte/legacy";',
    'import Fixture from "/tests/fixtures/SidebarAppearanceFixture.svelte";',
    'import "/src/styles.css";',
    'const calls = [];',
    `const rows = ${JSON.stringify(rows)};`,
    'const component = createClassComponent({ component: Fixture, target: document.body, props: { rows, record: (...args) => calls.push(args) } });',
    'window.sidebarTest = { calls, update: patch => component.$set(patch), clear: () => { calls.length = 0; } };',
  ].join("\n");
  let server;
  let browser;
  try {
    server = await createServer({
      configFile: false, cacheDir, appType: "custom", logLevel: "error",
      server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
      optimizeDeps: { noDiscovery: true, include: [] },
      plugins: [svelte(), {
        name: "sidebar-appearance-test",
        resolveId: id => id === entryId ? entryId : undefined,
        load: id => id === entryId ? source : undefined,
        configureServer(instance) {
          instance.middlewares.use((request, response, next) => {
            if (request.url !== "/sidebar-appearance-test") return next();
            response.setHeader("Content-Type", "text/html; charset=utf-8");
            response.end('<script type="module" src="/@id/__x00__sidebar-appearance-test"></script>');
          });
        },
      }],
    });
    await server.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(server.resolvedUrls.local[0] + "sidebar-appearance-test");
    await page.waitForFunction(() => Boolean(window.sidebarTest));
    const sidebar = page.getByRole("complementary", { name: "设备类型" });
    const buttons = sidebar.locator(".device-type-row");
    const configure = async width => {
      await page.evaluate(({ width }) => {
        window.sidebarTest.update({ width });
      }, { width });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };

    await context.test("names, counts, selection and single click/context targets remain intact", async () => {
      await configure(280);
      assert.equal(await buttons.count(), rows.length);
      for (const row of rows) {
        const button = sidebar.getByRole("button", { name: `${row.label}，${row.count} 台设备`, exact: true });
        assert.equal(await button.getByText(row.label, { exact: true }).innerText(), row.label);
        assert.match(await button.innerText(), new RegExp(`\\b${row.count}\\b`));
      }
      assert.equal(await sidebar.locator('[aria-current="true"]').count(), 1);
      assert.equal(await buttons.nth(0).getAttribute("aria-current"), "true");
      await buttons.nth(2).click();
      assert.deepEqual(await page.evaluate(() => window.sidebarTest.calls), [["select", rows[2].label]]);
      assert.equal(await buttons.nth(2).getAttribute("aria-current"), "true");
      assert.equal(await sidebar.locator('[aria-current="true"]').count(), 1);
      await buttons.nth(1).getByText(rows[1].label, { exact: true }).click({ button: "right" });
      await buttons.nth(0).click({ button: "right" });
      assert.deepEqual(await page.evaluate(() => window.sidebarTest.calls), [["select", rows[2].label], ["context", rows[1].label], ["context", "全部设备"]]);
      assert.equal(await buttons.nth(2).getAttribute("aria-current"), "true");
    });

    await context.test("130px boundary preserves accessible labels, tooltip counts and icon navigation", async () => {
      for (const width of [132, 130, 129, 132]) {
        await configure(width);
        const iconOnly = width <= 130;
        for (const [index, row] of rows.entries()) {
          const button = buttons.nth(index);
          assert.equal(await button.getByText(row.label, { exact: true }).isVisible(), !iconOnly, `${width}px ${row.label}`);
          assert.equal(await button.getByText(String(row.count), { exact: true }).isVisible(), !iconOnly);
          assert.ok(await button.locator(".type-icon").isVisible());
          assert.equal(await sidebar.getByRole("button", { name: `${row.label}，${row.count} 台设备`, exact: true }).count(), 1);
          assert.equal(await button.getAttribute("data-tooltip"), `${row.label} · ${row.count} 台设备`);
        }
        await page.evaluate(() => window.sidebarTest.clear());
        await buttons.nth(3).click();
        await buttons.nth(1).click({ button: "right" });
        assert.deepEqual(await page.evaluate(() => window.sidebarTest.calls), [["select", rows[3].label], ["context", rows[1].label]]);
      }
    });

    await context.test("long names and four digit counts fit at fixed typography and spacing", async () => {
      const failures = [];
      for (const width of [132, 200, 280]) {
        await configure(width);
        for (const [index, row] of rows.entries()) {
          const result = await buttons.nth(index).evaluate((element, { label, count }) => {
            const leaves = Array.from(element.querySelectorAll("*")).filter(child => child.children.length === 0);
            const nameElement = leaves.find(child => child.textContent === label);
            const countElement = leaves.find(child => child.textContent === String(count));
            const bounds = element.getBoundingClientRect();
            const nameBounds = nameElement.getBoundingClientRect();
            const countBounds = countElement.getBoundingClientRect();
            const pane = element.closest("aside");
            const paneBounds = pane.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(countElement);
            const lines = Array.from(range.getClientRects());
            return {
              overflow: pane.scrollWidth > pane.clientWidth + 1 || element.scrollWidth > element.clientWidth + 1,
              paneWidth: pane.clientWidth,
              paneScrollWidth: pane.scrollWidth,
              rowWidth: element.clientWidth,
              rowScrollWidth: element.scrollWidth,
              overflowElements: Array.from(pane.querySelectorAll("button")).filter(child => {
                const rect = child.getBoundingClientRect();
                return rect.width > 0 && rect.right > paneBounds.right + 1;
              }).slice(0, 1).map(child => ({ class: child.getAttribute("class"), width: child.getBoundingClientRect().width, exceedsPaneBy: child.getBoundingClientRect().right - paneBounds.right })),
              contained: nameBounds.width > 0 && countBounds.width > 0
                && nameBounds.left >= bounds.left - 1 && nameBounds.right <= bounds.right + 1
                && countBounds.left >= bounds.left - 1 && countBounds.right <= bounds.right + 1
                && Math.max(nameBounds.bottom, countBounds.bottom) <= bounds.bottom + 1,
              overlap: Math.min(nameBounds.right, countBounds.right) > Math.max(nameBounds.left, countBounds.left) + 1
                && Math.min(nameBounds.bottom, countBounds.bottom) > Math.max(nameBounds.top, countBounds.top) + 1,
              countWraps: lines.some(rect => rect.top > lines[0].top + 1),
            };
          }, row);
          if (result.overflow || !result.contained || result.overlap || result.countWraps) {
            if (!failures.some(failure => failure.width === width)) {
              failures.push({ width, name: row.label, ...result });
            }
          }
        }
      }
      assert.deepEqual(failures, []);
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
