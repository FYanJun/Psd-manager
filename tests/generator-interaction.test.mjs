import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";

test("generator owns modal focus and offers cancellable, accessible resizing", { timeout: 90000 }, async context => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
  const cacheDir = await mkdtemp(join(tmpdir(), "psd-generator-interaction-"));
  const server = await createServer({ cacheDir, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(server.resolvedUrls.local[0]);
    const opener = page.getByRole("button", { name: "密码生成器", exact: true });
    const drawer = page.getByRole("dialog", { name: "密码生成器", exact: true });
    const open = async () => { await opener.click(); await drawer.waitFor(); };
    const close = async () => { await drawer.getByRole("button", { name: "关闭密码生成器", exact: true }).click(); await drawer.waitFor({ state: "detached" }); };
    const ratio = () => page.locator(".app-shell").evaluate(el => parseFloat(el.style.getPropertyValue("--generator-share")));
    const focusedInside = () => drawer.evaluate(el => el.contains(document.activeElement));

    await context.test("opening focuses the drawer, Tab loops, and close restores its trigger", async () => {
      await open();
      await page.waitForFunction(() => document.activeElement?.closest('.generator-drawer'));
      assert.equal(await focusedInside(), true);
      assert.equal(await drawer.locator(".drawer-header").innerText(), "密码生成器");
      assert.equal(await drawer.getByRole("group", { name: "生成结果", exact: true }).locator("code").count(), 1);
      assert.deepEqual(await drawer.getByRole("heading", { level: 3 }).allTextContents(), ["长度与数量", "字符类型", "排除规则"]);
      await page.keyboard.press("Control+n");
      assert.equal(await page.getByRole("dialog").count(), 1);
      const last = drawer.locator('button, input').last();
      await last.focus();
      await page.keyboard.press("Tab");
      assert.equal(await focusedInside(), true);
      await page.keyboard.press("Shift+Tab");
      assert.equal(await last.evaluate(el => el === document.activeElement), true);
      await page.keyboard.press("Escape");
      await drawer.waitFor({ state: "detached" });
      await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '密码生成器');
    });

    await context.test("header only shows close and arrow keys resize within bounds at every accepted window size", async () => {
      await open();
      for (const viewport of [{width:1440,height:900}, {width:1280,height:800}, {width:1024,height:720}, {width:906,height:720}]) {
        await page.setViewportSize(viewport);
        const before = await ratio();
        assert.equal(await drawer.locator(".drawer-header button").count(), 1);
        assert.equal(await drawer.locator(".drawer-header").getByRole("button", { name: "关闭密码生成器", exact: true }).count(), 1);
        const resizer = drawer.getByRole("separator", { name: "调整密码生成器宽度", exact: true });
        await resizer.press("ArrowLeft");
        assert.ok(await ratio() > before);
        await resizer.press("ArrowRight");
        assert.equal(await ratio(), before);
        await resizer.press("Home");
        assert.equal(await ratio(), 24);
        await resizer.press("End");
        assert.equal(await ratio(), 48);
        const bounds = await drawer.boundingBox();
        assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= viewport.width && bounds.y + bounds.height <= viewport.height);
        const buttons = await drawer.locator('.drawer-header button').all();
        for (const button of buttons) {
          const box = await button.boundingBox();
          assert.ok(box.x >= bounds.x && box.x + box.width <= bounds.x + bounds.width, "header buttons remain inside narrow drawer");
        }
        await resizer.press("Home");
      }
      await close();
    });

    await context.test("number steppers synchronize limits, presets, slider and disabled character rules", async () => {
      await open();
      const length = drawer.getByRole("spinbutton", { name: "密码长度", exact: true });
      await drawer.getByRole("button", { name: "增加密码长度", exact: true }).click();
      assert.equal(await length.inputValue(), "9");
      await drawer.getByRole("button", { name: "减少密码长度", exact: true }).press("Enter");
      assert.equal(await length.inputValue(), "8");
      const presets = drawer.getByRole("group", { name: "常用密码长度", exact: true });
      await presets.getByRole("button", { name: "24", exact: true }).click();
      assert.equal(await presets.getByRole("button", { name: "24", exact: true }).getAttribute("aria-pressed"), "true");
      assert.equal(await presets.getByRole("button", { name: "8", exact: true }).getAttribute("aria-pressed"), "false");
      assert.equal(await drawer.getByRole("button", { name: "增加密码长度", exact: true }).isDisabled(), true);
      await length.fill("3");
      await length.press("Tab");
      assert.equal(await drawer.getByRole("button", { name: "减少密码长度", exact: true }).isDisabled(), true);
      await drawer.getByRole("button", { name: "8", exact: true }).click();
      const slider = drawer.getByRole("slider", { name: "拖动调整密码长度", exact: true });
      await slider.press("ArrowRight");
      assert.equal(await length.inputValue(), "9");
      await slider.press("PageUp");
      assert.equal(await length.inputValue(), "11");
      await slider.press("PageDown");
      assert.equal(await length.inputValue(), "9");
      await slider.press("End");
      assert.equal(await length.inputValue(), "24");
      await slider.press("Home");
      assert.equal(await length.inputValue(), "3");
      const track = await drawer.locator(".generator-length-slider").boundingBox();
      await page.mouse.click(track.x + track.width / 2, track.y + track.height / 2);
      assert.ok(["13", "14"].includes(await length.inputValue()));
      const thumb = await slider.boundingBox();
      await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
      await page.mouse.down();
      await page.mouse.move(track.x + track.width + 8, track.y + track.height / 2, { steps: 5 });
      await page.mouse.up();
      assert.equal(await length.inputValue(), "24");
      await drawer.getByRole("button", { name: "8", exact: true }).click();
      const minimum = drawer.getByRole("spinbutton", { name: "最少数字", exact: true });
      await minimum.fill("0");
      assert.equal(await drawer.getByRole("button", { name: "减少最少数字", exact: true }).isDisabled(), true);
      await drawer.getByRole("button", { name: "增加最少数字", exact: true }).click();
      assert.equal(await minimum.inputValue(), "1");
      await drawer.getByRole("button", { name: "增加最少符号", exact: true }).click();
      assert.equal(await drawer.getByRole("spinbutton", { name: "最少符号", exact: true }).inputValue(), "3");
      for (const width of [1440, 906]) {
        await page.setViewportSize({ width, height: 720 });
        const geometry = await drawer.locator(".number-stepper").evaluateAll(elements => elements.map(element => {
          const box = element.getBoundingClientRect(), input = element.querySelector("input").getBoundingClientRect();
          const buttons = [...element.querySelectorAll("button")].map(button => button.getBoundingClientRect());
          return { overflow: element.scrollWidth > element.clientWidth, center: Math.abs((input.left + input.right) / 2 - (box.left + box.right) / 2), sizes: buttons.map(button => button.width) };
        }));
        assert.ok(geometry.every(item => !item.overflow && item.center < 1 && item.sizes.every(size => size >= 24)), JSON.stringify(geometry));
      }
      const numbers = drawer.getByRole("checkbox", { name: "数字 0-9", exact: true });
      await numbers.press("Space");
      assert.equal(await numbers.isChecked(), false);
      assert.equal(await minimum.isDisabled(), true);
      for (const name of ["增加最少数字", "减少最少数字"]) assert.equal(await drawer.getByRole("button", { name, exact: true }).isDisabled(), true);
      const result = drawer.getByRole("group", { name: "生成结果", exact: true });
      const reveal = result.getByRole("button", { name: "显示生成密码", exact: true });
      if (await reveal.count()) await reveal.click();
      assert.doesNotMatch(await result.locator("code").innerText(), /[0-9]/);
      await numbers.check();
      assert.match(await result.locator("code").innerText(), /[0-9]/);
      await page.setViewportSize({ width: 1440, height: 900 });
      await drawer.getByRole("separator", { name: "调整密码生成器宽度", exact: true }).press("End");
      await drawer.locator(".drawer-section").first().screenshot({ path: "/tmp/psd-generator-steppers.png" });
      await drawer.getByRole("separator", { name: "调整密码生成器宽度", exact: true }).press("Home");
      await close();
    });

    await context.test("an owned editing menu keeps keyboard focus and Escape closes only the menu", async () => {
      await open();
      const input = drawer.locator('.text-control').filter({ hasText: "额外排除字符" }).locator('input');
      await input.fill("abc");
      await input.focus();
      // Resolve clipboard availability after keyboard focus enters the menu.
      // Updating enabled actions must not replace its focused DOM node.
      await page.evaluate(() => {
        const original = navigator.permissions.query.bind(navigator.permissions);
        navigator.permissions.query = descriptor => descriptor.name === "clipboard-read"
          ? new Promise(resolve => { window.resolveClipboardPermission = () => resolve({ state: "denied" }); })
          : original(descriptor);
        window.restorePermissionQuery = () => { navigator.permissions.query = original; };
      });
      await input.click({ button: "right" });
      const menu = page.getByRole("menu", { name: "操作菜单", exact: true });
      await menu.waitFor();
      assert.equal(await menu.getAttribute("data-modal-owner"), await drawer.getAttribute("data-modal-id"));
      await page.keyboard.press("ArrowDown");
      assert.equal(await menu.evaluate(el => el.contains(document.activeElement)), true, await page.evaluate(() => document.activeElement?.outerHTML));
      await page.evaluate(() => {
        window.focusedEditingAction = document.activeElement;
        window.resolveClipboardPermission();
        window.restorePermissionQuery();
      });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await page.evaluate(() => window.focusedEditingAction.isConnected
        && window.focusedEditingAction === document.activeElement), true, "clipboard update preserves the focused action");
      await page.keyboard.press("Escape");
      await menu.waitFor({ state: "detached" });
      assert.equal(await drawer.isVisible(), true);
      assert.equal(await input.evaluate(el => el === document.activeElement), true);
      await close();
    });

    await context.test("generator opened from a password form returns to that form with focus", async () => {
      await page.locator(".sidebar").getByRole("button", { name: "新增设备类型", exact: true }).click();
      await page.getByRole("textbox", { name: "类型名称", exact: true }).fill("虚构交互测试");
      await page.getByRole("button", { name: "保存类型", exact: true }).click();
      await page.getByRole("button", { name: "新增设备", exact: true }).first().click();
      await page.getByRole("textbox", { name: "设备名称", exact: true }).fill("虚构测试设备");
      await page.getByRole("dialog").getByRole("button", { name: "新增设备", exact: true }).click();
      await page.getByRole("button", { name: "新增账号", exact: true }).click();
      await page.getByRole("textbox", { name: "用户名", exact: true }).fill("fictional-generator-test");
      await page.getByRole("textbox", { name: "密码", exact: true }).fill("Fictional-Demo-Only");
      await page.getByRole("dialog").getByRole("button", { name: "新增账号", exact: true }).click();
      // Creation results are queued; Escape dismisses the current toast first.
      for (let index = 0; index < 3 && await page.locator(".toast").count(); index++) {
        await page.keyboard.press("Escape");
        await page.waitForTimeout(20);
      }
      assert.equal(await page.locator(".toast").count(), 0);
      await page.getByRole("button", { name: "更新密码", exact: true }).click();
      const passwordDialog = page.getByRole("dialog");
      await passwordDialog.getByRole("button", { name: "使用随机密码", exact: true }).click();
      await drawer.waitFor();
      const fill = drawer.getByRole("button", { name: "填入密码", exact: true });
      assert.equal(await fill.innerText(), "填入密码");
      await page.setViewportSize({ width: 906, height: 720 });
      await drawer.getByRole("separator", { name: "调整密码生成器宽度", exact: true }).press("Home");
      assert.equal(await fill.getAttribute("data-tooltip"), "填入密码");
      const back = drawer.getByRole("button", { name: "返回修改密码", exact: true });
      assert.equal(await back.getAttribute("data-tooltip"), "返回修改密码");
      await page.setViewportSize({ width: 1440, height: 900 });
      await close();
      await page.getByRole("dialog").getByRole("button", { name: "使用随机密码", exact: true }).waitFor();
      await page.waitForFunction(() => document.activeElement?.closest('[role="dialog"]') !== null);
      await page.getByRole("dialog").getByRole("button", { name: "使用随机密码", exact: true }).click();
      await drawer.waitFor();
      await page.keyboard.press("Escape");
      await drawer.waitFor({ state: "detached" });
      await page.getByRole("dialog").getByRole("button", { name: "使用随机密码", exact: true }).waitFor();
      await page.waitForFunction(() => document.activeElement?.closest('[role="dialog"]') !== null);
      await page.getByRole("dialog").getByRole("button", { name: "关闭弹窗", exact: true }).click();
    });

    await context.test("drag shield intercepts background clicks and Escape/pointercancel restore the start width", async () => {
      await page.setViewportSize({width:1440,height:900});
      await open();
      for (const cancel of ["Escape", "pointercancel"]) {
        const before = await ratio();
        const resizer = await drawer.getByRole("separator", { name: "调整密码生成器宽度", exact: true }).boundingBox();
        await page.mouse.move(resizer.x + resizer.width / 2, resizer.y + 100);
        await page.mouse.down();
        await page.mouse.move(resizer.x - 80, 200);
        await page.waitForFunction(() => document.body.classList.contains('is-resizing-pane'));
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
        assert.ok(await ratio() > before);
        assert.equal(await page.evaluate(() => getComputedStyle(document.body, '::after').pointerEvents), "auto");
        await page.mouse.move(35, 84);
        if (cancel === "Escape") await page.keyboard.press("Escape");
        else await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel')));
        await page.mouse.up();
        assert.equal(await ratio(), before);
        assert.equal(await drawer.isVisible(), true);
        assert.equal(await page.getByRole("dialog").count(), 1);
        assert.equal(await page.evaluate(() => document.body.classList.contains('is-resizing-pane')), false);
      }
      // A release over the background must neither dismiss the drawer nor activate the underlying Add button.
      const handle = await drawer.getByRole("separator", { name: "调整密码生成器宽度", exact: true }).boundingBox();
      await page.mouse.move(handle.x + 4, handle.y + 100);
      await page.mouse.down();
      await page.mouse.move(35, 84);
      await page.mouse.up();
      assert.equal(await drawer.isVisible(), true);
      assert.equal(await page.getByRole("dialog").count(), 1);
      await close();
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
