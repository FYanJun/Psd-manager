<script lang="ts">
  // 生成结果区，展示可显隐的密码并提供重新生成和复制操作。
  import AppIcon from "../AppIcon.svelte";
  import type { PasswordGeneratorActions } from "../../lib/view-models";

  export let generatedPassword = "";
  export let revealResetToken = 0;
  let passwordVisible = document.hasFocus();
  let appliedRevealResetToken = revealResetToken;
  $: if (appliedRevealResetToken !== revealResetToken) {
    appliedRevealResetToken = revealResetToken;
    passwordVisible = false;
  }
  export let generatePassword: PasswordGeneratorActions["generatePassword"];
  export let copyGeneratedPassword: PasswordGeneratorActions["copyGeneratedPassword"];
</script>

<div class="generator-result" role="group" aria-label="生成结果">
  <code>{!generatedPassword ? "未选择可用字符" : passwordVisible ? generatedPassword : "••••••••"}</code>
  <div class="result-actions">
    <button type="button" class="icon-button inline" aria-label={passwordVisible ? "隐藏生成密码" : "显示生成密码"} data-tooltip={passwordVisible ? "隐藏生成密码" : "显示生成密码"} disabled={!generatedPassword} on:click={() => { passwordVisible = !passwordVisible; }}>
      {#if passwordVisible}<AppIcon name="eye-off" size={18} />{:else}<AppIcon name="eye" size={18} />{/if}
    </button>
    <button type="button" class="icon-button inline" aria-label="重新生成" data-tooltip="重新生成" on:click={() => generatePassword()}>
      <AppIcon name="refresh" size={18} />
    </button>
    <button type="button" class="icon-button inline" aria-label="复制生成密码" data-tooltip="复制生成密码" disabled={!generatedPassword} on:click={() => copyGeneratedPassword()}>
      <AppIcon name="copy" size={18} />
    </button>
  </div>
</div>
