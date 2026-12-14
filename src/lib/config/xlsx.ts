// 在 Excel 工作簿和设备、账号配置之间转换数据。

import { getDefaultDeviceTypeIconText } from "../device-type-initial";
import * as XLSX from "xlsx";
import { createConfigMeta, parseConfigContent } from "../config";
import { DEFAULT_ACCOUNT_TAG, DEVICE_IP_ADDRESS_LABEL } from "../constants";
import type { ConfigData, DeviceAccount, DeviceConnection, DeviceTypeMeta, VaultItem } from "../types";
import { createBlankAccount, createBlankItem, getAccounts, iconClassForColor, syncItemWithAccounts } from "../vault";
import { createUuid } from "../uuid";
import { buildDeviceTypeGroups } from "./export-utils";
import { createJsonConfigPayload } from "./structured";
import { ConfigImportError, configDeviceNameKey } from "./shared";
import { readStructuredDeviceConnections } from "./validation";
import { CONNECTIONS_COLUMN_WIDTH, getDeviceRowHeight, NOTES_COLUMN_WIDTH, writePresentedWorkbook } from "./xlsx-presentation";

const MAIN_SHEET = {
  name: "设备账号",
  headers: ["设备类型", "设备名称", "编号", DEVICE_IP_ADDRESS_LABEL, "设备位置", "账号", "密码"],
} as const;
const OPTIONAL_DEVICE_COLUMNS = [
  { header: "序列号", field: "serialNumber" },
  { header: "品牌型号", field: "model" },
] as const;
const NOTES_HEADER = "备注";
const CONNECTIONS_HEADER = "其他连接地址";
const MAX_CELL_TEXT_LENGTH = 32_767;
type Row = Record<string, string>;
type DeviceRecord = {
  deviceType: string;
  deviceName: string;
  assetCode: string;
  ipAddress: string;
  location: string;
  serialNumber: string;
  model: string;
  notes: string;
  connections: DeviceConnection[];
  accounts: DeviceAccount[];
  accountNames: Set<string>;
};

function isAccountColumn(header: string) {
  return header === "账号" || header === "密码";
}

function createTableSheet(
  headers: readonly string[],
  rows: readonly (string | undefined)[][],
  merges: XLSX.Range[],
  rowHeights: XLSX.RowInfo[],
) {
  const values: XLSX.CellObject[][] = [headers, ...rows].map((row) =>
    row.map((value) => value === undefined ? { t: "z", z: "General" } : { t: "s", v: value }),
  );
  const sheet = XLSX.utils.aoa_to_sheet(values);
  sheet["!cols"] = headers.map((header) => {
    if (header === NOTES_HEADER) return { wch: NOTES_COLUMN_WIDTH };
    if (header === CONNECTIONS_HEADER) return { wch: CONNECTIONS_COLUMN_WIDTH };
    return { wch: Math.min(36, Math.max(14, header.length * 2 + 4)) };
  });
  sheet["!rows"] = rowHeights;
  if (merges.length) {
    sheet["!merges"] = merges;
  } else {
    sheet["!autofilter"] = {
      ref: XLSX.utils.encode_range({
        s: { r: 0, c: 0 },
        e: { r: values.length - 1, c: headers.length - 1 },
      }),
    };
  }
  return sheet;
}

export function createXlsxConfigPayload(items: VaultItem[], customDeviceTypes: DeviceTypeMeta[]): Uint8Array {
  const groups = buildDeviceTypeGroups({ items, customDeviceTypes, meta: createConfigMeta() });
  const devices = groups.flatMap(({ items: groupedItems }) => groupedItems);
  const extraColumns = OPTIONAL_DEVICE_COLUMNS.filter(({ field }) => devices.some((device) => device[field]?.trim()));
  const mainHeaders = [
    ...MAIN_SHEET.headers,
    ...extraColumns.map(({ header }) => header),
    NOTES_HEADER,
    CONNECTIONS_HEADER,
  ];
  const deviceColumns = mainHeaders.flatMap((header, column) => isAccountColumn(header) ? [] : [column]);
  const accountRows: (string | undefined)[][] = [];
  const merges: XLSX.Range[] = [];
  const shadedRows: boolean[] = [];
  const rowHeights: XLSX.RowInfo[] = [{}];
  for (const [deviceIndex, device] of devices.entries()) {
    const accounts = getAccounts(device);
    const connections = device.connections?.length
      ? JSON.stringify(device.connections.map(({ name, address }) => ({ 名称: name, 地址: address })), null, 2)
      : "";
    if (connections.length > MAX_CELL_TEXT_LENGTH) {
      throw new Error(`设备“${device.deviceName}”的其他连接地址超过 Excel 单元格的 32,767 个字符上限`);
    }
    const deviceCells = [
      device.deviceType,
      device.deviceName,
      device.assetCode,
      device.ipAddress,
      device.location,
    ];
    const extraCells = [
      ...extraColumns.map(({ field }) => device[field] ?? ""),
      device.notes,
      connections,
    ];
    const firstRow = accountRows.length + 1;
    accountRows.push([...deviceCells, accounts[0]?.username ?? "", accounts[0]?.password ?? "", ...extraCells]);
    for (const account of accounts.slice(1)) {
      const row = Array<string | undefined>(mainHeaders.length).fill(undefined);
      row[deviceCells.length] = account.username;
      row[deviceCells.length + 1] = account.password;
      accountRows.push(row);
    }
    if (accounts.length > 1) {
      for (const column of deviceColumns) {
        merges.push({ s: { r: firstRow, c: column }, e: { r: accountRows.length, c: column } });
      }
    }
    const rowCount = Math.max(1, accounts.length);
    const height = getDeviceRowHeight(device.notes, connections, rowCount);
    for (let row = 0; row < rowCount; row += 1) {
      rowHeights.push({ hpt: height });
      shadedRows.push(deviceIndex % 2 === 1);
    }
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, createTableSheet(mainHeaders, accountRows, merges, rowHeights), MAIN_SHEET.name);
  return writePresentedWorkbook(workbook, shadedRows, [mainHeaders.indexOf(NOTES_HEADER), mainHeaders.indexOf(CONNECTIONS_HEADER)]);
}

function readCellText(sheet: XLSX.WorkSheet, row: number, column: number, label: string) {
  const cell = sheet[XLSX.utils.encode_cell({ r: row, c: column })];
  if (!cell) return "";
  if (cell.f != null) throw new ConfigImportError(`Excel 工作表“${label}”不能包含公式`);
  if (cell.t === "z") return "";
  if ((cell.t !== "s" && cell.t !== "str") || typeof cell.v !== "string") {
    throw new ConfigImportError(`Excel 工作表“${label}”只能使用文本单元格，请检查第 ${row + 1} 行`);
  }
  return cell.v;
}

function readAccountRows(workbook: XLSX.WorkBook): Row[] {
  const { name } = MAIN_SHEET;
  const requiredHeaders = [...MAIN_SHEET.headers, NOTES_HEADER, CONNECTIONS_HEADER];
  const optionalHeaders = OPTIONAL_DEVICE_COLUMNS.map(({ header }) => header);
  const sheet = workbook.Sheets[name];
  if (!sheet || !sheet["!ref"]) throw new ConfigImportError(`Excel 文件缺少“${name}”工作表或表头`);
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  if (range.s.r !== 0 || range.s.c !== 0 || range.e.c >= requiredHeaders.length + optionalHeaders.length || range.e.r > 100_000) {
    throw new ConfigImportError(`Excel 工作表“${name}”范围无效或超出支持上限`);
  }

  const columns = new Map<string, number>();
  const allowedHeaders = new Set([...requiredHeaders, ...optionalHeaders]);
  for (let column = 0; column <= range.e.c; column += 1) {
    const header = readCellText(sheet, 0, column, name).trim();
    if (!header || columns.has(header)) throw new ConfigImportError(`Excel 工作表“${name}”的表头为空或重复`);
    columns.set(header, column);
  }
  if ([...columns.keys()].some((header) => !allowedHeaders.has(header)) || requiredHeaders.some((header) => !columns.has(header))) {
    throw new ConfigImportError(`Excel 工作表“${name}”的表头不匹配，请勿删除或改名列`);
  }
  const mergedValues = new Map<number, Map<number, string>>();
  const accountColumns = new Set([columns.get("账号"), columns.get("密码")]);
  const merges = sheet["!merges"] ?? [];
  for (const { s, e } of merges) {
    if (s.r < 1 || e.r > range.e.r || s.r >= e.r || s.c !== e.c ||
        s.c < 0 || s.c > range.e.c || accountColumns.has(s.c)) {
      throw new ConfigImportError("Excel 只允许在设备资料列纵向合并数据单元格");
    }
    const covered = mergedValues.get(s.c) ?? new Map<number, string>();
    mergedValues.set(s.c, covered);
    const value = readCellText(sheet, s.r, s.c, name);
    for (let row = s.r; row <= e.r; row += 1) {
      if (covered.has(row) || (row > s.r && readCellText(sheet, row, s.c, name) !== "")) {
        throw new ConfigImportError("Excel 合并区域重叠或覆盖了已有内容");
      }
      covered.set(row, value);
    }
  }

  const readValue = (row: number, column: number) =>
    mergedValues.get(column)?.get(row) ?? readCellText(sheet, row, column, name);
  const typeColumn = columns.get("设备类型")!;
  const nameColumn = columns.get("设备名称")!;
  const deviceKeyAt = (row: number) => configDeviceNameKey(readValue(row, typeColumn), readValue(row, nameColumn));
  for (const { s, e } of merges) {
    const deviceKey = deviceKeyAt(s.r);
    for (let row = s.r + 1; row <= e.r; row += 1) {
      if (deviceKeyAt(row) !== deviceKey) {
        throw new ConfigImportError("Excel 合并区域不能跨越不同设备");
      }
    }
  }

  const rows: Row[] = [];
  for (let row = 1; row <= range.e.r; row += 1) {
    const cells = Array.from(columns, ([header, column]) =>
      [header, readValue(row, column)] as const,
    );
    if (cells.every(([, value]) => value === "")) continue;
    rows.push(Object.fromEntries(cells));
  }
  return rows;
}

function deviceMeta(type: string, uuid = createUuid()): DeviceTypeMeta {
  return { uuid, label: type, iconText: getDefaultDeviceTypeIconText(type) || "设", color: "blue" };
}

function readConnectionsCell(text: string, label: string): DeviceConnection[] {
  if (!text.trim()) return [];
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new ConfigImportError(`${label}的“${CONNECTIONS_HEADER}”必须填写有效的 JSON 数组`);
  }
  return readStructuredDeviceConnections(value, label) ?? [];
}

function parseRows(mainRows: Row[]): ConfigData {
  const devicesByKey = new Map<string, DeviceRecord>();
  const typesByName = new Map<string, DeviceTypeMeta>();

  for (const [index, row] of mainRows.entries()) {
    const deviceType = row["设备类型"].trim();
    const deviceName = row["设备名称"].trim();
    const username = row["账号"].trim();
    const password = row["密码"];
    const serialNumber = row["序列号"] ?? "";
    const model = row["品牌型号"] ?? "";
    const notes = row[NOTES_HEADER];
    if (!deviceType) throw new ConfigImportError(`设备账号工作表第 ${index + 2} 行缺少设备类型`);
    if (!deviceName) throw new ConfigImportError(`设备账号工作表第 ${index + 2} 行缺少设备名称`);
    const connections = readConnectionsCell(row[CONNECTIONS_HEADER], `设备账号工作表中的设备“${deviceName}”`);
    if (!typesByName.has(deviceType)) typesByName.set(deviceType, deviceMeta(deviceType));

    const key = configDeviceNameKey(deviceType, deviceName);
    let device = devicesByKey.get(key);
    if (!device) {
      device = {
        deviceType,
        deviceName,
        assetCode: row["编号"],
        ipAddress: row[DEVICE_IP_ADDRESS_LABEL],
        location: row["设备位置"],
        serialNumber,
        model,
        notes,
        connections,
        accounts: [],
        accountNames: new Set(),
      };
      devicesByKey.set(key, device);
    } else if (
      device.assetCode !== row["编号"] ||
      device.ipAddress !== row[DEVICE_IP_ADDRESS_LABEL] ||
      device.location !== row["设备位置"] ||
      device.serialNumber !== serialNumber ||
      device.model !== model ||
      device.notes !== notes ||
      device.connections.length !== connections.length ||
      device.connections.some(({ name, address }, index) =>
        name !== connections[index].name || address !== connections[index].address
      )
    ) {
      throw new ConfigImportError(`设备“${deviceName}”在重复行中的设备基本信息不一致`);
    }

    if (!username) {
      if (password) throw new ConfigImportError(`设备“${deviceName}”的账号不能为空`);
      continue;
    }
    if (device.accountNames.has(username)) throw new ConfigImportError(`设备“${deviceName}”下存在重复账号“${username}”`);
    device.accountNames.add(username);
    const account = createBlankAccount();
    device.accounts.push({
      ...account,
      uuid: createUuid(),
      id: device.accounts.length + 1,
      title: username,
      username,
      password,
      tag: DEFAULT_ACCOUNT_TAG,
      updatedAt: "",
      passwordChangedAt: "",
      history: [],
    });
  }

  const customDeviceTypes = Array.from(typesByName.values());
  const typesByLabel = new Map(customDeviceTypes.map((type) => [type.label, type]));
  const items: VaultItem[] = Array.from(devicesByKey.values()).map((device, index) => {
    const type = typesByLabel.get(device.deviceType)!;
    const blank = createBlankItem();
    const item = {
      ...blank,
      uuid: createUuid(),
      id: index + 1,
      title: device.accounts[0]?.username ?? device.deviceName,
      deviceName: device.deviceName,
      deviceType: device.deviceType,
      deviceTypeUuid: type.uuid,
      assetCode: device.assetCode,
      location: device.location,
      serialNumber: device.serialNumber,
      model: device.model,
      connections: device.connections,
      ipAddress: device.ipAddress,
      iconText: type.iconText,
      iconClass: iconClassForColor(type.color),
      updatedAt: "",
      notes: device.notes,
    };
    return syncItemWithAccounts(item, device.accounts);
  });
  return { items, customDeviceTypes, meta: createConfigMeta() };
}

export function parseXlsxConfigContent(data: ArrayBuffer | Uint8Array): ConfigData {
  try {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (bytes.byteLength === 0) throw new ConfigImportError("Excel 文件为空");
    if (bytes.byteLength > 50 * 1024 * 1024) throw new ConfigImportError("Excel 文件超过 50 MB，无法导入");
    const workbook = XLSX.read(bytes, { type: "array", cellDates: false, cellFormula: true, sheetRows: 100_002 });
    if (workbook.SheetNames.length !== 1 || workbook.SheetNames[0] !== MAIN_SHEET.name) {
      throw new ConfigImportError("Excel 文件必须仅包含“设备账号”工作表");
    }
    const config = parseRows(readAccountRows(workbook));
    return parseConfigContent(JSON.stringify(createJsonConfigPayload(config)), "json");
  } catch (error) {
    if (error instanceof ConfigImportError) throw error;
    const message = error instanceof Error ? error.message : "文件内容无法识别";
    throw new ConfigImportError(`Excel 文件无法读取：${message}`);
  }
}
