import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { PenLine, Printer as PrinterIcon, Scissors, X } from 'lucide-react';
import type { ListFormatId, PersistedState, ReceiptItem, ShortcutMap } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import { PRINTER_THEMES } from '../constants/themes';
import type { ReceiptStoreActions } from '../hooks/use-receipt-store';
import { useDragIntent } from '../hooks/use-drag-intent';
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
  startCurrentWindowDrag,
  subscribeLoadDraft,
  subscribePrinterSummoned,
  syncAutostart,
  syncGlobalShortcuts,
} from '../utils/tauri-bridge';
import { Printer, type PrinterTab, type PrintPhase } from './Printer';
import { ReceiptPaper } from './ReceiptPaper';
import { SettingsPanel } from './SettingsPanel';

interface PrinterStageProps {
  state: PersistedState;
  actions: ReceiptStoreActions;
  t: I18nStrings;
  isDesktopWindow: boolean;
  onTearOff: (receipt: ReceiptItem, paperRect: DOMRect) => Promise<void>;
  onToggleStack: () => void;
  onMinimize: () => void;
  onCloseWindow: () => void;
  onExitApp: () => void;
}

interface PrintJob {
  phase: Exclude<PrintPhase, 'idle'>;
  receipt: ReceiptItem;
}

function createReceiptId(): string {
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

const EXISTING_BULLET_RE = /^\s*(?:[-*•—]|\d+\.)\s+/;

function normalizeContent(content: string, format: ListFormatId): string {
  const trimmed = content.replace(/\s+$/, '');
  if (format === 'plain') return trimmed;
  if (format === 'checklist') {
    return trimmed
      .split('\n')
      .map((line) => {
        if (!line.trim()) return '';
        if (/^\s*\[[ xX]\]/.test(line)) return line.trim();
        return `[ ] ${line.replace(EXISTING_BULLET_RE, '').trim()}`;
      })
      .join('\n');
  }
  return trimmed
    .split('\n')
    .map((line) => (line.trim() ? line.replace(EXISTING_BULLET_RE, '').trim() : ''))
    .join('\n');
}

function stripChecklistMarkers(content: string): string {
  return content
    .split('\n')
    .map((line) => line.replace(/^\s*\[[ xX]\]\s*/, ''))
    .join('\n');
}

/**
 * 打印机舞台：机身（新建 / 打开）+ 首次轻引导 + 出纸 + 设置面板
 */
export function PrinterStage({
  state,
  actions,
  t,
  isDesktopWindow,
  onTearOff,
  onToggleStack,
  onMinimize,
  onCloseWindow,
  onExitApp,
}: PrinterStageProps) {
  const { settings } = state;
  const [activeTab, setActiveTab] = useState<PrinterTab>('new');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [format, setFormat] = useState<ListFormatId>('checklist');
  const [job, setJob] = useState<PrintJob | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsMounted, setSettingsMounted] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [clearedDraft, setClearedDraft] = useState<{ title: string; content: string } | null>(null);
  const [shortcutError, setShortcutError] = useState<string | null>(null);
  const paperRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastSettingsTriggerRef = useRef<HTMLElement | null>(null);
  const panelUnmountTimerRef = useRef<number>(0);
  const clearUndoTimerRef = useRef<number>(0);
  const jobRef = useRef<PrintJob | null>(null);
  jobRef.current = job;

  const sound = settings.soundEnabled;
  const theme = PRINTER_THEMES[settings.printerColor] ?? PRINTER_THEMES.cream;

  // 应用启动或开启音效时预加载 CC0 素材，确保首次点击即零延迟
  useEffect(() => {
    preloadSounds(sound);
  }, [sound]);

  useEffect(
    () => () => {
      window.clearTimeout(panelUnmountTimerRef.current);
      window.clearTimeout(clearUndoTimerRef.current);
    },
    [],
  );

  // 可中断设置面板开关状态机：打开立即挂载并在下一帧过渡进场；关闭播放退场过渡后卸载（让 Tauri 窗口缩回原宽），连点可中途接力
  useEffect(() => {
    window.clearTimeout(panelUnmountTimerRef.current);
    if (settingsOpen) {
      setSettingsMounted(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setSettingsVisible(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    setSettingsVisible(false);
    if (settingsMounted) {
      // 正常由 onTransitionEnd 在 130ms 立即卸载；宽裕兜底仅防过渡未触发，绝不掐断慢放动画
      panelUnmountTimerRef.current = window.setTimeout(() => {
        setSettingsMounted(false);
      }, 1600);
    }
    return undefined;
  }, [settingsMounted, settingsOpen]);

  const activeReceipts = useMemo(() => state.receipts.filter((item) => !item.archived), [state.receipts]);
  const archivedReceipts = useMemo(() => state.receipts.filter((item) => item.archived), [state.receipts]);

  const focusEditor = useCallback(() => {
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }, []);

  // 按下 Ctrl+Space（或点托盘/再次打开图标）唤出时，立刻切回「新建」并聚焦正文输入框
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;
    void subscribePrinterSummoned(() => {
      setActiveTab('new');
      setSettingsOpen(false);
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

  // 监听来自任意桌面小票的「载入重打」请求
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;
    void subscribeLoadDraft((draft) => {
      setActiveTab('new');
      setTitle(draft.title);
      setContent(stripChecklistMarkers(draft.content));
      setFormat(draft.format);
      setSettingsOpen(false);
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

  const handlePrint = useCallback(async () => {
    const normalized = normalizeContent(content, format);
    if (!normalized.trim()) return;
    if (jobRef.current?.phase === 'feeding' || jobRef.current?.phase === 'handoff') return;

    playClickSound(sound);
    if (jobRef.current?.phase === 'ready') {
      await tearCurrent();
    }

    if (!settings.onboardingDismissed) {
      void actions.updateSettings({ onboardingDismissed: true });
    }

    const now = Date.now();
    const receipt: ReceiptItem = {
      id: createReceiptId(),
      serialNumber: state.nextSerial,
      title: title.trim(),
      content: normalized,
      format,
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
      tilt: Math.round((Math.random() * 4 - 2) * 10) / 10,
      zIndex: 0,
    };

    setJob({ phase: 'feeding', receipt });
    setTitle('');
    setContent('');
    setClearedDraft(null);
    playPrintFeedSound(sound);
  }, [actions, content, format, settings, sound, state.nextSerial, tearCurrent, title]);

  const handleRetract = useCallback(() => {
    const current = jobRef.current;
    if (!current || current.phase !== 'ready') return;
    playPaperShuffleSound(sound, false);
    setActiveTab('new');
    setTitle(current.receipt.title);
    setContent(stripChecklistMarkers(current.receipt.content));
    setFormat(current.receipt.format);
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

  const toggleSettings = useCallback(() => {
    setSettingsOpen((prev) => {
      playPanelSound(sound, !prev);
      if (prev) return false;
      if (document.activeElement instanceof HTMLElement) {
        lastSettingsTriggerRef.current = document.activeElement;
      }
      return true;
    });
  }, [sound]);

  // Esc 优先收起设置面板；未打开设置面板时（桌面模式）一键收起打印机，呼应 Ctrl+Space 速记手感
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-shortcut-recorder]')) return;

      if (event.key === 'Escape') {
        if (settingsOpen) {
          event.preventDefault();
          closeSettings(true);
        } else if (isDesktopWindow) {
          event.preventDefault();
          playPanelSound(sound, false);
          void hideCurrentWindow();
        }
        return;
      }

      if (activeReceipts.length > 0 && matchesShortcut(event, settings.shortcuts.toggleStack)) {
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
    sound,
    tearCurrent,
  ]);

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

  return (
    <div className="printer-stage" style={{ zoom: settings.scale }}>
      <div className="printer-column">
        <Printer
          t={t}
          settings={settings}
          nextSerial={state.nextSerial}
          phase={job?.phase ?? 'idle'}
          activeTab={activeTab}
          title={title}
          content={content}
          canUndoClear={clearedDraft !== null}
          format={format}
          activeReceipts={activeReceipts}
          archivedReceipts={archivedReceipts}
          settingsOpen={settingsOpen}
          showWindowControls={isDesktopWindow}
          textareaRef={textareaRef}
          onTabChange={(nextTab) => {
            playClickSound(sound);
            setActiveTab(nextTab);
            if (nextTab === 'new') focusEditor();
          }}
          onTitleChange={(nextTitle) => {
            if (clearedDraft) setClearedDraft(null);
            setTitle(nextTitle);
          }}
          onContentChange={(nextContent) => {
            if (clearedDraft) setClearedDraft(null);
            setContent(nextContent);
          }}
          onClearDraft={() => {
            playPanelSound(sound, false);
            setClearedDraft({ title, content });
            setTitle('');
            setContent('');
            window.clearTimeout(clearUndoTimerRef.current);
            clearUndoTimerRef.current = window.setTimeout(() => setClearedDraft(null), 3000);
            focusEditor();
          }}
          onUndoClearDraft={() => {
            if (!clearedDraft) return;
            playRestoreSound(sound);
            window.clearTimeout(clearUndoTimerRef.current);
            setTitle(clearedDraft.title);
            setContent(clearedDraft.content);
            setClearedDraft(null);
            focusEditor();
          }}
          onFormatChange={(nextFormat) => {
            playClickSound(sound);
            setFormat(nextFormat);
          }}
          onPrint={() => void handlePrint()}
          onTear={() => void tearCurrent()}
          onRetract={handleRetract}
          onToggleSettings={toggleSettings}
          onToggleStack={() => {
            if (activeReceipts.length === 0) return;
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
            onCloseWindow();
          }}
          onFocusReceipt={(id) => {
            playClickSound(sound);
            void actions.bringToFront(id);
            void focusReceiptWindow(id);
          }}
          onLoadReceipt={(item) => {
            playRestoreSound(sound);
            setActiveTab('new');
            setTitle(item.title);
            setContent(stripChecklistMarkers(item.content));
            setFormat(item.format);
            focusEditor();
          }}
          onArchiveReceipt={(id) => {
            playArchiveSound(sound);
            void actions.archiveReceipt(id);
          }}
          onRestoreReceipt={(id) => {
            playRestoreSound(sound);
            void actions.restoreReceipt(id);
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

        <div className="paper-output" aria-live="polite">
          {job && liveJobReceipt && (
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
      </div>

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
            onExitApp={onExitApp}
          />
        </aside>
      )}
    </div>
  );
}
