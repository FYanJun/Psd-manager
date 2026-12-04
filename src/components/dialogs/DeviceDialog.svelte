<script lang="ts">
  // 设备编辑表单，收集基本信息、设备分类和连接地址。
  import IconPlus from "@tabler/icons-svelte/icons/plus";
  import IconTrash from "@tabler/icons-svelte/icons/trash";
  import { tick } from "svelte";
  import type { FormValidationFeedback } from "../../lib/form-validation";
  import ClearableInput from "../ClearableInput.svelte";
  import ClearableTextarea from "../ClearableTextarea.svelte";
  import DeviceTypeIcon from "../DeviceTypeIcon.svelte";
  import TypePicker from "../TypePicker.svelte";
  import {
    INPUT_LIMITS,
    sanitizeConnectionAddressInput,
    sanitizeMultilineTextInput,
    sanitizeSingleLineTextInput,
  } from "../../lib/input-validation";
  import { DEVICE_IP_ADDRESS_LABEL } from "../../lib/constants";
  import type { DeviceForm, DeviceType, DeviceTypeMeta, TypePickerScope } from "../../lib/types";
  import { typeColorClass, typeColorStyle } from "../../lib/color";

  export let validationFeedback: FormValidationFeedback | null = null;
  export let deviceForm: DeviceForm;
  export let selectedDeviceFormTypeMeta: DeviceTypeMeta;
  export let openTypePicker: TypePickerScope | null = null;
  export let deviceTypeSearch = "";
  export let filteredDeviceTypeOptions: DeviceTypeMeta[];
  export let deviceTypeOptionsLength = 0;
  export let closeOverlays: () => void;
  export let toggleTypePicker: (scope: TypePickerScope) => void;
  export let setDeviceFormType: (deviceType: DeviceType) => void;
  export let saveDevice: () => void;

  let connectionFields: HTMLElement;
  let addConnectionButton: HTMLButtonElement;
  let dismissedConnectionErrorRevision = 0;
  $: formFeedback = validationFeedback?.form === "device" ? validationFeedback : null;
  $: connectionFeedback = formFeedback?.revision === dismissedConnectionErrorRevision ? null : formFeedback;

  async function addConnection() {
    const connections = deviceForm.connections ?? [];
    if (connections.length >= INPUT_LIMITS.additionalConnections) return;
    deviceForm.connections = [...connections, { name: "", address: "" }];
    await tick();
    connectionFields.querySelectorAll(".device-connection-row")[connections.length]?.querySelector("input")?.focus();
  }

  async function removeConnection(index: number) {
    dismissedConnectionErrorRevision = formFeedback?.revision ?? 0;
    deviceForm.connections = (deviceForm.connections ?? []).filter((_, connectionIndex) => connectionIndex !== index);
    await tick();
    const next = connectionFields.querySelectorAll<HTMLButtonElement>(".device-connection-remove")[index];
    (next ?? addConnectionButton).focus();
  }
</script>

<div class="form-grid">
  <label>
    <span>设备名称</span>
    <ClearableInput
      bind:value={deviceForm.deviceName}
      ariaLabel="设备名称"
      errorMessage={formFeedback?.field === "deviceName" ? formFeedback.message : ""}
      errorFocusToken={formFeedback?.revision ?? 0}
      maxlength={INPUT_LIMITS.deviceName} transformValue={sanitizeSingleLineTextInput}
    />
  </label>
  <div class="form-control type-combo-field">
    <span>设备类型</span>
    {#if deviceForm.id}
      <strong class="type-readonly-value" aria-readonly="true">
        {#if selectedDeviceFormTypeMeta}
          <span class={`type-combo-icon ${typeColorClass(selectedDeviceFormTypeMeta.color)}`} style={typeColorStyle(selectedDeviceFormTypeMeta.color)}>
            <DeviceTypeIcon preset={selectedDeviceFormTypeMeta.iconPreset} text={selectedDeviceFormTypeMeta.iconText} />
          </span>
        {/if}
        <span>{selectedDeviceFormTypeMeta?.label || deviceForm.deviceType || "未设置"}</span>
      </strong>
    {:else if deviceTypeOptionsLength === 0}
      <div class="type-combo-empty-state">请先新增设备类型</div>
    {:else}
      <TypePicker
        selectedMeta={selectedDeviceFormTypeMeta}
        selectedValue={deviceForm.deviceType}
        options={filteredDeviceTypeOptions}
        bind:search={deviceTypeSearch}
        open={openTypePicker === "device"}
        scope="device"
        optionsId="device-type-options"
        ariaLabel="设备类型"
        searchAriaLabel="搜索设备类型"
        toggle={toggleTypePicker}
        select={setDeviceFormType}
      />
    {/if}
  </div>
  <label>
    <span>{DEVICE_IP_ADDRESS_LABEL}</span>
    <ClearableInput
      bind:value={deviceForm.ipAddress}
      ariaLabel={DEVICE_IP_ADDRESS_LABEL}
      errorMessage={formFeedback?.field === "ipAddress" ? formFeedback.message : ""}
      errorFocusToken={formFeedback?.revision ?? 0}
      placeholder="例如：192.168.1.10 或 2001:db8::1" maxlength={INPUT_LIMITS.connectionAddress} transformValue={sanitizeConnectionAddressInput}
    />
  </label>
  <label>
    <span>资产编号</span>
    <ClearableInput
      bind:value={deviceForm.assetCode}
      ariaLabel="资产编号"
      errorMessage={formFeedback?.field === "assetCode" ? formFeedback.message : ""}
      errorFocusToken={formFeedback?.revision ?? 0}
      maxlength={INPUT_LIMITS.assetCode} transformValue={sanitizeSingleLineTextInput}
    />
  </label>
  <label>
    <span>序列号</span>
    <ClearableInput
      bind:value={deviceForm.serialNumber}
      ariaLabel="序列号"
      errorMessage={formFeedback?.field === "serialNumber" ? formFeedback.message : ""}
      errorFocusToken={formFeedback?.revision ?? 0}
      maxlength={INPUT_LIMITS.serialNumber} transformValue={sanitizeSingleLineTextInput}
    />
  </label>
  <label>
    <span>品牌／型号</span>
    <ClearableInput
      bind:value={deviceForm.model}
      ariaLabel="品牌／型号"
      errorMessage={formFeedback?.field === "model" ? formFeedback.message : ""}
      errorFocusToken={formFeedback?.revision ?? 0}
      maxlength={INPUT_LIMITS.model} transformValue={sanitizeSingleLineTextInput}
    />
  </label>
  <label>
    <span>设备位置</span>
    <ClearableInput
      bind:value={deviceForm.location}
      ariaLabel="设备位置"
      errorMessage={formFeedback?.field === "location" ? formFeedback.message : ""}
      errorFocusToken={formFeedback?.revision ?? 0}
      maxlength={INPUT_LIMITS.location} transformValue={sanitizeSingleLineTextInput}
    />
  </label>
  <fieldset class="wide-field device-connection-fields" bind:this={connectionFields}>
    <legend>其他连接地址</legend>
    {#each deviceForm.connections ?? [] as connection, index}
      <div class="device-connection-row">
        <label>
          <span>名称</span>
          <ClearableInput
            bind:value={connection.name}
            ariaLabel={`连接名称 ${index + 1}`}
            errorMessage={connectionFeedback?.field === `connections.${index}.name` ? connectionFeedback.message : ""}
            errorFocusToken={connectionFeedback?.revision ?? 0}
            maxlength={INPUT_LIMITS.connectionName} transformValue={sanitizeSingleLineTextInput}
          />
        </label>
        <label>
          <span>地址</span>
          <ClearableInput
            bind:value={connection.address}
            ariaLabel={`连接地址 ${index + 1}`}
            errorMessage={connectionFeedback?.field === `connections.${index}.address` ? connectionFeedback.message : ""}
            errorFocusToken={connectionFeedback?.revision ?? 0}
            maxlength={INPUT_LIMITS.connectionAddress} transformValue={sanitizeConnectionAddressInput}
          />
        </label>
        <button
          type="button" class="icon-button device-connection-remove"
          aria-label={`移除连接地址 ${index + 1}`} data-tooltip="移除连接地址"
          on:click={() => removeConnection(index)}
        ><IconTrash size={18} aria-hidden="true" /></button>
      </div>
    {/each}
    <button
      type="button" class="secondary-button device-connection-add" bind:this={addConnectionButton}
      disabled={(deviceForm.connections?.length ?? 0) >= INPUT_LIMITS.additionalConnections}
      on:click={addConnection}
    ><IconPlus size={18} aria-hidden="true" />添加连接地址</button>
    {#if (deviceForm.connections?.length ?? 0) >= INPUT_LIMITS.additionalConnections}
      <small class="quiet-text">最多添加 {INPUT_LIMITS.additionalConnections} 个其他连接地址</small>
    {/if}
  </fieldset>
  <label class="wide-field">
    <span>备注</span>
    <ClearableTextarea
      bind:value={deviceForm.notes}
      ariaLabel="备注"
      errorMessage={formFeedback?.field === "notes" ? formFeedback.message : ""}
      errorFocusToken={formFeedback?.revision ?? 0}
      maxlength={INPUT_LIMITS.notes} transformValue={sanitizeMultilineTextInput}
    />
  </label>
</div>
<footer class="modal-actions">
  <button class="secondary-button" on:click={() => closeOverlays()}>取消</button>
  <button class="primary-button" disabled={!deviceForm.deviceType.trim()} on:click={() => saveDevice()}>{deviceForm.id ? "保存设备" : "新增设备"}</button>
</footer>
