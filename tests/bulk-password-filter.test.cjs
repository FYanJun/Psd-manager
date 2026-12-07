const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const compiledDir = process.env.CLEANUP_REGRESSION_COMPILED_DIR;
if (!compiledDir) throw new Error("Run scripts/check-cleanup-regressions.mjs");
const { createPasswordController } = require(path.join(compiledDir, "lib/controllers/password-controller.js"));
const { getBulkPasswordMatchKey } = require(path.join(compiledDir, "lib/device-commands.js"));

function fixture() {
  function device(id, name, type, names) {
    return { id, uuid: `device-${id}`, deviceName: name, deviceType: type, ipAddress: `10.0.0.${id}`, tag: "", updatedAt: "2026-11-10", accounts: names.map((username, index) => ({
      id: index + 1, uuid: `account-${id}-${index}`, username, title: username || "未填写用户名", password: "old", tag: "", updatedAt: "2026-11-10", history: [], notes: "",
    })) };
  }
  const items = [device(1, "甲服务器", "服务器", ["Admin", "admin", ""]), device(2, "乙服务器", "服务器", ["Admin", "guest"]), device(3, "丙路由", "路由器", ["admin"])];
  const state = { items, selectedItem: items[0], selectedDeviceType: "全部设备", hasSelectedDevice: true, deviceTypeOptionsLength: 2,
    bulkPasswordForm: { deviceType: "全部设备", selectedKeys: [], password: "fresh", reason: "例行轮换" },
    bulkUsernameSearch: "", bulkTypeSearch: "" };
  const confirmations = [], messages = [];
  const port = { read: () => state, write: patch => Object.assign(state, patch), showStatus: text => messages.push(text), setPendingConfirmation: value => confirmations.push(value), setOpenTypePicker() {}, setActiveDialog() {}, setActivePopover() {},
    getGeneratorState: () => ({ target: "bulk-password", generatedPassword: "generated" }), closeGeneratorPanel() {} };
  return { state, controller: createPasswordController(port), confirmations, messages };
}
const names = matches => matches.map(match => `${match.deviceName}/${match.username}`);

const all = controller => controller.derivePasswordState().bulkPasswordAllMatches;
const selected = controller => controller.derivePasswordState().bulkPasswordSelectedMatches;

test("bulk dialog opens with no selected accounts and only the current selection contract", () => {
  const { state, controller } = fixture();
  assert.equal(all(controller).length, 6);
  assert.deepEqual(selected(controller), []);
  controller.openBulkAccountDialog();
  assert.deepEqual(Object.keys(state.bulkPasswordForm).sort(), ["deviceType", "password", "reason", "selectedKeys"]);
  assert.deepEqual(state.bulkPasswordForm.selectedKeys, []);
});

test("explicit UUID selections distinguish case and unnamed accounts", () => {
  const { controller } = fixture();
  controller.setBulkPasswordMatchesSelected(all(controller).filter(match => match.username === "Admin"), true);
  assert.deepEqual(names(selected(controller)), ["甲服务器/Admin", "乙服务器/Admin"]);
  controller.setBulkPasswordMatchesSelected(all(controller).filter(match => match.username === ""), true);
  assert.deepEqual(names(selected(controller)), ["甲服务器/Admin", "甲服务器/", "乙服务器/Admin"]);
});

test("type and search changes preserve selections without adding new accounts", () => {
  const { state, controller } = fixture();
  controller.setBulkPasswordMatchesSelected(all(controller).filter(match => match.username === "Admin"), true);
  state.bulkUsernameSearch = "路由器";
  controller.setBulkPasswordDeviceType("路由器");
  assert.equal(state.bulkUsernameSearch, "");
  assert.equal(selected(controller).length, 2);
  state.items[0].accounts.push({ ...state.items[0].accounts[0], id: 4, uuid: "new-account" });
  assert.equal(all(controller).length, 7);
  assert.equal(selected(controller).length, 2);
  controller.clearBulkPasswordFilters();
  assert.equal(state.bulkPasswordForm.deviceType, "全部设备");
  controller.removeBulkPasswordSelection([getBulkPasswordMatchKey(selected(controller)[0])]);
  assert.deepEqual(names(selected(controller)), ["乙服务器/Admin"]);
  controller.clearBulkPasswordMatches();
  assert.deepEqual(selected(controller), []);
});

test("deleted and fabricated targets cannot be silently selected", () => {
  const { state, controller } = fixture();
  const target = all(controller)[0];
  controller.setBulkPasswordMatchesSelected([target], true);
  state.items[0].accounts = state.items[0].accounts.filter(account => account.uuid !== target.accountUuid);
  assert.deepEqual(selected(controller), []);
  const keys = [...state.bulkPasswordForm.selectedKeys];
  controller.setBulkPasswordMatchesSelected([{ ...target, accountUuid: "invented" }], true);
  assert.deepEqual(state.bulkPasswordForm.selectedKeys, keys);
});

test("hidden selected targets save through frozen UUID confirmation", () => {
  const { state, controller, confirmations } = fixture();
  controller.setBulkPasswordMatchesSelected(all(controller).filter(match => match.username === "Admin"), true);
  controller.setBulkPasswordDeviceType("路由器");
  controller.saveBulkPasswordUpdate();
  const confirmation = confirmations[0];
  assert.equal(confirmation.accountTargets.length, 2);
  assert.deepEqual(confirmation.summaryItems.slice(0, 2), [{ label: "所选设备", value: "2 台" }, { label: "所选用户名", value: "1 种" }]);
  controller.clearBulkPasswordMatches();
  controller.clearBulkPasswordFilters();
  controller.setBulkPasswordMatchesSelected(all(controller), true);
  state.bulkPasswordForm.password = "different-draft";
  assert.equal(controller.executeBulkPasswordUpdate(confirmation), true);
  for (const item of state.items) for (const account of item.accounts) {
    assert.equal(account.password, account.username === "Admin" ? "fresh" : "old");
  }
});

test("generator refill and filter resets preserve the exact target snapshot and drafts", () => {
  const { state, controller } = fixture();
  controller.setBulkPasswordMatchesSelected(all(controller).filter(match => match.itemUuid === "device-2"), true);
  const keys = [...state.bulkPasswordForm.selectedKeys];
  controller.useGeneratedPasswordForBulkUpdate();
  controller.setBulkPasswordDeviceType("路由器");
  controller.clearBulkPasswordFilters();
  assert.equal(state.bulkPasswordForm.password, "generated");
  assert.equal(state.bulkPasswordForm.reason, "例行轮换");
  assert.deepEqual(state.bulkPasswordForm.selectedKeys, keys);
  controller.openBulkAccountDialog();
  assert.deepEqual(state.bulkPasswordForm.selectedKeys, []);
});

test("empty or removed selections cannot produce a password confirmation", () => {
  const { controller, confirmations, messages } = fixture();
  controller.saveBulkPasswordUpdate();
  assert.deepEqual(confirmations, []);
  assert.deepEqual(messages, ["请选择需要改密的账号"]);
});

test("cascade groups select exact valid snapshots idempotently across selection modes", () => {
  const { state, controller } = fixture();
  const all = controller.derivePasswordState().bulkPasswordAllMatches;
  const deviceGroup = all.filter(match => match.itemUuid === "device-1");
  const usernameGroup = all.filter(match => match.username === "Admin");
  controller.setBulkPasswordMatchesSelected(deviceGroup.slice(0, 1), true);
  controller.setBulkPasswordMatchesSelected(deviceGroup, true);
  controller.setBulkPasswordMatchesSelected(deviceGroup, true);
  assert.equal(controller.derivePasswordState().bulkPasswordSelectedMatches.length, 3);
  controller.setBulkPasswordMatchesSelected(usernameGroup, true);
  assert.equal(controller.derivePasswordState().bulkPasswordSelectedMatches.length, 4);
  controller.setBulkPasswordMatchesSelected(deviceGroup.slice(0, 1), false);
  assert.equal(controller.derivePasswordState().bulkPasswordSelectedMatches.length, 3);
  controller.setBulkPasswordMatchesSelected([{ ...all[0], accountUuid: "invented" }], true);
  assert.equal(controller.derivePasswordState().bulkPasswordSelectedMatches.length, 3);
  const draft = { password: state.bulkPasswordForm.password, reason: state.bulkPasswordForm.reason };
  controller.setBulkPasswordDeviceType("路由器");
  assert.equal(controller.derivePasswordState().bulkPasswordSelectedMatches.length, 3);
  assert.equal(state.bulkPasswordForm.password, draft.password);
  assert.equal(state.bulkPasswordForm.reason, draft.reason);
  const removed = all.find(match => match.itemUuid === "device-2");
  state.items[1].accounts = [];
  controller.setBulkPasswordMatchesSelected([removed], true);
  assert.equal(controller.derivePasswordState().bulkPasswordSelectedMatches.length, 2);
});
