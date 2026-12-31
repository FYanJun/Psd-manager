<script lang="ts">
  // 配置导出表单，选择文件格式并在需要时收集主密码。
  import AppIcon from "../AppIcon.svelte";
  import { tick } from "svelte";
  import { RadioGroup } from "bits-ui";
  import ClearableInput from "../ClearableInput.svelte";
  import type { ConfigTransferFormat } from "../../lib/types";

  export let exportConfigFormat: ConfigTransferFormat = "json";
  export let closeOverlays: () => void;
  export let exportConfig: (format?: ConfigTransferFormat, password?: string) => Promise<string | null>;
  export let exportPasswordConfigured = false;
  export let revealResetToken = 0;
  let password = "";
  let error = "";
  let busy = false;
  let passwordPromptOpen = false;
  let formatList: HTMLDivElement | null = null;
  let passwordInput: HTMLInputElement | null = null;

  const formats: { value: ConfigTransferFormat; label: string }[] = [
    { value: "json", label: "JSON" },
    { value: "yaml", label: "YAML" },
    { value: "xlsx", label: "Excel（XLSX）" },
  ];
  $: formatLabel = formats.find(({ value }) => value === exportConfigFormat)?.label ?? exportConfigFormat.toUpperCase();

  async function returnToFormats() {
    password = "";
    error = "";
    passwordPromptOpen = false;
    await tick();
    formatList?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }

  async function submit() {
    if (busy) return;
    if (exportPasswordConfigured && !passwordPromptOpen) {
      passwordPromptOpen = true;
      await tick();
      passwordInput?.focus();
      return;
    }
    busy = true;
    error = "";
    try {
      error = await exportConfig(exportConfigFormat, password) || "";
    } finally {
      password = "";
      busy = false;
      if (!error) passwordPromptOpen = false;
    }
  }
</script>

<form id="export-config-form" class="form-grid export-config-grid" on:submit|preventDefault={submit}>
  {#if passwordPromptOpen}
    <p class="export-config-note wide-field">导出格式：{formatLabel}</p>
    <label class="wide-field">
      <span>当前主密码</span>
      <ClearableInput bind:value={password} bind:inputRef={passwordInput} type="password" {revealResetToken} maxlength={256} autocomplete="current-password" ariaLabel="导出授权主密码" disabled={busy} />
    </label>
  {:else}
    <RadioGroup.Root bind:ref={formatList} class="format-choice-list wide-field" bind:value={() => exportConfigFormat, (value) => { exportConfigFormat = value as ConfigTransferFormat; }} disabled={busy} aria-label="选择导出配置格式">
      {#each formats as { value, label } (value)}
        <RadioGroup.Item {value} type="button" class={exportConfigFormat === value ? "selected" : ""}>
          <strong>{label}</strong>
          {#if exportConfigFormat === value}<AppIcon name="check" size={16} />{/if}
        </RadioGroup.Item>
      {/each}
    </RadioGroup.Root>
  {/if}
  <p class="export-config-note wide-field">
    {#if exportConfigFormat === "xlsx"}
      Excel 仅导出「设备账号」工作表，包含设备备注、其他连接地址及明文账号和当前密码。
    {:else}
      配置含明文账号、密码和历史，仅保存到可信位置。
    {/if}
  </p>
  {#if error}<p class="export-config-error wide-field" role="alert">{error}</p>{/if}
</form>
<footer class="modal-actions">
  <button type="button" class="secondary-button" disabled={busy} on:click={() => closeOverlays()}>取消</button>
  {#if passwordPromptOpen}
    <button type="button" class="secondary-button" disabled={busy} on:click={returnToFormats}>返回选择格式</button>
  {/if}
  <button type="submit" form="export-config-form" class="primary-button" disabled={busy}>{busy ? "正在导出…" : passwordPromptOpen ? `验证并导出 ${formatLabel}` : exportPasswordConfigured ? "下一步" : "导出配置"}</button>
</footer>

<style>
  .export-config-error { margin: 0; color: var(--danger-panel-text); font-size: var(--font-size-13); }
</style>
