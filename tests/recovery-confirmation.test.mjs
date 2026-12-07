import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

const cases = [
  { name: "dialog", path: "/src/components/dialogs/VaultPasswordDialog.svelte", key: "recoveryKey", acknowledged: "recoveryAcknowledged", finish: "finishRecoverySetup", label: "完成" },
  { name: "lock", path: "/src/components/VaultLockScreen.svelte", key: "recoveryResultFile", acknowledged: "recoveryResultAcknowledged", finish: "finishRecovery", label: "进入应用" },
];
const cacheDir = await mkdtemp(join(tmpdir(), "psd-recovery-confirmation-"));
const fixtureKey = "fictional-recovery-file-never-display";
const entryId = "virtual:recovery-confirmation-test";
const source = `
  import { createClassComponent } from "svelte/legacy";
  import VaultPasswordDialog from "/src/components/dialogs/VaultPasswordDialog.svelte";
  import VaultLockScreen from "/src/components/VaultLockScreen.svelte";
  import "/src/styles/tokens.css";
  import "/src/styles/themes.css";
  import "/src/styles/dialogs.css";
  const locked = new URLSearchParams(location.search).get("view") === "lock";
  const calls = [];
  const instance = createClassComponent({
    component: locked ? VaultLockScreen : VaultPasswordDialog,
    target: document.getElementById("fixture"),
    props: {
      [locked ? "recoveryResultFile" : "recoveryKey"]: "fictional-recovery-file-never-display",
      [locked ? "recoveryResultAcknowledged" : "recoveryAcknowledged"]: false,
      recoveryFileSaved: false, recoveryFileBusy: false, recoveryFileName: "", recoveryFileError: "",
      saveRecoveryFile: () => calls.push("save"),
      finishRecoverySetup: () => calls.push("complete"), finishRecovery: () => calls.push("complete"),
      close: () => {}, save: () => {}, unlock: () => {}, recover: () => calls.push("recover"), chooseRecoveryFile: () => calls.push("choose-file"),
    },
  });
  window.fixture = { calls, update: (patch) => instance.$set(patch) };
`;
let server;
let render;
const components = new Map();

before(async () => {
  server = await createServer({
    configFile: false,
    cacheDir,
    appType: "custom",
    ssr: { noExternal: ["svelte", "@tabler/icons-svelte"] },
    server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
    plugins: [svelte(), {
      name: "recovery-confirmation-test",
      resolveId: id => id === entryId ? entryId : undefined,
      load: id => id === entryId ? source : undefined,
      configureServer(instance) {
        instance.middlewares.use("/recovery-confirmation-test", (_request, response) => {
          response.setHeader("Content-Type", "text/html; charset=utf-8");
          response.end('<div id="fixture"></div><script type="module" src="/@id/virtual:recovery-confirmation-test"></script>');
        });
      },
    }],
  });
  await server.listen();
  ({ render } = await server.ssrLoadModule("svelte/server"));
  for (const entry of cases) components.set(entry.name, (await server.ssrLoadModule(entry.path)).default);
});

after(async () => {
  await server?.close();
  await rm(cacheDir, { recursive: true, force: true });
});

function htmlFor(entry, props = {}) {
  const unexpected = () => { throw new Error("render must not invoke actions"); };
  return render(components.get(entry.name), { props: {
    [entry.key]: fixtureKey,
    saveRecoveryFile: unexpected, [entry.finish]: unexpected,
    close: unexpected, save: unexpected, unlock: unexpected, recover: unexpected, chooseRecoveryFile: unexpected,
    ...props,
  } }).body;
}

for (const entry of cases) {
  test(`${entry.name}: confirmation and completion require a saved file; recovery content is never rendered`, () => {
    const html = htmlFor(entry);
    assert.match(html, /<button\b(?=[^>]*role="checkbox")(?=[^>]*\bdisabled)[^>]*>/);
    assert.match(html, new RegExp('disabled[^>]*>' + entry.label));
    assert.doesNotMatch(html, new RegExp(fixtureKey));
    if (entry.name === "dialog") assert.match(html, /<footer\b[^>]*class="modal-actions recovery-key-actions/);
  });

  test(`${entry.name}: saved acknowledgement enables the original complete action and displays escaped file status`, () => {
    const html = htmlFor(entry, { recoveryFileSaved: true, [entry.acknowledged]: true, recoveryFileName: "<fixture>.psdm-recovery", recoveryFileError: "<failure>" });
    assert.match(html, /已保存：&lt;fixture>\.psdm-recovery/);
    assert.match(html, /role="alert">&lt;failure>/);
    const complete = (html.match(/<button\b[^>]*>[^<]*<\/button>/g) ?? []).find(button => button.includes(entry.label));
    assert.ok(complete);
    assert.doesNotMatch(complete, /\bdisabled/);
  });

  test(`${entry.name}: saving disables the save action without exposing the recovery key`, () => {
    const html = htmlFor(entry, { recoveryFileBusy: true });
    assert.match(html, /<button[^>]*disabled[^>]*>\s*正在保存…/);
    assert.doesNotMatch(html, new RegExp(fixtureKey));
  });
}

test("both real entry points keep single callbacks, acknowledgement binding and footer ownership", { timeout: 60000 }, async context => {
  const require = createRequire(import.meta.url);
  let chromium;
  try {
    chromium = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright")).chromium;
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error;
    try { chromium = require("playwright").chromium; } catch (missing) {
      if (missing.code !== "MODULE_NOT_FOUND") throw missing;
      context.skip("Playwright is unavailable; native desktop acceptance remains required");
      return;
    }
  }
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    for (const entry of cases) {
      const page = await browser.newPage({ viewport: { width: 1024, height: 720 } });
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.goto(`${server.resolvedUrls.local[0]}recovery-confirmation-test?view=${entry.name}`);
      await page.waitForFunction(() => Boolean(window.fixture));
      const checkbox = page.getByRole("checkbox");
      const complete = page.getByRole("button", { name: entry.label });
      assert.equal(await checkbox.isDisabled(), true);
      assert.equal(await complete.isDisabled(), true);
      await page.getByRole("button", { name: "保存恢复文件", exact: true }).click();
      assert.deepEqual(await page.evaluate(() => window.fixture.calls), ["save"]);
      await page.evaluate(() => window.fixture.update({ recoveryFileBusy: true }));
      assert.equal(await page.getByRole("button", { name: "正在保存…" }).isDisabled(), true);
      await page.evaluate(() => window.fixture.update({ recoveryFileBusy: false, recoveryFileSaved: true, recoveryFileName: "fictional.psdm-recovery" }));
      await checkbox.check();
      assert.equal(await complete.isEnabled(), true);
      await complete.click();
      assert.deepEqual(await page.evaluate(() => window.fixture.calls), ["save", "complete"]);
      if (entry.name === "dialog") assert.equal(await complete.evaluate(button => button.parentElement.tagName), "FOOTER");
      await page.evaluate(() => window.fixture.update({ recoveryFileSaved: false }));
      assert.equal(await complete.isDisabled(), true);
      assert.equal(await checkbox.isDisabled(), true);
      await page.evaluate(() => {
        window.fixture.update({ recoveryFileSaved: true, recoveryFileError: "fictional save failure" });
        document.documentElement.dataset.theme = "dark";
      });
      assert.equal(await page.getByRole("alert").textContent(), "fictional save failure");
      assert.equal(await page.getByText(fixtureKey).count(), 0);
      assert.deepEqual(errors, []);
      if (entry.name === "lock") {
        await page.evaluate(() => window.fixture.update({ recoveryResultFile: "", recoveryFileName: "" }));
        await page.getByRole("button", { name: "使用恢复文件" }).click();
        const picker = page.getByRole("button", { name: "选择恢复文件", exact: true });
        await page.getByRole("heading", { name: "使用恢复文件", exact: true }).waitFor();
        assert.equal(await picker.evaluate(button => document.activeElement === button), true);

        const openManual = page.getByRole("button", { name: "手动输入恢复密钥" });
        await openManual.press("Enter");
        await page.getByRole("heading", { name: "使用恢复密钥", exact: true }).waitFor();
        const minimum = page.getByText("至少 8 个字符", { exact: true });
        assert.equal(await minimum.isVisible(), true);
        assert.equal(await picker.count(), 0);
        const recoveryKey = page.getByRole("textbox", { name: "恢复密钥", exact: true });
        assert.equal(await recoveryKey.evaluate(input => document.activeElement === input), true);

        await recoveryKey.fill("fictional-key");
        const newPassword = page.getByLabel("新主密码", { exact: true });
        assert.equal(await newPassword.getAttribute("aria-describedby"), await minimum.getAttribute("id"));
        const confirmPassword = page.getByLabel("确认新主密码", { exact: true });
        const restore = page.getByRole("button", { name: "恢复并设置新密码" });
        for (const value of ["1234567", "🙂🙂🙂🙂"]) {
          await newPassword.fill(value);
          await confirmPassword.fill(value);
          assert.equal(await restore.isDisabled(), true);
        }
        await newPassword.fill("12345678");
        await confirmPassword.fill("12345679");
        assert.equal(await restore.isDisabled(), true);
        await confirmPassword.fill("12345678");
        await restore.click();
        assert.deepEqual(await page.evaluate(() => window.fixture.calls), ["save", "complete", "recover"]);
        await page.getByRole("button", { name: "返回选择恢复文件" }).press("Enter");
        assert.equal(await picker.evaluate(button => document.activeElement === button), true);
        await page.getByRole("button", { name: "返回主密码解锁" }).press("Enter");
        assert.equal(await page.getByLabel("主密码", { exact: true }).evaluate(input => document.activeElement === input), true);
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
