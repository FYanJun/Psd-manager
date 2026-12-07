<script lang="ts">
  import ConfirmationDialog from "../../src/components/ConfirmationDialog.svelte";
  import BulkPasswordDialog from "../../src/components/dialogs/BulkPasswordDialog.svelte";
  import ModalFrame from "../../src/components/ModalFrame.svelte";
  import { createPasswordController } from "../../src/lib/controllers/password-controller";
  import type { AccountPasswordState } from "../../src/lib/controllers/account-password-types";
  import type { DeviceAccount, PendingConfirmation, TypePickerScope, VaultItem } from "../../src/lib/types";

  export let record: (...args: unknown[]) => void;
  export let longLabels = false;
  export let mixedTypes = false;
  export let sharedDeviceName = false;
  export let fiveShortDevices = false;

  const account = (uuid: string, id: number, username: string): DeviceAccount => ({
    uuid, id, username, title: username || "未填写用户名", password: "fixture-old-password",
    tag: "默认", notes: "", updatedAt: "2026-11-10 10:00", passwordChangedAt: "2026-11-10 10:00", history: [],
  });
  const device = (uuid: string, id: number, deviceName: string, usernames: string[]): VaultItem => ({
    uuid, id, deviceName, title: deviceName, deviceType: "服务器", deviceTypeUuid: "type-server",
    assetCode: "", location: "", username: usernames[0], password: "fixture-old-password",
    ipAddress: `192.0.2.${id}`, tag: "默认", iconText: "服", iconClass: "blue",
    updatedAt: "2026-11-10 10:00", notes: "", history: [],
    accounts: usernames.map((username, index) => account(`${uuid}-account-${index}`, index + 1, username)),
  });
  const items = [
    device("device-a", 1, "测试设备甲", ["admin", "Admin", ""]),
    device("device-b", 2, "测试设备乙", ["admin", "operator"]),
    device("device-c", 3, "测试设备丙", ["viewer"]),
  ];
  let state: AccountPasswordState = {
    items, deviceTypeOptionsLength: 1, selectedItem: items[0], hasSelectedDevice: true,
    selectedDeviceType: "全部设备", selectedId: 1, selectedAccountId: 1, selectedAccountIds: [],
    accountForm: { id: null, username: "", password: "", tag: "", notes: "" },
    passwordForm: { password: "", reason: "", target: null },
    bulkPasswordForm: { deviceType: "全部设备", selectedKeys: [], password: "", reason: "" },
    bulkUsernameSearch: "", bulkTypeSearch: "",
    passwordVisible: false, visibleHistoryIds: [],
  };
  let openTypePicker: TypePickerScope | null = null;
  let confirmation: PendingConfirmation | null = null;
  const controller = createPasswordController({
    read: () => state,
    write: patch => { state = { ...state, ...patch }; },
    showStatus: message => record("status", message),
    copyText: () => {}, createSafetySnapshot: async () => null, offerSnapshotUndo: () => {},
    setActiveDialog: dialog => record("dialog", dialog), getActiveDialog: () => "bulk-password",
    setActivePopover: () => {}, setOpenTypePicker: scope => { openTypePicker = scope; },
    setPendingConfirmation: value => { confirmation = value; record("confirmation", value); },
    getGeneratorState: () => ({ target: "bulk-password", generatedPassword: "fixture-generated-password" }),
    generatePassword: () => {}, closeGeneratorPanel: () => {},
  });
  $: typeRows = [
    { uuid: "all", label: "全部设备", iconText: "设", color: "blue", count: fiveShortDevices ? 5 : 3 },
    { uuid: "type-server", label: "服务器", iconText: "服", color: "blue", count: (fiveShortDevices ? 5 : 3) - (mixedTypes ? 1 : 0) },
    ...(mixedTypes ? [{ uuid: "type-router", label: "路由器", iconText: "路", color: "green", count: 1 }] : []),
  ];
  function updateDeviceTypes(useMixedTypes: boolean) {
    state = { ...state, deviceTypeOptionsLength: useMixedTypes ? 2 : 1,
      items: state.items.map(item => item.uuid === "device-c"
        ? { ...item, deviceType: useMixedTypes ? "路由器" : "服务器", deviceTypeUuid: useMixedTypes ? "type-router" : "type-server" }
        : item),
    };
  }
  $: updateDeviceTypes(mixedTypes);
  function updateLabelLength(useLongLabels: boolean) {
    state = { ...state, items: state.items.map((item, index) => ({ ...item, deviceName: items[index].deviceName + (useLongLabels ? "包含较长名称用于验证标签换行和完整信息查看".repeat(3) : "") })) };
  }
  $: updateLabelLength(longLabels);
  $: if (sharedDeviceName) state = {
    ...state,
    items: state.items.map(item => item.uuid === "device-a" || item.uuid === "device-c"
      ? { ...item, deviceName: "同名 NAS", ipAddress: "192.0.2.10", accounts: [account(`${item.uuid}-account-0`, 1, "admin")] }
      : item),
  };
  function addShortDevices(enabled: boolean) {
    if (enabled) state = { ...state, items: [
      ...state.items.filter(item => item.uuid !== "device-d" && item.uuid !== "device-e"),
      device("device-d", 4, "交换机甲", ["admin"]),
      device("device-e", 5, "交换机乙", ["admin"]),
    ] };
  }
  $: addShortDevices(fiveShortDevices);
  $: derived = controller.derivePasswordState(state);
  $: view = {
    ...derived, selectedBulkTypeMeta: typeRows.find(row => row.label === state.bulkPasswordForm.deviceType),
    filteredBulkTypeRows: typeRows, revealResetToken: 0,
  };
  export function returnGeneratedPassword() {
    controller.useGeneratedPasswordForBulkUpdate();
  }
  const actions = {
    ...controller,
    closeOverlays: () => record("close"),
    openGeneratorPanel: (target: "current-account" | "bulk-password" | null = null) => record("generator", target),
    setActiveDialog: (dialog: string | null) => record("dialog", dialog),
    previewBulkAccountOperation: (operation: string, tag: string) => record("preview-account-operation", operation, tag),
    toggleTypePicker: (scope: TypePickerScope) => { openTypePicker = openTypePicker === scope ? null : scope; },
  };
</script>

<ModalFrame title="批量改密交互回归" close={() => record("close")}>
  <BulkPasswordDialog
    bind:bulkPasswordForm={state.bulkPasswordForm}
    bind:bulkUsernameSearch={state.bulkUsernameSearch}
    bind:bulkTypeSearch={state.bulkTypeSearch}
    {openTypePicker}
    {view}
    {actions}
  />
</ModalFrame>
{#if sharedDeviceName && confirmation}
  <ConfirmationDialog pendingConfirmation={confirmation} cancelPendingConfirmation={() => { confirmation = null; }}
    confirmPendingAction={() => {}} setImportConfigMode={() => {}} setXlsxOverwriteDeviceKeys={() => {}} />
{/if}
<output hidden id="bulk-fixture-state">{JSON.stringify({ form: state.bulkPasswordForm, matches: derived.bulkPasswordAllMatches.filter(match => state.bulkPasswordForm.deviceType === "全部设备" || match.deviceType === state.bulkPasswordForm.deviceType).map(match => `${match.itemUuid}:${match.accountUuid}`), selected: derived.bulkPasswordSelectedMatches.map(match => `${match.itemUuid}:${match.accountUuid}`), confirmation })}</output>
