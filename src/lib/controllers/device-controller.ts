// 负责设备增删改、表单校验和批量编辑。

import type { StatusOperation, StatusReporter } from "../status-presentation";
import type { ReportFormValidationError } from "../form-validation";
import { formatDateTime } from "../utils";
import { bulkDeviceEditFields } from "../device-commands";
import {
  DEVICE_IP_ADDRESS_ERROR,
  getDeviceConnectionIssue,
  getTextInputValidationError,
  INPUT_LIMITS,
  isValidConnectionAddress,
} from "../input-validation";
import { DEVICE_IP_ADDRESS_LABEL } from "../constants";
import type {
  ActiveDialog,
  ActivePopover,
  BulkDeviceEditField,
  DeviceAccount,
  DeviceForm,
  DeviceType,
  DeviceTypeMeta,
  PendingConfirmation,
  TypePickerScope,
  VaultItem,
} from "../types";
import { createUuid } from "../uuid";
import { countAccountHistory, createEmptyDeviceForm, getAccounts, syncItemWithAccounts } from "../vault";

export type DeviceControllerState = {
  items: VaultItem[];
  selectedItem: VaultItem;
  selectedAccounts: DeviceAccount[];
  selectedDeviceType: "全部设备" | DeviceType;
  selectedId: number;
  selectedAccountId: number;
  selectedAccountIds: number[];
  searchQuery: string;
  hasSelectedDevice: boolean;
  deviceTypeOptions: DeviceTypeMeta[];
  deviceForm: DeviceForm;
  activeDialog: ActiveDialog;
  activePopover: ActivePopover;
  openTypePicker: TypePickerScope | null;
  deviceTypeSearch: string;
};

function getDeviceMetadata(form: DeviceForm) {
  const connections = (form.connections ?? []).map(({ name, address }) => ({
    name: name.trim(),
    address: address.trim(),
  }));
  return {
    serialNumber: form.serialNumber?.trim() || undefined,
    model: form.model?.trim() || undefined,
    connections: connections.length ? connections : undefined,
  };
}

function describeConnections(connections: VaultItem["connections"]) {
  return connections?.map(({ name, address }) => `${name}：${address}`).join("；") ?? "";
}

export type DeviceControllerPatch = Partial<Pick<
  DeviceControllerState,
  | "items"
  | "selectedDeviceType"
  | "selectedId"
  | "selectedAccountId"
  | "selectedAccountIds"
  | "searchQuery"
  | "deviceForm"
  | "activeDialog"
  | "activePopover"
  | "openTypePicker"
  | "deviceTypeSearch"
>>;

export type DeviceControllerPort = {
  read(): DeviceControllerState;
  write(patch: DeviceControllerPatch): void;
  getTypeMeta(deviceType: string): DeviceTypeMeta;
  iconClassForType(deviceType: string): string;
  openAddTypeDialog(): void;
  showStatus: StatusReporter;
  reportValidationError?: ReportFormValidationError;
  createSafetySnapshot(reason: string): Promise<{ id: string } | null>;
  offerSnapshotUndo(snapshotId: string, message: string, operation: StatusOperation): void;
  setPendingConfirmation(confirmation: PendingConfirmation): void;
};

export function createDeviceController(port: DeviceControllerPort) {
  function reportFieldError(field: string, message: string) {
    if (port.reportValidationError) port.reportValidationError("device", field, message);
    else port.showStatus(message, 5000, "", null, { tone: "warning", operation: "general" });
  }

  function openAddDialog(deviceType = port.read().selectedDeviceType) {
    const state = port.read();
    port.write({ activePopover: null, openTypePicker: null, deviceTypeSearch: "" });
    if (state.deviceTypeOptions.length === 0) {
      port.openAddTypeDialog();
      return;
    }
    const form = createEmptyDeviceForm();
    form.deviceType = deviceType !== "全部设备" ? deviceType : state.deviceTypeOptions[0]?.label ?? "";
    port.write({ deviceForm: form, activeDialog: "device" });
  }

  function openEditDialog() {
    const state = port.read();
    port.write({ activePopover: null });
    if (!state.hasSelectedDevice) {
      port.showStatus("请先选择设备", undefined, "", null, { tone: "warning", operation: "general" });
      return;
    }
    port.write({
      openTypePicker: null,
      deviceTypeSearch: "",
      deviceForm: {
        id: state.selectedItem.id,
        deviceName: state.selectedItem.deviceName,
        deviceType: state.selectedItem.deviceType,
        assetCode: state.selectedItem.assetCode,
        serialNumber: state.selectedItem.serialNumber ?? "",
        model: state.selectedItem.model ?? "",
        connections: (state.selectedItem.connections ?? []).map(connection => ({ ...connection })),
        location: state.selectedItem.location,
        ipAddress: state.selectedItem.ipAddress,
        notes: state.selectedItem.notes,
      },
      activeDialog: "device",
    });
  }

  function hasDuplicateName(name: string, deviceType: string, currentId: number | null) {
    const normalizedName = name.trim();
    const normalizedType = deviceType.trim();
    return port.read().items.some((item) =>
      item.id !== currentId
      && item.deviceName.trim() === normalizedName
      && item.deviceType.trim() === normalizedType
    );
  }

  function validateDeviceForSave(form: DeviceForm) {
    if (form.id) {
      const currentItem = port.read().items.find((item) => item.id === form.id);
      if (currentItem) form.deviceType = currentItem.deviceType;
    }
    const name = form.deviceName.trim();
    if (!name) {
      reportFieldError("deviceName", "请输入设备名称");
      return null;
    }
    if (!form.deviceType.trim()) {
      port.showStatus("请先新增设备类型", undefined, "", null, { tone: "warning", operation: "general" });
      return null;
    }
    const textFields: Array<[string, string, string, number, boolean]> = [
      ["deviceName", "设备名称", form.deviceName, INPUT_LIMITS.deviceName, false],
      ["deviceType", "设备类型", form.deviceType, INPUT_LIMITS.deviceTypeName, false],
      ["assetCode", "资产编号", form.assetCode, INPUT_LIMITS.assetCode, false],
      ["serialNumber", "序列号", form.serialNumber ?? "", INPUT_LIMITS.serialNumber, false],
      ["model", "品牌／型号", form.model ?? "", INPUT_LIMITS.model, false],
      ["location", "设备位置", form.location, INPUT_LIMITS.location, false],
      ["notes", "设备备注", form.notes, INPUT_LIMITS.notes, true],
    ];
    for (const [field, label, value, limit, multiline] of textFields) {
      const error = getTextInputValidationError(value, limit, multiline);
      if (error) {
        reportFieldError(field, `${label}${error}`);
        return null;
      }
    }
    if (!isValidConnectionAddress(form.ipAddress)) {
      reportFieldError("ipAddress", DEVICE_IP_ADDRESS_ERROR);
      return null;
    }
    const connectionError = getDeviceConnectionIssue(form.connections ?? []);
    if (connectionError) {
      reportFieldError(connectionError.field, connectionError.message);
      return null;
    }
    if (hasDuplicateName(name, form.deviceType, form.id)) {
      reportFieldError("deviceName", "同一设备类型下已存在同名设备");
      return null;
    }

    return port.getTypeMeta(form.deviceType);
  }

  function getDeviceChanges(item: VaultItem, form: DeviceForm) {
    const metadata = getDeviceMetadata(form);
    const values: Array<[string, string, string]> = [
      ["设备名称", item.deviceName, form.deviceName.trim()],
      ["设备类型", item.deviceType, form.deviceType.trim()],
      [DEVICE_IP_ADDRESS_LABEL, item.ipAddress, form.ipAddress.trim()],
      ["资产编号", item.assetCode, form.assetCode.trim()],
      ["序列号", item.serialNumber ?? "", metadata.serialNumber ?? ""],
      ["品牌／型号", item.model ?? "", metadata.model ?? ""],
      ["设备位置", item.location, form.location.trim()],
      ["备注", item.notes, form.notes.trim()],
    ];
    const changes = values
      .filter(([, from, to]) => from !== to)
      .map(([label, from, to]) => ({ label, from, to }));
    const oldConnections = item.connections ?? [];
    const newConnections = metadata.connections ?? [];
    if (oldConnections.length !== newConnections.length || oldConnections.some(({ name, address }, index) =>
      name !== newConnections[index]?.name || address !== newConnections[index]?.address
    )) {
      changes.push({
        label: "其他连接地址",
        from: describeConnections(oldConnections),
        to: describeConnections(newConnections),
      });
    }
    return changes;
  }

  function save() {
    const state = port.read();
    const form = { ...state.deviceForm };
    const typeMeta = validateDeviceForSave(form);
    if (!typeMeta) return;

    if (form.id) {
      const currentItem = state.items.find((item) => item.id === form.id);
      if (!currentItem) {
        port.showStatus("保存失败：待修改的设备已不存在", 5000, "", null, { tone: "error", operation: "save" });
        return;
      }
      const changes = getDeviceChanges(currentItem, form);
      if (changes.length === 0) {
        port.showStatus("设备没有可保存的修改", undefined, "", null, { tone: "info", operation: "save" });
        return;
      }
      port.write({ activePopover: null });
      port.setPendingConfirmation({
        action: "save-device",
        title: "保存设备修改",
        message: `确认保存“${currentItem.deviceName}”的修改？`,
        detail: "确认后会更新设备信息，设备下的账号和密码不会改变。",
        confirmLabel: "保存修改",
        summaryItems: [{ label: "设备", value: currentItem.deviceName }],
        changes,
        itemUuid: currentItem.uuid,
        deviceDraft: { ...form, ...getDeviceMetadata(form) },
      });
      return;
    }

    executeSaveDevice({ deviceDraft: form });
  }

  function executeSaveDevice(
    target?: Pick<PendingConfirmation, "itemUuid" | "deviceDraft">,
  ) {
    const state = port.read();
    const form = target?.deviceDraft ? { ...target.deviceDraft } : { ...state.deviceForm };
    const typeMeta = validateDeviceForSave(form);
    if (!typeMeta) return false;
    const currentItem = form.id
      ? target?.itemUuid
        ? state.items.find((item) => item.uuid === target.itemUuid)
        : state.items.find((item) => item.id === form.id)
      : undefined;
    if (form.id && !currentItem) {
      port.showStatus("保存失败：待修改的设备已不存在", 5000, "", null, { tone: "error", operation: "save" });
      return false;
    }

    if (currentItem) {
      if (getDeviceChanges(currentItem, form).length === 0) {
        port.showStatus("设备没有可保存的修改", undefined, "", null, { tone: "info", operation: "save" });
        return false;
      }
      const updatedAt = formatDateTime(new Date());
      const nextItems = state.items.map((item) => item.uuid === currentItem.uuid
        ? syncItemWithAccounts({
            ...item,
            deviceName: form.deviceName.trim(),
            deviceType: form.deviceType.trim(),
            deviceTypeUuid: typeMeta.uuid,
            assetCode: form.assetCode.trim(),
            ...getDeviceMetadata(form),
            location: form.location.trim(),
            ipAddress: form.ipAddress.trim(),
            iconText: typeMeta.iconText,
            iconClass: port.iconClassForType(form.deviceType.trim()),
            notes: form.notes.trim(),
            updatedAt,
          }, getAccounts(item))
        : item);
      port.write({
        items: nextItems,
        selectedId: currentItem.id,
        selectedAccountIds: [],
        activeDialog: null,
      });
      port.showStatus("设备资料已保存", undefined, "", null, { tone: "success", operation: "save" });
      return true;
    }

    const nextItem: VaultItem = {
      uuid: createUuid(),
      id: Math.max(0, ...state.items.map((item) => item.id)) + 1,
      title: form.deviceName.trim(),
      deviceName: form.deviceName.trim(),
      deviceType: form.deviceType.trim(),
      deviceTypeUuid: typeMeta.uuid,
      assetCode: form.assetCode.trim(),
      ...getDeviceMetadata(form),
      location: form.location.trim(),
      username: "",
      password: "",
      ipAddress: form.ipAddress.trim(),
      tag: form.deviceType.trim(),
      iconText: typeMeta.iconText,
      iconClass: port.iconClassForType(form.deviceType.trim()),
      updatedAt: formatDateTime(new Date()),
      notes: form.notes.trim(),
      history: [],
      accounts: [],
    };
    port.write({
      items: [nextItem, ...state.items],
      selectedId: nextItem.id,
      selectedDeviceType: nextItem.deviceType,
      selectedAccountId: 0,
      selectedAccountIds: [],
      activeDialog: null,
    });
    port.showStatus("设备已新增", undefined, "", null, { tone: "success", operation: "create" });
    return true;
  }

  function prepareBulkEdit(edit: NonNullable<PendingConfirmation["bulkDeviceEdit"]>) {
    const state = port.read();
    const itemUuids = new Set(edit.itemUuids);
    const selected = state.items.filter((item) => itemUuids.has(item.uuid));
    if (selected.length === 0 || selected.length !== itemUuids.size) {
      throw new Error("部分设备已不存在，请重新选择");
    }

    const error = getTextInputValidationError(edit.value, INPUT_LIMITS[edit.field], false)
      ?? (edit.value.trim() ? null : "不能为空");
    if (error) throw new Error(`${bulkDeviceEditFields[edit.field].label}${error}`);
    return { state, changed: selected.filter(item => (item[edit.field] ?? "") !== edit.value) };
  }

  function requestBulkEdit(itemUuids: string[], field: BulkDeviceEditField, value: string) {
    const edit = { itemUuids: [...itemUuids], field, value: value.trim() };
    const { label } = bulkDeviceEditFields[field];
    try {
      const { changed } = prepareBulkEdit(edit);
      if (changed.length === 0) {
        port.showStatus("所选设备没有可保存的修改", undefined, "", null, { tone: "info", operation: "save" });
        return false;
      }
      port.setPendingConfirmation({
        action: "bulk-edit-devices",
        title: `确认批量更新${label}`,
        detail: "",
        message: `确认更新 ${changed.length} 台设备的${field === "location" ? "位置" : label}？`,
        confirmLabel: "保存修改",
        bulkDeviceEdit: { ...edit, itemUuids: changed.map(item => item.uuid) },
        changes: changed.map(item => ({
          label: `${item.deviceType} / ${item.deviceName}`,
          from: item[field] ?? "",
          to: edit.value,
        })),
      });
      return true;
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      port.showStatus(error.message, undefined, "", null, { tone: "warning", operation: "save" });
      return false;
    }
  }

  function executeBulkEdit(confirmation: PendingConfirmation) {
    const edit = confirmation.bulkDeviceEdit;
    if (!edit) throw new Error("待修改的设备目标不完整");
    const { state, changed } = prepareBulkEdit(edit);
    if (changed.length === 0) throw new Error("所选设备没有可保存的修改");
    const changedUuids = new Set(changed.map((item) => item.uuid));
    const updatedAt = formatDateTime(new Date());
    port.write({
      items: state.items.map((item) => changedUuids.has(item.uuid) ? {
        ...item,
        [edit.field]: edit.value,
        updatedAt,
      } : item),
    });
    port.showStatus(`已更新 ${changed.length} 台设备`, undefined, "", null, { tone: "success", operation: "save" });
    return true;
  }

  function setFormType(deviceType: DeviceType) {
    const state = port.read();
    if (state.deviceForm.id) return;
    port.write({
      deviceForm: { ...state.deviceForm, deviceType },
      deviceTypeSearch: "",
      openTypePicker: null,
    });
  }

  function getDeleteTargets(items: VaultItem[], itemUuids: Set<string>) {
    const targets = items.filter((item) => itemUuids.has(item.uuid));
    return targets.length === itemUuids.size ? targets : null;
  }

  async function deleteDevices(itemUuids: Set<string>, bulk: boolean) {
    if (itemUuids.size === 0) {
      port.showStatus("删除失败：设备目标信息不完整，请重新选择", undefined, "", null, { tone: "error", operation: "delete" });
      return false;
    }

    const targets = getDeleteTargets(port.read().items, itemUuids);
    if (!targets) {
      port.showStatus("删除失败：待删除的设备已不存在", undefined, "", null, { tone: "error", operation: "delete" });
      return false;
    }
    const snapshot = await port.createSafetySnapshot(bulk ? `批量删除 ${targets.length} 台设备前` : `删除设备“${targets[0].deviceName}”前`);
    if (!snapshot) return false;

    const state = port.read();
    if (!getDeleteTargets(state.items, itemUuids)) {
      port.showStatus("删除失败：待删除的设备已不存在", undefined, "", null, { tone: "error", operation: "delete" });
      return false;
    }
    const remainingItems = state.items.filter((item) => !itemUuids.has(item.uuid));
    const nextDeviceType = state.selectedDeviceType === "全部设备"
      || remainingItems.some((item) => item.deviceType === state.selectedDeviceType)
      ? state.selectedDeviceType
      : "全部设备";
    const deletingCurrentDevice = itemUuids.has(state.selectedItem.uuid);
    const patch: DeviceControllerPatch = {
      items: remainingItems,
      selectedDeviceType: nextDeviceType,
      activePopover: null,
    };
    if (deletingCurrentDevice) {
      patch.selectedId = 0;
      patch.selectedAccountId = 0;
      patch.selectedAccountIds = [];
    }
    port.write(patch);
    port.offerSnapshotUndo(snapshot.id, bulk ? `已删除 ${targets.length} 台设备` : "设备已删除", "delete");
    return true;
  }

  function deleteSelected(target: Pick<PendingConfirmation, "itemUuid">) {
    return deleteDevices(new Set(target.itemUuid ? [target.itemUuid] : []), false);
  }

  function requestBulkDelete(itemUuids: string[]) {
    const keys = new Set(itemUuids);
    const targets = getDeleteTargets(port.read().items, keys);
    if (!targets?.length) {
      port.showStatus("请选择仍存在的设备", undefined, "", null, { tone: "warning", operation: "delete" });
      return false;
    }
    const accounts = targets.flatMap(getAccounts);
    port.setPendingConfirmation({
      action: "bulk-delete-devices",
      title: "批量删除设备",
      message: `确认删除 ${targets.length} 台设备？设备资料、账号和密码记录都会一起移除。`,
      detail: "删除前会创建加密快照。删除后可立即撤销，也可从“数据快照”恢复。",
      confirmLabel: "删除设备",
      target: {
        label: `${targets.length} 台设备`,
        description: targets.map((item) => `${item.deviceType} / ${item.deviceName}`).join("、"),
        icon: "device",
      },
      impactItems: [
        { label: "设备资料", value: `${targets.length} 台` },
        { label: "账号及当前密码", value: `${accounts.length} 个` },
        { label: "密码历史记录", value: `${countAccountHistory(accounts)} 条` },
      ],
      itemUuids: [...keys],
    });
    return true;
  }

  function executeBulkDelete(confirmation: PendingConfirmation) {
    return deleteDevices(new Set(confirmation.itemUuids), true);
  }

  function requestDeleteSelected() {
    const state = port.read();
    if (!state.selectedItem.id) return;
    const historyCount = countAccountHistory(state.selectedAccounts);
    const deviceDescription = [
      state.selectedItem.deviceType,
      state.selectedItem.location,
      state.selectedItem.ipAddress,
    ].filter(Boolean).join(" · ") || "设备信息未设置";
    port.write({ activePopover: null, activeDialog: null });
    port.setPendingConfirmation({
      action: "delete-device",
      title: "删除设备",
      message: `确认删除“${state.selectedItem.deviceName}”？设备资料、账号和密码记录都会一起移除。`,
      detail: "删除前会创建加密快照。删除后可立即撤销；如果之后继续修改数据，可从“数据快照”恢复。",
      confirmLabel: "删除设备",
      target: {
        label: state.selectedItem.deviceName,
        description: deviceDescription,
        icon: "device",
      },
      impactItems: [
        { label: "设备资料", value: "1 台" },
        { label: "账号及当前密码", value: `${state.selectedAccounts.length} 个` },
        { label: "密码历史记录", value: `${historyCount} 条` },
      ],
      itemUuid: state.selectedItem.uuid,
    });
  }

  return {
    openAddDialog, openEditDialog, save, executeSaveDevice, requestBulkEdit, executeBulkEdit,
    setFormType, deleteSelected, requestDeleteSelected, requestBulkDelete, executeBulkDelete,
  };
}
