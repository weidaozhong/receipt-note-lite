import { useEffect, useState } from 'react';
import { getCachedReceiptImageSrc, resolveReceiptImageSrc } from '../utils/tauri-bridge';

interface ReceiptImageProps {
  src: string;
  className?: string;
  alt?: string;
}

/**
 * 统一小票图片渲染组件：同时兼容浏览器内联 data URL 与桌面端独立落盘的 local-img:// 引用
 */
export function ReceiptImage({ src, className, alt = '' }: ReceiptImageProps) {
  const [resolved, setResolved] = useState<string | null>(() => getCachedReceiptImageSrc(src));

  useEffect(() => {
    const cached = getCachedReceiptImageSrc(src);
    if (cached) {
      setResolved(cached);
      return;
    }
    let cancelled = false;
    void resolveReceiptImageSrc(src).then((url) => {
      if (!cancelled) setResolved(url);
    });
    return () => {
      cancelled = true;
    };
  }, [src]);

  if (!resolved) {
    return <span className={`receipt-img-placeholder ${className ?? ''}`} aria-hidden="true" />;
  }

  return <img src={resolved} alt={alt} className={className} draggable={false} />;
}
