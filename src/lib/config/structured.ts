// 读写 JSON 配置，并校验 JSON 与 YAML 共用的结构。

import { getDefaultDeviceTypeIconText } from "../device-type-initial";
import { APP_TITLE, DEFAULT_ACCOUNT_TAG, DEVICE_IP_ADDRESS_LABEL } from "../constants";
import type { ConfigData, DeviceAccount, PasswordHistory, VaultItem } from "../types";
import { getAccounts, iconClassForColor } from "../vault";
import { getErrorMessage, readString } from "../utils";
import { buildDeviceTypeGroups } from "./export-utils";
import { normalizeVaultIdentityData } from "./normalization";
import { assertAllowedFields, assertStructuredConfigIdentities, readStructuredDeviceConnections } from "./validation";
import { ConfigImportError, stripUtf8Bom } from "./shared";

function createJsonDeviceRecord(item: VaultItem, typeIconText: string) {
  const device: Record<string, unknown> = {
    设备UUID: item.uuid,
    设备名称: item.deviceName,
    更新时间: item.updatedAt,
    账号: getAccounts(item).map((account) => {
      const accountRecord: Record<string, unknown> = {
        账号UUID: account.uuid,
        用户名: account.username,
        密码: account.password,
        更新时间: account.updatedAt || item.updatedAt,
        密码历史: [...account.history]
          .sort((left, right) => left.id - right.id)
          .map((history) => {
            const historyRecord: Record<string, unknown> = {
              历史UUID: history.uuid,
              旧密码: history.password,
              新密码: history.newPassword,
              修改时间: history.changedAt,
            };
            if (history.reason.trim()) historyRecord["修改原因"] = history.reason;
            return historyRecord;
          }),
      };
      if (account.tag.trim()) accountRecord["账号标签"] = account.tag;
      if (account.notes.trim()) accountRecord["账号备注"] = account.notes;
      if (account.passwordChangedAt.trim()) accountRecord["密码更新时间"] = account.passwordChangedAt;
      return accountRecord;
    }),
  };
  const optionalFields: Array<[string, string]> = [
    ["资产编号", item.assetCode],
    ["设备位置", item.location],
    ["序列号", item.serialNumber ?? ""],
    ["品牌型号", item.model ?? ""],
    [DEVICE_IP_ADDRESS_LABEL, item.ipAddress],
    ["设备备注", item.notes],
  ];
  optionalFields.forEach(([key, value]) => {
    if (value.trim()) device[key] = value;
  });
  if (item.connections?.length) {
    device["其他连接地址"] = item.connections.map(({ name, address }) => ({ 名称: name, 地址: address }));
  }
  if (item.iconText.trim() && item.iconText.trim() !== typeIconText.trim()) {
    device["图标文字"] = item.iconText;
  }
  return device;
}

export function createJsonConfigPayload(config: ConfigData) {
  return {
    设备类型: buildDeviceTypeGroups(config).map(({ type, items }) => ({
      设备类型UUID: type.uuid,
      设备类型: type.label,
      图标文字: type.iconText,
      颜色: type.color,
      设备: items.map((item) => createJsonDeviceRecord(item, type.iconText)),
    })),
  };
}

export function parseJsonConfigContent(content: string): ConfigData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripUtf8Bom(content));
  } catch (error) {
    const reason = getErrorMessage(error, "无法解析");
    throw new ConfigImportError(`JSON 配置语法错误：${reason}`);
  }
  if (isStructuredConfigPayload(parsed)) return parseStructuredConfigPayload(parsed);
  throw new ConfigImportError("JSON 配置结构错误：只支持以“设备类型”为顶层且不包含“元信息”的当前格式");
}

export function isStructuredConfigPayload(parsed: unknown): parsed is Record<string, unknown> {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
  const record = parsed as Record<string, unknown>;
  return Array.isArray(record["设备类型"]);
}

export function parseStructuredConfigPayload(parsed: Record<string, unknown>): ConfigData {
  assertAllowedFields(parsed, "配置", ["设备类型"]);
  const rawTypes = Array.isArray(parsed["设备类型"]) ? parsed["设备类型"] : [];
  assertStructuredConfigIdentities(rawTypes);
  const rawItems = rawTypes.flatMap((type, typeIndex) => {
    if (!type || typeof type !== "object") return [];
    const typeRecord = type as Record<string, unknown>;
    const typeLabel = readString(typeRecord["设备类型"]).trim();
    const typeUuid = readString(typeRecord["设备类型UUID"]).trim();
    const typeIconText = readString(typeRecord["图标文字"]).trim() || getDefaultDeviceTypeIconText(typeLabel);
    const typeIconClass = iconClassForColor(readString(typeRecord["颜色"], "blue"));
    const rawItems = Array.isArray(typeRecord["设备"]) ? typeRecord["设备"] : [];
    return rawItems.map((item, itemIndex) => createImportedDeviceFromChineseRecord(
      item && typeof item === "object" ? item as Record<string, unknown> : {},
      itemIndex + typeIndex + 1,
      typeLabel,
      typeUuid,
      typeIconText,
      typeIconClass,
    ));
  });
  const normalized = normalizeVaultIdentityData(rawItems, rawTypes);
  return {
    meta: {
      appName: APP_TITLE,
      exportedAt: "",
    },
    items: normalized.items,
    customDeviceTypes: normalized.customDeviceTypes,
  };
}

function createImportedDeviceFromChineseRecord(
  record: Record<string, unknown>,
  index: number,
  fallbackDeviceType = "",
  fallbackDeviceTypeUuid = "",
  fallbackIconText = "设",
  fallbackIconClass = "icon-cyan",
): VaultItem {
  const accounts: DeviceAccount[] = Array.isArray(record["账号"]) ? record["账号"].map((account, accountIndex) => {
    const accountRecord = account && typeof account === "object" ? account as Record<string, unknown> : {};
    const username = readString(accountRecord["用户名"]).trim();
    return {
      uuid: readString(accountRecord["账号UUID"]),
      id: accountIndex + 1,
      title: username || "未填写用户名",
      username,
      password: readString(accountRecord["密码"]),
      tag: readString(accountRecord["账号标签"], DEFAULT_ACCOUNT_TAG).trim() || DEFAULT_ACCOUNT_TAG,
      notes: readString(accountRecord["账号备注"]),
      updatedAt: readString(accountRecord["更新时间"]),
      passwordChangedAt: readString(accountRecord["密码更新时间"]),
      history: Array.isArray(accountRecord["密码历史"]) ? accountRecord["密码历史"].map((history, historyIndex): PasswordHistory => {
        const historyRecord = history && typeof history === "object" ? history as Record<string, unknown> : {};
        return {
          uuid: readString(historyRecord["历史UUID"]),
          id: historyIndex + 1,
          password: readString(historyRecord["旧密码"]),
          newPassword: readString(historyRecord["新密码"]),
          changedAt: readString(historyRecord["修改时间"]),
          reason: readString(historyRecord["修改原因"]),
        };
      }) : [],
    };
  }) : [];
  const primaryAccount = accounts[0];
  const deviceType = readString(record["设备类型"], fallbackDeviceType).trim();
  const deviceName = readString(record["设备名称"]);
  return {
    uuid: readString(record["设备UUID"]),
    id: index + 1,
    title: primaryAccount?.title ?? readString(record["设备名称"], `设备 ${index + 1}`),
    deviceName,
    deviceType,
    deviceTypeUuid: readString(record["设备类型UUID"], fallbackDeviceTypeUuid),
    assetCode: readString(record["资产编号"]),
    location: readString(record["设备位置"]),
    serialNumber: readString(record["序列号"]),
    model: readString(record["品牌型号"]),
    connections: readStructuredDeviceConnections(record["其他连接地址"], `设备“${deviceName}”`),
    username: primaryAccount?.username ?? "",
    password: primaryAccount?.password ?? "",
    ipAddress: readString(record[DEVICE_IP_ADDRESS_LABEL]).trim(),
    tag: deviceType || DEFAULT_ACCOUNT_TAG,
    iconText: readString(record["图标文字"], fallbackIconText).trim() || fallbackIconText,
    iconClass: fallbackIconClass,
    updatedAt: readString(record["更新时间"]),
    notes: readString(record["设备备注"]),
    history: primaryAccount?.history ?? [],
    accounts,
  };
}
