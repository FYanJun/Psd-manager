// 设置 Excel 导出的列宽、行高和单元格文本样式。

import { CFB, utils, write, type WorkBook } from "xlsx";

const DEFAULT_ROW_HEIGHT = 18;
const MAX_ROW_HEIGHT = 409;
const OOXML_ESCAPE_PREFIX = /_(?=x[\da-f]{4}_)/gi;
const DOUBLE_DECODED_TEXT = /_x[\da-f]{4}_|&(?:quot|apos|gt|lt|amp|#x?[\da-f]+);/i;
const XML_TEXT_ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };
export const NOTES_COLUMN_WIDTH = 32;
export const CONNECTIONS_COLUMN_WIDTH = 56;

function encodeCellText(value: string) {
  return value
    .replace(OOXML_ESCAPE_PREFIX, "_x005f_")
    .replace(/[&<>]/g, character => XML_TEXT_ENTITIES[character])
    // Match the writer's escaping for characters XML cannot carry literally.
    .replace(/[\u0000-\u0008\u000b-\u001f\uFFFE-\uFFFF]/g, character =>
      "_x" + character.charCodeAt(0).toString(16).padStart(4, "0") + "_"
    );
}

export function getDeviceRowHeight(notes: string, connections: string, rowCount: number) {
  const countLines = (value: string, columnWidth: number) => value.split(/\r\n|\r|\n/).reduce((total, line) => {
    const width = Array.from(line).reduce((sum, character) => sum + (character.charCodeAt(0) > 127 ? 2 : 1), 0);
    return total + Math.max(1, Math.ceil(width / (columnWidth - 4)));
  }, 0);
  const lines = Math.max(countLines(notes, NOTES_COLUMN_WIDTH), countLines(connections, CONNECTIONS_COLUMN_WIDTH));
  return Math.min(MAX_ROW_HEIGHT, Math.max(DEFAULT_ROW_HEIGHT, Math.ceil((lines * 17 + 4) / rowCount)));
}

export function writePresentedWorkbook(
  workbook: WorkBook,
  shadedRows: readonly boolean[],
  wrapColumns: readonly number[],
): Uint8Array {
  const bytes: ArrayBuffer | Uint8Array = write(workbook, { bookType: "xlsx", type: "array" });
  // SheetJS CE writes values and merges. The ZIP edit adds the pane and cell formatting.
  const archive = CFB.read(new Uint8Array(bytes), { type: "array" });
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const formattingError = "无法设置 Excel 工作表格式";
  const formatPart = (path: string, format: (xml: string) => string) => {
    const part = CFB.find(archive, path);
    if (!part?.content) throw new Error(formattingError);
    CFB.utils.cfb_add(archive, path, encoder.encode(format(decoder.decode(part.content))));
  };

  // All four styles have borders. Styles 1–4 vary by wrapping and shading.
  const cellStyles = [0, 0, 2, 2].map((fillId, index) => {
    const wrap = index % 2 ? ' wrapText="1"' : "";
    return `<xf numFmtId="0" fontId="0" fillId="${fillId}" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"${wrap}/></xf>`;
  }).join("");
  const fills = /<fills count="2">([\s\S]*?)<\/fills>/;
  const borders = /<borders count="1">([\s\S]*?)<\/borders>/;
  const borderSides = ["left", "right", "top", "bottom"].map((side) =>
    `<${side} style="thin"><color rgb="FFCBD5E1"/></${side}>`,
  ).join("");
  const cellXfs = /<cellXfs count="1">([\s\S]*?)<\/cellXfs>/;
  formatPart("/xl/styles.xml", (xml) => {
    if (![fills, borders, cellXfs].every((pattern) => pattern.test(xml))) throw new Error(formattingError);
    return xml
      .replace(fills, '<fills count="3">$1<fill><patternFill patternType="solid"><fgColor rgb="FFEDF4FC"/><bgColor indexed="64"/></patternFill></fill></fills>')
      .replace(borders, (_, existing: string) => `<borders count="2">${existing}<border>${borderSides}<diagonal/></border></borders>`)
      .replace(cellXfs, (_, existing: string) => `<cellXfs count="5">${existing}${cellStyles}</cellXfs>`);
  });

  const wrappedColumns = new Set(wrapColumns.map(utils.encode_col));
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const sheetView = /<sheetView workbookViewId="0"\/>/;
  formatPart("/xl/worksheets/sheet1.xml", (xml) => {
    if (!sheetView.test(xml)) throw new Error(formattingError);
    return xml
      .replace(sheetView,
        '<sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView>')
      .replace(/(<c r="([A-Z]+)([1-9]\d*)")([^>]*>)(<v(?: [^>]*)?>[^<]*<\/v>)?/g, (
        _cell, tag: string, column: string, rowNumber: string, attributes: string, body = "",
      ) => {
        const row = Number(rowNumber) - 1;
        const value = sheet[column + rowNumber]?.v;
        // Use the original value to distinguish literal escape prefixes from
        // actual escapes, after SheetJS has checked the unescaped cell length.
        // Inline strings also avoid SheetJS decoding a string result twice.
        if (typeof value === "string" && DOUBLE_DECODED_TEXT.test(value)) {
          attributes = attributes.replace(' t="str"', ' t="inlineStr"');
          body = '<is><t xml:space="preserve">' + encodeCellText(value) + "</t></is>";
        }
        const style = row === 0 ? 1 : 1 + (shadedRows[row - 1] ? 2 : 0) + (wrappedColumns.has(column) ? 1 : 0);
        return `${tag} s="${style}"${attributes}${body}`;
      });
  });
  return new Uint8Array(CFB.write(archive, { fileType: "zip", type: "array", compression: true }));
}
