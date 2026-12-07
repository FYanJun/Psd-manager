const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");

const { createKeyboardController } = require(path.join(process.env.CLEANUP_REGRESSION_COMPILED_DIR, "lib/controllers/keyboard-controller.js"));

function fixture(overrides = {}) {
  const calls = [];
  const state = {
    vaultStorageState: "ready", openTypePicker: null, pendingConfirmation: null, activeDialog: "device", generatorPanelOpen: false,
    activePopover: null, searchQuery: "", filteredItems: [], selectedItemId: 1,
    selectedAccountId: 2, hasSelectedDevice: true,
    ...overrides,
  };
  const actionNames = ["closeGenerator", "closeOverlays", "cancelPendingConfirmation", "clearSearch", "confirmPendingAction", "saveActiveDialog", "selectDevice", "focusSearch", "openAddAccount", "openAddDevice", "openGenerator", "openBulkPassword", "openPassword", "openEditDevice"];
  const controller = createKeyboardController({
    read: () => state,
    write: patch => calls.push(patch),
    actions: Object.fromEntries(actionNames.map(name => [name, () => calls.push(name)])),
  });
  return { calls, handle: controller.handle };
}

function event(key, extra = {}) {
  return { key, metaKey: true, ctrlKey: false, shiftKey: false, target: null, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; }, ...extra };
}

test("business modal owns shortcuts even when focus is on a button rather than an input", () => {
  const previous = global.HTMLElement;
  global.HTMLElement = class {};
  try {
    const { calls, handle } = fixture();
    for (const key of ["n", "e", "b", "g", "u", "f", "k", "ArrowLeft", "ArrowRight"]) {
      handle(event(key));
      handle(event(key, { metaKey: false, ctrlKey: true, shiftKey: true }));
    }
    assert.deepEqual(calls, []);
    handle(event("Enter"));
    handle(event("Escape", { metaKey: false }));
    assert.deepEqual(calls, ["saveActiveDialog", "closeOverlays"]);
  } finally { global.HTMLElement = previous; }
});

test("ordinary workspace shortcuts and handled menu Escape preserve existing behavior", () => {
  const previous = global.HTMLElement;
  global.HTMLElement = class {};
  try {
    const { calls, handle } = fixture({ activeDialog: null });
    handle(event("n"));
    handle(event("n", { shiftKey: true }));
    handle(event("e"));
    handle(event("b"));
    handle(event("g"));
    handle(event("u"));
    handle(event("f"));
    handle(event("ArrowLeft"));
    handle(event("ArrowRight"));
    handle(event("Escape", { defaultPrevented: true }));
    assert.deepEqual(calls, ["openAddDevice", "openAddAccount", "openEditDevice", "openBulkPassword", "openGenerator", "openPassword", "focusSearch"]);
  } finally { global.HTMLElement = previous; }
});


test("removed history shortcuts leave Ctrl and Meta arrow keys unhandled", () => {
  const { calls, handle } = fixture({ activeDialog: null });
  for (const key of ["ArrowLeft", "ArrowRight"]) {
    for (const modifier of [{ metaKey: true, ctrlKey: false }, { metaKey: false, ctrlKey: true }]) {
      const arrow = event(key, modifier);
      handle(arrow);
      assert.equal(arrow.defaultPrevented, false);
    }
  }
  assert.deepEqual(calls, []);
});
