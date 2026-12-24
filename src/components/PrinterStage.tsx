import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { PenLine, Printer as PrinterIcon, Scissors, X } from 'lucide-react';
import type { ListFormatId, PersistedState, ReceiptItem, ShortcutMap } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import { PRINTER_THEMES } from '../constants/themes';
import type { ReceiptStoreActions } from '../hooks/use-receipt-store';
import { useDragIntent } from '../hooks/use-drag-intent';
import { playClickSound, playPaperTearSound, playPrintFeedSound } from '../utils/sound';
import { matchesShortcut } from '../utils/shortcuts';
import {
  startCurrentWindowDrag,
  subscribeLoadDraft,
  syncAutostart,
  syncGlobalShortcuts,
} from '../utils/tauri-bridge';
import { Printer, type PrinterPanel, type PrintPhase } from './Printer';
import { ReceiptPaper } from './ReceiptPaper';
import { SettingsPanel } from './SettingsPanel';
import { ArchivePanel } from './ArchivePanel';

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
 * 打印机舞台：机身 + 首次轻引导 + 出纸 + 侧边双页签面板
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
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [format, setFormat] = useState<ListFormatId>('checklist');
  const [job, setJob] = useState<PrintJob | null>(null);
  const [panel, setPanel] = useState<PrinterPanel>(null);
  const [shortcutError, setShortcutError] = useState<string | null>(null);
  const paperRef = useRef<HTMLDivElement | null>(null);
  const lastPanelTriggerRef = useRef<HTMLElement | null>(null);
  const jobRef = useRef<PrintJob | null>(null);
  jobRef.current = job;

  const sound = settings.soundEnabled;
  const theme = PRINTER_THEMES[settings.printerColor] ?? PRINTER_THEMES.cream;

  const activeCount = state.receipts.filter((item) => !item.archived).length;
  const archived = state.receipts.filter((item) => item.archived);

  // 监听来自任意桌面小票的「载入重打」请求，直接把模板回填到纸槽
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;
    void subscribeLoadDraft((draft) => {
      setTitle(draft.title);
      setContent(stripChecklistMarkers(draft.content));
      setFormat(draft.format);
      setPanel(null);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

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
    playPrintFeedSound(sound);
  }, [actions, content, format, settings, sound, state.nextSerial, tearCurrent, title]);

  const handleRetract = useCallback(() => {
    const current = jobRef.current;
    if (!current || current.phase !== 'ready') return;
    playClickSound(sound);
    setTitle(current.receipt.title);
    setContent(stripChecklistMarkers(current.receipt.content));
    setFormat(current.receipt.format);
    setJob(null);
  }, [sound]);

  const closePanel = useCallback((restoreFocus = false) => {
    setPanel(null);
    if (restoreFocus) {
      requestAnimationFrame(() => {
        lastPanelTriggerRef.current?.focus();
      });
    }
  }, []);

  const togglePanel = useCallback(
    (next: Exclude<PrinterPanel, null>) => {
      playClickSound(sound);
      setPanel((prev) => {
        if (prev === next) return null;
        if (prev === null && document.activeElement instanceof HTMLElement) {
          lastPanelTriggerRef.current = document.activeElement;
        }
        return next;
      });
    },
    [sound],
  );

  useEffect(() => {
    if (!panel) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closePanel(true);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [panel, closePanel]);

  useEffect(() => {
    const handleAppShortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-shortcut-recorder]')) return;

      if (activeCount > 0 && matchesShortcut(event, settings.shortcuts.toggleStack)) {
        event.preventDefault();
        playClickSound(sound);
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
    window.addEventListener('keydown', handleAppShortcut);
    return () => window.removeEventListener('keydown', handleAppShortcut);
  }, [activeCount, onToggleStack, settings.shortcuts.printOrTear, settings.shortcuts.toggleStack, sound, tearCurrent]);

  const handleShortcutsChange = useCallback(
    async (next: ShortcutMap) => {
      playClickSound(sound);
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

  // 仅在首次启动且桌面空无小票、未出纸时显示极简图标引导，打印第一张后自动消失
  const showOnboarding = !settings.onboardingDismissed && activeCount === 0 && !job;

  return (
    <div className="printer-stage" style={{ zoom: settings.scale }}>
      <div className="printer-column">
        <Printer
          t={t}
          settings={settings}
          nextSerial={state.nextSerial}
          phase={job?.phase ?? 'idle'}
          title={title}
          content={content}
          format={format}
          activeCount={activeCount}
          archivedCount={archived.length}
          activePanel={panel}
          showWindowControls={isDesktopWindow}
          onTitleChange={setTitle}
          onContentChange={setContent}
          onFormatChange={(nextFormat) => {
            playClickSound(sound);
            setFormat(nextFormat);
          }}
          onPrint={() => void handlePrint()}
          onTear={() => void tearCurrent()}
          onRetract={handleRetract}
          onTogglePanel={togglePanel}
          onToggleStack={() => {
            if (activeCount === 0) return;
            playClickSound(sound);
            onToggleStack();
          }}
          onToggleSound={() => {
            playClickSound(!sound);
            void actions.updateSettings({ soundEnabled: !sound });
          }}
          onTogglePin={() => {
            playClickSound(sound);
            void actions.updateSettings({ printerPinned: !settings.printerPinned });
          }}
          onMinimize={onMinimize}
          onCloseWindow={onCloseWindow}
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

      {panel && (
        <aside
          className={`side-panel side-panel--${settings.printerColor}`}
          style={panelStyle}
          aria-label={panel === 'settings' ? t.settings.title : t.archive.title}
        >
          <header className="side-panel__head">
            <h2>{panel === 'settings' ? t.settings.title : t.archive.title}</h2>
            <button type="button" className="icon-btn" onClick={() => closePanel(true)} aria-label={t.close} title={t.close}>
              <X size={14} strokeWidth={2.2} />
            </button>
          </header>
          {panel === 'settings' ? (
            <SettingsPanel
              t={t}
              settings={settings}
              shortcutError={shortcutError}
              isDesktopWindow={isDesktopWindow}
              onChange={(patch) => {
                playClickSound(sound);
                if (typeof patch.autostart === 'boolean') {
                  const targetState = patch.autostart;
                  void syncAutostart(targetState).then((ok) => {
                    if (ok) {
                      void actions.updateSettings({ autostart: targetState });
                    }
                  });
                  return;
                }
                void actions.updateSettings(patch);
              }}
              onShortcutsChange={(next) => void handleShortcutsChange(next)}
              onRestoreGlobalShortcuts={handleRestoreGlobalShortcuts}
              onExitApp={onExitApp}
            />
          ) : (
            <ArchivePanel
              t={t}
              receipts={archived}
              onRestore={(id) => {
                playClickSound(sound);
                void actions.restoreReceipt(id);
              }}
              onDelete={(id) => void actions.deleteReceipt(id)}
              onClearAll={() => void actions.clearArchived()}
            />
          )}
        </aside>
      )}
    </div>
  );
}
