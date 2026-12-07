import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

// Only the platform boundary is simulated. App, settings validation/save queue,
// SegmentedControl and window-settings-controller run their production code.
const platformMocks = {
  "@tauri-apps/api/core": `
    import { DEFAULT_APP_SETTINGS } from "/src/lib/constants.ts";
    export const isTauri = () => true;
    export async function invoke(command, args) {
      const fixture = window.themeFixture;
      fixture.commands.push(command);
      if (command === "load_app_settings") {
        fixture.settingsRequested = true;
        if (fixture.holdSettings) await new Promise(resolve => fixture.releaseSettings = resolve);
        return sessionStorage.getItem("theme-test-settings") || JSON.stringify({
          ...DEFAULT_APP_SETTINGS,
          interface: { ...DEFAULT_APP_SETTINGS.interface, theme: fixture.initialTheme },
        });
      }
      if (command === "save_app_settings") {
        fixture.saves.push(JSON.parse(args.content));
        sessionStorage.setItem("theme-test-settings", args.content);
        return args.content;
      }
      if (command === "get_vault_lock_status") return false;
      if (command === "load_secure_vault") return fixture.vault;
      if (command === "save_secure_vault") {
        fixture.vault = JSON.stringify({ ...JSON.parse(args.content), revision: args.expectedRevision + 1 });
        return fixture.vault;
      }
      if (command === "get_storage_info") return {
        installationPath: "/isolated-test/app", appDataPath: "/isolated-test/data",
        storageMode: "installed", operatingSystem: "test", applicationArch: "test",
      };
      throw new Error("Unexpected platform command in theme test: " + command);
    }
  `,
  "@tauri-apps/api/window": `
    const noopListener = async () => () => {};
    const appWindow = {
      setTheme: async theme => { window.themeFixture.nativeThemes.push(theme); },
      onResized: noopListener, onMoved: noopListener, onCloseRequested: noopListener,
    };
    export const getCurrentWindow = () => appWindow;
    export const availableMonitors = async () => [];
    export class PhysicalPosition { constructor(x, y) { this.x = x; this.y = y; } }
    export class PhysicalSize { constructor(width, height) { this.width = width; this.height = height; } }
  `,
  "@tauri-apps/api/event": "export const listen = async () => () => {};",
  "@tauri-apps/api/app": "export const getVersion = async () => 'theme-test';",
  "@tauri-apps/plugin-autostart": "export const isEnabled = async () => false; export const enable = async () => {}; export const disable = async () => {};",
  "@tauri-apps/plugin-clipboard-manager": "export const readText = async () => { throw new Error('Clipboard forbidden in theme test'); }; export const writeText = readText;",
  "@tauri-apps/plugin-dialog": "export const open = async () => { throw new Error('File dialog forbidden in theme test'); }; export const save = open;",
  "@tauri-apps/plugin-fs": "export const readTextFile = async () => { throw new Error('Filesystem forbidden in theme test'); }; export const writeTextFile = readTextFile; export const readFile = async () => { throw new Error('Filesystem forbidden in theme test'); }; export const writeFile = writeTextFile; export const stat = readTextFile;",
};

test("document-start theme initializes an existing or later HTML root and releases its observer", async () => {
  const source = await readFile(new URL("../src/theme-init.js", import.meta.url), "utf8");
  for (const preference of ["light", "dark", "system"]) {
    for (const systemDark of [false, true]) {
      for (const rootExists of [false, true]) {
        const document = { documentElement: rootExists ? { dataset: {} } : null };
        let notifyRoot;
        let observing = false;
        let disconnected = 0;
        runInNewContext(source.replaceAll("__PSD_THEME_PREFERENCE__", preference), {
          document,
          window: { matchMedia: query => {
            assert.equal(query, "(prefers-color-scheme: dark)");
            return { matches: systemDark };
          } },
          MutationObserver: class {
            constructor(callback) { notifyRoot = callback; }
            observe(target, options) {
              assert.equal(target, document);
              assert.equal(options.childList, true);
              observing = true;
            }
            disconnect() { disconnected += 1; observing = false; }
          },
        });
        if (!rootExists) {
          assert.equal(observing, true);
          notifyRoot();
          assert.equal(disconnected, 0, "keep observing until the HTML root exists");
          document.documentElement = { dataset: {} };
          notifyRoot();
          assert.equal(disconnected, 1);
        }
        assert.equal(observing, false);
        assert.equal(document.documentElement.dataset.themePreference, preference);
        assert.equal(document.documentElement.dataset.theme, preference === "system" ? systemDark ? "dark" : "light" : preference);
      }
    }
  }
});

test("App theme settings synchronize DOM, system preference and simulated native persistence", { timeout: 120000 }, async context => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
  const themeInit = await readFile(new URL("../src/theme-init.js", import.meta.url), "utf8");
  const cacheDir = await mkdtemp(join(tmpdir(), "psd-theme-switching-"));
  const server = await createServer({
    configFile: false, cacheDir, logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [{
      name: "isolated-theme-platform", enforce: "pre",
      resolveId: id => id in platformMocks ? "\0theme-platform:" + id : undefined,
      load: id => id.startsWith("\0theme-platform:") ? platformMocks[id.slice("\0theme-platform:".length)] : undefined,
    }, svelte()],
  });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const errors = [];
    const browserContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
    const page = await browserContext.newPage();
    page.on("pageerror", error => errors.push(error.message));
    // This executes the same document-start script injected by Rust, but is
    // explicitly browser evidence; it does not exercise a native WebView.
    await page.addInitScript(`
      // Simulate Rust compiling the saved preference into its initialization
      // script on each new document. Only this test uses sessionStorage.
      const nativePreference = JSON.parse(sessionStorage.getItem("theme-test-settings"))?.interface.theme || "dark";
      ${themeInit.replaceAll('"__PSD_THEME_PREFERENCE__"', "nativePreference")}
      window.themeFixture = {
        initialTheme: "dark", holdSettings: !sessionStorage.getItem("theme-test-settings"),
        commands: [], saves: [], nativeThemes: [], vault: null,
      };
      requestAnimationFrame(() => {
        window.themeFixture.firstFrame = {
          theme: document.documentElement.dataset.theme,
          preference: document.documentElement.dataset.themePreference,
        };
      });
    `);
    const waitTheme = async (preference, resolved) => {
      await page.waitForFunction(({ preference, resolved }) =>
        document.documentElement.dataset.themePreference === preference && document.documentElement.dataset.theme === resolved,
      { preference, resolved });
    };
    const waitSaved = async theme => page.waitForFunction(theme => {
      const saved = sessionStorage.getItem("theme-test-settings");
      return saved && JSON.parse(saved).interface.theme === theme;
    }, theme);
    const nativeTheme = async () => page.evaluate(() => window.themeFixture.nativeThemes.at(-1));
    const openSettings = async () => {
      await page.getByRole("button", { name: "设置", exact: true }).click();
      await page.getByRole("radiogroup", { name: "主题", exact: true }).waitFor();
    };
    const radio = name => page.getByRole("radiogroup", { name: "主题", exact: true }).getByRole("radio", { name, exact: true });
    await page.goto(server.resolvedUrls.local[0]);

    await context.test("document-start theme stays dark on the first frame while settings IPC is delayed", async () => {
      await page.waitForFunction(() => window.themeFixture?.settingsRequested && window.themeFixture?.firstFrame);
      assert.deepEqual(await page.evaluate(() => window.themeFixture.firstFrame), { theme: "dark", preference: "dark" });
      assert.deepEqual(await page.evaluate(() => window.themeFixture.saves), []);
      await waitTheme("dark", "dark");
      const spinner = page.locator(".vault-storage-icon .spin");
      await spinner.waitFor();
      assert.notEqual(await spinner.evaluate(element => getComputedStyle(element).animationName), "none");
      await page.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(await spinner.evaluate(element => getComputedStyle(element).animationName), "none");
      assert.equal(await page.getByRole("heading", { name: "正在读取本地资产库", exact: true }).isVisible(), true);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.evaluate(() => window.themeFixture.releaseSettings());
      await page.locator(".detail-pane").waitFor();
      await page.waitForFunction(() => window.themeFixture.commands.includes("load_secure_vault"));
      assert.equal(await nativeTheme(), "dark");
      await openSettings();
      assert.equal(await radio("深色").getAttribute("aria-checked"), "true");
    });

    await context.test("mouse selection updates light theme and persists without changing other preferences", async () => {
      await radio("浅色").click();
      await waitTheme("light", "light");
      assert.equal(await radio("浅色").getAttribute("aria-checked"), "true");
      assert.equal(await nativeTheme(), "light");
      await waitSaved("light");
      const settings = await page.evaluate(() => JSON.parse(sessionStorage.getItem("theme-test-settings")));
      assert.equal(settings.interface.tooltipEnabled, true);
      assert.equal(settings.workspace.rememberWindowBounds, true);
      assert.equal(settings.passwordGenerator.length, 8);
      await page.emulateMedia({ colorScheme: "dark" });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await waitTheme("light", "light");
      assert.equal(await nativeTheme(), "light");
    });

    await context.test("Space activates dark once and explicit dark ignores the system", async () => {
      const before = await page.evaluate(() => window.themeFixture.nativeThemes.length);
      await radio("深色").focus();
      await page.keyboard.press("Space");
      await waitTheme("dark", "dark");
      await waitSaved("dark");
      assert.equal(await radio("深色").getAttribute("aria-checked"), "true");
      assert.equal(await nativeTheme(), "dark");
      assert.equal(await page.evaluate(() => window.themeFixture.nativeThemes.length), before + 1);
      await page.emulateMedia({ colorScheme: "light" });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await waitTheme("dark", "dark");
      assert.equal(await nativeTheme(), "dark");
    });

    await context.test("keyboard system selection follows both OS changes and maps to native null", async () => {
      await radio("跟随系统").focus();
      await page.keyboard.press("Enter");
      await waitTheme("system", "light");
      await waitSaved("system");
      assert.equal(await radio("跟随系统").getAttribute("aria-checked"), "true");
      assert.equal(await nativeTheme(), null);
      const before = await page.evaluate(() => window.themeFixture.saves.length);
      await page.emulateMedia({ colorScheme: "dark" });
      await waitTheme("system", "dark");
      assert.equal(await nativeTheme(), null);
      await page.emulateMedia({ colorScheme: "light" });
      await waitTheme("system", "light");
      assert.equal(await page.evaluate(() => window.themeFixture.saves.length), before, "OS changes must not overwrite the user's system preference");
    });

    await context.test("reload restores every saved preference through the actual settings loader", async () => {
      for (const [label, preference] of [["浅色", "light"], ["深色", "dark"], ["跟随系统", "system"]]) {
        await radio(label).click();
        await waitSaved(preference);
        await page.reload();
        await page.locator(".detail-pane").waitFor();
        await waitTheme(preference, preference === "system" ? "light" : preference);
        await page.waitForFunction(() => Boolean(window.themeFixture.firstFrame));
        assert.deepEqual(await page.evaluate(() => window.themeFixture.firstFrame), {
          theme: preference === "system" ? "light" : preference, preference,
        });
        assert.equal(await nativeTheme(), preference === "system" ? null : preference);
        await openSettings();
        assert.equal(await radio(label).getAttribute("aria-checked"), "true");
      }
    });
    assert.deepEqual(errors, []);
    assert.equal(await page.getByText(/应用设置读取失败|无法读取启动密码状态|启动初始化失败/).count(), 0);
    await browserContext.close();
  } finally {
    await browser?.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
