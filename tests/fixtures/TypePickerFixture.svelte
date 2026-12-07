<script lang="ts">
  import { flushSync } from "svelte";
  import TypePicker from "../../src/components/TypePicker.svelte";
  import ModalFrame from "../../src/components/ModalFrame.svelte";
  import type { DeviceTypeMeta, TypePickerScope } from "../../src/lib/types";

  export let options: Array<DeviceTypeMeta & { count?: number }> = [];
  export let selectedValue = "服务器";
  export let search = "";
  export let open = false;
  export let scope: TypePickerScope = "device";
  export let optionsId = "device-type-options";
  export let showCount = false;
  export let acceptChanges = true;
  export let flushSelection = false;
  export let onToggle: (scope: TypePickerScope) => void;
  export let onSelect: (value: string) => void;
  export let close: () => void;

  $: filteredOptions = options.filter(option => option.label.includes(search));
  $: selectedMeta = options.find(option => option.label === selectedValue);

  function togglePicker(nextScope: TypePickerScope) {
    open = !open;
    onToggle(nextScope);
  }

  function selectType(value: string) {
    onSelect(value);
    const applySelection = () => {
      if (acceptChanges) selectedValue = value;
      search = "";
      open = false;
    };
    if (flushSelection) flushSync(applySelection);
    else applySelection();
  }
</script>

<ModalFrame title="类型候选回归" {close}>
  <section class="form-grid" style="padding:24px; overflow:auto; grid-template-columns:minmax(0, 1fr)">
    <TypePicker
      {selectedMeta}
      {selectedValue}
      options={filteredOptions}
      bind:search
      {open}
      {scope}
      {optionsId}
      {showCount}
      toggle={togglePicker}
      select={selectType}
    />
    <button id="after-picker" type="button">后续操作</button>
    <output id="picker-search">{search}</output>
  </section>
</ModalFrame>
