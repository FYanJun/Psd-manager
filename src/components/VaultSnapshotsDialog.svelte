<script lang="ts">
  // 数据快照弹窗，展示可用快照并发起恢复确认。
  import IconArchiveRestore from "@tabler/icons-svelte/icons/archive-restore";
  import IconStack2 from "@tabler/icons-svelte/icons/stack-2";
  import ModalFrame from "./ModalFrame.svelte";
  import type { VaultSnapshot } from "../lib/types";
  import { countVaultAccounts } from "../lib/vault";

  export let open = false;
  export let snapshots: VaultSnapshot[] = [];
  export let close: () => void;
  export let requestRestore: (snapshot: VaultSnapshot) => void;

  function formatSnapshotTime(value: string) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", { hour12: false });
  }
</script>

{#if open}
  <ModalFrame title="数据快照" titleId="snapshots-title" {close}>
      <div class="snapshot-list">
        {#if snapshots.length === 0}
          <div class="snapshot-empty"><IconStack2 size={26} aria-hidden="true" /><strong>暂无快照</strong></div>
        {:else}
          {#each snapshots as snapshot}
            <div class="snapshot-row">
              <div>
                <strong>{snapshot.reason}</strong>
                <span>{formatSnapshotTime(snapshot.createdAt)} · {snapshot.items.length} 台设备 · {countVaultAccounts(snapshot.items)} 个账号</span>
              </div>
              <button class="secondary-button" on:click={() => requestRestore(snapshot)}><IconArchiveRestore size={16} aria-hidden="true" /><span>恢复</span></button>
            </div>
          {/each}
        {/if}
      </div>
      <footer class="modal-actions"><button class="primary-button" on:click={() => close()}>完成</button></footer>
  </ModalFrame>
{/if}

<style>
  .snapshot-list {
    display: grid;
    gap: 12px;
    min-height: 0;
    max-height: min(52vh, 520px);
    overflow: auto;
    padding: var(--panel-padding);
    background: var(--surface-canvas);
  }

  .snapshot-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 14px;
    padding: 16px;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
  }

  .snapshot-row > div {
    display: grid;
    gap: 4px;
    min-width: 0;
  }

  .snapshot-row strong {
    font-size: var(--type-control);
    font-weight: var(--weight-semibold);
    overflow-wrap: anywhere;
  }

  .snapshot-row span {
    color: var(--text-secondary);
    font-size: var(--font-size-13);
  }

  .snapshot-empty {
    display: grid;
    justify-items: center;
    gap: 6px;
    padding: 44px 20px;
    color: var(--text-secondary);
    text-align: center;
  }
</style>
