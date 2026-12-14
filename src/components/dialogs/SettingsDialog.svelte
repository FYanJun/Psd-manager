<script lang="ts">
  // 设置页内容，呈现通用、安全、数据和关于分区的设置项。
  import IconAdjustments from "@tabler/icons-svelte/icons/adjustments";
  import IconArchiveRestore from "@tabler/icons-svelte/icons/archive-restore";
  import IconCopy from "@tabler/icons-svelte/icons/copy";
  import IconCpu from "@tabler/icons-svelte/icons/cpu";
  import IconDatabase from "@tabler/icons-svelte/icons/database";
  import IconDatabaseExport from "@tabler/icons-svelte/icons/database-export";
  import IconFileExport from "@tabler/icons-svelte/icons/file-export";
  import IconFileImport from "@tabler/icons-svelte/icons/file-import";
  import IconFolderOpen from "@tabler/icons-svelte/icons/folder-open";
  import IconInfoSquareRounded from "@tabler/icons-svelte/icons/info-square-rounded";
  import IconKey from "@tabler/icons-svelte/icons/key";
  import IconLock from "@tabler/icons-svelte/icons/lock";
  import IconLockOpen from "@tabler/icons-svelte/icons/lock-open";
  import IconRestore from "@tabler/icons-svelte/icons/restore";
  import IconShieldCheck from "@tabler/icons-svelte/icons/shield-check";
  import IconStack2 from "@tabler/icons-svelte/icons/stack-2";
  import appIconUrl from "../../../src-tauri/icons/app-icon.svg";
  import NumberStepper from "../NumberStepper.svelte";
  import SettingsSwitch from "../settings/SettingsSwitch.svelte";
  import SegmentedControl from "../SegmentedControl.svelte";
  import SettingsActionRow from "../settings/SettingsActionRow.svelte";
  import type { SettingsActions, SettingsView } from "../../lib/view-models";
  import type { ThemePreference } from "../../lib/types";

  let { view, actions, close }: { view: SettingsView; actions: SettingsActions; close: () => void } = $props();

  const navId = $props.id();
  const autoLockInputId = `${navId}-auto-lock`;
  const autoLockLabel = "锁定时间（分钟）";
  const autoLockMin = 1;
  const autoLockMax = 10080;
  let autoLockDraft = $state<string | null>(null);
  const autoLockValue = $derived(autoLockDraft ?? view.autoLockMinutes);
  const autoLockStepValue = $derived(Math.min(autoLockMax, Math.max(autoLockMin, Math.round(Number(autoLockValue)))));
  const sections = [
    { key: "interface", label: "通用", icon: IconAdjustments },
    { key: "data", label: "数据", icon: IconDatabase },
    { key: "security", label: "安全", icon: IconShieldCheck },
    { key: "about", label: "关于", icon: IconInfoSquareRounded },
  ] as const;

  const themeOptions: Array<{ value: ThemePreference; label: string }> = [
    { value: "system", label: "跟随系统" },
    { value: "light", label: "浅色" },
    { value: "dark", label: "深色" },
  ];
  function setAutoLockNumber(value: number) {
    autoLockDraft = null;
    if (value !== view.autoLockMinutes) actions.setAutoLockMinutes(value);
  }

  function commitAutoLockDraft() {
    if (autoLockDraft !== null) setAutoLockNumber(autoLockStepValue);
  }

  function handleAutoLockKeydown(event: KeyboardEvent) {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    commitAutoLockDraft();
  }

  function resolvePlatformLabel() {
    const userAgent = navigator.userAgent;
    if (userAgent.includes("Windows")) return "Windows";
    if (userAgent.includes("Macintosh") || userAgent.includes("Mac OS")) return "macOS";
    if (userAgent.includes("Linux")) return "Linux";
    return "当前设备";
  }

  const unavailableLabel = $derived(view.environmentStatus === "loading" ? "读取中" : view.environmentStatus === "preview" ? "不适用" : "获取失败");
  const pathsAvailable = $derived(view.environmentStatus === "ready");
  const backupUnavailable = $derived(view.environmentStatus === "preview" ? "仅桌面版支持加密备份"
    : view.environmentStatus === "loading" ? "正在读取运行环境" : !pathsAvailable ? "无法读取运行环境" : "");
  const platformLabel = $derived(view.environmentStatus === "preview"
    ? `${resolvePlatformLabel()}（浏览器识别）`
    : pathsAvailable ? ({ macos: "macOS", windows: "Windows", linux: "Linux" }[view.operatingSystem] ?? view.operatingSystem) : unavailableLabel);
  const architectureLabel = $derived(pathsAvailable
    ? ({ x86_64: "x64", aarch64: "ARM64", x86: "x86", arm: "ARM" }[view.applicationArch] ?? view.applicationArch) : unavailableLabel);
  const runtimeLabel = $derived(view.environmentStatus === "preview" ? "浏览器预览"
    : pathsAvailable ? `桌面应用 · ${view.storageMode === "portable" ? "免安装版" : "安装版"}` : unavailableLabel);
</script>

<div class="settings-layout">
  <nav class="settings-nav" aria-label="设置分类">
    {#each sections as section (section.key)}
      {@const Icon = section.icon}
      <button id={`${navId}-${section.key}`} class:active={view.activeSection === section.key} aria-current={view.activeSection === section.key ? "true" : undefined} type="button" aria-label={section.label} onclick={() => actions.setSection(section.key)}>
        <Icon size={17} aria-hidden="true" />
        <span>{section.label}</span>
      </button>
    {/each}
  </nav>

  <section class="settings-content" aria-labelledby={`${navId}-${view.activeSection}`}>
    {#if view.activeSection === "interface"}
      <div class="settings-field"><strong>主题</strong><SegmentedControl value={view.theme} options={themeOptions} ariaLabel="主题" onChange={(value) => actions.setTheme(value as ThemePreference)} /></div>
      <SettingsSwitch
        label="开机启动"
        description={view.autostartAvailable ? undefined : view.environmentStatus === "preview" ? "仅桌面版支持" : "当前无法设置"}
        checked={view.startOnBoot}
        disabled={!view.autostartAvailable || view.autostartUpdating}
        muted={!view.autostartAvailable}
        onChange={actions.setStartOnBoot}
      />
    {:else if view.activeSection === "security"}
      <SettingsSwitch label="启动时要求密码" description={view.startupLock ? undefined : "取得完整库目录的人可解密未设主密码的资产库。"} checked={view.startupLock} onChange={actions.setStartupLock} />
      <SettingsSwitch
        label="闲置自动锁定"
        description={view.startupLock ? undefined : "需先启用启动密码"}
        checked={view.autoLockMinutes > 0}
        disabled={!view.startupLock}
        muted={!view.startupLock}
        onChange={actions.setAutoLockEnabled}
      />
      {#if view.startupLock && view.autoLockMinutes > 0}
        <div class="settings-auto-lock-config">
          <label for={autoLockInputId}>{autoLockLabel}</label>
          <NumberStepper inputId={autoLockInputId} label={autoLockLabel} value={autoLockValue} current={autoLockStepValue}
            min={autoLockMin} max={autoLockMax} allowEmpty onInput={(value) => autoLockDraft = value} onStep={setAutoLockNumber}
            onBlur={commitAutoLockDraft} onKeydown={handleAutoLockKeydown} />
        </div>
      {/if}
      {#if view.startupLock}
        <div class="settings-action-list settings-security-actions">
          <SettingsActionRow icon={IconKey} label="修改启动密码" onSelect={() => actions.openVaultPasswordDialog("change")} />
          <SettingsActionRow icon={IconLock} label="立即锁定" onSelect={() => actions.lockNow()} />
          <SettingsActionRow icon={IconLockOpen} label="关闭启动密码" onSelect={() => actions.openVaultPasswordDialog("disable")} />
        </div>
        <p class="settings-security-warning">忘记主密码后，可用恢复文件或密钥重置。</p>
      {/if}
    {:else if view.activeSection === "data"}
      <div class="settings-action-list" role="group" aria-label="加密备份" aria-describedby={backupUnavailable ? `${navId}-backup-status` : undefined}>
        {#if backupUnavailable}<p class="settings-availability" id={`${navId}-backup-status`}>{backupUnavailable}</p>{/if}
        <SettingsActionRow icon={IconDatabaseExport} label="创建加密备份" disabled={!pathsAvailable} onSelect={() => actions.openEncryptedBackup("create")} />
        <SettingsActionRow icon={IconArchiveRestore} label="从加密备份恢复" disabled={!pathsAvailable} onSelect={() => actions.openEncryptedBackup("restore")} />
      </div>
      <div class="settings-action-list" role="group" aria-label="快照和配置">
        <SettingsActionRow icon={IconFileExport} label="导出配置" onSelect={actions.openExportConfigDialog} />
        <SettingsActionRow icon={IconFileImport} label="导入配置" onSelect={actions.chooseConfigFile} />
        <SettingsActionRow icon={IconStack2} label="数据快照" onSelect={actions.openSnapshotsDialog} />
      </div>
    {:else if view.activeSection === "about"}
      <div class="settings-about-hero">
        <span class="settings-about-logo" aria-hidden="true"><img src={appIconUrl} alt="" /></span>
        <h3 class="settings-about-title">Psd Manager</h3>
        <span class="settings-about-version">v{view.version}</span>
      </div>
      <section class="settings-about-section" aria-labelledby={`${navId}-runtime`}>
        <h4 class="settings-about-section-heading" id={`${navId}-runtime`}><span class="settings-about-heading-icon"><IconCpu size={16} aria-hidden="true" /></span>运行环境</h4>
        <dl class="settings-about-list">
          <div><dt>运行模式</dt><dd>{runtimeLabel}</dd></div>
          <div><dt>操作系统</dt><dd>{platformLabel}</dd></div>
          <div><dt>进程架构</dt><dd>{architectureLabel}</dd></div>
        </dl>
      </section>
      <section class="settings-about-section settings-environment-paths" aria-labelledby={`${navId}-paths`}>
        <h4 class="settings-about-section-heading" id={`${navId}-paths`}><span class="settings-about-heading-icon"><IconFolderOpen size={16} aria-hidden="true" /></span>本地路径</h4>
        <dl class="settings-about-list">
          {#each [{ kind: "installation", label: "程序位置", path: view.installationPath }, { kind: "app-data", label: "数据目录", path: view.appDataPath }] as entry}
            <div>
              <dt>{entry.label}</dt>
              <dd class="settings-path-value">
                <span>{pathsAvailable ? entry.path : unavailableLabel}</span>
                <button class="settings-path-button" type="button" aria-label={`复制${entry.label}`} data-tooltip={`复制${entry.label}`} disabled={!pathsAvailable || !entry.path} onclick={() => actions.copyStoragePath(entry.kind as "installation" | "app-data")}><IconCopy size={15} aria-hidden="true" /></button>
                <button class="settings-path-button" type="button" aria-label={`打开${entry.label}`} data-tooltip={`打开${entry.label}`} disabled={!pathsAvailable || !entry.path} onclick={() => actions.openStoragePath(entry.kind as "installation" | "app-data")}><IconFolderOpen size={15} aria-hidden="true" /></button>
              </dd>
            </div>
          {/each}
        </dl>
      </section>
    {/if}
  </section>
</div>

<footer class="settings-footer">
  <button class="settings-reset" type="button" onclick={actions.reset}><IconRestore size={16} aria-hidden="true" />恢复默认设置</button>
  <button class="primary-button" type="button" onclick={close}>完成</button>
</footer>

<style>
  .settings-layout { display: grid; grid-template-columns: 172px minmax(0, 1fr); min-height: 0; height: 100%; overflow: hidden; background: var(--surface-canvas); }
  .settings-nav { display: grid; align-content: start; gap: 4px; padding: 20px 12px; border-right: 1px solid var(--divider); background: var(--sidebar); }
  .settings-nav button { display: flex; align-items: center; gap: 10px; min-height: 40px; border-radius: var(--radius-md); padding: 0 12px; color: var(--app-text); font-size: var(--type-control); font-weight: var(--weight-medium); text-align: left; transition: background 120ms ease, color 120ms ease; }
  .settings-nav button:hover { color: var(--text-strong); background: var(--control-hover); }
  .settings-nav button.active { color: var(--selection-text); background: var(--selected); }
  .settings-content { display: grid; align-content: start; gap: 0; min-width: 0; overflow: auto; margin: var(--panel-gap); padding: var(--panel-padding); border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface); }
  .settings-content > * { width: 100%; }
  .settings-content > .settings-field { display: flex; align-items: center; justify-content: space-between; gap: 24px; min-height: 56px; padding: 8px 0; border-bottom: 1px solid var(--border); }
  .settings-content > .settings-field > strong { display: inline-flex; align-items: baseline; gap: 6px; flex: 1 1 auto; min-width: 0; color: var(--text-strong); font-size: var(--font-size-14); font-weight: var(--weight-medium); line-height: 1.35; }
  .settings-content > .settings-field > :global(.segmented-control) { flex: 0 1 360px; width: min(100%, 360px); min-width: 0; }
  .settings-auto-lock-config { display: grid; grid-template-columns: minmax(0, 1fr) 132px; align-items: center; gap: 28px; padding: 12px 0 14px 20px; border-bottom: 1px solid var(--border); }
  .settings-auto-lock-config > label { color: var(--text-strong); font-size: var(--font-size-13); font-weight: var(--weight-medium); }
  .settings-auto-lock-config > :global(.number-stepper) { max-width: 132px; }
  .settings-reset:focus-visible { outline: 2px solid var(--blue); outline-offset: 2px; }
  .settings-reset { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 34px; width: fit-content !important; border: 1px solid var(--field-border); border-radius: 7px; padding: 0 10px; color: var(--app-text); background: transparent; font-size: var(--font-size-12); font-weight: var(--weight-semibold); }
  .settings-reset:hover { background: var(--control-hover); }
  .settings-action-list { display: grid; }
  .settings-security-actions { margin-top: 12px; }
  .settings-availability { margin: 0 0 4px; color: var(--text-secondary); font-size: var(--font-size-13); }
  .settings-security-warning { margin: 14px 0 0; padding: 10px 12px; border: 1px solid var(--danger-panel-border); border-radius: 7px; color: var(--danger-panel-text); background: var(--danger-panel); font-size: var(--font-size-12); line-height: 1.5; }
  .settings-about-hero { display: grid; grid-template-columns: 56px minmax(0, 1fr) auto; align-items: center; gap: 12px; }
  .settings-about-logo { display: inline-flex; align-items: center; justify-content: center; width: 56px; height: 56px; overflow: hidden; border: 0; border-radius: 12px; background: transparent; }
  .settings-about-logo img { display: block; width: 100%; height: 100%; object-fit: contain; }
  .settings-about-title { min-width: 0; margin: 0; color: var(--text-strong); font-size: var(--font-size-18); }
  .settings-about-version { align-self: center; border: 1px solid var(--field-border); border-radius: 999px; padding: 4px 8px; color: var(--text-secondary); background: var(--surface-subtle); font-size: var(--font-size-12); font-weight: var(--weight-semibold); white-space: nowrap; }
  .settings-about-section { display: grid; gap: 12px; margin-top: 24px; }
  .settings-about-section-heading { display: flex; margin: 0; align-items: center; gap: 7px; color: var(--text-strong); font-size: var(--font-size-14); font-weight: var(--weight-semibold); }
  .settings-about-heading-icon { display: inline-flex; align-items: center; color: var(--blue); }
  .settings-environment-paths { margin-top: 24px; }
  .settings-about-list { display: grid; margin: 0; border-top: 1px solid var(--border); }
  .settings-about-list div { display: grid; grid-template-columns: 84px minmax(0, 1fr); align-items: start; gap: 16px; min-width: 0; padding: 10px 0; border-bottom: 1px solid var(--border); }
  .settings-about-list dt { color: var(--muted); font-size: var(--font-size-13); font-weight: var(--weight-semibold); }
  .settings-about-list dd { min-width: 0; max-width: 100%; margin: 0; color: var(--text-strong); font-size: var(--font-size-13); font-weight: var(--weight-medium); text-align: left; line-height: 1.5; overflow-wrap: anywhere; }
  .settings-path-value { display: grid; grid-template-columns: minmax(0, 1fr) 28px 28px; align-items: start; gap: 8px; width: 100%; line-height: 1.5; }
  .settings-path-value > span { min-width: 0; flex: 1 1 auto; overflow-wrap: anywhere; text-align: left; }
  .settings-path-button { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; width: 28px; height: 28px; border: 1px solid var(--field-border); border-radius: 7px; color: var(--blue); background: var(--field); }
  .settings-path-button:hover:not(:disabled) { background: var(--control-hover); border-color: color-mix(in srgb, var(--blue) 40%, var(--field-border)); }
  .settings-path-button:disabled { cursor: not-allowed; opacity: .45; }
  .settings-path-button:focus-visible { outline: 2px solid var(--blue); outline-offset: 2px; }
  .settings-footer { display: flex; justify-content: flex-end; align-items: center; gap: 12px; padding: 16px 24px; background: var(--surface-elevated); border-top: 1px solid var(--divider); color: var(--muted); font-size: var(--font-size-12); }
  .settings-footer .settings-reset { margin-right: auto; }
  @media (max-width: 680px) {
    .settings-layout { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
    .settings-nav { grid-template-columns: repeat(4, minmax(0, 1fr)); padding-block: 8px; border-right: 0; border-bottom: 1px solid var(--border); }
    .settings-nav button { justify-content: center; gap: 4px; padding: 0 4px; }
    .settings-content { margin: 12px; padding: 16px; }
  }
  @media (max-width: 560px) { .settings-auto-lock-config { grid-template-columns: 1fr; gap: 8px; padding-left: 0; } }
  @media (max-width: 430px) { .settings-nav button :global(svg) { display: none; } .settings-content > .settings-field { align-items: stretch; flex-direction: column; gap: 8px; } .settings-content > .settings-field > :global(.segmented-control) { width: 100%; flex-basis: auto; } .settings-about-hero { grid-template-columns: 48px minmax(0, 1fr); } .settings-about-logo { width: 48px; height: 48px; } .settings-about-version { grid-column: 2; justify-self: start; } .settings-about-list div { grid-template-columns: minmax(0, 1fr); gap: 8px; } .settings-about-list dd { max-width: none; text-align: left; } .settings-path-value { width: 100%; flex-basis: auto; justify-content: flex-start; } }
</style>
