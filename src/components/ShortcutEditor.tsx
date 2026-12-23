import { useEffect, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type { ShortcutActionId, ShortcutMap } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import { DEFAULT_SHORTCUTS, formatShortcutDisplay, recordShortcutFromEvent } from '../utils/shortcuts';
import { pauseGlobalShortcuts } from '../utils/tauri-bridge';

interface ShortcutEditorProps {
  t: I18nStrings;
  shortcuts: ShortcutMap;
  systemError: string | null;
  onChange: (next: ShortcutMap) => void;
  onRestoreGlobal: () => void;
}

const ACTION_ROWS: { id: ShortcutActionId; isGlobal: boolean }[] = [
  { id: 'togglePrinter', isGlobal: true },
  { id: 'toggleAllNotes', isGlobal: true },
  { id: 'printOrTear', isGlobal: false },
  { id: 'toggleStack', isGlobal: false },
];

/**
 * 交互式快捷键录入面板：点击任意操作键帽即可按下新组合键，自动判重、支持清除与一键恢复默认
 */
export function ShortcutEditor({ t, shortcuts, systemError, onChange, onRestoreGlobal }: ShortcutEditorProps) {
  const s = t.settings;
  const [recordingId, setRecordingId] = useState<ShortcutActionId | null>(null);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);

  const isDefault = ACTION_ROWS.every(({ id }) => shortcuts[id] === DEFAULT_SHORTCUTS[id]);

  useEffect(() => {
    if (!recordingId) return;

    // 录入开始时先暂停系统级全局快捷键，避免按到当前绑定的全局键直接隐藏窗口
    void pauseGlobalShortcuts();

    const handleKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();

      if (event.key === 'Escape') {
        setRecordingId(null);
        setConflictMsg(null);
        onRestoreGlobal();
        return;
      }

      if (event.key === 'Backspace' || event.key === 'Delete') {
        const next = { ...shortcuts, [recordingId]: '' };
        setRecordingId(null);
        setConflictMsg(null);
        onChange(next);
        return;
      }

      const isGlobal = recordingId === 'togglePrinter' || recordingId === 'toggleAllNotes';
      const recorded = recordShortcutFromEvent(event, isGlobal);
      if (!recorded) return;

      const duplicated = ACTION_ROWS.some(
        ({ id }) => id !== recordingId && shortcuts[id].toLowerCase() === recorded.toLowerCase(),
      );
      if (duplicated) {
        setConflictMsg(s.shortcutConflict);
        return;
      }

      setRecordingId(null);
      setConflictMsg(null);
      onChange({ ...shortcuts, [recordingId]: recorded });
    };

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-shortcut-recorder]')) return;
      setRecordingId(null);
      setConflictMsg(null);
      onRestoreGlobal();
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('pointerdown', handlePointerDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('pointerdown', handlePointerDown, true);
    };
  }, [onChange, onRestoreGlobal, recordingId, s.shortcutConflict, shortcuts]);

  const errorText = conflictMsg ?? systemError;

  return (
    <div className="panel-field" data-shortcut-recorder="">
      <div className="panel-field__head">
        <div className="panel-field__label">{s.shortcutsTitle}</div>
        {!isDefault && (
          <button
            type="button"
            className="shortcut-reset-btn"
            onClick={() => {
              setRecordingId(null);
              setConflictMsg(null);
              onChange({ ...DEFAULT_SHORTCUTS });
            }}
          >
            <RotateCcw size={11} strokeWidth={2.1} aria-hidden="true" />
            <span>{s.shortcutReset}</span>
          </button>
        )}
      </div>

      <div className="shortcut-list">
        {ACTION_ROWS.map(({ id, isGlobal }) => {
          const isRecording = recordingId === id;
          const value = shortcuts[id];
          return (
            <div key={id} className="shortcut-row">
              <span className="shortcut-row__label">
                <span>{s.shortcutActions[id]}</span>
                {isGlobal && <span className="shortcut-tag">{s.shortcutGlobalBadge}</span>}
              </span>
              <div className="shortcut-row__ctrl">
                <button
                  type="button"
                  className={`shortcut-keycap ${isRecording ? 'is-recording' : ''} ${!value ? 'is-empty' : ''}`}
                  aria-pressed={isRecording}
                  onClick={() => {
                    setConflictMsg(null);
                    if (isRecording) {
                      setRecordingId(null);
                      onRestoreGlobal();
                    } else {
                      setRecordingId(id);
                    }
                  }}
                >
                  {isRecording ? s.shortcutRecording : value ? formatShortcutDisplay(value) : s.shortcutUnset}
                </button>
                {value && !isRecording && (
                  <button
                    type="button"
                    className="shortcut-clear"
                    title={s.shortcutClear}
                    aria-label={s.shortcutClear}
                    onClick={() => {
                      setConflictMsg(null);
                      onChange({ ...shortcuts, [id]: '' });
                    }}
                  >
                    <X size={11} strokeWidth={2.2} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {errorText && <div className="shortcut-error" role="alert">{errorText}</div>}
    </div>
  );
}
