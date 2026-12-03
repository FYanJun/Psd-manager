import { createAccountFromForm, formatDeviceAccountInfo, updateAccountPassword } from "../device-commands";
import {
  getTextInputValidationError,
  hasValidPasswordCharacters,
  INPUT_LIMITS,
  PASSWORD_CHARACTER_ERROR,
} from "../input-validation";
import type { AccountForm, ConfirmationAccountTarget, DeviceAccount, PendingConfirmation, VaultItem } from "../types";
import { formatDateTime } from "../utils";
import { countAccountHistory, createEmptyAccountForm, getAccounts, isBlankPlaceholderAccount, syncItemWithAccounts } from "../vault";
import {
  getAccountSelectionState,
  type AccountPasswordControllerPort,
  type AccountPasswordPatch,
} from "./account-password-types";

export function createAccountController(port: AccountPasswordControllerPort) {
  function reportFieldError(field: string, message: string) {
    if (port.reportValidationError) port.reportValidationError("account", field, message);
    else port.showStatus(message, 5000, "", null, { tone: "warning", operation: "general" });
  }

  function deriveAccountState(state = port.read()) {
    return getAccountSelectionState(state);
  }

  function reconcileSelection() {
    const state = port.read();
    const { selectedAccounts } = deriveAccountState(state);
    const patch: AccountPasswordPatch = {};
    if (selectedAccounts.length > 0 && !selectedAccounts.some((account) => account.id === state.selectedAccountId)) {
      patch.selectedAccountId = selectedAccounts[0].id;
    }
    const validSelectedAccountIds = state.selectedAccountIds.filter((id) =>
      selectedAccounts.some((account) => account.id === id)
    );
    if (validSelectedAccountIds.length !== state.selectedAccountIds.length) {
      patch.selectedAccountIds = validSelectedAccountIds;
    }
    if (Object.keys(patch).length > 0) port.write(patch);
  }

  function copyDeviceAccountInfo(account?: DeviceAccount) {
    const selectedAccount = account ?? deriveAccountState().selectedAccount;
    return formatDeviceAccountInfo(selectedAccount);
  }

  function copySelectedAccountInfo(accountId?: number) {
    port.setActivePopover(null);
    const state = port.read();
    const { selectedAccountTargets } = getAccountSelectionState(state, accountId);
    if (!state.hasSelectedDevice || selectedAccountTargets.length === 0) {
      port.showStatus("请先选择账号", undefined, "", null, { tone: "warning", operation: "general" });
      return;
    }
    const accountsWithPassword = selectedAccountTargets.filter((account) => account.password);
    if (accountsWithPassword.length === 0) {
      port.showStatus(selectedAccountTargets.length > 1 ? "选中的账号都没有密码" : "当前账号没有密码", undefined, "", null, { tone: "warning", operation: "password" });
      return;
    }
    void port.copyText(
      accountsWithPassword.map((account) => copyDeviceAccountInfo(account)).join("\n\n"),
      "账号密码",
    );
  }

  function selectAccount(id: number) {
    const state = port.read();
    if (id === state.selectedAccountId) return;
    port.write({
      selectedAccountId: id,
      passwordVisible: false,
      visibleHistoryIds: [],
    });
  }

  function isAccountSelectedForBatch(id: number) {
    return port.read().selectedAccountIds.includes(id);
  }

  function toggleAccountBatchSelection(id: number) {
    const { selectedAccountIds } = port.read();
    port.write({
      selectedAccountIds: selectedAccountIds.includes(id)
        ? selectedAccountIds.filter((accountId) => accountId !== id)
        : [...selectedAccountIds, id],
    });
  }

  function selectAllCurrentAccounts() {
    port.write({ selectedAccountIds: deriveAccountState().selectedAccounts.map((account) => account.id) });
  }

  function clearAccountBatchSelection() {
    port.write({ selectedAccountIds: [] });
  }

  function openAddAccountDialog() {
    port.setActivePopover(null);
    if (!port.read().hasSelectedDevice) {
      port.showStatus("请先选择设备", undefined, "", null, { tone: "warning", operation: "general" });
      return;
    }
    port.write({ accountForm: createEmptyAccountForm() });
    port.setActiveDialog("account");
  }

  function openEditAccountDialog(accountId?: number) {
    port.setActivePopover(null);
    const state = port.read();
    const { selectedAccountTargets } = getAccountSelectionState(state, accountId);
    if (selectedAccountTargets.length > 1) {
      port.showStatus("编辑账号前请只选择一个账号", undefined, "", null, { tone: "warning", operation: "general" });
      return;
    }
    const account = selectedAccountTargets[0];
    if (!state.hasSelectedDevice || !account?.id) {
      port.showStatus("请先选择账号", undefined, "", null, { tone: "warning", operation: "general" });
      return;
    }
    port.write({
      accountForm: {
        id: account.id,
        username: account.username,
        password: account.password,
        tag: account.tag,
        notes: account.notes,
      },
    });
    port.setActiveDialog("account");
  }

  function hasDuplicateAccountUsername(
    accounts: DeviceAccount[],
    username: string,
    currentAccountUuid: string | null,
  ) {
    const normalizedUsername = username.trim();
    return accounts.some((account) =>
      account.uuid !== currentAccountUuid && account.username.trim() === normalizedUsername
    );
  }

  function validateAccountForSave(
    item: VaultItem | undefined,
    accounts: DeviceAccount[],
    form: AccountForm,
    currentAccountUuid: string | null,
  ) {
    if (!item) {
      port.showStatus("请先选择设备", undefined, "", null, { tone: "warning", operation: "general" });
      return false;
    }
    const username = form.username.trim();
    if (!username) {
      reportFieldError("username", "请输入用户名");
      return false;
    }
    const textFields: Array<[string, string, string, number, boolean]> = [
      ["username", "用户名", form.username, INPUT_LIMITS.username, false],
      ["tag", "账号标签", form.tag, INPUT_LIMITS.accountTag, false],
      ["notes", "账号备注", form.notes, INPUT_LIMITS.notes, true],
    ];
    for (const [field, label, value, limit, multiline] of textFields) {
      const error = getTextInputValidationError(value, limit, multiline);
      if (error) {
        reportFieldError(field, `${label}${error}`);
        return false;
      }
    }
    if (!hasValidPasswordCharacters(form.password)) {
      reportFieldError("password", PASSWORD_CHARACTER_ERROR);
      return false;
    }
    if (hasDuplicateAccountUsername(accounts, username, currentAccountUuid)) {
      reportFieldError("username", "当前设备下已存在同名账号");
      return false;
    }
    return true;
  }

  function getAccountChanges(account: DeviceAccount, form: AccountForm) {
    const values: Array<[string, string, string]> = [
      ["用户名", account.username, form.username.trim()],
      ["账号标签", account.tag, form.tag.trim()],
      ["备注", account.notes, form.notes.trim()],
    ];
    const changes = values
      .filter(([, from, to]) => from !== to)
      .map(([label, from, to]) => ({ label, from, to }));
    if (account.password !== form.password) {
      changes.push({
        label: "密码",
        from: account.password ? "已设置" : "未设置",
        to: form.password ? "已修改（内容已隐藏）" : "已清除（内容已隐藏）",
      });
    }
    return changes;
  }

  function saveAccount() {
    const state = port.read();
    const { selectedAccounts } = deriveAccountState(state);
    const currentAccount = state.accountForm.id
      ? selectedAccounts.find((account) => account.id === state.accountForm.id)
      : null;
    if (!validateAccountForSave(
      state.hasSelectedDevice ? state.selectedItem : undefined,
      selectedAccounts,
      state.accountForm,
      currentAccount?.uuid ?? null,
    )) return;
    if (currentAccount) {
      const changes = getAccountChanges(currentAccount, state.accountForm);
      if (changes.length === 0) {
        port.showStatus("账号没有可保存的修改", undefined, "", null, { tone: "info", operation: "save" });
        return;
      }
      const passwordChanged = currentAccount.password !== state.accountForm.password;
      port.setActivePopover(null);
      port.setPendingConfirmation({
        action: passwordChanged ? "save-account-password" : "save-account",
        title: passwordChanged ? "保存账号密码变更" : "保存账号修改",
        message: `确认保存“${currentAccount.username || currentAccount.title || "当前账号"}”的修改？`,
        detail: passwordChanged
          ? currentAccount.password
            ? "确认后会更新账号资料，并把当前密码写入密码历史。新密码内容不会显示。"
            : "确认后会更新账号资料并设置新密码，密码内容不会显示。"
          : "确认后会更新账号资料，密码不会改变。",
        confirmLabel: passwordChanged ? "仍然保存" : "保存修改",
        summaryItems: [
          { label: "所属设备", value: state.selectedItem.deviceName },
          { label: "账号", value: currentAccount.username || currentAccount.title || "未填写用户名" },
        ],
        changes,
        itemUuid: state.selectedItem.uuid,
        accountUuid: currentAccount.uuid,
        accountDraft: { ...state.accountForm },
      });
      return;
    }
    executeSaveAccount({
      itemUuid: state.selectedItem.uuid,
      accountDraft: { ...state.accountForm },
    });
  }

  function executeSaveAccount(
    target?: Pick<PendingConfirmation, "itemUuid" | "accountUuid" | "accountDraft">,
  ) {
    const state = port.read();
    const form = target?.accountDraft ? { ...target.accountDraft } : { ...state.accountForm };
    const itemUuid = target?.itemUuid ?? state.selectedItem.uuid;
    const item = state.items.find((candidate) => candidate.uuid === itemUuid);
    const selectedAccounts = item ? getAccounts(item) : [];
    const currentAccount = target?.accountUuid
      ? selectedAccounts.find((account) => account.uuid === target.accountUuid)
      : form.id
        ? selectedAccounts.find((account) => account.id === form.id)
        : null;
    if (target?.accountUuid && !currentAccount) {
      port.showStatus("保存失败：待修改的账号已不存在", 5000, "", null, { tone: "error", operation: "save" });
      return false;
    }
    if (!validateAccountForSave(item, selectedAccounts, form, currentAccount?.uuid ?? null)) return false;
    if (currentAccount && getAccountChanges(currentAccount, form).length === 0) {
      port.showStatus("账号没有可保存的修改", undefined, "", null, { tone: "info", operation: "save" });
      return false;
    }
    const now = formatDateTime(new Date());
    const nextId = currentAccount?.id ?? Math.max(0, ...selectedAccounts.map((account) => account.id)) + 1;
    const nextAccount = createAccountFromForm(form, nextId, now);
    const nextAccounts = currentAccount
      ? selectedAccounts.map((account) => {
          if (account.uuid !== currentAccount.uuid) return account;
          if (account.password !== nextAccount.password) {
            return {
              ...updateAccountPassword(account, nextAccount.password, now, "编辑账号时修改密码"),
              title: nextAccount.title,
              username: nextAccount.username,
              tag: nextAccount.tag,
              notes: nextAccount.notes,
            };
          }
          return {
            ...nextAccount,
            uuid: account.uuid,
            history: account.history,
            updatedAt: now,
            passwordChangedAt: account.passwordChangedAt,
          };
        })
      : [...selectedAccounts.filter((account) => !isBlankPlaceholderAccount(account)), nextAccount];
    port.write({
      items: state.items.map((item) =>
        item.uuid === itemUuid ? syncItemWithAccounts(item, nextAccounts) : item
      ),
    });
    if (state.selectedItem.uuid === itemUuid) {
      port.write({ selectedAccountId: nextId, selectedAccountIds: [] });
    }
    port.setActiveDialog(null);
    port.showStatus(currentAccount ? "账号资料已保存" : "账号已新增", undefined, "", null, { tone: "success", operation: currentAccount ? "save" : "create" });
    return true;
  }

  function resolveAccountTargets(items: VaultItem[], targets: ConfirmationAccountTarget[]) {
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

  async function deleteAccounts(targets: ConfirmationAccountTarget[], bulk: boolean) {
    if (targets.length === 0) {
      port.showStatus("删除失败：账号目标信息不完整，请重新选择", undefined, "", null, { tone: "error", operation: "delete" });
      return false;
    }

    const initial = resolveAccountTargets(port.read().items, targets);
    const missingTargetMessage = "删除失败：待删除的设备或账号已不存在，请重新选择";
    if (!initial) {
      port.showStatus(missingTargetMessage, undefined, "", null, { tone: "error", operation: "delete" });
      return false;
    }

    const snapshot = await port.createSafetySnapshot(bulk
      ? `批量删除 ${initial.resolved.length} 个账号前`
      : `删除设备“${initial.resolved[0].item.deviceName}”的账号前`);
    if (!snapshot) return false;

    const state = port.read();
    const match = resolveAccountTargets(state.items, targets);
    if (!match) {
      port.showStatus(missingTargetMessage, undefined, "", null, { tone: "error", operation: "delete" });
      return false;
    }

    const now = formatDateTime(new Date());
    const patch: AccountPasswordPatch = {};
    patch.items = state.items.map((item) => {
      const group = match.groups.get(item.uuid);
      if (!group) return item;
      const nextAccounts = [...group.accountsByUuid.values()].filter((account) => !group.selected.has(account));
      if (state.selectedItem.uuid === item.uuid) {
        const deletedIds = new Set([...group.selected].map((account) => account.id));
        patch.selectedAccountIds = state.selectedAccountIds.filter((id) => !deletedIds.has(id));
        if (deletedIds.has(state.selectedAccountId)) {
          patch.selectedAccountId = nextAccounts[0]?.id ?? 0;
          patch.passwordVisible = false;
          patch.visibleHistoryIds = [];
        }
      }
      return syncItemWithAccounts({ ...item, updatedAt: now }, nextAccounts);
    });
    port.write(patch);
    port.setActivePopover(null);
    const count = match.resolved.length;
    port.offerSnapshotUndo(
      snapshot.id,
      bulk || count > 1 ? `${count} 个账号已删除` : "账号已删除",
      "delete",
    );
    return true;
  }

  function deleteSelectedAccount(target: Pick<PendingConfirmation, "itemUuid" | "accountUuids">) {
    const itemUuid = target.itemUuid;
    return deleteAccounts(itemUuid
      ? (target.accountUuids ?? []).map((accountUuid) => ({ itemUuid, accountUuid }))
      : [], false);
  }

  function requestBulkDelete(targets: ConfirmationAccountTarget[]) {
    const match = resolveAccountTargets(port.read().items, targets);
    if (!match?.resolved.length) {
      port.showStatus("请选择仍存在的账号", undefined, "", null, { tone: "warning", operation: "delete" });
      return false;
    }
    const accounts = match.resolved.map(({ account }) => account);
    port.setPendingConfirmation({
      action: "bulk-delete-accounts",
      title: "批量删除账号",
      message: `确认删除 ${accounts.length} 个账号？账号资料、当前密码和密码历史记录都会移除。`,
      detail: "删除前会创建加密快照。删除后可立即撤销，也可从“数据快照”恢复。设备会保留。",
      confirmLabel: "删除账号",
      target: {
        label: `${accounts.length} 个账号`,
        description: match.resolved.map(({ item, account }) =>
          `${item.deviceType} / ${item.deviceName} · ${account.username || account.title || "未填写用户名"}`).join("、"),
        icon: "account",
      },
      impactItems: [
        { label: "所属设备", value: `${match.groups.size} 台` },
        { label: "账号资料", value: `${accounts.length} 个` },
        { label: "当前密码", value: `${accounts.filter((account) => Boolean(account.password)).length} 个` },
        { label: "密码历史记录", value: `${countAccountHistory(accounts)} 条` },
      ],
      accountTargets: match.resolved.map(({ item, account }) => ({ itemUuid: item.uuid, accountUuid: account.uuid })),
    });
    return true;
  }

  function executeBulkDelete(confirmation: PendingConfirmation) {
    return deleteAccounts(confirmation.accountTargets ?? [], true);
  }

  function getBulkTagError(tag: string) {
    const error = getTextInputValidationError(tag, INPUT_LIMITS.accountTag, false);
    if (error) return `账号标签${error}`;
    return tag.trim() ? null : "请填写新账号标签";
  }

  function requestBulkEditAccounts(targets: ConfirmationAccountTarget[], tag: string) {
    const match = resolveAccountTargets(port.read().items, targets);
    if (!match?.resolved.length) {
      port.showStatus("请选择仍存在的账号", undefined, "", null, { tone: "warning", operation: "save" });
      return false;
    }
    const error = getBulkTagError(tag);
    if (error) {
      port.showStatus(error, undefined, "", null, { tone: "warning", operation: "save" });
      return false;
    }
    const accountTag = tag.trim();
    const changed = match.resolved.filter(({ account }) => account.tag !== accountTag);
    if (!changed.length) {
      port.showStatus("所选账号没有可保存的标签修改", undefined, "", null, { tone: "info", operation: "save" });
      return false;
    }
    port.setPendingConfirmation({
      action: "bulk-edit-accounts",
      title: "确认批量整理账号标签",
      message: `确认更新 ${changed.length} 个账号的标签？`,
      detail: "本次修改仅更新账号标签。",
      confirmLabel: "保存修改",
      accountTargets: changed.map(({ item, account }) => ({ itemUuid: item.uuid, accountUuid: account.uuid })),
      accountTag,
      changes: changed.map(({ item, account }) => ({
        label: `${item.deviceType} / ${item.deviceName} · ${account.username || account.title || "未填写用户名"}`,
        from: account.tag,
        to: accountTag,
      })),
    });
    return true;
  }

  function executeBulkEditAccounts(confirmation: PendingConfirmation) {
    const { accountTargets = [], accountTag } = confirmation;
    if (accountTag === undefined) throw new Error("待修改的账号标签不完整");
    const state = port.read();
    const match = resolveAccountTargets(state.items, accountTargets);
    if (!match?.resolved.length) throw new Error("部分账号已不存在，请重新选择");
    const error = getBulkTagError(accountTag);
    if (error) throw new Error(error);
    const changed = new Set(match.resolved.filter(({ account }) => account.tag !== accountTag).map(({ account }) => account));
    if (!changed.size) throw new Error("所选账号没有可保存的标签修改");
    const updatedAt = formatDateTime(new Date());
    port.write({
      items: state.items.map((item) => match.groups.has(item.uuid)
        ? { ...item, accounts: item.accounts.map((account) => changed.has(account) ? { ...account, tag: accountTag, updatedAt } : account) }
        : item),
    });
    port.showStatus(`已更新 ${changed.size} 个账号标签`, undefined, "", null, { tone: "success", operation: "save" });
    return true;
  }

  function requestDeleteSelectedAccount(accountId?: number) {
    const state = port.read();
    const { selectedAccounts, selectedAccountTargets } = getAccountSelectionState(state, accountId);
    if (!state.hasSelectedDevice || selectedAccountTargets.length === 0) {
      port.showStatus("请先选择账号", undefined, "", null, { tone: "warning", operation: "general" });
      port.setActivePopover(null);
      return;
    }
    port.setActivePopover(null);
    port.setActiveDialog(null);
    const selectedAccountCount = selectedAccountTargets.length;
    const currentPasswordCount = selectedAccountTargets.filter((account) => Boolean(account.password)).length;
    const historyCount = countAccountHistory(selectedAccountTargets);
    const targetLabel = selectedAccountCount > 1
      ? `${selectedAccountCount} 个账号`
      : `账号“${selectedAccountTargets[0].username || selectedAccountTargets[0].title || "当前账号"}”`;
    const deviceDescription = [state.selectedItem.deviceName, state.selectedItem.deviceType]
      .filter(Boolean)
      .join(" · ") || "所属设备信息未设置";
    const removingAllAccounts = selectedAccountCount >= selectedAccounts.length;
    port.setPendingConfirmation({
      action: "delete-account",
      title: "删除账号",
      message: `确认删除${targetLabel}？账号资料、当前密码和密码历史记录都会移除。`,
      detail: `删除前会创建加密快照。删除后可立即撤销；${removingAllAccounts ? "设备仍会保留，但会显示为暂无账号。" : "设备和其他账号不会受影响。"} 如果之后继续修改数据，可从“数据快照”恢复。`,
      confirmLabel: "删除账号",
      target: {
        label: targetLabel,
        description: deviceDescription,
        icon: "account",
      },
      impactItems: [
        { label: "账号资料", value: `${selectedAccountCount} 个` },
        { label: "当前密码", value: `${currentPasswordCount} 个` },
        { label: "密码历史记录", value: `${historyCount} 条` },
      ],
      itemUuid: state.selectedItem.uuid,
      accountUuids: selectedAccountTargets.map((account) => account.uuid),
    });
  }

  function executeAccountConfirmation(confirmation: PendingConfirmation) {
    if (confirmation.action === "delete-account") {
      return deleteSelectedAccount(confirmation);
    }
    if (confirmation.action === "save-account" || confirmation.action === "save-account-password") {
      return executeSaveAccount(confirmation);
    }
    return false;
  }

  return {
    deriveAccountState,
    reconcileSelection,
    copyDeviceAccountInfo,
    copySelectedAccountInfo,
    selectAccount,
    isAccountSelectedForBatch,
    toggleAccountBatchSelection,
    selectAllCurrentAccounts,
    clearAccountBatchSelection,
    openAddAccountDialog,
    openEditAccountDialog,
    hasDuplicateAccountUsername,
    saveAccount,
    executeSaveAccount,
    deleteSelectedAccount,
    requestDeleteSelectedAccount,
    requestBulkDelete,
    executeBulkDelete,
    requestBulkEditAccounts,
    executeBulkEditAccounts,
    executeAccountConfirmation,
  };
}
