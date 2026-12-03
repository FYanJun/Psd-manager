import type { DeviceTypeIconPreset } from "./device-type-icon-presets";
import type {
  ActivePopover,
  BulkPasswordMatch,
  ConfigTransferFormat,
  DeviceAccount,
  DeviceType,
  DeviceTypeMeta,
  DeviceTypeSortMode,
  PasswordHistory,
  PopoverPosition,
  SortMode,
  ThemePreference,
  TypePickerScope,
  VaultItem,
  VaultPasswordDialogMode,
} from "./types";

export type WorkspaceSidebarView = {
  collapsed: boolean;
  deviceTypeRows: Array<DeviceTypeMeta & { count: number }>;
  selectedDeviceType: "全部设备" | DeviceType;
  selectedTypeDeviceCount: number;
  canDeleteSelectedDeviceType: boolean;
};

export type WorkspaceTopbarView = {
  bulkManagementOpen: boolean;
  searchQuery: string;
  searchPlaceholder: string;
};

export type WorkspaceDeviceListView = {
  filteredItems: VaultItem[];
  typeIconPresets: ReadonlyMap<string, DeviceTypeIconPreset | undefined>;
  selectedId: number;
  searchQuery: string;
  hasSelectedDevice: boolean;
  deviceTypeOptionsLength: number;
  listContextLabel: string;
};

export type WorkspaceView = {
  sidebar: WorkspaceSidebarView;
  topbar: WorkspaceTopbarView;
  deviceList: WorkspaceDeviceListView;
  deviceDetail: DeviceDetailModel;
};

export type WorkspaceSidebarActions = {
  toggleCollapsed(): void;
  openTypeBlankContextMenu(event: MouseEvent): void;
  openAddTypeDialog(): void;
  openEditTypeDialog(deviceType?: DeviceType): void;
  requestDeleteSelectedType(): void;
  openTypeSortPopover(event: MouseEvent): void;
  selectDeviceType(deviceType: "全部设备" | DeviceType): void;
  openTypeContextMenu(deviceType: "全部设备" | DeviceType, event: MouseEvent): void;
};

export type WorkspaceTopbarActions = {
  updateSearchValue(value: string): void;
  openBulkManagement(event: MouseEvent): void;
  openGeneratorPanel(): void;
  openSettings(): void;
};

export type StorageInfo = {
  installationPath: string;
  appDataPath: string;
  storageMode: "portable" | "installed";
  operatingSystem: string;
  applicationArch: string;
};

export type SettingsView = {
  activeSection: "interface" | "data" | "security" | "about";
  startOnBoot: boolean;
  startupLock: boolean;
  autoLockMinutes: number;
  autostartAvailable: boolean;
  autostartUpdating: boolean;
  theme: ThemePreference;
  installationPath: string;
  appDataPath: string;
  storageMode: "portable" | "installed" | null;
  environmentStatus: "loading" | "ready" | "failed" | "preview";
  operatingSystem: string;
  applicationArch: string;
  version: string;
};

export type SettingsActions = {
  setSection(section: SettingsView["activeSection"]): void;
  setStartOnBoot(value: boolean): void | Promise<void>;
  setStartupLock(value: boolean): void | Promise<void>;
  setAutoLockEnabled(value: boolean): void;
  setAutoLockMinutes(value: number): void;
  openVaultPasswordDialog(mode: VaultPasswordDialogMode): void;
  lockNow(): void | Promise<void>;
  setTheme(value: ThemePreference): void;
  openStoragePath(kind: "installation" | "app-data"): void;
  copyStoragePath(kind: "installation" | "app-data"): void;
  openSnapshotsDialog(): void;
  openExportConfigDialog(): void;
  chooseConfigFile(): void;
  openEncryptedBackup(mode: "create" | "restore"): void;
  reset(): void;
};

export type WorkspaceDeviceListActions = {
  openAddDeviceDialog(): void;
  openEditDeviceDialog(): void;
  requestDeleteSelectedDevice(): void;
  openDeviceSortPopover(event: MouseEvent): void;
  openDeviceContextMenu(id: number, event: MouseEvent): void;
  openDeviceListBlankContextMenu(event: MouseEvent): void;
  selectDevice(id: number): void;
};

export type WorkspaceActions = {
  sidebar: WorkspaceSidebarActions;
  topbar: WorkspaceTopbarActions;
  deviceList: WorkspaceDeviceListActions;
  deviceDetail: DeviceDetailActions;
};

export type AppDialogView = {
  selectedItem: VaultItem;
  selectedTypeIconPreset?: DeviceTypeIconPreset;
  selectedBulkTypeMeta: (DeviceTypeMeta & { count: number }) | undefined;
  selectedDeviceFormTypeMeta: DeviceTypeMeta;
  filteredBulkTypeRows: Array<DeviceTypeMeta & { count: number }>;
  filteredDeviceTypeOptions: DeviceTypeMeta[];
  deviceTypeOptionsLength: number;
  revealResetToken: number;
  bulkPasswordAllMatches: BulkPasswordMatch[];
  bulkPasswordSelectedMatches: BulkPasswordMatch[];
};

export type AppDialogActions = {
  closeOverlays(): void;
  saveDeviceType(): void;
  openGeneratorPanel(target?: "current-account" | "bulk-password" | null): void;
  selectBulkAccountOperation(operation: BulkPasswordMode): void;
  toggleTypePicker(scope: TypePickerScope): void;
  setBulkPasswordDeviceType(deviceType: "全部设备" | DeviceType): void;
  clearBulkPasswordFilters(): void;
  removeBulkPasswordSelection(keys: string[]): void;
  clearBulkPasswordMatches(): void;
  isBulkPasswordMatchSelected(match: BulkPasswordMatch): boolean;
  setBulkPasswordMatchesSelected(matches: BulkPasswordMatch[], selected: boolean): void;
  saveBulkPasswordUpdate(): void;
  previewBulkAccountOperation(operation: BulkAccountOperation, tag: string): void;
  savePasswordUpdate(): void;
  saveAccount(): void;
  setDeviceFormType(deviceType: DeviceType): void;
  saveDevice(): void;
  exportConfig(format?: ConfigTransferFormat, password?: string): Promise<string | null>;
};

export type BulkPasswordDialogView = {
  selectedBulkTypeMeta: (DeviceTypeMeta & { count: number }) | undefined;
  filteredBulkTypeRows: Array<DeviceTypeMeta & { count: number }>;
  revealResetToken: number;
  bulkPasswordAllMatches: BulkPasswordMatch[];
  bulkPasswordSelectedMatches: BulkPasswordMatch[];
};

export type BulkPasswordDialogActions = {
  closeOverlays(): void;
  openGeneratorPanel(target?: "current-account" | "bulk-password" | null): void;
  toggleTypePicker(scope: TypePickerScope): void;
  setBulkPasswordDeviceType(deviceType: "全部设备" | DeviceType): void;
  clearBulkPasswordFilters(): void;
  removeBulkPasswordSelection(keys: string[]): void;
  clearBulkPasswordMatches(): void;
  isBulkPasswordMatchSelected(match: BulkPasswordMatch): boolean;
  setBulkPasswordMatchesSelected(matches: BulkPasswordMatch[], selected: boolean): void;
  saveBulkPasswordUpdate(): void;
  previewBulkAccountOperation(operation: BulkAccountOperation, tag: string): void;
};

export type BulkAccountOperation = "account-tag" | "delete-accounts";
export type BulkPasswordMode = "bulk-password" | BulkAccountOperation;

export type BulkAccountFields = {
  accountTag: string;
  cascadeMode: "device" | "username";
  expandedGroupKey: string;
};

export function createBulkAccountFields(): BulkAccountFields {
  return { accountTag: "", cascadeMode: "device", expandedGroupKey: "" };
}

export type ActionPopoverModel = {
  hasBulkDevices: boolean;
  hasBulkAccounts: boolean;
  activePopover: ActivePopover;
  popoverPosition: PopoverPosition;
  deviceTypeSortMode: DeviceTypeSortMode;
  sortMode: SortMode;
  contextDeviceType: "全部设备" | DeviceType;
  selectedDeviceType: "全部设备" | DeviceType;
  searchQuery: string;
  listContextLabel: string;
  selectedDeviceName: string;
  selectedAccountLabel: string;
  selectedAccountHasPassword: boolean;
  deviceTypeOptionsLength: number;
  hasSelectedDevice: boolean;
  editableContext: {
    kind: import("./types").EditableContextKind;
    canCopy: boolean;
    canCut: boolean;
    canPaste: boolean;
    canSelectAll: boolean;
    canClearSearch: boolean;
  } | null;
};

export type ActionPopoverActions = {
  openBulkAccountDialog(): void;
  openBulkDevices(): void;
  setDeviceTypeSortMode(mode: DeviceTypeSortMode): void;
  setSortMode(mode: SortMode): void;
  selectDeviceType(deviceType: "全部设备" | DeviceType): void;
  openEditTypeDialog(deviceType?: "全部设备" | DeviceType): void;
  requestDeleteDeviceType(deviceType?: "全部设备" | DeviceType): void;
  canDeleteDeviceType(deviceType: "全部设备" | DeviceType): boolean;
  getDeviceTypeCount(deviceType: "全部设备" | DeviceType): number;
  openAddTypeDialog(): void;
  clearSearch(): void;
  openAddDeviceDialog(deviceType?: "全部设备" | DeviceType): void;
  openEditDeviceDialog(): void;
  requestDeleteSelectedDevice(): void;
  copySelectedDeviceInfo(): void;
  openPasswordDialog(): void;
  copySelectedAccountInfo(): void;
  openEditAccountDialog(): void;
  requestDeleteSelectedAccount(): void;
  setActivePopover(popover: ActivePopover | null): void;
  editCopy(): void | Promise<void>;
  editCut(): void | Promise<void>;
  editPaste(): void | Promise<void>;
  editSelectAll(): void;
  editClearSearch(): void;
};

export type DeviceDetailModel = {
  hasSelectedDevice: boolean;
  hasDevices: boolean;
  hasDeviceTypes: boolean;
  searchQuery: string;
  selectedItem: VaultItem;
  selectedTypeIconPreset?: DeviceTypeIconPreset;
  selectedAccounts: DeviceAccount[];
  selectedAccount: DeviceAccount;
  selectedAccountIds: number[];
  selectedAccountTargetCount: number;
  copyableAccountTargetCount: number;
  canDeleteSelectedAccountTargets: boolean;
  sortedHistory: PasswordHistory[];
  historySortDesc: boolean;
  visibleHistoryIds: number[];
  passwordStrength: string;
};

export type DeviceDetailActions = {
  openDetailBlankContextMenu(event: MouseEvent): void;
  openAccountContextMenu(id: number, event: MouseEvent): void;
  openAddAccountDialog(): void;
  openPasswordDialog(): void;
  copySelectedAccountInfo(): void;
  openEditAccountDialog(): void;
  requestDeleteSelectedAccount(): void;
  copyText(text: string, label: string): void;
  selectAccount(id: number): void;
  toggleAccountBatchSelection(id: number): void;
  selectAllCurrentAccounts(): void;
  clearAccountBatchSelection(): void;
  maskPassword(password: string): string;
  toggleHistoryPassword(id: number): void;
  requestRestoreHistoryPassword(history: PasswordHistory): void;
  toggleHistorySort(): void;
  clearSearch(): void;
  openAddDeviceDialog(): void;
};

export type PasswordGeneratorView = {
  revealResetToken: number;
  generatorRatio: number;
  canUseGeneratorForCurrentAccount: boolean;
  canUseGeneratorForBulkUpdate: boolean;
  selectedItem: VaultItem;
  selectedAccount: DeviceAccount;
  itemCount: number;
};

export type PasswordGeneratorActions = {
  closeGeneratorPanel(restoreDialog?: boolean): void;
  startGeneratorResize(event: PointerEvent): void;
  cancelGeneratorResize(): boolean;
  setGeneratorWidthRatio(ratio: number): void;
  generatePassword(): void;
  copyGeneratedPassword(): void;
  setGeneratorLength(length: number, syncInput?: boolean): void;
  setGeneratorMinimumNumbers(value: number | string): void;
  setGeneratorMinimumSymbols(value: number | string): void;
  setAllowedSymbols(value: string): void;
  setExcludedCharacters(value: string): void;
  updateGeneratorLengthFromSlider(event: Event): void;
  handleGeneratorLengthInput(value: string): void;
  commitGeneratorLengthInput(): void;
  handleGeneratorLengthKeydown(event: KeyboardEvent): void;
  useGeneratedPasswordForCurrentDevice(): void;
  useGeneratedPasswordForBulkUpdate(): void;
};
