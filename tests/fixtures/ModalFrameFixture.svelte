<script lang="ts">
  import ModalFrame from "../../src/components/ModalFrame.svelte";
  import EditableMenu from "../../src/components/EditableMenu.svelte";
  import type { PopoverPosition } from "../../src/lib/types";

  export let close: (layer: "root" | "nested" | "menu") => void;
  export let openRoot: () => void;
  export let openNested: () => void;
  export let rootOpen = false;
  export let nested = false;
  export let menuOpen = false;
  export let rootCanClose = true;

  let menuContext: HTMLInputElement | null = null;
  $: menuPosition = {
    top: 120,
    left: 120,
    contextElement: menuContext ?? undefined,
  } satisfies PopoverPosition;
</script>

<button id="open-root" type="button" on:click={openRoot}>入口</button>

{#if rootOpen}
  <ModalFrame title="主弹窗" titleId="root-title" canClose={rootCanClose} close={() => close("root")}>
    <section style="padding: 24px; overflow: auto">
      <input id="root-input" aria-label="主输入" data-modal-autofocus />
      <button id="open-nested" type="button" on:click={openNested}>打开嵌套弹窗</button>
      <input id="menu-context" bind:this={menuContext} aria-label="编辑菜单来源" value="fictional fixture" />
    </section>
  </ModalFrame>
{/if}

{#if nested}
  <ModalFrame title="嵌套弹窗" titleId="nested-title" close={() => close("nested")}>
    <section style="padding: 24px; overflow: auto">
      <input id="nested-input" aria-label="嵌套输入" data-modal-autofocus />
      <button id="nested-last" type="button">嵌套末尾操作</button>
    </section>
  </ModalFrame>
{/if}

{#if menuOpen && menuContext}
  <EditableMenu position={menuPosition} close={() => close("menu")}>
    <button id="edit-first" class="menu-item" type="button" role="menuitem">编辑动作一</button>
    <button class="menu-item" type="button" role="menuitem" disabled>禁用动作</button>
    <button id="edit-last" class="menu-item" type="button" role="menuitem">编辑动作二</button>
  </EditableMenu>
{/if}
