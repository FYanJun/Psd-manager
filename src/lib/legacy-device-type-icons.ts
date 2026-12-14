// 仅在读取旧库、快照和结构化配置时校验历史预设。与 Rust 的 DEVICE_TYPE_ICON_PRESETS 保持一致。
export const legacyDeviceTypeIconIds: readonly string[] = [
  "switch", "router", "firewall", "desktop",
  "laptop", "printer", "video-conference-terminal", "server",
  "virtual-machine", "nas", "virtualization-host", "hyperconverged-infrastructure",
  "vpn-gateway", "load-balancer", "bastion-appliance", "internet-behavior-appliance",
  "ids-ips", "camera", "facility-monitor", "wireless-ap",
  "wireless-controller", "modem-ont", "wireless-bridge", "cellular-cpe",
  "olt", "scanner", "label-printer", "ip-phone",
  "san", "backup-appliance", "console-server", "ups",
  "pdu", "kvm", "nvr", "access-control",
  "industrial-pc", "plc", "industrial-gateway", "switch-h3c",
  "switch-cisco", "switch-huawei", "switch-ruijie", "switch-zte",
  "switch-tp-link", "switch-juniper", "switch-aruba", "switch-mikrotik",
  "switch-ubiquiti", "switch-d-link", "switch-netgear", "switch-dell",
  "switch-extreme", "switch-fortinet", "fiber-converter", "server-rack",
  "projector", "iot-gateway", "sensor", "hmi",
];

export function isLegacyDeviceTypeIcon(value: unknown) {
  return typeof value === "string" && legacyDeviceTypeIconIds.includes(value);
}
