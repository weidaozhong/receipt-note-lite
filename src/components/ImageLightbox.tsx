import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Download, X } from 'lucide-react';
import {
  isTauriRuntime,
  resolveReceiptImageSrc,
  savePngWithNativeDialog,
  startCurrentWindowDrag,
} from '../utils/tauri-bridge';

interface ImageLightboxProps {
  src: string;
  saveLabel: string;
  savedLabel: string;
  closeLabel: string;
  /** standalone=true 时用于独立桌面预览窗，直接占满当前窗口而非挂 Portal */
  standalone?: boolean;
  onClose: () => void;
}

/**
 * 将任意 WebP/JPEG/PNG data URL 转成标准 PNG 字节供另存为
 */
async function dataUrlToPngBytes(dataUrl: string): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || 1;
      canvas.height = img.naturalHeight || 1;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0);
      canvas.toBlob(async (blob) => {
        if (!blob) {
          resolve(null);
          return;
        }
        const buf = await blob.arrayBuffer();
        resolve(new Uint8Array(buf));
      }, 'image/png');
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

/**
 * 高清图片大图预览器：支持 Esc/点背景关闭，以及一键另存为原图 PNG
 */
export function ImageLightbox({
  src,
  saveLabel,
  savedLabel,
  closeLabel,
  standalone = false,
  onClose,
}: ImageLightboxProps) {
  const [resolved, setResolved] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void resolveReceiptImageSrc(src).then((url) => {
      if (!cancelled) setResolved(url);
    });
    return () => {
      cancelled = true;
    };
  }, [src]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSaveImage = async () => {
    if (!resolved) return;
    const bytes = await dataUrlToPngBytes(resolved);
    if (!bytes) return;
    const fileName = `receipt-photo-${Date.now().toString().slice(-6)}.png`;

    if (isTauriRuntime()) {
      const ok = await savePngWithNativeDialog(fileName, bytes);
      if (ok) {
        setSaved(true);
        window.setTimeout(() => setSaved(false), 1500);
      }
      return;
    }

    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = fileName;
    link.href = url;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1200);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1500);
  };

  const content = (
    <div
      className={`image-lightbox ${standalone ? 'image-lightbox--standalone' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={closeLabel}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="image-lightbox__stage">
        <div
          className="image-lightbox__bar"
          onPointerDown={(event) => {
            if (!standalone || !isTauriRuntime()) return;
            if ((event.target as HTMLElement).closest('button')) return;
            void startCurrentWindowDrag();
          }}
        >
          <button
            type="button"
            className={`image-lightbox__btn ${saved ? 'is-saved' : ''}`}
            onClick={() => void handleSaveImage()}
            disabled={!resolved}
            title={saved ? savedLabel : saveLabel}
            aria-label={saved ? savedLabel : saveLabel}
          >
            {saved ? <Check size={14} strokeWidth={2.4} /> : <Download size={14} strokeWidth={2} />}
            <span>{saved ? savedLabel : saveLabel}</span>
          </button>
          <button
            type="button"
            className="image-lightbox__btn image-lightbox__btn--close"
            onClick={onClose}
            title={closeLabel}
            aria-label={closeLabel}
          >
            <X size={15} strokeWidth={2.2} />
          </button>
        </div>
        <div className="image-lightbox__viewport" onClick={onClose}>
          {resolved && <img src={resolved} alt="" className="image-lightbox__img" onClick={(e) => e.stopPropagation()} />}
        </div>
      </div>
    </div>
  );

  return standalone ? content : createPortal(content, document.body);
}
