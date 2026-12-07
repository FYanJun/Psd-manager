import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";

const luminance = color => color.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => value / 255)
  .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
  .reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + .05) / (Math.min(luminance(a), luminance(b)) + .05);
const readBoundary = element => {
  const style = getComputedStyle(element);
  function background(node) {
    for (; node; node = node.parentElement) {
      const color = getComputedStyle(node).backgroundColor;
      if (color !== "rgba(0, 0, 0, 0)" && color !== "transparent") return color;
    }
    throw new Error("Missing opaque surface");
  }
  return { width: style.borderTopWidth, border: style.borderTopColor, fill: background(element),
    surround: background(element.parentElement), shadow: style.boxShadow, height: element.getBoundingClientRect().height };
};
const assertBoundary = (state, label) => {
  assert.equal(state.width, "1px", `${label}: outer boundary`);
  assert.notEqual(state.border, "rgba(0, 0, 0, 0)", `${label}: visible border`);
  for (const background of [state.fill, state.surround]) {
    assert.ok(contrast(state.border, background) >= 3, `${label}: ${state.border} on ${background} (${contrast(state.border, background).toFixed(2)}:1)`);
  }
};

test("dark composite controls and read-only notices retain visible outer boundaries", { timeout: 90000 }, async context => {
  const cacheDir = await mkdtemp(join(tmpdir(), "psd-dark-boundaries-"));
  const entry = "\0dark-boundary-bulk";
  const server = await createServer({ cacheDir, logLevel: "error",
    server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
    plugins: [{ name: "dark-boundary-bulk",
      resolveId: id => id === entry ? id : undefined,
      load: id => id === entry ? `import { createClassComponent } from "svelte/legacy";
        import Fixture from "/tests/fixtures/BulkPasswordFixture.svelte"; import "/src/styles.css";
        createClassComponent({ component: Fixture, target: document.body, props: { record() {} } });
        window.boundaryBulkReady = true;` : undefined,
      configureServer(instance) { instance.middlewares.use((req, res, next) => {
        if (req.url !== "/boundary-bulk") return next();
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end('<script type="module" src="/@id/__x00__dark-boundary-bulk"></script>');
      }); },
    }],
  });
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
  let browser;
  try {
    await server.listen(); browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 906, height: 720 }, reducedMotion: "reduce", colorScheme: "dark" });
    page.setDefaultTimeout(6000);
    const theme = async value => page.evaluate(value => { document.documentElement.dataset.theme = value; document.activeElement?.blur(); }, value);
    const capture = async name => {
      if (!process.env.DARK_BOUNDARY_SCREENSHOTS) return;
      await mkdir(process.env.DARK_BOUNDARY_SCREENSHOTS, { recursive: true });
      await page.screenshot({ path: join(process.env.DARK_BOUNDARY_SCREENSHOTS, name + ".png"), animations: "disabled" });
    };

    await context.test("actual search and number stepper keep one visible outer boundary", async () => {
      for (const appearance of ["dark", "system", "light"]) {
        await page.goto(server.resolvedUrls.local[0]);
        await page.getByRole("button", { name: "设置", exact: true }).waitFor();
        await theme(appearance);
        const search = page.locator(".search-box");
        if (appearance !== "light") assertBoundary(await search.evaluate(readBoundary), `${appearance} search`);
        else assert.equal((await search.evaluate(readBoundary)).border, "rgb(216, 223, 232)");
        await search.locator("input").focus();
        assert.notEqual((await search.evaluate(readBoundary)).shadow, "none", "search focus remains visible");
        await page.getByRole("button", { name: "密码生成器", exact: true }).click();
        const drawer = page.getByRole("dialog", { name: "密码生成器", exact: true });
        await drawer.waitFor();
        const steppers = drawer.locator(".number-stepper");
        assert.ok(await steppers.count() >= 3);
        for (const stepper of await steppers.all()) {
          const state = await stepper.evaluate(readBoundary);
          assert.equal(state.height, 34, "stepper keeps its existing height");
          if (appearance !== "light") assertBoundary(state, `${appearance} stepper`);
          else assert.equal(state.width, "0px", "light stepper keeps its borderless appearance");
          const input = stepper.locator("input");
          const inner = await input.evaluate(element => ({ width: getComputedStyle(element).borderTopWidth, background: getComputedStyle(element).backgroundColor }));
          assert.deepEqual(inner, { width: "0px", background: "rgba(0, 0, 0, 0)" }, "inner input must not add a second box");
        }
        await steppers.first().locator("input").focus();
        assert.notEqual(await steppers.first().locator("input").evaluate(element => getComputedStyle(element).boxShadow), "none");
        await page.setViewportSize({ width: 1440, height: 900 });
        if (appearance !== "light") {
          await steppers.first().locator("input").blur();
          assertBoundary(await steppers.first().evaluate(readBoundary), `${appearance} wide stepper`);
          await capture(`${appearance}-generator`);
        }
        await page.setViewportSize({ width: 906, height: 720 });
      }
    });

    await context.test("actual bulk control and unchecked boxes remain visible on default and hovered rows", async () => {
      for (const appearance of ["dark", "system", "light"]) {
        await page.goto(server.resolvedUrls.local[0] + "boundary-bulk");
        await page.waitForFunction(() => window.boundaryBulkReady);
        await theme(appearance);
        const control = page.locator(".bulk-cascade-control");
        if (appearance !== "light") assertBoundary(await control.evaluate(readBoundary), `${appearance} cascade control`);
        else assert.equal((await control.evaluate(readBoundary)).border, "rgb(216, 223, 232)");
        await page.getByRole("button", { name: "选择设备或账号", exact: true }).click({ position: { x: 3, y: 3 } });
        const popup = page.getByRole("dialog", { name: "级联选择改密目标", exact: true });
        await popup.waitFor();
        const box = popup.getByRole("checkbox", { name: "选择分组 测试设备甲", exact: true });
        if (appearance !== "light") {
          assertBoundary(await box.evaluate(readBoundary), `${appearance} unchecked group`);
          await box.locator("..").hover();
          assertBoundary(await box.evaluate(readBoundary), `${appearance} unchecked group on hover`);
          await popup.getByRole("button", { name: "展开分组 测试设备甲", exact: true }).click();
          const leaf = popup.getByRole("checkbox", { name: "级联选择 测试设备甲 的 admin", exact: true });
          const mark = leaf.locator(".bulk-account-checkbox");
          assertBoundary(await mark.evaluate(readBoundary), `${appearance} unchecked account`);
          await leaf.hover();
          assertBoundary(await mark.evaluate(readBoundary), `${appearance} unchecked account on hover`);
          assert.equal(await leaf.isChecked(), false);
          await capture(`${appearance}-cascade`);
        }
        assert.equal(await box.isChecked(), false);
        await box.check();
        assert.equal(await box.isChecked(), true);
      }
    });

    await context.test("shared read-only and warning CSS retain their existing one-pixel edges", async () => {
      await page.goto(server.resolvedUrls.local[0]);
      await page.getByRole("button", { name: "设置", exact: true }).click();
      await page.getByRole("dialog").waitFor();
      // These class probes target the shared CSS override; real interactive controls are tested above.
      for (const appearance of ["dark", "system", "light"]) {
        await theme(appearance);
        const states = await page.getByRole("dialog").evaluate(modal => {
          return ["readonly-field", "type-readonly-value", "export-config-note"].map(className => {
            const wrapper = document.createElement("div"); wrapper.className = className;
            wrapper.textContent = "Boundary CSS probe";
            const target = className === "readonly-field" ? wrapper.appendChild(document.createElement("strong")) : wrapper;
            modal.appendChild(wrapper);
            const style = getComputedStyle(target);
            const swatch = document.createElement("span"); swatch.style.color = "var(--warning-border)";
            modal.appendChild(swatch);
            const state = { className, border: style.borderTopColor, width: style.borderTopWidth, warningBorder: getComputedStyle(swatch).color };
            swatch.remove(); wrapper.remove(); return state;
          });
        });
        for (const state of states) {
          assert.equal(state.width, "1px", `${state.className}: preserve original edge width`);
          if (appearance === "light") assert.equal(state.border, "rgba(0, 0, 0, 0)");
          else {
            assert.notEqual(state.border, "rgba(0, 0, 0, 0)", `${appearance} ${state.className}: visible edge`);
            if (state.className === "export-config-note") assert.equal(state.border, state.warningBorder, "warning edge keeps its semantic color");
          }
        }
      }
    });
  } finally { await browser?.close(); await server.close(); await rm(cacheDir, { recursive: true, force: true }); }
});
