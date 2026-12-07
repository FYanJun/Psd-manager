import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

test("sensitive screens reset reveal and detail supports complete passwords and explicit history", { timeout: 120000 }, async context => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
  const cacheDir = await mkdtemp(join(tmpdir(), "psd-product-sensitive-"));
  const entryId = "\0product-sensitive-test";
  const source = [
    'import { createClassComponent } from "svelte/legacy";',
    'import Fixture from "/tests/fixtures/ProductSensitiveFixture.svelte";',
    'import "/src/styles.css";',
    'const component = createClassComponent({ component: Fixture, target: document.body });',
    'window.productSensitive = patch => component.$set(patch);',
  ].join("\n");
  const server = await createServer({
    configFile: false, cacheDir, appType: "custom", logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [svelte(), {
      name: "product-sensitive-test",
      resolveId: id => id === entryId ? entryId : undefined,
      load: id => id === entryId ? source : undefined,
      configureServer(instance) {
        instance.middlewares.use((request, response, next) => {
          if (request.url !== "/product-sensitive-test") return next();
          response.setHeader("Content-Type", "text/html; charset=utf-8");
          response.end('<script type="module" src="/@id/__x00__product-sensitive-test"></script>');
        });
      },
    }],
  });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 906, height: 720 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const load = async mode => {
      await page.goto(server.resolvedUrls.local[0] + "product-sensitive-test");
      await page.waitForFunction(() => Boolean(window.productSensitive));
      await page.evaluate(mode => window.productSensitive({ mode }), mode);
    };
    for (const mode of ["lock", "settings", "export", "recovery"]) {
      await context.test(`${mode} revealed master passwords hide when reset without discarding values`, async () => {
        await load(mode === "recovery" ? "lock" : mode);
        if (mode === "recovery") await page.getByRole("button", { name: "使用恢复文件" }).click();
        if (mode === "export") await page.getByRole("button", { name: "导出配置", exact: true }).click();
        const fields = page.locator('input[type="password"]');
        await fields.first().waitFor();
        const count = await fields.count();
        for (const field of await fields.all()) await field.fill("Fictional-secret-123!");
        for (let i = 0; i < count; i++) await page.getByRole("button", { name: "显示密码", exact: true }).first().click();
        assert.equal(await page.locator('input[type="text"]').count(), count);
        await page.evaluate(() => window.productSensitive({ revealResetToken: 1 }));
        await page.waitForFunction(expected => document.querySelectorAll('input[type="password"]').length === expected, count);
        assert.deepEqual(await fields.evaluateAll(elements => elements.map(element => element.value)), Array(count).fill("Fictional-secret-123!"));
      });
    }
    await context.test("revealed long password wraps with bounded keyboard-scrollable overflow in both themes", async () => {
      await load("detail");
      const password = page.locator(".password-value");
      assert.equal(await password.getAttribute("tabindex"), null);
      assert.equal(await password.getAttribute("role"), "textbox");
      assert.equal(await password.getAttribute("aria-readonly"), "true");
      await page.getByRole("button", { name: "显示密码", exact: true }).click();
      for (const theme of ["light", "dark"]) {
        await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
        const bounds = await password.evaluate(element => ({
          text: element.textContent, width: element.clientWidth, scrollWidth: element.scrollWidth,
          height: element.clientHeight, scrollHeight: element.scrollHeight,
          whiteSpace: getComputedStyle(element).whiteSpace, textOverflow: getComputedStyle(element).textOverflow,
          tabIndex: element.tabIndex,
        }));
        assert.equal(bounds.text, "Fictional-".repeat(90));
        assert.notEqual(bounds.whiteSpace, "nowrap");
        assert.notEqual(bounds.textOverflow, "ellipsis");
        assert.ok(bounds.scrollWidth <= bounds.width + 1, JSON.stringify(bounds));
        assert.ok(bounds.height <= 200 && bounds.scrollHeight > bounds.height, JSON.stringify(bounds));
        assert.equal(bounds.tabIndex, 0);
        assert.equal(await password.getAttribute("role"), "textbox");
        assert.equal(await password.getAttribute("aria-label"), "已显示的当前密码");
        await password.focus();
        await page.keyboard.press("End");
        await page.waitForFunction(() => document.querySelector(".password-value").scrollTop > 0);
        if (process.env.PSD_APPEARANCE_SCREENSHOTS) {
          await mkdir(process.env.PSD_APPEARANCE_SCREENSHOTS, { recursive: true });
          await page.screenshot({ path: join(process.env.PSD_APPEARANCE_SCREENSHOTS, `long-password-${theme}-906.png`) });
        }
      }
      await page.getByRole("button", { name: "隐藏密码", exact: true }).click();
      assert.equal(await password.textContent(), "••••••••••");
      assert.equal(await password.getAttribute("tabindex"), null);
      assert.equal(await password.getAttribute("role"), "textbox");
      assert.equal(await password.getAttribute("aria-readonly"), "true");
      assert.equal(await password.getAttribute("data-value-tooltip"), null);
    });
    await context.test("collapsed history is named and counted without opening it", async () => {
      await load("detail");
      const history = page.getByRole("button", { name: /密码历史.*0 条/ });
      assert.equal(await history.getAttribute("aria-expanded"), "false");
      await history.click();
      await page.getByText("暂无旧密码记录", { exact: true }).waitFor();
      assert.equal(await history.getAttribute("aria-expanded"), "true");
      for (const theme of ["light", "dark"]) {
        await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
        for (const width of [400, 860]) {
          await page.locator(".detail-pane").evaluate((element, width) => element.style.width = `${width}px`, width);
          for (const expanded of [true, false]) {
            if ((await history.getAttribute("aria-expanded")) !== String(expanded)) await history.click();
            await history.hover();
            const toggle = await history.boundingBox();
            const fields = await page.locator(".field-group").boundingBox();
            assert.ok(Math.abs(toggle.x - fields.x) <= 1 && Math.abs(toggle.width - fields.width) <= 1, JSON.stringify({ theme, width, expanded, toggle, fields }));
          }
        }
      }
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
