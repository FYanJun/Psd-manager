<script lang="ts">
  import { Tabs } from "bits-ui";
  import ActionPopover from "../../src/components/ActionPopover.svelte";
  import AccountList from "../../src/components/device-detail/AccountList.svelte";
  import AccountDetail from "../../src/components/device-detail/AccountDetail.svelte";
  import GlobalTooltip from "../../src/components/GlobalTooltip.svelte";
  import ConfirmationDialog from "../../src/components/ConfirmationDialog.svelte";
  import ExportConfigDialog from "../../src/components/dialogs/ExportConfigDialog.svelte";
  import type { ActivePopover, DeviceAccount, VaultItem } from "../../src/lib/types";

  export let mode = "menu";
  export let record: (name: string, value?: unknown) => void;
  export let historyWidth = 400;
  export let historyRevealed = false;
  export let historyPassword = "Old-History-Password-0123456789";
  export let historyNewPassword = "New-History-Password-9876543210";
  $: historyRows = [{ id: 11, password: historyPassword, newPassword: historyNewPassword, reason: "测试更新", changedAt: "2026-10-21 12:00" }];
  let activePopover: ActivePopover = null;
  let position = { top: 100, left: 40 };
  let sortMode = "updatedDesc";
  const accounts = [
    { id: 1, username: "alpha", tag: "", title: "", notes: "", password: "", updatedAt: "", history: [] },
    { id: 2, username: "beta", tag: "", title: "", notes: "", password: "", updatedAt: "", history: [] },
    { id: 3, username: "gamma", tag: "", title: "", notes: "", password: "", updatedAt: "", history: [] },
  ] as unknown as DeviceAccount[];
  const device = { deviceType: "服务器", tag: "" } as VaultItem;
  let selectedAccount = accounts[0];
  let selectedAccountIds: number[] = [];
  let importConfigMode: "add-missing" | "replace" = "add-missing";
  let exportConfigFormat: "json" | "yaml" | "xlsx" = "json";
  const noop = () => {};
  const actions = {
    setActivePopover: (next: ActivePopover) => { activePopover = next; },
    setSortMode: (value: string) => { sortMode = value; record("sort", value); },
    setDeviceTypeSortMode: noop, selectDeviceType: noop, openEditTypeDialog: noop,
    requestDeleteDeviceType: noop, canDeleteDeviceType: () => false, getDeviceTypeCount: () => 0,
    openAddTypeDialog: noop, clearSearch: noop, openAddDeviceDialog: noop,
    openEditDeviceDialog: () => record("edit"), requestDeleteSelectedDevice: noop,
    copySelectedDeviceInfo: () => record("copy"), openPasswordDialog: noop, copySelectedAccountInfo: noop,
    openEditAccountDialog: noop, requestDeleteSelectedAccount: noop,
    editCopy: noop, editCut: noop, editPaste: noop, editSelectAll: noop, editClearSearch: noop,
  };
  $: model = { activePopover, popoverPosition: position, sortMode, deviceTypeSortMode: "default",
    contextDeviceType: "全部设备", selectedDeviceType: "全部设备", searchQuery: "",
    listContextLabel: "设备", selectedDeviceName: "测试设备", selectedAccountLabel: "alpha",
    selectedAccountHasPassword: false, deviceTypeOptionsLength: 2, hasSelectedDevice: true, editableContext: null };
  function openMenu(event: MouseEvent) {
    activePopover = activePopover === "device-actions" ? null : "device-actions";
    position = { top: 100, left: 40, reference: event.currentTarget as HTMLElement };
  }
  function contextMenu(event: MouseEvent) {
    event.preventDefault();
    position = { top: event.clientY, left: event.clientX, contextElement: event.currentTarget as HTMLElement };
    activePopover = "device-actions";
  }
</script>

{#if mode === "menu"}
  <button id="menu-origin" onclick={openMenu}>设备操作入口</button>
  <button id="outside">外部操作</button>
  <div id="context-region" role="region" aria-label="右键测试区域" oncontextmenu={contextMenu} style="width:400px;height:160px">右键区域</div>
  <ActionPopover model={model as any} actions={actions as any} />
{:else if mode === "tabs"}
  <Tabs.Root orientation="vertical" bind:value={() => String(selectedAccount.id), value => {
    selectedAccount = accounts.find(account => account.id === Number(value))!; record("account", value);
  }}>
    <AccountList selectedItem={device} selectedAccounts={accounts} {selectedAccount} {selectedAccountIds}
      selectedAccountTargetCount={1} canDeleteSelectedAccountTargets={true} openAccountContextMenu={noop}
      openAddAccountDialog={noop} requestDeleteSelectedAccount={noop}
      selectAllCurrentAccounts={() => { selectedAccountIds = accounts.map(account => account.id); }}
      clearAccountBatchSelection={() => { selectedAccountIds = []; }} toggleAccountBatchSelection={id => {
        selectedAccountIds = selectedAccountIds.includes(id) ? [] : [id]; record("batch", id);
      }} />
    <AccountDetail {selectedAccount} sortedHistory={[]} historySortDesc={false} visibleHistoryIds={[]}
      passwordStrength="" copyText={noop} maskPassword={() => ""} toggleHistoryPassword={noop}
      requestRestoreHistoryPassword={noop} toggleHistorySort={noop} />
  </Tabs.Root>
{:else if mode === "history"}
  <div style={`width: ${historyWidth}px`}>
    <Tabs.Root value="1">
      <AccountDetail selectedAccount={{ ...accounts[0], history: historyRows }} sortedHistory={historyRows}
        historyOpen={true} historySortDesc={false} visibleHistoryIds={historyRevealed ? [11] : []}
        passwordStrength="" copyText={noop} maskPassword={() => "••••••••"}
        toggleHistoryPassword={() => { historyRevealed = !historyRevealed; }}
        requestRestoreHistoryPassword={noop} toggleHistorySort={noop} />
    </Tabs.Root>
  </div>
  <GlobalTooltip />
{:else if mode === "import"}
  <ConfirmationDialog pendingConfirmation={{ action: "import-config", title: "导入配置", message: "确认导入", detail: "", confirmLabel: "导入" }}
    {importConfigMode} setImportConfigMode={value => { importConfigMode = value; record("import", value); }}
    cancelPendingConfirmation={() => record("cancel")} confirmPendingAction={() => record("confirm")} />
{:else if mode === "export"}
  <ExportConfigDialog bind:exportConfigFormat closeOverlays={noop}
    exportConfig={async format => { record("export", format); return null; }} />
{/if}
