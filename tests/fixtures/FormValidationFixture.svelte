<script lang="ts">
  import AccountDialog from "../../src/components/dialogs/AccountDialog.svelte";
  import DeviceDialog from "../../src/components/dialogs/DeviceDialog.svelte";
  import DeviceTypeDialog from "../../src/components/dialogs/DeviceTypeDialog.svelte";
  import type { FormValidationFeedback } from "../../src/lib/form-validation";
  import { createEmptyAccountForm, createEmptyDeviceForm } from "../../src/lib/vault";

  export let mode = "account";
  export let validationFeedback: FormValidationFeedback | null = null;
  let accountForm = createEmptyAccountForm();
  let deviceForm = { ...createEmptyDeviceForm(), deviceType: "服务器" };
  let typeForm = { label: "", color: "blue", originalLabel: "", originalUuid: null };
  const selectedItem = { deviceName: "虚构测试设备" } as any;
  const typeMeta = { uuid: "fixture-type", label: "服务器", iconText: "服", color: "blue" };
  const noop = () => {};
</script>

<main style="width:600px;padding:24px">
  {#key mode}
    {#if mode === "account"}
      <AccountDialog bind:accountForm {selectedItem} {validationFeedback} closeOverlays={noop} saveAccount={noop} />
    {:else if mode === "device"}
      <DeviceDialog bind:deviceForm {validationFeedback} selectedDeviceFormTypeMeta={typeMeta} filteredDeviceTypeOptions={[typeMeta]} deviceTypeOptionsLength={1} closeOverlays={noop} toggleTypePicker={noop} setDeviceFormType={noop} saveDevice={noop} />
    {:else}
      <DeviceTypeDialog bind:typeForm {validationFeedback} closeOverlays={noop} saveDeviceType={noop} />
    {/if}
  {/key}
</main>
