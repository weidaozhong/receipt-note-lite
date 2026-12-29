import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import type { ListFormatId, ReceiptBlock } from '../types/receipt';
import {
  applyFormatToBlocks,
  blocksToPlainText,
  computeNumberedLabels,
  createTextBlock,
  pickSmartBatchFormatIds,
  textToBlocks,
} from '../utils/blocks';
import { ReceiptImage } from './ReceiptImage';

export interface RichReceiptEditorHandle {
  focus: (position?: 'start' | 'end') => void;
  applyFormat: (format: ListFormatId) => void;
  getCursorAnchor: () => { blockId: string | null; offset: number | null };
  focusBlock: (blockId: string, offset?: number) => void;
}

interface RichReceiptEditorProps {
  blocks: ReceiptBlock[];
  placeholder: string;
  removeImageLabel: string;
  moveUpLabel: string;
  moveDownLabel: string;
  /** 紧凑模式用于小票原位编辑 */
  compact?: boolean;
  /** 打开已有小票编辑时，未手动点选特定行前切换格式会作用于整张小票，避免只改第一行 */
  wholeNoteByDefault?: boolean;
  onChange: (nextBlocks: ReceiptBlock[]) => void;
  onActiveFormatChange?: (format: ListFormatId) => void;
  onPasteImages?: (files: File[], anchor: { blockId: string | null; offset: number | null }) => void;
  onShortcutKeyDown?: (event: ReactKeyboardEvent<HTMLTextAreaElement>) => boolean;
}

const SHORTCUT_FORMAT_MAP: Record<string, ListFormatId> = {
  '1': 'plain',
  '2': 'checklist',
  '3': 'bullet',
  '4': 'dash',
  '5': 'numbered',
};

/**
 * 识别纯文本块行首 Markdown 快捷触发（如 "1. "、"1、"、"- "、"* "、"-- "、"[] "、"【】 "）
 */
function detectMarkdownTrigger(text: string): { kind: ListFormatId; stripped: string } | null {
  const numMatch = text.match(/^\d+[.、]\s(.*)$/s);
  if (numMatch) return { kind: 'numbered', stripped: numMatch[1] };
  const dashMatch = text.match(/^--\s(.*)$/s);
  if (dashMatch) return { kind: 'dash', stripped: dashMatch[1] };
  const bulletMatch = text.match(/^[-*]\s(.*)$/s);
  if (bulletMatch) return { kind: 'bullet', stripped: bulletMatch[1] };
  const checkMatch = text.match(/^(?:\[\]|\[ \]|【】)\s(.*)$/s);
  if (checkMatch) return { kind: 'checklist', stripped: checkMatch[1] };
  return null;
}

/**
 * 单行自增高文本输入（零 contentEditable 中文输入法坑，配合左侧真勾选框/圆点/编号实现真正悬挂缩进）
 */
function AutoGrowLine({
  value,
  placeholder,
  checked,
  inputRef,
  onFocus,
  onClick,
  onChange,
  onKeyDown,
  onPaste,
}: {
  value: string;
  placeholder?: string;
  checked?: boolean;
  inputRef: (el: HTMLTextAreaElement | null) => void;
  onFocus: () => void;
  onClick: (event: React.MouseEvent<HTMLTextAreaElement>) => void;
  onChange: (next: string) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste: (event: ReactClipboardEvent<HTMLTextAreaElement>) => void;
}) {
  const localRef = useRef<HTMLTextAreaElement | null>(null);

  const syncHeight = useCallback(() => {
    const el = localRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  useLayoutEffect(() => {
    syncHeight();
  }, [value, syncHeight]);

  useEffect(() => {
    const el = localRef.current;
    if (!el) return;
    const ro = new ResizeObserver(syncHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncHeight]);

  return (
    <textarea
      ref={(el) => {
        localRef.current = el;
        inputRef(el);
      }}
      className={`rich-block__input ${checked ? 'is-checked' : ''}`}
      rows={1}
      value={value}
      placeholder={placeholder}
      aria-label={placeholder ?? '便签正文'}
      spellCheck={false}
      data-no-drag=""
      onFocus={onFocus}
      onClick={onClick}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
    />
  );
}

/**
 * 所见即所得富文本图文混排编辑器：
 * - 真视觉复选框、真悬挂缩进圆点/短横/连续编号（绝不露出原始 [ ] 字符）
 * - 支持图片插入任意段落之间（↑/↓ 微调位置、× 移除）
 * - 支持单行切换、Shift+点击多行、Ctrl+A 全选切换与整票切换
 */
export const RichReceiptEditor = forwardRef<RichReceiptEditorHandle, RichReceiptEditorProps>(
  function RichReceiptEditor(
    {
      blocks,
      placeholder,
      removeImageLabel,
      moveUpLabel,
      moveDownLabel,
      compact = false,
      wholeNoteByDefault = false,
      onChange,
      onActiveFormatChange,
      onPasteImages,
      onShortcutKeyDown,
    },
    ref,
  ) {
    const [activeBlockId, setActiveBlockId] = useState<string | null>(() => blocks.find((b) => b.type === 'text')?.id ?? null);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
    const [dragSelecting, setDragSelecting] = useState(false);
    const [userPickedLine, setUserPickedLine] = useState(!wholeNoteByDefault);
    const selectionAnchorIdRef = useRef<string | null>(null);
    const inputMapRef = useRef<Map<string, HTMLTextAreaElement>>(new Map());
    const blockRowMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
    const mouseDragSelectRef = useRef<{ anchorIndex: number; anchorId: string; active: boolean } | null>(null);
    const suppressNextClickRef = useRef(false);
    const lastCursorRef = useRef<{ blockId: string | null; offset: number | null }>({ blockId: null, offset: null });
    const pendingFocusRef = useRef<{ blockId: string; offset: number } | null>(null);

    const safeBlocks = useMemo(() => (blocks.length > 0 ? blocks : [createTextBlock()]), [blocks]);
    const safeBlocksRef = useRef(safeBlocks);
    safeBlocksRef.current = safeBlocks;
    const numberedLabels = useMemo(() => computeNumberedLabels(safeBlocks), [safeBlocks]);

    // 鼠标按住跨行拖选多块：仅在指针越出起手行时切入多块联动选区，单行内原生划选字词不受影响
    useEffect(() => {
      const handleWindowMouseMove = (event: MouseEvent) => {
        const drag = mouseDragSelectRef.current;
        if (!drag) return;
        if ((event.buttons & 1) === 0) {
          mouseDragSelectRef.current = null;
          return;
        }
        const list = safeBlocksRef.current;
        if (list.length < 2) return;

        let hoverIdx = -1;
        let firstTop = Infinity;
        let lastBottom = -Infinity;
        let nearestIdx = drag.anchorIndex;
        let nearestDist = Infinity;

        for (let i = 0; i < list.length; i += 1) {
          const rowEl = blockRowMapRef.current.get(list[i].id);
          if (!rowEl) continue;
          const rect = rowEl.getBoundingClientRect();
          if (rect.top < firstTop) firstTop = rect.top;
          if (rect.bottom > lastBottom) lastBottom = rect.bottom;
          if (event.clientY >= rect.top && event.clientY <= rect.bottom) {
            hoverIdx = i;
            break;
          }
          const mid = (rect.top + rect.bottom) / 2;
          const dist = Math.abs(event.clientY - mid);
          if (dist < nearestDist) {
            nearestDist = dist;
            nearestIdx = i;
          }
        }

        if (hoverIdx === -1) {
          if (event.clientY < firstTop) hoverIdx = 0;
          else if (event.clientY > lastBottom) hoverIdx = list.length - 1;
          else hoverIdx = nearestIdx;
        }

        if (!drag.active && hoverIdx === drag.anchorIndex) return;

        if (!drag.active) {
          drag.active = true;
          selectionAnchorIdRef.current = drag.anchorId;
          setUserPickedLine(true);
          setDragSelecting(true);
        }

        // 每帧持续清空起手输入框的原生半截蓝选区，避免拖拽过程出现蓝字闪烁
        const anchorInput = inputMapRef.current.get(drag.anchorId);
        if (anchorInput) {
          const caret = anchorInput.selectionStart ?? 0;
          anchorInput.setSelectionRange(caret, caret);
        }
        window.getSelection()?.removeAllRanges();

        const lo = Math.min(drag.anchorIndex, hoverIdx);
        const hi = Math.max(drag.anchorIndex, hoverIdx);
        const nextSel = new Set<string>();
        for (let i = lo; i <= hi; i += 1) {
          nextSel.add(list[i].id);
        }
        setSelectedIds(nextSel);
      };

      const handleWindowMouseUp = () => {
        const drag = mouseDragSelectRef.current;
        mouseDragSelectRef.current = null;
        if (!drag?.active) return;
        setDragSelecting(false);
        suppressNextClickRef.current = true;
        // 保持焦点留在起手行输入框上，松手即可直接 Ctrl+C / Ctrl+X / Delete / 切换格式
        const anchorInput = inputMapRef.current.get(drag.anchorId);
        if (anchorInput) {
          anchorInput.focus();
          const caret = anchorInput.selectionStart ?? 0;
          anchorInput.setSelectionRange(caret, caret);
        }
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 0);
      };

      window.addEventListener('mousemove', handleWindowMouseMove);
      window.addEventListener('mouseup', handleWindowMouseUp);
      return () => {
        window.removeEventListener('mousemove', handleWindowMouseMove);
        window.removeEventListener('mouseup', handleWindowMouseUp);
      };
    }, []);

    // 块结构变化后自动聚焦目标行与光标位置
    useEffect(() => {
      const pending = pendingFocusRef.current;
      if (!pending) return;
      const el = inputMapRef.current.get(pending.blockId);
      if (el) {
        pendingFocusRef.current = null;
        el.focus();
        const pos = Math.max(0, Math.min(el.value.length, pending.offset));
        el.setSelectionRange(pos, pos);
        lastCursorRef.current = { blockId: pending.blockId, offset: pos };
      }
    }, [safeBlocks]);

    // 同步当前激活行 / 选中范围的格式到工具栏（智能批量跳过标题行时不会误回弹为纯文本）
    useEffect(() => {
      if (!onActiveFormatChange) return;
      if (selectedIds.size > 0) {
        const selectedTexts = safeBlocks.filter(
          (b): b is Extract<ReceiptBlock, { type: 'text' }> => b.type === 'text' && selectedIds.has(b.id),
        );
        const firstFormatted = selectedTexts.find((b) => b.kind !== 'plain') ?? selectedTexts[0];
        if (firstFormatted) onActiveFormatChange(firstFormatted.kind);
        return;
      }
      if (!userPickedLine && wholeNoteByDefault) {
        const firstFormatted = safeBlocks.find(
          (b): b is Extract<ReceiptBlock, { type: 'text' }> => b.type === 'text' && b.kind !== 'plain',
        );
        onActiveFormatChange(firstFormatted ? firstFormatted.kind : 'plain');
        return;
      }
      const target =
        safeBlocks.find((b) => b.id === activeBlockId && b.type === 'text') ??
        safeBlocks.find((b) => b.type === 'text');
      if (target && target.type === 'text') {
        onActiveFormatChange(target.kind);
      }
    }, [activeBlockId, onActiveFormatChange, safeBlocks, selectedIds, userPickedLine, wholeNoteByDefault]);

    const focusBlock = useCallback((blockId: string, offset?: number) => {
      setActiveBlockId(blockId);
      setUserPickedLine(true);
      const el = inputMapRef.current.get(blockId);
      if (el) {
        el.focus();
        const pos = offset === undefined ? el.value.length : Math.max(0, Math.min(el.value.length, offset));
        el.setSelectionRange(pos, pos);
        lastCursorRef.current = { blockId, offset: pos };
      } else {
        pendingFocusRef.current = { blockId, offset: offset ?? 0 };
      }
    }, []);

    const applyFormatInternal = useCallback(
      (targetFormat: ListFormatId) => {
        let textIds = new Set<string>();
        let skipLeadIn = false;

        if (selectedIds.size > 0) {
          textIds = new Set(selectedIds);
          skipLeadIn = selectedIds.size > 1;
        } else if (!userPickedLine && wholeNoteByDefault) {
          // 双击打开已有小票后未点选特定行时，智能仅格式化列表项（自动跳过「备选：」等引导标题及空行后的孤立单行备注）
          textIds = pickSmartBatchFormatIds(safeBlocks, targetFormat);
          skipLeadIn = true;
        } else {
          const targetId = activeBlockId ?? safeBlocks.find((b) => b.type === 'text')?.id;
          if (targetId) textIds.add(targetId);
        }

        if (textIds.size === 0) return;
        const next = applyFormatToBlocks(safeBlocks, textIds, targetFormat, skipLeadIn);
        onChange(next);
        onActiveFormatChange?.(targetFormat);
        // 若当前激活块因是引导标题行被跳过，则把焦点平滑移到第一个实际被格式化的行，避免视觉错位
        const formattedFirst = next.find(
          (b) => b.type === 'text' && textIds.has(b.id) && b.kind === targetFormat,
        );
        const keepId =
          activeBlockId && textIds.has(activeBlockId) && next.find((b) => b.id === activeBlockId && b.type === 'text' && b.kind === targetFormat)
            ? activeBlockId
            : formattedFirst?.id ?? activeBlockId ?? Array.from(textIds)[0];
        if (keepId) {
          setActiveBlockId(keepId);
          requestAnimationFrame(() => {
            const el = inputMapRef.current.get(keepId);
            if (el) el.focus();
          });
        }
      },
      [activeBlockId, onActiveFormatChange, onChange, safeBlocks, selectedIds, userPickedLine, wholeNoteByDefault],
    );

    useImperativeHandle(
      ref,
      () => ({
        focus: (position = 'end') => {
          const textBlocks = safeBlocks.filter((b) => b.type === 'text');
          const target = position === 'start' ? textBlocks[0] : textBlocks[textBlocks.length - 1];
          if (!target) return;
          const el = inputMapRef.current.get(target.id);
          if (el) {
            el.focus();
            const pos = position === 'start' ? 0 : el.value.length;
            el.setSelectionRange(pos, pos);
            setActiveBlockId(target.id);
            lastCursorRef.current = { blockId: target.id, offset: pos };
          }
        },
        applyFormat: applyFormatInternal,
        getCursorAnchor: () => {
          const activeId = activeBlockId ?? lastCursorRef.current.blockId;
          const el = activeId ? inputMapRef.current.get(activeId) : null;
          if (el) {
            return { blockId: activeId, offset: el.selectionStart ?? el.value.length };
          }
          return lastCursorRef.current;
        },
        focusBlock,
      }),
      [activeBlockId, applyFormatInternal, focusBlock, safeBlocks],
    );

    const updateTextBlock = (id: string, text: string) => {
      setUserPickedLine(true);
      selectionAnchorIdRef.current = id;
      if (selectedIds.size > 0) setSelectedIds(new Set());
      onChange(
        safeBlocks.map((b) => {
          if (b.id !== id || b.type !== 'text') return b;
          // 行首 Markdown 自动转真列表块（仅在纯文本块触发）
          if (b.kind === 'plain') {
            const trigger = detectMarkdownTrigger(text);
            if (trigger) {
              onActiveFormatChange?.(trigger.kind);
              pendingFocusRef.current = { blockId: id, offset: trigger.stripped.length };
              return {
                ...b,
                kind: trigger.kind,
                text: trigger.stripped,
                checked: trigger.kind === 'checklist' ? false : undefined,
              };
            }
          }
          return { ...b, text };
        }),
      );
    };

    const toggleBlockCheck = (id: string) => {
      onChange(
        safeBlocks.map((b) => (b.id === id && b.type === 'text' && b.kind === 'checklist' ? { ...b, checked: !b.checked } : b)),
      );
    };

    const removeImageBlock = (id: string) => {
      const filtered = safeBlocks.filter((b) => b.id !== id);
      onChange(filtered.length > 0 ? filtered : [createTextBlock()]);
    };

    const moveImageBlock = (index: number, delta: -1 | 1) => {
      const targetIndex = index + delta;
      if (targetIndex < 0 || targetIndex >= safeBlocks.length) return;
      const next = [...safeBlocks];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      onChange(next);
    };

    const handleBlockPaste = (blockIndex: number, blockId: string, event: ReactClipboardEvent<HTMLTextAreaElement>) => {
      const items = event.clipboardData?.items;
      if (items) {
        const imageFiles: File[] = [];
        for (const item of Array.from(items)) {
          if (item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) imageFiles.push(file);
          }
        }
        if (imageFiles.length > 0) {
          event.preventDefault();
          const el = event.currentTarget;
          const anchor = { blockId, offset: el.selectionStart ?? el.value.length };
          lastCursorRef.current = anchor;
          onPasteImages?.(imageFiles, anchor);
          return;
        }
      }

      // 粘贴文本：若当前处于多块选中态，直接用粘贴内容整体替换全部选中块；否则多行拆分并识别列表前缀
      const pastedText = event.clipboardData?.getData('text/plain') ?? '';
      if (selectedIds.size > 1 && pastedText.length > 0) {
        event.preventDefault();
        const normalized = pastedText.replace(/\r\n/g, '\n');
        const incoming = textToBlocks(normalized, 'plain');
        const firstSelectedIdx = safeBlocks.findIndex((b) => selectedIds.has(b.id));
        const kept = safeBlocks.filter((b) => !selectedIds.has(b.id));
        const insertAt = Math.max(0, Math.min(kept.length, firstSelectedIdx));
        kept.splice(insertAt, 0, ...incoming);
        const lastNew = incoming[incoming.length - 1];
        setSelectedIds(new Set());
        if (lastNew && lastNew.type === 'text') {
          pendingFocusRef.current = { blockId: lastNew.id, offset: lastNew.text.length };
          setActiveBlockId(lastNew.id);
        }
        onChange(kept.length > 0 ? kept : [createTextBlock()]);
        return;
      }
      if (!pastedText.includes('\n')) return;
      event.preventDefault();
      const el = event.currentTarget;
      const curBlock = safeBlocks[blockIndex];
      if (!curBlock || curBlock.type !== 'text') return;

      const start = el.selectionStart ?? curBlock.text.length;
      const end = el.selectionEnd ?? curBlock.text.length;
      const before = curBlock.text.slice(0, start);
      const after = curBlock.text.slice(end);
      const normalized = pastedText.replace(/\r\n/g, '\n');
      const incoming = textToBlocks(normalized, 'plain');

      const merged: ReceiptBlock[] = [];
      incoming.forEach((inc, i) => {
        if (inc.type !== 'text') return;
        if (i === 0 && before.length > 0) {
          merged.push({ ...curBlock, text: before + inc.text });
        } else if (i === incoming.length - 1 && after.length > 0) {
          merged.push({ ...inc, text: inc.text + after });
        } else {
          merged.push(inc);
        }
      });

      const next = [...safeBlocks];
      next.splice(blockIndex, 1, ...merged);
      const lastNew = merged[merged.length - 1];
      if (lastNew && lastNew.type === 'text') {
        const offset = Math.max(0, lastNew.text.length - after.length);
        pendingFocusRef.current = { blockId: lastNew.id, offset };
        setActiveBlockId(lastNew.id);
      }
      // 刚刚整段粘贴多行文本时默认选中这些新块，方便用户立刻一键转清单/编号
      if (merged.length > 1 && before.length === 0 && after.length === 0) {
        setSelectedIds(new Set(merged.map((m) => m.id)));
      }
      onChange(next);
    };

    const handleBlockKeyDown = (blockIndex: number, block: Extract<ReceiptBlock, { type: 'text' }>, event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
      if (onShortcutKeyDown?.(event)) return;

      const el = event.currentTarget;
      const selStart = el.selectionStart ?? 0;
      const selEnd = el.selectionEnd ?? 0;

      // Ctrl+1 ~ Ctrl+5 快捷切换当前行/选中行格式（1 纯文本、2 清单、3 圆点、4 短横、5 编号）
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key in SHORTCUT_FORMAT_MAP) {
        event.preventDefault();
        applyFormatInternal(SHORTCUT_FORMAT_MAP[event.key]);
        return;
      }

      // Shift+ArrowUp / Shift+ArrowDown 跨块连续扩选多行，方便纯键盘批量切换格式
      if (event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        const dir = event.key === 'ArrowUp' ? -1 : 1;
        let neighborIdx = -1;
        for (let i = blockIndex + dir; i >= 0 && i < safeBlocks.length; i += dir) {
          if (safeBlocks[i].type === 'text') {
            neighborIdx = i;
            break;
          }
        }
        if (neighborIdx !== -1) {
          const atEdge =
            (dir === -1 && selStart === 0) ||
            (dir === 1 && selEnd === el.value.length) ||
            selectedIds.size > 0;
          if (atEdge) {
            event.preventDefault();
            const anchorId = selectionAnchorIdRef.current ?? block.id;
            selectionAnchorIdRef.current = anchorId;
            const anchorIdx = Math.max(0, safeBlocks.findIndex((b) => b.id === anchorId));
            const lo = Math.min(anchorIdx, neighborIdx);
            const hi = Math.max(anchorIdx, neighborIdx);
            const nextSel = new Set<string>();
            for (let i = lo; i <= hi; i += 1) {
              if (safeBlocks[i].type === 'text') nextSel.add(safeBlocks[i].id);
            }
            setSelectedIds(nextSel);
            const targetBlock = safeBlocks[neighborIdx];
            if (targetBlock.type === 'text') {
              focusBlock(targetBlock.id, dir === -1 ? 0 : targetBlock.text.length);
            }
            return;
          }
        }
      }

      // Ctrl+A：首次全选当前行，再次全选整张小票所有块（方便一键切换整张小票格式）
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
        if (selStart === 0 && selEnd === el.value.length && safeBlocks.filter((b) => b.type === 'text').length > 1) {
          event.preventDefault();
          setSelectedIds(new Set(safeBlocks.filter((b) => b.type === 'text').map((b) => b.id)));
        }
        return;
      }

      // 多块选中状态下按 Ctrl+C 复制全部选中块文本
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && selectedIds.size > 1) {
        event.preventDefault();
        const picked = safeBlocks.filter((b) => selectedIds.has(b.id));
        const plain = blocksToPlainText('', picked);
        if (plain) void navigator.clipboard?.writeText(plain).catch(() => undefined);
        return;
      }

      // 多块选中状态下按 Ctrl+X 剪切全部选中块（复制文本并删除选中块）
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'x' && selectedIds.size > 1) {
        event.preventDefault();
        const picked = safeBlocks.filter((b) => selectedIds.has(b.id));
        const plain = blocksToPlainText('', picked);
        if (plain) void navigator.clipboard?.writeText(plain).catch(() => undefined);
        const remaining = safeBlocks.filter((b) => !selectedIds.has(b.id));
        const nextBlocks = remaining.length > 0 ? remaining : [createTextBlock()];
        const focusTarget = nextBlocks.find((b) => b.type === 'text') ?? nextBlocks[0];
        setSelectedIds(new Set());
        if (focusTarget) {
          pendingFocusRef.current = { blockId: focusTarget.id, offset: 0 };
          setActiveBlockId(focusTarget.id);
        }
        onChange(nextBlocks);
        return;
      }

      // 多块选中状态下按 Backspace / Delete 一次性删除全部选中块
      if ((event.key === 'Backspace' || event.key === 'Delete') && selectedIds.size > 1) {
        event.preventDefault();
        const remaining = safeBlocks.filter((b) => !selectedIds.has(b.id));
        const nextBlocks = remaining.length > 0 ? remaining : [createTextBlock()];
        const focusTarget = nextBlocks.find((b) => b.type === 'text') ?? nextBlocks[0];
        setSelectedIds(new Set());
        if (focusTarget) {
          pendingFocusRef.current = { blockId: focusTarget.id, offset: 0 };
          setActiveBlockId(focusTarget.id);
        }
        onChange(nextBlocks);
        return;
      }

      // Esc 取消多块选中
      if (event.key === 'Escape' && selectedIds.size > 0) {
        setSelectedIds(new Set());
        return;
      }

      // Enter：在当前光标处拆分新块并延续当前列表格式；空列表项再按回车退出列表恢复纯文本
      if (
        event.key === 'Enter' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        !event.altKey &&
        !event.nativeEvent.isComposing
      ) {
        event.preventDefault();
        setUserPickedLine(true);
        if (selectedIds.size > 0) setSelectedIds(new Set());

        if (block.kind !== 'plain' && block.text.trim().length === 0 && selStart === 0 && selEnd === 0) {
          onChange(safeBlocks.map((b) => (b.id === block.id ? { ...block, kind: 'plain', checked: undefined } : b)));
          return;
        }

        const before = block.text.slice(0, selStart);
        const after = block.text.slice(selEnd);
        const newBlock = createTextBlock(after, block.kind, false);
        const next = [...safeBlocks];
        next[blockIndex] = { ...block, text: before };
        next.splice(blockIndex + 1, 0, newBlock);
        pendingFocusRef.current = { blockId: newBlock.id, offset: 0 };
        setActiveBlockId(newBlock.id);
        onChange(next);
        return;
      }

      // Backspace 在行首：先退回纯文本，再与上一文本块合并（或删除上方图片块）
      if (event.key === 'Backspace' && selStart === 0 && selEnd === 0) {
        setUserPickedLine(true);
        if (block.kind !== 'plain') {
          event.preventDefault();
          onChange(safeBlocks.map((b) => (b.id === block.id ? { ...block, kind: 'plain', checked: undefined } : b)));
          return;
        }
        if (blockIndex > 0) {
          event.preventDefault();
          const prev = safeBlocks[blockIndex - 1];
          const next = [...safeBlocks];
          if (prev.type === 'image') {
            next.splice(blockIndex - 1, 1);
            onChange(next);
            return;
          }
          const joinPos = prev.text.length;
          next[blockIndex - 1] = { ...prev, text: prev.text + block.text };
          next.splice(blockIndex, 1);
          pendingFocusRef.current = { blockId: prev.id, offset: joinPos };
          setActiveBlockId(prev.id);
          onChange(next);
        }
        return;
      }

      // ArrowUp / ArrowDown 在块首尾平滑跨行移动光标
      if (event.key === 'ArrowUp' && selStart === 0 && selEnd === 0) {
        for (let i = blockIndex - 1; i >= 0; i -= 1) {
          const prev = safeBlocks[i];
          if (prev.type === 'text') {
            event.preventDefault();
            focusBlock(prev.id, prev.text.length);
            break;
          }
        }
      } else if (event.key === 'ArrowDown' && selStart === el.value.length && selEnd === el.value.length) {
        for (let i = blockIndex + 1; i < safeBlocks.length; i += 1) {
          const next = safeBlocks[i];
          if (next.type === 'text') {
            event.preventDefault();
            focusBlock(next.id, 0);
            break;
          }
        }
      }
    };

    const handleBlockClick = (blockIndex: number, blockId: string, event: React.MouseEvent<HTMLTextAreaElement>) => {
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false;
        return;
      }
      setUserPickedLine(true);
      if (event.shiftKey && activeBlockId && activeBlockId !== blockId) {
        const anchorIdx = safeBlocks.findIndex((b) => b.id === activeBlockId);
        if (anchorIdx !== -1) {
          const lo = Math.min(anchorIdx, blockIndex);
          const hi = Math.max(anchorIdx, blockIndex);
          const nextSelected = new Set<string>();
          for (let i = lo; i <= hi; i += 1) {
            if (safeBlocks[i].type === 'text') nextSelected.add(safeBlocks[i].id);
          }
          setSelectedIds(nextSelected);
          return;
        }
      }
      if (selectedIds.size > 0) setSelectedIds(new Set());
      selectionAnchorIdRef.current = blockId;
      setActiveBlockId(blockId);
      const el = event.currentTarget;
      lastCursorRef.current = { blockId, offset: el.selectionStart ?? el.value.length };
    };

    const isEmptyAll = safeBlocks.length === 1 && safeBlocks[0].type === 'text' && safeBlocks[0].text.length === 0;

    return (
      <div
        className={`rich-editor ${compact ? 'rich-editor--compact' : ''} ${dragSelecting ? 'is-drag-selecting' : ''}`}
        onClick={(event) => {
          if (suppressNextClickRef.current) {
            suppressNextClickRef.current = false;
            return;
          }
          if (event.target === event.currentTarget) {
            // 点空白区域时聚焦到最后一行文字
            const textBlocks = safeBlocks.filter((b) => b.type === 'text');
            const last = textBlocks[textBlocks.length - 1];
            if (last) focusBlock(last.id, last.text.length);
          }
        }}
      >
        {safeBlocks.map((block, index) => {
          if (block.type === 'image') {
            const isImgSelected = selectedIds.has(block.id);
            return (
              <div
                key={block.id}
                ref={(el) => {
                  if (el) blockRowMapRef.current.set(block.id, el);
                  else blockRowMapRef.current.delete(block.id);
                }}
                className={`rich-block rich-block--image ${isImgSelected ? 'is-selected' : ''}`}
                data-no-drag=""
              >
                <div className="rich-image-card">
                  <ReceiptImage src={block.src} className="rich-image-card__img" />
                  <div className="rich-image-card__tools">
                    {index > 0 && (
                      <button
                        type="button"
                        className="rich-image-card__btn"
                        onClick={() => moveImageBlock(index, -1)}
                        title={moveUpLabel}
                        aria-label={moveUpLabel}
                      >
                        <ArrowUp size={11} strokeWidth={2.4} />
                      </button>
                    )}
                    {index < safeBlocks.length - 1 && (
                      <button
                        type="button"
                        className="rich-image-card__btn"
                        onClick={() => moveImageBlock(index, 1)}
                        title={moveDownLabel}
                        aria-label={moveDownLabel}
                      >
                        <ArrowDown size={11} strokeWidth={2.4} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="rich-image-card__btn rich-image-card__btn--del"
                      onClick={() => removeImageBlock(block.id)}
                      title={removeImageLabel}
                      aria-label={removeImageLabel}
                    >
                      <X size={11} strokeWidth={2.5} />
                    </button>
                  </div>
                </div>
              </div>
            );
          }

          const isSelected = selectedIds.has(block.id);
          const isActive = activeBlockId === block.id && userPickedLine && selectedIds.size === 0;
          const numLabel = block.kind === 'numbered' ? numberedLabels.get(block.id) ?? '1.' : '';

          return (
            <div
              key={block.id}
              ref={(el) => {
                if (el) blockRowMapRef.current.set(block.id, el);
                else blockRowMapRef.current.delete(block.id);
              }}
              className={`rich-block rich-block--text rich-block--${block.kind} ${isSelected ? 'is-selected' : ''} ${isActive && safeBlocks.length > 1 ? 'is-active' : ''}`}
              onMouseDown={(event) => {
                if (event.button !== 0 || event.shiftKey) return;
                if ((event.target as HTMLElement).closest('button')) return;
                mouseDragSelectRef.current = { anchorIndex: index, anchorId: block.id, active: false };
              }}
            >
              {block.kind === 'checklist' && (
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={Boolean(block.checked)}
                  className={`rich-block__check ${block.checked ? 'is-checked' : ''}`}
                  data-no-drag=""
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => toggleBlockCheck(block.id)}
                >
                  <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
                    <path
                      d="M2.2 6.4l2.4 2.3 5.2-5.6"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              )}
              {block.kind === 'bullet' && (
                <span className="rich-block__prefix" aria-hidden="true">
                  •
                </span>
              )}
              {block.kind === 'dash' && (
                <span className="rich-block__prefix" aria-hidden="true">
                  —
                </span>
              )}
              {block.kind === 'numbered' && (
                <span className="rich-block__prefix rich-block__prefix--num" aria-hidden="true">
                  {numLabel}
                </span>
              )}

              <AutoGrowLine
                value={block.text}
                placeholder={isEmptyAll && index === 0 ? placeholder : undefined}
                checked={block.kind === 'checklist' && Boolean(block.checked)}
                inputRef={(el) => {
                  if (el) inputMapRef.current.set(block.id, el);
                  else inputMapRef.current.delete(block.id);
                }}
                onFocus={() => {
                  setActiveBlockId(block.id);
                  const el = inputMapRef.current.get(block.id);
                  lastCursorRef.current = { blockId: block.id, offset: el?.selectionStart ?? block.text.length };
                }}
                onClick={(event) => handleBlockClick(index, block.id, event)}
                onChange={(nextText) => updateTextBlock(block.id, nextText)}
                onKeyDown={(event) => handleBlockKeyDown(index, block, event)}
                onPaste={(event) => handleBlockPaste(index, block.id, event)}
              />
            </div>
          );
        })}
      </div>
    );
  },
);
