import { useCallback } from 'react';
import type { PersistedState, ReceiptItem } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import type { ReceiptStoreActions } from '../hooks/use-receipt-store';
import { PrinterStage } from '../components/PrinterStage';
import { DeskReceipt } from '../components/DeskReceipt';

interface DeskViewProps {
  state: PersistedState;
  actions: ReceiptStoreActions;
  t: I18nStrings;
}

const STACK_ANCHOR = { x: 470, y: 64 };
const TEAR_DROP_PX = 14;

/**
 * 浏览器预览：在一张模拟桌面上同时展示打印机与所有桌面小票，用于开发与视觉验收
 */
export function DeskView({ state, actions, t }: DeskViewProps) {
  const active = state.receipts.filter((item) => !item.archived);
  const stacked = state.settings.stackedMode;

  const handleTearOff = useCallback(
    async (receipt: ReceiptItem, rect: DOMRect) => {
      // 连续撕下多张小票时自动轻微错开，避免新纸条完全覆盖上一张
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

  const toggleStack = useCallback(() => void actions.toggleStack(STACK_ANCHOR), [actions]);

  return (
    <main className="desk">
      <div className="desk__printer">
        <PrinterStage
          state={state}
          actions={actions}
          t={t}
          isDesktopWindow={false}
          onTearOff={handleTearOff}
          onToggleStack={toggleStack}
          onHide={() => undefined}
        />
      </div>

      {active.map((receipt) => (
        <DeskReceipt key={receipt.id} receipt={receipt} t={t} actions={actions} stacked={stacked} onUnstack={toggleStack} />
      ))}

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
