<script lang="ts">
  // 设备列表栏，展示筛选结果并提供选择、排序和管理入口。
  import IconArrowsSort from "@tabler/icons-svelte/icons/arrows-sort";
  import IconPencil from "@tabler/icons-svelte/icons/pencil";
  import IconPlus from "@tabler/icons-svelte/icons/plus";
  import IconSearch from "@tabler/icons-svelte/icons/search";
  import IconTrash from "@tabler/icons-svelte/icons/trash";
  import DeviceTypeIcon from "./DeviceTypeIcon.svelte";
  import type { DeviceTypeIconPreset } from "../lib/device-type-icon-presets";
  import type { VaultItem } from "../lib/types";
  import { getAccounts } from "../lib/vault";
  import { iconColorStyle } from "../lib/color";

  export let filteredItems: VaultItem[];
  export let typeIconPresets: ReadonlyMap<string, DeviceTypeIconPreset | undefined>;
  export let selectedId = 0;
  export let searchQuery = "";
  export let hasSelectedDevice = false;
  export let deviceTypeOptionsLength = 0;
  export let listContextLabel = "";

  export let openAddDeviceDialog: () => void;
  export let openEditDeviceDialog: () => void;
  export let requestDeleteSelectedDevice: () => void;
  export let openDeviceSortPopover: (event: MouseEvent) => void;
  export let openDeviceContextMenu: (id: number, event: MouseEvent) => void;
  export let openDeviceListBlankContextMenu: (event: MouseEvent) => void;
  export let selectDevice: (id: number) => void;
</script>

<section class="item-list" aria-label="设备列表">
  <div class="list-toolbar pane-list-toolbar">
    <div class="list-context" role="group" aria-label={`当前设备范围，${filteredItems.length} 台设备`}>
      {#if searchQuery.trim()}
        <IconSearch size={21} aria-hidden="true" />
      {/if}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users focus this text to read the full scope name in its tooltip.) -->
      <span tabindex="0" data-value-tooltip={listContextLabel}>{listContextLabel}</span>
      <small aria-hidden="true">{filteredItems.length}</small>
    </div>
    <div class="toolbar-actions">
      <button class="icon-button compact-action" aria-label="新增设备" data-tooltip={deviceTypeOptionsLength === 0 ? "请先新增设备类型" : "新增设备"} disabled={deviceTypeOptionsLength === 0} on:click={() => openAddDeviceDialog()}>
        <IconPlus size={18} aria-hidden="true" />
      </button>
      <button class="icon-button compact-action" aria-label="编辑设备信息" data-tooltip={hasSelectedDevice ? "编辑设备信息" : "请先选择设备"} disabled={!hasSelectedDevice} on:click={() => openEditDeviceDialog()}>
        <IconPencil size={17} aria-hidden="true" />
      </button>
      <button class="icon-button compact-action" aria-label="删除设备" data-tooltip={hasSelectedDevice ? "删除设备" : "请先选择设备"} disabled={!hasSelectedDevice} on:click={() => requestDeleteSelectedDevice()}>
        <IconTrash size={17} aria-hidden="true" />
      </button>
      <button class="icon-button compact-action" aria-label="设备排序" data-tooltip="设备排序" on:click={openDeviceSortPopover}>
        <IconArrowsSort size={18} aria-hidden="true" />
      </button>
    </div>
  </div>

  <div class="list-scroll" role="group" aria-label="设备条目" on:contextmenu={openDeviceListBlankContextMenu}>
    {#each filteredItems as item (item.id)}
      {@const itemAccounts = getAccounts(item)}
      {@const deviceReference = item.ipAddress || item.connections?.[0]?.address || item.assetCode || item.serialNumber || item.location || item.model}
      <button
        class:selected={item.id === selectedId}
        aria-current={item.id === selectedId ? "true" : undefined}
        class="item-row"
        data-device-row-id={item.id}
        data-value-tooltip={item.deviceName}
        data-tooltip-viewport
        on:click={() => selectDevice(item.id)}
        on:contextmenu={(event) => openDeviceContextMenu(item.id, event)}
      >
        <span class={`item-icon ${item.iconClass}`} style={iconColorStyle(item.iconClass)}>
          <DeviceTypeIcon preset={typeIconPresets.get(item.deviceTypeUuid)} text={item.iconText} />
        </span>
        <span class="item-copy">
          <span class="item-primary">
            <strong>
              <span class="item-name-text">{item.deviceName}</span>
            </strong>
            <span class="item-type-pill">{item.deviceType}</span>
          </span>
          <span class="item-secondary">
            {#if deviceReference}<small class="item-reference">{deviceReference}</small>{/if}
            <small class="item-account-count">{itemAccounts.length} 个账号</small>
          </span>
        </span>
      </button>
    {/each}
  </div>
</section>
