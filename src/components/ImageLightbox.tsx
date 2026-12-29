import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronLeft, ChevronRight, Copy, Download, Maximize2, Minimize2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { dataUrlToPngBytes } from '../utils/image-attach';
import {
  getCachedReceiptImageSrc,
  isTauriRuntime,
  resizeCurrentWindow,
  resolveReceiptImageSrc,
  savePngWithNativeDialog,
  startCurrentWindowDrag,
} from '../utils/tauri-bridge';

interface ImageLightboxProps {
  src: string;
  /** 所属便签的完整图片列表，传入多张时支持 ← / → 与按钮连续切换 */
  images?: string[];
  initialIndex?: number;
  saveLabel: string;
  savedLabel: string;
  copyLabel?: string;
  copiedLabel?: string;
  prevLabel?: string;
  nextLabel?: string;
  closeLabel: string;
  /** standalone=true 时用于独立桌面预览窗，直接占满当前窗口而非挂 Portal */
  standalone?: boolean;
  /** 原图尺寸加载完成回调（独立预览窗据此按原图比例自适应尺寸） */
  onImageLoaded?: (width: number, height: number) => void;
  onClose: () => void;
}

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 5;
const ZOOM_STEP = 1.22;

/**
 * 原图高清预览器：
 * - 默认完整适应窗口（杜绝任何裁切）
 * - 支持滚轮平滑缩放、双击切换 1:1 原尺寸 / 适应窗口、放大后拖拽平移
 * - 支持一键复制无损原图到剪贴板、无损导出 PNG，以及同票多图 ← / → 连续切换
 */
export function ImageLightbox({
  src,
  images,
  initialIndex = 0,
  saveLabel,
  savedLabel,
  copyLabel = '复制图片',
  copiedLabel = '已复制',
  prevLabel = '上一张（←）',
  nextLabel = '下一张（→）',
  closeLabel,
  standalone = false,
  onImageLoaded,
  onClose,
}: ImageLightboxProps) {
  const gallery = useMemo(() => (images && images.length > 0 ? images : [src]), [images, src]);
  const [currentIndex, setCurrentIndex] = useState(() => Math.max(0, Math.min(gallery.length - 1, initialIndex)));

  useEffect(() => {
    setCurrentIndex(Math.max(0, Math.min(gallery.length - 1, initialIndex)));
  }, [gallery, initialIndex]);

  const activeSrc = gallery[Math.min(currentIndex, gallery.length - 1)] ?? src;
  const hasGallery = gallery.length > 1;

  const [resolved, setResolved] = useState<string | null>(() => getCachedReceiptImageSrc(activeSrc));
  const [saved, setSaved] = useState(false);
  const [copiedImg, setCopiedImg] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  /** null 表示适应窗口完整展示；数值表示相对原图像素的倍率（1 = 100% 原尺寸） */
  const [scale, setScale] = useState<number | null>(null);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const panDragRef = useRef<{ startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(
    null,
  );
  const winResizeRef = useRef<{ startX: number; startY: number; startW: number; startH: number } | null>(null);

  useEffect(() => {
    setNaturalSize(null);
    setScale(null);
    setPan({ x: 0, y: 0 });
    const cached = getCachedReceiptImageSrc(activeSrc);
    if (cached) {
      setResolved(cached);
      return;
    }
    setResolved(null);
    let cancelled = false;
    void resolveReceiptImageSrc(activeSrc).then((url) => {
      if (!cancelled) setResolved(url);
    });
    return () => {
      cancelled = true;
    };
  }, [activeSrc]);

  const stepGallery = useCallback(
    (delta: -1 | 1) => {
      if (gallery.length < 2) return;
      setCurrentIndex((prev) => (prev + delta + gallery.length) % gallery.length);
    },
    [gallery.length],
  );

  const computeFitScale = useCallback((): number => {
    const vp = viewportRef.current;
    if (!vp || !naturalSize) return 1;
    const vw = Math.max(1, vp.clientWidth);
    const vh = Math.max(1, vp.clientHeight);
    return Math.min(vw / naturalSize.w, vh / naturalSize.h, 1);
  }, [naturalSize]);

  const clampPan = useCallback(
    (nextX: number, nextY: number, targetScale: number): { x: number; y: number } => {
      const vp = viewportRef.current;
      if (!vp || !naturalSize) return { x: 0, y: 0 };
      const overX = Math.max(0, (naturalSize.w * targetScale - vp.clientWidth) / 2);
      const overY = Math.max(0, (naturalSize.h * targetScale - vp.clientHeight) / 2);
      return {
        x: Math.max(-overX, Math.min(overX, nextX)),
        y: Math.max(-overY, Math.min(overY, nextY)),
      };
    },
    [naturalSize],
  );

  const applyZoom = useCallback(
    (nextScale: number | null) => {
      if (nextScale === null) {
        setScale(null);
        setPan({ x: 0, y: 0 });
        return;
      }
      const fit = computeFitScale();
      const clamped = Math.max(Math.min(MIN_ZOOM, fit), Math.min(MAX_ZOOM, nextScale));
      setScale(clamped);
      setPan((prev) => clampPan(prev.x, prev.y, clamped));
    },
    [clampPan, computeFitScale],
  );

  const zoomBy = useCallback(
    (factor: number) => {
      const fit = computeFitScale();
      const current = scale ?? fit;
      const next = current * factor;
      if (factor < 1 && next <= fit * 1.03 && current > fit * 0.98) {
        applyZoom(null);
        return;
      }
      applyZoom(next);
    },
    [applyZoom, computeFitScale, scale],
  );

  const toggleFitOrActual = useCallback(() => {
    if (scale !== null) {
      applyZoom(null);
      return;
    }
    const fit = computeFitScale();
    applyZoom(fit < 0.96 ? 1 : 2);
  }, [applyZoom, computeFitScale, scale]);

  const handleCopyImage = useCallback(async () => {
    if (!resolved || typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return;
    const bytes = await dataUrlToPngBytes(resolved);
    if (!bytes) return;
    try {
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'image/png' });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopiedImg(true);
      window.setTimeout(() => setCopiedImg(false), 1500);
    } catch {
      // 剪贴板权限受限时静默忽略
    }
  }, [resolved]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowLeft' && hasGallery) {
        event.preventDefault();
        stepGallery(-1);
      } else if (event.key === 'ArrowRight' && hasGallery) {
        event.preventDefault();
        stepGallery(1);
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
        event.preventDefault();
        void handleCopyImage();
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        zoomBy(ZOOM_STEP);
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        zoomBy(1 / ZOOM_STEP);
      } else if (event.key === '0') {
        event.preventDefault();
        applyZoom(null);
      } else if (event.key === '1') {
        event.preventDefault();
        applyZoom(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [applyZoom, handleCopyImage, hasGallery, onClose, stepGallery, zoomBy]);

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (!naturalSize) return;
    event.preventDefault();
    const factor = event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
    zoomBy(factor);
  };

  const isPannable = (() => {
    if (scale === null || !naturalSize || !viewportRef.current) return false;
    return (
      naturalSize.w * scale > viewportRef.current.clientWidth + 2 ||
      naturalSize.h * scale > viewportRef.current.clientHeight + 2
    );
  })();

  const handleImgPointerDown = (event: ReactPointerEvent<HTMLImageElement>) => {
    if (event.button !== 0 || !isPannable || scale === null) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 忽略
    }
    panDragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originX: pan.x,
      originY: pan.y,
      moved: false,
    };
    setPanning(true);
  };

  const handleImgPointerMove = (event: ReactPointerEvent<HTMLImageElement>) => {
    const drag = panDragRef.current;
    if (!drag || scale === null) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) >= 2) {
      drag.moved = true;
    }
    setPan(clampPan(drag.originX + dx, drag.originY + dy, scale));
  };

  const handleImgPointerUp = () => {
    panDragRef.current = null;
    setPanning(false);
  };

  const handleWindowResizeDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!standalone || !isTauriRuntime()) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 忽略
    }
    winResizeRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      startW: window.innerWidth,
      startH: window.innerHeight,
    };
  };

  const handleWindowResizeMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = winResizeRef.current;
    if (!drag) return;
    const availW = window.screen?.availWidth || 1600;
    const availH = window.screen?.availHeight || 960;
    const nextW = Math.round(Math.min(availW * 0.94, Math.max(460, drag.startW + (event.clientX - drag.startX))));
    const nextH = Math.round(Math.min(availH * 0.94, Math.max(340, drag.startH + (event.clientY - drag.startY))));
    void resizeCurrentWindow(nextW, nextH);
  };

  const handleWindowResizeUp = () => {
    winResizeRef.current = null;
  };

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

  const zoomLabel = scale === null ? '适应' : `${Math.round(scale * 100)}%`;

  const imgStyle =
    scale !== null && naturalSize
      ? {
          width: `${Math.round(naturalSize.w * scale)}px`,
          height: `${Math.round(naturalSize.h * scale)}px`,
          maxWidth: 'none',
          maxHeight: 'none',
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0)`,
        }
      : undefined;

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
          <div className="image-lightbox__meta">
            {hasGallery && (
              <span className="image-lightbox__dim">
                {currentIndex + 1} / {gallery.length}
              </span>
            )}
            {naturalSize && (
              <span className="image-lightbox__dim">
                {naturalSize.w} × {naturalSize.h}
              </span>
            )}
          </div>
          <div className="image-lightbox__actions">
            <div className="image-lightbox__zoom-group">
              <button
                type="button"
                className="image-lightbox__btn image-lightbox__btn--icon"
                onClick={() => zoomBy(1 / ZOOM_STEP)}
                disabled={!naturalSize}
                title="缩小 (-)"
                aria-label="缩小"
              >
                <ZoomOut size={14} strokeWidth={2} />
              </button>
              <button
                type="button"
                className="image-lightbox__btn image-lightbox__btn--zoom-label"
                onClick={toggleFitOrActual}
                disabled={!naturalSize}
                title="切换 1:1 原图尺寸 / 适应窗口"
              >
                {scale === null ? <Maximize2 size={12} strokeWidth={2} /> : <Minimize2 size={12} strokeWidth={2} />}
                <span>{zoomLabel}</span>
              </button>
              <button
                type="button"
                className="image-lightbox__btn image-lightbox__btn--icon"
                onClick={() => zoomBy(ZOOM_STEP)}
                disabled={!naturalSize}
                title="放大 (+)"
                aria-label="放大"
              >
                <ZoomIn size={14} strokeWidth={2} />
              </button>
            </div>
            <button
              type="button"
              className={`image-lightbox__btn ${copiedImg ? 'is-saved' : ''}`}
              onClick={() => void handleCopyImage()}
              disabled={!resolved}
              title={copiedImg ? copiedLabel : `${copyLabel} (Ctrl+C)`}
              aria-label={copiedImg ? copiedLabel : copyLabel}
            >
              {copiedImg ? <Check size={14} strokeWidth={2.4} /> : <Copy size={14} strokeWidth={2} />}
              <span>{copiedImg ? copiedLabel : copyLabel}</span>
            </button>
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
        </div>
        <div
          ref={viewportRef}
          className={`image-lightbox__viewport ${isPannable ? 'is-pannable' : ''} ${panning ? 'is-panning' : ''}`}
          onWheel={handleWheel}
          onClick={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          {hasGallery && (
            <button
              type="button"
              className="image-lightbox__nav image-lightbox__nav--prev"
              onClick={(event) => {
                event.stopPropagation();
                stepGallery(-1);
              }}
              title={prevLabel}
              aria-label={prevLabel}
            >
              <ChevronLeft size={18} strokeWidth={2.2} />
            </button>
          )}
          {resolved && (
            <img
              src={resolved}
              alt=""
              className={`image-lightbox__img ${scale === null ? 'is-fit' : 'is-zoomed'}`}
              style={imgStyle}
              draggable={false}
              onLoad={(event) => {
                const img = event.currentTarget;
                const w = img.naturalWidth || 1;
                const h = img.naturalHeight || 1;
                setNaturalSize({ w, h });
                onImageLoaded?.(w, h);
              }}
              onClick={(event) => event.stopPropagation()}
              onDoubleClick={(event) => {
                event.stopPropagation();
                toggleFitOrActual();
              }}
              onPointerDown={handleImgPointerDown}
              onPointerMove={handleImgPointerMove}
              onPointerUp={handleImgPointerUp}
              onPointerCancel={handleImgPointerUp}
            />
          )}
          {hasGallery && (
            <button
              type="button"
              className="image-lightbox__nav image-lightbox__nav--next"
              onClick={(event) => {
                event.stopPropagation();
                stepGallery(1);
              }}
              title={nextLabel}
              aria-label={nextLabel}
            >
              <ChevronRight size={18} strokeWidth={2.2} />
            </button>
          )}
        </div>
      </div>

      {standalone && isTauriRuntime() && (
        <div
          className="image-lightbox__resize-corner"
          title="拖拽调整预览窗口大小"
          aria-hidden="true"
          onPointerDown={handleWindowResizeDown}
          onPointerMove={handleWindowResizeMove}
          onPointerUp={handleWindowResizeUp}
          onPointerCancel={handleWindowResizeUp}
        />
      )}
    </div>
  );

  return standalone ? content : createPortal(content, document.body);
}
