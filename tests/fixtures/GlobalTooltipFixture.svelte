<script lang="ts">
  import GlobalTooltip from "../../src/components/GlobalTooltip.svelte";

  export let enabled = true;
  export let tooltipText = "显示密码";
  export let dynamicText = "动态提示";
  export let showDynamic = false;
  export let showTooltip = true;
  export let targetDisabled = false;
  export let onAction: (name: string) => void;
</script>

<main style="padding: 32px 120px; display: grid; gap: 24px; justify-items: start;">
  <div class="topbar">
    <button id="icon-tooltip" type="button" aria-label="复制设备名称" aria-describedby="tooltip-hint" data-tooltip="复制设备名称" data-state="caller-state" tabindex="0" on:click={() => onAction("copy")}>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4h12v12H4z" /></svg>
    </button>
  </div>
  <span id="tooltip-hint">已有说明</span>
  <button id="changing-tooltip" type="button" aria-label={tooltipText} data-tooltip={tooltipText} disabled={targetDisabled} on:click={() => onAction("toggle")}><svg width="20" height="20" aria-hidden="true" /></button>
  <button id="disabled-tooltip" type="button" aria-label="删除设备" data-tooltip="请先选择设备" data-state="disabled-by-caller" disabled on:click={() => onAction("delete")}>
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4h12v12H4z" /></svg>
  </button>
  <div id="value-tooltip" style="width:80px;overflow:hidden;white-space:nowrap" data-value-tooltip="完整连接地址.example.test/path">完整连接地址.example.test/path</div>
  <button type="button" data-testid="generated-id-tooltip" aria-label="生成标识的目标" data-tooltip="无原始 ID 的目标" on:click={() => onAction("generated")}><svg width="20" height="20" aria-hidden="true" /></button>
  <button id="labeled-tooltip" data-tooltip="保存"><svg width="20" height="20" aria-hidden="true" /><span>保存</span></button>
  <button id="reason-tooltip" disabled data-tooltip="请先选择设备" data-tooltip-reason="true">删除</button>
  <span id="complete-tooltip" data-value-tooltip="完整文字">完整文字</span>
  <div style="min-height: 24px;">
    {#if showDynamic}
      <button id="dynamic-tooltip" type="button" aria-label="动态操作" aria-describedby="tooltip-hint" data-tooltip={dynamicText} on:click={() => onAction("dynamic")}><svg width="20" height="20" aria-hidden="true" /></button>
    {/if}
  </div>
  <div id="tooltip-scroll-container" style="height: 80px; width: 260px; overflow: auto;">
    <button id="scroll-tooltip" type="button" aria-label="滚动容器内操作" data-tooltip="滚动容器内提示" on:click={() => onAction("scroll")}><svg width="20" height="20" aria-hidden="true" /></button>
    <div style="height: 320px;"></div>
    <button id="offscreen-row-tooltip" type="button" data-tooltip-viewport data-value-tooltip="很长的测试设备名称" style="display: block; width: 60px; overflow: hidden; white-space: nowrap;">很长的测试设备名称</button>
    <div style="height: 320px;"></div>
  </div>
  <button id="after-tooltip" type="button" on:click={() => onAction("after")}>后续操作</button>
</main>

{#if showTooltip}
  <GlobalTooltip {enabled} />
{/if}
