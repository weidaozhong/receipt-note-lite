import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { ReceiptItem } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import type { ReceiptStoreActions } from '../hooks/use-receipt-store';
import { ReceiptCard } from './ReceiptCard';

interface DeskReceiptProps {
  receipt: ReceiptItem;
  t: I18nStrings;
  soundEnabled: boolean;
  actions: ReceiptStoreActions;
  stacked: boolean;
  onUnstack: () => void;
  onArchiveWithUndo: (receipt: ReceiptItem) => void;
  onDeleteWithUndo: (receipt: ReceiptItem) => void;
  onLoadToPrinter: (receipt: ReceiptItem) => void;
}

const FRESH_WINDOW_MS = 1500;
const DRAG_THRESHOLD_PX = 3;

/**
 * 浏览器预览模式下的桌面小票：GPU 合成 translate3d 零重渲染跟手拖拽，松手后落盘坐标
 */
export function DeskReceipt({
  receipt,
  t,
  soundEnabled,
  actions,
  stacked,
  onUnstack,
  onArchiveWithUndo,
  onDeleteWithUndo,
  onLoadToPrinter,
}: DeskReceiptProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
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

  useEffect(
    () => () => {
      if (dragRef.current?.rafId) {
        cancelAnimationFrame(dragRef.current.rafId);
      }
    },
    [],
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
    void actions.bringToFront(receipt.id);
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
      void actions.updateReceipt(receipt.id, {
        x: Math.round(drag.originX + drag.dx),
        y: Math.round(drag.originY + drag.dy),
      });
    } else if (stacked) {
      onUnstack();
    }
  };

  const wrapperStyle = {
    left: receipt.x,
    top: receipt.y,
    zIndex: (receipt.pinned ? 5000 : 100) + receipt.zIndex + (dragging ? 9000 : 0),
    '--tilt': `${dragging ? 0 : receipt.tilt}deg`,
  } as CSSProperties;

  return (
    <div
      ref={wrapperRef}
      className={`desk-receipt ${dragging ? 'is-dragging' : ''} ${isFresh ? 'is-fresh' : ''} ${stacked ? 'is-stacked' : ''}`}
      style={wrapperStyle}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <ReceiptCard
        receipt={receipt}
        t={t}
        soundEnabled={soundEnabled}
        allowTextSelect={!stacked}
        onToggleLine={(index) => void actions.toggleLine(receipt.id, index)}
        onTogglePin={() => void actions.updateReceipt(receipt.id, { pinned: !receipt.pinned })}
        onToggleTranslucent={() => void actions.updateReceipt(receipt.id, { translucent: !receipt.translucent })}
        onLoadToPrinter={() => onLoadToPrinter(receipt)}
        onArchive={() => onArchiveWithUndo(receipt)}
        onDelete={() => onDeleteWithUndo(receipt)}
        onSave={(patch) => void actions.updateReceipt(receipt.id, patch)}
      />
    </div>
  );
}
