export function getDefaultDeviceTypeIconText(label: string): string {
  return Array.from(label.trim())[0] ?? "";
}
