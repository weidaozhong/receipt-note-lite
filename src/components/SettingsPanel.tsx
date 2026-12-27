import { useState, type CSSProperties, type ReactNode } from 'react';
import { Palette, Power, Settings2 } from 'lucide-react';
import type {
  AccentStyleId,
  AppSettings,
  CloseActionId,
  FontFamilyId,
  LanguageId,
  PaperColorId,
  PrinterColorId,
  ReceiptWidthId,
  ShortcutMap,
  TextSizeId,
} from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import { ACCENT_OPTIONS, FONT_FAMILY_CSS, PAPER_THEMES, PRINTER_THEMES, SCALE_OPTIONS } from '../constants/themes';
import { playClickSound } from '../utils/sound';
import { AccentOptionIcon } from './ReceiptAccent';
import { ShortcutEditor } from './ShortcutEditor';

interface SettingsPanelProps {
  t: I18nStrings;
  settings: AppSettings;
  shortcutError: string | null;
  isDesktopWindow: boolean;
  onChange: (patch: Partial<AppSettings>) => void;
  onShortcutsChange: (next: ShortcutMap) => void;
  onRestoreGlobalShortcuts: () => void;
  onExitApp: () => void;
}

const PRINTER_ORDER: PrinterColorId[] = ['cream', 'matcha', 'persimmon', 'mist', 'sakura', 'obsidian'];
const PAPER_ORDER: PaperColorId[] = ['thermal', 'vintage', 'blush', 'mint', 'kraft'];
const FONT_ORDER: FontFamilyId[] = ['mono', 'serif', 'sans'];
const SIZE_ORDER: { id: TextSizeId; px: number }[] = [
  { id: 'sm', px: 11 },
  { id: 'md', px: 13.5 },
  { id: 'lg', px: 16 },
];
const WIDTH_ORDER: { id: ReceiptWidthId; label: string; barPx: number }[] = [
  { id: 'narrow', label: '58', barPx: 12 },
  { id: 'standard', label: '68', barPx: 17 },
  { id: 'wide', label: '80', barPx: 22 },
];
const LANGUAGE_OPTIONS: { id: LanguageId; label: string }[] = [
  { id: 'zh-CN', label: '简体' },
  { id: 'zh-TW', label: '繁體' },
  { id: 'en', label: 'EN' },
  { id: 'ja', label: '日本語' },
];

function Segmented<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { id: T; label: ReactNode; title?: string }[];
  onChange: (id: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map((option) => (
        <button
          key={String(option.id)}
          type="button"
          role="radio"
          aria-checked={value === option.id}
          title={option.title}
          aria-label={option.title}
          className={`segmented__item ${value === option.id ? 'is-selected' : ''}`}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="panel-field">
      <div className="panel-field__label">{label}</div>
      {children}
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <label className="toggle-row">
      <span>{label}</span>
      <input type="checkbox" className="toggle" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

/**
 * 双页签自定义面板（外观 / 系统）：高度与打印机本体齐平，适配高缩放笔记本屏
 * 胶带贴纸、字号阶梯与纸宽均采用直观图标化控件
 */
export function SettingsPanel({
  t,
  settings,
  shortcutError,
  isDesktopWindow,
  onChange,
  onShortcutsChange,
  onRestoreGlobalShortcuts,
  onExitApp,
}: SettingsPanelProps) {
  const s = t.settings;
  const [tab, setTab] = useState<'appearance' | 'system'>('appearance');

  return (
    <div className="panel-body">
      <div className="panel-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'appearance'}
          className={`panel-tabs__btn ${tab === 'appearance' ? 'is-selected' : ''}`}
          onClick={() => {
            if (tab !== 'appearance') playClickSound(settings.soundEnabled);
            setTab('appearance');
          }}
        >
          <Palette size={13} strokeWidth={2} aria-hidden="true" />
          <span>{s.tabAppearance}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'system'}
          className={`panel-tabs__btn ${tab === 'system' ? 'is-selected' : ''}`}
          onClick={() => {
            if (tab !== 'system') playClickSound(settings.soundEnabled);
            setTab('system');
          }}
        >
          <Settings2 size={13} strokeWidth={2} aria-hidden="true" />
          <span>{s.tabSystem}</span>
        </button>
      </div>

      {tab === 'appearance' ? (
        <div className="panel-tab-content">
          <div className="panel-pair">
            <Field label={s.printerColor}>
              <div className="swatch-row" role="radiogroup">
                {PRINTER_ORDER.map((id) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={settings.printerColor === id}
                    className={`shell-swatch ${settings.printerColor === id ? 'is-selected' : ''}`}
                    style={{ '--swatch': PRINTER_THEMES[id].swatch, '--swatch-btn': PRINTER_THEMES[id].accentButton } as CSSProperties}
                    title={s.printerNames[id]}
                    aria-label={s.printerNames[id]}
                    onClick={() => onChange({ printerColor: id })}
                  />
                ))}
              </div>
            </Field>

            <Field label={s.paperColor}>
              <div className="swatch-row" role="radiogroup">
                {PAPER_ORDER.map((id) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={settings.paperColor === id}
                    className={`paper-swatch paper-swatch--lg ${settings.paperColor === id ? 'is-selected' : ''}`}
                    style={{ background: PAPER_THEMES[id].swatch }}
                    title={s.paperNames[id]}
                    aria-label={s.paperNames[id]}
                    onClick={() => onChange({ paperColor: id })}
                  />
                ))}
              </div>
            </Field>
          </div>

          <Field label={s.fontFamily}>
            <Segmented
              value={settings.fontFamily}
              options={FONT_ORDER.map((id) => ({
                id,
                title: s.fonts[id],
                label: <span style={{ fontFamily: FONT_FAMILY_CSS[id] }}>{s.fonts[id]}</span>,
              }))}
              onChange={(fontFamily) => onChange({ fontFamily })}
            />
          </Field>

          <div className="panel-row-2">
            <Field label={s.textSize}>
              <Segmented
                value={settings.textSize}
                options={SIZE_ORDER.map(({ id, px }) => ({
                  id,
                  title: s.sizes[id],
                  label: (
                    <span className="size-glyph" style={{ fontSize: `${px}px` }}>
                      A
                    </span>
                  ),
                }))}
                onChange={(textSize) => onChange({ textSize })}
              />
            </Field>
            <Field label={s.receiptWidth}>
              <Segmented
                value={settings.receiptWidth}
                options={WIDTH_ORDER.map(({ id, label, barPx }) => ({
                  id,
                  title: s.widths[id],
                  label: (
                    <span className="width-glyph">
                      <span className="width-glyph__bar" style={{ width: `${barPx}px` }} />
                      <span className="width-glyph__num">{label}</span>
                    </span>
                  ),
                }))}
                onChange={(receiptWidth) => onChange({ receiptWidth })}
              />
            </Field>
          </div>

          <Field label={s.accent}>
            <div className="accent-icon-grid" role="radiogroup">
              {ACCENT_OPTIONS.map((id: AccentStyleId) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={settings.accent === id}
                  title={s.accentNames[id]}
                  aria-label={s.accentNames[id]}
                  className={`accent-tile accent-chip--${id} ${settings.accent === id ? 'is-selected' : ''}`}
                  onClick={() => onChange({ accent: id })}
                >
                  <AccentOptionIcon accent={id} />
                </button>
              ))}
            </div>
          </Field>

          <Field label={s.details}>
            <div className="toggle-list">
              <Toggle label={s.showDateTime} checked={settings.showDateTime} onChange={(showDateTime) => onChange({ showDateTime })} />
              <Toggle label={s.showBarcode} checked={settings.showBarcode} onChange={(showBarcode) => onChange({ showBarcode })} />
              <Toggle label={s.sound} checked={settings.soundEnabled} onChange={(soundEnabled) => onChange({ soundEnabled })} />
            </div>
          </Field>
        </div>
      ) : (
        <div className="panel-tab-content">
          <div className="toggle-list">
            <Toggle label={s.autostart} checked={settings.autostart} onChange={(autostart) => onChange({ autostart })} />
            <Toggle
              label={s.defaultPinNewNote}
              checked={settings.defaultPinNewNote}
              onChange={(defaultPinNewNote) => onChange({ defaultPinNewNote })}
            />
          </div>

          <Field label={s.closeAction}>
            <Segmented<CloseActionId>
              value={settings.closeAction}
              options={[
                { id: 'tray', label: s.closeToTray },
                { id: 'exit', label: s.closeExit },
              ]}
              onChange={(closeAction) => onChange({ closeAction })}
            />
          </Field>

          <ShortcutEditor
            t={t}
            shortcuts={settings.shortcuts}
            systemError={shortcutError}
            onChange={onShortcutsChange}
            onRestoreGlobal={onRestoreGlobalShortcuts}
          />

          <Field label={s.language}>
            <Segmented value={settings.language} options={LANGUAGE_OPTIONS} onChange={(language) => onChange({ language })} />
          </Field>

          <Field label={s.scale}>
            <Segmented
              value={settings.scale}
              options={SCALE_OPTIONS.map((id) => ({ id, label: `${Math.round(id * 100)}%` }))}
              onChange={(scale) => onChange({ scale })}
            />
          </Field>

          {isDesktopWindow && (
            <button type="button" className="exit-app-btn" onClick={onExitApp}>
              <Power size={13} strokeWidth={2.1} aria-hidden="true" />
              <span>{t.exitApp}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
