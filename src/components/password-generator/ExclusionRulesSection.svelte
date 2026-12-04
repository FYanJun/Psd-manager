<script lang="ts">
  // 生成器排除规则区，设置相似字符、重复字符和自定义字符限制。
  import { Checkbox } from "bits-ui";
  import ClearableInput from "../ClearableInput.svelte";
  import { INPUT_LIMITS, sanitizePasswordInput } from "../../lib/input-validation";
  import type { PasswordGeneratorActions } from "../../lib/view-models";

  export let excludeSimilar = true;
  export let preventRepeats = false;
  export let excludedCharacters = "";
  export let generatePassword: PasswordGeneratorActions["generatePassword"];
  export let setExcludedCharacters: PasswordGeneratorActions["setExcludedCharacters"];
</script>

<section class="drawer-section">
  <h3>排除规则</h3>

  <div class="switch-list">
    <Checkbox.Root class="checkbox-label" bind:checked={excludeSimilar} onCheckedChange={generatePassword}>
      <span class="checkbox-mark" aria-hidden="true"></span>排除易混字符 0 O 1 I l
    </Checkbox.Root>
    <Checkbox.Root class="checkbox-label" bind:checked={preventRepeats} onCheckedChange={generatePassword}>
      <span class="checkbox-mark" aria-hidden="true"></span>避免相邻重复字符
    </Checkbox.Root>
  </div>

  <label class="text-control">
    <span>额外排除字符</span>
    <ClearableInput value={excludedCharacters} maxlength={INPUT_LIMITS.generatorCharacters} transformValue={sanitizePasswordInput} onValueChange={setExcludedCharacters} />
  </label>
</section>
