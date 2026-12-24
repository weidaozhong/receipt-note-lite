import { useMemo, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Archive,
  Layers,
  Minus,
  Pin,
  PinOff,
  Printer as PrinterIcon,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AppSettings, ListFormatId } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import { FONT_FAMILY_CSS, PAPER_THEMES, PRINTER_THEMES, TEXT_SIZE_PX } from '../constants/themes';
import { formatReceiptDateTime, formatSerialNumber, generateBarcodeBars, getLinePrefix } from '../utils/format';
import { formatShortcutDisplay, matchesShortcut } from '../utils/shortcuts';
import { FormatPicker } from './FormatPicker';
import { CutterBar } from './CutterBar';
import { ReceiptAccent } from './ReceiptAccent';

export type PrinterPanel = 'settings' | 'archive' | null;
export type PrintPhase = 'idle' | 'feeding' | 'ready' | 'handoff';

interface PrinterProps {
  t: I18nStrings;
  settings: AppSettings;
  nextSerial: number;
  phase: PrintPhase;
  title: string;
  content: string;
  format: ListFormatId;
  activeCount: number;
  archivedCount: number;
  activePanel: PrinterPanel;
  showWindowControls: boolean;
  onTitleChange: (value: string) => void;
  onContentChange: (value: string) => void;
  onFormatChange: (format: ListFormatId) => void;
  onPrint: () => void;
  onTear: () => void;
  onRetract: () => void;
  onTogglePanel: (panel: Exclude<PrinterPanel, null>) => void;
  onToggleStack: () => void;
  onToggleSound: () => void;
  onTogglePin: () => void;
  onMinimize: () => void;
  onCloseWindow: () => void;
  onBrandPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onBrandPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onBrandPointerUp: () => void;
}

/** 纸卷宽度在机内纸槽中的视觉比例，让 58/68/80mm 切换所见即所得 */
const WELL_WIDTH_RATIO = {
  narrow: '82%',
  standard: '91%',
  wide: '100%',
} as const;

/**
 * 复古热敏打印机机身：所见即所得纸槽 + 图标化控制栏 + 柔光切刀出纸口
 */
export function Printer(props: PrinterProps) {
  const { t, settings, nextSerial, phase, title, content, format, activeCount, archivedCount, activePanel } = props;
  const theme = PRINTER_THEMES[settings.printerColor] ?? PRINTER_THEMES.cream;
  const paper = PAPER_THEMES[settings.paperColor] ?? PAPER_THEMES.thermal;
  const canPrint = content.trim().length > 0 && phase !== 'feeding' && phase !== 'handoff';
  const gutterRef = useRef<HTMLDivElement | null>(null);

  const wellSerial = phase === 'idle' ? nextSerial : nextSerial + 1;
  const previewBars = useMemo(() => generateBarcodeBars(wellSerial, 37), [wellSerial]);
  const liveDateLabel = useMemo(() => formatReceiptDateTime(Date.now()), [wellSerial, settings.showDateTime]);

  const lines = useMemo(() => (content.length > 0 ? content.split('\n') : ['']), [content]);
  const isGhostLines = content.length === 0;
  const hasSticker = settings.accent.startsWith('sticker-');

  const closeTooltip =
    settings.closeAction === 'exit'
      ? t.exitApp
      : settings.shortcuts.togglePrinter
        ? `${t.hideToTray}（${formatShortcutDisplay(settings.shortcuts.togglePrinter)}）`
        : t.hideToTray;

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
    '--well-size': `${TEXT_SIZE_PX[settings.textSize] ?? 13.5}px`,
    '--well-sheet-width': WELL_WIDTH_RATIO[settings.receiptWidth] ?? '91%',
  } as CSSProperties;

  const ledState = phase === 'feeding' ? 'is-busy' : phase === 'ready' ? 'is-ready' : '';
  let nonEmptyIdx = -1;

  return (
    <section className={`printer printer--${settings.printerColor}`} style={shellStyle} aria-label={t.appName}>
      <header
        className="printer__top"
        onPointerDown={props.onBrandPointerDown}
        onPointerMove={props.onBrandPointerMove}
        onPointerUp={props.onBrandPointerUp}
      >
        <div className="printer__brand">
          <span className={`printer__led ${ledState}`} aria-hidden="true" />
          <div>
            <div className="printer__name">{t.appName}</div>
            <div className="printer__model">{t.tagline}</div>
          </div>
        </div>
        <div className="printer__tools">
          <button
            type="button"
            className={`tool-btn ${activePanel === 'settings' ? 'is-active' : ''}`}
            onClick={() => props.onTogglePanel('settings')}
            title={t.settingsButton}
            aria-label={t.settingsButton}
            aria-pressed={activePanel === 'settings'}
          >
            <SlidersHorizontal size={15} strokeWidth={1.9} />
          </button>
          <button
            type="button"
            className={`tool-btn ${activePanel === 'archive' ? 'is-active' : ''}`}
            onClick={() => props.onTogglePanel('archive')}
            title={t.archiveButton}
            aria-label={t.archiveButton}
            aria-pressed={activePanel === 'archive'}
          >
            <Archive size={15} strokeWidth={1.9} />
            {archivedCount > 0 && <span className="tool-btn__badge">{archivedCount > 99 ? '99' : archivedCount}</span>}
          </button>
          <button
            type="button"
            className={`tool-btn ${settings.stackedMode ? 'is-active' : ''}`}
            disabled={activeCount === 0}
            onClick={props.onToggleStack}
            title={activeCount === 0 ? t.noActiveNotes : settings.stackedMode ? t.unstackToggle : t.stackToggle}
            aria-label={activeCount === 0 ? t.noActiveNotes : settings.stackedMode ? t.unstackToggle : t.stackToggle}
            aria-pressed={settings.stackedMode}
          >
            <Layers size={15} strokeWidth={1.9} />
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={props.onToggleSound}
            title={settings.soundEnabled ? t.soundOn : t.soundOff}
            aria-label={settings.soundEnabled ? t.soundOn : t.soundOff}
            aria-pressed={settings.soundEnabled}
          >
            {settings.soundEnabled ? <Volume2 size={15} strokeWidth={1.9} /> : <VolumeX size={15} strokeWidth={1.9} />}
          </button>
          <button
            type="button"
            className={`tool-btn ${settings.printerPinned ? 'is-active' : ''}`}
            onClick={props.onTogglePin}
            title={t.pinPrinter}
            aria-label={t.pinPrinter}
            aria-pressed={settings.printerPinned}
          >
            {settings.printerPinned ? <Pin size={15} strokeWidth={1.9} /> : <PinOff size={15} strokeWidth={1.9} />}
          </button>

          {props.showWindowControls && (
            <>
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
            </>
          )}
        </div>
      </header>

      <div className="printer__bay">
        <div className={`printer__well ${hasSticker ? 'has-sticker' : ''}`}>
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
            onChange={(event) => props.onTitleChange(event.target.value)}
          />

          <div className={`printer__editor-row ${format !== 'plain' ? 'has-gutter' : ''}`}>
            {format !== 'plain' && (
              <div ref={gutterRef} className={`printer__gutter ${isGhostLines ? 'is-ghost' : ''}`} aria-hidden="true">
                {lines.map((line, index) => {
                  const hasText = isGhostLines || line.trim().length > 0;
                  if (!hasText) {
                    return <span key={index} className="printer__gutter-line" />;
                  }
                  nonEmptyIdx += 1;
                  if (format === 'checklist') {
                    return (
                      <span key={index} className="printer__gutter-line">
                        <span className="printer__gutter-box" />
                      </span>
                    );
                  }
                  return (
                    <span key={index} className="printer__gutter-line">
                      {getLinePrefix(format, nonEmptyIdx)}
                    </span>
                  );
                })}
              </div>
            )}
            <textarea
              className="printer__textarea"
              value={content}
              rows={4}
              maxLength={2000}
              placeholder={t.contentPlaceholder}
              spellCheck={false}
              onScroll={(event) => {
                if (gutterRef.current) {
                  gutterRef.current.scrollTop = event.currentTarget.scrollTop;
                }
              }}
              onChange={(event) => props.onContentChange(event.target.value)}
              onKeyDown={(event) => {
                if (matchesShortcut(event.nativeEvent, settings.shortcuts.printOrTear)) {
                  event.preventDefault();
                  if (canPrint) {
                    props.onPrint();
                  } else if (phase === 'ready') {
                    props.onTear();
                  }
                }
              }}
            />
          </div>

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

      <div className="printer__formats">
        <FormatPicker value={format} t={t} onChange={props.onFormatChange} />
      </div>

      <div className="printer__deck">
        <span className="printer__grille" aria-hidden="true" />
        <div className="printer__deck-info">
          {phase === 'ready' ? (
            <button
              type="button"
              className="retract-icon-btn"
              onClick={props.onRetract}
              title={t.retractPaper}
              aria-label={t.retractPaper}
            >
              <RotateCcw size={14} strokeWidth={2.1} aria-hidden="true" />
            </button>
          ) : (
            <span className="printer__hint">
              {settings.shortcuts.printOrTear ? formatShortcutDisplay(settings.shortcuts.printOrTear) : ''}
            </span>
          )}
        </div>
        <button
          type="button"
          className={`print-btn ${phase === 'feeding' ? 'is-busy' : ''}`}
          onClick={props.onPrint}
          disabled={!canPrint}
          title={t.printButton}
        >
          <PrinterIcon size={15} strokeWidth={2.2} aria-hidden="true" />
          <span>{phase === 'feeding' ? t.printing : t.printButton}</span>
        </button>
      </div>

      <div className="printer__mouth">
        <div className="printer__lip" aria-hidden="true">
          <span className="printer__lip-paper" />
        </div>
        <CutterBar
          enabled={phase === 'ready'}
          idleLabel="MINI-58 · THERMAL"
          hint={t.tearHint}
          tearLabel={t.tearAction}
          onTear={props.onTear}
        />
      </div>
    </section>
  );
}
