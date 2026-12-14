import type { ConfirmationAccountTarget, DeviceAccount, VaultItem } from "../types";
import { getAccounts } from "../vault";

// 按首次选择顺序去重，任何目标失效时整批取消。改密还要求结果数量与确认时完全一致。
export function resolveAccountTargets(items: VaultItem[], targets: ConfirmationAccountTarget[]) {
  const itemsByUuid = new Map(items.map((item) => [item.uuid, item]));
  const groups = new Map<string, {
    item: VaultItem;
    accountsByUuid: Map<string, DeviceAccount>;
    selected: Set<DeviceAccount>;
  }>();
  const resolved = [];
  for (const { itemUuid, accountUuid } of targets) {
    let group = groups.get(itemUuid);
    if (!group) {
      const item = itemsByUuid.get(itemUuid);
      if (!item) return null;
      group = {
        item,
        accountsByUuid: new Map(getAccounts(item).map((account) => [account.uuid, account])),
        selected: new Set(),
      };
      groups.set(itemUuid, group);
    }
    const account = group.accountsByUuid.get(accountUuid);
    if (!account) return null;
    if (group.selected.has(account)) continue;
    group.selected.add(account);
    resolved.push({ item: group.item, account });
  }
  return { groups, resolved };
}
