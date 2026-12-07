import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

const require = createRequire(import.meta.url);

function resolveChromium() {
  const bundledPath = join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright");
  const candidates = process.env.PLAYWRIGHT_MODULE_PATH ? [process.env.PLAYWRIGHT_MODULE_PATH] : ["playwright", bundledPath];
  for (const candidate of candidates) {
    let resolved;
    try {
      resolved = require.resolve(candidate);
    } catch (error) {
      if (error.code !== "MODULE_NOT_FOUND" || process.env.PLAYWRIGHT_MODULE_PATH) throw error;
      continue;
    }
    const launcher = require(resolved).chromium;
    if (process.env.PLAYWRIGHT_CHANNEL || existsSync(launcher.executablePath())) return launcher;
    if (process.env.PLAYWRIGHT_MODULE_PATH) throw new Error("Chromium executable is missing: " + launcher.executablePath());
  }
  return null;
}

const chromium = process.env.SETTINGS_SWITCH_SKIP_BROWSER === "1" ? null : resolveChromium();
const browserTest = (name, callback) => test(name, { skip: !chromium }, callback);
const entryId = "virtual:settings-switch-test";
const entrySource = `
  import { createClassComponent } from "svelte/legacy";
  import SettingsDialog from "/src/components/dialogs/SettingsDialog.svelte";
  import "/src/styles/tokens.css";
  import "/src/styles/themes.css";

  let view = {
    activeSection: "interface", theme: "system",
    startOnBoot: false,
    autostartAvailable: true, autostartUpdating: false, startupLock: false,
    autoLockMinutes: 0,
    version: "0.1.28", environmentStatus: "preview", storageMode: null,
    operatingSystem: "", applicationArch: "", installationPath: "", appDataPath: "",
  };
  const calls = [];
  let resolveStartup;
  const update = (patch) => {
    view = { ...view, ...patch };
    dialog.$set({ view });
  };
  const setter = (name, field) => (value) => {
    calls.push([name, value]);
    update({ [field]: value });
  };
  const actions = {
    setSection: (activeSection) => update({ activeSection }),
    setTheme: setter("theme", "theme"),
    openVaultPasswordDialog: (mode) => calls.push(["passwordDialog", mode]),
    lockNow: () => calls.push(["lock"]),
    openEncryptedBackup: (mode) => calls.push(["backup", mode]),
    openSnapshotsDialog: () => calls.push(["snapshots"]),
    openExportConfigDialog: () => calls.push(["export"]),
    chooseConfigFile: () => calls.push(["import"]),
    setStartOnBoot: setter("autostart", "startOnBoot"),
    setAutoLockMinutes: setter("lockMinutes", "autoLockMinutes"),
    setAutoLockEnabled: (enabled) => {
      calls.push(["autoLock", enabled]);
      update({ autoLockMinutes: enabled ? 5 : 0 });
    },
    setStartupLock: async (value) => {
      calls.push(["startup", value]);
      const accepted = await new Promise((resolve) => { resolveStartup = resolve; });
      if (accepted) update({ startupLock: value });
    },
    reset: () => {},
    openStoragePath: (kind) => calls.push(["openPath", kind]),
    copyStoragePath: (kind) => calls.push(["copyPath", kind]),
  };
  const dialog = createClassComponent({
    component: SettingsDialog, target: document.body, props: { view, actions, close: () => {} },
  });
  window.fixture = { update, calls, finishStartup: (accepted) => resolveStartup(accepted) };
`;

let server;
let browser;
let page;

before(async () => {
  server = await createServer({
    configFile: false,
    plugins: [svelte(), {
      name: "settings-switch-test",
      resolveId: (id) => id === entryId ? `\0${entryId}` : undefined,
      load: (id) => id === `\0${entryId}` ? entrySource : undefined,
      configureServer(instance) {
        instance.middlewares.use("/settings-switch-test", (_request, response) => {
          response.setHeader("Content-Type", "text/html");
          response.end(`<html><head><style>* { box-sizing: border-box; }</style></head><body><script type="module" src="/@id/${entryId}"></script></body></html>`);
        });
      },
    }],
    ssr: { noExternal: ["bits-ui", "svelte-toolbelt", "runed", "svelte", "@tabler/icons-svelte"] },
    server: { host: "127.0.0.1", port: 0 },
  });
  await server.listen();
  if (!chromium) return;
  browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
  page = await browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: "light" });
});

after(async () => {
  await browser?.close();
  await server?.close();
});

async function resetPage() {
  await page.goto(`${server.resolvedUrls.local[0]}settings-switch-test`);
  await page.waitForFunction(() => Boolean(window.fixture));
}

browserTest("environment reports real mode, architecture and unavailable states", async () => {
  await resetPage();
  await update({ activeSection: "about" });
  assert.equal(await page.getByRole("navigation", { name: "设置分类" }).getByRole("button", { name: "运行环境", exact: true }).count(), 0);
  assert.equal(await page.getByText("Psd Manager", { exact: true }).count(), 1);
  assert.equal(await page.getByText("应用标识", { exact: true }).count(), 0);
  assert.equal(await page.getByText("应用名称", { exact: true }).count(), 0);
  assert.equal(await page.getByText("浏览器预览", { exact: true }).count(), 1);
  for (const state of ["preview", "loading", "failed"]) {
    await update({ environmentStatus: state });
    assert.equal(await page.locator(".settings-path-button:enabled").count(), 0);
    if (state !== "preview") {
      const label = state === "loading" ? "读取中" : "获取失败";
      assert.equal((await page.locator(".settings-about-list dd").allTextContents()).filter(text => text.startsWith(label)).length, 5);
    }
  }
  for (const [storageMode, applicationArch, expected] of [["installed", "x86_64", "x64"], ["portable", "aarch64", "ARM64"]]) {
    await update({ environmentStatus: "ready", storageMode, applicationArch, operatingSystem: "macos", installationPath: "/Applications/Psd Manager.app", appDataPath: "/Users/demo/" + "long-path/".repeat(25) });
    assert.ok((await page.locator(".settings-about-list dd").allTextContents()).some(text => text.startsWith(expected)));
    assert.equal(await page.getByText(storageMode === "portable" ? "桌面应用 · 免安装版" : "桌面应用 · 安装版", { exact: true }).count(), 1);
    await page.getByRole("button", { name: "复制数据目录", exact: true }).click();
    await page.getByRole("button", { name: "打开程序位置", exact: true }).click();
  }
  assert.deepEqual(await page.evaluate(() => window.fixture.calls), [["copyPath", "app-data"], ["openPath", "installation"], ["copyPath", "app-data"], ["openPath", "installation"]]);
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
    await page.setViewportSize({ width: 906, height: 720 });
    assert.equal(await page.locator(".settings-path-value").evaluateAll(elements => elements.every(element => element.scrollWidth <= element.clientWidth + 1)), true);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
});

async function update(patch) {
  await page.evaluate((value) => window.fixture.update(value), patch);
}

async function clickDisabledLabel(checkbox) {
  const bounds = await checkbox.locator("xpath=ancestor::label").locator("strong").boundingBox();
  assert.ok(bounds);
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
}

browserTest("settings action rows preserve visibility and activate once by mouse and keyboard", async () => {
  await resetPage();
  await update({ activeSection: "security", startupLock: false });
  assert.equal(await page.locator(".settings-action-row").count(), 0);
  await update({ startupLock: true });
  assert.equal(await page.locator(".settings-action-row").count(), 3);
  assert.equal(await page.getByRole("button", { name: "立即锁定", exact: true }).locator('svg.tabler-icon-lock[aria-hidden="true"]').count(), 1);

  await update({ activeSection: "data" });
  const backup = page.getByRole("group", { name: "加密备份", exact: true });
  const unavailable = await backup.getAttribute("aria-describedby");
  assert.equal(await page.locator(`[id="${unavailable}"]`).textContent(), "仅桌面版支持加密备份");
  assert.equal(await backup.getByRole("button", { name: "创建加密备份", exact: true }).isDisabled(), true);
  assert.equal(await backup.getByRole("button", { name: "从加密备份恢复", exact: true }).isDisabled(), true);
  await update({ environmentStatus: "ready" });
  assert.equal(await backup.getAttribute("aria-describedby"), null);
  const entries = [
    ["data", "创建加密备份", ["backup", "create"]],
    ["data", "从加密备份恢复", ["backup", "restore"]],
    ["security", "修改启动密码", ["passwordDialog", "change"]],
    ["security", "立即锁定", ["lock"]],
    ["security", "关闭启动密码", ["passwordDialog", "disable"]],
    ["data", "数据快照", ["snapshots"]],
    ["data", "导出配置", ["export"]],
    ["data", "导入配置", ["import"]],
  ];
  const expected = [];
  for (const [section, label, call] of entries) {
    await update({ activeSection: section });
    const button = page.getByRole("button", { name: label, exact: true });
    assert.equal(await button.getAttribute("type"), "button");
    assert.equal(await button.locator("svg").count(), 1);
    await button.click();
    expected.push(call);
    assert.deepEqual(await page.evaluate(() => window.fixture.calls), expected);
    await button.press("Enter");
    expected.push(call);
    assert.deepEqual(await page.evaluate(() => window.fixture.calls), expected);
    await button.press("Space");
    expected.push(call);
    assert.deepEqual(await page.evaluate(() => window.fixture.calls), expected);
  }
});

browserTest("auto-lock time uses the shared stepper with an editable value and bounded steps", async () => {
  await resetPage();
  await update({ activeSection: "security", startupLock: true, autoLockMinutes: 15 });
  const stepper = page.getByRole("group", { name: "锁定时间（分钟）", exact: true });
  const input = stepper.getByRole("spinbutton", { name: "锁定时间（分钟）" });
  const decrease = stepper.getByRole("button", { name: /^减少/ });
  const increase = stepper.getByRole("button", { name: /^增加/ });
  const calls = () => page.evaluate(() => window.fixture.calls);
  await page.locator(".settings-auto-lock-config label").click();
  assert.equal(await input.evaluate(element => element === document.activeElement), true);
  await increase.click();
  await decrease.press("Space");
  assert.deepEqual(await calls(), [["lockMinutes", 16], ["lockMinutes", 15]]);

  await input.fill("10081");
  assert.equal((await calls()).length, 2);
  await input.press("Enter");
  assert.equal(await input.inputValue(), "10080");
  assert.equal(await increase.isDisabled(), true);
  await input.fill("");
  await input.press("Tab");
  assert.equal(await input.inputValue(), "1");
  assert.equal(await decrease.isDisabled(), true);
  assert.deepEqual((await calls()).slice(2), [["lockMinutes", 10080], ["lockMinutes", 1]]);

  await input.fill("0");
  await input.press("Enter");
  assert.equal(await input.inputValue(), "1");
  assert.equal((await calls()).length, 4);
  await input.fill("10080");
  await input.press("Enter");
  try {
    for (const viewport of [{ width: 906, height: 720 }, { width: 400, height: 720 }]) {
      await page.setViewportSize(viewport);
      const { height, fits, alignment } = await stepper.evaluate(element => {
        const outer = element.getBoundingClientRect();
        const row = element.parentElement.getBoundingClientRect();
        return { height: outer.height, fits: outer.left >= row.left && outer.right <= row.right,
          alignment: getComputedStyle(element.querySelector("input")).textAlign };
      });
      assert.deepEqual({ height, fits, alignment }, { height: 34, fits: true, alignment: "center" });
    }
  } finally {
    await page.setViewportSize({ width: 1280, height: 800 });
  }
  await update({ autoLockMinutes: 0 });
  assert.equal(await stepper.count(), 0);
});

browserTest("theme segmented group keeps single actions and pressed state", async () => {
  await resetPage();
  const theme = page.getByRole("radiogroup", { name: "主题" });
  const dark = theme.getByRole("radio", { name: "深色" });
  assert.equal(await dark.getAttribute("aria-checked"), "false");
  await dark.click();
  assert.equal(await dark.getAttribute("aria-checked"), "true");
  const light = theme.getByRole("radio", { name: "浅色" });
  await light.focus();
  await page.keyboard.press("Enter");
  assert.equal(await light.getAttribute("aria-checked"), "true");
  assert.deepEqual(await page.evaluate(() => window.fixture.calls), [["theme", "dark"], ["theme", "light"]]);
});

browserTest("segmented radio selection cannot be cleared and arrow navigation selects once", async () => {
  await resetPage();
  const theme = page.getByRole("radiogroup", { name: "主题" });
  const dark = theme.getByRole("radio", { name: "深色" });
  const light = theme.getByRole("radio", { name: "浅色" });
  await dark.click();
  await dark.click();
  assert.equal(await dark.isChecked(), true);
  assert.equal(await light.isChecked(), false);
  assert.deepEqual(await page.evaluate(() => window.fixture.calls), [["theme", "dark"]]);
  await dark.press("ArrowLeft");
  assert.equal(await light.evaluate(element => element === document.activeElement), true);
  assert.equal(await light.isChecked(), true);
  await light.press("Enter");
  assert.equal(await light.isChecked(), true);
  assert.deepEqual(await page.evaluate(() => window.fixture.calls), [["theme", "dark"], ["theme", "light"]]);
});

test("server rendering keeps switch accessibility and disabled state", async () => {
  const SettingsSwitch = (await server.ssrLoadModule("/src/components/settings/SettingsSwitch.svelte")).default;
  const { render } = await server.ssrLoadModule("svelte/server");
  const html = render(SettingsSwitch, {
    props: { label: "测试开关", description: "不可用说明", checked: true, disabled: true, muted: true, onChange: () => {} },
  }).body;
  assert.match(html, /<label class="[^"]*settings-switch-row-disabled/);
  assert.match(html, /role="switch"/);
  assert.match(html, /aria-checked="true"/);
  assert.match(html, /aria-label="测试开关"/);
  assert.match(html, /<button[^>]*disabled=""/);
  assert.match(html, /<small[^>]*>不可用说明<\/small>/);
  const descriptionId = html.match(/<small[^>]*id="([^"]+)"/)?.[1];
  assert.ok(descriptionId);
  assert.ok(html.includes(`aria-describedby="${descriptionId}"`));
  assert.match(html, /class="settings-switch-thumb[^"]*"[^>]*aria-hidden="true"/);
});

browserTest("settings navigation excludes workspace and generator sections", async () => {
  await resetPage();
  const navigation = page.locator(".settings-nav");
  assert.deepEqual((await navigation.locator("button").allTextContents()).map((label) => label.trim()), ["通用", "数据", "安全", "关于"]);
  for (const label of ["工作区", "密码生成器"]) {
    assert.equal(await navigation.getByRole("button", { name: label, exact: true }).count(), 0);
  }
  for (const label of ["数据", "安全", "关于", "通用"]) {
    await navigation.getByRole("button", { name: label, exact: true }).click();
    assert.equal(await page.getByRole("region", { name: label, exact: true }).count(), 1);
    assert.equal(await navigation.getByRole("button", { name: label, exact: true }).getAttribute("aria-current"), "true");
  }
  await page.setViewportSize({ width: 400, height: 800 });
  assert.ok((await navigation.boundingBox()).height <= 60, "horizontal navigation fits one row");
  for (const label of ["通用", "数据", "安全", "关于"]) {
    const button = navigation.getByRole("button", { name: label, exact: true });
    assert.equal(await button.getByText(label, { exact: true }).isVisible(), true);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
});

browserTest("interface settings expose no font-size controls", async () => {
  await resetPage();
  assert.equal(await page.getByRole("group", { name: "正文字号", exact: true }).count(), 0);
  for (const label of ["减小字号", "增大字号", "正文字号，单位像素"]) {
    assert.equal(await page.getByLabel(label, { exact: true }).count(), 0);
  }
  assert.equal(await page.locator(".settings-font-size-control").count(), 0);
});

browserTest("background mode is fixed without a settings switch", async () => {
  await resetPage();
  assert.equal(await page.getByRole("switch", { name: "低内存后台运行", exact: true }).count(), 0);
});

browserTest("Tooltip visibility setting is removed", async () => {
  await resetPage();
  assert.equal(await page.getByRole("switch", { name: "显示 Tooltip", exact: true }).count(), 0);
});

browserTest("interface density controls are removed", async () => {
  await resetPage();
  assert.equal(await page.getByRole("radiogroup", { name: "界面密度", exact: true }).count(), 0);
  assert.equal(await page.getByRole("radio", { name: "紧凑", exact: true }).count(), 0);
});

browserTest("ordinary switches dispatch one boolean action per label click", async () => {
  await resetPage();
  for (const [section, label, action] of [
    ["interface", "登录后在托盘启动", "autostart"],
    ["security", "闲置自动锁定", "autoLock"],
  ]) {
    await update({ activeSection: section, startupLock: true });
    const checkbox = page.getByRole("switch", { name: label, exact: true });
    await checkbox.locator("xpath=ancestor::label").locator("strong").click();
    assert.equal(await checkbox.isChecked(), true, label);
    assert.deepEqual(await page.evaluate((name) => window.fixture.calls.filter(([key]) => key === name), action), [[action, true]]);
    await checkbox.locator("xpath=ancestor::label").locator("strong").click();
    assert.equal(await checkbox.isChecked(), false, label);
    assert.deepEqual(await page.evaluate((name) => window.fixture.calls.filter(([key]) => key === name), action), [[action, true], [action, false]]);
  }
});

browserTest("disabled autostart and auto-lock preserve disabled presentation and block actions", async () => {
  await resetPage();
  const autostart = page.getByRole("switch", { name: "登录后在托盘启动", exact: true });
  await update({ autostartAvailable: false });
  assert.equal(await autostart.isDisabled(), true);
  const autostartExplanation = await autostart.getAttribute("aria-describedby");
  assert.equal(await page.locator(`[id="${autostartExplanation}"]`).textContent(), "仅桌面版支持");
  assert.equal(await autostart.locator("xpath=ancestor::label").evaluate((label) => getComputedStyle(label).opacity), "0.62");
  await clickDisabledLabel(autostart);
  await update({ autostartAvailable: true, autostartUpdating: true });
  assert.equal(await autostart.isDisabled(), true);
  assert.equal(await autostart.locator("xpath=ancestor::label").evaluate((label) => getComputedStyle(label).opacity), "1");
  await clickDisabledLabel(autostart);
  await update({ activeSection: "security" });
  const autoLock = page.getByRole("switch", { name: "闲置自动锁定", exact: true });
  assert.equal(await autoLock.isDisabled(), true);
  const autoLockExplanation = await autoLock.getAttribute("aria-describedby");
  assert.equal(await page.locator(`[id="${autoLockExplanation}"]`).textContent(), "需先启用启动密码");
  await clickDisabledLabel(autoLock);
  assert.deepEqual(await page.evaluate(() => window.fixture.calls), []);
});

browserTest("startup lock waits for approval, survives cancellation, and dispatches once by pointer or keyboard", async () => {
  await resetPage();
  await update({ activeSection: "security" });
  const checkbox = page.getByRole("switch", { name: "启动时要求密码", exact: true });
  await checkbox.locator("xpath=ancestor::label").locator("strong").click();
  assert.equal(await checkbox.isChecked(), false);
  await page.evaluate(() => window.fixture.finishStartup(false));
  assert.equal(await checkbox.isChecked(), false);
  await checkbox.focus();
  await checkbox.press("Space");
  assert.equal(await checkbox.isChecked(), false);
  await page.evaluate(() => window.fixture.finishStartup(true));
  await page.waitForFunction(() => document.querySelector('[aria-label="启动时要求密码"]').getAttribute("aria-checked") === "true");
  await checkbox.click();
  assert.equal(await checkbox.isChecked(), true);
  await page.evaluate(() => window.fixture.finishStartup(true));
  await page.waitForFunction(() => document.querySelector('[aria-label="启动时要求密码"]').getAttribute("aria-checked") === "false");
  assert.deepEqual(await page.evaluate(() => window.fixture.calls), [["startup", true], ["startup", true], ["startup", false]]);
});

browserTest("switch geometry, focus, checked track and responsive row styles remain scoped correctly", async () => {
  await resetPage();
  const checkbox = page.getByRole("switch", { name: "登录后在托盘启动", exact: true });
  await checkbox.focus();
  const contentWidth = await checkbox.evaluate(input => {
    const content = input.closest(".settings-content");
    const style = getComputedStyle(content);
    return content.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  });
  const inspect = () => checkbox.evaluate((input) => {
    const control = input.parentElement;
    const track = input;
    const row = input.closest("label");
    return {
      width: getComputedStyle(control).width,
      height: getComputedStyle(control).height,
      rowWidth: row.getBoundingClientRect().width,
      focus: getComputedStyle(control).outlineWidth,
      focusInside: /0px 0px 0px 2px inset$/.test(getComputedStyle(control).boxShadow),
      border: getComputedStyle(row).borderBottomWidth,
      gap: getComputedStyle(row).gap,
      track: getComputedStyle(track).backgroundColor,
      transform: getComputedStyle(track.firstElementChild).transform,
      hidden: track.firstElementChild.getAttribute("aria-hidden"),
      description: row.querySelector("small")?.textContent ?? null,
    };
  });
  assert.deepEqual(await inspect(), {
    width: "42px", height: "24px", rowWidth: contentWidth, focus: "0px", focusInside: true, border: "1px", gap: "20px",
    track: "rgb(241, 245, 249)",
    transform: "none", hidden: "true", description: null,
  });
  await checkbox.press("Space");
  await page.waitForTimeout(150);
  assert.equal((await inspect()).track, "rgb(25, 118, 210)");
  assert.equal((await inspect()).transform, "matrix(1, 0, 0, 1, 18, 0)");
  await page.setViewportSize({ width: 400, height: 800 });
  assert.equal((await inspect()).gap, "10px");
  assert.ok((await inspect()).rowWidth < contentWidth);
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await page.waitForTimeout(150);
  assert.equal((await inspect()).track, "rgb(168, 199, 237)");
  assert.equal(await checkbox.evaluate(input => getComputedStyle(input.firstElementChild).backgroundColor), "rgb(23, 35, 51)", "checked thumb contrasts with the softened dark track");
  await page.setViewportSize({ width: 1280, height: 800 });
});
