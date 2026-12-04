<script lang="ts">
  // 设备信息卡片，展示设备属性、连接地址并提供复制入口。
  import { DEVICE_IP_ADDRESS_LABEL } from "../../lib/constants";
  import IconCopy from "@tabler/icons-svelte/icons/copy";
  import type { VaultItem } from "../../lib/types";
  import type { DeviceDetailActions } from "../../lib/view-models";

  export let selectedItem: VaultItem;
  export let copyText: DeviceDetailActions["copyText"];

  $: information = [
    { label: DEVICE_IP_ADDRESS_LABEL, value: selectedItem.ipAddress, copyLabel: `复制${DEVICE_IP_ADDRESS_LABEL}` },
    ...(selectedItem.connections ?? []).map(({ name, address }) => ({
      label: name,
      value: address,
      copyLabel: `复制 ${name} 地址`,
    })),
    { label: "资产编号", value: selectedItem.assetCode, copyLabel: "复制资产编号" },
    { label: "序列号", value: selectedItem.serialNumber, copyLabel: "复制序列号" },
    { label: "品牌／型号", value: selectedItem.model, copyLabel: "复制品牌／型号" },
    { label: "设备位置", value: selectedItem.location, copyLabel: "复制设备位置" },
  ].flatMap(({ label, value, copyLabel }) => value ? [{ label, value, copyLabel }] : []);
</script>

{#if information.length || selectedItem.notes.trim()}
  <section class="device-info-card" aria-label="设备信息">
    <header class="content-panel-heading"><h2>设备信息</h2></header>
    {#if information.length}
      <div class="device-info-grid">
        {#each information as { label, value, copyLabel }}
          <div class="device-info-item">
            <div>
              <span class="field-label" data-value-tooltip={label}>{label}</span>
              <div class="device-info-value" data-value-tooltip={value}>
                <p>{value}</p>
              </div>
            </div>
            <button class="icon-button inline" aria-label={copyLabel} data-tooltip={copyLabel} on:click={() => copyText(value, label)}>
              <IconCopy size={18} aria-hidden="true" />
            </button>
          </div>
        {/each}
      </div>
    {/if}

    {#if selectedItem.notes.trim()}
      <div class="device-info-item device-info-notes" aria-label="备注">
        <div>
          <span class="field-label">备注</span>
          <div class="device-info-value">
            <p>{selectedItem.notes}</p>
          </div>
        </div>
        <button class="icon-button inline" aria-label="复制备注" data-tooltip="复制备注" on:click={() => copyText(selectedItem.notes, "备注")}>
          <IconCopy size={18} aria-hidden="true" />
        </button>
      </div>
    {/if}
  </section>
{/if}
