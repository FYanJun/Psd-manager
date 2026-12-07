import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { after } from "node:test";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

const ssrServer = await createServer({
  configFile: false, plugins: [svelte()], server: { middlewareMode: true }, appType: "custom",
  ssr: { noExternal: ["bits-ui", "svelte-toolbelt", "runed", "svelte", "@tabler/icons-svelte"] },
});
after(() => ssrServer.close());
const { render } = await ssrServer.ssrLoadModule("svelte/server");
const { default: MenuItem } = await ssrServer.ssrLoadModule("/tests/fixtures/MenuItemFixture.svelte");

function renderItem(props = {}) {
  return render(MenuItem, {
    props: { label: "编辑设备", onSelect: () => {}, ...props },
  }).body;
}

test("ordinary items keep one native button, icon, label and menuitem role", () => {
  const html = renderItem();
  assert.equal([...html.matchAll(/<button\b/g)].length, 1);
  assert.match(html, /class="menu-item"/);
  assert.match(html, /role="menuitem"/);
  assert.doesNotMatch(html, /aria-checked| disabled=|data-tooltip|danger-menu-item|class="[^"]*selected/);
  assert.match(html, /<svg[^>]*width="16"[^>]*height="16"/);
  assert.match(html, /<span>编辑设备<\/span>/);
});

for (const checked of [false, true]) {
  test("radio items expose checked=" + checked + " and the matching selected class", () => {
    const html = renderItem({ checked });
    assert.match(html, /role="menuitemradio"/);
    assert.match(html, new RegExp('aria-checked="' + checked + '"'));
    assert.equal(/class="[^"]*\bselected\b/.test(html), checked);
    assert.equal(/class="[^"]*\bmenu-item-check\b/.test(html), checked);
    if (checked) assert.match(html, /<svg[^>]*class="[^"]*menu-item-check[^>]*aria-hidden="true"/);
  });
}

test("disabled and danger states coexist with the original tooltip", () => {
  const html = renderItem({ disabled: true, danger: true, tooltip: "请先选择设备" });
  assert.ok(html.includes('disabled=""'));
  assert.match(html, /class="[^"]*\bdanger-menu-item\b/);
  assert.match(html, /data-tooltip="请先选择设备"/);
  assert.match(html, /role="menuitem"/);
});

test("labels and tooltips are escaped as text and attributes", () => {
  const html = renderItem({ label: "<账号>", tooltip: '"账号" <提示>' });
  assert.ok(html.includes("<span>&lt;账号></span>"));
  assert.ok(html.includes('data-tooltip="&quot;账号&quot; &lt;提示>"'));
});

test("rendering does not select an item", () => {
  let calls = 0;
  renderItem({ onSelect: () => calls++ });
  renderItem({ checked: false, onSelect: () => calls++ });
  renderItem({ disabled: true, onSelect: () => calls++ });
  assert.equal(calls, 0);
});

test("a browser click or keyboard activation selects once; disabled buttons do not select", {
  timeout: 60000,
}, async () => {
  const require = createRequire(import.meta.url);
  let playwright;
  if (process.env.PLAYWRIGHT_MODULE_PATH) {
    playwright = require(process.env.PLAYWRIGHT_MODULE_PATH);
  } else try {
    playwright = require("playwright");
  } catch (error) {
    if (error?.code !== "MODULE_NOT_FOUND") throw error;
    const bundledPath = join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright");
    playwright = require(bundledPath);
  }
  const { chromium } = playwright;
  const cacheDir = await mkdtemp(join(tmpdir(), "psd-manager-menu-item-"));
  const virtualId = "\0menu-item-test";
  const fixture = [
    'import { mount, unmount, flushSync } from "svelte";',
    'import MenuItem from "/tests/fixtures/MenuItemFixture.svelte";',
    "let component;",
    "let calls = 0;",
    "window.menuTest = {",
    "  async show(props = {}) {",
    "    if (component) await unmount(component);",
    "    calls = 0;",
    '    component = mount(MenuItem, { target: document.getElementById("menu-root"),',
    '      props: { label: "编辑设备", onSelect: () => calls++, ...props } });',
    "    flushSync();",
    "  },",
    "  count: () => calls,",
    "};",
    "await window.menuTest.show();",
  ].join("\n");
  let server;
  let browser;
  try {
    server = await createServer({
      configFile: false,
      root: fileURLToPath(new URL("..", import.meta.url)),
      cacheDir,
      logLevel: "error",
      appType: "custom",
      server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
      optimizeDeps: { noDiscovery: true, include: [] },
      plugins: [
        svelte(),
        {
          name: "menu-item-test",
          resolveId: id => id === virtualId ? virtualId : undefined,
          load: id => id === virtualId ? fixture : undefined,
          configureServer(viteServer) {
            viteServer.middlewares.use((request, response, next) => {
              if (request.url !== "/menu-item-test") return next();
              response.setHeader("Content-Type", "text/html; charset=utf-8");
              response.end('<div id="menu-root"></div><script type="module" src="/@id/__x00__menu-item-test"></script>');
            });
          },
        },
      ],
    });
    await server.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(server.resolvedUrls.local[0] + "menu-item-test");
    await page.waitForFunction(() => window.menuTest && document.querySelector("button"));
    await page.getByRole("menuitem").click();
    assert.equal(await page.evaluate(() => window.menuTest.count()), 1);
    await page.getByRole("menuitem").press("Enter");
    assert.equal(await page.evaluate(() => window.menuTest.count()), 2);
    await page.getByRole("menuitem").press("Space");
    assert.equal(await page.evaluate(() => window.menuTest.count()), 3);
    await page.evaluate(() => window.menuTest.show({ checked: false }));
    await page.locator("button svg").click();
    assert.equal(await page.evaluate(() => window.menuTest.count()), 1);
    assert.equal(await page.getByRole("menuitemradio").getAttribute("aria-checked"), "false");
    await page.evaluate(() => window.menuTest.show({ disabled: true }));
    assert.equal(await page.getByRole("menuitem").isDisabled(), true);
    await page.getByRole("menuitem").evaluate(button => button.click());
    assert.equal(await page.evaluate(() => window.menuTest.count()), 0);
    assert.deepEqual(errors, []);
  } finally {
    try {
      if (browser) await browser.close();
    } finally {
      try {
        if (server) await server.close();
      } finally {
        await rm(cacheDir, { recursive: true, force: true });
      }
    }
  }
});
