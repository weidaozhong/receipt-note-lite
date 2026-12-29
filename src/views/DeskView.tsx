import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Printer as PrinterIcon, Undo2 } from 'lucide-react';
import type { PersistedState, ReceiptItem } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import type { ReceiptStoreActions } from '../hooks/use-receipt-store';
import { getDetachedReceipts, getStackOrderedReceipts } from '../utils/stack';
import { emitLoadDraft } from '../utils/tauri-bridge';
import { playPanelSound, playPaperShuffleSound, playRestoreSound } from '../utils/sound';
import { formatShortcutDisplay, matchesShortcut } from '../utils/shortcuts';
import { PrinterStage } from '../components/PrinterStage';
import { DeskReceipt } from '../components/DeskReceipt';

interface DeskViewProps {
  state: PersistedState;
  actions: ReceiptStoreActions;
  t: I18nStrings;
}

const STACK_ANCHOR = { x: 500, y: 64 };
const TEAR_DROP_PX = 14;

/**
 * 浏览器预览：在一张模拟桌面上同时展示打印机与所有桌面小票
 */
export function DeskView({ state, actions, t }: DeskViewProps) {
  const active = useMemo(() => state.receipts.filter((item) => !item.archived), [state.receipts]);
  const stackOrdered = useMemo(() => getStackOrderedReceipts(state.receipts), [state.receipts]);
  const detachedReceipts = useMemo(
    () => getDetachedReceipts(state.receipts, state.settings.stackedMode),
    [state.receipts, state.settings.stackedMode],
  );
  const stacked = state.settings.stackedMode && stackOrdered.length > 1;
  const [printerHidden, setPrinterHidden] = useState(false);
  const [printerPos, setPrinterPos] = useState<{ x: number; y: number }>({ x: 36, y: 28 });
  const printerDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number; active: boolean } | null>(null);
  const [undoItem, setUndoItem] = useState<{ kind: 'archive' | 'delete'; receipt: ReceiptItem } | null>(null);
  const undoTimerRef = useRef<number>(0);

  useEffect(() => () => window.clearTimeout(undoTimerRef.current), []);

  // 浏览器预览下也支持按呼出快捷键（默认 Ctrl+Space）切换打印机显隐
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-shortcut-recorder]')) return;
      if (matchesShortcut(event, state.settings.shortcuts.togglePrinter)) {
        event.preventDefault();
        setPrinterHidden((prev) => {
          playPanelSound(state.settings.soundEnabled, prev);
          return !prev;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state.settings.shortcuts.togglePrinter, state.settings.soundEnabled]);

  const scheduleUndo = useCallback((kind: 'archive' | 'delete', receipt: ReceiptItem) => {
    setUndoItem({ kind, receipt });
    window.clearTimeout(undoTimerRef.current);
    undoTimerRef.current = window.setTimeout(() => setUndoItem(null), 3000);
  }, []);

  const handleTearOff = useCallback(
    async (receipt: ReceiptItem, rect: DOMRect) => {
      let nextX = rect.left;
      let nextY = rect.top + TEAR_DROP_PX;
      const nearbyCount = active.filter((item) => Math.hypot(item.x - nextX, item.y - nextY) < 48).length;
      if (nearbyCount > 0) {
        nextX += nearbyCount * 22;
        nextY += nearbyCount * 16;
      }
      await actions.addReceipt({ ...receipt, x: nextX, y: nextY });
    },
    [actions, active],
  );

  const toggleStack = useCallback(
    (focusId?: string) => void actions.toggleStack(STACK_ANCHOR, focusId),
    [actions],
  );

  const handleArchiveWithUndo = useCallback(
    (receipt: ReceiptItem) => {
      void actions.archiveReceipt(receipt.id);
      scheduleUndo('archive', receipt);
    },
    [actions, scheduleUndo],
  );

  const handleDeleteWithUndo = useCallback(
    (receipt: ReceiptItem) => {
      void actions.deleteReceipt(receipt.id);
      scheduleUndo('delete', receipt);
    },
    [actions, scheduleUndo],
  );

  const handleUndo = () => {
    if (!undoItem) return;
    playRestoreSound(state.settings.soundEnabled);
    window.clearTimeout(undoTimerRef.current);
    if (undoItem.kind === 'archive') {
      void actions.restoreReceipt(undoItem.receipt.id);
    } else {
      void actions.restoreDeletedReceipt(undoItem.receipt);
    }
    setUndoItem(null);
  };

  const handlePrinterWrapPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('[data-no-drag], button, input, textarea, select, a')) return;
    printerDragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      origX: printerPos.x,
      origY: printerPos.y,
      active: false,
    };
  };

  const handlePrinterWrapPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = printerDragRef.current;
    if (!drag || event.buttons !== 1) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.active && Math.hypot(dx, dy) < 4) return;
    drag.active = true;
    setPrinterPos({
      x: Math.max(8, Math.min(window.innerWidth - 160, drag.origX + dx)),
      y: Math.max(8, Math.min(window.innerHeight - 120, drag.origY + dy)),
    });
  };

  const handlePrinterWrapPointerUp = () => {
    printerDragRef.current = null;
  };

  return (
    <main className="desk">
      {!printerHidden ? (
        <div
          className="desk__printer"
          style={{ left: printerPos.x, top: printerPos.y }}
          onPointerDown={handlePrinterWrapPointerDown}
          onPointerMove={handlePrinterWrapPointerMove}
          onPointerUp={handlePrinterWrapPointerUp}
          onPointerCancel={handlePrinterWrapPointerUp}
        >
          <PrinterStage
            state={state}
            actions={actions}
            t={t}
            isDesktopWindow={false}
            onTearOff={handleTearOff}
            onToggleStack={toggleStack}
            onMinimize={() => setPrinterHidden(true)}
            onCloseWindow={() => setPrinterHidden(true)}
            onExitApp={() => setPrinterHidden(true)}
          />
        </div>
      ) : (
        <button
          type="button"
          className="desk__reopen-btn"
          onClick={() => {
            playPanelSound(state.settings.soundEnabled, true);
            setPrinterHidden(false);
          }}
        >
          <PrinterIcon size={14} strokeWidth={2.1} aria-hidden="true" />
          <span>{t.reopenPrinter}</span>
          {state.settings.shortcuts.togglePrinter && (
            <kbd>{formatShortcutDisplay(state.settings.shortcuts.togglePrinter)}</kbd>
          )}
        </button>
      )}

      {stacked ? (
        <>
          <DeskReceipt
            key={`stack-${stackOrdered[0].id}`}
            receipt={stackOrdered[0]}
            stackReceipts={stackOrdered}
            t={t}
            soundEnabled={state.settings.soundEnabled}
            actions={actions}
            stacked
            onUnstack={(focusId) => {
              playPaperShuffleSound(state.settings.soundEnabled, false);
              toggleStack(focusId);
            }}
            onDetachFromStack={(id) => {
              playPaperShuffleSound(state.settings.soundEnabled, false);
              void actions.detachFromStack(id);
            }}
            onArchiveWithUndo={handleArchiveWithUndo}
            onDeleteWithUndo={handleDeleteWithUndo}
            onLoadToPrinter={(item) =>
              void emitLoadDraft({
                title: item.title,
                content: item.content,
                blocks: item.blocks,
                images: item.images,
                format: item.format,
              })
            }
          />
          {detachedReceipts.map((receipt) => (
            <DeskReceipt
              key={receipt.id}
              receipt={receipt}
              t={t}
              soundEnabled={state.settings.soundEnabled}
              actions={actions}
              stacked={false}
              onUnstack={(focusId) => {
                playPaperShuffleSound(state.settings.soundEnabled, false);
                toggleStack(focusId);
              }}
              onArchiveWithUndo={handleArchiveWithUndo}
              onDeleteWithUndo={handleDeleteWithUndo}
              onLoadToPrinter={(item) =>
                void emitLoadDraft({
                  title: item.title,
                  content: item.content,
                  blocks: item.blocks,
                  images: item.images,
                  format: item.format,
                })
              }
            />
          ))}
        </>
      ) : (
        active.map((receipt) => (
          <DeskReceipt
            key={receipt.id}
            receipt={receipt}
            t={t}
            soundEnabled={state.settings.soundEnabled}
            actions={actions}
            stacked={false}
            onUnstack={(focusId) => {
              playPaperShuffleSound(state.settings.soundEnabled, false);
              toggleStack(focusId);
            }}
            onArchiveWithUndo={handleArchiveWithUndo}
            onDeleteWithUndo={handleDeleteWithUndo}
            onLoadToPrinter={(item) =>
              void emitLoadDraft({
                title: item.title,
                content: item.content,
                blocks: item.blocks,
                images: item.images,
                format: item.format,
              })
            }
          />
        ))
      )}

      {undoItem && (
        <div className="undo-toast" role="status">
          <span>{undoItem.kind === 'archive' ? t.archivedToast : t.deletedToast}</span>
          <button type="button" className="undo-toast__btn" onClick={handleUndo}>
            <Undo2 size={12} strokeWidth={2.2} aria-hidden="true" />
            <span>{t.undo}</span>
          </button>
        </div>
      )}

      <footer className="desk__badge">
        <span className="desk__badge-dot" aria-hidden="true" />
        {t.deskBadge}
        <span className="desk__badge-count">
          {t.activeCount} {active.length} · {t.archivedCount} {state.receipts.length - active.length}
        </span>
      </footer>
    </main>
  );
}
