import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

// Inject an in-memory execution boundary into the real App. Nothing is exposed
// in production and no native IPC or daily vault is touched.
const testApi = `
  let fixtureCalls = 0;
  let fixtureResolve: ((result: boolean) => void) | null = null;
  let fixtureReject: ((error: Error) => void) | null = null;
  let fixtureContext: ConfirmationContext | null = null;
  (window as any).confirmationFixture = {
    arm(action: ConfirmationAction = "import-config") {
      activeDialog = null;
      pendingImportedConfig = { items: [], customDeviceTypes: [] } as unknown as ConfigData;
      pendingConfirmation = { action, title: "测试确认", message: "虚构操作", confirmLabel: "执行测试" };
      confirmationHandlers[action] = (context) => {
        fixtureCalls += 1;
        fixtureContext = context;
        return new Promise<boolean>((resolve, reject) => { fixtureResolve = resolve; fixtureReject = reject; });
      };
    },
    run: confirmPendingAction,
    cancel: cancelPendingConfirmation,
    close: closeOverlays,
    settle(applied: boolean, message = "") { if (message) showStatus(message); fixtureResolve?.(applied); },
    fail() { fixtureReject?.(new Error("虚构执行异常")); },
    notify() { showStatus("密码字段已复制", 5000, "", null, { tone: "success", operation: "copy" }); },
    notifyError() { showStatus("虚构复制错误，请重试", 2000, "重试", () => { fixtureCalls += 1; }, { tone: "error", operation: "copy" }); },
    openSettings: () => { activeDialog = "settings"; },
    openSettingsWithError() { activeDialog = "settings"; showStatus("虚构设置风险提醒", undefined, "", null, { tone: "warning", operation: "settings" }); },
    resetCalls: () => { fixtureCalls = 0; },
    clear: clearSensitiveVaultState,
    read: () => ({ pending: pendingConfirmation?.action ?? null, busy: confirmationBusy, error: confirmationError,
      imported: Boolean(pendingImportedConfig), calls: fixtureCalls,
      frozenContext: fixtureContext?.confirmation === pendingConfirmation, ready: hydrated }),
  };
`;

test("App keeps confirmation ownership across delayed execution, failure, retry and cleanup", { timeout: 90000 }, async context => {
  const cacheDir = await mkdtemp(join(tmpdir(), "psd-confirmation-execution-"));
  const server = await createServer({ configFile: false, cacheDir, logLevel: "error", optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [{ name: "confirmation-execution-fixture", enforce: "pre", transform(source, id) {
      if (id.split("?")[0].endsWith("/src/App.svelte")) return source.replace("</script>", `${testApi}</script>`);
    } }, svelte()], server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  let browser;
  try {
    await server.listen();
    const require = createRequire(import.meta.url);
    const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 906, height: 720 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(server.resolvedUrls.local[0]);
    await page.waitForFunction(() => Boolean(window.confirmationFixture)).catch(async error => { throw new Error(JSON.stringify({ errors, html: (await page.locator("body").innerText()).slice(0, 1500) }) + error); });
    await page.waitForFunction(() => window.confirmationFixture.read().ready);
    const read = () => page.evaluate(() => window.confirmationFixture.read());
    await context.test("App carries operation metadata through the overlay into the toast", async () => {
      await page.evaluate(() => window.confirmationFixture.notify());
      assert.equal(await page.locator(".toast").getAttribute("data-operation"), "copy");
      assert.equal(await page.locator(".toast").getAttribute("data-tone"), "success");
      assert.equal(await page.locator(".toast-message").innerText(), "密码字段已复制");
      await page.keyboard.press("Escape");
      await page.locator(".toast").waitFor({ state: "hidden" });
    });
    await context.test("errors persist inline in workspace or owning dialog and remain actionable", async () => {
      await page.evaluate(() => window.confirmationFixture.notifyError());
      const banner = page.locator(".feedback-alert");
      await banner.waitFor();
      assert.equal(await page.locator(".toast").count(), 0);
      assert.equal(await banner.evaluate(element => Boolean(element.closest(".workspace"))), true);
      await page.waitForTimeout(2100);
      assert.equal(await banner.isVisible(), true);
      const before = (await read()).calls;
      await banner.getByRole("button", { name: "重试", exact: true }).click();
      assert.equal((await read()).calls, before + 1);
      await page.evaluate(() => window.confirmationFixture.openSettings());
      await page.getByRole("dialog").waitFor();
      await page.evaluate(() => window.confirmationFixture.notifyError());
      assert.equal(await banner.evaluate(element => Boolean(element.closest('[role="dialog"]'))), true);
      await page.getByRole("button", { name: "关闭弹窗", exact: true }).click();
      await page.waitForFunction(() => Boolean(document.querySelector(".workspace .feedback-alert")));
      await page.getByRole("button", { name: "关闭提醒", exact: true }).click();
      await page.evaluate(() => window.confirmationFixture.openSettingsWithError());
      await page.getByRole("dialog").waitFor();
      await page.waitForFunction(() => Boolean(document.querySelector('[role="dialog"] .feedback-alert')));
      await page.getByRole("button", { name: "关闭提醒", exact: true }).click();
      await page.getByRole("button", { name: "关闭弹窗", exact: true }).click();
      await page.evaluate(() => { window.confirmationFixture.resetCalls(); });
    });
    await context.test("delayed failure retains frozen context and rejects repeated submission or close", async () => {
      await page.evaluate(() => window.confirmationFixture.arm());
      await page.getByRole("button", { name: "仅新增", exact: true }).click();
      await page.getByText("正在执行，请稍候…", { exact: true }).waitFor();
      await page.evaluate(() => { window.confirmationFixture.run(); window.confirmationFixture.cancel(); window.confirmationFixture.close(); });
      await page.keyboard.press("Escape");
      await page.keyboard.press("Control+Enter");
      assert.equal((await read()).calls, 1);
      assert.equal((await read()).pending, "import-config");
      assert.equal((await read()).busy, true);
      assert.equal(await page.getByRole("radio").last().isDisabled(), true);
      await page.evaluate(() => window.confirmationFixture.settle(false, "安全快照保存失败，操作已取消：虚构磁盘失败"));
      await page.getByRole("alert").filter({ hasText: "虚构磁盘失败" }).waitFor();
      const state = await read();
      assert.equal(state.imported, true); assert.equal(state.frozenContext, true); assert.equal(state.busy, false);
      await page.getByRole("button", { name: "仅新增", exact: true }).click();
      await page.waitForFunction(() => window.confirmationFixture.read().calls === 2);
      await page.evaluate(() => window.confirmationFixture.settle(true));
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      assert.equal((await read()).imported, false);
    });
    await context.test("thrown failures stay visible and cancellation clears import context", async () => {
      await page.evaluate(() => { window.confirmationFixture.arm("save-device"); void window.confirmationFixture.run(); });
      await page.waitForFunction(() => window.confirmationFixture.read().busy);
      await page.evaluate(() => window.confirmationFixture.fail());
      await page.getByRole("alert").filter({ hasText: "虚构执行异常" }).waitFor();
      await page.getByRole("button", { name: "取消", exact: true }).click();
      assert.equal((await read()).pending, null); assert.equal((await read()).imported, false);
    });
    await context.test("security cleanup cannot be resurrected by a late rejection", async () => {
      await page.evaluate(() => { window.confirmationFixture.arm(); void window.confirmationFixture.run(); });
      await page.waitForFunction(() => window.confirmationFixture.read().busy);
      await page.evaluate(() => { window.confirmationFixture.clear(); window.confirmationFixture.fail(); });
      await page.waitForFunction(() => !window.confirmationFixture.read().busy);
      assert.equal((await read()).pending, null); assert.equal((await read()).imported, false); assert.equal((await read()).error, "");
      assert.equal(await page.getByRole("dialog").count(), 0);
    });
    assert.deepEqual(errors, []);
  } finally { await browser?.close(); await server.close(); await rm(cacheDir, { recursive: true, force: true }); }
});

test("snapshot confirmation stays open until restored state persistence settles", async () => {
  const server = await createServer({ server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true, include: [] }, logLevel: "error" });
  try {
    const { createSnapshotController } = await server.ssrLoadModule("/src/lib/controllers/snapshot-controller.ts");
    const snapshot = { id: "fixture", items: [], customDeviceTypes: [], reason: "虚构快照" };
    let finish;
    const calls = [];
    const controller = createSnapshotController({ read: () => ({ snapshots: [snapshot], items: [], customDeviceTypes: [] }),
      applySnapshot: () => calls.push("apply"), setActiveDialog() {}, setPendingConfirmation: value => calls.push(value),
      persistImmediately: () => new Promise(resolve => { finish = resolve; }), showStatus() {}, refreshDirtyState() {}, writeSnapshots() {} });
    const running = controller.restoreSnapshot("fixture", false);
    assert.deepEqual(calls, ["apply"]);
    finish(); assert.equal(await running, true);
    assert.deepEqual(calls, ["apply", null]);
  } finally { await server.close(); }
});
