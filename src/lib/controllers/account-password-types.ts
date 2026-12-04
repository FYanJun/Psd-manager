// 定义账号与改密控制器共用的状态、操作接口和目标选择规则。

import type { StatusOperation, StatusReporter } from "../status-presentation";
import { getAccounts } from "../vault";
import type { ReportFormValidationError } from "../form-validation";
import { getSelectedAccountTargets, resolveSelectedAccount } from "../selectors/account-selectors";
import type {
  AccountForm,
  ActiveDialog,
  ActivePopover,
  BulkPasswordForm,
  BulkPasswordMatch,
  DeviceAccount,
  DeviceType,
  GeneratorTarget,
  PendingConfirmation,
  TypePickerScope,
  VaultItem,
  VaultSnapshot,
} from "../types";

export type PasswordUpdateForm = {
  password: string;
  reason: string;
  target: { itemUuid: string; accountUuids: string[] } | null;
};

export function resolvePasswordUpdateAccounts(item: VaultItem, target: PasswordUpdateForm["target"]): DeviceAccount[] {
  if (!target || target.itemUuid !== item.uuid) return [];
  const accountUuids = new Set(target.accountUuids);
  const accounts = getAccounts(item).filter(account => accountUuids.has(account.uuid));
  return accounts.length === accountUuids.size ? accounts : [];
}

export type AccountPasswordState = {
  items: VaultItem[];
  deviceTypeOptionsLength: number;
  selectedItem: VaultItem;
  hasSelectedDevice: boolean;
  selectedDeviceType: "全部设备" | DeviceType;
  selectedId: number;
  selectedAccountId: number;
  selectedAccountIds: number[];
  accountForm: AccountForm;
  passwordForm: PasswordUpdateForm;
  bulkPasswordForm: BulkPasswordForm;
  bulkUsernameSearch: string;
  bulkTypeSearch: string;
  passwordVisible: boolean;
  visibleHistoryIds: number[];
};

export type AccountPasswordPatch = Partial<Pick<
  AccountPasswordState,
  | "items"
  | "selectedId"
  | "selectedAccountId"
  | "selectedAccountIds"
  | "accountForm"
  | "passwordForm"
  | "bulkPasswordForm"
  | "bulkUsernameSearch"
  | "bulkTypeSearch"
  | "passwordVisible"
  | "visibleHistoryIds"
>>;

export type AccountSelectionState = {
  selectedAccounts: DeviceAccount[];
  selectedAccount: DeviceAccount;
  selectedAccountTargets: DeviceAccount[];
};

export type AccountPasswordDerivedState = AccountSelectionState & {
  bulkPasswordAllMatches: BulkPasswordMatch[];
  bulkPasswordSelectedMatches: BulkPasswordMatch[];
};

export type AccountPasswordControllerPort = {
  read(): AccountPasswordState;
  write(patch: AccountPasswordPatch): void;
  showStatus: StatusReporter;
  reportValidationError?: ReportFormValidationError;
  copyText(text: string, label: string): void | Promise<void>;
  createSafetySnapshot(reason: string): Promise<VaultSnapshot | null>;
  offerSnapshotUndo(snapshotId: string, message: string, operation: StatusOperation): void;
  setActiveDialog(dialog: ActiveDialog): void;
  getActiveDialog(): ActiveDialog;
  setActivePopover(popover: ActivePopover): void;
  setPendingConfirmation(confirmation: PendingConfirmation | null): void;
  setOpenTypePicker(scope: TypePickerScope | null): void;
  getGeneratorState(): {
    target: GeneratorTarget;
    generatedPassword: string;
  };
  generatePassword(): void;
  closeGeneratorPanel(restoreDialog?: boolean): void;
};

export function getAccountSelectionState(state: AccountPasswordState, accountId?: number): AccountSelectionState {
  const { accounts, selectedAccount } = resolveSelectedAccount(state.selectedItem, state.selectedAccountId);
  return {
    selectedAccounts: accounts,
    selectedAccount,
    selectedAccountTargets: accountId === undefined
      ? getSelectedAccountTargets(accounts, selectedAccount, state.selectedAccountIds)
      : accounts.filter(account => account.id === accountId),
  };
}
