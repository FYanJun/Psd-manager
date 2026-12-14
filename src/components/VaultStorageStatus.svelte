<script lang="ts">
  // 资产库状态页，显示加载、读写错误并提供重试、恢复或退出入口。
  import { tick } from "svelte";
  import { AlertDialog, Dialog } from "bits-ui";
  import IconAlertTriangle from "@tabler/icons-svelte/icons/alert-triangle";
  import IconArchiveRestore from "@tabler/icons-svelte/icons/archive-restore";
  import IconLoader2 from "@tabler/icons-svelte/icons/loader-2";
  import IconPower from "@tabler/icons-svelte/icons/power";
  import IconRefresh from "@tabler/icons-svelte/icons/refresh";

  export let state: "loading" | "load-error" | "save-error" = "loading";
  export let error = "";
  export let retry: () => void | Promise<void>;
  export let canRecoverBackup = false;
  export let recoverBackup: () => void | Promise<void>;
  export let canExit = false;
  export let exitError = "";
  export let exiting = false;
  export let exitApplication: () => void | Promise<void> = () => {};

  let recoveryConfirmationOpen = false;
  let retryButton: HTMLButtonElement | null = null;
  let recoveryTrigger: HTMLButtonElement | null = null;
  let cancelRecovery: HTMLButtonElement | null = null;
  $: recoveryAvailable = state === "load-error" && canRecoverBackup;
  $: if (!recoveryAvailable || exiting) recoveryConfirmationOpen = false;
  $: if (state !== "loading") void focusErrorAction(state);

  async function focusErrorAction(expected: typeof state) {
    await tick();
    if (state === expected && !recoveryConfirmationOpen && !exiting) {
      (recoveryTrigger ?? retryButton)?.focus({ preventScroll: true });
    }
  }

  function focusCancelRecovery(event: Event) {
    if (cancelRecovery) {
      event.preventDefault();
      cancelRecovery.focus({ preventScroll: true });
    }
  }

  async function restoreRecoveryFocus(event: Event) {
    event.preventDefault();
    await tick();
    if (!recoveryConfirmationOpen && recoveryAvailable && !exiting) {
      recoveryTrigger?.focus({ preventScroll: true });
    }
  }

  function confirmRecovery() {
    if (!recoveryConfirmationOpen || exiting) return;
    recoveryConfirmationOpen = false;
    return recoverBackup();
  }
</script>

<Dialog.Root open={true}>
  <div class="vault-storage-backdrop">
    <Dialog.Content class="vault-storage-status" preventScroll={false}
      escapeKeydownBehavior="ignore" interactOutsideBehavior="ignore" tabindex={-1}>
      <span class:error={state !== "loading"} class="vault-storage-icon">
        {#if state !== "loading"}
          <IconAlertTriangle size={26} aria-hidden="true" />
        {:else}
          <span class="spin"><IconLoader2 size={26} aria-hidden="true" /></span>
        {/if}
      </span>
      <div role={state === "loading" ? "status" : "alert"}>
        <Dialog.Title level={1}>{state === "load-error" ? "无法打开本地资产库" : state === "save-error" ? "无法保存本地资产库" : "正在读取本地资产库"}</Dialog.Title>
        {#if state !== "loading" && error}<p>{error}</p>{/if}
      </div>
      <AlertDialog.Root bind:open={recoveryConfirmationOpen}>
        {#if state !== "loading"}
          <div class="vault-storage-actions" hidden={recoveryConfirmationOpen}>
            {#if recoveryAvailable}
              <AlertDialog.Trigger bind:ref={recoveryTrigger} class="primary-button" disabled={exiting}>
                <IconArchiveRestore size={17} aria-hidden="true" /><span>恢复安全备份</span>
              </AlertDialog.Trigger>
            {:else}
              <button bind:this={retryButton} class="secondary-button" type="button" disabled={exiting} on:click={() => retry()}><IconRefresh size={17} aria-hidden="true" /><span>{state === "save-error" ? "重试保存" : "重新读取"}</span></button>
            {/if}
            {#if state === "load-error"}
              <button class="secondary-button" type="button" disabled={!canExit || exiting} on:click={() => exitApplication()}><IconPower size={17} aria-hidden="true" /><span>{exiting ? "正在退出…" : exitError ? "重试退出" : "退出应用"}</span></button>
            {/if}
          </div>
        {/if}
        <AlertDialog.Content onOpenAutoFocus={focusCancelRecovery} onCloseAutoFocus={restoreRecoveryFocus} preventScroll={false}>
          {#snippet child({ props })}
            <div {...props} class="vault-storage-confirmation">
              <AlertDialog.Title level={2} class="vault-storage-confirmation-title">确认恢复安全备份？</AlertDialog.Title>
              <AlertDialog.Description>安全备份将替换当前资产库。</AlertDialog.Description>
              <div class="vault-storage-actions">
                <button class="danger-button" type="button" disabled={exiting} on:click={confirmRecovery}>确认恢复</button>
                <AlertDialog.Cancel bind:ref={cancelRecovery} class="secondary-button" disabled={exiting}>取消</AlertDialog.Cancel>
              </div>
            </div>
          {/snippet}
        </AlertDialog.Content>
      </AlertDialog.Root>
      {#if state === "load-error" && !canExit}
        <p class="vault-storage-exit-detail">桌面端仅在资产未加载且无待保存内容时可退出。浏览器中请关闭此标签页。</p>
      {/if}
      {#if state !== "loading" && exitError}
        <p class="vault-storage-exit-error" role="alert">{exitError}</p>
      {/if}
    </Dialog.Content>
  </div>
</Dialog.Root>

<style>
  .vault-storage-backdrop {
    position: fixed;
    inset: 0;
    z-index: 200;
    display: grid;
    place-items: center;
    pointer-events: auto;
    padding: 24px;
    background: color-mix(in srgb, var(--app-background) 96%, transparent);
  }

  .vault-storage-backdrop :global(.vault-storage-status) {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 16px;
    width: min(560px, 100%);
    padding: 20px;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    color: var(--app-text);
    background: var(--surface);
    box-shadow: var(--popover-shadow);
  }

  .vault-storage-actions {
    grid-column: 2;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .vault-storage-actions[hidden] { display: none; }

  .vault-storage-actions :global(.primary-button),
  .vault-storage-actions :global(.secondary-button),
  .vault-storage-actions .danger-button {
    min-height: 36px;
    padding: 0 12px;
  }

  .vault-storage-confirmation {
    grid-column: 2;
    display: grid;
    gap: 8px;
  }

  .vault-storage-exit-detail,
  .vault-storage-exit-error {
    grid-column: 2;
  }

  :global(.vault-storage-status) .vault-storage-exit-error {
    color: var(--danger-panel-text);
  }

  .vault-storage-confirmation :global(.vault-storage-confirmation-title) {
    margin: 0;
    font-size: var(--font-size-15);
  }

  .vault-storage-confirmation .vault-storage-actions {
    grid-column: auto;
  }

  .vault-storage-backdrop :global(.vault-storage-status h1) {
    margin: 0 0 4px;
    font-size: var(--font-size-18);
  }

  .vault-storage-backdrop :global(.vault-storage-status p) {
    margin: 0;
    color: var(--text-secondary);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .vault-storage-icon {
    display: grid;
    place-items: center;
    width: 42px;
    height: 42px;
    border-radius: var(--radius-lg);
    color: var(--blue);
    background: var(--accent-subtle);
  }

  .vault-storage-icon.error {
    color: var(--danger-panel-text);
    background: var(--danger-panel);
  }

  .spin {
    display: inline-flex;
    animation: vault-spin 0.9s linear infinite;
  }

  @keyframes vault-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
