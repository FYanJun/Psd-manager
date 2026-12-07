import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({ configFile: false, logLevel: "error",
  server: { hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
after(() => server.close());
const { createStatusController } = await server.ssrLoadModule("/src/lib/controllers/status-controller.ts");
const success = { tone: "success", operation: "save" };

function fixture() {
  const originalWindow = globalThis.window;
  const originalNow = Date.now;
  let now = 1000;
  let nextTimer = 0;
  const timers = new Map();
  const states = [];
  const alerts = [];
  Date.now = () => now;
  globalThis.window = {
    setTimeout(callback, delay) {
      const id = ++nextTimer;
      timers.set(id, { callback, at: now + delay });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
  };
  const controller = createStatusController({ write: state => states.push(state), writeAlert: state => alerts.push(state) });
  return {
    controller, states, alerts, timers,
    message: () => states.at(-1)?.message ?? "",
    remaining: () => [...timers.values()].map(timer => timer.at - now),
    advance(ms) {
      const target = now + ms;
      for (;;) {
        const next = [...timers].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        now = next[1].at;
        timers.delete(next[0]);
        next[1].callback();
      }
      now = target;
    },
    restore() {
      controller.destroy();
      Date.now = originalNow;
      if (originalWindow === undefined) delete globalThis.window;
      else globalThis.window = originalWindow;
    },
  };
}

test("status controller follows transient toast and separate alert contracts", async context => {
  await context.test("queued results display FIFO with one timer and expire after 2500ms by default", () => {
    const f = fixture();
    try {
      f.controller.show("设备保存成功", undefined, "", null, success);
      f.controller.show("账号保存成功", undefined, "", null, success);
      f.controller.show("设置保存成功", undefined, "", null, success);
      assert.equal(f.message(), "设备保存成功");
      assert.equal(f.timers.size, 1);
      assert.deepEqual(f.remaining(), [2500]);
      f.advance(2499);
      assert.equal(f.message(), "设备保存成功");
      f.advance(1);
      assert.equal(f.message(), "账号保存成功");
      assert.equal(f.timers.size, 1);
      f.advance(2500);
      assert.equal(f.message(), "设置保存成功");
      f.advance(2500);
      assert.equal(f.message(), "");
      assert.equal(f.timers.size, 0);
    } finally { f.restore(); }
  });

  await context.test("pure results cap at 3000ms and actionable results cap at 7000ms", () => {
    const f = fixture();
    try {
      f.controller.show("设备保存成功", 12000, "", null, success);
      assert.deepEqual(f.remaining(), [3000]);
      f.controller.dismiss();
      f.controller.show("设备删除成功", 12000, "撤销", () => {}, { tone: "success", operation: "delete" });
      assert.deepEqual(f.remaining(), [7000]);
      f.advance(6999);
      assert.equal(f.message(), "设备删除成功");
      f.advance(1);
      assert.equal(f.message(), "");
    } finally { f.restore(); }
  });

  await context.test("hover or focus pause resumes only remaining time and repeated resume does not extend it", () => {
    const f = fixture();
    try {
      f.controller.show("设备保存成功", undefined, "", null, success);
      f.advance(1000);
      f.controller.pause();
      f.controller.pause();
      f.controller.show("账号保存成功", undefined, "", null, success);
      assert.equal(f.timers.size, 0);
      f.advance(10000);
      assert.equal(f.message(), "设备保存成功");
      f.controller.resume();
      assert.deepEqual(f.remaining(), [1500]);
      f.advance(500);
      f.controller.resume();
      assert.deepEqual(f.remaining(), [1000]);
      f.advance(1000);
      assert.equal(f.message(), "账号保存成功");
      assert.deepEqual(f.remaining(), [2500]);
    } finally { f.restore(); }
  });

  await context.test("dismiss advances the queue and the visible action executes once", () => {
    const f = fixture();
    try {
      let calls = 0;
      f.controller.show("设备保存成功", undefined, "", null, success);
      f.controller.show("设备删除成功", 7000, "撤销", () => { calls += 1; }, { tone: "success", operation: "delete" });
      f.controller.dismiss();
      assert.equal(f.message(), "设备删除成功");
      assert.equal(f.states.at(-1).actionLabel, "撤销");
      f.controller.runAction();
      f.controller.runAction();
      assert.equal(calls, 1);
      assert.equal(f.message(), "");
      assert.equal(f.timers.size, 0);
    } finally { f.restore(); }
  });

  await context.test("errors and warnings route to alerts without replacing or entering the toast queue", () => {
    const f = fixture();
    try {
      f.controller.show("设备保存成功", undefined, "", null, success);
      const timer = [...f.timers.keys()][0];
      f.controller.show("保存失败：虚构磁盘错误", 6000, "重试", () => {}, { tone: "error", operation: "save" });
      f.controller.show("请先保存恢复文件", 12000, "", null, { tone: "warning", operation: "security" });
      assert.equal(f.alerts.length, 2);
      assert.equal(f.alerts[0].message, "保存失败：虚构磁盘错误");
      assert.equal(f.alerts[0].presentation.tone, "error");
      assert.equal(f.alerts[1].presentation.tone, "warning");
      assert.equal(f.message(), "设备保存成功");
      assert.deepEqual([...f.timers.keys()], [timer]);
      f.advance(2500);
      assert.equal(f.message(), "");
      assert.equal(f.states.some(state => state.message.includes("失败") || state.message.includes("请先")), false);
      assert.equal(f.timers.size, 0);
    } finally { f.restore(); }
  });

  await context.test("long success messages become concise operation results without leaking dynamic content", () => {
    const f = fixture();
    try {
      f.controller.show("配置导入完成：新增十台虚构设备和二十个虚构账号，所有测试内容都已应用", undefined, "", null, { tone: "success", operation: "import" });
      assert.equal(f.message(), "配置导入完成");
      assert.ok(Array.from(f.message()).length <= 20);
      assert.doesNotMatch(f.message(), /[\r\n]/);
    } finally { f.restore(); }
  });

  await context.test("multiline results become a single concise result even when under 20 characters", () => {
    const f = fixture();
    try {
      f.controller.show("设备\n保存完成", undefined, "", null, success);
      assert.equal(f.message(), "保存完成");
      f.controller.dismiss();
      f.controller.show("没有\r\n可保存的修改", undefined, "", null, { tone: "info", operation: "save" });
      assert.ok(Array.from(f.message()).length <= 20);
      assert.doesNotMatch(f.message(), /[\r\n]/);
    } finally { f.restore(); }
  });

  await context.test("error alerts preserve the complete original body instead of toast shortening", () => {
    const f = fixture();
    try {
      const message = "保存失败：这是超过二十个字符的虚构磁盘错误原因。\n请保留这一行供用户检查具体原因。";
      f.controller.show(message, 6000, "重试保存", () => {}, { tone: "error", operation: "save" });
      assert.equal(f.alerts.at(-1).message, message);
      assert.equal(f.alerts.at(-1).actionLabel, "重试保存");
      assert.equal(f.message(), "");
      assert.equal(f.timers.size, 0);
    } finally { f.restore(); }
  });

  await context.test("ending a paused queue releases the pause so a later result expires automatically", () => {
    const f = fixture();
    try {
      f.controller.show("设备保存成功", undefined, "", null, success);
      f.advance(1000);
      f.controller.pause();
      f.controller.dismiss();
      assert.equal(f.message(), "");
      f.controller.show("账号保存成功", undefined, "", null, success);
      assert.deepEqual(f.remaining(), [2500]);
      f.advance(2500);
      assert.equal(f.message(), "");
      assert.equal(f.timers.size, 0);
    } finally { f.restore(); }
  });

  await context.test("destroy clears pending timers and drops queued actions and messages", () => {
    const f = fixture();
    try {
      let calls = 0;
      f.controller.show("设备保存成功", undefined, "", null, success);
      f.controller.show("设备删除成功", 7000, "撤销", () => { calls += 1; }, { tone: "success", operation: "delete" });
      f.controller.destroy();
      const published = f.states.length;
      f.advance(20000);
      assert.equal(f.timers.size, 0);
      assert.equal(f.states.length, published);
      f.controller.runAction();
      f.controller.dismiss();
      assert.equal(calls, 0);
      assert.equal(f.states.some(state => state.message === "设备删除成功"), false);
      assert.equal(f.timers.size, 0);
    } finally { f.restore(); }
  });
});
