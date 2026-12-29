import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { PersistedState } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import type { ReceiptStoreActions } from '../hooks/use-receipt-store';
import { useAutoWindowSize } from '../hooks/use-auto-window-size';
import { useDragIntent } from '../hooks/use-drag-intent';
import { ReceiptCard } from '../components/ReceiptCard';
import { ReceiptStackShell } from '../components/ReceiptStackShell';
import { getStackLeaderId, getStackOrderedReceipts } from '../utils/stack';
import { playClickSound, playPaperShuffleSound, preloadSounds } from '../utils/sound';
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
 * Tauri 独立小票窗口：透明、无边框、可拖动、可置顶，窗口尺寸始终贴合纸面；
 * 堆叠模式下由最顶层小票窗口单独承载整摞纸叠（底层窗口静默隐藏，已单张抽出的窗口独立保留在桌面）
 */
export function ReceiptWindowView({ receiptId, state, actions, t }: ReceiptWindowViewProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const shownRef = useRef(false);
  const appliedPosRef = useRef<{ x: number; y: number } | null>(null);
  const desktop = isTauriRuntime();

  const stackReceipts = useMemo(() => getStackOrderedReceipts(state.receipts), [state.receipts]);
  const stackLeaderId = useMemo(
    () => getStackLeaderId(state.receipts, state.settings.stackedMode),
    [state.receipts, state.settings.stackedMode],
  );
  const ownReceipt = state.receipts.find((item) => item.id === receiptId && !item.archived) ?? null;
  const isDetached = Boolean(state.settings.stackedMode && ownReceipt?.detachedFromStack);
  const isStackLeader = Boolean(stackLeaderId && receiptId && stackLeaderId === receiptId);
  const isStackedHidden = Boolean(stackLeaderId && receiptId && stackLeaderId !== receiptId && !isDetached);

  const [peekIndex, setPeekIndex] = useState(0);
  const [editingInStack, setEditingInStack] = useState(false);
  const [isFresh] = useState(() => (ownReceipt ? Date.now() - ownReceipt.createdAt < FRESH_WINDOW_MS : false));
  const [menuOpen, setMenuOpen] = useState(false);

  // 退出堆叠或顶部承载切换时重置翻看指针到最顶层
  useEffect(() => {
    setPeekIndex(0);
  }, [isStackLeader, stackLeaderId]);

  useEffect(() => {
    if (stackReceipts.length > 0 && peekIndex >= stackReceipts.length) {
      setPeekIndex(stackReceipts.length - 1);
    }
  }, [peekIndex, stackReceipts.length]);

  const displayedReceipt = isStackLeader
    ? stackReceipts[Math.min(peekIndex, Math.max(0, stackReceipts.length - 1))] ?? ownReceipt
    : ownReceipt;

  const isStackLeaderRef = useRef(isStackLeader);
  isStackLeaderRef.current = isStackLeader;
  const isStackedHiddenRef = useRef(isStackedHidden);
  isStackedHiddenRef.current = isStackedHidden;

  // 首次按内容定好尺寸后再显示窗口；堆叠中被暂隐的底层窗口只回报就绪不抢显
  const handleSized = useCallback(() => {
    if (shownRef.current || !receiptId) return;
    shownRef.current = true;
    if (isStackedHiddenRef.current) {
      void announceReceiptWindowReady(receiptId);
      return;
    }
    void showCurrentWindow().then(() => announceReceiptWindowReady(receiptId));
  }, [receiptId]);

  useAutoWindowSize(
    rootRef,
    desktop && !isStackedHidden && displayedReceipt !== null,
    handleSized,
    `${menuOpen}-${isStackLeader}-${displayedReceipt?.id ?? ''}-${stackReceipts.length}-${editingInStack}`,
  );

  // 堆叠态下只要整摞里存在置顶便签（或顶层已置顶），承载窗保持置顶，避免被其他应用插层
  const pinned = isStackLeader
    ? stackReceipts.some((item) => item.pinned)
    : (ownReceipt?.pinned ?? false);
  useEffect(() => {
    void setCurrentWindowPinned(pinned);
  }, [pinned]);

  const soundEnabled = state.settings.soundEnabled;
  useEffect(() => {
    preloadSounds(soundEnabled);
  }, [soundEnabled]);

  // 外部改动坐标（如堆叠/展开/抽单）时同步移动窗口；自身拖动产生的坐标不回写
  const targetX = ownReceipt?.x;
  const targetY = ownReceipt?.y;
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
        if (isStackedHiddenRef.current) return;
        const applied = appliedPosRef.current;
        if (applied && Math.abs(applied.x - x) <= 1 && Math.abs(applied.y - y) <= 1) return;
        appliedPosRef.current = { x, y };
        if (isStackLeaderRef.current) {
          void actions.moveStack(x, y);
        } else {
          void actions.updateReceipt(receiptId, { x, y });
        }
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

  const handleUnstack = useCallback(() => {
    playPaperShuffleSound(soundEnabled, false);
    void actions.toggleStack({ x: 0, y: 0 }, displayedReceipt?.id);
  }, [actions, displayedReceipt?.id, soundEnabled]);

  const handleDetachCurrent = useCallback(() => {
    if (!displayedReceipt) return;
    playPaperShuffleSound(soundEnabled, false);
    void actions.detachFromStack(displayedReceipt.id);
  }, [actions, displayedReceipt, soundEnabled]);

  const handleStepStack = useCallback(
    (delta: -1 | 1) => {
      if (stackReceipts.length < 2 || editingInStack) return;
      playClickSound(soundEnabled);
      setPeekIndex((prev) => (prev + delta + stackReceipts.length) % stackReceipts.length);
    },
    [editingInStack, soundEnabled, stackReceipts.length],
  );

  const drag = useDragIntent({
    onDragStart: () => void startCurrentWindowDrag(),
    onTap: () => {
      if (isStackLeader && !editingInStack) {
        handleUnstack();
      }
    },
  });

  if (isStackedHidden || !displayedReceipt) return null;

  const card = (
    <ReceiptCard
      receipt={displayedReceipt}
      t={t}
      soundEnabled={soundEnabled}
      allowTextSelect={!isStackLeader}
      resizable={!isStackLeader}
      className="receipt--floating"
      onToggleLine={(index) => void actions.toggleLine(displayedReceipt.id, index)}
      onTogglePin={() => void actions.updateReceipt(displayedReceipt.id, { pinned: !displayedReceipt.pinned })}
      onToggleTranslucent={() =>
        void actions.updateReceipt(displayedReceipt.id, { translucent: !displayedReceipt.translucent })
      }
      onLoadToPrinter={() =>
        void emitLoadDraft({
          title: displayedReceipt.title,
          content: displayedReceipt.content,
          blocks: displayedReceipt.blocks,
          images: displayedReceipt.images,
          format: displayedReceipt.format,
        })
      }
      onArchive={() => void actions.archiveReceipt(displayedReceipt.id)}
      onDelete={() => void actions.deleteReceipt(displayedReceipt.id)}
      onSave={(patch) => void actions.updateReceipt(displayedReceipt.id, patch)}
      onResize={(patch) => void actions.updateReceipt(displayedReceipt.id, patch)}
      onDetachFromStack={isStackLeader ? handleDetachCurrent : undefined}
      onEditingChange={setEditingInStack}
      onContextMenuOpenChange={setMenuOpen}
    />
  );

  return (
    <div
      ref={rootRef}
      className={`window-root window-root--receipt ${isFresh ? 'is-fresh' : ''} ${menuOpen ? 'has-context-menu' : ''} ${isStackLeader ? 'is-stack-host' : ''}`}
      style={{ '--tilt': `${displayedReceipt.tilt}deg` } as CSSProperties}
      onPointerDown={drag.onPointerDown}
      onPointerMove={drag.onPointerMove}
      onPointerUp={drag.onPointerUp}
    >
      {isStackLeader ? (
        <ReceiptStackShell
          stackReceipts={stackReceipts}
          activeIndex={peekIndex}
          locked={editingInStack}
          t={t}
          onStep={handleStepStack}
          onDetach={handleDetachCurrent}
          onUnstack={handleUnstack}
        >
          {card}
        </ReceiptStackShell>
      ) : (
        card
      )}
    </div>
  );
}
