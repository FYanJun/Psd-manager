<script lang="ts">
  // 设备分类侧栏，展示各类设备数量并提供切换和分类管理入口。
  import IconArrowsSort from "@tabler/icons-svelte/icons/arrows-sort";
  import IconLayoutGrid from "@tabler/icons-svelte/icons/layout-grid";
  import IconLayoutSidebarLeftCollapse from "@tabler/icons-svelte/icons/layout-sidebar-left-collapse";
  import IconLayoutSidebarLeftExpand from "@tabler/icons-svelte/icons/layout-sidebar-left-expand";
  import IconPencil from "@tabler/icons-svelte/icons/pencil";
  import IconPlus from "@tabler/icons-svelte/icons/plus";
  import IconTrash from "@tabler/icons-svelte/icons/trash";
  import { getDefaultDeviceTypeIconText } from "../lib/device-type-initial";
  import type { DeviceType, DeviceTypeMeta } from "../lib/types";
  import { typeColorClass, typeColorStyle } from "../lib/color";

  export let deviceTypeRows: Array<DeviceTypeMeta & { count: number }>;
  export let selectedDeviceType: "全部设备" | DeviceType;
  export let selectedTypeDeviceCount = 0;
  export let canDeleteSelectedDeviceType = false;
  export let collapsed = false;
  export let toggleCollapsed: (() => void) | undefined = undefined;

  export let openTypeBlankContextMenu: (event: MouseEvent) => void;
  export let openAddTypeDialog: () => void;
  export let openEditTypeDialog: (deviceType?: DeviceType) => void;
  export let requestDeleteSelectedType: () => void;
  export let openTypeSortPopover: (event: MouseEvent) => void;
  export let selectDeviceType: (deviceType: "全部设备" | DeviceType) => void;
  export let openTypeContextMenu: (deviceType: "全部设备" | DeviceType, event: MouseEvent) => void;
</script>

<aside class="sidebar" class:is-collapsed={collapsed} class:has-collapse-toggle={!!toggleCollapsed} aria-label="设备类型" on:contextmenu={openTypeBlankContextMenu}>
  {#if toggleCollapsed}
    <button
      type="button"
      class="icon-button compact-action sidebar-collapse-toggle"
      aria-label={collapsed ? "展开左栏" : "收起左栏"}
      aria-expanded={!collapsed}
      data-tooltip={collapsed ? "展开左栏" : "收起左栏"}
      on:click={toggleCollapsed}
    >
      {#if collapsed}<IconLayoutSidebarLeftExpand size={18} aria-hidden="true" />{:else}<IconLayoutSidebarLeftCollapse size={18} aria-hidden="true" />{/if}
    </button>
  {/if}
  <div class="pane-header sidebar-pane-header">
    <div class="sidebar-pane-title">
      <h2>设备类型</h2>
    </div>
    <div class="pane-actions">
      <button class="icon-button compact-action" aria-label="新增设备类型" data-tooltip="新增设备类型" on:click={() => openAddTypeDialog()}>
        <IconPlus size={18} aria-hidden="true" />
      </button>
      <button class="icon-button compact-action sidebar-edit-action" aria-label="编辑设备类型" data-tooltip="编辑设备类型" disabled={selectedDeviceType === "全部设备"} on:click={() => openEditTypeDialog()}>
        <IconPencil size={17} aria-hidden="true" />
      </button>
      <button
        class="icon-button compact-action sidebar-delete-action"
        aria-label="删除设备类型"
        disabled={!canDeleteSelectedDeviceType}
        data-tooltip={selectedDeviceType === "全部设备" ? "全部设备不能删除" : selectedTypeDeviceCount > 0 ? "该类型下还有设备，不能直接删除" : "删除设备类型"}
        on:click={() => requestDeleteSelectedType()}
      >
        <IconTrash size={17} aria-hidden="true" />
      </button>
      <button class="icon-button compact-action sidebar-sort-action" aria-label="类型排序" data-tooltip="类型排序" on:click={openTypeSortPopover}>
        <IconArrowsSort size={18} aria-hidden="true" />
      </button>
    </div>
  </div>

  <div class="device-type-list">
    {#each deviceTypeRows as type}
      <button
        class:selected={selectedDeviceType === type.label}
        class="device-type-row"
        aria-label={`${type.label}，${type.count} 台设备`}
        aria-current={selectedDeviceType === type.label ? "true" : undefined}
        data-tooltip={`${type.label} · ${type.count} 台设备`}
        data-tooltip-icon={collapsed ? "true" : undefined}
        on:click={() => selectDeviceType(type.label)}
        on:contextmenu={(event) => openTypeContextMenu(type.label, event)}
      >
        <span class={`type-icon ${typeColorClass(type.color)}`} style={typeColorStyle(type.color)} aria-hidden="true">
          {#if type.label === "全部设备"}
            <IconLayoutGrid size="80%" stroke={1.75} aria-hidden="true" />
          {:else}
            {getDefaultDeviceTypeIconText(type.label)}
          {/if}
        </span>
        <span class="type-copy">
          <strong>{type.label}</strong>
        </span>
        <span class="type-count" aria-hidden="true">{type.count}</span>
      </button>
    {/each}
  </div>
</aside>
