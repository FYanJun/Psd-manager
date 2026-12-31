<script lang="ts">
  // 启动密码表单，展示启用、修改、关闭及恢复文件确认流程。
  import ClearableInput from "../ClearableInput.svelte";
  import RecoveryFileConfirmation from "../RecoveryFileConfirmation.svelte";
  import type { VaultPasswordDialogMode } from "../../lib/types";

  export let mode: VaultPasswordDialogMode = "set";
  export let currentPassword = "";
  export let newPassword = "";
  export let confirmPassword = "";
  export let error = "";
  export let warning = "";
  export let busy = false;
  export let revealResetToken = 0;
  export let recoveryKey = "";
  export let recoveryAcknowledged = false;
  export let recoveryFileName = "";
  export let recoveryFileSaved = false;
  export let recoveryFileBusy = false;
  export let recoveryFileError = "";
  export let saveRecoveryFile: () => void;
  export let finishRecoverySetup: () => void;
  export let close: () => void;
  export let save: () => void;

  $: submitLabel = mode === "set" ? "启用启动密码" : mode === "change" ? "保存新密码" : "关闭启动密码";
  $: passwordMismatch = mode !== "disable" && newPassword.length > 0 && confirmPassword.length > 0 && newPassword !== confirmPassword;
  $: canSubmit = !busy
    && currentPassword.length >= (mode === "set" ? 0 : 8)
    && (mode === "disable" || (newPassword.length >= 8 && confirmPassword.length >= 8 && !passwordMismatch));

</script>

{#if recoveryKey}
  <div class="vault-password-body recovery-key-body">
    <p class="vault-password-detail">恢复文件只生成一次，可用于重置主密码。</p>
    {#if warning}<p class="vault-password-error" role="alert">{warning}</p>{/if}
    <RecoveryFileConfirmation
      bind:acknowledged={recoveryAcknowledged}
      fileName={recoveryFileName}
      fileSaved={recoveryFileSaved}
      fileBusy={recoveryFileBusy || busy}
      fileError={recoveryFileError}
      save={saveRecoveryFile}
    />
  </div>
  <footer class="modal-actions recovery-key-actions">
    <button class="primary-button" type="button" disabled={busy || recoveryFileBusy || !recoveryFileSaved || !recoveryAcknowledged} on:click={() => finishRecoverySetup()}>完成</button>
  </footer>
{:else}
  <form id="vault-password-form" class="vault-password-body" on:submit|preventDefault={() => canSubmit && save()}>
    {#if mode !== "set"}
      <label class="vault-password-field">
        <span>当前主密码</span>
        <ClearableInput bind:value={currentPassword} type="password" {revealResetToken} maxlength={256} autocomplete="current-password" ariaLabel="当前主密码" />
      </label>
    {/if}

    {#if mode !== "disable"}
      <label class="vault-password-field">
        <span>新主密码</span>
        <small id="vault-password-minimum">至少 8 个字符</small>
        <ClearableInput bind:value={newPassword} type="password" {revealResetToken} maxlength={256} autocomplete="new-password" ariaLabel="新主密码" ariaDescribedBy="vault-password-minimum" />
      </label>
      <label class="vault-password-field">
        <span>确认新主密码</span>
        <ClearableInput bind:value={confirmPassword} type="password" {revealResetToken} maxlength={256} autocomplete="new-password" ariaLabel="确认新主密码" />
      </label>
    {:else}
      <p class="vault-password-detail">关闭后，启动应用时无需输入密码。</p>
    {/if}
    {#if passwordMismatch}<p class="vault-password-error" role="alert">两次输入的新主密码不一致。</p>{/if}
    {#if error}<p class="vault-password-error" role="alert">{error}</p>{/if}
  </form>

  <footer class="modal-actions">
    <button class="secondary-button" type="button" disabled={busy} on:click={() => close()}>取消</button>
    <button class:danger-button={mode === "disable"} class:primary-button={mode !== "disable"} type="submit" form="vault-password-form" disabled={!canSubmit}>{submitLabel}</button>
  </footer>
{/if}

<style>
  .vault-password-body { display: grid; align-content: start; gap: 14px; min-width: 0; min-height: 0; overflow: auto; padding: 20px; }
  .vault-password-detail { margin: 0; color: var(--text-secondary); font-size: var(--font-size-13); line-height: 1.55; }
  .vault-password-field { display: grid; gap: 7px; color: var(--text-strong); font-size: var(--font-size-13); font-weight: var(--weight-bold); }
  .vault-password-body :global(.clearable-input) :global(input) { width: 100%; min-height: 42px; border: 1px solid var(--field-border); border-radius: var(--radius-control); padding: 0 11px; outline: 0; color: var(--app-text); background: var(--field); transition: border-color 120ms ease, box-shadow 120ms ease, background 120ms ease; }
  .vault-password-body :global(.clearable-input) :global(input:focus) { border-color: var(--blue); }
  .vault-password-field small { color: var(--text-secondary); font-weight: 400; }
  .vault-password-error { margin: 0; color: var(--danger-panel-text); font-size: var(--font-size-12); line-height: 1.5; }
  .recovery-key-body { gap: 16px; }
  .modal-actions .primary-button,
  .modal-actions .secondary-button,
  .modal-actions .danger-button { min-width: 112px; }
  .recovery-key-actions { justify-content: center; }
  .recovery-key-actions .primary-button { min-width: 160px; }

  @media (max-width: 520px) {
    .vault-password-body { padding: 16px; }
    .modal-actions { flex-wrap: wrap; }
    .modal-actions .primary-button,
    .modal-actions .secondary-button,
    .modal-actions .danger-button { flex: 1 1 140px; }
  }
</style>
