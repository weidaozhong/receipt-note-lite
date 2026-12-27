import { AlignLeft, List, ListChecks, ListOrdered, Minus } from 'lucide-react';
import type { ListFormatId } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';

const FORMAT_ITEMS: { id: ListFormatId; icon: typeof AlignLeft }[] = [
  { id: 'plain', icon: AlignLeft },
  { id: 'checklist', icon: ListChecks },
  { id: 'bullet', icon: List },
  { id: 'dash', icon: Minus },
  { id: 'numbered', icon: ListOrdered },
];

interface FormatPickerProps {
  value: ListFormatId;
  t: I18nStrings;
  compact?: boolean;
  onChange: (format: ListFormatId) => void;
}

/**
 * 列表排版格式纯图标分段选择器（悬停显示名称提示，跨语言直观通用）
 */
export function FormatPicker({ value, t, compact, onChange }: FormatPickerProps) {
  const iconSize = compact ? 13 : 14;

  return (
    <div className={`format-picker ${compact ? 'format-picker--compact' : ''}`} role="radiogroup">
      {FORMAT_ITEMS.map(({ id, icon: Icon }) => {
        const label = t.formats[id];
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={value === id}
            aria-label={label}
            title={label}
            className={`format-picker__item ${value === id ? 'is-selected' : ''}`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onChange(id)}
          >
            <Icon size={iconSize} strokeWidth={2} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
