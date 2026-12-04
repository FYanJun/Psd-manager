<script lang="ts">
  // 分类侧栏空白处菜单，提供新增类型和切换分类排序入口。
  import IconPlus from "@tabler/icons-svelte/icons/plus";
  import type { ActivePopover, DeviceTypeSortMode } from "../../lib/types";
  import DeviceTypeSortMenu from "./DeviceTypeSortMenu.svelte";
  import MenuItem from "../MenuItem.svelte";

  export let deviceTypeSortMode: DeviceTypeSortMode;
  export let openAddTypeDialog: () => void;
  export let setDeviceTypeSortMode: (mode: DeviceTypeSortMode) => void;
  export let setActivePopover: (popover: ActivePopover | null) => void;
</script>

<div class="context-menu-title">
  <strong>设备类型</strong>
</div>
<MenuItem icon={IconPlus} label="新增设备类型" onSelect={() => openAddTypeDialog()} />
<div class="menu-separator"></div>
<DeviceTypeSortMenu mode={deviceTypeSortMode} setMode={setDeviceTypeSortMode} {setActivePopover} />
