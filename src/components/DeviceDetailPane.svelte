<script lang="ts">
  // 设备详情栏，组合设备信息、账号列表和所选账号的详情。
  import IconCopy from "@tabler/icons-svelte/icons/copy";
  import IconKey from "@tabler/icons-svelte/icons/key";
  import IconPencil from "@tabler/icons-svelte/icons/pencil";
  import IconZoomCancel from "@tabler/icons-svelte/icons/zoom-cancel";
  import IconServer from "@tabler/icons-svelte/icons/server";
  import AccountDetail from "./device-detail/AccountDetail.svelte";
  import AccountList from "./device-detail/AccountList.svelte";
  import DeviceInfoCard from "./device-detail/DeviceInfoCard.svelte";
  import DeviceTypeIcon from "./DeviceTypeIcon.svelte";
  import type { DeviceAccount, PasswordHistory, VaultItem } from "../lib/types";
  import type { DeviceDetailActions, DeviceDetailModel } from "../lib/view-models";
  import { iconColorStyle } from "../lib/color";
  import { Tabs } from "bits-ui";

  export let passwordVisible = false;
  export let historyOpen = false;
  export let model: DeviceDetailModel;
  export let actions: DeviceDetailActions;

  function fitDetailActions(element: HTMLElement) {
    let frame: number | null = null;
    function measure() {
      frame = null;
      const mirror = element.cloneNode(true) as HTMLElement;
      mirror.classList.remove("actions-collapsed");
      mirror.setAttribute("aria-hidden", "true");
      mirror.inert = true;
      mirror.style.cssText = "position:fixed;visibility:hidden;pointer-events:none;width:max-content;max-width:none;top:0;left:0;";
      for (const node of [mirror, ...mirror.querySelectorAll<HTMLElement>("*")]) {
        node.removeAttribute("id");
        node.removeAttribute("data-tooltip");
        node.removeAttribute("data-value-tooltip");
        node.removeAttribute("data-tooltip-trigger");
      }
      const identity = mirror.querySelector<HTMLElement>(".detail-header-identity");
      if (identity) {
        identity.style.flex = "0 0 auto";
        identity.style.width = "max-content";
      }
      element.parentElement?.append(mirror);
      const requiredWidth = mirror.getBoundingClientRect().width;
      mirror.remove();
      element.classList.toggle("actions-collapsed", requiredWidth > element.getBoundingClientRect().width + 1);
    }
    function schedule() {
      if (frame === null) frame = requestAnimationFrame(measure);
    }
    const resizeObserver = new ResizeObserver(schedule);
    resizeObserver.observe(element);
    for (const node of element.querySelectorAll("h1, .identity-subtitle, .detail-actions span")) resizeObserver.observe(node);
    const mutationObserver = new MutationObserver(schedule);
    mutationObserver.observe(element, { subtree: true, childList: true, characterData: true });
    schedule();
    return {
      destroy() {
        resizeObserver.disconnect();
        mutationObserver.disconnect();
        if (frame !== null) cancelAnimationFrame(frame);
      },
    };
  }

  let hasSelectedDevice: boolean;
  let hasDevices: boolean;
  let hasDeviceTypes: boolean;
  let searchQuery: string;
  let selectedItem: VaultItem;
  let selectedAccounts: DeviceAccount[];
  let selectedAccount: DeviceAccount;
  let selectedAccountIds: number[];
  let selectedAccountTargetCount: number;
  $: editAccountLabel = selectedAccountTargetCount === 1 ? "编辑账号"
    : selectedAccountTargetCount > 1 ? "编辑账号前请只选择一个账号" : "请先新增账号";
  let copyableAccountTargetCount: number;
  let canDeleteSelectedAccountTargets: boolean;
  let sortedHistory: PasswordHistory[];
  let historySortDesc: boolean;
  let visibleHistoryIds: number[];
  let passwordStrength: string;
  let openDetailBlankContextMenu: DeviceDetailActions["openDetailBlankContextMenu"];
  let openAccountContextMenu: DeviceDetailActions["openAccountContextMenu"];
  let openAddAccountDialog: DeviceDetailActions["openAddAccountDialog"];
  let openPasswordDialog: DeviceDetailActions["openPasswordDialog"];
  let copySelectedAccountInfo: DeviceDetailActions["copySelectedAccountInfo"];
  let openEditAccountDialog: DeviceDetailActions["openEditAccountDialog"];
  let requestDeleteSelectedAccount: DeviceDetailActions["requestDeleteSelectedAccount"];
  let copyText: DeviceDetailActions["copyText"];
  let selectAccount: DeviceDetailActions["selectAccount"];
  let toggleAccountBatchSelection: DeviceDetailActions["toggleAccountBatchSelection"];
  let selectAllCurrentAccounts: DeviceDetailActions["selectAllCurrentAccounts"];
  let clearAccountBatchSelection: DeviceDetailActions["clearAccountBatchSelection"];
  let maskPassword: DeviceDetailActions["maskPassword"];
  let toggleHistoryPassword: DeviceDetailActions["toggleHistoryPassword"];
  let requestRestoreHistoryPassword: DeviceDetailActions["requestRestoreHistoryPassword"];
  let toggleHistorySort: DeviceDetailActions["toggleHistorySort"];
  let clearSearch: DeviceDetailActions["clearSearch"];
  let openAddDeviceDialog: DeviceDetailActions["openAddDeviceDialog"];

  $: ({ hasSelectedDevice, hasDevices, hasDeviceTypes, searchQuery, selectedItem, selectedAccounts, selectedAccount,
    selectedAccountIds, selectedAccountTargetCount, copyableAccountTargetCount,
    canDeleteSelectedAccountTargets, sortedHistory, historySortDesc, visibleHistoryIds,
    passwordStrength } = model);
  $: ({ openDetailBlankContextMenu, openAccountContextMenu, openAddAccountDialog, openPasswordDialog,
    copySelectedAccountInfo, openEditAccountDialog, requestDeleteSelectedAccount, copyText,
    selectAccount, toggleAccountBatchSelection, selectAllCurrentAccounts, clearAccountBatchSelection,
    maskPassword, toggleHistoryPassword, requestRestoreHistoryPassword, toggleHistorySort,
    clearSearch, openAddDeviceDialog } = actions);

</script>

<section class="detail-pane" class:no-device={!hasSelectedDevice} aria-label="设备详情" on:contextmenu={openDetailBlankContextMenu}>
  {#if hasSelectedDevice}
    <div class="detail-topline" use:fitDetailActions>
      <div class="detail-header-identity">
        <span class={`detail-icon ${selectedItem.iconClass}`} style={iconColorStyle(selectedItem.iconClass)}>
          <DeviceTypeIcon preset={model.selectedTypeIconPreset} text={selectedItem.iconText} />
        </span>
        <div class="detail-header-copy">
          <h1>{selectedItem.deviceName}</h1>
          <p class="identity-subtitle">
            <span>{selectedItem.deviceType}</span>
            <span>{selectedAccounts.length} 个账号</span>
          </p>
        </div>
      </div>
      <div class="detail-actions">
        <button class="tool-button update-password-action" aria-label={selectedAccountTargetCount > 0 ? "更新密码" : "请先新增账号"} data-tooltip-reason="true" data-tooltip={selectedAccountTargetCount > 0 ? "更新密码" : "请先新增账号"} disabled={selectedAccountTargetCount === 0} on:click={() => openPasswordDialog()}>
          <IconKey size={19} aria-hidden="true" />
          <span>{selectedAccountTargetCount > 1 ? `更新 ${selectedAccountTargetCount} 个` : "更新密码"}</span>
        </button>
        <button class="tool-button detail-copy-action" aria-label={copyableAccountTargetCount > 0 ? "复制账号密码" : selectedAccountTargetCount > 0 ? "所选账号未设置密码" : "请先新增账号"} data-tooltip-reason="true" data-tooltip={copyableAccountTargetCount > 0 ? "复制账号密码" : selectedAccountTargetCount > 0 ? "所选账号未设置密码" : "请先新增账号"} disabled={copyableAccountTargetCount === 0} on:click={() => copySelectedAccountInfo()}>
          <IconCopy size={20} aria-hidden="true" />
          <span>{copyableAccountTargetCount > 1 ? `复制 ${copyableAccountTargetCount} 个` : "复制账号密码"}</span>
        </button>
        <button class="tool-button detail-edit-action" aria-label={editAccountLabel} data-tooltip-reason="true" data-tooltip={editAccountLabel} disabled={selectedAccountTargetCount !== 1} on:click={() => openEditAccountDialog()}>
          <IconPencil size={20} aria-hidden="true" />
          <span>编辑账号</span>
        </button>
      </div>
    </div>

    <Tabs.Root class="detail-scroll" role="group" aria-label="当前设备详情" orientation="vertical" bind:value={() => String(selectedAccount.id), (value) => selectAccount(Number(value))}>
      <DeviceInfoCard {selectedItem} {copyText} />

      <AccountList
        {selectedItem}
        {selectedAccounts}
        {selectedAccount}
        {selectedAccountIds}
        {selectedAccountTargetCount}
        {canDeleteSelectedAccountTargets}
        {openAccountContextMenu}
        {openAddAccountDialog}
        {requestDeleteSelectedAccount}
        {toggleAccountBatchSelection}
        {selectAllCurrentAccounts}
        {clearAccountBatchSelection}
      />

      <AccountDetail
        bind:passwordVisible
        bind:historyOpen
        {selectedAccount}
        {sortedHistory}
        {historySortDesc}
        {visibleHistoryIds}
        {passwordStrength}
        {copyText}
        {maskPassword}
        {toggleHistoryPassword}
        {requestRestoreHistoryPassword}
        {toggleHistorySort}
      />
    </Tabs.Root>
  {:else}
    {@const hasSearch = Boolean(searchQuery.trim())}
    <div class="detail-empty-state">
      <span class="empty-state-icon" aria-hidden="true">
        {#if hasSearch}
          <IconZoomCancel size={34} aria-hidden="true" />
        {:else}
          <IconServer size={34} aria-hidden="true" />
        {/if}
      </span>
      {#if hasSearch}
        <h1>没有匹配的设备资产</h1>
      {:else if !hasDeviceTypes}
        <h1>资产库为空</h1>
      {:else if hasDevices}
        <h1>当前类型暂无设备</h1>
      {:else}
        <h1>暂无设备</h1>
      {/if}
      <div class="empty-state-actions">
        {#if hasSearch}
          <button class="primary-button" on:click={() => clearSearch()}>清空搜索</button>
        {/if}
        <button class:primary-button={!hasSearch} class:secondary-button={hasSearch} on:click={() => openAddDeviceDialog()}>{!hasDeviceTypes ? "新增设备类型" : hasDevices ? "新增设备" : "新增第一台设备"}</button>
      </div>
    </div>
  {/if}
</section>
