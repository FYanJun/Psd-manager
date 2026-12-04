<script lang="ts" generics="Key">
  // 批量目标选择器，提供候选浮层与已选标签的定位和移除入口。
  import IconSelector from "@tabler/icons-svelte/icons/selector";
  import IconX from "@tabler/icons-svelte/icons/x";
  import { Popover } from "bits-ui";
  import { tick, type Snippet } from "svelte";
  import { preferAvailableSide } from "../../lib/floating-side";

  export let chips: { id: string; label: string; target: Key }[];
  export let open = false;
  export let contentElement: HTMLDivElement | null = null;
  export let triggerLabel: string;
  export let pickerLabel: string;
  export let pickerClass = "";
  export let modalAutofocus = false;
  export let locate: (target: Key) => void;
  export let remove: (target: Key) => void;
  export let onOpenAutoFocus: ((event: Event) => void) | undefined = undefined;
  export let children: Snippet;

  let overflowDetailsOpen = false;
  let selectionElement: HTMLDivElement;
  let selectionControlWidth = 0;
  let chipMeasurementElement: HTMLDivElement;
  let chipMeasurementWidth = 0;
  let visibleChipCount = 1;
  let overflowLabelWidth = 32;
  let side: "top" | "bottom" = "bottom";

  $: if (!open) overflowDetailsOpen = false;
  $: visibleChips = chips.slice(0, visibleChipCount);
  $: hiddenChips = chips.slice(visibleChipCount);
  $: if (chips && selectionControlWidth && chipMeasurementWidth >= 0) void tick().then(updateChipLayout);

  function updateChipLayout() {
    if (!chipMeasurementElement || !selectionControlWidth) return;
    const widths = Array.from(chipMeasurementElement.querySelectorAll<HTMLElement>(".bulk-selection-measure-tag"), element => element.getBoundingClientRect().width);
    const summaryWidth = chipMeasurementElement.querySelector<HTMLElement>(".bulk-selection-measure-overflow")?.getBoundingClientRect().width ?? 32;
    const gap = 6;
    // Match the control's inline padding and reserve its arrow target.
    const availableWidth = Math.max(0, selectionControlWidth - 12 - 38);
    const totalWidth = widths.reduce((total, width, index) => total + width + (index ? gap : 0), 0);
    let nextCount = widths.length;
    if (totalWidth > availableWidth) {
      const chipWidth = Math.max(0, availableWidth - summaryWidth - gap);
      let usedWidth = 0;
      nextCount = 0;
      for (const width of widths) {
        const nextWidth = usedWidth + width + (nextCount ? gap : 0);
        if (nextWidth > chipWidth) break;
        usedWidth = nextWidth;
        nextCount += 1;
      }
      // Keep one recognizable, ellipsized chip even when its name is long.
      nextCount = Math.max(1, nextCount);
    }
    visibleChipCount = nextCount;
    overflowLabelWidth = Math.ceil(summaryWidth);
  }

  function locateChip(target: Key) {
    overflowDetailsOpen = false;
    open = true;
    locate(target);
  }

  async function removeChip(event: MouseEvent, target: Key) {
    const button = event.currentTarget as HTMLButtonElement;
    const details = button.closest<HTMLElement>(".bulk-overflow-details");
    const list = details ?? selectionElement;
    const buttons = Array.from(list.querySelectorAll<HTMLButtonElement>(".bulk-selection-remove"));
    const index = buttons.indexOf(button);
    const restoreFocus = button === document.activeElement;
    remove(target);
    await tick();
    updateChipLayout();
    await tick();
    if (restoreFocus) {
      const remaining = list.querySelectorAll<HTMLButtonElement>(".bulk-selection-remove");
      (remaining[Math.min(index, remaining.length - 1)] ?? details
        ?? selectionElement?.querySelector<HTMLElement>(".bulk-cascade-trigger"))?.focus({ preventScroll: true });
    }
  }
</script>

{#snippet chipButton(chip: (typeof chips)[number])}
  <span class="bulk-selection-tag">
    <button type="button" class="bulk-selection-locate" aria-label={`定位 ${chip.label}`}
      data-value-tooltip={chip.label} onclick={() => locateChip(chip.target)}>{chip.label}</button>
    <button type="button" class="bulk-selection-remove" aria-label={`移除 ${chip.label}`}
      onclick={event => removeChip(event, chip.target)}><IconX size={14} aria-hidden="true" /></button>
  </span>
{/snippet}

<Popover.Root bind:open>
  <div class="bulk-cascade-control" bind:this={selectionElement} bind:clientWidth={selectionControlWidth}
    use:preferAvailableSide={{ anchor: selectionElement, preferredHeight: 420, padding: 12, offset: 8, onSide: value => { side = value; } }}>
    <Popover.Trigger class={`bulk-cascade-trigger${chips.length ? " has-selection" : ""}`} aria-label={triggerLabel}
      data-modal-autofocus={modalAutofocus ? "" : undefined}>
      {#if chips.length === 0}<span>{triggerLabel}</span>{/if}
      <IconSelector size={18} aria-hidden="true" />
    </Popover.Trigger>
    {#if hiddenChips.length > 0}
      <button type="button" class="bulk-tags-overflow" aria-label={`显示其余 ${hiddenChips.length} 枚已选标签`}
        aria-expanded={open && overflowDetailsOpen} aria-haspopup="dialog"
        onclick={() => { overflowDetailsOpen = true; open = true; }}>+{hiddenChips.length}</button>
    {/if}
    {#if chips.length > 0}
      <div class="bulk-selection-tags" aria-label="已选目标标签" style:right={`${38 + (hiddenChips.length ? overflowLabelWidth + 6 : 0)}px`}>
        {#each visibleChips as chip (chip.id)}{@render chipButton(chip)}{/each}
      </div>
    {/if}
    <div class="bulk-selection-measure" aria-hidden="true" inert>
      <div class="bulk-selection-measure-content" bind:this={chipMeasurementElement} bind:clientWidth={chipMeasurementWidth}>
        {#each chips as chip (chip.id)}
          <span class="bulk-selection-measure-tag"><span class="bulk-selection-measure-label">{chip.label}</span><span class="bulk-selection-measure-remove"></span></span>
        {/each}
        <span class="bulk-selection-measure-overflow">+{chips.length}</span>
      </div>
    </div>
  </div>
  <Popover.Portal>
    <Popover.Content bind:ref={contentElement} role="dialog" aria-label={pickerLabel}
      class={`bulk-cascade-popover ${pickerClass}${overflowDetailsOpen ? " has-overflow-details" : ""}`}
      style={`--bulk-cascade-width: ${selectionControlWidth + 2}px`} {side} sideOffset={8}
      align="start" collisionPadding={12} strategy="fixed" customAnchor={selectionElement}
      onOpenAutoFocus={overflowDetailsOpen ? undefined : onOpenAutoFocus}>
      {#if overflowDetailsOpen}
        <section class="bulk-overflow-details" aria-label="其余已选标签" tabindex="-1">
          <strong>其余已选标签 · {hiddenChips.length} 枚</strong>
          <div class="bulk-overflow-list">
            {#each hiddenChips as chip (chip.id)}
              {@render chipButton(chip)}
            {:else}<p class="quiet-text">其余标签已全部移除或显示在选择框中。</p>{/each}
          </div>
        </section>
      {:else}
        {@render children()}
      {/if}
    </Popover.Content>
  </Popover.Portal>
</Popover.Root>
