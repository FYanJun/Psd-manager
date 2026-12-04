<script lang="ts">
  // 设备类型编辑表单，提供名称、颜色和图标预设选择。
  import IconArrowBackUp from "@tabler/icons-svelte/icons/arrow-back-up";
  import IconCheck from "@tabler/icons-svelte/icons/check";
  import IconSearch from "@tabler/icons-svelte/icons/search";
  import IconSelector from "@tabler/icons-svelte/icons/selector";
  import { Popover, Select } from "bits-ui";
  import type { FormValidationFeedback } from "../../lib/form-validation";
  import ClearableInput from "../ClearableInput.svelte";
  import DeviceTypeIcon from "../DeviceTypeIcon.svelte";
  import { typeColorOptions } from "../../lib/constants";
  import { INPUT_LIMITS, sanitizeSingleLineTextInput } from "../../lib/input-validation";
  import { colorInputValue, typeColorClass, typeColorStyle } from "../../lib/color";
  import { selectableDeviceTypeIconPresets, getDefaultDeviceTypeIconText, getDeviceTypeIconPreset, type DeviceTypeIconPreset } from "../../lib/device-type-icon-presets";
  import type { TypeForm } from "../../lib/types";

  export let validationFeedback: FormValidationFeedback | null = null;
  export let typeForm: TypeForm;
  export let closeOverlays: () => void;
  export let saveDeviceType: () => void;

  const presetGroups = [...new Set(selectableDeviceTypeIconPresets.map(({ group }) => group))];
  const allGroups = "all";
  const presetGroupOptions = [
    { value: allGroups, label: "全部图标" },
    ...presetGroups.map(group => ({ value: group, label: group })),
  ];
  let presetOpen = false;
  let presetSearch = "";
  let presetGroup = allGroups;
  let presetInput: HTMLInputElement | null = null;
  let presetResults: HTMLDivElement | null = null;

  $: formFeedback = validationFeedback?.form === "type" ? validationFeedback : null;
  $: searchKey = presetSearch.toLowerCase().replace(/[\s-]/g, "");
  $: visibleGroups = presetGroups.filter(group => presetGroup === allGroups || presetGroup === group).map(group => ({
    group,
    presets: selectableDeviceTypeIconPresets.filter(option => option.group === group
      && [option.label, option.id, "aliases" in option ? option.aliases : ""]
        .some(term => term.toLowerCase().replace(/[\s-]/g, "").includes(searchKey))),
  })).filter(({ presets }) => presets.length > 0);
  $: currentIconLabel = getDeviceTypeIconPreset(typeForm.iconPreset)?.label ?? "默认文字";
  $: previewText = getDefaultDeviceTypeIconText(typeForm.label) || "类";

  function changePresetOpen(open: boolean) {
    presetOpen = open;
    if (!open) {
      presetSearch = "";
      presetGroup = allGroups;
    }
  }

  function choosePreset(preset?: DeviceTypeIconPreset) {
    typeForm.iconPreset = preset;
    changePresetOpen(false);
  }

  function focusPresetSearch(event: Event) {
    event.preventDefault();
    presetInput?.focus();
  }

  function focusFirstPreset(event: KeyboardEvent) {
    if (event.key !== "ArrowDown" || event.isComposing) return;
    const firstOption = presetResults?.querySelector("button");
    if (!firstOption) return;
    event.preventDefault();
    firstOption.focus();
  }

  function setCustomColor(event: Event) {
    typeForm.color = (event.currentTarget as HTMLInputElement).value;
  }
</script>

<div class="form-grid type-editor-layout">
  <div class="type-editor-icon">
    <Popover.Root bind:open={() => presetOpen, changePresetOpen}>
      <Popover.Trigger
        class="type-preview-trigger"
        aria-label={`更换图标（${currentIconLabel}）`}
        data-tooltip="更换图标"
        data-tooltip-icon="true"
      >
        <span class={`type-icon ${typeColorClass(typeForm.color)} type-preview-icon`} style={typeColorStyle(typeForm.color)} aria-hidden="true">
          <DeviceTypeIcon preset={typeForm.iconPreset} text={previewText} />
        </span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          class="type-icon-preset-popover"
          role="dialog"
          aria-label="选择图标"
          sideOffset={8}
          align="start"
          collisionPadding={8}
          strategy="fixed"
          onOpenAutoFocus={focusPresetSearch}
        >
          <div class="type-icon-preset-header">
            <h3>选择图标</h3>
            <button class="type-icon-preset-default" type="button" onclick={() => choosePreset()}>
              <IconArrowBackUp size={18} aria-hidden="true" />
              默认图标
            </button>
          </div>
          <div class="type-icon-preset-filters">
            <div class="type-icon-preset-search">
              <IconSearch size={18} aria-hidden="true" />
              <input bind:this={presetInput} bind:value={presetSearch} aria-label="搜索图标名称"
                placeholder="搜索图标名称" autocomplete="off" onkeydown={focusFirstPreset} />
            </div>
            <Select.Root type="single" bind:value={presetGroup} items={presetGroupOptions}>
              <Select.Trigger class="type-icon-preset-category" aria-label="图标分类">
                <span>{presetGroup === allGroups ? "全部图标" : presetGroup}</span>
                <IconSelector size={16} aria-hidden="true" />
              </Select.Trigger>
              <Select.Portal>
                <Select.Content class="type-icon-preset-category-options" align="end" sideOffset={8}
                  collisionPadding={8} strategy="fixed" aria-label="图标分类">
                  <Select.Viewport class="type-icon-preset-category-list">
                    {#each presetGroupOptions as { value, label } (value)}
                      <Select.Item class="type-icon-preset-category-option" {value} {label}>
                        {#snippet children({ selected })}
                          <span>{label}</span>
                          {#if selected}<IconCheck size={16} aria-hidden="true" />{/if}
                        {/snippet}
                      </Select.Item>
                    {/each}
                  </Select.Viewport>
                </Select.Content>
              </Select.Portal>
            </Select.Root>
          </div>
          <div class="type-icon-preset-results" bind:this={presetResults}>
            {#each visibleGroups as { group, presets } (group)}
              <section aria-label={group} class="type-icon-preset-group">
                <h4>{group} <span>（{presets.length}）</span></h4>
                <div class="type-icon-preset-grid">
                  {#each presets as option (option.id)}
                    <button
                      class={`type-icon-preset-option ${typeColorClass(typeForm.color)}`}
                      style={typeColorStyle(typeForm.color)}
                      type="button"
                      aria-label={option.label}
                      aria-pressed={typeForm.iconPreset === option.id}
                      data-tooltip={option.label}
                      onclick={() => choosePreset(option.id)}
                    >
                      <DeviceTypeIcon preset={option.id} text="" />
                    </button>
                  {/each}
                </div>
              </section>
            {:else}
              <p class="type-icon-preset-empty" role="status">没有匹配的图标</p>
            {/each}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  </div>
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
        <input type="color" aria-label="选择自定义颜色" value={colorInputValue(typeForm.color)} oninput={setCustomColor} />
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
