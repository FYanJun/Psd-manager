import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";

test("full preview keeps global panels, forms and tools consistent", { timeout: 180000 }, async context => {
  const require = createRequire(import.meta.url);
  let chromium;
  try {
    chromium = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright")).chromium;
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error;
    context.skip("Playwright unavailable; set PLAYWRIGHT_MODULE_PATH");
    return;
  }
  const cacheDir = await mkdtemp(join(tmpdir(), "psd-global-appearance-"));
  const server = await createServer({ cacheDir, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.stack ?? error.message));
    const capture = async name => {
      if (!process.env.PSD_APPEARANCE_SCREENSHOTS) return;
      await mkdir(process.env.PSD_APPEARANCE_SCREENSHOTS, { recursive: true });
      await page.evaluate(async () => {
        await new Promise(resolve => requestAnimationFrame(resolve));
        await Promise.all(document.getAnimations().filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {})));
      });
      await page.screenshot({ path: join(process.env.PSD_APPEARANCE_SCREENSHOTS, `${name}.png`) });
    };
    const dialog = () => page.getByRole("dialog");
    const openManagedPassword = async () => {
      await page.locator(".topbar").getByRole("button", { name: "批量管理", exact: true }).click();
      await page.getByRole("menuitem", { name: "账号", exact: true }).click();
      const password = page.getByRole("dialog", { name: "批量管理账号", exact: true });
      await password.getByRole("button", { name: "选择设备或账号", exact: true }).click();
      const cascade = page.getByRole("dialog", { name: "级联选择改密目标", exact: true });
      await cascade.getByRole("checkbox", { name: "全选当前结果", exact: true }).click();
      await cascade.getByRole("button", { name: "完成选择", exact: true }).click();
    };
    const closeDialog = async () => {
      await dialog().getByRole("button", { name: "关闭弹窗", exact: true }).click();
      await dialog().waitFor({ state: "hidden" });
    };
    const panelAppearance = async selectors => page.evaluate(selectors => selectors.map(selector => {
      const element = document.querySelector(selector);
      const style = getComputedStyle(element);
      return { selector, background: style.backgroundColor, border: style.borderTopWidth, radius: style.borderRadius };
    }), selectors);
    const setAppearance = async theme => {
      await page.evaluate(({ theme }) => {
        document.documentElement.dataset.theme = theme;
      }, { theme });
    };
    const settledStyle = async locator => locator.evaluate(async element => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await Promise.all(element.getAnimations().filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {})));
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, color: style.color, shadow: style.boxShadow, outline: style.outlineStyle };
    });
    const assertPrimaryContrast = async (locator, label) => {
      const style = await settledStyle(locator);
      const colors = await locator.evaluate((element, values) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d");
        return values.map(value => {
          context.clearRect(0, 0, 1, 1);
          context.fillStyle = value;
          context.fillRect(0, 0, 1, 1);
          return Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3);
        });
      }, [style.background, style.color]);
      const luminance = color => {
        const channels = color.map(value => {
          const channel = value / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
      };
      const values = colors.map(luminance).sort((a, b) => b - a);
      assert.ok((values[0] + 0.05) / (values[1] + 0.05) >= 4.5, `${label}: ${JSON.stringify(style)}`);
    };
    await page.goto(server.resolvedUrls.local[0]);
    await context.test("typography uses fixed semantic sizes without a font preference", async () => {
      const typography = await page.locator("html").evaluate(element => {
        const style = getComputedStyle(element);
        return {
          root: style.fontSize,
          density: element.dataset.density ?? null,
          offset: style.getPropertyValue("--font-offset").trim(),
          body: style.getPropertyValue("--font-size-15").trim(),
          title: style.getPropertyValue("--font-size-20").trim(),
          caption: style.getPropertyValue("--font-size-12").trim(),
          password: style.getPropertyValue("--font-size-18").trim(),
        };
      });
      assert.deepEqual(typography, { root: "16px", density: null, offset: "", body: "15px", title: "20px", caption: "12px", password: "18px" });
    });
    await context.test("topbar starts with search and has no history navigation or empty columns", async () => {
      assert.equal(await page.getByRole("button", { name: /^(后退|前进)$/ }).count(), 0);
      for (const width of [1440, 1024]) {
        await page.setViewportSize({ width, height: 900 });
        const layout = await page.locator(".topbar").evaluate(element => ({
          columns: getComputedStyle(element).gridTemplateColumns.split(" ").length,
          children: element.children.length,
          firstIsSearch: element.firstElementChild.classList.contains("search-box"),
          overflow: element.scrollWidth > element.clientWidth,
        }));
        assert.deepEqual(layout, { columns: 4, children: 4, firstIsSearch: true, overflow: false });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    });
    await context.test("search text and clear action stay vertically centered in the full search field", async () => {
      const search = page.getByRole("textbox", { name: "搜索设备", exact: true });
      for (const theme of ["light", "dark"]) {
        await setAppearance(theme);
        for (const width of [906, 1024, 1280, 1440]) {
          await page.setViewportSize({ width, height: 720 });
          for (const value of ["", "测试设备 NAS-01"]) {
            await search.fill(value);
            await search.press("ArrowLeft");
            const appearance = await page.locator(".search-box").evaluate(element => {
              const input = element.querySelector("input");
              const field = element.querySelector(".clearable-input-field");
              return {
                inputBackground: getComputedStyle(input).backgroundColor,
                fieldBackground: getComputedStyle(field).backgroundColor,
                inputShadow: getComputedStyle(input).boxShadow,
                inputOutline: getComputedStyle(input).outlineStyle,
                outerShadow: getComputedStyle(element).boxShadow,
              };
            });
            assert.equal(appearance.inputBackground, "rgba(0, 0, 0, 0)");
            assert.equal(appearance.fieldBackground, "rgba(0, 0, 0, 0)");
            assert.equal(appearance.inputShadow, "none");
            assert.equal(appearance.inputOutline, "none");
            assert.notEqual(appearance.outerShadow, "none");
            const geometry = await page.locator(".search-box").evaluate(element => {
              const bounds = element.getBoundingClientRect();
              const field = element.querySelector("input").getBoundingClientRect();
              const icon = element.querySelector("svg").getBoundingClientRect();
              const clear = element.querySelector("button")?.getBoundingClientRect();
              const center = rect => (rect.top + rect.bottom) / 2;
              return {
                fieldHeight: field.height, availableHeight: bounds.height - 2,
                textCenterOffset: Math.abs(center(field) - center(bounds)),
                iconCenterOffset: Math.abs(center(icon) - center(bounds)),
                clearCenterOffset: clear ? Math.abs(center(clear) - center(bounds)) : 0,
              };
            });
            assert.ok(Math.abs(geometry.fieldHeight - geometry.availableHeight) <= 1, JSON.stringify({ theme, width, value, geometry }));
            assert.ok(geometry.textCenterOffset <= 1 && geometry.iconCenterOffset <= 1 && geometry.clearCenterOffset <= 1, JSON.stringify({ theme, width, value, geometry }));
            if (process.env.PSD_APPEARANCE_SCREENSHOTS) {
              await mkdir(process.env.PSD_APPEARANCE_SCREENSHOTS, { recursive: true });
              await page.locator(".search-box").screenshot({ path: join(process.env.PSD_APPEARANCE_SCREENSHOTS, `search-${theme}-${width}-${value ? "filled" : "empty"}.png`) });
            }
          }
          await page.locator(".search-box").getByRole("button", { name: "清空输入", exact: true }).click();
          assert.equal(await search.inputValue(), "");
          assert.equal(await search.evaluate(element => document.activeElement === element), true);
        }
      }
      await setAppearance("light");
      await page.setViewportSize({ width: 1440, height: 900 });
    });
    await context.test("workspace panes fill resized windows without a blank bottom strip", async () => {
      for (const [width, height] of [[1024, 720], [1440, 900], [1920, 1080], [1440, 1200], [1280, 800]]) {
        await page.setViewportSize({ width, height });
        await page.locator(".detail-pane").waitFor();
        const layout = await page.evaluate(() => {
          const selectors = ["#app", ".app-shell", ".sidebar", ".workspace", ".content-grid", ".item-list", ".detail-pane"];
          return selectors.map(selector => {
            const element = document.querySelector(selector);
            const bounds = element.getBoundingClientRect();
            return { selector, bottom: bounds.bottom, height: bounds.height };
          });
        });
        assert.ok(layout.every(bounds => Math.abs(bounds.bottom - height) <= 1), JSON.stringify({ width, height, layout }));
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    });
    await context.test("one empty state owns the next action and fits both themes", async () => {
      for (const theme of ["light", "dark"]) {
        await setAppearance(theme);
        for (const width of [906, 1440]) {
          await page.setViewportSize({ width, height: 720 });
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const layout = await page.evaluate(() => {
            const detail = document.querySelector(".detail-empty-state");
            const pane = document.querySelector(".detail-pane").getBoundingClientRect();
            const bounds = detail.getBoundingClientRect();
            const heading = detail.querySelector("h1");
            const action = detail.querySelector("button").getBoundingClientRect();
            return {
              listEmpty: document.querySelector(".list-scroll").textContent.trim() === "",
              actionFollowsHeading: action.top > heading.getBoundingClientRect().bottom,
              centered: Math.abs((bounds.left + bounds.right) / 2 - (pane.left + pane.right) / 2) <= 1,
              titleSize: parseFloat(getComputedStyle(heading).fontSize),
              fits: detail.scrollWidth <= detail.clientWidth && bounds.bottom <= pane.bottom + 1,
            };
          });
          assert.equal(layout.listEmpty, true, JSON.stringify(layout));
          assert.equal(layout.actionFollowsHeading, true, JSON.stringify(layout));
          assert.equal(layout.centered, true, JSON.stringify(layout));
          assert.equal(layout.titleSize, 20);
          assert.equal(await page.locator(".detail-empty-state h1").innerText(), "资产库为空");
          assert.equal(await page.locator(".detail-empty-state").getByRole("button", { name: "新增设备类型", exact: true }).count(), 1);
          assert.equal(layout.fits, true, JSON.stringify(layout));
          await capture(`empty-devices-${theme}-${width}`);
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await setAppearance("light");
    });
    await page.locator(".detail-empty-state").getByRole("button", { name: "新增设备类型", exact: true }).click();
    await context.test("App routes form errors inline and clears them on cancel and reopen", async () => {
      assert.equal(await dialog().getByRole("heading", { name: "新增设备类型", exact: true }).count(), 1);
      assert.equal(await page.getByText("请先新增设备类型", { exact: true }).filter({ visible: true }).count(), 0);
      const name = dialog().getByRole("textbox", { name: "类型名称", exact: true });
      await dialog().getByRole("button", { name: "保存类型", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: "请输入设备类型名称" }).waitFor();
      assert.equal(await name.getAttribute("aria-invalid"), "true");
      assert.equal(await name.evaluate(element => document.activeElement === element), true);
      await closeDialog();
      await page.locator(".detail-empty-state").getByRole("button", { name: "新增设备类型", exact: true }).click();
      assert.equal(await dialog().getByRole("textbox", { name: "类型名称", exact: true }).getAttribute("aria-invalid"), null);
    });
    await dialog().getByRole("textbox", { name: "类型名称", exact: true }).fill("服务器");
    assert.equal(await dialog().locator(".type-preview-icon").innerText(), "服");
    assert.equal(await dialog().getByRole("textbox", { name: "搜索图标名称" }).count(), 0);
    await capture("type-editor");
    await dialog().getByRole("button", { name: "保存类型", exact: true }).click();
    await page.locator(".detail-empty-state").getByRole("button", { name: "新增第一台设备" }).waitFor();
    assert.equal(await page.locator(".device-type-row.selected .type-icon").innerText(), "服");
    assert.equal(await page.getByText("请先新增设备类型", { exact: true }).filter({ visible: true }).count(), 0);
    await page.locator(".detail-empty-state").getByRole("button", { name: "新增第一台设备", exact: true }).click();
    await dialog().getByRole("textbox", { name: "设备名称", exact: true }).fill("家庭 NAS · 主存储");
    await dialog().getByRole("textbox", { name: "IP 地址", exact: true }).fill("192.168.1.10");
    await dialog().getByRole("textbox", { name: "资产编号", exact: true }).fill("NAS-2026-001");
    await dialog().getByRole("textbox", { name: "设备位置", exact: true }).fill("书房 · 网络机柜");
    await dialog().getByRole("textbox", { name: "备注", exact: true }).fill("隔离浏览器预览的虚构设备，不使用真实资产。");
    await capture("device-form");
    assert.equal(await dialog().locator(".type-combo-trigger").evaluate(element => element.getBoundingClientRect().height), 40);
    await context.test("device type combobox draws one internal focus indicator through input and toggle states", async () => {
      const combo = dialog().locator(".type-combo-trigger");
      const input = combo.getByRole("combobox");
      const toggle = combo.getByRole("button", { name: "设备类型", exact: true });
      for (const theme of ["light", "dark"]) {
        await setAppearance(theme);
        await input.focus();
        await input.press("ArrowLeft");
        assert.equal(await input.evaluate(element => document.activeElement === element), true);
        assert.match((await settledStyle(combo)).shadow, /inset/);
        assert.equal((await settledStyle(input)).shadow, "none");
        await input.press("Tab");
        assert.equal(await toggle.evaluate(element => document.activeElement === element), true);
        assert.equal((await settledStyle(toggle)).shadow, "none");
        assert.match((await settledStyle(combo)).shadow, /inset/);
        await toggle.locator("svg").click();
        await page.getByRole("listbox", { name: "设备类型", exact: true }).waitFor();
        assert.match((await settledStyle(combo)).shadow, /inset/);
        await input.fill("服务");
        const clear = combo.getByRole("button", { name: "清空输入", exact: true });
        await clear.click();
        assert.equal(await input.inputValue(), "");
        assert.equal((await settledStyle(input)).shadow, "none");
        assert.match((await settledStyle(combo)).shadow, /inset/);
        await page.getByRole("option").first().click();
        assert.equal(await input.inputValue(), "服务器");
        assert.match((await settledStyle(combo)).shadow, /inset/);
      }
      await setAppearance("light");
    });
    await dialog().getByRole("button", { name: "新增设备", exact: true }).click();
    await context.test("asset metadata and named connection addresses save through the device form", async () => {
      await page.setViewportSize({ width: 906, height: 720 });
      const sidebar = page.locator(".sidebar");
      const allDevices = sidebar.getByRole("button", { name: /^全部设备，/ });
      const search = page.getByRole("textbox", { name: "搜索设备", exact: true });
      await allDevices.click();
      assert.equal(await allDevices.getAttribute("aria-current"), "true");
      await search.fill("家庭 NAS");
      await page.locator(".item-list").getByRole("button", { name: "编辑设备信息", exact: true }).click();
      await dialog().getByRole("textbox", { name: "序列号", exact: true }).fill("DEMO-SN-42");
      await dialog().getByRole("textbox", { name: "品牌／型号", exact: true }).fill("Demo NAS 1000");
      await dialog().getByRole("button", { name: "添加连接地址", exact: true }).click();
      await dialog().getByRole("textbox", { name: "连接名称 1", exact: true }).fill("Web 管理后台");
      await dialog().getByRole("textbox", { name: "连接地址 1", exact: true }).fill("https://nas.example.test:8443");
      await dialog().getByRole("button", { name: "添加连接地址", exact: true }).click();
      await dialog().getByRole("textbox", { name: "连接名称 2", exact: true }).fill("SSH 登录");
      const sshAddress = dialog().getByRole("textbox", { name: "连接地址 2", exact: true });
      await dialog().getByRole("button", { name: "保存设备", exact: true }).click();
      assert.equal(await sshAddress.getAttribute("aria-invalid"), "true");
      assert.equal(await sshAddress.evaluate(element => document.activeElement === element), true);
      await sshAddress.fill("ssh://ssh.example.test");
      assert.equal(await sshAddress.getAttribute("aria-invalid"), null);
      const fields = dialog().locator(".device-connection-fields");
      assert.equal(await fields.evaluate(element => element.scrollWidth <= element.clientWidth + 1), true);
      for (const theme of ["light", "dark"]) {
        await setAppearance(theme);
        await capture(`device-connections-form-${theme}-906`);
      }
      await setAppearance("light");
      await dialog().getByRole("button", { name: "保存设备", exact: true }).click();
      const confirmation = page.getByRole("dialog", { name: "保存设备修改", exact: true });
      await confirmation.getByRole("button", { name: "保存修改", exact: true }).click();
      const deviceInfo = page.getByRole("region", { name: "设备信息", exact: true });
      for (const value of ["192.168.1.10", "DEMO-SN-42", "Demo NAS 1000", "https://nas.example.test:8443", "ssh://ssh.example.test"]) {
        await deviceInfo.getByText(value, { exact: true }).waitFor();
      }
      assert.equal(await allDevices.getAttribute("aria-current"), "true");
      assert.equal(await search.inputValue(), "家庭 NAS");
      assert.equal(await deviceInfo.getByRole("button", { name: "复制 SSH 登录 地址", exact: true }).count(), 1);
      await capture("device-connections-detail-light-906");
      await page.locator(".item-list").getByRole("button", { name: "编辑设备信息", exact: true }).click();
      assert.equal(await dialog().getByRole("textbox", { name: "连接名称 2", exact: true }).inputValue(), "SSH 登录");
      await closeDialog();
      for (const query of ["DEMO-SN-42", "Demo NAS 1000", "Web 管理后台", "ssh.example.test"]) {
        await search.fill("missing-device");
        await page.locator(".item-row").waitFor({ state: "detached" });
        await search.fill(query);
        await page.locator(".item-row").waitFor();
      }
      await search.fill("");
      await sidebar.getByRole("button", { name: /^服务器，/ }).click();
      await page.setViewportSize({ width: 1440, height: 900 });
    });
    await page.getByRole("button", { name: "新增账号", exact: true }).click();
    await dialog().getByRole("textbox", { name: "用户名", exact: true }).fill("demo-admin");
    await dialog().getByLabel("密码", { exact: true }).fill("Preview-only-123!");
    await capture("account-form");
    await dialog().getByRole("button", { name: "新增账号", exact: true }).click();

    await context.test("clearing an empty search preserves the selected device type", async () => {
      const activeType = page.locator('.sidebar [aria-current="true"]');
      assert.match(await activeType.getAttribute("aria-label"), /^服务器/);
      const search = page.getByRole("textbox", { name: "搜索设备", exact: true });
      await search.fill("no matching device");
      const empty = page.locator(".detail-empty-state");
      await empty.getByRole("heading", { name: "没有匹配的设备资产" }).waitFor();
      assert.equal(await empty.locator(".primary-button").innerText(), "清空搜索");
      await page.getByRole("group", { name: "设备条目", exact: true }).click({ button: "right" });
      const clearMenuItem = page.getByRole("menuitem", { name: "清空搜索", exact: true });
      await clearMenuItem.waitFor();
      assert.equal(await clearMenuItem.locator('svg.tabler-icon-eraser[aria-hidden="true"]').count(), 1);
      await clearMenuItem.click();
      await page.locator(".item-row").waitFor();
      assert.equal(await search.inputValue(), "");
      assert.match(await activeType.getAttribute("aria-label"), /^服务器/);
      await search.fill("no matching device");
      await empty.getByRole("button", { name: "清空搜索", exact: true }).click();
      await page.locator(".detail-pane h1").filter({ hasText: "家庭 NAS · 主存储" }).waitFor();
      assert.match(await activeType.getAttribute("aria-label"), /^服务器/);
    });

    await context.test("device type icon presets search, preview and update existing devices", async () => {
      const editType = page.locator(".sidebar").getByRole("button", { name: "编辑设备类型", exact: true });
      const editor = page.getByRole("dialog", { name: "编辑设备类型", exact: true });
      const options = page.getByRole("dialog", { name: "选择图标", exact: true });
      const picker = options.getByRole("textbox", { name: "搜索图标名称", exact: true });
      const presets = options.locator(".type-icon-preset-option");
      const trigger = editor.getByRole("button", { name: /^更换图标（/ });
      const openPicker = async () => {
        await trigger.click();
        await options.waitFor();
        assert.equal(await picker.evaluate(element => element === document.activeElement), true);
      };
      const confirmIcon = async label => {
        await editor.getByRole("button", { name: "保存修改", exact: true }).click();
        const confirm = page.getByRole("dialog", { name: "保存设备类型修改", exact: true });
        await confirm.getByText(label, { exact: true }).waitFor();
        await confirm.getByRole("button", { name: "保存修改", exact: true }).click();
        await editor.waitFor({ state: "hidden" });
      };

      await page.setViewportSize({ width: 906, height: 650 });
      await page.locator(".toast").waitFor({ state: "hidden" });
      await editType.click();
      assert.equal(await picker.count(), 0);
      await trigger.press("Enter");
      await options.waitFor();
      assert.equal(await picker.evaluate(element => element === document.activeElement), true);
      await picker.press("Escape");
      await options.waitFor({ state: "hidden" });
      assert.equal(await trigger.evaluate(element => element === document.activeElement), true);
      await openPicker();
      assert.equal(await presets.count(), 19);
      assert.equal(await presets.locator("svg").count(), 19);
      assert.equal(await options.getByRole("region").count(), 5);
      const category = options.getByRole("button", { name: "图标分类", exact: true });
      await category.press("Enter");
      const categories = page.getByRole("listbox", { name: "图标分类", exact: true });
      await categories.waitFor();
      await category.press("Escape");
      await categories.waitFor({ state: "hidden" });
      assert.equal(await options.isVisible(), true);
      await category.press("ArrowDown");
      await categories.getByRole("option", { name: "电脑与办公", exact: true }).click();
      assert.equal(await presets.count(), 4);
      await picker.fill("计算机");
      await options.getByRole("button", { name: "台式电脑", exact: true }).waitFor();
      await picker.fill("");
      await category.click();
      await categories.getByRole("option", { name: "全部图标", exact: true }).click();
      await picker.fill("H3C");
      await options.getByRole("status").filter({ hasText: "没有匹配的图标" }).waitFor();
      await picker.fill("");
      const grid = options.locator(".type-icon-preset-grid").first();
      assert.ok(await grid.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(" ").length > 1));
      const results = options.locator(".type-icon-preset-results");
      assert.ok(await results.evaluate(element => element.scrollHeight > element.clientHeight));
      const lastOption = presets.last();
      await lastOption.scrollIntoViewIfNeeded();
      assert.ok(await lastOption.evaluate(element => {
        const tile = element.getBoundingClientRect();
        const panel = element.closest("[data-popover-content]").getBoundingClientRect();
        return tile.top >= panel.top && tile.bottom <= panel.bottom && panel.bottom <= innerHeight;
      }));
      await results.evaluate(element => { element.scrollTop = 0; });
      await capture("type-icon-presets");
      for (const [query, label] of [["虚拟机", "虚拟机"], ["hypervisor", "虚拟化宿主机"], ["hci", "超融合"]]) {
        await picker.fill(query);
        await options.getByRole("button", { name: label, exact: true }).waitFor();
      }
      const detectionLabel = "入侵检测／防御（IDS／IPS）";
      const detectionIcon = "svg.tabler-icon-shield-exclamation";
      await picker.fill("ids/ips");
      await options.getByRole("button", { name: detectionLabel, exact: true }).waitFor();
      assert.equal(await presets.count(), 1);
      await picker.press("ArrowDown");
      await page.keyboard.press("Enter");
      await trigger.locator(detectionIcon).waitFor();
      assert.equal(await trigger.evaluate(element => element === document.activeElement), true);
      await confirmIcon(detectionLabel);

      for (const selector of [".device-type-row.selected .type-icon", ".item-row.selected .item-icon", ".detail-header-identity .detail-icon"]) {
        await page.locator(`${selector} ${detectionIcon}`).waitFor();
      }
      await page.locator(".item-list").getByRole("button", { name: "编辑设备信息", exact: true }).click();
      await dialog().locator(`.type-readonly-value ${detectionIcon}`).waitFor();
      await closeDialog();
      await page.getByRole("button", { name: "更新密码", exact: true }).click();
      await dialog().locator(`.password-target-card .type-icon ${detectionIcon}`).waitFor();
      await closeDialog();

      await editType.click();
      assert.equal(await trigger.getAttribute("aria-label"), `更换图标（${detectionLabel}）`);
      assert.equal(await editor.getByRole("textbox", { name: "图标文字", exact: true }).count(), 0);
      const name = editor.getByRole("textbox", { name: "类型名称", exact: true });
      const nameLabel = editor.getByText("类型名称", { exact: true });
      const colorRow = editor.getByRole("group", { name: "设备类型颜色", exact: true });
      const assertCompactEditor = async () => {
        const labelBounds = await nameLabel.boundingBox();
        const inputBounds = await name.boundingBox();
        const triggerBounds = await trigger.boundingBox();
        const colorBounds = await colorRow.boundingBox();
        const labelGap = inputBounds.y - labelBounds.y - labelBounds.height;
        assert.ok(labelGap >= 0 && labelGap <= 8);
        assert.ok(triggerBounds.x + triggerBounds.width < inputBounds.x);
        assert.ok(Math.abs(inputBounds.y - triggerBounds.y) <= 4);
        assert.ok(triggerBounds.y + triggerBounds.height < colorBounds.y);
        assert.deepEqual([triggerBounds.width, triggerBounds.height], [40, 40]);
        assert.equal(await editor.locator(".type-editor-layout").evaluate(element => element.scrollWidth <= element.clientWidth), true);
        assert.equal(await trigger.locator(detectionIcon).count(), 1);
        assert.equal(await trigger.locator(":scope > :not(.type-preview-icon)").count(), 0);
        assert.equal(await trigger.getAttribute("data-tooltip"), "更换图标");
        const customSwatch = colorRow.locator(".custom-color-dot");
        assert.ok(await customSwatch.evaluate(element => element.getBoundingClientRect().height >= 20));
      };
      await assertCompactEditor();
      await capture("type-editor-ids-ips");
      await page.setViewportSize({ width: 480, height: 580 });
      await setAppearance("dark");
      await assertCompactEditor();
      await capture("type-editor-ids-ips-narrow-dark");
      await openPicker();
      const selectedPreset = options.getByRole("button", { name: detectionLabel, exact: true });
      await selectedPreset.scrollIntoViewIfNeeded();
      assert.equal(await selectedPreset.getAttribute("aria-pressed"), "true");
      await capture("type-icon-presets-narrow-dark");
      await picker.fill("NAS");
      await options.getByRole("button", { name: "NAS 网络存储", exact: true }).click();
      await trigger.locator("svg.tabler-icon-database").waitFor();
      await confirmIcon("NAS 网络存储");
      await page.locator(".detail-header-identity .detail-icon svg.tabler-icon-database").waitFor();

      await page.setViewportSize({ width: 906, height: 650 });
      await setAppearance("light");
      await editType.click();
      await openPicker();
      await options.getByRole("button", { name: "默认图标", exact: true }).click();
      await options.waitFor({ state: "hidden" });
      assert.equal(await editor.locator('.type-editor-layout input:not([type="color"])').count(), 1);
      await name.fill(" 🌐云服务器");
      assert.equal(await trigger.locator(".type-preview-icon").innerText(), "🌐");
      await name.fill("服务器");
      assert.equal(await trigger.locator(".type-preview-icon").innerText(), "服");
      await confirmIcon("服");
      assert.equal(await page.locator(".detail-header-identity .detail-icon").innerText(), "服");
      await page.setViewportSize({ width: 1440, height: 900 });
    });

    await context.test("primary password actions keep readable semantic fills while hovered and pressed", async () => {
      for (const theme of ["light", "dark"]) {
        await setAppearance(theme);
        const update = page.getByRole("button", { name: "更新密码", exact: true });
        await update.hover();
        await assertPrimaryContrast(update, `${theme}/update/hover`);
        await page.mouse.down();
        await assertPrimaryContrast(update, `${theme}/update/pressed`);
        await page.mouse.move(0, 0);
        await page.mouse.up();
        await update.click();
        await dialog().getByRole("button", { name: "使用随机密码", exact: true }).click();
        const useGenerated = page.getByRole("button", { name: "填入密码", exact: true });
        await useGenerated.hover();
        await assertPrimaryContrast(useGenerated, `${theme}/generated/hover`);
        await page.mouse.down();
        await assertPrimaryContrast(useGenerated, `${theme}/generated/pressed`);
        await page.mouse.move(0, 0);
        await page.mouse.up();
        await page.locator(".generator-drawer").getByRole("button", { name: "关闭密码生成器", exact: true }).click();
        await closeDialog();
        await openManagedPassword();
        await dialog().getByRole("button", { name: "使用随机密码", exact: true }).click();
        const useBulk = page.getByRole("button", { name: "填入密码", exact: true });
        await useBulk.hover();
        await assertPrimaryContrast(useBulk, `${theme}/bulk/hover`);
        await page.mouse.down();
        await assertPrimaryContrast(useBulk, `${theme}/bulk/pressed`);
        await page.mouse.move(0, 0);
        await page.mouse.up();
        await page.locator(".generator-drawer").getByRole("button", { name: "关闭密码生成器", exact: true }).click();
        await closeDialog();
      }
      await setAppearance("light");
    });

    await context.test("hover preserves the selected device surface", async () => {
      for (const theme of ["light", "dark"]) {
        await setAppearance(theme);
        for (const [selected, ordinary, label] of [
          [page.locator(".item-row.selected"), page.locator(".item-list").getByRole("button", { name: "编辑设备信息", exact: true }), "device"],
          [page.locator(".device-type-row.selected"), page.locator(".device-type-row:not(.selected)").first(), "device type"],
          [page.locator('.account-tab[aria-selected="true"]'), page.getByRole("button", { name: "新增账号", exact: true }), "account tab"],
        ]) {
          await ordinary.hover();
          const ordinarySurface = (await settledStyle(ordinary)).background;
          await selected.hover();
          const selectedStyle = await settledStyle(selected);
          assert.notEqual(selectedStyle.background, ordinarySurface, `${theme}/${label}: selected control must remain distinct from the ordinary hover surface`);
        }
      }
      await page.mouse.move(0, 0);
      await setAppearance("light");
    });

    await context.test("device scope titles and current item semantics fit the fixed list pane", async () => {
      for (const theme of ["light", "dark"]) {
        await setAppearance(theme);
        for (const width of [906, 1440]) {
          await page.setViewportSize({ width, height: 720 });
          for (const scope of ["全部设备", "服务器"]) {
            await page.locator(".device-type-list").getByRole("button", { name: `${scope}，1 台设备`, exact: true }).click();
            const title = page.locator(".list-context span");
            assert.equal(await title.textContent(), scope);
            assert.equal(await page.getByRole("group", { name: "当前设备范围，1 台设备", exact: true }).count(), 1);
            assert.equal(await page.locator(".list-context small").innerText(), "1");
            const geometry = await title.evaluate(element => ({ width: element.clientWidth, content: element.scrollWidth }));
            assert.ok(geometry.width >= geometry.content, JSON.stringify({ theme, width, scope, geometry }));
            assert.equal(await page.locator('.item-row[aria-current="true"]').count(), 1);
            assert.equal(await page.locator('.item-row[aria-current="true"]').evaluate(element => element.classList.contains("selected")), true);
            assert.equal(await page.locator(".pane-list-toolbar .toolbar-actions button").count(), 4);
          }
          await capture(`scope-${theme}-${width}`);
        }
      }
      await setAppearance("light");
      await page.setViewportSize({ width: 1440, height: 900 });
    });

    await context.test("device, accounts and credentials share panel surfaces across appearance modes", async () => {
      for (const theme of ["light", "dark", "system"]) {
        if (theme === "system") await page.emulateMedia({ colorScheme: "dark" });
        for (const [width, height] of [[1440, 900], [1280, 800], [1024, 720]]) {
          await page.setViewportSize({ width, height });
          await setAppearance(theme);
          assert.equal((await page.locator(".sidebar").boundingBox()).width, 224);
          assert.equal((await page.locator(".item-list").boundingBox()).width, 280);
          const listBounds = await page.locator(".item-list").boundingBox();
          for (const name of ["新增设备", "编辑设备信息", "删除设备", "设备排序"]) {
            const action = page.locator(".item-list").getByRole("button", { name, exact: true });
            assert.equal(await action.isVisible(), true);
            const bounds = await action.boundingBox();
            assert.ok(bounds.x >= listBounds.x && bounds.x + bounds.width <= listBounds.x + listBounds.width);
          }
          assert.equal(await page.getByRole("button", { name: "调整设备类型宽度", exact: true }).count(), 0);
          const sidebarBounds = await page.locator(".sidebar").boundingBox();
          for (const name of ["新增设备类型", "编辑设备类型", "删除设备类型", "类型排序"]) {
            const action = page.locator(".sidebar").getByRole("button", { name, exact: true });
            assert.equal(await action.isVisible(), true, `${name}/${width}`);
            const bounds = await action.boundingBox();
            assert.ok(bounds.x >= sidebarBounds.x && bounds.x + bounds.width <= sidebarBounds.x + sidebarBounds.width);
          }
          const headers = await page.evaluate(() => {
            const bounds = selector => document.querySelector(selector).getBoundingClientRect();
            return {
              listBottom: bounds(".list-toolbar").bottom,
              detailBottom: bounds(".detail-topline").bottom,
              sidebarBottom: getComputedStyle(document.querySelector(".sidebar-pane-header")).display === "none" ? null : bounds(".sidebar-pane-header").bottom,
              sidebarTitle: bounds(".sidebar-pane-title").height,
              topbarHeight: bounds(".topbar").height,
            };
          });
          assert.ok(Math.abs(headers.listBottom - headers.detailBottom) <= 1, JSON.stringify(headers));
          if (headers.sidebarBottom !== null) {
            assert.ok(Math.abs(headers.listBottom - headers.sidebarBottom) <= 1, JSON.stringify(headers));
            assert.ok(headers.sidebarTitle <= headers.topbarHeight, JSON.stringify(headers));
          }
          assert.ok(await page.locator(".sidebar, .item-list, .detail-pane").evaluateAll(elements => elements.every(element => Math.abs(element.getBoundingClientRect().bottom - window.innerHeight) <= 1)), `${theme}/${width}/${height}: panes must reach the viewport bottom`);
          const styles = await panelAppearance([".device-info-card", ".account-section", ".field-group"]);
          assert.equal(new Set(styles.map(style => style.background)).size, 1, JSON.stringify(styles));
          assert.ok(styles.slice(0, 2).every(style => style.border === "1px" && style.radius === "12px"), JSON.stringify(styles));
          assert.equal(styles[2].border, "0px", JSON.stringify(styles));
          assert.equal(styles[2].radius, "0px", JSON.stringify(styles));
          const hierarchy = await page.evaluate(() => {
            const size = selector => parseFloat(getComputedStyle(document.querySelector(selector)).fontSize);
            return {
              headings: [".device-info-card h2", ".account-heading h2"].map(size),
              fieldLabel: size(".field-group .field-label"),
              value: size(".device-info-value p"),
              description: document.querySelector(".content-panel-heading > span") ? size(".content-panel-heading > span") : null,
              heading: size(".content-panel-heading h2"),
              credentialHeaderHeight: document.querySelector(".field-group > header")?.getBoundingClientRect().height ?? 0,
              accountIconWidth: document.querySelector(".account-heading-label > svg").getBoundingClientRect().width,
              panelPadding: parseFloat(getComputedStyle(document.querySelector(".device-info-card")).paddingTop),
              panelGap: parseFloat(getComputedStyle(document.querySelector(".device-info-card")).marginBottom),
              copySize: document.querySelector(".device-info-card .icon-button").getBoundingClientRect().height,
              actionHeight: document.querySelector(".account-add-action").getBoundingClientRect().height,
            };
          });
          assert.equal(hierarchy.headings[0], hierarchy.headings[1], JSON.stringify(hierarchy));
          assert.ok(hierarchy.headings[0] > hierarchy.value, JSON.stringify(hierarchy));
          assert.ok(hierarchy.fieldLabel < hierarchy.headings[0], JSON.stringify(hierarchy));
          assert.ok(hierarchy.description <= hierarchy.heading, JSON.stringify(hierarchy));
          assert.ok(hierarchy.credentialHeaderHeight < 50, JSON.stringify(hierarchy));
          assert.equal(hierarchy.accountIconWidth, 14);
          assert.equal(hierarchy.panelPadding, 12);
          assert.equal(hierarchy.panelGap, 12);
          assert.equal(hierarchy.copySize, 32);
          assert.ok(hierarchy.actionHeight >= 34 && hierarchy.actionHeight <= 38, JSON.stringify(hierarchy));
          assert.deepEqual(await page.locator(".detail-pane").evaluate(element => {
            const fields = Array.from(element.querySelectorAll(".device-info-card, .account-section, .field-group"));
            return fields.filter(field => field.scrollWidth > field.clientWidth + 1).map(field => field.className);
          }), [], `${theme}`);
          await capture(`workspace-${theme}-${width}`);
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await setAppearance("light");
      await page.getByRole("button", { name: "更新密码", exact: true }).click();
      await capture("password-form");
      await closeDialog();
      await page.locator(".meta-row").click();
      assert.equal(await page.locator(".meta-row").getAttribute("aria-expanded"), "true");
      const historyStyles = await panelAppearance([".history-section", ".device-info-card"]);
      assert.equal(historyStyles[0].background, historyStyles[1].background);
      assert.equal(historyStyles[0].radius, "12px");
      assert.equal(await page.locator(".history-heading h2").evaluate(element => getComputedStyle(element).fontSize), "12px");
      assert.equal(await page.locator('.history-heading svg.tabler-icon-clock-hour-3[aria-hidden="true"]').count(), 1);
      await capture("password-history");
      await page.locator(".meta-row").click();
    });

    await context.test("sidebar collapses without losing selection or changing the fixed device list", async () => {
      const sidebar = page.locator(".sidebar");
      const selected = await sidebar.locator('[aria-current="true"]').getAttribute("aria-label");
      for (const theme of ["light", "dark"]) {
        await page.setViewportSize({ width: 1024, height: 720 });
        await setAppearance(theme);
        await page.getByRole("button", { name: "收起左栏", exact: true }).click();
        assert.equal((await sidebar.boundingBox()).width, 64);
        const expand = sidebar.getByRole("button", { name: "展开左栏", exact: true });
        assert.equal(await expand.getAttribute("aria-expanded"), "false");
        assert.equal(await sidebar.locator('[aria-current="true"]').getAttribute("aria-label"), selected);
        assert.equal(await sidebar.locator(".type-copy").first().isVisible(), false);
        assert.equal(await sidebar.locator(".type-icon").first().isVisible(), true);
        const firstType = sidebar.locator(".device-type-row").first();
        await firstType.click();
        assert.equal(await firstType.getAttribute("aria-current"), "true");
        await sidebar.getByRole("button", { name: selected, exact: true }).click();
        await firstType.click({ button: "right" });
        await page.getByRole("menuitem", { name: "新增设备类型", exact: true }).waitFor();
        await page.keyboard.press("Escape");
        assert.equal((await page.locator(".item-list").boundingBox()).width, 280);
        assert.equal(await page.getByRole("button", { name: "调整设备列表宽度", exact: true }).count(), 0);
        await page.setViewportSize({ width: 1440, height: 900 });
        assert.equal((await sidebar.boundingBox()).width, 64);
        await capture(`sidebar-collapsed-${theme}`);
        await expand.focus();
        await page.keyboard.press("Enter");
        assert.equal((await sidebar.boundingBox()).width, 224);
        assert.equal(await sidebar.locator('[aria-current="true"]').getAttribute("aria-label"), selected);
        await capture(`sidebar-expanded-${theme}`);
      }
      await setAppearance("light");
    });

    await context.test("navigation panes stay fixed without resize handles or collapsed device content", async () => {
      for (const [width, height] of [[1024, 720], [1440, 900], [1920, 1080]]) {
        await page.setViewportSize({ width, height });
        assert.equal((await page.locator(".sidebar").boundingBox()).width, 224);
        assert.equal((await page.locator(".item-list").boundingBox()).width, 280);
        assert.equal(await page.getByRole("button", { name: "调整设备列表宽度", exact: true }).count(), 0);
        for (const name of ["新增设备", "编辑设备信息", "删除设备", "设备排序"]) {
          assert.equal(await page.locator(".item-list").getByRole("button", { name, exact: true }).isVisible(), true);
        }
        assert.equal(await page.locator(".item-type-pill").first().isVisible(), true);
        assert.equal(await page.locator(".item-account-count").first().isVisible(), true);
        const divider = await page.locator(".content-grid > .sidebar-divider").boundingBox();
        await page.mouse.move(divider.x, 300);
        await page.mouse.down();
        await page.mouse.move(divider.x + 100, 300, { steps: 4 });
        await page.mouse.up();
        assert.equal((await page.locator(".item-list").boundingBox()).width, 280);
      }
    });

    await context.test("toolbar labels remain visible and detail actions collapse only on content collision", async () => {
      const heading = page.locator(".detail-header-copy h1");
      const originalName = await heading.textContent();
      const waitForLayout = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      for (const theme of ["light", "dark"]) {
        await setAppearance(theme);
        await page.setViewportSize({ width: 1180, height: 800 });
        for (const name of ["批量管理", "密码生成器"]) {
          assert.equal(await page.locator(".topbar").getByRole("button", { name, exact: true }).locator("span").isVisible(), true);
        }
        await heading.evaluate(element => { element.textContent = "NAS"; });
        await page.setViewportSize({ width: 1106, height: 800 });
        await waitForLayout();
        assert.equal(await page.locator(".detail-topline").first().evaluate(element => element.classList.contains("actions-collapsed")), false, `${theme}: short identity should fit, including below the old breakpoint at default font size`);
        await heading.evaluate(element => { element.textContent = "很长的设备名称".repeat(12); });
        await page.setViewportSize({ width: 1306, height: 800 });
        await waitForLayout();
        assert.equal(await page.locator(".detail-topline").first().evaluate(element => element.classList.contains("actions-collapsed")), true, `${theme}: actual long identity should collapse above the old breakpoint`);
        await heading.evaluate(element => { element.textContent = "NAS"; });
        await waitForLayout();
        assert.equal(await page.locator(".detail-topline").first().evaluate(element => element.classList.contains("actions-collapsed")), false);
        const updateLabel = page.locator(".update-password-action span");
        const originalLabel = await updateLabel.textContent();
        await updateLabel.evaluate(element => { element.textContent = "更新非常多的选中账号密码".repeat(4); });
        await waitForLayout();
        assert.equal(await page.locator(".detail-topline").first().evaluate(element => element.classList.contains("actions-collapsed")), true);
        await updateLabel.evaluate((element, value) => { element.textContent = value; }, originalLabel);
        await waitForLayout();
        const stable = await page.locator(".detail-topline").first().evaluate(async element => {
          const states = [];
          for (let frame = 0; frame < 8; frame++) {
            await new Promise(resolve => requestAnimationFrame(resolve));
            states.push(element.classList.contains("actions-collapsed"));
          }
          return states.every(state => !state);
        });
        assert.equal(stable, true, "restored labels must remain stable without collapse oscillation");
        await page.setViewportSize({ width: 906, height: 720 });
        await waitForLayout();
        for (const name of ["批量管理", "密码生成器"]) {
          const button = page.locator(".topbar").getByRole("button", { name, exact: true });
          assert.equal(await button.locator("span").isVisible(), true);
          const bounds = await button.boundingBox();
          assert.ok(bounds.x + bounds.width <= 906);
        }
      }
      await heading.evaluate((element, value) => { element.textContent = value; }, originalName);
      await setAppearance("light");
      await page.setViewportSize({ width: 1440, height: 900 });
      await waitForLayout();
    });

    await context.test("sort menus display complete full-width options within the viewport", async () => {
      for (const theme of ["light", "dark", "system"]) {
        if (theme === "system") await page.emulateMedia({ colorScheme: "dark" });
        await setAppearance(theme);
        for (const width of [906, 1024, 1280, 1440]) {
          await page.setViewportSize({ width, height: 720 });
          for (const [name, labels] of [
            ["设备排序", ["按最近更新", "按设备名称", "按设备类型"]],
            ["类型排序", ["按创建顺序", "按类型名称", "按设备数量"]],
          ]) {
            await page.getByRole("button", { name, exact: true }).click();
            const menu = page.getByRole("menu", { name: "操作菜单" });
            await menu.waitFor();
            const options = menu.getByRole("menuitemradio");
            assert.deepEqual(await options.locator("span").allTextContents(), labels);
            const selected = options.filter({ has: page.locator(".menu-item-check") });
            const checked = menu.locator('[role="menuitemradio"][aria-checked="true"]');
            const ordinary = menu.locator('[role="menuitemradio"][aria-checked="false"]').first();
            await ordinary.hover();
            const ordinaryHover = (await settledStyle(ordinary)).background;
            await checked.hover();
            assert.notEqual((await settledStyle(checked)).background, ordinaryHover, `${theme}/${width}/${name}: selected menu must retain its own hover fill`);
            assert.equal(await selected.count(), 1);
            assert.equal(await checked.locator('.menu-item-check[aria-hidden="true"]').count(), 1);
            if (width === 906 && theme !== "system") await capture(`sort-${theme}-${name}`);
            await checked.focus();
            await page.keyboard.press("ArrowDown");
            assert.equal(await checked.getAttribute("aria-checked"), "true", "keyboard navigation does not change the selected sort mode");
            assert.equal(await checked.locator(".menu-item-check").count(), 1);
            const geometry = await menu.evaluate(element => {
              const bounds = element.getBoundingClientRect();
              const style = getComputedStyle(element);
              const right = bounds.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
              const bottom = bounds.bottom - parseFloat(style.paddingBottom) - parseFloat(style.borderBottomWidth);
              return {
                inViewport: bounds.left >= 0 && bounds.top >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight,
                rows: Array.from(element.querySelectorAll('[role="menuitemradio"]')).map(row => {
                  const rect = row.getBoundingClientRect();
                  return { right: rect.right, bottom: rect.bottom, expectedRight: right, maximumBottom: bottom };
                }),
              };
            });
            assert.equal(geometry.inViewport, true, JSON.stringify(geometry));
            assert.ok(geometry.rows.every(row => Math.abs(row.right - row.expectedRight) <= 1 && row.bottom <= row.maximumBottom + 1), JSON.stringify(geometry));
            await page.keyboard.press("Escape");
          }
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.emulateMedia({ colorScheme: "light" });
      await setAppearance("light");
    });

    await context.test("device cards use compact spacing without clipping long names", async () => {
      const row = page.locator(".item-row").first();
      const name = row.locator(".item-name-text");
      const original = await name.textContent();
      for (const theme of ["light", "dark"]) {
        await setAppearance(theme);
        await name.evaluate(element => { element.textContent = "NAS"; });
        const short = await row.evaluate(element => {
          const style = getComputedStyle(element);
          return { height: element.getBoundingClientRect().height, padding: parseFloat(style.paddingTop), gap: parseFloat(style.columnGap) };
        });
        assert.equal(short.padding, 8);
        assert.equal(short.gap, 8);
        assert.ok(short.height <= 58, JSON.stringify(short));
        await name.evaluate(element => { element.textContent = "家庭存储服务器的较长设备名称"; });
        assert.ok((await row.boundingBox()).height >= short.height);
        const fits = await name.evaluate(element => {
          const bounds = element.getBoundingClientRect();
          const parent = element.closest(".item-row").getBoundingClientRect();
          return bounds.top >= parent.top && bounds.bottom <= parent.bottom && bounds.right <= parent.right;
        });
        assert.equal(fits, true);
      }
      await name.evaluate((element, value) => { element.textContent = value; }, original);
      await setAppearance("light");
      await capture("device-card-compact-spacing");
    });

    await context.test("minimum window preserves 400px details and single-line data ellipsis", async () => {
      await page.setViewportSize({ width: 906, height: 720 });
      for (const theme of ["light", "dark"]) {
        await setAppearance(theme);
        const bounds = await page.locator(".detail-pane").boundingBox();
        assert.equal(bounds.width, 400);
        assert.ok(bounds.x + bounds.width <= 906);
        for (const selector of [".detail-actions", ".account-heading-actions"]) {
          const actions = await page.locator(selector).boundingBox();
          assert.ok(actions.x >= bounds.x && actions.x + actions.width <= bounds.x + bounds.width, JSON.stringify({ selector, actions, bounds }));
        }
        const values = await page.locator(".device-info-item:not(.device-info-notes) p, .field-row p:not(.notes-value), .account-tab strong").evaluateAll(elements => elements.map(element => {
          const original = element.textContent;
          const originalHeight = element.getBoundingClientRect().height;
          element.textContent = "LongValueWithoutSpaces".repeat(12);
          const style = getComputedStyle(element);
          const fits = style.whiteSpace === "nowrap" && style.textOverflow === "ellipsis" && style.overflowX === "hidden" && element.getBoundingClientRect().height <= originalHeight + 1;
          element.textContent = original;
          return { fits, tag: element.className, whitespace: style.whiteSpace, overflow: style.overflowX, ellipsis: style.textOverflow, originalHeight, height: element.getBoundingClientRect().height };
        }));
        assert.ok(values.every(value => value.fits), `${theme}: ${JSON.stringify(values)}`);
        assert.equal(await page.locator(".device-info-notes p").evaluate(element => getComputedStyle(element).whiteSpace), "pre-wrap");
        await page.evaluate(() => window.getSelection()?.removeAllRanges());
        await capture(`minimum-window-${theme}`);
      }
      await page.getByRole("button", { name: "收起左栏", exact: true }).click();
      assert.equal((await page.locator(".detail-pane").boundingBox()).width, 560);
      await page.getByRole("button", { name: "展开左栏", exact: true }).click();
      await page.setViewportSize({ width: 1440, height: 900 });
      await setAppearance("light");
    });

    await context.test("settings sections have the same panel and reachable footer", async () => {
      await page.getByRole("button", { name: "设置", exact: true }).click();
      const nav = page.getByRole("navigation", { name: "设置分类" });
      assert.equal(await dialog().locator(".modal-description").count(), 0);
      const sections = await nav.getByRole("button").evaluateAll(elements => elements.map(element => element.getAttribute("aria-label")));
      for (const theme of ["light", "dark"]) {
        await setAppearance(theme);
        for (const section of sections) {
          await nav.getByRole("button", { name: section, exact: true }).click();
          assert.equal(await nav.locator('[aria-current="true"]').count(), 1);
          assert.equal(await nav.getByRole("button", { name: section, exact: true }).evaluate(element => element.classList.contains("active")), true);
          assert.equal(await nav.getByRole("button", { name: section, exact: true }).getAttribute("aria-current"), "true");
          const inactive = nav.locator("button:not(.active)").first();
          await inactive.hover();
          const inactiveHover = (await settledStyle(inactive)).background;
          const active = nav.getByRole("button", { name: section, exact: true });
          await active.hover();
          assert.notEqual((await settledStyle(active)).background, inactiveHover, `${theme}/${section}: selected navigation must remain distinct on hover`);
          if (section === "通用") {
            const checked = dialog().locator('.segmented-option[data-state="checked"]');
            const unchecked = dialog().locator('.segmented-option:not([data-state="checked"])').first();
            await unchecked.hover();
            const uncheckedHover = (await settledStyle(unchecked)).background;
            await checked.hover();
            assert.notEqual((await settledStyle(checked)).background, uncheckedHover, `${theme}: checked theme must remain distinct on hover`);
          }
          if (section === "数据") {
            assert.equal(await active.locator('svg.tabler-icon-database[aria-hidden="true"]').count(), 1);
            assert.equal(await dialog().getByRole("button", { name: "创建加密备份", exact: true }).locator('svg.tabler-icon-database-export').count(), 1);
            assert.equal(await dialog().getByRole("button", { name: "从加密备份恢复", exact: true }).locator('svg.tabler-icon-archive-restore').count(), 1);
            assert.equal(await dialog().getByRole("button", { name: "数据快照", exact: true }).locator('svg.tabler-icon-stack-2[aria-hidden="true"]').count(), 1);
            assert.equal(await dialog().getByRole("button", { name: /导出配置/ }).locator('svg.tabler-icon-download[aria-hidden="true"]').count(), 1);
            assert.equal(await dialog().getByRole("button", { name: /导入配置/ }).locator('svg.tabler-icon-upload[aria-hidden="true"]').count(), 1);
          }
          const styles = await panelAppearance([".settings-content"]);
          assert.equal(styles[0].radius, "12px");
          assert.equal(styles[0].border, "1px");
          assert.equal(await dialog().getByRole("button", { name: "完成", exact: true }).isVisible(), true);
          await capture(`settings-${section}-${theme}`);
        }
      }
      await page.setViewportSize({ width: 906, height: 720 });
      await setAppearance("dark");
      const footer = await page.locator(".settings-footer").boundingBox();
      assert.ok(footer.y + footer.height <= 720 && footer.x >= 0);
      await capture("settings-narrow");
      await closeDialog();
    });

    await context.test("generator, bulk form and menus use the shared visual system", async () => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await setAppearance("light");
      await page.getByRole("button", { name: "密码生成器", exact: true }).click();
      assert.equal(await page.getByRole("heading", { name: "密码生成器", exact: true }).evaluate(element => getComputedStyle(element).fontSize), "20px");
      const sectionSizes = await page.locator(".drawer-body").getByRole("heading", { level: 3 }).evaluateAll(elements => elements.map(element => getComputedStyle(element).fontSize));
      assert.ok(sectionSizes.length > 0, "generator section headings must be rendered");
      assert.ok(sectionSizes.every(size => size === "17px"));
      const styles = await panelAppearance([".drawer-section", ".generator-result"]);
      assert.equal(new Set(styles.map(style => style.background)).size, 1);
      assert.ok(styles.every(style => style.radius === "12px"));
      for (const theme of ["light", "dark"]) {
        await setAppearance(theme);
        const selected = page.locator(".quick-lengths button.selected");
        const ordinary = page.locator(".quick-lengths button:not(.selected)").first();
        await ordinary.hover();
        const ordinaryHover = (await settledStyle(ordinary)).background;
        await selected.hover();
        assert.notEqual((await settledStyle(selected)).background, ordinaryHover, `${theme}: selected length preset must remain distinct on hover`);
      }
      await setAppearance("light");
      await capture("generator-light");
      await setAppearance("dark");
      await capture("generator-dark-large-font");
      await page.locator(".generator-drawer").getByRole("button", { name: "关闭密码生成器", exact: true }).click();
      await setAppearance("light");
      await openManagedPassword();
      await capture("bulk-password-form");
      assert.equal(await dialog().locator(".modal-description").count(), 0);
      const bulkLayout = await page.evaluate(() => {
        const modal = document.querySelector(".modal");
        const form = document.querySelector(".bulk-password-form");
        const summary = document.querySelector(".bulk-selected");
        const actions = document.querySelector(".modal-actions");
        const controls = document.querySelector(".bulk-password-controls");
        const bounds = element => element.getBoundingClientRect();
        return {
          modal: bounds(modal), form: bounds(form), controls: bounds(controls), summary: bounds(summary), actions: bounds(actions),
          redundantResults: document.querySelectorAll(".bulk-preview, .bulk-match-list, #bulk-selected-details").length,
          bottomSafe: bounds(actions).bottom <= innerHeight && bounds(controls).bottom <= bounds(actions).top,
          separated: bounds(summary).bottom < bounds(controls).top,
        };
      });
      assert.ok(bulkLayout.modal.bottom <= 800 && bulkLayout.modal.top >= 0, JSON.stringify(bulkLayout));
      assert.equal(bulkLayout.redundantResults, 0, JSON.stringify(bulkLayout));
      assert.equal(bulkLayout.bottomSafe, true, JSON.stringify(bulkLayout));
      assert.equal(bulkLayout.separated, true, JSON.stringify(bulkLayout));
      for (const theme of ["light", "dark"]) {
        await setAppearance(theme);
        await page.setViewportSize({ width: 906, height: 720 });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const geometry = await dialog().evaluate(element => {
          const bounds = element.getBoundingClientRect();
          return { top: bounds.top, bottom: bounds.bottom, left: bounds.left, right: bounds.right, height: innerHeight, width: innerWidth };
        });
        assert.ok(geometry.top >= 0 && geometry.bottom <= geometry.height + 1 && geometry.left >= 0 && geometry.right <= geometry.width + 1, JSON.stringify(geometry));
        await capture(`bulk-password-${theme}-906`);
      }
      await closeDialog();
      await page.locator(".item-row").first().click({ button: "right" });
      await page.getByRole("menu").waitFor();
      assert.ok(await page.locator(".sidebar, .item-list, .detail-pane").evaluateAll(elements => elements.every(element => Math.abs(element.getBoundingClientRect().bottom - window.innerHeight) <= 1)), "opening a menu must not create an extra workspace row");
      await capture("device-menu");
      await page.keyboard.press("Escape");
    });

    await context.test("account selection summary stays visible at the minimum window size", async () => {
      await page.setViewportSize({ width: 906, height: 720 });
      const account = page.getByRole("checkbox", { name: "选择账号 demo-admin", exact: true });
      await account.waitFor();
      await page.getByRole("button", { name: "新增账号", exact: true }).click();
      await dialog().getByRole("textbox", { name: "用户名", exact: true }).fill("demo-reader");
      await dialog().getByRole("button", { name: "新增账号", exact: true }).click();
      await account.click();
      for (const theme of ["light", "dark"]) {
        await setAppearance(theme);
        const heading = page.locator(".account-heading");
        const metrics = await heading.evaluate(element => {
          const title = element.querySelector("h2");
          const selection = element.querySelector(".account-selection-hint");
          const actions = Array.from(element.querySelectorAll("button"));
          const fits = node => node.scrollWidth <= node.clientWidth + 1;
          const within = node => {
            const bounds = node.getBoundingClientRect();
            const parent = element.getBoundingClientRect();
            return bounds.left >= parent.left - 1 && bounds.right <= parent.right + 1;
          };
          return { text: selection.textContent, title: fits(title) && within(title),
            selection: fits(selection) && within(selection), actions: actions.every(within) };
        });
        assert.deepEqual(metrics, { text: "已选 1 个", title: true, selection: true, actions: true });
        await capture(`account-selection-${theme}-906`);
      }
      await account.click();
      await page.setViewportSize({ width: 1440, height: 900 });
      await setAppearance("light");
    });

    await context.test("export, snapshots and destructive confirmation share modal structure", async () => {
      await page.getByRole("button", { name: "设置", exact: true }).click();
      await page.getByRole("navigation", { name: "设置分类" }).getByRole("button", { name: "数据", exact: true }).click();
      await dialog().getByRole("button", { name: /^导出配置/ }).click();
      await dialog().getByRole("heading", { name: "导出配置", exact: true }).waitFor();
      assert.equal(await dialog().locator(".modal-description").count(), 0);
      for (const theme of ["light", "dark"]) {
        await setAppearance(theme);
        const selected = dialog().locator(".format-choice-list button.selected");
        const ordinary = dialog().locator(".format-choice-list button:not(.selected)").first();
        await ordinary.hover();
        const ordinaryHover = (await settledStyle(ordinary)).background;
        await selected.hover();
        assert.notEqual((await settledStyle(selected)).background, ordinaryHover, `${theme}: selected export format must remain distinct on hover`);
      }
      await capture("export-form");
      await dialog().getByRole("button", { name: "关闭弹窗", exact: true }).click();
      await page.getByRole("navigation", { name: "设置分类" }).waitFor();
      await page.getByRole("navigation", { name: "设置分类" }).getByRole("button", { name: "数据", exact: true }).click();
      await dialog().getByRole("button", { name: /^数据快照/ }).click();
      await dialog().getByRole("heading", { name: "数据快照", exact: true }).waitFor();
      assert.equal(await dialog().locator('.snapshot-empty svg.tabler-icon-stack-2[aria-hidden="true"]').count(), 1);
      await capture("snapshots");
      await dialog().getByRole("button", { name: "关闭弹窗", exact: true }).click();
      await page.getByRole("navigation", { name: "设置分类" }).waitFor();
      await closeDialog();
      await page.locator(".item-row").first().click({ button: "right" });
      await page.getByRole("menuitem", { name: "删除设备", exact: true }).click();
      await dialog().waitFor();
      await capture("delete-confirmation");
      await dialog().getByRole("button", { name: "取消", exact: true }).click();
      assert.equal(await page.locator(".item-row").count(), 1);
    });
    await context.test("bulk management keeps each operation selection and draft until its dialog closes", async () => {
      await page.setViewportSize({ width: 906, height: 720 });
      const trigger = page.locator(".topbar").getByRole("button", { name: "批量管理", exact: true });
      await trigger.focus();
      await page.keyboard.press("Control+b");
      const menu = page.getByRole("menu");
      await menu.getByRole("menuitem", { name: "账号", exact: true }).waitFor();
      assert.equal(await trigger.getAttribute("aria-expanded"), "true");
      assert.deepEqual((await menu.getByRole("menuitem").allTextContents()).map(text => text.trim()), ["设备", "账号"]);
      assert.equal(await trigger.locator('svg.tabler-icon-checklist[aria-hidden="true"]').count(), 1);
      assert.equal(await menu.getByRole("menuitem", { name: "账号", exact: true }).locator('svg.tabler-icon-users').count(), 1);
      await capture("bulk-management-menu");
      await menu.getByRole("menuitem", { name: "设备", exact: true }).click();
      await menu.waitFor({ state: "hidden" });
      const manager = page.getByRole("dialog", { name: "批量管理设备", exact: true });
      const deviceTarget = manager.getByRole("button", { name: "选择设备", exact: true });
      const locateDeviceChip = manager.getByRole("button", { name: "定位 家庭 NAS · 主存储", exact: true });
      const removeDeviceChip = manager.getByRole("button", { name: "移除 家庭 NAS · 主存储", exact: true });
      const picker = page.getByRole("dialog", { name: "批量选择设备", exact: true });
      const deviceSearch = picker.getByRole("textbox", { name: "搜索设备", exact: true });
      const deviceResults = picker.getByRole("region", { name: "设备结果" });
      const nasDevice = deviceResults.getByRole("checkbox", { name: /^选择设备 家庭 NAS/ });
      const allVisible = picker.getByRole("checkbox", { name: "全选当前结果", exact: true });
      const finishSelecting = picker.getByRole("button", { name: "完成选择", exact: true });
      const openPicker = async () => {
        await deviceTarget.locator("svg").click();
        await deviceSearch.waitFor();
      };
      await deviceTarget.press("Enter");
      await deviceSearch.waitFor();
      const pickerBounds = await picker.boundingBox();
      assert.ok(pickerBounds.x >= 0 && pickerBounds.y >= 0
        && pickerBounds.x + pickerBounds.width <= 906 && pickerBounds.y + pickerBounds.height <= 720);
      assert.deepEqual(await nasDevice.locator("small").allTextContents(), ["服务器 · 书房 · 网络机柜"]);
      assert.equal(await nasDevice.locator("small [id]").textContent(), "书房 · 网络机柜");
      assert.equal(await nasDevice.getAttribute("aria-describedby"), await nasDevice.locator("small [id]").getAttribute("id"));
      await capture("bulk-device-location-results");
      await allVisible.click();
      await deviceSearch.fill("不存在的设备");
      await picker.getByRole("button", { name: "仅看已选", exact: true }).click();
      assert.equal(await deviceResults.getByText("已选 1 台设备", { exact: true }).count(), 1);
      await page.locator(".toast").waitFor({ state: "hidden" });
      await deviceSearch.press("Escape");
      await picker.waitFor({ state: "hidden" });
      await deviceTarget.waitFor();
      assert.equal(await deviceTarget.evaluate(element => element === document.activeElement), true);
      assert.equal(await locateDeviceChip.innerText(), "家庭 NAS · 主存储");
      assert.equal(await removeDeviceChip.isVisible(), true);
      const deviceActions = manager.getByRole("tablist", { name: "设备操作", exact: true });
      assert.deepEqual((await deviceActions.getByRole("tab").allTextContents()).map(text => text.trim()), ["更新位置", "更新品牌／型号", "删除设备"]);
      const locationField = manager.getByRole("textbox", { name: "新设备位置", exact: true });
      const previewLocation = manager.getByRole("button", { name: "预览修改", exact: true });
      assert.equal(await manager.getByRole("radiogroup").count(), 0);
      assert.equal(await manager.getByRole("button", { name: "清空已选", exact: true }).count(), 0);
      assert.equal(await previewLocation.isEnabled(), false);
      await locationField.fill("   ");
      assert.equal(await previewLocation.isEnabled(), false);
      await locationField.fill("虚构机柜");
      const modelTab = deviceActions.getByRole("tab", { name: "更新品牌／型号", exact: true });
      await deviceActions.getByRole("tab", { name: "更新位置", exact: true }).press("ArrowRight");
      await page.keyboard.press("Space");
      assert.equal(await modelTab.getAttribute("aria-selected"), "true");
      assert.equal(await manager.getByRole("status").textContent(), "已选 0 台设备");
      assert.equal(await locateDeviceChip.count(), 0);
      const modelField = manager.getByRole("textbox", { name: "新品牌／型号", exact: true });
      assert.equal(await manager.getByRole("radiogroup").count(), 0);
      assert.equal(await manager.getByRole("button", { name: "清空已选", exact: true }).count(), 0);
      await openPicker();
      assert.equal(await deviceSearch.inputValue(), "");
      for (const query of ["DEMO-SN-42", "Demo NAS 1000", "SSH 登录", "ssh.example.test"]) {
        await deviceSearch.fill("missing-device");
        await deviceResults.getByText("没有符合条件的设备").waitFor();
        await deviceSearch.fill(query);
        await nasDevice.waitFor();
      }
      assert.deepEqual(await nasDevice.locator("small").allTextContents(), ["服务器 · Demo NAS 1000"]);
      assert.equal(await nasDevice.getByText(/SSH 登录|DEMO-SN-42|网络机柜/).count(), 0);
      await capture("bulk-device-model-results");
      await allVisible.click();
      await deviceSearch.fill("missing-device");
      await finishSelecting.click();
      await locateDeviceChip.press("Enter");
      await nasDevice.waitFor();
      await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label")?.startsWith("选择设备 家庭 NAS"));
      assert.equal(await nasDevice.isChecked(), true);
      assert.equal(await deviceSearch.inputValue(), "missing-device");
      await deviceSearch.fill("ssh.example.test");
      await finishSelecting.click();
      assert.equal(await manager.getByRole("button", { name: "预览修改", exact: true }).isDisabled(), true);
      await modelField.fill("Demo NAS 2000");
      await deviceActions.getByRole("tab", { name: "删除设备", exact: true }).click();
      assert.equal(await manager.getByRole("tabpanel", { name: "删除设备", exact: true }).getByRole("button", { name: "选择设备", exact: true }).count(), 1);
      assert.equal(await locateDeviceChip.count(), 0);
      assert.equal(await manager.getByRole("button", { name: "清空已选", exact: true }).count(), 0);
      assert.equal(await manager.getByRole("button", { name: "预览删除", exact: true }).isDisabled(), true);
      await openPicker();
      assert.equal(await deviceSearch.inputValue(), "");
      assert.equal(await nasDevice.locator("small").textContent(), "服务器");
      assert.equal(await nasDevice.locator("strong").textContent(), "家庭 NAS · 主存储");
      assert.equal(await nasDevice.getAttribute("aria-describedby"), null);
      await capture("bulk-device-delete-results");
      await deviceSearch.fill("NAS");
      await allVisible.click();
      await finishSelecting.click();
      await deviceActions.getByRole("tab", { name: "更新位置", exact: true }).click();
      await openPicker();
      assert.equal(await deviceSearch.inputValue(), "不存在的设备");
      assert.equal(await picker.getByRole("button", { name: "仅看已选", exact: true }).getAttribute("aria-pressed"), "true");
      await finishSelecting.click();
      await capture("bulk-management-devices");
      assert.equal(await locationField.inputValue(), "虚构机柜");
      await manager.getByRole("button", { name: "预览修改", exact: true }).click();
      const editConfirm = page.getByRole("dialog", { name: "确认批量更新设备位置", exact: true });
      await editConfirm.getByRole("button", { name: "取消", exact: true }).click();
      assert.equal(await manager.getByRole("textbox", { name: "新设备位置", exact: true }).inputValue(), "虚构机柜");
      await manager.getByRole("button", { name: "预览修改", exact: true }).click();
      await editConfirm.getByRole("button", { name: "保存修改", exact: true }).click();
      await editConfirm.waitFor({ state: "hidden" });
      await openPicker();
      await deviceResults.getByText(/虚构机柜/).waitFor();
      await finishSelecting.click();
      assert.equal(await locationField.inputValue(), "虚构机柜");
      await deviceActions.getByRole("tab", { name: "删除设备", exact: true }).click();
      await openPicker();
      assert.equal(await deviceSearch.inputValue(), "NAS");
      await finishSelecting.click();
      assert.equal(await manager.getByRole("button", { name: "预览删除", exact: true }).isEnabled(), true);
      await openPicker();
      await allVisible.click();
      await finishSelecting.click();
      assert.equal(await manager.getByRole("button", { name: "预览删除", exact: true }).isDisabled(), true);
      await openPicker();
      await allVisible.click();
      await finishSelecting.click();
      await picker.waitFor({ state: "hidden" });
      await removeDeviceChip.press("Space");
      await removeDeviceChip.waitFor({ state: "hidden" });
      assert.equal(await manager.getByRole("status").textContent(), "已选 0 台设备");
      assert.equal(await manager.getByRole("button", { name: "预览删除", exact: true }).isDisabled(), true);
      assert.equal(await picker.isVisible(), false);
      await deviceTarget.and(page.locator(":focus")).waitFor();
      await modelTab.click();
      assert.equal(await manager.getByRole("status").textContent(), "已选 1 台设备");
      assert.equal(await locateDeviceChip.isVisible(), true);
      await openPicker();
      assert.equal(await deviceSearch.inputValue(), "ssh.example.test");
      await finishSelecting.click();
      assert.equal(await modelField.inputValue(), "Demo NAS 2000");
      const modelConfirm = page.getByRole("dialog", { name: "确认批量更新品牌／型号", exact: true });
      await manager.getByRole("button", { name: "预览修改", exact: true }).click();
      await modelConfirm.getByText("Demo NAS 1000", { exact: true }).waitFor();
      await modelConfirm.getByText("Demo NAS 2000", { exact: true }).waitFor();
      await modelConfirm.getByRole("button", { name: "取消", exact: true }).click();
      assert.equal(await modelField.inputValue(), "Demo NAS 2000");
      await manager.getByRole("button", { name: "预览修改", exact: true }).click();
      await modelConfirm.getByRole("button", { name: "保存修改", exact: true }).click();
      await modelConfirm.waitFor({ state: "hidden" });
      await openPicker();
      await deviceResults.getByText(/Demo NAS 2000/).waitFor();
      await finishSelecting.click();
      assert.equal(await modelField.inputValue(), "Demo NAS 2000");
      await deviceActions.getByRole("tab", { name: "更新位置", exact: true }).click();
      assert.equal(await locationField.inputValue(), "虚构机柜");
      await modelTab.click();
      assert.equal(await modelField.inputValue(), "Demo NAS 2000");
      await closeDialog();
      await trigger.click();
      await menu.getByRole("menuitem", { name: "设备", exact: true }).click();
      assert.equal(await locationField.inputValue(), "");
      assert.equal(await locateDeviceChip.count(), 0);
      await openPicker();
      assert.equal(await deviceSearch.inputValue(), "");
      await finishSelecting.click();
      assert.equal(await manager.getByRole("status").textContent(), "已选 0 台设备");
      await modelTab.click();
      assert.equal(await modelField.inputValue(), "");
      await openPicker();
      assert.equal(await deviceSearch.inputValue(), "");
      await finishSelecting.click();
      assert.equal(await manager.getByRole("status").textContent(), "已选 0 台设备");
      await closeDialog();

      await trigger.click();
      await menu.getByRole("menuitem", { name: "账号", exact: true }).click();
      const accountManager = page.getByRole("dialog", { name: "批量管理账号", exact: true });
      const accountActions = accountManager.getByRole("tablist", { name: "账号操作", exact: true });
      const accountSummary = accountManager.getByRole("status");
      const passwordField = accountManager.getByLabel("批量改密新密码", { exact: true });
      const changePassword = accountActions.getByRole("tab", { name: "修改密码", exact: true });
      assert.equal(await changePassword.getAttribute("aria-selected"), "true");
      const passwordPanel = accountManager.getByRole("tabpanel", { name: "修改密码", exact: true });
      assert.equal(await changePassword.getAttribute("aria-controls"), await passwordPanel.getAttribute("id"));
      assert.equal(await passwordPanel.getByRole("button", { name: "选择设备或账号", exact: true }).isVisible(), true);
      assert.equal(await accountManager.getByRole("button", { name: "确认更新", exact: true }).isDisabled(), true);
      const deleteAccounts = accountActions.getByRole("tab", { name: "删除账号", exact: true });
      assert.deepEqual((await accountActions.getByRole("tab").allTextContents()).map(text => text.trim()), ["修改密码", "整理标签", "删除账号"]);
      assert.ok((await deleteAccounts.boundingBox()).height >= 44);
      await changePassword.press("ArrowRight");
      assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), "整理标签");
      assert.equal(await changePassword.getAttribute("aria-selected"), "true");
      await page.keyboard.press("Space");
      assert.equal(await accountManager.getByRole("tabpanel", { name: "整理标签", exact: true }).isVisible(), true);
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("Enter");
      assert.equal(await passwordPanel.isVisible(), true);
      await passwordField.fill("Preview-Bulk-Only-456!");
      await accountManager.getByRole("button", { name: "选择设备或账号", exact: true }).click();
      const accountCascade = page.getByRole("dialog", { name: "级联选择改密目标", exact: true });
      const accountSearch = accountCascade.getByRole("textbox", { name: "搜索设备或账号", exact: true });
      for (const query of ["DEMO-SN-42", "Demo NAS 2000", "SSH 登录", "ssh.example.test"]) {
        await accountSearch.fill("missing-device");
        await accountCascade.getByRole("checkbox", { name: "全选当前结果", exact: true }).waitFor();
        assert.equal(await accountCascade.getByRole("checkbox", { name: "全选当前结果", exact: true }).isDisabled(), true);
        await accountSearch.fill(query);
        await accountCascade.getByRole("checkbox", { name: /选择分组 家庭 NAS/ }).waitFor();
      }
      await accountSearch.fill("demo-admin");
      await accountCascade.getByRole("checkbox", { name: /级联选择 .* 的 demo-admin/ }).click();
      await accountCascade.getByRole("button", { name: "完成选择", exact: true }).click();
      const tagTab = accountActions.getByRole("tab", { name: "整理标签", exact: true });
      await tagTab.click();
      assert.match(await accountSummary.textContent(), /已选 0 个账号/);
      assert.equal(await passwordField.count(), 0);
      const tagField = accountManager.getByRole("textbox", { name: "新账号标签", exact: true });
      const previewTag = accountManager.getByRole("button", { name: "预览修改", exact: true });
      assert.equal(await accountManager.getByRole("checkbox", { name: "清空自定义标签", exact: true }).count(), 0);
      await accountManager.getByRole("button", { name: "选择设备或账号", exact: true }).click();
      const tagCascade = page.getByRole("dialog", { name: "级联选择整理标签目标", exact: true });
      const tagSearch = tagCascade.getByRole("textbox", { name: "搜索设备或账号", exact: true });
      assert.equal(await tagSearch.inputValue(), "");
      await tagSearch.fill("demo-reader");
      await tagCascade.getByRole("checkbox", { name: /级联选择 .* 的 demo-reader/ }).click();
      await tagCascade.getByRole("button", { name: "完成选择", exact: true }).click();
      assert.equal(await previewTag.isDisabled(), true);
      await tagField.fill("   ");
      assert.equal(await previewTag.isDisabled(), true);
      await tagField.fill("常用管理账号");
      await deleteAccounts.click();
      assert.match(await accountSummary.textContent(), /已选 0 个账号/);
      await changePassword.click();
      assert.equal(await passwordField.inputValue(), "Preview-Bulk-Only-456!");
      assert.match(await accountSummary.textContent(), /已选 1 个账号/);
      await accountManager.getByRole("button", { name: "使用随机密码", exact: true }).click();
      await page.locator(".generator-drawer").getByRole("button", { name: "关闭密码生成器", exact: true }).click();
      await passwordPanel.waitFor();
      assert.equal(await passwordField.inputValue(), "Preview-Bulk-Only-456!");
      await accountManager.getByRole("button", { name: "选择设备或账号", exact: true }).click();
      assert.equal(await accountCascade.getByRole("textbox", { name: "搜索设备或账号", exact: true }).inputValue(), "demo-admin");
      await accountCascade.getByRole("button", { name: "完成选择", exact: true }).click();
      await tagTab.click();
      assert.equal(await tagField.inputValue(), "常用管理账号");
      await capture("bulk-management-accounts");
      await previewTag.click();
      const tagConfirm = page.getByRole("dialog", { name: "确认批量整理账号标签", exact: true });
      await tagConfirm.getByText(/demo-reader/).first().waitFor();
      await tagConfirm.getByRole("button", { name: "保存修改", exact: true }).click();
      await tagConfirm.waitFor({ state: "hidden" });
      assert.equal(await tagField.inputValue(), "常用管理账号");
      await changePassword.click();
      await accountManager.getByRole("button", { name: "确认更新", exact: true }).click();
      const passwordConfirm = page.getByRole("dialog", { name: "批量更新密码", exact: true });
      await passwordConfirm.getByText("确认更新 1 个账号的密码？", { exact: true }).waitFor();
      await passwordConfirm.getByRole("button", { name: "确认批量更新", exact: true }).click();
      await passwordConfirm.waitFor({ state: "hidden" });
      assert.equal(await passwordField.inputValue(), "Preview-Bulk-Only-456!");
      await closeDialog();
      await trigger.click();
      await menu.getByRole("menuitem", { name: "账号", exact: true }).click();
      assert.equal(await passwordField.inputValue(), "");
      assert.match(await accountSummary.textContent(), /已选 0 个账号/);
      await tagTab.click();
      assert.equal(await tagField.inputValue(), "");
      assert.match(await accountSummary.textContent(), /已选 0 个账号/);
      await closeDialog();
    });

    await context.test("bulk account deletion confirms the exact selection", async () => {
      const trigger = page.locator(".topbar").getByRole("button", { name: "批量管理", exact: true });
      await trigger.click();
      await page.getByRole("menuitem", { name: "账号", exact: true }).click();
      const selector = page.getByRole("dialog", { name: "批量管理账号", exact: true });
      const tabs = selector.getByRole("tablist", { name: "账号操作", exact: true });
      const passwordTab = tabs.getByRole("tab", { name: "修改密码", exact: true });
      const deleteTab = tabs.getByRole("tab", { name: "删除账号", exact: true });
      const passwordDraft = selector.getByLabel("批量改密新密码", { exact: true });
      await passwordDraft.fill("Draft-After-Delete-789!");
      await selector.getByRole("button", { name: "选择设备或账号", exact: true }).click();
      const passwordCascade = page.getByRole("dialog", { name: "级联选择改密目标", exact: true });
      await passwordCascade.getByRole("checkbox", { name: "全选当前结果", exact: true }).click();
      await passwordCascade.getByRole("button", { name: "完成选择", exact: true }).click();
      await deleteTab.click();
      assert.equal(await selector.getByRole("button", { name: "预览删除", exact: true }).isEnabled(), false);
      assert.equal(await selector.locator(".bulk-password-form .bulk-cascade-control").count(), 1);
      assert.equal(await selector.getByRole("status").count(), 1);
      assert.equal(await selector.getByRole("button", { name: "清空已选", exact: true }).count(), 1);
      assert.equal(await selector.getByRole("textbox", { name: "批量改密新密码", exact: true }).count(), 0);
      await selector.getByRole("button", { name: "选择设备或账号", exact: true }).click();
      const cascade = page.getByRole("dialog", { name: "级联选择删除目标", exact: true });
      await cascade.getByRole("textbox", { name: "搜索设备或账号", exact: true }).fill("demo-admin");
      await cascade.getByRole("checkbox", { name: /级联选择 .* 的 demo-admin/ }).click();
      await cascade.getByRole("button", { name: "完成选择", exact: true }).click();
      await passwordTab.click();
      assert.match(await selector.getByRole("status").textContent(), /已选 2 个账号/);
      await deleteTab.click();
      assert.match(await selector.getByRole("status").textContent(), /已选 1 个账号/);
      await selector.getByRole("button", { name: "预览删除", exact: true }).click();
      const confirmation = page.getByRole("dialog", { name: "批量删除账号", exact: true });
      const impact = confirmation.getByRole("list", { name: "删除影响范围" });
      await impact.getByText("当前密码", { exact: true }).waitFor();
      await impact.getByText("密码历史记录", { exact: true }).waitFor();
      await confirmation.locator(".confirmation-target").getByText("1 个账号", { exact: true }).waitFor();
      await confirmation.getByRole("button", { name: "删除账号", exact: true }).click();
      await confirmation.waitFor({ state: "hidden" });
      assert.match(await selector.getByRole("status").textContent(), /已选 0 个账号/);
      await passwordTab.click();
      assert.equal(await passwordDraft.inputValue(), "Draft-After-Delete-789!");
      assert.match(await selector.getByRole("status").textContent(), /已选 1 个账号/);
      await closeDialog();
      assert.equal(await page.getByRole("checkbox", { name: "选择账号 demo-admin", exact: true }).count(), 0);
      assert.equal(await page.getByRole("checkbox", { name: "选择账号 demo-reader", exact: true }).count(), 1);
    });

    await context.test("extra selected devices fold into one accessible list at minimum window size", async () => {
      await page.setViewportSize({ width: 906, height: 720 });
      const longNames = ["甲", "乙"].map(suffix => `测试设备${suffix} · ${"备份节点".repeat(18)}`);
      for (const name of longNames) {
        await page.locator(".item-list").getByRole("button", { name: "新增设备", exact: true }).click();
        await dialog().getByRole("textbox", { name: "设备名称", exact: true }).fill(name);
        await dialog().getByRole("button", { name: "新增设备", exact: true }).click();
        await dialog().waitFor({ state: "hidden" });
      }
      await page.locator(".topbar").getByRole("button", { name: "批量管理", exact: true }).click();
      await page.getByRole("menuitem", { name: "设备", exact: true }).click();
      const manager = page.getByRole("dialog", { name: "批量管理设备", exact: true });
      const selector = manager.getByRole("button", { name: "选择设备", exact: true });
      const picker = page.getByRole("dialog", { name: "批量选择设备", exact: true });
      await selector.press("Enter");
      for (const name of longNames) {
        const row = picker.getByRole("checkbox", { name: `选择设备 ${name} · 服务器`, exact: true });
        await row.waitFor();
        assert.equal(await row.locator("small").textContent(), "服务器");
      }
      await picker.getByRole("checkbox", { name: "全选当前结果", exact: true }).click();
      await picker.getByRole("button", { name: "完成选择", exact: true }).click();
      await picker.waitFor({ state: "hidden" });
      const overflow = manager.getByRole("button", { name: /^显示其余 \d+ 枚已选标签$/ });
      await overflow.waitFor();
      const visibleTags = manager.locator(".bulk-selection-tags .bulk-selection-locate");
      const visibleNames = await visibleTags.allTextContents();
      const hiddenNames = ["家庭 NAS · 主存储", ...longNames].filter(name => !visibleNames.includes(name));
      assert.ok(visibleNames.length > 0 && hiddenNames.length > 0);
      assert.equal(await overflow.innerText(), `+${hiddenNames.length}`);
      assert.equal(await selector.evaluate(element => element.parentElement.getBoundingClientRect().height), 40);
      await capture("bulk-device-tags-overflow");
      await overflow.press("Enter");
      const details = page.getByRole("region", { name: "其余已选标签", exact: true });
      await details.waitFor();
      assert.deepEqual((await details.getByRole("button", { name: /^定位 / }).allTextContents()).sort(), [...hiddenNames].sort());
      await capture("bulk-device-tags-hidden-list");
      const hiddenRemove = details.getByRole("button", { name: `移除 ${hiddenNames[0]}`, exact: true });
      await hiddenRemove.press("Space");
      await hiddenRemove.waitFor({ state: "hidden" });
      await page.waitForFunction(() => Boolean(document.activeElement?.closest(".bulk-overflow-details")));
      await manager.getByRole("heading", { name: "批量管理设备", exact: true }).click();
      await details.waitFor({ state: "hidden" });
      assert.equal(await manager.getByRole("status").textContent(), "已选 2 台设备");
      assert.equal(await page.locator(".item-row").count(), 3);
      await closeDialog();
    });
    await context.test("device picker disambiguates identical names with type subtitles", async () => {
      await page.locator(".sidebar").getByRole("button", { name: "新增设备类型", exact: true }).click();
      await dialog().getByRole("textbox", { name: "类型名称", exact: true }).fill("测试存储");
      await dialog().getByRole("button", { name: "保存类型", exact: true }).click();
      await page.locator(".detail-empty-state").getByRole("button", { name: "新增设备", exact: true }).click();
      await dialog().getByRole("textbox", { name: "设备名称", exact: true }).fill("家庭 NAS · 主存储");
      await dialog().getByRole("button", { name: "新增设备", exact: true }).click();
      await dialog().waitFor({ state: "hidden" });
      await page.locator(".topbar").getByRole("button", { name: "批量管理", exact: true }).click();
      await page.getByRole("menuitem", { name: "设备", exact: true }).click();
      const manager = page.getByRole("dialog", { name: "批量管理设备", exact: true });
      await manager.getByRole("tab", { name: "删除设备", exact: true }).click();
      await manager.getByRole("button", { name: "选择设备", exact: true }).press("Enter");
      const picker = page.getByRole("dialog", { name: "批量选择设备", exact: true });
      await picker.getByRole("textbox", { name: "搜索设备", exact: true }).fill("家庭 NAS");
      for (const type of ["服务器", "测试存储"]) {
        const row = picker.getByRole("checkbox", { name: `选择设备 家庭 NAS · 主存储 · ${type}`, exact: true });
        assert.equal(await row.locator("strong").textContent(), "家庭 NAS · 主存储");
        assert.equal(await row.locator("small").textContent(), type);
      }
      await picker.getByRole("button", { name: "完成选择", exact: true }).click();
      await picker.waitFor({ state: "hidden" });
      await closeDialog();
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});


test("device arrows keep keyboard focus, selection and scroll position together", { timeout: 60000 }, async context => {
  const require = createRequire(import.meta.url);
  let chromium;
  try {
    chromium = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright")).chromium;
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error;
    context.skip("Playwright unavailable; set PLAYWRIGHT_MODULE_PATH");
    return;
  }
  const cacheDir = await mkdtemp(join(tmpdir(), "psd-device-navigation-"));
  const server = await createServer({
    cacheDir,
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    plugins: [{
      name: "seed-device-navigation-fixture",
      enforce: "pre",
      transform(source, id) {
        if (!id.endsWith("/src/lib/vault-content-store.ts")) return;
        const emptyStore = "let content: string | null = null;";
        assert.ok(source.includes(emptyStore));
        return 'import { createStressState } from "/tests/helpers/stress-fixture.mjs";\n'
          + source.replace(emptyStore, "let content: string | null = JSON.stringify(createStressState(40));");
      },
    }],
  });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 906, height: 720 } });
    page.setDefaultTimeout(8000);
    await page.goto(server.resolvedUrls.local[0]);
    const list = page.locator(".list-scroll");
    const rows = list.locator(".item-row");
    const first = rows.first();
    const last = rows.last();
    await rows.nth(39).waitFor();
    await first.click();
    const hasFocus = locator => locator.evaluate(element => document.activeElement === element);
    const isWithinList = locator => locator.evaluate(element => {
      const listBox = element.parentElement.getBoundingClientRect();
      const rowBox = element.getBoundingClientRect();
      return rowBox.top >= listBox.top && rowBox.bottom <= listBox.bottom;
    });
    assert.equal(await isWithinList(last), false);
    await page.keyboard.press("ArrowUp");
    assert.equal(await last.getAttribute("aria-current"), "true");
    assert.equal(await hasFocus(last), true);

    assert.equal(await isWithinList(last), true);
    await page.keyboard.press("Enter");
    assert.equal(await last.getAttribute("aria-current"), "true");
    await page.keyboard.press("ArrowDown");
    assert.equal(await first.getAttribute("aria-current"), "true");
    assert.equal(await hasFocus(first), true);
    assert.equal(await isWithinList(first), true);

    const toolbarButton = page.getByRole("button", { name: "设备排序", exact: true });
    await toolbarButton.focus();
    await page.keyboard.press("ArrowDown");
    assert.equal(await first.getAttribute("aria-current"), "true");
    assert.equal(await hasFocus(toolbarButton), true);

    await toolbarButton.evaluate(element => element.blur());
    await page.keyboard.press("ArrowUp");
    assert.equal(await last.getAttribute("aria-current"), "true");
    assert.equal(await hasFocus(last), true);

    await first.focus();
    await page.keyboard.press("ArrowDown");
    const second = rows.nth(1);
    assert.equal(await second.getAttribute("aria-current"), "true");
    assert.equal(await hasFocus(second), true);
  } finally {
    await browser?.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
