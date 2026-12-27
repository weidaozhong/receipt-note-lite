import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { PersistedState, ReceiptItem } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import type { ReceiptStoreActions } from '../hooks/use-receipt-store';
import { useAutoWindowSize } from '../hooks/use-auto-window-size';
import { PrinterStage } from '../components/PrinterStage';
import {
  RECEIPT_WINDOW_PADDING,
  exitApplication,
  getAutostartEnabled,
  getCurrentWindowBounds,
  hideCurrentWindow,
  isTauriRuntime,
  minimizeCurrentWindow,
  setCurrentWindowPinned,
  syncReceiptWindows,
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
 * Tauri 主窗口：透明无边框的打印机本体
 */
export function PrinterWindowView({ state, actions, t }: PrinterWindowViewProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const desktop = isTauriRuntime();
  useAutoWindowSize(rootRef, desktop, undefined, state.settings.scale);

  const active = useMemo(() => state.receipts.filter((item) => !item.archived), [state.receipts]);
  const activeSignature = active.map((item) => item.id).join('|');
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    void syncReceiptWindows(activeRef.current);
  }, [activeSignature]);

  useEffect(() => {
    void setCurrentWindowPinned(state.settings.printerPinned);
  }, [state.settings.printerPinned]);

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
      // 连续打印多张小票时自动错位展开，避免严丝合缝叠在同一点让用户以为前几张丢了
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
    const anchor = bounds ? { x: bounds.x + bounds.width - 4, y: bounds.y + STAGE_PADDING } : { x: 480, y: 80 };
    await actions.toggleStack(anchor);
  }, [actions]);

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
        onTearOff={handleTearOff}
        onToggleStack={() => void toggleStack()}
        onMinimize={() => void minimizeCurrentWindow()}
        onCloseWindow={handleCloseWindow}
        onExitApp={() => void exitApplication()}
      />
    </div>
  );
}
