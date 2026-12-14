<script lang="ts">
  // 类型首字随名称更新，颜色由用户选择。
  import type { FormValidationFeedback } from "../../lib/form-validation";
  import ClearableInput from "../ClearableInput.svelte";
  import { typeColorOptions } from "../../lib/constants";
  import { INPUT_LIMITS, sanitizeSingleLineTextInput } from "../../lib/input-validation";
  import { colorInputValue, typeColorClass, typeColorStyle } from "../../lib/color";
  import { getDefaultDeviceTypeIconText } from "../../lib/device-type-initial";
  import type { TypeForm } from "../../lib/types";

  export let validationFeedback: FormValidationFeedback | null = null;
  export let typeForm: TypeForm;
  export let closeOverlays: () => void;
  export let saveDeviceType: () => void;

  $: formFeedback = validationFeedback?.form === "type" ? validationFeedback : null;
  $: previewText = getDefaultDeviceTypeIconText(typeForm.label) || "类";
</script>

<div class="form-grid type-editor-layout">
  <span class={`type-icon ${typeColorClass(typeForm.color)} type-preview-icon`} style={typeColorStyle(typeForm.color)} aria-hidden="true">{previewText}</span>
  <label>
    <span>类型名称</span>
    <ClearableInput
      bind:value={typeForm.label}
      ariaLabel="类型名称"
      errorMessage={formFeedback?.field === "label" ? formFeedback.message : ""}
      errorFocusToken={formFeedback?.revision ?? 0}
      maxlength={INPUT_LIMITS.deviceTypeName} transformValue={sanitizeSingleLineTextInput}
    />
  </label>
  <div class="form-control wide-field">
    <span>颜色</span>
    <div class="color-swatch-grid" role="group" aria-label="设备类型颜色">
      <label class:active={typeForm.color.startsWith("#")} class="color-picker-swatch" aria-label="自定义颜色" data-tooltip="自定义颜色">
        <span class="swatch-dot custom-color-dot"></span>
        <input type="color" aria-label="选择自定义颜色" value={colorInputValue(typeForm.color)} oninput={(event) => (typeForm.color = event.currentTarget.value)} />
      </label>
      {#each typeColorOptions as option}
        <button
          type="button"
          class:selected={typeForm.color === option.value}
          class="color-swatch-button"
          aria-label={option.label}
          aria-pressed={typeForm.color === option.value}
          data-tooltip={option.label}
          onclick={() => (typeForm.color = option.value)}
        >
          <span class={`swatch-dot ${typeColorClass(option.value)}`}></span>
        </button>
      {/each}
    </div>
  </div>
</div>
<footer class="modal-actions">
  <button class="secondary-button" onclick={closeOverlays}>取消</button>
  <button class="primary-button" onclick={saveDeviceType}>{typeForm.originalLabel ? "保存修改" : "保存类型"}</button>
</footer>
