<script lang="ts">
  // 设备操作菜单，提供编辑、复制、删除和排序入口。
  import type { ActivePopover } from "../../lib/types";
  import MenuItem from "../MenuItem.svelte";

  export let selectedDeviceName: string;
  export let hasSelectedDevice: boolean;
  export let openEditDeviceDialog: () => void;
  export let requestDeleteSelectedDevice: () => void;
  export let copySelectedDeviceInfo: () => void;
  export let setActivePopover: (popover: ActivePopover | null) => void;
</script>

<div class="context-menu-title">
  <strong>{selectedDeviceName || "设备操作"}</strong>
</div>
<MenuItem icon="pencil" label="编辑设备信息" disabled={!hasSelectedDevice} tooltip={hasSelectedDevice ? "编辑设备信息" : "请先选择设备"} onSelect={() => openEditDeviceDialog()} />
<MenuItem icon="copy" label="复制设备信息" disabled={!hasSelectedDevice} tooltip={hasSelectedDevice ? "复制设备信息" : "请先选择设备"} onSelect={() => copySelectedDeviceInfo()} />
<MenuItem
  icon="trash"
  label="删除设备"
  danger
  disabled={!hasSelectedDevice}
  tooltip={hasSelectedDevice ? "删除设备" : "请先选择设备"}
  onSelect={() => requestDeleteSelectedDevice()}
/>
<div class="menu-separator"></div>
<MenuItem icon="arrows-sort" label="设备排序" closeOnSelect={false} onSelect={() => setActivePopover("device-sort")} />
