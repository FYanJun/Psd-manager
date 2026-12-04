// 定义可选设备类型图标，并支持旧图标标识的读取。

type DeviceTypeIconGroup = "网络设备" | "电脑与办公" | "服务器与存储" | "网络安全与运维" | "监控与机房";

type DeviceTypeIconOption = {
  id: string;
  label: string;
  brand?: string;
};

type SelectableDeviceTypeIconOption = DeviceTypeIconOption & {
  group: DeviceTypeIconGroup;
  aliases?: string;
};

export const selectableDeviceTypeIconPresets = [
  { id: "switch", label: "交换机", group: "网络设备" },
  { id: "router", label: "路由器", group: "网络设备" },
  { id: "firewall", label: "防火墙", group: "网络设备" },
  { id: "desktop", label: "台式电脑", group: "电脑与办公", aliases: "计算机 台式机 PC" },
  { id: "laptop", label: "笔记本电脑", group: "电脑与办公", aliases: "便携式计算机 手提电脑" },
  { id: "printer", label: "打印机／多功能一体机", group: "电脑与办公" },
  { id: "video-conference-terminal", label: "视频会议终端", group: "电脑与办公" },
  { id: "server", label: "服务器", group: "服务器与存储" },
  { id: "virtual-machine", label: "虚拟机", group: "服务器与存储", aliases: "VM" },
  { id: "nas", label: "NAS 网络存储", group: "服务器与存储" },
  { id: "virtualization-host", label: "虚拟化宿主机", group: "服务器与存储", aliases: "Hypervisor 虚拟化主机" },
  { id: "hyperconverged-infrastructure", label: "超融合", group: "服务器与存储", aliases: "HCI 超融合一体机" },
  { id: "vpn-gateway", label: "VPN 网关", group: "网络安全与运维" },
  { id: "load-balancer", label: "负载均衡设备", group: "网络安全与运维" },
  { id: "bastion-appliance", label: "堡垒机", group: "网络安全与运维", aliases: "堡垒机一体机 跳板机" },
  { id: "internet-behavior-appliance", label: "上网行为管理设备", group: "网络安全与运维" },
  { id: "ids-ips", label: "入侵检测／防御（IDS／IPS）", group: "网络安全与运维", aliases: "IDS/IPS 入侵检测 入侵防御" },
  { id: "camera", label: "监控摄像头", group: "监控与机房" },
  { id: "facility-monitor", label: "动环监控主机", group: "监控与机房" },
] as const satisfies readonly SelectableDeviceTypeIconOption[];

// Stored icons remain readable when their presets leave the picker.
const legacyPresets = [
  { id: "wireless-ap", label: "无线接入点 AP" },
  { id: "wireless-controller", label: "无线控制器 AC" },
  { id: "modem-ont", label: "光猫（ONT）" },
  { id: "wireless-bridge", label: "无线网桥" },
  { id: "cellular-cpe", label: "4G / 5G CPE" },
  { id: "olt", label: "OLT 光线路终端" },
  { id: "scanner", label: "扫描仪" },
  { id: "label-printer", label: "标签打印机" },
  { id: "ip-phone", label: "IP 电话" },
  { id: "san", label: "存储阵列（SAN）" },
  { id: "backup-appliance", label: "备份一体机" },
  { id: "console-server", label: "串口控制台服务器" },
  { id: "ups", label: "UPS 不间断电源" },
  { id: "pdu", label: "智能 PDU" },
  { id: "kvm", label: "KVM 切换器" },
  { id: "nvr", label: "NVR / DVR 录像机" },
  { id: "access-control", label: "门禁控制器" },
  { id: "industrial-pc", label: "工控机 / 工业计算机" },
  { id: "plc", label: "PLC 可编程控制器" },
  { id: "industrial-gateway", label: "工业网关" },
  { id: "switch-h3c", label: "华三交换机", brand: "H3C" },
  { id: "switch-cisco", label: "思科交换机", brand: "Cisco" },
  { id: "switch-huawei", label: "华为交换机", brand: "Huawei" },
  { id: "switch-ruijie", label: "锐捷交换机", brand: "Ruijie" },
  { id: "switch-zte", label: "中兴交换机", brand: "ZTE" },
  { id: "switch-tp-link", label: "普联交换机", brand: "TP-Link" },
  { id: "switch-juniper", label: "瞻博交换机", brand: "Juniper" },
  { id: "switch-aruba", label: "Aruba 交换机", brand: "Aruba" },
  { id: "switch-mikrotik", label: "MikroTik 交换机", brand: "MikroTik" },
  { id: "switch-ubiquiti", label: "Ubiquiti 交换机", brand: "UBNT" },
  { id: "switch-d-link", label: "友讯交换机", brand: "D-Link" },
  { id: "switch-netgear", label: "网件交换机", brand: "NETGEAR" },
  { id: "switch-dell", label: "戴尔交换机", brand: "Dell" },
  { id: "switch-extreme", label: "极进网络交换机", brand: "Extreme" },
  { id: "switch-fortinet", label: "飞塔交换机", brand: "Fortinet" },
  { id: "fiber-converter", label: "光纤收发器 / 光电转换器" },
  { id: "server-rack", label: "服务器机柜" },
  { id: "projector", label: "投影仪" },
  { id: "iot-gateway", label: "物联网网关" },
  { id: "sensor", label: "环境传感器" },
  { id: "hmi", label: "HMI 人机界面" },
] as const satisfies readonly DeviceTypeIconOption[];

export const deviceTypeIconPresets = [...selectableDeviceTypeIconPresets, ...legacyPresets] as const;

export type DeviceTypeIconPreset = typeof deviceTypeIconPresets[number]["id"];

const presetsById = new Map<DeviceTypeIconPreset, DeviceTypeIconOption & { id: DeviceTypeIconPreset }>(
  deviceTypeIconPresets.map(preset => [preset.id, preset]),
);

export function isDeviceTypeIconPreset(value: unknown): value is DeviceTypeIconPreset {
  return typeof value === "string" && presetsById.has(value as DeviceTypeIconPreset);
}

export function getDeviceTypeIconPreset(id: DeviceTypeIconPreset | undefined) {
  return id === undefined ? undefined : presetsById.get(id);
}

export function getDefaultDeviceTypeIconText(label: string) {
  return Array.from(label.trim())[0] ?? "";
}
