import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

test("compact action targets extend into shared gutters without overlap or edge overflow", { timeout: 60000 }, async context => {
  const require = createRequire(import.meta.url);
  let chromium;
  try {
    chromium = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright")).chromium;
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error;
    context.skip("Playwright unavailable; set PLAYWRIGHT_MODULE_PATH");
    return;
  }

  const cacheDir = await mkdtemp(join(tmpdir(), "psd-hit-targets-"));
  const entryId = "\0hit-targets-test";
  const source = [
    'import "./src/styles.css";',
    'const root = document.createElement("main");',
    'root.innerHTML = `<header class="topbar" style="grid-template-columns:repeat(4,40px);gap:8px;width:max-content;padding:0"><button class="icon-button topbar-tool" aria-label="first">A</button><button class="icon-button topbar-tool" aria-label="second">B</button><button class="icon-button topbar-tool" aria-label="disabled" disabled>C</button><button class="icon-button topbar-tool" aria-label="last">D</button></header><div class="pane-actions" style="gap:4px"><button class="icon-button compact-action" aria-label="pane-one">1</button><button class="icon-button compact-action" aria-label="pane-two">2</button></div><div class="toolbar-actions"><button class="icon-button compact-action" aria-label="toolbar-one">1</button><button class="icon-button compact-action" aria-label="toolbar-two">2</button></div><label class="search-box"><input aria-label="field"></label>`;',
    'document.body.append(root);',
  ].join("\n");
  let server;
  let browser;
  try {
    server = await createServer({
      configFile: false,
      root: process.cwd(),
      cacheDir,
      logLevel: "error",
      appType: "custom",
      server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
      optimizeDeps: { noDiscovery: true, include: [] },
      plugins: [svelte(), {
        name: "hit-targets-test",
        resolveId: id => id === entryId ? entryId : undefined,
        load: id => id === entryId ? source : undefined,
        configureServer(instance) {
          instance.middlewares.use((request, response, next) => {
            if (request.url !== "/hit-targets-test") return next();
            response.setHeader("Content-Type", "text/html; charset=utf-8");
            response.end('<script type="module" src="/@id/__x00__hit-targets-test"></script>');
          });
        },
      }],
    });
    await server.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 900, height: 300 } });
    await page.goto(server.resolvedUrls.local[0] + "hit-targets-test");
    await page.waitForSelector(".topbar button");

    const result = await page.evaluate(() => {
      const hitAt = (x, y) => document.elementFromPoint(x, y)?.closest("button")?.getAttribute("aria-label") ?? null;
      const geometry = selector => {
        const buttons = [...document.querySelectorAll(selector)];
        const rects = buttons.map(button => {
          const { left, right, top, bottom } = button.getBoundingClientRect();
          return { left, right, top, bottom, label: button.getAttribute("aria-label"), disabled: button.disabled };
        });
        return { buttons: rects, gutterHits: rects.slice(0, -1).map((rect, index) => {
          const next = rects[index + 1];
          const gap = next.left - rect.right;
          return { gap, leftSide: hitAt(rect.right + gap * 0.25, (rect.top + rect.bottom) / 2), rightSide: hitAt(rect.right + gap * 0.75, (rect.top + rect.bottom) / 2) };
        }), expandedTop: hitAt((rects[0].left + rects[0].right) / 2, rects[0].top - 2), expandedBottom: hitAt((rects[0].left + rects[0].right) / 2, rects[0].bottom + 2) };
      };
      const input = document.querySelector("input").getBoundingClientRect();
      const first = document.querySelector(".topbar button").getBoundingClientRect();
      return {
        topbar: geometry(".topbar button"),
        pane: geometry(".pane-actions button"),
        toolbar: geometry(".toolbar-actions button"),
        inputUntouched: document.elementFromPoint(input.left + 4, input.top + 4)?.tagName === "INPUT",
        topbarOuterHit: hitAt(first.left - 5, (first.top + first.bottom) / 2),
      };
    });

    assert.equal(result.topbar.gutterHits[0].leftSide, "first");
    assert.equal(result.topbar.gutterHits[0].rightSide, "second");
    assert.equal(result.topbar.gutterHits[1].leftSide, "second");
    assert.equal(result.topbar.gutterHits[1].rightSide, null, "disabled controls do not claim adjacent space");
    assert.equal(result.topbar.gutterHits[2].leftSide, null);
    assert.equal(result.topbar.gutterHits[2].rightSide, "last");
    assert.equal(result.topbar.gutterHits[2].leftSide, null);
    assert.equal(result.topbar.gutterHits[2].rightSide, "last");
    assert.equal(result.topbarOuterHit, null, "outer edge should not create an unowned hit region");
    assert.deepEqual(result.pane.gutterHits.map(({ leftSide, rightSide }) => [leftSide, rightSide]), [["pane-one", "pane-two"]]);
    assert.deepEqual(result.toolbar.gutterHits.map(({ leftSide, rightSide }) => [leftSide, rightSide]), [["toolbar-one", "toolbar-two"]]);
    assert.equal(result.inputUntouched, true);
  } finally {
    try { if (browser) await browser.close(); }
    finally {
      try { if (server) await server.close(); }
      finally { await rm(cacheDir, { recursive: true, force: true }); }
    }
  }
});
