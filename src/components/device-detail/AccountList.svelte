<script lang="ts">
  // 设备账号列表，处理当前账号切换和批量选择交互。
  import IconCheck from "@tabler/icons-svelte/icons/check";
  import IconListCheck from "@tabler/icons-svelte/icons/list-check";
  import IconDeselect from "@tabler/icons-svelte/icons/deselect";
  import IconPlus from "@tabler/icons-svelte/icons/plus";
  import IconTrash from "@tabler/icons-svelte/icons/trash";
  import IconUser from "@tabler/icons-svelte/icons/user";
  import { Checkbox, Tabs } from "bits-ui";
  import type { DeviceAccount, VaultItem } from "../../lib/types";
  import type { DeviceDetailActions } from "../../lib/view-models";
  import { formatAccountTag } from "../../lib/vault";

  export let selectedItem: VaultItem;
  export let selectedAccounts: DeviceAccount[];
  export let selectedAccount: DeviceAccount;
  export let selectedAccountIds: number[];
  export let selectedAccountTargetCount: number;
  export let canDeleteSelectedAccountTargets: boolean;
  export let openAccountContextMenu: DeviceDetailActions["openAccountContextMenu"];
  export let openAddAccountDialog: DeviceDetailActions["openAddAccountDialog"];
  export let requestDeleteSelectedAccount: DeviceDetailActions["requestDeleteSelectedAccount"];
  export let toggleAccountBatchSelection: DeviceDetailActions["toggleAccountBatchSelection"];
  export let selectAllCurrentAccounts: DeviceDetailActions["selectAllCurrentAccounts"];
  export let clearAccountBatchSelection: DeviceDetailActions["clearAccountBatchSelection"];

</script>

<section class="account-section" aria-label="设备账号">
  <div class="panel-heading account-heading">
    <div class="account-heading-label">
      <IconUser size={19} aria-hidden="true" />
      <h2>账号</h2>
      {#if selectedAccountIds.length > 0}
        <span class="account-selection-hint">已选 {selectedAccountIds.length} 个</span>
      {/if}
    </div>
    <div class="account-heading-actions">
      {#if selectedAccounts.length > 1}
        <button class="secondary-button account-heading-action account-batch-action" aria-label="全选账号" data-tooltip="全选账号" on:click={() => selectAllCurrentAccounts()}>
          <IconListCheck class="account-action-compact-icon" size={15} aria-hidden="true" />
          <span>全选</span>
        </button>
        <button class="secondary-button account-heading-action account-batch-action" aria-label="清空选择" data-tooltip="清空选择" disabled={selectedAccountIds.length === 0} on:click={() => clearAccountBatchSelection()}>
          <IconDeselect class="account-action-compact-icon" size={15} aria-hidden="true" />
          <span>清空</span>
        </button>
      {/if}
      <button class="secondary-button account-heading-action account-add-action" aria-label="新增账号" data-tooltip="新增账号" on:click={() => openAddAccountDialog()}>
        <IconPlus size={15} aria-hidden="true" />
        <span>新增账号</span>
      </button>
      <button
        class="secondary-button account-heading-action danger-outline"
        aria-label={canDeleteSelectedAccountTargets ? "删除选中账号" : "请先选择账号"}
        disabled={!canDeleteSelectedAccountTargets}
        data-tooltip-reason="true" data-tooltip={canDeleteSelectedAccountTargets ? "删除选中账号" : "请先选择账号"}
        on:click={() => requestDeleteSelectedAccount()}
      >
        <IconTrash size={15} aria-hidden="true" />
        <span>{selectedAccountTargetCount > 1 ? `删除 ${selectedAccountTargetCount} 个` : "删除账号"}</span>
      </button>
    </div>
  </div>
  <Tabs.List class="account-list" aria-label="当前设备账号">
    {#if selectedAccounts.length === 0}
      <div class="account-empty-state">
        <strong>暂无账号</strong>
      </div>
    {:else}
      {#each selectedAccounts as account}
        {@const accountName = account.username || account.title || "未填写用户名"}
        {@const accountTag = formatAccountTag(account, selectedItem.deviceType, selectedItem.tag)}
        <div
          class="account-row"
          class:selected={account.id === selectedAccount.id}
          role="group"
          aria-label={`账号 ${accountName}`}
          on:contextmenu={(event) => openAccountContextMenu(account.id, event)}
        >
          <Checkbox.Root
            class="account-select-box"
            aria-label={`选择账号 ${accountName}`}
            bind:checked={() => selectedAccountIds.includes(account.id), () => toggleAccountBatchSelection(account.id)}
          >
            <span class="account-checkbox" class:checked={selectedAccountIds.includes(account.id)} aria-hidden="true">{#if selectedAccountIds.includes(account.id)}<IconCheck size={14} stroke={3} aria-hidden="true" />{/if}</span>
          </Checkbox.Root>
          <Tabs.Trigger
            value={String(account.id)}
            class="account-tab"
            data-value-tooltip={accountTag ? `${accountName} · ${accountTag}` : accountName}
            id={`account-tab-${account.id}`}
          >
            <strong>{accountName}</strong>
            {#if accountTag}<span>{accountTag}</span>{/if}
          </Tabs.Trigger>
        </div>
      {/each}
    {/if}
  </Tabs.List>
</section>
