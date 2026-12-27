import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppSettings, PersistedState, ReceiptItem } from '../types/receipt';
import {
  cleanupUnusedReceiptImages,
  isTauriRuntime,
  loadPersistedState,
  savePersistedState,
  subscribeStateUpdates,
} from '../utils/tauri-bridge';
import { blocksToContent, receiptToBlocks, toggleChecklistBlock } from '../utils/blocks';

type StateUpdater = (prev: PersistedState) => PersistedState;

export interface StackAnchor {
  x: number;
  y: number;
}

export interface ReceiptStoreActions {
  addReceipt: (receipt: ReceiptItem) => Promise<void>;
  updateReceipt: (id: string, patch: Partial<ReceiptItem>) => Promise<void>;
  toggleLine: (id: string, lineIndex: number) => Promise<void>;
  archiveReceipt: (id: string) => Promise<void>;
  restoreReceipt: (id: string) => Promise<void>;
  toggleArchivePin: (id: string) => Promise<'pinned' | 'unpinned' | 'limit'>;
  reorderReceipts: (scope: 'active' | 'archived', orderedIds: string[]) => Promise<void>;
  restoreDeletedReceipt: (receipt: ReceiptItem) => Promise<void>;
  deleteReceipt: (id: string) => Promise<void>;
  clearArchived: () => Promise<void>;
  bringToFront: (id: string) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  toggleStack: (anchor: StackAnchor) => Promise<void>;
}

function patchReceipt(prev: PersistedState, id: string, patch: Partial<ReceiptItem>): PersistedState {
  return {
    ...prev,
    receipts: prev.receipts.map((item) => (item.id === id ? { ...item, ...patch } : item)),
  };
}

function getTopZIndex(receipts: ReceiptItem[]): number {
  return receipts.reduce((max, item) => Math.max(max, item.zIndex), 0);
}

/**
 * 小票与设置的全局状态仓库
 * NOTE: Tauri 下多个窗口共享同一份 JSON 文件，每次修改都先读取磁盘最新值再应用，
 * 并用串行队列保证本窗口内的写入顺序，避免旧快照覆盖其他窗口刚写入的内容
 */
export function useReceiptStore(): { state: PersistedState | null; actions: ReceiptStoreActions } {
  const [state, setState] = useState<PersistedState | null>(null);
  const stateRef = useRef<PersistedState | null>(null);
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const reload = useCallback(async () => {
    const loaded = await loadPersistedState();
    stateRef.current = loaded;
    setState(loaded);
  }, []);

  useEffect(() => {
    void reload();
    let unsubscribe: (() => void) | null = null;
    let disposed = false;
    void subscribeStateUpdates(() => {
      void reload();
    }).then((fn) => {
      if (disposed) fn();
      else unsubscribe = fn;
    });
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [reload]);

  const commit = useCallback((updater: StateUpdater): Promise<void> => {
    const task = queueRef.current.then(async () => {
      const base = isTauriRuntime() || !stateRef.current ? await loadPersistedState() : stateRef.current;
      const next = updater(base);
      stateRef.current = next;
      setState(next);
      await savePersistedState(next);
    });
    // 某次写入失败不应卡死后续队列
    queueRef.current = task.catch(() => undefined);
    return task;
  }, []);

  const actions = useMemo<ReceiptStoreActions>(
    () => ({
      addReceipt: (receipt) =>
        commit((prev) => {
          const activeOrders = prev.receipts
            .filter((item) => !item.archived && typeof item.activeOrder === 'number')
            .map((item) => item.activeOrder!);
          const nextActiveOrder = activeOrders.length > 0 ? Math.min(...activeOrders) - 1 : undefined;
          return {
            ...prev,
            nextSerial: prev.nextSerial + 1,
            receipts: [
              ...prev.receipts,
              {
                ...receipt,
                serialNumber: prev.nextSerial,
                zIndex: getTopZIndex(prev.receipts) + 1,
                activeOrder: nextActiveOrder,
              },
            ],
          };
        }),

      updateReceipt: (id, patch) => commit((prev) => patchReceipt(prev, id, { ...patch, updatedAt: Date.now() })),

      toggleLine: (id, lineIndex) =>
        commit((prev) => {
          const target = prev.receipts.find((item) => item.id === id);
          if (!target) return prev;
          const currentBlocks = receiptToBlocks(target);
          const nextBlocks = toggleChecklistBlock(currentBlocks, lineIndex);
          return patchReceipt(prev, id, {
            blocks: nextBlocks,
            content: blocksToContent(nextBlocks),
            updatedAt: Date.now(),
          });
        }),

      archiveReceipt: (id) =>
        commit((prev) => {
          const target = prev.receipts.find((item) => item.id === id);
          if (!target) return prev;
          // 保留归档置顶与排序记忆：从归档点开查看后再重新归档时，自动回到原分组原位置
          const otherPinnedCount = prev.receipts.filter(
            (item) => item.id !== id && item.archived && item.archivePinned,
          ).length;
          const keepArchivePin = Boolean(target.archivePinned) && otherPinnedCount < 3;
          let nextArchiveOrder = target.archiveOrder;
          if (typeof nextArchiveOrder !== 'number') {
            const peerOrders = prev.receipts
              .filter(
                (item) =>
                  item.id !== id &&
                  item.archived &&
                  Boolean(item.archivePinned) === keepArchivePin &&
                  typeof item.archiveOrder === 'number',
              )
              .map((item) => item.archiveOrder!);
            if (peerOrders.length > 0) {
              nextArchiveOrder = Math.min(...peerOrders) - 1;
            }
          }
          return patchReceipt(prev, id, {
            archived: true,
            pinned: false,
            archivePinned: keepArchivePin,
            archivePinnedAt: keepArchivePin ? target.archivePinnedAt ?? Date.now() : undefined,
            archiveOrder: nextArchiveOrder,
          });
        }),

      restoreReceipt: (id) =>
        commit((prev) =>
          patchReceipt(prev, id, {
            archived: false,
            zIndex: getTopZIndex(prev.receipts) + 1,
          }),
        ),

      toggleArchivePin: async (id) => {
        let outcome: 'pinned' | 'unpinned' | 'limit' = 'unpinned';
        await commit((prev) => {
          const target = prev.receipts.find((item) => item.id === id && item.archived);
          if (!target) return prev;
          if (target.archivePinned) {
            outcome = 'unpinned';
            const unpinnedOrders = prev.receipts
              .filter(
                (item) =>
                  item.id !== id && item.archived && !item.archivePinned && typeof item.archiveOrder === 'number',
              )
              .map((item) => item.archiveOrder!);
            const nextOrder = unpinnedOrders.length > 0 ? Math.min(...unpinnedOrders) - 1 : undefined;
            return patchReceipt(prev, id, {
              archivePinned: false,
              archivePinnedAt: undefined,
              archiveOrder: nextOrder,
            });
          }
          const pinnedCount = prev.receipts.filter((item) => item.archived && item.archivePinned).length;
          if (pinnedCount >= 3) {
            outcome = 'limit';
            return prev;
          }
          outcome = 'pinned';
          const pinnedOrders = prev.receipts
            .filter(
              (item) => item.id !== id && item.archived && item.archivePinned && typeof item.archiveOrder === 'number',
            )
            .map((item) => item.archiveOrder!);
          const nextOrder = pinnedOrders.length > 0 ? Math.min(...pinnedOrders) - 1 : undefined;
          return patchReceipt(prev, id, {
            archivePinned: true,
            archivePinnedAt: Date.now(),
            archiveOrder: nextOrder,
          });
        });
        return outcome;
      },

      reorderReceipts: (scope, orderedIds) =>
        commit((prev) => {
          const orderMap = new Map(orderedIds.map((id, index) => [id, index]));
          if (orderMap.size === 0) return prev;
          const receipts = prev.receipts.map((item) => {
            const nextOrder = orderMap.get(item.id);
            if (nextOrder === undefined) return item;
            return scope === 'archived'
              ? { ...item, archiveOrder: nextOrder }
              : { ...item, activeOrder: nextOrder };
          });
          return { ...prev, receipts };
        }),

      restoreDeletedReceipt: (receipt) =>
        commit((prev) => {
          if (prev.receipts.some((item) => item.id === receipt.id)) return prev;
          return {
            ...prev,
            nextSerial: Math.max(prev.nextSerial, receipt.serialNumber + 1),
            receipts: [...prev.receipts, { ...receipt, archived: false, zIndex: getTopZIndex(prev.receipts) + 1 }],
          };
        }),

      deleteReceipt: (id) =>
        commit((prev) => {
          const receipts = prev.receipts.filter((item) => item.id !== id);
          void cleanupUnusedReceiptImages(receipts);
          return {
            ...prev,
            receipts,
            // 桌面与归档中的小票全部删空后，流水号计数器自动归零（下一张回到 NO.0001）
            nextSerial: receipts.length === 0 ? 1 : prev.nextSerial,
          };
        }),

      clearArchived: () =>
        commit((prev) => {
          const receipts = prev.receipts.filter((item) => !item.archived);
          void cleanupUnusedReceiptImages(receipts);
          return {
            ...prev,
            receipts,
            nextSerial: receipts.length === 0 ? 1 : prev.nextSerial,
          };
        }),

      bringToFront: (id) =>
        commit((prev) => {
          const top = getTopZIndex(prev.receipts);
          const target = prev.receipts.find((item) => item.id === id);
          // 已在最上层时不写盘，避免每次点击都触发多窗口同步
          if (!target || target.zIndex === top) return prev;
          return patchReceipt(prev, id, { zIndex: top + 1 });
        }),

      updateSettings: (patch) => commit((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } })),

      toggleStack: (anchor) =>
        commit((prev) => {
          const stacking = !prev.settings.stackedMode;
          const activeOrder = prev.receipts
            .filter((item) => !item.archived)
            .sort((a, b) => a.zIndex - b.zIndex)
            .map((item) => item.id);

          const receipts = prev.receipts.map((item) => {
            const order = activeOrder.indexOf(item.id);
            if (order < 0) return item;
            if (stacking) {
              return {
                ...item,
                homeX: item.x,
                homeY: item.y,
                homeTilt: item.tilt,
                x: anchor.x + order * 6,
                y: anchor.y + order * 8,
                tilt: 0,
              };
            }
            return {
              ...item,
              x: item.homeX ?? item.x,
              y: item.homeY ?? item.y,
              tilt: 0,
              homeX: undefined,
              homeY: undefined,
              homeTilt: undefined,
            };
          });

          return { ...prev, receipts, settings: { ...prev.settings, stackedMode: stacking } };
        }),
    }),
    [commit],
  );

  return { state, actions };
}
