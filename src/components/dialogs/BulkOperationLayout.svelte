<script lang="ts" generics="Operation extends string">
  // 批量操作布局，复用操作页签、表单区域和底部操作按钮。
  import { Tabs } from "bits-ui";
  import type { Snippet } from "svelte";

  let { operation, operations, onOperationChange, tabLabel, close, canClose = true, fields, action }: {
    operation: Operation;
    operations: readonly { value: Operation; label: string }[];
    onOperationChange?: (operation: Operation) => void;
    tabLabel: string;
    close: () => void;
    canClose?: boolean;
    fields: Snippet;
    action: Snippet;
  } = $props();
</script>

{#if onOperationChange}
  <Tabs.Root class="bulk-operation-tabs" activationMode="manual" value={operation}
    onValueChange={value => {
      const next = operations.find(option => option.value === value);
      if (next) onOperationChange?.(next.value);
    }}>
    <Tabs.List class="bulk-operation-tablist" aria-label={tabLabel}>
      {#each operations as option (option.value)}
        <Tabs.Trigger value={option.value}>{option.label}</Tabs.Trigger>
      {/each}
    </Tabs.List>
    {#each operations as option (option.value)}
      <Tabs.Content value={option.value} tabindex={-1}>
        {#if operation === option.value}{@render fields()}{/if}
      </Tabs.Content>
    {/each}
  </Tabs.Root>
{:else}
  {@render fields()}
{/if}

<footer class="modal-actions">
  <button type="button" class="secondary-button" disabled={!canClose} onclick={close}>取消</button>
  {@render action()}
</footer>
