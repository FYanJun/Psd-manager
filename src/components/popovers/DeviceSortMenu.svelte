<script lang="ts">
  // 设备排序菜单，标记并切换当前排序方式。
  import type { ActivePopover, SortMode } from "../../lib/types";
  import MenuItem from "../MenuItem.svelte";
  import { DropdownMenu } from "bits-ui";

  export let mode: SortMode;
  export let setMode: (mode: SortMode) => void;
  export let setActivePopover: (popover: ActivePopover | null) => void;
  export let showTitle = false;

  function chooseMode(nextMode: SortMode) {
    setMode(nextMode);
    setActivePopover(null);
  }
</script>

{#if showTitle}
  <div class="context-menu-title">
    <strong>设备排序</strong>
  </div>
{/if}
<DropdownMenu.RadioGroup bind:value={() => mode, () => {}}>
  <MenuItem icon="clock-down" label="按最近更新" radioValue="updatedDesc" checked={mode === "updatedDesc"} onSelect={() => chooseMode("updatedDesc")} />
  <MenuItem icon="sort-ascending-letters" label="按设备名称" radioValue="nameAsc" checked={mode === "nameAsc"} onSelect={() => chooseMode("nameAsc")} />
  <MenuItem icon="tags" label="按设备类型" radioValue="typeAsc" checked={mode === "typeAsc"} onSelect={() => chooseMode("typeAsc")} />
</DropdownMenu.RadioGroup>
