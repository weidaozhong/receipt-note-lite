import { useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  Check,
  Copy,
  CornerUpLeft,
  Download,
  Eye,
  EyeOff,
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
import { ReceiptPaper } from './ReceiptPaper';
import { FormatPicker } from './FormatPicker';
import { AccentOptionIcon } from './ReceiptAccent';

interface ReceiptCardProps {
  receipt: ReceiptItem;
  t: I18nStrings;
  className?: string;
  style?: CSSProperties;
  onToggleLine: (lineIndex: number) => void;
  onTogglePin: () => void;
  onToggleTranslucent: () => void;
  onLoadToPrinter: () => void;
  onArchive: () => void;
  onDelete: () => void;
  onSave: (patch: Pick<ReceiptItem, 'title' | 'content' | 'format' | 'paperColor' | 'accent'>) => void;
}

const PAPER_ORDER: PaperColorId[] = ['thermal', 'vintage', 'blush', 'mint', 'kraft'];

/**
 * 可交互的桌面小票：纯图标悬停工具条 + 右键菜单（含直接删除/半透明/载入重打）+ 双击原位编辑
 */
export function ReceiptCard({
  receipt,
  t,
  className,
  style,
  onToggleLine,
  onTogglePin,
  onToggleTranslucent,
  onLoadToPrinter,
  onArchive,
  onDelete,
  onSave,
}: ReceiptCardProps) {
  const [draft, setDraft] = useState<{
    title: string;
    content: string;
    format: ListFormatId;
    paperColor: PaperColorId;
    accent: AccentStyleId;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [exported, setExported] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const copyTimerRef = useRef<number>(0);
  const exportTimerRef = useRef<number>(0);
  const editing = draft !== null;

  useEffect(
    () => () => {
      window.clearTimeout(copyTimerRef.current);
      window.clearTimeout(exportTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => {
      setContextMenu(null);
      setConfirmDelete(false);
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

  const startEdit = () => {
    setContextMenu(null);
    setConfirmDelete(false);
    setDraft({
      title: receipt.title,
      content: receipt.content,
      format: receipt.format,
      paperColor: receipt.paperColor,
      accent: receipt.accent,
    });
  };

  const commitEdit = () => {
    if (!draft) return;
    const content = draft.content.replace(/\s+$/, '');
    if (!content.trim()) return;
    onSave({ ...draft, title: draft.title.trim(), content });
    setDraft(null);
  };

  const handleCopy = async () => {
    setContextMenu(null);
    const plain = [receipt.title.trim(), receipt.content].filter(Boolean).join('\n');
    try {
      await navigator.clipboard.writeText(plain);
      setCopied(true);
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // 剪贴板权限受限时静默忽略
    }
  };

  const handleExportPng = () => {
    setContextMenu(null);
    exportReceiptAsPng(receipt);
    setExported(true);
    window.clearTimeout(exportTimerRef.current);
    exportTimerRef.current = window.setTimeout(() => setExported(false), 1400);
  };

  const handleContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (editing) return;
    event.preventDefault();
    event.stopPropagation();
    setConfirmDelete(false);
    const menuW = 166;
    const menuH = 264;
    const x = Math.min(window.innerWidth - menuW - 8, Math.max(8, event.clientX));
    const y = Math.min(window.innerHeight - menuH - 8, Math.max(8, event.clientY));
    setContextMenu({ x, y });
  };

  const toolbar = !editing && (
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
        onClick={handleExportPng}
        title={exported ? t.exportedPng : t.exportPng}
        aria-label={exported ? t.exportedPng : t.exportPng}
      >
        {exported ? <Check size={13} strokeWidth={2.4} /> : <Download size={13} strokeWidth={2} />}
      </button>
      <button
        type="button"
        className={`receipt-toolbar__btn ${receipt.pinned ? 'is-active' : ''}`}
        onClick={onTogglePin}
        title={receipt.pinned ? t.unpinNote : t.pinNote}
        aria-label={receipt.pinned ? t.unpinNote : t.pinNote}
      >
        {receipt.pinned ? <PinOff size={13} strokeWidth={2} /> : <Pin size={13} strokeWidth={2} />}
      </button>
      <button type="button" className="receipt-toolbar__btn" onClick={startEdit} title={t.edit} aria-label={t.edit}>
        <PencilLine size={13} strokeWidth={2} />
      </button>
      <button type="button" className="receipt-toolbar__btn" onClick={onArchive} title={t.archiveNote} aria-label={t.archiveNote}>
        <Archive size={13} strokeWidth={2} />
      </button>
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
        className="receipt-editor__content"
        value={draft.content}
        maxLength={2000}
        rows={Math.min(10, Math.max(4, draft.content.split('\n').length + 1))}
        autoFocus
        onChange={(event) => setDraft({ ...draft, content: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            commitEdit();
          }
          if (event.key === 'Escape') setDraft(null);
        }}
      />
      <FormatPicker value={draft.format} t={t} compact onChange={(format) => setDraft({ ...draft, format })} />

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
              onClick={() => setDraft({ ...draft, paperColor: id })}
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
              onClick={() => setDraft({ ...draft, accent: id })}
            >
              <AccentOptionIcon accent={id} />
            </button>
          ))}
        </div>
      </div>

      {/* 取消与保存使用纯图标紧凑键，窄 58mm 小票内不拥挤 */}
      <div className="receipt-editor__actions">
        <button type="button" className="mini-btn mini-btn--icon" onClick={() => setDraft(null)} title={t.cancel} aria-label={t.cancel}>
          <X size={14} strokeWidth={2.2} />
        </button>
        <button
          type="button"
          className="mini-btn mini-btn--icon mini-btn--primary"
          onClick={commitEdit}
          disabled={!draft.content.trim()}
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
          onToggleLine={editing ? undefined : onToggleLine}
          bodyOverride={editor || undefined}
          overlay={
            <>
              {toolbar}
              {pinBadge}
            </>
          }
        />
      </div>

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
                onLoadToPrinter();
              }}
            >
              <CornerUpLeft size={13} strokeWidth={2} />
              <span>{t.loadToPrinter}</span>
            </button>
            <button type="button" role="menuitem" className="context-menu__item" onClick={() => void handleCopy()}>
              <Copy size={13} strokeWidth={2} />
              <span>{t.copyNote}</span>
            </button>
            <button type="button" role="menuitem" className="context-menu__item" onClick={handleExportPng}>
              <Download size={13} strokeWidth={2} />
              <span>{t.exportPng}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="context-menu__item"
              onClick={() => {
                setContextMenu(null);
                onTogglePin();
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
                onToggleTranslucent();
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
                onArchive();
              }}
            >
              <Archive size={13} strokeWidth={2} />
              <span>{t.archiveNote}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className={`context-menu__item context-menu__item--danger ${confirmDelete ? 'is-confirming' : ''}`}
              onClick={() => {
                if (confirmDelete) {
                  setContextMenu(null);
                  setConfirmDelete(false);
                  onDelete();
                } else {
                  setConfirmDelete(true);
                }
              }}
            >
              <Trash2 size={13} strokeWidth={2} />
              <span>{confirmDelete ? t.confirmDelete : t.deleteNote}</span>
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}
