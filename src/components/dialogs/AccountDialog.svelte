<script lang="ts">
  // 账号编辑表单，收集新增或编辑账号的字段并显示校验反馈。
  import { getDefaultDeviceTypeIconText } from "../../lib/device-type-initial";
  import { iconColorStyle } from "../../lib/color";
  import type { FormValidationFeedback } from "../../lib/form-validation";
  import ClearableInput from "../ClearableInput.svelte";
  import ClearableTextarea from "../ClearableTextarea.svelte";
  import {
    INPUT_LIMITS,
    sanitizeMultilineTextInput,
    sanitizeSingleLineTextInput,
  } from "../../lib/input-validation";
  import type { AccountForm, VaultItem } from "../../lib/types";

  export let validationFeedback: FormValidationFeedback | null = null;
  export let accountForm: AccountForm;
  export let selectedItem: VaultItem;
  export let revealResetToken = 0;
  export let closeOverlays: () => void;
  export let saveAccount: () => void;
  $: formFeedback = validationFeedback?.form === "account" ? validationFeedback : null;

</script>

<div class="form-grid">
  <div class="readonly-field wide-field" aria-label="所属设备">
    <span>所属设备</span>
    <strong>
      <span class={`type-icon ${selectedItem.iconClass}`} style={iconColorStyle(selectedItem.iconClass)} aria-hidden="true">
        {getDefaultDeviceTypeIconText(selectedItem.deviceType)}
      </span>
      <span>{selectedItem.deviceName || "未选择设备"}</span>
    </strong>
  </div>
  <label>
    <span>用户名</span>
    <ClearableInput
      modalAutofocus={true}
      bind:value={accountForm.username}
      ariaLabel="用户名"
      errorMessage={formFeedback?.field === "username" ? formFeedback.message : ""}
      errorFocusToken={formFeedback?.revision ?? 0}
      maxlength={INPUT_LIMITS.username} transformValue={sanitizeSingleLineTextInput}
    />
  </label>
  <label>
    <span>密码</span>
    <ClearableInput
      bind:value={accountForm.password}
      fixedPasswordMask={true}
      ariaLabel="密码"
      errorMessage={formFeedback?.field === "password" ? formFeedback.message : ""}
      errorFocusToken={formFeedback?.revision ?? 0}
      type="password" maxlength={INPUT_LIMITS.password} validateAccountPassword={true} {revealResetToken}
    />
  </label>
  <label>
    <span>账号标签</span>
    <ClearableInput
      bind:value={accountForm.tag}
      ariaLabel="账号标签"
      errorMessage={formFeedback?.field === "tag" ? formFeedback.message : ""}
      errorFocusToken={formFeedback?.revision ?? 0}
      maxlength={INPUT_LIMITS.accountTag} transformValue={sanitizeSingleLineTextInput}
    />
  </label>
  <label class="wide-field">
    <span>备注</span>
    <ClearableTextarea
      bind:value={accountForm.notes}
      ariaLabel="备注"
      errorMessage={formFeedback?.field === "notes" ? formFeedback.message : ""}
      errorFocusToken={formFeedback?.revision ?? 0}
      maxlength={INPUT_LIMITS.notes} transformValue={sanitizeMultilineTextInput}
    />
  </label>
</div>
<footer class="modal-actions">
  <button class="secondary-button" on:click={() => closeOverlays()}>取消</button>
  <button class="primary-button" on:click={() => saveAccount()}>{accountForm.id ? "保存账号" : "新增账号"}</button>
</footer>
