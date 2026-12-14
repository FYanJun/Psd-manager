<script lang="ts">
  // 二次确认弹窗，展示操作影响、导入选项和执行状态。
  import IconDevices from "@tabler/icons-svelte/icons/devices";
  import IconShieldCheck from "@tabler/icons-svelte/icons/shield-check";
  import IconUser from "@tabler/icons-svelte/icons/user";
  import IconUsers from "@tabler/icons-svelte/icons/users";
  import { iconColorStyle } from "../lib/color";
  import { getDefaultDeviceTypeIconText } from "../lib/device-type-initial";
  import { Checkbox, RadioGroup } from "bits-ui";
  import ModalFrame from "./ModalFrame.svelte";
  import type { ConfigImportMode, ConfirmationAction, PendingConfirmation } from "../lib/types";

  export let pendingConfirmation: PendingConfirmation | null = null;
  export let returnFocusTarget: HTMLElement | null = null;
  export let importConfigMode: ConfigImportMode = "add-missing";
  export let cancelPendingConfirmation: () => void;
  export let confirmPendingAction: () => void;
  export let setImportConfigMode: (mode: ConfigImportMode) => void;
  export let setXlsxOverwriteDeviceKeys: (keys: string[]) => void;

  export let busy = false;
  export let error = "";
  export let progressLabel = "正在执行…";

  const dangerousActions = new Set<ConfirmationAction>([
    "delete-device", "delete-account", "bulk-delete-devices", "bulk-delete-accounts", "delete-device-type", "update-password",
    "bulk-update-password", "save-account-password", "restore-history", "restore-snapshot", "reset-settings",
  ]);
  let changesExpanded = false;
  let previousConfirmation: PendingConfirmation | null = null;
  $: if (pendingConfirmation !== previousConfirmation) {
    changesExpanded = false;
    previousConfirmation = pendingConfirmation;
  }
  $: isDangerous = pendingConfirmation?.action === "import-config"
    ? pendingConfirmation.xlsxImport
      ? Boolean(pendingConfirmation.xlsxOverwriteDeviceKeys?.length)
      : importConfigMode === "replace"
    : Boolean(pendingConfirmation && dangerousActions.has(pendingConfirmation.action));

  function requestCancel() {
    if (!busy) cancelPendingConfirmation();
  }

  function requestConfirm() {
    if (!busy && !importModeError) confirmPendingAction();
  }

  function changeImportMode(mode: string) {
    if (!busy) setImportConfigMode(mode as ConfigImportMode);
  }

  $: importModeError = pendingConfirmation?.importModeErrors?.[importConfigMode] ?? "";
  $: isDeleteConfirmation = pendingConfirmation?.action === "delete-device"
    || pendingConfirmation?.action === "delete-account"
    || pendingConfirmation?.action === "delete-device-type"
    || pendingConfirmation?.action === "bulk-delete-devices"
    || pendingConfirmation?.action === "bulk-delete-accounts";

  function displayChangeValue(value: string) {
    return value.trim() ? value : "未设置";
  }
</script>

{#if pendingConfirmation}
  <ModalFrame title={pendingConfirmation.title} titleId="confirm-title" canClose={!busy} close={requestCancel} {returnFocusTarget}>
      {#if isDeleteConfirmation}
        <div class="confirmation-delete-body">
          {#if pendingConfirmation.target}
            {@const icon = pendingConfirmation.target.icon}
            <div class="confirmation-target">
              {#if typeof icon === "object"}
                <span class={`detail-icon ${icon.iconClass}`} style={iconColorStyle(icon.iconClass)} aria-hidden="true">
                  {getDefaultDeviceTypeIconText(icon.deviceType)}
                </span>
              {:else}
                <span class="confirmation-target-icon" aria-hidden="true">
                  {#if icon === "devices"}
                    <IconDevices size={19} aria-hidden="true" />
                  {:else if icon === "accounts"}
                    <IconUsers size={19} aria-hidden="true" />
                  {:else}
                    <IconUser size={19} aria-hidden="true" />
                  {/if}
                </span>
              {/if}
              <div class="confirmation-target-copy">
                <strong>{pendingConfirmation.target.label}</strong>
                <span>{pendingConfirmation.target.description}</span>
              </div>
            </div>
          {/if}
          {#if !pendingConfirmation.target || !pendingConfirmation.impactItems?.length}
            <p>{pendingConfirmation.message}</p>
          {/if}

          {#if pendingConfirmation.impactItems?.length}
            <ul class="confirmation-impact-list" aria-label="删除影响范围">
              {#each pendingConfirmation.impactItems as item}
                <li>
                  <span>{item.label}</span>
                  <strong>{item.value}</strong>
                </li>
              {/each}
            </ul>
          {/if}

          <div class="confirmation-recovery">
            <IconShieldCheck size={18} aria-hidden="true" />
            <p>{pendingConfirmation.detail}</p>
          </div>
          {#if busy}<p class="confirmation-progress" role="status">{progressLabel}</p>{/if}
          {#if error}<p class="confirmation-error" role="alert">{error}</p>{/if}
        </div>
      {:else}
        <div class="confirmation-body">
          <strong>{pendingConfirmation.message}</strong>
          {#if pendingConfirmation.action === "import-config"}
          {#if pendingConfirmation.xlsxImport}
            {#if pendingConfirmation.xlsxDeviceConflicts?.length}
              <fieldset class="xlsx-overwrite-list" disabled={busy}>
                <legend>同名设备 · 勾选整台覆盖</legend>
                {#each pendingConfirmation.xlsxDeviceConflicts as conflict (conflict.key)}
                  <Checkbox.Root
                    class="checkbox-label xlsx-overwrite-row"
                    checked={pendingConfirmation.xlsxOverwriteDeviceKeys?.includes(conflict.key) ?? false}
                    disabled={busy}
                    onCheckedChange={(checked) => {
                      const selected = pendingConfirmation?.xlsxOverwriteDeviceKeys ?? [];
                      const next = checked
                        ? [...selected, conflict.key]
                        : selected.filter((key) => key !== conflict.key);
                      setXlsxOverwriteDeviceKeys(next);
                    }}
                  >
                    <span class="checkbox-mark" aria-hidden="true"></span>
                    <span class="xlsx-overwrite-device">
                      <strong>{conflict.deviceType} / {conflict.deviceName}</strong>
                      <small>本地 {conflict.localAccountCount} 个账号 → 工作簿 {conflict.incomingAccountCount} 个账号</small>
                    </span>
                  </Checkbox.Root>
                {/each}
              </fieldset>
              <p class="confirmation-detail">已选 {pendingConfirmation.xlsxOverwriteDeviceKeys?.length ?? 0} 台设备覆盖，其余同名设备保留本地数据。</p>
            {:else}
              <p class="confirmation-detail">未发现同名设备；工作簿中的设备会添加到本地。</p>
            {/if}
          {:else}
          <RadioGroup.Root orientation="horizontal" class="import-mode-control" bind:value={() => importConfigMode, changeImportMode} aria-label="选择配置导入方式">
            <RadioGroup.Item
              value="add-missing"
              class={importConfigMode === "add-missing" ? "selected" : ""}
              type="button"
              disabled={busy || Boolean(pendingConfirmation.importModeErrors?.["add-missing"])}
              data-tooltip={pendingConfirmation.importModeErrors?.["add-missing"]} data-tooltip-reason="true"
            >
              <strong>仅新增</strong>
            </RadioGroup.Item>
            <RadioGroup.Item
              value="replace"
              class={importConfigMode === "replace" ? "selected" : ""}
              type="button"
              disabled={busy}
            >
              <strong>全部覆盖</strong>
            </RadioGroup.Item>
          </RadioGroup.Root>
          {/if}
          {/if}
          {#if (pendingConfirmation.importModeSummaries?.[importConfigMode] ?? pendingConfirmation.summaryItems)}
          <div class="confirmation-summary" aria-label="操作摘要">
            {#each (pendingConfirmation.importModeSummaries?.[importConfigMode] ?? pendingConfirmation.summaryItems ?? []) as item}
              <span class:summary-emphasis={item.label === "影响账号" || item.label === "影响设备"}>
                <small>{item.label}</small>
                <strong>{item.value}</strong>
              </span>
            {/each}
          </div>
          {/if}
          {#if pendingConfirmation.affectedAccounts?.length}
            <section class="confirmation-account-targets">
              <strong>将更新密码的账号</strong>
              <ul aria-label="将更新密码的账号">
                {#each pendingConfirmation.affectedAccounts as account}
                  <li>{account}</li>
                {/each}
              </ul>
            </section>
          {/if}
          {#if pendingConfirmation.changes?.length}
          <button class="secondary-button confirmation-expand" type="button" aria-expanded={changesExpanded} aria-controls="confirmation-change-list" on:click={() => changesExpanded = !changesExpanded}>
            {changesExpanded ? "收起完整变更" : "展开完整变更"}
          </button>
          <div id="confirmation-change-list" class="confirmation-changes" class:expanded={changesExpanded} aria-label="变更内容">
            {#each pendingConfirmation.changes as change}
              <div class="confirmation-change">
                <small>{change.label}</small>
                <div class="confirmation-change-values">
                  <span class="confirmation-change-value">
                    <em>旧值</em>
                    <strong title={displayChangeValue(change.from)}>{displayChangeValue(change.from)}</strong>
                  </span>
                  <span class="confirmation-change-value">
                    <em>新值</em>
                    <strong title={displayChangeValue(change.to)}>{displayChangeValue(change.to)}</strong>
                  </span>
                </div>
              </div>
            {/each}
          </div>
          {/if}
          <p class="confirmation-detail">{pendingConfirmation.importModeDetails?.[importConfigMode] ?? pendingConfirmation.detail}</p>
          {#if importModeError}
          <p class="confirmation-error" role="alert">{importModeError}</p>
          {/if}
          {#if busy}<p class="confirmation-progress" role="status">{progressLabel}</p>{/if}
          {#if error}<p class="confirmation-error" role="alert">{error}</p>{/if}
        </div>
      {/if}
      <footer class="modal-actions">
        <button class="secondary-button" disabled={busy} on:click={requestCancel}>取消</button>
        <button
          class:danger-button={isDangerous}
          class:primary-button={!isDangerous}
          disabled={busy || Boolean(importModeError)}
          on:click={requestConfirm}
        >{pendingConfirmation.action === "import-config" ? pendingConfirmation.xlsxImport ? "导入 Excel" : importConfigMode === "add-missing" ? "仅新增" : "全部覆盖" : pendingConfirmation.confirmLabel}</button>
      </footer>
  </ModalFrame>
{/if}
