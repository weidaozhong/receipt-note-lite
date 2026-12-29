import { useEffect, useRef, useState, type CSSProperties, type DragEvent as ReactDragEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  Check,
  CheckCheck,
  Copy,
  CornerUpLeft,
  Download,
  Eye,
  EyeOff,
  ImagePlus,
  PencilLine,
  Pin,
  PinOff,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { AccentStyleId, ListFormatId, PaperColorId, ReceiptBlock, ReceiptItem } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import { ACCENT_OPTIONS, PAPER_THEMES, RECEIPT_WIDTH_PX } from '../constants/themes';
import {
  blocksToContent,
  blocksToImages,
  blocksToPlainText,
  createImageBlock,
  hasBlockContent,
  insertImagesAtCursor,
  receiptToBlocks,
  trimBlocksForPrint,
} from '../utils/blocks';
import { exportReceiptAsPng } from '../utils/export-png';
import { compressImageFiles, copyReceiptImageToClipboard, MAX_RECEIPT_IMAGES } from '../utils/image-attach';
import { isTauriRuntime, openImagePreviewWindow } from '../utils/tauri-bridge';
import {
  playArchiveSound,
  playCheckSound,
  playClickSound,
  playPinSound,
  playRestoreSound,
  playSwitchSound,
} from '../utils/sound';
import { ReceiptPaper } from './ReceiptPaper';
import { FormatPicker } from './FormatPicker';
import { AccentOptionIcon } from './ReceiptAccent';
import { ImageLightbox } from './ImageLightbox';
import { RichReceiptEditor, type RichReceiptEditorHandle } from './RichReceiptEditor';

interface ReceiptCardProps {
  receipt: ReceiptItem;
  t: I18nStrings;
  soundEnabled: boolean;
  allowTextSelect?: boolean;
  resizable?: boolean;
  className?: string;
  style?: CSSProperties;
  onToggleLine: (blockIndex: number) => void;
  onTogglePin: () => void;
  onToggleTranslucent: () => void;
  onLoadToPrinter: () => void;
  onArchive: () => void;
  onDelete: () => void;
  onSave: (patch: Pick<ReceiptItem, 'title' | 'content' | 'blocks' | 'images' | 'format' | 'paperColor' | 'accent'>) => void;
  onResize?: (patch: Pick<ReceiptItem, 'customWidth' | 'customHeight'>) => void;
  onDetachFromStack?: () => void;
  onEditingChange?: (editing: boolean) => void;
  onContextMenuOpenChange?: (open: boolean) => void;
}

const PAPER_ORDER: PaperColorId[] = [
  'thermal',
  'vintage',
  'butter',
  'peach',
  'blush',
  'lavender',
  'sky',
  'mint',
  'slate',
  'kraft',
];

/**
 * 可交互的桌面小票：标题右边缘一键复制 + 悬停工具条 + 右键菜单 + 双击所见即所得富文本/任意插图原位编辑
 */
export function ReceiptCard({
  receipt,
  t,
  soundEnabled,
  allowTextSelect = true,
  resizable = false,
  className,
  style,
  onToggleLine,
  onTogglePin,
  onToggleTranslucent,
  onLoadToPrinter,
  onArchive,
  onDelete,
  onSave,
  onResize,
  onDetachFromStack,
  onEditingChange,
  onContextMenuOpenChange,
}: ReceiptCardProps) {
  const [draft, setDraft] = useState<{
    title: string;
    blocks: ReceiptBlock[];
    format: ListFormatId;
    paperColor: PaperColorId;
    accent: AccentStyleId;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedImageId, setCopiedImageId] = useState<string | null>(null);
  const [hasSelection, setHasSelection] = useState(false);
  const [exported, setExported] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; images: string[]; index: number } | null>(null);
  const [dropImageOver, setDropImageOver] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; selectedText: string } | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [resizingAxis, setResizingAxis] = useState<'x' | 'y' | 'xy' | null>(null);
  const copyTimerRef = useRef<number>(0);
  const copyImageTimerRef = useRef<number>(0);
  const exportTimerRef = useRef<number>(0);
  const cardWrapRef = useRef<HTMLDivElement | null>(null);
  const paperRootRef = useRef<HTMLDivElement | null>(null);
  const bodyWrapRef = useRef<HTMLDivElement | null>(null);
  const resizeDragRef = useRef<{
    axis: 'x' | 'y' | 'xy';
    startX: number;
    startY: number;
    startW: number;
    startH: number;
    currentW: number;
    currentH: number;
    moved: boolean;
  } | null>(null);
  const editorRef = useRef<RichReceiptEditorHandle | null>(null);
  const editorFileInputRef = useRef<HTMLInputElement | null>(null);
  const editing = draft !== null;
  const textSelectable = !editing && allowTextSelect;

  const getCardSelectedText = (): string => {
    const root = cardWrapRef.current;
    const selection = window.getSelection();
    if (!root || !selection || selection.isCollapsed || selection.rangeCount === 0) {
      return '';
    }
    const inCard =
      (selection.anchorNode && root.contains(selection.anchorNode)) ||
      (selection.focusNode && root.contains(selection.focusNode));
    if (!inCard) return '';
    const text = selection.toString();
    return text.trim().length > 0 ? text : '';
  };

  useEffect(() => {
    if (!textSelectable) {
      setHasSelection(false);
      return;
    }
    const syncSelection = () => {
      setHasSelection(getCardSelectedText().length > 0);
    };
    document.addEventListener('selectionchange', syncSelection);
    return () => document.removeEventListener('selectionchange', syncSelection);
  }, [textSelectable]);

  useEffect(
    () => () => {
      window.clearTimeout(copyTimerRef.current);
      window.clearTimeout(copyImageTimerRef.current);
      window.clearTimeout(exportTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    onContextMenuOpenChange?.(contextMenu !== null);
  }, [contextMenu, onContextMenuOpenChange]);

  useEffect(() => {
    onEditingChange?.(editing);
  }, [editing, onEditingChange]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', close);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!deleteDialogOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        playClickSound(soundEnabled);
        setDeleteDialogOpen(false);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        setDeleteDialogOpen(false);
        playArchiveSound(soundEnabled);
        onDelete();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteDialogOpen, onDelete, soundEnabled]);

  const startEdit = () => {
    playClickSound(soundEnabled);
    setContextMenu(null);
    setDeleteDialogOpen(false);
    const hydrated = receiptToBlocks(receipt);
    const firstText = hydrated.find((b) => b.type === 'text');
    setDraft({
      title: receipt.title,
      blocks: hydrated,
      format: firstText && firstText.type === 'text' ? firstText.kind : 'plain',
      paperColor: receipt.paperColor,
      accent: receipt.accent,
    });
  };

  const commitEdit = () => {
    if (!draft) return;
    const trimmed = trimBlocksForPrint(draft.blocks);
    if (trimmed.length === 0) return;
    playSwitchSound(soundEnabled, true);
    const derivedImages = blocksToImages(trimmed);
    onSave({
      title: draft.title.trim(),
      content: blocksToContent(trimmed),
      blocks: trimmed,
      images: derivedImages.length > 0 ? derivedImages : undefined,
      format: 'plain',
      paperColor: draft.paperColor,
      accent: draft.accent,
    });
    setDraft(null);
  };

  const handleEditInsertImages = async (
    files: FileList | File[],
    anchor?: { blockId: string | null; offset: number | null },
  ) => {
    if (!draft) return;
    const curCount = blocksToImages(draft.blocks).length;
    const added = await compressImageFiles(files, curCount);
    if (added.length === 0) return;
    playClickSound(soundEnabled);
    setDraft((prev) => {
      if (!prev) return prev;
      const result = insertImagesAtCursor(
        prev.blocks,
        anchor?.blockId ?? null,
        anchor?.offset ?? null,
        added,
      );
      requestAnimationFrame(() => {
        editorRef.current?.focusBlock(result.focusBlockId, result.focusOffset);
      });
      return { ...prev, blocks: result.blocks };
    });
  };

  const handleToggleLineWithSound = (blockIndex: number) => {
    const blocks = receiptToBlocks(receipt);
    const target = blocks[blockIndex];
    const nextChecked = target && target.type === 'text' ? !target.checked : true;
    playCheckSound(soundEnabled, nextChecked);
    onToggleLine(blockIndex);
  };

  const handleTogglePinWithSound = () => {
    playPinSound(soundEnabled, !receipt.pinned);
    onTogglePin();
  };

  const handleToggleTranslucentWithSound = () => {
    playSwitchSound(soundEnabled, !receipt.translucent);
    onToggleTranslucent();
  };

  const handleLoadToPrinterWithSound = () => {
    playRestoreSound(soundEnabled);
    onLoadToPrinter();
  };

  const handleArchiveWithSound = () => {
    playArchiveSound(soundEnabled);
    onArchive();
  };

  const handleDeleteWithSound = () => {
    playArchiveSound(soundEnabled);
    onDelete();
  };

  const triggerCopiedFeedback = () => {
    playClickSound(soundEnabled);
    setCopied(true);
    window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1400);
  };

  const handleCopy = async (mode: 'smart' | 'all' = 'smart', explicitSelection?: string) => {
    setContextMenu(null);
    const selected = mode === 'smart' ? explicitSelection ?? getCardSelectedText() : '';
    const bodyOnly = blocksToPlainText('', receiptToBlocks(receipt));
    // 默认仅复制正文内容（不附带标题），仅在无正文时退回复制标题
    const text = selected || bodyOnly || receipt.title.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      triggerCopiedFeedback();
    } catch {
      // 剪贴板权限受限时静默忽略
    }
  };

  const handleImageClick = (src: string, imageIndex: number) => {
    playClickSound(soundEnabled);
    const allImages = blocksToImages(receiptToBlocks(receipt));
    if (isTauriRuntime()) {
      void openImagePreviewWindow(src, allImages, imageIndex);
    } else {
      setLightbox({ src, images: allImages, index: imageIndex });
    }
  };

  const handleCardDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (editing || deleteDialogOpen) return;
    if (!Array.from(event.dataTransfer.types).includes('Files')) return;
    const curCount = blocksToImages(receiptToBlocks(receipt)).length;
    if (curCount >= MAX_RECEIPT_IMAGES) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    if (!dropImageOver) setDropImageOver(true);
  };

  const handleCardDragLeave = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!dropImageOver) return;
    const related = event.relatedTarget as Node | null;
    if (related && event.currentTarget.contains(related)) return;
    setDropImageOver(false);
  };

  const appendImageFilesToReceipt = async (files: Iterable<File | Blob>) => {
    const currentBlocks = receiptToBlocks(receipt);
    const curCount = blocksToImages(currentBlocks).length;
    const added = await compressImageFiles(files, curCount);
    if (added.length === 0) return;

    playClickSound(soundEnabled);
    const nextBlocks = [...currentBlocks, ...added.map((src) => createImageBlock(src))];
    const derivedImages = blocksToImages(nextBlocks);
    onSave({
      title: receipt.title,
      content: blocksToContent(nextBlocks),
      blocks: nextBlocks,
      images: derivedImages.length > 0 ? derivedImages : undefined,
      format: 'plain',
      paperColor: receipt.paperColor,
      accent: receipt.accent,
    });
  };

  const handleImageCopy = async (src: string, imgId: string) => {
    const ok = await copyReceiptImageToClipboard(src);
    if (!ok) return;
    playClickSound(soundEnabled);
    setCopiedImageId(imgId);
    window.clearTimeout(copyImageTimerRef.current);
    copyImageTimerRef.current = window.setTimeout(() => setCopiedImageId(null), 1400);
  };

  const handleCardPasteImages = (event: ClipboardEvent) => {
    if (editing || deleteDialogOpen || lightbox) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, [contenteditable]')) return;
    const items = event.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length === 0) return;
    event.preventDefault();
    void appendImageFilesToReceipt(imageFiles);
  };

  const handleCardDrop = async (event: ReactDragEvent<HTMLDivElement>) => {
    setDropImageOver(false);
    if (editing || deleteDialogOpen) return;
    if (!event.dataTransfer.files || event.dataTransfer.files.length === 0) return;
    const imageFiles = Array.from(event.dataTransfer.files).filter((file) => file.type.startsWith('image/'));
    if (imageFiles.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    await appendImageFilesToReceipt(imageFiles);
  };

  const handleExportPng = async () => {
    setContextMenu(null);
    try {
      const saved = await exportReceiptAsPng(receipt);
      if (!saved) return;
      playClickSound(soundEnabled);
      setExported(true);
      window.clearTimeout(exportTimerRef.current);
      exportTimerRef.current = window.setTimeout(() => setExported(false), 1400);
    } catch {
      // 保存失败或被系统拦截时静默保持未导出状态
    }
  };

  const handleContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (editing || deleteDialogOpen) return;
    event.preventDefault();
    event.stopPropagation();
    playClickSound(soundEnabled);
    const selectedText = getCardSelectedText();
    const menuW = 172;
    const menuH = selectedText ? 298 : 264;
    const x = Math.min(window.innerWidth - menuW - 8, Math.max(8, event.clientX));
    const y = Math.min(window.innerHeight - menuH - 8, Math.max(8, event.clientY));
    setContextMenu({ x, y, selectedText });
  };

  const handleClearCompletedItems = () => {
    setContextMenu(null);
    const currentBlocks = receiptToBlocks(receipt);
    const remaining = currentBlocks.filter(
      (b) => !(b.type === 'text' && b.kind === 'checklist' && b.checked),
    );
    if (remaining.length === currentBlocks.length || !hasBlockContent(remaining)) return;
    playSwitchSound(soundEnabled, false);
    const derivedImages = blocksToImages(remaining);
    onSave({
      title: receipt.title,
      content: blocksToContent(remaining),
      blocks: remaining,
      images: derivedImages.length > 0 ? derivedImages : undefined,
      format: 'plain',
      paperColor: receipt.paperColor,
      accent: receipt.accent,
    });
  };

  const currentBlocksForMenu = receiptToBlocks(receipt);
  const completedCount = currentBlocksForMenu.filter(
    (b) => b.type === 'text' && b.kind === 'checklist' && b.checked,
  ).length;
  const canClearCompleted =
    completedCount > 0 &&
    hasBlockContent(
      currentBlocksForMenu.filter((b) => !(b.type === 'text' && b.kind === 'checklist' && b.checked)),
    );

  // 独立小票窗口或当前聚焦的小票卡片支持键盘直达：Ctrl+C 复制、Ctrl+E 编辑、Ctrl+D 归档、Delete 删除确认
  const handleReceiptShortcut = (event: KeyboardEvent) => {
    if (editing || deleteDialogOpen || lightbox) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, [contenteditable]')) return;

    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
      if (key === 'c' && !window.getSelection()?.toString()) {
        event.preventDefault();
        void handleCopy();
      } else if (key === 'e') {
        event.preventDefault();
        startEdit();
      } else if (key === 'd') {
        event.preventDefault();
        handleArchiveWithSound();
      }
      return;
    }

    if (event.key === 'Escape' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (getCardSelectedText()) {
        event.preventDefault();
        window.getSelection()?.removeAllRanges();
      }
      return;
    }

    if (event.key === 'Delete' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      openDeleteDialog();
    }
  };

  useEffect(() => {
    if (!isTauriRuntime()) return;
    window.addEventListener('keydown', handleReceiptShortcut);
    window.addEventListener('paste', handleCardPasteImages);
    return () => {
      window.removeEventListener('keydown', handleReceiptShortcut);
      window.removeEventListener('paste', handleCardPasteImages);
    };
  });

  const openDeleteDialog = () => {
    setContextMenu(null);
    playClickSound(soundEnabled);
    setDeleteDialogOpen(true);
  };

  const baseReceiptWidth = RECEIPT_WIDTH_PX[receipt.width] ?? 256;

  const applyLiveResize = (nextW: number | null, nextH: number | null, lockHeight: boolean) => {
    const paperEl = paperRootRef.current;
    if (!paperEl) return;
    if (nextW !== null) paperEl.style.setProperty('--receipt-width', `${nextW}px`);
    else paperEl.style.setProperty('--receipt-width', `${baseReceiptWidth}px`);

    if (lockHeight && nextH !== null) {
      paperEl.style.setProperty('--receipt-body-h', `${nextH}px`);
      paperEl.classList.add('is-height-custom');
    } else if (!lockHeight) {
      paperEl.style.removeProperty('--receipt-body-h');
      paperEl.classList.remove('is-height-custom');
    }
  };

  const resetCustomSize = () => {
    if (!onResize) return;
    if (receipt.customWidth === undefined && receipt.customHeight === undefined) return;
    playClickSound(soundEnabled);
    applyLiveResize(null, null, false);
    onResize({ customWidth: undefined, customHeight: undefined });
  };

  const startNoteResize = (axis: 'x' | 'y' | 'xy') => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!resizable || !onResize || editing || deleteDialogOpen) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 合成事件或已释放指针时忽略捕获异常
    }
    const startW = Math.round(paperRootRef.current?.getBoundingClientRect().width ?? receipt.customWidth ?? baseReceiptWidth);
    const startH = Math.round(bodyWrapRef.current?.getBoundingClientRect().height ?? receipt.customHeight ?? 260);
    resizeDragRef.current = {
      axis,
      startX: event.clientX,
      startY: event.clientY,
      startW,
      startH,
      currentW: startW,
      currentH: startH,
      moved: false,
    };
    setResizingAxis(axis);
  };

  const handleNoteResizeMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current;
    if (!drag) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 2) {
      return;
    }
    drag.moved = true;
    const availW = window.screen?.availWidth || window.innerWidth || 1280;
    const availH = window.screen?.availHeight || window.innerHeight || 900;
    const maxW = Math.min(640, Math.max(360, availW - 80));
    const maxH = Math.max(420, availH - 180);

    if (drag.axis === 'x' || drag.axis === 'xy') {
      drag.currentW = Math.round(Math.min(maxW, Math.max(200, drag.startW + (event.clientX - drag.startX))));
    }
    if (drag.axis === 'y' || drag.axis === 'xy') {
      drag.currentH = Math.round(Math.min(maxH, Math.max(120, drag.startH + (event.clientY - drag.startY))));
    }

    const keepCustomH = drag.axis === 'x' ? typeof receipt.customHeight === 'number' : true;
    applyLiveResize(
      drag.axis === 'y' ? (receipt.customWidth ?? null) : drag.currentW,
      drag.axis === 'x' ? (receipt.customHeight ?? null) : drag.currentH,
      keepCustomH,
    );
  };

  const handleNoteResizeUp = () => {
    const drag = resizeDragRef.current;
    resizeDragRef.current = null;
    setResizingAxis(null);
    if (!drag || !drag.moved || !onResize) return;

    const nextW =
      drag.axis === 'y'
        ? receipt.customWidth
        : Math.abs(drag.currentW - baseReceiptWidth) <= 8
          ? undefined
          : drag.currentW;
    const nextH = drag.axis === 'x' ? receipt.customHeight : drag.currentH;
    applyLiveResize(nextW ?? null, nextH ?? null, typeof nextH === 'number');
    onResize({ customWidth: nextW, customHeight: nextH });
  };

  const resizeHandles = !editing && !deleteDialogOpen && resizable && onResize && (
    <>
      <div
        className={`receipt__edge-resize receipt__edge-resize--right ${resizingAxis === 'x' ? 'is-dragging' : ''}`}
        title={t.resizeNoteHint}
        aria-hidden="true"
        data-no-drag=""
        onPointerDown={startNoteResize('x')}
        onPointerMove={handleNoteResizeMove}
        onPointerUp={handleNoteResizeUp}
        onPointerCancel={handleNoteResizeUp}
        onDoubleClick={(event) => {
          event.stopPropagation();
          resetCustomSize();
        }}
      />
      <div
        className={`receipt__edge-resize receipt__edge-resize--bottom ${resizingAxis === 'y' ? 'is-dragging' : ''}`}
        title={t.resizeNoteHint}
        aria-hidden="true"
        data-no-drag=""
        onPointerDown={startNoteResize('y')}
        onPointerMove={handleNoteResizeMove}
        onPointerUp={handleNoteResizeUp}
        onPointerCancel={handleNoteResizeUp}
        onDoubleClick={(event) => {
          event.stopPropagation();
          resetCustomSize();
        }}
      />
      <div
        className={`receipt__edge-resize receipt__edge-resize--corner ${resizingAxis === 'xy' ? 'is-dragging' : ''}`}
        title={t.resizeNoteHint}
        aria-hidden="true"
        data-no-drag=""
        onPointerDown={startNoteResize('xy')}
        onPointerMove={handleNoteResizeMove}
        onPointerUp={handleNoteResizeUp}
        onPointerCancel={handleNoteResizeUp}
        onDoubleClick={(event) => {
          event.stopPropagation();
          resetCustomSize();
        }}
      />
    </>
  );

  const hasCustomSize = Boolean(onResize && (receipt.customWidth !== undefined || receipt.customHeight !== undefined));

  const toolbar = !editing && !deleteDialogOpen && (
    <div className="receipt-toolbar" data-no-drag="">
      {hasCustomSize && (
        <button
          type="button"
          className="receipt-toolbar__btn is-active"
          onClick={resetCustomSize}
          title={t.resetNoteSize}
          aria-label={t.resetNoteSize}
        >
          <RotateCcw size={13} strokeWidth={2.1} />
        </button>
      )}
      <button
        type="button"
        className={`receipt-toolbar__btn ${exported ? 'is-copied' : ''}`}
        onClick={() => void handleExportPng()}
        title={exported ? t.exportedPng : t.exportPng}
        aria-label={exported ? t.exportedPng : t.exportPng}
      >
        {exported ? <Check size={13} strokeWidth={2.4} /> : <Download size={13} strokeWidth={2} />}
      </button>
      <button
        type="button"
        className={`receipt-toolbar__btn ${receipt.pinned ? 'is-active' : ''}`}
        onClick={handleTogglePinWithSound}
        title={receipt.pinned ? t.unpinNote : t.pinNote}
        aria-label={receipt.pinned ? t.unpinNote : t.pinNote}
      >
        {receipt.pinned ? <PinOff size={13} strokeWidth={2} /> : <Pin size={13} strokeWidth={2} />}
      </button>
      <button type="button" className="receipt-toolbar__btn" onClick={startEdit} title={t.edit} aria-label={t.edit}>
        <PencilLine size={13} strokeWidth={2} />
      </button>
      <button type="button" className="receipt-toolbar__btn" onClick={handleArchiveWithSound} title={t.archiveNote} aria-label={t.archiveNote}>
        <Archive size={13} strokeWidth={2} />
      </button>
      <button
        type="button"
        className="receipt-toolbar__btn receipt-toolbar__btn--danger"
        onClick={openDeleteDialog}
        title={t.deleteNote}
        aria-label={t.deleteNote}
      >
        <Trash2 size={13} strokeWidth={2} />
      </button>
    </div>
  );

  const deleteConfirmOverlay = deleteDialogOpen && (
    <div
      className="receipt-confirm"
      role="alertdialog"
      aria-modal="true"
      aria-label={t.deleteConfirmTitle}
      data-no-drag=""
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="receipt-confirm__card">
        <div className="receipt-confirm__head">
          <AlertTriangle size={15} strokeWidth={2.1} className="receipt-confirm__icon" aria-hidden="true" />
          <span className="receipt-confirm__title">{t.deleteConfirmTitle}</span>
        </div>
        <div className="receipt-confirm__actions">
          <button
            type="button"
            className="mini-btn"
            onClick={() => {
              playClickSound(soundEnabled);
              setDeleteDialogOpen(false);
            }}
          >
            {t.cancel}
          </button>
          <button
            type="button"
            className="mini-btn mini-btn--danger"
            onClick={() => {
              setDeleteDialogOpen(false);
              handleDeleteWithSound();
            }}
          >
            {t.deleteConfirmAction}
          </button>
        </div>
      </div>
    </div>
  );

  const pinBadge = !editing && receipt.pinned && <span className="receipt-pin-badge" title={t.pinNote} aria-hidden="true" />;

  const draftImgCount = draft ? blocksToImages(draft.blocks).length : 0;

  const editor = draft && (
    <div className="receipt-editor" data-no-drag="">
      <input
        className="receipt-editor__title"
        value={draft.title}
        maxLength={60}
        placeholder={t.titlePlaceholder}
        onChange={(event) => setDraft({ ...draft, title: event.target.value })}
      />

      <div className="receipt-editor__rich-box">
        <RichReceiptEditor
          ref={editorRef}
          blocks={draft.blocks}
          placeholder={t.contentPlaceholder}
          removeImageLabel={t.removeImage}
          moveUpLabel={t.moveImageUp}
          moveDownLabel={t.moveImageDown}
          compact
          wholeNoteByDefault
          onChange={(nextBlocks) => setDraft((prev) => (prev ? { ...prev, blocks: nextBlocks } : prev))}
          onActiveFormatChange={(nextFormat) =>
            setDraft((prev) => (prev && prev.format !== nextFormat ? { ...prev, format: nextFormat } : prev))
          }
          onPasteImages={(files, anchor) => void handleEditInsertImages(files, anchor)}
          onShortcutKeyDown={(event) => {
            if ((event.key === 'Enter' || event.key.toLowerCase() === 's') && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              commitEdit();
              return true;
            }
            if (event.key === 'Escape') {
              playClickSound(soundEnabled);
              setDraft(null);
              return true;
            }
            return false;
          }}
        />
      </div>

      <div className="receipt-editor__format-bar">
        <div className="receipt-editor__format-main">
          <FormatPicker
            value={draft.format}
            t={t}
            compact
            onChange={(nextFormat) => {
              playClickSound(soundEnabled);
              editorRef.current?.applyFormat(nextFormat);
            }}
          />
        </div>
        <input
          ref={editorFileInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => {
            if (event.target.files && event.target.files.length > 0) {
              void handleEditInsertImages(event.target.files, editorRef.current?.getCursorAnchor());
            }
            event.target.value = '';
          }}
        />
        <button
          type="button"
          className="mini-btn mini-btn--icon"
          disabled={draftImgCount >= MAX_RECEIPT_IMAGES}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => editorFileInputRef.current?.click()}
          title={draftImgCount >= MAX_RECEIPT_IMAGES ? t.imageLimitHint : t.addImage}
          aria-label={t.addImage}
        >
          <ImagePlus size={13} strokeWidth={2} />
        </button>
      </div>

      <div className="receipt-editor__group">
        <div className="receipt-editor__swatches" role="radiogroup">
          {PAPER_ORDER.map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={draft.paperColor === id}
              aria-label={t.settings.paperNames[id]}
              title={t.settings.paperNames[id]}
              className={`paper-swatch ${draft.paperColor === id ? 'is-selected' : ''}`}
              style={{ background: PAPER_THEMES[id].swatch }}
              onClick={() => {
                playClickSound(soundEnabled);
                setDraft({ ...draft, paperColor: id });
              }}
            />
          ))}
        </div>
        <div className="receipt-editor__accents" role="radiogroup">
          {ACCENT_OPTIONS.map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={draft.accent === id}
              aria-label={t.settings.accentNames[id]}
              title={t.settings.accentNames[id]}
              className={`accent-mini accent-chip--${id} ${draft.accent === id ? 'is-selected' : ''}`}
              onClick={() => {
                playClickSound(soundEnabled);
                setDraft({ ...draft, accent: id });
              }}
            >
              <AccentOptionIcon accent={id} />
            </button>
          ))}
        </div>
      </div>

      <div className="receipt-editor__actions">
        <button
          type="button"
          className="mini-btn mini-btn--icon"
          onClick={() => {
            playClickSound(soundEnabled);
            setDraft(null);
          }}
          title={t.cancel}
          aria-label={t.cancel}
        >
          <X size={14} strokeWidth={2.2} />
        </button>
        <button
          type="button"
          className="mini-btn mini-btn--icon mini-btn--primary"
          onClick={commitEdit}
          disabled={!hasBlockContent(draft.blocks)}
          title={t.save}
          aria-label={t.save}
        >
          <Check size={14} strokeWidth={2.5} />
        </button>
      </div>
    </div>
  );

  const previewReceipt = draft
    ? {
        ...receipt,
        title: draft.title,
        blocks: draft.blocks,
        paperColor: draft.paperColor,
        accent: draft.accent,
      }
    : receipt;

  return (
    <>
      <div
        ref={cardWrapRef}
        tabIndex={editing ? -1 : 0}
        className={`receipt-focus-wrap ${receipt.translucent && !editing ? 'receipt-translucent-wrap' : ''} ${dropImageOver ? 'is-drop-image' : ''}`}
        onDragOver={handleCardDragOver}
        onDragLeave={handleCardDragLeave}
        onDrop={(event) => void handleCardDrop(event)}
        onKeyDown={(event) => {
          if (!isTauriRuntime()) handleReceiptShortcut(event.nativeEvent);
        }}
        onCopy={() => {
          if (!editing && getCardSelectedText()) {
            triggerCopiedFeedback();
          }
        }}
        onPaste={(event) => {
          if (!isTauriRuntime()) handleCardPasteImages(event.nativeEvent);
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || editing || !hasSelection) return;
          const target = event.target as HTMLElement;
          if (!target.closest('[data-text-select], [data-keep-selection], button')) {
            window.getSelection()?.removeAllRanges();
          }
        }}
        onContextMenu={handleContextMenu}
        onDoubleClick={(event) => {
          if (editing) return;
          const target = event.target as HTMLElement;
          if (target.closest('[data-no-drag], [data-text-select], button, input, textarea')) return;
          startEdit();
        }}
      >
        <ReceiptPaper
          receipt={previewReceipt}
          paperRootRef={paperRootRef}
          bodyWrapRef={bodyWrapRef}
          className={`receipt-card ${editing ? 'is-editing' : ''} ${resizingAxis ? 'is-resizing' : ''} ${hasSelection && !editing ? 'has-selection' : ''} ${className ?? ''}`}
          style={style}
          selectable={textSelectable}
          hasSelection={hasSelection}
          onToggleLine={editing ? undefined : handleToggleLineWithSound}
          onImageClick={editing ? undefined : handleImageClick}
          onImageCopy={editing ? undefined : (src, imgId) => void handleImageCopy(src, imgId)}
          copiedImageId={copiedImageId}
          copyImageLabel={t.copyImage}
          copiedImageLabel={t.copiedImage}
          onCopyText={editing ? undefined : () => void handleCopy('smart')}
          copied={copied}
          copyLabel={t.copyNote}
          copySelectionLabel={t.copySelection}
          copiedLabel={t.copiedNote}
          bodyOverride={editor || undefined}
          overlay={
            <>
              {toolbar}
              {pinBadge}
              {deleteConfirmOverlay}
              {dropImageOver && <div className="receipt-drop-overlay">{t.imageDropHint}</div>}
            </>
          }
          outerOverlay={resizeHandles || undefined}
        />
      </div>

      {lightbox && (
        <ImageLightbox
          src={lightbox.src}
          images={lightbox.images}
          initialIndex={lightbox.index}
          saveLabel={t.exportPng}
          savedLabel={t.exportedPng}
          copyLabel={t.copyImage}
          copiedLabel={t.copiedImage}
          prevLabel={t.prevImage}
          nextLabel={t.nextImage}
          closeLabel={t.close}
          onClose={() => setLightbox(null)}
        />
      )}

      {contextMenu &&
        createPortal(
          <div
            className="context-menu"
            role="menu"
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            {contextMenu.selectedText && (
              <button
                type="button"
                role="menuitem"
                className="context-menu__item"
                onClick={() => void handleCopy('smart', contextMenu.selectedText)}
              >
                <Copy size={13} strokeWidth={2} />
                <span>{t.copySelection}</span>
              </button>
            )}
            <button type="button" role="menuitem" className="context-menu__item" onClick={startEdit}>
              <PencilLine size={13} strokeWidth={2} />
              <span>{t.edit}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="context-menu__item"
              onClick={() => {
                setContextMenu(null);
                handleLoadToPrinterWithSound();
              }}
            >
              <CornerUpLeft size={13} strokeWidth={2} />
              <span>{t.loadToPrinter}</span>
            </button>
            <button type="button" role="menuitem" className="context-menu__item" onClick={() => void handleCopy('all')}>
              <Copy size={13} strokeWidth={2} />
              <span>{t.copyNote}</span>
            </button>
            <button type="button" role="menuitem" className="context-menu__item" onClick={() => void handleExportPng()}>
              <Download size={13} strokeWidth={2} />
              <span>{t.exportPng}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="context-menu__item"
              onClick={() => {
                setContextMenu(null);
                handleTogglePinWithSound();
              }}
            >
              {receipt.pinned ? <PinOff size={13} strokeWidth={2} /> : <Pin size={13} strokeWidth={2} />}
              <span>{receipt.pinned ? t.unpinNote : t.pinNote}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="context-menu__item"
              onClick={() => {
                setContextMenu(null);
                handleToggleTranslucentWithSound();
              }}
            >
              {receipt.translucent ? <Eye size={13} strokeWidth={2} /> : <EyeOff size={13} strokeWidth={2} />}
              <span>{receipt.translucent ? t.translucentOff : t.translucentOn}</span>
            </button>
            {onDetachFromStack && (
              <button
                type="button"
                role="menuitem"
                className="context-menu__item"
                onClick={() => {
                  setContextMenu(null);
                  onDetachFromStack();
                }}
              >
                <ArrowUpRight size={13} strokeWidth={2} />
                <span>{t.stackDetachNote}</span>
              </button>
            )}
            <div className="context-menu__divider" />
            {canClearCompleted && (
              <button type="button" role="menuitem" className="context-menu__item" onClick={handleClearCompletedItems}>
                <CheckCheck size={13} strokeWidth={2} />
                <span>{t.clearCompletedItems}</span>
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              className="context-menu__item"
              onClick={() => {
                setContextMenu(null);
                handleArchiveWithSound();
              }}
            >
              <Archive size={13} strokeWidth={2} />
              <span>{t.archiveNote}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="context-menu__item context-menu__item--danger"
              onClick={openDeleteDialog}
            >
              <Trash2 size={13} strokeWidth={2} />
              <span>{t.deleteNote}</span>
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}
