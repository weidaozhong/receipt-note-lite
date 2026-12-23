import type { CSSProperties, ReactNode } from 'react';
import type {
  AccentStyleId,
  AppSettings,
  FontFamilyId,
  LanguageId,
  PaperColorId,
  PrinterColorId,
  ReceiptWidthId,
  ShortcutMap,
  TextSizeId,
} from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import { ACCENT_OPTIONS, PAPER_THEMES, PRINTER_THEMES, SCALE_OPTIONS } from '../constants/themes';
import { AccentOptionIcon } from './ReceiptAccent';
import { ShortcutEditor } from './ShortcutEditor';

interface SettingsPanelProps {
  t: I18nStrings;
  settings: AppSettings;
  shortcutError: string | null;
  onChange: (patch: Partial<AppSettings>) => void;
  onShortcutsChange: (next: ShortcutMap) => void;
  onRestoreGlobalShortcuts: () => void;
}

const PRINTER_ORDER: PrinterColorId[] = ['cream', 'matcha', 'persimmon', 'mist', 'sakura', 'obsidian'];
const PAPER_ORDER: PaperColorId[] = ['thermal', 'vintage', 'blush', 'mint', 'kraft'];
const FONT_ORDER: FontFamilyId[] = ['mono', 'serif', 'sans'];
const SIZE_ORDER: TextSizeId[] = ['sm', 'md', 'lg'];
const WIDTH_ORDER: ReceiptWidthId[] = ['narrow', 'standard', 'wide'];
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
  options: { id: T; label: string }[];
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
 * 机身与纸张自定义面板：所有修改均实时同步到左侧打印机纸槽与出纸预览
 */
export function SettingsPanel({
  t,
  settings,
  shortcutError,
  onChange,
  onShortcutsChange,
  onRestoreGlobalShortcuts,
}: SettingsPanelProps) {
  const s = t.settings;

  return (
    <div className="panel-body">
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
        <Segmented value={settings.fontFamily} options={FONT_ORDER.map((id) => ({ id, label: s.fonts[id] }))} onChange={(fontFamily) => onChange({ fontFamily })} />
      </Field>

      <div className="panel-row-2">
        <Field label={s.textSize}>
          <Segmented value={settings.textSize} options={SIZE_ORDER.map((id) => ({ id, label: s.sizes[id] }))} onChange={(textSize) => onChange({ textSize })} />
        </Field>
        <Field label={s.receiptWidth}>
          <Segmented value={settings.receiptWidth} options={WIDTH_ORDER.map((id) => ({ id, label: s.widths[id].split(' ')[0] }))} onChange={(receiptWidth) => onChange({ receiptWidth })} />
        </Field>
      </div>

      <Field label={s.accent}>
        <div className="accent-grid" role="radiogroup">
          {ACCENT_OPTIONS.map((id: AccentStyleId) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={settings.accent === id}
              className={`accent-chip accent-chip--${id} ${settings.accent === id ? 'is-selected' : ''}`}
              onClick={() => onChange({ accent: id })}
            >
              <AccentOptionIcon accent={id} />
              <span>{s.accentNames[id]}</span>
            </button>
          ))}
        </div>
      </Field>

      <Field label={s.details}>
        <div className="toggle-list">
          <Toggle label={s.showDateTime} checked={settings.showDateTime} onChange={(showDateTime) => onChange({ showDateTime })} />
          <Toggle label={s.showBarcode} checked={settings.showBarcode} onChange={(showBarcode) => onChange({ showBarcode })} />
          <Toggle label={s.sound} checked={settings.soundEnabled} onChange={(soundEnabled) => onChange({ soundEnabled })} />
          <Toggle label={s.autostart} checked={settings.autostart} onChange={(autostart) => onChange({ autostart })} />
        </div>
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
        <Segmented value={settings.scale} options={SCALE_OPTIONS.map((id) => ({ id, label: `${Math.round(id * 100)}%` }))} onChange={(scale) => onChange({ scale })} />
      </Field>
    </div>
  );
}
