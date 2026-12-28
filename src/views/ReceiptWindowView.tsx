import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { PersistedState } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import type { ReceiptStoreActions } from '../hooks/use-receipt-store';
import { useAutoWindowSize } from '../hooks/use-auto-window-size';
import { useDragIntent } from '../hooks/use-drag-intent';
import { ReceiptCard } from '../components/ReceiptCard';
import { playPaperShuffleSound, preloadSounds } from '../utils/sound';
import {
  announceReceiptWindowReady,
  emitLoadDraft,
  isTauriRuntime,
  onCurrentWindowMoved,
  setCurrentWindowPinned,
  setCurrentWindowPosition,
  showCurrentWindow,
  startCurrentWindowDrag,
} from '../utils/tauri-bridge';

interface ReceiptWindowViewProps {
  receiptId: string | null;
  state: PersistedState;
  actions: ReceiptStoreActions;
  t: I18nStrings;
}

const MOVE_SAVE_DEBOUNCE_MS = 320;
const FRESH_WINDOW_MS = 2500;

/**
 * Tauri 独立小票窗口：透明、无边框、可拖动、可置顶，窗口尺寸始终贴合纸面
 */
export function ReceiptWindowView({ receiptId, state, actions, t }: ReceiptWindowViewProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const shownRef = useRef(false);
  const appliedPosRef = useRef<{ x: number; y: number } | null>(null);
  const desktop = isTauriRuntime();
  const receipt = state.receipts.find((item) => item.id === receiptId && !item.archived) ?? null;
  const [isFresh] = useState(() => (receipt ? Date.now() - receipt.createdAt < FRESH_WINDOW_MS : false));
  const [menuOpen, setMenuOpen] = useState(false);

  // 首次按内容定好尺寸后再显示窗口，避免出现一帧错误尺寸的闪烁
  const handleSized = useCallback(() => {
    if (shownRef.current || !receiptId) return;
    shownRef.current = true;
    void showCurrentWindow().then(() => announceReceiptWindowReady(receiptId));
  }, [receiptId]);

  useAutoWindowSize(rootRef, desktop && receipt !== null, handleSized, menuOpen);

  const pinned = receipt?.pinned ?? false;
  useEffect(() => {
    void setCurrentWindowPinned(pinned);
  }, [pinned]);

  const soundEnabled = state.settings.soundEnabled;
  useEffect(() => {
    preloadSounds(soundEnabled);
  }, [soundEnabled]);

  // 外部改动坐标（如堆叠整理）时同步移动窗口；自身拖动产生的坐标不回写
  const targetX = receipt?.x;
  const targetY = receipt?.y;
  useEffect(() => {
    if (targetX === undefined || targetY === undefined) return;
    const applied = appliedPosRef.current;
    if (!applied) {
      appliedPosRef.current = { x: targetX, y: targetY };
      return;
    }
    if (Math.abs(applied.x - targetX) > 1 || Math.abs(applied.y - targetY) > 1) {
      appliedPosRef.current = { x: targetX, y: targetY };
      void setCurrentWindowPosition(targetX, targetY);
    }
  }, [targetX, targetY]);

  useEffect(() => {
    if (!receiptId) return;
    let timer = 0;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void onCurrentWindowMoved((x, y) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const applied = appliedPosRef.current;
        if (applied && Math.abs(applied.x - x) <= 1 && Math.abs(applied.y - y) <= 1) return;
        appliedPosRef.current = { x, y };
        void actions.updateReceipt(receiptId, { x, y });
      }, MOVE_SAVE_DEBOUNCE_MS);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      unlisten?.();
    };
  }, [actions, receiptId]);

  const stacked = state.settings.stackedMode;
  const drag = useDragIntent({
    onDragStart: () => void startCurrentWindowDrag(),
    onTap: () => {
      if (stacked) {
        playPaperShuffleSound(soundEnabled, false);
        void actions.toggleStack({ x: 0, y: 0 });
      }
    },
  });

  if (!receipt) return null;

  return (
    <div
      ref={rootRef}
      className={`window-root window-root--receipt ${isFresh ? 'is-fresh' : ''} ${menuOpen ? 'has-context-menu' : ''}`}
      style={{ '--tilt': `${receipt.tilt}deg` } as CSSProperties}
      onPointerDown={drag.onPointerDown}
      onPointerMove={drag.onPointerMove}
      onPointerUp={drag.onPointerUp}
    >
      <ReceiptCard
        receipt={receipt}
        t={t}
        soundEnabled={soundEnabled}
        allowTextSelect={!stacked}
        className="receipt--floating"
        onToggleLine={(index) => void actions.toggleLine(receipt.id, index)}
        onTogglePin={() => void actions.updateReceipt(receipt.id, { pinned: !receipt.pinned })}
        onToggleTranslucent={() => void actions.updateReceipt(receipt.id, { translucent: !receipt.translucent })}
        onLoadToPrinter={() =>
          void emitLoadDraft({
            title: receipt.title,
            content: receipt.content,
            blocks: receipt.blocks,
            images: receipt.images,
            format: receipt.format,
          })
        }
        onArchive={() => void actions.archiveReceipt(receipt.id)}
        onDelete={() => void actions.deleteReceipt(receipt.id)}
        onSave={(patch) => void actions.updateReceipt(receipt.id, patch)}
        onContextMenuOpenChange={setMenuOpen}
      />
    </div>
  );
}
