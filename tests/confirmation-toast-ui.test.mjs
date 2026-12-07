import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));

test("confirmation and toast expose safe busy, disclosure and keyboard feedback states", { timeout: 60000 }, async context => {
  const cacheDir = await mkdtemp(join(tmpdir(), "psd-confirmation-toast-"));
  const entryId = "\0confirmation-toast-test";
  const source = `
    import { createClassComponent } from "svelte/legacy";
    import Confirmation from "/src/components/ConfirmationDialog.svelte";
    import Toast from "/src/components/StatusToast.svelte";
    import "/src/styles.css";
    const calls = [];
    let currentConfirmation = null;
    const confirmation = createClassComponent({ component: Confirmation, target: document.body, props: {
      cancelPendingConfirmation: () => calls.push("cancel"), confirmPendingAction: () => calls.push("confirm"), setImportConfigMode: mode => calls.push(mode),
      setXlsxOverwriteDeviceKeys: keys => {
        calls.push(["xlsx-overwrite", keys]);
        if (currentConfirmation) {
          currentConfirmation = { ...currentConfirmation, xlsxOverwriteDeviceKeys: keys };
          confirmation.$set({ pendingConfirmation: currentConfirmation });
        }
      }
    } });
    const toast = createClassComponent({ component: Toast, target: document.body, props: {
      pauseStatusDismiss: () => calls.push("pause"), resumeStatusDismiss: () => calls.push("resume"), dismissStatus: () => calls.push("dismiss"), runAction: () => calls.push("action")
    } });
    window.uiTest = { calls, confirmation: patch => { if ("pendingConfirmation" in patch) currentConfirmation = patch.pendingConfirmation; confirmation.$set(patch); }, toast: patch => toast.$set(patch) };
  `;
  let server, browser;
  try {
    server = await createServer({ configFile: false, cacheDir, appType: "custom", logLevel: "error", server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] }, plugins: [svelte(), {
      name: "confirmation-toast-test", resolveId: id => id === entryId ? entryId : undefined, load: id => id === entryId ? source : undefined,
      configureServer(instance) { instance.middlewares.use((request, response, next) => { if (request.url !== "/confirmation-toast-test") return next(); response.setHeader("Content-Type", "text/html; charset=utf-8"); response.end('<script type="module" src="/@id/__x00__confirmation-toast-test"></script>'); }); }
    }] });
    await server.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const reset = async () => { await page.goto(server.resolvedUrls.local[0] + "confirmation-toast-test"); await page.waitForFunction(() => Boolean(window.uiTest)); };
    const pending = (action, changes) => ({ action, title: "操作确认", message: "虚构测试操作", detail: "仅测试数据", confirmLabel: "确认操作", changes });
    const setConfirmation = async patch => { await page.evaluate(value => window.uiTest.confirmation(value), patch); await page.getByRole("dialog").waitFor(); };

    await context.test("ordinary saves use primary emphasis and destructive actions retain danger emphasis", async () => {
      await reset();
      for (const action of ["save-device", "save-device-type", "save-account"]) {
        await setConfirmation({ pendingConfirmation: pending(action) });
        assert.match(await page.getByRole("button", { name: "确认操作", exact: true }).getAttribute("class"), /primary-button/);
      }
      for (const action of ["delete-device", "delete-account", "delete-device-type", "update-password", "bulk-update-password", "save-account-password", "restore-history", "restore-snapshot", "reset-settings"]) {
        await setConfirmation({ pendingConfirmation: pending(action) });
        assert.match(await page.getByRole("button", { name: "确认操作", exact: true }).getAttribute("class"), /danger-button/);
      }
      await setConfirmation({ pendingConfirmation: pending("import-config"), importConfigMode: "add-missing" });
      assert.match(await page.getByRole("button", { name: "仅新增", exact: true }).getAttribute("class"), /primary-button/);
      await setConfirmation({ importConfigMode: "replace" });
      assert.match(await page.getByRole("button", { name: "全部覆盖", exact: true }).getAttribute("class"), /danger-button/);
    });

    await context.test("selected import modes retain a distinct hover surface in both themes", async () => {
      await reset();
      const background = locator => locator.evaluate(async element => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        await Promise.all(element.getAnimations().filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {})));
        return getComputedStyle(element).backgroundColor;
      });
      for (const theme of ["light", "dark"]) {
        await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
        for (const mode of ["add-missing", "replace"]) {
          await setConfirmation({ pendingConfirmation: pending("import-config"), importConfigMode: mode });
          const selected = page.locator(".import-mode-control button.selected");
          const ordinary = page.locator(".import-mode-control button:not(.selected)");
          await ordinary.hover();
          const ordinaryHover = await background(ordinary);
          await selected.hover();
          assert.notEqual(await background(selected), ordinaryHover, `${theme}/${mode}: selected import mode must remain distinct on hover`);
        }
      }
      assert.deepEqual(await page.evaluate(() => window.uiTest.calls), []);
    });

    await context.test("XLSX conflicts stay untouched by default and each checked device enables whole-device replacement", async () => {
      await reset();
      const conflicts = [
        { key: JSON.stringify(["路由器", "边界设备"]), deviceType: "路由器", deviceName: "边界设备", localAccountCount: 2, incomingAccountCount: 1 },
        { key: JSON.stringify(["服务器", "文件主机"]), deviceType: "服务器", deviceName: "文件主机", localAccountCount: 1, incomingAccountCount: 2 },
      ];
      await setConfirmation({
        pendingConfirmation: {
          ...pending("import-config"),
          title: "导入 Excel 工作簿",
          xlsxImport: true,
          xlsxDeviceConflicts: conflicts,
          xlsxOverwriteDeviceKeys: [],
          summaryItems: [{ label: "同名待选", value: "2 台" }],
        },
      });
      const confirm = page.getByRole("button", { name: "导入 Excel", exact: true });
      const checkboxes = page.getByRole("checkbox");
      assert.equal(await checkboxes.count(), 2);
      assert.equal(await checkboxes.nth(0).isChecked(), false);
      assert.equal(await checkboxes.nth(1).isChecked(), false);
      assert.match(await confirm.getAttribute("class"), /primary-button/);

      await checkboxes.nth(0).check();
      assert.equal(await checkboxes.nth(0).isChecked(), true);
      assert.match(await confirm.getAttribute("class"), /danger-button/);
      await page.getByText("已选 1 台设备覆盖，其余同名设备保留本地数据。", { exact: true }).waitFor();
      assert.deepEqual((await page.evaluate(() => window.uiTest.calls.at(-1)))[1], [conflicts[0].key]);

      await checkboxes.nth(1).check();
      assert.equal(await checkboxes.nth(1).isChecked(), true);
      assert.deepEqual((await page.evaluate(() => window.uiTest.calls.at(-1)))[1], conflicts.map(conflict => conflict.key));
      await checkboxes.nth(0).uncheck();
      assert.equal(await checkboxes.nth(0).isChecked(), false);
      assert.deepEqual((await page.evaluate(() => window.uiTest.calls.at(-1)))[1], [conflicts[1].key]);

      for (const width of [906, 1280]) {
        await page.setViewportSize({ width, height: 720 });
        assert.equal(await page.locator(".confirmation-body").evaluate(element => element.scrollWidth <= element.clientWidth + 1), true);
        assert.equal(await page.getByText("边界设备", { exact: false }).first().isVisible(), true);
      }
      await setConfirmation({ busy: true });
      assert.equal(await checkboxes.nth(0).isDisabled(), true);
      assert.equal(await checkboxes.nth(1).isDisabled(), true);
      assert.deepEqual(errors, []);
    });

    await context.test("busy blocks dismissal, repeated confirmation and mode changes, then errors permit retry", async () => {
      await reset();
      await setConfirmation({ pendingConfirmation: pending("import-config"), busy: true, progressLabel: "正在导入测试配置…" });
      assert.equal(await page.getByRole("button", { name: "取消", exact: true }).isDisabled(), true);
      assert.equal(await page.getByRole("button", { name: "仅新增", exact: true }).isDisabled(), true);
      assert.equal(await page.getByRole("radio").first().isDisabled(), true);
      assert.equal(await page.getByRole("radio").last().isDisabled(), true);
      assert.equal(await page.locator(".confirmation-progress").innerText(), "正在导入测试配置…");
      for (const button of await page.getByRole("button").all()) await button.evaluate(element => element.click());
      await page.keyboard.press("Escape");
      assert.deepEqual(await page.evaluate(() => window.uiTest.calls), []);
      await setConfirmation({ busy: false, error: "测试导入失败，请重试" });
      assert.equal(await page.getByRole("alert").innerText(), "测试导入失败，请重试");
      await page.getByRole("button", { name: "仅新增", exact: true }).click();
      assert.deepEqual(await page.evaluate(() => window.uiTest.calls), ["confirm"]);
    });

    await context.test("long changes expand by keyboard and reset for the next confirmation", async () => {
      await reset();
      await setConfirmation({ pendingConfirmation: pending("save-device", [{ label: "备注", from: "原备注".repeat(100), to: "新备注".repeat(100) }]) });
      const disclosure = page.getByRole("button", { name: "展开完整变更", exact: true });
      assert.equal(await disclosure.getAttribute("aria-expanded"), "false");
      await disclosure.focus();
      await page.keyboard.press("Enter");
      assert.equal(await page.getByRole("button", { name: "收起完整变更" }).getAttribute("aria-expanded"), "true");
      assert.equal(await page.locator(".confirmation-change-value strong").first().evaluate(element => element.scrollHeight <= element.clientHeight + 1), true);
      for (const width of [906, 1280]) {
        await page.setViewportSize({ width, height: 720 });
        for (const theme of ["light", "dark"]) {
          await page.evaluate(value => document.documentElement.classList.toggle("dark-theme", value === "dark"), theme);
          await page.locator(".confirmation-change-value strong").last().scrollIntoViewIfNeeded();
          assert.equal(await page.locator(".confirmation-body").evaluate(element => element.scrollWidth <= element.clientWidth + 1), true);
          assert.equal(await page.getByRole("button", { name: "确认操作", exact: true }).isVisible(), true);
        }
      }
      await setConfirmation({ pendingConfirmation: pending("save-account", [{ label: "备注", from: "另一个旧值", to: "另一个新值" }]) });
      assert.equal(await page.getByRole("button", { name: "展开完整变更" }).getAttribute("aria-expanded"), "false");
    });

    await context.test("toast waits for both pointer and keyboard focus to leave", async () => {
      await reset();
      await page.evaluate(() => window.uiTest.toast({ message: "测试提示", actionLabel: "撤销" }));
      const toast = page.locator(".toast");
      await toast.dispatchEvent("pointerenter");
      await page.getByRole("button", { name: "撤销" }).focus();
      await toast.dispatchEvent("pointerleave");
      assert.equal(await page.evaluate(() => window.uiTest.calls.filter(value => value === "resume").length), 0);
      await page.getByRole("button", { name: "撤销" }).focus();
      assert.equal(await page.evaluate(() => window.uiTest.calls.filter(value => value === "resume").length), 0);
      await page.evaluate(() => { const input = document.createElement("input"); document.body.append(input); input.focus(); });
      assert.equal(await page.evaluate(() => window.uiTest.calls.filter(value => value === "resume").length), 1);
      await toast.dispatchEvent("pointerenter");
      await page.getByRole("button", { name: "撤销" }).focus();
      await page.evaluate(() => document.activeElement.blur());
      assert.equal(await page.evaluate(() => window.uiTest.calls.filter(value => value === "resume").length), 1);
      await toast.dispatchEvent("pointerleave");
      assert.equal(await page.evaluate(() => window.uiTest.calls.filter(value => value === "resume").length), 2);
    });

    await context.test("replacing a focused action releases only the obsolete focus pause", async () => {
      await reset();
      await page.evaluate(() => window.uiTest.toast({ message: "可撤销提示", actionLabel: "撤销" }));
      await page.getByRole("button", { name: "撤销" }).focus();
      await page.evaluate(() => window.uiTest.toast({ message: "完成提示", actionLabel: "" }));
      await page.waitForFunction(() => window.uiTest.calls.includes("resume"));
      assert.equal(await page.getByRole("status").locator(".toast-message").innerText(), "完成提示");
    });

    await context.test("toast stays compact, neutral or successful, without dismissal controls", async () => {
      await reset();
      for (const theme of ["light", "dark"]) {
        await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
        for (const tone of ["success", "info"]) {
          await page.evaluate(patch => window.uiTest.toast(patch), { message: "设备资料已保存", tone, operation: "save", actionLabel: "" });
          const toast = page.locator(".toast");
          assert.equal(await toast.locator("button").count(), 0);
          assert.equal(await toast.locator(".toast-icon svg").count(), 1);
          assert.equal(await toast.locator(".toast-title").count(), 0);
          assert.equal(await toast.evaluate(element => getComputedStyle(element).cursor), "default");
          assert.equal(await page.getByRole("status").getAttribute("aria-live"), "polite");
          assert.equal(await page.getByRole("status").getAttribute("aria-atomic"), "true");
        }
        for (const tone of ["error", "warning"]) {
          await page.evaluate(tone => window.uiTest.toast({ message: "虚构错误", tone }), tone);
          assert.equal(await page.locator(".toast").count(), 0);
        }
      }
      await page.setViewportSize({ width: 420, height: 600 });
      await page.evaluate(() => window.uiTest.toast({ message: "JSON 仅新增导入完成", actionLabel: "撤销", tone: "success", operation: "import" }));
      const bounds = await page.locator(".toast").boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 420);
      const toolbarHeight = await page.evaluate(() =>
        parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--workspace-toolbar-height")));
      assert.ok(bounds.y >= toolbarHeight && bounds.y <= toolbarHeight + 24);
      assert.ok(Math.abs(bounds.x + bounds.width / 2 - 210) <= 1);
      assert.equal(await page.locator(".toast-message").evaluate(element => element.clientHeight <= parseFloat(getComputedStyle(element).lineHeight) * 2 + 1), true);
      await page.evaluate(() => { const input = document.createElement("input"); input.id = "toast-focus-fixture"; document.body.append(input); input.focus(); });
      await page.evaluate(() => window.uiTest.toast({ message: "账号资料已保存" }));
      assert.equal(await page.evaluate(() => document.activeElement.id), "toast-focus-fixture");
      if (process.env.TOAST_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.TOAST_SCREENSHOT_DIR, "toast-contract.png") });
      await page.keyboard.press("Escape");
      assert.equal(await page.evaluate(() => window.uiTest.calls.filter(value => value === "dismiss").length), 1);
    });

    assert.deepEqual(errors, []);
  } finally { await browser?.close(); await server?.close(); await rm(cacheDir, { recursive: true, force: true }); }
});
