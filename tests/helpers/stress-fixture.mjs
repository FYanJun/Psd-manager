// Synthetic records only. Deterministic UUIDs make failures reproducible.
export function createStressState(deviceCount, { accountsPerDevice = 3, historyPerAccount = 2 } = {}) {
  let identity = 0;
  const uuid = () => '00000000-0000-4000-8000-' + (++identity).toString(16).padStart(12, '0');
  const stamp = '2026-11-18 10:00:00';
  const customDeviceTypes = Array.from({ length: 8 }, (_, i) => ({ uuid: uuid(), label: '压力类型' + i, iconText: '测', color: 'blue' }));
  const items = Array.from({ length: deviceCount }, (_, i) => {
    const type = customDeviceTypes[i % customDeviceTypes.length];
    const accounts = Array.from({ length: accountsPerDevice }, (_, a) => {
      const username = 'stress-user-' + a;
      const password = a === 0 ? '=SYNTHETIC-' + i + '-中文🔐 空格' : '+SYNTHETIC-' + i + '-' + a + '-测试';
      return {
        uuid: uuid(), id: a + 1, title: username, username, password, tag: '标签' + a,
        notes: '虚构账号备注 ' + i + '/' + a + '\n第二行', updatedAt: stamp, passwordChangedAt: stamp,
        history: Array.from({ length: historyPerAccount }, (_, h) => ({
          uuid: uuid(), id: h + 1, password: '=OLD-' + i + '-' + a + '-' + h + '-中文🔑',
          newPassword: h === historyPerAccount - 1 ? password : '+NEXT-' + i + '-' + a + '-' + h,
          changedAt: stamp, reason: '压力测试 ' + h,
        })),
      };
    });
    return {
      uuid: uuid(), id: i + 1, title: accounts[0]?.title ?? '空设备',
      deviceName: '压力设备-' + String(i).padStart(6, '0'), deviceType: type.label, deviceTypeUuid: type.uuid,
      assetCode: 'STRESS-' + String(i).padStart(6, '0'), location: '虚构机房' + i % 12,
      username: accounts[0]?.username ?? '', password: accounts[0]?.password ?? '',
      ipAddress: 'https://stress-' + i + '.example.invalid:8443/path?q=' + i, tag: type.label,
      iconText: type.iconText, iconClass: 'icon-cyan', updatedAt: stamp,
      notes: '虚构设备备注 ' + i + '\n第二行', history: accounts[0]?.history ?? [], accounts,
    };
  });
  return { revision: 0, items, customDeviceTypes, snapshots: [] };
}
