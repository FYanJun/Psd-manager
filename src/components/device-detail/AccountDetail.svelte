<script lang="ts">
  // 账号详情区，展示密码强度、账号信息和可展开的密码历史。
  import IconClockDown from "@tabler/icons-svelte/icons/clock-down";
  import IconClockUp from "@tabler/icons-svelte/icons/clock-up";
  import IconChevronDown from "@tabler/icons-svelte/icons/chevron-down";
  import IconChevronRight from "@tabler/icons-svelte/icons/chevron-right";
  import IconClockHour3 from "@tabler/icons-svelte/icons/clock-hour-3";
  import IconCopy from "@tabler/icons-svelte/icons/copy";
  import IconEye from "@tabler/icons-svelte/icons/eye";
  import IconEyeOff from "@tabler/icons-svelte/icons/eye-off";
  import IconHistory from "@tabler/icons-svelte/icons/history";
  import type { DeviceAccount, PasswordHistory } from "../../lib/types";
  import type { DeviceDetailActions } from "../../lib/view-models";
  import { Collapsible, Tabs } from "bits-ui";

  export let passwordVisible = false;
  export let historyOpen = false;
  export let selectedAccount: DeviceAccount;
  export let sortedHistory: PasswordHistory[];
  export let historySortDesc: boolean;
  export let visibleHistoryIds: number[];
  export let passwordStrength: string;
  export let copyText: DeviceDetailActions["copyText"];
  export let maskPassword: DeviceDetailActions["maskPassword"];
  export let toggleHistoryPassword: DeviceDetailActions["toggleHistoryPassword"];
  export let requestRestoreHistoryPassword: DeviceDetailActions["requestRestoreHistoryPassword"];
  export let toggleHistorySort: DeviceDetailActions["toggleHistorySort"];

  function historyPasswordTooltip(element: HTMLElement, password: string | undefined) {
    let visiblePassword = password;
    let frame: number | null = null;
    function refresh() {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        if (visiblePassword && element.scrollWidth > element.clientWidth) {
          element.dataset.valueTooltip = visiblePassword;
        } else {
          delete element.dataset.valueTooltip;
        }
      });
    }
    const observer = new ResizeObserver(refresh);
    observer.observe(element);
    refresh();
    return {
      update(password: string | undefined) {
        visiblePassword = password;
        delete element.dataset.valueTooltip;
        refresh();
      },
      destroy() {
        observer.disconnect();
        if (frame !== null) cancelAnimationFrame(frame);
        delete element.dataset.valueTooltip;
      },
    };
  }
</script>

{#if selectedAccount.id}
  <Tabs.Content value={String(selectedAccount.id)} class="field-group" id="selected-account-detail" aria-label="当前账号详情">

    <div class="field-row">
      <div>
        <span class="field-label">用户名</span>
        <p data-value-tooltip={selectedAccount.username}>{selectedAccount.username}</p>
      </div>
      <button class="icon-button inline" aria-label="复制用户名" data-tooltip="复制用户名" on:click={() => copyText(selectedAccount.username, "用户名")}>
        <IconCopy size={18} aria-hidden="true" />
      </button>
    </div>
    <div class="field-row">
      <div>
        <span class="field-label">密码</span>
        <div role="textbox" aria-readonly="true" aria-multiline="true" class="password-value" class:revealed={passwordVisible && Boolean(selectedAccount.password)} class:empty={!selectedAccount.password} tabindex={passwordVisible && selectedAccount.password ? 0 : undefined} aria-label={passwordVisible && selectedAccount.password ? "已显示的当前密码" : "当前密码"}>{selectedAccount.password ? (passwordVisible ? selectedAccount.password : "••••••••••") : "未设置密码"}</div>
      </div>
      {#if selectedAccount.password}
        <div class="field-tools">
          <span class={`strength ${passwordStrength === "较弱" ? "weak" : ""}`}>{passwordStrength}</span>
          <button class="icon-button inline" aria-label={passwordVisible ? "隐藏密码" : "显示密码"} data-tooltip={passwordVisible ? "隐藏密码" : "显示密码"} on:click={() => (passwordVisible = !passwordVisible)}>
            {#if passwordVisible}
              <IconEyeOff size={18} aria-hidden="true" />
            {:else}
              <IconEye size={18} aria-hidden="true" />
            {/if}
          </button>
          <button class="icon-button inline" aria-label="复制密码" data-tooltip="复制密码" on:click={() => copyText(selectedAccount.password, "密码")}>
            <IconCopy size={18} aria-hidden="true" />
          </button>
        </div>
      {/if}
    </div>
    {#if selectedAccount.notes}
      <div class="field-row">
        <div>
          <span class="field-label">备注</span>
          <p class="notes-value">{selectedAccount.notes}</p>
        </div>
      </div>
    {/if}
  </Tabs.Content>

  <Collapsible.Root bind:open={historyOpen} style="display: contents">
    <Collapsible.Trigger class="meta-row">
      {#if historyOpen}
        <IconChevronDown size={19} aria-hidden="true" />
      {:else}
        <IconChevronRight size={19} aria-hidden="true" />
      {/if}
      <IconClockHour3 size={18} aria-hidden="true" />
      <span class="history-toggle-copy"><strong>密码历史 · {selectedAccount.history.length} 条</strong><span>最后编辑 {selectedAccount.updatedAt}</span></span>
    </Collapsible.Trigger>

    <Collapsible.Content>
      {#snippet child({ props, open })}
        <section {...props} class="history-section">
          {#if open}
            <div class="panel-heading history-heading">
              <IconClockHour3 size={19} aria-hidden="true" />
              <h2>密码历史</h2>
              {#if selectedAccount.history.length > 1}
                <button
                  class="icon-button inline history-sort-action"
                  aria-label={historySortDesc ? "按最早记录排序" : "按最新记录排序"}
                  data-tooltip={historySortDesc ? "按最早记录排序" : "按最新记录排序"}
                  on:click={() => toggleHistorySort()}
                >
                  {#if historySortDesc}
                    <IconClockUp size={17} aria-hidden="true" />
                  {:else}
                    <IconClockDown size={17} aria-hidden="true" />
                  {/if}
                </button>
              {/if}
            </div>
            {#if selectedAccount.history.length === 0}
              <p class="quiet-text">暂无旧密码记录</p>
            {:else}
              {#each sortedHistory as history}
                {@const passwordsLabel = history.newPassword ? "新旧密码" : "旧密码"}
                {@const visibilityLabel = visibleHistoryIds.includes(history.id) ? `隐藏${passwordsLabel}` : `显示${passwordsLabel}`}
                <div class="history-row">
                  <div>
                    <div class="history-password-pair">
                      <span>旧密码</span>
                      <strong class:masked={!visibleHistoryIds.includes(history.id)} use:historyPasswordTooltip={visibleHistoryIds.includes(history.id) ? history.password : undefined}>
                        {visibleHistoryIds.includes(history.id) ? history.password : maskPassword(history.password)}
                      </strong>
                      {#if history.newPassword}
                        <span>新密码</span>
                        <strong class:masked={!visibleHistoryIds.includes(history.id)} use:historyPasswordTooltip={visibleHistoryIds.includes(history.id) ? history.newPassword : undefined}>
                          {visibleHistoryIds.includes(history.id) ? history.newPassword : maskPassword(history.newPassword)}
                        </strong>
                      {/if}
                    </div>
                    <span>{history.reason}</span>
                  </div>
                  <div class="history-actions">
                    <button class="icon-button inline" aria-label={visibilityLabel} data-tooltip={visibilityLabel} on:click={() => toggleHistoryPassword(history.id)}>
                      {#if visibleHistoryIds.includes(history.id)}
                        <IconEyeOff size={17} aria-hidden="true" />
                      {:else}
                        <IconEye size={17} aria-hidden="true" />
                      {/if}
                    </button>
                    <button
                      class="icon-button inline"
                      aria-label={history.password ? "复制旧密码" : "该历史没有密码"}
                      data-tooltip={history.password ? "复制旧密码" : "该历史没有密码"}
                      disabled={!history.password}
                      on:click={() => copyText(history.password, "旧密码")}
                    >
                      <IconCopy size={17} aria-hidden="true" />
                    </button>
                    <button class="icon-button inline" aria-label="恢复为此密码" data-tooltip="恢复为此密码" on:click={() => requestRestoreHistoryPassword(history)}>
                      <IconHistory size={17} aria-hidden="true" />
                    </button>
                  </div>
                  <time>{history.changedAt}</time>
                </div>
              {/each}
            {/if}
          {/if}
        </section>
      {/snippet}
    </Collapsible.Content>
  </Collapsible.Root>
{/if}
