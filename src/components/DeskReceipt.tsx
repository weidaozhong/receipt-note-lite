import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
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
 * 浏览器预览模式下的桌面小票：画布内自由拖拽、点击置前，堆叠时单击展开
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
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ pointerX: number; pointerY: number; originX: number; originY: number; moved: boolean } | null>(null);
  // 仅在挂载那一刻判断是否刚撕下，避免之后的重渲染重复播放落纸动画
  const [isFresh] = useState(() => Date.now() - receipt.createdAt < FRESH_WINDOW_MS || Date.now() - receipt.updatedAt < FRESH_WINDOW_MS);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('[data-no-drag], button, input, textarea')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerX: event.clientX, pointerY: event.clientY, originX: receipt.x, originY: receipt.y, moved: false };
    void actions.bringToFront(receipt.id);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.pointerX;
    const dy = event.clientY - drag.pointerY;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
    drag.moved = true;
    // 限制在可视区域内，防止小票被拖出画布后找不回来
    const maxX = window.innerWidth - 80;
    const maxY = window.innerHeight - 60;
    setDragPos({ x: Math.min(maxX, Math.max(-40, drag.originX + dx)), y: Math.min(maxY, Math.max(0, drag.originY + dy)) });
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    if (drag.moved && dragPos) {
      void actions.updateReceipt(receipt.id, { x: dragPos.x, y: dragPos.y });
    } else if (!drag.moved && stacked) {
      onUnstack();
    }
    setDragPos(null);
  };

  const x = dragPos?.x ?? receipt.x;
  const y = dragPos?.y ?? receipt.y;
  const wrapperStyle = {
    left: x,
    top: y,
    zIndex: (receipt.pinned ? 5000 : 100) + receipt.zIndex + (dragPos ? 9000 : 0),
    '--tilt': `${dragPos ? 0 : receipt.tilt}deg`,
  } as CSSProperties;

  return (
    <div
      className={`desk-receipt ${dragPos ? 'is-dragging' : ''} ${isFresh ? 'is-fresh' : ''} ${stacked ? 'is-stacked' : ''}`}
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
