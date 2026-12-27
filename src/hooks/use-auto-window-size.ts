import { useEffect, useRef, type RefObject } from 'react';
import { resizeCurrentWindow, resizeMainWindowSmart } from '../utils/tauri-bridge';

interface AutoWindowSizeOptions {
  /** 主打印机窗口启用智能边界适配：靠屏幕右侧时锁定右缘向左展开，杜绝右侧裁切 */
  smartMain?: boolean;
  anchorRight?: boolean;
}

/**
 * 让透明无边框窗口始终贴合内容尺寸
 * NOTE: 透明区域在 Windows 上依然会拦截鼠标点击，所以窗口必须随内容收放，不能预留大块空白
 */
export function useAutoWindowSize(
  targetRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  onSized?: () => void,
  watchKey?: unknown,
  options?: AutoWindowSizeOptions,
): void {
  const smartMain = options?.smartMain ?? false;
  const anchorRightRef = useRef(options?.anchorRight ?? false);
  anchorRightRef.current = options?.anchorRight ?? false;

  useEffect(() => {
    const element = targetRef.current;
    if (!enabled || !element) return;

    let frame = 0;
    let lastKey = '';

    const apply = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = element.getBoundingClientRect();
        const width = Math.ceil(rect.width);
        const height = Math.ceil(rect.height);
        const key = `${width}x${height}`;
        if (key === lastKey) return;
        lastKey = key;
        const task = smartMain
          ? resizeMainWindowSmart(width, height, anchorRightRef.current)
          : resizeCurrentWindow(width, height);
        void task.then(() => onSized?.());
      });
    };

    const observer = new ResizeObserver(apply);
    observer.observe(element);
    apply();

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [enabled, targetRef, onSized, watchKey, smartMain]);
}
