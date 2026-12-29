import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { LogicalPosition, LogicalSize } from '@tauri-apps/api/dpi';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { ListFormatId, PersistedState, ReceiptBlock, ReceiptItem, ShortcutMap } from '../types/receipt';
import { createInitialState } from '../constants/themes';
import { DEFAULT_SHORTCUTS } from './shortcuts';

const STORAGE_KEY = 'receipt-note-lite-state-v1';
const DRAFT_STORAGE_KEY = 'receipt-note-lite-draft-v1';
const STATE_EVENT = 'receipt-state-updated';
const WINDOW_READY_EVENT = 'receipt-window-ready';
const LOAD_DRAFT_EVENT = 'receipt-load-draft';
const PRINTER_SUMMONED_EVENT = 'printer-summoned';

export interface DraftPayload {
  title: string;
  content: string;
  format: ReceiptItem['format'];
  images?: string[];
  blocks?: ReceiptBlock[];
}

export const RECEIPT_WINDOW_PREFIX = 'receipt-';
export const IMAGE_PREVIEW_WINDOW_LABEL = 'image-preview';
export const LOCAL_IMG_PREFIX = 'local-img://';
/** 小票悬浮窗四周留白，用于容纳投影与倾斜，避免透明窗口裁掉阴影 */
export const RECEIPT_WINDOW_PADDING = 18;

const PREVIEW_IMAGE_CHANGED_EVENT = 'preview-image-changed';
/** 窗口内图片解码缓存：每张 local-img:// 引用在当前会话只需读盘一次 */
const imageSrcCache = new Map<string, string>();
const imageSrcPending = new Map<string, Promise<string | null>>();

export type WindowMode = 'desk' | 'printer' | 'receipt' | 'image-preview';

export interface WindowContext {
  mode: WindowMode;
  receiptId: string | null;
}

/**
 * 检测当前是否运行在 Tauri 2 桌面容器内
 */
export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/**
 * 解析当前窗口角色。
 * NOTE: Tauri 中依据窗口 label 区分（main / receipt-<id>），不依赖 URL 查询参数，
 * 规避 WebviewUrl 在 Windows 上拼接查询串的兼容性差异；
 * 浏览器中支持 ?mode=printer / ?mode=receipt&id=xxx 便于预览单窗口形态。
 */
export function getWindowContext(): WindowContext {
  if (isTauriRuntime()) {
    const label = getCurrentWindow().label;
    if (label === IMAGE_PREVIEW_WINDOW_LABEL) {
      return { mode: 'image-preview', receiptId: null };
    }
    if (label.startsWith(RECEIPT_WINDOW_PREFIX)) {
      return { mode: 'receipt', receiptId: label.slice(RECEIPT_WINDOW_PREFIX.length) };
    }
    return { mode: 'printer', receiptId: null };
  }
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode');
  if (mode === 'image-preview') {
    return { mode: 'image-preview', receiptId: null };
  }
  if (mode === 'receipt') {
    return { mode: 'receipt', receiptId: params.get('id') };
  }
  if (mode === 'printer') {
    return { mode: 'printer', receiptId: null };
  }
  return { mode: 'desk', receiptId: null };
}

/**
 * 校验并兼容加载的持久化数据，防止损坏的 JSON 导致启动崩溃
 */
function sanitizePersistedState(raw: unknown, includeSamples: boolean): PersistedState {
  const fallback = createInitialState(includeSamples);
  if (!raw || typeof raw !== 'object') {
    return fallback;
  }
  const candidate = raw as Partial<PersistedState>;
  const receipts = Array.isArray(candidate.receipts)
    ? candidate.receipts
        .filter(
          (item): item is ReceiptItem =>
            !!item && typeof item === 'object' && typeof item.id === 'string' && typeof item.content === 'string',
        )
        .map((item) => ({
          ...item,
          // 统一保持端正水平显示，修复旧版本随机倾角导致的斜切与文字发虚
          tilt: 0,
          customWidth:
            typeof item.customWidth === 'number' && Number.isFinite(item.customWidth)
              ? Math.round(Math.min(680, Math.max(200, item.customWidth)))
              : undefined,
          customHeight:
            typeof item.customHeight === 'number' && Number.isFinite(item.customHeight)
              ? Math.round(Math.min(1600, Math.max(120, item.customHeight)))
              : undefined,
          images: Array.isArray(item.images)
            ? item.images
                .filter(
                  (src): src is string =>
                    typeof src === 'string' && (src.startsWith('data:image/') || src.startsWith(LOCAL_IMG_PREFIX)),
                )
                .slice(0, 4)
            : undefined,
          blocks: Array.isArray(item.blocks)
            ? item.blocks
                .filter((b): b is ReceiptBlock => {
                  if (!b || typeof b !== 'object' || typeof b.id !== 'string') return false;
                  if (b.type === 'image') {
                    return typeof b.src === 'string' && (b.src.startsWith('data:image/') || b.src.startsWith(LOCAL_IMG_PREFIX));
                  }
                  const validKinds: ListFormatId[] = ['plain', 'checklist', 'bullet', 'dash', 'numbered'];
                  return b.type === 'text' && typeof b.text === 'string' && validKinds.includes(b.kind);
                })
            : undefined,
        }))
    : fallback.receipts;
  const rawSettings = (candidate.settings && typeof candidate.settings === 'object' ? candidate.settings : {}) as Record<string, unknown>;
  const rawShortcuts = (rawSettings.shortcuts && typeof rawSettings.shortcuts === 'object' ? rawSettings.shortcuts : {}) as Partial<ShortcutMap>;
  // 兼容旧版单一 globalShortcut 字段，升级后自动迁移到新的多快捷键映射
  const legacyToggle =
    typeof rawSettings.globalShortcut === 'string'
      ? rawSettings.globalShortcut === 'off'
        ? ''
        : rawSettings.globalShortcut
      : undefined;

  const shortcuts: ShortcutMap = {
    togglePrinter:
      typeof rawShortcuts.togglePrinter === 'string'
        ? rawShortcuts.togglePrinter
        : legacyToggle ?? DEFAULT_SHORTCUTS.togglePrinter,
    toggleAllNotes:
      typeof rawShortcuts.toggleAllNotes === 'string' ? rawShortcuts.toggleAllNotes : DEFAULT_SHORTCUTS.toggleAllNotes,
    printOrTear:
      typeof rawShortcuts.printOrTear === 'string' ? rawShortcuts.printOrTear : DEFAULT_SHORTCUTS.printOrTear,
    toggleStack:
      typeof rawShortcuts.toggleStack === 'string' ? rawShortcuts.toggleStack : DEFAULT_SHORTCUTS.toggleStack,
  };

  const rawScale = typeof rawSettings.scale === 'number' ? rawSettings.scale : fallback.settings.scale;
  // 兼容旧版 0.8 档位：升级后自动迁入新的最小档 0.9，并校验合法范围
  const normalizedScale =
    rawScale === 0.9 || rawScale === 1 || rawScale === 1.1 || rawScale === 1.2
      ? rawScale
      : rawScale < 0.9
        ? 0.9
        : fallback.settings.scale;

  return {
    version: 1,
    nextSerial:
      receipts.length === 0
        ? 1
        : typeof candidate.nextSerial === 'number' && candidate.nextSerial > 0
          ? candidate.nextSerial
          : fallback.nextSerial,
    settings: {
      ...fallback.settings,
      ...rawSettings,
      scale: normalizedScale,
      shortcuts,
    },
    receipts,
  };
}

/**
 * 读取持久化数据（Tauri 走 Rust 侧 JSON 文件，浏览器降级为 localStorage）
 */
export async function loadPersistedState(): Promise<PersistedState> {
  if (isTauriRuntime()) {
    try {
      const rawJson = await invoke<string | null>('load_state_json');
      if (rawJson) {
        return sanitizePersistedState(JSON.parse(rawJson), false);
      }
      const initial = createInitialState(false);
      await invoke('save_state_json', { payload: JSON.stringify(initial) });
      return initial;
    } catch {
      return createInitialState(false);
    }
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? sanitizePersistedState(JSON.parse(raw), true) : createInitialState(true);
  } catch {
    return createInitialState(true);
  }
}

/**
 * 将内存中的单张 data URL 图片独立写入本地图片目录，返回轻量 local-img:// 引用并写入缓存
 */
export async function persistReceiptImage(src: string): Promise<string> {
  if (!isTauriRuntime() || !src.startsWith('data:image/')) return src;
  try {
    const ref = await invoke<string>('save_receipt_image', { dataUrl: src });
    imageSrcCache.set(ref, src);
    return ref;
  } catch {
    return src;
  }
}

/**
 * 同步读取缓存中的图片 URL（命中时首帧零闪烁）
 */
export function getCachedReceiptImageSrc(ref: string): string | null {
  if (!ref) return null;
  if (ref.startsWith('data:image/')) return ref;
  return imageSrcCache.get(ref) ?? null;
}

/**
 * 解析小票图片引用（data:image/... 直接返回；local-img:// 从本地图片目录读盘并缓存）
 */
export async function resolveReceiptImageSrc(ref: string): Promise<string | null> {
  if (!ref) return null;
  if (ref.startsWith('data:image/')) return ref;
  const cached = imageSrcCache.get(ref);
  if (cached) return cached;
  if (!isTauriRuntime() || !ref.startsWith(LOCAL_IMG_PREFIX)) return null;

  const inflight = imageSrcPending.get(ref);
  if (inflight) return inflight;

  const task = invoke<string>('read_receipt_image', { imageRef: ref })
    .then((dataUrl) => {
      imageSrcCache.set(ref, dataUrl);
      imageSrcPending.delete(ref);
      return dataUrl;
    })
    .catch(() => {
      imageSrcPending.delete(ref);
      return null;
    });
  imageSrcPending.set(ref, task);
  return task;
}

/**
 * 清理已被删除小票遗留的孤立本地图片文件
 */
export async function cleanupUnusedReceiptImages(receipts: ReceiptItem[]): Promise<void> {
  if (!isTauriRuntime()) return;
  const referenced = new Set<string>();
  for (const item of receipts) {
    if (item.images) {
      for (const img of item.images) {
        if (img.startsWith(LOCAL_IMG_PREFIX)) referenced.add(img);
      }
    }
    if (item.blocks) {
      for (const block of item.blocks) {
        if (block.type === 'image' && block.src.startsWith(LOCAL_IMG_PREFIX)) {
          referenced.add(block.src);
        }
      }
    }
  }
  // 同时保护未打印草稿里引用的本地图片，避免删除其他小票时误删草稿图
  try {
    const rawDraft = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (rawDraft) {
      const parsed = JSON.parse(rawDraft) as { blocks?: ReceiptBlock[]; images?: string[] };
      if (Array.isArray(parsed.images)) {
        for (const img of parsed.images) {
          if (typeof img === 'string' && img.startsWith(LOCAL_IMG_PREFIX)) referenced.add(img);
        }
      }
      if (Array.isArray(parsed.blocks)) {
        for (const block of parsed.blocks) {
          if (block && block.type === 'image' && typeof block.src === 'string' && block.src.startsWith(LOCAL_IMG_PREFIX)) {
            referenced.add(block.src);
          }
        }
      }
    }
  } catch {
    // 忽略草稿解析异常
  }
  try {
    await invoke('cleanup_unused_images', { referenced: Array.from(referenced) });
  } catch {
    // 忽略清理异常，不影响主流程
  }
}

/**
 * 写入持久化数据（桌面端自动将内联图片独立落盘），并在 Tauri 多窗口之间广播同步事件
 */
export async function savePersistedState(state: PersistedState): Promise<void> {
  if (isTauriRuntime()) {
    try {
      let hasExternalized = false;
      const receipts = await Promise.all(
        state.receipts.map(async (item) => {
          let changed = false;
          let nextImages = item.images;
          if (item.images && item.images.length > 0) {
            nextImages = await Promise.all(
              item.images.map(async (src) => {
                if (src.startsWith('data:image/')) {
                  changed = true;
                  hasExternalized = true;
                  return persistReceiptImage(src);
                }
                return src;
              }),
            );
          }
          let nextBlocks = item.blocks;
          if (item.blocks && item.blocks.length > 0) {
            nextBlocks = await Promise.all(
              item.blocks.map(async (block) => {
                if (block.type === 'image' && block.src.startsWith('data:image/')) {
                  changed = true;
                  hasExternalized = true;
                  const ref = await persistReceiptImage(block.src);
                  return { ...block, src: ref };
                }
                return block;
              }),
            );
          }
          return changed ? { ...item, images: nextImages, blocks: nextBlocks } : item;
        }),
      );
      const compactState = hasExternalized ? { ...state, receipts } : state;
      await invoke('save_state_json', { payload: JSON.stringify(compactState) });
      await emit(STATE_EVENT, { source: getCurrentWindow().label });
    } catch {
      // 窗口关闭竞态下的瞬时失败可忽略，下次写入会覆盖
    }
    return;
  }

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 存储配额不足时静默降级
  }
}

/**
 * 订阅其他窗口写入的状态变更（忽略本窗口自身发出的事件）
 */
export async function subscribeStateUpdates(onUpdate: () => void): Promise<() => void> {
  if (!isTauriRuntime()) {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) onUpdate();
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }

  const selfLabel = getCurrentWindow().label;
  try {
    return await listen<{ source?: string }>(STATE_EVENT, (event) => {
      if (event.payload?.source !== selfLabel) onUpdate();
    });
  } catch {
    return () => {};
  }
}

export interface ReceiptWindowTarget {
  id: string;
  x: number;
  y: number;
}

export interface PreviewImagePayload {
  images: string[];
  index: number;
}

/**
 * 同步桌面小票的单窗口纸叠显隐状态：
 * - visibleIds 非空：仅保留顶层纸叠承载窗与单张抽出的窗口可见，其余底层窗口静默隐藏
 * - visibleIds 为 null：先将所有小票窗口恢复到各自原位，再统一显示（零闪跳展开）
 */
export async function syncStackWindows(
  visibleIds: string[] | null,
  positions?: ReceiptWindowTarget[],
  focusId?: string | null,
): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke('sync_stack_windows', {
      visibleIds,
      positions: positions && positions.length > 0 ? positions : null,
      focusId: focusId ?? null,
    });
  } catch {
    // 忽略
  }
}

/**
 * 让打印机窗口持有的小票集合与桌面悬浮窗一一对应：缺的打开，多余的关闭
 */
export async function syncReceiptWindows(activeReceipts: ReceiptItem[]): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    for (const receipt of activeReceipts) {
      await invoke('open_receipt_window', {
        id: receipt.id,
        x: Math.round(receipt.x),
        y: Math.round(receipt.y),
        pinned: receipt.pinned,
      });
    }
    await invoke('close_orphan_receipt_windows', { activeIds: activeReceipts.map((item) => item.id) });
  } catch {
    // 单个窗口创建失败不阻断其他窗口
  }
}

/**
 * 小票窗口完成首帧渲染后通知打印机，打印机才收回机内纸条，实现无缝交接
 */
export async function announceReceiptWindowReady(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await emit(WINDOW_READY_EVENT, { id });
  } catch {
    // 忽略
  }
}

/**
 * 等待指定小票窗口就绪，超时兜底，避免机内纸条一直挂着
 */
export function waitForReceiptWindowReady(id: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    let unlisten: (() => void) | null = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(fallbackTimer);
      unlisten?.();
      resolve();
    };
    const fallbackTimer = window.setTimeout(finish, timeoutMs);
    listen<{ id?: string }>(WINDOW_READY_EVENT, (event) => {
      if (event.payload?.id === id) finish();
    })
      .then((fn) => {
        if (settled) fn();
        else unlisten = fn;
      })
      .catch(finish);
  });
}

/**
 * 按内容实际尺寸调整当前透明窗口，避免透明空白区域挡住桌面点击
 */
export async function resizeCurrentWindow(width: number, height: number): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().setSize(new LogicalSize(Math.max(80, width), Math.max(60, height)));
  } catch {
    // 忽略
  }
}

/**
 * 智能调整主打印机窗口尺寸：靠屏幕右侧向左展开时锚定右边缘，杜绝机身跳动与右侧裁切
 */
export async function resizeMainWindowSmart(width: number, height: number, anchorRight: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke('resize_main_window_smart', {
      width: Math.max(80, width),
      height: Math.max(60, height),
      anchorRight,
    });
  } catch {
    await resizeCurrentWindow(width, height);
  }
}

/**
 * 查询主打印机窗口是否紧邻当前显示器右边缘（返回 true 时将设置面板与长小票子窗口切到左侧展开）
 */
export async function getMainWindowSidePreference(bodyWidth: number): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    return await invoke<boolean>('get_main_window_side_preference', { bodyWidth });
  } catch {
    return false;
  }
}

/**
 * 打开桌面独立大图预览窗（支持高清查看、同票多图切换、复制原图与另存为原图）
 */
export async function openImagePreviewWindow(src: string, images?: string[], index?: number): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke('open_image_preview_window', {
      src,
      images: images && images.length > 0 ? images : null,
      index: typeof index === 'number' ? index : null,
    });
  } catch {
    // 忽略
  }
}

/**
 * 按原图尺寸自适应调整独立预览窗大小并居中展示
 */
export async function fitImagePreviewWindow(imgWidth: number, imgHeight: number): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke('fit_image_preview_window', { imgWidth, imgHeight });
  } catch {
    // 忽略
  }
}

export async function getPreviewImage(): Promise<PreviewImagePayload | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<PreviewImagePayload | null>('get_preview_image');
  } catch {
    return null;
  }
}

export async function subscribePreviewImageChanged(handler: () => void): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  try {
    return await listen(PREVIEW_IMAGE_CHANGED_EVENT, () => handler());
  } catch {
    return () => {};
  }
}

export async function closeCurrentWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().close();
  } catch {
    // 忽略
  }
}

export async function showCurrentWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().show();
  } catch {
    // 忽略
  }
}

export async function hideCurrentWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().hide();
  } catch {
    // 忽略
  }
}

export async function minimizeCurrentWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().minimize();
  } catch {
    // 忽略
  }
}

export async function exitApplication(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke('exit_app');
  } catch {
    // 忽略
  }
}

/**
 * 将某张小票内容载入打印机纸槽并唤出打印机窗口
 */
export async function emitLoadDraft(payload: DraftPayload): Promise<void> {
  if (!isTauriRuntime()) {
    window.dispatchEvent(new CustomEvent<DraftPayload>(LOAD_DRAFT_EVENT, { detail: payload }));
    return;
  }
  try {
    await emit(LOAD_DRAFT_EVENT, payload);
    await invoke('show_main_printer');
  } catch {
    // 忽略
  }
}

/**
 * 打印机窗口订阅“载入重打”事件
 */
export async function subscribeLoadDraft(handler: (payload: DraftPayload) => void): Promise<() => void> {
  if (!isTauriRuntime()) {
    const onCustom = (event: Event) => {
      const detail = (event as CustomEvent<DraftPayload>).detail;
      if (detail) handler(detail);
    };
    window.addEventListener(LOAD_DRAFT_EVENT, onCustom);
    return () => window.removeEventListener(LOAD_DRAFT_EVENT, onCustom);
  }
  try {
    return await listen<DraftPayload>(LOAD_DRAFT_EVENT, (event) => {
      if (event.payload) handler(event.payload);
    });
  } catch {
    return () => {};
  }
}

/**
 * 订阅打印机被全局快捷键 / 托盘 / 单实例唤出的事件，用于自动切回「新建」并聚焦输入框
 */
export async function subscribePrinterSummoned(handler: () => void): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  try {
    return await listen(PRINTER_SUMMONED_EVENT, () => {
      handler();
    });
  } catch {
    return () => {};
  }
}

/**
 * 将指定小票悬浮窗提到前台聚焦
 */
export async function focusReceiptWindow(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke('focus_receipt_window', { id });
  } catch {
    // 忽略
  }
}

export async function setCurrentWindowPinned(pinned: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().setAlwaysOnTop(pinned);
  } catch {
    // 忽略
  }
}

export async function startCurrentWindowDrag(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().startDragging();
  } catch {
    // 忽略
  }
}

export async function setCurrentWindowPosition(x: number, y: number): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().setPosition(new LogicalPosition(Math.round(x), Math.round(y)));
  } catch {
    // 忽略
  }
}

/**
 * 读取当前窗口的逻辑坐标与尺寸（已按 DPI 缩放换算）
 */
export async function getCurrentWindowBounds(): Promise<{ x: number; y: number; width: number; height: number } | null> {
  if (!isTauriRuntime()) return null;
  try {
    const win = getCurrentWindow();
    const [position, size, scaleFactor] = await Promise.all([win.outerPosition(), win.outerSize(), win.scaleFactor()]);
    return {
      x: position.x / scaleFactor,
      y: position.y / scaleFactor,
      width: size.width / scaleFactor,
      height: size.height / scaleFactor,
    };
  } catch {
    return null;
  }
}

/**
 * 监听当前窗口被拖动后的新位置（逻辑坐标）
 */
export async function onCurrentWindowMoved(handler: (x: number, y: number) => void): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  try {
    const win = getCurrentWindow();
    const scaleFactor = await win.scaleFactor();
    return await win.onMoved(({ payload }) => {
      handler(payload.x / scaleFactor, payload.y / scaleFactor);
    });
  } catch {
    return () => {};
  }
}

/**
 * 读取 Windows 当前真实的开机自启状态（浏览器预览下返回 null）
 */
export async function getAutostartEnabled(): Promise<boolean | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<boolean>('get_autostart_enabled');
  } catch {
    return null;
  }
}

/**
 * 同步 Windows 开机自动启动状态（返回是否成功）
 */
export async function syncAutostart(enabled: boolean): Promise<boolean> {
  if (!isTauriRuntime()) return true;
  try {
    await invoke('set_autostart_enabled', { enabled });
    return true;
  } catch {
    return false;
  }
}

/**
 * 录入快捷键期间临时暂停全局快捷键，防止按下当前全局键时把窗口隐藏
 */
export async function pauseGlobalShortcuts(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke('pause_global_shortcuts');
  } catch {
    // 忽略
  }
}

/**
 * 同步 Windows 全局快捷键（呼出打印机 + 一键隐藏/恢复全部小票）
 */
export async function syncGlobalShortcuts(
  shortcuts: Pick<ShortcutMap, 'togglePrinter' | 'toggleAllNotes'>,
): Promise<{ ok: boolean; error?: string }> {
  if (!isTauriRuntime()) return { ok: true };
  try {
    await invoke('sync_global_shortcuts', {
      togglePrinter: shortcuts.togglePrinter,
      toggleAllNotes: shortcuts.toggleAllNotes,
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: typeof err === 'string' ? err : String(err) };
  }
}

export interface UpdateInfo {
  version: string;
  body?: string | null;
}

export interface UpdateProgress {
  phase: 'downloading' | 'installing';
  downloaded: number;
  total?: number | null;
  percent?: number | null;
}

const UPDATE_PROGRESS_EVENT = 'update-progress';

/**
 * 读取当前运行程序的真实语义化版本号
 */
export async function getAppVersion(): Promise<string> {
  if (!isTauriRuntime()) return __APP_VERSION__;
  try {
    return await invoke<string>('get_app_version');
  } catch {
    return __APP_VERSION__;
  }
}

/**
 * 检查 GitHub Releases 签名更新源是否有新版本
 */
export async function checkForAppUpdate(): Promise<UpdateInfo | null> {
  if (!isTauriRuntime()) {
    await new Promise((resolve) => window.setTimeout(resolve, 480));
    const demo = new URLSearchParams(window.location.search).get('demoUpdate');
    if (demo === 'available' || demo === 'downloading') {
      return { version: '1.5.0', body: '新增一键签名更新体验与细节优化' };
    }
    if (demo === 'error') {
      throw new Error('network error');
    }
    return null;
  }
  return invoke<UpdateInfo | null>('check_for_update');
}

/**
 * 触发下载并校验签名后自动静默安装重启
 */
export async function downloadAndInstallAppUpdate(): Promise<void> {
  if (!isTauriRuntime()) {
    // 浏览器预览模式仅模拟下载进度用于视觉验收
    for (const pct of [18, 42, 68, 91, 100]) {
      window.dispatchEvent(
        new CustomEvent<UpdateProgress>(UPDATE_PROGRESS_EVENT, {
          detail: { phase: pct < 100 ? 'downloading' : 'installing', downloaded: pct * 15000, total: 1500000, percent: pct },
        }),
      );
      await new Promise((resolve) => window.setTimeout(resolve, 260));
    }
    return;
  }
  await invoke('download_and_install_update');
}

/**
 * 弹出原生 Windows「另存为」系统对话框并保存 PNG 字节；返回 false 表示用户取消
 */
export async function savePngWithNativeDialog(defaultName: string, bytes: Uint8Array): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>('save_png_with_dialog', {
    defaultName,
    bytes: Array.from(bytes),
  });
}

/**
 * 在系统默认浏览器中打开 GitHub Releases 最新版本页面
 */
export async function openReleasesPage(): Promise<void> {
  const url = 'https://github.com/weidaozhong/receipt-note-lite/releases/latest';
  if (!isTauriRuntime()) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  try {
    await invoke('open_releases_page');
  } catch {
    // 忽略
  }
}

/**
 * 订阅更新包下载与安装进度事件
 */
export async function subscribeUpdateProgress(handler: (progress: UpdateProgress) => void): Promise<() => void> {
  if (!isTauriRuntime()) {
    const onCustom = (event: Event) => {
      const detail = (event as CustomEvent<UpdateProgress>).detail;
      if (detail) handler(detail);
    };
    window.addEventListener(UPDATE_PROGRESS_EVENT, onCustom);
    return () => window.removeEventListener(UPDATE_PROGRESS_EVENT, onCustom);
  }
  try {
    return await listen<UpdateProgress>(UPDATE_PROGRESS_EVENT, (event) => {
      if (event.payload) handler(event.payload);
    });
  } catch {
    return () => {};
  }
}
