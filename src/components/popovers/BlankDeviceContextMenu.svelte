<script lang="ts">
  // 设备列表或详情空白处菜单，提供新增、排序和清空搜索入口。
  import IconEraser from "@tabler/icons-svelte/icons/eraser";
  import IconPlus from "@tabler/icons-svelte/icons/plus";
  import type { ActivePopover, DeviceType, SortMode } from "../../lib/types";
  import DeviceSortMenu from "./DeviceSortMenu.svelte";
  import MenuItem from "../MenuItem.svelte";

  export let activePopover: ActivePopover;
  export let listContextLabel: string;
  export let searchQuery: string;
  export let deviceTypeOptionsLength: number;
  export let contextDeviceType: "全部设备" | DeviceType;
  export let sortMode: SortMode;
  export let clearSearch: () => void;
  export let openAddDeviceDialog: (deviceType?: "全部设备" | DeviceType) => void;
  export let setSortMode: (mode: SortMode) => void;
  export let setActivePopover: (popover: ActivePopover | null) => void;
</script>

<div class="context-menu-title">
  <strong>{activePopover === "detail-blank-context" ? "设备账号" : listContextLabel}</strong>
</div>
{#if searchQuery.trim()}
  <MenuItem icon={IconEraser} label="清空搜索" onSelect={() => { clearSearch(); setActivePopover(null); }} />
{/if}
<MenuItem
  icon={IconPlus}
  label="新增设备"
  disabled={deviceTypeOptionsLength === 0}
  tooltip={deviceTypeOptionsLength === 0 ? "请先在左栏创建设备类型" : "新增设备"}
  onSelect={() => openAddDeviceDialog(contextDeviceType)}
/>
<div class="menu-separator"></div>
<DeviceSortMenu mode={sortMode} setMode={setSortMode} {setActivePopover} />
