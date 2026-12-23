import type { ListFormatId } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';

const FORMAT_ORDER: ListFormatId[] = ['plain', 'checklist', 'bullet', 'dash', 'numbered'];

interface FormatPickerProps {
  value: ListFormatId;
  t: I18nStrings;
  compact?: boolean;
  onChange: (format: ListFormatId) => void;
}

/**
 * 列表排版格式分段选择器（打印机输入区与小票编辑态共用）
 */
export function FormatPicker({ value, t, compact, onChange }: FormatPickerProps) {
  return (
    <div className={`format-picker ${compact ? 'format-picker--compact' : ''}`} role="radiogroup">
      {FORMAT_ORDER.map((format) => (
        <button
          key={format}
          type="button"
          role="radio"
          aria-checked={value === format}
          className={`format-picker__item ${value === format ? 'is-selected' : ''}`}
          onClick={() => onChange(format)}
        >
          {t.formats[format]}
        </button>
      ))}
    </div>
  );
}
