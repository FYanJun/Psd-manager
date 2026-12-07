import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

const cacheDir = await mkdtemp(join(tmpdir(), "psd-product-password-"));
const entryId = "\0product-password-test";
const server = await createServer({
  configFile: false, cacheDir, appType: "custom", logLevel: "error",
  server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true, include: [] },
  plugins: [svelte(), {
    name: "product-password-test",
    resolveId: id => id === entryId ? entryId : undefined,
    load: id => id === entryId ? [
      'import { mount } from "svelte";',
      'import Fixture from "/tests/fixtures/ProductPasswordFixture.svelte";',
      'import { replaceEditableSelection } from "/src/lib/editable-context.ts";',
      'mount(Fixture, { target: document.getElementById("root") });',
      'window.replacePassword = value => { const target = document.querySelector("[aria-label=账号密码]"); replaceEditableSelection(target, { start: 0, end: target.value.length }, value); };',
    ].join("\n") : undefined,
    configureServer(instance) {
      instance.middlewares.use((request, response, next) => {
        if (request.url !== "/product-password-test") return next();
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        response.end('<div id="root"></div><script type="module" src="/@id/__x00__product-password-test"></script>');
      });
    },
  }],
});
after(async () => { await server.close(); await rm(cacheDir, { recursive: true, force: true }); });
const commands = await server.ssrLoadModule("/src/lib/device-commands.ts");
const { createPasswordController } = await server.ssrLoadModule("/src/lib/controllers/password-controller.ts");
const { createAccountController } = await server.ssrLoadModule("/src/lib/controllers/account-controller.ts");
const { createConfigPayload } = await server.ssrLoadModule("/src/lib/config.ts");
const { prepareConfigImport } = await server.ssrLoadModule("/src/lib/config-import-preview.ts");
const { createBlankAccount, createEmptyAccountForm } = await server.ssrLoadModule("/src/lib/vault.ts");

function fixture() {
  const account = { ...createBlankAccount(), id: 1, uuid: "20000000-0000-4000-8000-000000000001", username: "Admin", password: "old" };
  const lowerAccount = { ...createBlankAccount(), id: 2, uuid: "20000000-0000-4000-8000-000000000002", username: "admin", password: "old" };
  const item = { uuid: "10000000-0000-4000-8000-000000000001", id: 1, deviceName: "测试设备", deviceType: "服务器", accounts: [account, lowerAccount] };
  const state = { items: [item], selectedItem: item, selectedAccountId: 1, selectedAccountIds: [], hasSelectedDevice: true, deviceTypeOptionsLength: 1, accountForm: { ...createEmptyAccountForm(), username: "new", password: "safe" }, passwordForm: { password: "draft", reason: "例行轮换", target: { itemUuid: item.uuid, accountUuids: [account.uuid] } }, bulkPasswordForm: { deviceType: "全部设备", selectedKeys: [`${item.uuid}:${account.uuid}`], password: "new", reason: "" }, bulkUsernameSearch: "" };
  const messages = [], confirmations = [], writes = [];
  const port = { read: () => state, write: patch => { writes.push(patch); Object.assign(state, patch); }, showStatus: text => messages.push(text), getGeneratorState: () => ({ target: "current-account", generatedPassword: "generated" }), closeGeneratorPanel: () => {}, setActiveDialog: () => {}, setPendingConfirmation: value => confirmations.push(value), setActivePopover: () => {}, setOpenTypePicker: () => {} };
  return { state, port, account, messages, confirmations, writes };
}

test("bulk explicit UUID selection distinguishes username case", () => {
  const { state, port } = fixture();
  const controller = createPasswordController(port);
  assert.deepEqual(controller.derivePasswordState().bulkPasswordAllMatches.map(item => item.username), ["Admin", "admin"]);
  assert.deepEqual(controller.derivePasswordState().bulkPasswordSelectedMatches.map(item => item.username), ["Admin"]);
  controller.clearBulkPasswordMatches();
  controller.setBulkPasswordMatchesSelected(controller.derivePasswordState().bulkPasswordAllMatches.slice(1), true);
  assert.deepEqual(controller.derivePasswordState().bulkPasswordSelectedMatches.map(item => item.username), ["admin"]);
});

test("bulk label editing requires a new nonblank label", () => {
  const { state, port, account, confirmations, writes } = fixture();
  const controller = createAccountController(port);
  account.tag = "旧标签";
  const targets = [{ itemUuid: state.items[0].uuid, accountUuid: account.uuid }];
  assert.equal(controller.requestBulkEditAccounts(targets, ""), false);
  assert.equal(controller.requestBulkEditAccounts(targets, "   "), false);
  assert.equal(confirmations.length, 0);
  assert.equal(controller.requestBulkEditAccounts(targets, " 新标签 "), true);
  assert.throws(() => controller.executeBulkEditAccounts({ ...confirmations[0], accountTag: "" }), /请填写新账号标签/);
  assert.equal(writes.length, 0);
  assert.equal(controller.executeBulkEditAccounts(confirmations[0]), true);
  assert.equal(state.items[0].accounts[0].tag, "新标签");
});

test("single-account generator refill preserves the update reason", () => {
  const { state, port } = fixture();
  createPasswordController(port).useGeneratedPasswordForCurrentDevice();
  assert.equal(state.passwordForm.password, "generated");
  assert.equal(state.passwordForm.reason, "例行轮换");
  assert.deepEqual(state.passwordForm.target.accountUuids, [state.selectedItem.accounts[0].uuid]);
});

test("password drafts keep the opened target across account selection changes", () => {
  const { state, port, confirmations, messages } = fixture();
  const controller = createPasswordController(port);
  const [first, second] = state.selectedItem.accounts;
  state.selectedAccountId = second.id;
  state.selectedAccountIds = [first.id];
  controller.openPasswordDialog();
  state.selectedAccountIds = [second.id];
  controller.useGeneratedPasswordForCurrentDevice();
  controller.savePasswordUpdate();
  assert.deepEqual(confirmations[0].accountUuids, [first.uuid]);
  assert.match(confirmations[0].message, /“Admin”/);
  assert.equal(controller.executePasswordConfirmation(confirmations[0]), true);
  assert.deepEqual(state.items[0].accounts.map(account => account.password), ["generated", "old"]);

  state.selectedAccountIds = [first.id];
  controller.openPasswordDialog(second.id);
  state.passwordForm.password = "updated";
  controller.savePasswordUpdate();
  assert.deepEqual(confirmations[1].accountUuids, [second.uuid]);
  state.selectedItem.accounts = [first];
  controller.savePasswordUpdate();
  assert.equal(confirmations.length, 2);
  assert.match(messages.at(-1), /目标已变化/);
});

test("row menu copying and deletion never use the checked-account range", () => {
  const { state, port, confirmations } = fixture();
  const [first, second] = state.selectedItem.accounts;
  state.selectedAccountId = first.id;
  state.selectedAccountIds = [first.id];
  const copies = [];
  port.copyText = text => copies.push(text);
  const controller = createAccountController(port);
  controller.copySelectedAccountInfo(second.id);
  controller.requestDeleteSelectedAccount(second.id);
  state.selectedAccountIds = [first.id, second.id];
  controller.openEditAccountDialog(second.id);
  assert.equal(state.accountForm.id, second.id);
  assert.deepEqual(copies, ["admin\nold"]);
  assert.deepEqual(confirmations[0].accountUuids, [second.uuid]);
  assert.deepEqual(state.selectedAccountIds, [first.id, second.id]);
});

test("invalid original passwords remain blocked in account, single and bulk save paths", () => {
  for (const invalid of ["ab\u200bcd", "ab\ncd", "ab\u202ecd", "🔑".repeat(1025)]) {
    const { state, port, messages, confirmations } = fixture();
    state.passwordForm.password = invalid;
    state.bulkPasswordForm.password = invalid;
    state.accountForm.password = invalid;
    createPasswordController(port).savePasswordUpdate();
    createPasswordController(port).saveBulkPasswordUpdate();
    createAccountController(port).saveAccount();
    assert.equal(confirmations.length, 0);
    assert.equal(messages.length, 3);
    assert.ok(messages.every(message => message.includes("不可见字符")));
  }
});

test("add-missing import preview explicitly describes additive password history", () => {
  const { confirmation } = prepareConfigImport({ items: [], customDeviceTypes: [] }, createConfigPayload([], [], "json"), "json");
  assert.match(confirmation.importModeDetails["add-missing"], /补充.*密码历史/);
  assert.match(confirmation.importModeDetails["add-missing"], /不覆盖已有历史/);
});

test("valid Unicode survives account and password confirmation boundaries unchanged", () => {
  const { state, port, confirmations } = fixture();
  const password = "中文 é🔐　";
  state.passwordForm.password = password;
  state.bulkPasswordForm.password = password;
  state.accountForm = { ...state.accountForm, id: 1, uuid: "20000000-0000-4000-8000-000000000001", username: "Admin", password };
  createPasswordController(port).savePasswordUpdate();
  createPasswordController(port).saveBulkPasswordUpdate();
  createAccountController(port).saveAccount();
  assert.deepEqual(confirmations.map(item => item.passwordValue ?? item.accountDraft.password), [password, password, password]);
  assert.deepEqual(confirmations[1].accountTargets, [{ itemUuid: state.selectedItem.uuid, accountUuid: state.selectedItem.accounts[0].uuid }]);
});

test("password confirmation reports actual application success for each action", () => {
  for (const action of ["update-password", "bulk-update-password", "restore-history"]) {
    const { state, port, account } = fixture();
    account.uuid = "20000000-0000-4000-8000-000000000001";
    state.selectedItem.accounts[1].uuid = "20000000-0000-4000-8000-000000000002";
    account.history = [{ id: 1, uuid: "30000000-0000-4000-8000-000000000001", password: "history", changedAt: "2026-01-01", reason: "虚构" }];
    const confirmation = { action, itemUuid: state.selectedItem.uuid, accountUuid: account.uuid,
      accountUuids: [account.uuid], accountTargets: [{ itemUuid: state.selectedItem.uuid, accountUuid: account.uuid }],
      historyUuid: "30000000-0000-4000-8000-000000000001", passwordValue: "fresh", reasonValue: "测试" };
    const controller = createPasswordController(port);
    assert.equal(controller.executePasswordConfirmation({ ...confirmation, itemUuid: "missing", accountTargets: [{ itemUuid: "missing", accountUuid: account.uuid }] }), false);
    assert.equal(controller.executePasswordConfirmation(confirmation), true, action);
    assert.equal(controller.executePasswordConfirmation(confirmation), false, action);
  }
});

test("account password input preserves Unicode and rejects lossy native or custom pastes", { timeout: 60000 }, async () => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
  await server.listen();
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(server.resolvedUrls.local[0] + "product-password-test");
    const account = page.locator('input[aria-label="账号密码"]');
    await account.waitFor();
    assert.equal(await account.getAttribute("maxlength"), null);
    await account.fill("中文🔐é\u200b");
    assert.equal(await account.inputValue(), "中文🔐é\u200b");
    assert.equal(await page.locator("#account-value").innerText(), JSON.stringify("中文🔐é\u200b"));
    assert.equal(await account.getAttribute("aria-invalid"), "true");
    const errorId = await account.getAttribute("aria-describedby");
    assert.ok(errorId);
    assert.match(await page.locator(`[id="${errorId}"]`).innerText(), /不可见字符/);
    await account.fill("中文🔐é");
    assert.equal(await account.getAttribute("aria-invalid"), null);
    await account.evaluate(element => {
      element.setSelectionRange(0, element.value.length);
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", "bad\npassword");
      const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData });
      element.dispatchEvent(event);
      window.nativePasteRejected = event.defaultPrevented;
    });
    assert.equal(await page.evaluate(() => window.nativePasteRejected), true);
    assert.equal(await account.inputValue(), "中文🔐é");
    assert.equal(await account.getAttribute("aria-invalid"), "true");
    await account.fill("keep");
    await page.evaluate(() => window.replacePassword("bad\npassword"));
    assert.equal(await account.inputValue(), "keep");
    assert.equal(await account.getAttribute("aria-invalid"), "true");
    assert.deepEqual(await account.evaluate(element => [element.selectionStart, element.selectionEnd]), [0, "keep".length]);
    await page.evaluate(() => window.replacePassword("bad\u200bpassword"));
    assert.equal(await account.inputValue(), "keep");
    await page.evaluate(() => window.replacePassword("合法🔑pass"));
    assert.equal(await account.inputValue(), "合法🔑pass");
    assert.equal(await account.getAttribute("aria-invalid"), null);

    // Exercise the browser's real clipboard insertion: synthetic paste events
    // alone cannot expose the DOM's UTF-16 maxlength truncation.
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    async function pastePassword(value) {
      await page.evaluate(value => navigator.clipboard.writeText(value), value);
      await account.focus();
      await account.press("ControlOrMeta+A");
      await account.press("ControlOrMeta+V");
    }
    const longUnicodePassword = "🔑".repeat(600);
    await pastePassword(longUnicodePassword);
    assert.equal(await account.inputValue(), longUnicodePassword);
    assert.equal(await page.locator("#account-value").innerText(), JSON.stringify(longUnicodePassword));
    assert.equal(await account.getAttribute("aria-invalid"), null);
    const tooLongPassword = "🔑".repeat(1025);
    await pastePassword(tooLongPassword);
    assert.equal(await account.inputValue(), longUnicodePassword);
    assert.equal(await account.getAttribute("aria-invalid"), "true");
    await page.evaluate(value => window.replacePassword(value), tooLongPassword);
    assert.equal(await account.inputValue(), longUnicodePassword);
    assert.equal(await account.getAttribute("aria-invalid"), "true");
    await page.evaluate(value => window.replacePassword(value), longUnicodePassword);
    assert.equal(await account.inputValue(), longUnicodePassword);
    assert.equal(await account.getAttribute("aria-invalid"), null);
    await account.fill(tooLongPassword);
    assert.equal(await account.inputValue(), tooLongPassword);
    assert.equal(await page.locator("#account-value").innerText(), JSON.stringify(tooLongPassword));
    assert.equal(await account.getAttribute("aria-invalid"), "true");
    const master = page.locator('input[aria-label="主密码"]');
    assert.equal(await master.getAttribute("maxlength"), "1024");
    await master.fill("主\u200b密码");
    assert.equal(await master.inputValue(), "主\u200b密码");
    assert.equal(await master.getAttribute("aria-invalid"), null);
  } finally { await browser.close(); }
});

test("workspace and row menu keep distinct account scopes through password confirmation", { timeout: 60000 }, async () => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
  const app = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0, watch: null, hmr: false } });
  let browser;
  try {
    await app.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 906, height: 720 } });
    const dialog = name => page.getByRole("dialog", { name, exact: true });
    const click = (name, scope = page) => scope.getByRole("button", { name, exact: true }).click();
    await page.goto(app.resolvedUrls.local[0]);
    await click("新增设备类型", page.locator(".detail-pane"));
    await dialog("新增设备类型").getByLabel("类型名称").fill("测试类型");
    await click("保存类型", dialog("新增设备类型"));
    await click("新增设备", page.locator(".item-list"));
    await dialog("新增设备").getByLabel("设备名称").fill("测试设备");
    await click("新增设备", dialog("新增设备"));
    for (const account of ["reader", "admin"]) {
      await click("新增账号");
      await dialog("新增账号").getByLabel("用户名").fill(account);
      await click("新增账号", dialog("新增账号"));
    }
    const reader = page.getByRole("checkbox", { name: "选择账号 reader" });
    const admin = page.getByRole("checkbox", { name: "选择账号 admin" });
    await reader.click();
    const adminTab = page.getByRole("tab", { name: "admin" });
    await adminTab.click();
    await click("更新密码");
    const update = dialog("修改密码");
    assert.equal(await update.locator(".password-target-card strong").innerText(), "reader");
    await click("使用随机密码", update);
    await click("填入密码");
    assert.equal(await update.locator(".password-target-card strong").innerText(), "reader");
    await click("保存修改", update);
    const confirmation = dialog("确认更新密码");
    assert.match(await confirmation.innerText(), /更新“reader”的密码/);
    await click("取消", confirmation);
    await click("取消", update);

    await click("编辑账号");
    const edit = dialog("编辑账号");
    assert.equal(await edit.getByLabel("用户名").inputValue(), "reader");
    await click("取消", edit);
    await admin.click();
    assert.equal(await page.getByRole("button", { name: "编辑账号前请只选择一个账号", exact: true }).isDisabled(), true);
    await admin.click();

    const menu = page.getByRole("menu", { name: "操作菜单" });
    await adminTab.click({ button: "right" });
    assert.equal(await reader.getAttribute("aria-checked"), "true");
    assert.equal(await admin.getAttribute("aria-checked"), "false");
    await menu.getByRole("menuitem", { name: "更新密码" }).click();
    assert.equal(await update.locator(".password-target-card strong").innerText(), "admin");
    await update.getByLabel("新密码", { exact: true }).fill("fixture-password");
    await click("保存修改", update);
    assert.match(await confirmation.innerText(), /更新“admin”的密码/);
    await click("取消", confirmation);
    await click("取消", update);

    await adminTab.click({ button: "right" });
    await menu.getByRole("menuitem", { name: "删除账号" }).click();
    const deletion = dialog("删除账号");
    assert.equal(await deletion.getByText("账号“admin”", { exact: true }).count(), 1);
    await click("取消", deletion);
    assert.equal(await reader.getAttribute("aria-checked"), "true");
    assert.equal(await admin.getAttribute("aria-checked"), "false");
  } finally {
    await browser?.close();
    await app.close();
  }
});

test("context menus preserve page and field selections, and Escape restores focus", { timeout: 60000 }, async () => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
  const app = await createServer({ cacheDir: join(cacheDir, "menu-focus"), logLevel: "error", server: { host: "127.0.0.1", port: 0, watch: null, hmr: false } });
  let browser;
  try {
    await app.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 906, height: 720 } });
    const dialog = name => page.getByRole("dialog", { name, exact: true });
    const button = (name, scope = page) => scope.getByRole("button", { name, exact: true });
    const menu = page.getByRole("menu", { name: "操作菜单", exact: true });
    const dismissToasts = async () => {
      for (let i = 0; i < 3 && await page.locator(".toast").isVisible(); i += 1) {
        await page.keyboard.press("Escape");
      }
      await page.locator(".toast").waitFor({ state: "hidden" });
    };
    const expectFocus = locator => locator.and(page.locator(":focus")).waitFor({ timeout: 2000 });
    await page.goto(app.resolvedUrls.local[0]);
    // Replay the selection WebKit makes between mousedown and contextmenu.
    async function rightClickText(locator) {
      await locator.evaluate(element => {
        element.addEventListener("mousedown", () => {
          const text = element.firstChild;
          const length = text.textContent.length;
          window.getSelection().setBaseAndExtent(text, length - 1, text, length);
        }, { once: true });
      });
      await locator.click({ button: "right" });
    }
    const pageSelection = () => page.evaluate(() => {
      const selection = window.getSelection();
      return [selection.toString(), selection.anchorOffset, selection.focusOffset];
    });
    const emptyHeading = page.getByRole("heading", { name: "资产库为空" });
    await rightClickText(emptyHeading);
    await menu.getByText("设备账号", { exact: true }).waitFor();
    assert.equal((await pageSelection())[0], "");
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });

    await button("新增设备类型", page.locator(".detail-pane")).click();
    await dialog("新增设备类型").getByLabel("类型名称").fill("测试类型");
    await button("保存类型", dialog("新增设备类型")).click();
    await button("新增设备", page.locator(".item-list")).click();
    await dialog("新增设备").getByLabel("设备名称").fill("测试设备");
    await button("新增设备", dialog("新增设备")).click();
    await button("新增账号").click();
    await dialog("新增账号").getByLabel("用户名").fill("测试账号");
    await button("新增账号", dialog("新增账号")).click();
    await dismissToasts();

    const username = page.locator(".field-row p").getByText("测试账号", { exact: true });
    await rightClickText(username);
    assert.equal((await pageSelection())[0], "");
    await username.evaluate(element => {
      const text = element.firstChild;
      window.getSelection().setBaseAndExtent(text, 2, text, 0);
    });
    await rightClickText(page.locator(".type-copy strong").getByText("测试类型", { exact: true }));
    await menu.getByRole("menuitem", { name: "编辑设备类型", exact: true }).waitFor();
    assert.deepEqual(await pageSelection(), ["测试", 2, 0]);

    const deviceRow = page.locator(".item-row");
    await rightClickText(deviceRow.locator(".item-name-text"));
    await menu.getByRole("menuitem", { name: "编辑设备信息", exact: true }).waitFor();
    assert.deepEqual(await pageSelection(), ["测试", 2, 0]);

    const accountTab = page.getByRole("tab", { name: "测试账号", exact: true });
    await rightClickText(accountTab.locator("strong"));
    await menu.getByRole("menuitem", { name: "更新密码", exact: true }).waitFor();
    assert.deepEqual(await pageSelection(), ["测试", 2, 0]);
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    await expectFocus(accountTab);
    const search = page.getByRole("textbox", { name: "搜索设备", exact: true });
    await search.fill("测试设备");
    await search.click({ button: "right" });
    await menu.getByRole("menuitem", { name: "清空搜索", exact: true }).waitFor();
    await accountTab.focus();
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    await expectFocus(search);
    assert.equal(await search.inputValue(), "测试设备");

    await deviceRow.click({ button: "right" });
    await menu.getByRole("menuitem", { name: "编辑设备信息", exact: true }).press("Enter");
    const deviceDialog = dialog("编辑设备信息");
    await deviceDialog.waitFor();
    await page.evaluate(() => window.getSelection().removeAllRanges());
    await rightClickText(deviceDialog.getByRole("heading", { name: "编辑设备信息", exact: true }));
    assert.equal((await pageSelection())[0], "");
    const nameField = deviceDialog.getByLabel("设备名称", { exact: true });
    await nameField.focus();
    await nameField.press("Home");
    await nameField.press("Shift+End");
    await nameField.click({ button: "right" });
    await menu.waitFor();
    await expectFocus(nameField);
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    await expectFocus(nameField);
    assert.equal(await deviceDialog.isVisible(), true);
    assert.deepEqual(await nameField.evaluate(element => [element.selectionStart, element.selectionEnd]), [0, 4]);
    await page.keyboard.press("Escape");
    await deviceDialog.waitFor({ state: "hidden" });
    await expectFocus(deviceRow);

    await deviceRow.click({ button: "right" });
    await menu.getByRole("menuitem", { name: "删除设备", exact: true }).press("Enter");
    const deletion = dialog("删除设备");
    await deletion.waitFor();
    await page.keyboard.press("Escape");
    await deletion.waitFor({ state: "hidden" });
    await expectFocus(deviceRow);

    const bulk = button("批量管理");
    for (const name of ["设备", "账号"]) {
      await bulk.press("Enter");
      await menu.getByRole("menuitem", { name, exact: true }).press("Enter");
      await dialog(`批量管理${name}`).waitFor();
      await page.keyboard.press("Escape");
      await dialog(`批量管理${name}`).waitFor({ state: "hidden" });
      await expectFocus(bulk);
    }
  } finally {
    await browser?.close();
    await app.close();
  }
});
