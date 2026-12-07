import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
const luminance = color => color.match(/[\d.]+/g).slice(0, 3).map(Number).map(x => x / 255)
  .map(x => x <= 0.04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)
  .reduce((sum, x, i) => sum + x * [.2126, .7152, .0722][i], 0);
const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + .05) / (Math.min(luminance(a), luminance(b)) + .05);

test("empty editable fields retain a visible boundary in dark dialogs and preserve light styling", { timeout: 90000 }, async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), "psd-field-visibility-"));
  const entry = "\0editable-field-test";
  const server = await createServer({ configFile: false, cacheDir, appType: "custom", logLevel: "error",
    server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [svelte(), { name: "editable-field-test", resolveId: id => id === entry ? id : undefined,
      load: id => id === entry ? `import { createClassComponent } from "svelte/legacy";
        import Fixture from "/tests/fixtures/EditableFieldFixture.svelte"; import "/src/styles.css";
        const component = createClassComponent({ component: Fixture, target: document.body });
        window.fieldFixture = mode => component.$set({mode});` : undefined,
      configureServer(instance) { instance.middlewares.use((req, res, next) => {
        if (req.url !== "/field-test") return next();
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end('<script type="module" src="/@id/__x00__editable-field-test"></script>');
      }); },
    }],
  });
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
  let browser;
  try {
    await server.listen(); browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 906, height: 720 }, reducedMotion: "reduce", colorScheme: "dark" });
    const read = element => {
      const style = getComputedStyle(element);
      const surface = element.closest(".clearable-input-field, .clearable-textarea") || element;
      const modal = getComputedStyle(element.closest(".modal"));
      return { border: style.borderTopColor, width: style.borderTopWidth, background: getComputedStyle(surface).backgroundColor,
        modal: modal.backgroundColor, shadow: style.boxShadow, value: element.value };
    };
    for (const theme of ["dark", "system", "light"]) {
      await page.goto(server.resolvedUrls.local[0] + "field-test");
      await page.waitForFunction(() => Boolean(window.fieldFixture));
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; document.activeElement?.blur(); }, theme);
      for (const mode of ["password", "device"]) {
        await page.evaluate(mode => window.fieldFixture(mode), mode);
        const fields = page.locator('.form-grid input:not([role="combobox"]), .form-grid textarea');
        await fields.first().waitFor();
        await page.evaluate(() => document.activeElement?.blur());
        const colors = await Promise.all((await fields.all()).map(field => field.evaluate(read)));
        for (const state of colors) {
          assert.equal(state.width, "1px");
          if (theme === "light") {
            assert.equal(state.background, "rgb(237, 241, 245)");
            assert.equal(state.border, "rgba(0, 0, 0, 0)", "preserve existing light field boundaries");
          } else {
            assert.notEqual(state.background, state.modal, "editable surface must differ from the modal");
            assert.ok(contrast(state.border, state.modal) >= 3, `boundary on modal: ${state.border} / ${state.modal}`);
            assert.ok(contrast(state.border, state.background) >= 3, "boundary contrasts with field fill");
          }
        }
        if (theme !== "light") {
          const input = fields.first();
          const idle = await input.evaluate(read);
          await input.hover(); const hover = await input.evaluate(read);
          assert.notEqual(hover.border, idle.border, "hover strengthens the boundary");
          await input.focus(); const focus = await input.evaluate(read);
          assert.ok(focus.shadow !== "none", "focus remains visible");
          assert.ok(contrast(focus.border, focus.background) >= 3);
          await input.fill("example-value");
          assert.equal(await input.inputValue(), "example-value");
          if (mode === "password") {
            await page.getByRole("button", { name: "显示密码", exact: true }).click();
            assert.equal(await input.getAttribute("type"), "text");
          }
          await input.fill(""); await input.blur();
          if (process.env.FIELD_VISIBILITY_SCREENSHOTS) {
            await page.locator(".modal-header h2").click();
            await mkdir(process.env.FIELD_VISIBILITY_SCREENSHOTS, { recursive: true });
            await page.screenshot({ path: join(process.env.FIELD_VISIBILITY_SCREENSHOTS, `${theme}-${mode}.png`), animations: "disabled" });
          }
        }
      }
    }
  } finally { await browser?.close(); await server.close(); await rm(cacheDir, { recursive: true, force: true }); }
});
