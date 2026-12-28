import { useCallback, useRef, type PointerEvent as ReactPointerEvent } from 'react';

const DRAG_THRESHOLD_PX = 4;

interface DragIntentOptions {
  /** 指针移动超过阈值时触发（用于启动系统级窗口拖拽） */
  onDragStart: () => void;
  /** 未拖动、视为单击时触发 */
  onTap?: () => void;
}

/**
 * 区分「单击」与「拖动」意图
 * NOTE: Tauri 的 startDragging 一旦调用就会接管鼠标，后续 click 不再触发；
 * 因此必须等指针真正移动后再开始拖拽，才能让小票上的勾选框、按钮保持可点
 */
export function useDragIntent({ onDragStart, onTap }: DragIntentOptions) {
  const originRef = useRef<{ x: number; y: number; dragging: boolean } | null>(null);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('[data-no-drag], [data-text-select], button, input, textarea, select, a')) return;
    originRef.current = { x: event.clientX, y: event.clientY, dragging: false };
  }, []);

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const origin = originRef.current;
      if (!origin || origin.dragging || event.buttons !== 1) return;
      if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) >= DRAG_THRESHOLD_PX) {
        origin.dragging = true;
        originRef.current = null;
        onDragStart();
      }
    },
    [onDragStart],
  );

  const onPointerUp = useCallback(() => {
    const origin = originRef.current;
    originRef.current = null;
    if (origin && !origin.dragging) onTap?.();
  }, [onTap]);

  return { onPointerDown, onPointerMove, onPointerUp };
}
