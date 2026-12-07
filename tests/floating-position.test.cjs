const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const floatingDom = require("@floating-ui/dom");
const floatingCore = require("@floating-ui/core");

const compiledDir = process.env.CLEANUP_REGRESSION_COMPILED_DIR;
if (!compiledDir) throw new Error("Run npm run test:logic");
const { createFloatingPositioner } = require(path.join(compiledDir, "lib/floating-position.js"));

function result(x, y) {
  return { x, y, strategy: "fixed", placement: "bottom-start", middlewareData: {} };
}

// Virtual anchors obey the same measurement contract as real DOM elements.
function reference(x = 10, y = 10, width = 25, height = 18) {
  return { getBoundingClientRect: () => ({ x, y, width, height, top: y, left: x, right: x + width, bottom: y + height }) };
}
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
test.beforeEach(() => {
  Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: { innerHeight: 240 } });
});
test.afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else delete globalThis.window;
});

test("floating position ignores superseded results and stops updates after destroy", async (context) => {
  const pending = [];
  const updates = [];
  const positioned = [];
  let update;
  let cleaned = 0;
  context.mock.method(floatingDom, "autoUpdate", (reference, floating, callback) => {
    update = callback;
    updates.push(callback());
    return () => cleaned++;
  });
  context.mock.method(floatingDom, "computePosition", (reference, floating, options) => new Promise(resolve => {
    pending.push({ resolve, options });
  }));
  const floating = { style: {}, dataset: {}, scrollHeight: 110 };
  const destroy = createFloatingPositioner(reference(), floating, {
    maxHeight: 220,
    onPositioned: position => positioned.push(position),
  });
  assert.equal(pending.length, 1);
  assert.equal(floating.style.visibility, "hidden");
  updates.push(update());
  pending[1].resolve(result(10, 20));
  await updates[1];
  pending[0].resolve(result(90, 99));
  await updates[0];
  assert.equal(floating.style.left, "10px");
  assert.equal(floating.style.visibility, "visible");
  assert.equal(positioned.length, 1);
  updates.push(update());
  destroy();
  const styles = { ...floating.style };
  pending[2].options.middleware.find(entry => entry.name === "size").options.apply({
    availableHeight: 1, rects: {}, elements: { floating },
  });
  pending[2].resolve(result(100, 100));
  await updates[2];
  assert.deepEqual(floating.style, styles);
  assert.equal(positioned.length, 1);
  assert.equal(cleaned, 1);
});


test("floating positioning failures are handled without revealing an unpositioned menu", async (context) => {
  let initial;
  context.mock.method(floatingDom, "autoUpdate", (reference, floating, update) => {
    initial = update();
    return () => {};
  });
  context.mock.method(floatingDom, "computePosition", async () => { throw new Error("measurement failed"); });
  const logged = context.mock.method(console, "error", () => {});
  const floating = { style: {}, dataset: {}, scrollHeight: 110 };
  const destroy = createFloatingPositioner(reference(), floating);
  await initial;
  assert.equal(floating.style.visibility, "hidden");
  assert.equal(logged.mock.callCount(), 1);
  destroy();
});

test("real floating middleware flips and shifts a menu at the viewport edge", async (context) => {
  let initial;
  context.mock.method(floatingDom, "autoUpdate", (reference, floating, update) => {
    initial = update();
    return () => {};
  });
  const floating = { style: {}, dataset: {}, scrollHeight: 110 };
  const dimensions = () => ({ width: 180, height: 110 });
  const platform = {
    getElementRects: () => ({ reference: { x: 290, y: 218, width: 25, height: 18 }, floating: { x: 0, y: 0, ...dimensions() } }),
    getClippingRect: () => ({ x: 0, y: 0, width: 320, height: 240 }),
    getDimensions: dimensions,
    isElement: () => false,
    isRTL: () => false,
  };
  context.mock.method(floatingDom, "computePosition", (reference, element, options) => floatingCore.computePosition(reference, element, { ...options, platform }));
  const destroy = createFloatingPositioner(reference(290, 218), floating, { maxHeight: 220 });
  await initial;
  assert.equal(floating.dataset.placement, "top-end");
  assert.equal(floating.style.left, "132px");
  assert.equal(floating.style.top, "102px");
  assert.ok(parseFloat(floating.style.maxHeight) <= 220);
  destroy();
});
