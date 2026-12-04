<script lang="ts">
  // 通用设置开关，展示说明和当前状态并通知调用方处理切换。
  import { Switch } from "bits-ui";

  let { label, description, checked, disabled = false, muted = false, onChange }: {
    label: string;
    description?: string;
    checked: boolean;
    disabled?: boolean;
    muted?: boolean;
    onChange: (value: boolean) => void | Promise<void>;
  } = $props();

  const descriptionId = $props.id();

</script>

<label class="settings-switch-row" class:settings-switch-row-disabled={muted}>
  <span class="settings-switch-copy"><strong>{label}</strong>{#if description}<small id={descriptionId}>{description}</small>{/if}</span>
  <span class="settings-switch">
    <Switch.Root class="settings-switch-track" bind:checked={() => checked, onChange} {disabled} aria-label={label} aria-describedby={description ? descriptionId : undefined}>
      <Switch.Thumb class="settings-switch-thumb" aria-hidden="true" />
    </Switch.Root>
  </span>
</label>

<style>
  .settings-switch-row { display: flex; align-items: center; justify-content: space-between; gap: 20px; min-height: 56px; width: 100%; border-bottom: 1px solid var(--border); padding: 13px 0; }
  .settings-switch-row-disabled { opacity: .62; }
  .settings-switch-copy { display: grid; gap: 4px; min-width: 0; }
  .settings-switch-row strong { color: var(--text-strong); font-size: var(--font-size-14); font-weight: var(--weight-medium); }
  .settings-switch-row small { color: var(--muted); font-size: var(--font-size-12); }
  .settings-switch { position: relative; display: inline-flex; flex: 0 0 auto; width: 42px; height: 24px; }
  .settings-switch:has(:global(button:focus-visible)) { outline: 0; box-shadow: inset 0 0 0 2px var(--accent-focus); }
  .settings-switch :global(.settings-switch-track) { --button-hover-fill: color-mix(in srgb, var(--surface-subtle) 85%, var(--muted)); --button-pressed-fill: color-mix(in srgb, var(--surface-subtle) 75%, var(--muted)); display: block; width: 42px; height: 24px; padding: 3px; border: 1px solid var(--field-border); border-radius: 999px; background: var(--surface-subtle); transition: background 120ms ease, border-color 120ms ease; }
  .settings-switch :global(.settings-switch-thumb) { display: block; width: 16px; height: 16px; border-radius: 50%; background: var(--muted); box-shadow: 0 1px 2px rgba(0, 0, 0, .18); transition: transform 120ms ease, background 120ms ease; }
  .settings-switch :global(.settings-switch-track[data-state="checked"]) { --button-hover-fill: var(--primary-fill-hover); --button-pressed-fill: color-mix(in srgb, var(--primary-fill-hover) 90%, black); border-color: var(--primary-fill); background: var(--primary-fill); }
  .settings-switch :global(.settings-switch-track:not(:disabled):hover) { background: var(--button-hover-fill); }
  .settings-switch :global(.settings-switch-track:not(:disabled):active) { background: var(--button-pressed-fill); }
  .settings-switch :global(.settings-switch-thumb[data-state="checked"]) { background: var(--primary-text, #fff); transform: translateX(18px); }
  @media (max-width: 430px) { .settings-switch-row { gap: 10px; } }
</style>
