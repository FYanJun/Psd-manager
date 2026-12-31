<script lang="ts">
  // 业务弹窗入口，按当前任务选择表单并统一弹窗标题和关闭操作。
  import type { FormValidationFeedback } from "../lib/form-validation";
  export let validationFeedback: FormValidationFeedback | null = null;
  import ModalFrame from "./ModalFrame.svelte";
  import AccountDialog from "./dialogs/AccountDialog.svelte";
  import BulkPasswordDialog from "./dialogs/BulkPasswordDialog.svelte";
  import DeviceDialog from "./dialogs/DeviceDialog.svelte";
  import DeviceTypeDialog from "./dialogs/DeviceTypeDialog.svelte";
  import ExportConfigDialog from "./dialogs/ExportConfigDialog.svelte";
  import PasswordDialog from "./dialogs/PasswordDialog.svelte";
  import SettingsDialog from "./dialogs/SettingsDialog.svelte";
  import VaultPasswordDialog from "./dialogs/VaultPasswordDialog.svelte";
  import type { ActiveDialog, AccountForm, BulkPasswordForm, ConfigTransferFormat, DeviceForm, TypeForm, TypePickerScope, VaultPasswordDialogMode } from "../lib/types";
  import type { AppDialogActions, AppDialogView, BulkAccountFields } from "../lib/view-models";

  export let activeDialog: ActiveDialog = null;
  export let returnFocusTarget: HTMLElement | null = null;
  export let typeForm: TypeForm;
  export let passwordForm: import("../lib/controllers/account-password-types").PasswordUpdateForm;
  export let bulkPasswordForm: BulkPasswordForm;
  export let bulkAccountFields: BulkAccountFields;
  export let bulkConfirmationBusy = false;
  export let accountForm: AccountForm;
  export let deviceForm: DeviceForm;
  export let exportConfigFormat: ConfigTransferFormat = "json";
  export let exportPasswordConfigured = false;
  export let openTypePicker: TypePickerScope | null = null;
  export let bulkTypeSearch = "";
  export let bulkUsernameSearch = "";
  export let deviceTypeSearch = "";
  export let view: AppDialogView;
  export let actions: AppDialogActions;
  export let settingsView: import("../lib/view-models").SettingsView;
  export let settingsActions: import("../lib/view-models").SettingsActions;
  export let vaultPasswordDialogMode: VaultPasswordDialogMode = "set";
  export let vaultPasswordForm: { currentPassword: string; newPassword: string; confirmPassword: string };
  export let vaultPasswordError = "";
  export let vaultPasswordWarning = "";
  export let vaultPasswordBusy = false;
  export let recoveryKey = "";
  export let recoveryAcknowledged = false;
  export let recoveryFileName = "";
  export let recoveryFileSaved = false;
  export let recoveryFileBusy = false;
  export let recoveryFileError = "";
  export let saveRecoveryFile: () => void;
  export let finishRecoverySetup: () => void;
  export let saveVaultPassword: () => void;

  $: bulkAccountDialog = activeDialog === "bulk-password" || activeDialog === "account-tag" || activeDialog === "delete-accounts";
  $: compactDialog = bulkAccountDialog
    || activeDialog === "type"
    || activeDialog === "password"
    || activeDialog === "account"
    || activeDialog === "export-config"
    || activeDialog === "security-password";
  $: dialogTitle = activeDialog === "type"
    ? (typeForm.originalLabel ? "编辑设备类型" : "新增设备类型")
    : activeDialog === "password"
      ? "修改密码"
      : bulkAccountDialog
        ? "批量管理账号"
        : activeDialog === "account"
          ? (accountForm.id ? "编辑账号" : "新增账号")
          : activeDialog === "export-config"
            ? "导出配置"
          : activeDialog === "settings"
              ? "设置"
            : activeDialog === "security-password"
              ? vaultPasswordDialogMode === "set" ? "设置启动密码" : vaultPasswordDialogMode === "change" ? "修改启动密码" : "关闭启动密码"
            : deviceForm.id
              ? "编辑设备信息"
              : "新增设备";

  $: bulkPasswordView = {
    selectedBulkTypeMeta: view.selectedBulkTypeMeta,
    filteredBulkTypeRows: view.filteredBulkTypeRows,
    revealResetToken: view.revealResetToken,
    bulkPasswordAllMatches: view.bulkPasswordAllMatches,
    bulkPasswordSelectedMatches: view.bulkPasswordSelectedMatches,
  };
  $: canClose = (!((activeDialog === "account-tag" || activeDialog === "delete-accounts") && bulkConfirmationBusy)) && (activeDialog !== "security-password" || (
    !vaultPasswordBusy
    && !recoveryFileBusy
    && (!recoveryKey || (recoveryFileSaved && recoveryAcknowledged))
  ));
  $: bulkPasswordActions = {
    closeOverlays: actions.closeOverlays,
    openGeneratorPanel: actions.openGeneratorPanel,
    toggleTypePicker: actions.toggleTypePicker,
    setBulkPasswordDeviceType: actions.setBulkPasswordDeviceType,
    clearBulkPasswordFilters: actions.clearBulkPasswordFilters,
    removeBulkPasswordSelection: actions.removeBulkPasswordSelection,
    clearBulkPasswordMatches: actions.clearBulkPasswordMatches,
    isBulkPasswordMatchSelected: actions.isBulkPasswordMatchSelected,
    setBulkPasswordMatchesSelected: actions.setBulkPasswordMatchesSelected,
    saveBulkPasswordUpdate: actions.saveBulkPasswordUpdate,
    previewBulkAccountOperation: actions.previewBulkAccountOperation,
  };
</script>

{#if activeDialog}
  {#key bulkAccountDialog ? "bulk-account" : activeDialog}
  <ModalFrame
    title={dialogTitle}
    titleId="business-dialog-title"
    compact={compactDialog}
    close={actions.closeOverlays}
    {canClose}
    {returnFocusTarget}
  >

      {#if activeDialog === "type"}
        <DeviceTypeDialog {validationFeedback} bind:typeForm closeOverlays={actions.closeOverlays} saveDeviceType={actions.saveDeviceType} />
      {:else if activeDialog === "password"}
        <PasswordDialog
          bind:passwordForm
          selectedItem={view.selectedItem}
          revealResetToken={view.revealResetToken}
          closeOverlays={actions.closeOverlays}
          openGeneratorPanel={actions.openGeneratorPanel}
          savePasswordUpdate={actions.savePasswordUpdate}
        />
      {:else if activeDialog === "bulk-password" || activeDialog === "account-tag" || activeDialog === "delete-accounts"}
        <BulkPasswordDialog
          operation={activeDialog}
          focusPasswordOnOpen={view.bulkPasswordRestoredFromGenerator}
          {canClose}
          selectOperation={actions.selectBulkAccountOperation}
          previewAccountOperation={actions.previewBulkAccountOperation}
          bind:bulkAccountFields
          bind:bulkPasswordForm
          bind:openTypePicker
          bind:bulkTypeSearch
          bind:bulkUsernameSearch
          view={bulkPasswordView}
          actions={bulkPasswordActions}
        />
      {:else if activeDialog === "export-config"}
        <ExportConfigDialog bind:exportConfigFormat {exportPasswordConfigured} revealResetToken={view.revealResetToken} closeOverlays={actions.closeOverlays} exportConfig={actions.exportConfig} />
      {:else if activeDialog === "settings"}
        <SettingsDialog view={settingsView} actions={settingsActions} close={actions.closeOverlays} />
      {:else if activeDialog === "security-password"}
        <VaultPasswordDialog
          mode={vaultPasswordDialogMode}
          bind:currentPassword={vaultPasswordForm.currentPassword}
          bind:newPassword={vaultPasswordForm.newPassword}
          bind:confirmPassword={vaultPasswordForm.confirmPassword}
          error={vaultPasswordError}
          warning={vaultPasswordWarning}
          busy={vaultPasswordBusy}
          revealResetToken={view.revealResetToken}
          {recoveryKey}
          bind:recoveryAcknowledged
          {recoveryFileName}
          {recoveryFileSaved}
          {recoveryFileBusy}
          {recoveryFileError}
          {saveRecoveryFile}
          {finishRecoverySetup}
          close={actions.closeOverlays}
          save={saveVaultPassword}
        />
      {:else if activeDialog === "account"}
        <AccountDialog {validationFeedback} bind:accountForm selectedItem={view.selectedItem} revealResetToken={view.revealResetToken} closeOverlays={actions.closeOverlays} saveAccount={actions.saveAccount} />
      {:else}
        <DeviceDialog {validationFeedback}
          bind:deviceForm
          bind:openTypePicker
          bind:deviceTypeSearch
          selectedDeviceFormTypeMeta={view.selectedDeviceFormTypeMeta}
          filteredDeviceTypeOptions={view.filteredDeviceTypeOptions}
          deviceTypeOptionsLength={view.deviceTypeOptionsLength}
          closeOverlays={actions.closeOverlays}
          toggleTypePicker={actions.toggleTypePicker}
          setDeviceFormType={actions.setDeviceFormType}
          saveDevice={actions.saveDevice}
        />
      {/if}
  </ModalFrame>
  {/key}
{/if}
