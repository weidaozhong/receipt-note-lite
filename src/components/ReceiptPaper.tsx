import { useMemo, type CSSProperties, type ReactNode } from 'react';
import type { ReceiptItem } from '../types/receipt';
import { FONT_FAMILY_CSS, PAPER_THEMES, RECEIPT_WIDTH_PX, TEXT_SIZE_PX } from '../constants/themes';
import {
  formatReceiptDateTime,
  formatSerialNumber,
  generateBarcodeBars,
  getLinePrefix,
  parseReceiptLines,
} from '../utils/format';
import { ReceiptAccent } from './ReceiptAccent';

interface ReceiptPaperProps {
  receipt: ReceiptItem;
  /** 提供时清单行可点击勾选 */
  onToggleLine?: (lineIndex: number) => void;
  /** 编辑态时替换标题与正文区域 */
  bodyOverride?: ReactNode;
  /** 叠加在纸面上的浮层（如悬停工具条） */
  overlay?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/**
 * 热敏小票纸面：锯齿撕边、等宽排版、虚线分隔、伪条形码
 * 打印机出纸、桌面便签和独立悬浮窗共用同一份渲染，保证撕下前后视觉完全一致
 */
export function ReceiptPaper({ receipt, onToggleLine, bodyOverride, overlay, className, style }: ReceiptPaperProps) {
  const paper = PAPER_THEMES[receipt.paperColor] ?? PAPER_THEMES.thermal;
  const lines = useMemo(() => parseReceiptLines(receipt.content), [receipt.content]);
  const bars = useMemo(() => generateBarcodeBars(receipt.serialNumber, receipt.createdAt % 97), [receipt.serialNumber, receipt.createdAt]);

  const contentLines = lines.filter((line) => line.text.trim().length > 0);
  const doneCount = contentLines.filter((line) => line.checked).length;
  let visibleIndex = -1;

  const paperStyle = {
    '--paper-bg': paper.bg,
    '--paper-bg-subtle': paper.bgSubtle,
    '--paper-ink': paper.ink,
    '--paper-ink-muted': paper.inkMuted,
    '--paper-divider': paper.divider,
    '--receipt-width': `${RECEIPT_WIDTH_PX[receipt.width] ?? 256}px`,
    '--receipt-font': FONT_FAMILY_CSS[receipt.fontFamily] ?? FONT_FAMILY_CSS.mono,
    '--receipt-size': `${TEXT_SIZE_PX[receipt.textSize] ?? 13.5}px`,
    ...style,
  } as CSSProperties;

  const hasSticker = receipt.accent.startsWith('sticker-');
  const isNarrow = receipt.width === 'narrow';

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
            <>
              {receipt.title.trim() && <h3 className="receipt__title">{receipt.title}</h3>}
              <ul className={`receipt__lines receipt__lines--${receipt.format}`}>
                {lines.map((line) => {
                  if (!line.text.trim()) {
                    return <li key={line.index} className="receipt__line receipt__line--blank" aria-hidden="true" />;
                  }
                  visibleIndex += 1;

                  if (receipt.format === 'checklist') {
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
                              <path d="M2.2 6.4l2.4 2.3 5.2-5.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </span>
                          <span className="receipt__text">{line.text}</span>
                        </button>
                      </li>
                    );
                  }

                  const prefix = getLinePrefix(receipt.format, visibleIndex);
                  return (
                    <li key={line.index} className="receipt__line">
                      {prefix && <span className="receipt__prefix">{prefix}</span>}
                      <span className="receipt__text">{line.text}</span>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          <div className="receipt__rule" />
          <footer className="receipt__foot">
            <div className="receipt__summary">
              <span>ITEMS {String(contentLines.length).padStart(2, '0')}</span>
              {receipt.format === 'checklist' ? (
                <span className={contentLines.length > 0 && doneCount === contentLines.length ? 'receipt__done-all' : undefined}>
                  DONE {String(doneCount).padStart(2, '0')}/{String(contentLines.length).padStart(2, '0')}
                  {contentLines.length > 0 && doneCount === contentLines.length ? ' ✓' : ''}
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
