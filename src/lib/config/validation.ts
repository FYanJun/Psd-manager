// 校验配置字段、设备标识和连接地址，确认数据可写入资产库。

import {
  getTextInputValidationError,
  hasValidPersistedPassword,
  INPUT_LIMITS,
  DEVICE_IP_ADDRESS_ERROR,
  isValidDeviceTypeColor,
  isValidDeviceTypeIconText,
  isValidConnectionAddress,
  getDeviceConnectionsValidationError,
} from "../input-validation";
import { DEVICE_IP_ADDRESS_LABEL } from "../constants";
import type { ConfigData } from "../types";
import { isDeviceTypeIconPreset } from "../device-type-icon-presets";
import { getAccounts } from "../vault";
import { validatePersistedVaultState, VaultSchemaError } from "../persisted-vault";
import { readString } from "../utils";
import { isUuid } from "../uuid";
import { ConfigImportError } from "./shared";

export function assertPersistableConfig({ items, customDeviceTypes }: Pick<ConfigData, "items" | "customDeviceTypes">) {
  try {
    validatePersistedVaultState({ revision: 0, items, customDeviceTypes, snapshots: [] });
  } catch (error) {
    if (error instanceof VaultSchemaError) throw new ConfigImportError(error.message);
    throw error;
  }
}

function assertValidTextField(
  value: string,
  label: string,
  maxLength: number,
  allowLineBreaks = false,
) {
  const error = getTextInputValidationError(value, maxLength, allowLineBreaks);
  if (error) throw new ConfigImportError(`${label}${error}`);
}

export function assertAllowedFields(
  record: Record<string, unknown>,
  label: string,
  allowedFields: readonly string[],
) {
  const allowed = new Set(allowedFields);
  const unsupported = Object.keys(record).filter((key) => !allowed.has(key));
  if (unsupported.length > 0) {
    throw new ConfigImportError(`${label}包含当前格式不支持的字段：${unsupported.join("、")}`);
  }
}

function assertStringFields(
  record: Record<string, unknown>,
  label: string,
  fields: readonly string[],
) {
  fields.forEach((field) => {
    if (field in record && typeof record[field] !== "string") {
      throw new ConfigImportError(`${label}的“${field}”必须是字符串`);
    }
  });
}

export function readStructuredDeviceConnections(value: unknown, label: string) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new ConfigImportError(`${label}的“其他连接地址”必须是数组`);
  if (value.length > INPUT_LIMITS.additionalConnections) {
    throw new ConfigImportError(`${label}最多可填写 ${INPUT_LIMITS.additionalConnections} 个其他连接地址`);
  }
  const connections = value.map((connection, index) => {
    const connectionLabel = `${label}的第 ${index + 1} 个其他连接地址`;
    if (!connection || typeof connection !== "object" || Array.isArray(connection)) {
      throw new ConfigImportError(`${connectionLabel}必须是对象`);
    }
    const record = connection as Record<string, unknown>;
    assertAllowedFields(record, connectionLabel, ["名称", "地址"]);
    assertStringFields(record, connectionLabel, ["名称", "地址"]);
    return { name: readString(record["名称"]), address: readString(record["地址"]) };
  });
  const error = getDeviceConnectionsValidationError(connections);
  if (error) throw new ConfigImportError(`${label}：${error}`);
  return connections.map(({ name, address }) => ({ name: name.trim(), address: address.trim() }));
}

export function assertValidConfigNames(items: ConfigData["items"]) {
  const deviceKeys = new Set<string>();
  items.forEach((item, itemIndex) => {
    const deviceName = item.deviceName.trim();
    const deviceType = item.deviceType.trim();
    if (!deviceName) throw new ConfigImportError(`第 ${itemIndex + 1} 台设备缺少设备名称`);
    if (!deviceType) throw new ConfigImportError(`设备“${deviceName}”缺少设备类型`);

    const deviceKey = `${deviceType}\u0000${deviceName}`;
    if (deviceKeys.has(deviceKey)) {
      throw new ConfigImportError(`设备类型“${deviceType}”下存在重复设备“${deviceName}”`);
    }
    deviceKeys.add(deviceKey);

    const accountNames = new Set<string>();
    getAccounts(item).forEach((account, accountIndex) => {
      const accountName = account.username.trim();
      if (!accountName) {
        throw new ConfigImportError(`设备“${deviceName}”下的第 ${accountIndex + 1} 个账号缺少用户名`);
      }
      if (accountNames.has(accountName)) {
        throw new ConfigImportError(`设备“${deviceName}”下存在重复账号“${accountName}”`);
      }
      accountNames.add(accountName);
    });
  });
}

export function assertValidConfigFields(config: ConfigData) {
  config.customDeviceTypes.forEach((type, typeIndex) => {
    const typeLabel = type.label.trim() || `第 ${typeIndex + 1} 个设备类型`;
    if (!type.label.trim()) {
      throw new ConfigImportError(`${typeLabel}缺少设备类型名称`);
    }
    assertValidTextField(type.label, `设备类型“${typeLabel}”的名称`, INPUT_LIMITS.deviceTypeName);
    const typeIconError = getTextInputValidationError(type.iconText, INPUT_LIMITS.deviceTypeIcon);
    if (typeIconError || !isValidDeviceTypeIconText(type.iconText)) {
      throw new ConfigImportError(`设备类型“${typeLabel}”的图标文字${typeIconError ?? "不能超过 2 个字符"}`);
    }
    if (!isValidDeviceTypeColor(type.color)) {
      throw new ConfigImportError(`设备类型“${typeLabel}”使用了不支持的颜色“${type.color}”`);
    }
  });
  config.items.forEach((item) => {
    const deviceName = item.deviceName.trim() || "未命名设备";
    assertValidTextField(item.deviceName, `设备“${deviceName}”的名称`, INPUT_LIMITS.deviceName);
    assertValidTextField(item.deviceType, `设备“${deviceName}”的设备类型`, INPUT_LIMITS.deviceTypeName);
    assertValidTextField(item.assetCode, `设备“${deviceName}”的资产编号`, INPUT_LIMITS.assetCode);
    assertValidTextField(item.location, `设备“${deviceName}”的设备位置`, INPUT_LIMITS.location);
    assertValidTextField(item.notes, `设备“${deviceName}”的设备备注`, INPUT_LIMITS.notes, true);
    const deviceIconError = getTextInputValidationError(item.iconText, INPUT_LIMITS.deviceTypeIcon);
    if (deviceIconError || !isValidDeviceTypeIconText(item.iconText)) {
      throw new ConfigImportError(`设备“${deviceName}”的图标文字${deviceIconError ?? "不能超过 2 个字符"}`);
    }
    if (!isValidConnectionAddress(item.ipAddress)) {
      throw new ConfigImportError(`设备“${deviceName}”的${DEVICE_IP_ADDRESS_ERROR}`);
    }
    getAccounts(item).forEach((account) => {
      const accountName = account.username.trim() || "未命名账号";
      assertValidTextField(account.username, `设备“${deviceName}”账号“${accountName}”的用户名`, INPUT_LIMITS.username);
      assertValidTextField(account.tag, `设备“${deviceName}”账号“${accountName}”的账号标签`, INPUT_LIMITS.accountTag);
      assertValidTextField(account.notes, `设备“${deviceName}”账号“${accountName}”的账号备注`, INPUT_LIMITS.notes, true);
      if (!hasValidPersistedPassword(account.password)) {
        throw new ConfigImportError(`设备“${deviceName}”账号“${accountName}”的密码包含不可用字符或长度超出限制`);
      }
      account.history.forEach((history, historyIndex) => {
        if (!hasValidPersistedPassword(history.password) || !hasValidPersistedPassword(history.newPassword)) {
          throw new ConfigImportError(`设备“${deviceName}”账号“${accountName}”的第 ${historyIndex + 1} 条密码历史包含控制字符或长度超出限制`);
        }
        assertValidTextField(
          history.reason,
          `设备“${deviceName}”账号“${accountName}”的第 ${historyIndex + 1} 条密码历史修改原因`,
          INPUT_LIMITS.passwordReason,
        );
      });
    });
  });
}

export function assertValidConfigIdentities(config: ConfigData) {
  const typeUuids = new Set<string>();
  const typesByUuid = new Map<string, ConfigData["customDeviceTypes"][number]>();
  config.customDeviceTypes.forEach((type, index) => {
    if (!isUuid(type.uuid)) throw new ConfigImportError(`第 ${index + 1} 个设备类型缺少有效 UUID`);
    if (typeUuids.has(type.uuid)) throw new ConfigImportError(`设备类型 UUID 重复：${type.uuid}`);
    typeUuids.add(type.uuid);
    typesByUuid.set(type.uuid, type);
  });

  const deviceUuids = new Set<string>();
  const accountUuids = new Set<string>();
  const historyUuids = new Set<string>();
  config.items.forEach((item) => {
    if (!isUuid(item.uuid)) throw new ConfigImportError(`设备“${item.deviceName}”缺少有效 UUID`);
    if (deviceUuids.has(item.uuid)) throw new ConfigImportError(`设备 UUID 重复：${item.uuid}`);
    deviceUuids.add(item.uuid);
    const type = typesByUuid.get(item.deviceTypeUuid);
    if (!type || type.label !== item.deviceType) {
      throw new ConfigImportError(`设备“${item.deviceName}”的设备类型 UUID 不匹配`);
    }
    getAccounts(item).forEach((account) => {
      if (!isUuid(account.uuid)) throw new ConfigImportError(`账号“${account.username}”缺少有效 UUID`);
      if (accountUuids.has(account.uuid)) throw new ConfigImportError(`账号 UUID 重复：${account.uuid}`);
      accountUuids.add(account.uuid);
      account.history.forEach((entry) => {
        if (!isUuid(entry.uuid)) throw new ConfigImportError(`账号“${account.username}”存在缺少有效 UUID 的密码历史`);
        if (historyUuids.has(entry.uuid)) throw new ConfigImportError(`密码历史 UUID 重复：${entry.uuid}`);
        historyUuids.add(entry.uuid);
      });
    });
  });
}

function requireImportedUuid(value: unknown, label: string, used: Set<string>) {
  const uuid = readString(value).trim().toLowerCase();
  if (!isUuid(uuid)) throw new ConfigImportError(`${label}缺少有效 UUID`);
  if (used.has(uuid)) throw new ConfigImportError(`${label}的 UUID 重复：${uuid}`);
  used.add(uuid);
  return uuid;
}

export function assertStructuredConfigIdentities(rawTypes: unknown[]) {
  const typeUuids = new Set<string>();
  const typeLabels = new Set<string>();
  const typeUuidsByLabel = new Map<string, string>();
  const deviceUuids = new Set<string>();
  const accountUuids = new Set<string>();
  const historyUuids = new Set<string>();
  rawTypes.forEach((type, typeIndex) => {
    if (!type || typeof type !== "object" || Array.isArray(type)) {
      throw new ConfigImportError(`第 ${typeIndex + 1} 个设备类型必须是对象`);
    }
    const typeRecord = type as Record<string, unknown>;
    const typeLabel = readString(typeRecord["设备类型"]).trim() || `第 ${typeIndex + 1} 个设备类型`;
    assertAllowedFields(typeRecord, `设备类型“${typeLabel}”`, [
      "设备类型UUID",
      "设备类型",
      "图标文字",
      "预设图标",
      "颜色",
      "设备",
    ]);
    if (!readString(typeRecord["设备类型"]).trim()) {
      throw new ConfigImportError(`第 ${typeIndex + 1} 个设备类型缺少设备类型名称`);
    }
    assertStringFields(typeRecord, `设备类型“${typeLabel}”`, [
      "设备类型UUID",
      "设备类型",
      "图标文字",
      "颜色",
    ]);
    if ("预设图标" in typeRecord && !isDeviceTypeIconPreset(typeRecord["预设图标"])) {
      throw new ConfigImportError(`设备类型“${typeLabel}”包含无效的“预设图标”`);
    }
    if (typeLabels.has(typeLabel)) {
      throw new ConfigImportError(`设备类型名称重复：${typeLabel}`);
    }
    typeLabels.add(typeLabel);
    const typeUuid = requireImportedUuid(typeRecord["设备类型UUID"], `设备类型“${typeLabel}”`, typeUuids);
    const knownTypeUuid = typeUuidsByLabel.get(typeLabel);
    if (knownTypeUuid && knownTypeUuid !== typeUuid) {
      throw new ConfigImportError(`设备类型名称“${typeLabel}”对应了不同 UUID`);
    }
    typeUuidsByLabel.set(typeLabel, typeUuid);
    if (!Array.isArray(typeRecord["设备"])) {
      throw new ConfigImportError(`设备类型“${typeLabel}”的“设备”必须是数组`);
    }
    const devices = typeRecord["设备"];
    devices.forEach((device, deviceIndex) => {
      if (!device || typeof device !== "object" || Array.isArray(device)) {
        throw new ConfigImportError(`设备类型“${typeLabel}”下的第 ${deviceIndex + 1} 台设备必须是对象`);
      }
      const deviceRecord = device as Record<string, unknown>;
      const deviceName = readString(deviceRecord["设备名称"]).trim() || `第 ${deviceIndex + 1} 台设备`;
      ["IP地址", "设备信息", "连接地址"].forEach((field) => {
        if (field in deviceRecord) {
          throw new ConfigImportError(`设备“${deviceName}”包含已废弃字段“${field}”，请改用“${DEVICE_IP_ADDRESS_LABEL}”`);
        }
      });
      assertAllowedFields(deviceRecord, `设备“${deviceName}”`, [
        "设备UUID",
        "设备名称",
        "设备类型UUID",
        "更新时间",
        "账号",
        "资产编号",
        "设备位置",
        DEVICE_IP_ADDRESS_LABEL,
        "其他连接地址",
        "序列号",
        "品牌型号",
        "设备备注",
        "图标文字",
      ]);
      assertStringFields(deviceRecord, `设备“${deviceName}”`, [
        "设备UUID",
        "设备名称",
        "设备类型UUID",
        "更新时间",
        "资产编号",
        "设备位置",
        DEVICE_IP_ADDRESS_LABEL,
        "序列号",
        "品牌型号",
        "设备备注",
        "图标文字",
      ]);
      if (!readString(deviceRecord["设备名称"]).trim()) {
        throw new ConfigImportError(`设备类型“${typeLabel}”下的第 ${deviceIndex + 1} 台设备缺少设备名称`);
      }
      assertValidTextField(readString(deviceRecord["序列号"]), `设备“${deviceName}”的序列号`, INPUT_LIMITS.serialNumber);
      assertValidTextField(readString(deviceRecord["品牌型号"]), `设备“${deviceName}”的品牌型号`, INPUT_LIMITS.model);
      requireImportedUuid(deviceRecord["设备UUID"], `设备“${deviceName}”`, deviceUuids);
      if (readString(deviceRecord["设备类型UUID"], typeUuid).trim().toLowerCase() !== typeUuid) {
        throw new ConfigImportError(`设备“${deviceName}”的设备类型 UUID 不匹配`);
      }
      if (!Array.isArray(deviceRecord["账号"])) {
        throw new ConfigImportError(`设备“${deviceName}”的“账号”必须是数组`);
      }
      const accounts = deviceRecord["账号"];
      accounts.forEach((account, accountIndex) => {
        if (!account || typeof account !== "object" || Array.isArray(account)) {
          throw new ConfigImportError(`设备“${deviceName}”下的第 ${accountIndex + 1} 个账号必须是对象`);
        }
        const accountRecord = account as Record<string, unknown>;
        const username = readString(accountRecord["用户名"]).trim() || `第 ${accountIndex + 1} 个账号`;
        assertAllowedFields(accountRecord, `账号“${username}”`, [
          "账号UUID",
          "用户名",
          "密码",
          "更新时间",
          "密码历史",
          "账号标签",
          "账号备注",
          "密码更新时间",
        ]);
        assertStringFields(accountRecord, `账号“${username}”`, [
          "账号UUID",
          "用户名",
          "密码",
          "更新时间",
          "账号标签",
          "账号备注",
          "密码更新时间",
        ]);
        requireImportedUuid(accountRecord["账号UUID"], `账号“${username}”`, accountUuids);
        if (!Array.isArray(accountRecord["密码历史"])) {
          throw new ConfigImportError(`账号“${username}”的“密码历史”必须是数组`);
        }
        const history = accountRecord["密码历史"];
        history.forEach((entry, historyIndex) => {
          if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
            throw new ConfigImportError(`账号“${username}”的第 ${historyIndex + 1} 条密码历史必须是对象`);
          }
          const record = entry as Record<string, unknown>;
          assertAllowedFields(record, `账号“${username}”的第 ${historyIndex + 1} 条密码历史`, [
            "历史UUID",
            "旧密码",
            "新密码",
            "修改时间",
            "修改原因",
          ]);
          assertStringFields(record, `账号“${username}”的第 ${historyIndex + 1} 条密码历史`, [
            "历史UUID",
            "旧密码",
            "新密码",
            "修改时间",
            "修改原因",
          ]);
          requireImportedUuid(record["历史UUID"], `账号“${username}”的第 ${historyIndex + 1} 条密码历史`, historyUuids);
        });
      });
    });
  });
}
