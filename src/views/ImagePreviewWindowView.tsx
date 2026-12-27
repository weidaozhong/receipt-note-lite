import { useEffect, useState } from 'react';
import type { I18nStrings } from '../constants/i18n';
import { ImageLightbox } from '../components/ImageLightbox';
import {
  closeCurrentWindow,
  getPreviewImage,
  subscribePreviewImageChanged,
} from '../utils/tauri-bridge';

interface ImagePreviewWindowViewProps {
  t: I18nStrings;
}

/**
 * Tauri 独立高清大图预览窗口：点击小票任意图片弹出，支持 Esc 关闭与另存为原图
 */
export function ImagePreviewWindowView({ t }: ImagePreviewWindowViewProps) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    const load = () => {
      void getPreviewImage().then((next) => {
        if (!disposed) setSrc(next);
      });
    };
    load();

    let unlisten: (() => void) | null = null;
    void subscribePreviewImageChanged(load).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  if (!src) return null;

  return (
    <ImageLightbox
      src={src}
      standalone
      saveLabel={t.exportPng}
      savedLabel={t.exportedPng}
      closeLabel={t.close}
      onClose={() => void closeCurrentWindow()}
    />
  );
}
