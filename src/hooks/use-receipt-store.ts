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
  toggleStack: (anchor: StackAnchor, focusId?: string) => Promise<void>;
  moveStack: (x: number, y: number) => Promise<void>;
  detachFromStack: (id: string) => Promise<void>;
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
          const activeList = prev.receipts.filter((item) => !item.archived);
          const activeOrders = activeList
            .filter((item) => typeof item.activeOrder === 'number')
            .map((item) => item.activeOrder!);
          const nextActiveOrder = activeOrders.length > 0 ? Math.min(...activeOrders) - 1 : undefined;
          const stackedList = activeList.filter((item) => !item.detachedFromStack);
          // 若当前处于堆叠态且已有纸叠，新撕出的小票直接落到整摞最顶层，原撕出坐标记为展开回位坐标
          const joinStack = prev.settings.stackedMode && stackedList.length > 0;
          const stackOrigin = joinStack ? stackedList[0] : null;
          return {
            ...prev,
            nextSerial: prev.nextSerial + 1,
            receipts: [
              ...prev.receipts,
              {
                ...receipt,
                x: stackOrigin ? stackOrigin.x : receipt.x,
                y: stackOrigin ? stackOrigin.y : receipt.y,
                homeX: joinStack ? receipt.x : receipt.homeX,
                homeY: joinStack ? receipt.y : receipt.homeY,
                detachedFromStack: undefined,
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
          const patched = patchReceipt(prev, id, {
            archived: true,
            pinned: false,
            homeX: undefined,
            homeY: undefined,
            homeTilt: undefined,
            detachedFromStack: undefined,
            archivePinned: keepArchivePin,
            archivePinnedAt: keepArchivePin ? target.archivePinnedAt ?? Date.now() : undefined,
            archiveOrder: nextArchiveOrder,
          });
          const remainingInStack = patched.receipts.filter((item) => !item.archived && !item.detachedFromStack);
          if (patched.settings.stackedMode && remainingInStack.length < 2) {
            return {
              ...patched,
              receipts: patched.receipts.map((item) =>
                !item.archived
                  ? { ...item, homeX: undefined, homeY: undefined, homeTilt: undefined, detachedFromStack: undefined }
                  : item,
              ),
              settings: { ...patched.settings, stackedMode: false },
            };
          }
          return patched;
        }),

      restoreReceipt: (id) =>
        commit((prev) => {
          const target = prev.receipts.find((item) => item.id === id);
          if (!target) return prev;
          const stackedList = prev.receipts.filter((item) => !item.archived && !item.detachedFromStack);
          const joinStack = prev.settings.stackedMode && stackedList.length > 0;
          const stackOrigin = joinStack ? stackedList[0] : null;
          return patchReceipt(prev, id, {
            archived: false,
            x: stackOrigin ? stackOrigin.x : target.x,
            y: stackOrigin ? stackOrigin.y : target.y,
            homeX: joinStack ? target.x : undefined,
            homeY: joinStack ? target.y : undefined,
            detachedFromStack: undefined,
            zIndex: getTopZIndex(prev.receipts) + 1,
          });
        }),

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
          const stackedList = prev.receipts.filter((item) => !item.archived && !item.detachedFromStack);
          const joinStack = prev.settings.stackedMode && stackedList.length > 0;
          const stackOrigin = joinStack ? stackedList[0] : null;
          return {
            ...prev,
            nextSerial: Math.max(prev.nextSerial, receipt.serialNumber + 1),
            receipts: [
              ...prev.receipts,
              {
                ...receipt,
                archived: false,
                x: stackOrigin ? stackOrigin.x : receipt.x,
                y: stackOrigin ? stackOrigin.y : receipt.y,
                homeX: joinStack ? receipt.x : receipt.homeX,
                homeY: joinStack ? receipt.y : receipt.homeY,
                detachedFromStack: undefined,
                zIndex: getTopZIndex(prev.receipts) + 1,
              },
            ],
          };
        }),

      deleteReceipt: (id) =>
        commit((prev) => {
          let receipts = prev.receipts.filter((item) => item.id !== id);
          void cleanupUnusedReceiptImages(receipts);
          const remainingInStack = receipts.filter((item) => !item.archived && !item.detachedFromStack);
          const shouldExitStack = prev.settings.stackedMode && remainingInStack.length < 2;
          if (shouldExitStack) {
            receipts = receipts.map((item) =>
              !item.archived
                ? { ...item, homeX: undefined, homeY: undefined, homeTilt: undefined, detachedFromStack: undefined }
                : item,
            );
          }
          return {
            ...prev,
            receipts,
            settings: shouldExitStack ? { ...prev.settings, stackedMode: false } : prev.settings,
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

      toggleStack: (anchor, focusId) =>
        commit((prev) => {
          const activeList = prev.receipts.filter((item) => !item.archived);
          const stacking = !prev.settings.stackedMode;

          if (stacking && activeList.length < 2) {
            return { ...prev, settings: { ...prev.settings, stackedMode: false } };
          }

          // 堆叠时让置顶便签排在最上层，其次按原层级从底到顶排列
          const activeOrder = [...activeList]
            .sort((a, b) => Number(Boolean(a.pinned)) - Number(Boolean(b.pinned)) || a.zIndex - b.zIndex)
            .map((item) => item.id);
          const baseZ = getTopZIndex(prev.receipts) + 1;

          const receipts = prev.receipts.map((item) => {
            const order = activeOrder.indexOf(item.id);
            if (order < 0) return item;
            if (stacking) {
              return {
                ...item,
                homeX: item.homeX ?? item.x,
                homeY: item.homeY ?? item.y,
                homeTilt: item.tilt,
                detachedFromStack: undefined,
                x: Math.round(anchor.x),
                y: Math.round(anchor.y),
                tilt: 0,
                zIndex: baseZ + order,
              };
            }
            const nextZ = focusId && item.id === focusId ? baseZ + activeOrder.length + 1 : item.zIndex;
            // 单张抽出的便签展开时停在用户摆好的当前位置；仍在摞里的便签恢复各自原位
            const restoreX = item.detachedFromStack ? item.x : (item.homeX ?? item.x);
            const restoreY = item.detachedFromStack ? item.y : (item.homeY ?? item.y);
            return {
              ...item,
              x: restoreX,
              y: restoreY,
              tilt: 0,
              zIndex: nextZ,
              homeX: undefined,
              homeY: undefined,
              homeTilt: undefined,
              detachedFromStack: undefined,
            };
          });

          return { ...prev, receipts, settings: { ...prev.settings, stackedMode: stacking } };
        }),

      moveStack: (x, y) =>
        commit((prev) => {
          const rx = Math.round(x);
          const ry = Math.round(y);
          return {
            ...prev,
            receipts: prev.receipts.map((item) =>
              !item.archived && !item.detachedFromStack ? { ...item, x: rx, y: ry } : item,
            ),
          };
        }),

      detachFromStack: (id) =>
        commit((prev) => {
          const target = prev.receipts.find((item) => item.id === id && !item.archived);
          if (!target || !prev.settings.stackedMode) return prev;
          const remainingInStack = prev.receipts.filter(
            (item) => !item.archived && !item.detachedFromStack && item.id !== id,
          );
          const detachedCount = prev.receipts.filter((item) => !item.archived && item.detachedFromStack).length;
          const cardW = target.customWidth ?? (target.width === 'narrow' ? 224 : target.width === 'wide' ? 292 : 256);
          const availW =
            typeof window !== 'undefined'
              ? isTauriRuntime()
                ? window.screen?.availWidth || 1280
                : window.innerWidth || 1280
              : 1280;
          const preferRightX = target.x + cardW + 34 + detachedCount * 22;
          const nextX =
            preferRightX + cardW <= availW - 24
              ? Math.round(preferRightX)
              : Math.max(20, Math.round(target.x - cardW - 28 - detachedCount * 22));
          const nextY = Math.round(target.y + detachedCount * 16);
          const topZ = getTopZIndex(prev.receipts) + 1;

          // 抽出后摞内仅剩 1 张时自动结束堆叠，两张便签都自然独立留在桌面
          if (remainingInStack.length < 2) {
            return {
              ...prev,
              receipts: prev.receipts.map((item) => {
                if (item.archived) return item;
                if (item.id === id) {
                  return {
                    ...item,
                    x: nextX,
                    y: nextY,
                    zIndex: topZ,
                    homeX: undefined,
                    homeY: undefined,
                    homeTilt: undefined,
                    detachedFromStack: undefined,
                  };
                }
                return {
                  ...item,
                  homeX: undefined,
                  homeY: undefined,
                  homeTilt: undefined,
                  detachedFromStack: undefined,
                };
              }),
              settings: { ...prev.settings, stackedMode: false },
            };
          }

          return patchReceipt(prev, id, {
            detachedFromStack: true,
            x: nextX,
            y: nextY,
            zIndex: topZ,
            homeX: undefined,
            homeY: undefined,
            homeTilt: undefined,
          });
        }),
    }),
    [commit],
  );

  return { state, actions };
}
