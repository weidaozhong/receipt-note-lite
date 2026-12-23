import type {
  AccentStyleId,
  LanguageId,
  ListFormatId,
  PaperColorId,
  PrinterColorId,
  ShortcutActionId,
} from '../types/receipt';

export interface I18nStrings {
  appName: string;
  tagline: string;
  titlePlaceholder: string;
  contentPlaceholder: string;
  printButton: string;
  printing: string;
  tearHint: string;
  tearAction: string;
  retractPaper: string;
  stackToggle: string;
  unstackToggle: string;
  archiveButton: string;
  settingsButton: string;
  pinPrinter: string;
  soundOn: string;
  soundOff: string;
  deskBadge: string;
  activeCount: string;
  archivedCount: string;
  emptyArchive: string;
  restore: string;
  deleteForever: string;
  edit: string;
  save: string;
  cancel: string;
  pinNote: string;
  unpinNote: string;
  archiveNote: string;
  copyNote: string;
  copiedNote: string;
  exportPng: string;
  exportedPng: string;
  clearArchive: string;
  close: string;
  popoutNote: string;
  formats: Record<ListFormatId, string>;
  settings: {
    title: string;
    printerColor: string;
    paperColor: string;
    fontFamily: string;
    textSize: string;
    receiptWidth: string;
    accent: string;
    details: string;
    showDateTime: string;
    showBarcode: string;
    sound: string;
    autostart: string;
    shortcutsTitle: string;
    shortcutReset: string;
    shortcutRecording: string;
    shortcutUnset: string;
    shortcutClear: string;
    shortcutConflict: string;
    shortcutSystemError: string;
    shortcutGlobalBadge: string;
    shortcutActions: Record<ShortcutActionId, string>;
    language: string;
    scale: string;
    fonts: { mono: string; serif: string; sans: string };
    sizes: { sm: string; md: string; lg: string };
    widths: { narrow: string; standard: string; wide: string };
    printerNames: Record<PrinterColorId, string>;
    paperNames: Record<PaperColorId, string>;
    accentNames: Record<AccentStyleId, string>;
  };
  archive: {
    title: string;
    subtitle: string;
  };
  shortcutHint: string;
}

export const I18N: Record<LanguageId, I18nStrings> = {
  'zh-CN': {
    appName: 'RECEIPT NOTE',
    tagline: 'MINI-58 热敏便签机',
    titlePlaceholder: '可选标题（例如：下午清单）',
    contentPlaceholder: '写下想法或待办，每行一条...',
    printButton: '打印小票',
    printing: '正在出纸...',
    tearHint: '点击或向右滑切刀撕下',
    tearAction: '撕下小票',
    retractPaper: '退纸修改',
    stackToggle: '堆叠整理',
    unstackToggle: '展开平铺',
    archiveButton: '归档箱',
    settingsButton: '自定义',
    pinPrinter: '置顶机身',
    soundOn: '音效开',
    soundOff: '静音',
    deskBadge: '浏览器预览模式',
    activeCount: '桌面小票',
    archivedCount: '已归档',
    emptyArchive: '归档箱还是空的。完成的小票点击归档后会安全收在这里。',
    restore: '恢复到桌面',
    deleteForever: '删除',
    edit: '编辑',
    save: '保存',
    cancel: '取消',
    pinNote: '置顶',
    unpinNote: '取消置顶',
    archiveNote: '归档',
    copyNote: '复制内容',
    copiedNote: '已复制',
    exportPng: '导出图片',
    exportedPng: '已导出',
    clearArchive: '清空归档',
    close: '关闭',
    popoutNote: '独立悬浮窗',
    formats: {
      plain: '纯文本',
      checklist: '清单',
      bullet: '圆点',
      dash: '短横',
      numbered: '编号',
    },
    settings: {
      title: '机身与纸张自定义',
      printerColor: '机身外壳颜色',
      paperColor: '小票纸色',
      fontFamily: '小票字体',
      textSize: '字号大小',
      receiptWidth: '纸卷宽度',
      accent: '胶带与贴纸',
      details: '票面细节',
      showDateTime: '显示日期与时间',
      showBarcode: '显示底部条形码',
      sound: '打印与撕纸音效',
      autostart: '开机自动启动',
      shortcutsTitle: '快捷键（点击可直接改键）',
      shortcutReset: '恢复默认',
      shortcutRecording: '按下组合键…',
      shortcutUnset: '未设置',
      shortcutClear: '清除快捷键',
      shortcutConflict: '该快捷键已被其他操作使用',
      shortcutSystemError: '系统注册失败，可能已被其他程序占用',
      shortcutGlobalBadge: '全局',
      shortcutActions: {
        togglePrinter: '呼出 / 隐藏打印机',
        toggleAllNotes: '隐藏 / 显示小票',
        printOrTear: '打印小票 / 键盘撕下',
        toggleStack: '堆叠 / 展开小票',
      },
      language: '界面语言',
      scale: '机身显示缩放',
      fonts: { mono: '等宽小票', serif: '复古衬线', sans: '无衬线体' },
      sizes: { sm: '紧凑', md: '标准', lg: '放大' },
      widths: { narrow: '58mm 窄', standard: '68mm 中', wide: '80mm 宽' },
      printerNames: {
        cream: '奶白',
        matcha: '抹茶',
        persimmon: '柿橘',
        mist: '雾蓝',
        sakura: '樱粉',
        obsidian: '炭黑',
      },
      paperNames: {
        thermal: '热敏白',
        vintage: '复古米',
        blush: '浅樱粉',
        mint: '薄荷绿',
        kraft: '牛皮黄',
      },
      accentNames: {
        none: '无装饰',
        'tape-grid': '格纹胶带',
        'tape-kraft': '牛皮胶带',
        'tape-mint': '薄荷胶带',
        'sticker-star': '星章贴纸',
        'sticker-coffee': '咖啡贴纸',
        'sticker-cat': '小猫贴纸',
        'sticker-clover': '幸运草贴纸',
      },
    },
    archive: {
      title: '小票归档箱',
      subtitle: '收起的便签随时可恢复到桌面，或永久清理',
    },
    shortcutHint: 'Ctrl + Enter 打印',
  },
  'zh-TW': {
    appName: 'RECEIPT NOTE',
    tagline: 'MINI-58 熱感便籤機',
    titlePlaceholder: '選填標題（例如：今日清單）',
    contentPlaceholder: '寫下想法或待辦，每行一條...',
    printButton: '列印小票',
    printing: '正在出紙...',
    tearHint: '點擊或向右滑切刀撕下',
    tearAction: '撕下小票',
    retractPaper: '退紙修改',
    stackToggle: '堆疊整理',
    unstackToggle: '展開平鋪',
    archiveButton: '封存箱',
    settingsButton: '自訂',
    pinPrinter: '釘選機身',
    soundOn: '音效開',
    soundOff: '靜音',
    deskBadge: '瀏覽器預覽模式',
    activeCount: '桌面小票',
    archivedCount: '已封存',
    emptyArchive: '封存箱目前是空的。完成的小票封存後會保存在這裡。',
    restore: '恢復到桌面',
    deleteForever: '刪除',
    edit: '編輯',
    save: '儲存',
    cancel: '取消',
    pinNote: '置頂',
    unpinNote: '取消置頂',
    archiveNote: '封存',
    copyNote: '複製內容',
    copiedNote: '已複製',
    exportPng: '匯出圖片',
    exportedPng: '已匯出',
    clearArchive: '清空封存',
    close: '關閉',
    popoutNote: '獨立懸浮窗',
    formats: {
      plain: '純文字',
      checklist: '清單',
      bullet: '圓點',
      dash: '短橫',
      numbered: '編號',
    },
    settings: {
      title: '機身與紙張自訂',
      printerColor: '機身外殼顏色',
      paperColor: '小票紙色',
      fontFamily: '小票字體',
      textSize: '字體大小',
      receiptWidth: '紙捲寬度',
      accent: '紙膠帶與貼紙',
      details: '票面細節',
      showDateTime: '顯示日期與時間',
      showBarcode: '顯示底部條碼',
      sound: '列印與撕紙音效',
      autostart: '開機自動啟動',
      shortcutsTitle: '快速鍵（點擊可直接修改）',
      shortcutReset: '恢復預設',
      shortcutRecording: '按下組合鍵…',
      shortcutUnset: '未設定',
      shortcutClear: '清除快速鍵',
      shortcutConflict: '該快速鍵已被其他操作使用',
      shortcutSystemError: '系統註冊失敗，可能已被其他程式佔用',
      shortcutGlobalBadge: '全域',
      shortcutActions: {
        togglePrinter: '呼出 / 隱藏印表機',
        toggleAllNotes: '隱藏 / 顯示小票',
        printOrTear: '列印小票 / 鍵盤撕下',
        toggleStack: '堆疊 / 展開小票',
      },
      language: '介面語言',
      scale: '機身顯示縮放',
      fonts: { mono: '等寬小票', serif: '復古襯線', sans: '無襯線體' },
      sizes: { sm: '精簡', md: '標準', lg: '加大' },
      widths: { narrow: '58mm 窄', standard: '68mm 中', wide: '80mm 寬' },
      printerNames: {
        cream: '奶白',
        matcha: '抹茶',
        persimmon: '柿橘',
        mist: '霧藍',
        sakura: '櫻粉',
        obsidian: '炭黑',
      },
      paperNames: {
        thermal: '熱感白',
        vintage: '復古米',
        blush: '淺櫻粉',
        mint: '薄荷綠',
        kraft: '牛皮黃',
      },
      accentNames: {
        none: '無裝飾',
        'tape-grid': '格紋膠帶',
        'tape-kraft': '牛皮膠帶',
        'tape-mint': '薄荷膠帶',
        'sticker-star': '星章貼紙',
        'sticker-coffee': '咖啡貼紙',
        'sticker-cat': '小貓貼紙',
        'sticker-clover': '幸運草貼紙',
      },
    },
    archive: {
      title: '小票封存箱',
      subtitle: '收起的便籤隨時可恢復至桌面，或永久刪除',
    },
    shortcutHint: 'Ctrl + Enter 列印',
  },
  en: {
    appName: 'RECEIPT NOTE',
    tagline: 'MINI-58 THERMAL PRINTER',
    titlePlaceholder: 'Optional title (e.g. Today)',
    contentPlaceholder: 'Type a quick note or checklist...',
    printButton: 'PRINT',
    printing: 'FEEDING...',
    tearHint: 'Click or slide cutter to tear',
    tearAction: 'Tear Off',
    retractPaper: 'Edit Draft',
    stackToggle: 'Stack',
    unstackToggle: 'Spread',
    archiveButton: 'Archive',
    settingsButton: 'Style',
    pinPrinter: 'Pin Printer',
    soundOn: 'Sound On',
    soundOff: 'Muted',
    deskBadge: 'Browser Preview',
    activeCount: 'On Desk',
    archivedCount: 'Archived',
    emptyArchive: 'Your archive is empty. Archived receipts can be restored anytime.',
    restore: 'Restore',
    deleteForever: 'Delete',
    edit: 'Edit',
    save: 'Save',
    cancel: 'Cancel',
    pinNote: 'Pin',
    unpinNote: 'Unpin',
    archiveNote: 'Archive',
    copyNote: 'Copy text',
    copiedNote: 'Copied',
    exportPng: 'Export PNG',
    exportedPng: 'Exported',
    clearArchive: 'Clear all',
    close: 'Close',
    popoutNote: 'Float Window',
    formats: {
      plain: 'Plain',
      checklist: 'Check',
      bullet: 'Bullet',
      dash: 'Dash',
      numbered: '1.2.3',
    },
    settings: {
      title: 'Printer & Paper Style',
      printerColor: 'Housing Color',
      paperColor: 'Paper Tint',
      fontFamily: 'Typeface',
      textSize: 'Text Size',
      receiptWidth: 'Paper Width',
      accent: 'Tape & Sticker',
      details: 'Receipt Details',
      showDateTime: 'Show date & time',
      showBarcode: 'Show bottom barcode',
      sound: 'Printer & tear sounds',
      autostart: 'Launch at startup',
      shortcutsTitle: 'Shortcuts (click to rebind)',
      shortcutReset: 'Reset',
      shortcutRecording: 'Press keys…',
      shortcutUnset: 'Not set',
      shortcutClear: 'Clear shortcut',
      shortcutConflict: 'Already assigned to another action',
      shortcutSystemError: 'Failed to register (may be used by another app)',
      shortcutGlobalBadge: 'Global',
      shortcutActions: {
        togglePrinter: 'Show / hide printer',
        toggleAllNotes: 'Hide / show all notes',
        printOrTear: 'Print / tear receipt',
        toggleStack: 'Stack / spread notes',
      },
      language: 'Language',
      scale: 'Printer Scale',
      fonts: { mono: 'Thermal Mono', serif: 'Vintage Serif', sans: 'Clean Sans' },
      sizes: { sm: 'Small', md: 'Medium', lg: 'Large' },
      widths: { narrow: '58mm', standard: '68mm', wide: '80mm' },
      printerNames: {
        cream: 'Cream',
        matcha: 'Matcha',
        persimmon: 'Coral',
        mist: 'Mist',
        sakura: 'Blush',
        obsidian: 'Obsidian',
      },
      paperNames: {
        thermal: 'White',
        vintage: 'Cream',
        blush: 'Pink',
        mint: 'Mint',
        kraft: 'Kraft',
      },
      accentNames: {
        none: 'None',
        'tape-grid': 'Grid Tape',
        'tape-kraft': 'Kraft Tape',
        'tape-mint': 'Mint Tape',
        'sticker-star': 'Star Stamp',
        'sticker-coffee': 'Coffee',
        'sticker-cat': 'Cat',
        'sticker-clover': 'Clover',
      },
    },
    archive: {
      title: 'Archived Receipts',
      subtitle: 'Restore any receipt to your desk or remove it permanently',
    },
    shortcutHint: 'Ctrl + Enter to Print',
  },
  ja: {
    appName: 'RECEIPT NOTE',
    tagline: 'MINI-58 レシートメモ機',
    titlePlaceholder: 'タイトル（任意）',
    contentPlaceholder: 'メモやチェックリストを入力...',
    printButton: '印刷する',
    printing: '印刷中...',
    tearHint: 'クリックまたはスライドで切り取り',
    tearAction: '切り取る',
    retractPaper: '書き直す',
    stackToggle: 'まとめる',
    unstackToggle: '広げる',
    archiveButton: 'アーカイブ',
    settingsButton: 'カスタマイズ',
    pinPrinter: '常に手前',
    soundOn: '効果音オン',
    soundOff: 'ミュート',
    deskBadge: 'プレビュー表示',
    activeCount: 'デスクトップ',
    archivedCount: 'アーカイブ',
    emptyArchive: 'アーカイブは空です。完了したレシートをここに保管できます。',
    restore: '元に戻す',
    deleteForever: '削除',
    edit: '編集',
    save: '保存',
    cancel: 'キャンセル',
    pinNote: '固定',
    unpinNote: '解除',
    archiveNote: '保管',
    copyNote: 'コピー',
    copiedNote: 'コピー済み',
    exportPng: 'PNG保存',
    exportedPng: '保存済み',
    clearArchive: 'すべて削除',
    close: '閉じる',
    popoutNote: '独立ウィンドウ',
    formats: {
      plain: 'テキスト',
      checklist: 'チェック',
      bullet: '箇条書き',
      dash: 'ダッシュ',
      numbered: '番号',
    },
    settings: {
      title: '本体と用紙のカスタマイズ',
      printerColor: '本体カラー',
      paperColor: '用紙カラー',
      fontFamily: 'フォント',
      textSize: '文字サイズ',
      receiptWidth: '用紙幅',
      accent: 'テープ・ステッカー',
      details: '印字オプション',
      showDateTime: '日時を印字する',
      showBarcode: 'バーコードを印字する',
      sound: '印刷・切り取り音',
      autostart: 'ログイン時に自動起動',
      shortcutsTitle: 'ショートカット（クリックで変更）',
      shortcutReset: 'リセット',
      shortcutRecording: 'キーを入力…',
      shortcutUnset: '未設定',
      shortcutClear: '解除',
      shortcutConflict: '他の操作と重複しています',
      shortcutSystemError: '登録できませんでした（他アプリと競合）',
      shortcutGlobalBadge: '全体',
      shortcutActions: {
        togglePrinter: '本体を表示 / 非表示',
        toggleAllNotes: 'メモをすべて隠す / 戻す',
        printOrTear: '印刷 / 切り取り',
        toggleStack: 'まとめる / 広げる',
      },
      language: '言語',
      scale: '本体サイズ倍率',
      fonts: { mono: '等幅レシート', serif: 'レトロ明朝', sans: 'ゴシック' },
      sizes: { sm: '小', md: '中', lg: '大' },
      widths: { narrow: '58mm 細', standard: '68mm 標準', wide: '80mm 広' },
      printerNames: {
        cream: 'クリーム',
        matcha: '抹茶',
        persimmon: 'コーラル',
        mist: 'ミスト',
        sakura: 'サクラ',
        obsidian: 'ブラック',
      },
      paperNames: {
        thermal: 'ホワイト',
        vintage: 'クリーム',
        blush: 'ピンク',
        mint: 'ミント',
        kraft: 'クラフト',
      },
      accentNames: {
        none: 'なし',
        'tape-grid': '方眼テープ',
        'tape-kraft': 'クラフトテープ',
        'tape-mint': 'ミントテープ',
        'sticker-star': '星スタンプ',
        'sticker-coffee': 'コーヒー',
        'sticker-cat': 'ネコ',
        'sticker-clover': 'クローバー',
      },
    },
    archive: {
      title: 'アーカイブ一覧',
      subtitle: '保管したレシートをデスクトップへ戻すか削除できます',
    },
    shortcutHint: 'Ctrl + Enter で印刷',
  },
};
