<script lang="ts">
  // 资产库锁屏，提供主密码解锁和恢复密钥重置表单。
  import AppIcon from "./AppIcon.svelte";
  import { tick } from "svelte";
  import ClearableInput from "./ClearableInput.svelte";
  import RecoveryFileConfirmation from "./RecoveryFileConfirmation.svelte";

  export let password = "";
  export let error = "";
  export let busy = false;
  export let revealResetToken = 0;
  export let unlock: () => void;
  export let recover: (newPassword: string, manualRecoveryKey: string) => void;
  export let chooseRecoveryFile: () => void;
  export let recoveryBusy = false;
  export let recoveryError = "";
  export let recoveryWarning = "";
  export let recoveryFileContent = "";
  export let recoveryResultFile = "";
  export let recoveryResultAcknowledged = false;
  export let recoveryFileName = "";
  export let recoveryFileSaved = false;
  export let recoveryFileBusy = false;
  export let recoveryFileError = "";
  export let saveRecoveryFile: () => void;
  export let finishRecovery: () => void;

  const minimumPasswordLength = 8;
  let recoveryMode = false;
  let manualRecoveryMode = false;
  let manualRecoveryKey = "";
  let recoveryNewPassword = "";
  let recoveryConfirmPassword = "";
  let recoveryFilePicker: HTMLButtonElement | null = null;
  let recoveryKeyInput: HTMLInputElement | null = null;
  let unlockInput: HTMLInputElement | null = null;
  $: recoveryMismatch = recoveryNewPassword.length > 0 && recoveryConfirmPassword.length > 0 && recoveryNewPassword !== recoveryConfirmPassword;
  $: hasRecoverySource = manualRecoveryMode
    ? manualRecoveryKey.trim().length > 0
    : recoveryFileName.trim().length > 0 && recoveryFileContent.trim().length > 0;
  $: recoveryNavigationBusy = busy || recoveryBusy || recoveryFileBusy;
  $: canRecover = !recoveryNavigationBusy && hasRecoverySource
    && Array.from(recoveryNewPassword).length >= minimumPasswordLength
    && recoveryNewPassword === recoveryConfirmPassword;

  async function selectRecoveryMode(manual: boolean) {
    if (recoveryNavigationBusy) return;
    recoveryMode = true;
    manualRecoveryMode = manual;
    await tick();
    (manual ? recoveryKeyInput : recoveryFilePicker)?.focus();
  }

  async function returnToUnlock() {
    if (recoveryNavigationBusy) return;
    recoveryMode = false;
    await tick();
    unlockInput?.focus();
  }
</script>

<div class="vault-lock-screen">
  <section class="vault-lock-card" aria-labelledby="vault-lock-title">
    {#if recoveryResultFile}
      <span class="vault-lock-icon" aria-hidden="true"><AppIcon name="file-download" size={30} /></span>
      <h1 id="vault-lock-title">请保存新的恢复文件</h1>
      <p>旧恢复文件已失效。</p>
      {#if recoveryWarning}<p class="vault-lock-error" role="alert">{recoveryWarning}</p>{/if}
      <RecoveryFileConfirmation
        bind:acknowledged={recoveryResultAcknowledged}
        fileName={recoveryFileName}
        fileSaved={recoveryFileSaved}
        fileBusy={recoveryFileBusy || recoveryBusy}
        fileError={recoveryFileError}
        save={saveRecoveryFile}
      />
      <button class="primary-button vault-lock-submit" type="button" disabled={recoveryNavigationBusy || !recoveryFileSaved || !recoveryResultAcknowledged} on:click={() => finishRecovery()}>进入应用</button>
    {:else if recoveryMode}
      <span class="vault-lock-icon" aria-hidden="true"><AppIcon name="key" size={30} /></span>
      <h1 id="vault-lock-title">{manualRecoveryMode ? "使用恢复密钥" : "使用恢复文件"}</h1>
      <form on:submit|preventDefault={() => canRecover && recover(recoveryNewPassword, manualRecoveryMode ? manualRecoveryKey : "")}>
        {#if manualRecoveryMode}
          <label>
            <span>恢复密钥</span>
            <ClearableInput bind:value={manualRecoveryKey} bind:inputRef={recoveryKeyInput} maxlength={100} autocomplete="off" ariaLabel="恢复密钥" disabled={recoveryBusy} />
          </label>
          <button class="text-button recovery-back-button" type="button" disabled={recoveryNavigationBusy} on:click={() => selectRecoveryMode(false)}>返回选择恢复文件</button>
        {:else}
          <button bind:this={recoveryFilePicker} class="secondary-button recovery-file-select" type="button" disabled={recoveryNavigationBusy} on:click={() => chooseRecoveryFile()}>选择恢复文件</button>
          {#if recoveryFileName}<p class="recovery-file-status">已选择：{recoveryFileName}</p>{/if}
          <button class="text-button recovery-back-button" type="button" disabled={recoveryNavigationBusy} on:click={() => selectRecoveryMode(true)}>手动输入恢复密钥</button>
        {/if}
        <label>
          <span>新主密码</span>
          <small id="recovery-password-minimum">至少 {minimumPasswordLength} 个字符</small>
          <ClearableInput bind:value={recoveryNewPassword} type="password" {revealResetToken} maxlength={256} autocomplete="new-password" ariaLabel="新主密码" ariaDescribedBy="recovery-password-minimum" disabled={recoveryBusy} />
        </label>
        <label>
          <span>确认新主密码</span>
          <ClearableInput bind:value={recoveryConfirmPassword} type="password" {revealResetToken} maxlength={256} autocomplete="new-password" ariaLabel="确认新主密码" disabled={recoveryBusy} />
        </label>
        {#if recoveryMismatch}<p class="vault-lock-error" role="alert">两次输入的新主密码不一致。</p>{/if}
        {#if recoveryError}<p class="vault-lock-error" role="alert">{recoveryError}</p>{/if}
        <button class="primary-button vault-lock-submit" type="submit" disabled={!canRecover}>{recoveryBusy ? "正在恢复…" : "恢复并设置新密码"}</button>
      </form>
      <button class="text-button recovery-back-button" type="button" disabled={recoveryNavigationBusy} on:click={returnToUnlock}><AppIcon name="arrow-left" size={15} />返回主密码解锁</button>
    {:else}
      <span class="vault-lock-icon" aria-hidden="true"><AppIcon name="lock" size={30} /></span>
      <h1 id="vault-lock-title">资产库已锁定</h1>
      <form on:submit|preventDefault={() => unlock()}>
        <label>
          <span>主密码</span>
          <ClearableInput bind:value={password} bind:inputRef={unlockInput} type="password" {revealResetToken} maxlength={256} autocomplete="current-password" ariaLabel="主密码" disabled={busy} />
        </label>
        {#if error}<p class="vault-lock-error" role="alert">{error}</p>{/if}
        <button class="primary-button vault-lock-submit" type="submit" disabled={busy || password.length === 0}>{busy ? "正在解锁…" : "解锁资产库"}</button>
      </form>
      <button class="text-button recovery-back-button" type="button" disabled={recoveryNavigationBusy} on:click={() => selectRecoveryMode(false)}>使用恢复文件</button>
    {/if}
  </section>
</div>

<style>
  .vault-lock-screen { position: fixed; inset: 0; z-index: 300; display: grid; place-items: center; overflow: auto; padding: 24px; background: var(--app-background); }
  .vault-lock-card { display: grid; justify-items: center; gap: 16px; width: min(430px, 100%); max-height: calc(100vh - 48px); overflow: auto; padding: 32px 30px 28px; border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface); box-shadow: var(--popover-shadow); text-align: center; }
  .vault-lock-icon { display: inline-flex; align-items: center; justify-content: center; width: 58px; height: 58px; border-radius: 16px; color: var(--blue); background: var(--accent-subtle); }
  .vault-lock-card h1 { margin: 0; color: var(--text-strong); font-size: var(--font-size-21); line-height: 1.25; }
  .vault-lock-card > p { max-width: 34em; margin: 0; color: var(--text-secondary); font-size: var(--font-size-13); line-height: 1.55; }
  .vault-lock-card form { display: grid; gap: 14px; width: 100%; margin-top: 2px; text-align: left; }
  .vault-lock-card label { display: grid; gap: 7px; color: var(--text-strong); font-size: var(--font-size-13); font-weight: var(--weight-medium); }
  .vault-lock-card :global(.clearable-input) :global(input) { width: 100%; min-height: var(--control-height-md); border: 1px solid var(--field-border); border-radius: var(--radius-control); padding: 8px var(--field-padding-inline); outline: 0; color: var(--app-text); background: var(--field); transition: border-color 120ms ease, box-shadow 120ms ease, background 120ms ease; }
  .vault-lock-card :global(.clearable-input) :global(input:focus) { border-color: var(--blue); }
  .vault-lock-submit { width: 100%; min-height: var(--control-height-md); }
  .vault-lock-error { margin: 0; color: var(--danger-panel-text); font-size: var(--font-size-12); text-align: left; }
  .vault-lock-card small { color: var(--muted); font-size: var(--font-size-11); line-height: 1.4; }
  .text-button { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 30px; padding: 0 6px; color: var(--blue); background: transparent; font-size: var(--font-size-12); font-weight: var(--weight-medium); line-height: 1.25; text-align: center; }
  .text-button:hover { color: var(--blue-hover); }
  .recovery-back-button { justify-self: center; }
  .recovery-file-select { min-width: 160px; }
  .recovery-file-status { width: 100%; margin: -4px 0 0; color: var(--text-secondary); font-size: var(--font-size-12); overflow-wrap: anywhere; text-align: center; }

  @media (max-width: 520px) {
    .vault-lock-screen { padding: 14px; }
    .vault-lock-card { width: 100%; max-height: calc(100vh - 28px); padding: 26px 20px 22px; }
    .vault-lock-card h1 { font-size: var(--font-size-20); }
  }
</style>
