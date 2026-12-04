<script lang="ts">
  // 生成器字符规则区，选择字符类别并配置允许的符号。
  import { Checkbox } from "bits-ui";
  import ClearableInput from "../ClearableInput.svelte";
  import { INPUT_LIMITS, sanitizeGeneratorSymbols } from "../../lib/input-validation";
  import type { PasswordGeneratorActions } from "../../lib/view-models";

  export let useUpper = true;
  export let useLower = true;
  export let useNumbers = true;
  export let useSymbols = true;
  export let allowedSymbols = "";
  export let generatePassword: PasswordGeneratorActions["generatePassword"];
  export let setAllowedSymbols: PasswordGeneratorActions["setAllowedSymbols"];
</script>

<section class="drawer-section">
  <h3>字符类型</h3>

  <div class="switch-list">
    <Checkbox.Root class="checkbox-label" bind:checked={useUpper} onCheckedChange={generatePassword}>
      <span class="checkbox-mark" aria-hidden="true"></span>大写字母 A-Z
    </Checkbox.Root>
    <Checkbox.Root class="checkbox-label" bind:checked={useLower} onCheckedChange={generatePassword}>
      <span class="checkbox-mark" aria-hidden="true"></span>小写字母 a-z
    </Checkbox.Root>
    <Checkbox.Root class="checkbox-label" bind:checked={useNumbers} onCheckedChange={generatePassword}>
      <span class="checkbox-mark" aria-hidden="true"></span>数字 0-9
    </Checkbox.Root>
    <Checkbox.Root class="checkbox-label" bind:checked={useSymbols} onCheckedChange={generatePassword}>
      <span class="checkbox-mark" aria-hidden="true"></span>符号
    </Checkbox.Root>
  </div>

  <label class="text-control">
    <span>允许使用的符号</span>
    <ClearableInput value={allowedSymbols} clearable={false} fallbackValue="!@#$%^&*+-_=?." maxlength={INPUT_LIMITS.generatorCharacters} disabled={!useSymbols} transformValue={sanitizeGeneratorSymbols} onValueChange={setAllowedSymbols} />
  </label>
</section>
