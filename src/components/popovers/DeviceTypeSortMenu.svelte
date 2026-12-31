<script lang="ts">
  // 设备类型排序菜单，标记并切换分类列表的排序方式。
  import type { ActivePopover, DeviceTypeSortMode } from "../../lib/types";
  import MenuItem from "../MenuItem.svelte";
  import { DropdownMenu } from "bits-ui";

  export let mode: DeviceTypeSortMode;
  export let setMode: (mode: DeviceTypeSortMode) => void;
  export let setActivePopover: (popover: ActivePopover | null) => void;
  export let showTitle = false;

  function chooseMode(nextMode: DeviceTypeSortMode) {
    setMode(nextMode);
    setActivePopover(null);
  }
</script>

{#if showTitle}
  <div class="context-menu-title">
    <strong>类型排序</strong>
  </div>
{/if}
<DropdownMenu.RadioGroup bind:value={() => mode, () => {}}>
  <MenuItem icon="layout-list" label="按创建顺序" radioValue="default" checked={mode === "default"} onSelect={() => chooseMode("default")} />
  <MenuItem icon="sort-ascending-letters" label="按类型名称" radioValue="nameAsc" checked={mode === "nameAsc"} onSelect={() => chooseMode("nameAsc")} />
  <MenuItem icon="sort-descending-numbers" label="按设备数量" radioValue="countDesc" checked={mode === "countDesc"} onSelect={() => chooseMode("countDesc")} />
</DropdownMenu.RadioGroup>
