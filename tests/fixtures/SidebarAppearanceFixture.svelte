<script lang="ts">
  import SidebarPane from "../../src/components/SidebarPane.svelte";
  import type { DeviceTypeMeta } from "../../src/lib/types";

  export let width = 280;
  export let selectedDeviceType = "全部设备";
  export let rows: Array<DeviceTypeMeta & { count: number }> = [];
  export let record: (action: string, target?: string) => void;

  function selectDeviceType(label: string) {
    selectedDeviceType = label;
    record("select", label);
  }

  function openTypeContextMenu(label: string, event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    record("context", label);
  }
</script>

<div style:width={`${width}px`} style:height="680px">
  <SidebarPane
    deviceTypeRows={rows}
    {selectedDeviceType}
    selectedTypeDeviceCount={rows.find(row => row.label === selectedDeviceType)?.count ?? 0}
    canDeleteSelectedDeviceType={false}
    {selectDeviceType}
    {openTypeContextMenu}
    openTypeBlankContextMenu={(event) => { event.preventDefault(); record("blank", selectedDeviceType); }}
    openAddTypeDialog={() => record("add")}
    openEditTypeDialog={() => record("edit", selectedDeviceType)}
    requestDeleteSelectedType={() => record("delete", selectedDeviceType)}
    openTypeSortPopover={() => record("sort")}
  />
</div>
