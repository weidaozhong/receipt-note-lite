import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  CornerUpLeft,
  GripVertical,
  HelpCircle,
  Image as ImageIcon,
  ImagePlus,
  Layers,
  Minus,
  Pin,
  PinOff,
  Printer as PrinterIcon,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AppSettings, ListFormatId, ReceiptBlock, ReceiptItem } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import { FONT_FAMILY_CSS, PAPER_THEMES, PRINTER_THEMES, TEXT_SIZE_PX } from '../constants/themes';
import { blocksToImages, hasBlockContent } from '../utils/blocks';
import {
  formatReceiptDateTime,
  formatReceiptShortDateTime,
  formatSerialNumber,
  generateBarcodeBars,
  parseReceiptLines,
} from '../utils/format';
import { MAX_RECEIPT_IMAGES } from '../utils/image-attach';
import { formatShortcutDisplay, matchesShortcut } from '../utils/shortcuts';
import { useListReorder } from '../hooks/use-list-reorder';
import { FormatPicker } from './FormatPicker';
import { CutterBar } from './CutterBar';
import { AccentOptionIcon, ReceiptAccent } from './ReceiptAccent';
import { RichReceiptEditor, type RichReceiptEditorHandle } from './RichReceiptEditor';

export type PrinterTab = 'new' | 'open';
export type PrintPhase = 'idle' | 'feeding' | 'ready' | 'handoff';

interface PrinterProps {
  t: I18nStrings;
  settings: AppSettings;
  nextSerial: number;
  phase: PrintPhase;
  sideFeedActive?: boolean;
  activeTab: PrinterTab;
  title: string;
  blocks: ReceiptBlock[];
  canUndoClear: boolean;
  format: ListFormatId;
  activeReceipts: ReceiptItem[];
  archivedReceipts: ReceiptItem[];
  settingsOpen: boolean;
  tipsOpen: boolean;
  hasUpdate: boolean;
  showWindowControls: boolean;
  editorRef: RefObject<RichReceiptEditorHandle | null>;
  onTabChange: (tab: PrinterTab) => void;
  onTitleChange: (value: string) => void;
  onBlocksChange: (blocks: ReceiptBlock[]) => void;
  onInsertImages: (files: FileList | File[], anchor?: { blockId: string | null; offset: number | null }) => void;
  onClearDraft: () => void;
  onUndoClearDraft: () => void;
  onFormatChange: (format: ListFormatId) => void;
  onFormatButtonClick?: () => void;
  onExpandedChange?: (expanded: boolean) => void;
  onPrint: () => void;
  onTear: () => void;
  onRetract: () => void;
  onToggleSettings: () => void;
  onToggleTips: () => void;
  onToggleStack: () => void;
  onToggleSound: () => void;
  onTogglePin: () => void;
  onMinimize: () => void;
  onCloseWindow: () => void;
  onFocusReceipt: (id: string) => void;
  onLoadReceipt: (receipt: ReceiptItem) => void;
  onArchiveReceipt: (id: string) => void;
  onRestoreReceipt: (id: string) => void;
  onToggleArchivePin: (id: string) => Promise<'pinned' | 'unpinned' | 'limit'>;
  onReorderReceipts: (scope: 'active' | 'archived', orderedIds: string[]) => void;
  onReorderTick?: () => void;
  onDeleteReceipt: (id: string) => void;
  onClearArchived: () => void;
  onBrandPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onBrandPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onBrandPointerUp: () => void;
}

const WELL_WIDTH_RATIO = {
  narrow: '82%',
  standard: '91%',
  wide: '100%',
} as const;

const WIDTH_MODEL_CODE = {
  narrow: 'MINI-58',
  standard: 'MINI-68',
  wide: 'MINI-80',
} as const;

const DEFAULT_EDITOR_H = 104;
const OPEN_PANE_OFFSET = 148;

/**
 * 复古热敏打印机机身：整机全区域可长按拖拽移动 + 真视觉富文本混排 + 光标处任意插图 + 归档置顶
 */
export function Printer(props: PrinterProps) {
  const {
    t,
    settings,
    nextSerial,
    phase,
    sideFeedActive,
    activeTab,
    title,
    blocks,
    canUndoClear,
    format,
    activeReceipts,
    archivedReceipts,
    settingsOpen,
    tipsOpen,
    editorRef,
    onExpandedChange,
  } = props;

  const theme = PRINTER_THEMES[settings.printerColor] ?? PRINTER_THEMES.cream;
  const paper = PAPER_THEMES[settings.paperColor] ?? PAPER_THEMES.thermal;
  const imageCount = useMemo(() => blocksToImages(blocks).length, [blocks]);
  const canPrint = hasBlockContent(blocks) && phase !== 'feeding' && phase !== 'handoff';
  const hasDraft = title.length > 0 || hasBlockContent(blocks);

  const printerRef = useRef<HTMLElement | null>(null);
  const bayRef = useRef<HTMLDivElement | null>(null);
  const editorRowRef = useRef<HTMLDivElement | null>(null);
  const openPaneRef = useRef<HTMLDivElement | null>(null);
  const openScrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pinLimitTimerRef = useRef<number>(0);
  const resizeDragRef = useRef<{
    axis: 'x' | 'y' | 'xy';
    startX: number;
    startY: number;
    startW: number;
    startH: number;
    currentW: number;
    currentH: number;
  } | null>(null);

  const [customPrinterWidth, setCustomPrinterWidth] = useState<number | null>(null);
  const [customEditorHeight, setCustomEditorHeight] = useState<number | null>(null);
  const [resizingAxis, setResizingAxis] = useState<'x' | 'y' | 'xy' | null>(null);
  const [dragOverImage, setDragOverImage] = useState(false);
  const [archivePinLimitTip, setArchivePinLimitTip] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<
    { kind: 'single'; id: string; label: string } | { kind: 'clear-archived' } | null
  >(null);
  const [openQuery, setOpenQuery] = useState('');

  useEffect(() => () => window.clearTimeout(pinLimitTimerRef.current), []);

  useEffect(() => {
    onExpandedChange?.(customEditorHeight !== null && customEditorHeight > 140);
  }, [customEditorHeight, onExpandedChange]);

  const applyLiveSize = (width: number | null, height: number | null) => {
    const column = printerRef.current?.parentElement;
    if (column) {
      if (width !== null) column.style.setProperty('--printer-w', `${width}px`);
      else column.style.removeProperty('--printer-w');
    }
    if (bayRef.current) {
      if (height !== null) bayRef.current.style.setProperty('--well-editor-h', `${height}px`);
      else bayRef.current.style.removeProperty('--well-editor-h');
    }
    if (printerRef.current) {
      if (height !== null) {
        printerRef.current.style.setProperty('--open-pane-h', `${Math.max(226, height + OPEN_PANE_OFFSET)}px`);
      } else {
        printerRef.current.style.removeProperty('--open-pane-h');
      }
    }
  };

  const resetCustomSize = () => {
    setCustomPrinterWidth(null);
    setCustomEditorHeight(null);
    applyLiveSize(null, null);
  };

  const handleBlankDoubleClick = (event: ReactMouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest('button, input, textarea, [role="tab"]')) return;
    if (customPrinterWidth !== null || customEditorHeight !== null) {
      resetCustomSize();
    }
  };

  const startResize = (axis: 'x' | 'y' | 'xy') => (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 合成事件或已释放指针时忽略捕获异常
    }
    const effectiveZoom = Math.max(0.5, settings.scale * 0.9);
    const currentW =
      customPrinterWidth ?? Math.round((printerRef.current?.getBoundingClientRect().width ?? 336 * effectiveZoom) / effectiveZoom);
    const measuredH =
      activeTab === 'new'
        ? Math.round((editorRowRef.current?.getBoundingClientRect().height ?? DEFAULT_EDITOR_H * effectiveZoom) / effectiveZoom)
        : Math.max(
            DEFAULT_EDITOR_H,
            Math.round((openPaneRef.current?.getBoundingClientRect().height ?? 240 * effectiveZoom) / effectiveZoom - OPEN_PANE_OFFSET),
          );
    const currentH = customEditorHeight ?? measuredH;
    resizeDragRef.current = {
      axis,
      startX: event.clientX,
      startY: event.clientY,
      startW: currentW,
      startH: currentH,
      currentW,
      currentH,
    };
    setResizingAxis(axis);
  };

  const handleResizeMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current;
    if (!drag) return;
    const effectiveZoom = Math.max(0.5, settings.scale * 0.9);
    const availW = window.screen?.availWidth || window.innerWidth;
    const availH = window.screen?.availHeight || window.innerHeight;
    const maxW = Math.min(580, Math.max(420, availW - 120));
    const maxH = Math.min(460, Math.max(240, availH - 260));

    if (drag.axis === 'x' || drag.axis === 'xy') {
      drag.currentW = Math.round(
        Math.min(maxW, Math.max(336, drag.startW + (event.clientX - drag.startX) / effectiveZoom)),
      );
    }
    if (drag.axis === 'y' || drag.axis === 'xy') {
      drag.currentH = Math.round(
        Math.min(maxH, Math.max(96, drag.startH + (event.clientY - drag.startY) / effectiveZoom)),
      );
    }
    applyLiveSize(
      drag.axis === 'y' ? customPrinterWidth : drag.currentW,
      drag.axis === 'x' ? customEditorHeight : drag.currentH,
    );
  };

  const handleResizeUp = () => {
    const drag = resizeDragRef.current;
    resizeDragRef.current = null;
    setResizingAxis(null);
    if (!drag) return;

    const nextW = drag.axis === 'y' ? customPrinterWidth : drag.currentW <= 346 ? null : drag.currentW;
    const nextH = drag.axis === 'x' ? customEditorHeight : drag.currentH <= 112 ? null : drag.currentH;
    setCustomPrinterWidth(nextW);
    setCustomEditorHeight(nextH);
    applyLiveSize(nextW, nextH);
  };

  const handleWellDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    const hasFile = Array.from(event.dataTransfer.types).includes('Files');
    if (!hasFile) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    if (!dragOverImage) setDragOverImage(true);
  };

  const handleWellDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    setDragOverImage(false);
    if (!event.dataTransfer.files || event.dataTransfer.files.length === 0) return;
    const imageFiles = Array.from(event.dataTransfer.files).filter((file) => file.type.startsWith('image/'));
    if (imageFiles.length === 0) return;
    event.preventDefault();
    props.onInsertImages(imageFiles, editorRef.current?.getCursorAnchor());
  };

  const wellSerial = phase === 'idle' ? nextSerial : nextSerial + 1;
  const previewBars = useMemo(() => generateBarcodeBars(wellSerial, 37), [wellSerial]);
  const liveDateLabel = useMemo(() => formatReceiptDateTime(Date.now()), [wellSerial, settings.showDateTime]);
  const hasSticker = settings.accent.startsWith('sticker-');

  const statusSummary = useMemo(() => {
    const textBlocks = blocks.filter((b): b is Extract<ReceiptBlock, { type: 'text' }> => b.type === 'text');
    const cleanChars = (title + textBlocks.map((b) => b.text).join('')).replace(/\s/g, '').length;
    const imgPart = imageCount > 0 ? `${imageCount} 图` : '';
    if (cleanChars === 0 && !imgPart) return t.charEmpty;
    const nonEmptyLines = textBlocks.filter((b) => b.text.trim().length > 0).length;
    const parts: string[] = [];
    if (cleanChars > 0) {
      parts.push(`${cleanChars} ${t.charUnit}`);
      if (nonEmptyLines > 1) parts.push(`${nonEmptyLines} ${t.lineUnit}`);
    }
    if (imgPart) parts.push(imgPart);
    return parts.join(' · ');
  }, [blocks, imageCount, t.charEmpty, t.charUnit, t.lineUnit, title]);

  const totalCount = activeReceipts.length + archivedReceipts.length;
  const closeTooltip =
    settings.closeAction === 'exit'
      ? t.exitApp
      : settings.shortcuts.togglePrinter
        ? `${t.hideToTray}（${formatShortcutDisplay(settings.shortcuts.togglePrinter)}）`
        : t.hideToTray;

  const ledState = phase === 'feeding' ? 'is-busy' : phase === 'ready' ? 'is-ready' : '';

  const sortedActive = useMemo(
    () =>
      [...activeReceipts].sort((a, b) => {
        const aHas = typeof a.activeOrder === 'number';
        const bHas = typeof b.activeOrder === 'number';
        if (aHas && bHas && a.activeOrder !== b.activeOrder) return a.activeOrder! - b.activeOrder!;
        if (aHas !== bHas) return aHas ? 1 : -1;
        return b.updatedAt - a.updatedAt;
      }),
    [activeReceipts],
  );
  const sortedArchived = useMemo(
    () =>
      [...archivedReceipts].sort((a, b) => {
        const pinDiff = (b.archivePinned ? 1 : 0) - (a.archivePinned ? 1 : 0);
        if (pinDiff !== 0) return pinDiff;
        const aHas = typeof a.archiveOrder === 'number';
        const bHas = typeof b.archiveOrder === 'number';
        if (aHas && bHas && a.archiveOrder !== b.archiveOrder) return a.archiveOrder! - b.archiveOrder!;
        if (aHas !== bHas) return aHas ? 1 : -1;
        if (a.archivePinned && b.archivePinned) {
          return (b.archivePinnedAt ?? 0) - (a.archivePinnedAt ?? 0);
        }
        return b.updatedAt - a.updatedAt;
      }),
    [archivedReceipts],
  );
  const normalizedQuery = openQuery.trim().toLowerCase();
  const canReorder = !normalizedQuery;
  const filteredActive = useMemo(
    () =>
      normalizedQuery
        ? sortedActive.filter(
            (item) =>
              item.title.toLowerCase().includes(normalizedQuery) || item.content.toLowerCase().includes(normalizedQuery),
          )
        : sortedActive,
    [normalizedQuery, sortedActive],
  );
  const filteredArchived = useMemo(
    () =>
      normalizedQuery
        ? sortedArchived.filter(
            (item) =>
              item.title.toLowerCase().includes(normalizedQuery) || item.content.toLowerCase().includes(normalizedQuery),
          )
        : sortedArchived,
    [normalizedQuery, sortedArchived],
  );
  const activeIds = useMemo(() => filteredActive.map((item) => item.id), [filteredActive]);
  const pinnedArchivedIds = useMemo(
    () => filteredArchived.filter((item) => item.archivePinned).map((item) => item.id),
    [filteredArchived],
  );
  const unpinnedArchivedIds = useMemo(
    () => filteredArchived.filter((item) => !item.archivePinned).map((item) => item.id),
    [filteredArchived],
  );
  const reorder = useListReorder({
    enabled: canReorder,
    scrollContainerRef: openScrollRef,
    onStepChange: props.onReorderTick,
    onCommit: (group, orderedIds) => {
      props.onReorderReceipts(group === 'active' ? 'active' : 'archived', orderedIds);
    },
  });
  const showOpenSearch = totalCount >= 4 || normalizedQuery.length > 0;
  const hasArchivePinBoundary = pinnedArchivedIds.length > 0 && unpinnedArchivedIds.length > 0;

  // 根据「打开」页签实际可见条目数自动紧凑适配高度（按整行对齐、贴合底边不留多余空白），手动拖拽仍可随时覆盖
  const autoOpenPaneHeight = useMemo(() => {
    if (totalCount === 0) return 168;
    const visibleCount = filteredActive.length + filteredArchived.length;
    if (visibleCount === 0) return 168;
    const groupCount = (filteredActive.length > 0 ? 1 : 0) + (filteredArchived.length > 0 ? 1 : 0);
    const effectiveZoom = Math.max(0.5, settings.scale * 0.9);
    const availH = typeof window !== 'undefined' ? window.screen?.availHeight || window.innerHeight || 900 : 900;
    const rowH = 42;
    const rowGap = 5;
    const rowStep = rowH + rowGap;
    const chromeH =
      16 + // .printer__open-pane 上下内边距 (8 + 8)
      (showOpenSearch ? 35 : 0) + // 搜索框高度 (28) + 7px 间距
      5 + // .open-scroll 上下微内边距 (1 + 4)
      groupCount * 25 + // 每个分组标题行
      (groupCount > 1 ? 10 : 0) + // 分组间距
      (hasArchivePinBoundary ? 11 : 0) + // 置顶区与普通区之间的虚线分隔呼吸间距
      (pendingDelete ? 46 : 0);
    const maxAllowed = Math.max(360, Math.min(640, Math.round((availH * 0.72) / effectiveZoom)));
    const maxFitRows = Math.max(5, Math.floor((maxAllowed - chromeH + rowGap) / rowStep));
    const shownRows = Math.min(visibleCount, maxFitRows);
    const rowsHeight = shownRows * rowH + Math.max(0, shownRows - 1) * rowGap;
    return Math.max(116, chromeH + rowsHeight);
  }, [
    filteredActive.length,
    filteredArchived.length,
    hasArchivePinBoundary,
    pendingDelete,
    settings.scale,
    showOpenSearch,
    totalCount,
  ]);

  const resolvedOpenPaneHeight =
    customEditorHeight !== null ? Math.max(226, customEditorHeight + OPEN_PANE_OFFSET) : autoOpenPaneHeight;

  const shellStyle = {
    '--shell': theme.shell,
    '--shell-light': theme.shellLight,
    '--shell-dark': theme.shellDark,
    '--bezel': theme.bezel,
    '--accent': theme.accentButton,
    '--accent-hover': theme.accentButtonHover,
    '--shell-text': theme.text,
    '--shell-subtext': theme.subtext,
    '--led': theme.led,
    '--well-bg': paper.bg,
    '--well-ink': paper.ink,
    '--well-muted': paper.inkMuted,
    '--well-divider': paper.divider,
    '--well-font': FONT_FAMILY_CSS[settings.fontFamily] ?? FONT_FAMILY_CSS.mono,
    '--well-size': `${TEXT_SIZE_PX[settings.textSize] ?? 15.5}px`,
    '--well-sheet-width': WELL_WIDTH_RATIO[settings.receiptWidth] ?? '91%',
    '--open-pane-h': `${resolvedOpenPaneHeight}px`,
  } as CSSProperties;

  const handleToggleArchivePinClick = async (id: string) => {
    const result = await props.onToggleArchivePin(id);
    if (result === 'limit') {
      setArchivePinLimitTip(true);
      window.clearTimeout(pinLimitTimerRef.current);
      pinLimitTimerRef.current = window.setTimeout(() => setArchivePinLimitTip(false), 2400);
    }
  };

  return (
    <section
      ref={printerRef}
      className={`printer printer--${settings.printerColor} ${resizingAxis ? 'is-resizing' : ''}`}
      style={shellStyle}
      aria-label={t.appName}
      onPointerDown={props.onBrandPointerDown}
      onPointerMove={props.onBrandPointerMove}
      onPointerUp={props.onBrandPointerUp}
    >
      <header className="printer__top" onDoubleClick={handleBlankDoubleClick}>
        <div className="printer__nav" role="tablist">
          <span className={`printer__led ${ledState}`} aria-hidden="true" />
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'new'}
            className={`printer__tab ${activeTab === 'new' ? 'is-active' : ''}`}
            onClick={() => props.onTabChange('new')}
          >
            {t.tabNew}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'open'}
            className={`printer__tab ${activeTab === 'open' ? 'is-active' : ''}`}
            onClick={() => props.onTabChange('open')}
          >
            <span>{t.tabOpen}</span>
            {totalCount > 0 && <span className="printer__tab-count">{totalCount > 99 ? '99' : totalCount}</span>}
          </button>
        </div>

        <div className="printer__tools">
          <button
            type="button"
            className={`tool-btn ${settingsOpen ? 'is-active' : ''}`}
            onClick={props.onToggleSettings}
            title={t.settingsButton}
            aria-label={t.settingsButton}
            aria-pressed={settingsOpen}
          >
            <SlidersHorizontal size={14} strokeWidth={1.9} />
            {props.hasUpdate && <span className="tool-btn__dot" aria-hidden="true" />}
          </button>
          <button
            type="button"
            className={`tool-btn ${settings.stackedMode ? 'is-active' : ''}`}
            disabled={!settings.stackedMode && activeReceipts.length < 2}
            onClick={props.onToggleStack}
            title={
              activeReceipts.length === 0
                ? t.noActiveNotes
                : !settings.stackedMode && activeReceipts.length < 2
                  ? t.stackNeedMore
                  : settings.stackedMode
                    ? t.unstackToggle
                    : t.stackToggle
            }
            aria-label={
              activeReceipts.length === 0
                ? t.noActiveNotes
                : !settings.stackedMode && activeReceipts.length < 2
                  ? t.stackNeedMore
                  : settings.stackedMode
                    ? t.unstackToggle
                    : t.stackToggle
            }
            aria-pressed={settings.stackedMode}
          >
            <Layers size={14} strokeWidth={1.9} />
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={props.onToggleSound}
            title={settings.soundEnabled ? t.soundOn : t.soundOff}
            aria-label={settings.soundEnabled ? t.soundOn : t.soundOff}
            aria-pressed={settings.soundEnabled}
          >
            {settings.soundEnabled ? <Volume2 size={14} strokeWidth={1.9} /> : <VolumeX size={14} strokeWidth={1.9} />}
          </button>
          <button
            type="button"
            className={`tool-btn ${settings.printerPinned ? 'is-active' : ''}`}
            onClick={props.onTogglePin}
            title={t.pinPrinter}
            aria-label={t.pinPrinter}
            aria-pressed={settings.printerPinned}
          >
            {settings.printerPinned ? <Pin size={14} strokeWidth={1.9} /> : <PinOff size={14} strokeWidth={1.9} />}
          </button>

          <span className="printer__tool-sep" aria-hidden="true" />
          <button
            type="button"
            className="tool-btn"
            onClick={props.onMinimize}
            title={t.minimizeToTaskbar}
            aria-label={t.minimizeToTaskbar}
          >
            <Minus size={14} strokeWidth={2.2} />
          </button>
          <button
            type="button"
            className="tool-btn tool-btn--close"
            onClick={props.onCloseWindow}
            title={closeTooltip}
            aria-label={closeTooltip}
          >
            <X size={14} strokeWidth={2.2} />
          </button>
        </div>
      </header>

      {activeTab === 'new' ? (
        <>
          <div
            ref={bayRef}
            className={`printer__bay ${customEditorHeight !== null || resizingAxis === 'y' || resizingAxis === 'xy' ? 'is-resized' : ''}`}
            style={customEditorHeight !== null ? ({ '--well-editor-h': `${customEditorHeight}px` } as CSSProperties) : undefined}
          >
            <div
              className={`printer__well ${hasSticker ? 'has-sticker' : ''} ${dragOverImage ? 'is-drop-target' : ''}`}
              onDragOver={handleWellDragOver}
              onDragLeave={() => setDragOverImage(false)}
              onDrop={handleWellDrop}
            >
              <ReceiptAccent accent={settings.accent} compact />

              {settings.showDateTime && (
                <div className="printer__well-meta">
                  <span>{formatSerialNumber(wellSerial)}</span>
                  <span>{liveDateLabel}</span>
                </div>
              )}

              <input
                className="printer__title-input"
                value={title}
                maxLength={60}
                placeholder={t.titlePlaceholder}
                aria-label={t.titlePlaceholder}
                onChange={(event) => props.onTitleChange(event.target.value)}
                onKeyDown={(event) => {
                  if (matchesShortcut(event.nativeEvent, settings.shortcuts.printOrTear)) {
                    event.preventDefault();
                    if (canPrint) props.onPrint();
                    return;
                  }
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    editorRef.current?.focus('start');
                  }
                }}
              />

              <div ref={editorRowRef} className="printer__editor-row">
                <RichReceiptEditor
                  ref={editorRef}
                  blocks={blocks}
                  placeholder={t.contentPlaceholder}
                  removeImageLabel={t.removeImage}
                  moveUpLabel={t.moveImageUp}
                  moveDownLabel={t.moveImageDown}
                  onChange={props.onBlocksChange}
                  onActiveFormatChange={props.onFormatChange}
                  onPasteImages={(files, anchor) => props.onInsertImages(files, anchor)}
                  onShortcutKeyDown={(event) => {
                    if (matchesShortcut(event.nativeEvent, settings.shortcuts.printOrTear)) {
                      event.preventDefault();
                      if (canPrint) props.onPrint();
                      else if (phase === 'ready') props.onTear();
                      return true;
                    }
                    return false;
                  }}
                />
              </div>

              {dragOverImage && <div className="well-drop-hint">{t.imageDropHint}</div>}

              {settings.showBarcode && (
                <div className="printer__well-barcode" aria-hidden="true">
                  <svg viewBox="0 0 176 16" preserveAspectRatio="none">
                    {previewBars.map((bar, index) => (
                      <rect key={index} x={bar.x} y={0} width={bar.width} height={16} />
                    ))}
                  </svg>
                </div>
              )}
            </div>
          </div>

          <div
            className={`printer__resizer ${resizingAxis === 'y' ? 'is-dragging' : ''} ${customEditorHeight !== null ? 'is-expanded' : ''}`}
            role="separator"
            aria-orientation="horizontal"
            aria-label={t.resizeEditorHint}
            title={t.resizeEditorHint}
            data-no-drag=""
            onPointerDown={startResize('y')}
            onPointerMove={handleResizeMove}
            onPointerUp={handleResizeUp}
            onPointerCancel={handleResizeUp}
            onDoubleClick={resetCustomSize}
          >
            <span className="printer__resizer-bar" aria-hidden="true" />
          </div>

          <div className="printer__formats">
            <div className="printer__format-bar">
              <div className="printer__format-main">
                <FormatPicker
                  value={format}
                  t={t}
                  onChange={(nextFormat) => {
                    props.onFormatButtonClick?.();
                    editorRef.current?.applyFormat(nextFormat);
                  }}
                />
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(event) => {
                  if (event.target.files && event.target.files.length > 0) {
                    props.onInsertImages(event.target.files, editorRef.current?.getCursorAnchor());
                  }
                  event.target.value = '';
                }}
              />
              <button
                type="button"
                className={`well-img-btn ${imageCount > 0 ? 'has-images' : ''}`}
                disabled={imageCount >= MAX_RECEIPT_IMAGES}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => fileInputRef.current?.click()}
                title={imageCount >= MAX_RECEIPT_IMAGES ? t.imageLimitHint : t.addImage}
                aria-label={t.addImage}
              >
                <ImagePlus size={14} strokeWidth={1.9} />
                {imageCount > 0 && <span className="well-img-btn__count">{imageCount}</span>}
              </button>
            </div>
          </div>

          <div className="printer__deck" onDoubleClick={handleBlankDoubleClick}>
            <div className="printer__deck-info">
              {phase === 'ready' && !sideFeedActive ? (
                <button
                  type="button"
                  className="clear-draft-btn clear-draft-btn--retract"
                  onClick={props.onRetract}
                  title={t.retractPaper}
                >
                  <RotateCcw size={12.5} strokeWidth={2.1} aria-hidden="true" />
                  <span>{t.retractPaper}</span>
                </button>
              ) : (
                <span className="printer__status">
                  {phase === 'ready' && sideFeedActive ? t.sideFeedReady : statusSummary}
                </span>
              )}
              <button
                type="button"
                className={`tips-trigger-btn ${tipsOpen ? 'is-active' : ''}`}
                onClick={props.onToggleTips}
                title={t.tipsButton}
                aria-label={t.tipsButton}
                aria-pressed={tipsOpen}
              >
                <HelpCircle size={13.5} strokeWidth={2} />
              </button>
            </div>

            <div className="printer__deck-actions">
              {hasDraft ? (
                <button type="button" className="clear-draft-btn" onClick={props.onClearDraft}>
                  {t.clearDraft}
                </button>
              ) : canUndoClear ? (
                <button type="button" className="clear-draft-btn clear-draft-btn--undo" onClick={props.onUndoClearDraft}>
                  <Undo2 size={12} strokeWidth={2.2} aria-hidden="true" />
                  <span>{t.undoClear}</span>
                </button>
              ) : null}
              <button
                type="button"
                className={`print-btn ${phase === 'feeding' ? 'is-busy' : ''}`}
                onClick={props.onPrint}
                disabled={!canPrint}
                title={
                  settings.shortcuts.printOrTear
                    ? `${t.printButton}（${formatShortcutDisplay(settings.shortcuts.printOrTear)}）`
                    : t.printButton
                }
              >
                <PrinterIcon size={14} strokeWidth={2.2} aria-hidden="true" />
                <span>{phase === 'feeding' ? t.printing : t.printButton}</span>
              </button>
            </div>
          </div>
        </>
      ) : (
        <>
          <div ref={openPaneRef} className="printer__open-pane">
            {totalCount === 0 ? (
              <div className="open-empty">
                <p>{t.openEmpty}</p>
                <button type="button" className="open-empty__btn" onClick={() => props.onTabChange('new')}>
                  {t.openGoNew}
                </button>
              </div>
            ) : (
              <>
                {showOpenSearch && (
                  <div className="open-search">
                    <Search size={12} strokeWidth={2} className="open-search__icon" aria-hidden="true" />
                    <input
                      className="open-search__input"
                      value={openQuery}
                      placeholder={t.openSearchPlaceholder}
                      onChange={(event) => setOpenQuery(event.target.value)}
                    />
                    {openQuery && (
                      <button
                        type="button"
                        className="open-search__clear"
                        onClick={() => setOpenQuery('')}
                        aria-label={t.clearDraft}
                      >
                        <X size={11} strokeWidth={2.2} />
                      </button>
                    )}
                  </div>
                )}
                {filteredActive.length === 0 && filteredArchived.length === 0 ? (
                  <div className="open-empty">
                    <p>{t.openNoMatch}</p>
                  </div>
                ) : (
                  <div ref={openScrollRef} className="open-scroll">
                    {filteredActive.length > 0 && (
                      <div className="open-group">
                        <div className="open-group__head">
                          <span>{t.openActiveGroup}</span>
                          <span>{filteredActive.length}</span>
                        </div>
                        <ul
                          className={`open-list ${reorder.activeReorder?.group === 'active' ? 'is-reordering' : ''}`}
                          data-no-drag=""
                        >
                          {filteredActive.map((item, idx) => {
                            const firstLine = parseReceiptLines(item.content, item.format).find((l) => l.text.trim())?.text ?? '';
                            const itemPaper = PAPER_THEMES[item.paperColor] ?? PAPER_THEMES.thermal;
                            const hasAccent = item.accent !== 'none';
                            const imgCount = item.images?.length ?? 0;
                            const isDraggable = canReorder && activeIds.length > 1;
                            const isDragging = reorder.activeReorder?.draggingId === item.id;
                            return (
                              <li
                                key={item.id}
                                data-reorder-group="active"
                                className={`open-item ${isDraggable ? 'is-draggable' : ''} ${isDragging ? 'is-dragging' : ''}`}
                                style={reorder.getItemStyle('active', item.id, idx)}
                                onPointerDown={reorder.startItemPointerDown('active', item.id, activeIds)}
                              >
                                {isDraggable && (
                                  <span className="open-item__grip" title={t.dragReorderHint} aria-hidden="true">
                                    <GripVertical size={12} strokeWidth={2} />
                                  </span>
                                )}
                                <span className="archive-item__paper" style={{ background: itemPaper.bg }} aria-hidden="true" />
                                <button
                                  type="button"
                                  className="open-item__body"
                                  onClick={() => {
                                    if (reorder.shouldSuppressClick()) return;
                                    props.onFocusReceipt(item.id);
                                  }}
                                  title={t.focusNote}
                                >
                                  <div className="open-item__title-row">
                                    {hasAccent && (
                                      <span
                                        className={`open-item__accent accent-chip--${item.accent}`}
                                        title={t.settings.accentNames[item.accent]}
                                      >
                                        <AccentOptionIcon accent={item.accent} />
                                      </span>
                                    )}
                                    <span className="archive-item__title">
                                      {item.title.trim() || firstLine || (imgCount > 0 ? `[图片 ×${imgCount}]` : '—')}
                                    </span>
                                  </div>
                                  <div className="archive-item__meta">
                                    {formatSerialNumber(item.serialNumber)} · {formatReceiptShortDateTime(item.createdAt)}
                                    {imgCount > 0 && (
                                      <span className="open-item__img-tag">
                                        <ImageIcon size={10} strokeWidth={2} />
                                        {imgCount}
                                      </span>
                                    )}
                                  </div>
                                </button>
                                <div className="archive-item__actions">
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    onClick={() => props.onLoadReceipt(item)}
                                    title={t.loadToPrinter}
                                    aria-label={t.loadToPrinter}
                                  >
                                    <CornerUpLeft size={13} strokeWidth={1.9} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    onClick={() => props.onArchiveReceipt(item.id)}
                                    title={t.archiveNote}
                                    aria-label={t.archiveNote}
                                  >
                                    <Archive size={13} strokeWidth={1.9} />
                                  </button>
                                  <button
                                    type="button"
                                    className={`icon-btn icon-btn--danger ${pendingDelete?.kind === 'single' && pendingDelete.id === item.id ? 'is-confirming' : ''}`}
                                    onClick={() =>
                                      setPendingDelete({
                                        kind: 'single',
                                        id: item.id,
                                        label: item.title.trim() || firstLine || formatSerialNumber(item.serialNumber),
                                      })
                                    }
                                    title={t.deleteNote}
                                    aria-label={t.deleteNote}
                                  >
                                    <Trash2 size={13} strokeWidth={1.9} />
                                  </button>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}

                    {filteredArchived.length > 0 && (
                      <div className="open-group">
                        <div className="open-group__head">
                          <span className="open-group__title">
                            {t.openArchivedGroup} ({filteredArchived.length})
                            {archivePinLimitTip && <span className="archive-limit-pill">{t.archivePinLimit}</span>}
                          </span>
                          {!normalizedQuery && sortedArchived.length > 1 && (
                            <button
                              type="button"
                              className={`archive-clear-btn ${pendingDelete?.kind === 'clear-archived' ? 'is-confirming' : ''}`}
                              onClick={() => setPendingDelete({ kind: 'clear-archived' })}
                            >
                              {t.clearArchive}
                            </button>
                          )}
                        </div>
                        <ul
                          className={`open-list ${
                            reorder.activeReorder?.group === 'archived-pinned' ||
                            reorder.activeReorder?.group === 'archived-unpinned'
                              ? 'is-reordering'
                              : ''
                          }`}
                          data-no-drag=""
                        >
                          {filteredArchived.map((item) => {
                            const firstLine = parseReceiptLines(item.content, item.format).find((l) => l.text.trim())?.text ?? '';
                            const itemPaper = PAPER_THEMES[item.paperColor] ?? PAPER_THEMES.thermal;
                            const confirming = pendingDelete?.kind === 'single' && pendingDelete.id === item.id;
                            const hasAccent = item.accent !== 'none';
                            const imgCount = item.images?.length ?? 0;
                            const group = item.archivePinned ? 'archived-pinned' : 'archived-unpinned';
                            const groupIds = item.archivePinned ? pinnedArchivedIds : unpinnedArchivedIds;
                            const indexInGroup = groupIds.indexOf(item.id);
                            const isDraggable = canReorder && groupIds.length > 1;
                            const isDragging = reorder.activeReorder?.draggingId === item.id;
                            const isPinBoundary =
                              Boolean(item.archivePinned) &&
                              unpinnedArchivedIds.length > 0 &&
                              indexInGroup === pinnedArchivedIds.length - 1;
                            return (
                              <li
                                key={item.id}
                                data-reorder-group={group}
                                className={`open-item ${item.archivePinned ? 'is-archive-pinned' : ''} ${
                                  isPinBoundary ? 'is-archive-pin-boundary' : ''
                                } ${isDraggable ? 'is-draggable' : ''} ${isDragging ? 'is-dragging' : ''}`}
                                style={reorder.getItemStyle(group, item.id, indexInGroup)}
                                onPointerDown={reorder.startItemPointerDown(group, item.id, groupIds)}
                                onContextMenu={(event) => {
                                  event.preventDefault();
                                  if (reorder.shouldSuppressClick()) return;
                                  props.onRestoreReceipt(item.id);
                                }}
                              >
                                {isDraggable && (
                                  <span className="open-item__grip" title={t.dragReorderHint} aria-hidden="true">
                                    <GripVertical size={12} strokeWidth={2} />
                                  </span>
                                )}
                                <span className="archive-item__paper" style={{ background: itemPaper.bg }} aria-hidden="true" />
                                <button
                                  type="button"
                                  className="open-item__body"
                                  onClick={() => {
                                    if (reorder.shouldSuppressClick()) return;
                                    props.onRestoreReceipt(item.id);
                                  }}
                                  title={t.openArchivedHint}
                                >
                                  <div className="open-item__title-row">
                                    {hasAccent && (
                                      <span
                                        className={`open-item__accent accent-chip--${item.accent}`}
                                        title={t.settings.accentNames[item.accent]}
                                      >
                                        <AccentOptionIcon accent={item.accent} />
                                      </span>
                                    )}
                                    <span className="archive-item__title">
                                      {item.title.trim() || firstLine || (imgCount > 0 ? `[图片 ×${imgCount}]` : '—')}
                                    </span>
                                  </div>
                                  <div className="archive-item__meta">
                                    {formatSerialNumber(item.serialNumber)} · {formatReceiptShortDateTime(item.createdAt)}
                                    {imgCount > 0 && (
                                      <span className="open-item__img-tag">
                                        <ImageIcon size={10} strokeWidth={2} />
                                        {imgCount}
                                      </span>
                                    )}
                                  </div>
                                </button>
                                <div className="archive-item__actions">
                                  <button
                                    type="button"
                                    className={`icon-btn ${item.archivePinned ? 'is-pinned' : ''}`}
                                    onClick={() => void handleToggleArchivePinClick(item.id)}
                                    title={item.archivePinned ? t.unpinArchive : t.pinArchive}
                                    aria-label={item.archivePinned ? t.unpinArchive : t.pinArchive}
                                    aria-pressed={Boolean(item.archivePinned)}
                                  >
                                    {item.archivePinned ? <PinOff size={13} strokeWidth={1.9} /> : <Pin size={13} strokeWidth={1.9} />}
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    onClick={() => props.onRestoreReceipt(item.id)}
                                    title={t.restore}
                                    aria-label={t.restore}
                                  >
                                    <ArchiveRestore size={13} strokeWidth={1.9} />
                                  </button>
                                  <button
                                    type="button"
                                    className={`icon-btn icon-btn--danger ${confirming ? 'is-confirming' : ''}`}
                                    onClick={() =>
                                      setPendingDelete({
                                        kind: 'single',
                                        id: item.id,
                                        label: item.title.trim() || firstLine || formatSerialNumber(item.serialNumber),
                                      })
                                    }
                                    title={t.deleteForever}
                                    aria-label={t.deleteForever}
                                  >
                                    <Trash2 size={13} strokeWidth={1.9} />
                                  </button>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
                {pendingDelete && (
                  <div className="open-confirm" role="alertdialog" aria-label={t.deleteConfirmTitle}>
                    <div className="open-confirm__msg">
                      <AlertTriangle size={13} strokeWidth={2.2} className="open-confirm__icon" aria-hidden="true" />
                      <span>
                        {pendingDelete.kind === 'clear-archived'
                          ? t.clearArchiveConfirmTitle
                          : `${t.deleteConfirmAction}「${pendingDelete.label}」？`}
                      </span>
                    </div>
                    <div className="open-confirm__actions">
                      <button type="button" className="mini-btn" onClick={() => setPendingDelete(null)}>
                        {t.cancel}
                      </button>
                      <button
                        type="button"
                        className="mini-btn mini-btn--danger"
                        onClick={() => {
                          if (pendingDelete.kind === 'clear-archived') {
                            props.onClearArchived();
                          } else {
                            props.onDeleteReceipt(pendingDelete.id);
                          }
                          setPendingDelete(null);
                        }}
                      >
                        {t.deleteConfirmAction}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div
            className={`printer__resizer printer__resizer--open ${resizingAxis === 'y' ? 'is-dragging' : ''} ${customEditorHeight !== null ? 'is-expanded' : ''}`}
            role="separator"
            aria-orientation="horizontal"
            aria-label={t.resizeEditorHint}
            title={t.resizeEditorHint}
            data-no-drag=""
            onPointerDown={startResize('y')}
            onPointerMove={handleResizeMove}
            onPointerUp={handleResizeUp}
            onPointerCancel={handleResizeUp}
            onDoubleClick={resetCustomSize}
          >
            <span className="printer__resizer-bar" aria-hidden="true" />
          </div>
        </>
      )}

      <div className="printer__mouth" data-no-drag={phase === 'ready' ? '' : undefined}>
        <div className="printer__lip" aria-hidden="true">
          <span className="printer__lip-paper" />
        </div>
        <CutterBar
          enabled={phase === 'ready'}
          idleLabel={
            settings.shortcuts.togglePrinter
              ? `${WIDTH_MODEL_CODE[settings.receiptWidth] ?? 'MINI-68'} · ${formatShortcutDisplay(settings.shortcuts.togglePrinter)}`
              : `${WIDTH_MODEL_CODE[settings.receiptWidth] ?? 'MINI-68'} · THERMAL`
          }
          hint={t.tearHint}
          tearLabel={t.tearAction}
          onTear={props.onTear}
        />
      </div>

      {/* 打印机机身右侧与右下角隐形拖拽边缘：临时加宽/拉高机身，双击复位 */}
      <div
        className={`printer__edge-resize printer__edge-resize--right ${resizingAxis === 'x' ? 'is-dragging' : ''}`}
        title={t.resizeEditorHint}
        aria-hidden="true"
        data-no-drag=""
        onPointerDown={startResize('x')}
        onPointerMove={handleResizeMove}
        onPointerUp={handleResizeUp}
        onPointerCancel={handleResizeUp}
        onDoubleClick={resetCustomSize}
      />
      <div
        className={`printer__edge-resize printer__edge-resize--corner ${resizingAxis === 'xy' ? 'is-dragging' : ''}`}
        title={t.resizeEditorHint}
        aria-hidden="true"
        data-no-drag=""
        onPointerDown={startResize('xy')}
        onPointerMove={handleResizeMove}
        onPointerUp={handleResizeUp}
        onPointerCancel={handleResizeUp}
        onDoubleClick={resetCustomSize}
      />
    </section>
  );
}
