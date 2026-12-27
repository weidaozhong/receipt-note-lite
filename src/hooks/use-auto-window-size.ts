import { useEffect, type RefObject } from 'react';
import { resizeCurrentWindow } from '../utils/tauri-bridge';

/**
 * 让透明无边框窗口始终贴合内容尺寸
 * NOTE: 透明区域在 Windows 上依然会拦截鼠标点击，所以窗口必须随内容收放，不能预留大块空白
 * @param targetRef 需要测量的根元素（应为 width: max-content 的包裹层）
 * @param enabled 仅在 Tauri 窗口模式下启用
 * @param onSized 每次尺寸应用后的回调（例如首次就绪后再显示窗口）
 */
export function useAutoWindowSize(
  targetRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  onSized?: () => void,
  watchKey?: unknown,
): void {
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
        void resizeCurrentWindow(width, height).then(() => onSized?.());
      });
    };

    const observer = new ResizeObserver(apply);
    observer.observe(element);
    apply();

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [enabled, targetRef, onSized, watchKey]);
}
