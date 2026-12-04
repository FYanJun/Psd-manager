<script lang="ts">
  // 生成结果区，展示可显隐的密码并提供重新生成和复制操作。
  import IconCopy from "@tabler/icons-svelte/icons/copy";
  import IconEye from "@tabler/icons-svelte/icons/eye";
  import IconEyeOff from "@tabler/icons-svelte/icons/eye-off";
  import IconRefresh from "@tabler/icons-svelte/icons/refresh";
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
      {#if passwordVisible}<IconEyeOff size={18} aria-hidden="true" />{:else}<IconEye size={18} aria-hidden="true" />{/if}
    </button>
    <button type="button" class="icon-button inline" aria-label="重新生成" data-tooltip="重新生成" on:click={() => generatePassword()}>
      <IconRefresh size={18} aria-hidden="true" />
    </button>
    <button type="button" class="icon-button inline" aria-label="复制生成密码" data-tooltip="复制生成密码" disabled={!generatedPassword} on:click={() => copyGeneratedPassword()}>
      <IconCopy size={18} aria-hidden="true" />
    </button>
  </div>
</div>
