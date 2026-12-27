import type { ListFormatId } from '../types/receipt';

export interface ParsedReceiptLine {
  index: number;
  raw: string;
  text: string;
  checked: boolean;
}

const CHECKBOX_PREFIX_RE = /^\s*\[([ xX])\]\s*/;

/**
 * 解析小票每行内容，自动提取复选框勾选状态
 */
export function parseReceiptLines(content: string): ParsedReceiptLine[] {
  const lines = content.split('\n');
  return lines.map((raw, index) => {
    const match = raw.match(CHECKBOX_PREFIX_RE);
    if (match) {
      return {
        index,
        raw,
        text: raw.replace(CHECKBOX_PREFIX_RE, ''),
        checked: match[1].toLowerCase() === 'x',
      };
    }
    return {
      index,
      raw,
      text: raw,
      checked: false,
    };
  });
}

/**
 * 切换指定行的复选框勾选状态并返回新的文本内容
 */
export function toggleChecklistLine(content: string, targetIndex: number): string {
  const lines = content.split('\n');
  if (targetIndex < 0 || targetIndex >= lines.length) {
    return content;
  }

  const line = lines[targetIndex];
  const match = line.match(CHECKBOX_PREFIX_RE);
  if (match) {
    const isChecked = match[1].toLowerCase() === 'x';
    lines[targetIndex] = line.replace(CHECKBOX_PREFIX_RE, isChecked ? '[ ] ' : '[x] ');
  } else {
    lines[targetIndex] = `[x] ${line}`;
  }
  return lines.join('\n');
}

/**
 * 格式化清单序号或列表前缀
 */
export function getLinePrefix(format: ListFormatId, index: number): string {
  switch (format) {
    case 'bullet':
      return '•';
    case 'dash':
      return '—';
    case 'numbered':
      return `${index + 1}.`;
    default:
      return '';
  }
}

/**
 * 格式化热敏票据时间戳（固定宽度等宽风格）
 */
export function formatReceiptDateTime(timestamp: number): string {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}  ${hours}:${minutes}`;
}

/**
 * 格式化紧凑时间戳（用于「打开」页签窄列表，确保编号与时间完整不截断）
 */
export function formatReceiptShortDateTime(timestamp: number): string {
  const date = new Date(timestamp);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hours}:${minutes}`;
}

/**
 * 格式化四位票据流水号
 */
export function formatSerialNumber(serialNumber: number): string {
  return `NO.${String(serialNumber).padStart(4, '0')}`;
}

export interface BarcodeBar {
  x: number;
  width: number;
}

/**
 * 根据流水号生成确定性伪 Code-128 条形码几何数据，避免每次渲染闪烁
 */
export function generateBarcodeBars(serialNumber: number, seedOffset: number): BarcodeBar[] {
  const bars: BarcodeBar[] = [];
  let state = (serialNumber * 2654435761 + seedOffset * 1597334677) >>> 0;
  let cursor = 2;

  // 固定起始保护条
  bars.push({ x: cursor, width: 2 });
  cursor += 4;
  bars.push({ x: cursor, width: 1 });
  cursor += 3;

  while (cursor < 164) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const barWidth = (state % 3) + 1;
    const gapWidth = ((state >>> 4) % 3) + 1;
    bars.push({ x: cursor, width: barWidth });
    cursor += barWidth + gapWidth;
  }

  // 固定终止保护条
  bars.push({ x: 168, width: 1 });
  bars.push({ x: 171, width: 2 });
  return bars;
}
