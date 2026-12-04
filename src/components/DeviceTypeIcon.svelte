<script module lang="ts">
  // 设备类型图标组件，按预设显示图形、品牌标记或文字。
  import IconAccessPoint from "@tabler/icons-svelte/icons/access-point";
  import IconAntennaBars5 from "@tabler/icons-svelte/icons/antenna-bars-5";
  import IconAntenna from "@tabler/icons-svelte/icons/antenna";
  import IconActivityHeartbeat from "@tabler/icons-svelte/icons/activity-heartbeat";
  import IconAutomation from "@tabler/icons-svelte/icons/automation";
  import IconBatteryCharging from "@tabler/icons-svelte/icons/battery-charging";
  import IconCloudNetwork from "@tabler/icons-svelte/icons/cloud-network";
  import IconConnection from "@tabler/icons-svelte/icons/connection";
  import IconCpu2 from "@tabler/icons-svelte/icons/cpu-2";
  import IconDatabase from "@tabler/icons-svelte/icons/database";
  import IconDatabaseExport from "@tabler/icons-svelte/icons/database-export";
  import IconDeviceCctv from "@tabler/icons-svelte/icons/device-cctv";
  import IconDeviceDesktop from "@tabler/icons-svelte/icons/device-desktop";
  import IconDeviceDesktopKey from "@tabler/icons-svelte/icons/device-desktop-key";
  import IconDeviceDesktopShare from "@tabler/icons-svelte/icons/device-desktop-share";
  import IconDeviceLaptop from "@tabler/icons-svelte/icons/device-laptop";
  import IconDeviceProjector from "@tabler/icons-svelte/icons/device-projector";
  import IconDoorEnter from "@tabler/icons-svelte/icons/door-enter";
  import IconFileBarcode from "@tabler/icons-svelte/icons/file-barcode";
  import IconLayoutDashboard from "@tabler/icons-svelte/icons/layout-dashboard";
  import IconLoadBalancer from "@tabler/icons-svelte/icons/load-balancer";
  import IconNetwork from "@tabler/icons-svelte/icons/network";
  import IconPhone from "@tabler/icons-svelte/icons/phone";
  import IconPlugConnected from "@tabler/icons-svelte/icons/plug-connected";
  import IconPrinter from "@tabler/icons-svelte/icons/printer";
  import IconRadio from "@tabler/icons-svelte/icons/radio";
  import IconRouter from "@tabler/icons-svelte/icons/router";
  import IconScan from "@tabler/icons-svelte/icons/scan";
  import IconServer from "@tabler/icons-svelte/icons/server";
  import IconServer2 from "@tabler/icons-svelte/icons/server-2";
  import IconServerCog from "@tabler/icons-svelte/icons/server-cog";
  import IconShieldExclamation from "@tabler/icons-svelte/icons/shield-exclamation";
  import IconShieldKey from "@tabler/icons-svelte/icons/shield-key";
  import IconShieldLock from "@tabler/icons-svelte/icons/shield-lock";
  import IconShieldSearch from "@tabler/icons-svelte/icons/shield-search";
  import IconSignal5g from "@tabler/icons-svelte/icons/signal-5g";
  import IconSwitchHorizontal from "@tabler/icons-svelte/icons/switch-horizontal";
  import IconTemperature from "@tabler/icons-svelte/icons/temperature";
  import IconTerminal2 from "@tabler/icons-svelte/icons/terminal-2";
  import IconTopologyBus from "@tabler/icons-svelte/icons/topology-bus";
  import IconTopologyFull from "@tabler/icons-svelte/icons/topology-full";
  import IconTopologyStar3 from "@tabler/icons-svelte/icons/topology-star-3";
  import IconVideo from "@tabler/icons-svelte/icons/video";
  import IconVirtualSpace from "@tabler/icons-svelte/icons/virtual-space";
  import { getDeviceTypeIconPreset, type DeviceTypeIconPreset } from "../lib/device-type-icon-presets";

  const icons: Partial<Record<DeviceTypeIconPreset, typeof IconRouter>> = {
    router: IconRouter,
    firewall: IconShieldLock,
    "wireless-ap": IconAccessPoint,
    "wireless-controller": IconAntennaBars5,
    "modem-ont": IconRadio,
    "load-balancer": IconLoadBalancer,
    "vpn-gateway": IconShieldKey,
    olt: IconTopologyBus,
    "fiber-converter": IconConnection,
    "wireless-bridge": IconAntenna,
    "cellular-cpe": IconSignal5g,
    server: IconServer,
    nas: IconDatabase,
    san: IconCloudNetwork,
    desktop: IconDeviceDesktop,
    laptop: IconDeviceLaptop,
    "virtual-machine": IconVirtualSpace,
    "virtualization-host": IconServerCog,
    "hyperconverged-infrastructure": IconTopologyFull,
    "server-rack": IconServer2,
    ups: IconBatteryCharging,
    pdu: IconPlugConnected,
    camera: IconDeviceCctv,
    nvr: IconVideo,
    printer: IconPrinter,
    "access-control": IconDoorEnter,
    "iot-gateway": IconTopologyStar3,
    sensor: IconTemperature,
    "industrial-pc": IconCpu2,
    plc: IconAutomation,
    hmi: IconLayoutDashboard,
    "ip-phone": IconPhone,
    kvm: IconSwitchHorizontal,
    projector: IconDeviceProjector,
    scanner: IconScan,
    "label-printer": IconFileBarcode,
    "video-conference-terminal": IconDeviceDesktopShare,
    "backup-appliance": IconDatabaseExport,
    "bastion-appliance": IconDeviceDesktopKey,
    "internet-behavior-appliance": IconShieldSearch,
    "ids-ips": IconShieldExclamation,
    "console-server": IconTerminal2,
    "facility-monitor": IconActivityHeartbeat,
    "industrial-gateway": IconNetwork,
  };
</script>

<script lang="ts">
  export let preset: DeviceTypeIconPreset | undefined = undefined;
  export let text: string;

  $: icon = preset ? icons[preset] : undefined;
  $: brand = preset && !icon ? getDeviceTypeIconPreset(preset)?.brand : undefined;
</script>

{#if icon}
  <svelte:component this={icon} size="70%" aria-hidden="true" />
{:else if preset === "switch" || brand}
  <svg width={brand ? "88%" : "70%"} height={brand ? "88%" : "70%"} viewBox="0 0 24 24" aria-hidden="true">
    {#if brand}
      <g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
        <rect x="2" y="3.5" width="20" height="8" rx="2" />
        <path d="M6 7.5h1m3 0h1m3 0h1m3 0h1" />
      </g>
      <text
        x="12"
        y="21"
        fill="currentColor"
        font-size="8.5"
        font-weight="700"
        text-anchor="middle"
        textLength={brand.length > 3 ? 22 : undefined}
        lengthAdjust="spacingAndGlyphs"
      >{brand}</text>
    {:else}
      <g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <rect x="2" y="6" width="20" height="12" rx="2" />
        <path d="M6 12h1m3 0h1m3 0h1m3 0h1" />
      </g>
    {/if}
  </svg>
{:else}
  {text}
{/if}
