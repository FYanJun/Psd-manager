const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");

const compiledDir = process.env.CLEANUP_REGRESSION_COMPILED_DIR;
if (!compiledDir) {
  throw new Error("CLEANUP_REGRESSION_COMPILED_DIR is required");
}

const { createEditableContextController } = require(path.join(
  compiledDir,
  "lib/controllers/editable-context-controller.js",
));
const { captureEditableSelection } = require(path.join(compiledDir, "lib/editable-context.js"));

function createTarget(value = "abcdef", selectionStart = 1, selectionEnd = 4) {
  const document = { activeElement: null };
  const target = {
    type: "text",
    value,
    selectionStart,
    selectionEnd,
    readOnly: false,
    disabled: false,
    isConnected: true,
    ownerDocument: document,
    events: [],
    focusOptions: [],
    focus(options) {
      document.activeElement = target;
      target.focusOptions.push(options);
      target.selectionStart = 0;
      target.selectionEnd = target.value.length;
    },
    select() {
      document.activeElement = target;
      target.selectionStart = 0;
      target.selectionEnd = target.value.length;
    },
    setSelectionRange(start, end) {
      target.selectionStart = start;
      target.selectionEnd = end;
    },
    setRangeText(valueToInsert, start, end) {
      assert.equal(target.selectionStart, start);
      assert.equal(target.selectionEnd, end);
      target.value = target.value.slice(0, start) + valueToInsert + target.value.slice(end);
      target.selectionStart = start + valueToInsert.length;
      target.selectionEnd = target.selectionStart;
    },
    dispatchEvent(event) { target.events.push([event.type, event.bubbles]); },
  };
  document.activeElement = target;
  return target;
}

function setup({ value = "abcdef", context = {}, copyText, readClipboardText } = {}) {
  const target = createTarget(value);
  const state = {
    activePopover: "editable-context",
    editableContext: {
      kind: "text",
      canCopy: true,
      canCut: true,
      canPaste: true,
      canSelectAll: true,
      canClearSearch: false,
      ...context,
    },
    editableContextTarget: target,
    editableSelection: { start: 1, end: 4 },
  };
  const statuses = [];
  const writes = [];
  const port = {
    read: () => state,
    write: patch => {
      writes.push(patch);
      Object.assign(state, patch);
    },
    copyText: copyText ?? (async () => true),
    readClipboardText: readClipboardText ?? (async () => "pasted"),
    showStatus: message => statuses.push(message),
    clearSearch: () => { state.searchCleared = true; },
  };
  return { controller: createEditableContextController(port), state, target, statuses, writes };
}

test("copy uses the saved selection and preserves the menu", async () => {
  const copied = [];
  const { controller, state } = setup({ copyText: async (value, label) => {
    copied.push([value, label]);
    return true;
  } });

  await controller.editCopy();

  assert.deepEqual(copied, [["bcd", "选中内容"]]);
  assert.equal(state.activePopover, "editable-context");
});

test("cut deletes only after copying succeeds and closes the menu", async () => {
  const { controller, state, target } = setup({ copyText: async () => true });

  await controller.editCut();

  assert.equal(target.value, "aef");
  assert.equal(target.selectionStart, 1);
  assert.equal(target.selectionEnd, 1);
  assert.deepEqual(state.editableSelection, { start: 0, end: 0 });
  assert.deepEqual(target.events, [["input", true]]);
  assert.deepEqual(state.editableContext, null);
  assert.equal(state.activePopover, null);
});

test("cut keeps the original value when copying fails", async () => {
  const { controller, state, target } = setup({ copyText: async () => false });

  await controller.editCut();

  assert.equal(target.value, "abcdef");
  assert.equal(state.activePopover, "editable-context");
});

test("paste restores the saved selection, replaces it, and closes the menu", async () => {
  const { controller, state, target } = setup({ readClipboardText: async () => "XY" });
  target.ownerDocument.activeElement = null;
  target.selectionStart = 0;
  target.selectionEnd = 0;

  await controller.editPaste();

  assert.equal(target.value, "aXYef");
  assert.equal(target.ownerDocument.activeElement, target);
  assert.deepEqual(target.focusOptions, [{ preventScroll: true }, { preventScroll: true }]);
  assert.deepEqual(target.events, [["input", true]]);
  assert.deepEqual(state.editableContext, null);
  assert.equal(state.activePopover, null);
});

test("empty paste does not delete the selection and disables paste", async () => {
  const { controller, state, target } = setup({ readClipboardText: async () => "" });

  await controller.editPaste();

  assert.equal(target.value, "abcdef");
  assert.equal(state.activePopover, "editable-context");
  assert.equal(state.editableContext.canPaste, false);
});

test("cut and paste discard all stale asynchronous results", async () => {
  for (const action of ["editCut", "editPaste"]) {
    for (const transition of ["close", "switch-menu", "reopen", "switch-target", "value", "detach", "readonly", "disabled", "permission"]) {
      let resolveOperation;
      const pending = () => new Promise(resolve => { resolveOperation = resolve; });
      const { controller, state, target, writes } = setup({ copyText: pending, readClipboardText: pending });
      const promise = controller[action]();
      if (transition === "close") state.activePopover = null;
      if (transition === "switch-menu") state.activePopover = "device-context";
      if (transition === "reopen") state.editableContext = { ...state.editableContext };
      if (transition === "switch-target") state.editableContextTarget = createTarget("other");
      if (transition === "value") target.value = "changed";
      if (transition === "detach") target.isConnected = false;
      if (transition === "readonly") target.readOnly = true;
      if (transition === "disabled") target.disabled = true;
      if (transition === "permission") state.editableContext[action === "editCut" ? "canCut" : "canPaste"] = false;
      resolveOperation(action === "editCut" ? true : "XY");
      await promise;
      assert.equal(target.value, transition === "value" ? "changed" : "abcdef", `${action}: ${transition}`);
      assert.deepEqual(target.events, [], `${action}: ${transition}`);
      assert.deepEqual(writes, [], `${action}: ${transition}`);
    }
  }
});

test("paste inserts at saved carets and preserves whitespace clipboard text", async () => {
  for (const [start, end, expected] of [[0, 0, " \nabcdef"], [3, 3, "abc \ndef"], [6, 6, "abcdef \n"], [1, 4, "a \nef"]]) {
    const { controller, state, target } = setup({ readClipboardText: async () => " \n" });
    state.editableSelection = { start, end };
    await controller.editPaste();
    assert.equal(target.value, expected);
  }
});

test("unfocused and numeric targets retain the existing selection semantics", async () => {
  const unfocused = setup({ readClipboardText: async () => "!" });
  unfocused.target.ownerDocument.activeElement = null;
  unfocused.state.editableSelection = captureEditableSelection(unfocused.target);
  await unfocused.controller.editPaste();
  assert.equal(unfocused.target.value, "abcdef!");

  for (const action of ["editCopy", "editCut", "editPaste"]) {
    const copied = [];
    const numeric = setup({ value: "123", copyText: async value => { copied.push(value); return true; }, readClipboardText: async () => "456" });
    numeric.target.type = "number";
    numeric.target.selectionStart = null;
    numeric.target.selectionEnd = null;
    numeric.state.editableSelection = captureEditableSelection(numeric.target);
    await numeric.controller[action]();
    assert.equal(numeric.target.value, action === "editCopy" ? "123" : action === "editCut" ? "" : "456");
    assert.deepEqual(copied, action === "editPaste" ? [] : ["123"]);
  }
});

test("paste read failures report the error and disable only the original menu", async () => {
  for (const replaceMenu of [false, true]) {
    let rejectRead;
    const { controller, state, target, statuses } = setup({ readClipboardText: () => new Promise((resolve, reject) => { rejectRead = reject; }) });
    const promise = controller.editPaste();
    if (replaceMenu) state.editableContext = { ...state.editableContext };
    const context = state.editableContext;
    rejectRead(new Error("native read failed"));
    await promise;
    assert.equal(target.value, "abcdef");
    assert.equal(state.editableContext.canPaste, replaceMenu);
    if (replaceMenu) assert.equal(state.editableContext, context);
    assert.deepEqual(statuses, ["粘贴失败"]);
  }
});

test("stale paste read failures report errors without changing menu state", async () => {
  for (const transition of ["close", "switch-menu", "reopen", "switch-target", "value", "detach", "readonly", "disabled", "permission"]) {
    let rejectRead;
    const { controller, state, target, statuses, writes } = setup({ readClipboardText: () => new Promise((resolve, reject) => { rejectRead = reject; }) });
    const promise = controller.editPaste();
    if (transition === "close") state.activePopover = null;
    if (transition === "switch-menu") state.activePopover = "device-context";
    if (transition === "reopen") state.editableContext = { ...state.editableContext };
    if (transition === "switch-target") state.editableContextTarget = createTarget("other");
    if (transition === "value") target.value = "changed";
    if (transition === "detach") target.isConnected = false;
    if (transition === "readonly") target.readOnly = true;
    if (transition === "disabled") target.disabled = true;
    if (transition === "permission") state.editableContext.canPaste = false;
    rejectRead(new Error("native read failed"));
    await promise;
    assert.deepEqual(writes, [], transition);
    assert.deepEqual(statuses, ["粘贴失败"], transition);
  }
});

test("empty selection never writes the clipboard or deletes text", async () => {
  const copied = [];
  const { controller, state, target } = setup({ context: { canCopy: false, canCut: false }, copyText: async value => { copied.push(value); return false; } });
  state.editableSelection = { start: 2, end: 2 };
  await controller.editCopy();
  await controller.editCut();
  assert.deepEqual(copied, []);
  assert.equal(target.value, "abcdef");
});

test("hidden-password permissions block copy and cut while allowing paste and select all", async () => {
  const copied = [];
  const { controller, target } = setup({ context: { kind: "password" }, copyText: async value => { copied.push(value); return true; } });
  target.type = "password";
  await controller.editCopy();
  await controller.editCut();
  assert.deepEqual(copied, []);
  controller.editSelectAll();
  assert.equal(target.selectionEnd, target.value.length);
  const paste = setup({ context: { kind: "password", canCopy: false, canCut: false } });
  paste.target.type = "password";
  await paste.controller.editPaste();
  assert.equal(paste.target.value, "apastedef");
});

test("select all and clear search obey permissions and close the menu", () => {
  const selected = setup({ context: { canSelectAll: true } });
  selected.controller.editSelectAll();
  assert.equal(selected.target.selectionStart, 0);
  assert.equal(selected.target.selectionEnd, 6);
  assert.equal(selected.state.activePopover, null);

  const cleared = setup({ context: { kind: "search", canCopy: false, canCut: false, canPaste: false, canSelectAll: false, canClearSearch: true } });
  cleared.controller.editClearSearch();
  assert.equal(cleared.state.searchCleared, true);
  assert.equal(cleared.state.activePopover, null);

  const blocked = setup({ context: { canSelectAll: false } });
  blocked.controller.editSelectAll();
  assert.equal(blocked.state.activePopover, "editable-context");
});

test("disabled and readonly targets block editing actions", async () => {
  const disabled = setup({ context: { canCopy: true, canCut: true, canPaste: true, canSelectAll: true, canClearSearch: true } });
  disabled.target.disabled = true;
  await disabled.controller.editCopy();
  await disabled.controller.editCut();
  await disabled.controller.editPaste();
  disabled.controller.editSelectAll();
  disabled.controller.editClearSearch();
  assert.equal(disabled.target.value, "abcdef");
  assert.equal(disabled.state.activePopover, "editable-context");

  const readonly = setup({ context: { canCut: true, canPaste: true, canClearSearch: true } });
  readonly.target.readOnly = true;
  await readonly.controller.editCut();
  await readonly.controller.editPaste();
  readonly.controller.editClearSearch();
  assert.equal(readonly.target.value, "abcdef");
  assert.equal(readonly.state.activePopover, "editable-context");

  const selectable = setup();
  selectable.target.readOnly = true;
  await selectable.controller.editCopy();
  selectable.controller.editSelectAll();
  assert.equal(selectable.target.selectionEnd, selectable.target.value.length);
  assert.equal(selectable.state.activePopover, null);
});
