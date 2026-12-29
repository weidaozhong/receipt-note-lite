import { isTauriRuntime, persistReceiptImage, resolveReceiptImageSrc } from './tauri-bridge';

/**
 * 小票图片接入工具：
 * - 桌面端（Tauri）：无损保留原图原始分辨率与编码，直接独立落盘为 local-img:// 引用，
 *   查看与导出均为 100% 原始清晰度，同时保持草稿与状态 JSON 轻量不膨胀
 * - 浏览器预览模式：小图同样直通原图，仅超大文件温和缩放以避免 localStorage 爆仓
 */

export const MAX_RECEIPT_IMAGES = 4;
const DESKTOP_PASSTHROUGH_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);
const MAX_DESKTOP_RAW_BYTES = 24 * 1024 * 1024;
const MAX_BROWSER_RAW_BYTES = 1.5 * 1024 * 1024;
const BROWSER_FALLBACK_MAX_W = 2400;
const BROWSER_FALLBACK_MAX_H = 3200;

function readBlobAsDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === 'string' && reader.result.startsWith('data:image/') ? reader.result : null);
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

function transcodeViaCanvas(
  file: Blob,
  options: { lossless: boolean; maxWidth?: number; maxHeight?: number },
): Promise<string | null> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        let { width, height } = img;
        if (options.maxWidth && options.maxHeight) {
          const ratio = Math.min(1, options.maxWidth / width, options.maxHeight / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        if (options.lossless) {
          resolve(canvas.toDataURL('image/png'));
          return;
        }

        const webp = canvas.toDataURL('image/webp', 0.92);
        if (webp.startsWith('data:image/webp')) {
          resolve(webp);
        } else {
          resolve(canvas.toDataURL('image/jpeg', 0.92));
        }
      } catch {
        resolve(null);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };

    img.src = objectUrl;
  });
}

/**
 * 将单个图片 File/Blob 转为可直接持久化的图片源（桌面端直通原图并独立落盘）
 */
export async function compressImageFile(file: Blob): Promise<string | null> {
  const mime = file.type.toLowerCase();

  if (isTauriRuntime()) {
    let dataUrl: string | null = null;
    if (DESKTOP_PASSTHROUGH_MIMES.has(mime) && file.size > 0 && file.size <= MAX_DESKTOP_RAW_BYTES) {
      dataUrl = await readBlobAsDataUrl(file);
    }
    if (!dataUrl) {
      // 非标准格式（如 BMP/SVG/无 MIME 剪贴板位图）按原尺寸无损转 PNG，不缩分辨率
      dataUrl = await transcodeViaCanvas(file, { lossless: true });
    }
    if (!dataUrl) return null;
    return persistReceiptImage(dataUrl);
  }

  // 浏览器预览模式受 localStorage 容量限制：常规图片直通原图，仅超大图片温和压缩
  if (DESKTOP_PASSTHROUGH_MIMES.has(mime) && file.size > 0 && file.size <= MAX_BROWSER_RAW_BYTES) {
    const raw = await readBlobAsDataUrl(file);
    if (raw) return raw;
  }
  return transcodeViaCanvas(file, {
    lossless: false,
    maxWidth: BROWSER_FALLBACK_MAX_W,
    maxHeight: BROWSER_FALLBACK_MAX_H,
  });
}

/**
 * 批量读取图片文件列表，自动限制在剩余可添加配额内
 */
export async function compressImageFiles(files: Iterable<File | Blob>, currentCount: number): Promise<string[]> {
  const remaining = Math.max(0, MAX_RECEIPT_IMAGES - currentCount);
  if (remaining === 0) return [];

  const picked: (File | Blob)[] = [];
  for (const file of files) {
    if (file.type.startsWith('image/')) {
      picked.push(file);
      if (picked.length >= remaining) break;
    }
  }

  const results = await Promise.all(picked.map((file) => compressImageFile(file)));
  return results.filter((src): src is string => Boolean(src));
}

/**
 * 将 data URL 转为标准 PNG 字节：本身已是 PNG 时直接无损解出原始字节，否则按原图完整分辨率导出 PNG
 */
export async function dataUrlToPngBytes(dataUrl: string): Promise<Uint8Array | null> {
  if (dataUrl.startsWith('data:image/png;base64,')) {
    try {
      const b64 = dataUrl.slice('data:image/png;base64,'.length);
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {
        bytes[i] = bin.charCodeAt(i);
      }
      return bytes;
    } catch {
      // 解析异常时降级走 Canvas 导出
    }
  }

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
 * 一键将小票内的原图（支持 local-img:// 与 data URL）无损复制为 PNG 写入系统剪贴板
 */
export async function copyReceiptImageToClipboard(src: string): Promise<boolean> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false;
  const resolved = await resolveReceiptImageSrc(src);
  if (!resolved) return false;
  const bytes = await dataUrlToPngBytes(resolved);
  if (!bytes) return false;
  try {
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'image/png' });
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}
