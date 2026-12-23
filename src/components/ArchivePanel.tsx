import { useState } from 'react';
import { ArchiveRestore, Trash2 } from 'lucide-react';
import type { ReceiptItem } from '../types/receipt';
import type { I18nStrings } from '../constants/i18n';
import { PAPER_THEMES } from '../constants/themes';
import { formatReceiptDateTime, formatSerialNumber, parseReceiptLines } from '../utils/format';

interface ArchivePanelProps {
  t: I18nStrings;
  receipts: ReceiptItem[];
  onRestore: (id: string) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
}

/**
 * 归档箱：恢复到桌面，单条二次确认删除，或一键清空全部归档
 */
export function ArchivePanel({ t, receipts, onRestore, onDelete, onClearAll }: ArchivePanelProps) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const sorted = [...receipts].sort((a, b) => b.updatedAt - a.updatedAt);

  if (sorted.length === 0) {
    return (
      <div className="panel-body">
        <p className="archive-empty">{t.emptyArchive}</p>
      </div>
    );
  }

  return (
    <div className="panel-body">
      <div className="archive-bar">
        <p className="panel-subtitle">{t.archive.subtitle}</p>
        {sorted.length > 1 && (
          <button
            type="button"
            className={`archive-clear-btn ${confirmClearAll ? 'is-confirming' : ''}`}
            onClick={() => {
              if (confirmClearAll) {
                onClearAll();
                setConfirmClearAll(false);
              } else {
                setConfirmClearAll(true);
              }
            }}
            onBlur={() => confirmClearAll && setConfirmClearAll(false)}
          >
            {confirmClearAll ? `${t.clearArchive}?` : t.clearArchive}
          </button>
        )}
      </div>
      <ul className="archive-list">
        {sorted.map((receipt) => {
          const firstLine = parseReceiptLines(receipt.content).find((line) => line.text.trim())?.text ?? '';
          const paper = PAPER_THEMES[receipt.paperColor] ?? PAPER_THEMES.thermal;
          const confirming = confirmId === receipt.id;
          return (
            <li key={receipt.id} className="archive-item">
              <span className="archive-item__paper" style={{ background: paper.bg }} aria-hidden="true" />
              <div className="archive-item__main">
                <div className="archive-item__title">{receipt.title.trim() || firstLine || '—'}</div>
                <div className="archive-item__meta">
                  {formatSerialNumber(receipt.serialNumber)} · {formatReceiptDateTime(receipt.createdAt)}
                </div>
              </div>
              <div className="archive-item__actions">
                <button type="button" className="icon-btn" onClick={() => onRestore(receipt.id)} title={t.restore} aria-label={t.restore}>
                  <ArchiveRestore size={14} strokeWidth={1.9} />
                </button>
                <button
                  type="button"
                  className={`icon-btn icon-btn--danger ${confirming ? 'is-confirming' : ''}`}
                  onClick={() => {
                    if (confirming) {
                      onDelete(receipt.id);
                      setConfirmId(null);
                    } else {
                      setConfirmId(receipt.id);
                    }
                  }}
                  onBlur={() => confirming && setConfirmId(null)}
                  title={t.deleteForever}
                  aria-label={t.deleteForever}
                >
                  <Trash2 size={14} strokeWidth={1.9} />
                  {confirming && <span>{t.deleteForever}?</span>}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
