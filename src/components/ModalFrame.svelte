<script context="module" lang="ts">
  // 通用弹窗外壳，管理标题、关闭权限和焦点。
  let nextModalId = 0;
</script>

<script lang="ts">
  import AppIcon from "./AppIcon.svelte";
  import { Dialog } from "bits-ui";
  import { tick } from "svelte";
  import FeedbackAlert from "./FeedbackAlert.svelte";

  export let title: string;
  export let titleId = "app-modal-title";
  export let close: () => void;
  export let canClose = true;
  export let compact = false;
  export let returnFocusTarget: HTMLElement | null = null;

  let dialogElement: HTMLDivElement | null = null;
  let opener: Element | null = null;
  let menuOpener: HTMLElement | null = null;
  const modalId = `modal-${nextModalId++}`;

  function handleOpenAutoFocus(event: Event) {
    opener = document.activeElement;
    menuOpener = returnFocusTarget;
    const initialElement = dialogElement?.querySelector<HTMLElement>("[data-modal-autofocus]");
    if (initialElement) {
      event.preventDefault();
      initialElement.focus({ preventScroll: true });
    }
  }

  function handleEscapeKeydown(event: KeyboardEvent) {
    event.preventDefault();
    if (document.querySelector(`[data-modal-owner="${modalId}"][role="menu"]`)) return;
    requestClose();
  }

  function requestClose() {
    if (canClose) close();
  }

  function handleCloseAutoFocus(event: Event) {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"][data-state="open"]'))
      .filter(dialog => dialog !== dialogElement);
    const remainingDialog = dialogs[dialogs.length - 1];
    // Bits restores its captured opener; only allow it inside the remaining top layer.
    if (remainingDialog && (!opener?.isConnected || !remainingDialog.contains(opener))) {
      event.preventDefault();
    }
    if (menuOpener && !remainingDialog?.contains(opener)) {
      event.preventDefault();
      void tick().then(() => {
        if (!document.querySelector('[role="dialog"][data-state="open"], .action-popover') && menuOpener?.isConnected) {
          menuOpener.focus({ preventScroll: true });
        }
      });
    }
  }

  function allowOwnedEditingMenuFocus(event: FocusEvent) {
    const target = event.target;
    if (!(target instanceof Element) || !target.closest(`[data-modal-owner="${modalId}"]`)) return;
    const modals = document.querySelectorAll("[data-modal-id][data-state='open']");
    if (modals[modals.length - 1] !== dialogElement) return;
    event.stopImmediatePropagation();
  }
</script>

<svelte:document on:focusin|capture={allowOwnedEditingMenuFocus} />

<Dialog.Root open={true}>
  <Dialog.Overlay>
    {#snippet child({ props })}
      <div {...props} class="modal-backdrop">
        <Dialog.Content
          bind:ref={dialogElement}
          onOpenAutoFocus={handleOpenAutoFocus}
          onCloseAutoFocus={handleCloseAutoFocus}
          onEscapeKeydown={handleEscapeKeydown}
          interactOutsideBehavior="ignore"
        >
          {#snippet child({ props })}
            <div {...props} class="modal" class:compact data-modal-id={modalId} tabindex="-1">
              <header class="modal-header">
                <div class="modal-heading-copy">
                  <Dialog.Title id={titleId}>
                    {#snippet child({ props })}
                      <h2 {...props}>{title}</h2>
                    {/snippet}
                  </Dialog.Title>
                </div>
                <button class="icon-button" aria-label="关闭弹窗" type="button" disabled={!canClose} on:click={requestClose}>
                  <AppIcon name="x" size={20} />
                </button>
                <FeedbackAlert owner={modalId} />
              </header>
              <slot></slot>
            </div>
          {/snippet}
        </Dialog.Content>
      </div>
    {/snippet}
  </Dialog.Overlay>
</Dialog.Root>

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 40;
    display: grid;
    place-items: center;
    background: var(--overlay);
  }

  .modal {
    width: min(680px, calc(100vw - 48px));
    height: auto;
    min-height: 0;
    max-height: calc(100vh - 48px);
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 16px;
    background: var(--surface-elevated);
    box-shadow: var(--modal-shadow);
  }

  .modal.compact {
    width: min(520px, calc(100vw - 48px));
  }

  .modal.compact :global(.modal-actions) {
    flex-wrap: wrap;
  }

  .modal-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 14px var(--space-6);
    border-bottom: 1px solid var(--divider);
  }

  .modal-header h2 {
    margin: 0;
    color: var(--text-strong);
    font-size: var(--font-size-18);
    font-weight: var(--weight-semibold);
    line-height: var(--leading-title);
  }

  .modal-heading-copy {
    min-width: 0;
  }

  .modal:has(:global(.settings-layout)) {
    width: min(1000px, calc(100vw - 48px));
    height: min(760px, calc(100vh - 48px));
  }
</style>
