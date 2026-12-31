<script lang="ts">
  // 设备批量管理弹窗，维护各操作的筛选和选择草稿并发起确认。
  import AppIcon from "../AppIcon.svelte";
  import { Checkbox, Popover } from "bits-ui";
  import { tick } from "svelte";
  import ClearableInput from "../ClearableInput.svelte";
  import ModalFrame from "../ModalFrame.svelte";
  import TypePicker from "../TypePicker.svelte";
  import BulkOperationLayout from "./BulkOperationLayout.svelte";
  import BulkSelectionPicker from "./BulkSelectionPicker.svelte";
  import { bulkDeviceEditFields, formatDeviceIdentity, getDeviceNamesSharedAcrossTypes } from "../../lib/device-commands";
  import { INPUT_LIMITS, sanitizeSingleLineTextInput } from "../../lib/input-validation";
  import { filterDeviceTypeChoices, fuzzyContains, getDeviceMetadataSearchValues, normalizeSearchValue } from "../../lib/utils";
  import type { BulkDeviceEditField, DeviceTypeMeta, VaultItem } from "../../lib/types";

  export let deleteDevices: (uuids: string[]) => boolean;
  export let items: VaultItem[];
  export let deviceTypes: DeviceTypeMeta[];
  export let close: () => void;
  export let updateDevices: (uuids: string[], field: BulkDeviceEditField, value: string) => boolean;
  export let canClose = true;
  export let returnFocusTarget: HTMLElement | null = null;
  const deviceOperations = [
    { value: "location", label: bulkDeviceEditFields.location.tab },
    { value: "model", label: bulkDeviceEditFields.model.tab },
    { value: "delete-devices", label: "删除设备" },
  ] as const;
  type DeviceOperation = (typeof deviceOperations)[number]["value"];
  let operation: DeviceOperation = "location";
  const allTypes = "全部设备";
  const allTypesOption: DeviceTypeMeta = { uuid: "bulk-all-types", label: allTypes, iconText: "全", color: "" };

  function createSelectionDraft() {
    return { filterType: allTypes, typeSearch: "", search: "", onlySelected: false, selected: new Set<string>() };
  }

  let drafts: Record<DeviceOperation, ReturnType<typeof createSelectionDraft>> = {
    location: createSelectionDraft(),
    model: createSelectionDraft(),
    "delete-devices": createSelectionDraft(),
  };
  let typePickerOpen = false;
  let editDrafts: Record<BulkDeviceEditField, string> = { location: "", model: "" };
  let searchInput: HTMLInputElement | null = null;
  let selectionOpen = false;
  let selectionContent: HTMLDivElement | null = null;
  let locatedKey: string | null = null;

  $: draft = drafts[operation];
  $: typeOptions = [allTypesOption, ...deviceTypes.filter(type => type.label !== allTypes)];
  $: editField = operation === "delete-devices" ? null : operation;
  $: editDraft = editField === null ? null : editDrafts[editField];
  const noun = "设备";
  const unit = "台";
  $: query = normalizeSearchValue(draft.search);
  $: rows = items.map(item => {
    const search = [item.deviceName, item.deviceType, item.location, item.assetCode, item.ipAddress, item.notes,
      ...getDeviceMetadataSearchValues(item)];
    return { key: item.uuid, item, search: normalizeSearchValue(search.join(" ")) };
  });
  $: availableSelected = rows.filter(row => draft.selected.has(row.key));
  $: sharedNames = getDeviceNamesSharedAcrossTypes(items);
  $: selectionChips = availableSelected.map(({ key, item }) => ({
    id: key, label: sharedNames.has(item.deviceName) ? formatDeviceIdentity(item) : item.deviceName, target: key,
  }));
  $: matching = rows.filter(row => (draft.filterType === allTypes || row.item.deviceType === draft.filterType)
    && fuzzyContains(row.search, query));
  $: visible = draft.onlySelected ? availableSelected : matching;
  $: locatedDevice = rows.find(row => row.key === locatedKey && draft.selected.has(row.key));
  $: displayed = locatedDevice && !visible.includes(locatedDevice) ? [locatedDevice, ...visible] : visible;
  $: visibleKeys = visible.map(row => row.key);
  $: checkedCount = visible.filter(row => draft.selected.has(row.key)).length;
  $: canPreviewEdit = availableSelected.length > 0 && Boolean(editDraft?.trim());
  $: pruneMissingDevices(items);
  $: if (!selectionOpen) locatedKey = null;

  function pruneMissingDevices(currentItems: VaultItem[]) {
    const existingKeys = new Set(currentItems.map(item => item.uuid));
    for (const { value } of deviceOperations) {
      const current = drafts[value];
      const remaining = [...current.selected].filter(key => existingKeys.has(key));
      if (remaining.length !== current.selected.size) {
        drafts[value] = { ...current, selected: new Set(remaining) };
      }
    }
  }

  function selectOperation(next: DeviceOperation) {
    typePickerOpen = false;
    selectionOpen = false;
    operation = next;
  }

  function toggleTypePicker() {
    typePickerOpen = !typePickerOpen;
  }

  function selectKeys(keys: string[], checked: boolean) {
    const next = new Set(draft.selected);
    for (const key of keys) {
      if (checked) next.add(key);
      else next.delete(key);
    }
    draft.selected = next;
    if (!checked && (draft.onlySelected || locatedKey !== null)) {
      const focused = document.activeElement;
      void tick().then(() => {
        if (!focused?.isConnected || (focused instanceof HTMLButtonElement && focused.disabled)) searchInput?.focus();
      });
    }
  }

  function focusLocatedDevice() {
    const row = selectionContent?.querySelector<HTMLElement>("[data-located]");
    row?.scrollIntoView({ block: "nearest" });
    row?.focus({ preventScroll: true });
  }

  async function locateDevice(key: string) {
    locatedKey = key;
    await tick();
    focusLocatedDevice();
  }

  function focusPicker(event: Event) {
    if (!locatedKey) return;
    event.preventDefault();
    focusLocatedDevice();
  }

  function submitEdit(event: SubmitEvent) {
    event.preventDefault();
    if (!canPreviewEdit || !editField || !editDraft) return;
    updateDevices(availableSelected.map(row => row.key), editField, editDraft);
  }

  function requestDelete() {
    const keys = availableSelected.map(row => row.key);
    deleteDevices(keys);
  }
</script>

{#snippet selectCheckbox(keys: string[], count: number, label: string)}
  <Checkbox.Root class="bulk-management-checkbox-label" aria-label={label}
    disabled={keys.length === 0}
    checked={keys.length > 0 && count === keys.length}
    indeterminate={count > 0 && count < keys.length}
    onCheckedChange={value => selectKeys(keys, value)}>
    <span class="bulk-account-checkbox" data-state={count > 0 ? "checked" : "unchecked"} aria-hidden="true">
      {#if count > 0 && count === keys.length}<AppIcon name="check" size={14} />
      {:else if count > 0}<AppIcon name="minus" size={14} />{/if}
    </span>
    {label}
  </Checkbox.Root>
{/snippet}

{#snippet deviceResults()}
    <section class="device-results" aria-label={`${noun}结果`}>
      <div class="selection-header">
        {@render selectCheckbox(visibleKeys, checkedCount, draft.onlySelected ? "选择全部已选结果" : "全选当前结果")}
        <span>{draft.onlySelected ? "已选" : "匹配"} {visible.length} {unit}{noun}</span>
      </div>
      {#if displayed.length > 0}
        <ul>
          {#each displayed as row (row.key)}
            {@const checked = draft.selected.has(row.key)}
            {@const fieldValue = editField ? row.item[editField]?.trim() : undefined}
            {@const fieldId = `bulk-device-value-${row.key}`}
            <li>
              <Checkbox.Root class="bulk-management-checkbox-label device-row" {checked}
                data-located={row.key === locatedKey ? "" : undefined}
                aria-label={`选择${noun} ${row.item.deviceName} · ${row.item.deviceType}`}
                aria-describedby={fieldValue ? fieldId : undefined}
                onCheckedChange={value => selectKeys([row.key], value)}>
                <span class="bulk-account-checkbox" data-state={checked ? "checked" : "unchecked"} aria-hidden="true">
                  {#if checked}<AppIcon name="check" size={14} />{/if}
                </span>
                <span>
                  <strong>{row.item.deviceName}</strong>
                  <small>{row.item.deviceType}{#if fieldValue}<span aria-hidden="true">{" · "}</span><span id={fieldId}>{fieldValue}</span>{/if}</small>
                </span>
              </Checkbox.Root>
            </li>
          {/each}
        </ul>
      {:else}
        <p>{draft.onlySelected ? `尚未选择${noun}` : `没有符合条件的${noun}`}</p>
      {/if}
    </section>
{/snippet}

{#snippet deviceFields()}
  <div class="form-grid bulk-operation-form">
    <section class="bulk-filter-panel bulk-filter-pair wide-field" aria-label="筛选设备目标">
      <div class="form-control type-combo-field">
        <span>设备类型</span>
        <TypePicker selectedMeta={typeOptions.find(type => type.label === draft.filterType)}
          selectedValue={draft.filterType} options={filterDeviceTypeChoices(typeOptions, draft.typeSearch)}
          bind:search={draft.typeSearch} open={typePickerOpen} scope="bulk" optionsId="bulk-device-filter-types"
          ariaLabel="筛选设备类型" searchAriaLabel="搜索设备类型"
          toggle={toggleTypePicker} select={value => { draft.filterType = value; typePickerOpen = false; }} />
      </div>
      <div class="form-control">
        <span>操作目标</span>
        <BulkSelectionPicker bind:open={selectionOpen} bind:contentElement={selectionContent} chips={selectionChips}
          triggerLabel="选择设备" pickerLabel="批量选择设备" pickerClass="bulk-device-picker" align="end"
          modalAutofocus locate={locateDevice} remove={key => selectKeys([key], false)} onOpenAutoFocus={focusPicker}>
          <ClearableInput bind:value={draft.search} bind:inputRef={searchInput}
            ariaLabel="搜索设备" placeholder="搜索设备" maxlength={INPUT_LIMITS.connectionAddress}
            onValueChange={() => { locatedKey = null; }} />
          {@render deviceResults()}
          <div class="bulk-cascade-footer">
            <span>已选 {availableSelected.length} 台设备</span>
            <div class="bulk-selection-actions">
              <button type="button" class="compact-button" aria-pressed={draft.onlySelected}
                disabled={!draft.onlySelected && availableSelected.length === 0}
                on:click={() => draft.onlySelected = !draft.onlySelected}>仅看已选</button>
              <Popover.Close class="compact-button">完成选择</Popover.Close>
            </div>
          </div>
        </BulkSelectionPicker>
      </div>
    </section>
    <section class="bulk-selected wide-field" aria-label="已选设备">
      <div class="bulk-selected-head">
        <strong role="status" aria-atomic="true" tabindex="-1">已选 {availableSelected.length} 台设备</strong>
      </div>
    </section>
    {#if editField}
      {@const field = bulkDeviceEditFields[editField]}
      <form class="wide-field" id="bulk-device-edit" on:submit={submitEdit}>
        <label>
          <span>新{field.label}</span>
          <ClearableInput bind:value={editDrafts[editField]} ariaLabel={`新${field.label}`} maxlength={INPUT_LIMITS[editField]}
            transformValue={sanitizeSingleLineTextInput} />
        </label>
      </form>
    {/if}
  </div>
{/snippet}

<ModalFrame title="批量管理设备" compact {close} {canClose} {returnFocusTarget}>
  <BulkOperationLayout {operation} operations={deviceOperations} tabLabel="设备操作"
    onOperationChange={selectOperation} {close} {canClose} fields={deviceFields}>
    {#snippet action()}
    {#if editField === null}
      <button type="button" id="bulk-operation-action" class="danger-button" disabled={availableSelected.length === 0}
        on:click={requestDelete}>预览删除</button>
    {:else}
      <button type="submit" form="bulk-device-edit" id="bulk-operation-action" class="primary-button" disabled={!canPreviewEdit}>预览修改</button>
    {/if}
    {/snippet}
  </BulkOperationLayout>
</ModalFrame>

<style>
  :global(.bulk-cascade-popover.bulk-device-picker) {
    width: min(472px, calc(100vw - 96px));
  }

  :global(.bulk-cascade-popover.bulk-device-picker:not(.has-overflow-details)) {
    grid-template-rows: max-content minmax(0, 1fr) max-content;
  }
  .device-results {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    min-height: 0;
    overflow: hidden;
    border: 1px solid var(--divider);
    border-radius: var(--cascade-column-radius);
  }
  .selection-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    color: var(--text-secondary);
  }
  .device-results > .selection-header, .device-results p { padding: var(--space-2) var(--space-3); }
  ul { margin: 0; padding: 0; list-style: none; max-height: 250px; overflow: auto; }
  li { border-top: 1px solid var(--divider); }
  .device-results :global(.device-row) {
    width: 100%;
    min-height: var(--control-height-md);
    text-align: start;
    padding: var(--space-2) var(--space-3);
    overflow-wrap: anywhere;
    border-radius: 0;
  }
  .device-results :global(.device-row[data-state="checked"]), button[aria-pressed="true"] { background: var(--selected); }
  .device-results :global(.device-row .bulk-account-checkbox) { flex: 0 0 auto; }
  small { display: block; color: var(--text-secondary); }

  :global(.bulk-management-checkbox-label) {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    justify-self: start;
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    padding: var(--space-1);
    color: var(--text-strong);
  }

</style>
