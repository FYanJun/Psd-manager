<script lang="ts">
  import { Tabs } from "bits-ui";
  import VaultLockScreen from "../../src/components/VaultLockScreen.svelte";
  import VaultPasswordDialog from "../../src/components/dialogs/VaultPasswordDialog.svelte";
  import ExportConfigDialog from "../../src/components/dialogs/ExportConfigDialog.svelte";
  import AccountDetail from "../../src/components/device-detail/AccountDetail.svelte";

  export let mode = "lock";
  export let revealResetToken = 0;
  let passwordVisible = false;
  let historyOpen = false;
  const noop = () => {};
  const account = {
    id: 1, uuid: "fixture-account", title: "fixture-admin", username: "fixture-admin",
    password: "Fictional-".repeat(90), tag: "测试", notes: "", updatedAt: "2026-10-30 16:00",
    passwordChangedAt: "2026-10-30 16:00", history: [],
  };
</script>

{#if mode === "lock"}
  <VaultLockScreen {revealResetToken} password="Fictional-master" unlock={noop} recover={noop} chooseRecoveryFile={noop} saveRecoveryFile={noop} finishRecovery={noop} />
{:else if mode === "settings"}
  <VaultPasswordDialog {revealResetToken} mode="change" currentPassword="Fictional-current" newPassword="Fictional-new" confirmPassword="Fictional-new" saveRecoveryFile={noop} finishRecoverySetup={noop} close={noop} save={noop} />
{:else if mode === "export"}
  <ExportConfigDialog {revealResetToken} exportPasswordConfigured={true} closeOverlays={noop} exportConfig={async () => null} />
{:else}
  <section class="detail-pane" style="width:400px;height:680px;padding:16px;box-sizing:border-box">
    <Tabs.Root value="1">
      <AccountDetail bind:passwordVisible bind:historyOpen selectedAccount={account} sortedHistory={[]} historySortDesc={true} visibleHistoryIds={[]} passwordStrength="较强" copyText={noop} maskPassword={() => "••••••••"} toggleHistoryPassword={noop} requestRestoreHistoryPassword={noop} toggleHistorySort={noop} />
    </Tabs.Root>
  </section>
{/if}
