// 封装设备与账号的表单转换、复制文案和改密数据更新。

import type {
  AccountForm,
  BulkDeviceEditField,
  BulkPasswordMatch,
  DeviceAccount,
  PasswordHistory,
  VaultItem,
} from "./types";
import { DEFAULT_ACCOUNT_TAG, DEVICE_IP_ADDRESS_LABEL } from "./constants";
import { getAccounts } from "./vault";
import { createUuid } from "./uuid";

export const bulkDeviceEditFields = {
  location: { label: "设备位置", tab: "更新位置" },
  model: { label: "品牌／型号", tab: "更新品牌／型号" },
} satisfies Record<BulkDeviceEditField, { label: string; tab: string }>;

export function createAccountFromForm(
  accountForm: AccountForm,
  id: number,
  updatedAt: string
): DeviceAccount {
  const username = accountForm.username.trim();
  const tag = accountForm.tag.trim() || DEFAULT_ACCOUNT_TAG;
  return {
    uuid: createUuid(),
    id,
    title: username || "未填写用户名",
    username,
    password: accountForm.password,
    tag,
    notes: accountForm.notes.trim(),
    updatedAt,
    passwordChangedAt: accountForm.password ? updatedAt : "",
    history: [],
  };
}

export function formatDeviceAccountInfo(account: DeviceAccount) {
  return [
    account.username ? `${account.username}` : "",
    account.password ? `${account.password}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function formatDeviceInfo(item: VaultItem) {
  return [
    item.deviceName,
    item.deviceType ? `类型: ${item.deviceType}` : "",
    item.assetCode ? `资产编号: ${item.assetCode}` : "",
    item.serialNumber ? `序列号: ${item.serialNumber}` : "",
    item.model ? `品牌／型号: ${item.model}` : "",
    item.location ? `位置: ${item.location}` : "",
    item.ipAddress ? `${DEVICE_IP_ADDRESS_LABEL}: ${item.ipAddress}` : "",
    ...(item.connections ?? []).map(({ name, address }) => `${name}: ${address}`),
    `${getAccounts(item).length} 个账号`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function getBulkPasswordMatches(items: VaultItem[]): BulkPasswordMatch[] {
  return items.flatMap(item => getAccounts(item).map(account => ({
    itemUuid: item.uuid,
    accountUuid: account.uuid,
    deviceName: item.deviceName,
    deviceType: item.deviceType,
    deviceTag: item.tag,
    ipAddress: item.ipAddress || item.connections?.[0]?.address || "",
    ...(item.serialNumber ? { serialNumber: item.serialNumber } : {}),
    ...(item.model ? { model: item.model } : {}),
    ...(item.connections?.length ? { connections: item.connections } : {}),
    username: account.username,
    tag: account.tag,
    updatedAt: account.updatedAt || item.updatedAt,
  })));
}

export function getDeviceNamesSharedAcrossTypes(devices: readonly Pick<VaultItem, "deviceName" | "deviceType">[]) {
  const firstTypeByName = new Map<string, string>();
  const sharedNames = new Set<string>();
  for (const { deviceName, deviceType } of devices) {
    const firstType = firstTypeByName.get(deviceName);
    if (firstType === undefined) firstTypeByName.set(deviceName, deviceType);
    else if (firstType !== deviceType) sharedNames.add(deviceName);
  }
  return sharedNames;
}

export function formatDeviceIdentity({ deviceName, deviceType }: Pick<VaultItem, "deviceName" | "deviceType">) {
  return `${deviceType} / ${deviceName}`;
}

export function getBulkPasswordMatchKey(match: Pick<BulkPasswordMatch, "itemUuid" | "accountUuid">) {
  return `${match.itemUuid}:${match.accountUuid}`;
}

export function updateAccountPassword(account: DeviceAccount, password: string, changedAt: string, reason: string) {
  const historyEntry: PasswordHistory = {
    uuid: createUuid(),
    id: Math.max(0, ...account.history.map((entry) => entry.id)) + 1,
    password: account.password,
    newPassword: password,
    changedAt,
    reason,
  };
  return {
    ...account,
    password,
    updatedAt: changedAt,
    passwordChangedAt: changedAt,
    history: account.password ? [historyEntry, ...account.history] : account.history,
  };
}
