<script lang="ts">
  import ModalFrame from "../../src/components/ModalFrame.svelte";
  import PasswordDialog from "../../src/components/dialogs/PasswordDialog.svelte";
  import DeviceDialog from "../../src/components/dialogs/DeviceDialog.svelte";
  import { createBlankAccount, createEmptyDeviceForm } from "../../src/lib/vault";
  export let mode = "password";
  let passwordForm = { password: "", reason: "", target: { itemUuid: "test-device", accountUuids: ["test-account"] } };
  let deviceForm = { ...createEmptyDeviceForm(), deviceType: "测试类型" };
  const noop = () => {};
  const item = { uuid: "test-device", accounts: [{ ...createBlankAccount(), id: 1, uuid: "test-account", username: "演示账号" }], deviceName: "虚构设备", deviceType: "测试类型", iconClass: "icon-blue", iconText: "测" } as any;
  const typeMeta = { uuid: "fixture-type", label: "测试类型", iconText: "测", color: "blue" };
</script>
<ModalFrame title={mode === "password" ? "修改密码" : "新增设备"} close={noop}>
  {#if mode === "password"}
    <PasswordDialog bind:passwordForm selectedItem={item} closeOverlays={noop} openGeneratorPanel={noop} savePasswordUpdate={noop} />
  {:else}
    <DeviceDialog bind:deviceForm selectedDeviceFormTypeMeta={typeMeta} filteredDeviceTypeOptions={[typeMeta]} deviceTypeOptionsLength={1} closeOverlays={noop} toggleTypePicker={noop} setDeviceFormType={noop} saveDevice={noop} />
  {/if}
</ModalFrame>
