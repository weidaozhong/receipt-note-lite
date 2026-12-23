import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { X } from 'lucide-react';
import type { ListFormatId, PersistedState, ReceiptItem, ShortcutMap } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import { PRINTER_THEMES } from '../constants/themes';
import type { ReceiptStoreActions } from '../hooks/use-receipt-store';
import { useDragIntent } from '../hooks/use-drag-intent';
import { playClickSound, playPaperTearSound, playPrintFeedSound } from '../utils/sound';
import { matchesShortcut } from '../utils/shortcuts';
import { startCurrentWindowDrag, syncAutostart, syncGlobalShortcuts } from '../utils/tauri-bridge';
import { Printer, type PrinterPanel, type PrintPhase } from './Printer';
import { ReceiptPaper } from './ReceiptPaper';
import { SettingsPanel } from './SettingsPanel';
import { ArchivePanel } from './ArchivePanel';

interface PrinterStageProps {
  state: PersistedState;
  actions: ReceiptStoreActions;
  t: I18nStrings;
  isDesktopWindow: boolean;
  /** 撕下后交给外层放置（桌面画布或独立窗口），resolve 后才收回机内纸条 */
  onTearOff: (receipt: ReceiptItem, paperRect: DOMRect) => Promise<void>;
  onToggleStack: () => void;
  onHide: () => void;
}

interface PrintJob {
  phase: Exclude<PrintPhase, 'idle'>;
  receipt: ReceiptItem;
}

function createReceiptId(): string {
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

const EXISTING_BULLET_RE = /^\s*(?:[-*•—]|\d+\.)\s+/;

/**
 * 规范化输入：去掉尾部空行；切换到带符号列表时自动清理重复的粘贴前缀
 */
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

/**
 * 退纸修改时把清单标记去掉，还原成用户原本输入的样子
 */
function stripChecklistMarkers(content: string): string {
  return content
    .split('\n')
    .map((line) => line.replace(/^\s*\[[ xX]\]\s*/, ''))
    .join('\n');
}

/**
 * 打印机舞台：机身 + 出纸 + 侧边面板，负责「输入 → 出纸 → 撕下」的完整状态机
 */
export function PrinterStage({ state, actions, t, isDesktopWindow, onTearOff, onToggleStack, onHide }: PrinterStageProps) {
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

  // 正在机口悬挂的未撕小票也实时响应样式微调，保证“点哪个立刻看得到”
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
      pinned: false,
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
  }, [content, format, settings, sound, state.nextSerial, tearCurrent, title]);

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

  // 监听自定义的机内快捷键（堆叠整理 / 键盘撕纸），避免在快捷键录入态时误触发
  useEffect(() => {
    const handleAppShortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-shortcut-recorder]')) return;

      if (matchesShortcut(event, settings.shortcuts.toggleStack)) {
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
  }, [onToggleStack, settings.shortcuts.printOrTear, settings.shortcuts.toggleStack, sound, tearCurrent]);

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

  const archived = state.receipts.filter((item) => item.archived);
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
          archivedCount={archived.length}
          activePanel={panel}
          showHideButton={isDesktopWindow}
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
          onHide={onHide}
          onBrandPointerDown={brandDrag.onPointerDown}
          onBrandPointerMove={brandDrag.onPointerMove}
          onBrandPointerUp={brandDrag.onPointerUp}
        />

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
