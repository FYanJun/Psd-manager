import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

test("storage error overlay renders desktop exit, failure retry and preview restrictions", { timeout: 60000 }, async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), "psd-storage-exit-"));
  const entry = "virtual:product-storage-exit";
  const server = await createServer({
    configFile: false, cacheDir, appType: "custom",
    ssr: { noExternal: ["svelte", "@tabler/icons-svelte"] },
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    plugins: [svelte(), {
      name: "product-storage-exit",
      resolveId: id => id === entry ? entry : undefined,
      load: id => id === entry ? `
        import { createClassComponent } from "svelte/legacy";
        import Component from "/src/components/VaultStorageStatus.svelte";
        import "/src/styles/tokens.css";
        import "/src/styles/themes.css";
        const calls = [];
        const instance = createClassComponent({ component: Component, target: document.getElementById("fixture"), props: {
          state: "load-error", error: "虚构读取失败", canExit: true,
          retry: () => calls.push("read"), recoverBackup: () => calls.push("recover"),
          exitApplication: () => { calls.push("exit"); instance.$set({ exitError: "退出失败：虚构 IPC 错误。可以重试退出。" }); }
        }});
        window.fixture = { calls, update: patch => instance.$set(patch) };
      ` : undefined,
      configureServer(instance) {
        instance.middlewares.use("/product-storage-exit", (_request, response) => {
          response.setHeader("Content-Type", "text/html; charset=utf-8");
          response.end('<div id="fixture"></div><script type="module" src="/@id/virtual:product-storage-exit"></script>');
        });
      },
    }],
  });
  let browser;
  try {
    await server.listen();
    const { render } = await server.ssrLoadModule("svelte/server");
    const { default: Component } = await server.ssrLoadModule("/src/components/VaultStorageStatus.svelte");
    const html = props => render(Component, { props: { state: "load-error", error: "虚构读取失败", retry() {}, recoverBackup() {}, ...props } }).body;
    const preview = html({ canExit: false });
    assert.match(preview, /浏览器中请关闭此标签页/);
    assert.match(preview, /<button[^>]*disabled[^>]*>[\s\S]*?退出应用/);
    const failed = html({ canExit: true, exitError: "退出失败：虚构 IPC 错误" });
    assert.match(failed, /role="alert">退出失败：虚构 IPC 错误/);
    assert.match(failed, /重试退出/);
    const saving = html({ state: "save-error" });
    assert.doesNotMatch(saving, /退出应用/);
    assert.match(saving, /重试保存/);

    const require = createRequire(import.meta.url);
    const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 906, height: 720 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/product-storage-exit`);
    await page.getByRole("button", { name: "退出应用", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "退出失败：虚构 IPC 错误" }).last().waitFor();
    await page.getByRole("button", { name: "重试退出", exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.fixture.calls), ["exit", "exit"]);
    await page.evaluate(() => window.fixture.update({ exiting: true }));
    assert.equal(await page.getByRole("button", { name: "正在退出…", exact: true }).isDisabled(), true);
    assert.equal(await page.getByRole("button", { name: "重新读取", exact: true }).isDisabled(), true);
    await page.evaluate(() => window.fixture.update({ canExit: false, exiting: false, exitError: "" }));
    assert.equal(await page.getByRole("button", { name: "退出应用", exact: true }).isDisabled(), true);
    assert.equal(await page.getByText(/浏览器中请关闭此标签页/).isVisible(), true);
    assert.equal(await page.getByRole("button", { name: "打开其他密码库", exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "新建密码库", exact: true }).count(), 0);
    await page.evaluate(() => window.fixture.update({ canRecoverBackup: true, canExit: true }));
    const recoveryTrigger = page.getByRole("button", { name: "恢复安全备份", exact: true });
    const confirmation = page.getByRole("alertdialog", {
      name: "确认恢复安全备份？",
      description: "安全备份将替换当前资产库。",
    });
    const cancel = confirmation.getByRole("button", { name: "取消", exact: true });
    const confirm = confirmation.getByRole("button", { name: "确认恢复", exact: true });
    const openConfirmation = async () => {
      await recoveryTrigger.press("Enter");
      await page.locator(".vault-storage-confirmation button:focus").getByText("取消", { exact: true }).waitFor();
      assert.equal(await recoveryTrigger.isVisible(), false);
    };

    await openConfirmation();
    await page.keyboard.press("Tab");
    assert.equal(await confirm.evaluate(button => document.activeElement === button), true);
    await page.keyboard.press("Shift+Tab");
    assert.equal(await cancel.evaluate(button => document.activeElement === button), true);
    await page.keyboard.press("Escape");
    await confirmation.waitFor({ state: "hidden" });
    assert.equal(await recoveryTrigger.evaluate(button => document.activeElement === button), true);

    await openConfirmation();
    await cancel.click();
    await confirmation.waitFor({ state: "hidden" });
    assert.equal(await recoveryTrigger.evaluate(button => document.activeElement === button), true);
    assert.deepEqual(await page.evaluate(() => window.fixture.calls), ["exit", "exit"]);

    await openConfirmation();
    await confirm.click();
    await confirmation.waitFor({ state: "hidden" });
    assert.deepEqual(await page.evaluate(() => window.fixture.calls), ["exit", "exit", "recover"]);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close(); await server.close(); await rm(cacheDir, { recursive: true, force: true });
  }
});

test("Settings save errors remain retryable and invalid imports keep the workspace writable", { timeout: 60000 }, async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), "psd-storage-retry-"));
  const server = await createServer({
    cacheDir, logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    plugins: [{
      name: "storage-retry-fixture",
      enforce: "pre",
      transform(source, id) {
        if (!id.endsWith("/src/lib/vault-content-store.ts")) return;
        const signature = "async write(next, expectedRevision) {";
        assert.ok(source.includes(signature));
        return source.replace(signature, signature + `
          const fixture = Reflect.get(globalThis, "storageRetryFixture");
          fixture.attempts.push(JSON.parse(next));
          if (fixture.releaseFailure) {
            await new Promise(resolve => { fixture.failWrite = resolve; });
            fixture.releaseFailure = false;
            throw new Error("模拟暂时保存失败");
          }
        `);
      },
    }],
  });
  let browser;
  try {
    await server.listen();
    const require = createRequire(import.meta.url);
    const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 906, height: 720 } });
    await page.addInitScript(() => {
      window.storageRetryFixture = { releaseFailure: false, attempts: [], failWrite: null };
    });
    await page.goto(server.resolvedUrls.local[0]);
    const button = (name, scope = page) => scope.getByRole("button", { name, exact: true });
    await button("新增设备类型", page.locator(".detail-pane")).click();
    const type = page.getByRole("dialog", { name: "新增设备类型", exact: true });
    await type.getByLabel("类型名称").fill("暂存测试类型");
    await page.evaluate(() => { window.storageRetryFixture.releaseFailure = true; });
    await button("保存类型", type).click();
    await page.waitForFunction(() => Boolean(window.storageRetryFixture.failWrite));
    await button("设置").click();
    const settings = page.getByRole("dialog", { name: "设置", exact: true });
    await settings.waitFor();
    await page.evaluate(() => window.storageRetryFixture.failWrite());
    const error = page.getByRole("dialog", { name: "无法保存本地资产库" });
    await error.getByText("模拟暂时保存失败").waitFor();
    const retry = button("重试保存", error);
    await page.waitForFunction(() => document.activeElement?.textContent.trim() === "重试保存");
    await page.keyboard.press("Tab");
    assert.equal(await retry.evaluate(element => element === document.activeElement), true);
    await retry.click();
    await error.waitFor({ state: "hidden" });
    await settings.waitFor({ state: "visible" });
    await page.waitForFunction(() => window.storageRetryFixture.attempts.length >= 2);
    const [lastFailure, retryPayload] = await page.evaluate(() => window.storageRetryFixture.attempts.slice(-2));
    assert.deepEqual(retryPayload, lastFailure);
    assert.ok(retryPayload.customDeviceTypes.some(type => type.label === "暂存测试类型"));

    await button("数据", settings).click();
    const imported = { 设备类型: [{
      设备类型UUID: "00000000-0000-4000-8000-000000000001", 设备类型: "导入测试类型",
      图标文字: "测", 颜色: "blue", 设备: [{
        设备UUID: "00000000-0000-4000-8000-000000000002", 设备名称: "导入测试设备",
        账号: [{
          账号UUID: "00000000-0000-4000-8000-000000000003", 用户名: "reader", 密码: "demo-current",
          密码历史: [{
            历史UUID: "00000000-0000-4000-8000-000000000004", 旧密码: "demo-old", 新密码: "demo-current",
            修改时间: "a".repeat(65),
          }],
        }],
      }],
    }] };
    const attemptsBeforeImport = await page.evaluate(() => window.storageRetryFixture.attempts.length);
    const fileChooser = page.waitForEvent("filechooser");
    await button("导入配置", settings).click();
    await (await fileChooser).setFiles({
      name: "invalid-audit-config.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(imported)),
    });
    await settings.getByRole("alert").filter({ hasText: /配置导入失败.*changedAt不能超过 64/ }).waitFor();
    assert.equal(await page.getByRole("dialog", { name: "导入配置", exact: true }).count(), 0);
    assert.equal(await error.count(), 0);
    assert.equal(await page.evaluate(() => window.storageRetryFixture.attempts.length), attemptsBeforeImport);

  } finally {
    await browser?.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
