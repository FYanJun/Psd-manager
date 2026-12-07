const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");

const compiledDir = process.env.CLEANUP_REGRESSION_COMPILED_DIR;
if (!compiledDir) throw new Error("CLEANUP_REGRESSION_COMPILED_DIR is required");
const { createRecoveryFileController } = require(path.join(compiledDir, "lib/controllers/recovery-file-controller.js"));

const defaultName = "PsdManager-Recovery.psdm-recovery";
const sampleContent = "fictional recovery fixture";
const filters = [{ name: "Psd Manager 恢复文件", extensions: ["psdm-recovery"] }];

function setup({ desktop = true, state: initialState = {}, io: overrides = {} } = {}) {
  const state = {
    recoveryKey: sampleContent,
    recoveryAcknowledged: true,
    recoveryFileBusy: false,
    recoveryFileError: "previous save error",
    recoveryFileName: "previous.psdm-recovery",
    recoveryFileSaved: false,
    recoveryFileContent: "previous fixture",
    recoveryError: "previous read error",
    ...initialState,
  };
  const calls = [];
  const patches = [];
  const statuses = [];
  const unexpected = () => { throw new Error("unexpected I/O"); };
  const io = {
    isTauri: () => desktop,
    saveFileDialog: async options => { calls.push(["save", options]); return "/virtual/chosen.psdm-recovery"; },
    openFileDialog: async options => { calls.push(["open", options]); return "/virtual/chosen.psdm-recovery"; },
    writeTextFile: async (filePath, content) => { calls.push(["write", filePath, content]); },
    readTextFile: async filePath => { calls.push(["read", filePath]); return sampleContent; },
    downloadFile: unexpected,
    chooseBrowserFile: unexpected,
    ...overrides,
  };
  const controller = createRecoveryFileController({
    read: () => state,
    write: patch => { patches.push(patch); Object.assign(state, patch); },
    showStatus: message => statuses.push(message),
  }, io);
  return { controller, state, calls, patches, statuses };
}

test("desktop save snapshots content, writes only the chosen path and marks saved afterward", async () => {
  let resolveWrite;
  const fixture = setup({ io: { writeTextFile: (filePath, content) => {
    assert.equal(filePath, "/virtual/chosen.psdm-recovery");
    assert.equal(content, sampleContent);
    return new Promise(resolve => { resolveWrite = resolve; });
  } } });
  const pending = fixture.controller.saveRecoveryFile();
  assert.equal(fixture.state.recoveryFileBusy, true);
  assert.equal(fixture.state.recoveryFileError, "");
  fixture.state.recoveryKey = "later fictional fixture";
  await Promise.resolve();
  assert.equal(fixture.state.recoveryFileSaved, false);
  resolveWrite();
  await pending;
  assert.deepEqual(fixture.calls, [["save", { title: "保存恢复文件", defaultPath: defaultName, filters }]]);
  assert.equal(fixture.state.recoveryFileName, "chosen.psdm-recovery");
  assert.equal(fixture.state.recoveryFileSaved, true);
  assert.equal(fixture.state.recoveryAcknowledged, false);
  assert.equal(fixture.state.recoveryFileBusy, false);
  assert.deepEqual(fixture.statuses, ["恢复文件已保存"]);
});

test("save cancellation preserves prior saved state, filename and acknowledgement without writing", async () => {
  const fixture = setup({ state: { recoveryFileSaved: true }, io: { saveFileDialog: async () => null } });
  await fixture.controller.saveRecoveryFile();
  assert.deepEqual(fixture.calls, []);
  assert.equal(fixture.state.recoveryFileError, "已取消保存恢复文件");
  assert.equal(fixture.state.recoveryFileSaved, true);
  assert.equal(fixture.state.recoveryFileName, "previous.psdm-recovery");
  assert.equal(fixture.state.recoveryAcknowledged, true);
  assert.equal(fixture.state.recoveryFileBusy, false);
  assert.deepEqual(fixture.statuses, []);
});

test("dialog and write failures report errors, clear saved state and release busy", async () => {
  for (const operation of ["saveFileDialog", "writeTextFile"]) {
    for (const [error, expected] of [[new Error("fixture failure"), "fixture failure"], [new Error(""), ""], [null, "恢复文件保存失败"], [undefined, "恢复文件保存失败"], [0, "0"], ["fixture rejection", "fixture rejection"]]) {
      const fixture = setup({ state: { recoveryFileSaved: true }, io: { [operation]: async () => { throw error; } } });
      await fixture.controller.saveRecoveryFile();
      assert.equal(fixture.state.recoveryFileError, expected);
      assert.equal(fixture.state.recoveryFileSaved, false);
      assert.equal(fixture.state.recoveryFileBusy, false);
      assert.equal(fixture.state.recoveryAcknowledged, true);
      assert.deepEqual(fixture.statuses, []);
      if (operation === "saveFileDialog") assert.deepEqual(fixture.calls, []);
    }
  }
});

test("missing recovery content and preexisting busy block save without side effects", async () => {
  for (const state of [{ recoveryKey: "" }, { recoveryFileBusy: true }]) {
    const fixture = setup({ state });
    const before = { ...fixture.state };
    await fixture.controller.saveRecoveryFile();
    assert.deepEqual(fixture.state, before);
    assert.deepEqual(fixture.calls, []);
    assert.deepEqual(fixture.patches, []);
  }
  const fixture = setup({ state: { recoveryFileBusy: true } });
  await fixture.controller.chooseRecoveryFile();
  assert.deepEqual(fixture.calls, []);
  assert.deepEqual(fixture.patches, []);
});

test("save rejects concurrent operations until the pending write settles", async () => {
  let resolveDialog;
  const fixture = setup({ io: { saveFileDialog: () => new Promise(resolve => { resolveDialog = resolve; }) } });
  const first = fixture.controller.saveRecoveryFile();
  await fixture.controller.saveRecoveryFile();
  await fixture.controller.chooseRecoveryFile();
  assert.deepEqual(fixture.calls, []);
  resolveDialog("/virtual/chosen.psdm-recovery");
  await first;
  assert.equal(fixture.calls.length, 1);
  assert.equal(fixture.calls[0][0], "write");
  assert.equal(fixture.state.recoveryFileBusy, false);
});

test("pending writes block both actions and allow saving again after success or failure", async () => {
  for (const failed of [false, true]) {
    let finishWrite;
    let writes = 0;
    const fixture = setup({ io: { writeTextFile: () => {
      writes += 1;
      return new Promise((resolve, reject) => {
        finishWrite = () => failed ? reject(new Error("write failure")) : resolve();
      });
    } } });
    const pending = fixture.controller.saveRecoveryFile();
    await Promise.resolve();
    await fixture.controller.saveRecoveryFile();
    await fixture.controller.chooseRecoveryFile();
    assert.equal(writes, 1);
    assert.equal(fixture.calls.length, 1);
    assert.equal(fixture.state.recoveryFileBusy, true);
    assert.equal(fixture.state.recoveryFileSaved, false);
    assert.deepEqual(fixture.statuses, []);
    finishWrite();
    await pending;
    assert.equal(fixture.state.recoveryFileBusy, false);
    assert.equal(fixture.state.recoveryFileSaved, !failed);
    assert.equal(fixture.state.recoveryFileError, failed ? "write failure" : "");
    const retry = fixture.controller.saveRecoveryFile();
    await Promise.resolve();
    assert.equal(writes, 2);
    assert.equal(fixture.state.recoveryFileError, "");
    finishWrite();
    await retry;
    assert.equal(fixture.state.recoveryFileBusy, false);
  }
});

test("browser save uses the preview download port and releases busy on failure", async () => {
  const downloads = [];
  const fixture = setup({ desktop: false, io: { downloadFile: (content, name) => downloads.push([content, name]) } });
  await fixture.controller.saveRecoveryFile();
  assert.deepEqual(downloads, [[sampleContent, defaultName]]);
  assert.deepEqual(fixture.calls, []);
  assert.equal(fixture.state.recoveryFileName, defaultName);
  assert.equal(fixture.state.recoveryFileSaved, true);
  assert.equal(fixture.state.recoveryAcknowledged, false);
  assert.equal(fixture.state.recoveryFileBusy, false);
  const failed = setup({ desktop: false, io: { downloadFile: () => { throw new Error("preview failure"); } } });
  await failed.controller.saveRecoveryFile();
  assert.equal(failed.state.recoveryFileError, "preview failure");
  assert.equal(failed.state.recoveryFileSaved, false);
  assert.equal(failed.state.recoveryFileBusy, false);
});

test("desktop selection reads only the selected path and updates file state without parsing or trimming content", async () => {
  const fixture = setup({ state: { recoveryFileSaved: true }, io: { readTextFile: async filePath => {
    assert.equal(filePath, "/virtual/chosen.psdm-recovery");
    return "  fictional recovery fixture\n";
  } } });
  await fixture.controller.chooseRecoveryFile();
  assert.deepEqual(fixture.calls, [["open", { title: "选择恢复文件", multiple: false, filters }]]);
  assert.equal(fixture.state.recoveryError, "");
  assert.equal(fixture.state.recoveryFileContent, "  fictional recovery fixture\n");
  assert.equal(fixture.state.recoveryFileName, "chosen.psdm-recovery");
  assert.equal(fixture.state.recoveryFileSaved, false);
  assert.equal(fixture.state.recoveryAcknowledged, true);
  assert.deepEqual(fixture.statuses, ["恢复文件已选择"]);
});

test("desktop selection cancellation and unexpected multiple paths preserve the selected file", async () => {
  for (const result of [null, [], ["/virtual/first", "/virtual/second"]]) {
    const fixture = setup({ state: { recoveryFileSaved: true }, io: { openFileDialog: async () => result } });
    await fixture.controller.chooseRecoveryFile();
    assert.equal(fixture.state.recoveryError, "");
    assert.equal(fixture.state.recoveryFileContent, "previous fixture");
    assert.equal(fixture.state.recoveryFileName, "previous.psdm-recovery");
    assert.equal(fixture.state.recoveryFileSaved, true);
    assert.deepEqual(fixture.calls, []);
    assert.deepEqual(fixture.statuses, []);
  }
});

test("browser selection uses the preview port, while cancellation preserves the old file", async () => {
  const fixture = setup({ desktop: false, state: { recoveryFileSaved: true }, io: {
    chooseBrowserFile: async () => ({ content: sampleContent, name: "preview.psdm-recovery" }),
  } });
  await fixture.controller.chooseRecoveryFile();
  assert.equal(fixture.state.recoveryFileContent, sampleContent);
  assert.equal(fixture.state.recoveryFileName, "preview.psdm-recovery");
  assert.equal(fixture.state.recoveryFileSaved, false);
  assert.deepEqual(fixture.calls, []);
  assert.deepEqual(fixture.statuses, ["恢复文件已选择"]);
  const cancelled = setup({ desktop: false, io: { chooseBrowserFile: async () => null } });
  await cancelled.controller.chooseRecoveryFile();
  assert.equal(cancelled.state.recoveryFileContent, "previous fixture");
  assert.equal(cancelled.state.recoveryFileName, "previous.psdm-recovery");
  assert.deepEqual(cancelled.statuses, []);
});

test("empty and whitespace files are rejected on both platforms and clear the prior file", async () => {
  for (const desktop of [false, true]) {
    for (const content of ["", " \t\n"]) {
      const fixture = setup({ desktop, io: {
        readTextFile: async () => content,
        chooseBrowserFile: async () => ({ content, name: "empty.psdm-recovery" }),
      } });
      await fixture.controller.chooseRecoveryFile();
      assert.equal(fixture.state.recoveryFileContent, "");
      assert.equal(fixture.state.recoveryFileName, "");
      assert.equal(fixture.state.recoveryError, "恢复文件为空");
      assert.deepEqual(fixture.statuses, []);
    }
  }
});

test("read and picker failures report original errors or the read fallback and clear prior file data", async () => {
  for (const desktop of [false, true]) {
    for (const [error, expected] of [[new Error("read failure"), "read failure"], [new Error(""), ""], [null, "恢复文件读取失败"], [undefined, "恢复文件读取失败"], [0, "0"]]) {
      const fail = async () => { throw error; };
      for (const operation of desktop ? ["openFileDialog", "readTextFile"] : ["chooseBrowserFile"]) {
        const fixture = setup({ desktop, io: { [operation]: fail } });
        await fixture.controller.chooseRecoveryFile();
        assert.equal(fixture.state.recoveryFileContent, "");
        assert.equal(fixture.state.recoveryFileName, "");
        assert.equal(fixture.state.recoveryError, expected);
        assert.deepEqual(fixture.statuses, []);
      }
    }
  }
});

test("pending selection prevents duplicate pickers and saves, and releases its guard on cancellation or failure", async () => {
  for (const fail of [false, true]) {
    let finish;
    let opened = 0;
    const fixture = setup({ io: { openFileDialog: () => {
      opened += 1;
      return new Promise((resolve, reject) => { finish = () => fail ? reject(new Error("picker failure")) : resolve(null); });
    } } });
    const pending = fixture.controller.chooseRecoveryFile();
    await fixture.controller.chooseRecoveryFile();
    await fixture.controller.saveRecoveryFile();
    assert.equal(opened, 1);
    assert.equal(fixture.state.recoveryFileBusy, false);
    assert.deepEqual(fixture.calls, []);
    finish();
    await pending;
    const retry = fixture.controller.chooseRecoveryFile();
    assert.equal(opened, 2);
    finish();
    await retry;
  }
});

test("pending reads block both actions without replacing file state until reading completes", async () => {
  let finishRead;
  const fixture = setup({ state: { recoveryFileSaved: true }, io: {
    readTextFile: () => new Promise(resolve => { finishRead = resolve; }),
  } });
  const pending = fixture.controller.chooseRecoveryFile();
  await Promise.resolve();
  await fixture.controller.chooseRecoveryFile();
  await fixture.controller.saveRecoveryFile();
  assert.equal(fixture.calls.length, 1);
  assert.equal(fixture.state.recoveryFileContent, "previous fixture");
  assert.equal(fixture.state.recoveryFileName, "previous.psdm-recovery");
  assert.equal(fixture.state.recoveryFileSaved, true);
  assert.deepEqual(fixture.statuses, []);
  finishRead(sampleContent);
  await pending;
  assert.equal(fixture.state.recoveryFileContent, sampleContent);
  assert.equal(fixture.state.recoveryFileName, "chosen.psdm-recovery");
  assert.equal(fixture.state.recoveryFileSaved, false);
  await fixture.controller.saveRecoveryFile();
  assert.equal(fixture.calls.length, 3);
  assert.equal(fixture.state.recoveryFileSaved, true);
});

test("filename extraction supports Unix, Windows and empty-basename fallback", async () => {
  for (const [filePath, expected] of [["/virtual/unix.psdm-recovery", "unix.psdm-recovery"], ["C:\\virtual\\windows.psdm-recovery", "windows.psdm-recovery"], ["/", defaultName]]) {
    const fixture = setup({ io: { saveFileDialog: async () => filePath } });
    await fixture.controller.saveRecoveryFile();
    assert.equal(fixture.state.recoveryFileName, expected);
  }
});
