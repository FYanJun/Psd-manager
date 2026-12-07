const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const { createDeviceController } = require(path.join(
  process.env.CLEANUP_REGRESSION_COMPILED_DIR, "lib/controllers/device-controller.js",
));

function fixture() {
  const first = { uuid: "first", deviceName: "NAS-01", deviceType: "旧类型", deviceTypeUuid: "old",
    tag: "旧类型", location: "一楼", model: "原型号", serialNumber: "SN-01",
    connections: [{ name: "管理", address: "node.example.test" }],
    accounts: [{ uuid: "account", password: "fixture", history: [] }] };
  const second = { ...first, uuid: "second", deviceName: "NAS-02", location: "二楼" };
  const other = { ...first, uuid: "other", deviceName: "NAS-03", deviceType: "新类型", deviceTypeUuid: "new" };
  const state = { items: [first, second, other], selectedItem: other, selectedDeviceType: "全部设备",
    deviceTypeOptions: [{ label: "新类型", uuid: "new", iconText: "N", color: "blue" }] };
  const feedback = { confirmation: null, message: "" };
  const controller = createDeviceController({
    read: () => state,
    write: patch => Object.assign(state, patch),
    iconClassForType: () => "icon-blue",
    showStatus: message => { feedback.message = message; },
    setPendingConfirmation: confirmation => { feedback.confirmation = confirmation; },
  });
  return { first, other, state, feedback, controller };
}

test("bulk edit freezes its targets and changes only their location", () => {
  const { first, other, state, feedback, controller } = fixture();
  const targets = ["first", "second"];
  assert.equal(controller.requestBulkEdit(targets, "location", " 三楼 "), true);
  targets[0] = "other";
  assert.equal(controller.executeBulkEdit(feedback.confirmation), true);
  assert.deepEqual(state.items.slice(0, 2).map(item => [item.deviceTypeUuid, item.location]), [["old", "三楼"], ["old", "三楼"]]);
  assert.equal(state.items[0].model, first.model);
  assert.equal(state.items[0].accounts, first.accounts);
  assert.equal(state.items[2], other);
});

test("bulk location update rejects invalid input, no-op changes and missing targets", () => {
  const { state, feedback, controller } = fixture();
  assert.equal(controller.requestBulkEdit(["first"], "location", "一\n楼"), false);
  assert.match(feedback.message, /设备位置/);
  assert.equal(controller.requestBulkEdit(["first"], "location", "一楼"), false);
  assert.equal(controller.requestBulkEdit(["first", "second"], "location", "三楼"), true);
  state.items = state.items.filter(item => item.uuid !== "second");
  const before = state.items;
  assert.throws(() => controller.executeBulkEdit(feedback.confirmation), /已不存在/);
  assert.equal(state.items, before);
  assert.equal(state.items[0].location, "一楼");
});

test("bulk model update previews only changed targets and preserves per-device fields", () => {
  const { first, other, state, feedback, controller } = fixture();
  state.items[1] = { ...state.items[1], model: "新型号" };
  const unchanged = state.items[1];
  assert.equal(controller.requestBulkEdit(["first"], "model", "超".repeat(121)), false);
  assert.match(feedback.message, /品牌／型号/);
  assert.equal(controller.requestBulkEdit(["first", "second"], "model", " 新型号 "), true);
  assert.deepEqual(feedback.confirmation.changes, [{ label: "旧类型 / NAS-01", from: "原型号", to: "新型号" }]);
  assert.equal(controller.executeBulkEdit(feedback.confirmation), true);
  assert.deepEqual({ ...state.items[0], updatedAt: undefined }, { ...first, updatedAt: undefined, model: "新型号" });
  assert.equal(state.items[1], unchanged);
  assert.equal(state.items[2], other);
});

test("bulk updates reject empty and whitespace-only values before preview and save", () => {
  const { state, feedback, controller } = fixture();
  const before = state.items;
  for (const field of ["location", "model"]) {
    for (const value of ["", "  "]) {
      assert.equal(controller.requestBulkEdit(["first"], field, value), false);
      assert.equal(feedback.confirmation, null);
      assert.match(feedback.message, /不能为空/);
      assert.throws(() => controller.executeBulkEdit({
        bulkDeviceEdit: { itemUuids: ["first"], field, value },
      }), /不能为空/);
    }
  }
  assert.equal(state.items, before);
});
