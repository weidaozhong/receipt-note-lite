import type { ShortcutMap } from '../types/receipt';

/**
 * 默认快捷键方案：全局键与机内键使用统一规范格式，同时兼容浏览器监听与 Tauri global-shortcut
 */
export const DEFAULT_SHORTCUTS: ShortcutMap = {
  togglePrinter: 'Alt+Shift+N',
  toggleAllNotes: 'Alt+Shift+H',
  printOrTear: 'Ctrl+Enter',
  toggleStack: 'Ctrl+Shift+S',
};

const MODIFIER_KEYS = new Set(['Control', 'Alt', 'Shift', 'Meta']);

/**
 * 将浏览器的 KeyboardEvent.code / key 映射为 Tauri global-shortcut 与前端通用的标准键名
 */
function normalizePrimaryKey(event: KeyboardEvent): string | null {
  if (MODIFIER_KEYS.has(event.key)) return null;

  const { code, key } = event;
  if (/^Key([A-Z])$/.test(code)) return code.slice(3);
  if (/^Digit([0-9])$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;

  const codeMap: Record<string, string> = {
    Enter: 'Enter',
    NumpadEnter: 'Enter',
    Space: 'Space',
    Tab: 'Tab',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Minus: 'Minus',
    Equal: 'Equal',
    BracketLeft: 'BracketLeft',
    BracketRight: 'BracketRight',
    Backslash: 'Backslash',
    Semicolon: 'Semicolon',
    Quote: 'Quote',
    Comma: 'Comma',
    Period: 'Period',
    Slash: 'Slash',
    Backquote: 'Backquote',
  };
  if (code in codeMap) return codeMap[code];

  if (key.length === 1 && /^[a-zA-Z0-9]$/.test(key)) {
    return key.toUpperCase();
  }
  return null;
}

/**
 * 从键盘事件提取规范化快捷键字符串；返回 null 表示按键不完整或不符合安全要求
 * @param requireModifier 全局快捷键要求带修饰键或使用功能键 F1-F12，避免劫持普通打字
 */
export function recordShortcutFromEvent(event: KeyboardEvent, requireModifier: boolean): string | null {
  const primary = normalizePrimaryKey(event);
  if (!primary) return null;

  const modifiers: string[] = [];
  if (event.ctrlKey) modifiers.push('Ctrl');
  if (event.altKey) modifiers.push('Alt');
  if (event.shiftKey) modifiers.push('Shift');
  if (event.metaKey) modifiers.push('Super');

  const isFunctionKey = /^F([1-9]|1[0-2])$/.test(primary);
  if (requireModifier && modifiers.length === 0 && !isFunctionKey) {
    return null;
  }
  // 机内快捷键也避免绑定纯单字符，防止在输入框正常打字时误触发
  if (!requireModifier && modifiers.length === 0 && !isFunctionKey) {
    return null;
  }

  return [...modifiers, primary].join('+');
}

/**
 * 判断当前 KeyboardEvent 是否命中已保存的规范化快捷键
 */
export function matchesShortcut(event: KeyboardEvent, shortcut: string): boolean {
  const trimmed = shortcut.trim();
  if (!trimmed) return false;

  const parts = trimmed.split('+').map((part) => part.trim());
  const expectedKey = parts[parts.length - 1];
  if (!expectedKey) return false;

  const expectedMods = new Set(parts.slice(0, -1).map((mod) => mod.toLowerCase()));
  const wantCtrl = expectedMods.has('ctrl') || expectedMods.has('control') || expectedMods.has('cmdorctrl');
  const wantAlt = expectedMods.has('alt');
  const wantShift = expectedMods.has('shift');
  const wantMeta = expectedMods.has('super') || expectedMods.has('meta');

  if (event.ctrlKey !== wantCtrl || event.altKey !== wantAlt || event.shiftKey !== wantShift || event.metaKey !== wantMeta) {
    return false;
  }

  const actualKey = normalizePrimaryKey(event);
  return actualKey !== null && actualKey.toLowerCase() === expectedKey.toLowerCase();
}

/**
 * 将规范化快捷键格式化为更易读的带空格显示文本
 */
export function formatShortcutDisplay(shortcut: string): string {
  if (!shortcut.trim()) return '';
  return shortcut
    .split('+')
    .map((part) => part.trim())
    .join(' + ');
}
