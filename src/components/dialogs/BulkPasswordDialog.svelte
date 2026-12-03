<script lang="ts">
  import { tick } from "svelte";
  import IconCheck from "@tabler/icons-svelte/icons/check";
  import IconChevronRight from "@tabler/icons-svelte/icons/chevron-right";
  import IconSelector from "@tabler/icons-svelte/icons/selector";
  import IconMinus from "@tabler/icons-svelte/icons/minus";
  import IconWand from "@tabler/icons-svelte/icons/wand";
  import { Checkbox, Popover } from "bits-ui";
  import ClearableInput from "../ClearableInput.svelte";
  import TypePicker from "../TypePicker.svelte";
  import BulkOperationLayout from "./BulkOperationLayout.svelte";
  import BulkSelectionPicker from "./BulkSelectionPicker.svelte";
  import { formatDeviceIdentity, getBulkPasswordMatchKey, getDeviceNamesSharedAcrossTypes } from "../../lib/device-commands";
  import { fuzzyContains, getDeviceMetadataSearchValues, normalizeSearchValue } from "../../lib/utils";
  import { INPUT_LIMITS, sanitizeSingleLineTextInput } from "../../lib/input-validation";
  import type { BulkPasswordForm, BulkPasswordMatch, TypePickerScope } from "../../lib/types";
  import { createBulkAccountFields, type BulkAccountOperation, type BulkPasswordDialogActions, type BulkPasswordDialogView, type BulkPasswordMode } from "../../lib/view-models";

  export let bulkPasswordForm: BulkPasswordForm;
  export let selectOperation: ((mode: BulkPasswordMode) => void) | undefined = undefined;
  export let operation: BulkPasswordMode = "bulk-password";
  export let previewAccountOperation: (operation: BulkAccountOperation, tag: string) => void = () => {};
  export let bulkAccountFields = createBulkAccountFields();
  export let openTypePicker: TypePickerScope | null = null;
  export let bulkTypeSearch = "";
  export let bulkUsernameSearch = "";
  export let view: BulkPasswordDialogView;
  export let actions: BulkPasswordDialogActions;
  export let canClose = true;

  let cascadeOpen = false;
  let cascadeElement: HTMLDivElement | null = null;
  type CascadeGroup = { key: string; label: string; matches: BulkPasswordMatch[] };

  function makeCascadeGroups(matches: BulkPasswordMatch[], mode: "device" | "username", search: string, sharedNames: Set<string>) {
    const groups = new Map<string, CascadeGroup>();
    const query = normalizeSearchValue(search);
    for (const match of matches) {
      const label = mode === "device" ? deviceLabel(match, sharedNames) : match.username.trim() || "未填写用户名";
      const key = mode === "device" ? `device:${match.itemUuid}` : `username:${match.username.trim()}`;
      const searchValues = [match.deviceName, match.username, match.ipAddress, match.deviceType, ...getDeviceMetadataSearchValues(match)];
      if (!fuzzyContains(normalizeSearchValue(searchValues.join(" ")), query)) continue;
      const group = groups.get(key);
      if (group) group.matches.push(match);
      else groups.set(key, { key, label, matches: [match] });
    }
    return Array.from(groups.values());
  }

  function selectedCount(matches: BulkPasswordMatch[], selected: Set<string>) {
    return matches.filter(match => selected.has(getBulkPasswordMatchKey(match))).length;
  }

  function deviceCountLabel(matches: BulkPasswordMatch[], selected: Set<string>) {
    const devices = new Set<string>();
    const selectedDevices = new Set<string>();
    for (const match of matches) {
      devices.add(match.itemUuid);
      if (selected.has(getBulkPasswordMatchKey(match))) selectedDevices.add(match.itemUuid);
    }
    return `${selectedDevices.size} / ${devices.size} 台设备`;
  }

  $: cascadeMatches = view.bulkPasswordAllMatches.filter(match => bulkPasswordForm.deviceType === "全部设备" || match.deviceType === bulkPasswordForm.deviceType);
  $: sharedNames = getDeviceNamesSharedAcrossTypes(view.bulkPasswordAllMatches);
  $: cascadeGroups = makeCascadeGroups(cascadeMatches, bulkAccountFields.cascadeMode, bulkUsernameSearch, sharedNames);

  function deviceLabel(match: BulkPasswordMatch, shared: Set<string>) {
    return shared.has(match.deviceName) ? formatDeviceIdentity(match) : match.deviceName;
  }
  $: visibleCascadeMatches = cascadeGroups.flatMap(group => group.matches);

  $: activeCascadeGroup = cascadeGroups.find(group => group.key === bulkAccountFields.expandedGroupKey) ?? cascadeGroups[0];
  const accountOperations = [
    { value: "bulk-password", label: "修改密码" },
    { value: "account-tag", label: "整理标签" },
    { value: "delete-accounts", label: "删除账号" },
  ] as const;

  function changeOperation(next: BulkPasswordMode) {
    cascadeOpen = false;
    selectOperation?.(next);
  }
  $: cascadeLabel = operation === "bulk-password" ? "级联选择改密目标" : operation === "account-tag" ? "级联选择整理标签目标" : "级联选择删除目标";
  $: targetListLabel = operation === "bulk-password" ? "已选改密目标" : "已选账号";
  $: canPreviewTag = view.bulkPasswordSelectedMatches.length > 0 && Boolean(bulkAccountFields.accountTag.trim());

  function submitAccountOperation(event: SubmitEvent) {
    event.preventDefault();
    if (canPreviewTag) previewAccountOperation("account-tag", bulkAccountFields.accountTag.trim());
  }

  let locateRevision = 0;
  // Snapshot the order on navigation, not on each checkbox change.
  $: leafOrderContext = JSON.stringify([cascadeOpen, bulkAccountFields.cascadeMode, activeCascadeGroup?.key,
    activeCascadeGroup?.matches.map(getBulkPasswordMatchKey), locateRevision]);
  $: orderedCascadeMatches = orderCascadeMatches(leafOrderContext);

  function orderCascadeMatches(_context: string) {
    return [...(activeCascadeGroup?.matches ?? [])].sort((a, b) =>
      Number(actions.isBulkPasswordMatchSelected(a)) - Number(actions.isBulkPasswordMatchSelected(b)));
  }

  function resetFilters() {
    bulkUsernameSearch = "";
    bulkAccountFields.expandedGroupKey = "";
    actions.clearBulkPasswordFilters();
  }

  async function locateSelection(keys: string[]) {
    const match = view.bulkPasswordSelectedMatches.find(candidate => keys.includes(getBulkPasswordMatchKey(candidate)));
    if (!match) return;
    resetFilters();
    bulkAccountFields.cascadeMode = "device";
    bulkAccountFields.expandedGroupKey = `device:${match.itemUuid}`;
    locateRevision += 1;
    await tick();
    const groupButton = cascadeElement?.querySelector<HTMLButtonElement>(".bulk-cascade-group.active .bulk-cascade-expand");
    groupButton?.scrollIntoView({ block: "nearest" });
    groupButton?.focus({ preventScroll: true });
    cascadeElement?.querySelector(".bulk-cascade-account-list")?.scrollTo({ top: 0 });
  }

  $: selectedMatchKeys = new Set(view.bulkPasswordSelectedMatches.map(getBulkPasswordMatchKey));
  $: selectedDevices = new Set(view.bulkPasswordSelectedMatches.map(match => match.itemUuid));
  $: selectionChips = makeSelectionChips(view.bulkPasswordSelectedMatches, view.bulkPasswordAllMatches, sharedNames);
  function makeSelectionChips(matches: BulkPasswordMatch[], allMatches: BulkPasswordMatch[], shared: Set<string>) {
    const groups = new Map<string, BulkPasswordMatch[]>();
    for (const match of matches) groups.set(match.itemUuid, [...(groups.get(match.itemUuid) ?? []), match]);
    return Array.from(groups, ([itemUuid, group]) => {
      // Device totals are supplied separately from the currently filtered result.
      const total = allMatches.filter(match => match.itemUuid === itemUuid).length;
      return { id: itemUuid, label: `${deviceLabel(group[0], shared)} ｜ ${total === group.length ? "全部" : `${group.length}/${total}`}`, target: group.map(getBulkPasswordMatchKey) };
    });
  }
</script>

{#snippet accountFields()}
<div class="form-grid bulk-operation-form bulk-password-form">
  <section class="bulk-filter-panel wide-field" aria-label={operation === "bulk-password" ? "筛选改密目标" : "筛选账号目标"}>
    <div class="form-control type-combo-field">
      <span>设备类型</span>
      <TypePicker selectedMeta={view.selectedBulkTypeMeta} selectedValue={bulkPasswordForm.deviceType}
        options={view.filteredBulkTypeRows} bind:search={bulkTypeSearch} open={openTypePicker === "bulk"}
        scope="bulk" optionsId="bulk-type-options" ariaLabel={operation === "bulk-password" ? "批量改密设备类型" : "筛选设备类型"}
        searchAriaLabel={operation === "bulk-password" ? "搜索批量改密设备类型" : "搜索设备类型"} showCount={true}
        toggle={actions.toggleTypePicker} select={actions.setBulkPasswordDeviceType} />
    </div>
    <div class="form-control bulk-cascade-field">
      <span>操作目标</span>
      <BulkSelectionPicker bind:open={cascadeOpen} bind:contentElement={cascadeElement}
        chips={selectionChips} triggerLabel="选择设备或账号" pickerLabel={cascadeLabel}
        locate={locateSelection} remove={actions.removeBulkPasswordSelection}>
          <div class="bulk-cascade-modes" role="group" aria-label="选择方式">
            <button type="button" aria-pressed={bulkAccountFields.cascadeMode === "device"} on:click={() => { bulkAccountFields.cascadeMode = "device"; bulkAccountFields.expandedGroupKey = ""; }}>按设备选</button>
            <button type="button" aria-pressed={bulkAccountFields.cascadeMode === "username"} on:click={() => { bulkAccountFields.cascadeMode = "username"; bulkAccountFields.expandedGroupKey = ""; }}>按账号选</button>
          </div>
          <ClearableInput bind:value={bulkUsernameSearch} ariaLabel="搜索设备或账号" placeholder="搜索设备、账号或连接地址" maxlength={INPUT_LIMITS.connectionAddress} />
          {@const visibleCount = selectedCount(visibleCascadeMatches, selectedMatchKeys)}
          <div class="bulk-cascade-columns">
            <div class="bulk-cascade-groups" aria-label={bulkAccountFields.cascadeMode === "device" ? "设备分组" : "账号分组"}>
              <Checkbox.Root class="bulk-cascade-leaf bulk-cascade-select-all"
                disabled={visibleCascadeMatches.length === 0}
                checked={visibleCascadeMatches.length > 0 && visibleCount === visibleCascadeMatches.length}
                indeterminate={visibleCount > 0 && visibleCount < visibleCascadeMatches.length}
                onCheckedChange={(checked) => actions.setBulkPasswordMatchesSelected(visibleCascadeMatches, checked)}>
                <span class="bulk-account-checkbox" data-state={visibleCount > 0 ? "checked" : "unchecked"} aria-hidden="true">{#if visibleCount === visibleCascadeMatches.length && visibleCount > 0}<IconCheck size={14} aria-hidden="true" />{:else if visibleCount > 0}<IconMinus size={14} aria-hidden="true" />{/if}</span>
                <span>全选当前结果</span>
              </Checkbox.Root>
              <div class="bulk-cascade-group-list">
              {#each cascadeGroups as group (group.key)}
                {@const count = selectedCount(group.matches, selectedMatchKeys)}
                {@const groupCountLabel = bulkAccountFields.cascadeMode === "device"
                  ? `${count} / ${group.matches.length} 个账号`
                  : deviceCountLabel(group.matches, selectedMatchKeys)}
                <div class="bulk-cascade-group" class:active={activeCascadeGroup?.key === group.key}>
                  <Checkbox.Root class="bulk-cascade-checkbox" aria-label={`选择分组 ${group.label}`}
                    checked={count === group.matches.length} indeterminate={count > 0 && count < group.matches.length}
                    onCheckedChange={(checked) => actions.setBulkPasswordMatchesSelected(group.matches, checked)}>
                    {#if count === group.matches.length}<IconCheck size={14} aria-hidden="true" />{:else if count > 0}<IconMinus size={14} aria-hidden="true" />{/if}
                  </Checkbox.Root>
                  <button type="button" class="bulk-cascade-expand" aria-label={`展开分组 ${group.label}`}
                    aria-expanded={activeCascadeGroup?.key === group.key} aria-controls="bulk-cascade-leaves"
                    on:click={() => { bulkAccountFields.expandedGroupKey = group.key; }}>
                    <span>{group.label}<small>{groupCountLabel}</small></span><IconChevronRight size={16} aria-hidden="true" />
                  </button>
                </div>
              {:else}<p class="quiet-text">没有符合条件的设备或账号</p>{/each}
              </div>
            </div>
            <div class="bulk-cascade-leaves" id="bulk-cascade-leaves" role="group" aria-label={bulkAccountFields.cascadeMode === "device" ? "分组账号" : "分组设备"}>
              {#if activeCascadeGroup}
                {@const groupCount = selectedCount(activeCascadeGroup.matches, selectedMatchKeys)}
                <div class="bulk-cascade-column-head">
                <strong class="bulk-cascade-title">{activeCascadeGroup.label}</strong>
                <Checkbox.Root class="bulk-cascade-leaf bulk-cascade-select-all"
                  checked={groupCount === activeCascadeGroup.matches.length}
                  indeterminate={groupCount > 0 && groupCount < activeCascadeGroup.matches.length}
                  onCheckedChange={(checked) => actions.setBulkPasswordMatchesSelected(activeCascadeGroup.matches, checked)}>
                  <span class="bulk-account-checkbox" data-state={groupCount > 0 ? "checked" : "unchecked"} aria-hidden="true">{#if groupCount === activeCascadeGroup.matches.length}<IconCheck size={14} aria-hidden="true" />{:else if groupCount > 0}<IconMinus size={14} aria-hidden="true" />{/if}</span>
                  <span>全选本组</span>
                </Checkbox.Root>
                </div>
                <div class="bulk-cascade-account-list">
                {#each orderedCascadeMatches as match (getBulkPasswordMatchKey(match))}
                  <Checkbox.Root class="bulk-cascade-leaf" aria-label={`级联选择 ${deviceLabel(match, sharedNames)} 的 ${match.username || "未填写用户名"}`}
                    checked={selectedMatchKeys.has(getBulkPasswordMatchKey(match))}
                    onCheckedChange={(checked) => actions.setBulkPasswordMatchesSelected([match], checked)}>
                    <span class="bulk-account-checkbox" data-state={selectedMatchKeys.has(getBulkPasswordMatchKey(match)) ? "checked" : "unchecked"} aria-hidden="true">{#if selectedMatchKeys.has(getBulkPasswordMatchKey(match))}<IconCheck size={14} aria-hidden="true" />{/if}</span>
                    <span>{bulkAccountFields.cascadeMode === "device" ? match.username || "未填写用户名" : deviceLabel(match, sharedNames)}{#if bulkAccountFields.cascadeMode === "username" && (match.ipAddress || !sharedNames.has(match.deviceName))}<small>{match.ipAddress || match.deviceType}</small>{/if}</span>
                  </Checkbox.Root>
                {/each}
                </div>
              {/if}
            </div>
          </div>
          <div class="bulk-cascade-footer"><span>已选 {view.bulkPasswordSelectedMatches.length} 个账号</span><div class="bulk-selection-actions"><button type="button" class="compact-button" on:click={resetFilters}>重置筛选</button><Popover.Close class="compact-button">完成选择</Popover.Close></div></div>
      </BulkSelectionPicker>
    </div>
  </section>

  <section class="bulk-selected wide-field" aria-label={targetListLabel}>
    <div class="bulk-selected-head">
      <strong role="status" aria-live="polite" aria-atomic="true" tabindex="-1">已选 {view.bulkPasswordSelectedMatches.length} 个账号 · {selectedDevices.size} 台设备</strong>
      <div class="bulk-selection-actions">
        <button type="button" class="compact-button" disabled={view.bulkPasswordSelectedMatches.length === 0} on:click={actions.clearBulkPasswordMatches}>清空已选</button>
      </div>
    </div>
  </section>

  {#if operation === "bulk-password"}
    <div class="bulk-password-controls wide-field">
      <label><span>新密码</span><ClearableInput bind:value={bulkPasswordForm.password} type="password" modalAutofocus={true} ariaLabel="批量改密新密码" validateAccountPassword={true} revealResetToken={view.revealResetToken} /></label>
      <label><span>更新原因</span><ClearableInput bind:value={bulkPasswordForm.reason} ariaLabel="批量改密更新原因" maxlength={INPUT_LIMITS.passwordReason} transformValue={sanitizeSingleLineTextInput} /></label>
      <button type="button" class="secondary-button random-password-button" on:click={() => actions.openGeneratorPanel("bulk-password")}><IconWand size={18} aria-hidden="true" /><span>使用随机密码</span></button>
    </div>
  {:else if operation === "account-tag"}
    <form class="wide-field" id="bulk-account-operation" on:submit={submitAccountOperation}>
      <label><span>新账号标签</span><ClearableInput bind:value={bulkAccountFields.accountTag} ariaLabel="新账号标签" maxlength={INPUT_LIMITS.accountTag} transformValue={sanitizeSingleLineTextInput} /></label>
    </form>
  {/if}
</div>
{/snippet}

<BulkOperationLayout {operation} operations={accountOperations} tabLabel="账号操作"
  onOperationChange={selectOperation ? changeOperation : undefined} close={actions.closeOverlays} {canClose} fields={accountFields}>
  {#snippet action()}
  {#if operation === "bulk-password"}
    <button type="button" id="bulk-password-action" class="primary-button" disabled={!bulkPasswordForm.password || view.bulkPasswordSelectedMatches.length === 0} on:click={actions.saveBulkPasswordUpdate}>确认更新</button>
  {:else if operation === "account-tag"}
    <button type="submit" form="bulk-account-operation" id="bulk-password-action" class="primary-button" disabled={!canPreviewTag}>预览修改</button>
  {:else if operation === "delete-accounts"}
    <button type="button" id="bulk-password-action" class="danger-button" disabled={!view.bulkPasswordSelectedMatches.length} on:click={() => previewAccountOperation("delete-accounts", "")}>预览删除</button>
  {/if}
  {/snippet}
</BulkOperationLayout>
