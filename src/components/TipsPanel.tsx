import { Image as ImageIcon, Layers, MousePointerClick, TextCursorInput } from 'lucide-react';
import type { AppSettings } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import { formatShortcutDisplay } from '../utils/shortcuts';

interface TipsPanelProps {
  t: I18nStrings;
  settings: AppSettings;
}

/**
 * 实用小 Tips 侧边抽屉：汇总高频快捷手感并动态反映用户当前绑定的快捷键，随时点开/Esc 关闭
 */
export function TipsPanel({ t, settings }: TipsPanelProps) {
  const togglePrinterKey = settings.shortcuts.togglePrinter
    ? formatShortcutDisplay(settings.shortcuts.togglePrinter)
    : '';
  const toggleNotesKey = settings.shortcuts.toggleAllNotes
    ? formatShortcutDisplay(settings.shortcuts.toggleAllNotes)
    : '';
  const stackKey = settings.shortcuts.toggleStack
    ? formatShortcutDisplay(settings.shortcuts.toggleStack)
    : '';

  const shortcutChips = [
    togglePrinterKey && { label: t.settings.shortcutActions.togglePrinter, key: togglePrinterKey },
    toggleNotesKey && { label: t.settings.shortcutActions.toggleAllNotes, key: toggleNotesKey },
    stackKey && { label: t.settings.shortcutActions.toggleStack, key: stackKey },
  ].filter((item): item is { label: string; key: string } => Boolean(item));

  return (
    <div className="panel-body tips-panel">
      <section className="tips-group">
        <h3 className="tips-group__title">
          <TextCursorInput size={13} strokeWidth={2} aria-hidden="true" />
          <span>{t.tipsSections.edit}</span>
        </h3>
        <ul className="tips-list">
          <li>{t.tipsItems.markdownPrefix}</li>
          <li>{t.tipsItems.multiSelect}</li>
        </ul>
      </section>

      <section className="tips-group">
        <h3 className="tips-group__title">
          <ImageIcon size={13} strokeWidth={2} aria-hidden="true" />
          <span>{t.tipsSections.image}</span>
        </h3>
        <ul className="tips-list">
          <li>{t.tipsItems.pasteOrDropImg}</li>
          <li>{t.tipsItems.imageQuickActions}</li>
        </ul>
      </section>

      <section className="tips-group">
        <h3 className="tips-group__title">
          <MousePointerClick size={13} strokeWidth={2} aria-hidden="true" />
          <span>{t.tipsSections.note}</span>
        </h3>
        <ul className="tips-list">
          <li>{t.tipsItems.noteResize}</li>
          <li>{t.tipsItems.noteCopyAndGlass}</li>
        </ul>
      </section>

      <section className="tips-group">
        <h3 className="tips-group__title">
          <Layers size={13} strokeWidth={2} aria-hidden="true" />
          <span>{t.tipsSections.stack}</span>
        </h3>
        <ul className="tips-list">
          <li>{t.tipsItems.stackControls}</li>
          <li>{t.tipsItems.globalKeys}</li>
        </ul>
        {shortcutChips.length > 0 && (
          <div className="tips-keys">
            {shortcutChips.map((item) => (
              <div key={item.label} className="tips-key-row">
                <span className="tips-key-row__label">{item.label}</span>
                <kbd className="tips-key-row__kbd">{item.key}</kbd>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
