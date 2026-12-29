/**
 * 便签小票与打印机核心类型定义
 */

export type PrinterColorId =
  | 'cream'
  | 'butter'
  | 'matcha'
  | 'teal'
  | 'mist'
  | 'lavender'
  | 'sakura'
  | 'persimmon'
  | 'cocoa'
  | 'obsidian';

export type PaperColorId =
  | 'thermal'
  | 'vintage'
  | 'butter'
  | 'peach'
  | 'blush'
  | 'lavender'
  | 'sky'
  | 'mint'
  | 'slate'
  | 'kraft';

export type FontFamilyId = 'mono' | 'serif' | 'sans';

export type TextSizeId = 'sm' | 'md' | 'lg';

export type ReceiptWidthId = 'narrow' | 'standard' | 'wide';

export type ListFormatId = 'plain' | 'checklist' | 'bullet' | 'dash' | 'numbered';

export type AccentStyleId =
  | 'none'
  | 'tape-grid'
  | 'tape-kraft'
  | 'tape-mint'
  | 'sticker-star'
  | 'sticker-coffee'
  | 'sticker-cat'
  | 'sticker-clover';

export type LanguageId = 'zh-CN' | 'zh-TW' | 'en' | 'ja';

export type ScaleId = 0.9 | 1 | 1.1 | 1.2;

export type ShortcutActionId = 'togglePrinter' | 'toggleAllNotes' | 'printOrTear' | 'toggleStack';

export type ShortcutMap = Record<ShortcutActionId, string>;

export type CloseActionId = 'tray' | 'exit';

export type ReceiptBlock =
  | { id: string; type: 'text'; kind: ListFormatId; text: string; checked?: boolean }
  | { id: string; type: 'image'; src: string };

export interface ReceiptItem {
  /** 唯一标识 */
  id: string;
  /** 票据编号，用于显示与生成条形码 */
  serialNumber: number;
  /** 可选标题 */
  title: string;
  /** 正文内容（按换行拆行，同步镜像用于搜索与旧版兼容） */
  content: string;
  /** 富文本图文混排块序列（精确保存每行格式、勾选态与任意位置插图） */
  blocks?: ReceiptBlock[];
  /** 列表排版格式（新版按块混排，此字段兼容旧版小票） */
  format: ListFormatId;
  /** 附带的图片列表（最多 4 张，同步镜像用于存储与清理） */
  images?: string[];
  /** 创建时间戳（毫秒） */
  createdAt: number;
  /** 最近修改时间戳（毫秒） */
  updatedAt: number;
  /** 纸张颜色 */
  paperColor: PaperColorId;
  /** 字体风格 */
  fontFamily: FontFamilyId;
  /** 字号档位 */
  textSize: TextSizeId;
  /** 小票宽度档位 */
  width: ReceiptWidthId;
  /** 用户手动拖拽微调后的小票宽度（px），未设置时按 width 档位自适应 */
  customWidth?: number;
  /** 用户手动拖拽微调后的正文区高度（px），未设置时按内容自适应 */
  customHeight?: number;
  /** 顶部的胶带或贴纸装饰 */
  accent: AccentStyleId;
  /** 是否显示日期时间 */
  showDateTime: boolean;
  /** 是否显示底部条形码 */
  showBarcode: boolean;
  /** 是否置顶显示在其他窗口上方 */
  pinned: boolean;
  /** 是否开启半透明（悬停时自动恢复不透明） */
  translucent?: boolean;
  /** 是否已归档 */
  archived: boolean;
  /** 已归档列表自定义置顶（最多 3 条） */
  archivePinned?: boolean;
  /** 归档置顶时间戳，用于排序 */
  archivePinnedAt?: number;
  /** 已归档组内的自定义拖拽排序索引（越小越靠前） */
  archiveOrder?: number;
  /** 桌面中组内的自定义拖拽排序索引（越小越靠前） */
  activeOrder?: number;
  /** 桌面位置 X 坐标 */
  x: number;
  /** 桌面位置 Y 坐标 */
  y: number;
  /** 纸条微倾角，模拟手贴桌面的自然质感 */
  tilt: number;
  /** 层叠顺序 */
  zIndex: number;
  /** 堆叠整理前的原始位置与倾角，展开时据此还原 */
  homeX?: number;
  homeY?: number;
  homeTilt?: number;
  /** 堆叠模式下是否已单张抽出独立留在桌面（退出堆叠时自动复位） */
  detachedFromStack?: boolean;
}

export interface AppSettings {
  printerColor: PrinterColorId;
  paperColor: PaperColorId;
  fontFamily: FontFamilyId;
  textSize: TextSizeId;
  receiptWidth: ReceiptWidthId;
  accent: AccentStyleId;
  showDateTime: boolean;
  showBarcode: boolean;
  soundEnabled: boolean;
  language: LanguageId;
  scale: ScaleId;
  printerPinned: boolean;
  stackedMode: boolean;
  autostart: boolean;
  defaultPinNewNote: boolean;
  closeAction: CloseActionId;
  onboardingDismissed: boolean;
  shortcuts: ShortcutMap;
}

export interface PersistedState {
  version: number;
  nextSerial: number;
  settings: AppSettings;
  receipts: ReceiptItem[];
}
