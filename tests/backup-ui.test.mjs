import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createServer } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

const platform = `
  let fixtureBackupCalls: string[] = [];
  let fixtureHoldBackup = false;
  let fixtureReleaseBackup: (() => void) | null = null;
  const fixtureBackupPlatform: typeof backupPlatform = {
    encode: async () => { fixtureBackupCalls.push("encode"); if (fixtureHoldBackup) await new Promise<void>(resolve => fixtureReleaseBackup = resolve); return "fictional-encrypted-file"; },
    decode: async () => { fixtureBackupCalls.push("decode"); return { vault: JSON.stringify(createPersistedVaultState(0)), settings: null }; },
    chooseSave: async () => "/fictional/backup.psdbackup", chooseOpen: async () => "/fictional/backup.psdbackup",
    read: async () => "fictional-encrypted-file", write: async () => { fixtureBackupCalls.push("write"); },
  };
`;
const api = `
  (window as any).backupFixture = {
    arm(hold = false) { fixtureHoldBackup = hold; fixtureBackupCalls = []; settingsActiveSection = "data"; environmentStatus = "ready"; activeDialog = "settings"; },
    release() { fixtureReleaseBackup?.(); },
    lock: () => { vaultLockEnabled = true; return lockVaultNow(); },
    clear: clearSensitiveVaultState,
    read: () => ({ ready: hydrated, view: backupView, calls: fixtureBackupCalls, snapshots: vaultSnapshots.length, dialog: activeDialog }),
  };
`;

test("encrypted backup settings entry, password form, busy guard and explicit restore confirmation", { timeout: 90000 }, async context => {
  const cacheDir = await mkdtemp(join(tmpdir(), "psd-backup-ui-"));
  const server = await createServer({ configFile: false, cacheDir, logLevel: "error", optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [{ name: "backup-isolated-fixture", enforce: "pre", transform(source, id) {
      if (id.split("?")[0].endsWith("/src/App.svelte")) return source
        .replace("  const backupController = createBackupController({", platform + "  const backupController = createBackupController({")
        .replace("available: () => isTauri() && hydrated", "available: () => hydrated")
        .replace("  }, backupPlatform);", "  }, fixtureBackupPlatform);")
        .replace("createVaultSecurityApi(invoke, warning", "createVaultSecurityApi(async (command, args) => { if (command === \"lock_vault\") { fixtureBackupCalls.push(\"lock\"); return undefined as any; } return invoke(command, args); }, warning")
        .replace('if (!isTauri() || vaultLocked || vaultStorageState !== "ready") return;', 'if (vaultLocked || vaultStorageState !== "ready") return;')
        .replace("</script>", api + "</script>");
    } }, svelte()], server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  let browser;
  try {
    await server.listen();
    const require = createRequire(import.meta.url);
    const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 1024, height: 720 } });
    const errors = []; page.on("pageerror", error => errors.push(error.message));
    await page.goto(server.resolvedUrls.local[0]);
    await page.waitForFunction(() => window.backupFixture?.read().ready);
    const read = () => page.evaluate(() => window.backupFixture.read());
    await context.test("settings entry opens a complete backup form and validates before IO", async () => {
      await page.evaluate(() => window.backupFixture.arm(true));
      await page.getByRole("button", { name: "创建加密备份", exact: false }).click();
      const backupPassword = page.getByLabel("备份密码", { exact: true });
      const passwordPolicy = page.locator("#backup-password-policy");
      assert.equal(await backupPassword.getAttribute("aria-describedby"), await passwordPolicy.getAttribute("id"));
      assert.match(await passwordPolicy.innerText(), /8–256.*无法找回/);
      await backupPassword.fill("太短");
      await page.getByLabel("确认备份密码", { exact: true }).fill("太短");
      await page.getByRole("button", { name: "选择位置并创建" }).click();
      await page.getByRole("alert").filter({ hasText: "至少 8" }).waitFor();
      assert.deepEqual((await read()).calls, []);
      const box = await page.getByRole("dialog").boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= 1024);
    });
    await context.test("busy encoding blocks repeat actions, Escape and close; success clears credentials", async () => {
      await page.getByLabel("备份密码", { exact: true }).fill("虚构备份密码123");
      await page.getByLabel("确认备份密码", { exact: true }).fill("虚构备份密码123");
      await page.getByRole("button", { name: "选择位置并创建" }).click();
      await page.waitForFunction(() => window.backupFixture.read().calls.includes("encode"));
      assert.equal(await page.getByRole("button", { name: "关闭弹窗", exact: true }).isDisabled(), true);
      await page.keyboard.press("Escape"); await page.keyboard.press("Control+Enter");
      await page.evaluate(() => window.backupFixture.lock());
      assert.equal((await read()).dialog, "backup"); assert.deepEqual((await read()).calls, ["encode"]);
      await page.evaluate(() => window.backupFixture.release());
      await page.getByText("加密备份已保存。", { exact: false }).waitFor();
      assert.deepEqual((await read()).calls, ["encode", "write"]);
      assert.equal(await page.getByLabel("备份密码", { exact: true }).count(), 0);
      await page.getByRole("button", { name: "完成", exact: true }).click();
      assert.equal((await read()).dialog, "settings");
    });
    await context.test("restore previews counts and mutates only after explicit confirmation", async () => {
      await page.getByRole("button", { name: "从加密备份恢复", exact: false }).click();
      await page.getByText("已选择：backup.psdbackup", { exact: true }).waitFor();
      await page.getByLabel("备份密码", { exact: true }).fill("虚构备份密码123");
      await page.getByRole("button", { name: "解密并预览" }).click();
      await page.getByRole("button", { name: "确认替换并恢复" }).waitFor();
      assert.equal((await read()).snapshots, 0);
      assert.match(await page.locator(".backup-warning").innerText(), /将替换.*超过 10 份/);
      assert.equal(await page.getByLabel("备份密码", { exact: true }).count(), 0);
      await page.getByRole("button", { name: "确认替换并恢复" }).click();
      await page.getByText("资产库已恢复；", { exact: false }).waitFor();
      assert.equal((await read()).snapshots, 1);
      await page.evaluate(() => window.backupFixture.lock());
      assert.ok((await read()).calls.includes("lock"));
      assert.equal((await read()).view.mode, null);
      assert.equal(await page.getByRole("dialog").count(), 0);
    });
    assert.deepEqual(errors, []);
  } finally { await browser?.close(); await server.close(); await rm(cacheDir, { recursive: true, force: true }); }
});
