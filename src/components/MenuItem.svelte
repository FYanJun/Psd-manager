<script lang="ts">
  // 通用业务菜单项，呈现图标、选中、禁用和危险状态。
  import AppIcon from "./AppIcon.svelte";
  import type { IconName } from "../lib/icon-artwork";
  import { DropdownMenu } from "bits-ui";

  export let icon: IconName;
  export let label: string;
  export let onSelect: () => void;
  export let disabled = false;
  export let danger = false;
  export let tooltip: string | undefined = undefined;
  export let checked: boolean | undefined = undefined;
  export let radioValue: string | undefined = undefined;
  export let closeOnSelect = true;
</script>

<svelte:component this={radioValue === undefined ? DropdownMenu.Item : DropdownMenu.RadioItem}
  class={`menu-item${danger ? " danger-menu-item" : ""}${checked === true ? " selected" : ""}`}
  value={radioValue ?? ""}
  {disabled}
  data-tooltip={tooltip}
  {onSelect}
  {closeOnSelect}
  textValue={label}
>
  {#snippet child({ props })}
    <button {...props} type="button" {disabled}>
      <AppIcon name={icon} size={16} />
      <span>{label}</span>
      {#if checked === true}<AppIcon name="check" size={16} class="menu-item-check" />{/if}
    </button>
  {/snippet}
</svelte:component>
