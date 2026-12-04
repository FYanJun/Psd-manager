<script lang="ts">
  // 生成器底部操作区，提供返回表单和填充所生成密码的操作。
  import IconArrowLeft from "@tabler/icons-svelte/icons/arrow-left";
  import IconKey from "@tabler/icons-svelte/icons/key";
  import IconUsers from "@tabler/icons-svelte/icons/users";
  import type { DeviceAccount, VaultItem } from "../../lib/types";
  import type { PasswordGeneratorActions } from "../../lib/view-models";

  export let generatedPassword = "";
  export let closeGeneratorPanel: PasswordGeneratorActions["closeGeneratorPanel"];
  export let canUseGeneratorForCurrentAccount: boolean;
  export let canUseGeneratorForBulkUpdate: boolean;
  export let selectedItem: VaultItem;
  export let selectedAccount: DeviceAccount;
  export let itemCount: number;
  export let useGeneratedPasswordForCurrentDevice: PasswordGeneratorActions["useGeneratedPasswordForCurrentDevice"];
  export let useGeneratedPasswordForBulkUpdate: PasswordGeneratorActions["useGeneratedPasswordForBulkUpdate"];
  const fillLabel = "填入密码";
  $: returnLabel = canUseGeneratorForCurrentAccount ? "返回修改密码" : "返回批量改密";
  $: FillIcon = canUseGeneratorForCurrentAccount ? IconKey : IconUsers;
  $: canFill = Boolean(generatedPassword) && (canUseGeneratorForCurrentAccount
    ? Boolean(selectedItem.id && selectedAccount.id)
    : itemCount > 0);
</script>

{#if canUseGeneratorForCurrentAccount || canUseGeneratorForBulkUpdate}
  <footer class="drawer-footer">
    <button type="button" class="drawer-action secondary-button" aria-label={returnLabel} data-tooltip={returnLabel}
      on:click={() => closeGeneratorPanel()}>
      <IconArrowLeft size={18} aria-hidden="true" />
      <span>{returnLabel}</span>
    </button>
    <button type="button" class="drawer-action primary-action" aria-label={fillLabel} data-tooltip={fillLabel}
      disabled={!canFill} on:click={canUseGeneratorForCurrentAccount ? useGeneratedPasswordForCurrentDevice : useGeneratedPasswordForBulkUpdate}>
      <svelte:component this={FillIcon} size={18} aria-hidden="true" />
      <span>{fillLabel}</span>
    </button>
  </footer>
{/if}
