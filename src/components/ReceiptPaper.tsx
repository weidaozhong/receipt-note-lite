import { useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import type { ReceiptBlock, ReceiptItem } from '../types/receipt';
import { FONT_FAMILY_CSS, PAPER_THEMES, RECEIPT_WIDTH_PX, TEXT_SIZE_PX } from '../constants/themes';
import { computeNumberedLabels, receiptToBlocks } from '../utils/blocks';
import { formatReceiptDateTime, formatSerialNumber, generateBarcodeBars } from '../utils/format';
import { ReceiptAccent } from './ReceiptAccent';
import { ReceiptImage } from './ReceiptImage';

interface ReceiptPaperProps {
  receipt: ReceiptItem;
  /** 提供时清单行可点击勾选（传入在 blocks 中的索引） */
  onToggleLine?: (blockIndex: number) => void;
  /** 提供时点击小票图片可弹出高清大图预览 */
  onImageClick?: (src: string) => void;
  /** 提供时在标题右边缘或正文右上角呈现一键复制文字按钮 */
  onCopyText?: () => void;
  copied?: boolean;
  hasSelection?: boolean;
  selectable?: boolean;
  copyLabel?: string;
  copySelectionLabel?: string;
  copiedLabel?: string;
  /** 编辑态时替换标题与正文区域 */
  bodyOverride?: ReactNode;
  /** 叠加在纸面上的浮层（如悬停工具条） */
  overlay?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

type RenderGroup =
  | { kind: 'text'; block: Extract<ReceiptBlock, { type: 'text' }>; index: number }
  | { kind: 'images'; items: { id: string; src: string }[] };

/**
 * 热敏小票纸面：按块顺序所见即所得渲染混排文字与任意位置插图、标题右边缘一键复制与条形码
 */
export function ReceiptPaper({
  receipt,
  onToggleLine,
  onImageClick,
  onCopyText,
  copied,
  hasSelection = false,
  selectable = false,
  copyLabel,
  copySelectionLabel,
  copiedLabel,
  bodyOverride,
  overlay,
  className,
  style,
}: ReceiptPaperProps) {
  const paper = PAPER_THEMES[receipt.paperColor] ?? PAPER_THEMES.thermal;
  const checklistDownRef = useRef<{ hadSelection: boolean; x: number; y: number } | null>(null);
  const blocks = useMemo(
    () => receiptToBlocks(receipt),
    [receipt.blocks, receipt.content, receipt.format, receipt.images],
  );
  const numberedLabels = useMemo(() => computeNumberedLabels(blocks), [blocks]);
  const bars = useMemo(
    () => generateBarcodeBars(receipt.serialNumber, receipt.createdAt % 97),
    [receipt.serialNumber, receipt.createdAt],
  );

  // 将连续紧邻的图片块自动合并为一行网格，夹在段落中间的单张图则独立成行
  const renderGroups = useMemo<RenderGroup[]>(() => {
    const groups: RenderGroup[] = [];
    blocks.forEach((block, index) => {
      if (block.type === 'image') {
        const last = groups[groups.length - 1];
        if (last && last.kind === 'images') {
          last.items.push({ id: block.id, src: block.src });
        } else {
          groups.push({ kind: 'images', items: [{ id: block.id, src: block.src }] });
        }
      } else {
        groups.push({ kind: 'text', block, index });
      }
    });
    return groups;
  }, [blocks]);

  const textBlocks = blocks.filter(
    (b): b is Extract<ReceiptBlock, { type: 'text' }> => b.type === 'text' && b.text.trim().length > 0,
  );
  const checklistBlocks = textBlocks.filter((b) => b.kind === 'checklist');
  const doneCount = checklistBlocks.filter((b) => b.checked).length;
  const imageCount = blocks.filter((b) => b.type === 'image').length;
  const totalItems = textBlocks.length + (textBlocks.length === 0 ? imageCount : 0);
  const hasTitle = receipt.title.trim().length > 0;
  const hasTextToCopy = hasTitle || textBlocks.length > 0;

  // 基于显示器可用高度计算桌面独立小票正文最大滚览高度
  const maxBodyHeight = useMemo(() => {
    const availH = typeof window !== 'undefined' ? window.screen?.availHeight || window.innerHeight || 900 : 900;
    return Math.max(300, Math.min(540, Math.round(availH * 0.56)));
  }, []);

  const paperStyle = {
    '--paper-bg': paper.bg,
    '--paper-bg-subtle': paper.bgSubtle,
    '--paper-ink': paper.ink,
    '--paper-ink-muted': paper.inkMuted,
    '--paper-divider': paper.divider,
    '--receipt-width': `${RECEIPT_WIDTH_PX[receipt.width] ?? 256}px`,
    '--receipt-font': FONT_FAMILY_CSS[receipt.fontFamily] ?? FONT_FAMILY_CSS.mono,
    '--receipt-size': `${TEXT_SIZE_PX[receipt.textSize] ?? 15.5}px`,
    '--receipt-body-max-h': `${maxBodyHeight}px`,
    ...style,
  } as CSSProperties;

  const hasSticker = receipt.accent.startsWith('sticker-');
  const isNarrow = receipt.width === 'narrow';

  const activeCopyLabel = copied ? copiedLabel : hasSelection ? copySelectionLabel ?? copyLabel : copyLabel;

  const copyBtn = onCopyText && hasTextToCopy && (
    <button
      type="button"
      className={`receipt__copy-btn ${copied ? 'is-copied' : ''} ${hasSelection && !copied ? 'is-selection-ready' : ''} ${!hasTitle ? 'receipt__copy-btn--body' : ''}`}
      data-no-drag=""
      data-keep-selection=""
      onMouseDown={(event) => {
        // 阻止点击按钮时清空用户刚划选好的文字选区
        event.preventDefault();
      }}
      onClick={(event) => {
        event.stopPropagation();
        onCopyText();
      }}
      title={activeCopyLabel}
      aria-label={activeCopyLabel}
    >
      {copied ? <Check size={13} strokeWidth={2.4} /> : <Copy size={13} strokeWidth={1.9} />}
    </button>
  );

  return (
    <div
      className={`receipt ${hasSticker ? 'receipt--has-sticker' : ''} ${isNarrow ? 'receipt--narrow' : ''} ${selectable ? 'receipt--selectable' : ''} ${className ?? ''}`}
      style={paperStyle}
    >
      <ReceiptAccent accent={receipt.accent} />
      <div className="receipt__edge">
        <div className="receipt__paper">
          {overlay}
          <header className="receipt__head">
            <span className="receipt__brand">RECEIPT NOTE</span>
            <span className="receipt__serial">{formatSerialNumber(receipt.serialNumber)}</span>
          </header>
          {receipt.showDateTime && <div className="receipt__meta">{formatReceiptDateTime(receipt.createdAt)}</div>}
          <div className="receipt__rule" />

          {bodyOverride ?? (
            <div className="receipt__body-wrap">
              {hasTitle ? (
                <div className="receipt__title-row">
                  <h3 className="receipt__title" data-text-select={selectable ? '' : undefined}>
                    {receipt.title}
                  </h3>
                  {copyBtn}
                </div>
              ) : (
                copyBtn
              )}

              <div className="receipt__flow" data-text-select={selectable ? '' : undefined}>
                {renderGroups.map((group, groupIdx) => {
                  if (group.kind === 'images') {
                    return (
                      <div
                        key={`imgs-${group.items[0].id}-${groupIdx}`}
                        className={`receipt__images ${group.items.length === 1 ? 'is-single' : 'is-grid'}`}
                      >
                        {group.items.map((img) =>
                          onImageClick ? (
                            <button
                              key={img.id}
                              type="button"
                              className="receipt__image-frame receipt__image-frame--interactive"
                              data-no-drag=""
                              onClick={(event) => {
                                event.stopPropagation();
                                onImageClick(img.src);
                              }}
                            >
                              <ReceiptImage src={img.src} className="receipt__image" />
                            </button>
                          ) : (
                            <div key={img.id} className="receipt__image-frame">
                              <ReceiptImage src={img.src} className="receipt__image" />
                            </div>
                          ),
                        )}
                      </div>
                    );
                  }

                  const { block, index } = group;
                  if (!block.text.trim()) {
                    return <div key={block.id} className="receipt__line receipt__line--blank" aria-hidden="true" />;
                  }

                  if (block.kind === 'checklist') {
                    const interactive = Boolean(onToggleLine);
                    return (
                      <div
                        key={block.id}
                        className={`receipt__line receipt__line--checklist ${interactive ? 'is-interactive' : ''} ${block.checked ? 'is-checked' : ''}`}
                      >
                        <div className="receipt__check-row">
                          <button
                            type="button"
                            className="receipt__check-btn"
                            role="checkbox"
                            aria-checked={Boolean(block.checked)}
                            disabled={!interactive}
                            data-no-drag={interactive ? '' : undefined}
                            onClick={() => onToggleLine?.(index)}
                          >
                            <span className="receipt__box" aria-hidden="true">
                              <svg viewBox="0 0 12 12" width="10" height="10">
                                <path
                                  d="M2.2 6.4l2.4 2.3 5.2-5.6"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="1.8"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                            </span>
                          </button>
                          <span
                            className="receipt__text"
                            data-text-select={selectable ? '' : undefined}
                            onPointerDown={(event) => {
                              if (!interactive) return;
                              // 记录按下瞬间是否已有选区：有选区时轻点待办文字仅取消选区，避免误勾选
                              checklistDownRef.current = {
                                hadSelection: Boolean(window.getSelection()?.toString().trim()),
                                x: event.clientX,
                                y: event.clientY,
                              };
                            }}
                            onClick={(event) => {
                              const down = checklistDownRef.current;
                              checklistDownRef.current = null;
                              if (!interactive) return;
                              const moved = down ? Math.hypot(event.clientX - down.x, event.clientY - down.y) >= 4 : false;
                              if (down?.hadSelection || moved || window.getSelection()?.toString().trim()) return;
                              onToggleLine?.(index);
                            }}
                          >
                            {block.text}
                          </span>
                        </div>
                      </div>
                    );
                  }

                  const prefix =
                    block.kind === 'bullet'
                      ? '•'
                      : block.kind === 'dash'
                        ? '—'
                        : block.kind === 'numbered'
                          ? numberedLabels.get(block.id) ?? '1.'
                          : '';

                  return (
                    <div key={block.id} className={`receipt__line receipt__line--${block.kind}`}>
                      {prefix && (
                        <span className={`receipt__prefix ${block.kind === 'numbered' ? 'receipt__prefix--num' : ''}`}>
                          {prefix}
                        </span>
                      )}
                      <span className="receipt__text" data-text-select={selectable ? '' : undefined}>
                        {block.text}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="receipt__rule" />
          <footer className="receipt__foot">
            <div className="receipt__summary">
              <span>ITEMS {String(totalItems).padStart(2, '0')}</span>
              {checklistBlocks.length > 0 ? (
                <span className={doneCount === checklistBlocks.length ? 'receipt__done-all' : undefined}>
                  DONE {String(doneCount).padStart(2, '0')}/{String(checklistBlocks.length).padStart(2, '0')}
                  {doneCount === checklistBlocks.length ? ' ✓' : ''}
                </span>
              ) : (
                <span>* KEEP NEARBY *</span>
              )}
            </div>
            {receipt.showBarcode && (
              <div className="receipt__barcode">
                <svg viewBox="0 0 176 30" preserveAspectRatio="none" aria-hidden="true">
                  {bars.map((bar, index) => (
                    <rect key={index} x={bar.x} y={0} width={bar.width} height={30} />
                  ))}
                </svg>
                <span>{`00${String(receipt.serialNumber).padStart(4, '0')}${String(receipt.createdAt).slice(-6)}`}</span>
              </div>
            )}
          </footer>
        </div>
      </div>
    </div>
  );
}
