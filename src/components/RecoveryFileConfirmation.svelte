<script lang="ts">
  // 恢复文件确认区，展示保存状态并接收保存后的确认勾选。
  import { Checkbox } from "bits-ui";

  export let fileName = "";
  export let fileSaved = false;
  export let fileBusy = false;
  export let fileError = "";
  export let acknowledged = false;
  export let save: () => void;
</script>

<button class="secondary-button recovery-file-save" type="button" disabled={fileBusy} on:click={() => save()}>
  {fileBusy ? "正在保存…" : "保存恢复文件"}
</button>
{#if fileName}<p class="recovery-file-status">已保存：{fileName}</p>{/if}
{#if fileError}<p class="recovery-file-error" role="alert">{fileError}</p>{/if}
<Checkbox.Root class="checkbox-label recovery-file-ack" bind:checked={acknowledged} disabled={!fileSaved}>
  <span class="checkbox-mark" aria-hidden="true"></span>
  <span>已将恢复文件保存到安全位置</span>
</Checkbox.Root>

<style>
  .recovery-file-save { min-width: 160px; }
  .recovery-file-status { width: 100%; margin: -4px 0 0; color: var(--text-secondary); font-size: var(--font-size-12); overflow-wrap: anywhere; text-align: center; }
  .recovery-file-error { margin: 0; color: var(--danger-panel-text); font-size: var(--font-size-12); line-height: 1.5; text-align: left; }
  :global(.recovery-file-ack) { display: inline-flex; justify-content: center; gap: 8px; max-width: 100%; color: var(--text-secondary); font-size: var(--font-size-13); font-weight: var(--weight-medium); line-height: 1.4; }
  :global(.recovery-file-ack:disabled) { opacity: 0.58; }
</style>
