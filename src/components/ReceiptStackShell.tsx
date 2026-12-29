import { useEffect, useRef, type CSSProperties, type ReactNode, type WheelEvent as ReactWheelEvent } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Layers, Lock } from 'lucide-react';
import type { ReceiptItem } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import { PAPER_THEMES } from '../constants/themes';

interface ReceiptStackShellProps {
  stackReceipts: ReceiptItem[];
  activeIndex: number;
  /** 原位编辑态时锁定顶部翻页条，防止手滑切页丢失正在编辑的草稿 */
  locked?: boolean;
  t: I18nStrings;
  onStep: (delta: -1 | 1) => void;
  onDetach?: () => void;
  onUnstack: () => void;
  children: ReactNode;
}

const MAX_BACKING_LAYERS = 3;

/**
 * 单窗口纸叠外壳：
 * - 在顶层便签背后以底下便签的真实纸色绘制同款锯齿边缘叠纸，视觉一眼认出「一摞热敏小票」
 * - 顶部暖白磨砂控制条支持 ‹ / › 或滚轮轻翻整摞、单张抽出与一键展开，纸面按住拖动即可整摞移动
 */
export function ReceiptStackShell({
  stackReceipts,
  activeIndex,
  locked = false,
  t,
  onStep,
  onDetach,
  onUnstack,
  children,
}: ReceiptStackShellProps) {
  const total = stackReceipts.length;
  const safeIndex = total > 0 ? ((activeIndex % total) + total) % total : 0;
  const lastWheelFlipRef = useRef(0);

  // 键盘左右方向键在纸叠窗聚焦且非输入/编辑态时顺手翻看
  useEffect(() => {
    if (locked) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable]')) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        onStep(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        onStep(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [locked, onStep]);

  // 取紧随当前展示便签之后的最多 3 张便签真实纸色作为底层叠纸边
  const backingLayers: { id: string; depth: number; bg: string; divider: string }[] = [];
  const layerCount = Math.min(MAX_BACKING_LAYERS, Math.max(0, total - 1));
  for (let i = 1; i <= layerCount; i += 1) {
    const item = stackReceipts[(safeIndex + i) % total];
    const paper = PAPER_THEMES[item.paperColor] ?? PAPER_THEMES.thermal;
    backingLayers.push({
      id: `${item.id}-layer-${i}`,
      depth: i,
      bg: paper.bg,
      divider: paper.divider,
    });
  }

  const handleStackWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (locked || total < 2) return;
    const rawDelta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    if (Math.abs(rawDelta) < 4) return;

    // 若鼠标停在有内部滚动条的长便签正文里且尚未滚到头/尾，优先滚动正文不抢滚轮
    const target = event.target as HTMLElement | null;
    const bodyWrap = target?.closest('.receipt__body-wrap') as HTMLElement | null;
    if (bodyWrap && bodyWrap.scrollHeight - bodyWrap.clientHeight > 3) {
      const scrollingDown = rawDelta > 0;
      const atBottom = bodyWrap.scrollTop + bodyWrap.clientHeight >= bodyWrap.scrollHeight - 2;
      const atTop = bodyWrap.scrollTop <= 2;
      if ((scrollingDown && !atBottom) || (!scrollingDown && !atTop)) {
        return;
      }
    }

    event.preventDefault();
    event.stopPropagation();
    const now = Date.now();
    if (now - lastWheelFlipRef.current < 160) return;
    lastWheelFlipRef.current = now;
    onStep(rawDelta > 0 ? 1 : -1);
  };

  return (
    <div className="receipt-stack" onWheel={handleStackWheel}>
      <div
        className={`receipt-stack__bar ${locked ? 'is-locked' : ''}`}
        aria-disabled={locked || undefined}
        title={t.stackDragHint}
      >
        <button
          type="button"
          className="receipt-stack__btn"
          disabled={locked}
          data-no-drag=""
          onClick={(event) => {
            event.stopPropagation();
            onStep(-1);
          }}
          title={t.stackPrevNote}
          aria-label={t.stackPrevNote}
        >
          <ChevronLeft size={13} strokeWidth={2.3} />
        </button>
        <span className="receipt-stack__count" aria-live="polite">
          {safeIndex + 1} / {total}
        </span>
        <button
          type="button"
          className="receipt-stack__btn"
          disabled={locked}
          data-no-drag=""
          onClick={(event) => {
            event.stopPropagation();
            onStep(1);
          }}
          title={t.stackNextNote}
          aria-label={t.stackNextNote}
        >
          <ChevronRight size={13} strokeWidth={2.3} />
        </button>
        <span className="receipt-stack__sep" aria-hidden="true" />
        {locked ? (
          <span className="receipt-stack__lock-badge">
            <Lock size={11} strokeWidth={2.2} aria-hidden="true" />
            <span>{t.stackEditingLock}</span>
          </span>
        ) : (
          <>
            {onDetach && (
              <button
                type="button"
                className="receipt-stack__expand"
                data-no-drag=""
                onClick={(event) => {
                  event.stopPropagation();
                  onDetach();
                }}
                title={t.stackDetachNote}
                aria-label={t.stackDetachNote}
              >
                <ArrowUpRight size={12} strokeWidth={2.2} aria-hidden="true" />
                <span>{t.stackDetachShort}</span>
              </button>
            )}
            <button
              type="button"
              className="receipt-stack__expand"
              data-no-drag=""
              onClick={(event) => {
                event.stopPropagation();
                onUnstack();
              }}
              title={t.unstackToggle}
              aria-label={t.unstackToggle}
            >
              <Layers size={12} strokeWidth={2.1} aria-hidden="true" />
              <span>{t.stackExpandShort}</span>
            </button>
          </>
        )}
      </div>

      <div className="receipt-stack__deck">
        {[...backingLayers].reverse().map((layer) => (
          <div
            key={layer.id}
            className="receipt-stack__layer"
            aria-hidden="true"
            style={
              {
                '--layer-depth': layer.depth,
                '--layer-bg': layer.bg,
                '--layer-divider': layer.divider,
              } as CSSProperties
            }
          >
            <div className="receipt-stack__layer-edge">
              <div className="receipt-stack__layer-sheet" />
            </div>
          </div>
        ))}
        <div className="receipt-stack__front">{children}</div>
      </div>
    </div>
  );
}
