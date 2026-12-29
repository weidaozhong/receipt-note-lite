import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { PenLine, Printer as PrinterIcon, RotateCcw, Scissors, X } from 'lucide-react';
import type { ListFormatId, PersistedState, ReceiptBlock, ReceiptItem, ShortcutMap } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import { PRINTER_THEMES } from '../constants/themes';
import type { ReceiptStoreActions } from '../hooks/use-receipt-store';
import { useAppUpdater } from '../hooks/use-app-updater';
import { useDragIntent } from '../hooks/use-drag-intent';
import {
  blocksToContent,
  blocksToImages,
  createTextBlock,
  hasBlockContent,
  insertImagesAtCursor,
  receiptToBlocks,
  trimBlocksForPrint,
} from '../utils/blocks';
import { compressImageFiles } from '../utils/image-attach';
import {
  playArchiveSound,
  playClickSound,
  playPanelSound,
  playPaperShuffleSound,
  playPaperTearSound,
  playPinSound,
  playPrintFeedSound,
  playRestoreSound,
  playSwitchSound,
  preloadSounds,
} from '../utils/sound';
import { matchesShortcut } from '../utils/shortcuts';
import {
  focusReceiptWindow,
  hideCurrentWindow,
  openImagePreviewWindow,
  startCurrentWindowDrag,
  subscribeLoadDraft,
  subscribePrinterSummoned,
  syncAutostart,
  syncGlobalShortcuts,
} from '../utils/tauri-bridge';
import { ImageLightbox } from './ImageLightbox';
import { Printer, type PrinterTab, type PrintPhase } from './Printer';
import { ReceiptPaper } from './ReceiptPaper';
import { type RichReceiptEditorHandle } from './RichReceiptEditor';
import { SettingsPanel } from './SettingsPanel';
import { TipsPanel } from './TipsPanel';

interface PrinterStageProps {
  state: PersistedState;
  actions: ReceiptStoreActions;
  t: I18nStrings;
  isDesktopWindow: boolean;
  sideOnLeft?: boolean;
  onBeforeSideOpen?: () => Promise<void> | void;
  onDragStartOverride?: () => void;
  onTearOff: (receipt: ReceiptItem, paperRect: DOMRect) => Promise<void>;
  onToggleStack: () => void;
  onMinimize: () => void;
  onCloseWindow: () => void;
  onExitApp: () => void;
}

interface PrintJob {
  phase: Exclude<PrintPhase, 'idle'>;
  receipt: ReceiptItem;
  sideFeed: boolean;
}

function createReceiptId(): string {
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

const DRAFT_STORAGE_KEY = 'receipt-note-lite-draft-v1';
/** 机身 90% 基准缩放系数：将原 90% 尺寸作为新的 100% 默认尺寸 */
const BASE_BODY_SCALE = 0.9;

function loadSavedDraft(): { title: string; blocks: ReceiptBlock[] } {
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return { title: '', blocks: [createTextBlock()] };
    const parsed = JSON.parse(raw) as Partial<{
      title: string;
      content: string;
      format: ListFormatId;
      images: string[];
      blocks: ReceiptBlock[];
    }>;
    const title = typeof parsed.title === 'string' ? parsed.title.slice(0, 60) : '';
    const blocks = receiptToBlocks({
      content: typeof parsed.content === 'string' ? parsed.content.slice(0, 2000) : '',
      format: parsed.format ?? 'plain',
      images: Array.isArray(parsed.images) ? parsed.images : undefined,
      blocks: Array.isArray(parsed.blocks) ? parsed.blocks : undefined,
    });
    return { title, blocks };
  } catch {
    return { title: '', blocks: [createTextBlock()] };
  }
}

/**
 * 打印机舞台：全机身可拖拽 + 富块编辑器 + 左右合页完整预览 + 设置面板
 */
export function PrinterStage({
  state,
  actions,
  t,
  isDesktopWindow,
  sideOnLeft = false,
  onBeforeSideOpen,
  onDragStartOverride,
  onTearOff,
  onToggleStack,
  onMinimize,
  onCloseWindow,
  onExitApp,
}: PrinterStageProps) {
  const { settings } = state;
  const [activeTab, setActiveTab] = useState<PrinterTab>('new');
  const [initialDraft] = useState(loadSavedDraft);
  const [title, setTitle] = useState(initialDraft.title);
  const [blocks, setBlocks] = useState<ReceiptBlock[]>(initialDraft.blocks);
  const [format, setFormat] = useState<ListFormatId>(() => {
    const first = initialDraft.blocks.find((b) => b.type === 'text');
    return first && first.type === 'text' ? first.kind : 'plain';
  });
  const [printerExpanded, setPrinterExpanded] = useState(false);
  const [job, setJob] = useState<PrintJob | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsMounted, setSettingsMounted] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [tipsOpen, setTipsOpen] = useState(false);
  const [tipsMounted, setTipsMounted] = useState(false);
  const [tipsVisible, setTipsVisible] = useState(false);
  const [clearedDraft, setClearedDraft] = useState<{ title: string; blocks: ReceiptBlock[] } | null>(null);
  const [previewLightbox, setPreviewLightbox] = useState<{ src: string; images: string[]; index: number } | null>(null);
  const [shortcutError, setShortcutError] = useState<string | null>(null);
  const paperRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<RichReceiptEditorHandle | null>(null);
  const lastSettingsTriggerRef = useRef<HTMLElement | null>(null);
  const lastTipsTriggerRef = useRef<HTMLElement | null>(null);
  const panelUnmountTimerRef = useRef<number>(0);
  const tipsUnmountTimerRef = useRef<number>(0);
  const clearUndoTimerRef = useRef<number>(0);
  const jobRef = useRef<PrintJob | null>(null);
  jobRef.current = job;
  const blocksRef = useRef<ReceiptBlock[]>(blocks);
  blocksRef.current = blocks;

  const sound = settings.soundEnabled;
  const theme = PRINTER_THEMES[settings.printerColor] ?? PRINTER_THEMES.cream;
  const updater = useAppUpdater();

  // 自动暂存未打印草稿（含块结构与图片位置）
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (!title && !hasBlockContent(blocks)) {
          window.localStorage.removeItem(DRAFT_STORAGE_KEY);
        } else {
          window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ title, blocks }));
        }
      } catch {
        // 存储配额受限时静默忽略
      }
    }, 240);
    return () => window.clearTimeout(timer);
  }, [title, blocks]);

  useEffect(() => {
    preloadSounds(sound);
  }, [sound]);

  useEffect(
    () => () => {
      window.clearTimeout(panelUnmountTimerRef.current);
      window.clearTimeout(tipsUnmountTimerRef.current);
      window.clearTimeout(clearUndoTimerRef.current);
    },
    [],
  );

  // 可中断设置面板开关状态机
  useEffect(() => {
    window.clearTimeout(panelUnmountTimerRef.current);
    if (settingsOpen) {
      setSettingsMounted(true);
      const timer = window.setTimeout(() => setSettingsVisible(true), 16);
      return () => window.clearTimeout(timer);
    }
    setSettingsVisible(false);
    panelUnmountTimerRef.current = window.setTimeout(() => {
      setSettingsMounted(false);
    }, 1600);
    return undefined;
  }, [settingsOpen]);

  // 可中断小 Tips 抽屉开关状态机
  useEffect(() => {
    window.clearTimeout(tipsUnmountTimerRef.current);
    if (tipsOpen) {
      setTipsMounted(true);
      const timer = window.setTimeout(() => setTipsVisible(true), 16);
      return () => window.clearTimeout(timer);
    }
    setTipsVisible(false);
    tipsUnmountTimerRef.current = window.setTimeout(() => {
      setTipsMounted(false);
    }, 1600);
    return undefined;
  }, [tipsOpen]);

  const activeReceipts = useMemo(() => state.receipts.filter((item) => !item.archived), [state.receipts]);
  const archivedReceipts = useMemo(() => state.receipts.filter((item) => item.archived), [state.receipts]);

  const focusEditor = useCallback(() => {
    requestAnimationFrame(() => {
      editorRef.current?.focus('end');
    });
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;
    void subscribePrinterSummoned(() => {
      setActiveTab('new');
      setSettingsOpen(false);
      setTipsOpen(false);
      focusEditor();
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [focusEditor]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;
    void subscribeLoadDraft((draft) => {
      const nextBlocks = receiptToBlocks(draft);
      setActiveTab('new');
      setTitle(draft.title);
      setBlocks(nextBlocks);
      setSettingsOpen(false);
      setTipsOpen(false);
      focusEditor();
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [focusEditor]);

  const liveJobReceipt = useMemo<ReceiptItem | null>(() => {
    if (!job) return null;
    return {
      ...job.receipt,
      serialNumber: state.nextSerial,
      paperColor: settings.paperColor,
      fontFamily: settings.fontFamily,
      textSize: settings.textSize,
      width: settings.receiptWidth,
      accent: settings.accent,
      showDateTime: settings.showDateTime,
      showBarcode: settings.showBarcode,
    };
  }, [job, settings, state.nextSerial]);

  const liveJobRef = useRef<ReceiptItem | null>(null);
  liveJobRef.current = liveJobReceipt;

  const tearCurrent = useCallback(async () => {
    const current = jobRef.current;
    const syncedReceipt = liveJobRef.current;
    if (!current || !syncedReceipt || current.phase !== 'ready' || !paperRef.current) return;
    const rect = paperRef.current.getBoundingClientRect();
    playPaperTearSound(sound);
    setJob({ ...current, phase: 'handoff' });
    try {
      await onTearOff({ ...syncedReceipt, updatedAt: Date.now() }, rect);
    } finally {
      setJob(null);
    }
  }, [onTearOff, sound]);

  const handleInsertImages = useCallback(
    async (files: FileList | File[], anchor?: { blockId: string | null; offset: number | null }) => {
      const currentImgs = blocksToImages(blocksRef.current).length;
      const added = await compressImageFiles(files, currentImgs);
      if (added.length === 0) return;
      playClickSound(sound);
      setClearedDraft(null);
      const result = insertImagesAtCursor(
        blocksRef.current,
        anchor?.blockId ?? null,
        anchor?.offset ?? null,
        added,
      );
      setBlocks(result.blocks);
      requestAnimationFrame(() => {
        editorRef.current?.focusBlock(result.focusBlockId, result.focusOffset);
      });
    },
    [sound],
  );

  const handlePrint = useCallback(async () => {
    const trimmedBlocks = trimBlocksForPrint(blocksRef.current);
    if (trimmedBlocks.length === 0) return;
    if (jobRef.current?.phase === 'feeding' || jobRef.current?.phase === 'handoff') return;

    playClickSound(sound);
    if (jobRef.current?.phase === 'ready') {
      await tearCurrent();
    }

    if (!settings.onboardingDismissed) {
      void actions.updateSettings({ onboardingDismissed: true });
    }

    const derivedContent = blocksToContent(trimmedBlocks);
    const derivedImages = blocksToImages(trimmedBlocks);
    const lineCount = trimmedBlocks.length;
    // 长内容、带图片或拉高机身时从打印机旁侧完整推出（左右像合页一样等高平衡）
    const sideFeed = lineCount >= 5 || derivedContent.length >= 100 || derivedImages.length > 0 || printerExpanded;
    if (sideFeed) {
      setSettingsOpen(false);
      setSettingsMounted(false);
      setSettingsVisible(false);
      setTipsOpen(false);
      setTipsMounted(false);
      setTipsVisible(false);
      await onBeforeSideOpen?.();
    }

    const now = Date.now();
    const receipt: ReceiptItem = {
      id: createReceiptId(),
      serialNumber: state.nextSerial,
      title: title.trim(),
      content: derivedContent,
      blocks: trimmedBlocks,
      images: derivedImages.length > 0 ? derivedImages : undefined,
      format: 'plain',
      createdAt: now,
      updatedAt: now,
      paperColor: settings.paperColor,
      fontFamily: settings.fontFamily,
      textSize: settings.textSize,
      width: settings.receiptWidth,
      accent: settings.accent,
      showDateTime: settings.showDateTime,
      showBarcode: settings.showBarcode,
      pinned: settings.defaultPinNewNote,
      translucent: false,
      archived: false,
      x: 0,
      y: 0,
      tilt: 0,
      zIndex: 0,
    };

    setJob({ phase: 'feeding', receipt, sideFeed });
    setTitle('');
    setBlocks([createTextBlock()]);
    setFormat('plain');
    setClearedDraft(null);
    playPrintFeedSound(sound);
  }, [actions, onBeforeSideOpen, printerExpanded, settings, sound, state.nextSerial, tearCurrent, title]);

  const handleRetract = useCallback(() => {
    const current = jobRef.current;
    if (!current || current.phase !== 'ready') return;
    playPaperShuffleSound(sound, false);
    const restored = receiptToBlocks(current.receipt);
    setActiveTab('new');
    setTitle(current.receipt.title);
    setBlocks(restored);
    setJob(null);
    focusEditor();
  }, [focusEditor, sound]);

  const closeSettings = useCallback(
    (restoreFocus = false) => {
      playPanelSound(sound, false);
      setSettingsOpen(false);
      if (restoreFocus) {
        requestAnimationFrame(() => {
          lastSettingsTriggerRef.current?.focus();
        });
      }
    },
    [sound],
  );

  const closeTips = useCallback(
    (restoreFocus = false) => {
      playPanelSound(sound, false);
      setTipsOpen(false);
      if (restoreFocus) {
        requestAnimationFrame(() => {
          lastTipsTriggerRef.current?.focus();
        });
      }
    },
    [sound],
  );

  const toggleSettings = useCallback(() => {
    if (settingsOpen) {
      playPanelSound(sound, false);
      setSettingsOpen(false);
      return;
    }
    if (document.activeElement instanceof HTMLElement) {
      lastSettingsTriggerRef.current = document.activeElement;
    }
    setTipsOpen(false);
    setTipsMounted(false);
    setTipsVisible(false);
    playPanelSound(sound, true);
    void Promise.resolve(onBeforeSideOpen?.()).finally(() => {
      setSettingsOpen(true);
    });
  }, [onBeforeSideOpen, settingsOpen, sound]);

  const toggleTips = useCallback(() => {
    if (tipsOpen) {
      playPanelSound(sound, false);
      setTipsOpen(false);
      return;
    }
    if (document.activeElement instanceof HTMLElement) {
      lastTipsTriggerRef.current = document.activeElement;
    }
    setSettingsOpen(false);
    setSettingsMounted(false);
    setSettingsVisible(false);
    playPanelSound(sound, true);
    void Promise.resolve(onBeforeSideOpen?.()).finally(() => {
      setTipsOpen(true);
    });
  }, [onBeforeSideOpen, sound, tipsOpen]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-shortcut-recorder]')) return;

      if (event.key === 'Escape') {
        if (tipsOpen) {
          event.preventDefault();
          closeTips(true);
        } else if (settingsOpen) {
          event.preventDefault();
          closeSettings(true);
        } else {
          event.preventDefault();
          playPanelSound(sound, false);
          if (isDesktopWindow) {
            void hideCurrentWindow();
          } else {
            onCloseWindow();
          }
        }
        return;
      }

      if ((settings.stackedMode || activeReceipts.length >= 2) && matchesShortcut(event, settings.shortcuts.toggleStack)) {
        event.preventDefault();
        playPaperShuffleSound(sound, !settings.stackedMode);
        onToggleStack();
        return;
      }

      if (
        jobRef.current?.phase === 'ready' &&
        !target?.closest('input, textarea') &&
        matchesShortcut(event, settings.shortcuts.printOrTear)
      ) {
        event.preventDefault();
        void tearCurrent();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [
    activeReceipts.length,
    closeSettings,
    isDesktopWindow,
    onToggleStack,
    settings.shortcuts.printOrTear,
    settings.shortcuts.toggleStack,
    settings.stackedMode,
    settingsOpen,
    tipsOpen,
    closeTips,
    sound,
    tearCurrent,
  ]);

  const handleSafeExitApp = useCallback(async () => {
    if (jobRef.current?.phase === 'ready') {
      await tearCurrent();
    }
    onExitApp();
  }, [onExitApp, tearCurrent]);

  const handleSafeCloseWindow = useCallback(async () => {
    if (settings.closeAction === 'exit' && jobRef.current?.phase === 'ready') {
      await tearCurrent();
    }
    onCloseWindow();
  }, [onCloseWindow, settings.closeAction, tearCurrent]);

  const handleShortcutsChange = useCallback(
    async (next: ShortcutMap) => {
      playSwitchSound(sound, true);
      setShortcutError(null);
      await actions.updateSettings({ shortcuts: next });
      const result = await syncGlobalShortcuts({
        togglePrinter: next.togglePrinter,
        toggleAllNotes: next.toggleAllNotes,
      });
      if (!result.ok) {
        setShortcutError(t.settings.shortcutSystemError);
      }
    },
    [actions, sound, t.settings.shortcutSystemError],
  );

  const handleRestoreGlobalShortcuts = useCallback(() => {
    void syncGlobalShortcuts({
      togglePrinter: settings.shortcuts.togglePrinter,
      toggleAllNotes: settings.shortcuts.toggleAllNotes,
    });
  }, [settings.shortcuts.toggleAllNotes, settings.shortcuts.togglePrinter]);

  const brandDrag = useDragIntent({
    onDragStart: () => {
      if (isDesktopWindow) void startCurrentWindowDrag();
      else onDragStartOverride?.();
    },
  });

  const isPersimmon = settings.printerColor === 'persimmon';
  const panelStyle = {
    '--shell': isPersimmon ? '#f6e7dc' : theme.shell,
    '--shell-light': isPersimmon ? '#fffaf6' : theme.shellLight,
    '--shell-dark': isPersimmon ? '#e8d2c3' : theme.shellDark,
    '--bezel': isPersimmon ? '#efe0d4' : theme.bezel,
    '--accent': isPersimmon ? '#d95d39' : theme.accentButton,
    '--shell-text': isPersimmon ? '#2c231d' : theme.text,
    '--shell-subtext': isPersimmon ? '#7a6354' : theme.subtext,
  } as CSSProperties;

  const showOnboarding = !settings.onboardingDismissed && activeReceipts.length === 0 && !job && activeTab === 'new';
  const hasSideOutput = Boolean(job && job.sideFeed && liveJobReceipt);

  // 右侧完整预览的最大兜底高度（仅防止超出屏幕高度），常规长票全部完整展示不裁切
  const sideMaxHeight = useMemo(() => {
    const availH = typeof window !== 'undefined' ? window.screen?.availHeight || window.innerHeight || 900 : 900;
    return Math.max(540, Math.round(availH * 0.86));
  }, []);

  return (
    <div
      className={`printer-stage ${sideOnLeft ? 'printer-stage--side-left' : ''} ${hasSideOutput ? 'has-side-output' : ''}`}
      style={{ zoom: settings.scale * BASE_BODY_SCALE }}
    >
      <div className="printer-column">
        <Printer
          t={t}
          settings={settings}
          nextSerial={state.nextSerial}
          phase={job?.phase ?? 'idle'}
          sideFeedActive={Boolean(job?.sideFeed)}
          activeTab={activeTab}
          title={title}
          blocks={blocks}
          canUndoClear={clearedDraft !== null}
          format={format}
          activeReceipts={activeReceipts}
          archivedReceipts={archivedReceipts}
          settingsOpen={settingsOpen}
          tipsOpen={tipsOpen}
          hasUpdate={updater.hasUpdate}
          showWindowControls={isDesktopWindow}
          editorRef={editorRef}
          onTabChange={(nextTab) => {
            playClickSound(sound);
            setActiveTab(nextTab);
            if (nextTab === 'new') focusEditor();
          }}
          onTitleChange={(nextTitle) => {
            if (clearedDraft) setClearedDraft(null);
            setTitle(nextTitle);
          }}
          onBlocksChange={(nextBlocks) => {
            if (clearedDraft) setClearedDraft(null);
            setBlocks(nextBlocks);
          }}
          onInsertImages={(files, anchor) => void handleInsertImages(files, anchor)}
          onClearDraft={() => {
            playPanelSound(sound, false);
            setClearedDraft({ title, blocks });
            setTitle('');
            setBlocks([createTextBlock()]);
            setFormat('plain');
            window.clearTimeout(clearUndoTimerRef.current);
            clearUndoTimerRef.current = window.setTimeout(() => setClearedDraft(null), 3000);
            focusEditor();
          }}
          onUndoClearDraft={() => {
            if (!clearedDraft) return;
            playRestoreSound(sound);
            window.clearTimeout(clearUndoTimerRef.current);
            setTitle(clearedDraft.title);
            setBlocks(clearedDraft.blocks);
            setClearedDraft(null);
            focusEditor();
          }}
          onFormatChange={(nextFormat) => {
            setFormat(nextFormat);
          }}
          onFormatButtonClick={() => playClickSound(sound)}
          onExpandedChange={setPrinterExpanded}
          onPrint={() => void handlePrint()}
          onTear={() => void tearCurrent()}
          onRetract={handleRetract}
          onToggleSettings={toggleSettings}
          onToggleTips={toggleTips}
          onToggleStack={() => {
            if (!settings.stackedMode && activeReceipts.length < 2) return;
            playPaperShuffleSound(sound, !settings.stackedMode);
            onToggleStack();
          }}
          onToggleSound={() => {
            const nextSound = !sound;
            if (nextSound) {
              preloadSounds(true);
              playSwitchSound(true, true);
            }
            void actions.updateSettings({ soundEnabled: nextSound });
          }}
          onTogglePin={() => {
            playPinSound(sound, !settings.printerPinned);
            void actions.updateSettings({ printerPinned: !settings.printerPinned });
          }}
          onMinimize={() => {
            playPanelSound(sound, false);
            onMinimize();
          }}
          onCloseWindow={() => {
            playPanelSound(sound, false);
            void handleSafeCloseWindow();
          }}
          onFocusReceipt={(id) => {
            playClickSound(sound);
            void actions.bringToFront(id);
            void focusReceiptWindow(id);
          }}
          onLoadReceipt={(item) => {
            playRestoreSound(sound);
            const restored = receiptToBlocks(item);
            setActiveTab('new');
            setTitle(item.title);
            setBlocks(restored);
            focusEditor();
          }}
          onArchiveReceipt={(id) => {
            playArchiveSound(sound);
            void actions.archiveReceipt(id);
          }}
          onRestoreReceipt={(id) => {
            playRestoreSound(sound);
            void actions.restoreReceipt(id).then(() => {
              void actions.bringToFront(id);
              window.setTimeout(() => void focusReceiptWindow(id), 180);
            });
          }}
          onToggleArchivePin={async (id) => {
            const result = await actions.toggleArchivePin(id);
            if (result === 'pinned') playPinSound(sound, true);
            else if (result === 'unpinned') playPinSound(sound, false);
            else playClickSound(sound);
            return result;
          }}
          onReorderTick={() => playClickSound(sound)}
          onReorderReceipts={(scope, orderedIds) => {
            playPaperShuffleSound(sound, true);
            void actions.reorderReceipts(scope, orderedIds);
          }}
          onDeleteReceipt={(id) => {
            playArchiveSound(sound);
            void actions.deleteReceipt(id);
          }}
          onClearArchived={() => {
            playArchiveSound(sound);
            void actions.clearArchived();
          }}
          onBrandPointerDown={brandDrag.onPointerDown}
          onBrandPointerMove={brandDrag.onPointerMove}
          onBrandPointerUp={brandDrag.onPointerUp}
        />

        {showOnboarding && (
          <div className="onboarding-pill" style={panelStyle}>
            <span className="onboarding-step">
              <PenLine size={12} strokeWidth={2} aria-hidden="true" />
              <span>{t.onboardingSteps[0]}</span>
            </span>
            <span className="onboarding-sep" aria-hidden="true">›</span>
            <span className="onboarding-step">
              <PrinterIcon size={12} strokeWidth={2} aria-hidden="true" />
              <span>{t.onboardingSteps[1]}</span>
            </span>
            <span className="onboarding-sep" aria-hidden="true">›</span>
            <span className="onboarding-step">
              <Scissors size={12} strokeWidth={2} aria-hidden="true" />
              <span>{t.onboardingSteps[2]}</span>
            </span>
            <button
              type="button"
              className="onboarding-close"
              onClick={() => void actions.updateSettings({ onboardingDismissed: true })}
              title={t.close}
              aria-label={t.close}
            >
              <X size={11} strokeWidth={2.2} />
            </button>
          </div>
        )}

        {!hasSideOutput && (
          <div className="paper-output" aria-live="polite">
            {job && !job.sideFeed && liveJobReceipt && (
              <div
                className={`paper-output__feed is-${job.phase}`}
                onAnimationEnd={(event) => {
                  if (event.animationName === 'paper-feed' || event.animationName === 'paper-fade-in') {
                    setJob((prev) => (prev && prev.phase === 'feeding' ? { ...prev, phase: 'ready' } : prev));
                  }
                }}
              >
                <div ref={paperRef} className="paper-output__paper">
                  <ReceiptPaper receipt={liveJobReceipt} />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 长小票旁侧完整预览子窗口：完整呈现整张小票，并与左侧主机底部对齐形成合页平衡 */}
      {hasSideOutput && job && liveJobReceipt && (
        <section
          className={`paper-output--side side-panel--${settings.printerColor}`}
          style={{ ...panelStyle, '--side-max-h': `${sideMaxHeight}px` } as CSSProperties}
          aria-live="polite"
          aria-label={t.sideFeedReady}
          onPointerDown={brandDrag.onPointerDown}
          onPointerMove={brandDrag.onPointerMove}
          onPointerUp={brandDrag.onPointerUp}
        >
          <header className="side-output__bar">
            <button
              type="button"
              className="clear-draft-btn clear-draft-btn--retract"
              disabled={job.phase !== 'ready'}
              onClick={handleRetract}
              title={t.retractPaper}
            >
              <RotateCcw size={12.5} strokeWidth={2.1} aria-hidden="true" />
              <span>{t.retractPaper}</span>
            </button>
            <button
              type="button"
              className="side-output__tear-btn"
              disabled={job.phase !== 'ready'}
              onClick={() => void tearCurrent()}
              title={t.tearAction}
            >
              <Scissors size={12.5} strokeWidth={2.1} aria-hidden="true" />
              <span>{t.tearAction}</span>
            </button>
          </header>
          <div className="side-output__scroll">
            <div
              className={`paper-output__feed paper-output__feed--side is-${job.phase}`}
              onAnimationEnd={(event) => {
                if (
                  event.animationName === 'side-paper-feed' ||
                  event.animationName === 'side-paper-feed-left' ||
                  event.animationName === 'paper-fade-in'
                ) {
                  setJob((prev) => (prev && prev.phase === 'feeding' ? { ...prev, phase: 'ready' } : prev));
                }
              }}
            >
              <div ref={paperRef} className="paper-output__paper">
                <ReceiptPaper
                  receipt={liveJobReceipt}
                  onImageClick={(src, imageIndex) => {
                    playClickSound(sound);
                    const allImgs = blocksToImages(receiptToBlocks(liveJobReceipt));
                    if (isDesktopWindow) void openImagePreviewWindow(src, allImgs, imageIndex);
                    else setPreviewLightbox({ src, images: allImgs, index: imageIndex });
                  }}
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {previewLightbox && (
        <ImageLightbox
          src={previewLightbox.src}
          images={previewLightbox.images}
          initialIndex={previewLightbox.index}
          saveLabel={t.exportPng}
          savedLabel={t.exportedPng}
          copyLabel={t.copyImage}
          copiedLabel={t.copiedImage}
          prevLabel={t.prevImage}
          nextLabel={t.nextImage}
          closeLabel={t.close}
          onClose={() => setPreviewLightbox(null)}
        />
      )}

      {tipsMounted && !settingsMounted && (
        <aside
          className={`side-panel side-panel--tips side-panel--${settings.printerColor} ${tipsVisible ? 'is-open' : 'is-closing'}`}
          style={panelStyle}
          aria-label={t.tipsTitle}
          aria-hidden={!tipsOpen}
          onTransitionEnd={(event) => {
            if (event.target === event.currentTarget && event.propertyName === 'opacity' && !tipsOpen) {
              window.clearTimeout(tipsUnmountTimerRef.current);
              setTipsMounted(false);
            }
          }}
        >
          <header className="side-panel__head">
            <h2>{t.tipsTitle}</h2>
            <button type="button" className="icon-btn" onClick={() => closeTips(true)} aria-label={t.close} title={t.close}>
              <X size={14} strokeWidth={2.2} />
            </button>
          </header>
          <TipsPanel t={t} settings={settings} />
        </aside>
      )}

      {settingsMounted && (
        <aside
          className={`side-panel side-panel--${settings.printerColor} ${settingsVisible ? 'is-open' : 'is-closing'}`}
          style={panelStyle}
          aria-label={t.settings.title}
          aria-hidden={!settingsOpen}
          onTransitionEnd={(event) => {
            if (event.target === event.currentTarget && event.propertyName === 'opacity' && !settingsOpen) {
              window.clearTimeout(panelUnmountTimerRef.current);
              setSettingsMounted(false);
            }
          }}
        >
          <header className="side-panel__head">
            <h2>{t.settings.title}</h2>
            <button type="button" className="icon-btn" onClick={() => closeSettings(true)} aria-label={t.close} title={t.close}>
              <X size={14} strokeWidth={2.2} />
            </button>
          </header>
          <SettingsPanel
            t={t}
            settings={settings}
            updater={updater}
            shortcutError={shortcutError}
            isDesktopWindow={isDesktopWindow}
            onChange={(patch) => {
              if (typeof patch.soundEnabled === 'boolean') {
                if (patch.soundEnabled) {
                  preloadSounds(true);
                  playSwitchSound(true, true);
                }
                void actions.updateSettings(patch);
                return;
              }
              if (typeof patch.autostart === 'boolean') {
                const targetState = patch.autostart;
                playSwitchSound(sound, targetState);
                void syncAutostart(targetState).then((ok) => {
                  if (ok) {
                    void actions.updateSettings({ autostart: targetState });
                  }
                });
                return;
              }
              if (
                typeof patch.showDateTime === 'boolean' ||
                typeof patch.showBarcode === 'boolean' ||
                typeof patch.defaultPinNewNote === 'boolean'
              ) {
                const boolVal = patch.showDateTime ?? patch.showBarcode ?? patch.defaultPinNewNote ?? true;
                playSwitchSound(sound, boolVal);
              } else {
                playClickSound(sound);
              }
              void actions.updateSettings(patch);
            }}
            onShortcutsChange={(next) => void handleShortcutsChange(next)}
            onRestoreGlobalShortcuts={handleRestoreGlobalShortcuts}
            onExitApp={() => void handleSafeExitApp()}
          />
        </aside>
      )}
    </div>
  );
}
