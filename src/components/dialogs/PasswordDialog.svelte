<script lang="ts">
  // 设备账号改密表单，展示选定目标并收集新密码和更新原因。
  import IconWand from "@tabler/icons-svelte/icons/wand";
  import ClearableInput from "../ClearableInput.svelte";
  import DeviceTypeIcon from "../DeviceTypeIcon.svelte";
  import type { DeviceTypeIconPreset } from "../../lib/device-type-icon-presets";
  import { formatAccountTag } from "../../lib/vault";
  import {
    INPUT_LIMITS,
    sanitizeSingleLineTextInput,
  } from "../../lib/input-validation";
  import { resolvePasswordUpdateAccounts, type PasswordUpdateForm } from "../../lib/controllers/account-password-types";
  import type { VaultItem } from "../../lib/types";
  import { iconColorStyle } from "../../lib/color";

  export let passwordForm: PasswordUpdateForm;
  export let selectedItem: VaultItem;
  export let typeIconPreset: DeviceTypeIconPreset | undefined = undefined;
  export let revealResetToken = 0;
  export let closeOverlays: () => void;
  export let openGeneratorPanel: (target?: "current-account" | "bulk-password" | null) => void;
  export let savePasswordUpdate: () => void;

  $: targets = resolvePasswordUpdateAccounts(selectedItem, passwordForm.target);
  $: singleTarget = targets.length === 1 ? targets[0] : null;
  $: accountTag = singleTarget ? formatAccountTag(singleTarget, selectedItem.deviceType, selectedItem.tag) : "";
</script>

<div class="form-grid">
  <section class="password-target-card wide-field" aria-label="当前更新账号">
    <span class={`type-icon ${selectedItem.iconClass}`} style={iconColorStyle(selectedItem.iconClass)}>
      <DeviceTypeIcon preset={typeIconPreset} text={selectedItem.iconText} />
    </span>
    <div>
      <strong>{singleTarget ? singleTarget.username || singleTarget.title || "未填写用户名" : targets.length > 1 ? `已选择 ${targets.length} 个账号` : "改密目标已变化"}</strong>
      <span>{selectedItem.deviceName}{#if accountTag} · {accountTag}{/if}{#if targets.length === 0} · 请重新选择账号{/if}</span>
    </div>
  </section>
  <label class="wide-field">
    <span>新密码</span>
    <ClearableInput bind:value={passwordForm.password} type="password" modalAutofocus={true} maxlength={INPUT_LIMITS.password} validateAccountPassword={true} {revealResetToken} />
  </label>
  <label class="wide-field">
    <span>更新原因</span>
    <ClearableInput bind:value={passwordForm.reason} maxlength={INPUT_LIMITS.passwordReason} transformValue={sanitizeSingleLineTextInput} />
  </label>
  <button type="button" class="secondary-button wide-field random-password-button" on:click={() => openGeneratorPanel("current-account")}><IconWand size={18} aria-hidden="true" /><span>使用随机密码</span></button>
</div>
<footer class="modal-actions">
  <button class="secondary-button" on:click={() => closeOverlays()}>取消</button>
  <button class="primary-button" disabled={!passwordForm.password || targets.length === 0} on:click={() => savePasswordUpdate()}>保存修改</button>
</footer>
