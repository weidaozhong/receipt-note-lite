import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import type { ReceiptItem } from '../types/receipt';
import { FONT_FAMILY_CSS, PAPER_THEMES, RECEIPT_WIDTH_PX, TEXT_SIZE_PX } from '../constants/themes';
import {
  formatReceiptDateTime,
  formatSerialNumber,
  generateBarcodeBars,
  parseReceiptLines,
} from '../utils/format';
import { ReceiptAccent } from './ReceiptAccent';
import { ReceiptImage } from './ReceiptImage';

interface ReceiptPaperProps {
  receipt: ReceiptItem;
  /** 提供时清单行可点击勾选 */
  onToggleLine?: (lineIndex: number) => void;
  /** 提供时点击小票图片可弹出高清大图预览 */
  onImageClick?: (src: string) => void;
  /** 提供时在标题右边缘或正文右上角呈现一键复制文字按钮 */
  onCopyText?: () => void;
  copied?: boolean;
  copyLabel?: string;
  copiedLabel?: string;
  /** 编辑态时替换标题与正文区域 */
  bodyOverride?: ReactNode;
  /** 叠加在纸面上的浮层（如悬停工具条） */
  overlay?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/**
 * 热敏小票纸面：锯齿撕边、混排正文与勾选清单、图文附件、标题边缘一键复制、伪条形码
 * 打印机出纸、桌面便签和独立悬浮窗共用同一份渲染，保证撕下前后视觉完全一致
 */
export function ReceiptPaper({
  receipt,
  onToggleLine,
  onImageClick,
  onCopyText,
  copied,
  copyLabel,
  copiedLabel,
  bodyOverride,
  overlay,
  className,
  style,
}: ReceiptPaperProps) {
  const paper = PAPER_THEMES[receipt.paperColor] ?? PAPER_THEMES.thermal;
  const lines = useMemo(() => parseReceiptLines(receipt.content, receipt.format), [receipt.content, receipt.format]);
  const bars = useMemo(
    () => generateBarcodeBars(receipt.serialNumber, receipt.createdAt % 97),
    [receipt.serialNumber, receipt.createdAt],
  );

  const contentLines = lines.filter((line) => line.text.trim().length > 0);
  const checklistLines = contentLines.filter((line) => line.kind === 'checklist');
  const doneCount = checklistLines.filter((line) => line.checked).length;
  const images = receipt.images ?? [];
  const totalItems = contentLines.length + (contentLines.length === 0 ? images.length : 0);
  const hasTitle = receipt.title.trim().length > 0;
  const hasTextToCopy = hasTitle || receipt.content.trim().length > 0;

  // 基于显示器可用高度计算正文最大滚览高度（不依赖会随窗口循环变化的 vh），防止超长小票顶破屏幕底边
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

  const copyBtn = onCopyText && hasTextToCopy && (
    <button
      type="button"
      className={`receipt__copy-btn ${copied ? 'is-copied' : ''} ${!hasTitle ? 'receipt__copy-btn--body' : ''}`}
      data-no-drag=""
      onClick={(event) => {
        event.stopPropagation();
        onCopyText();
      }}
      title={copied ? copiedLabel : copyLabel}
      aria-label={copied ? copiedLabel : copyLabel}
    >
      {copied ? <Check size={13} strokeWidth={2.4} /> : <Copy size={13} strokeWidth={1.9} />}
    </button>
  );

  return (
    <div
      className={`receipt ${hasSticker ? 'receipt--has-sticker' : ''} ${isNarrow ? 'receipt--narrow' : ''} ${className ?? ''}`}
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
                  <h3 className="receipt__title">{receipt.title}</h3>
                  {copyBtn}
                </div>
              ) : (
                copyBtn
              )}

              {contentLines.length > 0 && (
                <ul className="receipt__lines">
                  {lines.map((line) => {
                    if (!line.text.trim()) {
                      return <li key={line.index} className="receipt__line receipt__line--blank" aria-hidden="true" />;
                    }

                    if (line.kind === 'checklist') {
                      const interactive = Boolean(onToggleLine);
                      return (
                        <li key={line.index} className={`receipt__line ${line.checked ? 'is-checked' : ''}`}>
                          <button
                            type="button"
                            className="receipt__check"
                            role="checkbox"
                            aria-checked={line.checked}
                            disabled={!interactive}
                            data-no-drag={interactive ? '' : undefined}
                            onClick={() => onToggleLine?.(line.index)}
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
                            <span className="receipt__text">{line.text}</span>
                          </button>
                        </li>
                      );
                    }

                    return (
                      <li key={line.index} className={`receipt__line receipt__line--${line.kind}`}>
                        {line.prefix && (
                          <span className={`receipt__prefix ${line.kind === 'numbered' ? 'receipt__prefix--num' : ''}`}>
                            {line.prefix}
                          </span>
                        )}
                        <span className="receipt__text">{line.text}</span>
                      </li>
                    );
                  })}
                </ul>
              )}

              {images.length > 0 && (
                <div className={`receipt__images ${images.length === 1 ? 'is-single' : 'is-grid'}`}>
                  {images.map((src, index) =>
                    onImageClick ? (
                      <button
                        key={`${index}-${src.slice(-16)}`}
                        type="button"
                        className="receipt__image-frame receipt__image-frame--interactive"
                        data-no-drag=""
                        onClick={(event) => {
                          event.stopPropagation();
                          onImageClick(src);
                        }}
                      >
                        <ReceiptImage src={src} className="receipt__image" />
                      </button>
                    ) : (
                      <div key={`${index}-${src.slice(-16)}`} className="receipt__image-frame">
                        <ReceiptImage src={src} className="receipt__image" />
                      </div>
                    ),
                  )}
                </div>
              )}
            </div>
          )}

          <div className="receipt__rule" />
          <footer className="receipt__foot">
            <div className="receipt__summary">
              <span>ITEMS {String(totalItems).padStart(2, '0')}</span>
              {checklistLines.length > 0 ? (
                <span className={doneCount === checklistLines.length ? 'receipt__done-all' : undefined}>
                  DONE {String(doneCount).padStart(2, '0')}/{String(checklistLines.length).padStart(2, '0')}
                  {doneCount === checklistLines.length ? ' ✓' : ''}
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
