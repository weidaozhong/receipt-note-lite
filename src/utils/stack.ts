import type { ReceiptItem } from '../types/receipt';

/**
 * 返回当前处于纸叠内（未归档且未被单张抽出）的小票，按从顶到底顺序排列（index 0 为最顶层）
 */
export function getStackOrderedReceipts(receipts: ReceiptItem[]): ReceiptItem[] {
  return receipts
    .filter((item) => !item.archived && !item.detachedFromStack)
    .sort((a, b) => {
      if (b.zIndex !== a.zIndex) return b.zIndex - a.zIndex;
      const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (pinDiff !== 0) return pinDiff;
      return b.updatedAt - a.updatedAt;
    });
}

/**
 * 返回堆叠模式下已单张抽出、独立显示在桌面的小票列表
 */
export function getDetachedReceipts(receipts: ReceiptItem[], stackedMode: boolean): ReceiptItem[] {
  if (!stackedMode) return [];
  return receipts.filter((item) => !item.archived && Boolean(item.detachedFromStack));
}

/**
 * 返回堆叠模式下唯一承载整摞纸叠的顶层窗口 ID；非堆叠态或摞内不足 2 张时返回 null
 */
export function getStackLeaderId(receipts: ReceiptItem[], stackedMode: boolean): string | null {
  if (!stackedMode) return null;
  const ordered = getStackOrderedReceipts(receipts);
  return ordered.length > 1 ? ordered[0].id : null;
}

/**
 * 返回堆叠模式下允许显示的所有桌面窗口 ID（顶层纸叠承载窗 + 已单张抽出的窗口）；平铺态返回 null
 */
export function getStackVisibleIds(receipts: ReceiptItem[], stackedMode: boolean): string[] | null {
  const leaderId = getStackLeaderId(receipts, stackedMode);
  if (!leaderId) return null;
  const detachedIds = getDetachedReceipts(receipts, stackedMode).map((item) => item.id);
  return [leaderId, ...detachedIds];
}
