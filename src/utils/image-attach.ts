/**
 * 小票图片压缩工具：将粘贴/拖入/选择的本地图片压为轻量 WebP/JPEG data URL，
 * 既能清晰保留图文记录，又能防止本地 JSON 状态文件膨胀卡顿
 */

export const MAX_RECEIPT_IMAGES = 4;
const MAX_IMAGE_WIDTH = 960;
const MAX_IMAGE_HEIGHT = 1280;

/**
 * 将单个图片 File/Blob 压缩为紧凑的 data URL
 */
export function compressImageFile(file: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        let { width, height } = img;
        const ratio = Math.min(1, MAX_IMAGE_WIDTH / width, MAX_IMAGE_HEIGHT / height);
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        // 优先输出 WebP（体积更小），不支持时降级 JPEG
        const webp = canvas.toDataURL('image/webp', 0.82);
        if (webp.startsWith('data:image/webp')) {
          resolve(webp);
        } else {
          resolve(canvas.toDataURL('image/jpeg', 0.84));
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
 * 批量读取并压缩图片文件列表，自动限制在剩余可添加配额内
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
