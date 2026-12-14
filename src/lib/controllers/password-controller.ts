// 管理单个与批量改密，以及历史密码恢复。

import {
  formatDeviceIdentity,
  getBulkPasswordMatches,
  getBulkPasswordMatchKey,
  updateAccountPassword,
} from "../device-commands";
import {
  getTextInputValidationError,
  hasValidPasswordCharacters,
  INPUT_LIMITS,
  PASSWORD_CHARACTER_ERROR,
} from "../input-validation";
import type {
  BulkPasswordMatch,
  DeviceType,
  PendingConfirmation,
  PasswordHistory,
} from "../types";
import type { StatusTone } from "../status-presentation";
import { resolveAccountTargets } from "./account-targets";
import { formatDateTime } from "../utils";
import { getAccounts, syncItemWithAccounts } from "../vault";
import {
  getAccountSelectionState,
  resolvePasswordUpdateAccounts,
  type AccountPasswordControllerPort,
  type AccountPasswordState,
} from "./account-password-types";

export function createPasswordController(port: AccountPasswordControllerPort) {
  function passwordStatus(message: string, tone: StatusTone, duration?: number) {
    port.showStatus(message, duration, "", null, { tone, operation: "password" });
  }

  function validatePasswordUpdate(password: string, reason: string) {
    if (!password) passwordStatus("请输入新密码", "warning");
    else if (!hasValidPasswordCharacters(password)) passwordStatus(PASSWORD_CHARACTER_ERROR, "warning", 5000);
    else {
      const error = getTextInputValidationError(reason, INPUT_LIMITS.passwordReason);
      if (!error) return true;
      passwordStatus(`更新原因${error}`, "warning", 5000);
    }
    return false;
  }

  function derivePasswordState(state = port.read()) {
    const bulkPasswordAllMatches = getBulkPasswordMatches(state.items);
    const selectedKeys = new Set(state.bulkPasswordForm.selectedKeys);
    const bulkPasswordSelectedMatches = bulkPasswordAllMatches.filter(match => selectedKeys.has(getBulkPasswordMatchKey(match)));
    return { bulkPasswordAllMatches, bulkPasswordSelectedMatches };
  }

  function maskPassword(password: string) {
    return "•".repeat(Math.min(Math.max(password.length, 8), 14));
  }

  function toggleHistoryPassword(id: number) {
    const { visibleHistoryIds } = port.read();
    port.write({
      visibleHistoryIds: visibleHistoryIds.includes(id)
        ? visibleHistoryIds.filter((visibleId) => visibleId !== id)
        : [...visibleHistoryIds, id],
    });
  }

  function canUseGeneratorForCurrentAccount() {
    return port.getGeneratorState().target === "current-account";
  }

  function canUseGeneratorForBulkUpdate() {
    return port.getGeneratorState().target === "bulk-password";
  }

  function useGeneratedPassword(bulk: boolean) {
    if (bulk ? !canUseGeneratorForBulkUpdate() : !canUseGeneratorForCurrentAccount()) {
      return passwordStatus(bulk ? "请从批量改密窗口打开随机密码生成器" : "请从修改密码窗口打开随机密码生成器", "warning");
    }
    if (bulk && !canOpenBulkPasswordDialog()) {
      return passwordStatus("请先新增设备类型、设备和账号后再使用批量改密", "warning");
    }
    let password = port.getGeneratorState().generatedPassword;
    if (!password) {
      port.generatePassword();
      password = port.getGeneratorState().generatedPassword;
    }
    if (!password) return;
    const state = port.read();
    port.write(bulk
      ? { bulkPasswordForm: { ...state.bulkPasswordForm, password } }
      : { passwordForm: { ...state.passwordForm, password } });
    port.closeGeneratorPanel(true);
  }

  function openPasswordDialog(accountId?: number) {
    port.setActivePopover(null);
    const state = port.read();
    const { selectedAccountTargets } = getAccountSelectionState(state, accountId);
    if (!state.hasSelectedDevice || selectedAccountTargets.length === 0) {
      return passwordStatus("请先选择账号", "warning");
    }
    port.write({ passwordForm: {
      password: "",
      reason: "",
      target: { itemUuid: state.selectedItem.uuid, accountUuids: selectedAccountTargets.map(account => account.uuid) },
    } });
    port.setActiveDialog("password");
  }

  function requestRestoreHistoryPassword(history: PasswordHistory) {
    const state = port.read();
    const { selectedAccount } = getAccountSelectionState(state);
    if (!state.hasSelectedDevice || !selectedAccount.id) return;
    if (!hasValidPasswordCharacters(history.password)) {
      return passwordStatus(`这条历史${PASSWORD_CHARACTER_ERROR}`, "warning", 5000);
    }
    port.setPendingConfirmation({
      action: "restore-history",
      itemUuid: state.selectedItem.uuid,
      accountUuid: selectedAccount.uuid,
      historyUuid: history.uuid,
      passwordValue: history.password,
      title: "恢复历史密码",
      message: `将“${selectedAccount.username || selectedAccount.title}”恢复到这条历史密码？`,
      detail: "当前密码会先写入新的历史记录，然后再恢复选中的旧密码。",
      confirmLabel: "确认恢复",
      summaryItems: [
        { label: "所属设备", value: state.selectedItem.deviceName },
        { label: "历史时间", value: history.changedAt || "未记录" },
      ],
    });
  }

  function executeRestoreHistoryPassword(confirmation: PendingConfirmation) {
    const state = port.read();
    const item = state.items.find((candidate) => candidate.uuid === confirmation.itemUuid);
    const account = item && getAccounts(item).find((candidate) => candidate.uuid === confirmation.accountUuid);
    const history = account?.history.find((candidate) => candidate.uuid === confirmation.historyUuid);
    if (!item || !account || !history) {
      port.showStatus("要恢复的密码历史已经不存在", 5000, "", null, { tone: "error", operation: "restore" });
      return false;
    }
    const password = confirmation.passwordValue ?? "";
    if (!hasValidPasswordCharacters(password)) {
      passwordStatus(`这条历史${PASSWORD_CHARACTER_ERROR}`, "warning", 5000);
      return false;
    }
    if (account.password === password) {
      passwordStatus("当前密码已经与这条历史记录相同", "info");
      return false;
    }
    const changedAt = formatDateTime(new Date());
    const nextAccounts = getAccounts(item).map((candidate) =>
      candidate.uuid === account.uuid
        ? updateAccountPassword(
            candidate,
            password,
            changedAt,
            `恢复历史密码（原记录：${history.changedAt || "未记录"}）`,
          )
        : candidate
    );
    port.write({
      items: state.items.map((candidate) =>
        candidate.uuid === item.uuid ? syncItemWithAccounts(candidate, nextAccounts) : candidate
      ),
      selectedId: item.id,
      selectedAccountId: account.id,
      passwordVisible: false,
      visibleHistoryIds: [],
    });
    port.showStatus("历史密码已恢复", undefined, "", null, { tone: "success", operation: "restore" });
    return true;
  }

  function openBulkAccountDialog() {
    const state = port.read();
    if (!canOpenBulkPasswordDialog(state)) {
      return passwordStatus("请先新增设备类型、设备和账号，再使用账号批量管理", "warning");
    }
    port.setActivePopover(null);
    port.setOpenTypePicker(null);
    port.write({
      bulkTypeSearch: "",
      bulkUsernameSearch: "",
      bulkPasswordForm: {
        deviceType: state.selectedDeviceType,
        selectedKeys: [],
        password: "",
        reason: "",
      },
    });
    port.setActiveDialog("bulk-password");
  }

  function canOpenBulkPasswordDialog(state = port.read()) {
    return state.deviceTypeOptionsLength > 0 && state.items.some(item => getAccounts(item).length > 0);
  }

  function setBulkPasswordDeviceType(deviceType: "全部设备" | DeviceType) {
    const { bulkPasswordForm } = port.read();
    port.write({ bulkPasswordForm: { ...bulkPasswordForm, deviceType }, bulkUsernameSearch: "", bulkTypeSearch: "" });
    port.setOpenTypePicker(null);
  }

  function clearBulkPasswordFilters() {
    setBulkPasswordDeviceType("全部设备");
  }

  function isBulkPasswordMatchSelected(match: BulkPasswordMatch) {
    return port.read().bulkPasswordForm.selectedKeys.includes(getBulkPasswordMatchKey(match));
  }

  function setBulkPasswordMatchesSelected(matches: BulkPasswordMatch[], selected: boolean) {
    const state = port.read();
    const validKeys = new Set(getBulkPasswordMatches(state.items).map(getBulkPasswordMatchKey));
    const targetKeys = new Set(matches.map(getBulkPasswordMatchKey).filter(key => validKeys.has(key)));
    const selectedKeys = state.bulkPasswordForm.selectedKeys;
    port.write({ bulkPasswordForm: { ...state.bulkPasswordForm,
      selectedKeys: selected
        ? Array.from(new Set([...selectedKeys, ...targetKeys]))
        : selectedKeys.filter(key => !targetKeys.has(key)),
    } });
  }

  function clearBulkPasswordMatches() {
    const { bulkPasswordForm } = port.read();
    port.write({ bulkPasswordForm: { ...bulkPasswordForm, selectedKeys: [] } });
  }

  function removeBulkPasswordSelection(keys: string[]) {
    const { bulkPasswordForm } = port.read();
    const removedKeys = new Set(keys);
    port.write({ bulkPasswordForm: { ...bulkPasswordForm,
      selectedKeys: bulkPasswordForm.selectedKeys.filter(key => !removedKeys.has(key)),
    } });
  }

  function passwordSummary(changed: number, skipped: number, historyCount: number, reason: string) {
    return [
      { label: "影响账号", value: `${changed} 个` },
      ...(skipped > 0 ? [{ label: "跳过账号", value: `${skipped} 个（密码相同）` }] : []),
      { label: "密码", value: "已修改（内容已隐藏）" },
      { label: "密码历史", value: historyCount > 0 ? `新增 ${historyCount} 条` : "不新增（原密码未设置）" },
      { label: "更新原因", value: reason.trim() || "未填写" },
    ];
  }

  function savePasswordUpdate() {
    const state = port.read();
    const selectedAccountTargets = resolvePasswordUpdateAccounts(state.selectedItem, state.passwordForm.target);
    if (!state.hasSelectedDevice || selectedAccountTargets.length === 0) {
      port.setActiveDialog(null);
      return passwordStatus("改密目标已变化，请重新选择账号", "warning");
    }
    if (!validatePasswordUpdate(state.passwordForm.password, state.passwordForm.reason)) return;
    const changedAccountTargets = selectedAccountTargets.filter((account) => account.password !== state.passwordForm.password);
    if (changedAccountTargets.length === 0) {
      return passwordStatus("密码未变更，无需保存", "info");
    }
    const updatesMultipleAccounts = changedAccountTargets.length > 1;
    const historyCount = changedAccountTargets.filter((account) => Boolean(account.password)).length;
    const skippedAccountCount = selectedAccountTargets.length - changedAccountTargets.length;
    const targetAccount = changedAccountTargets[0];
    port.setPendingConfirmation({
      action: "update-password",
      title: updatesMultipleAccounts ? "批量更新所选账号密码" : "确认更新密码",
      message: updatesMultipleAccounts
        ? `确认更新 ${changedAccountTargets.length} 个账号的密码？`
        : `确认更新“${targetAccount.username || targetAccount.title || "当前账号"}”的密码？`,
      detail: updatesMultipleAccounts
        ? historyCount > 0
          ? "确认后会替换这些账号的当前密码，并为已有旧密码的账号写入密码历史。"
          : "确认后会替换这些账号的当前密码，不会新增密码历史。"
        : historyCount > 0
          ? "当前密码会被替换，旧密码会自动保存在密码历史中。"
          : "确认后会设置当前密码，原账号尚未设置密码，不会新增密码历史。",
      confirmLabel: updatesMultipleAccounts ? "确认更新" : "更新密码",
      itemUuid: state.selectedItem.uuid,
      accountUuids: changedAccountTargets.map((account) => account.uuid),
      passwordValue: state.passwordForm.password,
      reasonValue: state.passwordForm.reason,
      summaryItems: [
        { label: "所属设备", value: state.selectedItem.deviceName },
        ...passwordSummary(changedAccountTargets.length, skippedAccountCount, historyCount, state.passwordForm.reason),
      ],
    });
  }

  function executePasswordUpdate(confirmation: PendingConfirmation, bulk: boolean) {
    const { items } = port.read();
    const { itemUuid } = confirmation;
    const accountUuids = confirmation.accountUuids ?? [];
    const password = confirmation.passwordValue ?? "";
    const reason = confirmation.reasonValue ?? "";
    const item = bulk ? undefined : items.find(candidate => candidate.uuid === itemUuid);
    if (!bulk && (!item || !accountUuids.length)) {
      passwordStatus("更新失败：密码目标已不存在", "error", 5000);
      return false;
    }
    if (!validatePasswordUpdate(password, reason)) return false;
    const targets = item
      ? accountUuids.map(accountUuid => ({ itemUuid: item.uuid, accountUuid }))
      : confirmation.accountTargets ?? [];
    if (!targets.length) {
      passwordStatus("更新失败：批量改密目标不完整", "error", 5000);
      return false;
    }
    const selection = resolveAccountTargets(item ? [item] : items, targets);
    if (!selection || selection.resolved.length !== targets.length) {
      passwordStatus(bulk ? "更新失败：部分批量改密目标已不存在，请重新选择" : "更新失败：部分账号已不存在，请重新选择", "error", 5000);
      return false;
    }
    const changedAt = formatDateTime(new Date());
    const trimmedReason = reason.trim();
    let changedCount = 0;
    const nextItems = items.map((item) => {
      const group = selection.groups.get(item.uuid);
      if (!group) return item;
      const nextAccounts = getAccounts(item).map((account) => {
        if (!group.selected.has(account) || account.password === password) return account;
        changedCount += 1;
        return updateAccountPassword(account, password, changedAt, trimmedReason);
      });
      return syncItemWithAccounts(item, nextAccounts);
    });
    if (!changedCount) {
      passwordStatus(bulk ? "所选账号密码未变更" : "密码未变更，无需保存", "info");
      return false;
    }
    if (bulk) {
      port.write({ items: nextItems, passwordVisible: false, visibleHistoryIds: [] });
      passwordStatus(`已更新 ${changedCount} 个账号的密码`, "success");
    } else {
      port.write({ items: nextItems });
      port.setActiveDialog(null);
      port.write({ passwordVisible: false, visibleHistoryIds: [] });
      passwordStatus(changedCount > 1 ? `${changedCount} 个账号密码已更新` : "账号密码已更新", "success");
    }
    return true;
  }

  function validateBulkPasswordUpdate(state: AccountPasswordState) {
    const derived = derivePasswordState(state);
    if (!validatePasswordUpdate(state.bulkPasswordForm.password, state.bulkPasswordForm.reason)) return null;
    const selection = resolveAccountTargets(state.items, derived.bulkPasswordSelectedMatches);
    if (!selection || selection.resolved.length !== state.bulkPasswordForm.selectedKeys.length) {
      passwordStatus("部分批量改密目标已不存在，请重新选择", "warning");
      return null;
    }
    if (derived.bulkPasswordSelectedMatches.length === 0) {
      passwordStatus("请选择需要改密的账号", "warning");
      return null;
    }
    return selection.resolved;
  }

  function saveBulkPasswordUpdate() {
    const state = port.read();
    const matches = validateBulkPasswordUpdate(state);
    if (!matches) return;
    const changedMatches = matches.filter(({ account }) => account.password !== state.bulkPasswordForm.password);
    if (changedMatches.length === 0) {
      return passwordStatus("所选账号密码未变更", "info");
    }
    const historyCount = changedMatches.filter(({ account }) => account.password).length;
    const skippedMatchCount = matches.length - changedMatches.length;
    port.setPendingConfirmation({
      action: "bulk-update-password",
      title: "批量更新密码",
      message: `确认更新 ${changedMatches.length} 个账号的密码？`,
      detail: historyCount > 0
        ? "确认后会批量替换当前密码，并为已有旧密码的账号写入密码历史。"
        : "确认后会批量设置当前密码，不会新增密码历史。",
      confirmLabel: "确认批量更新",
      affectedAccounts: changedMatches.map(({ item, account }) => `${formatDeviceIdentity(item)} · ${account.username.trim() || "未填写用户名"}`),
      accountTargets: changedMatches.map(({ item, account }) => ({ itemUuid: item.uuid, accountUuid: account.uuid })),
      passwordValue: state.bulkPasswordForm.password,
      reasonValue: state.bulkPasswordForm.reason,
      summaryItems: [
        { label: "所选设备", value: `${new Set(changedMatches.map(({ item }) => item.uuid)).size} 台` },
        { label: "所选用户名", value: `${new Set(changedMatches.map(({ account }) => account.username.trim())).size} 种` },
        ...passwordSummary(changedMatches.length, skippedMatchCount, historyCount, state.bulkPasswordForm.reason),
      ],
    });
  }

  function executePasswordConfirmation(confirmation: PendingConfirmation) {
    switch (confirmation.action) {
      case "update-password": return executePasswordUpdate(confirmation, false);
      case "bulk-update-password": return executePasswordUpdate(confirmation, true);
      case "restore-history": return executeRestoreHistoryPassword(confirmation);
      default: return false;
    }
  }

  return {
    derivePasswordState,
    maskPassword,
    toggleHistoryPassword,
    canUseGeneratorForCurrentAccount,
    canUseGeneratorForBulkUpdate,
    useGeneratedPasswordForCurrentDevice: () => useGeneratedPassword(false),
    useGeneratedPasswordForBulkUpdate: () => useGeneratedPassword(true),
    openPasswordDialog,
    requestRestoreHistoryPassword,
    openBulkAccountDialog,
    setBulkPasswordDeviceType,
    clearBulkPasswordFilters,
    removeBulkPasswordSelection,
    isBulkPasswordMatchSelected,
    setBulkPasswordMatchesSelected,
    clearBulkPasswordMatches,
    savePasswordUpdate,
    saveBulkPasswordUpdate,
    executeBulkPasswordUpdate: (confirmation: PendingConfirmation) => executePasswordUpdate(confirmation, true),
    executePasswordConfirmation,
  };
}
