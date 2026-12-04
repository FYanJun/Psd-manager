// 为设备记录补齐类型元数据及对应标识。

import type { DeviceTypeMeta, VaultItem } from "./types";
import { normalizeVaultIdentityData } from "./config/normalization";

export function ensureDeviceTypeMetadata(items: VaultItem[], customDeviceTypes: DeviceTypeMeta[]) {
  return normalizeVaultIdentityData(items, customDeviceTypes);
}
