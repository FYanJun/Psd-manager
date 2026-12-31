<script lang="ts">
  // 工作区顶栏，提供设备搜索、批量管理、密码生成器和设置入口。
  import AppIcon from "./AppIcon.svelte";
  import ClearableInput from "./ClearableInput.svelte";
  import { INPUT_LIMITS, sanitizeSingleLineTextInput } from "../lib/input-validation";

  export let bulkManagementOpen = false;
  export let searchInput: HTMLInputElement | null = null;
  export let searchQuery = "";
  export let searchPlaceholder = "";

  export let updateSearchValue: (value: string) => void;
  export let openBulkManagement: (event: MouseEvent) => void;
  export let openGeneratorPanel: () => void;
  export let openSettings: () => void;
</script>

<header class="topbar">
  <label class="search-box">
    <AppIcon name="search" size={22} />
    <ClearableInput
      bind:inputRef={searchInput}
      value={searchQuery}
      placeholder={searchPlaceholder}
      ariaLabel="搜索设备"
      ariaKeyshortcuts="Meta+F Control+F Meta+K Control+K"
      maxlength={INPUT_LIMITS.connectionAddress}
      transformValue={sanitizeSingleLineTextInput}
      onValueChange={updateSearchValue}
      className="topbar-search-input"
    />
  </label>

  <button id="bulk-management-trigger" class="tool-button topbar-tool" aria-label="批量管理" aria-haspopup="menu" aria-expanded={bulkManagementOpen} aria-keyshortcuts="Meta+B Control+B" on:click={openBulkManagement}>
    <AppIcon name="checklist" size={20} />
    <span>批量管理</span>
    <AppIcon name="chevron-down" size={14} />
  </button>
  <button class="tool-button topbar-tool accent" data-generator-trigger aria-label="密码生成器" aria-keyshortcuts="Meta+G Control+G" on:click={() => openGeneratorPanel()}>
    <AppIcon name="wand" size={20} />
    <span>密码生成器</span>
  </button>
  <button class="icon-button topbar-tool" aria-label="设置" data-tooltip="设置" on:click={openSettings}>
    <AppIcon name="settings" size={21} />
  </button>
</header>
