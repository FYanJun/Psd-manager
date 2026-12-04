<script lang="ts">
  // 组装应用界面、控制器和会话，并协调跨功能状态。
  import { onMount, setContext, tick } from "svelte";
  import { writable } from "svelte/store";
  import { feedbackAlertKey, type FeedbackAlert } from "./lib/feedback-alert";
  const feedbackAlert = writable<FeedbackAlert | null>(null);
  setContext(feedbackAlertKey, feedbackAlert);
  import type { FormValidationFeedback, ReportFormValidationError } from "./lib/form-validation";
  import { version as packageVersion } from "../package.json";
  import { createBulkAccountFields, type BulkAccountFields, type BulkAccountOperation, type BulkPasswordMode, type SettingsView, type StorageInfo } from "./lib/view-models";
  import { getVersion } from "@tauri-apps/api/app";
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { disable as disableAutostart, enable as enableAutostart, isEnabled as isAutostartEnabled } from "@tauri-apps/plugin-autostart";
  import { createBackupController, emptyBackupView } from "./lib/controllers/backup-controller";
  import { backupPlatform } from "./lib/backup-platform";
  import OverlayLayer from "./components/OverlayLayer.svelte";
  import VaultLockScreen from "./components/VaultLockScreen.svelte";
  import VaultStorageStatus from "./components/VaultStorageStatus.svelte";
  import WorkspaceContent from "./components/WorkspaceContent.svelte";

  import {
    GENERATOR_DEFAULT_RATIO,
    LIST_DEFAULT_RATIO,
    SIDEBAR_DEFAULT_RATIO,
    initialItems,
  } from "./lib/constants";
  import { createDefaultAppSettings, loadAppSettings, normalizeAppSettings, resetAppSettings, saveAppSettings } from "./lib/app-settings";
  import {
    formatDeviceInfo,
    getBulkPasswordMatchKey,
  } from "./lib/device-commands";
  import {
    createAccountPasswordController,
    type AccountPasswordDerivedState,
    type AccountPasswordState,
  } from "./lib/controllers/account-password-controller";
  import { createConfigTransferController, type ConfigTransferState } from "./lib/controllers/config-transfer-controller";
  import { createDeviceController, type DeviceControllerState } from "./lib/controllers/device-controller";
  import { createDeviceTypeController, type DeviceTypeControllerState } from "./lib/controllers/device-type-controller";
  import { createEditableContextController } from "./lib/controllers/editable-context-controller";
  import { createRecoveryFileController } from "./lib/controllers/recovery-file-controller";
  import { createKeyboardController, type KeyboardState } from "./lib/controllers/keyboard-controller";
  import { createNavigationController, type NavigationState } from "./lib/controllers/navigation-controller";
  import { createOverlayController, getBusinessMenuOrigin, type OverlayState } from "./lib/controllers/overlay-controller";
  import { captureEditableSelection, type EditableSelection, type EditableTarget } from "./lib/editable-context";
  import { createPasswordGeneratorController, type PasswordGeneratorState } from "./lib/controllers/password-generator-controller";
  import { createSnapshotController } from "./lib/controllers/snapshot-controller";
  import { createStatusController, type StatusViewState } from "./lib/controllers/status-controller";
  import type { StatusOperation, StatusPresentation } from "./lib/status-presentation";
  import { createVaultStorageController, type VaultStorageState } from "./lib/controllers/vault-storage-controller";
  import { createWorkspaceLayoutController } from "./lib/controllers/workspace-layout-controller";
  import { createWindowSettingsController } from "./lib/controllers/window-settings-controller";
  import { ensureDeviceTypeMetadata } from "./lib/device-type-meta";
  import type {
    AccountForm,
    AppSettings,
    ActiveDialog,
    ActivePopover,
    BulkPasswordForm,
    BulkPasswordMatch,
    ConfigData,
    ConfigTransferFormat,
    ConfigImportMode,
    ConfirmationAction,
    DeviceForm,
    DeviceType,
    DeviceTypeMeta,
    DeviceTypeSortMode,
    GeneratorTarget,
    PendingConfirmation,
    PasswordHistory,
    PersistedVaultState,
    PopoverPosition,
    ResizePane,
    SortMode,
    TypeForm,
    TypePickerScope,
    VaultItem,
    VaultSnapshot,
    VaultPasswordDialogMode,
  } from "./lib/types";
  import { filterDeviceTypeChoices, getErrorMessage } from "./lib/utils";
  import {
    normalizeDeviceTypeMetaList,
  } from "./lib/config";
  import {
    createBlankItem,
    createEmptyAccountForm,
    createEmptyDeviceForm,
    iconClassForType as resolveIconClassForType,
    getAccounts,
    normalizeVaultItems,
  } from "./lib/vault";
  import { sortPasswordHistory } from "./lib/selectors/account-selectors";
  import { getDeviceTypeRows, getFilteredVaultItems, getVisibleDeviceTypeOptions } from "./lib/selectors/device-selectors";
  import { createPasswordStrengthSession } from "./lib/password-strength-session";
  import { createWindowEvents } from "./lib/window-events";
  import { platformOperation } from "./lib/platform-operation";
  import { createVaultSecurityApi } from "./lib/vault-security-api";
  import { createSettingsSaveSession } from "./lib/settings-save-session";
  import { createSearchSession } from "./lib/search-session";
  import { createStartupSession } from "./lib/startup-session";
  import { createAutoLockSession } from "./lib/auto-lock-session";
  import { hasClipboardText, readClipboardText, writeClipboardText } from "./lib/clipboard";

  let vaultPasswordWarning = "";
  const vaultSecurity = createVaultSecurityApi(invoke, warning => (vaultPasswordWarning = warning));
  let items: VaultItem[] = initialItems;
  let customDeviceTypes: DeviceTypeMeta[] = [];
  let vaultSnapshots: VaultSnapshot[] = [];
  let vaultStorageState: VaultStorageState = "loading";
  let vaultStorageError = "";
  let vaultBackupRecoveryRequired = false;
  let vaultCanExit = false;
  let vaultExitError = "";
  let vaultExiting = false;
  let hydrated = false;
  let searchQuery = "";
  let searchDraft = "";
  // 搜索会话合并连续输入，提交时同步导航与最近视图。
  const searchSession = createSearchSession((value) => {
    navigationController.updateSearch(value);
    persistLastView();
  }, { setTimeout: (callback, delay) => window.setTimeout(callback, delay), clearTimeout: timer => window.clearTimeout(timer) });
  let selectedDeviceType: "全部设备" | DeviceType = "全部设备";
  let selectedId = 0;
  let sortMode: SortMode = "updatedDesc";
  let deviceTypeSortMode: DeviceTypeSortMode = "default";
  let historySortDesc = true;
  let activeDialog: ActiveDialog = null;
  let activePopover: ActivePopover = null;
  let editableContextTarget: EditableTarget | null = null;
  let editableSelection: EditableSelection = { start: 0, end: 0 };
  let editableContext: OverlayState["editableContext"] = null;
  let pendingConfirmation: PendingConfirmation | null = null;
  let menuDialogOpener: HTMLElement | null = null;
  let confirmationBusy = false;
  let confirmationError = "";
  let confirmationReportedStatus = "";
  let deferredStatusAlert: StatusViewState | null = null;
  let formValidationFeedback: FormValidationFeedback | null = null;
  let formValidationRevision = 0;
  const reportValidationError: ReportFormValidationError = (form, field, message) => {
    if (confirmationBusy || activeDialog !== form) {
      showStatus(message, undefined, "", null, { tone: "warning", operation: "general" });
      return;
    }
    formValidationFeedback = { form, field, message, revision: ++formValidationRevision };
  };
  $: if (formValidationFeedback && activeDialog !== formValidationFeedback.form) formValidationFeedback = null;
  $: if (!pendingConfirmation) confirmationError = "";
  $: if (!activeDialog && !pendingConfirmation && !generatorPanelOpen) menuDialogOpener = null;
  let pendingImportedConfig: ConfigData | null = null;
  let pendingConfigFormat: ConfigTransferFormat = "json";
  let importConfigMode: ConfigImportMode = "add-missing";
  let exportConfigFormat: ConfigTransferFormat = "json";
  let contextDeviceType: "全部设备" | DeviceType = "全部设备";
  let popoverPosition: PopoverPosition = { top: 72, left: 22 };
  let deviceForm: DeviceForm = createEmptyDeviceForm();
  let accountForm: AccountForm = createEmptyAccountForm();
  let typeForm: TypeForm = { originalUuid: null, originalLabel: null, label: "", color: "blue" };
  let passwordForm: AccountPasswordState["passwordForm"] = { password: "", reason: "", target: null };
  let bulkPasswordForm: BulkPasswordForm = { deviceType: "全部设备", selectedKeys: [], password: "", reason: "" };
  let bulkUsernameSearch = "";
  let openTypePicker: TypePickerScope | null = null;
  let deviceTypeSearch = "";
  let bulkTypeSearch = "";
  let bulkAccountFields = createBulkAccountFields();
  const bulkAccountDrafts = new Map<BulkPasswordMode, {
    form: BulkPasswordForm;
    typeSearch: string;
    usernameSearch: string;
    fields: BulkAccountFields;
  }>();
  let selectedAccountId = 0;
  let selectedAccountIds: number[] = [];
  let passwordVisible = false;
  let historyOpen = false;
  let historyContextKey = "";
  let visibleHistoryIds: number[] = [];
  let generatorPanelOpen = false;
  let generatorTarget: GeneratorTarget = null;
  let generatedPassword = "";
  let generatorLength = 8;
  let generatorLengthInput = "8";
  let useUpper = true;
  let useLower = true;
  let useNumbers = true;
  let useSymbols = true;
  let excludeSimilar = true;
  let preventRepeats = false;
  let minimumNumbers = 2;
  let minimumSymbols = 2;
  let allowedSymbols = "!@#$%^&*+-_=?.";
  let excludedCharacters = "";
  let statusMessage = "";
  let statusPresentation: StatusPresentation = { tone: "info", operation: "general" };
  let statusActionLabel = "";
  let revealResetToken = 0;
  let searchInput: HTMLInputElement | null = null;
  let sidebarRatio = SIDEBAR_DEFAULT_RATIO;
  let sidebarCollapsed = false;
  let listRatio = LIST_DEFAULT_RATIO;
  let generatorRatio = GENERATOR_DEFAULT_RATIO;
  let resizingPane: ResizePane | null = null;
  let layoutStyle = "";
  let selectedDeviceFormTypeMeta: DeviceTypeMeta;
  let accountPasswordDerived: AccountPasswordDerivedState;
  let selectedTypeDeviceCount = 0;
  let passwordStrength = "";
  const passwordStrengthSession = createPasswordStrengthSession({
    setLabel: (label) => (passwordStrength = label),
  });
  let canUseGeneratorForCurrentAccount = true;
  let canUseGeneratorForBulkUpdate = true;
  let backupView = emptyBackupView();
  let appSettings: AppSettings = createDefaultAppSettings();
  let settingsActiveSection: SettingsView["activeSection"] = "interface";
  let settingsLoaded = false;
  let settingsReadFailed = false;
  // 设置会话串行保存偏好，并在读取失败时阻止覆盖原文件。
  const settingsSaveSession = createSettingsSaveSession({
    read: () => appSettings,
    ready: () => settingsLoaded && !settingsReadFailed,
    save: saveAppSettings,
    onError: reportSettingsSaveError,
  }, { setTimeout: (callback, delay) => window.setTimeout(callback, delay), clearTimeout: timer => window.clearTimeout(timer) });
  let systemThemeMediaQuery: MediaQueryList | null = null;
  let tooltipEnabled = true;
  let autostartAvailable = false;
  let autostartUpdating = false;
  let appVersion = packageVersion;
  let dataDialogReturnToSettings = false;
  let installationPath = "";
  let appDataPath = "";
  let storageMode: StorageInfo["storageMode"] | null = null;
  let environmentStatus: SettingsView["environmentStatus"] = isTauri() ? "loading" : "preview";
  let operatingSystem = "";
  let applicationArch = "";
  let vaultLockEnabled = false;
  let vaultLocked = false;
  let vaultUnlockBusy = false;
  let vaultUnlockError = "";
  let vaultUnlockPassword = "";
  let vaultPasswordDialogMode: VaultPasswordDialogMode = "set";
  let vaultPasswordForm = { currentPassword: "", newPassword: "", confirmPassword: "" };
  let vaultPasswordError = "";
  let vaultPasswordBusy = false;
  let recoveryKey = "";
  let recoveryAcknowledged = false;
  let recoveryBusy = false;
  let recoveryError = "";
  let recoveryFileContent = "";
  let recoveryFileName = "";
  let recoveryFileSaved = false;
  let recoveryFileBusy = false;
  let recoveryFileError = "";

  // 自动锁定会话根据资产库、安全状态和用户活动触发锁定。
  const autoLockSession = createAutoLockSession({
    read: () => ({
      enabled: vaultLockEnabled,
      locked: vaultLocked,
      hasRecoveryKey: Boolean(recoveryKey),
      minutes: appSettings.interface.autoLockMinutes,
      storageReady: vaultStorageState === "ready",
      settingsLoaded,
    }),
    lock: lockVaultNow,
  });

  const windowSettingsController = createWindowSettingsController({
    read: () => appSettings,
    writeBounds: (windowBounds) => {
      if (!settingsLoaded || !appSettings.workspace.rememberWindowBounds) return;
      appSettings = {
        ...appSettings,
        workspace: { ...appSettings.workspace, windowBounds },
      };
      scheduleAppSettingsSave();
    },
  });

  function applyGeneratorSettings(generator: AppSettings["passwordGenerator"]) {
    generatorLength = generator.length;
    generatorLengthInput = String(generator.length);
    useUpper = generator.useUpper;
    useLower = generator.useLower;
    useNumbers = generator.useNumbers;
    useSymbols = generator.useSymbols;
    excludeSimilar = generator.excludeSimilar;
    preventRepeats = generator.preventRepeats;
    minimumNumbers = generator.minimumNumbers;
    minimumSymbols = generator.minimumSymbols;
    allowedSymbols = generator.allowedSymbols;
    excludedCharacters = generator.excludedCharacters;
  }

  function applyAppSettings(settings: AppSettings, restoreLastView = false) {
    tooltipEnabled = settings.interface.tooltipEnabled;
    applyInterfaceSettings(settings);
    sortMode = settings.workspace.deviceSortMode;
    deviceTypeSortMode = settings.workspace.deviceTypeSortMode;
    if (settings.workspace.rememberLayout) layoutController.restore(settings.workspace.paneLayout);
    applyGeneratorSettings(settings.passwordGenerator);
    if (restoreLastView && settings.workspace.rememberLastView) {
      selectedDeviceType = settings.workspace.lastView.deviceType;
      searchQuery = settings.workspace.lastView.searchQuery;
      searchDraft = searchQuery;
      sortMode = settings.workspace.lastView.sortMode;
    }
  }

  function reportSettingsSaveError(error: unknown) {
        showStatus(
          `设置保存失败：${getErrorMessage(error ?? String(error))}`,
          6000,
          "重试保存",
          () => {
            void persistAppSettings().then(() => showStatus("应用设置已保存", undefined, "", null, { tone: "success", operation: "settings" })).catch((retryError) => {
              showStatus(`设置保存失败：${getErrorMessage(retryError ?? String(retryError))}`, 6000, "", null, { tone: "error", operation: "settings" });
            });
          }, { tone: "error", operation: "settings" },
        );
  }

  function scheduleAppSettingsSave() {
    settingsSaveSession.schedule();
  }

  function persistAppSettings() {
    if (settingsReadFailed) return Promise.reject(new Error("原应用设置尚未恢复，已阻止覆盖设置文件"));
    return settingsSaveSession.persist();
  }

  function updateAppSettings(next: AppSettings) {
    appSettings = normalizeAppSettings(next);
    applyAppSettings(appSettings);
    scheduleAppSettingsSave();
  }

  function updateInterfaceSettings(patch: Partial<AppSettings["interface"]>) {
    updateAppSettings({ ...appSettings, interface: { ...appSettings.interface, ...patch } });
  }

  // 布局控制器管理分栏尺寸，并在允许时记住调整结果。
  const layoutController = createWorkspaceLayoutController({
    isSidebarCollapsed: () => sidebarCollapsed,
    read: () => ({ sidebarRatio, listRatio, generatorRatio }),
    write: (layout) => {
      sidebarRatio = layout.sidebarRatio;
      listRatio = layout.listRatio;
      generatorRatio = layout.generatorRatio;
      if (settingsLoaded && appSettings.workspace.rememberLayout && !resizingPane) {
        appSettings = {
          ...appSettings,
          workspace: {
            ...appSettings.workspace,
            paneLayout: { ...layout },
          },
        };
        scheduleAppSettingsSave();
      }
    },
    setResizingPane: (pane) => (resizingPane = pane),
    onResizeEnd: () => {
      if (!settingsLoaded || !appSettings.workspace.rememberLayout) return;
      appSettings = {
        ...appSettings,
        workspace: {
          ...appSettings.workspace,
          paneLayout: { sidebarRatio, listRatio, generatorRatio },
        },
      };
      scheduleAppSettingsSave();
    },
    beforeResize: () => {
      activePopover = null;
      openTypePicker = null;
    },
  });

  let statusAlertRevision = 0;
  function publishStatusAlert(state: StatusViewState) {
    const revision = ++statusAlertRevision;
    if (!state.message) {
      feedbackAlert.set(null);
      deferredStatusAlert = null;
      return;
    }
    if (confirmationBusy) {
      feedbackAlert.set(null);
      deferredStatusAlert = state;
      return;
    }
    void tick().then(() => {
      if (revision !== statusAlertRevision) return;
      const dialogs = document.querySelectorAll<HTMLElement>("[data-modal-id][data-state='open']");
      const owner = dialogs[dialogs.length - 1]?.dataset.modalId ?? "";
      feedbackAlert.set({ ...state, owner, dismiss: () => statusController.dismissAlert(), runAction: () => statusController.runAlertAction() });
    });
  }
  const statusController = createStatusController({
    writeAlert: publishStatusAlert,
    write: (state) => {
      statusMessage = state.message;
      statusPresentation = state.presentation;
      statusActionLabel = state.actionLabel;
    },
  });

  // 密码生成器控制器管理规则、生成结果和表单回填入口。
  const passwordGeneratorController = createPasswordGeneratorController({
    read: (): PasswordGeneratorState => ({
      panelOpen: generatorPanelOpen,
      target: generatorTarget,
      generatedPassword,
      length: generatorLength,
      lengthInput: generatorLengthInput,
      useUpper,
      useLower,
      useNumbers,
      useSymbols,
      excludeSimilar,
      preventRepeats,
      minimumNumbers,
      minimumSymbols,
      allowedSymbols,
      excludedCharacters,
    }),
    write: (state) => {
      generatorPanelOpen = state.panelOpen;
      generatorTarget = state.target;
      generatedPassword = state.generatedPassword;
      generatorLength = state.length;
      generatorLengthInput = state.lengthInput;
      useUpper = state.useUpper;
      useLower = state.useLower;
      useNumbers = state.useNumbers;
      useSymbols = state.useSymbols;
      excludeSimilar = state.excludeSimilar;
      preventRepeats = state.preventRepeats;
      minimumNumbers = state.minimumNumbers;
      minimumSymbols = state.minimumSymbols;
      allowedSymbols = state.allowedSymbols;
      excludedCharacters = state.excludedCharacters;
    },
    openDialog: (dialog) => (activeDialog = dialog),
  });

  // 导航控制器同步分类、设备选择、搜索和工作区重置。
  const navigationController = createNavigationController({
    read: (): NavigationState => ({
      items,
      selectedDeviceType,
      selectedId,
      selectedAccountId,
      selectedAccountIds,
      searchQuery,
      sortMode,
      activePopover,
      passwordVisible,
      visibleHistoryIds,
    }),
    write: (patch) => {
      if (patch.items) items = patch.items;
      if (patch.selectedDeviceType) selectedDeviceType = patch.selectedDeviceType;
      if (patch.selectedId !== undefined) selectedId = patch.selectedId;
      if (patch.selectedAccountId !== undefined) selectedAccountId = patch.selectedAccountId;
      if (patch.selectedAccountIds) selectedAccountIds = patch.selectedAccountIds;
      if (patch.searchQuery !== undefined) searchQuery = patch.searchQuery;
      if (patch.sortMode) sortMode = patch.sortMode;
      if ("activePopover" in patch) activePopover = patch.activePopover ?? null;
      if (patch.passwordVisible !== undefined) passwordVisible = patch.passwordVisible;
      if (patch.visibleHistoryIds) visibleHistoryIds = patch.visibleHistoryIds;
    },
    focusSearch: () => {
      searchInput?.focus();
      searchInput?.select();
    },
  });

  // 设备类型控制器处理类型资料、图标与删除确认。
  const deviceTypeController = createDeviceTypeController({
    read: (): DeviceTypeControllerState => ({
      items,
      customDeviceTypes,
      selectedDeviceType,
      selectedId,
      selectedAccountIds,
      typeForm,
    }),
    write: (patch) => {
      if (patch.items) items = patch.items;
      if (patch.customDeviceTypes) customDeviceTypes = patch.customDeviceTypes;
      if (patch.selectedDeviceType) selectedDeviceType = patch.selectedDeviceType;
      if (patch.selectedId !== undefined) selectedId = patch.selectedId;
      if (patch.selectedAccountIds) selectedAccountIds = patch.selectedAccountIds;
      if (patch.typeForm) typeForm = patch.typeForm;
    },
    setActiveDialog: (dialog) => (activeDialog = dialog),
    setActivePopover: (popover) => (activePopover = popover),
    setPendingConfirmation: (confirmation) => (pendingConfirmation = confirmation),
    showStatus,
    reportValidationError,
    createSafetySnapshot,
    offerSnapshotUndo,
  });

  // 设备控制器负责设备表单和批量设备操作。
  const deviceController = createDeviceController({
    read: (): DeviceControllerState => ({
      items,
      selectedItem,
      selectedAccounts,
      selectedDeviceType,
      selectedId,
      selectedAccountId,
      selectedAccountIds,
      searchQuery,
      hasSelectedDevice,
      deviceTypeOptions,
      deviceForm,
      activeDialog,
      activePopover,
      openTypePicker,
      deviceTypeSearch,
    }),
    write: (patch) => {
      if (patch.items) items = patch.items;
      if (patch.selectedDeviceType) selectedDeviceType = patch.selectedDeviceType;
      if (patch.selectedId !== undefined) selectedId = patch.selectedId;
      if (patch.selectedAccountId !== undefined) selectedAccountId = patch.selectedAccountId;
      if (patch.selectedAccountIds) selectedAccountIds = patch.selectedAccountIds;
      if (patch.searchQuery !== undefined) searchQuery = patch.searchQuery;
      if (patch.deviceForm) deviceForm = patch.deviceForm;
      if ("activeDialog" in patch) activeDialog = patch.activeDialog ?? null;
      if ("activePopover" in patch) activePopover = patch.activePopover ?? null;
      if ("openTypePicker" in patch) openTypePicker = patch.openTypePicker ?? null;
      if (patch.deviceTypeSearch !== undefined) deviceTypeSearch = patch.deviceTypeSearch;
    },
    getTypeMeta,
    iconClassForType,
    openAddTypeDialog,
    showStatus,
    reportValidationError,
    createSafetySnapshot,
    offerSnapshotUndo,
    setPendingConfirmation: (confirmation) => (pendingConfirmation = confirmation),
  });

  // 账号与改密控制器维护账号选择、编辑、改密和密码历史。
  const accountPasswordController = createAccountPasswordController({
    read: (): AccountPasswordState => ({
      items,
      deviceTypeOptionsLength: deviceTypeOptions.length,
      selectedItem,
      hasSelectedDevice,
      selectedDeviceType,
      selectedId,
      selectedAccountId,
      selectedAccountIds,
      accountForm,
      passwordForm,
      bulkPasswordForm,
      bulkUsernameSearch,
      editableContext,
      bulkTypeSearch,
      passwordVisible,
      visibleHistoryIds,
    }),
    write: (patch) => {
      if (patch.items !== undefined) items = patch.items;
      if (patch.selectedId !== undefined) selectedId = patch.selectedId;
      if (patch.selectedAccountId !== undefined) selectedAccountId = patch.selectedAccountId;
      if (patch.selectedAccountIds !== undefined) selectedAccountIds = patch.selectedAccountIds;
      if (patch.accountForm !== undefined) accountForm = patch.accountForm;
      if (patch.passwordForm !== undefined) passwordForm = patch.passwordForm;
      if (patch.bulkPasswordForm !== undefined) bulkPasswordForm = patch.bulkPasswordForm;
      if (patch.bulkUsernameSearch !== undefined) bulkUsernameSearch = patch.bulkUsernameSearch;
      if ("editableContext" in patch) editableContext = patch.editableContext ?? null;
      if (patch.bulkTypeSearch !== undefined) bulkTypeSearch = patch.bulkTypeSearch;
      if (patch.passwordVisible !== undefined) passwordVisible = patch.passwordVisible;
      if (patch.visibleHistoryIds !== undefined) visibleHistoryIds = patch.visibleHistoryIds;
    },
    showStatus,
    reportValidationError,
    copyText,
    createSafetySnapshot,
    offerSnapshotUndo,
    setActiveDialog: (dialog) => (activeDialog = dialog),
    getActiveDialog: () => activeDialog,
    setActivePopover: (popover) => (activePopover = popover),
    setPendingConfirmation: (confirmation) => (pendingConfirmation = confirmation),
    setOpenTypePicker: (scope) => (openTypePicker = scope),
    getGeneratorState: () => ({ target: generatorTarget, generatedPassword }),
    generatePassword,
    closeGeneratorPanel,
  });

  // 浮层控制器管理菜单、右键选区和确认层入口。
  const overlayController = createOverlayController({
    read: (): OverlayState => ({
      activeDialog,
      activePopover,
      pendingConfirmation,
      pendingImportedConfig,
      popoverPosition,
      contextDeviceType,
      selectedDeviceType,
      passwordVisible,
      visibleHistoryIds,
      openTypePicker,
      editableContext,
    }),
    write: (patch) => {
      if ("activeDialog" in patch) activeDialog = patch.activeDialog ?? null;
      if ("activePopover" in patch) activePopover = patch.activePopover ?? null;
      if ("pendingConfirmation" in patch) pendingConfirmation = patch.pendingConfirmation ?? null;
      if ("pendingImportedConfig" in patch) pendingImportedConfig = patch.pendingImportedConfig ?? null;
      if (patch.popoverPosition) popoverPosition = patch.popoverPosition;
      if (patch.contextDeviceType) contextDeviceType = patch.contextDeviceType;
      if (patch.selectedDeviceType) selectedDeviceType = patch.selectedDeviceType;
      if (patch.passwordVisible !== undefined) passwordVisible = patch.passwordVisible;
      if (patch.visibleHistoryIds) visibleHistoryIds = patch.visibleHistoryIds;
      if ("openTypePicker" in patch) openTypePicker = patch.openTypePicker ?? null;
      if ("editableContext" in patch) editableContext = patch.editableContext ?? null;
    },
    hasSelectedDevice: () => hasSelectedDevice,
    hasAccount: (id) => selectedAccounts.some((account) => account.id === id),
    selectDevice,
    selectAccount,
    setEditableContextTarget: (target) => {
      editableContextTarget = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement ? target : null;
      if (editableContextTarget) editableSelection = captureEditableSelection(editableContextTarget);
    },
    hasClipboardText,
  });

  // 键盘控制器根据当前界面层级分派快捷键。
  const keyboardController = createKeyboardController({
    read: (): KeyboardState => ({
      vaultStorageState,
      openTypePicker,
      pendingConfirmation,
      activeDialog,
      generatorPanelOpen,
      activePopover,
      searchQuery,
      filteredItems,
      selectedItemId: selectedItem.id,
      selectedAccountId: selectedAccount.id,
      hasSelectedDevice,
    }),
    write: (patch) => {
      if ("openTypePicker" in patch) openTypePicker = patch.openTypePicker ?? null;
      if ("pendingConfirmation" in patch) pendingConfirmation = patch.pendingConfirmation ?? null;
      if ("activeDialog" in patch) activeDialog = patch.activeDialog ?? null;
      if ("activePopover" in patch) activePopover = patch.activePopover ?? null;
    },
    actions: {
      cancelPaneResize: () => layoutController.cancelResize(),
      closeGenerator: () => closeGeneratorPanel(),
      closeOverlays,
      cancelPendingConfirmation,
      clearSearch,
      confirmPendingAction,
      saveActiveDialog,
      selectDevice: (id) => {
        selectDevice(id);
        const row = document.querySelector<HTMLButtonElement>(`[data-device-row-id="${id}"]`);
        row?.focus({ preventScroll: true });
        row?.scrollIntoView({ block: "nearest" });
      },
      focusSearch: focusSearchInput,
      openAddAccount: openAddAccountDialog,
      openAddDevice: () => openAddDeviceDialog(),
      openGenerator: () => openGeneratorPanel(),
      openBulkPassword: () => document.getElementById("bulk-management-trigger")?.click(),
      openPassword: openPasswordDialog,
      openEditDevice: openEditDeviceDialog,
    },
  });

  // 资产库存储控制器协调加载、保存、备份回退和关闭。
  const vaultStorageController = createVaultStorageController({
    capture: (revision) => createPersistedVaultState(revision),
    applyLoaded: applyPersistedVaultState,
    clampLayout: () => layoutController.clamp(),
    showStatus,
    persistAppSettings,
    captureWindowBounds: () => windowSettingsController.capture(),
    isLockEnabled: () => vaultLockEnabled,
    isLocked: () => vaultLocked,
    hasPendingRecoveryFile: () => Boolean(recoveryKey && (!recoveryFileSaved || !recoveryAcknowledged)),
    isSecurityOperationBusy: () => vaultPasswordBusy || recoveryBusy || recoveryFileBusy || confirmationBusy || backupView.busy,
    lock: lockVaultSession,
    clearSensitiveState: clearSensitiveVaultState,
    writeViewState: (state) => {
      vaultStorageState = state.state;
      vaultStorageError = state.error;
      vaultBackupRecoveryRequired = state.canRecoverBackup;
      vaultCanExit = state.canExit;
      vaultExitError = state.exitError;
      vaultExiting = state.exiting;
      hydrated = state.hydrated;
    },
  });

  // 快照控制器管理安全快照、恢复和撤销。
  const snapshotController = createSnapshotController({
    read: () => ({ items, customDeviceTypes, snapshots: vaultSnapshots }),
    writeSnapshots: (snapshots) => (vaultSnapshots = snapshots),
    applySnapshot: applySnapshotData,
    setActiveDialog: (dialog) => (activeDialog = dialog),
    setPendingConfirmation: (confirmation) => {
      if (!confirmationBusy || confirmation !== null) pendingConfirmation = confirmation;
    },
    showStatus,
    persistImmediately: () => vaultStorageController.persistImmediately(),
    refreshDirtyState: () => vaultStorageController.refreshDirtyState(),
  });

  // 配置传输控制器连接文件选择、导入预览和导出。
  const configTransferController = createConfigTransferController({
    read: (): ConfigTransferState => ({
      items,
      customDeviceTypes,
      pendingImportedConfig,
      pendingConfigFormat,
      importConfigMode,
      exportConfigFormat,
    }),
    write: (patch) => {
      if (patch.items) items = patch.items;
      if (patch.customDeviceTypes) customDeviceTypes = patch.customDeviceTypes;
      if ("pendingImportedConfig" in patch) pendingImportedConfig = patch.pendingImportedConfig ?? null;
      if (patch.pendingConfigFormat) pendingConfigFormat = patch.pendingConfigFormat;
      if (patch.importConfigMode) importConfigMode = patch.importConfigMode;
      if (patch.exportConfigFormat) exportConfigFormat = patch.exportConfigFormat;
    },
    setActiveDialog: (dialog) => (activeDialog = dialog),
    setActivePopover: (popover) => (activePopover = popover),
    setPendingConfirmation: (confirmation) => (pendingConfirmation = confirmation),
    showStatus,
    createSafetySnapshot,
    offerSnapshotUndo,
    resetWorkspaceAfterReplace: (nextItems) => {
      resetWorkspaceForDataset(nextItems);
    },
    isExportPasswordConfigured: () => vaultLockEnabled,
    verifyExportPassword: (password) => vaultSecurity.verify(password),
  });

  // 独立备份控制器协调加密备份创建和经确认的恢复。
  const backupController = createBackupController({
    available: () => isTauri() && hydrated && !vaultLocked && vaultStorageState === "ready",
    capture: () => createPersistedVaultState(0),
    flushVault: () => vaultStorageController.persistImmediately(),
    createSafetySnapshot: () => createSafetySnapshot("恢复加密备份前自动保存"),
    applyVault: (data) => {
      applyPersistedVaultState(data);
      resetWorkspaceForDataset(items);
    },
    persistRestored: () => vaultStorageController.persistImmediately(),
    publish: (view) => (backupView = view),
    close: () => { settingsActiveSection = "data"; activeDialog = "settings"; },
  }, backupPlatform);

  async function openEncryptedBackup(mode: "create" | "restore") {
    if (!isTauri() || vaultLocked || vaultStorageState !== "ready") return;
    activePopover = null;
    dataDialogReturnToSettings = false;
    const opened = await backupController.open(mode);
    if (opened) activeDialog = "backup";
    else if (backupView.error) showStatus(backupView.error, 6000, "", null, { tone: "error", operation: "restore" });
  }

  function applyPersistedVaultState(parsed: PersistedVaultState) {
    items = parsed.items;
    customDeviceTypes = parsed.customDeviceTypes;
    ensureDeviceTypeMetaForItems(items);
    vaultSnapshots = Array.isArray(parsed.snapshots) ? parsed.snapshots.slice(0, 10) : [];
    if (appSettings.workspace.rememberLastView) {
      const rememberedType = appSettings.workspace.lastView.deviceType;
      selectedDeviceType = rememberedType === "全部设备" || customDeviceTypes.some((type) => type.label === rememberedType)
        ? rememberedType
        : "全部设备";
      searchQuery = appSettings.workspace.lastView.searchQuery;
      sortMode = appSettings.workspace.lastView.sortMode;
    }
    if (appSettings.workspace.rememberLastView) {
      selectedId = items.find((item) => item.uuid === appSettings.workspace.lastView.selectedDeviceUuid)?.id ?? items[0]?.id ?? 0;
    }
  }

  function createPersistedVaultState(revision: number): PersistedVaultState {
    return {
      revision,
      items,
      customDeviceTypes,
      snapshots: vaultSnapshots,
    };
  }

  async function createSafetySnapshot(reason: string) {
    return snapshotController.createSafetySnapshot(reason);
  }

  function applySnapshotData(snapshot: VaultSnapshot) {
    items = normalizeVaultItems(snapshot.items);
    customDeviceTypes = normalizeDeviceTypeMetaList(snapshot.customDeviceTypes);
    ensureDeviceTypeMetaForItems(items);
    resetWorkspaceForDataset(items);
  }

  function resetWorkspaceForDataset(nextItems: VaultItem[]) {
    searchSession.cancel();
    navigationController.resetWorkspace(nextItems);
    searchDraft = "";
    historyOpen = false;
    historyContextKey = "";
  }

  // 启动时加载应用偏好，并读取自启状态和运行环境。
  async function initializeAppSettings() {
    try {
      const loaded = await loadAppSettings();
      appSettings = loaded;
      applyAppSettings(appSettings, true);
      settingsLoaded = true;
      await windowSettingsController.restore();
      await windowSettingsController.mount();
    } catch (error) {
      settingsReadFailed = true;
      appSettings = createDefaultAppSettings();
      applyAppSettings(appSettings, true);
      settingsLoaded = true;
      await windowSettingsController.mount();
      showStatus(`应用设置读取失败，已使用默认设置：${getErrorMessage(error ?? String(error))}`, 6000, "", null, { tone: "error", operation: "settings" });
    }
    if (isTauri()) {
      try {
        const enabled = await isAutostartEnabled();
        autostartAvailable = true;
        if (enabled) {
          // Refresh existing registrations so installations created before the
          // tray-only launch marker was added receive the new startup argument.
          try {
            await enableAutostart();
          } catch (error) {
            showStatus(`开机自启配置更新失败：${getErrorMessage(error ?? String(error))}`, 6000, "", null, { tone: "error", operation: "settings" });
          }
        }
        if (!settingsReadFailed && appSettings.interface.startOnBoot !== enabled) {
          appSettings = normalizeAppSettings({
            ...appSettings,
            interface: { ...appSettings.interface, startOnBoot: enabled },
          });
          await persistAppSettings();
        }
      } catch (error) {
        showStatus(`开机自启状态读取失败：${getErrorMessage(error ?? String(error))}`, 6000, "", null, { tone: "error", operation: "settings" });
      }
      try {
        appVersion = await getVersion();
      } catch {
        // Keep the package version fallback in browser preview or older runtimes.
      }
      try {
        const storageInfo = await platformOperation("system", () => invoke<StorageInfo>("get_storage_info"));
        installationPath = storageInfo.installationPath;
        appDataPath = storageInfo.appDataPath;
        storageMode = storageInfo.storageMode;
        operatingSystem = storageInfo.operatingSystem;
        applicationArch = storageInfo.applicationArch;
        environmentStatus = "ready";
      } catch (error) {
        environmentStatus = "failed";
        showStatus(`运行环境读取失败：${getErrorMessage(error ?? String(error))}`, 6000, "", null, { tone: "error", operation: "general" });
      }
    }
  }

  async function openStoragePath(kind: "installation" | "app-data") {
    if (!isTauri()) {
      showStatus("浏览器预览模式不支持打开本地目录", undefined, "", null, { tone: "info", operation: "general" });
      return;
    }
    if (environmentStatus !== "ready") return;
    try {
      await platformOperation("system", () => invoke("open_storage_path", { kind }));
    } catch (error) {
      showStatus(`打开目录失败：${getErrorMessage(error ?? String(error))}`, 6000, "", null, { tone: "error", operation: "general" });
    }
  }

  function applyInterfaceSettings(settings: AppSettings) {
    const resolvedTheme = settings.interface.theme === "system"
      ? systemThemeMediaQuery?.matches ? "dark" : "light"
      : settings.interface.theme;
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.dataset.themePreference = settings.interface.theme;
    void windowSettingsController.applyTheme(settings.interface.theme);
  }

  function handleSystemThemeChange() {
    if (appSettings.interface.theme === "system") applyInterfaceSettings(appSettings);
  }

  async function restoreSnapshot(snapshotId: string, createCurrentBackup: boolean) {
    const returnToSettings = dataDialogReturnToSettings;
    const applied = await snapshotController.restoreSnapshot(snapshotId, createCurrentBackup);
    if (!applied) return false;
    dataDialogReturnToSettings = false;
    if (returnToSettings && activeDialog === null) {
      settingsActiveSection = "data";
      activeDialog = "settings";
    }
    return true;
  }

  function offerSnapshotUndo(snapshotId: string, message: string, operation: StatusOperation) {
    // Importing from settings closes the data dialog before the toast is shown.
    // Keep that context with the undo action so restoring from the toast does
    // not unexpectedly drop the user back into the workspace.
    const returnToSettings = dataDialogReturnToSettings || activeDialog === "settings";
    snapshotController.offerUndo(snapshotId, message, () => {
      if (returnToSettings && activeDialog === null) {
        settingsActiveSection = "data";
        activeDialog = "settings";
      }
    }, operation);
  }

  function requestRestoreSnapshot(snapshot: VaultSnapshot) {
    snapshotController.requestRestore(snapshot);
  }

  async function recoverVaultBackup() {
    await vaultStorageController.recoverBackup();
    if (vaultStorageState === "ready" && !vaultLocked) autoLockSession.schedule();
  }

  async function retryVaultStorage() {
    await vaultStorageController.retry();
    if (vaultStorageState === "ready" && !vaultLocked) autoLockSession.schedule();
  }

  // 挂载时装配启动顺序和全局监听，卸载时释放会话资源。
  onMount(() => {
    systemThemeMediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    systemThemeMediaQuery.addEventListener("change", handleSystemThemeChange);
    const startup = createStartupSession({
      protectClose: () => vaultStorageController.mountCloseProtection(),
      registerTrayLock: () => isTauri()
        ? listen("tray-lock-requested", () => { void lockVaultNow(); })
        : Promise.resolve(() => undefined),
      initializeSettings: initializeAppSettings,
      initializeVault: initializeVaultLock,
      onTrayError: (error) => showStatus(
        "托盘锁定监听初始化失败：" + getErrorMessage(error, "未知错误"), 6000, "", null, { tone: "error", operation: "security" },
      ),
      onStartupError: (error) => showStatus(
        "启动初始化失败：" + getErrorMessage(error, "未知错误"), 6000, "", null, { tone: "error", operation: "general" },
      ),
    });
    void startup.start();
    overlayController.mount();
    const windowEvents = createWindowEvents(window, {
      keydown: handleGlobalKeydown,
      activity: handleUserActivity,
      resize: clampPaneLayout,
      blur: handleWindowBlur,
    });
    windowEvents.mount();
    return () => {
      startup.destroy();
      overlayController.destroy();
      windowEvents.destroy();
      vaultStorageController.destroy();
      windowSettingsController.destroy();
      systemThemeMediaQuery?.removeEventListener("change", handleSystemThemeChange);
      systemThemeMediaQuery = null;
      statusController.destroy();
      layoutController.destroy();
      searchSession.cancel();
      passwordStrengthSession.reset();
      autoLockSession.clear();
      settingsSaveSession.cancel();
    };
  });

  $: if (hydrated) {
    items;
    customDeviceTypes;
    vaultSnapshots;
    vaultStorageController.schedule();
  }

  $: {
    sidebarCollapsed;
    sidebarRatio;
    listRatio;
    generatorRatio;
    layoutStyle = layoutController.style();
  }

  $: filteredItems = getFilteredVaultItems(items, searchQuery, selectedDeviceType, sortMode);

  $: selectedItem = filteredItems.find((item) => item.id === selectedId) ?? filteredItems[0] ?? createBlankItem();
  $: hasDevices = items.length > 0;
  $: hasSelectedDevice = selectedItem.id > 0 && filteredItems.some((item) => item.id === selectedItem.id);

  $: if (filteredItems.length > 0 && !filteredItems.some((item) => item.id === selectedId)) {
    selectedId = filteredItems[0].id;
    selectedAccountId = 0;
    selectedAccountIds = [];
  }

  $: deviceTypeOptions = getVisibleDeviceTypeOptions(customDeviceTypes);
  $: typeIconPresets = new Map(deviceTypeOptions.map(type => [type.uuid, type.iconPreset]));
  $: selectedTypeIconPreset = typeIconPresets.get(selectedItem.deviceTypeUuid);
  $: deviceTypeRows = getDeviceTypeRows(deviceTypeOptions, deviceTypeSortMode, items);
  $: filteredDeviceTypeOptions = filterDeviceTypeChoices(deviceTypeOptions, deviceTypeSearch);
  $: if (activeDialog !== "bulk-password" && activeDialog !== "account-tag"
    && activeDialog !== "delete-accounts" && generatorTarget !== "bulk-password") {
    clearBulkAccountDrafts();
  }
  $: filteredBulkTypeRows = filterDeviceTypeChoices(deviceTypeRows, bulkTypeSearch);
  $: {
    deviceTypeOptions;
    selectedDeviceFormTypeMeta = getTypeMeta(deviceForm.deviceType);
  }
  $: selectedBulkTypeMeta = deviceTypeRows.find((type) => type.label === bulkPasswordForm.deviceType) ?? deviceTypeRows[0];

  $: {
    items;
    deviceTypeOptions;
    selectedItem;
    hasSelectedDevice;
    selectedDeviceType;
    selectedId;
    selectedAccountId;
    selectedAccountIds;
    accountForm;
    passwordForm;
    bulkPasswordForm;
    bulkUsernameSearch;
    bulkTypeSearch;
    passwordVisible;
    visibleHistoryIds;
    accountPasswordDerived = accountPasswordController.derive();
  }
  $: selectedAccounts = accountPasswordDerived.selectedAccounts;
  $: selectedAccount = accountPasswordDerived.selectedAccount;
  $: {
    const nextHistoryContextKey = selectedItem.uuid && selectedAccount.uuid
      ? `${selectedItem.uuid}:${selectedAccount.uuid}`
      : "";
    if (nextHistoryContextKey !== historyContextKey) {
      historyContextKey = nextHistoryContextKey;
      historyOpen = false;
    }
  }
  $: selectedAccountTargets = accountPasswordDerived.selectedAccountTargets;
  $: selectedAccountTargetCount = selectedAccountTargets.length;
  $: copyableAccountTargetCount = selectedAccountTargets.filter((account) => Boolean(account.password)).length;
  $: canDeleteSelectedAccountTargets = selectedAccountTargetCount > 0;
  $: {
    selectedItem;
    selectedAccountId;
    selectedAccountIds;
    accountPasswordController.reconcileSelection();
  }
  $: passwordStrengthSession.refresh(selectedAccount.password, [
    selectedAccount.username,
    selectedAccount.tag,
    selectedItem.deviceName,
    selectedItem.deviceType,
    selectedItem.ipAddress,
  ]);
  $: {
    items;
    selectedTypeDeviceCount = getDeviceTypeCount(selectedDeviceType);
  }
  $: canDeleteSelectedDeviceType = selectedDeviceType !== "全部设备" && selectedTypeDeviceCount === 0;
  $: listContextLabel = selectedDeviceType;
  const searchPlaceholder = "搜索设备名称、地址或其他设备信息";
  $: sortedHistory = sortPasswordHistory(selectedAccount, historySortDesc);
  $: bulkPasswordAllMatches = accountPasswordDerived.bulkPasswordAllMatches;
  $: bulkPasswordSelectedMatches = accountPasswordDerived.bulkPasswordSelectedMatches;
  $: {
    generatorTarget;
    canUseGeneratorForCurrentAccount = accountPasswordController.canUseGeneratorForCurrentAccount();
    canUseGeneratorForBulkUpdate = accountPasswordController.canUseGeneratorForBulkUpdate();
  }
  function updateSearchValue(value: string) {
    searchDraft = value;
    searchSession.update(value);
  }

  function clearSearch() {
    searchSession.cancel();
    searchDraft = "";
    navigationController.clearSearch();
    persistLastView();
  }

  function focusSearchInput() {
    navigationController.focusSearch();
  }

  function selectDeviceType(deviceType: "全部设备" | DeviceType) {
    searchSession.cancel();
    navigationController.selectDeviceType(deviceType, searchDraft);
    persistLastView();
  }

  function persistLastView(selectedDeviceUuid = selectedItem?.uuid ?? "") {
    if (!settingsLoaded || !appSettings.workspace.rememberLastView) return;
    appSettings = {
      ...appSettings,
      workspace: {
        ...appSettings.workspace,
        lastView: {
          ...appSettings.workspace.lastView,
          deviceType: selectedDeviceType,
          searchQuery,
          sortMode,
          selectedDeviceUuid,
        },
      },
    };
    scheduleAppSettingsSave();
  }

  function selectDevice(id: number) {
    navigationController.selectDevice(id);
    persistLastView(items.find((item) => item.id === id)?.uuid ?? "");
  }

  // 剪贴板入口连接平台适配和统一操作反馈。
  async function copyText(text: string, label: string) {
    if (!text) {
      showStatus(`${label}没有可复制的内容`, undefined, "", null, { tone: "warning", operation: "copy" });
      return false;
    }
    try {
      await writeClipboardText(text);
      showStatus(`${label}已复制`, undefined, "", null, { tone: "success", operation: "copy" });
      return true;
    } catch {
      showStatus(`${label}复制失败`, undefined, "", null, { tone: "error", operation: "copy" });
      return false;
    }
  }

  const { editCopy, editCut, editPaste, editSelectAll, editClearSearch } = createEditableContextController({
    read: () => ({ activePopover, editableContext, editableContextTarget, editableSelection }),
    write: (patch) => {
      if (patch.editableSelection) editableSelection = patch.editableSelection;
      if ("activePopover" in patch) activePopover = patch.activePopover ?? null;
      if ("editableContext" in patch) editableContext = patch.editableContext ?? null;
    },
    copyText,
    readClipboardText,
    showStatus,
    clearSearch,
  });

  function handleWindowBlur() {
    passwordStrengthSession.reset();
    passwordVisible = false;
    visibleHistoryIds = [];
    revealResetToken += 1;
  }

  function handleUserActivity() {
    autoLockSession.activity();
  }

  function openSnapshotsDialog() {
    dataDialogReturnToSettings = activeDialog === "settings";
    activePopover = null;
    activeDialog = "snapshots";
  }

  function openSettings() {
    dataDialogReturnToSettings = false;
    activePopover = null;
    settingsActiveSection = "interface";
    activeDialog = "settings";
  }

  function setSettingsSection(section: SettingsView["activeSection"]) {
    settingsActiveSection = section;
  }

  // 资产库锁定时清除各功能保留的敏感视图和草稿。
  function clearSensitiveVaultState() {
    backupController.clear();
    statusController.destroy();
    vaultPasswordWarning = "";
    searchSession.cancel();
    passwordStrengthSession.reset();
    items = initialItems;
    customDeviceTypes = [];
    vaultSnapshots = [];
    selectedDeviceType = "全部设备";
    searchQuery = "";
    searchDraft = "";
    selectedId = 0;
    selectedAccountId = 0;
    selectedAccountIds = [];
    historyOpen = false;
    historyContextKey = "";
    visibleHistoryIds = [];
    generatedPassword = "";
    generatorPanelOpen = false;
    generatorTarget = null;
    activeDialog = null;
    activePopover = null;
    pendingConfirmation = null;
    pendingImportedConfig = null;
    dataDialogReturnToSettings = false;
    passwordVisible = false;
    accountForm = createEmptyAccountForm();
    passwordForm = { password: "", reason: "", target: null };
    clearBulkAccountDrafts();
    deviceTypeSearch = "";
    openTypePicker = null;
    typeForm = { originalUuid: null, originalLabel: null, label: "", color: "blue" };
    deviceForm = createEmptyDeviceForm();
    vaultPasswordForm = { currentPassword: "", newPassword: "", confirmPassword: "" };
    vaultPasswordError = "";
    recoveryKey = "";
    recoveryAcknowledged = false;
    recoveryError = "";
    recoveryFileContent = "";
    recoveryFileName = "";
    recoveryFileSaved = false;
    recoveryFileError = "";
    revealResetToken += 1;
  }

  async function lockVaultSession() {
    autoLockSession.clear();
    if (!vaultLockEnabled || vaultLocked) return;
    await vaultSecurity.lock();
    clearSensitiveVaultState();
    vaultStorageController.suspend();
    vaultLocked = true;
    vaultUnlockPassword = "";
    vaultUnlockError = "";
  }

  async function lockVaultNow() {
    if (confirmationBusy || backupView.busy) {
      autoLockSession.schedule();
      return;
    }
    if (!vaultLockEnabled) {
      showStatus("请先开启启动密码", undefined, "", null, { tone: "warning", operation: "password" });
      return;
    }
    if (vaultLocked) return;
    if (recoveryKey && !recoveryFileSaved) {
      showStatus("请先保存启动密码恢复文件", 6000, "", null, { tone: "warning", operation: "restore" });
      return;
    }
    try {
      if (vaultStorageState === "save-error") {
        throw new Error("资产库尚未安全保存，请先重试保存");
      }
      if (vaultStorageState === "ready" && vaultStorageController.hasUnsavedChanges()) {
        await vaultStorageController.persistImmediately();
      }
      if (confirmationBusy || backupView.busy) {
        autoLockSession.schedule();
        return;
      }
      await lockVaultSession();
    } catch (error) {
      showStatus(`锁定资产库失败：${getErrorMessage(error ?? String(error))}`, 6000, "", null, { tone: "error", operation: "security" });
      autoLockSession.schedule();
    }
  }

  async function unlockVault() {
    if (!vaultLocked || vaultUnlockBusy || !vaultUnlockPassword) return;
    vaultUnlockBusy = true;
    vaultUnlockError = "";
    let unlocked = false;
    try {
      if (!isTauri()) throw new Error("浏览器预览模式不支持启动密码");
      await vaultSecurity.unlock(vaultUnlockPassword);
      unlocked = true;
      vaultUnlockPassword = "";
      await vaultStorageController.initialize();
      if (vaultStorageState !== "ready") {
        throw new Error(vaultStorageError || "资产库读取失败");
      }
      vaultLocked = false;
      autoLockSession.schedule();
    } catch (error) {
      if (unlocked) {
        // The password is valid, but the storage overlay must remain available
        // so the user can retry or explicitly recover a valid backup.
        vaultLocked = false;
        vaultUnlockError = "";
      } else {
        vaultUnlockError = getErrorMessage(error, "解锁失败");
        await vaultSecurity.lock().catch(() => undefined);
      }
      vaultUnlockPassword = "";
    } finally {
      vaultUnlockBusy = false;
    }
  }

  async function initializeVaultLock() {
    if (!isTauri()) {
      vaultLockEnabled = false;
      await vaultStorageController.initialize();
      return;
    }
    try {
      vaultLockEnabled = await vaultSecurity.status();
      if (appSettings.interface.startupLock !== vaultLockEnabled) {
        appSettings = normalizeAppSettings({
          ...appSettings,
          interface: { ...appSettings.interface, startupLock: vaultLockEnabled },
        });
        await persistAppSettings();
      }
      if (vaultLockEnabled) {
        vaultLocked = true;
        vaultStorageController.suspend();
      } else {
        await vaultStorageController.initialize();
        autoLockSession.schedule();
      }
    } catch (error) {
      vaultLockEnabled = true;
      vaultLocked = true;
      vaultUnlockError = `无法读取启动密码状态：${getErrorMessage(error ?? String(error))}`;
      vaultStorageController.suspend();
    }
  }

  // 主密码弹窗协调启用、更改、关闭保护与恢复文件交接。
  function openVaultPasswordDialog(mode: VaultPasswordDialogMode) {
    vaultPasswordWarning = "";
    vaultPasswordDialogMode = mode;
    vaultPasswordForm = { currentPassword: "", newPassword: "", confirmPassword: "" };
    vaultPasswordError = "";
    activeDialog = "security-password";
  }

  async function saveVaultPassword() {
    if (vaultPasswordBusy) return;
    if (vaultPasswordDialogMode !== "disable" && vaultPasswordForm.newPassword !== vaultPasswordForm.confirmPassword) {
      vaultPasswordError = "两次输入的新主密码不一致";
      return;
    }
    vaultPasswordBusy = true;
    vaultPasswordError = "";
    try {
      if (!isTauri()) throw new Error("浏览器预览模式不支持启动密码");
      if (vaultPasswordDialogMode === "set") {
        recoveryKey = await vaultSecurity.setup(vaultPasswordForm.newPassword);
        vaultLockEnabled = true;
      } else if (vaultPasswordDialogMode === "change") {
        recoveryKey = await vaultSecurity.change(vaultPasswordForm.currentPassword, vaultPasswordForm.newPassword);
      } else {
        await vaultSecurity.disable(vaultPasswordForm.currentPassword);
        vaultLockEnabled = false;
      }
      appSettings = normalizeAppSettings({
        ...appSettings,
        interface: {
          ...appSettings.interface,
          startupLock: vaultLockEnabled,
          autoLockMinutes: vaultLockEnabled ? appSettings.interface.autoLockMinutes : 0,
        },
      });
      await persistAppSettings();
      autoLockSession.schedule();
      vaultPasswordForm = { currentPassword: "", newPassword: "", confirmPassword: "" };
      if (recoveryKey) {
        recoveryAcknowledged = false;
        recoveryFileSaved = false;
        recoveryFileName = "";
        recoveryFileError = "";
        return;
      }
      activeDialog = "settings";
      settingsActiveSection = "security";
      showStatus("启动密码已关闭", undefined, "", null, { tone: "success", operation: "password" });
    } catch (error) {
      vaultPasswordError = getErrorMessage(error, "启动密码操作失败");
    } finally {
      vaultPasswordBusy = false;
    }
  }

  // 恢复文件控制器负责文件选择和保存，锁定流程负责后续解锁。
  const { saveRecoveryFile, chooseRecoveryFile } = createRecoveryFileController({
    read: () => ({ recoveryKey, recoveryFileBusy }),
    write: (patch) => {
      if (patch.recoveryAcknowledged !== undefined) recoveryAcknowledged = patch.recoveryAcknowledged;
      if (patch.recoveryFileBusy !== undefined) recoveryFileBusy = patch.recoveryFileBusy;
      if (patch.recoveryFileError !== undefined) recoveryFileError = patch.recoveryFileError;
      if (patch.recoveryFileName !== undefined) recoveryFileName = patch.recoveryFileName;
      if (patch.recoveryFileSaved !== undefined) recoveryFileSaved = patch.recoveryFileSaved;
      if (patch.recoveryFileContent !== undefined) recoveryFileContent = patch.recoveryFileContent;
      if (patch.recoveryError !== undefined) recoveryError = patch.recoveryError;
    },
    showStatus,
  });

  function finishRecoveryKeyDisplay() {
    if (!recoveryKey || !recoveryFileSaved || !recoveryAcknowledged) return;
    const wasLocked = vaultLocked;
    const passwordMode = vaultPasswordDialogMode;
    recoveryKey = "";
    recoveryAcknowledged = false;
    recoveryError = "";
    recoveryFileContent = "";
    recoveryFileName = "";
    recoveryFileSaved = false;
    recoveryFileError = "";
    if (wasLocked) {
      vaultLocked = false;
      vaultUnlockError = "";
      vaultUnlockPassword = "";
      autoLockSession.schedule();
      showStatus(vaultPasswordWarning || (vaultStorageState === "ready" ? "资产库已恢复" : "恢复文件已保存，请处理资产库读取问题"), vaultPasswordWarning ? 12000 : 2500, "", null, { tone: vaultPasswordWarning || vaultStorageState !== "ready" ? "warning" : "success", operation: "security" });
      vaultPasswordWarning = "";
      return;
    }
    activeDialog = "settings";
    settingsActiveSection = "security";
    autoLockSession.schedule();
    showStatus(vaultPasswordWarning || (passwordMode === "set" ? "启动密码已开启" : "启动密码已修改"), vaultPasswordWarning ? 12000 : 2500, "", null, { tone: vaultPasswordWarning ? "warning" : "success", operation: "security" });
    vaultPasswordWarning = "";
  }

  async function recoverVaultPassword(newPassword: string, manualRecoveryKey = "") {
    const recoveryInput = manualRecoveryKey || recoveryFileContent;
    if (recoveryBusy || !recoveryInput) return;
    recoveryBusy = true;
    vaultPasswordWarning = "";
    recoveryError = "";
    let passwordRecovered = false;
    try {
      if (!isTauri()) throw new Error("浏览器预览模式不支持恢复文件");
      recoveryKey = await vaultSecurity.recover(recoveryInput, newPassword);
      passwordRecovered = true;
      await vaultStorageController.initialize();
      if (vaultStorageState !== "ready") {
        throw new Error(vaultStorageError || "资产库读取失败");
      }
      recoveryFileContent = "";
      recoveryFileName = "";
      recoveryFileSaved = false;
      recoveryFileError = "";
      recoveryAcknowledged = false;
    } catch (error) {
      if (passwordRecovered) {
        // Keep the newly generated recovery file visible until the user saves
        // it, even when the vault still needs an explicit backup recovery or a
        // retry before the workspace can open.
        vaultLocked = true;
        recoveryError = "";
        recoveryFileSaved = false;
        recoveryAcknowledged = false;
        recoveryFileError = error instanceof Error
          ? `主密码已恢复，但资产库暂时无法读取：${error.message}`
          : "主密码已恢复，但资产库暂时无法读取，请先保存恢复文件";
      } else {
        recoveryKey = "";
        recoveryFileSaved = false;
        recoveryError = getErrorMessage(error, "恢复失败");
        await vaultSecurity.lock().catch(() => undefined);
      }
    } finally {
      recoveryBusy = false;
    }
  }

  function setStartupLock(value: boolean) {
    openVaultPasswordDialog(value ? "set" : "disable");
  }

  function setAutoLockEnabled(value: boolean) {
    if (!vaultLockEnabled) {
      showStatus("请先开启启动密码", undefined, "", null, { tone: "warning", operation: "password" });
      return;
    }
    updateAppSettings({
      ...appSettings,
      interface: {
        ...appSettings.interface,
        autoLockMinutes: value
          ? appSettings.interface.autoLockMinutes > 0 ? appSettings.interface.autoLockMinutes : 15
          : 0,
      },
    });
    autoLockSession.schedule();
  }

  function setAutoLockMinutes(value: number) {
    if (!vaultLockEnabled || !Number.isFinite(value)) return;
    updateAppSettings({
      ...appSettings,
      interface: {
        ...appSettings.interface,
        autoLockMinutes: Math.min(10080, Math.max(1, Math.round(value))),
      },
    });
    autoLockSession.schedule();
  }

  // 开机自启更新同时同步系统注册和已保存的偏好。
  async function setStartOnBootSetting(value: boolean) {
    if (!isTauri()) {
      showStatus("浏览器预览模式不支持开机自启", undefined, "", null, { tone: "info", operation: "settings" });
      return;
    }
    if (autostartUpdating) return;
    autostartUpdating = true;
    const previousSettings = appSettings;
    let previousAutostart: boolean | null = null;
    try {
      previousAutostart = await isAutostartEnabled();
      if (value) await enableAutostart();
      else await disableAutostart();
      const enabled = await isAutostartEnabled();
      appSettings = normalizeAppSettings({
        ...appSettings,
        interface: { ...appSettings.interface, startOnBoot: enabled },
      });
      applyAppSettings(appSettings);
      await persistAppSettings();
      autostartAvailable = true;
      showStatus(enabled ? "已开启开机自启" : "已关闭开机自启", undefined, "", null, { tone: "success", operation: "settings" });
    } catch (error) {
      appSettings = previousSettings;
      applyAppSettings(appSettings);
      try {
        await persistAppSettings();
      } catch {
        // Keep the original failure visible; the next startup will re-read the file.
      }
      if (previousAutostart !== null) {
        try {
          if (previousAutostart) await enableAutostart();
          else await disableAutostart();
        } catch {
          // Keep the original failure visible if the platform refuses rollback.
        }
      }
      showStatus(`开机自启设置失败：${getErrorMessage(error ?? String(error))}`, 6000, "", null, { tone: "error", operation: "settings" });
    } finally {
      autostartUpdating = false;
    }
  }

  function setThemeSetting(value: AppSettings["interface"]["theme"]) {
    updateInterfaceSettings({ theme: value });
  }

  // 恢复默认设置走独立确认和偏好保存流程。
  function requestResetSettings() {
    pendingConfirmation = {
      action: "reset-settings",
      title: "恢复默认设置",
      message: "确定要恢复默认设置吗？",
      detail: "这只会重置界面、工作区和密码生成器偏好，不会删除设备、账号、密码或数据快照。",
      confirmLabel: "恢复默认",
    };
  }

  async function resetSettings() {
    const previousSettings = appSettings;
    let previousAutostart = false;
    let defaultsApplied = false;
    try {
      settingsSaveSession.cancel();
      await settingsSaveSession.settled();
      if (isTauri() && autostartAvailable) {
        previousAutostart = await isAutostartEnabled();
        if (previousAutostart) await disableAutostart();
      }
      await resetAppSettings();
      settingsReadFailed = false;
      const defaults = createDefaultAppSettings();
      appSettings = normalizeAppSettings({
        ...defaults,
        interface: { ...defaults.interface, startupLock: vaultLockEnabled },
      });
      applyAppSettings(appSettings);
      await persistAppSettings();
      defaultsApplied = true;
      autoLockSession.schedule();
      showStatus("应用设置已恢复默认值", undefined, "", null, { tone: "success", operation: "restore" });
      return true;
    } catch (error) {
      if (!defaultsApplied) {
        appSettings = previousSettings;
        applyAppSettings(appSettings);
        try {
          await persistAppSettings();
        } catch {
          // Keep the original failure visible; the next startup will re-read the file.
        }
        if (isTauri() && autostartAvailable && previousAutostart) {
          try {
            await enableAutostart();
          } catch {
            // The original setting is best-effort when the platform refuses rollback.
          }
        }
      }
      showStatus(`恢复设置失败：${getErrorMessage(error ?? String(error))}`, 6000, "", null, { tone: "error", operation: "restore" });
      return false;
    }
  }

  function showStatus(message: string, duration = 2500, actionLabel = "", action: (() => void) | null = null, presentation?: StatusPresentation) {
    if (confirmationBusy) confirmationReportedStatus = message;
    statusController.show(message, duration, actionLabel, action, presentation);
  }

  function dismissStatus() {
    statusController.dismiss();
  }

  function runStatusAction() {
    statusController.runAction();
  }

  function pauseStatusDismiss() {
    statusController.pause();
  }

  function resumeStatusDismiss() {
    statusController.resume();
  }

  function generatePassword() {
    passwordGeneratorController.generate();
  }

  function openGeneratorPanel(target: GeneratorTarget = null) {
    activePopover = null;
    openTypePicker = null;
    applyGeneratorSettings(appSettings.passwordGenerator);
    passwordGeneratorController.open(target);
  }

  function closeGeneratorPanel(restoreDialog = true) {
    layoutController.cancelResize();
    passwordGeneratorController.close(restoreDialog);
  }

  function setGeneratorLength(length: number, syncInput = true) {
    passwordGeneratorController.setLength(length, syncInput);
  }

  function setGeneratorMinimumNumbers(value: number | string) {
    passwordGeneratorController.setMinimumNumbers(value);
  }

  function setGeneratorMinimumSymbols(value: number | string) {
    passwordGeneratorController.setMinimumSymbols(value);
  }

  function setAllowedSymbols(value: string) {
    passwordGeneratorController.setAllowedSymbols(value);
  }

  function setExcludedCharacters(value: string) {
    passwordGeneratorController.setExcludedCharacters(value);
  }

  function handleGeneratorLengthInput(value: string) {
    passwordGeneratorController.handleLengthInput(value);
  }

  function commitGeneratorLengthInput() {
    passwordGeneratorController.commitLengthInput();
  }

  function handleGeneratorLengthKeydown(event: KeyboardEvent) {
    passwordGeneratorController.handleLengthKeydown(event);
  }

  function setSortMode(mode: SortMode) {
    navigationController.setSortMode(mode);
    if (settingsLoaded && mode !== appSettings.workspace.deviceSortMode) {
      appSettings = { ...appSettings, workspace: { ...appSettings.workspace, deviceSortMode: mode } };
      scheduleAppSettingsSave();
    }
    persistLastView();
  }

  function setDeviceTypeSortMode(mode: DeviceTypeSortMode) {
    if (mode === deviceTypeSortMode) return;
    deviceTypeSortMode = mode;
    if (settingsLoaded) {
      appSettings = { ...appSettings, workspace: { ...appSettings.workspace, deviceTypeSortMode: mode } };
      scheduleAppSettingsSave();
    }
  }

  function clampPaneLayout() {
    layoutController.clamp();
  }

  function startPaneResize(pane: ResizePane, event: PointerEvent) {
    layoutController.startResize(pane, event);
  }

  function maskPassword(password: string) {
    return accountPasswordController.maskPassword(password);
  }

  function toggleHistoryPassword(id: number) {
    accountPasswordController.toggleHistoryPassword(id);
  }

  function useGeneratedPasswordForCurrentDevice() {
    accountPasswordController.useGeneratedPasswordForCurrentDevice();
  }

  function useGeneratedPasswordForBulkUpdate() {
    accountPasswordController.useGeneratedPasswordForBulkUpdate();
  }

  function copySelectedDeviceInfo() {
    activePopover = null;
    if (!hasSelectedDevice) {
      showStatus("请先选择设备", undefined, "", null, { tone: "warning", operation: "general" });
      return;
    }
    copyText(formatDeviceInfo(selectedItem), "设备信息");
  }

  function copySelectedAccountInfo() {
    accountPasswordController.copySelectedAccountInfo();
  }

  function selectAccount(id: number) {
    accountPasswordController.selectAccount(id);
  }

  function toggleAccountBatchSelection(id: number) {
    accountPasswordController.toggleAccountBatchSelection(id);
  }

  function selectAllCurrentAccounts() {
    accountPasswordController.selectAllCurrentAccounts();
  }

  function clearAccountBatchSelection() {
    accountPasswordController.clearAccountBatchSelection();
  }

  function getTypeMeta(deviceType: string) {
    return deviceTypeController.getTypeMeta(deviceType);
  }

  function iconClassForType(deviceType: string) {
    return resolveIconClassForType(deviceType, deviceTypeOptions);
  }

  function getDeviceTypeCount(deviceType: "全部设备" | DeviceType) {
    return deviceTypeController.getDeviceTypeCount(deviceType);
  }

  function canDeleteDeviceType(deviceType: "全部设备" | DeviceType) {
    return deviceTypeController.canDeleteDeviceType(deviceType);
  }

  function openPopover(popover: ActivePopover, event: MouseEvent) {
    overlayController.openPopover(popover, event);
  }

  function openTypeContextMenu(deviceType: "全部设备" | DeviceType, event: MouseEvent) {
    overlayController.openTypeContextMenu(deviceType, event);
  }

  function openDeviceContextMenu(id: number, event: MouseEvent) {
    overlayController.openDeviceContextMenu(id, event);
  }

  function openAccountContextMenu(id: number, event: MouseEvent) {
    overlayController.openAccountContextMenu(id, event);
  }

  function openTypeBlankContextMenu(event: MouseEvent) {
    overlayController.openTypeBlankContextMenu(event);
  }

  function openDeviceListBlankContextMenu(event: MouseEvent) {
    overlayController.openDeviceListBlankContextMenu(event);
  }

  function openDetailBlankContextMenu(event: MouseEvent) {
    overlayController.openDetailBlankContextMenu(event);
  }

  function closeOverlays() {
    if (confirmationBusy) return;
    if (activeDialog === "backup") { backupController.close(); return; }
    const returnToSettings = dataDialogReturnToSettings
      && (activeDialog === "export-config" || activeDialog === "snapshots");
    const returnToSecuritySettings = activeDialog === "security-password";
    if (returnToSecuritySettings && (vaultPasswordBusy || recoveryFileBusy)) return;
    if (returnToSecuritySettings && recoveryKey && (!recoveryFileSaved || !recoveryAcknowledged)) {
      showStatus("请先保存恢复文件", undefined, "", null, { tone: "warning", operation: "restore" });
      return;
    }
    if (returnToSecuritySettings) {
      vaultPasswordForm = { currentPassword: "", newPassword: "", confirmPassword: "" };
      vaultPasswordError = "";
      recoveryKey = "";
      recoveryAcknowledged = false;
      recoveryFileContent = "";
      recoveryFileName = "";
      recoveryFileSaved = false;
      recoveryFileError = "";
    }
    overlayController.closeOverlays();
    dataDialogReturnToSettings = false;
    if (returnToSettings) {
      settingsActiveSection = "data";
      activeDialog = "settings";
    } else if (returnToSecuritySettings) {
      settingsActiveSection = "security";
      activeDialog = "settings";
    }
  }

  function cancelPendingConfirmation() {
    if (confirmationBusy) return;
    const returnToSettings = dataDialogReturnToSettings && activeDialog === null;
    overlayController.cancelPendingConfirmation();
    dataDialogReturnToSettings = false;
    if (returnToSettings) {
      settingsActiveSection = "data";
      activeDialog = "settings";
    }
  }

  function saveActiveDialog() {
    if (activeDialog === "type") return saveDeviceType();
    if (activeDialog === "password") return savePasswordUpdate();
    if (activeDialog === "bulk-password" || activeDialog === "account-tag" || activeDialog === "delete-accounts") {
      document.getElementById("bulk-password-action")?.click();
      return;
    }
    if (activeDialog === "bulk-management") {
      (document.getElementById("bulk-device-edit") as HTMLFormElement | null)?.requestSubmit();
      return;
    }
    if (activeDialog === "account") return saveAccount();
    if (activeDialog === "device") return saveDevice();
    if (activeDialog === "export-config") {
      (document.getElementById("export-config-form") as HTMLFormElement | null)?.requestSubmit();
    }
  }

  function handleGlobalKeydown(event: KeyboardEvent) {
    keyboardController.handle(event);
  }

  function openAddTypeDialog() {
    deviceTypeController.openAddTypeDialog();
  }

  function openEditTypeDialog(deviceType: "全部设备" | DeviceType = selectedDeviceType) {
    deviceTypeController.openEditTypeDialog(deviceType);
  }

  function requestDeleteDeviceType(deviceType: "全部设备" | DeviceType = selectedDeviceType) {
    deviceTypeController.requestDeleteDeviceType(deviceType);
  }

  async function deleteDeviceType(confirmation?: PendingConfirmation) {
    return deviceTypeController.deleteDeviceType(confirmation ?? { deviceType: selectedDeviceType });
  }

  function saveDeviceType() {
    deviceTypeController.saveDeviceType();
  }

  function executeSaveDeviceType(confirmation?: PendingConfirmation) {
    return deviceTypeController.executeSaveDeviceType(confirmation);
  }

  function openAddDeviceDialog(deviceType = selectedDeviceType) {
    deviceController.openAddDialog(deviceType);
  }

  function openEditDeviceDialog() {
    deviceController.openEditDialog();
  }

  function saveDevice() {
    deviceController.save();
  }

  function executeSaveDevice(confirmation?: PendingConfirmation) {
    return deviceController.executeSaveDevice(confirmation);
  }

  function openAddAccountDialog() {
    accountPasswordController.openAddAccountDialog();
  }

  function openEditAccountDialog() {
    accountPasswordController.openEditAccountDialog();
  }

  function saveAccount() {
    accountPasswordController.saveAccount();
  }

  function requestDeleteSelectedAccount() {
    accountPasswordController.requestDeleteSelectedAccount();
  }

  function openPasswordDialog() {
    accountPasswordController.openPasswordDialog();
  }

  function requestRestoreHistoryPassword(history: PasswordHistory) {
    accountPasswordController.requestRestoreHistoryPassword(history);
  }

  function openBulkDevices() {
    activePopover = null;
    openTypePicker = null;
    activeDialog = "bulk-management";
  }

  function clearBulkAccountDrafts() {
    bulkAccountDrafts.clear();
    bulkPasswordForm = { deviceType: "全部设备", selectedKeys: [], password: "", reason: "" };
    bulkTypeSearch = "";
    bulkUsernameSearch = "";
    bulkAccountFields = createBulkAccountFields();
  }

  function selectBulkAccountOperation(operation: BulkPasswordMode) {
    if (pendingConfirmation || activeDialog === operation) return;
    if (activeDialog !== "bulk-password" && activeDialog !== "account-tag" && activeDialog !== "delete-accounts") return;
    bulkAccountDrafts.set(activeDialog, {
      form: bulkPasswordForm,
      typeSearch: bulkTypeSearch,
      usernameSearch: bulkUsernameSearch,
      fields: bulkAccountFields,
    });
    const draft = bulkAccountDrafts.get(operation);
    bulkAccountDrafts.delete(operation);
    bulkPasswordForm = draft?.form ?? { deviceType: selectedDeviceType, selectedKeys: [], password: "", reason: "" };
    bulkTypeSearch = draft?.typeSearch ?? "";
    bulkUsernameSearch = draft?.usernameSearch ?? "";
    bulkAccountFields = draft?.fields ?? createBulkAccountFields();
    openTypePicker = null;
    activeDialog = operation;
  }

  function removeDeletedBulkAccountTargets(targets: NonNullable<PendingConfirmation["accountTargets"]>) {
    const deletedKeys = new Set(targets.map(getBulkPasswordMatchKey));
    bulkPasswordForm = { ...bulkPasswordForm, selectedKeys: bulkPasswordForm.selectedKeys.filter(key => !deletedKeys.has(key)) };
    for (const draft of bulkAccountDrafts.values()) {
      draft.form = { ...draft.form, selectedKeys: draft.form.selectedKeys.filter(key => !deletedKeys.has(key)) };
    }
  }

  function previewBulkAccountOperation(operation: BulkAccountOperation, tag: string) {
    if (activeDialog !== operation || pendingConfirmation) return;
    const matches = bulkPasswordSelectedMatches;
    if (!matches.length || matches.length !== bulkPasswordForm.selectedKeys.length) {
      showStatus("请选择仍存在的账号", undefined, "", null, { tone: "warning", operation: operation === "account-tag" ? "save" : "delete" });
      return;
    }
    const targets = matches.map(({ itemUuid, accountUuid }) => ({ itemUuid, accountUuid }));
    if (operation === "account-tag") accountPasswordController.requestBulkEditAccounts(targets, tag);
    else accountPasswordController.requestBulkDelete(targets);
  }

  function setBulkPasswordDeviceType(deviceType: "全部设备" | DeviceType) {
    accountPasswordController.setBulkPasswordDeviceType(deviceType);
  }

  function setDeviceFormType(deviceType: DeviceType) {
    deviceController.setFormType(deviceType);
  }

  function toggleTypePicker(scope: TypePickerScope) {
    openTypePicker = openTypePicker === scope ? null : scope;
  }

  function isBulkPasswordMatchSelected(match: BulkPasswordMatch) {
    return accountPasswordController.isBulkPasswordMatchSelected(match);
  }

  function clearBulkPasswordMatches() {
    accountPasswordController.clearBulkPasswordMatches();
  }

  function savePasswordUpdate() {
    accountPasswordController.savePasswordUpdate();
  }

  function saveBulkPasswordUpdate() {
    accountPasswordController.saveBulkPasswordUpdate();
  }

  async function deleteSelectedDevice(confirmation: PendingConfirmation) {
    return deviceController.deleteSelected(confirmation);
  }

  function requestDeleteSelectedDevice() {
    deviceController.requestDeleteSelected();
  }

  type ConfirmationContext = {
    confirmation: PendingConfirmation;
    importedConfig: ConfigData | null;
    configFormat: ConfigTransferFormat;
    importMode: ConfigImportMode;
    xlsxOverwriteDeviceKeys: string[];
  };

  const confirmationHandlers: Partial<Record<ConfirmationAction, (context: ConfirmationContext) => boolean | Promise<boolean>>> = {
    "delete-account": ({ confirmation }) => accountPasswordController.executeAccountConfirmation(confirmation),
    "save-account": ({ confirmation }) => accountPasswordController.executeAccountConfirmation(confirmation),
    "save-account-password": ({ confirmation }) => accountPasswordController.executeAccountConfirmation(confirmation),
    "update-password": ({ confirmation }) => accountPasswordController.executePasswordConfirmation(confirmation),
    "bulk-update-password": ({ confirmation }) => accountPasswordController.executePasswordConfirmation(confirmation),
    "restore-history": ({ confirmation }) => accountPasswordController.executePasswordConfirmation(confirmation),
    "delete-device-type": ({ confirmation }) => deleteDeviceType(confirmation),
    "delete-device": ({ confirmation }) => deleteSelectedDevice(confirmation),
    "import-config": ({ importedConfig, configFormat, importMode, xlsxOverwriteDeviceKeys }) => {
      if (!importedConfig) throw new Error("待导入配置已失效，请重新选择文件");
      return applyImportedConfig(importedConfig, configFormat, importMode, xlsxOverwriteDeviceKeys);
    },
    "save-device": ({ confirmation }) => executeSaveDevice(confirmation),
    "bulk-delete-devices": ({ confirmation }) => deviceController.executeBulkDelete(confirmation),
    "bulk-delete-accounts": async ({ confirmation }) => {
      const applied = await accountPasswordController.executeBulkDelete(confirmation);
      if (applied && pendingConfirmation === confirmation) removeDeletedBulkAccountTargets(confirmation.accountTargets ?? []);
      return applied;
    },
    "bulk-edit-accounts": ({ confirmation }) => accountPasswordController.executeBulkEditAccounts(confirmation),
    "bulk-edit-devices": ({ confirmation }) => deviceController.executeBulkEdit(confirmation),
    "save-device-type": ({ confirmation }) => executeSaveDeviceType(confirmation),
    "restore-snapshot": ({ confirmation }) => {
      if (!confirmation.snapshotId) throw new Error("数据快照目标信息不完整，请重新选择快照");
      return restoreSnapshot(confirmation.snapshotId, true);
    },
    "reset-settings": () => resetSettings(),
  };

  // 确认层分派已确认的动作，并接收业务模块的执行结果。
  async function confirmPendingAction() {
    const confirmation = pendingConfirmation;
    if (!confirmation || confirmationBusy) return;
    if (confirmation.action === "import-config" && confirmation.importModeErrors?.[importConfigMode]) {
      confirmationError = `无法按“${importConfigMode === "add-missing" ? "仅新增" : "全部覆盖"}”导入：${confirmation.importModeErrors[importConfigMode]}`;
      return;
    }
    const context: ConfirmationContext = {
      confirmation,
      importedConfig: pendingImportedConfig,
      configFormat: pendingConfigFormat,
      importMode: importConfigMode,
      xlsxOverwriteDeviceKeys: confirmation.xlsxOverwriteDeviceKeys ?? [],
    };
    confirmationError = "";
    confirmationReportedStatus = "";
    confirmationBusy = true;
    try {
      const handler = confirmationHandlers[confirmation.action];
      if (!handler) throw new Error("这个操作暂时无法执行");
      const applied = await handler(context);
      // Security cleanup or a newer confirmation owns the surface once identity changes.
      if (pendingConfirmation !== confirmation) return;
      if (!applied) {
        confirmationError = confirmationReportedStatus || "操作未完成，请检查后重试。";
        return;
      }
      pendingConfirmation = null;
      pendingImportedConfig = null;
      if (confirmation.action === "import-config" && dataDialogReturnToSettings) {
        dataDialogReturnToSettings = false;
        settingsActiveSection = "data";
        activeDialog = "settings";
      }
    } catch (error) {
      if (pendingConfirmation !== confirmation) return;
      const reason = getErrorMessage(error, "");
      confirmationError = reason ? `操作失败：${reason}` : "操作失败：发生未知错误";
    } finally {
      confirmationBusy = false;
      const deferred = deferredStatusAlert;
      deferredStatusAlert = null;
      if (!pendingConfirmation && deferred) {
        publishStatusAlert(deferred);
      }
      confirmationReportedStatus = "";
    }
  }

  function openExportConfigDialog() {
    dataDialogReturnToSettings = activeDialog === "settings";
    configTransferController.openExportConfigDialog();
  }

  async function exportConfig(format: ConfigTransferFormat = exportConfigFormat, password = ""): Promise<string | null> {
    const returnToSettings = dataDialogReturnToSettings;
    const error = await configTransferController.exportConfig(format, password);
    if (error) return error;
    if (returnToSettings && activeDialog === null) {
      dataDialogReturnToSettings = false;
      settingsActiveSection = "data";
      activeDialog = "settings";
    }
    return null;
  }

  async function chooseConfigFile() {
    if (activeDialog === "settings") dataDialogReturnToSettings = true;
    await configTransferController.chooseConfigFile();
  }

  function ensureDeviceTypeMetaForItems(targetItems: VaultItem[]) {
    const normalized = ensureDeviceTypeMetadata(targetItems, customDeviceTypes);
    items = normalized.items;
    customDeviceTypes = normalized.customDeviceTypes;
  }

  async function applyImportedConfig(config: ConfigData, format: ConfigTransferFormat, mode: ConfigImportMode, overwriteDeviceKeys: string[] = []) {
    const returnToSettings = dataDialogReturnToSettings;
    const applied = await configTransferController.applyImportedConfig(config, format, mode, overwriteDeviceKeys);
    if (!applied) return false;
    dataDialogReturnToSettings = false;
    if (returnToSettings && activeDialog === null) {
      settingsActiveSection = "data";
      activeDialog = "settings";
    }
    return true;
  }

  async function selectConfigFileFromBrowser(event: Event) {
    await configTransferController.selectConfigFileFromBrowser(event);
  }

  const appDialogActions = {
    closeOverlays,
    saveDeviceType,
    openGeneratorPanel,
    selectBulkAccountOperation,
    toggleTypePicker,
    setBulkPasswordDeviceType,
    clearBulkPasswordFilters: () => accountPasswordController.clearBulkPasswordFilters(),
    removeBulkPasswordSelection: (keys: string[]) => accountPasswordController.removeBulkPasswordSelection(keys),
    clearBulkPasswordMatches,
    isBulkPasswordMatchSelected,
    setBulkPasswordMatchesSelected: (matches: BulkPasswordMatch[], selected: boolean) => accountPasswordController.setBulkPasswordMatchesSelected(matches, selected),
    saveBulkPasswordUpdate,
    previewBulkAccountOperation,
    savePasswordUpdate,
    saveAccount,
    setDeviceFormType,
    saveDevice,
    exportConfig,
  };

  const settingsActions = {
    setSection: setSettingsSection,
    setStartOnBoot: setStartOnBootSetting,
    setStartupLock,
    setAutoLockEnabled,
    setAutoLockMinutes,
    openVaultPasswordDialog,
    lockNow: lockVaultNow,
    setTheme: setThemeSetting,
    openStoragePath,
    copyStoragePath: (kind: "installation" | "app-data") => {
      if (!isTauri() || environmentStatus !== "ready") return;
      void copyText(kind === "installation" ? installationPath : appDataPath, kind === "installation" ? "程序位置" : "数据目录");
    },
    openSnapshotsDialog,
    openExportConfigDialog,
    chooseConfigFile,
    openEncryptedBackup,
    reset: requestResetSettings,
  };

  function withMenuDialogOpener<Args extends unknown[]>(action: (...args: Args) => void) {
    return (...args: Args) => {
      const origin = getBusinessMenuOrigin(popoverPosition);
      const previousDialog = activeDialog;
      const previousConfirmation = pendingConfirmation;
      action(...args);
      if ((activeDialog && activeDialog !== previousDialog) || (pendingConfirmation && pendingConfirmation !== previousConfirmation)) {
        menuDialogOpener = origin ?? null;
      }
    };
  }

  const actionPopoverActions = {
    openBulkAccountDialog: withMenuDialogOpener(() => accountPasswordController.openBulkAccountDialog()),
    openBulkDevices: withMenuDialogOpener(openBulkDevices),
    setDeviceTypeSortMode,
    setSortMode,
    selectDeviceType,
    openEditTypeDialog: withMenuDialogOpener(openEditTypeDialog),
    requestDeleteDeviceType: withMenuDialogOpener(requestDeleteDeviceType),
    canDeleteDeviceType,
    getDeviceTypeCount,
    openAddTypeDialog: withMenuDialogOpener(openAddTypeDialog),
    clearSearch,
    openAddDeviceDialog: withMenuDialogOpener(openAddDeviceDialog),
    openEditDeviceDialog: withMenuDialogOpener(openEditDeviceDialog),
    requestDeleteSelectedDevice: withMenuDialogOpener(requestDeleteSelectedDevice),
    copySelectedDeviceInfo,
    openPasswordDialog: withMenuDialogOpener(() => accountPasswordController.openPasswordDialog(selectedAccountId)),
    copySelectedAccountInfo: () => accountPasswordController.copySelectedAccountInfo(selectedAccountId),
    openEditAccountDialog: withMenuDialogOpener(() => accountPasswordController.openEditAccountDialog(selectedAccountId)),
    requestDeleteSelectedAccount: withMenuDialogOpener(() => accountPasswordController.requestDeleteSelectedAccount(selectedAccountId)),
    setActivePopover: (popover: ActivePopover | null) => {
      activePopover = popover;
      if (popover !== "editable-context") editableContext = null;
    },
    editCopy,
    editCut,
    editPaste,
    editSelectAll,
    editClearSearch,
  };

  const deviceDetailActions = {
    openDetailBlankContextMenu,
    openAccountContextMenu,
    openAddAccountDialog,
    openPasswordDialog,
    copySelectedAccountInfo,
    openEditAccountDialog,
    requestDeleteSelectedAccount,
    copyText,
    selectAccount,
    toggleAccountBatchSelection,
    selectAllCurrentAccounts,
    clearAccountBatchSelection,
    maskPassword,
    toggleHistoryPassword,
    requestRestoreHistoryPassword,
    toggleHistorySort: () => (historySortDesc = !historySortDesc),
    clearSearch,
    openAddDeviceDialog: () => openAddDeviceDialog(),
  };

  const workspaceActions = {
    sidebar: {
      toggleCollapsed: () => {
        layoutController.stopResize();
        closeOverlays();
        sidebarCollapsed = !sidebarCollapsed;
      },
      openTypeBlankContextMenu,
      openAddTypeDialog,
      openEditTypeDialog,
      requestDeleteSelectedType: () => requestDeleteDeviceType(selectedDeviceType),
      openTypeSortPopover: (event: MouseEvent) => openPopover("type-sort", event),
      selectDeviceType,
      openTypeContextMenu,
    },
    topbar: {
      updateSearchValue,
      openBulkManagement: (event: MouseEvent) => openPopover("bulk-management", event),
      openGeneratorPanel: () => openGeneratorPanel(),
      openSettings,
    },
    deviceList: {
      openAddDeviceDialog: () => openAddDeviceDialog(),
      openEditDeviceDialog,
      requestDeleteSelectedDevice,
      openDeviceSortPopover: (event: MouseEvent) => openPopover("device-sort", event),
      openDeviceContextMenu,
      openDeviceListBlankContextMenu,
      selectDevice,
    },
    deviceDetail: deviceDetailActions,
  };

  const passwordGeneratorActions = {
    closeGeneratorPanel,
    startGeneratorResize: (event: PointerEvent) => startPaneResize("generator", event),
    cancelGeneratorResize: () => layoutController.cancelResize(),
    setGeneratorWidthRatio: (ratio: number) => layoutController.setGeneratorRatio(ratio),
    generatePassword,
    copyGeneratedPassword: () => copyText(generatedPassword, "生成密码"),
    setGeneratorLength,
    setGeneratorMinimumNumbers,
    setGeneratorMinimumSymbols,
    setAllowedSymbols,
    setExcludedCharacters,
    handleGeneratorLengthInput,
    commitGeneratorLengthInput,
    handleGeneratorLengthKeydown,
    useGeneratedPasswordForCurrentDevice,
    useGeneratedPasswordForBulkUpdate,
  };

  // 将共享状态组装成各个组件所需的数据。
  $: appDialogView = {
    selectedItem,
    selectedTypeIconPreset,
    selectedBulkTypeMeta,
    selectedDeviceFormTypeMeta,
    filteredBulkTypeRows,
    filteredDeviceTypeOptions,
    deviceTypeOptionsLength: deviceTypeOptions.length,
    revealResetToken,
    bulkPasswordAllMatches,
    bulkPasswordSelectedMatches,
  };

  $: settingsView = {
    activeSection: settingsActiveSection,
    startOnBoot: appSettings.interface.startOnBoot,
    startupLock: vaultLockEnabled,
    autoLockMinutes: appSettings.interface.autoLockMinutes,
    autostartAvailable,
    autostartUpdating,
    theme: appSettings.interface.theme,
    installationPath,
    appDataPath,
    storageMode,
    environmentStatus,
    operatingSystem,
    applicationArch,
    version: appVersion,
  };

  $: actionPopoverModel = {
    hasBulkDevices: items.length > 0,
    hasBulkAccounts: items.some(item => getAccounts(item).length > 0),
    activePopover,
    popoverPosition,
    deviceTypeSortMode,
    sortMode,
    contextDeviceType,
    selectedDeviceType,
    searchQuery,
    listContextLabel,
    selectedDeviceName: selectedItem.deviceName,
    selectedAccountLabel: selectedAccount.username || selectedAccount.title || "未填写用户名",
    selectedAccountHasPassword: Boolean(selectedAccount.password),
    deviceTypeOptionsLength: deviceTypeOptions.length,
    hasSelectedDevice,
    editableContext,
  };

  $: deviceDetailModel = {
    hasSelectedDevice,
    hasDevices,
    hasDeviceTypes: deviceTypeOptions.length > 0,
    searchQuery,
    selectedItem,
    selectedTypeIconPreset,
    selectedAccounts,
    selectedAccount,
    selectedAccountIds,
    selectedAccountTargetCount,
    copyableAccountTargetCount,
    canDeleteSelectedAccountTargets,
    sortedHistory,
    historySortDesc,
    visibleHistoryIds,
    passwordStrength,
  };

  $: workspaceView = {
    sidebar: {
      collapsed: sidebarCollapsed,
      deviceTypeRows,
      selectedDeviceType,
      selectedTypeDeviceCount,
      canDeleteSelectedDeviceType,
    },
    topbar: {
      bulkManagementOpen: activePopover === "bulk-management",
      searchQuery: searchDraft,
      searchPlaceholder,
    },
    deviceList: {
      filteredItems,
      typeIconPresets,
      selectedId: selectedItem.id,
      searchQuery,
      hasDevices,
      hasSelectedDevice,
      deviceTypeOptionsLength: deviceTypeOptions.length,
      listContextLabel,
    },
    deviceDetail: deviceDetailModel,
  };

  $: passwordGeneratorView = {
    revealResetToken,
    generatorRatio,
    canUseGeneratorForCurrentAccount,
    canUseGeneratorForBulkUpdate,
    selectedItem,
    selectedAccount,
    itemCount: items.length,
  };
</script>

{#if !vaultLocked && vaultStorageState !== "ready"}
  <VaultStorageStatus
    state={vaultStorageState === "loading" ? "loading" : vaultStorageState === "save-error" ? "save-error" : "load-error"}
    error={vaultStorageError}
    retry={retryVaultStorage}
    canRecoverBackup={vaultBackupRecoveryRequired}
    recoverBackup={recoverVaultBackup}
    canExit={vaultCanExit}
    exitError={vaultExitError}
    exiting={vaultExiting}
    exitApplication={() => vaultStorageController.exitApplication()}
  />
{/if}

<main class="app-shell" class:storage-blocked={vaultStorageState !== "ready"} style={layoutStyle} aria-hidden={vaultStorageState !== "ready"} inert={vaultStorageState !== "ready"}>
  <input id="import-file" class="hidden-file-input" type="file" accept=".json,.yaml,.yml,.xlsx,application/json,application/yaml,text/yaml,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" on:change={selectConfigFileFromBrowser} />
  <WorkspaceContent
    view={workspaceView}
    actions={workspaceActions}
    bind:searchInput
    bind:passwordVisible
    bind:historyOpen
  />

  <OverlayLayer
    popover={{ model: actionPopoverModel, actions: actionPopoverActions }}
    returnFocusTarget={menuDialogOpener}
    {activeDialog}
    bind:bulkAccountFields
    bind:typeForm
    bind:passwordForm
    bind:bulkPasswordForm
    bulkManagement={activeDialog === "bulk-management" ? {
      items,
      deviceTypes: deviceTypeOptions,
      close: closeOverlays,
      updateDevices: deviceController.requestBulkEdit,
      deleteDevices: deviceController.requestBulkDelete,
    } : null}
    bind:accountForm
    bind:deviceForm
    bind:exportConfigFormat
    exportPasswordConfigured={vaultLockEnabled}
    bind:openTypePicker
    bind:bulkTypeSearch
    bind:bulkUsernameSearch
    bind:deviceTypeSearch
    validationFeedback={formValidationFeedback}
    appDialogView={appDialogView}
    appDialogActions={appDialogActions}
    snapshots={{ items: vaultSnapshots, close: closeOverlays, restore: requestRestoreSnapshot }}
    confirmation={{
      pending: pendingConfirmation,
      busy: confirmationBusy,
      error: confirmationError,
      progressLabel: "正在执行，请稍候…",
      importMode: importConfigMode,
      cancel: cancelPendingConfirmation,
      confirm: confirmPendingAction,
      setImportMode: (mode) => { if (!confirmationBusy) { importConfigMode = mode; confirmationError = ""; } },
      setXlsxOverwriteDeviceKeys: (keys) => {
        if (!confirmationBusy && pendingConfirmation?.xlsxImport) {
          pendingConfirmation = { ...pendingConfirmation, xlsxOverwriteDeviceKeys: keys };
          confirmationError = "";
        }
      },
    }}
    {generatorPanelOpen}
    bind:generatedPassword
    bind:generatorLength
    bind:generatorLengthInput
    bind:useUpper
    bind:useLower
    bind:useNumbers
    bind:useSymbols
    bind:excludeSimilar
    bind:preventRepeats
    bind:minimumNumbers
    bind:minimumSymbols
    bind:allowedSymbols
    bind:excludedCharacters
    passwordGeneratorView={passwordGeneratorView}
    passwordGeneratorActions={passwordGeneratorActions}
    status={{
      message: statusMessage,
      presentation: statusPresentation,
      pause: pauseStatusDismiss,
      resume: resumeStatusDismiss,
      dismiss: dismissStatus,
      actionLabel: statusActionLabel,
      runAction: runStatusAction,
    }}
    {backupView}
    backupActions={backupController}
    settingsView={settingsView}
    settingsActions={settingsActions}
    {vaultPasswordDialogMode}
    {vaultPasswordForm}
    {vaultPasswordError}
    {vaultPasswordWarning}
    {vaultPasswordBusy}
    bind:recoveryAcknowledged
    {recoveryKey}
    {recoveryFileName}
    {recoveryFileSaved}
    {recoveryFileBusy}
    {recoveryFileError}
    {saveRecoveryFile}
    finishRecoverySetup={finishRecoveryKeyDisplay}
    saveVaultPassword={saveVaultPassword}
    tooltipEnabled={vaultStorageState === "ready" && tooltipEnabled}
  />
</main>

{#if vaultLocked}
  <VaultLockScreen
    {revealResetToken}
    bind:password={vaultUnlockPassword}
    error={vaultUnlockError}
    busy={vaultUnlockBusy}
    unlock={unlockVault}
    recover={recoverVaultPassword}
    chooseRecoveryFile={chooseRecoveryFile}
    recoveryBusy={recoveryBusy}
    recoveryError={recoveryError}
    recoveryWarning={vaultPasswordWarning}
    recoveryResultFile={recoveryKey}
    bind:recoveryResultAcknowledged={recoveryAcknowledged}
    recoveryFileContent={recoveryFileContent}
    {recoveryFileName}
    {recoveryFileSaved}
    {recoveryFileBusy}
    {recoveryFileError}
    {saveRecoveryFile}
    finishRecovery={finishRecoveryKeyDisplay}
  />
{/if}
