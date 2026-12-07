import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

test("bulk password cascade preserves explicit selections, grouped tags and form contracts", { timeout: 90000 }, async context => {
  const require = createRequire(import.meta.url);
  let chromium;
  try {
    chromium = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright")).chromium;
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error;
    try { chromium = require("playwright").chromium; }
    catch (missing) {
      if (missing.code !== "MODULE_NOT_FOUND") throw missing;
      context.skip("Playwright is unavailable; set PLAYWRIGHT_MODULE_PATH for interaction checks");
      return;
    }
  }
  const cacheDir = await mkdtemp(join(tmpdir(), "psd-manager-bulk-password-"));
  const entryId = "\0bulk-password-test";
  const source = [
    'import { createClassComponent } from "svelte/legacy";',
    'import Fixture from "/tests/fixtures/BulkPasswordFixture.svelte";',
    'import "/src/styles.css";',
    'const calls = [];',
    'const component = createClassComponent({ component: Fixture, target: document.body, props: { record: (...args) => calls.push(args) } });',
    'window.bulkTest = { calls, update: patch => component.$set(patch), returnGeneratedPassword: () => component.returnGeneratedPassword() };',
  ].join("\n");
  let server;
  let browser;
  try {
    server = await createServer({
      configFile: false, cacheDir, appType: "custom", logLevel: "error",
      server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
      optimizeDeps: { noDiscovery: true, include: [] },
      plugins: [svelte(), {
        name: "bulk-password-test",
        resolveId: id => id === entryId ? entryId : undefined,
        load: id => id === entryId ? source : undefined,
        configureServer(instance) {
          instance.middlewares.use((request, response, next) => {
            if (request.url !== "/bulk-password-test") return next();
            response.setHeader("Content-Type", "text/html; charset=utf-8");
            response.end('<script type="module" src="/@id/__x00__bulk-password-test"></script>');
          });
        },
      }],
    });
    await server.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    async function withFixture(run, theme = "light", viewport = { width: 906, height: 720 }) {
      const page = await browser.newPage({ viewport });
      page.setDefaultTimeout(6000);
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      try {
        await page.goto(server.resolvedUrls.local[0] + "bulk-password-test");
        await page.waitForFunction(() => Boolean(window.bulkTest)).catch(error => { throw new Error(errors.join("\n") || error.message); });
        await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
        await run(page);
        assert.deepEqual(errors, []);
      } catch (error) {
        console.error("Bulk fixture failure:", error.message, "Focused element:", await page.evaluate(() => document.activeElement?.outerHTML?.slice(0, 1200)));
        console.error("Bulk fixture UI state:", await page.locator("[role='dialog'], .bulk-cascade-popover").evaluateAll(elements => elements.map(element => ({ role: element.getAttribute("role"), name: element.getAttribute("aria-label"), text: element.textContent?.slice(0, 120), state: element.getAttribute("data-state") }))));
        throw error;
      } finally { await page.close(); }
    }
    async function state(page) { return JSON.parse(await page.locator("#bulk-fixture-state").textContent()); }
    const popup = page => page.getByRole("dialog", { name: "级联选择改密目标", exact: true });
    const trigger = page => page.getByRole("button", { name: "选择设备或账号", exact: true });
    const search = page => page.getByRole("textbox", { name: "搜索设备或账号", exact: true });
    const group = (page, name) => popup(page).getByRole("checkbox", { name: `选择分组 ${name}`, exact: true });
    const leaf = (page, device, username) => popup(page).getByRole("checkbox", { name: `级联选择 ${device} 的 ${username}`, exact: true });
    async function openCascade(page) { await trigger(page).click({ position: { x: 3, y: 3 } }); await popup(page).waitFor(); }
    async function closeCascade(page) {
      if (await popup(page).getByRole("button", { name: "完成选择", exact: true }).count()) await popup(page).getByRole("button", { name: "完成选择", exact: true }).click();
      else await page.keyboard.press("Escape");
      await popup(page).waitFor({ state: "detached" });
    }
    async function expand(page, name) { await popup(page).getByRole("button", { name: `展开分组 ${name}`, exact: true }).click(); }
    async function chooseType(page, label) {
      await page.getByRole("button", { name: "批量改密设备类型", exact: true }).locator("svg").click();
      await page.getByRole("option", { name: new RegExp(label) }).click();
    }
    async function selectDeviceAAndOperator(page) {
      await openCascade(page);
      await group(page, "测试设备甲").check();
      await expand(page, "测试设备乙");
      await leaf(page, "测试设备乙", "operator").check();
      await closeCascade(page);
    }
    async function chooseLeaf(page, device, username) {
      await openCascade(page); await expand(page, device);
      await leaf(page, device, username).check(); await closeCascade(page);
    }
    async function chooseAll(page) {
      await openCascade(page);
      const boxes = popup(page).getByRole("checkbox", { name: /^选择分组 / });
      for (let index = 0; index < await boxes.count(); index++) await boxes.nth(index).check();
      await closeCascade(page);
    }
    async function capture(page, name) {
      if (!process.env.BULK_PASSWORD_SCREENSHOT_DIR) return;
      await mkdir(process.env.BULK_PASSWORD_SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({ path: join(process.env.BULK_PASSWORD_SCREENSHOT_DIR, name + ".png") });
    }

    await context.test("five short device tags use available width and reopen from blank control arrow and +N after selection", () => withFixture(async page => {
      await page.setViewportSize({ width: 650, height: 720 });
      await page.evaluate(() => window.bulkTest.update({ fiveShortDevices: true }));
      await openCascade(page);
      for (const name of ["测试设备甲", "测试设备乙", "测试设备丙", "交换机甲", "交换机乙"]) await group(page, name).check();
      await closeCascade(page);
      await page.waitForFunction(() => document.querySelectorAll(".bulk-selection-tags > .bulk-selection-tag").length >= 2);
      const before = await state(page);
      assert.equal(before.selected.length, 8);
      const geometry = await page.locator(".bulk-cascade-control").evaluate(control => {
        const bounds = control.getBoundingClientRect();
        const measurements = [...control.querySelectorAll(".bulk-selection-measure-tag")].map(tag => tag.getBoundingClientRect().width);
        return { width: bounds.width, visible: control.querySelectorAll(".bulk-selection-tags > .bulk-selection-tag").length, measurements };
      });
      console.log("Short selected tag geometry:", JSON.stringify(geometry));
      assert.ok(geometry.visible >= 2, JSON.stringify(geometry));
      const overflow = page.getByRole("button", { name: /^显示其余 \d+ 枚已选标签$/ });
      assert.equal((await overflow.innerText()).trim(), `+${5 - geometry.visible}`);
      for (let cycle = 0; cycle < 2; cycle += 1) {
        const blank = await page.locator(".bulk-cascade-control").evaluate(control => {
          const bounds = control.getBoundingClientRect();
          const candidates = [bounds.width / 2, bounds.width * 0.65, bounds.width * 0.8];
          for (const y of [bounds.height / 2, 3]) for (const x of candidates) {
            const hit = document.elementFromPoint(bounds.left + x, bounds.top + y);
            if (hit?.closest('[aria-label="选择设备或账号"]')) return { x, y };
          }
          return null;
        });
        assert.ok(blank, "The control needs a real clickable blank area beyond tag actions");
        await page.locator(".bulk-cascade-control").click({ position: blank, delay: 150 });
        await popup(page).waitFor({ state: "visible", timeout: 2000 });
        assert.equal(await popup(page).locator('[aria-label="其余已选标签"]').count(), 0);
        await closeCascade(page);
        await trigger(page).locator("svg").click({ delay: 150 });
        await popup(page).waitFor({ state: "visible", timeout: 2000 });
        await closeCascade(page);
        await overflow.click({ delay: 150 });
        await popup(page).locator('[aria-label="其余已选标签"]').waitFor({ state: "visible", timeout: 2000 });
        const list = popup(page).locator(".bulk-overflow-list");
        const positions = () => list.locator(".bulk-selection-tag").evaluateAll(tags => tags.map(tag => {
          const bounds = tag.getBoundingClientRect();
          return { x: bounds.x, y: bounds.y, right: bounds.right };
        }));
        const wide = await positions();
        assert.ok(wide.length >= 2);
        assert.ok(Math.abs(wide[0].y - wide[1].y) <= 1 && wide[1].x > wide[0].right, JSON.stringify(wide));
        await capture(page, "bulk-hidden-tags-inline");
        await list.evaluate(element => { element.style.width = "200px"; });
        const narrow = await positions();
        assert.ok(narrow[1].y > narrow[0].y, JSON.stringify(narrow));
        await list.evaluate(element => { element.style.removeProperty("width"); });
        await closeCascade(page);
        assert.deepEqual((await state(page)).selected, before.selected);
      }
      await capture(page, "bulk-five-short-tags");
    }));

    await context.test("groups switch only on click or keyboard activation, never pointer travel", () => withFixture(async page => {
      await openCascade(page);
      const first = popup(page).getByRole("button", { name: "展开分组 测试设备甲", exact: true });
      const second = popup(page).getByRole("button", { name: "展开分组 测试设备乙", exact: true });
      const title = popup(page).locator(".bulk-cascade-title");
      await first.click();
      await second.hover();
      await page.waitForTimeout(400);
      assert.equal(await title.innerText(), "测试设备甲");
      const a = await first.boundingBox(), b = await second.boundingBox();
      const right = await popup(page).locator(".bulk-cascade-leaves").boundingBox();
      await page.mouse.move(a.x + 5, a.y + a.height - 4);
      await page.mouse.move(b.x + b.width - 8, b.y + 3, { steps: 5 });
      await page.mouse.move(right.x + 10, b.y + 3, { steps: 3 });
      await page.mouse.move(b.x + 5, b.y + 3, { steps: 3 });
      await page.mouse.wheel(0, 80);
      await page.waitForTimeout(400);
      assert.equal(await title.innerText(), "测试设备甲");
      await second.click();
      assert.equal(await title.innerText(), "测试设备乙");
      await first.focus();
      await first.press("Enter");
      assert.equal(await title.innerText(), "测试设备甲");
      await second.focus();
      await second.press("Space");
      assert.equal(await title.innerText(), "测试设备乙");
      assert.equal((await state(page)).selected.length, 0);
      await closeCascade(page);
    }));

    for (const theme of ["light", "dark"]) {
      await context.test(`${theme} cascade group keeps one row surface over label hover and press`, () => withFixture(async page => {
        await openCascade(page);
        for (const device of ["测试设备甲", "测试设备乙"]) {
          const button = popup(page).getByRole("button", { name: `展开分组 ${device}`, exact: true });
          const row = button.locator("..");
          for (const pressed of [false, true]) {
            await button.hover();
            if (pressed) await page.mouse.down();
            const surfaces = await row.evaluate(element => ({
              row: getComputedStyle(element).backgroundColor,
              button: getComputedStyle(element.querySelector(".bulk-cascade-expand")).backgroundColor,
              label: getComputedStyle(element.querySelector(".bulk-cascade-expand > span")).backgroundColor,
            }));
            assert.notEqual(surfaces.row, "rgba(0, 0, 0, 0)");
            assert.equal(surfaces.button, "rgba(0, 0, 0, 0)", JSON.stringify(surfaces));
            assert.equal(surfaces.label, "rgba(0, 0, 0, 0)", JSON.stringify(surfaces));
            if (pressed) { await search(page).hover(); await page.mouse.up(); }
          }
          await button.hover();
          await capture(page, `bulk-group-surface-${theme}-${device === "测试设备甲" ? "active" : "hover"}`);
        }
        await closeCascade(page);
      }, theme));

      await context.test(`${theme} checked and mixed group boxes retain their selected fill on hover and press`, () => withFixture(async page => {
        await openCascade(page);
        const box = group(page, "测试设备甲");
        const read = element => ({ background: getComputedStyle(element).backgroundColor, color: getComputedStyle(element).color, state: element.getAttribute("aria-checked") });
        await box.check();
        await search(page).hover();
        const selected = await box.evaluate(read);
        for (const expected of ["true", "mixed"]) {
          if (expected === "mixed") await leaf(page, "测试设备甲", "Admin").uncheck();
          await box.hover();
          assert.deepEqual(await box.evaluate(read), { ...selected, state: expected });
          await page.mouse.down();
          assert.deepEqual(await box.evaluate(read), { ...selected, state: expected });
          await page.mouse.move(1, 1); await page.mouse.up();
        }
        assert.notEqual(selected.background, selected.color, "The check must remain visible against its fill");
      }, theme));
    }

    await context.test("selected tags leave the empty control area clickable for continuing selection", () => withFixture(async page => {
      await openCascade(page);
      await leaf(page, "测试设备甲", "Admin").check();
      await closeCascade(page);
      const control = page.locator(".bulk-cascade-control");
      let box = await control.boundingBox();
      await control.click({ position: { x: box.width * 0.8, y: box.height / 2 } });
      await popup(page).waitFor({ state: "visible", timeout: 2000 });
      await expand(page, "测试设备乙");
      await leaf(page, "测试设备乙", "operator").check();
      await closeCascade(page);
      assert.equal((await state(page)).selected.length, 2);
      box = await control.boundingBox();
      await control.click({ position: { x: box.width * 0.8, y: box.height / 2 } });
      await popup(page).waitFor({ state: "visible", timeout: 2000 });
      assert.equal((await state(page)).selected.length, 2);
      await closeCascade(page);
    }));

    await context.test("cascade stays anchored to the full control when the first tag appears and disappears", () => withFixture(async page => {
      await openCascade(page);
      const bounds = () => popup(page).boundingBox();
      const before = await bounds();
      await group(page, "测试设备甲").check();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const selected = await bounds();
      assert.ok(Math.abs(selected.x - before.x) < 2 && Math.abs(selected.y - before.y) < 2, JSON.stringify({ before, selected }));
      await group(page, "测试设备甲").uncheck();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const cleared = await bounds();
      assert.ok(Math.abs(cleared.x - before.x) < 2 && Math.abs(cleared.y - before.y) < 2, JSON.stringify({ before, cleared }));
    }));

    await context.test("device parents select their children and expose controlled checked and mixed states", () => withFixture(async page => {
      assert.equal((await state(page)).selected.length, 0);
      assert.equal(await page.getByRole("button", { name: "确认更新", exact: true }).isEnabled(), false);
      await openCascade(page);
      assert.equal(await popup(page).getByRole("button", { name: "按设备选", exact: true }).getAttribute("aria-pressed"), "true");
      await expand(page, "测试设备甲");
      assert.equal(await popup(page).getByRole("checkbox", { name: /^级联选择 / }).count(), 3);
      await group(page, "测试设备甲").check();
      assert.equal((await state(page)).selected.length, 3);
      assert.equal(await group(page, "测试设备甲").getAttribute("aria-checked"), "true");
      await leaf(page, "测试设备甲", "Admin").focus();
      await leaf(page, "测试设备甲", "Admin").press("Space");
      assert.deepEqual((await state(page)).selected, ["device-a:device-a-account-0", "device-a:device-a-account-2"]);
      assert.equal(await group(page, "测试设备甲").getAttribute("aria-checked"), "mixed");
      await group(page, "测试设备甲").check();
      assert.equal((await state(page)).selected.length, 3);
      await closeCascade(page);
      assert.equal(await page.getByRole("button", { name: "定位 测试设备甲 ｜ 全部", exact: true }).count(), 1);
    }));

    await context.test("account mode shares UUID selections while keeping case-distinct and unnamed accounts separate", () => withFixture(async page => {
      await chooseLeaf(page, "测试设备甲", "Admin");
      await openCascade(page);
      await popup(page).getByRole("button", { name: "按账号选", exact: true }).click();
      assert.equal(await popup(page).getByRole("button", { name: "按账号选", exact: true }).getAttribute("aria-pressed"), "true");
      assert.equal(await group(page, "Admin").getAttribute("aria-checked"), "true");
      assert.equal(await group(page, "admin").getAttribute("aria-checked"), "false");
      const adminCount = popup(page).getByRole("button", { name: "展开分组 admin", exact: true }).locator("small");
      assert.equal(await adminCount.textContent(), "0 / 2 台设备");
      await expand(page, "admin");
      assert.equal(await popup(page).getByRole("checkbox", { name: /^级联选择 / }).count(), 2);
      await leaf(page, "测试设备甲", "admin").check();
      assert.equal(await adminCount.textContent(), "1 / 2 台设备");
      await group(page, "admin").check();
      assert.equal(await adminCount.textContent(), "2 / 2 台设备");
      await group(page, "未填写用户名").check();
      assert.deepEqual((await state(page)).selected, ["device-a:device-a-account-0", "device-a:device-a-account-1", "device-a:device-a-account-2", "device-b:device-b-account-0"]);
      await popup(page).getByRole("button", { name: "按设备选", exact: true }).click();
      assert.equal(await popup(page).getByRole("button", { name: "展开分组 测试设备甲", exact: true }).locator("small").textContent(), "3 / 3 个账号");
      assert.equal(await group(page, "测试设备甲").getAttribute("aria-checked"), "true");
      assert.equal(await group(page, "测试设备乙").getAttribute("aria-checked"), "mixed");
      await expand(page, "测试设备乙");
      assert.equal(await leaf(page, "测试设备乙", "admin").getAttribute("aria-checked"), "true");
      assert.equal(await leaf(page, "测试设备乙", "operator").getAttribute("aria-checked"), "false");
      await closeCascade(page);
    }));

    for (const theme of ["light", "dark"]) {
      await context.test(`${theme} column headers remain fixed while both cascade lists scroll`, () => withFixture(async page => {
        await page.evaluate(() => window.bulkTest.update({ fiveShortDevices: true }));
        await openCascade(page);
        await popup(page).locator(".bulk-cascade-columns").evaluate(element => { element.style.height = "160px"; element.style.maxHeight = "160px"; });
        for (const [listClass, headerSelector] of [
          [".bulk-cascade-group-list", ".bulk-cascade-groups > .bulk-cascade-select-all"],
          [".bulk-cascade-account-list", ".bulk-cascade-column-head"],
        ]) {
          const header = popup(page).locator(headerSelector);
          const before = await header.boundingBox();
          const movement = await popup(page).locator(listClass).evaluate(element => {
            const first = element.firstElementChild.getBoundingClientRect().top;
            element.scrollTop = element.scrollHeight;
            return { scroll: element.scrollTop, first, after: element.firstElementChild.getBoundingClientRect().top };
          });
          assert.ok(movement.scroll > 0 && movement.after < movement.first, JSON.stringify(movement));
          const after = await header.boundingBox();
          assert.ok(Math.abs(before.y - after.y) <= 1, JSON.stringify({ before, after }));
        }
        await capture(page, `bulk-fixed-headers-${theme}`);
        await closeCascade(page);
      }, theme));
    }

    await context.test("right cascade select-all toggles only the expanded visible group", () => withFixture(async page => {
      await openCascade(page);
      const selectGroup = popup(page).getByRole("checkbox", { name: "全选本组", exact: true });
      const selectAll = popup(page).getByRole("checkbox", { name: "全选当前结果", exact: true });
      assert.equal(await selectGroup.innerText(), "全选本组");
      assert.equal(await selectAll.innerText(), "全选当前结果");
      await leaf(page, "测试设备甲", "Admin").check();
      assert.equal(await selectGroup.getAttribute("aria-checked"), "mixed");
      await selectGroup.check();
      assert.equal((await state(page)).selected.length, 3);
      await selectGroup.uncheck();
      assert.equal((await state(page)).selected.length, 0);
      await search(page).fill("ADMIN");
      await selectGroup.check();
      assert.equal((await state(page)).selected.length, 2);
      assert.equal(await popup(page).getByRole("checkbox", { name: "全选当前结果", exact: true }).getAttribute("aria-checked"), "mixed");
      await closeCascade(page);
    }));

    for (const mode of ["按设备选", "按账号选"]) {
      await context.test(`${mode} selects all visible cascade results without selecting hidden accounts`, () => withFixture(async page => {
        await page.evaluate(() => window.bulkTest.update({ mixedTypes: true }));
        await chooseLeaf(page, "测试设备丙", "viewer");
        await chooseType(page, "服务器");
        await openCascade(page);
        await popup(page).getByRole("button", { name: mode, exact: true }).click();
        const selectAll = popup(page).getByRole("checkbox", { name: "全选当前结果", exact: true });
        await search(page).fill("no-match");
        assert.equal(await selectAll.isDisabled(), true);
        await search(page).fill("ADMIN");
        await selectAll.check();
        assert.deepEqual((await state(page)).selected, ["device-a:device-a-account-0", "device-a:device-a-account-1", "device-b:device-b-account-0", "device-c:device-c-account-0"]);
        assert.equal(await selectAll.getAttribute("aria-checked"), "true");
        await search(page).fill("");
        assert.equal(await selectAll.isEnabled(), true);
        await selectAll.focus(); await selectAll.press("Space");
        assert.equal((await state(page)).selected.length, 6);
        assert.equal(await selectAll.getAttribute("aria-checked"), "true");
        await selectAll.uncheck();
        assert.deepEqual((await state(page)).selected, ["device-c:device-c-account-0"]);
        await closeCascade(page);
      }));
    }

    await context.test("search only narrows displayed children and parent selection never includes hidden matches", () => withFixture(async page => {
      await openCascade(page);
      await search(page).fill("ADMIN");
      assert.equal((await state(page)).selected.length, 0);
      assert.equal((await state(page)).matches.length, 6);
      await expand(page, "测试设备甲");
      assert.equal(await popup(page).getByRole("checkbox", { name: /^级联选择 / }).count(), 2);
      await group(page, "测试设备甲").check();
      assert.deepEqual((await state(page)).selected, ["device-a:device-a-account-0", "device-a:device-a-account-1"]);
      assert.equal(await page.locator(".bulk-selection-tags").getByRole("button", { name: "定位 测试设备甲 ｜ 2/3", exact: true }).count(), 1, "The device total must include accounts hidden by search");
      assert.equal(await group(page, "测试设备甲").getAttribute("aria-checked"), "true");
      await popup(page).getByRole("button", { name: "清空输入", exact: true }).click();
      assert.equal(await group(page, "测试设备甲").getAttribute("aria-checked"), "mixed");
      assert.equal(await leaf(page, "测试设备甲", "未填写用户名").getAttribute("aria-checked"), "false");
      await search(page).fill("no-device-or-account");
      assert.equal(await popup(page).getByRole("checkbox").count(), 1);
      assert.equal(await popup(page).getByRole("checkbox", { name: "全选当前结果", exact: true }).isDisabled(), true);
      assert.equal((await state(page)).selected.length, 2);
      await popup(page).getByRole("button", { name: "按账号选", exact: true }).click();
      assert.equal((await state(page)).selected.length, 2);
      await popup(page).getByRole("button", { name: "清空输入", exact: true }).click();
      await expand(page, "Admin");
      assert.equal(await leaf(page, "测试设备甲", "Admin").getAttribute("aria-checked"), "true");
      await closeCascade(page);
    }));

    await context.test("type mode and search changes retain chosen UUID targets and editable drafts", () => withFixture(async page => {
      await page.evaluate(() => window.bulkTest.update({ mixedTypes: true }));
      await chooseLeaf(page, "测试设备甲", "Admin");
      await page.getByRole("textbox", { name: "批量改密新密码", exact: true }).fill("fixture-retained-password");
      await page.getByRole("textbox", { name: "批量改密更新原因", exact: true }).fill("切换选择方式保留草稿");
      await chooseType(page, "路由器");
      await openCascade(page);
      assert.equal(await group(page, "测试设备甲").count(), 0);
      assert.equal(await group(page, "测试设备丙").count(), 1);
      await popup(page).getByRole("button", { name: "按账号选", exact: true }).click();
      await search(page).fill("192.0.2.3");
      await group(page, "viewer").check();
      await closeCascade(page);
      const selected = (await state(page)).selected;
      assert.deepEqual(selected, ["device-a:device-a-account-1", "device-c:device-c-account-0"]);
      await chooseType(page, "服务器");
      await openCascade(page);
      await search(page).fill("");
      assert.equal(await group(page, "Admin").getAttribute("aria-checked"), "true");
      assert.deepEqual((await state(page)).selected, selected);
      assert.equal((await state(page)).form.password, "fixture-retained-password");
      assert.equal((await state(page)).form.reason, "切换选择方式保留草稿");
      await closeCascade(page);
    }));

    await context.test("reset clears cascade search and type without discarding selected targets or drafts", () => withFixture(async page => {
      await page.evaluate(() => window.bulkTest.update({ mixedTypes: true }));
      await chooseLeaf(page, "测试设备甲", "Admin");
      await page.getByRole("textbox", { name: "批量改密新密码", exact: true }).fill("fixture-reset-password");
      await page.getByRole("textbox", { name: "批量改密更新原因", exact: true }).fill("重置只影响筛选");
      await chooseType(page, "路由器");
      await openCascade(page);
      await search(page).fill("no-visible-target");
      assert.equal(await popup(page).getByRole("checkbox").count(), 1);
      assert.equal(await popup(page).getByRole("checkbox", { name: "全选当前结果", exact: true }).isDisabled(), true);
      const before = await state(page);
      await popup(page).getByRole("button", { name: "重置筛选", exact: true }).click();
      assert.equal(await search(page).inputValue(), "");
      assert.equal((await state(page)).form.deviceType, "全部设备");
      assert.equal(await group(page, "测试设备甲").count(), 1);
      assert.equal(await group(page, "测试设备丙").count(), 1);
      assert.deepEqual((await state(page)).selected, before.selected);
      assert.deepEqual((await state(page)).form.selectedKeys, before.form.selectedKeys);
      assert.equal((await state(page)).form.password, before.form.password);
      assert.equal((await state(page)).form.reason, before.form.reason);
      await closeCascade(page);
    }));

    await context.test("Escape closes only the cascade and leaf text remains a single checkbox action", () => withFixture(async page => {
      await openCascade(page);
      await search(page).press("Escape");
      await popup(page).waitFor({ state: "detached" });
      await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "选择设备或账号");
      assert.equal(await page.getByRole("dialog", { name: "批量改密交互回归", exact: true }).count(), 1);
      await openCascade(page);
      await leaf(page, "测试设备甲", "Admin").locator(":scope > span").last().click();
      assert.deepEqual((await state(page)).selected, ["device-a:device-a-account-1"]);
      await leaf(page, "测试设备甲", "Admin").press("Space");
      await closeCascade(page);
      assert.equal((await state(page)).selected.length, 0);
      assert.deepEqual(await page.evaluate(() => window.bulkTest.calls.filter(([name]) => name === "close")), []);
    }));

    for (const scope of ["partial", "whole-device"]) {
      for (const activation of ["mouse", "Enter"]) {
        await context.test(`${scope} tag ${activation} locates across type boundaries without removing selections or drafts`, () => withFixture(async page => {
          await page.evaluate(() => window.bulkTest.update({ mixedTypes: true }));
          if (scope === "whole-device") {
            await openCascade(page); await group(page, "测试设备甲").check(); await closeCascade(page);
          } else await chooseLeaf(page, "测试设备甲", "Admin");
          await chooseLeaf(page, "测试设备乙", "operator");
          await page.getByRole("textbox", { name: "批量改密新密码", exact: true }).fill("fixture-locate-password");
          await page.getByRole("textbox", { name: "批量改密更新原因", exact: true }).fill("标签定位保留草稿");
          await chooseType(page, "路由器");
          await openCascade(page); await search(page).fill("no-visible-target"); await closeCascade(page);
          const before = await state(page);
          assert.deepEqual(before.matches, ["device-c:device-c-account-0"]);
          const label = scope === "whole-device" ? "测试设备甲 ｜ 全部" : "测试设备甲 ｜ 1/3";
          const locate = page.getByRole("button", { name: `定位 ${label}`, exact: true });
          assert.equal(await locate.locator("xpath=..").getByRole("button", { name: `移除 ${label}`, exact: true }).count(), 1);
          if (activation === "mouse") await locate.click();
          else { await locate.focus(); await locate.press("Enter"); }
          await popup(page).waitFor();
          assert.equal(await popup(page).getByRole("button", { name: "按设备选", exact: true }).getAttribute("aria-pressed"), "true");
          assert.equal(await popup(page).getByRole("button", { name: "展开分组 测试设备甲", exact: true }).getAttribute("aria-expanded"), "true");
          assert.equal(await leaf(page, "测试设备甲", "Admin").getAttribute("aria-checked"), "true");
          const checkedOrder = await popup(page).locator(".bulk-cascade-leaf:not(.bulk-cascade-select-all)").evaluateAll(rows => rows.map(row => row.getAttribute("aria-checked")));
          assert.deepEqual(checkedOrder, scope === "whole-device" ? ["true", "true", "true"] : ["false", "false", "true"]);
          const after = await state(page);
          assert.deepEqual(after.selected, before.selected);
          assert.deepEqual(after.form.selectedKeys, before.form.selectedKeys);
          assert.equal(after.form.password, before.form.password);
          assert.equal(after.form.reason, before.form.reason);
          assert.equal(after.form.deviceType, "全部设备");
          assert.equal("deviceUuids" in after.form, false);
          assert.equal("usernames" in after.form, false);
          assert.equal(after.matches.length, 6);
          assert.equal(after.confirmation, null);
          assert.equal(await search(page).inputValue(), "");
          await expand(page, "测试设备乙");
          assert.equal(await leaf(page, "测试设备乙", "operator").getAttribute("aria-checked"), "true");
          await closeCascade(page);
        }));
      }
    }

    await context.test("device tags summarize partial counts and unchecked accounts sort first only on navigation", () => withFixture(async page => {
      await chooseLeaf(page, "测试设备甲", "Admin");
      await page.getByRole("button", { name: "定位 测试设备甲 ｜ 1/3", exact: true }).click();
      const leaves = popup(page).locator(".bulk-cascade-leaf:not(.bulk-cascade-select-all)");
      const order = () => leaves.evaluateAll(rows => rows.map(row => row.getAttribute("aria-label")));
      const before = await order();
      assert.deepEqual(await leaves.evaluateAll(rows => rows.map(row => row.getAttribute("aria-checked"))), ["false", "false", "true"]);
      await capture(page, "bulk-device-summary-unchecked-first");
      await leaf(page, "测试设备甲", "admin").check();
      assert.deepEqual(await order(), before, "Checking a leaf must not move the row under the pointer");
      await closeCascade(page);
      await page.getByRole("button", { name: "定位 测试设备甲 ｜ 2/3", exact: true }).click();
      assert.deepEqual(await leaves.evaluateAll(rows => rows.map(row => row.getAttribute("aria-checked"))), ["false", "true", "true"]);
      await closeCascade(page);
    }));

    await context.test("device tags summarize whole and partial selections and only X removes, retaining useful keyboard focus", () => withFixture(async page => {
      await selectDeviceAAndOperator(page);
      assert.equal((await state(page)).selected.length, 4);
      assert.equal(await page.getByRole("button", { name: "定位 测试设备甲 ｜ 全部", exact: true }).count(), 1);
      assert.equal(await page.getByRole("button", { name: /^定位 测试设备甲 \// }).count(), 0);
      assert.equal(await page.getByRole("button", { name: "查看已选明细", exact: true }).count(), 0);
      assert.equal(await page.locator(".bulk-preview, .bulk-match-list").count(), 0);
      const first = page.getByRole("button", { name: "移除 测试设备甲 ｜ 全部", exact: true });
      const second = page.getByRole("button", { name: "移除 测试设备乙 ｜ 1/2", exact: true });
      await first.focus(); await first.press("Enter");
      await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "移除 测试设备乙 ｜ 1/2");
      assert.deepEqual((await state(page)).selected, ["device-b:device-b-account-1"]);
      await second.press("Enter");
      await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "选择设备或账号");
      assert.equal((await state(page)).selected.length, 0);
    }));

    await context.test("same-name devices remain distinct in both chooser modes, chips and password confirmation", () => withFixture(async page => {
      await page.evaluate(() => window.bulkTest.update({ mixedTypes: true, sharedDeviceName: true }));
      await openCascade(page);
      await group(page, "服务器 / 同名 NAS").check();
      await group(page, "路由器 / 同名 NAS").waitFor();
      await popup(page).getByRole("button", { name: "按账号选", exact: true }).click();
      await expand(page, "admin");
      await leaf(page, "服务器 / 同名 NAS", "admin").waitFor();
      await leaf(page, "路由器 / 同名 NAS", "admin").check();
      await closeCascade(page);
      await page.getByRole("button", { name: "定位 服务器 / 同名 NAS ｜ 全部", exact: true }).waitFor();
      await page.getByRole("button", { name: "移除 路由器 / 同名 NAS ｜ 全部", exact: true }).waitFor();
      await page.getByRole("textbox", { name: "批量改密新密码", exact: true }).fill("fixture-new-password");
      await page.getByRole("button", { name: "确认更新", exact: true }).click();
      const confirmation = (await state(page)).confirmation;
      assert.deepEqual(confirmation.affectedAccounts, [
        "服务器 / 同名 NAS · admin", "路由器 / 同名 NAS · admin",
      ]);
      assert.deepEqual(confirmation.accountTargets.map(target => target.itemUuid), ["device-a", "device-c"]);
      const targetList = page.getByRole("list", { name: "将更新密码的账号" });
      await targetList.waitFor();
      assert.deepEqual(await targetList.getByRole("listitem").allTextContents(), confirmation.affectedAccounts);
      assert.equal(await targetList.getByText("fixture-new-password").count(), 0);
    }));

    await context.test("confirmation freezes all selected UUIDs across hidden types and later clearing", () => withFixture(async page => {
      await page.evaluate(() => window.bulkTest.update({ mixedTypes: true }));
      await chooseLeaf(page, "测试设备甲", "Admin");
      await chooseLeaf(page, "测试设备乙", "operator");
      await chooseType(page, "路由器");
      await page.getByRole("textbox", { name: "批量改密新密码", exact: true }).fill("fixture-new-password");
      await page.getByRole("textbox", { name: "批量改密更新原因", exact: true }).fill("隔离测试更新原因");
      await page.getByRole("button", { name: "确认更新", exact: true }).click();
      const snapshot = (await state(page)).confirmation;
      assert.deepEqual(snapshot.accountTargets, [{ itemUuid: "device-a", accountUuid: "device-a-account-1" }, { itemUuid: "device-b", accountUuid: "device-b-account-1" }]);
      assert.equal(snapshot.passwordValue, "fixture-new-password");
      assert.equal(snapshot.reasonValue, "隔离测试更新原因");
      await page.getByRole("button", { name: "清空已选", exact: true }).click();
      assert.deepEqual((await state(page)).confirmation.accountTargets, snapshot.accountTargets);
    }));

    await context.test("generator round trip replaces only the password and retains selected targets and reason", () => withFixture(async page => {
      await selectDeviceAAndOperator(page);
      await page.getByRole("textbox", { name: "批量改密更新原因", exact: true }).fill("生成器返回保留原因");
      const before = await state(page);
      await page.getByRole("button", { name: "使用随机密码", exact: true }).click();
      assert.deepEqual(await page.evaluate(() => window.bulkTest.calls.filter(([name]) => name === "generator")), [["generator", "bulk-password"]]);
      await page.evaluate(() => window.bulkTest.returnGeneratedPassword());
      const after = await state(page);
      assert.equal(after.form.password, "fixture-generated-password");
      assert.equal(after.form.reason, before.form.reason);
      assert.deepEqual(after.form.selectedKeys, before.form.selectedKeys);
      assert.deepEqual(after.selected, before.selected);
    }));

    for (const theme of ["light", "dark"]) {
      await context.test(`${theme} cascade search shares form geometry focus and safe clear-button layout`, () => withFixture(async page => {
        const reference = page.getByRole("textbox", { name: "批量改密更新原因", exact: true });
        await reference.fill("参考输入框"); await reference.click();
        await reference.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished.catch(() => {}))));
        const appearance = element => {
          const style = getComputedStyle(element), bounds = element.getBoundingClientRect();
          return { height: bounds.height, minHeight: style.minHeight, paddingTop: style.paddingTop, paddingBottom: style.paddingBottom, paddingLeft: style.paddingLeft, paddingRight: style.paddingRight, borderRadius: style.borderRadius, fontSize: style.fontSize, fontFamily: style.fontFamily, fontWeight: style.fontWeight, boxShadow: style.boxShadow, outlineWidth: style.outlineWidth, controlHeight: parseFloat(style.getPropertyValue("--control-height-md")) };
        };
        const expected = await reference.evaluate(appearance);
        await openCascade(page);
        await search(page).click(); await search(page).fill("admin");
        await search(page).evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished.catch(() => {}))));
        const actual = await search(page).evaluate(appearance);
        assert.ok(actual.height >= actual.controlHeight, JSON.stringify({ expected, actual }));
        assert.deepEqual(actual, expected);
        assert.match(actual.boxShadow, /inset/);
        const clear = popup(page).getByRole("button", { name: "清空输入", exact: true });
        const geometry = await search(page).evaluate(element => {
          const input = element.getBoundingClientRect(), clear = element.closest(".clearable-input").querySelector('[aria-label="清空输入"]').getBoundingClientRect(), style = getComputedStyle(element);
          return { inputTop: input.top, inputBottom: input.bottom, textRight: input.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth), clearLeft: clear.left, clearTop: clear.top, clearBottom: clear.bottom };
        });
        assert.equal(await clear.isEnabled(), true);
        assert.ok(geometry.textRight <= geometry.clearLeft && geometry.clearTop >= geometry.inputTop && geometry.clearBottom <= geometry.inputBottom, JSON.stringify(geometry));
        await capture(page, `bulk-search-${theme}-device`);
        await popup(page).getByRole("button", { name: "按账号选", exact: true }).click();
        await capture(page, `bulk-search-${theme}-account`);
        await clear.click();
        assert.equal(await search(page).inputValue(), "");
        assert.equal(await search(page).evaluate(element => document.activeElement === element), true);
        assert.equal((await state(page)).selected.length, 0);
        await closeCascade(page);
      }, theme));

      await context.test(`${theme} 906x720 keeps single-line 40px tags, summary, password and footer visible`, () => withFixture(async page => {
        await selectDeviceAAndOperator(page);
        const geometry = await page.locator(".bulk-password-form").evaluate(form => {
          const bounds = form.getBoundingClientRect(), control = form.querySelector(".bulk-cascade-control").getBoundingClientRect(), tags = form.querySelector(".bulk-selection-tags").getBoundingClientRect(), summary = form.querySelector("[role='status']").getBoundingClientRect(), password = form.querySelector('[aria-label="批量改密新密码"]').getBoundingClientRect(), footer = document.querySelector(".modal-actions").getBoundingClientRect();
          return { scrollTop: form.scrollTop, top: bounds.top, bottom: bounds.bottom, controlHeight: control.height, tagsHeight: tags.height, summaryTop: summary.top, summaryBottom: summary.bottom, passwordTop: password.top, passwordBottom: password.bottom, footerBottom: footer.bottom, windowHeight: innerHeight };
        });
        assert.equal(geometry.scrollTop, 0, JSON.stringify(geometry));
        assert.equal(geometry.controlHeight, 40, JSON.stringify(geometry));
        assert.ok(geometry.tagsHeight <= 40, JSON.stringify(geometry));
        assert.ok(geometry.summaryTop >= geometry.top && geometry.summaryBottom <= geometry.bottom, JSON.stringify(geometry));
        assert.ok(geometry.passwordTop >= geometry.top && geometry.passwordBottom <= geometry.bottom, JSON.stringify(geometry));
        assert.ok(geometry.footerBottom <= geometry.windowHeight, JSON.stringify(geometry));
        assert.equal(await page.getByRole("status").innerText(), "已选 4 个账号 · 2 台设备");
        assert.equal(await page.getByRole("status").getAttribute("aria-live"), "polite");
      }, theme));

      await context.test(`${theme} long tags fold into an accurate +N without overflow and recalculate after removal`, () => withFixture(async page => {
        await page.evaluate(() => window.bulkTest.update({ longLabels: true }));
        await chooseAll(page);
        assert.equal((await state(page)).selected.length, 6);
        const control = page.locator(".bulk-cascade-control");
        const tags = control.locator(".bulk-selection-tags > .bulk-selection-tag");
        const overflow = control.getByRole("button", { name: /^显示其余 \d+ 枚已选标签$/ });
        await overflow.waitFor({ state: "visible", timeout: 2000 });
        async function assertFoldedCount(total) {
          await page.waitForFunction(total => {
            const control = document.querySelector(".bulk-cascade-control");
            const visible = control.querySelectorAll(".bulk-selection-tags > .bulk-selection-tag").length;
            const hidden = Number(control.querySelector(".bulk-tags-overflow")?.textContent?.replace(/[^0-9]/g, "") || 0);
            return visible >= 1 && visible + hidden === total;
          }, total);
          const visible = await tags.count();
          const hidden = total - visible;
          if (hidden) {
            assert.equal((await overflow.innerText()).trim(), `+${hidden}`);
            assert.equal(await overflow.getAttribute("aria-label"), `显示其余 ${hidden} 枚已选标签`);
          } else assert.equal(await overflow.count(), 0);
          const geometry = await control.evaluate(element => {
            const bounds = element.getBoundingClientRect();
            return { height: bounds.height, width: element.clientWidth, scrollWidth: element.scrollWidth,
              children: [...element.querySelectorAll(".bulk-selection-tags > .bulk-selection-tag, .bulk-tags-overflow")].map(child => {
                const rect = child.getBoundingClientRect();
                return { left: rect.left - bounds.left, right: rect.right - bounds.left, top: rect.top - bounds.top, bottom: rect.bottom - bounds.top };
              }) };
          });
          assert.equal(geometry.height, 40, JSON.stringify(geometry));
          assert.ok(geometry.scrollWidth <= geometry.width + 1, JSON.stringify(geometry));
          assert.ok(geometry.children.every(child => child.left >= 0 && child.right <= geometry.width + 1 && child.top >= 0 && child.bottom <= 40), JSON.stringify(geometry));
        }
        await assertFoldedCount(3);
        assert.ok(await tags.count() < 3);
        assert.ok(await tags.first().locator(".bulk-selection-locate").evaluate(element => getComputedStyle(element).textOverflow === "ellipsis" && element.scrollWidth > element.clientWidth));
        const before = await state(page);
        await overflow.click(); await popup(page).waitFor();
        assert.deepEqual((await state(page)).selected, before.selected);
        await closeCascade(page);
        const box = await control.boundingBox();
        await control.click({ position: { x: 3, y: box.height / 2 } });
        await popup(page).waitFor({ state: "visible", timeout: 2000 });
        await closeCascade(page);
        await control.click({ position: { x: box.width - 3, y: 3 } });
        await popup(page).waitFor({ state: "visible", timeout: 2000 });
        await closeCascade(page);
        await tags.first().locator(".bulk-selection-remove").click();
        await assertFoldedCount(2);
        assert.ok((await state(page)).selected.length < 6);
        assert.equal(await popup(page).count(), 0);
        assert.ok(await control.evaluate(element => element.contains(document.activeElement) && document.activeElement.getBoundingClientRect().width > 0));
        await capture(page, `bulk-folded-${theme}`);
      }, theme));

      await context.test(`${theme} +N lists exactly hidden tags with separate locate and remove actions`, () => withFixture(async page => {
        await page.evaluate(() => window.bulkTest.update({ longLabels: true }));
        await chooseAll(page);
        await page.getByRole("textbox", { name: "批量改密新密码", exact: true }).fill("hidden-tag-password");
        await page.getByRole("textbox", { name: "批量改密更新原因", exact: true }).fill("隐藏标签保留草稿");
        const overflow = page.getByRole("button", { name: /^显示其余 \d+ 枚已选标签$/ });
        await overflow.waitFor();
        const suffix = "包含较长名称用于验证标签换行和完整信息查看".repeat(3);
        const chips = [
          { label: `测试设备甲${suffix} ｜ 全部`, device: "device-a", count: 3 },
          { label: `测试设备乙${suffix} ｜ 全部`, device: "device-b", count: 2 },
          { label: `测试设备丙${suffix} ｜ 全部`, device: "device-c", count: 1 },
        ];
        const visible = await page.locator(".bulk-selection-tags .bulk-selection-locate").evaluateAll(buttons => buttons.map(button => button.getAttribute("aria-label").slice(3)));
        const hidden = chips.filter(chip => !visible.includes(chip.label));
        assert.equal((await overflow.innerText()).trim(), `+${hidden.length}`);
        await openCascade(page);
        const normalBounds = await popup(page).boundingBox();
        const anchorBounds = await page.locator(".bulk-cascade-control").boundingBox();
        assert.ok(Math.abs(normalBounds.width - anchorBounds.width) <= 1, JSON.stringify({ normalBounds, anchorBounds }));
        assert.equal(await popup(page).locator('[aria-label="其余已选标签"]').count(), 0);
        await closeCascade(page);
        await overflow.focus(); await overflow.press("Enter"); await popup(page).waitFor();
        const details = popup(page).locator('[aria-label="其余已选标签"]');
        await details.waitFor();
        assert.equal(await search(page).count(), 0);
        assert.equal(await popup(page).locator(".bulk-cascade-modes, .bulk-cascade-columns, .bulk-cascade-footer").count(), 0);
        const controlBounds = await page.locator(".bulk-cascade-control").boundingBox();
        const popupBounds = await popup(page).boundingBox();
        assert.ok(Math.abs(controlBounds.width - popupBounds.width) <= 1, JSON.stringify({ controlBounds, popupBounds }));
        assert.ok(Math.abs(controlBounds.x - popupBounds.x) <= 1, JSON.stringify({ controlBounds, popupBounds }));
        assert.deepEqual(await details.getByRole("button", { name: /^定位 / }).evaluateAll(buttons => buttons.map(button => button.getAttribute("aria-label").slice(3))), hidden.map(chip => chip.label));
        assert.equal(await details.getByRole("button", { name: /^移除 / }).count(), hidden.length);
        const labelGeometry = await details.locator(".bulk-selection-locate").evaluateAll(buttons => buttons.map(button => ({ scrollHeight: button.scrollHeight, clientHeight: button.clientHeight })));
        assert.ok(labelGeometry.every(bounds => bounds.scrollHeight <= bounds.clientHeight + 1), JSON.stringify(labelGeometry));
        await capture(page, `bulk-hidden-tags-${theme}`);
        const before = await state(page);
        await details.getByRole("button", { name: `定位 ${hidden[0].label}`, exact: true }).click();
        await popup(page).waitFor();
        assert.equal(await popup(page).getByRole("button", { name: `展开分组 ${hidden[0].label.split(" ｜ ")[0]}`, exact: true }).getAttribute("aria-expanded"), "true");
        assert.deepEqual((await state(page)).selected, before.selected);
        assert.equal((await state(page)).form.password, before.form.password);
        assert.equal((await state(page)).form.reason, before.form.reason);
        await closeCascade(page);
        await overflow.click(); await details.waitFor();
        await page.waitForFunction(() => document.querySelector('[aria-label="级联选择改密目标"]')?.contains(document.activeElement));
        for (const chip of hidden) {
          const previous = (await state(page)).selected;
          const remove = details.getByRole("button", { name: `移除 ${chip.label}`, exact: true });
          await remove.focus(); await remove.press("Enter");
          assert.deepEqual((await state(page)).selected, previous.filter(key => !key.startsWith(chip.device + ":")));
          await page.waitForFunction(() => {
            const focused = document.activeElement;
            const dialog = document.querySelector('[aria-label="级联选择改密目标"]');
            return dialog?.contains(focused) && focused.getBoundingClientRect().width > 0 &&
              (focused.getAttribute("aria-label")?.startsWith("移除 ") || focused.getAttribute("aria-label") === "其余已选标签");
          });
        }
        assert.equal((await state(page)).selected.length, 3);
        assert.equal((await state(page)).form.password, before.form.password);
        assert.equal((await state(page)).form.reason, before.form.reason);
        await closeCascade(page);
        await openCascade(page);
        assert.equal(await popup(page).locator('[aria-label="其余已选标签"]').count(), 0);
        assert.equal(await search(page).isVisible(), true);
        await closeCascade(page);
      }, theme));

      await context.test(`${theme} resizing reveals more selected tags and shrinking restores the accurate folded count`, () => withFixture(async page => {
        await openCascade(page);
        await leaf(page, "测试设备甲", "admin").check();
        await leaf(page, "测试设备甲", "Admin").check();
        await expand(page, "测试设备乙");
        await leaf(page, "测试设备乙", "operator").check();
        await expand(page, "测试设备丙");
        await leaf(page, "测试设备丙", "viewer").check();
        await closeCascade(page);
        const count = () => page.locator(".bulk-selection-tags > .bulk-selection-tag").count();
        const overflow = page.getByRole("button", { name: /^显示其余 \d+ 枚已选标签$/ });
        await overflow.waitFor({ state: "visible", timeout: 2000 });
        const narrow = await count();
        const selected = (await state(page)).selected;
        assert.equal((await overflow.innerText()).trim(), `+${3 - narrow}`);
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.waitForFunction(previous => document.querySelectorAll(".bulk-selection-tags > .bulk-selection-tag").length > previous, narrow);
        const wide = await count();
        const hidden = 3 - wide;
        if (hidden) assert.equal((await overflow.innerText()).trim(), `+${hidden}`);
        else assert.equal(await overflow.count(), 0);
        await page.setViewportSize({ width: 560, height: 720 });
        await page.waitForFunction(expected => document.querySelectorAll(".bulk-selection-tags > .bulk-selection-tag").length === expected, narrow);
        assert.equal((await overflow.innerText()).trim(), `+${3 - narrow}`);
        assert.deepEqual((await state(page)).selected, selected);
      }, theme, { width: 560, height: 720 }));

    }

    if (process.env.BULK_PASSWORD_SCREENSHOT_DIR) {
      for (const [theme, width, height] of [["light", 906, 720], ["dark", 906, 720], ["light", 1280, 800]]) {
        await context.test(`${theme} ${width}x${height} cascade preview evidence`, () => withFixture(async page => {
          await selectDeviceAAndOperator(page);
          await capture(page, `bulk-filter-${theme}-${width}x${height}`);
        }, theme, { width, height }));
      }
    }
  } finally {
    await browser?.close(); await server?.close(); await rm(cacheDir, { recursive: true, force: true });
  }
});
