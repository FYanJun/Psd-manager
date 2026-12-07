const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const { readFileSync } = require("node:fs");

const compiledDir = process.env.CLEANUP_REGRESSION_COMPILED_DIR;
if (!compiledDir) {
  throw new Error("CLEANUP_REGRESSION_COMPILED_DIR is required; run scripts/check-cleanup-regressions.mjs");
}

const { clampNumber, isRecord } = require(path.join(compiledDir, "lib/utils.js"));
const { getErrorMessage } = require(path.join(compiledDir, "lib/utils.js"));
const { createDefaultAppSettings, loadAppSettings, normalizeAppSettings, parseAppSettings, resetAppSettings, saveAppSettings } = require(path.join(compiledDir, "lib/app-settings.js"));
const { countVaultAccounts, countVaultHistory, countAccountHistory } = require(path.join(compiledDir, "lib/vault.js"));
const {
  getTextInputValidationError,
} = require(path.join(compiledDir, "lib/input-validation.js"));
const {
  createDeviceTypeController,
} = require(path.join(compiledDir, "lib/controllers/device-type-controller.js"));
const {
  createSnapshotController,
} = require(path.join(compiledDir, "lib/controllers/snapshot-controller.js"));
const {
  createPasswordStrengthSession,
} = require(path.join(compiledDir, "lib/password-strength-session.js"));
const {
  createAutoLockSession,
} = require(path.join(compiledDir, "lib/auto-lock-session.js"));
const {
  createOverlayController,
  isContextMenuControlTarget,
} = require(path.join(compiledDir, "lib/controllers/overlay-controller.js"));
const {
  captureEditableSelection,
  replaceEditableSelection,
  selectedEditableText,
} = require(path.join(compiledDir, "lib/editable-context.js"));
const { createKeyboardController } = require(path.join(compiledDir, "lib/controllers/keyboard-controller.js"));
const { createWorkspaceLayoutController } = require(path.join(compiledDir, "lib/controllers/workspace-layout-controller.js"));
const { getPaneRatioBounds } = require(path.join(compiledDir, "lib/layout.js"));
const { WINDOW_MIN_WIDTH, WINDOW_MIN_HEIGHT, SIDEBAR_WIDTH, DEVICE_LIST_WIDTH, DETAIL_MIN_WIDTH } = require(path.join(compiledDir, "lib/constants.js"));

test("generator non-drag resize clamps and persists only actual finite changes", () => {
  const initial = createDefaultAppSettings().workspace.paneLayout;
  let layout = { ...initial };
  let saves = 0;
  const controller = createWorkspaceLayoutController({
    read: () => layout,
    write: next => { layout = next; },
    setResizingPane() {}, beforeResize() {},
    onResizeEnd: () => { saves++; },
  });
  controller.setGeneratorRatio(NaN);
  controller.setGeneratorRatio(Infinity);
  controller.setGeneratorRatio(layout.generatorRatio);
  assert.equal(saves, 0);
  controller.setGeneratorRatio(1);
  assert.equal(layout.generatorRatio, 0.48);
  assert.equal(saves, 1);
  controller.setGeneratorRatio(0.7);
  assert.equal(saves, 1);
  controller.setGeneratorRatio(0);
  assert.equal(layout.generatorRatio, 0.24);
  assert.equal(saves, 2);
  assert.equal(layout.sidebarRatio, initial.sidebarRatio);
  assert.equal(layout.listRatio, initial.listRatio);
});

test("window minimums agree with native configuration and preserve detail space", () => {
  const config = require(path.resolve("src-tauri/tauri.conf.json"));
  assert.equal(config.app.windows[0].minWidth, WINDOW_MIN_WIDTH);
  assert.equal(config.app.windows[0].minHeight, WINDOW_MIN_HEIGHT);
  assert.equal(WINDOW_MIN_WIDTH - SIDEBAR_WIDTH - DEVICE_LIST_WIDTH - 2, DETAIL_MIN_WIDTH);
  const settings = createDefaultAppSettings();
  settings.workspace.windowBounds = { x: 0, y: 0, width: WINDOW_MIN_WIDTH, height: WINDOW_MIN_HEIGHT };
  assert.deepEqual(parseAppSettings(settings).workspace.windowBounds, settings.workspace.windowBounds);
  assert.deepEqual(normalizeAppSettings(settings).workspace.windowBounds, settings.workspace.windowBounds);
  settings.workspace.windowBounds.width--;
  assert.equal(parseAppSettings(settings).workspace.windowBounds.width, WINDOW_MIN_WIDTH);
  settings.workspace.windowBounds.width = 786;
  assert.equal(parseAppSettings(settings).workspace.windowBounds.width, WINDOW_MIN_WIDTH);
  settings.workspace.windowBounds.width = 785;
  assert.throws(() => parseAppSettings(settings), /超出范围/);
  settings.workspace.windowBounds.width = WINDOW_MIN_WIDTH;
  settings.workspace.windowBounds.height--;
  assert.throws(() => parseAppSettings(settings), /超出范围/);
});

test("all draggable pane bounds pass strict settings parsing", () => {
  for (const pane of ["sidebar", "list", "generator"]) {
    const { min, max } = getPaneRatioBounds(pane);
    for (const ratio of [min, max]) {
      const settings = createDefaultAppSettings();
      settings.workspace.paneLayout[`${pane}Ratio`] = ratio;
      assert.equal(parseAppSettings(settings).workspace.paneLayout[`${pane}Ratio`], ratio);
    }
  }
  const legacy = createDefaultAppSettings();
  legacy.workspace.paneLayout.listRatio = 0.18;
  assert.equal(parseAppSettings(legacy).workspace.paneLayout.listRatio, getPaneRatioBounds("list").min);
  for (const [field, ratio] of [["sidebarRatio", 0.0999], ["sidebarRatio", 0.2001], ["listRatio", 0.1799], ["listRatio", 0.3801], ["generatorRatio", 0.2399], ["generatorRatio", 0.4801]]) {
    const settings = createDefaultAppSettings();
    settings.workspace.paneLayout[field] = ratio;
    assert.throws(() => parseAppSettings(settings), /超出范围/);
  }
});

test("icon sidebar and wide device list survive settings save and reload", async (context) => {
  const core = require("@tauri-apps/api/core");
  context.mock.method(core, "isTauri", () => false);
  const settings = createDefaultAppSettings();
  settings.workspace.paneLayout.sidebarRatio = getPaneRatioBounds("sidebar").min;
  settings.workspace.paneLayout.listRatio = getPaneRatioBounds("list").max;
  try {
    await saveAppSettings(settings);
    assert.deepEqual((await loadAppSettings()).workspace.paneLayout, settings.workspace.paneLayout);
  } finally {
    await resetAppSettings();
  }
});

test("pane drag release flushes the last frame into a persistable layout", () => {
  const originalWindow = global.window;
  const originalDocument = global.document;
  const listeners = new Map();
  let frameCallback = null;
  global.window = {
    innerWidth: 1024,
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: name => listeners.delete(name),
    requestAnimationFrame: callback => { frameCallback = callback; return 1; },
    cancelAnimationFrame() {},
    setTimeout: () => 1,
    clearTimeout() {},
  };
  global.document = { body: { classList: { add() {}, remove() {} } } };
  try {
    for (const [pane, clientX, expected, collapsed = false] of [["sidebar", -10000, null], ["list", 10000, null], ["list", 280, null, true], ["generator", -10000, 0.48]]) {
      let layout = { ...createDefaultAppSettings().workspace.paneLayout };
      let saved = null;
      const controller = createWorkspaceLayoutController({
        isSidebarCollapsed: () => collapsed,
        read: () => layout,
        write: next => { layout = next; },
        setResizingPane() {}, beforeResize() {},
        onResizeEnd: () => {
          const settings = createDefaultAppSettings();
          settings.workspace.paneLayout = layout;
          saved = parseAppSettings(settings).workspace.paneLayout;
        },
      });
      assert.ok(controller.style().includes(`--sidebar-width: ${collapsed ? 64 : 224}px`));
      controller.startResize(pane, { clientX: 200, preventDefault() {} });
      if (pane !== "generator") {
        assert.equal(listeners.size, 0);
        assert.equal(saved, null);
        assert.equal(layout.sidebarRatio, createDefaultAppSettings().workspace.paneLayout.sidebarRatio);
        assert.ok(controller.style().includes(`--device-list-width: ${DEVICE_LIST_WIDTH}px`));
        assert.equal(layout.listRatio, createDefaultAppSettings().workspace.paneLayout.listRatio);
        assert.doesNotMatch(controller.style(), /--list-share:/);
        assert.doesNotMatch(controller.style(), /--sidebar-share:/);
        continue;
      }
      listeners.get("pointermove")({ clientX });
      controller.stopResize();
      assert.equal(saved[`${pane}Ratio`], expected);
      assert.equal(listeners.size, 0);
      controller.restore(saved);
      assert.deepEqual(layout, saved);
    }
  } finally {
    global.window = originalWindow;
    global.document = originalDocument;
  }
});

test("pane resize cancellation restores the drag snapshot without persisting it", () => {
  const originalWindow = global.window;
  const originalDocument = global.document;
  const listeners = new Map();
  const bodyClasses = new Set();
  let frameCallback = null;
  global.window = {
    innerWidth: 1024,
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: name => listeners.delete(name),
    requestAnimationFrame: callback => { frameCallback = callback; return 1; },
    cancelAnimationFrame() {},
    setTimeout: () => 1,
    clearTimeout() {},
  };
  global.document = { body: { classList: {
    add: name => bodyClasses.add(name),
    remove: name => bodyClasses.delete(name),
  } } };
  try {
    const initial = { ...createDefaultAppSettings().workspace.paneLayout };
    let layout = { ...initial };
    let saves = 0;
    const controller = createWorkspaceLayoutController({
      read: () => layout,
      write: next => { layout = next; },
      setResizingPane() {}, beforeResize() {},
      onResizeEnd: () => { saves += 1; },
    });
    controller.startResize("generator", { clientX: 200, preventDefault() {} });
    listeners.get("pointermove")({ clientX: 100 });
    frameCallback?.();
    assert.notEqual(layout.generatorRatio, initial.generatorRatio);
    assert.equal(bodyClasses.has("is-resizing-pane"), true);
    assert.equal(controller.cancelResize(), true);
    assert.equal(layout.generatorRatio, initial.generatorRatio);
    assert.equal(saves, 0);
    assert.equal(bodyClasses.has("is-resizing-pane"), false);
    assert.equal(listeners.size, 0);
    assert.equal(controller.cancelResize(), false);
  } finally {
    global.window = originalWindow;
    global.document = originalDocument;
  }
});

test("pointer cancellation follows the same rollback path as Escape", () => {
  const originalWindow = global.window;
  const originalDocument = global.document;
  const listeners = new Map();
  let layout = { ...createDefaultAppSettings().workspace.paneLayout };
  const initial = { ...layout };
  let saves = 0;
  global.window = {
    innerWidth: 1024,
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: name => listeners.delete(name),
    requestAnimationFrame: callback => { callback(); return 1; },
    cancelAnimationFrame() {},
    setTimeout: () => 1,
    clearTimeout() {},
  };
  global.document = { body: { classList: { add() {}, remove() {} } } };
  try {
    const controller = createWorkspaceLayoutController({
      read: () => layout,
      write: next => { layout = next; },
      setResizingPane() {},
      beforeResize() {},
      onResizeEnd: () => { saves += 1; },
    });
    controller.startResize("generator", { clientX: 200, preventDefault() {} });
    listeners.get("pointermove")({ clientX: 100 });
    assert.notEqual(layout.generatorRatio, initial.generatorRatio);
    listeners.get("pointercancel")();
    assert.deepEqual(layout, initial);
    assert.equal(saves, 0);
    assert.equal(listeners.size, 0);
  } finally {
    global.window = originalWindow;
    global.document = originalDocument;
  }
});

test("clipboard adapter uses the browser fallback outside Tauri", async () => {
  const originalClipboard = global.navigator?.clipboard;
  const originalIsTauri = globalThis.isTauri;
  const calls = [];
  global.navigator.clipboard = {
    readText: async () => { calls.push("read"); return "demo"; },
    writeText: async value => { calls.push(["write", value]); },
  };
  globalThis.isTauri = false;
  try {
    const clipboard = require(path.join(compiledDir, "lib/clipboard.js"));
    assert.equal(await clipboard.readClipboardText(), "demo");
    await clipboard.writeClipboardText("value");
    assert.deepEqual(calls, ["read", ["write", "value"]]);
  } finally {
    global.navigator.clipboard = originalClipboard;
    globalThis.isTauri = originalIsTauri;
  }
});

test("desktop clipboard uses native commands and never falls back to WebKit on failure", async (context) => {
  const core = require("@tauri-apps/api/core");
  const calls = [];
  context.mock.method(core, "isTauri", () => true);
  context.mock.method(core, "invoke", async (command, args) => {
    calls.push([command, args]);
    if (command.endsWith("read_text")) return "native text";
  });
  const clipboard = require(path.join(compiledDir, "lib/clipboard.js"));
  assert.equal(await clipboard.readClipboardText(), "native text");
  await clipboard.writeClipboardText("demo value");
  assert.deepEqual(calls.map(([command]) => command), [
    "plugin:clipboard-manager|read_text", "plugin:clipboard-manager|write_text",
  ]);
  assert.equal(calls[1][1].text, "demo value");
  context.mock.method(core, "invoke", async () => { throw Error("native failure"); });
  await assert.rejects(clipboard.readClipboardText(), /native failure/);
  await assert.rejects(clipboard.writeClipboardText("demo"), /native failure/);
});

test("clipboard availability checks actual text and treats missing formats and failures as empty", async (context) => {
  const core = require("@tauri-apps/api/core");
  context.mock.method(core, "isTauri", () => true);
  let content = "";
  let failure = false;
  context.mock.method(core, "invoke", async () => {
    if (failure) throw new Error("no text available");
    return content;
  });
  const { hasClipboardText } = require(path.join(compiledDir, "lib/clipboard.js"));
  assert.equal(await hasClipboardText(), false);
  content = "copied elsewhere";
  assert.equal(await hasClipboardText(), true);
  content = " \n";
  assert.equal(await hasClipboardText(), true);
  content = null;
  assert.equal(await hasClipboardText(), false);
  failure = true;
  assert.equal(await hasClipboardText(), false);
});

test("browser clipboard probing does not request a new read permission", async (context) => {
  const core = require("@tauri-apps/api/core");
  context.mock.method(core, "isTauri", () => false);
  let permission = "prompt";
  let reads = 0;
  const originalPermissions = Object.getOwnPropertyDescriptor(global.navigator, "permissions");
  const originalClipboard = Object.getOwnPropertyDescriptor(global.navigator, "clipboard");
  Object.defineProperty(global.navigator, "permissions", {
    configurable: true,
    value: { query: async () => ({ state: permission }) },
  });
  Object.defineProperty(global.navigator, "clipboard", {
    configurable: true,
    value: { readText: async () => { reads += 1; return "text"; } },
  });
  const { hasClipboardText } = require(path.join(compiledDir, "lib/clipboard.js"));
  try {
    assert.equal(await hasClipboardText(), false);
    assert.equal(reads, 0);
    permission = "granted";
    assert.equal(await hasClipboardText(), true);
    assert.equal(reads, 1);
  } finally {
    if (originalPermissions) Object.defineProperty(global.navigator, "permissions", originalPermissions);
    else delete global.navigator.permissions;
    if (originalClipboard) Object.defineProperty(global.navigator, "clipboard", originalClipboard);
    else delete global.navigator.clipboard;
  }
});

test("keyboard Escape closes the active popover first and respects handled events", () => {
  const writes = [];
  const controller = createKeyboardController({
    read: () => ({
      vaultStorageState: "ready",
      openTypePicker: "device",
      pendingConfirmation: null,
      activeDialog: "device",
      generatorPanelOpen: false,
      activePopover: "editable-context",
      searchQuery: "",
      filteredItems: [],
      selectedItemId: 0,
      selectedAccountId: 0,
      hasSelectedDevice: false,
    }),
    write: patch => writes.push(patch),
    actions: {
      cancelPaneResize: () => false,
      closeGenerator() {}, closeOverlays() {}, cancelPendingConfirmation() {}, clearSearch() {},
      confirmPendingAction() {}, saveActiveDialog() {}, selectDevice() {}, focusSearch() {},
      openAddAccount() {}, openAddDevice() {}, openGenerator() {},
      openBulkPassword() {}, openPassword() {}, openEditDevice() {},
    },
  });
  const event = { key: "Escape", defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  const originalHTMLElement = global.HTMLElement;
  global.HTMLElement = class {};
  try {
    controller.handle(event);
  } finally {
    global.HTMLElement = originalHTMLElement;
  }
  assert.deepEqual(writes, [{ activePopover: null }]);
  writes.length = 0;
  controller.handle({ key: "Escape", defaultPrevented: true, preventDefault() {} });
  assert.deepEqual(writes, []);
});

test("Escape cancels pane resizing before closing another surface", () => {
  const calls = [];
  const controller = createKeyboardController({
    read: () => ({
      vaultStorageState: "ready", openTypePicker: null, pendingConfirmation: null, activeDialog: null, generatorPanelOpen: true,
      activePopover: null, searchQuery: "", filteredItems: [], selectedItemId: 0,
      selectedAccountId: 0, hasSelectedDevice: false,
    }),
    write() {},
    actions: {
      cancelPaneResize: () => { calls.push("cancel-resize"); return true; },
      closeGenerator: () => calls.push("close-generator"), closeOverlays() {}, cancelPendingConfirmation() {}, clearSearch() {},
      confirmPendingAction() {}, saveActiveDialog() {}, selectDevice() {}, focusSearch() {},
      openAddAccount() {}, openAddDevice() {}, openGenerator() {},
      openBulkPassword() {}, openPassword() {}, openEditDevice() {},
    },
  });
  const event = { key: "Escape", defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  controller.handle(event);
  assert.equal(event.defaultPrevented, true);
  assert.deepEqual(calls, ["cancel-resize"]);
});

test("editable context preserves selection and dispatches input on replacement", () => {
  const events = [];
  const target = {
    type: "text",
    value: "hello world",
    ownerDocument: { activeElement: null },
    selectionStart: 6,
    selectionEnd: 11,
    focus() { this.focused = true; },
    setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; },
    setRangeText(value, start, end) {
      this.value = this.value.slice(0, start) + value + this.value.slice(end);
    },
    dispatchEvent(event) { events.push(event.type); },
  };
  target.ownerDocument.activeElement = target;
  const selection = captureEditableSelection(target);
  assert.equal(selectedEditableText(target, selection), "world");
  replaceEditableSelection(target, selection, "there");
  assert.equal(target.value, "hello there");
  assert.equal(target.focused, true);
  assert.deepEqual(events, ["input"]);
});

test("right-clicking an unfocused editable field inserts at its end instead of replacing its value", () => {
  const target = {
    type: "search", value: "existing query", ownerDocument: { activeElement: null },
    selectionStart: 0, selectionEnd: 0,
    setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; },
    focus() { this.ownerDocument.activeElement = this; },
    setRangeText(value, start, end) {
      this.value = this.value.slice(0, start) + value + this.value.slice(end);
    },
    dispatchEvent() {},
  };
  const selection = captureEditableSelection(target);
  assert.deepEqual(selection, { start: 14, end: 14 });
  replaceEditableSelection(target, selection, " more");
  assert.equal(target.value, "existing query more");
});

test("paste restores a lost caret and preserves text on both sides", () => {
  for (const [start, end, expected] of [[0, 0, "!hello world"], [5, 5, "hello! world"], [6, 11, "hello !"], [11, 11, "hello world!"]]) {
    const target = {
      type: "search", value: "hello world", ownerDocument: { activeElement: null }, selectionStart: start, selectionEnd: end,
      focus() { this.ownerDocument.activeElement = this; this.selectionStart = 0; this.selectionEnd = this.value.length; },
      setSelectionRange(nextStart, nextEnd) { this.selectionStart = nextStart; this.selectionEnd = nextEnd; },
      setRangeText(value, nextStart, nextEnd) {
        assert.equal(this.selectionStart, nextStart);
        assert.equal(this.selectionEnd, nextEnd);
        this.value = this.value.slice(0, nextStart) + value + this.value.slice(nextEnd);
      },
      dispatchEvent() {},
    };
    target.ownerDocument.activeElement = target;
    const selection = captureEditableSelection(target);
    target.ownerDocument.activeElement = null;
    target.selectionStart = 0;
    target.selectionEnd = target.value.length;
    replaceEditableSelection(target, selection, "!");
    assert.equal(target.value, expected);
  }
});

test("numeric editing preserves whole-value copy and cut semantics", () => {
  const target = {
    type: "number", value: "123", selectionStart: null, selectionEnd: null,
    focus() {}, dispatchEvent() {},
  };
  const selection = captureEditableSelection(target);
  assert.equal(selectedEditableText(target, selection), "123");
  replaceEditableSelection(target, selection, "");
  assert.equal(target.value, "");
});

test("context menu target detection includes SVG controls", () => {
  const originalElement = global.Element;
  class FakeElement {
    constructor(matches) { this.matches = new Set(matches); }
    closest(selector) {
      return selector.split(", ").some(candidate => this.matches.has(candidate)) ? this : null;
    }
  }
  global.Element = FakeElement;
  try {
    assert.equal(isContextMenuControlTarget(new FakeElement(["button"])), true);
    assert.equal(isContextMenuControlTarget(new FakeElement(["input"])), true);
    assert.equal(isContextMenuControlTarget(new FakeElement([])), false);
  } finally {
    global.Element = originalElement;
  }
});

test("editable text inputs enable paste only after clipboard text is confirmed", async () => {
  const originalElement = global.Element;
  const originalWindow = global.window;
  class FakeInput {
    type = "text";
    value = "admin";
    selectionStart = 0;
    selectionEnd = 5;
    readOnly = false;
    disabled = false;
    isConnected = true;
    getAttribute() { return null; }
    matches(selector) { return selector === "input, textarea"; }
    closest(selector) {
      return selector.includes("input[type='text']") ? this : null;
    }
  }
  global.Element = FakeInput;
  global.window = { innerWidth: 800, innerHeight: 600 };
  try {
    const writes = [];
    const state = { activePopover: null, editableContext: null };
    const target = new FakeInput();
    const controller = createOverlayController({
      read: () => state,
      write: patch => {
        writes.push(patch);
        Object.assign(state, patch);
      },
      hasSelectedDevice: () => false,
      hasAccount: () => false,
      selectDevice() {},
      selectAccount() {},
      setEditableContextTarget() {},
      hasClipboardText: async () => true,
    });
    const event = {
      target,
      clientX: 20,
      clientY: 30,
      preventDefault() { this.prevented = true; },
    };
    controller.handleGlobalContextMenu(event);
    assert.equal(event.prevented, true);
    assert.equal(writes.at(-1).activePopover, "editable-context");
    assert.deepEqual(writes[0].editableContext, {
      kind: "text",
      canCopy: true,
      canCut: true,
      canPaste: false,
      canSelectAll: true,
      canClearSearch: false,
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(writes.at(-1).editableContext.canPaste, true);
  } finally {
    global.Element = originalElement;
    global.window = originalWindow;
  }
});

test("editing menu gates clipboard and selection actions for empty, readonly, disabled and hidden fields", async () => {
  const originalElement = global.Element;
  class FakeInput {
    type = "text";
    value = "admin";
    selectionStart = 0;
    selectionEnd = 5;
    readOnly = false;
    disabled = false;
    isConnected = true;
    getAttribute() { return null; }
    matches(selector) { return selector === "input, textarea" || selector === `input[type='${this.type}']`; }
    closest(selector) { return selector.includes("input[type='text']") ? this : null; }
  }
  global.Element = FakeInput;
  try {
    for (const [properties, hasText, expected] of [
      [{}, false, [true, true, false, true, false]],
      [{ selectionStart: 2, selectionEnd: 2 }, true, [false, false, true, true, false]],
      [{ value: "", selectionStart: 0, selectionEnd: 0 }, true, [false, false, true, false, false]],
      [{ readOnly: true }, true, [true, false, false, true, false]],
      [{ disabled: true }, true, [false, false, false, false, false]],
      [{ type: "password" }, true, [false, false, true, true, false]],
      [{ type: "search", readOnly: true }, true, [true, false, false, true, false]],
      [{ type: "search" }, true, [true, true, true, true, true]],
    ]) {
      const target = Object.assign(new FakeInput(), properties);
      const state = { activePopover: null, editableContext: null };
      let probes = 0;
      const controller = createOverlayController({
        read: () => state,
        write: patch => Object.assign(state, patch),
        hasSelectedDevice: () => false, hasAccount: () => false,
        selectDevice() {}, selectAccount() {}, setEditableContextTarget() {},
        hasClipboardText: async () => { probes += 1; return hasText; },
      });
      controller.handleGlobalContextMenu({ target, clientX: 0, clientY: 0, preventDefault() {} });
      await new Promise(resolve => setImmediate(resolve));
      assert.deepEqual(["canCopy", "canCut", "canPaste", "canSelectAll", "canClearSearch"].map(key => state.editableContext[key]), expected);
      assert.equal(probes, target.readOnly || target.disabled ? 0 : 1);
    }
  } finally {
    global.Element = originalElement;
  }
});

test("right-click preserves the focused editable selection before WebKit changes it", () => {
  const originalElement = global.Element;
  class FakeInput {
    type = "search"; value = "abcdef"; selectionStart = 2; selectionEnd = 2;
    readOnly = false; disabled = false; isConnected = true;
    ownerDocument = { activeElement: this };
    focus() { this.ownerDocument.activeElement = this; }
    setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; }
    getAttribute() { return null; }
    matches(selector) { return selector === "input[type='search']" || selector === "input, textarea"; }
    closest(selector) { return selector.includes("input[type='search']") ? this : null; }
  }
  global.Element = FakeInput;
  try {
    for (const [start, end, focused, button, ctrlKey, pointer, expected, offset = 0] of [
      [2, 2, true, 2, false, true, { start: 2, end: 2 }],
      [2, 2, true, 2, false, true, { start: 2, end: 2 }, 0.5],
      [1, 4, true, 2, false, true, { start: 1, end: 4 }],
      [1, 4, true, 2, false, true, { start: 1, end: 4 }, 1],
      [1, 4, false, 2, false, true, { start: 6, end: 6 }],
      [1, 4, true, 0, true, true, { start: 1, end: 4 }],
      [1, 4, true, 2, false, false, { start: 1, end: 4 }],
    ]) {
      const target = Object.assign(new FakeInput(), { selectionStart: start, selectionEnd: end });
      target.ownerDocument.activeElement = focused ? target : null;
      const state = { activePopover: null, editableContext: null };
      let capturedSelection = null;
      const controller = createOverlayController({
        read: () => state,
        write: patch => Object.assign(state, patch),
        hasSelectedDevice: () => false, hasAccount: () => false,
        selectDevice() {}, selectAccount() {},
        setEditableContextTarget: element => {
          capturedSelection = element ? captureEditableSelection(element) : null;
        },
        hasClipboardText: async () => false,
      });
      const press = { target, button, ctrlKey, clientX: 30, clientY: 40 + offset };
      if (pointer) controller.handleGlobalPointerDown(press);
      controller.handleGlobalMouseDown({ ...press, clientY: 40 });
      target.selectionStart = 5;
      target.selectionEnd = 6;
      controller.handleGlobalContextMenu({ ...press, clientY: 40, preventDefault() {} });
      assert.deepEqual(capturedSelection, expected);
      assert.equal(target.selectionStart, expected.start);
      assert.equal(target.selectionEnd, expected.end);
      assert.equal(state.editableContext.canCopy, expected.start !== expected.end);
      assert.equal(state.editableContext.canCut, expected.start !== expected.end);
      controller.handleGlobalMouseDown(press);
      target.setSelectionRange(4, 5);
      controller.handleGlobalContextMenu({ ...press, button: 0, ctrlKey: false, preventDefault() {} });
      assert.deepEqual(capturedSelection, { start: 4, end: 5 });
    }
  } finally {
    global.Element = originalElement;
  }
});

test("overlay mouse fallback listener is mounted once and removed with pointer and context listeners", () => {
  const originalWindow = global.window;
  const listeners = new Map();
  global.window = {
    addEventListener(name, callback) { assert.equal(listeners.has(name), false); listeners.set(name, callback); },
    removeEventListener(name, callback) { assert.equal(listeners.get(name), callback); listeners.delete(name); },
  };
  try {
    const controller = createOverlayController({});
    controller.mount();
    controller.mount();
    assert.deepEqual([...listeners.keys()], ["pointerdown", "mousedown", "contextmenu"]);
    controller.destroy();
    controller.destroy();
    assert.equal(listeners.size, 0);
  } finally {
    global.window = originalWindow;
  }
});

test("late clipboard probes cannot enable closed, replaced, detached or locked editing menus", async () => {
  const originalElement = global.Element;
  class FakeInput {
    type = "text"; value = "text"; selectionStart = 0; selectionEnd = 0;
    readOnly = false; disabled = false; isConnected = true;
    getAttribute() { return null; }
    matches(selector) { return selector === "input, textarea"; }
    closest(selector) { return selector.includes("input[type='text']") ? this : null; }
  }
  global.Element = FakeInput;
  try {
    for (const transition of ["close", "reopen", "detach", "readonly", "disable", "reject"]) {
      const state = { activePopover: null, editableContext: null };
      const pending = [];
      const target = new FakeInput();
      const controller = createOverlayController({
        read: () => state, write: patch => Object.assign(state, patch),
        hasSelectedDevice: () => false, hasAccount: () => false,
        selectDevice() {}, selectAccount() {}, setEditableContextTarget() {},
        hasClipboardText: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
      });
      const event = { target, clientX: 0, clientY: 0, preventDefault() {} };
      controller.handleGlobalContextMenu(event);
      if (transition === "close") state.activePopover = null;
      if (transition === "reopen") controller.handleGlobalContextMenu(event);
      if (transition === "detach") target.isConnected = false;
      if (transition === "readonly") target.readOnly = true;
      if (transition === "disable") target.disabled = true;
      if (transition === "reject") pending[0].reject(new Error("unavailable"));
      else pending[0].resolve(true);
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(state.editableContext.canPaste, false, transition);
      if (transition === "reopen") {
        pending[1].resolve(true);
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(state.editableContext.canPaste, true);
      }
    }
  } finally {
    global.Element = originalElement;
  }
});


test("account checkbox context menus do not open account actions", () => {
  const originalElement = global.Element;
  class FakeElement {
    closest(selector) {
      return selector.includes("account-select-box") ? this : null;
    }
  }
  global.Element = FakeElement;
  try {
    const writes = [];
    const controller = createOverlayController({
      read: () => ({ activePopover: null }),
      write: patch => writes.push(patch),
      hasSelectedDevice: () => true,
      hasAccount: () => true,
      selectDevice() {},
      selectAccount() {},
    });
    const event = {
      target: new FakeElement(),
      preventDefault() { this.prevented = true; },
      stopPropagation() { this.stopped = true; },
    };
    controller.openAccountContextMenu(1, event);
    assert.equal(event.prevented, true);
    assert.equal(event.stopped, true);
    assert.deepEqual(writes, []);
  } finally {
    global.Element = originalElement;
  }
});

test("settings discard only the known legacy font preference and preserve other fields", () => {
  const defaults = createDefaultAppSettings();
  assert.equal("fontSize" in defaults.interface, false);
  assert.deepEqual(parseAppSettings(defaults), defaults);
  for (const value of [10, 13, 15, 17, 19, 20]) {
    const input = { ...defaults, interface: { ...defaults.interface, theme: "dark", fontSize: value }, workspace: { ...defaults.workspace, rememberLayout: false } };
    const parsed = parseAppSettings(input);
    assert.equal("fontSize" in parsed.interface, false);
    assert.equal(parsed.interface.theme, "dark");
    assert.equal(parsed.workspace.rememberLayout, false);
    assert.equal(input.interface.fontSize, value);
    assert.equal("fontSize" in normalizeAppSettings(input).interface, false);
    assert.deepEqual(parseAppSettings(parsed), parsed);
  }
  for (const value of [9, 21, 14.5, null, "large", true]) {
    assert.throws(() => parseAppSettings({ ...defaults, interface: { ...defaults.interface, fontSize: value } }));
  }
  assert.throws(() => parseAppSettings({ ...defaults, interface: { ...defaults.interface, fontScale: 15 } }));
  assert.throws(() => parseAppSettings({ ...defaults, schemaVersion: 2 }));
  assert.throws(() => parseAppSettings({ ...defaults, schemaVersion: 3 }));
});

test("settings save and reset without reviving a legacy font preference", async () => {
  const defaults = createDefaultAppSettings();
  await saveAppSettings({ ...defaults, interface: { ...defaults.interface, theme: "dark", fontSize: 20 } });
  const loaded = await loadAppSettings();
  assert.equal("fontSize" in loaded.interface, false);
  assert.equal(loaded.interface.theme, "dark");
  await resetAppSettings();
  assert.deepEqual(await loadAppSettings(), defaults);
  assert.equal("fontSize" in (await loadAppSettings()).interface, false);
});

test("legacy background flags are discarded without affecting other preferences", async () => {
  const defaults = createDefaultAppSettings();
  assert.equal("lowMemoryBackground" in defaults.interface, false);
  for (const flag of [true, false]) {
    const input = { ...defaults, interface: { ...defaults.interface, theme: "dark", lowMemoryBackground: flag } };
    const parsed = parseAppSettings(input);
    assert.equal("lowMemoryBackground" in parsed.interface, false);
    assert.equal(parsed.interface.theme, "dark");
    assert.equal(input.interface.lowMemoryBackground, flag);
    await saveAppSettings(input);
    assert.deepEqual(await loadAppSettings(), parsed);
  }
  for (const invalid of [null, 0, "false", {}]) {
    assert.throws(() => parseAppSettings({ ...defaults, interface: { ...defaults.interface, lowMemoryBackground: invalid } }));
  }
  await resetAppSettings();
  assert.equal("lowMemoryBackground" in (await loadAppSettings()).interface, false);
});

test("legacy density is validated and discarded while other preferences survive", async () => {
  const defaults = createDefaultAppSettings();
  assert.equal("density" in defaults.interface, false);
  assert.deepEqual(parseAppSettings(defaults), defaults);
  for (const density of ["standard", "compact"]) {
    const input = { ...defaults, interface: { ...defaults.interface, theme: "dark", density } };
    const parsed = parseAppSettings(input);
    assert.equal("density" in parsed.interface, false);
    assert.equal(parsed.interface.theme, "dark");
    assert.equal(input.interface.density, density);
    await saveAppSettings(input);
    assert.deepEqual(await loadAppSettings(), parsed);
  }
  for (const invalid of [null, 0, true, "dense", {}]) {
    assert.throws(() => parseAppSettings({ ...defaults, interface: { ...defaults.interface, density: invalid } }));
  }
  assert.throws(() => parseAppSettings({ ...defaults, interface: { ...defaults.interface, densityMode: "compact" } }));
  await resetAppSettings();
  assert.equal("density" in (await loadAppSettings()).interface, false);
});

test("shared primitives preserve object guards and clamp expression semantics", () => {
  assert.equal(isRecord({}), true);
  assert.equal(isRecord(Object.create(null)), true);
  assert.equal(isRecord(null), false);
  assert.equal(isRecord([]), false);
  assert.equal(isRecord("value"), false);

  assert.equal(clampNumber(5, 0, 10), 5);
  assert.equal(clampNumber(-1, 0, 10), 0);
  assert.equal(clampNumber(11, 0, 10), 10);
  assert.ok(Number.isNaN(clampNumber(Number.NaN, 0, 10)));
  assert.equal(clampNumber(5, 10, 0), 0);
});

test("error conversion preserves empty messages and caller fallback", () => {
  assert.equal(getErrorMessage(new Error(""), "fallback"), "");
  const errorWithThrowingString = new Error("original message");
  errorWithThrowingString.toString = () => { throw new Error("unexpected conversion"); };
  assert.equal(getErrorMessage(errorWithThrowingString ?? String(errorWithThrowingString)), "original message");
  assert.equal(getErrorMessage(null, "fallback"), "fallback");
  assert.equal(getErrorMessage(undefined, "fallback"), "fallback");
  assert.equal(getErrorMessage(null, String(null)), "null");
  assert.equal(getErrorMessage(undefined, String(undefined)), "undefined");
  assert.equal(getErrorMessage(undefined), "");
  assert.equal(getErrorMessage(0), "0");
  assert.equal(getErrorMessage("failure"), "failure");
});

test("statistics exclude placeholders and preserve selected-account counting", () => {
  const blank = { username: "", password: "", title: "未填写用户名", tag: "", notes: "", history: [] };
  const real = { ...blank, username: "admin", history: [{ password: "old" }] };
  const items = [{ accounts: [blank, real] }, { accounts: [] }];
  assert.equal(countVaultAccounts(items), 1);
  assert.equal(countVaultHistory(items), 1);
  assert.equal(countAccountHistory([real, real]), 2);
  assert.equal(countVaultAccounts([]), 0);
});

test("text input validation keeps empty, multiline, and Unicode code point rules", () => {
  assert.equal(getTextInputValidationError("", 120), null);
  assert.equal(getTextInputValidationError("bad\nvalue", 120), "不能包含换行或不可见控制字符");
  assert.equal(getTextInputValidationError("😀", 1), null);
  assert.equal(getTextInputValidationError("😀😀", 1), "不能超过 1 个字符");
  assert.equal(getTextInputValidationError("第一行\n第二行", 20, true), null);
  assert.equal(getTextInputValidationError("第一行\u0000第二行", 20, true), "不能包含不可见控制字符");
});

function createState(overrides = {}) {
  return {
    items: [],
    customDeviceTypes: [],
    selectedDeviceType: "全部设备",
    selectedId: 0,
    selectedAccountIds: [],
    typeForm: {
      originalUuid: null,
      originalLabel: null,
      label: "",
      color: "blue",
    },
    ...overrides,
  };
}

function createPort(state) {
  const calls = {
    writes: [],
    statuses: [],
    pending: [],
    dialogs: [],
    popovers: [],
  };
  const port = {
    read: () => state,
    write: (patch) => {
      calls.writes.push(patch);
      Object.assign(state, patch);
    },
    setActiveDialog: (dialog) => calls.dialogs.push(dialog),
    setActivePopover: (popover) => calls.popovers.push(popover),
    setPendingConfirmation: (confirmation) => calls.pending.push(confirmation),
    showStatus: (message, duration) => calls.statuses.push({ message, duration }),
    createSafetySnapshot: async () => ({ id: "snapshot-1" }),
    offerSnapshotUndo: () => undefined,
  };
  return { port, calls };
}

function runValidation(method, form, customDeviceTypes = []) {
  const state = createState({ typeForm: form, customDeviceTypes });
  const { port, calls } = createPort(state);
  createDeviceTypeController(port)[method]();
  return calls.statuses;
}

const validNewForm = {
  originalUuid: null,
  originalLabel: null,
  label: "新类型",
  color: "blue",
};

test("saveDeviceType and executeSaveDeviceType share validation wording and order", () => {
  const cases = [
    [".label", { ...validNewForm, label: "", color: "invalid" }, "请输入设备类型名称"],
    [".iconPreset", { ...validNewForm, iconPreset: "unknown", color: "invalid" }, "请选择有效的预设图标"],
    [".color", { ...validNewForm, color: "invalid" }, "请选择有效的设备类型颜色"],
    [
      ".duplicate",
      { ...validNewForm, label: "已有类型" },
      "设备类型已存在",
      [{ uuid: "existing", label: "已有类型", iconText: "有", color: "blue" }],
    ],
  ];

  for (const [, form, expected, customDeviceTypes = []] of cases) {
    const saveStatuses = runValidation("saveDeviceType", form, customDeviceTypes);
    const executeStatuses = runValidation("executeSaveDeviceType", form, customDeviceTypes);
    assert.deepEqual(saveStatuses, [{ message: expected, duration: expected.includes("不能") ? 5000 : undefined }]);
    assert.deepEqual(executeStatuses, saveStatuses);
  }
});

test("executeSaveDeviceType reports a disappeared UUID before validating its stale draft", () => {
  const state = createState({
    typeForm: {
      ...validNewForm,
      originalUuid: "missing-type",
      originalLabel: "已删除类型",
      label: "",
    },
  });
  const { port, calls } = createPort(state);
  createDeviceTypeController(port).executeSaveDeviceType();
  assert.deepEqual(calls.statuses, [
    { message: "保存失败：待修改的设备类型已不存在", duration: 5000 },
  ]);
  assert.equal(calls.writes.length, 0);
});

test("editing a type derives its default icon from the confirmed name and updates linked devices", () => {
  const originalType = { uuid: "type-1", label: "服务器", iconText: "旧", color: "blue" };
  const state = createState({
    customDeviceTypes: [originalType],
    items: [{
      uuid: "device-1",
      id: 1,
      title: "主机",
      deviceName: "主机",
      deviceType: "服务器",
      deviceTypeUuid: "type-1",
      assetCode: "",
      location: "",
      username: "",
      password: "",
      ipAddress: "",
      tag: "服务器",
      iconText: originalType.iconText,
      iconClass: "icon-terminal",
      updatedAt: "",
      notes: "",
      history: [],
      accounts: [],
    }],
    selectedDeviceType: "服务器",
    typeForm: {
      originalUuid: "type-1",
      originalLabel: "服务器",
      label: " 🌐云服务器 ",
      color: "cyan",
    },
  });
  const { port, calls } = createPort(state);
  const controller = createDeviceTypeController(port);

  controller.saveDeviceType();
  assert.equal(calls.writes.length, 0);
  assert.equal(calls.pending.length, 1);
  assert.equal(calls.pending[0].action, "save-device-type");
  assert.deepEqual(calls.pending[0].typeDraft, state.typeForm);
  assert.deepEqual(calls.pending[0].changes.find(change => change.label === "图标"), {
    label: "图标", from: "旧", to: "🌐",
  });

  controller.executeSaveDeviceType(calls.pending[0]);
  assert.equal(calls.writes.length, 1);
  assert.deepEqual(state.customDeviceTypes, [{
    uuid: "type-1",
    label: "🌐云服务器",
    iconText: "🌐",
    color: "cyan",
  }]);
  assert.equal(state.items[0].deviceType, "🌐云服务器");
  assert.equal(state.items[0].deviceTypeUuid, "type-1");
  assert.equal(state.items[0].iconText, "🌐");
  assert.equal(state.items[0].tag, "🌐云服务器");
  assert.equal(state.selectedDeviceType, "🌐云服务器");
  assert.deepEqual(calls.dialogs, [null]);
});

function createSnapshotPort(overrides = {}) {
  const state = {
    items: [],
    customDeviceTypes: [],
    snapshots: [],
    ...overrides,
  };
  const calls = { writes: [], statuses: [], applied: [], dialogs: [], pending: [], dirty: 0 };
  const port = {
    read: () => state,
    writeSnapshots: (snapshots) => {
      calls.writes.push(snapshots);
      state.snapshots = snapshots;
    },
    applySnapshot: (snapshot) => calls.applied.push(snapshot),
    setActiveDialog: (dialog) => calls.dialogs.push(dialog),
    setPendingConfirmation: (confirmation) => calls.pending.push(confirmation),
    showStatus: (message) => calls.statuses.push(message),
    persistImmediately: async () => undefined,
    refreshDirtyState: () => { calls.dirty += 1; },
  };
  return { state, calls, port };
}

test("safety snapshot rolls back in-memory snapshots when persistence fails", async () => {
  const { state, calls, port } = createSnapshotPort({ snapshots: [{ id: "old" }] });
  port.persistImmediately = async () => { throw new Error("disk full"); };
  const result = await createSnapshotController(port).createSafetySnapshot("删除前");
  assert.equal(result, null);
  assert.deepEqual(state.snapshots, [{ id: "old" }]);
  assert.equal(calls.dirty, 1);
  assert.match(calls.statuses[0], /安全快照保存失败/);
});

test("safety snapshot captures an independent copy of devices and types", async () => {
  const { state, port } = createSnapshotPort({
    items: [{ deviceName: "测试设备", accounts: [{ username: "原账号" }] }],
    customDeviceTypes: [{ label: "原类型" }],
  });
  const snapshot = await createSnapshotController(port).createSafetySnapshot("编辑前");
  assert.equal(state.snapshots[0], snapshot);
  assert.equal(snapshot.reason, "编辑前");

  state.items[0].accounts[0].username = "新账号";
  state.customDeviceTypes[0].label = "新类型";
  assert.equal(snapshot.items[0].accounts[0].username, "原账号");
  assert.equal(snapshot.customDeviceTypes[0].label, "原类型");
});

test("snapshot restore refuses an unknown id before creating a backup", async () => {
  const { calls, port } = createSnapshotPort();
  const result = await createSnapshotController(port).restoreSnapshot("missing", true);
  assert.equal(result, false);
  assert.deepEqual(calls.writes, []);
  assert.deepEqual(calls.applied, []);
  assert.equal(calls.statuses[0], "找不到要恢复的数据快照");
});

test("password strength session cancels stale work on reset", async () => {
  global.window = {
    setTimeout,
    clearTimeout,
  };
  const labels = [];
  const session = createPasswordStrengthSession({
    delayMs: 0,
    setLabel: (label) => labels.push(label),
  });
  session.refresh("correct horse battery staple", ["admin"]);
  assert.equal(labels.at(-1), "计算中");
  session.reset();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(labels.at(-1), "");
  delete global.window;
});

test("auto-lock session applies readiness guards and clears scheduled work", () => {
  let scheduled = null;
  let cleared = null;
  let lockCount = 0;
  global.window = {
    setTimeout: (callback, delay) => {
      scheduled = { callback, delay };
      return scheduled;
    },
    clearTimeout: (timer) => { cleared = timer; },
  };
  const state = {
    enabled: true,
    locked: false,
    hasRecoveryKey: false,
    minutes: 15,
    storageReady: true,
    settingsLoaded: true,
  };
  const session = createAutoLockSession({ read: () => state, lock: () => { lockCount += 1; } });
  session.schedule();
  assert.equal(scheduled.delay, 15 * 60 * 1000);
  session.clear();
  assert.equal(cleared, scheduled);
  session.schedule();
  scheduled.callback();
  assert.equal(lockCount, 1);
  state.hasRecoveryKey = true;
  scheduled = null;
  session.schedule();
  assert.equal(scheduled, null);
  delete global.window;
});

const configApi = require(path.join(compiledDir, "lib/config.js"));
const configMerge = require(path.join(compiledDir, "lib/config/merge.js"));
const { configDeviceNameKey } = require(path.join(compiledDir, "lib/config/shared.js"));
const importTypes = [{ uuid: "11111111-1111-4111-8111-111111111111", label: "服务器", iconText: "服", color: "blue" }];

test("all config formats preserve type identity through the shared validation boundary", () => {
  for (const format of ["json", "yaml"]) {
    const payload = configApi.createConfigPayload([], importTypes, format);
    assert.equal(payload.includes("formatVersion"), false);
    assert.equal(payload.includes("元信息"), false);
    assert.equal(payload.includes("预设图标"), false);
    const parsed = configApi.parseConfigContent(payload, format);
    assert.deepEqual(parsed.customDeviceTypes, importTypes);
    assert.equal(parsed.meta === undefined || parsed.meta.formatVersion === undefined, true);
    const summary = configApi.getConfigSummary(parsed);
    assert.equal("formatVersion" in summary, false);
    assert.equal(configApi.formatConfigSummary(summary).some((entry) => entry.label === "格式"), false);
  }
});

test("versioned config exports are rejected as legacy payloads", () => {
  assert.throws(() => configApi.parseConfigContent(JSON.stringify({ 元信息: { formatVersion: 3 }, 设备类型: [] }), "json"), configApi.ConfigImportError);
  assert.throws(() => configApi.parseConfigContent("元信息:\n  formatVersion: 3\n设备类型: []\n", "yaml"), configApi.ConfigImportError);
});

test("add-missing rejects renamed type identities without mutating either input", () => {
  const incoming = { items: [], customDeviceTypes: [{ ...importTypes[0], label: "交换机" }], meta: configApi.createConfigMeta() };
  const before = JSON.stringify(incoming);
  assert.throws(() => configMerge.mergeMissingImportedConfig([], importTypes, incoming), configApi.ConfigImportError);
  assert.equal(JSON.stringify(incoming), before);
  assert.equal(importTypes[0].label, "服务器");
});

const { prepareConfigImport } = require(path.join(compiledDir, "lib/config-import-preview.js"));

test("JSON and YAML preserve a preset on the type and preview changes to the preset alone", () => {
  const currentType = { ...importTypes[0], label: "华三交换机", iconText: "华", iconPreset: "switch" };
  const importedType = { ...currentType, iconPreset: "switch-h3c" };
  const current = { items: [], customDeviceTypes: [currentType] };
  for (const format of ["json", "yaml"]) {
    const payload = configApi.createConfigPayload([], [importedType], format);
    assert.match(payload, /预设图标.*switch-h3c/);
    const { config, confirmation } = prepareConfigImport(current, payload, format);
    assert.deepEqual(config.customDeviceTypes, [importedType]);
    assert.equal(confirmation.importModeSummaries.replace.find((entry) => entry.label === "类型变化").value,
      "新增 0 / 删除 0 / 修改 1");
    assert.equal(confirmation.importModeSummaries["add-missing"].find((entry) => entry.label === "类型变化").value,
      "新增 0 / 删除 0 / 修改 0");
    assert.deepEqual(configMerge.mergeMissingImportedConfig([], [currentType], config).customDeviceTypes, [currentType]);
    assert.deepEqual(configMerge.mergeMissingImportedConfig([], [], config).customDeviceTypes, [importedType]);
  }
});

test("JSON and YAML reject an explicit preset icon value outside the registry", () => {
  const { stringify } = require("yaml");
  for (const iconPreset of [null, 123, "unknown", "", " switch-h3c "]) {
    const payload = {
      设备类型: [{
        设备类型UUID: importTypes[0].uuid,
        设备类型: importTypes[0].label,
        预设图标: iconPreset,
        设备: [],
      }],
    };
    for (const [format, content] of [["json", JSON.stringify(payload)], ["yaml", stringify(payload)]]) {
      assert.throws(() => configApi.parseConfigContent(content, format), {
        name: "ConfigImportError",
        message: /无效的“预设图标”/,
      });
    }
  }
});

test("import preview exposes replacement when add-missing conflicts and leaves current data intact", () => {
  const current = { items: [], customDeviceTypes: importTypes };
  const before = JSON.stringify(current);
  const payload = configApi.createConfigPayload([], [{ ...importTypes[0], label: "交换机" }], "json");
  const { confirmation, format } = prepareConfigImport(current, payload, "json");
  assert.equal(format, "json");
  assert.equal(confirmation.action, "import-config");
  assert.match(confirmation.importModeErrors["add-missing"], /不能导入为/);
  assert.equal(confirmation.importModeErrors.replace, undefined);
  assert.ok(confirmation.importModeSummaries.replace.some((entry) => entry.label === "类型变化" && entry.value === "新增 0 / 删除 0 / 修改 1"));
  assert.equal(JSON.stringify(current), before);
});

test("import preview rejects invalid files before producing confirmation", () => {
  assert.throws(() => prepareConfigImport({ items: [], customDeviceTypes: [] }, "not a config", "json"));
});

const { createStartupSession } = require(path.join(compiledDir, "lib/startup-session.js"));
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function startupFixture(overrides = {}) {
  const calls = [];
  const port = {
    protectClose: async () => { calls.push("protect"); },
    registerTrayLock: async () => { calls.push("tray"); return () => calls.push("remove"); },
    initializeSettings: async () => { calls.push("settings"); },
    initializeVault: async () => { calls.push("vault"); },
    onTrayError: () => calls.push("tray-error"),
    onStartupError: () => calls.push("startup-error"),
    ...overrides,
  };
  return { calls, session: createStartupSession(port) };
}

test("startup runs once in protection-listener-settings-vault order and cleans once", async () => {
  const { calls, session } = startupFixture();
  await Promise.all([session.start(), session.start()]);
  assert.deepEqual(calls, ["protect", "tray", "settings", "vault"]);
  session.destroy(); session.destroy(); await session.start();
  assert.deepEqual(calls, ["protect", "tray", "settings", "vault", "remove"]);
});

test("destroy during close protection skips every subsequent startup stage", async () => {
  const wait = deferred();
  const { calls, session } = startupFixture({ protectClose: () => wait.promise });
  const running = session.start(); session.destroy(); wait.resolve(); await running;
  assert.deepEqual(calls, []);
});

test("late native listener is removed after destroy and settings never starts", async () => {
  const wait = deferred(), entered = deferred(); let removed = 0;
  const { calls, session } = startupFixture({ registerTrayLock: () => { entered.resolve(); return wait.promise; } });
  const running = session.start(); await entered.promise; session.destroy();
  wait.resolve(() => { removed++; }); await running; session.destroy();
  assert.equal(removed, 1); assert.deepEqual(calls, ["protect"]);
});

test("destroy during settings prevents vault initialization", async () => {
  const wait = deferred(), entered = deferred();
  const { calls, session } = startupFixture({ initializeSettings: () => { entered.resolve(); return wait.promise; } });
  const running = session.start(); await entered.promise; session.destroy(); wait.resolve(); await running;
  assert.deepEqual(calls, ["protect", "tray", "remove"]);
});

test("tray failure is nonfatal but settings failure stops vault startup", async () => {
  const { calls, session } = startupFixture({ registerTrayLock: async () => { throw Error("tray"); } });
  await session.start(); assert.deepEqual(calls, ["protect", "tray-error", "settings", "vault"]);
  const failed = startupFixture({ initializeSettings: async () => { throw Error("settings"); } });
  await failed.session.start(); failed.session.destroy();
  assert.deepEqual(failed.calls, ["protect", "tray", "startup-error", "remove"]);
});

const { createConfigImportController } = require(path.join(compiledDir, "lib/controllers/config-import-controller.js"));
const { formatImportResultSummary } = require(path.join(compiledDir, "lib/controllers/config-import-controller.js"));
const { getExportAuthorizationError } = require(path.join(compiledDir, "lib/controllers/config-transfer-controller.js"));

test("export only requires authorization when a vault password is configured", () => {
  assert.equal(getExportAuthorizationError("", false), "");
  assert.equal(getExportAuthorizationError("", true), "请输入主密码以授权导出");
  assert.equal(getExportAuthorizationError("demo", true), "");
});

test("import result stays a short outcome for toast feedback", () => {
  const summary = formatImportResultSummary("json", "仅新增", {
    devicesAdded: 2, devicesRemoved: 0, devicesChanged: 1,
    accountsAdded: 3, accountsRemoved: 1, accountsChanged: 2,
    typesAdded: 1, typesRemoved: 0, typesChanged: 0,
  });
  assert.equal(summary, "JSON 仅新增导入完成");
});

function importFixture(snapshot = async () => ({ id: "safety" })) {
  const calls = [];
  const state = { items: [], customDeviceTypes: [] };
  const controller = createConfigImportController({
    read: () => state,
    write: (patch) => { calls.push("write"); Object.assign(state, patch); },
    showStatus: (message) => calls.push(message),
    createSafetySnapshot: async () => { calls.push("snapshot"); return snapshot(); },
    resetWorkspaceAfterReplace: () => calls.push("reset"),
    offerSnapshotUndo: (id) => calls.push("undo:" + id),
  });
  return { calls, state, controller };
}
function incomingTypes() { return { items: [], customDeviceTypes: structuredClone(importTypes), meta: configApi.createConfigMeta() }; }

test("import cannot write until safety snapshot persistence resolves", async () => {
  const wait = deferred(); const f = importFixture(() => wait.promise);
  const running = f.controller.applyImportedConfig(incomingTypes(), "json", "replace");
  assert.deepEqual(f.calls, ["snapshot"]);
  assert.deepEqual(f.state.customDeviceTypes, []);
  wait.resolve({ id: "confirmed" }); assert.equal(await running, true);
  assert.deepEqual(f.calls, ["snapshot", "write", "reset", "undo:confirmed"]);
  assert.deepEqual(f.state.customDeviceTypes, importTypes);
});

test("snapshot cancellation or rejection prevents import writes and undo", async () => {
  const cancelled = importFixture(async () => null);
  assert.equal(await cancelled.controller.applyImportedConfig(incomingTypes(), "json", "replace"), false);
  assert.deepEqual(cancelled.calls, ["snapshot"]);
  const failed = importFixture(async () => { throw Error("disk"); });
  await assert.rejects(failed.controller.applyImportedConfig(incomingTypes(), "json", "replace"), /disk/);
  assert.deepEqual(failed.calls, ["snapshot"]);
});

test("add-missing preserves workspace and skips snapshots on repeated identical import", async () => {
  const f = importFixture();
  assert.equal(await f.controller.applyImportedConfig(incomingTypes(), "yaml", "add-missing"), true);
  assert.deepEqual(f.calls, ["snapshot", "write", "undo:safety"]);
  f.calls.length = 0;
  assert.equal(await f.controller.applyImportedConfig(incomingTypes(), "yaml", "add-missing"), false);
  assert.deepEqual(f.calls, ["没有可新增的数据"]);
});

test("add-missing computes conflicts using current state before requesting a snapshot", async () => {
  const f = importFixture(); f.state.customDeviceTypes = [{ ...importTypes[0], label: "已改名" }];
  await assert.rejects(f.controller.applyImportedConfig(incomingTypes(), "json", "add-missing"), configApi.ConfigImportError);
  assert.deepEqual(f.calls, []);
  assert.equal(f.state.customDeviceTypes[0].label, "已改名");
});

for (const mode of ["replace", "add-missing"]) {
  test(mode + " import aborts when data changes during safety snapshot persistence", async () => {
    const wait = deferred(); const f = importFixture(() => wait.promise);
    const running = f.controller.applyImportedConfig(incomingTypes(), "json", mode);
    const concurrent = { ...importTypes[0], uuid: "22222222-2222-4222-8222-222222222222", label: "新增类型" };
    f.state.customDeviceTypes.push(concurrent);
    wait.resolve({ id: "saved" });
    assert.equal(await running, false);
    assert.deepEqual(f.state.customDeviceTypes, [concurrent]);
    assert.deepEqual(f.calls, ["snapshot", "数据在保存安全快照期间发生变化，导入已取消，请重新确认"]);
  });
}

test("import retry merges the latest data after a concurrent-change cancellation", async () => {
  const wait = deferred(); const f = importFixture(() => wait.promise);
  const running = f.controller.applyImportedConfig(incomingTypes(), "json", "add-missing");
  const concurrent = { ...importTypes[0], uuid: "22222222-2222-4222-8222-222222222222", label: "新增类型" };
  f.state.customDeviceTypes.push(concurrent);
  wait.resolve({ id: "saved" }); assert.equal(await running, false);
  f.calls.length = 0;
  assert.equal(await f.controller.applyImportedConfig(incomingTypes(), "json", "add-missing"), true);
  assert.deepEqual(f.state.customDeviceTypes.map(t => t.uuid).sort(), [concurrent.uuid, importTypes[0].uuid].sort());
  assert.deepEqual(f.calls, ["snapshot", "write", "undo:saved"]);
});

test("unchanged data with new array identities still permits import", async () => {
  const wait = deferred(); const f = importFixture(() => wait.promise);
  const running = f.controller.applyImportedConfig(incomingTypes(), "json", "replace");
  f.state.items = []; f.state.customDeviceTypes = [];
  wait.resolve({ id: "saved" }); assert.equal(await running, true);
});

const { AppError } = require(path.join(compiledDir, "lib/app-error.js"));
const { ConfigConflictError } = require(path.join(compiledDir, "lib/config/shared.js"));
const { parsePersistedVaultContent, VaultSchemaError } = require(path.join(compiledDir, "lib/persisted-vault.js"));
const { deviceTypeIconPresets, selectableDeviceTypeIconPresets } = require(path.join(compiledDir, "lib/device-type-icon-presets.js"));

test("configuration conflict classification preserves existing import error catches", () => {
  const incoming = incomingTypes(); incoming.customDeviceTypes[0].label = "另一个名称";
  assert.throws(() => configMerge.mergeMissingImportedConfig([], importTypes, incoming), (error) => {
    assert.ok(error instanceof ConfigConflictError);
    assert.ok(error instanceof configApi.ConfigImportError);
    assert.ok(error instanceof AppError);
    assert.equal(error.kind, "conflict");
    assert.match(error.message, /不能导入为/);
    return true;
  });
});

test("malformed config and vault are validation errors with unchanged messages", () => {
  assert.throws(() => configApi.parseConfigContent('"invalid"', "json"), (error) => {
    assert.ok(error instanceof configApi.ConfigImportError);
    assert.equal(error.kind, "validation");
    return true;
  });
  assert.throws(() => parsePersistedVaultContent("not-json"), (error) => {
    assert.ok(error instanceof VaultSchemaError);
    assert.ok(error instanceof AppError);
    assert.equal(error.kind, "validation");
    assert.equal(error.message, "资产库内容不是合法 JSON");
    return true;
  });
});

test("structured imports reject non-string credential fields instead of clearing them", () => {
  const payload = {
    设备类型: [{
      设备类型UUID: importTypes[0].uuid,
      设备类型: importTypes[0].label,
      设备: [{
        设备UUID: "22222222-2222-4222-8222-222222222222",
        设备名称: "测试设备",
        账号: [{
          账号UUID: "33333333-3333-4333-8333-333333333333",
          用户名: "admin",
          密码: 123456,
          密码历史: [],
        }],
      }],
    }],
  };
  for (const format of ["json", "yaml"]) {
    const content = format === "json"
      ? JSON.stringify(payload)
      : `设备类型:\n  - 设备类型UUID: ${importTypes[0].uuid}\n    设备类型: ${importTypes[0].label}\n    设备:\n      - 设备UUID: 22222222-2222-4222-8222-222222222222\n        设备名称: 测试设备\n        账号:\n          - 账号UUID: 33333333-3333-4333-8333-333333333333\n            用户名: admin\n            密码: 123456\n            密码历史: []\n`;
    assert.throws(() => configApi.parseConfigContent(content, format), (error) => {
      assert.ok(error instanceof configApi.ConfigImportError);
      assert.match(error.message, /密码.*必须是字符串/);
      return true;
    });
  }
});

test("structured imports reject empty device type names", () => {
  const structured = JSON.stringify({
    设备类型: [{
      设备类型UUID: importTypes[0].uuid,
      设备类型: "",
      设备: [],
    }],
  });
  assert.throws(() => configApi.parseConfigContent(structured, "json"), /缺少设备类型名称/);

});

const vaultApi = require(path.join(compiledDir, "lib/vault.js"));
function fullConfigFixture() {
  const history = { uuid: "44444444-4444-4444-8444-444444444444", id: 1, password: "old-demo", newPassword: "current-demo", changedAt: "2026-09-18T00:00:00Z", reason: "测试轮换" };
  const account = { ...vaultApi.createBlankAccount(), uuid: "33333333-3333-4333-8333-333333333333", id: 1, title: "admin", username: "admin", password: "current-demo", tag: "运维", notes: "账号说明", updatedAt: history.changedAt, passwordChangedAt: history.changedAt, history: [history] };
  const item = vaultApi.syncItemWithAccounts({ ...vaultApi.createBlankItem(), uuid: "22222222-2222-4222-8222-222222222222", id: 1, title: "主机", deviceName: "主机", deviceType: importTypes[0].label, deviceTypeUuid: importTypes[0].uuid, ipAddress: "https://example.com", assetCode: "asset-1", location: "测试位置", notes: "设备说明", updatedAt: history.changedAt }, [account]);
  return { items: [item], customDeviceTypes: structuredClone(importTypes), meta: configApi.createConfigMeta() };
}

test("structured import rejects missing device names and unpersistable timestamps before preview", () => {
  const original = fullConfigFixture();
  const payload = configApi.createConfigPayload(original.items, original.customDeviceTypes, "json");
  const { stringify } = require("yaml");
  const emptyState = { items: [], customDeviceTypes: [] };
  for (const [mutate, message] of [
    [device => { delete device["设备名称"]; }, /缺少设备名称/],
    [device => { device["设备名称"] = ""; }, /缺少设备名称/],
    [device => { device["设备名称"] = "  "; }, /缺少设备名称/],
    [device => { device["更新时间"] = "a".repeat(65); }, /updatedAt不能超过 64/],
    [device => { device["账号"][0]["更新时间"] = "a".repeat(65); }, /updatedAt不能超过 64/],
    [device => { device["账号"][0]["密码更新时间"] = "a".repeat(65); }, /passwordChangedAt不能超过 64/],
    [device => { device["账号"][0]["密码历史"][0]["修改时间"] = "a".repeat(65); }, /changedAt不能超过 64/],
    [device => { device["账号"][0]["密码历史"][0]["修改时间"] = "2026\n09"; }, /changedAt不能包含/],
  ]) {
    const structured = JSON.parse(payload);
    mutate(structured["设备类型"][0]["设备"][0]);
    for (const [format, serialize] of [["json", JSON.stringify], ["yaml", stringify]]) {
      assert.throws(() => prepareConfigImport(emptyState, serialize(structured), format), (error) => {
        assert.ok(error instanceof configApi.ConfigImportError);
        assert.match(error.message, message);
        return true;
      });
    }
  }
});

test("import execution rejects unpersistable merged data before snapshots and writes", async () => {
  const { controller, calls } = importFixture();
  const config = fullConfigFixture();
  config.items[0].accounts[0].history[0].changedAt = "a".repeat(65);
  for (const [format, mode] of [["json", "replace"], ["yaml", "add-missing"], ["xlsx", "add-missing"]]) {
    await assert.rejects(controller.applyImportedConfig(config, format, mode), {
      name: "ConfigImportError",
      message: /changedAt不能超过 64/,
    });
    assert.deepEqual(calls, []);
  }
});

for (const format of ["json", "yaml"]) {
  test(format + " round trip preserves device, account, history identities and credential contents", () => {
    const original = fullConfigFixture();
    const payload = configApi.createConfigPayload(original.items, original.customDeviceTypes, format);
    assert.match(payload, /["']?IP 地址["']?:/);
    assert.throws(() => configApi.parseConfigContent(payload.replace("IP 地址", "连接地址"), format), /请改用“IP 地址”/);
    const parsed = configApi.parseConfigContent(payload, format);
    const device = parsed.items[0], account = device.accounts[0];
    assert.equal(device.uuid, original.items[0].uuid);
    assert.equal(device.deviceTypeUuid, original.customDeviceTypes[0].uuid);
    for (const field of ["deviceName", "assetCode", "location", "ipAddress", "notes"]) assert.equal(device[field], original.items[0][field]);
    for (const field of ["uuid", "username", "password", "tag", "notes"]) assert.equal(account[field], original.items[0].accounts[0][field]);
    const { id: ignored, ...history } = account.history[0];
    const { id: originalId, ...expected } = original.items[0].accounts[0].history[0];
    assert.deepEqual(history, expected);
  });
}

test("the preset catalog matches Rust and validates in the vault and its snapshots", () => {
  const rustSource = readFileSync(path.join(__dirname, "../src-tauri/src/vault_validation.rs"), "utf8");
  const rustPresetDeclaration = rustSource.match(/const DEVICE_TYPE_ICON_PRESETS: &\[&str\] = &\[([\s\S]*?)\];/);
  assert.ok(rustPresetDeclaration);
  const rustIds = Array.from(rustPresetDeclaration[1].matchAll(/"([a-z0-9-]+)"/g), match => match[1]);
  const catalogIds = deviceTypeIconPresets.map(preset => preset.id);
  assert.equal(catalogIds.length, new Set(catalogIds).size);
  assert.deepEqual(rustIds.sort(), catalogIds.toSorted());
  assert.deepEqual(selectableDeviceTypeIconPresets.map(preset => preset.id), [
    "switch", "router", "firewall",
    "desktop", "laptop", "printer", "video-conference-terminal",
    "server", "virtual-machine", "nas", "virtualization-host", "hyperconverged-infrastructure",
    "vpn-gateway", "load-balancer", "bastion-appliance", "internet-behavior-appliance", "ids-ips",
    "camera", "facility-monitor",
  ]);

  const { items, customDeviceTypes } = fullConfigFixture();
  const type = customDeviceTypes[0];
  const snapshotType = { ...type };
  const snapshots = [{ id: "preset-test", createdAt: items[0].updatedAt, reason: "验证", items, customDeviceTypes: [snapshotType] }];
  const parse = () => parsePersistedVaultContent(JSON.stringify({ revision: 0, items, customDeviceTypes, snapshots }));
  assert.equal(parse().customDeviceTypes[0].iconPreset, undefined);
  for (const id of catalogIds) {
    type.iconPreset = snapshotType.iconPreset = id;
    const parsed = parse();
    assert.equal(parsed.customDeviceTypes[0].iconPreset, id);
    assert.equal(parsed.snapshots[0].customDeviceTypes[0].iconPreset, id);
  }
  for (const invalid of [null, false, 12, {}, "", "router ", "unknown-device"]) {
    type.iconPreset = invalid;
    assert.throws(parse, /customDeviceTypes\[0\]\.iconPreset/);
    type.iconPreset = "router";
    snapshotType.iconPreset = invalid;
    assert.throws(parse, /snapshots\[0\]\.customDeviceTypes\[0\]\.iconPreset/);
  }
});

test("persisted vault and snapshots preserve optional device metadata and reject invalid entries", () => {
  const { items, customDeviceTypes } = fullConfigFixture();
  const vault = { revision: 0, items, customDeviceTypes, snapshots: [] };
  const parse = () => parsePersistedVaultContent(JSON.stringify(vault));
  assert.equal(parse().items[0].connections, undefined);
  const metadata = {
    serialNumber: "00042",
    model: "Demo NAS",
    connections: [{ name: "管理后台", address: "https://nas.example.test:8443" }],
  };
  Object.assign(items[0], metadata);
  vault.snapshots.push({ id: "metadata-test", createdAt: items[0].updatedAt, reason: "验证", items: structuredClone(items), customDeviceTypes });
  const parsed = parse();
  for (const device of [parsed.items[0], parsed.snapshots[0].items[0]]) {
    for (const [key, value] of Object.entries(metadata)) assert.deepEqual(device[key], value);
  }
  for (const connections of [
    null,
    [{ name: "管理后台", address: "" }],
    [{ name: "管理后台", address: "file:///tmp/a" }],
    [...metadata.connections, { name: " 管理后台 ", address: "nas.example.test" }],
    [{ ...metadata.connections[0], unexpected: true }],
  ]) {
    vault.snapshots[0].items[0].connections = connections;
    assert.throws(parse, (error) => error instanceof VaultSchemaError && error.message.includes("snapshots[0].items[0].connections"));
  }
});

test("JSON, YAML and XLSX preserve serial number, model and ordered named connections", () => {
  const xlsxApi = require(path.join(compiledDir, "lib/config/xlsx.js"));
  const XLSX = require("xlsx");
  const original = fullConfigFixture();
  const connections = [
    { name: "管理后台", address: "https://example.test:8443" },
    { name: "终端", address: "ssh://example.test:2222" },
  ];
  Object.assign(original.items[0], { serialNumber: "000123", model: "演示型号", connections });
  const blankDevice = vaultApi.syncItemWithAccounts({
    ...original.items[0],
    id: 2,
    uuid: "55555555-5555-4555-8555-555555555555",
    deviceName: "空账号设备",
  }, []);
  original.items.push(blankDevice);

  const workbookBytes = xlsxApi.createXlsxConfigPayload(original.items, original.customDeviceTypes);
  const workbook = XLSX.read(workbookBytes, { type: "array" });
  assert.deepEqual(workbook.SheetNames, ["设备账号"]);
  const [headers, ...rows] = XLSX.utils.sheet_to_json(workbook.Sheets["设备账号"], { header: 1 });
  assert.deepEqual(headers.slice(-4), ["序列号", "品牌型号", "备注", "其他连接地址"]);
  const connectionColumn = headers.indexOf("其他连接地址");
  for (const row of rows) {
    assert.equal(row[connectionColumn], JSON.stringify(connections.map(({ name, address }) => ({ 名称: name, 地址: address })), null, 2));
  }

  const imported = ["json", "yaml"].map((format) =>
    configApi.parseConfigContent(configApi.createConfigPayload(original.items, original.customDeviceTypes, format), format),
  );
  imported.push(xlsxApi.parseXlsxConfigContent(workbookBytes));
  for (const config of imported) {
    assert.equal(config.items.length, 2);
    for (const item of config.items) {
      assert.equal(item.serialNumber, "000123");
      assert.equal(item.model, "演示型号");
      assert.deepEqual(item.connections, connections);
      assert.equal(item.ipAddress, "https://example.com");
      assert.equal(item.accounts.length, item.deviceName === "主机" ? 1 : 0);
    }
  }

  workbook.Sheets["设备账号"].K2.v = JSON.stringify([{ 地址: "example.test" }]);
  assert.throws(
    () => xlsxApi.parseXlsxConfigContent(XLSX.write(workbook, { bookType: "xlsx", type: "array" })),
    /缺少名称/,
  );
});

test("JSON and YAML reject malformed named connections and duplicate trimmed names", () => {
  const original = fullConfigFixture();
  const payload = JSON.parse(configApi.createConfigPayload(original.items, original.customDeviceTypes, "json"));
  const device = payload["设备类型"].find((type) => type["设备"].length)["设备"][0];
  const { stringify } = require("yaml");
  for (const [value, error] of [
    [{ 名称: "管理后台", 地址: "example.test" }, /必须是数组/],
    [[{ 名称: "管理后台", 地址: 42 }], /地址.*必须是字符串/],
    [[{ 名称: "管理后台", 地址: "example.test", 额外字段: true }], /额外字段/],
    [[{ 名称: "", 地址: "example.test" }], /缺少名称/],
    [[{ 名称: "管理后台", 地址: "" }], /缺少地址/],
    [[{ 名称: "管理后台", 地址: "javascript:alert(1)" }], /地址格式不正确/],
    [[{ 名称: "管理后台", 地址: "example.test" }, { 名称: " 管理后台 ", 地址: "other.test" }], /名称重复/],
  ]) {
    device["其他连接地址"] = value;
    assert.throws(() => configApi.parseConfigContent(JSON.stringify(payload), "json"), error);
    assert.throws(() => configApi.parseConfigContent(stringify(payload), "yaml"), error);
  }
});

test("XLSX workbook exports one account sheet with device notes and current credentials", () => {
  const xlsxApi = require(path.join(compiledDir, "lib/config/xlsx.js"));
  const XLSX = require("xlsx");
  const original = fullConfigFixture();
  original.items[0].accounts[0].password = "=HYPERLINK(\"https://example.test\",\"password\")";
  const bytes = xlsxApi.createXlsxConfigPayload(original.items, original.customDeviceTypes);
  assert.ok(bytes instanceof Uint8Array);
  const workbook = XLSX.read(bytes, { type: "array", cellFormula: true });
  assert.deepEqual(workbook.SheetNames, ["设备账号"]);
  assert.deepEqual(XLSX.utils.sheet_to_json(workbook.Sheets["设备账号"], { header: 1 })[0], ["设备类型", "设备名称", "编号", "IP 地址", "设备位置", "账号", "密码", "备注", "其他连接地址"]);
  assert.ok(workbook.Sheets["设备账号"]["!autofilter"]);
  const passwordCell = workbook.Sheets["设备账号"][XLSX.utils.encode_cell({ r: 1, c: 6 })];
  assert.equal(passwordCell.f, undefined);
  assert.equal(passwordCell.t, "s");
  assert.equal(workbook.SheetNames.some((name) => JSON.stringify(XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1 })).includes(original.items[0].uuid)), false);
  const parsed = xlsxApi.parseXlsxConfigContent(bytes);
  const device = parsed.items[0], account = device.accounts[0];
  assert.notEqual(device.uuid, original.items[0].uuid);
  assert.notEqual(account.uuid, original.items[0].accounts[0].uuid);
  for (const field of ["deviceName", "deviceType", "assetCode", "location", "ipAddress", "notes"]) assert.equal(device[field], original.items[0][field]);
  for (const field of ["username", "password"]) assert.equal(account[field], original.items[0].accounts[0][field]);
  assert.equal(account.notes, "");
  assert.equal(account.tag, "");
  assert.deepEqual(account.history, []);
});

test("XLSX preserves literal OOXML escapes unchanged in passwords and other text cells", () => {
  const { createXlsxConfigPayload, parseXlsxConfigContent } = require(path.join(compiledDir, "lib/config/xlsx.js"));
  const XLSX = require("xlsx");
  const { items: [device], customDeviceTypes } = fullConfigFixture();
  const [account] = device.accounts;
  device.deviceName = "device_x0041_";
  device.assetCode = "asset_XAbcd_";
  device.notes = "说明\n_x005f__x0041_x0042_&<>";
  device.location = "literal &lt; &amp; &#33; &#x41;";
  device.connections = [{ name: "console_x0049_", address: "https://example.test/_x0041_" }];
  account.username = "user_x0042_";
  account.password = " _x000a__X0041__x005f_x0041_&<>\uFFFF ";
  const bytes = createXlsxConfigPayload([device], customDeviceTypes);
  const sheet = XLSX.read(bytes).Sheets["设备账号"];
  assert.equal(sheet.G2.v, account.password);
  const imported = parseXlsxConfigContent(bytes).items[0];
  for (const field of ["deviceName", "assetCode", "location", "notes", "connections"]) {
    assert.deepEqual(imported[field], device[field]);
  }
  assert.equal(imported.accounts[0].username, account.username);
  assert.equal(imported.accounts[0].password, account.password);
});

test("XLSX merges each device's shared fields while keeping individual credential rows", () => {
  const XLSX = require("xlsx");
  const xlsxApi = require(path.join(compiledDir, "lib/config/xlsx.js"));
  const { items, customDeviceTypes } = fullConfigFixture();
  const device = items[0];
  const accounts = [device.accounts[0], { ...device.accounts[0], id: 2, username: "reader", password: "0002" }];
  const withAccounts = vaultApi.syncItemWithAccounts({
    ...device,
    serialNumber: "0001",
    model: "测试型号",
    connections: [{ name: "终端", address: "ssh://example.test" }],
  }, accounts);
  const withoutAccounts = vaultApi.syncItemWithAccounts({ ...device, id: 2, deviceName: "主机 2" }, []);
  const book = XLSX.read(xlsxApi.createXlsxConfigPayload([withAccounts, withoutAccounts], customDeviceTypes));
  const sheet = book.Sheets["设备账号"];
  assert.deepEqual(sheet["!merges"].map(XLSX.utils.encode_range), [
    "A2:A3", "B2:B3", "C2:C3", "D2:D3", "E2:E3", "H2:H3", "I2:I3", "J2:J3", "K2:K3",
  ]);
  assert.equal(sheet["!autofilter"], undefined);
  assert.equal(sheet.B3, undefined);
  assert.equal(sheet.F3.v, "reader");
  assert.equal(sheet.G3.v, "0002");

  const parse = () => xlsxApi.parseXlsxConfigContent(XLSX.write(book, { bookType: "xlsx", type: "array" }));
  sheet.J2.v = "修改后的设备备注";
  const imported = parse();
  const restored = imported.items.find((item) => item.deviceName === device.deviceName);
  assert.equal(restored.notes, "修改后的设备备注");
  assert.equal(restored.serialNumber, "0001");
  assert.equal(restored.model, "测试型号");
  assert.deepEqual(restored.connections, withAccounts.connections);
  assert.deepEqual(restored.accounts.map(({ username, password }) => [username, password]), accounts.map(({ username, password }) => [username, password]));
  assert.equal(imported.items.find((item) => item.deviceName === "主机 2").accounts.length, 0);

  sheet["!merges"].push(XLSX.utils.decode_range("F2:F3"));
  assert.throws(parse, /只允许在设备资料列/);
  sheet["!merges"].pop();
  sheet.J3 = { t: "s", v: "被遮住的备注" };
  assert.throws(parse, /覆盖了已有内容/);
  delete sheet.J3;
  sheet["!merges"].pop();
  sheet["!merges"].push(XLSX.utils.decode_range("K2:K4"));
  assert.throws(parse, /不能跨越不同设备/);
});

test("XLSX freezes the header and formats complete device groups in the exported file", () => {
  const XLSX = require("xlsx");
  const xlsxApi = require(path.join(compiledDir, "lib/config/xlsx.js"));
  const { items, customDeviceTypes } = fullConfigFixture();
  const device = items[0];
  const accounts = [device.accounts[0], { ...device.accounts[0], id: 2, username: "reader", password: "0002" }];
  const connections = [{ name: "管理后台", address: "https://example.test:8443" }];
  const notes = "第一行\n第二行\n第三行\n第四行";
  const bytes = xlsxApi.createXlsxConfigPayload([
    { ...device, deviceName: "设备 1", notes: "", accounts: [accounts[0]] },
    { ...device, id: 2, deviceName: "设备 2", notes, connections, accounts },
    { ...device, id: 3, deviceName: "设备 3", notes: "", accounts: [accounts[0]] },
  ], customDeviceTypes);
  const archive = XLSX.CFB.read(bytes, { type: "array" });
  const readPart = (name) => new TextDecoder().decode(XLSX.CFB.find(archive, name).content);
  const sheet = readPart("/xl/worksheets/sheet1.xml");
  const styles = readPart("/xl/styles.xml");
  assert.match(sheet, /<pane ySplit="1" topLeftCell="A2"[^>]*state="frozen"/);
  assert.match(styles, /<fgColor rgb="FFEDF4FC"/);
  const border = styles.match(/<borders count="2"><border>[\s\S]*?<\/border><border>([\s\S]*?)<\/border><\/borders>/)[1];
  for (const side of ["left", "right", "top", "bottom"]) {
    assert.match(border, new RegExp(`<${side} style="thin">[^]*?</${side}>`));
  }
  const cellFormats = [...styles.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)[1].matchAll(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g)];
  const cellFormat = (ref) => cellFormats[Number(sheet.match(new RegExp(`<c r="${ref}" s="(\\d+)"`))[1])][0];
  for (const column of "ABCDEFGHI") {
    for (const row of [1, 2, 3, 4, 5]) {
      assert.match(cellFormat(`${column}${row}`), /borderId="1".*applyBorder="1"/);
    }
    assert.match(cellFormat(`${column}2`), /fillId="0"/);
    assert.match(cellFormat(`${column}3`), /fillId="2"/);
    assert.match(cellFormat(`${column}4`), /fillId="2"/);
    assert.match(cellFormat(`${column}5`), /fillId="0"/);
  }
  for (const ref of ["A1", "B2", "B3", "F3", "G4"]) {
    assert.match(cellFormat(ref), /<alignment vertical="center"\/>/);
  }
  for (const ref of ["H2", "I2", "H3", "I3"]) {
    assert.match(cellFormat(ref), /<alignment vertical="center" wrapText="1"\/>/);
  }
  const height = (row) => Number(sheet.match(new RegExp(`<row r="${row}"[^>]* ht="([\\d.]+)"`))[1]);
  assert.ok(height(3) > height(2));
  assert.equal(height(3), height(4));
  const restored = xlsxApi.parseXlsxConfigContent(bytes).items.find((item) => item.deviceName === "设备 2");
  assert.equal(restored.notes, notes);
  assert.deepEqual(restored.connections, connections);
  assert.equal(restored.accounts[1].password, "0002");
});

test("XLSX import rejects formula cells and unsupported sheets", () => {
  const XLSX = require("xlsx");
  const xlsxApi = require(path.join(compiledDir, "lib/config/xlsx.js"));
  const bytes = xlsxApi.createXlsxConfigPayload(fullConfigFixture().items, importTypes);
  const workbook = XLSX.read(bytes, { type: "array", cellFormula: true });
  const passwordCell = XLSX.utils.encode_cell({ r: 1, c: 6 });
  workbook.Sheets["设备账号"][passwordCell] = { t: "n", f: "1+1", v: 2 };
  assert.throws(() => xlsxApi.parseXlsxConfigContent(XLSX.write(workbook, { bookType: "xlsx", type: "array" })), /不能包含公式/);

  const withExtraSheet = XLSX.read(bytes, { type: "array" });
  XLSX.utils.book_append_sheet(withExtraSheet, XLSX.utils.aoa_to_sheet([["其他"]]), "其他");
  assert.throws(() => xlsxApi.parseXlsxConfigContent(XLSX.write(withExtraSheet, { bookType: "xlsx", type: "array" })), /必须仅包含/);
});

test("XLSX validates connection JSON and compares repeated rows by decoded device fields", () => {
  const XLSX = require("xlsx");
  const xlsxApi = require(path.join(compiledDir, "lib/config/xlsx.js"));
  const original = fullConfigFixture();
  original.items[0].connections = [{ name: "终端", address: "ssh://example.test" }];
  const bytes = xlsxApi.createXlsxConfigPayload(original.items, original.customDeviceTypes);
  const workbook = XLSX.read(bytes, { type: "array" });
  const [headers, row] = XLSX.utils.sheet_to_json(workbook.Sheets["设备账号"], { header: 1 });
  const parse = (rows) => {
    workbook.Sheets["设备账号"] = XLSX.utils.aoa_to_sheet(rows);
    return xlsxApi.parseXlsxConfigContent(XLSX.write(workbook, { bookType: "xlsx", type: "array" }));
  };
  const connectionColumn = headers.indexOf("其他连接地址");
  for (const [value, error] of [
    ["[", /有效的 JSON 数组/],
    ["null", /必须是数组/],
    ['[{"名称":"终端","地址":"javascript:alert(1)"}]', /地址格式不正确/],
  ]) {
    const invalid = [...row];
    invalid[connectionColumn] = value;
    assert.throws(() => parse([headers, invalid]), error);
  }
  const oldHeaders = [...headers.slice(0, -1), "连接名称 1", "连接地址 1"];
  assert.throws(() => parse([oldHeaders]), /表头不匹配/);
  const second = [...row];
  second[headers.indexOf("账号")] = "other";
  for (const [field, value] of [["备注", "不同备注"], ["其他连接地址", '[{"名称":"终端","地址":"ssh://other.test"}]']]) {
    const changed = [...second];
    changed[headers.indexOf(field)] = value;
    assert.throws(() => parse([headers, row, changed]), /设备基本信息不一致/);
  }
  second[connectionColumn] = JSON.stringify([{ 地址: "ssh://example.test", 名称: "终端" }]);
  assert.equal(parse([headers, row, second]).items[0].accounts.length, 2);
});

test("XLSX rejects old auxiliary sheets and a single sheet without required device columns", () => {
  const XLSX = require("xlsx");
  const xlsxApi = require(path.join(compiledDir, "lib/config/xlsx.js"));
  const { items, customDeviceTypes } = fullConfigFixture();
  const bytes = xlsxApi.createXlsxConfigPayload(items, customDeviceTypes);
  const parse = (workbook) => xlsxApi.parseXlsxConfigContent(XLSX.write(workbook, { bookType: "xlsx", type: "array" }));
  for (const name of ["密码历史", "其他连接地址"]) {
    const workbook = XLSX.read(bytes, { type: "array" });
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["设备类型"]]), name);
    assert.throws(() => parse(workbook), /必须仅包含“设备账号”工作表/);
  }

  const workbook = XLSX.read(bytes, { type: "array" });
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets["设备账号"], { header: 1 });
  const previousHeaders = rows[0].map((header) => header === "IP 地址" ? "管理地址" : header);
  workbook.Sheets["设备账号"] = XLSX.utils.aoa_to_sheet([previousHeaders, ...rows.slice(1)]);
  assert.throws(() => parse(workbook), /表头不匹配/);
  for (const header of ["IP 地址", "备注", "其他连接地址"]) {
    const removed = rows[0].indexOf(header);
    workbook.Sheets["设备账号"] = XLSX.utils.aoa_to_sheet(rows.map((row) => row.filter((_, index) => index !== removed)));
    assert.throws(() => parse(workbook), /表头不匹配/);
  }
});

test("XLSX import preview identifies same-name device conflicts for explicit selection", async () => {
  const { createConfigTransferController } = require(path.join(compiledDir, "lib/controllers/config-transfer-controller.js"));
  const xlsxApi = require(path.join(compiledDir, "lib/config/xlsx.js"));
  const state = {
    items: [],
    customDeviceTypes: [],
    pendingImportedConfig: null,
    pendingConfigFormat: "json",
    importConfigMode: "add-missing",
    exportConfigFormat: "json",
  };
  const confirmations = [];
  const port = {
    read: () => state,
    write: (patch) => Object.assign(state, patch),
    setActiveDialog() {},
    setActivePopover() {},
    setPendingConfirmation: (value) => confirmations.push(value),
    showStatus: (message) => { throw new Error(message); },
    createSafetySnapshot: async () => ({ id: "unused" }),
    offerSnapshotUndo() {},
    resetWorkspaceAfterReplace() {},
    isExportPasswordConfigured: () => false,
    verifyExportPassword: async () => undefined,
  };
  const fixture = fullConfigFixture();
  state.items = structuredClone(fixture.items);
  state.customDeviceTypes = structuredClone(fixture.customDeviceTypes);
  await createConfigTransferController(port).tryRequestApplyXlsxConfig(
    xlsxApi.createXlsxConfigPayload(fixture.items, fixture.customDeviceTypes),
  );
  assert.equal(state.pendingConfigFormat, "xlsx");
  assert.ok(state.pendingImportedConfig.items[0].uuid);
  assert.equal(confirmations[0].action, "import-config");
  assert.equal(confirmations[0].xlsxImport, true);
  assert.equal(confirmations[0].xlsxDeviceConflicts.length, 1);
  assert.equal(confirmations[0].xlsxOverwriteDeviceKeys.length, 0);
  assert.match(confirmations[0].detail, /整台替换/);
  assert.match(confirmations[0].detail, /同名账号保留本地密码历史/);
  assert.equal(confirmations[0].summaryItems.some(({ label }) => label === "密码历史"), false);
});

test("XLSX overwrite selection replaces only checked whole devices and keeps matched internal identities", () => {
  const xlsxApi = require(path.join(compiledDir, "lib/config/xlsx.js"));
  const { findXlsxDeviceConflicts, mergeXlsxImportedConfig } = configMerge;
  const current = fullConfigFixture();
  const extraAccount = { ...current.items[0].accounts[0], uuid: "77777777-7777-4777-8777-777777777777", id: 2, username: "other", title: "other", password: "keep-me", history: [] };
  const secondDevice = structuredClone(current.items[0]);
  secondDevice.uuid = "88888888-8888-4888-8888-888888888888";
  secondDevice.deviceName = "保留的设备";
  secondDevice.accounts = [];
  current.items[0] = vaultApi.syncItemWithAccounts(current.items[0], [...current.items[0].accounts, extraAccount]);
  current.items.push(secondDevice);

  const source = structuredClone(current.items[0]);
  source.assetCode = "new-code";
  source.accounts = [{ ...source.accounts[0], password: "new-password" }];
  const incoming = xlsxApi.parseXlsxConfigContent(xlsxApi.createXlsxConfigPayload([source], current.customDeviceTypes));
  const conflictKey = configDeviceNameKey(source.deviceType, source.deviceName);

  const sameNameDifferentType = structuredClone(source);
  sameNameDifferentType.deviceType = "路由器";
  assert.equal(findXlsxDeviceConflicts([source], [sameNameDifferentType]).length, 0);

  const kept = mergeXlsxImportedConfig(current.items, current.customDeviceTypes, incoming, []);
  assert.equal(kept.items.find((item) => item.deviceName === "主机").accounts.length, 2);
  assert.equal(kept.items.find((item) => item.deviceName === "保留的设备").uuid, secondDevice.uuid);

  const overwritten = mergeXlsxImportedConfig(current.items, current.customDeviceTypes, incoming, [conflictKey]);
  const replacedDevice = overwritten.items.find((item) => item.deviceName === "主机");
  assert.equal(replacedDevice.uuid, current.items[0].uuid);
  assert.equal(replacedDevice.assetCode, "new-code");
  assert.equal(replacedDevice.accounts.length, 1);
  assert.equal(replacedDevice.accounts[0].uuid, current.items[0].accounts[0].uuid);
  assert.equal(replacedDevice.accounts[0].password, "new-password");
  assert.equal(replacedDevice.accounts[0].history[0].uuid, current.items[0].accounts[0].history[0].uuid);
  assert.equal(overwritten.items.find((item) => item.deviceName === "保留的设备").uuid, secondDevice.uuid);
});

test("XLSX import controller leaves unchecked conflicts alone and snapshots selected device replacements", async () => {
  const xlsxApi = require(path.join(compiledDir, "lib/config/xlsx.js"));
  const { createConfigImportController } = require(path.join(compiledDir, "lib/controllers/config-import-controller.js"));
  const current = fullConfigFixture();
  const extraAccount = { ...current.items[0].accounts[0], uuid: "77777777-7777-4777-8777-777777777777", id: 2, username: "other", title: "other", password: "keep-me", history: [] };
  current.items[0] = vaultApi.syncItemWithAccounts(current.items[0], [...current.items[0].accounts, extraAccount]);
  const originalDeviceUuid = current.items[0].uuid;
  const source = structuredClone(current.items[0]);
  source.assetCode = "replacement-code";
  source.notes = "表格更新的设备备注";
  source.connections = [
    { name: "管理后台", address: "https://example.test:8443" },
    { name: "终端", address: "ssh://example.test" },
  ];
  source.accounts = [{ ...source.accounts[0], password: "replacement-password", history: [] }];
  const incoming = xlsxApi.parseXlsxConfigContent(xlsxApi.createXlsxConfigPayload([source], current.customDeviceTypes));
  const conflictKey = configDeviceNameKey(source.deviceType, source.deviceName);
  let state = { items: structuredClone(current.items), customDeviceTypes: structuredClone(current.customDeviceTypes) };
  const snapshots = [];
  const undoMessages = [];
  const statuses = [];
  const controller = createConfigImportController({
    read: () => state,
    write: (patch) => { state = { ...state, ...patch }; },
    showStatus: (message) => statuses.push(message),
    createSafetySnapshot: async (reason) => { snapshots.push(reason); return { id: "xlsx-snapshot" }; },
    resetWorkspaceAfterReplace: () => { throw new Error("XLSX device replacement must not reset the entire workspace"); },
    offerSnapshotUndo: (id, message) => undoMessages.push([id, message]),
  });

  assert.equal(await controller.applyImportedConfig(incoming, "xlsx", "add-missing", []), false);
  assert.equal(state.items[0].accounts.length, 2);
  assert.equal(snapshots.length, 0);
  assert.match(statuses[0], /没有新设备或已选择覆盖的设备/);

  assert.equal(await controller.applyImportedConfig(incoming, "xlsx", "add-missing", [conflictKey]), true);
  const replaced = state.items.find((item) => item.deviceName === "主机");
  assert.equal(replaced.uuid, originalDeviceUuid);
  assert.equal(replaced.assetCode, "replacement-code");
  assert.equal(replaced.notes, source.notes);
  assert.deepEqual(replaced.connections, source.connections);
  assert.equal(replaced.accounts.length, 1);
  assert.equal(replaced.accounts[0].username, "admin");
  assert.equal(replaced.accounts[0].password, "replacement-password");
  assert.deepEqual(replaced.accounts[0].history, current.items[0].accounts[0].history);
  assert.equal(snapshots.length, 1);
  assert.match(snapshots[0], /按设备选择覆盖导入 XLSX 配置前/);
  assert.equal(undoMessages.length, 1);
  assert.equal(undoMessages[0][0], "xlsx-snapshot");
});

test("add-missing preserves current credentials while adding missing history once", () => {
  const current = fullConfigFixture(), incoming = structuredClone(current);
  incoming.items[0].accounts[0].password = "incoming-password";
  incoming.items[0].deviceName = "导入文件名称";
  incoming.items[0].accounts[0].history.push({ ...incoming.items[0].accounts[0].history[0], id: 2, uuid: "55555555-5555-4555-8555-555555555555", reason: "补充历史" });
  const before = JSON.stringify(current);
  const merged = configMerge.mergeMissingImportedConfig(current.items, current.customDeviceTypes, incoming);
  assert.equal(merged.items[0].deviceName, "主机");
  assert.equal(merged.items[0].accounts[0].password, "current-demo");
  assert.equal(merged.items[0].accounts[0].history.length, 2);
  assert.equal(JSON.stringify(current), before);
  const repeated = configMerge.mergeMissingImportedConfig(merged.items, merged.customDeviceTypes, incoming);
  assert.equal(repeated.items[0].accounts[0].history.length, 2);
});

test("history content conflict and account reparenting reject without altering current data", () => {
  const current = fullConfigFixture(), before = JSON.stringify(current);
  const conflicting = structuredClone(current);
  conflicting.items[0].accounts[0].history[0].password = "conflicting-demo";
  assert.throws(() => configMerge.mergeMissingImportedConfig(current.items, current.customDeviceTypes, conflicting), ConfigConflictError);
  const reparented = structuredClone(current);
  reparented.items[0].uuid = "66666666-6666-4666-8666-666666666666";
  reparented.items[0].deviceName = "另一设备";
  assert.throws(() => configMerge.mergeMissingImportedConfig(current.items, current.customDeviceTypes, reparented), (error) => error.kind === "conflict" && error.message.includes("已属于设备"));
  assert.equal(JSON.stringify(current), before);
});

test("history UUID cannot be moved to another account during add-missing", () => {
  const current = fullConfigFixture(), incoming = structuredClone(current);
  incoming.items[0].accounts[0].uuid = "77777777-7777-4777-8777-777777777777";
  incoming.items[0].accounts[0].username = "another-admin";
  const before = JSON.stringify(current);
  assert.throws(() => configMerge.mergeMissingImportedConfig(current.items, current.customDeviceTypes, incoming), (error) => error.kind === "conflict" && error.message.includes("密码历史 UUID") && error.message.includes("不能导入到账号"));
  assert.equal(JSON.stringify(current), before);
});

const { createWindowEvents } = require(path.join(compiledDir, "lib/window-events.js"));
test("window listeners preserve keyboard order and stop all callbacks after destroy", () => {
  const target = new EventTarget(); const calls = [];
  const events = createWindowEvents(target, {
    keydown: e => calls.push(e.type), activity: () => calls.push("activity"),
    resize: () => calls.push("resize"), blur: () => calls.push("blur"),
  });
  events.mount(); events.mount();
  for (const name of ["keydown", "pointerdown", "pointermove", "resize", "blur"]) target.dispatchEvent(new Event(name));
  assert.deepEqual(calls, ["keydown", "activity", "activity", "activity", "resize", "blur"]);
  events.destroy(); events.destroy(); calls.length = 0;
  for (const name of ["keydown", "pointerdown", "pointermove", "resize", "blur"]) target.dispatchEvent(new Event(name));
  assert.deepEqual(calls, []);
  events.mount(); target.dispatchEvent(new Event("keydown"));
  assert.deepEqual(calls, ["keydown", "activity"]); events.destroy();
});

const { createMemoryVaultStore } = require(path.join(compiledDir, "lib/vault-content-store.js"));
const emptyStoredVault = () => JSON.stringify({ revision: 0, items: [], customDeviceTypes: [], snapshots: [] });
test("memory vault enforces revision ownership and isolates preview stores", async () => {
  const store = createMemoryVaultStore(), other = createMemoryVaultStore();
  assert.equal(await store.read(), null);
  const saved = await store.write(emptyStoredVault(), 0);
  assert.equal("schemaVersion" in JSON.parse(saved), false);
  assert.equal(JSON.parse(saved).revision, 1);
  await assert.rejects(store.write(emptyStoredVault(), 0), error => error.kind === "conflict");
  assert.equal(await store.read(), saved);
  assert.equal(await other.read(), null);
});

test("persisted vault strips legacy schema-version payloads", () => {
  const parsed = parsePersistedVaultContent(JSON.stringify({ schemaVersion: 2, revision: 0, items: [], customDeviceTypes: [], snapshots: [] }));
  assert.equal("schemaVersion" in parsed, false);
  assert.equal(parsed.revision, 0);
});

test("invalid memory vault write does not replace previously saved content", async () => {
  const store = createMemoryVaultStore();
  const saved = await store.write(emptyStoredVault(), 0);
  await assert.rejects(store.write("invalid-json", 1), VaultSchemaError);
  assert.equal(await store.read(), saved);
  const next = await store.write(saved, 1);
  assert.equal(JSON.parse(next).revision, 2);
});

const { createVaultStorageController } = require(path.join(compiledDir, "lib/controllers/vault-storage-controller.js"));
function storageFixture(store, closePlatform, overrides = {}) {
  let state = JSON.parse(emptyStoredVault());
  const views = [], applied = [];
  const port = {
    capture: revision => ({ ...state, revision }),
    applyLoaded: value => { state = value; applied.push(value); },
    clampLayout() {}, showStatus() {}, persistAppSettings: async () => {},
    captureWindowBounds: async () => {}, isLockEnabled: () => false,
    isLocked: () => false, hasPendingRecoveryFile: () => false,
    lock: async () => {}, clearSensitiveState() {},
    writeViewState: view => views.push(view),
    ...overrides,
  };
  return { controller: createVaultStorageController(port, store, closePlatform), views, applied, edit: () => { state.customDeviceTypes = structuredClone(importTypes); } };
}

test("corrupt stored vault blocks initialization without writing an empty replacement", async () => {
  let writes = 0;
  const f = storageFixture({ read: async () => "corrupt", write: async () => { writes++; return emptyStoredVault(); } });
  await f.controller.initialize();
  assert.equal(f.views.at(-1).state, "load-error");
  assert.equal(f.views.at(-1).hydrated, false);
  assert.equal(writes, 0); assert.deepEqual(f.applied, []);
});

test("failed vault save retains dirty data and retry saves latest state", async () => {
  const memory = createMemoryVaultStore(); await memory.write(emptyStoredVault(), 0);
  let fail = true;
  const f = storageFixture({ read: memory.read, write: async (...args) => { if (fail) throw Error("disk full"); return memory.write(...args); } });
  await f.controller.initialize(); f.edit();
  await assert.rejects(f.controller.persistImmediately(), /disk full/);
  assert.equal(f.views.at(-1).state, "save-error");
  assert.equal(f.controller.hasUnsavedChanges(), true);
  fail = false; await f.controller.retry();
  assert.equal(f.views.at(-1).state, "ready");
  assert.deepEqual(JSON.parse(await memory.read()).customDeviceTypes, importTypes);
  assert.equal(f.controller.hasUnsavedChanges(), false);
});

test("backup-required load never auto-restores; explicit recovery reloads only after success", async () => {
  let restored = false; const calls = [];
  const f = storageFixture({
    read: async () => { calls.push("read"); if (!restored) throw Error("BACKUP_RECOVERY_REQUIRED:主库损坏"); return emptyStoredVault(); },
    write: async () => { throw Error("unexpected write"); },
    recoverBackup: async () => { calls.push("recover"); restored = true; },
  });
  await f.controller.initialize();
  assert.deepEqual(calls, ["read"]);
  assert.equal(f.views.at(-1).canRecoverBackup, true);
  assert.equal(f.views.at(-1).error, "主库损坏");
  await f.controller.recoverBackup();
  assert.deepEqual(calls, ["read", "recover", "read"]);
  assert.equal(f.views.at(-1).state, "ready");
  assert.equal(f.views.at(-1).canRecoverBackup, false);
  assert.equal(f.applied.length, 1);
});

test("backup failure stays blocked and ordinary load failure cannot invoke restore", async () => {
  let reads = 0, restores = 0;
  const f = storageFixture({
    read: async () => { reads++; throw Error("BACKUP_RECOVERY_REQUIRED:主库损坏"); },
    write: async () => { throw Error("unexpected write"); },
    recoverBackup: async () => { restores++; throw Error("恢复失败"); },
  });
  await f.controller.initialize(); await f.controller.recoverBackup();
  assert.equal(reads, 1); assert.equal(restores, 1);
  assert.equal(f.views.at(-1).state, "load-error");
  assert.equal(f.views.at(-1).hydrated, false);
  assert.equal(f.applied.length, 0);
  const ordinary = storageFixture({ read: async () => { throw Error("权限不足"); }, write: async () => "", recoverBackup: async () => { restores++; } });
  await ordinary.controller.initialize(); await ordinary.controller.recoverBackup();
  assert.equal(restores, 1);
});

function closeFixture() {
  const handlers = {}, calls = [];
  const window = {
    onCloseRequested: async callback => { handlers.native = callback; return () => calls.push("remove:native"); },
    destroy: async () => calls.push("destroy"), hide: async () => calls.push("hide"), show: async () => calls.push("show"),
  };
  const platform = { currentWindow: () => window, listen: async (name, callback) => { handlers[name] = callback; return () => calls.push("remove:" + name); }, exit: async () => calls.push("exit") };
  return { handlers, calls, platform };
}
const drainAsync = () => new Promise(resolve => setImmediate(resolve));

test("close always saves preferences and clears state before destroying the window", async () => {
  const native = closeFixture(), memory = createMemoryVaultStore();
  await memory.write(emptyStoredVault(), 0);
  const f = storageFixture(memory, native.platform, {
    captureWindowBounds: async () => native.calls.push("bounds"),
    persistAppSettings: async () => native.calls.push("settings"),
    clearSensitiveState: () => native.calls.push("clear"),
  });
  await f.controller.initialize(); await f.controller.mountCloseProtection();
  native.handlers.native({ preventDefault: () => native.calls.push("prevent") }); await drainAsync();
  assert.deepEqual(native.calls, ["prevent", "bounds", "settings", "clear", "destroy"]);
  f.controller.destroy(); assert.equal(native.calls.filter(c => c.startsWith("remove:")).length, 4);
});

test("window release waits for dirty asset saving and successful locking", async () => {
  const native = closeFixture();
  const memory = createMemoryVaultStore();
  await memory.write(emptyStoredVault(), 0);
  let finishWrite;
  let finishLock;
  const store = {
    read: () => memory.read(),
    write: async (content, revision) => {
      native.calls.push("asset-save");
      await new Promise(resolve => { finishWrite = resolve; });
      native.calls.push("asset-saved");
      return memory.write(content, revision);
    },
  };
  const fixture = storageFixture(store, native.platform, {
    captureWindowBounds: async () => native.calls.push("bounds"),
    persistAppSettings: async () => native.calls.push("settings"),
    isLockEnabled: () => true,
    lock: async () => {
      native.calls.push("lock");
      await new Promise(resolve => { finishLock = resolve; });
      native.calls.push("locked");
    },
    clearSensitiveState: () => native.calls.push("clear"),
  });
  await fixture.controller.initialize();
  fixture.edit();
  fixture.controller.refreshDirtyState();
  await fixture.controller.mountCloseProtection();
  native.handlers["window-close-requested"]();
  await drainAsync();
  assert.deepEqual(native.calls, ["asset-save"]);
  finishWrite();
  await drainAsync();
  assert.deepEqual(native.calls, ["asset-save", "asset-saved", "bounds", "settings", "lock"]);
  finishLock();
  await drainAsync();
  assert.deepEqual(native.calls, ["asset-save", "asset-saved", "bounds", "settings", "lock", "locked", "clear", "destroy"]);
  fixture.controller.destroy();
});

test("close and exit never proceed after preference saving fails", async () => {
  for (const event of ["window-close-requested", "tray-exit-requested"]) {
    const native = closeFixture(), memory = createMemoryVaultStore();
    await memory.write(emptyStoredVault(), 0);
    const f = storageFixture(memory, native.platform, { persistAppSettings: async () => { throw Error("settings disk failure"); } });
    await f.controller.initialize(); await f.controller.mountCloseProtection();
    native.handlers[event](); await drainAsync();
    assert.deepEqual(native.calls, ["show"]);
    f.controller.destroy();
  }
});

test("startup read failure permits close and application exit without writing assets", async () => {
  for (const event of ["window-close-requested", "tray-exit-requested"]) {
    const native = closeFixture();
    const f = storageFixture({ read: async () => "corrupt", write: async () => { throw Error("unexpected"); } }, native.platform);
    await f.controller.initialize(); await f.controller.mountCloseProtection();
    native.handlers[event](); await drainAsync();
    assert.deepEqual(native.calls, ["exit"]);
    f.controller.destroy();
  }
});

test("lock failure prevents window release and exit and keeps error actionable", async () => {
  for (const event of ["window-close-requested", "tray-exit-requested"]) {
    const native = closeFixture(), memory = createMemoryVaultStore(), messages = [];
    await memory.write(emptyStoredVault(), 0);
    const f = storageFixture(memory, native.platform, { isLockEnabled: () => true, lock: async () => { throw Error("lock failed"); }, showStatus: message => messages.push(message) });
    await f.controller.initialize(); await f.controller.mountCloseProtection();
    native.handlers[event](); await drainAsync();
    assert.deepEqual(native.calls, ["show"]); assert.match(messages.at(-1), /锁定失败/);
    f.controller.destroy();
  }
});

test("failed window release reloads unlocked vault and keeps window visible", async () => {
  const native = closeFixture(), memory = createMemoryVaultStore();
  await memory.write(emptyStoredVault(), 0);
  native.platform.currentWindow().destroy = async () => { native.calls.push("destroy"); throw Error("window busy"); };
  const f = storageFixture(memory, native.platform, { clearSensitiveState: () => native.calls.push("clear") });
  await f.controller.initialize(); await f.controller.mountCloseProtection();
  native.handlers["window-close-requested"](); await drainAsync();
  assert.deepEqual(native.calls, ["clear", "destroy", "show"]);
  assert.equal(f.applied.length, 2); assert.equal(f.views.at(-1).state, "ready");
  f.controller.destroy();
});

test("partial close listener registration cleans successes and allows retry", async () => {
  const native = closeFixture(); const listen = native.platform.listen;
  let fail = true;
  native.platform.listen = (name, callback) => name === "tray-exit-requested" && fail ? Promise.reject(Error("listen failed")) : listen(name, callback);
  const f = storageFixture(createMemoryVaultStore(), native.platform);
  await f.controller.mountCloseProtection();
  assert.equal(native.calls.filter(c => c.startsWith("remove:")).length, 3);
  fail = false; native.calls.length = 0;
  await f.controller.mountCloseProtection(); f.controller.destroy();
  assert.equal(native.calls.filter(c => c.startsWith("remove:")).length, 4);
});

const { createNavigationController } = require(path.join(compiledDir, "lib/controllers/navigation-controller.js"));
function navigationFixture() {
  const state = { items: [{ id: 1, deviceType: "服务器" }, { id: 2, deviceType: "路由器" }], selectedDeviceType: "服务器", selectedId: 1, selectedAccountId: 42, selectedAccountIds: [42], searchQuery: "", sortMode: "nameAsc", activePopover: "device-actions", passwordVisible: true, visibleHistoryIds: [1] };
  const controller = createNavigationController({ read: () => state, write: patch => Object.assign(state, patch), focusSearch() {} });
  return { state, controller };
}
test("device type navigation clears account selection and revealed credentials", () => {
  const { state, controller } = navigationFixture();
  controller.selectDeviceType("路由器");
  assert.equal(state.selectedId, 2);
  assert.equal(state.selectedAccountId, 0);
  assert.deepEqual(state.selectedAccountIds, []);
  assert.equal(state.passwordVisible, false);
  assert.deepEqual(state.visibleHistoryIds, []);
  assert.equal(state.activePopover, null);
});

test("workspace selection, search and sorting preserve domain data", () => {
  const { state, controller } = navigationFixture();
  const items = state.items;
  controller.selectDevice(2);
  assert.equal(state.selectedId, 2);
  assert.equal(state.selectedAccountId, 0);
  assert.deepEqual(state.selectedAccountIds, []);
  assert.equal(state.passwordVisible, false);
  assert.deepEqual(state.visibleHistoryIds, []);
  controller.updateSearch("router");
  assert.equal(state.searchQuery, "router");
  controller.clearSearch();
  assert.equal(state.searchQuery, "");
  controller.setSortMode("nameDesc");
  assert.equal(state.sortMode, "nameDesc");
  assert.strictEqual(state.items, items);
  assert.deepEqual(items, [{ id: 1, deviceType: "服务器" }, { id: 2, deviceType: "路由器" }]);
});

test("workspace replacement clears search and sensitive selection but retains sort preference", () => {
  const { state, controller } = navigationFixture();
  controller.updateSearch("router");
  controller.resetWorkspace([{ id: 99 }]);
  assert.equal(state.selectedId, 99); assert.equal(state.selectedDeviceType, "全部设备");
  assert.equal(state.sortMode, "nameAsc"); assert.equal(state.passwordVisible, false);
  assert.equal(state.searchQuery, "");
  assert.equal(state.selectedAccountId, 0);
  assert.deepEqual(state.selectedAccountIds, []);
  assert.deepEqual(state.visibleHistoryIds, []);
  assert.equal(state.activePopover, null);
  controller.resetWorkspace([]); assert.equal(state.selectedId, 0);
});

for (const action of ["suspend", "destroy"]) {
  test("late vault load cannot apply data after " + action, async () => {
    const wait = deferred(); let writes = 0;
    const f = storageFixture({ read: () => wait.promise, write: async () => { writes++; return emptyStoredVault(); } });
    const running = f.controller.initialize(); f.controller[action]();
    const count = f.views.length;
    wait.resolve(emptyStoredVault()); await running;
    assert.deepEqual(f.applied, []); assert.equal(f.views.length, count); assert.equal(writes, 0);
  });
}

test("newer initialization wins when earlier read completes last", async () => {
  const first = deferred(), second = deferred(); let reads = 0;
  const f = storageFixture({ read: () => ++reads === 1 ? first.promise : second.promise, write: async () => "" });
  const earlier = f.controller.initialize(), later = f.controller.initialize();
  const fresh = JSON.parse(emptyStoredVault()); fresh.revision = 2;
  second.resolve(JSON.stringify(fresh)); await later;
  first.resolve(emptyStoredVault()); await earlier;
  assert.equal(f.applied.length, 1); assert.equal(f.applied[0].revision, 2);
});

for (const action of ["suspend", "destroy"]) {
  for (const fails of [false, true]) {
    test("late backup " + (fails ? "failure" : "success") + " is ignored after " + action, async () => {
      const wait = deferred(); let reads = 0;
      const f = storageFixture({
        read: async () => { reads++; throw Error("BACKUP_RECOVERY_REQUIRED:损坏"); },
        write: async () => "", recoverBackup: () => wait.promise,
      });
      await f.controller.initialize();
      const recovery = f.controller.recoverBackup(); f.controller[action]();
      const count = f.views.length;
      if (fails) wait.reject(Error("late error")); else wait.resolve();
      await recovery;
      assert.equal(reads, 1); assert.equal(f.views.length, count);
      assert.deepEqual(f.applied, []);
    });
  }
}

const { normalizeStorageError, StorageError } = require(path.join(compiledDir, "lib/storage-error.js"));
test("storage errors classify explicit native markers and preserve existing domain errors", () => {
  const backup = normalizeStorageError("BACKUP_RECOVERY_REQUIRED:损坏");
  assert.ok(backup instanceof StorageError); assert.equal(backup.code, "backup-recovery-required");
  assert.equal(backup.kind, "storage"); assert.equal(backup.message, "BACKUP_RECOVERY_REQUIRED:损坏");
  const locked = normalizeStorageError(Error("VAULT_LOCKED:已锁定"));
  assert.equal(locked.kind, "security"); assert.equal(locked.code, "vault-locked");
  const conflict = new AppError("conflict", "conflict");
  assert.equal(normalizeStorageError(conflict), conflict);
  assert.equal(normalizeStorageError(null).message, "未知错误");
  assert.equal(normalizeStorageError("permission failure").code, "storage-failure");
});

const { platformOperation } = require(path.join(compiledDir, "lib/platform-operation.js"));
test("platform operation preserves results and classified errors without adding context", async () => {
  const result = { success: true }; assert.equal(await platformOperation("system", async () => result), result);
  const existing = new AppError("conflict", "conflict");
  await assert.rejects(platformOperation("storage", async () => { throw existing; }), error => error === existing);
  await assert.rejects(platformOperation("storage", async () => { throw "disk failure"; }), error => error.kind === "storage" && error.message === "disk failure" && !("cause" in error));
  await assert.rejects(platformOperation("security", () => { throw Error(""); }), error => error.kind === "security" && error.message === "");
});

const { createVaultSecurityApi } = require(path.join(compiledDir, "lib/vault-security-api.js"));
test("security API preserves native command names and parameter contracts", async () => {
  const calls = [];
  const api = createVaultSecurityApi(async (command, args) => { calls.push([command, args]); return "result"; });
  await api.lock(); await api.status(); await api.unlock("demo"); await api.verify("demo");
  assert.equal(await api.setup("demo"), "result");
  await api.change("old-demo", "new-demo"); await api.disable("demo"); await api.recover("demo-file", "new-demo");
  assert.deepEqual(calls, [
    ["lock_vault", undefined], ["get_vault_lock_status", undefined],
    ["unlock_vault", { password: "demo" }], ["verify_vault_password", { password: "demo" }], ["setup_vault_password", { password: "demo" }],
    ["change_vault_password", { currentPassword: "old-demo", newPassword: "new-demo" }],
    ["disable_vault_password", { password: "demo" }],
    ["recover_vault_password", { recoveryFile: "demo-file", newPassword: "new-demo" }],
  ]);
});
test("security API classifies rejection without attaching credential arguments", async () => {
  const api = createVaultSecurityApi(async () => { throw "主密码不正确"; });
  await assert.rejects(api.unlock("private-demo"), error => error.kind === "security" && error.message === "主密码不正确" && !JSON.stringify(error).includes("private-demo"));
});

const { createSearchSession } = require(path.join(compiledDir, "lib/search-session.js"));
test("search applies latest draft after 140ms, empty input immediately, and cancels pending work", () => {
  let id = 0; const tasks = new Map(), results = [];
  const session = createSearchSession(value => results.push(value), {
    setTimeout: (callback, delay) => { assert.equal(delay, 140); tasks.set(id, callback); return id++; },
    clearTimeout: timer => tasks.delete(timer),
  });
  session.update("old"); session.update("new");
  assert.equal(tasks.size, 1); assert.deepEqual(results, []);
  const callback = [...tasks.values()][0]; tasks.clear(); callback();
  assert.deepEqual(results, ["new"]);
  session.update("pending"); session.update("");
  assert.equal(tasks.size, 0); assert.deepEqual(results, ["new", ""]);
  session.update("cancelled"); session.cancel(); session.cancel(); assert.equal(tasks.size, 0);
});

const { createSettingsSaveSession } = require(path.join(compiledDir, "lib/settings-save-session.js"));
test("settings saves serialize captured snapshots and recover queue after rejection", async () => {
  const first = deferred(), saved = []; let settings = { revision: 1 };
  const session = createSettingsSaveSession({ read: () => settings, ready: () => true,
    save: async snapshot => { saved.push(snapshot); if (saved.length === 1) await first.promise; }, onError() {},
  }, { setTimeout() { throw Error("unexpected timer"); }, clearTimeout() {} });
  const one = session.persist(); settings = { revision: 2 }; const two = session.persist();
  await Promise.resolve(); assert.deepEqual(saved, [{ revision: 1 }]);
  const rejected = assert.rejects(one, /disk/); first.reject(Error("disk")); await rejected; await two;
  assert.deepEqual(saved, [{ revision: 1 }, { revision: 2 }]); await session.settled();
});

test("explicit settings persist cancels debounce and awaits latest snapshot", async () => {
  const tasks = new Map(), saved = []; let settings = { revision: 1 }; let ready = false;
  const session = createSettingsSaveSession({ read: () => settings, ready: () => ready, save: async s => { saved.push(s); }, onError() {} }, {
    setTimeout: (callback, delay) => { assert.equal(delay, 220); tasks.set(0, callback); return 0; }, clearTimeout: id => tasks.delete(id),
  });
  session.schedule(); assert.equal(tasks.size, 0); ready = true; session.schedule();
  settings = { revision: 2 }; await session.persist();
  assert.equal(tasks.size, 0); assert.deepEqual(saved, [{ revision: 2 }]);
});


function strengthFixture() {
  const labels = [], pending = [], timers = new Map(); let id = 0;
  const session = createPasswordStrengthSession({ setLabel: label => labels.push(label),
    loadEstimator: () => { const wait = deferred(); pending.push(wait); return wait.promise; },
    clock: { setTimeout: callback => { timers.set(id, callback); return id++; }, clearTimeout: timer => timers.delete(timer) },
  });
  return { session, labels, pending, timers, fire() { const callback = [...timers.values()][0]; timers.clear(); callback(); } };
}
test("late strength estimator cannot overwrite newer password or reset state", async () => {
  const f = strengthFixture();
  f.session.refresh("old-demo", []); f.fire();
  f.session.refresh("new-demo", []); f.fire();
  f.pending[1].resolve({ getPasswordStrengthLabel: () => "较强" }); await drainAsync();
  f.pending[0].resolve({ getPasswordStrengthLabel: () => { throw Error("stale estimator must not execute"); } }); await drainAsync();
  assert.equal(f.labels.at(-1), "较强");
  f.session.refresh("other-demo", []); f.fire(); f.session.reset();
  f.pending[2].resolve({ getPasswordStrengthLabel: () => "较弱" }); await drainAsync();
  assert.equal(f.labels.at(-1), "");
});

test("strength cache avoids reloading and loader failure is recoverable", async () => {
  const f = strengthFixture();
  f.session.refresh("demo", ["admin"]); f.fire();
  f.pending[0].resolve({ getPasswordStrengthLabel: () => "一般" }); await drainAsync();
  f.session.refresh("demo", ["admin"]); assert.equal(f.timers.size, 0); assert.equal(f.pending.length, 1);
  f.session.refresh("demo", ["other"]); f.fire(); f.pending[1].reject(Error("load")); await drainAsync();
  assert.equal(f.labels.at(-1), "暂不可用");
  f.session.refresh("demo", ["other"]); f.fire();
  f.pending[2].resolve({ getPasswordStrengthLabel: () => "较强" }); await drainAsync();
  assert.equal(f.labels.at(-1), "较强");
});

function autoLockClockFixture() {
  const state = { enabled: true, locked: false, hasRecoveryKey: false, minutes: 15, storageReady: true, settingsLoaded: true };
  const timers = new Map(); let id = 0, now = 10000, locks = 0;
  const session = createAutoLockSession({ read: () => state, lock: () => { locks++; }, clock: {
    now: () => now,
    setTimeout: (callback, delay) => { timers.set(id, { callback, delay }); return id++; },
    clearTimeout: timer => timers.delete(timer),
  } });
  return { state, session, timers, advance: ms => { now += ms; }, locks: () => locks };
}

test("every auto-lock readiness guard cancels an already scheduled timer", () => {
  for (const [field, value] of [["enabled", false], ["locked", true], ["hasRecoveryKey", true], ["storageReady", false], ["settingsLoaded", false], ["minutes", 0]]) {
    const f = autoLockClockFixture(); f.session.schedule(); assert.equal(f.timers.size, 1);
    f.state[field] = value; f.session.schedule(); assert.equal(f.timers.size, 0, field);
    assert.equal(f.locks(), 0);
  }
});

test("auto-lock activity resets at most once per second and stops when locked", () => {
  const f = autoLockClockFixture(); f.session.activity();
  const first = [...f.timers.keys()][0];
  f.advance(999); f.session.activity(); assert.equal([...f.timers.keys()][0], first);
  f.advance(1); f.session.activity(); assert.equal(f.timers.size, 1);
  assert.notEqual([...f.timers.keys()][0], first);
  const pending = [...f.timers.values()][0]; assert.equal(pending.delay, 900000);
  f.session.clear(); f.state.locked = true; f.advance(1000); f.session.activity();
  assert.equal(f.timers.size, 0); assert.equal(f.locks(), 0);
});


test("password update cleanup warnings preserve the new recovery file and successful result", async () => {
  const warnings = [];
  const api = createVaultSecurityApi(async () => ({ recoveryFile: "fictional-new-recovery-file", cleanupWarning: "新密码已生效但旧副本清理失败" }), warning => warnings.push(warning));
  assert.equal(await api.change("fictional-old", "fictional-new"), "fictional-new-recovery-file");
  assert.deepEqual(warnings, ["新密码已生效但旧副本清理失败"]);
});
