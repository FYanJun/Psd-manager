import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

const server = await createServer({
  configFile: false,
  plugins: [svelte()],
  server: { middlewareMode: true },
  appType: "custom",
  ssr: { noExternal: ["svelte", "@tabler/icons-svelte"] },
});
after(() => server.close());

const { render } = await server.ssrLoadModule("svelte/server");
const { default: ClearableInput } = await server.ssrLoadModule("/src/components/ClearableInput.svelte");
const { default: ClearableTextarea } = await server.ssrLoadModule("/src/components/ClearableTextarea.svelte");
const { default: TypePicker } = await server.ssrLoadModule("/src/components/TypePicker.svelte");
const { default: DeviceDialog } = await server.ssrLoadModule("/src/components/dialogs/DeviceDialog.svelte");

function buttons(html) {
  return html.match(/<button\b[^>]*>/g) ?? [];
}

test("disabled password inputs disable both clear and reveal actions", () => {
  const { body } = render(ClearableInput, { props: { value: "secret", type: "password", disabled: true } });
  const actions = buttons(body);
  assert.equal(actions.length, 2);
  assert.ok(actions.every(button => /\bdisabled(?:\s|>|=)/.test(button)));
  assert.match(body, /type="password"/);
});

test("enabled password inputs retain clear and reveal actions", () => {
  const { body } = render(ClearableInput, { props: { value: "secret", type: "password" } });
  assert.equal(buttons(body).length, 2);
  assert.ok(buttons(body).every(button => !/\bdisabled(?:\s|>|=)/.test(button)));
});

test("empty and non-clearable inputs omit the clear action", () => {
  assert.equal(buttons(render(ClearableInput, { props: { value: "" } }).body).length, 0);
  assert.equal(buttons(render(ClearableInput, { props: { value: "text", clearable: false } }).body).length, 0);
});

test("disabled textarea disables its clear action without discarding text", () => {
  const { body } = render(ClearableTextarea, { props: { value: "第一行\n第二行", disabled: true } });
  assert.equal(buttons(body).length, 1);
  assert.match(buttons(body)[0], /\bdisabled(?:\s|>|=)/);
  assert.match(body, /第一行\n第二行/);
});

test("textarea clears remain available only for nonempty enabled fields", () => {
  const { body } = render(ClearableTextarea, { props: { value: "notes" } });
  assert.equal(buttons(body).length, 1);
  assert.doesNotMatch(buttons(body)[0], /\bdisabled(?:\s|>|=)/);
  assert.equal(buttons(render(ClearableTextarea, { props: { value: "" } }).body).length, 0);
});

const serverType = { uuid: "server", label: "服务器", iconText: "服", color: "blue" };
const routerType = { uuid: "router", label: "路由器", iconText: "路", color: "green" };

function picker(props = {}) {
  return render(TypePicker, { props: {
    selectedMeta: serverType,
    selectedValue: serverType.label,
    options: [serverType, routerType],
    open: true,
    scope: "device",
    optionsId: "device-type-options",
    toggle: () => {},
    select: () => {},
    ...props,
  } }).body;
}

test("shared type picker preserves search identity while portal candidates mount only in the browser", () => {
  const body = picker();
  const input = body.match(/<input\b[^>]*role="combobox"[^>]*>/)?.[0];
  assert.ok(input);
  assert.match(input, /aria-controls="device-type-options"/);
  assert.match(input, /aria-label="搜索设备类型"/);
  assert.match(input, /aria-expanded="true"/);
  assert.doesNotMatch(body, /role="listbox"|role="option"/);
  assert.doesNotMatch(body, /台设备/);
});

test("bulk picker retains selected zero count and distinct input identity before portal mount", () => {
  const body = picker({
    scope: "bulk",
    optionsId: "bulk-type-options",
    ariaLabel: "批量改密设备类型",
    searchAriaLabel: "搜索批量改密设备类型",
    selectedMeta: { ...serverType, count: 0 },
    options: [{ ...serverType, count: 0 }, { ...routerType, count: 3 }],
    showCount: true,
  });
  assert.match(body, /aria-controls="bulk-type-options"/);
  assert.match(body, /aria-label="搜索批量改密设备类型"/);
  assert.match(body, /0 台设备/);
  assert.doesNotMatch(body, /role="option"/);
});

test("closed and empty type pickers do not render stale candidates", () => {
  const closed = picker({ open: false });
  assert.doesNotMatch(closed, /role="listbox"|role="option"/);
  assert.match(closed, /<input\b[^>]*role="combobox"[^>]*aria-expanded="false"/);
  assert.match(closed, /value="服务器"/);
  const body = picker({ options: [] });
  assert.doesNotMatch(body, /role="listbox"/);
  assert.doesNotMatch(body, /role="option"/);
});

test("editing a device keeps its type readonly instead of mounting a picker", () => {
  const { body } = render(DeviceDialog, { props: {
    deviceForm: { id: 1, deviceName: "NAS", deviceType: "服务器", ipAddress: "", assetCode: "", location: "", notes: "" },
    selectedDeviceFormTypeMeta: serverType,
    filteredDeviceTypeOptions: [serverType],
    deviceTypeOptionsLength: 1,
    closeOverlays: () => {},
    toggleTypePicker: () => {},
    setDeviceFormType: () => {},
    saveDevice: () => {},
  } });
  assert.match(body, /aria-readonly="true"/);
  assert.doesNotMatch(body, /type-combo-trigger/);
});

test("input surface ink preserves composition, editing and reduced-motion contracts", { timeout: 60000 }, async context => {
  const require = createRequire(import.meta.url);
  let chromium;
  try {
    chromium = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright")).chromium;
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error;
    context.skip("Playwright unavailable; set PLAYWRIGHT_MODULE_PATH");
    return;
  }

  const cacheDir = await mkdtemp(join(tmpdir(), "psd-input-ink-"));
  const entryId = "\0input-ink-test";
  const source = [
    'import { createClassComponent } from "svelte/legacy";',
    'import ClearableInput from "/src/components/ClearableInput.svelte";',
    'import ClearableTextarea from "/src/components/ClearableTextarea.svelte";',
    'import "/src/styles.css";',
    'const calls = []; const pulses = [];',
    'for (const [id, component, props] of [["text", ClearableInput, { ariaLabel: "演示输入" }], ["password", ClearableInput, { ariaLabel: "演示密码", type: "password", validateAccountPassword: true }], ["notes", ClearableTextarea, { ariaLabel: "演示备注" }]]) {',
    '  const target = document.getElementById(id);',
    '  new MutationObserver(records => { for (const record of records) for (const node of record.addedNodes) if (node instanceof Element && node.matches(".ink-wash")) pulses.push(id); }).observe(target, { childList: true, subtree: true });',
    '  createClassComponent({ component, target, props: { ...props, onValueChange: value => calls.push([id, value]) } });',
    '}',
    'window.inkTest = { calls, pulses };',
  ].join("\n");
  let liveServer;
  let browser;
  try {
    liveServer = await createServer({
      configFile: false, cacheDir, appType: "custom", logLevel: "error",
      server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
      optimizeDeps: { noDiscovery: true, include: [] },
      plugins: [svelte(), {
        name: "input-ink-test",
        resolveId: id => id === entryId ? entryId : undefined,
        load: id => id === entryId ? source : undefined,
        configureServer(instance) {
          instance.middlewares.use((request, response, next) => {
            if (request.url !== "/input-ink-test") return next();
            response.setHeader("Content-Type", "text/html; charset=utf-8");
            response.end('<div id="text"></div><div id="password"></div><div id="notes"></div><script type="module" src="/@id/__x00__input-ink-test"></script>');
          });
        },
      }],
    });
    await liveServer.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const reset = async () => {
      await page.goto(liveServer.resolvedUrls.local[0] + "input-ink-test");
      await page.waitForFunction(() => Boolean(window.inkTest));
    };
    const pulses = id => page.evaluate(id => window.inkTest.pulses.filter(field => field === id).length, id);

    for (const [id, selector] of [["text", "input"], ["password", "input"], ["notes", "textarea"]]) {
      await context.test(`${id} defers ink during composition and commits one surface pulse`, async () => {
        await reset();
        const field = page.locator(`#${id} ${selector}`);
        await field.focus();
        await field.evaluate(element => {
          element.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
          element.value = "中";
          element.setSelectionRange(1, 1);
          element.dispatchEvent(new InputEvent("input", { bubbles: true, data: "中", isComposing: true, inputType: "insertCompositionText" }));
        });
        assert.equal(await field.inputValue(), "中");
        assert.equal(await pulses(id), 0);
        await field.evaluate(element => {
          element.value = "中文";
          element.setSelectionRange(2, 2);
          element.dispatchEvent(new InputEvent("input", { bubbles: true, data: "文", isComposing: true, inputType: "insertCompositionText" }));
        });
        assert.equal(await pulses(id), 0);
        await field.evaluate(element => {
          element.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "中文" }));
          element.dispatchEvent(new InputEvent("input", { bubbles: true, data: "中文", inputType: "insertText" }));
        });
        await page.waitForFunction(id => window.inkTest.pulses.filter(field => field === id).length === 1, id);
        assert.equal(await field.inputValue(), "中文");
        assert.deepEqual(await field.evaluate(element => [element.selectionStart, element.selectionEnd, document.activeElement === element]), [2, 2, true]);
        const ink = page.locator(`#${id} .ink-wash`);
        assert.equal(await ink.getAttribute("aria-hidden"), "true");
        const layers = await ink.evaluate(element => ({
          pointerEvents: getComputedStyle(element).pointerEvents,
          before: getComputedStyle(element, "::before").animationName,
          afterDelay: getComputedStyle(element, "::after").animationDelay,
          inputFilter: getComputedStyle(element.parentElement.querySelector("input, textarea")).filter,
        }));
        assert.equal(layers.pointerEvents, "none");
        assert.match(layers.before, /ink-wash/);
        assert.equal(layers.afterDelay, "0.055s");
        assert.equal(layers.inputFilter, "none");
        // A second composition must leave the previous ink node in place until commit.
        await ink.evaluate(element => { element.dataset.previousPulse = "true"; });
        await field.evaluate(element => {
          element.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
          element.value = "中文测";
          element.setSelectionRange(3, 3);
          element.dispatchEvent(new InputEvent("input", { bubbles: true, data: "测", isComposing: true, inputType: "insertCompositionText" }));
        });
        assert.equal(await pulses(id), 1);
        assert.equal(await ink.getAttribute("data-previous-pulse"), "true");
        await field.dispatchEvent("compositionend", { bubbles: true, data: "测" });
        await page.waitForFunction(id => window.inkTest.pulses.filter(field => field === id).length === 2, id);
        assert.equal(await ink.getAttribute("data-previous-pulse"), null);
        assert.equal(await field.inputValue(), "中文测");
      });

      await context.test(`${id} keeps native replacement, paste and selection while ink settles`, async () => {
        await reset();
        const field = page.locator(`#${id} ${selector}`);
        await field.fill("abcdef");
        await field.evaluate(element => element.setSelectionRange(2, 4));
        await page.keyboard.insertText("中文");
        assert.equal(await field.inputValue(), "ab中文ef");
        assert.deepEqual(await field.evaluate(element => [element.selectionStart, element.selectionEnd]), [4, 4]);
        const paste = await field.evaluate(element => {
          element.setSelectionRange(2, 4);
          const clipboardData = new DataTransfer();
          clipboardData.setData("text/plain", "贴入🔑");
          const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData });
          element.dispatchEvent(event);
          // Model the browser default edit after paste listeners, without touching the OS clipboard.
          if (!event.defaultPrevented) {
            element.setRangeText(clipboardData.getData("text/plain"), element.selectionStart, element.selectionEnd, "end");
            element.dispatchEvent(new InputEvent("input", { bubbles: true, data: "贴入🔑", inputType: "insertFromPaste" }));
          }
          return event.defaultPrevented;
        });
        assert.equal(paste, false);
        assert.equal(await field.inputValue(), "ab贴入🔑ef");
        assert.deepEqual(await field.evaluate(element => [element.selectionStart, element.selectionEnd]), [6, 6]);
        await field.evaluate(element => element.setSelectionRange(1, 6));
        await page.evaluate(async () => { await Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => {}))); });
        assert.equal(await field.inputValue(), "ab贴入🔑ef");
        assert.deepEqual(await field.evaluate(element => [element.selectionStart, element.selectionEnd, document.activeElement === element]), [1, 6, true]);
        assert.deepEqual(await page.evaluate(id => window.inkTest.calls.filter(call => call[0] === id).map(call => call[1]), id), ["abcdef", "ab中文ef", "ab贴入🔑ef"]);
        if (id === "password") {
          await page.getByRole("button", { name: "显示密码", exact: true }).click();
          assert.equal(await field.getAttribute("type"), "text");
          assert.equal(await field.inputValue(), "ab贴入🔑ef");
          await page.getByRole("button", { name: "隐藏密码", exact: true }).click();
          assert.equal(await field.getAttribute("type"), "password");
          assert.equal(await field.inputValue(), "ab贴入🔑ef");
          assert.equal(await pulses(id), 3);
        }
      });
    }

    await context.test("reduced motion hides the ink and disables both staggered animations", async () => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await reset();
      for (const [id, selector] of [["text", "input"], ["password", "input"], ["notes", "textarea"]]) {
        const field = page.locator(`#${id} ${selector}`);
        await field.fill("减少动态效果演示");
        const ink = page.locator(`#${id} .ink-wash`);
        await ink.waitFor({ state: "attached" });
        assert.equal(await ink.isVisible(), false);
        assert.deepEqual(await ink.evaluate(element => [getComputedStyle(element, "::before").animationName, getComputedStyle(element, "::after").animationName]), ["none", "none"]);
        assert.equal(await field.inputValue(), "减少动态效果演示");
      }
      assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await liveServer?.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
