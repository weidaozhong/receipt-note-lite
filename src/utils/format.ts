import type { ListFormatId } from '../types/receipt';

export interface ParsedReceiptLine {
  index: number;
  raw: string;
  kind: ListFormatId;
  prefix: string;
  text: string;
  checked: boolean;
}

const CHECKBOX_PREFIX_RE = /^\s*\[([ xX])\]\s*/;
const BULLET_PREFIX_RE = /^\s*(?:•|[-*])\s+/;
const DASH_PREFIX_RE = /^\s*—\s+/;
const NUMBERED_PREFIX_RE = /^\s*(\d+)([.、])\s*/;

const ANY_LIST_PREFIX_RE = /^\s*(?:\[[ xX]\]\s*|(?:•|[-*—])\s+|\d+[.、]\s*)/;

/**
 * 解析小票每行内容，支持同一张小票内自由混排纯文本、清单、圆点、短横与编号；
 * 同时向下兼容旧版未带行内前缀的小票数据
 */
export function parseReceiptLines(content: string, fallbackFormat: ListFormatId = 'plain'): ParsedReceiptLine[] {
  const lines = content.split('\n');
  let legacyVisibleIndex = -1;

  return lines.map((raw, index) => {
    if (!raw.trim()) {
      return { index, raw, kind: 'plain', prefix: '', text: '', checked: false };
    }

    const checkMatch = raw.match(CHECKBOX_PREFIX_RE);
    if (checkMatch) {
      return {
        index,
        raw,
        kind: 'checklist',
        prefix: '',
        text: raw.replace(CHECKBOX_PREFIX_RE, ''),
        checked: checkMatch[1].toLowerCase() === 'x',
      };
    }

    if (DASH_PREFIX_RE.test(raw)) {
      return {
        index,
        raw,
        kind: 'dash',
        prefix: '—',
        text: raw.replace(DASH_PREFIX_RE, ''),
        checked: false,
      };
    }

    if (BULLET_PREFIX_RE.test(raw)) {
      return {
        index,
        raw,
        kind: 'bullet',
        prefix: '•',
        text: raw.replace(BULLET_PREFIX_RE, ''),
        checked: false,
      };
    }

    const numMatch = raw.match(NUMBERED_PREFIX_RE);
    if (numMatch) {
      return {
        index,
        raw,
        kind: 'numbered',
        prefix: `${numMatch[1]}.`,
        text: raw.replace(NUMBERED_PREFIX_RE, ''),
        checked: false,
      };
    }

    // 兼容旧版未写入行内前缀的整张格式小票
    legacyVisibleIndex += 1;
    if (fallbackFormat === 'checklist') {
      return { index, raw, kind: 'checklist', prefix: '', text: raw, checked: false };
    }
    if (fallbackFormat === 'bullet' || fallbackFormat === 'dash' || fallbackFormat === 'numbered') {
      return {
        index,
        raw,
        kind: fallbackFormat,
        prefix: getLinePrefix(fallbackFormat, legacyVisibleIndex),
        text: raw,
        checked: false,
      };
    }

    return { index, raw, kind: 'plain', prefix: '', text: raw, checked: false };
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
 * 检测指定行当前的格式类型（用于高亮工具栏按钮）
 */
export function detectLineFormat(line: string): ListFormatId {
  if (CHECKBOX_PREFIX_RE.test(line)) return 'checklist';
  if (DASH_PREFIX_RE.test(line)) return 'dash';
  if (BULLET_PREFIX_RE.test(line)) return 'bullet';
  if (NUMBERED_PREFIX_RE.test(line)) return 'numbered';
  return 'plain';
}

/**
 * 检测光标所在行的当前格式
 */
export function detectFormatAtCursor(content: string, cursorPos: number): ListFormatId {
  const safePos = Math.max(0, Math.min(content.length, cursorPos));
  const lineStart = content.lastIndexOf('\n', safePos - 1) + 1;
  const lineEndIdx = content.indexOf('\n', safePos);
  const lineEnd = lineEndIdx === -1 ? content.length : lineEndIdx;
  return detectLineFormat(content.slice(lineStart, lineEnd));
}

/**
 * 对当前光标所在行或选区内的多行应用/切换指定格式（支持同一张小票内任意混合格式）
 */
export function applyFormatToSelection(
  content: string,
  selStart: number,
  selEnd: number,
  targetFormat: ListFormatId,
): { content: string; selectionStart: number; selectionEnd: number } {
  const lines = content.split('\n');
  // 计算每个换行符的起始字符偏移，定位选区覆盖的行范围
  const lineStarts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    lineStarts.push(offset);
    offset += line.length + 1;
  }

  const findLineIndex = (pos: number): number => {
    for (let i = lineStarts.length - 1; i >= 0; i -= 1) {
      if (pos >= lineStarts[i]) return i;
    }
    return 0;
  };

  const startLine = findLineIndex(Math.max(0, Math.min(content.length, selStart)));
  const effectiveEnd = selEnd > selStart && content[selEnd - 1] === '\n' ? selEnd - 1 : selEnd;
  const endLine = findLineIndex(Math.max(0, Math.min(content.length, effectiveEnd)));

  // 如果上一行已经是编号，新增编号时顺延序号
  let nextNum = 1;
  if (targetFormat === 'numbered' && startLine > 0) {
    const prevMatch = lines[startLine - 1].match(NUMBERED_PREFIX_RE);
    if (prevMatch) {
      nextNum = Number.parseInt(prevMatch[1], 10) + 1;
    }
  }

  let startDelta = 0;
  let totalDelta = 0;

  for (let i = startLine; i <= endLine; i += 1) {
    const orig = lines[i];
    const stripped = orig.replace(ANY_LIST_PREFIX_RE, '');
    // 多行选中时跳过纯空行；单行空行直接插入前缀方便用户立刻接着输入
    if (startLine !== endLine && !orig.trim()) {
      continue;
    }

    let nextLine = stripped;
    if (targetFormat === 'checklist') {
      nextLine = `[ ] ${stripped}`;
    } else if (targetFormat === 'bullet') {
      nextLine = `• ${stripped}`;
    } else if (targetFormat === 'dash') {
      nextLine = `— ${stripped}`;
    } else if (targetFormat === 'numbered') {
      nextLine = `${nextNum}. ${stripped}`;
      nextNum += 1;
    }

    const delta = nextLine.length - orig.length;
    if (i === startLine) startDelta = delta;
    totalDelta += delta;
    lines[i] = nextLine;
  }

  const nextContent = lines.join('\n');
  const nextStart = Math.max(0, Math.min(nextContent.length, selStart + startDelta));
  const nextEnd = Math.max(nextStart, Math.min(nextContent.length, selEnd + totalDelta));
  return { content: nextContent, selectionStart: nextStart, selectionEnd: nextEnd };
}

/**
 * 在列表行末尾按 Enter 时自动续接同格式前缀；空前缀行再按一次 Enter 自动退出列表恢复纯文本
 */
export function handleListEnterKey(
  content: string,
  selStart: number,
  selEnd: number,
): { content: string; cursor: number } | null {
  if (selStart !== selEnd) return null;
  const lineStart = content.lastIndexOf('\n', selStart - 1) + 1;
  const lineEndIdx = content.indexOf('\n', selStart);
  const lineEnd = lineEndIdx === -1 ? content.length : lineEndIdx;
  const currentLine = content.slice(lineStart, lineEnd);

  const checkMatch = currentLine.match(CHECKBOX_PREFIX_RE);
  if (checkMatch) {
    if (!currentLine.replace(CHECKBOX_PREFIX_RE, '').trim()) {
      const next = content.slice(0, lineStart) + content.slice(lineEnd);
      return { content: next, cursor: lineStart };
    }
    const insert = '\n[ ] ';
    return { content: content.slice(0, selStart) + insert + content.slice(selEnd), cursor: selStart + insert.length };
  }

  if (DASH_PREFIX_RE.test(currentLine)) {
    if (!currentLine.replace(DASH_PREFIX_RE, '').trim()) {
      const next = content.slice(0, lineStart) + content.slice(lineEnd);
      return { content: next, cursor: lineStart };
    }
    const insert = '\n— ';
    return { content: content.slice(0, selStart) + insert + content.slice(selEnd), cursor: selStart + insert.length };
  }

  if (BULLET_PREFIX_RE.test(currentLine)) {
    if (!currentLine.replace(BULLET_PREFIX_RE, '').trim()) {
      const next = content.slice(0, lineStart) + content.slice(lineEnd);
      return { content: next, cursor: lineStart };
    }
    const insert = '\n• ';
    return { content: content.slice(0, selStart) + insert + content.slice(selEnd), cursor: selStart + insert.length };
  }

  const numMatch = currentLine.match(NUMBERED_PREFIX_RE);
  if (numMatch) {
    if (!currentLine.replace(NUMBERED_PREFIX_RE, '').trim()) {
      const next = content.slice(0, lineStart) + content.slice(lineEnd);
      return { content: next, cursor: lineStart };
    }
    const nextNum = Number.parseInt(numMatch[1], 10) + 1;
    const insert = `\n${nextNum}${numMatch[2]} `;
    return { content: content.slice(0, selStart) + insert + content.slice(selEnd), cursor: selStart + insert.length };
  }

  return null;
}

/**
 * 将旧版整张格式的小票文本展开为带行内前缀的混排文本，便于载入重打或原位编辑时完整保留格式
 */
export function materializeInlineFormat(content: string, format: ListFormatId): string {
  if (format === 'plain') return content;
  const parsed = parseReceiptLines(content, format);
  return parsed
    .map((line) => {
      if (!line.text.trim()) return '';
      if (line.kind === 'checklist') return `${line.checked ? '[x] ' : '[ ] '}${line.text}`;
      if (line.kind === 'bullet') return `• ${line.text}`;
      if (line.kind === 'dash') return `— ${line.text}`;
      if (line.kind === 'numbered') return `${line.prefix} ${line.text}`;
      return line.text;
    })
    .join('\n');
}

/**
 * 生成适合直接粘贴到微信/飞书/文档的清爽纯文本（将 [ ] / [x] 自动转为 ☐ / ☑）
 */
export function formatReceiptPlainText(
  title: string,
  content: string,
  fallbackFormat: ListFormatId = 'plain',
): string {
  const lines = parseReceiptLines(content, fallbackFormat);
  const formattedBody = lines
    .map((line) => {
      if (!line.text.trim()) return '';
      if (line.kind === 'checklist') return `${line.checked ? '☑' : '☐'} ${line.text}`;
      if (line.prefix) return `${line.prefix} ${line.text}`;
      return line.text;
    })
    .join('\n')
    .replace(/\s+$/, '');

  return [title.trim(), formattedBody].filter(Boolean).join('\n');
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

  bars.push({ x: 168, width: 1 });
  bars.push({ x: 171, width: 2 });
  return bars;
}
