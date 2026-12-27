import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

export type ReorderGroup = 'active' | 'archived-pinned' | 'archived-unpinned';

export interface ActiveReorderState {
  group: ReorderGroup;
  draggingId: string;
  originIndex: number;
  targetIndex: number;
  /** 拖动卡片相对于原位置的位移（本地未缩放 CSS 像素） */
  translateY: number;
  /** 单行步长（本地未缩放 CSS 像素，用于相邻卡片让位平移） */
  strideLocal: number;
}

interface PendingDrag {
  group: ReorderGroup;
  id: string;
  groupIds: string[];
  originIndex: number;
  targetIndex: number;
  startClientX: number;
  startClientY: number;
  lastClientY: number;
  startScrollTop: number;
  scaleFactor: number;
  strideViewport: number;
  strideLocal: number;
  active: boolean;
}

interface UseListReorderOptions {
  /** 搜索过滤期间关闭拖动，避免跳过被隐藏条目导致意外排序 */
  enabled: boolean;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  /** 跨过槽位边界时的轻微触感反馈回调 */
  onStepChange?: () => void;
  /** 松手确认新顺序后的持久化回调 */
  onCommit: (group: ReorderGroup, orderedIds: string[]) => void;
}

const DRAG_ACTIVATION_PX = 5;
const AUTO_SCROLL_EDGE_PX = 28;
const AUTO_SCROLL_MAX_SPEED = 7;

/**
 * 「打开」页签列表指针拖动排序 Hook
 * NOTE: 采用指针捕获 + Transform 槽位让位，完全规避 HTML5 DnD 幽灵残影与 CSS zoom 偏移问题，
 * 同时区分短按点击（恢复/聚焦小票）与长按垂直拖动（实时排序）
 */
export function useListReorder({
  enabled,
  scrollContainerRef,
  onStepChange,
  onCommit,
}: UseListReorderOptions) {
  const [activeReorder, setActiveReorder] = useState<ActiveReorderState | null>(null);
  const dragRef = useRef<PendingDrag | null>(null);
  const suppressClickUntilRef = useRef(0);
  const autoScrollRafRef = useRef(0);
  const onStepChangeRef = useRef(onStepChange);
  onStepChangeRef.current = onStepChange;
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  const stopAutoScroll = useCallback(() => {
    if (autoScrollRafRef.current) {
      window.cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = 0;
    }
  }, []);

  const updateDragPosition = useCallback((clientY: number) => {
    const drag = dragRef.current;
    if (!drag || !drag.active) return;

    const scrollEl = scrollContainerRef.current;
    const scrollDeltaViewport = scrollEl
      ? (scrollEl.scrollTop - drag.startScrollTop) * drag.scaleFactor
      : 0;
    const rawDeltaViewport = clientY - drag.startClientY + scrollDeltaViewport;
    const minOffsetViewport = -drag.originIndex * drag.strideViewport;
    const maxOffsetViewport = (drag.groupIds.length - 1 - drag.originIndex) * drag.strideViewport;
    const clampedViewport = Math.min(maxOffsetViewport, Math.max(minOffsetViewport, rawDeltaViewport));
    const translateY = clampedViewport / drag.scaleFactor;

    const stepOffset = Math.round(clampedViewport / drag.strideViewport);
    const nextTarget = Math.min(drag.groupIds.length - 1, Math.max(0, drag.originIndex + stepOffset));
    if (nextTarget !== drag.targetIndex) {
      drag.targetIndex = nextTarget;
      onStepChangeRef.current?.();
    }

    setActiveReorder({
      group: drag.group,
      draggingId: drag.id,
      originIndex: drag.originIndex,
      targetIndex: nextTarget,
      translateY,
      strideLocal: drag.strideLocal,
    });
  }, [scrollContainerRef]);

  const scheduleAutoScroll = useCallback(() => {
    stopAutoScroll();
    const tick = () => {
      const drag = dragRef.current;
      const scrollEl = scrollContainerRef.current;
      if (!drag || !drag.active || !scrollEl) {
        autoScrollRafRef.current = 0;
        return;
      }
      const rect = scrollEl.getBoundingClientRect();
      let speed = 0;
      if (drag.lastClientY < rect.top + AUTO_SCROLL_EDGE_PX && scrollEl.scrollTop > 0) {
        const ratio = Math.min(1, (rect.top + AUTO_SCROLL_EDGE_PX - drag.lastClientY) / AUTO_SCROLL_EDGE_PX);
        speed = -Math.max(1.5, ratio * AUTO_SCROLL_MAX_SPEED);
      } else if (
        drag.lastClientY > rect.bottom - AUTO_SCROLL_EDGE_PX &&
        scrollEl.scrollTop + scrollEl.clientHeight < scrollEl.scrollHeight
      ) {
        const ratio = Math.min(1, (drag.lastClientY - (rect.bottom - AUTO_SCROLL_EDGE_PX)) / AUTO_SCROLL_EDGE_PX);
        speed = Math.max(1.5, ratio * AUTO_SCROLL_MAX_SPEED);
      }

      if (speed !== 0) {
        scrollEl.scrollTop += speed;
        updateDragPosition(drag.lastClientY);
      }
      autoScrollRafRef.current = window.requestAnimationFrame(tick);
    };
    autoScrollRafRef.current = window.requestAnimationFrame(tick);
  }, [scrollContainerRef, stopAutoScroll, updateDragPosition]);

  const cleanupListenersRef = useRef<(() => void) | null>(null);

  const finishDrag = useCallback(
    (commitOrder: boolean) => {
      stopAutoScroll();
      cleanupListenersRef.current?.();
      cleanupListenersRef.current = null;

      const drag = dragRef.current;
      dragRef.current = null;
      setActiveReorder(null);

      if (!drag || !drag.active) return;
      // 吞掉拖拽松手后的尾部 click，防止误触发“恢复查看”
      suppressClickUntilRef.current = Date.now() + 280;

      if (commitOrder && drag.targetIndex !== drag.originIndex) {
        const nextIds = [...drag.groupIds];
        const [moved] = nextIds.splice(drag.originIndex, 1);
        nextIds.splice(drag.targetIndex, 0, moved);
        onCommitRef.current(drag.group, nextIds);
      }
    },
    [stopAutoScroll],
  );

  useEffect(() => {
    return () => {
      stopAutoScroll();
      cleanupListenersRef.current?.();
    };
  }, [stopAutoScroll]);

  const startItemPointerDown = useCallback(
    (group: ReorderGroup, id: string, groupIds: string[]) => (event: ReactPointerEvent<HTMLLIElement>) => {
      if (!enabled || event.button !== 0 || groupIds.length <= 1) return;
      const target = event.target as HTMLElement;
      // 右侧功能按钮（置顶/恢复/删除）保持独立点击，不触发列表拖动
      if (target.closest('.archive-item__actions')) return;

      const originIndex = groupIds.indexOf(id);
      if (originIndex < 0) return;

      const rowEl = event.currentTarget;
      const rowRect = rowEl.getBoundingClientRect();
      // 用实际渲染高度与本地 offsetHeight 之比自校准 CSS zoom，确保任意缩放比例下跟手 1:1
      const scaleFactor = rowEl.offsetHeight > 0 ? rowRect.height / rowEl.offsetHeight : 1;

      const listEl = rowEl.parentElement;
      const groupNodes = listEl
        ? Array.from(listEl.querySelectorAll<HTMLLIElement>(`li[data-reorder-group="${group}"]`))
        : [];
      let strideViewport = rowRect.height + 5 * scaleFactor;
      if (originIndex + 1 < groupNodes.length) {
        const nextRect = groupNodes[originIndex + 1].getBoundingClientRect();
        if (nextRect.top > rowRect.top) strideViewport = nextRect.top - rowRect.top;
      } else if (originIndex - 1 >= 0 && groupNodes[originIndex - 1]) {
        const prevRect = groupNodes[originIndex - 1].getBoundingClientRect();
        if (rowRect.top > prevRect.top) strideViewport = rowRect.top - prevRect.top;
      }
      const strideLocal = strideViewport / scaleFactor;

      dragRef.current = {
        group,
        id,
        groupIds,
        originIndex,
        targetIndex: originIndex,
        startClientX: event.clientX,
        startClientY: event.clientY,
        lastClientY: event.clientY,
        startScrollTop: scrollContainerRef.current?.scrollTop ?? 0,
        scaleFactor,
        strideViewport,
        strideLocal,
        active: false,
      };

      const handleMove = (moveEvent: PointerEvent) => {
        const drag = dragRef.current;
        if (!drag) return;
        drag.lastClientY = moveEvent.clientY;
        if (!drag.active) {
          const dist = Math.hypot(moveEvent.clientX - drag.startClientX, moveEvent.clientY - drag.startClientY);
          if (dist < DRAG_ACTIVATION_PX) return;
          drag.active = true;
          scheduleAutoScroll();
        }
        moveEvent.preventDefault();
        updateDragPosition(moveEvent.clientY);
      };

      const handleUp = () => finishDrag(true);
      const handleCancel = () => finishDrag(false);
      const handleKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key === 'Escape' && dragRef.current?.active) {
          keyEvent.preventDefault();
          keyEvent.stopPropagation();
          finishDrag(false);
        }
      };

      cleanupListenersRef.current?.();
      window.addEventListener('pointermove', handleMove, { passive: false });
      window.addEventListener('pointerup', handleUp);
      window.addEventListener('pointercancel', handleCancel);
      window.addEventListener('keydown', handleKeyDown, true);
      cleanupListenersRef.current = () => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleUp);
        window.removeEventListener('pointercancel', handleCancel);
        window.removeEventListener('keydown', handleKeyDown, true);
      };
    },
    [enabled, finishDrag, scheduleAutoScroll, scrollContainerRef, updateDragPosition],
  );

  const shouldSuppressClick = useCallback(() => Date.now() < suppressClickUntilRef.current, []);

  const getItemStyle = useCallback(
    (group: ReorderGroup, id: string, indexInGroup: number): CSSProperties | undefined => {
      if (!activeReorder || activeReorder.group !== group) return undefined;
      if (id === activeReorder.draggingId) {
        return {
          transform: `translate3d(0, ${activeReorder.translateY}px, 0) scale(1.018)`,
          zIndex: 20,
        };
      }
      const { originIndex, targetIndex, strideLocal } = activeReorder;
      if (originIndex < targetIndex && indexInGroup > originIndex && indexInGroup <= targetIndex) {
        return { transform: `translate3d(0, ${-strideLocal}px, 0)` };
      }
      if (originIndex > targetIndex && indexInGroup >= targetIndex && indexInGroup < originIndex) {
        return { transform: `translate3d(0, ${strideLocal}px, 0)` };
      }
      return { transform: 'translate3d(0, 0, 0)' };
    },
    [activeReorder],
  );

  return {
    activeReorder,
    startItemPointerDown,
    shouldSuppressClick,
    getItemStyle,
  };
}
