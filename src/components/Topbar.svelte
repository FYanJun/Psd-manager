<script lang="ts">
  // 工作区顶栏，提供设备搜索、批量管理、密码生成器和设置入口。
  import IconChecklist from "@tabler/icons-svelte/icons/checklist";
  import IconChevronDown from "@tabler/icons-svelte/icons/chevron-down";
  import IconSearch from "@tabler/icons-svelte/icons/search";
  import IconSettings from "@tabler/icons-svelte/icons/settings";
  import IconWand from "@tabler/icons-svelte/icons/wand";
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
    <IconSearch size={22} aria-hidden="true" />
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
    <IconChecklist size={20} aria-hidden="true" />
    <span>批量管理</span>
    <IconChevronDown size={14} aria-hidden="true" />
  </button>
  <button class="tool-button topbar-tool accent" data-generator-trigger aria-label="密码生成器" aria-keyshortcuts="Meta+G Control+G" on:click={() => openGeneratorPanel()}>
    <IconWand size={20} aria-hidden="true" />
    <span>密码生成器</span>
  </button>
  <button class="icon-button topbar-tool" aria-label="设置" data-tooltip="设置" on:click={openSettings}>
    <IconSettings size={21} aria-hidden="true" />
  </button>
</header>
