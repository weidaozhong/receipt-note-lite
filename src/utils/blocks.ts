import type { ListFormatId, ReceiptBlock, ReceiptItem } from '../types/receipt';
import { parseReceiptLines } from './format';

let blockSeq = 0;

export function createBlockId(): string {
  blockSeq += 1;
  return `b-${Date.now().toString(36)}-${blockSeq.toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
}

export function createTextBlock(text = '', kind: ListFormatId = 'plain', checked = false): ReceiptBlock {
  return { id: createBlockId(), type: 'text', kind, text, ...(kind === 'checklist' ? { checked } : {}) };
}

export function createImageBlock(src: string): ReceiptBlock {
  return { id: createBlockId(), type: 'image', src };
}

/**
 * 将纯文本（含用户直接粘贴的 1. / • / [ ] 等格式行）解析为结构化文本块
 */
export function textToBlocks(text: string, fallbackFormat: ListFormatId = 'plain'): ReceiptBlock[] {
  const parsed = parseReceiptLines(text, fallbackFormat);
  if (parsed.length === 0) return [createTextBlock()];
  return parsed.map((line) => createTextBlock(line.text, line.kind, line.checked));
}

/**
 * 将任意小票（新版带 blocks 或旧版仅有 content/images）统一还原为块序列
 */
export function receiptToBlocks(
  receipt: Pick<ReceiptItem, 'content' | 'format' | 'images' | 'blocks'>,
): ReceiptBlock[] {
  if (Array.isArray(receipt.blocks) && receipt.blocks.length > 0) {
    return receipt.blocks.map((block) =>
      block.type === 'image'
        ? { id: block.id || createBlockId(), type: 'image', src: block.src }
        : {
            id: block.id || createBlockId(),
            type: 'text',
            kind: block.kind,
            text: block.text,
            ...(block.kind === 'checklist' ? { checked: Boolean(block.checked) } : {}),
          },
    );
  }

  const blocks: ReceiptBlock[] = [];
  if (receipt.content.length > 0) {
    blocks.push(...textToBlocks(receipt.content, receipt.format));
  }
  if (receipt.images && receipt.images.length > 0) {
    for (const src of receipt.images) {
      blocks.push(createImageBlock(src));
    }
  }
  return blocks.length > 0 ? blocks : [createTextBlock()];
}

/**
 * 计算每个编号块的连续序号：
 * - 中间插入图片或纯空行（段落留白）不会打断序号连续性
 * - 遇到非空的非编号文本块（如新段落标题、圆点、清单）才重置为 1.
 */
export function computeNumberedLabels(blocks: ReceiptBlock[]): Map<string, string> {
  const map = new Map<string, string>();
  let num = 0;
  for (const block of blocks) {
    if (block.type === 'image') continue;
    if (block.kind === 'numbered') {
      num += 1;
      map.set(block.id, `${num}.`);
    } else if (block.kind === 'plain' && block.text.trim().length === 0) {
      // 纯空行仅做段落间距留白，不重置编号
      continue;
    } else {
      num = 0;
    }
  }
  return map;
}

/**
 * 从块序列派生纯文本镜像（供搜索、字数统计与旧版兼容）
 */
export function blocksToContent(blocks: ReceiptBlock[]): string {
  const numLabels = computeNumberedLabels(blocks);
  return blocks
    .filter((b): b is Extract<ReceiptBlock, { type: 'text' }> => b.type === 'text')
    .map((block) => {
      if (!block.text.trim()) return '';
      if (block.kind === 'checklist') return `${block.checked ? '[x] ' : '[ ] '}${block.text}`;
      if (block.kind === 'bullet') return `• ${block.text}`;
      if (block.kind === 'dash') return `— ${block.text}`;
      if (block.kind === 'numbered') return `${numLabels.get(block.id) ?? '1.'} ${block.text}`;
      return block.text;
    })
    .join('\n')
    .replace(/\s+$/, '');
}

/**
 * 从块序列提取全部图片引用（供外部存盘与孤立文件清理）
 */
export function blocksToImages(blocks: ReceiptBlock[]): string[] {
  return blocks
    .filter((b): b is Extract<ReceiptBlock, { type: 'image' }> => b.type === 'image')
    .map((b) => b.src);
}

/**
 * 判断块序列是否包含可打印的有效内容（任意非空文字或任意图片）
 */
export function hasBlockContent(blocks: ReceiptBlock[]): boolean {
  return blocks.some((b) => (b.type === 'image' ? Boolean(b.src) : b.text.trim().length > 0));
}

/**
 * 清理打印前首尾多余的纯空文本块，保留中间人为留白与全部图文块
 */
export function trimBlocksForPrint(blocks: ReceiptBlock[]): ReceiptBlock[] {
  let start = 0;
  let end = blocks.length - 1;
  while (start <= end) {
    const b = blocks[start];
    if (b.type === 'text' && !b.text.trim()) start += 1;
    else break;
  }
  while (end >= start) {
    const b = blocks[end];
    if (b.type === 'text' && !b.text.trim()) end -= 1;
    else break;
  }
  return start <= end ? blocks.slice(start, end + 1) : [];
}

/**
 * 切换指定块 ID 或索引的勾选状态
 */
export function toggleChecklistBlock(blocks: ReceiptBlock[], targetIdOrIndex: string | number): ReceiptBlock[] {
  return blocks.map((block, index) => {
    const matched = typeof targetIdOrIndex === 'number' ? index === targetIdOrIndex : block.id === targetIdOrIndex;
    if (!matched || block.type !== 'text' || block.kind !== 'checklist') return block;
    return { ...block, checked: !block.checked };
  });
}

/**
 * 在指定文本块的光标位置插入图片块：
 * - 若插在文字后面，自动换行把图片放在下一行，并在图片下方保证有可继续输入的文本行；
 * - 若插在文字中间，自动将前后文字拆成两段，图片置于中间；
 * - 若插在空行，直接在该位置落图并在下方补可输入行
 */
export function insertImagesAtCursor(
  blocks: ReceiptBlock[],
  activeBlockId: string | null,
  cursorOffset: number | null,
  srcs: string[],
): { blocks: ReceiptBlock[]; focusBlockId: string; focusOffset: number } {
  if (srcs.length === 0) {
    const fallbackId = activeBlockId ?? blocks[0]?.id ?? '';
    return { blocks, focusBlockId: fallbackId, focusOffset: cursorOffset ?? 0 };
  }

  const next = [...blocks];
  const imgBlocks = srcs.map((src) => createImageBlock(src));

  let targetIndex = activeBlockId ? next.findIndex((b) => b.id === activeBlockId) : -1;
  if (targetIndex === -1) {
    // 默认找最后一个块
    targetIndex = next.length - 1;
  }

  if (targetIndex < 0) {
    const trailing = createTextBlock();
    return { blocks: [...imgBlocks, trailing], focusBlockId: trailing.id, focusOffset: 0 };
  }

  const target = next[targetIndex];
  if (target.type === 'image') {
    next.splice(targetIndex + 1, 0, ...imgBlocks);
    const afterIdx = targetIndex + 1 + imgBlocks.length;
    if (!next[afterIdx] || next[afterIdx].type !== 'text') {
      const trailing = createTextBlock();
      next.splice(afterIdx, 0, trailing);
      return { blocks: next, focusBlockId: trailing.id, focusOffset: 0 };
    }
    return { blocks: next, focusBlockId: next[afterIdx].id, focusOffset: 0 };
  }

  const text = target.text;
  const pos = Math.max(0, Math.min(text.length, cursorOffset ?? text.length));

  // 空行：直接替换该空行为图片，并在图片后留一个空白可输入行
  if (text.length === 0) {
    const trailing = createTextBlock('', target.kind === 'plain' ? 'plain' : target.kind);
    next.splice(targetIndex, 1, ...imgBlocks, trailing);
    return { blocks: next, focusBlockId: trailing.id, focusOffset: 0 };
  }

  // 光标在行首：把图片插在该段文字正上方
  if (pos === 0) {
    next.splice(targetIndex, 0, ...imgBlocks);
    return { blocks: next, focusBlockId: target.id, focusOffset: 0 };
  }

  // 光标在文字末尾：自动换行，将图片放在该段文字的下一行，并在下方确保有输入行
  if (pos >= text.length) {
    next.splice(targetIndex + 1, 0, ...imgBlocks);
    const afterIdx = targetIndex + 1 + imgBlocks.length;
    if (!next[afterIdx] || next[afterIdx].type !== 'text') {
      const trailing = createTextBlock();
      next.splice(afterIdx, 0, trailing);
      return { blocks: next, focusBlockId: trailing.id, focusOffset: 0 };
    }
    return { blocks: next, focusBlockId: next[afterIdx].id, focusOffset: 0 };
  }

  // 光标在文字中间：拆为前后两段，图片自动换行插在两段之间
  const before = text.slice(0, pos);
  const after = text.slice(pos);
  const afterBlock = createTextBlock(after, 'plain');
  next[targetIndex] = { ...target, text: before };
  next.splice(targetIndex + 1, 0, ...imgBlocks, afterBlock);
  return { blocks: next, focusBlockId: afterBlock.id, focusOffset: 0 };
}

/**
 * 判断某文本块是否是引导标题行（例如「备选：」「今日待办：」「请担任采访者来采访我：」）
 */
export function isLeadInHeadingText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return /[:：]$/.test(trimmed);
}

/**
 * 为整篇小票智能挑选应当转为列表项的文本块 ID：
 * - 跳过以冒号结尾的引导标题行（如「备选：」）
 * - 若全文被空行拆分为多个段落组，且存在冒号引导或 2 行以上的列表组，则不误伤空行后孤立的单行备注
 */
export function pickSmartBatchFormatIds(blocks: ReceiptBlock[], targetFormat: ListFormatId): Set<string> {
  const ids = new Set<string>();
  const nonEmptyTexts = blocks.filter(
    (b): b is Extract<ReceiptBlock, { type: 'text' }> => b.type === 'text' && b.text.trim().length > 0,
  );
  if (nonEmptyTexts.length === 0) {
    const first = blocks.find((b) => b.type === 'text');
    if (first) ids.add(first.id);
    return ids;
  }

  // 切回纯文本时恢复全部文本块
  if (targetFormat === 'plain') {
    for (const b of nonEmptyTexts) ids.add(b.id);
    return ids;
  }

  // 按空行 / 图片块切分为若干连续文本组
  const groups: Extract<ReceiptBlock, { type: 'text' }>[][] = [];
  let current: Extract<ReceiptBlock, { type: 'text' }>[] = [];
  for (const b of blocks) {
    if (b.type === 'text' && b.text.trim().length > 0) {
      current.push(b);
    } else if (current.length > 0) {
      groups.push(current);
      current = [];
    }
  }
  if (current.length > 0) groups.push(current);

  const hasMultiLineGroup = groups.some((g) => g.length >= 2);

  for (const group of groups) {
    // 存在多行列表组时，跳过空行之外孤立的单行总结/备注，避免每行都被强制套上勾选框
    if (hasMultiLineGroup && groups.length > 1 && group.length === 1) {
      continue;
    }
    group.forEach((block, idx) => {
      const hasNextInGroup = idx < group.length - 1;
      if (hasNextInGroup && isLeadInHeadingText(block.text)) {
        return;
      }
      ids.add(block.id);
    });
  }

  // 兜底：若全部被跳过，仍保留非空文本块
  if (ids.size === 0) {
    for (const b of nonEmptyTexts) ids.add(b.id);
  }
  return ids;
}

/**
 * 将指定 ID 集合内的文本块切换为目标格式
 */
export function applyFormatToBlocks(
  blocks: ReceiptBlock[],
  targetIds: Set<string>,
  targetFormat: ListFormatId,
  skipLeadInHeadings = false,
): ReceiptBlock[] {
  return blocks.map((block, index) => {
    if (block.type !== 'text' || !targetIds.has(block.id)) return block;
    if (skipLeadInHeadings && targetFormat !== 'plain' && isLeadInHeadingText(block.text)) {
      const nextBlock = blocks[index + 1];
      if (nextBlock && nextBlock.type === 'text' && nextBlock.text.trim().length > 0) {
        return { ...block, kind: 'plain', checked: undefined };
      }
    }
    return {
      ...block,
      kind: targetFormat,
      checked: targetFormat === 'checklist' ? Boolean(block.checked) : undefined,
    };
  });
}

/**
 * 生成适合直接粘贴到微信/飞书/文档的清爽纯文本（清单自动转为 ☐ / ☑）
 */
export function blocksToPlainText(title: string, blocks: ReceiptBlock[]): string {
  const numLabels = computeNumberedLabels(blocks);
  const body = blocks
    .filter((b): b is Extract<ReceiptBlock, { type: 'text' }> => b.type === 'text')
    .map((block) => {
      if (!block.text.trim()) return '';
      if (block.kind === 'checklist') return `${block.checked ? '☑' : '☐'} ${block.text}`;
      if (block.kind === 'bullet') return `• ${block.text}`;
      if (block.kind === 'dash') return `— ${block.text}`;
      if (block.kind === 'numbered') return `${numLabels.get(block.id) ?? '1.'} ${block.text}`;
      return block.text;
    })
    .join('\n')
    .replace(/\s+$/, '');

  return [title.trim(), body].filter(Boolean).join('\n');
}
