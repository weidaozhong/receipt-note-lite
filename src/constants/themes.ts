import type {
  AccentStyleId,
  AppSettings,
  FontFamilyId,
  PaperColorId,
  PersistedState,
  PrinterColorId,
  ReceiptItem,
  ReceiptWidthId,
  ScaleId,
  TextSizeId,
} from '../types/receipt';
import { DEFAULT_SHORTCUTS } from '../utils/shortcuts';

export interface PrinterThemeToken {
  id: PrinterColorId;
  shell: string;
  shellLight: string;
  shellDark: string;
  bezel: string;
  accentButton: string;
  accentButtonHover: string;
  text: string;
  subtext: string;
  led: string;
  swatch: string;
}

export interface PaperThemeToken {
  id: PaperColorId;
  bg: string;
  bgSubtle: string;
  ink: string;
  inkMuted: string;
  divider: string;
  swatch: string;
}

/** 6 款低饱和复古硬件注塑外壳配色 */
export const PRINTER_THEMES: Record<PrinterColorId, PrinterThemeToken> = {
  cream: {
    id: 'cream',
    shell: '#F3EEE4',
    shellLight: '#FAF7F1',
    shellDark: '#DDD5C7',
    bezel: '#E7E0D3',
    accentButton: '#DC5738',
    accentButtonHover: '#C6482B',
    text: '#2B2621',
    subtext: '#756C61',
    led: '#4CAF6E',
    swatch: '#F3EEE4',
  },
  matcha: {
    id: 'matcha',
    shell: '#D7E2D0',
    shellLight: '#E7EFE2',
    shellDark: '#B7C8AE',
    bezel: '#C7D6BE',
    accentButton: '#D65A38',
    accentButtonHover: '#BD4B2C',
    text: '#222B22',
    subtext: '#586958',
    led: '#2F9E5B',
    swatch: '#C9D9BF',
  },
  persimmon: {
    id: 'persimmon',
    shell: '#E8835B',
    shellLight: '#F39B78',
    shellDark: '#CC6741',
    bezel: '#D9724B',
    accentButton: '#2B2825',
    accentButtonHover: '#1A1816',
    text: '#FFFBF7',
    subtext: '#FCE2D6',
    led: '#B9F6CA',
    swatch: '#E8835B',
  },
  mist: {
    id: 'mist',
    shell: '#CEDCE6',
    shellLight: '#E1EBF2',
    shellDark: '#AFC4D3',
    bezel: '#BDD0DE',
    accentButton: '#DC5738',
    accentButtonHover: '#C44729',
    text: '#1E2A33',
    subtext: '#556978',
    led: '#3AA76D',
    swatch: '#C2D4E1',
  },
  sakura: {
    id: 'sakura',
    shell: '#F0D9DC',
    shellLight: '#F8E9EB',
    shellDark: '#D8B9BE',
    bezel: '#E6C8CD',
    accentButton: '#C94B5C',
    accentButtonHover: '#B23B4B',
    text: '#342327',
    subtext: '#7D5E64',
    led: '#42A86E',
    swatch: '#EBCBD0',
  },
  obsidian: {
    id: 'obsidian',
    shell: '#2F3134',
    shellLight: '#3E4145',
    shellDark: '#1F2123',
    bezel: '#26282B',
    accentButton: '#E66341',
    accentButtonHover: '#D15130',
    text: '#F2EFEA',
    subtext: '#9DA1A7',
    led: '#52D17C',
    swatch: '#2F3134',
  },
};

/** 5 款热敏纸与手账纸色 */
export const PAPER_THEMES: Record<PaperColorId, PaperThemeToken> = {
  thermal: {
    id: 'thermal',
    bg: '#FFFDFA',
    bgSubtle: '#F6F3EC',
    ink: '#22211F',
    inkMuted: '#78736A',
    divider: '#D9D3C7',
    swatch: '#FFFDFA',
  },
  vintage: {
    id: 'vintage',
    bg: '#FAF2DF',
    bgSubtle: '#F1E5C9',
    ink: '#2F261B',
    inkMuted: '#7E6D57',
    divider: '#D8C7A5',
    swatch: '#FAF2DF',
  },
  blush: {
    id: 'blush',
    bg: '#FDF1F2',
    bgSubtle: '#F6E2E4',
    ink: '#352226',
    inkMuted: '#88676E',
    divider: '#E2C5CA',
    swatch: '#FDF1F2',
  },
  mint: {
    id: 'mint',
    bg: '#EEF7F1',
    bgSubtle: '#DFEFE5',
    ink: '#1E2E25',
    inkMuted: '#5C7768',
    divider: '#C2DCCB',
    swatch: '#EEF7F1',
  },
  kraft: {
    id: 'kraft',
    bg: '#EFE0C6',
    bgSubtle: '#E3CFAF',
    ink: '#312416',
    inkMuted: '#786044',
    divider: '#C8B08B',
    swatch: '#EFE0C6',
  },
};

export const FONT_FAMILY_CSS: Record<FontFamilyId, string> = {
  mono: '"JetBrains Mono", "Cascadia Mono", "Consolas", "Microsoft YaHei UI", monospace',
  serif: '"Noto Serif SC", "Songti SC", "SimSun", Georgia, serif',
  sans: '"Microsoft YaHei UI", "PingFang SC", "Segoe UI", system-ui, sans-serif',
};

export const TEXT_SIZE_PX: Record<TextSizeId, number> = {
  sm: 12,
  md: 13.5,
  lg: 15.5,
};

export const RECEIPT_WIDTH_PX: Record<ReceiptWidthId, number> = {
  narrow: 224,
  standard: 256,
  wide: 292,
};

export const ACCENT_OPTIONS: AccentStyleId[] = [
  'none',
  'tape-grid',
  'tape-kraft',
  'tape-mint',
  'sticker-star',
  'sticker-coffee',
  'sticker-cat',
  'sticker-clover',
];

export const SCALE_OPTIONS: ScaleId[] = [0.8, 0.9, 1, 1.1];

export const DEFAULT_SETTINGS: AppSettings = {
  printerColor: 'cream',
  paperColor: 'thermal',
  fontFamily: 'mono',
  textSize: 'md',
  receiptWidth: 'standard',
  accent: 'tape-grid',
  showDateTime: true,
  showBarcode: true,
  soundEnabled: true,
  language: 'zh-CN',
  scale: 1,
  printerPinned: false,
  stackedMode: false,
  autostart: false,
  defaultPinNewNote: false,
  closeAction: 'tray',
  onboardingDismissed: false,
  shortcuts: { ...DEFAULT_SHORTCUTS },
};

/**
 * 生成初始状态：桌面正式版首次启动保持空桌面零干扰，浏览器预览模式保留 2 张示例便于体验
 */
export function createInitialState(includeSamples = false): PersistedState {
  if (!includeSamples) {
    return {
      version: 1,
      nextSerial: 1,
      settings: { ...DEFAULT_SETTINGS },
      receipts: [],
    };
  }

  const now = Date.now();
  const sampleReceipts: ReceiptItem[] = [
    {
      id: 'demo-receipt-1',
      serialNumber: 1,
      title: '今日桌面待办',
      content: '[x] 试用轻量化桌面小票机\n[ ] 16:30 发送版本确认邮件\n[ ] 买一袋深烘咖啡豆\n[ ] 整理本周项目记录',
      format: 'checklist',
      createdAt: now - 1000 * 60 * 38,
      updatedAt: now - 1000 * 60 * 12,
      paperColor: 'thermal',
      fontFamily: 'mono',
      textSize: 'md',
      width: 'standard',
      accent: 'tape-grid',
      showDateTime: true,
      showBarcode: true,
      pinned: true,
      archived: false,
      x: 500,
      y: 78,
      tilt: -1.4,
      zIndex: 10,
    },
    {
      id: 'demo-receipt-2',
      serialNumber: 2,
      title: '灵感速记',
      content: '热敏小票最迷人的地方：\n写完按下打印键，再亲手沿着锯齿把纸撕下来。\n重要的提醒置顶贴在屏幕角落，做完直接归档。',
      format: 'plain',
      createdAt: now - 1000 * 60 * 14,
      updatedAt: now - 1000 * 60 * 14,
      paperColor: 'vintage',
      fontFamily: 'mono',
      textSize: 'md',
      width: 'narrow',
      accent: 'sticker-coffee',
      showDateTime: true,
      showBarcode: true,
      pinned: false,
      archived: false,
      x: 800,
      y: 126,
      tilt: 1.8,
      zIndex: 11,
    },
  ];

  return {
    version: 1,
    nextSerial: 3,
    settings: { ...DEFAULT_SETTINGS },
    receipts: sampleReceipts,
  };
}
