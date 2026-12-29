import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PersistedState, ReceiptItem } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import type { ReceiptStoreActions } from '../hooks/use-receipt-store';
import { useAutoWindowSize } from '../hooks/use-auto-window-size';
import { PrinterStage } from '../components/PrinterStage';
import { getStackOrderedReceipts, getStackVisibleIds } from '../utils/stack';
import {
  RECEIPT_WINDOW_PADDING,
  exitApplication,
  getAutostartEnabled,
  getCurrentWindowBounds,
  getMainWindowSidePreference,
  hideCurrentWindow,
  isTauriRuntime,
  minimizeCurrentWindow,
  onCurrentWindowMoved,
  setCurrentWindowPinned,
  subscribePrinterSummoned,
  syncReceiptWindows,
  syncStackWindows,
  waitForReceiptWindowReady,
} from '../utils/tauri-bridge';

interface PrinterWindowViewProps {
  state: PersistedState;
  actions: ReceiptStoreActions;
  t: I18nStrings;
}

const HANDOFF_TIMEOUT_MS = 1600;
const STAGE_PADDING = 22;

/**
 * Tauri 主窗口：透明无边框的打印机本体，自动感知屏幕右边界并在靠右时向左展开附属面板
 */
export function PrinterWindowView({ state, actions, t }: PrinterWindowViewProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const desktop = isTauriRuntime();
  const [sideOnLeft, setSideOnLeft] = useState(false);
  const [summonCount, setSummonCount] = useState(0);

  const refreshSidePreference = useCallback(async () => {
    if (!desktop) return;
    const bodyWidth = Math.round(336 * state.settings.scale * 0.9 + STAGE_PADDING * 2);
    const preferLeft = await getMainWindowSidePreference(bodyWidth);
    setSideOnLeft(preferLeft);
  }, [desktop, state.settings.scale]);

  useAutoWindowSize(rootRef, desktop, undefined, `${state.settings.scale}-${sideOnLeft}-${summonCount}`, {
    smartMain: true,
    anchorRight: sideOnLeft,
  });

  const active = useMemo(() => state.receipts.filter((item) => !item.archived), [state.receipts]);
  const activeSignature = active.map((item) => item.id).join('|');
  const stackVisibleIds = useMemo(
    () => getStackVisibleIds(state.receipts, state.settings.stackedMode),
    [state.receipts, state.settings.stackedMode],
  );
  const stackVisibleSig = stackVisibleIds ? stackVisibleIds.join('|') : '';
  const activeRef = useRef(active);
  activeRef.current = active;
  const visibleIdsRef = useRef(stackVisibleIds);
  visibleIdsRef.current = stackVisibleIds;
  const prevVisibleSigRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void syncReceiptWindows(activeRef.current).then(() => {
      if (cancelled) return;
      const currentActive = activeRef.current;
      const currentVisible = visibleIdsRef.current;
      const sigChanged = prevVisibleSigRef.current !== stackVisibleSig;
      prevVisibleSigRef.current = stackVisibleSig;

      if (currentVisible && currentVisible.length > 0) {
        const positions = currentActive
          .filter((item) => currentVisible.includes(item.id))
          .map((item) => ({ id: item.id, x: item.x, y: item.y }));
        const topFocus = [...currentActive]
          .filter((item) => currentVisible.includes(item.id))
          .sort((a, b) => b.zIndex - a.zIndex)[0]?.id;
        void syncStackWindows(currentVisible, positions, topFocus ?? currentVisible[0]);
      } else if (sigChanged) {
        const ordered = getStackOrderedReceipts(currentActive);
        const positions = currentActive.map((item) => ({ id: item.id, x: item.x, y: item.y }));
        void syncStackWindows(null, positions, ordered[0]?.id ?? null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeSignature, stackVisibleSig]);

  useEffect(() => {
    void setCurrentWindowPinned(state.settings.printerPinned);
  }, [state.settings.printerPinned]);

  useEffect(() => {
    if (!desktop) return;
    void refreshSidePreference();
    let timer = 0;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void onCurrentWindowMoved(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!disposed) void refreshSidePreference();
      }, 160);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      unlisten?.();
    };
  }, [desktop, refreshSidePreference]);

  useEffect(() => {
    if (!desktop) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    // 从开机静默后台首次唤出主窗口时，重新校准窗口尺寸与屏幕靠边方向
    void subscribePrinterSummoned(() => {
      if (disposed) return;
      setSummonCount((prev) => prev + 1);
      void refreshSidePreference();
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [desktop, refreshSidePreference]);

  useEffect(() => {
    if (!desktop) return;
    void getAutostartEnabled().then((actual) => {
      if (actual !== null && actual !== state.settings.autostart) {
        void actions.updateSettings({ autostart: actual });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop]);

  const handleTearOff = useCallback(
    async (receipt: ReceiptItem, rect: DOMRect) => {
      const bounds = await getCurrentWindowBounds();
      let x = (bounds?.x ?? 0) + rect.left - RECEIPT_WINDOW_PADDING;
      let y = (bounds?.y ?? 0) + rect.top - RECEIPT_WINDOW_PADDING;
      const nearbyCount = activeRef.current.filter((item) => Math.hypot(item.x - x, item.y - y) < 48).length;
      if (nearbyCount > 0) {
        x += nearbyCount * 22;
        y += nearbyCount * 16;
      }
      const ready = waitForReceiptWindowReady(receipt.id, HANDOFF_TIMEOUT_MS);
      await actions.addReceipt({ ...receipt, x, y });
      await ready;
    },
    [actions],
  );

  const toggleStack = useCallback(async () => {
    const bounds = await getCurrentWindowBounds();
    const anchor = bounds
      ? {
          x: sideOnLeft ? Math.max(24, bounds.x - 270) : bounds.x + bounds.width - 4,
          y: bounds.y + STAGE_PADDING,
        }
      : { x: 480, y: 80 };
    await actions.toggleStack(anchor);
  }, [actions, sideOnLeft]);

  const handleCloseWindow = useCallback(() => {
    if (state.settings.closeAction === 'exit') {
      void exitApplication();
    } else {
      void hideCurrentWindow();
    }
  }, [state.settings.closeAction]);

  return (
    <div ref={rootRef} className="window-root window-root--printer">
      <PrinterStage
        state={state}
        actions={actions}
        t={t}
        isDesktopWindow={desktop}
        sideOnLeft={sideOnLeft}
        onBeforeSideOpen={refreshSidePreference}
        onTearOff={handleTearOff}
        onToggleStack={() => void toggleStack()}
        onMinimize={() => void minimizeCurrentWindow()}
        onCloseWindow={handleCloseWindow}
        onExitApp={() => void exitApplication()}
      />
    </div>
  );
}
