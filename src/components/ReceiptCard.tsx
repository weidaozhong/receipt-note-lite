import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Archive,
  Check,
  Copy,
  CornerUpLeft,
  Download,
  Eye,
  EyeOff,
  ImagePlus,
  PencilLine,
  Pin,
  PinOff,
  Trash2,
  X,
} from 'lucide-react';
import type { AccentStyleId, ListFormatId, PaperColorId, ReceiptItem } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import { ACCENT_OPTIONS, PAPER_THEMES } from '../constants/themes';
import { exportReceiptAsPng } from '../utils/export-png';
import {
  applyFormatToSelection,
  detectFormatAtCursor,
  formatReceiptPlainText,
  handleListEnterKey,
  materializeInlineFormat,
  parseReceiptLines,
} from '../utils/format';
import { compressImageFiles, MAX_RECEIPT_IMAGES } from '../utils/image-attach';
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
import { ReceiptImage } from './ReceiptImage';
import { ImageLightbox } from './ImageLightbox';

interface ReceiptCardProps {
  receipt: ReceiptItem;
  t: I18nStrings;
  soundEnabled: boolean;
  className?: string;
  style?: CSSProperties;
  onToggleLine: (lineIndex: number) => void;
  onTogglePin: () => void;
  onToggleTranslucent: () => void;
  onLoadToPrinter: () => void;
  onArchive: () => void;
  onDelete: () => void;
  onSave: (patch: Pick<ReceiptItem, 'title' | 'content' | 'images' | 'format' | 'paperColor' | 'accent'>) => void;
  onContextMenuOpenChange?: (open: boolean) => void;
}

const PAPER_ORDER: PaperColorId[] = ['thermal', 'vintage', 'blush', 'mint', 'kraft'];

/**
 * 可交互的桌面小票：标题右边缘一键复制 + 悬停工具条 + 右键菜单 + 双击原位混排/图文编辑
 */
export function ReceiptCard({
  receipt,
  t,
  soundEnabled,
  className,
  style,
  onToggleLine,
  onTogglePin,
  onToggleTranslucent,
  onLoadToPrinter,
  onArchive,
  onDelete,
  onSave,
  onContextMenuOpenChange,
}: ReceiptCardProps) {
  const [draft, setDraft] = useState<{
    title: string;
    content: string;
    images: string[];
    format: ListFormatId;
    paperColor: PaperColorId;
    accent: AccentStyleId;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [exported, setExported] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const copyTimerRef = useRef<number>(0);
  const exportTimerRef = useRef<number>(0);
  const editorTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const editorFileInputRef = useRef<HTMLInputElement | null>(null);
  const editing = draft !== null;

  useEffect(
    () => () => {
      window.clearTimeout(copyTimerRef.current);
      window.clearTimeout(exportTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    onContextMenuOpenChange?.(contextMenu !== null);
  }, [contextMenu, onContextMenuOpenChange]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => {
      setContextMenu(null);
    };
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
    const materialized = materializeInlineFormat(receipt.content, receipt.format);
    setDraft({
      title: receipt.title,
      content: materialized,
      images: receipt.images ? [...receipt.images] : [],
      format: detectFormatAtCursor(materialized, materialized.length),
      paperColor: receipt.paperColor,
      accent: receipt.accent,
    });
  };

  const commitEdit = () => {
    if (!draft) return;
    const content = draft.content.replace(/\s+$/, '');
    if (!content.trim() && draft.images.length === 0) return;
    playSwitchSound(soundEnabled, true);
    onSave({
      title: draft.title.trim(),
      content,
      images: draft.images.length > 0 ? draft.images : undefined,
      format: 'plain',
      paperColor: draft.paperColor,
      accent: draft.accent,
    });
    setDraft(null);
  };

  const handleEditAddImages = async (files: FileList | File[]) => {
    if (!draft) return;
    const added = await compressImageFiles(files, draft.images.length);
    if (added.length === 0) return;
    playClickSound(soundEnabled);
    setDraft((prev) => (prev ? { ...prev, images: [...prev.images, ...added].slice(0, MAX_RECEIPT_IMAGES) } : prev));
  };

  const handleEditPaste = (event: ReactClipboardEvent<HTMLTextAreaElement>) => {
    const items = event.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      event.preventDefault();
      void handleEditAddImages(imageFiles);
    }
  };

  const handleEditApplyFormat = (targetFormat: ListFormatId) => {
    if (!draft) return;
    playClickSound(soundEnabled);
    const el = editorTextareaRef.current;
    const selStart = el ? (el.selectionStart ?? draft.content.length) : draft.content.length;
    const selEnd = el ? (el.selectionEnd ?? draft.content.length) : draft.content.length;
    const res = applyFormatToSelection(draft.content, selStart, selEnd, targetFormat);
    setDraft({ ...draft, content: res.content, format: targetFormat });
    requestAnimationFrame(() => {
      if (!editorTextareaRef.current) return;
      editorTextareaRef.current.focus();
      editorTextareaRef.current.setSelectionRange(res.selectionStart, res.selectionEnd);
    });
  };

  const handleToggleLineWithSound = (lineIndex: number) => {
    const parsed = parseReceiptLines(receipt.content, receipt.format)[lineIndex];
    const nextChecked = parsed ? !parsed.checked : true;
    playCheckSound(soundEnabled, nextChecked);
    onToggleLine(lineIndex);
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

  const handleCopy = async () => {
    setContextMenu(null);
    const plain = formatReceiptPlainText(receipt.title, receipt.content, receipt.format);
    if (!plain) return;
    try {
      await navigator.clipboard.writeText(plain);
      playClickSound(soundEnabled);
      setCopied(true);
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // 剪贴板权限受限时静默忽略
    }
  };

  const handleImageClick = (src: string) => {
    playClickSound(soundEnabled);
    if (isTauriRuntime()) {
      void openImagePreviewWindow(src);
    } else {
      setLightboxSrc(src);
    }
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
      // 保存失败或被系统拦截时静默保持未导出状态，不误报绿勾
    }
  };

  const handleContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (editing || deleteDialogOpen) return;
    event.preventDefault();
    event.stopPropagation();
    playClickSound(soundEnabled);
    const menuW = 166;
    const menuH = 264;
    const x = Math.min(window.innerWidth - menuW - 8, Math.max(8, event.clientX));
    const y = Math.min(window.innerHeight - menuH - 8, Math.max(8, event.clientY));
    setContextMenu({ x, y });
  };

  const openDeleteDialog = () => {
    setContextMenu(null);
    playClickSound(soundEnabled);
    setDeleteDialogOpen(true);
  };

  const toolbar = !editing && !deleteDialogOpen && (
    <div className="receipt-toolbar" data-no-drag="">
      <button
        type="button"
        className={`receipt-toolbar__btn ${copied ? 'is-copied' : ''}`}
        onClick={() => void handleCopy()}
        title={copied ? t.copiedNote : t.copyNote}
        aria-label={copied ? t.copiedNote : t.copyNote}
      >
        {copied ? <Check size={13} strokeWidth={2.4} /> : <Copy size={13} strokeWidth={2} />}
      </button>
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

  const editor = draft && (
    <div className="receipt-editor" data-no-drag="">
      <input
        className="receipt-editor__title"
        value={draft.title}
        maxLength={60}
        placeholder={t.titlePlaceholder}
        onChange={(event) => setDraft({ ...draft, title: event.target.value })}
      />
      <textarea
        ref={editorTextareaRef}
        className="receipt-editor__content"
        value={draft.content}
        maxLength={2000}
        rows={Math.min(20, Math.max(4, draft.content.split('\n').length + 1))}
        autoFocus
        onPaste={handleEditPaste}
        onSelect={(event) => {
          const detected = detectFormatAtCursor(event.currentTarget.value, event.currentTarget.selectionStart ?? 0);
          if (detected !== draft.format) setDraft({ ...draft, format: detected });
        }}
        onClick={(event) => {
          const detected = detectFormatAtCursor(event.currentTarget.value, event.currentTarget.selectionStart ?? 0);
          if (detected !== draft.format) setDraft({ ...draft, format: detected });
        }}
        onChange={(event) => {
          const nextVal = event.target.value;
          const detected = detectFormatAtCursor(nextVal, event.target.selectionStart ?? nextVal.length);
          setDraft({ ...draft, content: nextVal, format: detected });
        }}
        onKeyDown={(event) => {
          if ((event.key === 'Enter' || event.key.toLowerCase() === 's') && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            commitEdit();
            return;
          }
          if (event.key === 'Escape') {
            playClickSound(soundEnabled);
            setDraft(null);
            return;
          }
          if (
            event.key === 'Enter' &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.shiftKey &&
            !event.altKey &&
            !event.nativeEvent.isComposing
          ) {
            const el = event.currentTarget;
            const next = handleListEnterKey(el.value, el.selectionStart ?? 0, el.selectionEnd ?? 0);
            if (next) {
              event.preventDefault();
              setDraft({
                ...draft,
                content: next.content,
                format: detectFormatAtCursor(next.content, next.cursor),
              });
              requestAnimationFrame(() => {
                editorTextareaRef.current?.setSelectionRange(next.cursor, next.cursor);
              });
            }
          }
        }}
      />

      {draft.images.length > 0 && (
        <div className="well-images well-images--compact">
          {draft.images.map((src, index) => (
            <div key={`${index}-${src.slice(-16)}`} className="well-images__item">
              <ReceiptImage src={src} className="well-images__thumb" />
              <button
                type="button"
                className="well-images__remove"
                onClick={() => {
                  playClickSound(soundEnabled);
                  setDraft({ ...draft, images: draft.images.filter((_, idx) => idx !== index) });
                }}
                title={t.removeImage}
                aria-label={t.removeImage}
              >
                <X size={10} strokeWidth={2.5} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="receipt-editor__format-bar">
        <div className="receipt-editor__format-main">
          <FormatPicker value={draft.format} t={t} compact onChange={handleEditApplyFormat} />
        </div>
        <input
          ref={editorFileInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => {
            if (event.target.files && event.target.files.length > 0) {
              void handleEditAddImages(event.target.files);
            }
            event.target.value = '';
          }}
        />
        <button
          type="button"
          className={`mini-btn mini-btn--icon ${draft.images.length >= MAX_RECEIPT_IMAGES ? '' : ''}`}
          disabled={draft.images.length >= MAX_RECEIPT_IMAGES}
          onClick={() => editorFileInputRef.current?.click()}
          title={draft.images.length >= MAX_RECEIPT_IMAGES ? t.imageLimitHint : t.addImage}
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
          disabled={!draft.content.trim() && draft.images.length === 0}
          title={t.save}
          aria-label={t.save}
        >
          <Check size={14} strokeWidth={2.5} />
        </button>
      </div>
    </div>
  );

  const previewReceipt = draft ? { ...receipt, ...draft } : receipt;

  return (
    <>
      <div
        className={receipt.translucent && !editing ? 'receipt-translucent-wrap' : undefined}
        onContextMenu={handleContextMenu}
        onDoubleClick={(event) => {
          if (editing) return;
          const target = event.target as HTMLElement;
          if (target.closest('[data-no-drag], button, input, textarea')) return;
          startEdit();
        }}
      >
        <ReceiptPaper
          receipt={previewReceipt}
          className={`receipt-card ${editing ? 'is-editing' : ''} ${className ?? ''}`}
          style={style}
          onToggleLine={editing ? undefined : handleToggleLineWithSound}
          onImageClick={editing ? undefined : handleImageClick}
          onCopyText={editing ? undefined : () => void handleCopy()}
          copied={copied}
          copyLabel={t.copyNote}
          copiedLabel={t.copiedNote}
          bodyOverride={editor || undefined}
          overlay={
            <>
              {toolbar}
              {pinBadge}
              {deleteConfirmOverlay}
            </>
          }
        />
      </div>

      {lightboxSrc && (
        <ImageLightbox
          src={lightboxSrc}
          saveLabel={t.exportPng}
          savedLabel={t.exportedPng}
          closeLabel={t.close}
          onClose={() => setLightboxSrc(null)}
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
            <button type="button" role="menuitem" className="context-menu__item" onClick={() => void handleCopy()}>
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
            <div className="context-menu__divider" />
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
