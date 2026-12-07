import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

const cacheDir = await mkdtemp(join(tmpdir(), "psd-form-feedback-"));
const entryId = "\0form-feedback-test";
const server = await createServer({
  configFile: false, cacheDir, appType: "custom", logLevel: "error",
  server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true, include: [] },
  plugins: [svelte(), {
    name: "form-feedback-test",
    resolveId: id => id === entryId ? entryId : undefined,
    load: id => id === entryId ? [
      'import { createClassComponent } from "svelte/legacy";',
      'import Fixture from "/tests/fixtures/FormValidationFixture.svelte";',
      'import "/src/styles.css";',
      'const component = createClassComponent({ component: Fixture, target: document.body });',
      'window.formFeedback = patch => component.$set(patch);',
    ].join("\n") : undefined,
    configureServer(instance) {
      instance.middlewares.use((request, response, next) => {
        if (request.url !== "/form-feedback-test") return next();
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        response.end('<script type="module" src="/@id/__x00__form-feedback-test"></script>');
      });
    },
  }],
});
after(async () => { await server.close(); await rm(cacheDir, { recursive: true, force: true }); });
const { createAccountController } = await server.ssrLoadModule("/src/lib/controllers/account-controller.ts");
const { createDeviceController } = await server.ssrLoadModule("/src/lib/controllers/device-controller.ts");
const { createDeviceTypeController } = await server.ssrLoadModule("/src/lib/controllers/device-type-controller.ts");
const { createBlankAccount, createEmptyAccountForm, createEmptyDeviceForm } = await server.ssrLoadModule("/src/lib/vault.ts");

function fixture() {
  const account = { ...createBlankAccount(), id: 1, username: "fixture-admin", password: "old" };
  const type = { uuid: "fixture-type", label: "服务器", color: "blue", iconText: "服" };
  const item = { uuid: "fixture-device", id: 1, deviceName: "虚构设备", deviceType: type.label, deviceTypeUuid: type.uuid, accounts: [account] };
  const state = { items: [item], selectedItem: item, selectedAccountId: 1, selectedAccountIds: [], hasSelectedDevice: true, selectedDeviceType: type.label, customDeviceTypes: [type], deviceTypeOptions: [type], accountForm: createEmptyAccountForm(), deviceForm: { ...createEmptyDeviceForm(), deviceType: type.label }, typeForm: { label: "", color: "blue", originalLabel: "", originalUuid: null } };
  const errors = [], messages = [];
  const port = { read: () => state, write: patch => Object.assign(state, patch), reportValidationError: (...error) => errors.push(error), showStatus: message => messages.push(message), getTypeMeta: () => type, iconClassForType: () => "", setActiveDialog: () => {}, setActivePopover: () => {}, offerSnapshotUndo: () => {}, setPendingConfirmation: () => {}, createSafetySnapshot: async () => null };
  return { state, errors, messages, port, item, account, type };
}

test("controllers report the first invalid ordinary field and retain toast fallback", () => {
  const f = fixture();
  const account = createAccountController(f.port);
  account.saveAccount();
  assert.deepEqual(f.errors.pop(), ["account", "username", "请输入用户名"]);
  f.state.accountForm.username = "fixture-admin";
  account.saveAccount();
  assert.deepEqual(f.errors.pop(), ["account", "username", "当前设备下已存在同名账号"]);
  f.state.accountForm.username = "unique";
  f.state.accountForm.notes = "x".repeat(2001);
  account.saveAccount();
  assert.deepEqual(f.errors.pop(), ["account", "notes", "账号备注不能超过 2000 个字符"]);
  const device = createDeviceController(f.port);
  device.save();
  assert.deepEqual(f.errors.pop(), ["device", "deviceName", "请输入设备名称"]);
  f.state.deviceForm.deviceName = "虚构设备";
  device.save();
  assert.deepEqual(f.errors.pop(), ["device", "deviceName", "同一设备类型下已存在同名设备"]);
  f.state.deviceForm.deviceName = "新设备";
  f.state.deviceForm.ipAddress = "https://";
  device.save();
  assert.equal(f.errors.pop()[1], "ipAddress");
  const types = createDeviceTypeController(f.port);
  types.saveDeviceType();
  assert.deepEqual(f.errors.pop(), ["type", "label", "请输入设备类型名称"]);
  f.state.typeForm.label = "服务器";
  types.saveDeviceType();
  assert.deepEqual(f.errors.pop(), ["type", "label", "设备类型已存在"]);
  f.port.reportValidationError = undefined;
  f.state.accountForm.username = "";
  account.saveAccount();
  assert.equal(f.messages.pop(), "请输入用户名");
});

test("confirmed execution distinguishes failed validation/snapshot from successful mutations", async () => {
  const f = fixture();
  const account = createAccountController(f.port);
  assert.equal(account.executeSaveAccount(), false);
  assert.equal(await account.executeAccountConfirmation({ action: "delete-account", itemUuid: f.item.uuid, accountUuids: [f.account.uuid] }), false);
  f.state.accountForm.username = "new-account";
  assert.equal(account.executeSaveAccount(), true);
  assert.equal(f.messages.at(-1), "账号已新增");
  assert.equal(await createDeviceController(f.port).deleteSelected({ itemUuid: f.item.uuid }), false);
  f.state.deviceForm.deviceName = "新设备";
  assert.equal(createDeviceController(f.port).executeSaveDevice(), true);
  assert.equal(f.messages.at(-1), "设备已新增");
  assert.equal(await createDeviceTypeController(f.port).deleteDeviceType({ deviceTypeUuid: f.type.uuid }), false);
  f.state.typeForm.label = "新类型";
  assert.equal(createDeviceTypeController(f.port).executeSaveDeviceType(), true);
  assert.equal(f.messages.at(-1), "设备类型已新增");
});

test("successful confirmed deletions return true only after snapshot and mutation", async () => {
  for (const kind of ["account", "device", "type"]) {
    const f = fixture();
    let snapshots = 0;
    f.port.createSafetySnapshot = async () => { snapshots += 1; return { id: "fixture-snapshot" }; };
    if (kind === "account") {
      assert.equal(await createAccountController(f.port).executeAccountConfirmation({ action: "delete-account", itemUuid: f.item.uuid, accountUuids: [f.account.uuid] }), true);
      assert.equal(f.state.items[0].accounts.length, 0);
    } else if (kind === "device") {
      assert.equal(await createDeviceController(f.port).deleteSelected({ itemUuid: f.item.uuid }), true);
      assert.equal(f.state.items.length, 0);
    } else {
      f.state.items = [];
      assert.equal(await createDeviceTypeController(f.port).deleteDeviceType({ deviceTypeUuid: f.type.uuid }), true);
      assert.equal(f.state.customDeviceTypes.length, 0);
    }
    assert.equal(snapshots, 1);
  }
});

test("inline form errors associate, focus, clear on edits and refocus on resubmission", { timeout: 60000 }, async () => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
  await server.listen();
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.goto(server.resolvedUrls.local[0] + "form-feedback-test");
    await page.waitForFunction(() => Boolean(window.formFeedback));
    let revision = 0;
    for (const [form, field, name, message] of [
      ["account", "username", "用户名", "请输入用户名"],
      ["account", "tag", "账号标签", "账号标签不能超过 40 个字符"],
      ["account", "notes", "备注", "账号备注不能超过 2000 个字符"],
      ["device", "deviceName", "设备名称", "请输入设备名称"],
      ["device", "ipAddress", "IP 地址", "IP 地址格式不正确"],
      ["device", "assetCode", "资产编号", "资产编号不能超过 80 个字符"],
      ["device", "serialNumber", "序列号", "序列号不能超过 120 个字符"],
      ["device", "model", "品牌／型号", "品牌／型号不能超过 120 个字符"],
      ["device", "location", "设备位置", "设备位置不能超过 120 个字符"],
      ["device", "notes", "备注", "设备备注不能超过 2000 个字符"],
      ["type", "label", "类型名称", "设备类型已存在"],
    ]) {
      await page.evaluate(mode => window.formFeedback({ mode, validationFeedback: null }), form);
      const input = page.getByRole("textbox", { name, exact: true });
      assert.equal(await input.count(), 1);
      const feedback = { form, field, message, revision: ++revision };
      await page.evaluate(validationFeedback => window.formFeedback({ validationFeedback }), feedback);
      await page.waitForFunction(() => document.activeElement?.getAttribute("aria-invalid") === "true");
      assert.equal(await input.getAttribute("aria-invalid"), "true");
      assert.equal(await page.getByRole("textbox", { name, exact: true }).count(), 1);
      const descriptionId = await input.getAttribute("aria-describedby");
      assert.equal(await page.locator(`[id="${descriptionId}"]`).textContent(), message);
      assert.equal(await input.evaluate(element => document.activeElement === element), true);
      await input.fill("fixed");
      assert.equal(await input.getAttribute("aria-invalid"), null);
      assert.equal(await page.getByRole("textbox", { name, exact: true }).count(), 1);
      assert.equal(await page.getByRole("alert").count(), 0);
      await page.getByRole("button", { name: "取消", exact: true }).focus();
      await page.evaluate(validationFeedback => window.formFeedback({ validationFeedback }), { ...feedback, revision: ++revision });
      await page.waitForFunction(() => document.activeElement?.getAttribute("aria-invalid") === "true");
      assert.equal(await input.evaluate(element => document.activeElement === element), true);
    }
    await page.evaluate(() => window.formFeedback({ mode: "device", validationFeedback: null }));
    const addConnection = page.getByRole("button", { name: "添加连接地址", exact: true });
    await addConnection.press("Space");
    const firstName = page.getByRole("textbox", { name: "连接名称 1", exact: true });
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "连接名称 1");
    await firstName.fill("Web 管理后台");
    await page.getByRole("textbox", { name: "连接地址 1", exact: true }).fill("https://example.test:8443");
    await addConnection.click();
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "连接名称 2");
    await page.getByRole("textbox", { name: "连接名称 2", exact: true }).fill("SSH 登录");
    await page.getByRole("textbox", { name: "连接地址 2", exact: true }).fill("ssh://example.test");
    await page.getByRole("button", { name: "移除连接地址 1", exact: true }).click();
    assert.equal(await firstName.inputValue(), "SSH 登录");
    assert.equal(await page.getByRole("textbox", { name: "连接地址 1", exact: true }).inputValue(), "ssh://example.test");
    await page.getByRole("button", { name: "移除连接地址 1", exact: true }).press("Space");
    await page.waitForFunction(() => document.activeElement?.textContent?.includes("添加连接地址"));
    assert.equal(await firstName.count(), 0);
    await page.evaluate(() => window.formFeedback({ mode: "account", validationFeedback: null }));
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.equal(await page.getByLabel("密码", { exact: true }).count(), 1);
    await page.getByRole("button", { name: "显示密码", exact: true }).click();
    const password = page.getByRole("textbox", { name: "密码", exact: true });
    assert.equal(await password.count(), 1);
    await page.evaluate(validationFeedback => window.formFeedback({ validationFeedback }), { form: "account", field: "password", message: "密码校验错误", revision: ++revision });
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-invalid") === "true");
    assert.equal(await password.count(), 1);
    await password.fill("fixed");
    assert.equal(await password.getAttribute("aria-invalid"), null);
    assert.equal(await password.count(), 1);
    assert.deepEqual(pageErrors, []);
  } finally { await browser.close(); }
});
