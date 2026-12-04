<script lang="ts">
  // 全局提示浮层，管理提示触发元素与鼠标、键盘下的显示时机。
  import { createRawSnippet, onMount, tick, untrack } from "svelte";
  import { Tooltip } from "bits-ui";
  import "../styles/global-tooltip.css";

  type TooltipTarget = { element: HTMLElement; id: string; text: string; side: "top" | "bottom" };

  let { enabled = true }: { enabled?: boolean } = $props();

  const tooltipSelector = "[data-tooltip], [data-value-tooltip]";
  const belowPreferredSelector = ".topbar, .pane-header, .list-toolbar, .detail-topline, .drawer-header, .generator-result, .modal-header";
  const tooltipId = $props.id();
  const tether = Tooltip.createTether<TooltipTarget>();
  let targets = $state.raw<TooltipTarget[]>([]);

  const adoptTrigger = createRawSnippet<[HTMLElement, Record<string, unknown>]>((getElement, getProps) => ({
    render: () => "<template></template>",
    setup: () => {
      const element = getElement();
      const originalId = element.getAttribute("id");
      const originalTrigger = element.getAttribute("data-tooltip-trigger");
      const listeners = new Map<string, EventListener>();
      const attachments = new Map<symbol, { attach: unknown; cleanup?: () => void }>();
      let assignedId: string | undefined;
      let descriptionId: string | undefined;

      function updateDescription(nextId?: string) {
        const descriptions = new Set((element.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean));
        if (descriptionId) descriptions.delete(descriptionId);
        if (nextId) descriptions.add(nextId);
        const next = [...descriptions].join(" ");
        if (next) element.setAttribute("aria-describedby", next);
        else element.removeAttribute("aria-describedby");
        descriptionId = nextId;
      }

      $effect(() => {
        const props = getProps();
        if (!originalId && !element.id) {
          assignedId = String(props.id);
          element.id = assignedId;
        }
        element.setAttribute("data-tooltip-trigger", "");
        updateDescription(props["aria-describedby"] as string | undefined);

        for (const [key, value] of Object.entries(props)) {
          if (!key.startsWith("on") || typeof value !== "function") continue;
          const eventName = key.slice(2);
          const listener = value as EventListener;
          if (listeners.get(eventName) === listener) continue;
          const previous = listeners.get(eventName);
          if (previous) element.removeEventListener(eventName, previous);
          element.addEventListener(eventName, listener);
          listeners.set(eventName, listener);
        }

        for (const key of Object.getOwnPropertySymbols(props)) {
          const attach = (props as Record<PropertyKey, unknown>)[key];
          if (typeof attach !== "function" || attachments.get(key)?.attach === attach) continue;
          attachments.get(key)?.cleanup?.();
          const cleanup = untrack(() => (attach as (target: HTMLElement) => void | (() => void))(element));
          attachments.set(key, { attach, cleanup: typeof cleanup === "function" ? cleanup : undefined });
        }
      });

      return () => {
        for (const [eventName, listener] of listeners) element.removeEventListener(eventName, listener);
        for (const attachment of attachments.values()) attachment.cleanup?.();
        updateDescription();
        if (originalTrigger === null) element.removeAttribute("data-tooltip-trigger");
        else element.setAttribute("data-tooltip-trigger", originalTrigger);
        if (assignedId && element.id === assignedId) element.removeAttribute("id");
      };
    },
  }));

  onMount(() => {
    let nextTargetId = 0;
    let knownTargets = new Map<HTMLElement, TooltipTarget>();
    const observedElements = new Set<HTMLElement>();
    const resizeObserver = new ResizeObserver(discoverTargets);
    const viewportTargets = new Set<HTMLElement>();
    let focusedRowFrame = 0;
    const visibleTargets = new Set<HTMLElement>();
    const viewportObserver = new IntersectionObserver(entries => {
      let changed = false;
      for (const entry of entries) {
        const element = entry.target as HTMLElement;
        if (!viewportTargets.has(element)) continue;
        if (entry.isIntersecting) {
          if (visibleTargets.has(element)) continue;
          visibleTargets.add(element);
        } else if (!visibleTargets.delete(element)) continue;
        changed = true;
      }
      if (changed) discoverTargets();
    });

    function isTruncated(element: HTMLElement) {
      return [element, ...element.querySelectorAll<HTMLElement>("*")].some(node => {
        const style = getComputedStyle(node);
        return node.clientWidth > 0 && node.clientHeight > 0
          && ((/hidden|clip/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 1)
            || (/hidden|clip/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1));
      });
    }

    function needsTooltip(element: HTMLElement) {
      if (!element.getClientRects().length || element.closest('[inert], [aria-hidden="true"]')) return false;
      if (element.hasAttribute("data-value-tooltip")) return isTruncated(element);
      if (element.matches(":disabled, [aria-disabled='true']")
        && element.dataset.tooltipReason === "true") return true;
      if (element.dataset.tooltipIcon === "true") return true;
      return !element.innerText.trim() || isTruncated(element);
    }

    function discoverTargets() {
      const nextTargets = new Map<HTMLElement, TooltipTarget>();
      const nextObserved = new Set<HTMLElement>();
      const nextViewportTargets = new Set<HTMLElement>();
      for (const element of document.querySelectorAll<HTMLElement>(tooltipSelector)) {
        // Device rows retain their full DOM and accessibility tree. Measure and
        // register tooltips only near the user, where their trigger can be used.
        if (element.hasAttribute("data-tooltip-viewport")) {
          nextViewportTargets.add(element);
          if (!viewportTargets.has(element)) viewportObserver.observe(element);
          if (!visibleTargets.has(element) && element !== document.activeElement) continue;
        }
        const text = (element.dataset.tooltip || element.dataset.valueTooltip || "").trim();
        for (const node of [element, ...element.querySelectorAll<HTMLElement>("*")]) {
          nextObserved.add(node);
          if (!observedElements.has(node)) resizeObserver.observe(node);
        }
        if (!text || !needsTooltip(element)) continue;
        const previous = knownTargets.get(element);
        const side = element.closest(belowPreferredSelector) ? "bottom" : "top";
        nextTargets.set(element, previous?.text === text && previous.side === side ? previous : {
          element,
          id: previous?.id ?? (element.id || `global-tooltip-${tooltipId}-${nextTargetId++}`),
          text,
          side,
        });
      }
      const next = [...nextTargets.values()];
      if (next.length !== targets.length || next.some((target, index) => target !== targets[index])) targets = next;
      knownTargets = nextTargets;
      for (const node of observedElements) {
        if (!nextObserved.has(node)) resizeObserver.unobserve(node);
      }
      observedElements.clear();
      for (const node of nextObserved) observedElements.add(node);
      for (const element of viewportTargets) {
        if (nextViewportTargets.has(element)) continue;
        viewportObserver.unobserve(element);
        visibleTargets.delete(element);
      }
      viewportTargets.clear();
      for (const element of nextViewportTargets) viewportTargets.add(element);
    }

    async function registerFocusedRow(event: FocusEvent) {
      const element = event.target;
      if (!enabled || !(element instanceof HTMLElement) || !element.hasAttribute("data-tooltip-viewport")
        || element.hasAttribute("data-tooltip-trigger") || !element.matches(":focus-visible")) return;
      // Tabbing can focus an offscreen row before the intersection callback.
      // Register it now and open after Bits has adopted the real element.
      discoverTargets();
      await tick();
      if (!viewportTargets.has(element) || document.activeElement !== element) return;
      cancelAnimationFrame(focusedRowFrame);
      focusedRowFrame = requestAnimationFrame(() => {
        // Native Tab scrolls the focused row into view before this frame.
        const target = knownTargets.get(element);
        if (enabled && document.activeElement === element && target) tether.open(target.id);
      });
    }

    function unregisterOffscreenRow(event: FocusEvent) {
      const element = event.target;
      if (!(element instanceof HTMLElement) || !viewportTargets.has(element) || visibleTargets.has(element)) return;
      // Focus may be repaired synchronously by a menu or dialog.
      queueMicrotask(() => {
        if (viewportTargets.has(element) && element !== document.activeElement) discoverTargets();
      });
    }

    discoverTargets();
    const observer = new MutationObserver(discoverTargets);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["data-tooltip", "data-value-tooltip", "data-tooltip-reason", "data-tooltip-icon", "class", "disabled", "aria-disabled"] });
    const closeTooltip = () => tether.close();
    document.addEventListener("focusin", registerFocusedRow);
    document.addEventListener("focusout", unregisterOffscreenRow);
    document.addEventListener("scroll", closeTooltip, true);
    window.addEventListener("resize", closeTooltip);
    window.addEventListener("blur", closeTooltip);

    return () => {
      observer.disconnect();
      resizeObserver.disconnect();
      viewportObserver.disconnect();
      viewportTargets.clear();
      cancelAnimationFrame(focusedRowFrame);
      document.removeEventListener("focusin", registerFocusedRow);
      document.removeEventListener("focusout", unregisterOffscreenRow);
      document.removeEventListener("scroll", closeTooltip, true);
      window.removeEventListener("resize", closeTooltip);
      window.removeEventListener("blur", closeTooltip);
    };
  });
</script>

{#if enabled}
  <Tooltip.Provider delayDuration={700} skipDelayDuration={0} disableHoverableContent ignoreNonKeyboardFocus>
    <Tooltip.Root {tether}>
      {#snippet children({ payload })}
        {#each targets as target (target.element)}
          <Tooltip.Trigger id={target.id} payload={target}>
            {#snippet child({ props })}
              {@render adoptTrigger(target.element, props)}
            {/snippet}
          </Tooltip.Trigger>
        {/each}
        <Tooltip.Portal>
          <Tooltip.Content class="global-tooltip" role="tooltip" side={payload?.side ?? "top"} sideOffset={4} collisionPadding={8} strategy="fixed">
            {payload?.text ?? ""}
            <Tooltip.Arrow class="global-tooltip-arrow" width={12} height={6} />
          </Tooltip.Content>
        </Tooltip.Portal>
      {/snippet}
    </Tooltip.Root>
  </Tooltip.Provider>
{/if}
