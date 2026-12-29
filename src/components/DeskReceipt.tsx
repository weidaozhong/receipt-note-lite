import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { ReceiptItem } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import type { ReceiptStoreActions } from '../hooks/use-receipt-store';
import { playClickSound } from '../utils/sound';
import { ReceiptCard } from './ReceiptCard';
import { ReceiptStackShell } from './ReceiptStackShell';

interface DeskReceiptProps {
  receipt: ReceiptItem;
  /** 堆叠模式下传入整摞有序便签，单卡承载整摞纸叠、支持翻看、抽单与整摞拖动 */
  stackReceipts?: ReceiptItem[];
  t: I18nStrings;
  soundEnabled: boolean;
  actions: ReceiptStoreActions;
  stacked: boolean;
  onUnstack: (focusId?: string) => void;
  onDetachFromStack?: (id: string) => void;
  onArchiveWithUndo: (receipt: ReceiptItem) => void;
  onDeleteWithUndo: (receipt: ReceiptItem) => void;
  onLoadToPrinter: (receipt: ReceiptItem) => void;
}

const FRESH_WINDOW_MS = 1500;
const DRAG_THRESHOLD_PX = 3;

/**
 * 浏览器预览模式下的桌面小票：GPU 合成 translate3d 零重渲染跟手拖拽，松手后落盘坐标；
 * 堆叠态下支持整摞平滑拖动、顺手翻看、单张抽出与轻点展开
 */
export function DeskReceipt({
  receipt,
  stackReceipts,
  t,
  soundEnabled,
  actions,
  stacked,
  onUnstack,
  onDetachFromStack,
  onArchiveWithUndo,
  onDeleteWithUndo,
  onLoadToPrinter,
}: DeskReceiptProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [peekIndex, setPeekIndex] = useState(0);
  const [editingInStack, setEditingInStack] = useState(false);
  const dragRef = useRef<{
    pointerX: number;
    pointerY: number;
    originX: number;
    originY: number;
    dx: number;
    dy: number;
    moved: boolean;
    rafId: number;
  } | null>(null);
  // 仅在挂载那一刻判断是否刚撕下，避免之后的重渲染重复播放落纸动画
  const [isFresh] = useState(
    () => Date.now() - receipt.createdAt < FRESH_WINDOW_MS || Date.now() - receipt.updatedAt < FRESH_WINDOW_MS,
  );

  const isStackHost = stacked && Boolean(stackReceipts && stackReceipts.length > 1);
  const stackLen = stackReceipts?.length ?? 0;

  useEffect(() => {
    if (stackLen > 0 && peekIndex >= stackLen) {
      setPeekIndex(stackLen - 1);
    }
  }, [peekIndex, stackLen]);

  const displayedReceipt =
    isStackHost && stackReceipts ? stackReceipts[Math.min(peekIndex, stackReceipts.length - 1)] ?? receipt : receipt;

  useEffect(
    () => () => {
      if (dragRef.current?.rafId) {
        cancelAnimationFrame(dragRef.current.rafId);
      }
    },
    [],
  );

  const handleStepStack = useCallback(
    (delta: -1 | 1) => {
      if (!stackReceipts || stackReceipts.length < 2 || editingInStack) return;
      playClickSound(soundEnabled);
      setPeekIndex((prev) => (prev + delta + stackReceipts.length) % stackReceipts.length);
    },
    [editingInStack, soundEnabled, stackReceipts],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('[data-no-drag], [data-text-select], button, input, textarea')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      originX: receipt.x,
      originY: receipt.y,
      dx: 0,
      dy: 0,
      moved: false,
      rafId: 0,
    };
    if (!isStackHost) {
      void actions.bringToFront(receipt.id);
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const rawDx = event.clientX - drag.pointerX;
    const rawDy = event.clientY - drag.pointerY;
    if (!drag.moved && Math.hypot(rawDx, rawDy) < DRAG_THRESHOLD_PX) return;
    if (!drag.moved) {
      drag.moved = true;
      setDragging(true);
    }

    const maxX = window.innerWidth - 80;
    const maxY = window.innerHeight - 60;
    const clampedX = Math.min(maxX, Math.max(-40, drag.originX + rawDx));
    const clampedY = Math.min(maxY, Math.max(0, drag.originY + rawDy));
    drag.dx = clampedX - drag.originX;
    drag.dy = clampedY - drag.originY;

    if (!drag.rafId) {
      drag.rafId = requestAnimationFrame(() => {
        drag.rafId = 0;
        if (wrapperRef.current) {
          wrapperRef.current.style.transform = `translate3d(${drag.dx}px, ${drag.dy}px, 0) scale(1.015)`;
        }
      });
    }
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    if (drag.rafId) {
      cancelAnimationFrame(drag.rafId);
    }
    if (wrapperRef.current) {
      wrapperRef.current.style.transform = '';
    }
    setDragging(false);

    if (drag.moved) {
      const nextX = Math.round(drag.originX + drag.dx);
      const nextY = Math.round(drag.originY + drag.dy);
      if (isStackHost) {
        void actions.moveStack(nextX, nextY);
      } else {
        void actions.updateReceipt(receipt.id, { x: nextX, y: nextY });
      }
    } else if (isStackHost && !editingInStack) {
      onUnstack(displayedReceipt.id);
    }
  };

  const wrapperStyle = {
    left: receipt.x,
    top: receipt.y,
    zIndex: (displayedReceipt.pinned ? 5000 : 100) + displayedReceipt.zIndex + (dragging ? 9000 : 0),
    '--tilt': `${dragging ? 0 : displayedReceipt.tilt}deg`,
  } as CSSProperties;

  const handleDetach =
    isStackHost && onDetachFromStack ? () => onDetachFromStack(displayedReceipt.id) : undefined;

  const card = (
    <ReceiptCard
      receipt={displayedReceipt}
      t={t}
      soundEnabled={soundEnabled}
      allowTextSelect={!isStackHost}
      resizable={!isStackHost}
      onToggleLine={(index) => void actions.toggleLine(displayedReceipt.id, index)}
      onTogglePin={() => void actions.updateReceipt(displayedReceipt.id, { pinned: !displayedReceipt.pinned })}
      onToggleTranslucent={() =>
        void actions.updateReceipt(displayedReceipt.id, { translucent: !displayedReceipt.translucent })
      }
      onLoadToPrinter={() => onLoadToPrinter(displayedReceipt)}
      onArchive={() => onArchiveWithUndo(displayedReceipt)}
      onDelete={() => onDeleteWithUndo(displayedReceipt)}
      onSave={(patch) => void actions.updateReceipt(displayedReceipt.id, patch)}
      onResize={(patch) => void actions.updateReceipt(displayedReceipt.id, patch)}
      onDetachFromStack={handleDetach}
      onEditingChange={setEditingInStack}
    />
  );

  return (
    <div
      ref={wrapperRef}
      className={`desk-receipt ${dragging ? 'is-dragging' : ''} ${isFresh ? 'is-fresh' : ''} ${isStackHost ? 'is-stacked' : ''}`}
      style={wrapperStyle}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {isStackHost && stackReceipts ? (
        <ReceiptStackShell
          stackReceipts={stackReceipts}
          activeIndex={peekIndex}
          locked={editingInStack}
          t={t}
          onStep={handleStepStack}
          onDetach={handleDetach}
          onUnstack={() => onUnstack(displayedReceipt.id)}
        >
          {card}
        </ReceiptStackShell>
      ) : (
        card
      )}
    </div>
  );
}
