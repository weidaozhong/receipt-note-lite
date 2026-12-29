import type { ReceiptBlock, ReceiptItem } from '../types/receipt';
import { FONT_FAMILY_CSS, PAPER_THEMES, RECEIPT_WIDTH_PX, TEXT_SIZE_PX } from '../constants/themes';
import { computeNumberedLabels, receiptToBlocks } from './blocks';
import { formatReceiptDateTime, formatSerialNumber, generateBarcodeBars } from './format';
import { isTauriRuntime, resolveReceiptImageSrc, savePngWithNativeDialog } from './tauri-bridge';

interface SaveFilePickerWritable {
  write: (data: Blob) => Promise<void>;
  close: () => Promise<void>;
}

interface SaveFilePickerHandle {
  createWritable: () => Promise<SaveFilePickerWritable>;
}

interface WindowWithFilePicker extends Window {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<SaveFilePickerHandle>;
}

function buildDefaultPngFileName(receipt: ReceiptItem): string {
  const serial = String(receipt.serialNumber).padStart(4, '0');
  const rawTitle = receipt.title.trim().replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '-').slice(0, 28);
  return rawTitle ? `${rawTitle}-${serial}.png` : `receipt-${serial}.png`;
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  if (!text) return [''];
  const result: string[] = [];
  let current = '';

  for (const ch of text) {
    const next = current + ch;
    if (ctx.measureText(next).width > maxWidth && current.length > 0) {
      result.push(current);
      current = ch;
    } else {
      current = next;
    }
  }
  if (current) result.push(current);
  return result;
}

function traceSerratedPaperPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const toothW = 9;
  const toothH = 4.5;
  const count = Math.max(8, Math.round(w / toothW));
  const step = w / count;

  ctx.beginPath();
  ctx.moveTo(x, y + toothH);
  for (let i = 0; i < count; i += 1) {
    ctx.lineTo(x + (i + 0.5) * step, y);
    ctx.lineTo(x + (i + 1) * step, y + toothH);
  }
  ctx.lineTo(x + w, y + h - toothH);
  for (let i = count; i > 0; i -= 1) {
    ctx.lineTo(x + (i - 0.5) * step, y + h);
    ctx.lineTo(x + (i - 1) * step, y + h - toothH);
  }
  ctx.closePath();
}

function drawAccent(ctx: CanvasRenderingContext2D, receipt: ReceiptItem, px: number, py: number, pw: number): void {
  if (receipt.accent === 'none') return;

  if (receipt.accent.startsWith('tape-')) {
    ctx.save();
    ctx.translate(px + pw / 2, py + 2);
    ctx.rotate(-0.04);
    const tw = 76;
    const th = 18;
    const colorMap: Record<string, string> = {
      'tape-grid': 'rgba(244, 216, 140, 0.9)',
      'tape-kraft': 'rgba(188, 146, 94, 0.92)',
      'tape-mint': 'rgba(160, 214, 190, 0.88)',
    };
    ctx.fillStyle = colorMap[receipt.accent] ?? 'rgba(244, 216, 140, 0.9)';
    ctx.fillRect(-tw / 2, -th / 2, tw, th);
    if (receipt.accent === 'tape-grid') {
      ctx.strokeStyle = 'rgba(170, 120, 40, 0.25)';
      ctx.lineWidth = 1;
      for (let gx = -tw / 2 + 6; gx < tw / 2; gx += 6) {
        ctx.beginPath();
        ctx.moveTo(gx, -th / 2);
        ctx.lineTo(gx, th / 2);
        ctx.stroke();
      }
      for (let gy = -th / 2 + 6; gy < th / 2; gy += 6) {
        ctx.beginPath();
        ctx.moveTo(-tw / 2, gy);
        ctx.lineTo(tw / 2, gy);
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.translate(px + pw - 10, py + 10);
  ctx.rotate(receipt.accent === 'sticker-star' ? -0.22 : 0.16);
  const r = 19;

  if (receipt.accent === 'sticker-star') {
    ctx.strokeStyle = 'rgba(210, 73, 47, 0.86)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(210, 73, 47, 0.86)';
    ctx.beginPath();
    for (let i = 0; i < 5; i += 1) {
      const a1 = ((i * 72 - 90) * Math.PI) / 180;
      const a2 = (((i * 72 + 36) - 90) * Math.PI) / 180;
      const fn = i === 0 ? 'moveTo' : 'lineTo';
      ctx[fn](Math.cos(a1) * 9.5, Math.sin(a1) * 9.5);
      ctx.lineTo(Math.cos(a2) * 4.2, Math.sin(a2) * 4.2);
    }
    ctx.closePath();
    ctx.fill();
  } else {
    const bgMap: Record<string, { bg: string; stroke: string; dot: string }> = {
      'sticker-coffee': { bg: '#F7EBDD', stroke: '#5B3B26', dot: '#8A5A3C' },
      'sticker-cat': { bg: '#FFF6E5', stroke: '#2D2A26', dot: '#F1A660' },
      'sticker-clover': { bg: '#EDF6EC', stroke: '#2E6B47', dot: '#5DAE72' },
    };
    const palette = bgMap[receipt.accent] ?? bgMap['sticker-coffee'];
    ctx.fillStyle = palette.bg;
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = palette.dot;
    if (receipt.accent === 'sticker-clover') {
      [
        [-4.5, -4],
        [4.5, -4],
        [-4.5, 4],
        [4.5, 4],
      ].forEach(([cx, cy]) => {
        ctx.beginPath();
        ctx.arc(cx, cy, 4.6, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (receipt.accent === 'sticker-coffee') {
      ctx.fillRect(-7, -3, 13, 10);
      ctx.strokeRect(-7, -3, 13, 10);
    } else {
      ctx.beginPath();
      ctx.arc(0, 2, 8.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

type ExportItem =
  | { type: 'blank' }
  | { type: 'text'; kind: Extract<ReceiptBlock, { type: 'text' }>['kind']; checked: boolean; prefix: string; gutterW: number; wrapped: string[] }
  | { type: 'image'; img: HTMLImageElement; width: number; height: number };

/**
 * 零依赖按块顺序将热敏小票（含混排格式与任意位置插图）导出为 2× 高清 PNG 并弹出系统「另存为」窗口
 */
export async function exportReceiptAsPng(receipt: ReceiptItem): Promise<boolean> {
  const paper = PAPER_THEMES[receipt.paperColor] ?? PAPER_THEMES.thermal;
  const paperWidth = receipt.customWidth ?? RECEIPT_WIDTH_PX[receipt.width] ?? 256;
  const fontSize = TEXT_SIZE_PX[receipt.textSize] ?? 15.5;
  const lineHeight = Math.round(fontSize * 1.56);
  const bodyFont = `${fontSize}px ${FONT_FAMILY_CSS[receipt.fontFamily] ?? FONT_FAMILY_CSS.mono}`;
  const titleFont = `700 ${Math.round(fontSize * 1.12)}px ${FONT_FAMILY_CSS[receipt.fontFamily] ?? FONT_FAMILY_CSS.mono}`;
  const monoFont = `10.5px "Cascadia Mono", Consolas, "Microsoft YaHei UI", monospace`;

  const margin = 24;
  const padX = 16;
  const innerW = paperWidth - padX * 2;
  const blocks = receiptToBlocks(receipt);
  const numberedLabels = computeNumberedLabels(blocks);

  const textBlocks = blocks.filter(
    (b): b is Extract<ReceiptBlock, { type: 'text' }> => b.type === 'text' && b.text.trim().length > 0,
  );
  const checklistBlocks = textBlocks.filter((b) => b.kind === 'checklist');
  const doneCount = checklistBlocks.filter((b) => b.checked).length;
  const imageCount = blocks.filter((b) => b.type === 'image').length;
  const totalItems = textBlocks.length + (textBlocks.length === 0 ? imageCount : 0);

  // 预加载全部图片块
  const imageMap = new Map<string, HTMLImageElement>();
  await Promise.all(
    blocks.map(async (b) => {
      if (b.type !== 'image') return;
      const url = await resolveReceiptImageSrc(b.src);
      if (!url) return;
      const img = await loadImageElement(url);
      if (img) imageMap.set(b.id, img);
    }),
  );

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) return false;

  mctx.font = titleFont;
  const wrappedTitle = receipt.title.trim() ? wrapText(mctx, receipt.title.trim(), innerW) : [];

  mctx.font = bodyFont;
  const exportItems: ExportItem[] = [];
  for (const block of blocks) {
    if (block.type === 'image') {
      const img = imageMap.get(block.id);
      if (!img) continue;
      const natW = Math.max(1, img.naturalWidth);
      const natH = Math.max(1, img.naturalHeight);
      // 按原比例紧凑缩放（竖图限制合适展示高度、外框紧贴图片，无两侧灰边）
      let drawW = Math.min(innerW, natW);
      let drawH = Math.round(drawW * (natH / natW));
      const maxImgH = 240;
      if (drawH > maxImgH) {
        drawH = maxImgH;
        drawW = Math.max(48, Math.round(drawH * (natW / natH)));
      }
      exportItems.push({ type: 'image', img, width: drawW, height: drawH });
      continue;
    }
    if (!block.text.trim()) {
      exportItems.push({ type: 'blank' });
      continue;
    }
    const prefix =
      block.kind === 'bullet'
        ? '•'
        : block.kind === 'dash'
          ? '—'
          : block.kind === 'numbered'
            ? numberedLabels.get(block.id) ?? '1.'
            : '';
    const gutterW =
      block.kind === 'plain' ? 0 : block.kind === 'numbered' ? Math.max(24, Math.ceil(mctx.measureText(prefix).width) + 8) : 20;
    exportItems.push({
      type: 'text',
      kind: block.kind,
      checked: Boolean(block.checked),
      prefix,
      gutterW,
      wrapped: wrapText(mctx, block.text, innerW - gutterW),
    });
  }

  let paperH = 22 + 16;
  if (receipt.showDateTime) paperH += 16;
  paperH += 18;
  if (wrappedTitle.length > 0) paperH += wrappedTitle.length * (lineHeight + 2) + 6;
  for (const item of exportItems) {
    if (item.type === 'blank') paperH += Math.round(fontSize * 0.6);
    else if (item.type === 'image') paperH += item.height + 12;
    else paperH += item.wrapped.length * lineHeight + 3;
  }
  paperH += 20;
  paperH += 18;
  if (receipt.showBarcode) paperH += 48;
  paperH += 22;

  const dpr = 2;
  const canvasW = paperWidth + margin * 2;
  const canvasH = paperH + margin * 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(canvasW * dpr);
  canvas.height = Math.ceil(canvasH * dpr);

  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.scale(dpr, dpr);

  ctx.save();
  ctx.shadowColor = 'rgba(55, 42, 28, 0.2)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 7;
  traceSerratedPaperPath(ctx, margin, margin, paperWidth, paperH);
  ctx.fillStyle = paper.bg;
  ctx.fill();
  ctx.restore();

  const px = margin;
  const py = margin;
  let cursorY = py + 24;

  const serialOffsetRight = receipt.accent.startsWith('sticker-') ? 24 : 0;
  ctx.font = `800 ${monoFont}`;
  ctx.fillStyle = paper.ink;
  ctx.textBaseline = 'top';
  ctx.fillText('RECEIPT NOTE', px + padX, cursorY);

  ctx.font = monoFont;
  ctx.fillStyle = paper.inkMuted;
  ctx.textAlign = 'right';
  ctx.fillText(formatSerialNumber(receipt.serialNumber), px + paperWidth - padX - serialOffsetRight, cursorY);
  ctx.textAlign = 'left';
  cursorY += 16;

  if (receipt.showDateTime) {
    ctx.fillText(formatReceiptDateTime(receipt.createdAt), px + padX, cursorY);
    cursorY += 16;
  }

  const drawDashedRule = (y: number) => {
    ctx.save();
    ctx.strokeStyle = paper.divider;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(px + padX, y);
    ctx.lineTo(px + paperWidth - padX, y);
    ctx.stroke();
    ctx.restore();
  };

  drawDashedRule(cursorY + 6);
  cursorY += 16;

  if (wrappedTitle.length > 0) {
    ctx.font = titleFont;
    ctx.fillStyle = paper.ink;
    for (const line of wrappedTitle) {
      ctx.fillText(line, px + padX, cursorY);
      cursorY += lineHeight + 2;
    }
    cursorY += 4;
  }

  ctx.font = bodyFont;
  for (const item of exportItems) {
    if (item.type === 'blank') {
      cursorY += Math.round(fontSize * 0.6);
      continue;
    }

    if (item.type === 'image') {
      cursorY += 5;
      const imgX = px + padX + Math.round((innerW - item.width) / 2);
      ctx.save();
      drawRoundedRectPath(ctx, imgX, cursorY, item.width, item.height, 6);
      ctx.clip();
      ctx.drawImage(item.img, imgX, cursorY, item.width, item.height);
      ctx.restore();
      ctx.save();
      drawRoundedRectPath(ctx, imgX, cursorY, item.width, item.height, 6);
      ctx.strokeStyle = paper.divider;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      cursorY += item.height + 7;
      continue;
    }

    if (item.kind === 'checklist') {
      const boxY = cursorY + Math.round((lineHeight - 12) / 2);
      ctx.save();
      ctx.strokeStyle = paper.ink;
      ctx.lineWidth = 1.3;
      if (item.checked) {
        ctx.fillStyle = paper.ink;
        ctx.globalAlpha = 0.78;
        ctx.fillRect(px + padX, boxY, 12, 12);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = paper.bg;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(px + padX + 2.5, boxY + 6);
        ctx.lineTo(px + padX + 5.2, boxY + 8.6);
        ctx.lineTo(px + padX + 9.6, boxY + 3.4);
        ctx.stroke();
      } else {
        ctx.strokeRect(px + padX, boxY, 12, 12);
      }
      ctx.restore();
    } else if (item.prefix) {
      ctx.fillStyle = paper.inkMuted;
      ctx.fillText(item.prefix, px + padX, cursorY);
    }

    ctx.fillStyle = item.checked ? paper.inkMuted : paper.ink;
    for (const seg of item.wrapped) {
      ctx.fillText(seg, px + padX + item.gutterW, cursorY);
      if (item.checked) {
        const w = ctx.measureText(seg).width;
        ctx.save();
        ctx.strokeStyle = paper.inkMuted;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px + padX + item.gutterW, cursorY + fontSize * 0.58);
        ctx.lineTo(px + padX + item.gutterW + w, cursorY + fontSize * 0.58);
        ctx.stroke();
        ctx.restore();
      }
      cursorY += lineHeight;
    }
    cursorY += 3;
  }

  drawDashedRule(cursorY + 6);
  cursorY += 16;

  ctx.font = monoFont;
  ctx.fillStyle = paper.inkMuted;
  ctx.fillText(`ITEMS ${String(totalItems).padStart(2, '0')}`, px + padX, cursorY);
  ctx.textAlign = 'right';
  const rightSummary =
    checklistBlocks.length > 0
      ? `DONE ${String(doneCount).padStart(2, '0')}/${String(checklistBlocks.length).padStart(2, '0')}`
      : '* KEEP NEARBY *';
  ctx.fillText(rightSummary, px + paperWidth - padX, cursorY);
  ctx.textAlign = 'left';
  cursorY += 18;

  if (receipt.showBarcode) {
    const bars = generateBarcodeBars(receipt.serialNumber, receipt.createdAt % 97);
    const bcWidth = innerW * 0.84;
    const bcLeft = px + (paperWidth - bcWidth) / 2;
    const scaleX = bcWidth / 176;
    ctx.fillStyle = paper.ink;
    ctx.save();
    ctx.globalAlpha = 0.86;
    for (const bar of bars) {
      ctx.fillRect(bcLeft + bar.x * scaleX, cursorY, bar.width * scaleX, 28);
    }
    ctx.restore();
    ctx.fillStyle = paper.inkMuted;
    ctx.font = '9px "Cascadia Mono", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      `00${String(receipt.serialNumber).padStart(4, '0')}${String(receipt.createdAt).slice(-6)}`,
      px + paperWidth / 2,
      cursorY + 32,
    );
    ctx.textAlign = 'left';
  }

  drawAccent(ctx, receipt, px, py, paperWidth);

  const fileName = buildDefaultPngFileName(receipt);
  const blob = await canvasToPngBlob(canvas);
  if (!blob) return false;

  if (isTauriRuntime()) {
    const buffer = await blob.arrayBuffer();
    return savePngWithNativeDialog(fileName, new Uint8Array(buffer));
  }

  const pickerWin = window as WindowWithFilePicker;
  if (typeof pickerWin.showSaveFilePicker === 'function') {
    try {
      const handle = await pickerWin.showSaveFilePicker({
        suggestedName: fileName,
        types: [{ description: 'PNG 图片', accept: { 'image/png': ['.png'] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return true;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return false;
      }
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = fileName;
  link.href = objectUrl;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  return true;
}
