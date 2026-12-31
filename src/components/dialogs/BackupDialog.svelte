<script lang="ts">
  // 加密备份弹窗，收集备份密码并展示恢复预览和操作状态。
  import { tick } from "svelte";
  import ModalFrame from "../ModalFrame.svelte";
  import ClearableInput from "../ClearableInput.svelte";
  import type { BackupView } from "../../lib/controllers/backup-controller";

  export let view: BackupView;
  export let revealResetToken = 0;
  export let close: () => void;
  export let submit: (password: string, confirmation?: string) => Promise<void>;
  export let confirmRestore: () => Promise<void>;
  export let chooseRestoreFile: () => Promise<boolean>;
  export let returnToPassword: () => void;
  let passwordInput: HTMLInputElement | null = null;
  let choosingFile = false;
  let password = "";
  let confirmation = "";
  $: creating = view.mode === "create";
  async function changeFile() {
    choosingFile = true;
    try {
      if (!await chooseRestoreFile()) return;
      password = "";
      await tick();
      passwordInput?.focus();
    } finally {
      choosingFile = false;
    }
  }

  async function backFromPreview() {
    returnToPassword();
    password = "";
    await tick();
    passwordInput?.focus();
  }

  async function send() {
    await submit(password, confirmation);
    if (view.stage !== "password") { password = ""; confirmation = ""; }
  }
</script>

<ModalFrame title={creating ? "创建加密备份" : "从加密备份恢复"}
  {close} compact canClose={!view.busy}>
  <div class="backup-body" aria-busy={view.busy}>
    {#if view.stage === "password"}
      {#if !creating}
        <div class="backup-file-selection">
          <p class="backup-file">已选择：{view.fileName}</p>
          <button class="secondary-button" type="button" disabled={view.busy} on:click={changeFile}>重新选择文件</button>
        </div>
      {/if}
      <form id="encrypted-backup-form" on:submit|preventDefault={send}>
        <label class="backup-field">
          <span>备份密码</span>
          {#if creating}<small id="backup-password-policy">8–256 个字符，独立于主密码。遗忘后无法找回。</small>{/if}
          <ClearableInput bind:value={password} bind:inputRef={passwordInput} modalAutofocus={true} type="password" {revealResetToken} disabled={view.busy}
            autocomplete={creating ? "new-password" : "current-password"} ariaLabel="备份密码" ariaDescribedBy={creating ? "backup-password-policy" : undefined} />
        </label>
        {#if creating}
          <label class="backup-field"><span>确认备份密码</span>
            <ClearableInput bind:value={confirmation} type="password" {revealResetToken} disabled={view.busy}
              autocomplete="new-password" ariaLabel="确认备份密码" />
          </label>
        {/if}
      </form>
    {:else if view.stage === "review" && view.summary}
      <p class="backup-file">{view.fileName}</p>
      <dl class="backup-summary">
        <div><dt>设备</dt><dd>{view.summary.devices} 台</dd></div>
        <div><dt>账号</dt><dd>{view.summary.accounts} 个</dd></div>
        <div><dt>备份内快照</dt><dd>{view.summary.snapshots} 份</dd></div>
      </dl>
      <p class="backup-warning">将替换设备、账号、密码历史和快照。恢复前保存当前快照，超过 10 份时移除最旧快照。</p>
      <p class="backup-hint">保留本机设置和主密码保护。</p>
    {:else if view.stage === "done"}
      <p class="backup-result" role="status">{view.message}</p>
      {#if creating}<p class="backup-file">{view.fileName}</p>{/if}
    {/if}
    {#if view.busy}<p class="backup-hint" role="status">正在{choosingFile ? "选择备份文件" : view.stage === "review" ? "恢复数据" : creating ? "生成并保存备份" : "读取并验证备份"}…</p>{/if}
    {#if view.error}<p class="backup-error" role="alert">{view.error}</p>{/if}
  </div>
  <footer class="modal-actions">
    <button class="secondary-button" type="button" disabled={view.busy} on:click={close}>{view.stage === "done" ? "完成" : "取消"}</button>
    {#if view.stage === "password"}
      <button class="primary-button" type="submit" form="encrypted-backup-form" disabled={view.busy || !password || (creating && !confirmation)}>{creating ? "选择位置并创建" : "解密并预览"}</button>
    {:else if view.stage === "review"}
      <button class="secondary-button" type="button" disabled={view.busy} on:click={backFromPreview}>返回上一步</button>
      <button class="danger-button" type="button" disabled={view.busy} on:click={confirmRestore}>确认替换并恢复</button>
    {/if}
  </footer>
</ModalFrame>

<style>
  .backup-body { display: grid; gap: 16px; min-height: 0; overflow: auto; padding: 20px 24px; }
  form { display: grid; gap: 16px; }
  .backup-field { display: grid; gap: 8px; color: var(--text-strong); font-size: var(--font-size-13); font-weight: var(--weight-semibold); }
  .backup-field small { color: var(--text-secondary); font-weight: 400; }
  .backup-field :global(input) { width: 100%; min-height: 42px; border: 1px solid var(--field-border); border-radius: var(--radius-control); padding: 0 11px; color: var(--app-text); background: var(--field); }
  .backup-field :global(input:focus-visible) { outline: 2px solid var(--accent-focus); outline-offset: 2px; }
  .backup-file-selection { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 12px; }
  .backup-hint, .backup-result, .backup-file { margin: 0; color: var(--text-secondary); font-size: var(--font-size-13); line-height: 1.6; overflow-wrap: anywhere; }
  .backup-summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; margin: 0; }
  .backup-summary div { display: grid; gap: 8px; }
  .backup-summary dt { color: var(--muted); font-size: var(--font-size-12); }
  .backup-summary dd { margin: 0; color: var(--text-strong); font-size: var(--font-size-16); font-weight: var(--weight-semibold); }
  .backup-warning, .backup-error { margin: 0; color: var(--danger-panel-text); font-size: var(--font-size-13); line-height: 1.6; }
  .backup-warning { padding: 12px; border: 1px solid var(--danger-panel-border); border-radius: 8px; background: var(--danger-panel); }
</style>
