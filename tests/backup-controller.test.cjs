const test = require('node:test');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { createBackupController } = require(join(process.env.CLEANUP_REGRESSION_COMPILED_DIR, 'lib/controllers/backup-controller.js'));
const empty = () => ({ revision: 0, items: [], customDeviceTypes: [], snapshots: [] });
function fixture(options = {}) {
  const calls = []; let view; let data = empty(); let preferences = { fictional: true };
  const safety = { id: 'before-restore', createdAt: '2026-11-08T00:00:00Z', reason: '恢复加密备份前自动保存', items: [], customDeviceTypes: [] };
  const controller = createBackupController({
    available: () => options.available !== false, capture: () => data, settings: () => preferences,
    flushVault: async () => { calls.push('flush'); await options.flush?.(); },
    flushSettings: async () => calls.push('settings-flush'),
    createSafetySnapshot: async () => { calls.push('snapshot'); if (options.snapshotFailure) return null; data = { ...data, snapshots: [safety, ...data.snapshots].slice(0, 10) }; await options.duringSnapshot?.(() => { data = { ...data, customDeviceTypes: [{ changed: true }] }; }); return safety; },
    applyVault: next => { calls.push('apply'); data = next; },
    persistRestored: async () => { calls.push('persist'); if (options.saveFailure) throw Error('虚构磁盘已满'); },
    restoreSettings: async imported => { calls.push('preferences'); if (options.preferencesFailure) throw Error('虚构设置失败'); preferences = imported; },
    publish: next => { view = next; }, close: () => calls.push('close'),
  }, {
    encode: async (...args) => { calls.push(['encode', ...args]); await options.encode?.(); return 'encrypted-fictional'; },
    decode: async () => { calls.push('decode'); if (options.decodeFailure) throw Error('备份密码不正确或文件已损坏'); return { vault: JSON.stringify(empty()), settings: JSON.stringify({ restored: true }) }; },
    chooseSave: async () => options.cancelSave ? null : '/fictional/test.psdbackup',
    chooseOpen: async () => { calls.push('choose-open'); if (options.pick) return options.pick(); return options.cancelOpen ? null : '/fictional/test.psdbackup'; },
    read: async () => 'encrypted-fictional',
    write: async () => calls.push('write'),
  });
  return { controller, calls, view: () => view, data: () => data, change: () => { data = { ...data, revision: 7 }; } };
}
test('backup checks password and confirmation before any IO', async () => {
  const f = fixture(); await f.controller.open('create');
  await f.controller.submit('1234567', '1234567'); assert.match(f.view().error, /至少/); assert.deepEqual(f.calls, []);
  await f.controller.submit('12345678', 'different'); assert.match(f.view().error, /一致/); assert.deepEqual(f.calls, []);
});
test('create captures only the complete vault and never exports app preferences', async () => {
  const f = fixture(); await f.controller.open('create'); await f.controller.submit('测试备份密码123', '测试备份密码123');
  assert.equal(f.view().stage, 'done'); assert.ok(f.calls.includes('write'));
  const encoded = f.calls.find(c => Array.isArray(c));
  assert.deepEqual(JSON.parse(encoded[1]), empty());
  assert.deepEqual(encoded.slice(2), ['测试备份密码123']);
  assert.ok(!f.calls.includes('settings-flush'));
});
test('file cancellation does not write a backup or restore assets', async () => {
  const f = fixture({ cancelSave: true }); await f.controller.open('create'); await f.controller.submit('12345678', '12345678'); assert.equal(f.view().stage, 'password'); assert.ok(!f.calls.includes('write'));
  const g = fixture({ cancelOpen: true }); await g.controller.open('restore'); await g.controller.submit('12345678'); assert.deepEqual(g.calls, ['choose-open']);
});
test('wrong backup password leaves current data and settings untouched', async () => {
  const f = fixture({ decodeFailure: true }); await f.controller.open('restore'); await f.controller.submit('12345678'); assert.match(f.view().error, /密码/); assert.ok(!f.calls.includes('snapshot')); assert.ok(!f.calls.includes('apply'));
});
test('restore requires a separate confirmation, preserves current snapshot and then saves', async () => {
  const f = fixture(); await f.controller.open('restore'); await f.controller.submit('12345678'); assert.equal(f.view().stage, 'review'); assert.ok(!f.calls.includes('apply'));
  await f.controller.confirmRestore(); assert.equal(f.view().stage, 'done'); assert.equal(f.data().snapshots[0].id, 'before-restore'); assert.ok(f.calls.indexOf('snapshot') < f.calls.indexOf('apply')); assert.ok(f.calls.includes('persist')); assert.ok(!f.calls.includes('preferences'));
});
test('changes after preview or during safety snapshot reject stale restoration', async () => {
  const f = fixture(); await f.controller.open('restore'); await f.controller.submit('12345678'); f.change(); await f.controller.confirmRestore(); assert.match(f.view().error, /变化/); assert.ok(!f.calls.includes('apply'));
  const g = fixture({ duringSnapshot: async change => change() }); await g.controller.open('restore'); await g.controller.submit('12345678'); await g.controller.confirmRestore(); assert.match(g.view().error, /变化/); assert.ok(!g.calls.includes('apply'));
});
test('snapshot failure cancels restore, and save failure retains applied state without false success', async () => {
  const f = fixture({ snapshotFailure: true }); await f.controller.open('restore'); await f.controller.submit('12345678'); await f.controller.confirmRestore(); assert.ok(!f.calls.includes('apply'));
  const g = fixture({ saveFailure: true }); await g.controller.open('restore'); await g.controller.submit('12345678'); await g.controller.confirmRestore(); assert.equal(g.view().stage, 'done'); assert.match(g.view().error, /磁盘/); assert.ok(!g.calls.includes('preferences')); assert.equal(g.data().snapshots[0].id, 'before-restore');
});
test('legacy backup preferences are ignored during restore', async () => {
  const f = fixture({ preferencesFailure: true }); await f.controller.open('restore'); await f.controller.submit('12345678'); await f.controller.confirmRestore();
  assert.equal(f.view().stage, 'done'); assert.equal(f.view().error, ''); assert.match(f.view().message, /资产库已恢复/); assert.ok(!f.calls.includes('preferences'));
});
test('busy work rejects duplicate submit and close; clearing cancels late results', async () => {
  let release; const f = fixture({ encode: () => new Promise(r => { release = r; }) }); await f.controller.open('create'); const work = f.controller.submit('12345678', '12345678');
  await new Promise(r => setImmediate(r)); await f.controller.submit('12345678', '12345678'); f.controller.close(); assert.ok(!f.calls.includes('close')); f.controller.clear(); release(); await work; assert.ok(!f.calls.includes('write')); assert.equal(f.view().mode, null);
});

test('restore chooses the file before asking for a password and retries without reopening picker', async () => {
  const f = fixture({ decodeFailure: true });
  assert.equal(await f.controller.open('restore'), true);
  assert.equal(f.view().fileName, 'test.psdbackup');
  assert.equal(f.view().stage, 'password');
  assert.ok(!f.calls.includes('decode'));
  await f.controller.submit('12345678');
  assert.match(f.view().error, /密码/);
  assert.equal(f.view().fileName, 'test.psdbackup');
  assert.equal(f.view().stage, 'password');
  assert.equal(f.calls.filter(c => c === 'choose-open').length, 1);
  const g = fixture({ cancelOpen: true });
  assert.equal(await g.controller.open('restore'), false);
  assert.equal(g.view().mode, null);
});

test('clearing pending file selection does not reopen the password dialog', async () => {
  let release;
  const f = fixture({ pick: () => new Promise(resolve => { release = resolve; }) });
  const opening = f.controller.open('restore');
  assert.equal(f.view().busy, true);
  assert.equal(await f.controller.open('restore'), false);
  f.controller.clear(); release('/fictional/late.psdbackup');
  assert.equal(await opening, false);
  assert.equal(f.view().mode, null);
  assert.ok(!f.calls.includes('decode'));
});
