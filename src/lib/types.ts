// 定义设备、账号、资产库、偏好和界面操作的共享类型。

import type { DeviceTypeIconPreset } from "./device-type-icon-presets";

export type DeviceType = string;
export type ConfigImportMode = "replace" | "add-missing";
export type ConfirmationSummaryItem = { label: string; value: string };
export type ConfirmationChange = { label: string; from: string; to: string };
export type ConfirmationTarget = {
  label: string;
  description: string;
  icon: "device" | "device-type" | "account";
};
export type ConfirmationAccountTarget = { itemUuid: string; accountUuid: string };
export type SortMode = "updatedDesc" | "nameAsc" | "typeAsc";
export type DeviceTypeSortMode = "default" | "nameAsc" | "countDesc";
export type ThemePreference = "system" | "light" | "dark";
export type ActiveDialog = "device" | "type" | "password" | "account" | "bulk-password" | "account-tag" | "delete-accounts" | "bulk-management" | "export-config" | "snapshots" | "settings" | "security-password" | "backup" | null;
export type ActivePopover =
  | "bulk-management"
  | "type-sort"
  | "device-sort"
  | "device-actions"
  | "account-context"
  | "type-context"
  | "type-blank-context"
  | "list-blank-context"
  | "detail-blank-context"
  | "editable-context"
  | null;
export type EditableContextKind = "search" | "text" | "password" | "number";
export type ConfirmationAction =
  | "delete-device"
  | "delete-account"
  | "bulk-delete-devices"
  | "bulk-delete-accounts"
  | "delete-device-type"
  | "import-config"
  | "update-password"
  | "bulk-update-password"
  | "restore-history"
  | "restore-snapshot"
  | "save-device"
  | "bulk-edit-devices"
  | "bulk-edit-accounts"
  | "save-device-type"
  | "save-account"
  | "save-account-password"
  | "reset-settings";

export type PopoverPosition = {
  top: number;
  left: number;
  reference?: HTMLElement;
  contextElement?: Element;
};


export type BulkDeviceEditField = "location" | "model";

export type PendingConfirmation = {
  action: ConfirmationAction;
  title: string;
  message: string;
  detail: string;
  confirmLabel: string;
  summaryItems?: ConfirmationSummaryItem[];
  target?: ConfirmationTarget;
  impactItems?: ConfirmationSummaryItem[];
  affectedAccounts?: string[];
  changes?: ConfirmationChange[];
  importModeSummaries?: Record<ConfigImportMode, ConfirmationSummaryItem[]>;
  importModeDetails?: Record<ConfigImportMode, string>;
  importModeErrors?: Partial<Record<ConfigImportMode, string>>;
  xlsxImport?: boolean;
  xlsxDeviceConflicts?: Array<{
    key: string;
    deviceType: string;
    deviceName: string;
    localAccountCount: number;
    incomingAccountCount: number;
  }>;
  xlsxOverwriteDeviceKeys?: string[];
  deviceType?: "全部设备" | DeviceType;
  deviceTypeUuid?: string;
  snapshotId?: string;
  itemUuid?: string;
  itemUuids?: string[];
  accountUuid?: string;
  accountUuids?: string[];
  accountTargets?: ConfirmationAccountTarget[];
  historyUuid?: string;
  passwordValue?: string;
  reasonValue?: string;
  accountDraft?: AccountForm;
  deviceDraft?: DeviceForm;
  bulkDeviceEdit?: { itemUuids: string[]; field: BulkDeviceEditField; value: string };
  accountTag?: string;
  typeDraft?: TypeForm;
};

export type DeviceTypeMeta = {
  uuid: string;
  label: string;
  iconText: string;
  iconPreset?: DeviceTypeIconPreset;
  color: string;
};

export type PasswordHistory = {
  uuid: string;
  id: number;
  password: string;
  newPassword: string;
  changedAt: string;
  reason: string;
};

export type DeviceAccount = {
  uuid: string;
  id: number;
  title: string;
  username: string;
  password: string;
  tag: string;
  notes: string;
  updatedAt: string;
  passwordChangedAt: string;
  history: PasswordHistory[];
};

export type DeviceConnection = { name: string; address: string };

export type VaultItem = {
  uuid: string;
  id: number;
  title: string;
  deviceName: string;
  deviceType: DeviceType;
  deviceTypeUuid: string;
  assetCode: string;
  serialNumber?: string;
  model?: string;
  connections?: DeviceConnection[];
  location: string;
  username: string;
  password: string;
  ipAddress: string;
  tag: string;
  iconText: string;
  iconClass: string;
  updatedAt: string;
  notes: string;
  history: PasswordHistory[];
  accounts: DeviceAccount[];
};

export type DeviceForm = {
  id: number | null;
  deviceName: string;
  deviceType: string;
  assetCode: string;
  serialNumber?: string;
  model?: string;
  connections?: DeviceConnection[];
  location: string;
  ipAddress: string;
  notes: string;
};

export type TypeForm = {
  originalUuid: string | null;
  originalLabel: string | null;
  label: string;
  iconPreset?: DeviceTypeIconPreset;
  color: string;
};

export type AccountForm = {
  id: number | null;
  username: string;
  password: string;
  tag: string;
  notes: string;
};

export type BulkPasswordForm = {
  deviceType: "全部设备" | DeviceType;
  selectedKeys: string[];
  password: string;
  reason: string;
};

export type VaultSnapshot = {
  id: string;
  createdAt: string;
  reason: string;
  items: VaultItem[];
  customDeviceTypes: DeviceTypeMeta[];
};

export type PersistedVaultState = {
  revision: number;
  items: VaultItem[];
  customDeviceTypes: DeviceTypeMeta[];
  snapshots: VaultSnapshot[];
};

export type BulkPasswordMatch = {
  itemUuid: string;
  accountUuid: string;
  deviceName: string;
  deviceType: string;
  deviceTag: string;
  ipAddress: string;
  serialNumber?: string;
  model?: string;
  connections?: DeviceConnection[];
  username: string;
  tag: string;
  updatedAt: string;
};

export type GeneratorTarget = "current-account" | "bulk-password" | null;
export type TypePickerScope = "device" | "bulk";
export type ResizePane = "sidebar" | "list" | "generator";
export type ConfigFormat = "json" | "yaml";
export type ConfigTransferFormat = ConfigFormat | "xlsx";
export type VaultPasswordDialogMode = "set" | "change" | "disable";

export type AppSettings = {
  interface: {
    tooltipEnabled: boolean;
    theme: ThemePreference;
    startOnBoot: boolean;
    startupLock: boolean;
    autoLockMinutes: number;
  };
  workspace: {
    rememberLayout: boolean;
    paneLayout: {
      sidebarRatio: number;
      listRatio: number;
      generatorRatio: number;
    };
    deviceSortMode: SortMode;
    deviceTypeSortMode: DeviceTypeSortMode;
    rememberLastView: boolean;
    rememberWindowBounds: boolean;
    windowBounds: {
      x: number;
      y: number;
      width: number;
      height: number;
    } | null;
    lastView: {
      deviceType: "全部设备" | DeviceType;
      searchQuery: string;
      sortMode: SortMode;
      selectedDeviceUuid: string;
    };
  };
  passwordGenerator: {
    length: number;
    useUpper: boolean;
    useLower: boolean;
    useNumbers: boolean;
    useSymbols: boolean;
    excludeSimilar: boolean;
    preventRepeats: boolean;
    minimumNumbers: number;
    minimumSymbols: number;
    allowedSymbols: string;
    excludedCharacters: string;
  };
};

export type ConfigData = {
  items: VaultItem[];
  customDeviceTypes: DeviceTypeMeta[];
  meta: {
    appName: string;
    exportedAt: string;
  };
};

export type ConfigSummary = {
  itemCount: number;
  accountCount: number;
  historyCount: number;
  typeCount: number;
};

export type ConfigDiffSummary = {
  devicesAdded: number;
  devicesRemoved: number;
  devicesChanged: number;
  accountsAdded: number;
  accountsRemoved: number;
  accountsChanged: number;
  typesAdded: number;
  typesRemoved: number;
  typesChanged: number;
};
