<script lang="ts">
  // 通用设置操作行，展示图标和名称并触发对应操作。
  import type { Icon } from "@tabler/icons-svelte";

  export let icon: Icon;
  export let label: string;
  export let disabled = false;
  export let onSelect: () => void;
</script>

<button class="settings-action-row" type="button" {disabled} on:click={() => onSelect()}>
  <span class="settings-action-icon" aria-hidden="true"><svelte:component this={icon} size={17} aria-hidden="true" /></span>
  <strong>{label}</strong>
</button>

<style>
  .settings-action-row { display: flex; align-items: center; gap: 12px; min-height: 48px; width: 100%; border-bottom: 1px solid var(--border); padding: 8px 0; color: var(--app-text); background: transparent; text-align: left; transition: color 120ms ease, background 120ms ease; }
  .settings-action-row:disabled { opacity: .55; cursor: not-allowed; }
  .settings-action-row:hover:not(:disabled) { color: var(--blue); background: var(--control-hover); }
  .settings-action-row:active { transform: translateY(1px); }
  .settings-action-row:focus-visible { outline: 0; box-shadow: inset 0 0 0 2px var(--accent-focus); }
  .settings-action-icon { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; width: 28px; height: 28px; color: var(--blue); }
  .settings-action-row strong { color: var(--text-strong); font-size: var(--font-size-14); font-weight: var(--weight-medium); }
</style>
