import { useEffect, useMemo } from 'react';
import { I18N } from './constants/i18n';
import { useReceiptStore } from './hooks/use-receipt-store';
import { getWindowContext } from './utils/tauri-bridge';
import { DeskView } from './views/DeskView';
import { ImagePreviewWindowView } from './views/ImagePreviewWindowView';
import { PrinterWindowView } from './views/PrinterWindowView';
import { ReceiptWindowView } from './views/ReceiptWindowView';

/**
 * 应用根组件：按窗口角色分发到桌面预览 / 打印机窗口 / 小票窗口 / 图片预览窗口
 */
export default function App() {
  const context = useMemo(getWindowContext, []);
  const { state, actions } = useReceiptStore();
  const language = state?.settings.language ?? 'zh-CN';
  const t = I18N[language] ?? I18N['zh-CN'];

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dataset.mode = context.mode;
  }, [context.mode, language]);

  if (context.mode === 'image-preview') {
    return <ImagePreviewWindowView t={t} />;
  }

  if (!state) return null;

  if (context.mode === 'receipt') {
    return <ReceiptWindowView receiptId={context.receiptId} state={state} actions={actions} t={t} />;
  }
  if (context.mode === 'printer') {
    return <PrinterWindowView state={state} actions={actions} t={t} />;
  }
  return <DeskView state={state} actions={actions} t={t} />;
}
