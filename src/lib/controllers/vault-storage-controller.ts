// 管理资产库的加载、备份恢复、保存队列和退出保护。

import type { StatusReporter } from "../status-presentation";
import { StorageError, normalizeStorageError } from "../storage-error";
import { createMemoryVaultStore, type VaultContentStore } from "../vault-content-store";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { parsePersistedVaultContent, validatePersistedVaultState } from "../persisted-vault";
import type { PersistedVaultState } from "../types";
import { getErrorMessage } from "../utils";

export type VaultStorageState = "loading" | "ready" | "load-error" | "save-error";

export type VaultStorageViewState = {
  state: VaultStorageState;
  error: string;
  canRecoverBackup: boolean;
  hydrated: boolean;
  canExit: boolean;
  exitError: string;
  exiting: boolean;
};

type PendingVaultSave = { generation: number; content: string };
type VaultSaveWaiter = {
  generation: number;
  resolve: () => void;
  reject: (error: Error) => void;
};

type VaultStoragePort = {
  capture(revision: number): PersistedVaultState;
  applyLoaded(state: PersistedVaultState): void;
  clampLayout(): void;
  showStatus: StatusReporter;
  persistAppSettings(): Promise<void>;
  captureWindowBounds(): Promise<void>;
  isLockEnabled(): boolean;
  isLocked(): boolean;
  hasPendingRecoveryFile(): boolean;
  isSecurityOperationBusy?(): boolean;
  lock(): Promise<void>;
  clearSensitiveState(): void;
  writeViewState(state: VaultStorageViewState): void;
};

const BACKUP_RECOVERY_REQUIRED = "BACKUP_RECOVERY_REQUIRED:";

// Browser preview is intentionally session-only. Plaintext localStorage is not a
// security boundary, so the encrypted Tauri store remains the only persistent vault.
const browserPreviewStore = createMemoryVaultStore();
const defaultContentStore: VaultContentStore = {
  get recoverBackup() {
    return isTauri() ? () => invoke<void>("recover_vault_backup") : undefined;
  },
  read: () => isTauri() ? invoke<string | null>("load_secure_vault") : browserPreviewStore.read(),
  write: (content, expectedRevision) => isTauri()
    ? invoke<string>("save_secure_vault", { content, expectedRevision })
    : browserPreviewStore.write(content, expectedRevision),
};

export type VaultWindow = Pick<ReturnType<typeof getCurrentWindow>, "destroy" | "show" | "onCloseRequested">;
export type VaultClosePlatform = {
  currentWindow(): VaultWindow | null;
  listen(event: string, handler: () => void): Promise<() => void>;
  exit(): Promise<void>;
};
const defaultClosePlatform: VaultClosePlatform = {
  currentWindow: () => isTauri() ? getCurrentWindow() : null,
  listen: (event, handler) => listen(event, handler),
  exit: () => invoke<void>("exit_application"),
};

export function createVaultStorageController(port: VaultStoragePort, contentStore: VaultContentStore = defaultContentStore, closePlatform: VaultClosePlatform = defaultClosePlatform) {
  let revision = 0;
  let storageState: VaultStorageState = "loading";
  let storageError = "";
  let backupRecoveryRequired = false;
  let hydrated = false;
  // A later reload must never turn a previously loaded editing session into a
  // disposable startup failure, even though initialize resets hydrated.
  let hasAppliedVaultContent = false;
  let exitError = "";
  let pendingSave: PendingVaultSave | null = null;
  let dirtyContent = "";
  let persistedDataSignature = "";
  let saveGeneration = 0;
  let saveInFlight = false;
  let activeSave: PendingVaultSave | null = null;
  let saveTimer: ReturnType<typeof window.setTimeout> | null = null;
  let dirtyScheduled = false;
  let saveWaiters: VaultSaveWaiter[] = [];
  let closeInProgress = false;
  let exitInProgress = false;
  let removeNativeCloseRequestedListener: (() => void) | null = null;
  let removeNativeWindowCloseRequestedListener: (() => void) | null = null;
  let removeNativeExitRequestedListener: (() => void) | null = null;
  let removeTrayExitListener: (() => void) | null = null;
  let closeProtectionPromise: Promise<void> | null = null;
  let destroyed = false;
  let loadGeneration = 0;

  function publish() {
    port.writeViewState({
      state: storageState,
      error: storageError,
      canRecoverBackup: backupRecoveryRequired,
      hydrated,
      canExit: canExitAfterLoadError() && closePlatform.currentWindow() !== null,
      exitError,
      exiting: exitInProgress,
    });
  }

  function captureContent() {
    return JSON.stringify(port.capture(revision));
  }

  function getDataSignature(content: string) {
    try {
      const parsed = parsePersistedVaultContent(content);
      return JSON.stringify({ ...parsed, revision: 0 });
    } catch {
      return content;
    }
  }

  function updateDirtyContent(content: string) {
    dirtyContent = getDataSignature(content) === persistedDataSignature ? "" : content;
  }

  async function writeContent(content: string) {
    const expectedRevision = revision;
    const parsed = parsePersistedVaultContent(content);
    parsed.revision = expectedRevision;
    const normalizedContent = JSON.stringify(validatePersistedVaultState(parsed));
    const persistedContent = await contentStore.write(normalizedContent, expectedRevision);

    const persisted = parsePersistedVaultContent(persistedContent);
    if (persisted.revision !== expectedRevision + 1) {
      throw new Error("资产库保存后返回了无效版本号");
    }
    revision = persisted.revision;
    return persistedContent;
  }

  async function readContent() {
    return contentStore.read();
  }

  function resolveWaiters(generation: number) {
    const completed = saveWaiters.filter((waiter) => waiter.generation <= generation);
    saveWaiters = saveWaiters.filter((waiter) => waiter.generation > generation);
    completed.forEach((waiter) => waiter.resolve());
  }

  function rejectWaiters(error: Error) {
    const rejected = saveWaiters;
    saveWaiters = [];
    rejected.forEach((waiter) => waiter.reject(error));
  }

  function waitForGeneration(generation: number) {
    return new Promise<void>((resolve, reject) => saveWaiters.push({ generation, resolve, reject }));
  }

  function enqueue(content: string, waitForCompletion = false) {
    const generation = ++saveGeneration;
    pendingSave = { generation, content };
    updateDirtyContent(content);
    const completion = waitForCompletion ? waitForGeneration(generation) : Promise.resolve();
    void flushQueue();
    return completion;
  }

  function readPendingSave() {
    return pendingSave;
  }

  async function flushQueue() {
    if (saveInFlight || !pendingSave || storageState !== "ready") return;
    saveInFlight = true;
    try {
      while (pendingSave) {
        const batch = pendingSave;
        pendingSave = null;
        activeSave = batch;
        try {
          const persistedContent = await writeContent(batch.content);
          persistedDataSignature = getDataSignature(persistedContent);
        } catch (error) {
          const saveError = normalizeStorageError(error);
          const newestUnsaved = pendingSave ?? batch;
          pendingSave = null;
          dirtyContent = newestUnsaved.content;
          storageError = saveError.message;
          storageState = "save-error";
          rejectWaiters(saveError);
          publish();
          return;
        }
        resolveWaiters(batch.generation);
        const nextPendingSave = readPendingSave();
        if (nextPendingSave) updateDirtyContent(nextPendingSave.content);
        else updateDirtyContent(captureContent());
      }
    } finally {
      activeSave = null;
      saveInFlight = false;
    }
  }

  async function persistImmediately() {
    if (storageState !== "ready") throw new Error(storageError || "资产库当前不可写");
    if (saveTimer) window.clearTimeout(saveTimer);
    saveTimer = null;
    dirtyScheduled = false;
    const content = captureContent();
    const contentSignature = getDataSignature(content);
    const queuedSave = pendingSave;
    if (queuedSave && getDataSignature(queuedSave.content) === contentSignature) {
      await waitForGeneration(queuedSave.generation);
      return;
    }
    if (saveInFlight && activeSave && getDataSignature(activeSave.content) === contentSignature) {
      await waitForGeneration(activeSave.generation);
      return;
    }
    await enqueue(content, true);
  }

  function schedule() {
    if (!hydrated || storageState !== "ready") return;
    dirtyScheduled = true;
    if (saveTimer) window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      saveTimer = null;
      dirtyScheduled = false;
      enqueue(captureContent());
    }, 250);
  }

  function refreshDirtyState() {
    updateDirtyContent(captureContent());
  }

  async function initialize() {
    if (destroyed) return;
    const generation = ++loadGeneration;
    const stale = () => destroyed || generation !== loadGeneration;
    storageState = "loading";
    storageError = "";
    exitError = "";
    backupRecoveryRequired = false;
    hydrated = false;
    persistedDataSignature = "";
    publish();
    try {
      const storedContent = await readContent();
      if (stale()) return;
      let successfulContent = "";
      if (storedContent) {
        const parsed = parsePersistedVaultContent(storedContent);
        revision = parsed.revision;
        hasAppliedVaultContent = true;
        port.applyLoaded(parsed);
        successfulContent = storedContent;
      } else {
        const persistedContent = await writeContent(captureContent());
        if (stale()) return;
        successfulContent = persistedContent;
        const verifiedContent = await readContent();
        if (stale()) return;
        if (verifiedContent !== persistedContent) throw new Error("新建资产库落盘校验失败");
      }
      port.clampLayout();
      pendingSave = null;
      persistedDataSignature = getDataSignature(successfulContent || captureContent());
      refreshDirtyState();
      storageState = "ready";
      hasAppliedVaultContent = true;
      hydrated = true;
      publish();
    } catch (error) {
      if (stale()) return;
      const failure = normalizeStorageError(error);
      const message = failure.message;
      backupRecoveryRequired = failure instanceof StorageError && failure.code === "backup-recovery-required";
      storageError = message
        .replace(BACKUP_RECOVERY_REQUIRED, "");
      storageState = "load-error";
      publish();
    }
  }

  async function recoverBackup() {
    const recover = contentStore.recoverBackup;
    if (destroyed || !recover || !backupRecoveryRequired || storageState === "loading") return;
    const generation = ++loadGeneration;
    const stale = () => destroyed || generation !== loadGeneration;
    storageState = "loading";
    storageError = "";
    publish();
    try {
      await recover.call(contentStore);
      if (stale()) return;
      await initialize();
    } catch (error) {
      if (stale()) return;
      storageError = getErrorMessage(error, "未知错误");
      storageState = "load-error";
      publish();
    }
  }

  async function retry() {
    if (storageState === "load-error") {
      await initialize();
      return;
    }
    if (storageState !== "save-error") return;
    const content = dirtyContent || captureContent();
    storageError = "";
    storageState = "ready";
    publish();
    try {
      await enqueue(content, true);
      port.showStatus("未保存的数据已重新写入资产库", undefined, "", null, { tone: "success", operation: "save" });
    } catch {
      // flushQueue keeps the latest dirty payload and publishes the error state.
    }
  }

  function hasUnsavedChanges() {
    return Boolean(dirtyScheduled || saveTimer || pendingSave || saveInFlight || dirtyContent);
  }

  function canExitAfterLoadError() {
    return storageState === "load-error" && !hasAppliedVaultContent && !hydrated
      && !hasUnsavedChanges() && !activeSave && saveWaiters.length === 0
      && !port.isSecurityOperationBusy?.()
      && !port.hasPendingRecoveryFile();
  }

  function assertSecurityFlowCanClose() {
    if (port.isSecurityOperationBusy?.()) {
      throw new Error("安全操作正在进行，请完成后再关闭应用");
    }
    if (port.hasPendingRecoveryFile()) {
      throw new Error("请先保存启动密码恢复文件，再关闭应用");
    }
  }

  function showExitFailure(error: unknown) {
    exitError = `退出失败：${getErrorMessage(error, "未知错误")}。可以重试退出。`;
    publish();
  }

  async function exitApplication() {
    if (exitInProgress || closeInProgress || destroyed) return;
    const appWindow = closePlatform.currentWindow();
    if (!appWindow) {
      exitError = "浏览器预览不能退出桌面应用，请关闭当前浏览器标签页。";
      publish();
      return;
    }
    exitInProgress = true;
    exitError = "";
    publish();
    let lockAttempted = false;
    try {
      if (!canExitAfterLoadError()) {
        await prepareClose();
        assertSecurityFlowCanClose();
        if (port.isLockEnabled()) {
          lockAttempted = true;
          await port.lock();
        }
      }
      // A startup read failure owns no editable vault. Exit the complete app
      // without writing settings/assets or attempting a vault lock/reload.
      assertSecurityFlowCanClose();
      await closePlatform.exit();
    } catch (error) {
      await appWindow.show().catch(() => undefined);
      if (storageState === "load-error" || storageState === "save-error") showExitFailure(error);
      else {
        const reason = getErrorMessage(error);
        const prefix = lockAttempted ? "锁定失败" : "关闭失败";
        port.showStatus(reason ? `${prefix}：${reason}` : `${prefix}：资产库尚未安全保存，请先重试保存`, 7000, "", null, { tone: "error", operation: "save" });
      }
    } finally {
      exitInProgress = false;
      publish();
    }
  }

  function suspend() {
    loadGeneration += 1;
    if (saveTimer) window.clearTimeout(saveTimer);
    saveTimer = null;
    pendingSave = null;
    dirtyContent = "";
    dirtyScheduled = false;
    persistedDataSignature = "";
    hydrated = false;
    storageState = "loading";
    storageError = "";
    backupRecoveryRequired = false;
    publish();
  }

  async function prepareClose() {
    assertSecurityFlowCanClose();
    if (storageState === "load-error") {
      throw new Error(storageError || "资产库当前不可用，请先处理读取错误");
    }
    if (storageState === "save-error") {
      throw new Error(storageError || "资产库尚未安全保存，请先重试保存");
    }
    if (storageState === "loading" && !port.isLocked()) {
      throw new Error("资产库正在读取，请稍后再关闭");
    }
    if (storageState === "ready" && hasUnsavedChanges()) await persistImmediately();
    assertSecurityFlowCanClose();
    await port.captureWindowBounds();
    assertSecurityFlowCanClose();
    await port.persistAppSettings();
    assertSecurityFlowCanClose();
  }

  async function handleCloseRequested(appWindow: VaultWindow) {
    if (exitInProgress || closeInProgress) return;
    if (storageState === "load-error") {
      await exitApplication();
      return;
    }
    closeInProgress = true;
    let lockAttempted = false;
    let backgroundReleaseAttempted = false;
    try {
      await prepareClose();
      assertSecurityFlowCanClose();
      if (port.isLockEnabled()) {
        lockAttempted = true;
        await port.lock();
      }
      assertSecurityFlowCanClose();
      backgroundReleaseAttempted = true;
      port.clearSensitiveState();
      suspend();
      await appWindow.destroy();
    } catch (error) {
      // Keep the window visible whenever the save or lock sequence fails so the
      // error remains actionable and the user can retry immediately.
      if (backgroundReleaseAttempted && !port.isLockEnabled()) {
        await initialize().catch(() => undefined);
      }
      await appWindow.show().catch(() => undefined);
      const reason = getErrorMessage(error);
      if (storageState === "save-error") {
        showExitFailure(error);
      } else if (backgroundReleaseAttempted) {
        port.showStatus(reason ? `释放后台窗口失败，窗口保持打开：${reason}` : "释放后台窗口失败，窗口保持打开", 7000, "", null, { tone: "error", operation: "security" });
      } else if (lockAttempted) {
        port.showStatus(reason ? `锁定失败，窗口保持打开：${reason}` : "锁定失败，窗口保持打开", 7000, "", null, { tone: "error", operation: "security" });
      } else {
        port.showStatus(reason ? `保存失败，窗口保持打开：${reason}` : "保存失败，窗口保持打开", 7000, "", null, { tone: "error", operation: "save" });
      }
    } finally {
      closeInProgress = false;
    }
  }

  function mountCloseProtection() {
    if (closeProtectionPromise) return closeProtectionPromise;

    const appWindow = closePlatform.currentWindow();
    if (!appWindow) return Promise.resolve();
    // The native Tauri window event is the single close entry point. Rust
    // already prevents the default close before emitting its compatibility
    // event. Keep a webview-level guard as well so packaged Windows builds
    // cannot destroy the window before the save/lock/hide flow starts.
    closeProtectionPromise = (async () => {
      const registrations = await Promise.allSettled([
        appWindow.onCloseRequested((event) => {
          event.preventDefault();
          void handleCloseRequested(appWindow);
        }),
        // Rust prevents the native close immediately and emits this event as a
        // compatibility path for packaged environments where the webview-level
        // close-request listener is not delivered reliably.
        closePlatform.listen("window-close-requested", () => {
          void handleCloseRequested(appWindow);
        }),
        closePlatform.listen("window-exit-requested", () => {
          void handleCloseRequested(appWindow);
        }),
        closePlatform.listen("tray-exit-requested", () => {
          void exitApplication();
        }),
      ]);
      const removeListeners = registrations
        .filter((result): result is PromiseFulfilledResult<() => void> => result.status === "fulfilled")
        .map((result) => result.value);
      const registrationError = registrations.find((result): result is PromiseRejectedResult => result.status === "rejected");
      if (registrationError) {
        removeListeners.forEach((removeListener) => removeListener());
        throw registrationError.reason;
      }
      if (destroyed) {
        removeListeners.forEach((removeListener) => removeListener());
        return;
      }
      [
        removeNativeCloseRequestedListener,
        removeNativeWindowCloseRequestedListener,
        removeNativeExitRequestedListener,
        removeTrayExitListener,
      ] = removeListeners;
    })().catch((error) => {
      closeProtectionPromise = null;
      port.showStatus(`窗口关闭保护初始化失败：${getErrorMessage(error, "未知错误")}`, 7000, "", null, { tone: "error", operation: "security" });
    });
    return closeProtectionPromise;
  }

  function destroy() {
    loadGeneration += 1;
    destroyed = true;
    if (saveTimer) window.clearTimeout(saveTimer);
    saveTimer = null;
    removeNativeCloseRequestedListener?.();
    removeNativeCloseRequestedListener = null;
    removeNativeWindowCloseRequestedListener?.();
    removeNativeWindowCloseRequestedListener = null;
    removeNativeExitRequestedListener?.();
    removeNativeExitRequestedListener = null;
    removeTrayExitListener?.();
    removeTrayExitListener = null;
    closeProtectionPromise = null;
  }

  publish();
  return {
    initialize,
    schedule,
    persistImmediately,
    refreshDirtyState,
    retry,
    recoverBackup,
    exitApplication,
    hasUnsavedChanges,
    suspend,
    mountCloseProtection,
    destroy,
  };
}
