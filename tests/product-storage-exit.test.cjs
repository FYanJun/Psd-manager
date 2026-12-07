const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");

const compiledDir = process.env.CLEANUP_REGRESSION_COMPILED_DIR;
if (!compiledDir) throw Error("CLEANUP_REGRESSION_COMPILED_DIR is required");
const { createVaultStorageController } = require(path.join(compiledDir, "lib/controllers/vault-storage-controller.js"));
const content = JSON.stringify({ revision: 0, items: [], customDeviceTypes: [], snapshots: [] });
const drain = () => new Promise(resolve => setImmediate(resolve));

function fixture(options = {}) {
  const calls = [], views = [], handlers = {};
  let readFails = options.readFails ?? true;
  let exitFails = options.exitFails ?? false;
  let securityBusy = options.securityBusy ?? false;
  const window = {
    onCloseRequested: async callback => { handlers.native = callback; return () => {}; },
    destroy: async () => calls.push("destroy"), show: async () => calls.push("show"),
  };
  const platform = {
    currentWindow: () => options.browser ? null : window,
    listen: async (name, callback) => { handlers[name] = callback; return () => {}; },
    exit: async () => { calls.push("exit"); if (exitFails) throw Error("fictional IPC failure"); },
  };
  const controller = createVaultStorageController({
    capture: revision => ({ ...JSON.parse(content), revision }), applyLoaded: () => calls.push("apply"),
    clampLayout() {}, showStatus: message => calls.push(["toast", message]),
    captureWindowBounds: async () => { calls.push("bounds"); await options.captureBounds?.(); }, persistAppSettings: async () => calls.push("settings"),
    isLockEnabled: () => true, isLocked: () => false,
    hasPendingRecoveryFile: () => Boolean(options.pendingRecovery), lock: async () => calls.push("lock"),
    isSecurityOperationBusy: () => securityBusy,
    clearSensitiveState: () => calls.push("clear"), writeViewState: state => views.push(state),
  }, {
    read: async () => { if (readFails) throw Error("fictional vault read failure"); return content; },
    write: async (...args) => { calls.push("write"); if (options.write) return options.write(...args); throw Error("fictional disk full"); },
  }, platform);
  return { controller, calls, views, handlers, setReadFailure: value => { readFails = value; }, setExitFailure: value => { exitFails = value; }, setSecurityBusy: value => { securityBusy = value; } };
}

for (const event of ["native", "window-close-requested", "window-exit-requested", "tray-exit-requested", "button"]) {
  test(`unhydrated read failure exits the full app without writes or locking: ${event}`, async () => {
    const f = fixture();
    await f.controller.initialize(); await f.controller.mountCloseProtection();
    assert.equal(f.views.at(-1).canExit, true);
    if (event === "button") await f.controller.exitApplication();
    else f.handlers[event]({ preventDefault: () => f.calls.push("prevent") });
    await drain();
    assert.deepEqual(f.calls, event === "native" ? ["prevent", "exit"] : ["exit"]);
    f.controller.destroy();
  });
}

test("exit IPC failure remains visible inside storage state and permits retry", async () => {
  const f = fixture({ exitFails: true }); await f.controller.initialize();
  await f.controller.exitApplication();
  assert.deepEqual(f.calls, ["exit", "show"]);
  assert.match(f.views.at(-1).exitError, /fictional IPC failure/);
  assert.equal(f.views.at(-1).exiting, false);
  assert.equal(f.views.at(-1).canExit, true);
  f.setExitFailure(false); await f.controller.exitApplication();
  assert.deepEqual(f.calls, ["exit", "show", "exit"]);
  assert.equal(f.views.at(-1).exitError, "");
});

test("pending recovery file and dirty startup content each prevent read-failure exit", async () => {
  for (const reason of ["recovery", "dirty"]) {
    const f = fixture({ pendingRecovery: reason === "recovery" });
    await f.controller.initialize();
    if (reason === "dirty") f.controller.refreshDirtyState();
    await f.controller.exitApplication();
    assert.deepEqual(f.calls, ["show"]);
    assert.equal(f.views.at(-1).canExit, false);
    assert.match(f.views.at(-1).exitError, /退出失败/);
  }
});

test("a later reload failure cannot discard a previously hydrated vault", async () => {
  const f = fixture({ readFails: false }); await f.controller.initialize();
  f.setReadFailure(true); await f.controller.initialize(); await f.controller.exitApplication();
  assert.deepEqual(f.calls, ["apply", "show"]);
  assert.equal(f.views.at(-1).state, "load-error");
  assert.equal(f.views.at(-1).canExit, false);
});

test("save failure still blocks native close and tray exit with an overlay error", async () => {
  for (const event of ["window-close-requested", "tray-exit-requested"]) {
    const f = fixture({ readFails: false }); await f.controller.initialize();
    await assert.rejects(f.controller.persistImmediately(), /fictional disk full/);
    await f.controller.mountCloseProtection(); f.handlers[event](); await drain();
    assert.deepEqual(f.calls, ["apply", "write", "show"]);
    assert.equal(f.views.at(-1).state, "save-error");
    assert.equal(f.views.at(-1).canExit, false);
    assert.match(f.views.at(-1).exitError, /fictional disk full/);
    f.controller.destroy();
  }
});

test("browser preview never invokes desktop exit", async () => {
  const f = fixture({ browser: true }); await f.controller.initialize();
  assert.equal(f.views.at(-1).canExit, false);
  await f.controller.exitApplication();
  assert.deepEqual(f.calls, []);
  assert.match(f.views.at(-1).exitError, /浏览器预览不能退出桌面应用/);
});

test("loading state cannot take the startup-failure exit path", async () => {
  const f = fixture();
  await f.controller.exitApplication();
  assert.equal(f.calls[0], "show");
  assert.equal(f.calls.includes("exit"), false);
  assert.equal(f.views.at(-1).state, "loading");
});

test("a read failure during an in-flight write never discards the save", async () => {
  let finishWrite;
  const f = fixture({ readFails: false, write: () => new Promise(resolve => { finishWrite = resolve; }) });
  await f.controller.initialize();
  const completion = f.controller.persistImmediately();
  f.setReadFailure(true); await f.controller.initialize(); await f.controller.exitApplication();
  assert.equal(f.controller.hasUnsavedChanges(), true);
  assert.equal(f.views.at(-1).canExit, false);
  assert.deepEqual(f.calls, ["apply", "write", "show"]);
  finishWrite(JSON.stringify({ ...JSON.parse(content), revision: 1 }));
  await completion;
});

for (const event of ["native", "window-close-requested", "tray-exit-requested"]) {
  test(`security operation with no recovery file blocks close until completion: ${event}`, async () => {
    const f = fixture({ readFails: false, securityBusy: true });
    await f.controller.initialize(); await f.controller.mountCloseProtection();
    f.handlers[event]({ preventDefault: () => f.calls.push("prevent") }); await drain();
    assert.equal(f.calls.includes("write"), false);
    assert.equal(f.calls.includes("bounds"), false);
    assert.equal(f.calls.includes("settings"), false);
    assert.equal(f.calls.includes("destroy"), false);
    assert.equal(f.calls.includes("exit"), false);
    assert.match(f.calls.find(call => Array.isArray(call) && call[0] === "toast")[1], /安全操作正在进行，请完成后再关闭应用/);
    f.setSecurityBusy(false);
    f.handlers[event]({ preventDefault: () => f.calls.push("prevent") }); await drain();
    assert.equal(f.calls.includes("bounds"), true);
    assert.equal(f.calls.includes("settings"), true);
    assert.equal(f.calls.includes("lock"), true);
    assert.equal(f.calls.includes(event === "tray-exit-requested" ? "exit" : "destroy"), true);
    f.controller.destroy();
  });
}

test("busy security operation blocks the load-error direct exit and retries after completion", async () => {
  const f = fixture({ securityBusy: true }); await f.controller.initialize();
  assert.equal(f.views.at(-1).canExit, false);
  await f.controller.exitApplication();
  assert.deepEqual(f.calls, ["show"]);
  assert.match(f.views.at(-1).exitError, /安全操作正在进行，请完成后再关闭应用/);
  f.setSecurityBusy(false); await f.controller.exitApplication();
  assert.deepEqual(f.calls, ["show", "exit"]);
});

for (const event of ["window-close-requested", "tray-exit-requested"]) {
  test(`security operation starting during async close preparation blocks subsequent writes and exit: ${event}`, async () => {
    let finishBounds;
    const f = fixture({ readFails: false, captureBounds: () => new Promise(resolve => { finishBounds = resolve; }) });
    await f.controller.initialize(); await f.controller.mountCloseProtection();
    f.handlers[event](); await drain();
    assert.deepEqual(f.calls, ["apply", "bounds"]);
    f.setSecurityBusy(true); finishBounds(); await drain();
    assert.equal(f.calls.includes("settings"), false);
    assert.equal(f.calls.includes("destroy"), false);
    assert.equal(f.calls.includes("exit"), false);
    assert.match(f.calls.find(call => Array.isArray(call) && call[0] === "toast")[1], /安全操作正在进行，请完成后再关闭应用/);
    f.controller.destroy();
  });
}
