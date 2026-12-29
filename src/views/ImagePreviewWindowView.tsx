import { useCallback, useEffect, useState } from 'react';
import type { I18nStrings } from '../constants/i18n';
import { ImageLightbox } from '../components/ImageLightbox';
import {
  closeCurrentWindow,
  fitImagePreviewWindow,
  getPreviewImage,
  showCurrentWindow,
  subscribePreviewImageChanged,
  type PreviewImagePayload,
} from '../utils/tauri-bridge';

interface ImagePreviewWindowViewProps {
  t: I18nStrings;
}

/**
 * Tauri 独立高清大图预览窗口：按原图比例自适应窗体尺寸，支持完整查看、多图切换、滚轮缩放、复制原图与无损导出
 */
export function ImagePreviewWindowView({ t }: ImagePreviewWindowViewProps) {
  const [payload, setPayload] = useState<PreviewImagePayload | null>(null);

  useEffect(() => {
    let disposed = false;
    const load = () => {
      void getPreviewImage().then((next) => {
        if (!disposed) setPayload(next);
      });
    };
    load();

    // 兜底显示：即使图片极端情况下加载失败，也不让隐藏预览窗一直卡住
    const fallbackTimer = window.setTimeout(() => {
      if (!disposed) void showCurrentWindow();
    }, 500);

    let unlisten: (() => void) | null = null;
    void subscribePreviewImageChanged(load).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });

    return () => {
      disposed = true;
      window.clearTimeout(fallbackTimer);
      unlisten?.();
    };
  }, []);

  const handleImageLoaded = useCallback((width: number, height: number) => {
    void fitImagePreviewWindow(width, height);
  }, []);

  if (!payload || payload.images.length === 0) return null;

  return (
    <ImageLightbox
      src={payload.images[payload.index] ?? payload.images[0]}
      images={payload.images}
      initialIndex={payload.index}
      standalone
      saveLabel={t.exportPng}
      savedLabel={t.exportedPng}
      copyLabel={t.copyImage}
      copiedLabel={t.copiedImage}
      prevLabel={t.prevImage}
      nextLabel={t.nextImage}
      closeLabel={t.close}
      onImageLoaded={handleImageLoaded}
      onClose={() => void closeCurrentWindow()}
    />
  );
}
