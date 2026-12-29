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
  tabNew: string;
  tabOpen: string;
  clearDraft: string;
  undoClear: string;
  openSearchPlaceholder: string;
  openNoMatch: string;
  charEmpty: string;
  charUnit: string;
  lineUnit: string;
  openActiveGroup: string;
  openArchivedGroup: string;
  openEmpty: string;
  openGoNew: string;
  focusNote: string;
  openArchivedHint: string;
  pinArchive: string;
  unpinArchive: string;
  archivePinLimit: string;
  dragReorderHint: string;
  addImage: string;
  removeImage: string;
  moveImageUp: string;
  moveImageDown: string;
  imageLimitHint: string;
  imageDropHint: string;
  sideFeedReady: string;
  titlePlaceholder: string;
  contentPlaceholder: string;
  printButton: string;
  printing: string;
  tearHint: string;
  tearAction: string;
  retractPaper: string;
  stackToggle: string;
  unstackToggle: string;
  stackNeedMore: string;
  stackPrevNote: string;
  stackNextNote: string;
  stackExpandShort: string;
  stackDetachNote: string;
  stackDetachShort: string;
  stackEditingLock: string;
  stackDragHint: string;
  archiveButton: string;
  settingsButton: string;
  tipsButton: string;
  tipsTitle: string;
  tipsSections: {
    edit: string;
    image: string;
    note: string;
    stack: string;
  };
  tipsItems: {
    markdownPrefix: string;
    multiSelect: string;
    pasteOrDropImg: string;
    imageQuickActions: string;
    noteResize: string;
    noteCopyAndGlass: string;
    stackControls: string;
    globalKeys: string;
  };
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
  clearCompletedItems: string;
  deleteNote: string;
  confirmDelete: string;
  deleteConfirmTitle: string;
  deleteConfirmDesc: string;
  deleteConfirmAction: string;
  clearArchiveConfirmTitle: string;
  reopenPrinter: string;
  resizeEditorHint: string;
  resizeNoteHint: string;
  resetNoteSize: string;
  translucentOn: string;
  translucentOff: string;
  loadToPrinter: string;
  copyNote: string;
  copySelection: string;
  copiedNote: string;
  exportPng: string;
  exportedPng: string;
  copyImage: string;
  copiedImage: string;
  prevImage: string;
  nextImage: string;
  clearArchive: string;
  minimizeToTaskbar: string;
  hideToTray: string;
  exitApp: string;
  noActiveNotes: string;
  undo: string;
  archivedToast: string;
  deletedToast: string;
  onboardingSteps: [string, string, string];
  close: string;
  popoutNote: string;
  formats: Record<ListFormatId, string>;
  settings: {
    title: string;
    tabAppearance: string;
    tabSystem: string;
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
    defaultPinNewNote: string;
    closeAction: string;
    closeToTray: string;
    closeExit: string;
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
    updateTitle: string;
    updateIdleHint: string;
    updateCheck: string;
    updateChecking: string;
    updateUpToDate: string;
    updateAvailable: string;
    updateDownload: string;
    updateDownloading: string;
    updateDownloadedPrefix: string;
    updateInstalling: string;
    updateError: string;
    updateManualDownload: string;
    updateRetry: string;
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
    tabNew: '新建',
    tabOpen: '打开',
    clearDraft: '清空',
    undoClear: '撤回',
    openSearchPlaceholder: '筛选标题或内容…',
    openNoMatch: '没有匹配的小票',
    charEmpty: '0 字 · 空',
    charUnit: '字',
    lineUnit: '行',
    openActiveGroup: '桌面中',
    openArchivedGroup: '已归档',
    openEmpty: '还没有小票，切回「新建」写下第一条吧。',
    openGoNew: '去新建',
    focusNote: '切到前景',
    openArchivedHint: '点击或右键恢复查看',
    pinArchive: '置顶归档',
    unpinArchive: '取消置顶',
    archivePinLimit: '最多置顶 3 条',
    dragReorderHint: '拖动调整顺序',
    addImage: '在光标处插入图片（支持粘贴或拖入，最多 4 张）',
    removeImage: '移除图片',
    moveImageUp: '图片上移',
    moveImageDown: '图片下移',
    imageLimitHint: '最多 4 张图',
    imageDropHint: '松开即可插入图片',
    sideFeedReady: '长小票已就绪',
    titlePlaceholder: '标题（可选）',
    contentPlaceholder: '写点什么……',
    printButton: '打印',
    printing: '正在出纸...',
    tearHint: '点击或向右滑切刀撕下',
    tearAction: '撕下小票',
    retractPaper: '退纸修改',
    stackToggle: '堆叠整理',
    unstackToggle: '展开平铺',
    stackNeedMore: '至少 2 张桌面小票才可堆叠',
    stackPrevNote: '上一张小票（←）',
    stackNextNote: '下一张小票（→）',
    stackExpandShort: '展开',
    stackDetachNote: '抽出此张到桌面',
    stackDetachShort: '抽出',
    stackEditingLock: '编辑中',
    stackDragHint: '按住便签拖动整摞 · 滚轮或点击翻看 · 轻点展开',
    archiveButton: '归档箱',
    settingsButton: '自定义',
    tipsButton: '使用小贴士',
    tipsTitle: '实用小 Tips',
    tipsSections: {
      edit: '编辑与多选',
      image: '图片快捷操作',
      note: '桌面便签手感',
      stack: '纸叠与全局呼出',
    },
    tipsItems: {
      markdownPrefix: '行首输 [] / - / 1. 自动转列表，Ctrl+1~5 随时切换格式',
      multiSelect: '鼠标直接跨行拖选、Shift+点击 或连按两次 Ctrl+A 选中多行，支持 Ctrl+C/X、删除与批量换格式',
      pasteOrDropImg: '聚焦桌面便签直接 Ctrl+V 贴截图，或拖入本地图片即无损追加',
      imageQuickActions: '悬停便签图片右上角 1 步复制原图；点击弹高清原图，支持滚轮缩放、双击 1:1 与 ←/→ 切图',
      noteResize: '拖拉便签右缘 / 底边 / 右下角自由微调大小，调大后顶栏出现 ↺ 一键复原（双击边缘也可复原）',
      noteCopyAndGlass: '直接划选任意文字复制；未选时点复制钮仅复制正文（不含标题）；右键可切半透明',
      stackControls: '堆叠为单窗口纸叠后按住整摞拖动不散开，纸面滚轮或 ←/→ 翻看，点「抽出」单张留桌，轻点空白处展开',
      globalKeys: '全局呼出打印机 / 隐藏全部小票，均可在自定义 → 系统里自由改键',
    },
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
    clearCompletedItems: '清理已完成项',
    deleteNote: '直接删除',
    confirmDelete: '确认删除',
    deleteConfirmTitle: '确认删除这张小票？',
    deleteConfirmDesc: '删除后无法恢复',
    deleteConfirmAction: '确认删除',
    clearArchiveConfirmTitle: '清空全部已归档小票？',
    reopenPrinter: '呼出打印机',
    resizeEditorHint: '拖拽边缘或横条调整大小（双击恢复默认）',
    resizeNoteHint: '拖拽右侧或底边微调大小（双击恢复自适应）',
    resetNoteSize: '恢复默认大小',
    translucentOn: '半透明显示',
    translucentOff: '恢复不透明',
    loadToPrinter: '载入重打',
    copyNote: '复制正文',
    copySelection: '复制选中内容',
    copiedNote: '已复制',
    exportPng: '导出图片',
    exportedPng: '已导出',
    copyImage: '复制图片',
    copiedImage: '已复制',
    prevImage: '上一张（←）',
    nextImage: '下一张（→）',
    clearArchive: '清空归档',
    minimizeToTaskbar: '最小化到任务栏',
    hideToTray: '收起到托盘',
    exitApp: '退出程序',
    noActiveNotes: '暂无桌面小票',
    undo: '撤销',
    archivedToast: '已收进归档箱',
    deletedToast: '已删除小票',
    onboardingSteps: ['输入内容', '打印出纸', '切刀撕下'],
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
      title: '自定义与设置',
      tabAppearance: '外观',
      tabSystem: '系统',
      printerColor: '机身外壳颜色',
      paperColor: '小票纸色',
      fontFamily: '小票字体',
      textSize: '字号大小',
      receiptWidth: '纸卷宽度',
      accent: '胶带与贴纸',
      details: '票面细节',
      showDateTime: '显示日期与时间',
      showBarcode: '显示底部条形码',
      sound: '打印与互动音效',
      autostart: '开机静默启动',
      defaultPinNewNote: '新小票默认置顶',
      closeAction: '关闭按钮行为',
      closeToTray: '收起托盘',
      closeExit: '直接退出',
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
      updateTitle: '软件版本',
      updateIdleHint: '检查并自动更新',
      updateCheck: '检查更新',
      updateChecking: '正在检查…',
      updateUpToDate: '已是最新版本',
      updateAvailable: '发现新版本',
      updateDownload: '一键更新',
      updateDownloading: '正在下载更新...',
      updateDownloadedPrefix: '已下载',
      updateInstalling: '正在安装重启...',
      updateError: '更新源连接失败',
      updateManualDownload: '手动下载',
      updateRetry: '重试',
      fonts: { mono: '等宽小票', serif: '复古衬线', sans: '无衬线体' },
      sizes: { sm: '紧凑', md: '标准', lg: '放大' },
      widths: { narrow: '58mm 窄', standard: '68mm 中', wide: '80mm 宽' },
      printerNames: {
        cream: '奶白',
        butter: '黄油',
        matcha: '抹茶',
        teal: '海盐青',
        mist: '雾蓝',
        lavender: '芋泥紫',
        sakura: '樱粉',
        persimmon: '柿橘',
        cocoa: '可可棕',
        obsidian: '炭黑',
      },
      paperNames: {
        thermal: '热敏白',
        vintage: '复古米',
        butter: '鹅黄纸',
        peach: '杏桃橘',
        blush: '浅樱粉',
        lavender: '雾紫纸',
        sky: '晴空蓝',
        mint: '薄荷绿',
        slate: '浅岩灰',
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
    tabNew: '新建',
    tabOpen: '開啟',
    clearDraft: '清空',
    undoClear: '復原',
    openSearchPlaceholder: '篩選標題或內容…',
    openNoMatch: '沒有符合的小票',
    charEmpty: '0 字 · 空',
    charUnit: '字',
    lineUnit: '行',
    openActiveGroup: '桌面中',
    openArchivedGroup: '已封存',
    openEmpty: '還沒有小票，切回「新建」寫下第一條吧。',
    openGoNew: '去新建',
    focusNote: '置於前方',
    openArchivedHint: '點擊或右鍵恢復查看',
    pinArchive: '置頂封存',
    unpinArchive: '取消置頂',
    archivePinLimit: '最多置頂 3 條',
    dragReorderHint: '拖曳調整順序',
    addImage: '在游標處插入圖片（支援貼上或拖曳，最多 4 張）',
    removeImage: '移除圖片',
    moveImageUp: '圖片上移',
    moveImageDown: '圖片下移',
    imageLimitHint: '最多 4 張圖',
    imageDropHint: '放開即可插入圖片',
    sideFeedReady: '長小票已就緒',
    titlePlaceholder: '標題（選填）',
    contentPlaceholder: '寫點什麼……',
    printButton: '列印',
    printing: '正在出紙...',
    tearHint: '點擊或向右滑切刀撕下',
    tearAction: '撕下小票',
    retractPaper: '退紙修改',
    stackToggle: '堆疊整理',
    unstackToggle: '展開平鋪',
    stackNeedMore: '至少 2 張桌面小票才可堆疊',
    stackPrevNote: '上一張小票（←）',
    stackNextNote: '下一張小票（→）',
    stackExpandShort: '展開',
    stackDetachNote: '抽出此張至桌面',
    stackDetachShort: '抽出',
    stackEditingLock: '編輯中',
    stackDragHint: '按住便籤拖曳整疊 · 滾輪或點擊翻看 · 輕點展開',
    archiveButton: '封存箱',
    settingsButton: '自訂',
    tipsButton: '使用小貼士',
    tipsTitle: '實用小 Tips',
    tipsSections: {
      edit: '編輯與多選',
      image: '圖片快捷操作',
      note: '桌面便籤手感',
      stack: '紙疊與全域呼出',
    },
    tipsItems: {
      markdownPrefix: '行首輸 [] / - / 1. 自動轉清單，Ctrl+1~5 隨時切換格式',
      multiSelect: '滑鼠直接跨行拖選、Shift+點擊 或連按兩次 Ctrl+A 選取多行，支援 Ctrl+C/X、刪除與批次換格式',
      pasteOrDropImg: '聚焦桌面便籤直接 Ctrl+V 貼截圖，或拖入本機圖片即無損追加',
      imageQuickActions: '懸停便籤圖片右上角 1 步複製原圖；點擊彈高畫質原圖，支援滾輪縮放、雙擊 1:1 與 ←/→ 切圖',
      noteResize: '拖拉便籤右緣 / 底邊 / 右下角微調大小，調過後頂列出現 ↺ 一鍵復原（雙擊邊緣亦可復原）',
      noteCopyAndGlass: '直接劃選任意文字複製；未選時點複製鈕僅複製正文（不含標題）；右鍵可切半透明',
      stackControls: '堆疊為單視窗紙疊後按住整疊拖曳不散開，紙面滾輪或 ←/→ 翻看，點「抽出」單張留桌，輕點空白處展開',
      globalKeys: '全域呼出印表機 / 隱藏全部小票，皆可在自訂 → 系統中自由改鍵',
    },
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
    clearCompletedItems: '清理已完成項',
    deleteNote: '直接刪除',
    confirmDelete: '確認刪除',
    deleteConfirmTitle: '確認刪除這張小票？',
    deleteConfirmDesc: '刪除後無法復原',
    deleteConfirmAction: '確認刪除',
    clearArchiveConfirmTitle: '清空全部已封存小票？',
    reopenPrinter: '呼出印表機',
    resizeEditorHint: '拖曳邊緣或橫條調整大小（雙擊恢復預設）',
    resizeNoteHint: '拖曳右側或底邊微調大小（雙擊恢復自適應）',
    resetNoteSize: '恢復預設大小',
    translucentOn: '半透明顯示',
    translucentOff: '恢復不透明',
    loadToPrinter: '載入重印',
    copyNote: '複製正文',
    copySelection: '複製選取內容',
    copiedNote: '已複製',
    exportPng: '匯出圖片',
    exportedPng: '已匯出',
    copyImage: '複製圖片',
    copiedImage: '已複製',
    prevImage: '上一張（←）',
    nextImage: '下一張（→）',
    clearArchive: '清空封存',
    minimizeToTaskbar: '最小化至工作列',
    hideToTray: '收起至系統匣',
    exitApp: '結束程式',
    noActiveNotes: '尚無桌面小票',
    undo: '復原',
    archivedToast: '已移入封存箱',
    deletedToast: '已刪除小票',
    onboardingSteps: ['輸入內容', '列印出紙', '切刀撕下'],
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
      title: '自訂與設定',
      tabAppearance: '外觀',
      tabSystem: '系統',
      printerColor: '機身外殼顏色',
      paperColor: '小票紙色',
      fontFamily: '小票字體',
      textSize: '字體大小',
      receiptWidth: '紙捲寬度',
      accent: '紙膠帶與貼紙',
      details: '票面細節',
      showDateTime: '顯示日期與時間',
      showBarcode: '顯示底部條碼',
      sound: '列印與互動音效',
      autostart: '開機靜默啟動',
      defaultPinNewNote: '新小票預設釘選',
      closeAction: '關閉按鈕行為',
      closeToTray: '收起系統匣',
      closeExit: '直接結束',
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
      updateTitle: '軟體版本',
      updateIdleHint: '檢查並自動更新',
      updateCheck: '檢查更新',
      updateChecking: '正在檢查…',
      updateUpToDate: '已是最新版本',
      updateAvailable: '發現新版本',
      updateDownload: '一鍵更新',
      updateDownloading: '正在下載更新...',
      updateDownloadedPrefix: '已下載',
      updateInstalling: '正在安裝重啟...',
      updateError: '更新來源連線失敗',
      updateManualDownload: '手動下載',
      updateRetry: '重試',
      fonts: { mono: '等寬小票', serif: '復古襯線', sans: '無襯線體' },
      sizes: { sm: '精簡', md: '標準', lg: '加大' },
      widths: { narrow: '58mm 窄', standard: '68mm 中', wide: '80mm 寬' },
      printerNames: {
        cream: '奶白',
        butter: '奶油黃',
        matcha: '抹茶',
        teal: '海鹽青',
        mist: '霧藍',
        lavender: '芋泥紫',
        sakura: '櫻粉',
        persimmon: '柿橘',
        cocoa: '可可棕',
        obsidian: '炭黑',
      },
      paperNames: {
        thermal: '熱感白',
        vintage: '復古米',
        butter: '鵝黃紙',
        peach: '杏桃橘',
        blush: '淺櫻粉',
        lavender: '霧紫紙',
        sky: '晴空藍',
        mint: '薄荷綠',
        slate: '淺岩灰',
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
    tabNew: 'New',
    tabOpen: 'Open',
    clearDraft: 'Clear',
    undoClear: 'Undo',
    openSearchPlaceholder: 'Filter notes…',
    openNoMatch: 'No matching receipts',
    charEmpty: '0 chars · Empty',
    charUnit: 'chars',
    lineUnit: 'lines',
    openActiveGroup: 'On Desk',
    openArchivedGroup: 'Archived',
    openEmpty: 'No receipts yet. Switch to New to print your first note.',
    openGoNew: 'New Note',
    focusNote: 'Bring to front',
    openArchivedHint: 'Click or right-click to open',
    pinArchive: 'Pin archived note',
    unpinArchive: 'Unpin archived note',
    archivePinLimit: 'Up to 3 pinned',
    dragReorderHint: 'Drag to reorder',
    addImage: 'Insert image at cursor (paste or drop, max 4)',
    removeImage: 'Remove image',
    moveImageUp: 'Move image up',
    moveImageDown: 'Move image down',
    imageLimitHint: 'Max 4 images',
    imageDropHint: 'Drop image to attach',
    sideFeedReady: 'Ready to tear',
    titlePlaceholder: 'Title (optional)',
    contentPlaceholder: 'Write something…',
    printButton: 'Print',
    printing: 'FEEDING...',
    tearHint: 'Click or slide cutter to tear',
    tearAction: 'Tear Off',
    retractPaper: 'Edit Draft',
    stackToggle: 'Stack',
    unstackToggle: 'Spread',
    stackNeedMore: 'Need at least 2 active notes to stack',
    stackPrevNote: 'Previous note (←)',
    stackNextNote: 'Next note (→)',
    stackExpandShort: 'Spread',
    stackDetachNote: 'Pop out this note',
    stackDetachShort: 'Pop out',
    stackEditingLock: 'Editing',
    stackDragHint: 'Drag note to move stack · Scroll or click to flip · Tap to spread',
    archiveButton: 'Archive',
    settingsButton: 'Style',
    tipsButton: 'Quick tips',
    tipsTitle: 'Quick Tips',
    tipsSections: {
      edit: 'Editing & Multi-select',
      image: 'Image Shortcuts',
      note: 'Floating Notes',
      stack: 'Paper Stack & Global Keys',
    },
    tipsItems: {
      markdownPrefix: 'Type [] / - / 1. at line start for lists, or press Ctrl+1~5 anytime',
      multiSelect: 'Drag across lines, Shift+Click, or press Ctrl+A twice to select blocks for Ctrl+C/X, Delete, or format',
      pasteOrDropImg: 'Focus any desktop note and press Ctrl+V or drop image files to append lossless originals',
      imageQuickActions: 'Hover note images to copy original in 1 click; click for zoomable full-res viewer with ←/→ gallery',
      noteResize: 'Drag right/bottom edge or corner to resize; click ↺ on hover bar or double-click edge to auto-fit',
      noteCopyAndGlass: 'Highlight any text to copy selection; click copy without selection for body only (no title); right-click for translucent',
      stackControls: 'Drag stacked paper as one piece, scroll or use ←/→ to flip, Pop out a single card, or tap blank area to spread',
      globalKeys: 'Global show/hide shortcuts can be customized anytime under Style → System',
    },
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
    clearCompletedItems: 'Clear completed',
    deleteNote: 'Delete',
    confirmDelete: 'Confirm Delete',
    deleteConfirmTitle: 'Delete this receipt?',
    deleteConfirmDesc: 'This cannot be undone.',
    deleteConfirmAction: 'Delete',
    clearArchiveConfirmTitle: 'Clear all archived notes?',
    reopenPrinter: 'Show Printer',
    resizeEditorHint: 'Drag edges or handle to resize (double-click to reset)',
    resizeNoteHint: 'Drag edges or corner to resize (double-click to auto-fit)',
    resetNoteSize: 'Reset size',
    translucentOn: 'Translucent',
    translucentOff: 'Opaque',
    loadToPrinter: 'Load to printer',
    copyNote: 'Copy body',
    copySelection: 'Copy selection',
    copiedNote: 'Copied',
    exportPng: 'Export PNG',
    exportedPng: 'Exported',
    copyImage: 'Copy image',
    copiedImage: 'Copied',
    prevImage: 'Previous (←)',
    nextImage: 'Next (→)',
    clearArchive: 'Clear all',
    minimizeToTaskbar: 'Minimize to taskbar',
    hideToTray: 'Hide to tray',
    exitApp: 'Quit app',
    noActiveNotes: 'No notes on desk',
    undo: 'Undo',
    archivedToast: 'Archived',
    deletedToast: 'Deleted',
    onboardingSteps: ['Write', 'Print', 'Tear off'],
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
      title: 'Preferences',
      tabAppearance: 'Style',
      tabSystem: 'System',
      printerColor: 'Housing Color',
      paperColor: 'Paper Tint',
      fontFamily: 'Typeface',
      textSize: 'Text Size',
      receiptWidth: 'Paper Width',
      accent: 'Tape & Sticker',
      details: 'Receipt Details',
      showDateTime: 'Show date & time',
      showBarcode: 'Show bottom barcode',
      sound: 'Interactive & printer sounds',
      autostart: 'Start silently at login',
      defaultPinNewNote: 'Pin new notes by default',
      closeAction: 'On close button',
      closeToTray: 'Hide to tray',
      closeExit: 'Quit',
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
      updateTitle: 'Version',
      updateIdleHint: 'Check for updates',
      updateCheck: 'Check',
      updateChecking: 'Checking…',
      updateUpToDate: 'Up to date',
      updateAvailable: 'Update ready',
      updateDownload: 'Update',
      updateDownloading: 'Downloading...',
      updateDownloadedPrefix: 'Downloaded',
      updateInstalling: 'Installing...',
      updateError: 'Connection failed',
      updateManualDownload: 'Manual',
      updateRetry: 'Retry',
      fonts: { mono: 'Thermal Mono', serif: 'Vintage Serif', sans: 'Clean Sans' },
      sizes: { sm: 'Small', md: 'Medium', lg: 'Large' },
      widths: { narrow: '58mm', standard: '68mm', wide: '80mm' },
      printerNames: {
        cream: 'Cream',
        butter: 'Butter',
        matcha: 'Matcha',
        teal: 'Sea Salt',
        mist: 'Mist',
        lavender: 'Lavender',
        sakura: 'Blush',
        persimmon: 'Coral',
        cocoa: 'Cocoa',
        obsidian: 'Obsidian',
      },
      paperNames: {
        thermal: 'White',
        vintage: 'Cream',
        butter: 'Butter',
        peach: 'Peach',
        blush: 'Pink',
        lavender: 'Lilac',
        sky: 'Sky',
        mint: 'Mint',
        slate: 'Slate',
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
    tabNew: '新規',
    tabOpen: '開く',
    clearDraft: 'クリア',
    undoClear: '元に戻す',
    openSearchPlaceholder: 'メモを絞り込み…',
    openNoMatch: '一致するメモがありません',
    charEmpty: '0 文字 · 空',
    charUnit: '文字',
    lineUnit: '行',
    openActiveGroup: 'デスクトップ',
    openArchivedGroup: 'アーカイブ',
    openEmpty: 'まだメモがありません。「新規」から最初の 1 枚を印刷できます。',
    openGoNew: '新規作成',
    focusNote: '手前に表示',
    openArchivedHint: 'クリックまたは右クリックで開く',
    pinArchive: 'アーカイブ固定',
    unpinArchive: '固定解除',
    archivePinLimit: '固定は最大 3 件',
    dragReorderHint: 'ドラッグして並べ替え',
    addImage: 'カーソル位置に画像を挿入（貼付・ドロップ可、最大 4 枚）',
    removeImage: '画像を削除',
    moveImageUp: '画像を上へ',
    moveImageDown: '画像を下へ',
    imageLimitHint: '最大 4 枚',
    imageDropHint: 'ドロップして画像を追加',
    sideFeedReady: '切り取り準備完了',
    titlePlaceholder: 'タイトル（任意）',
    contentPlaceholder: '何か書く……',
    printButton: '印刷',
    printing: '印刷中...',
    tearHint: 'クリックまたはスライドで切り取り',
    tearAction: '切り取る',
    retractPaper: '書き直す',
    stackToggle: 'まとめる',
    unstackToggle: '広げる',
    stackNeedMore: 'まとめるには 2 枚以上のメモが必要です',
    stackPrevNote: '前のメモ（←）',
    stackNextNote: '次のメモ（→）',
    stackExpandShort: '広げる',
    stackDetachNote: 'このメモだけ取り出す',
    stackDetachShort: '出す',
    stackEditingLock: '編集中',
    stackDragHint: 'ドラッグで束ごと移動 · スクロールでめくる · クリックで広げる',
    archiveButton: 'アーカイブ',
    settingsButton: 'カスタマイズ',
    tipsButton: '使い方のコツ',
    tipsTitle: '便利 Tips',
    tipsSections: {
      edit: '編集・複数行選択',
      image: '画像の時短操作',
      note: 'デスクトップ付箋',
      stack: '紙束とグローバルキー',
    },
    tipsItems: {
      markdownPrefix: '行頭に [] / - / 1. でリスト変換、Ctrl+1~5 でも切替可能',
      multiSelect: 'マウスで行をまたいでドラッグ、Shift+クリック、Ctrl+A×2 で複数行を選択（Ctrl+C/X・削除・書式変更）',
      pasteOrDropImg: '付箋を選択して Ctrl+V でスクショ貼付、または画像ファイルをドロップで無劣化追加',
      imageQuickActions: '付箋内の画像にホバーして原画像を即コピー；クリックで拡大・1:1・←/→切替対応ビューア',
      noteResize: '右端・下端・右下角をドラッグしてリサイズ；変更後は上部バーの ↺ または端のダブルクリックで復元',
      noteCopyAndGlass: '文字をドラッグ選択して部分コピー；未選択時は本文のみコピー（タイトル除外）；右クリックで半透明',
      stackControls: 'まとめた紙束はそのまま束ごと移動、スクロールや ←/→ でめくり、「出す」で1枚取り出し・クリックで展開',
      globalKeys: '本体呼出や付箋一括非表示のショートカットはカスタマイズ → システムで変更可能',
    },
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
    clearCompletedItems: '完了済みを整理',
    deleteNote: '削除',
    confirmDelete: '削除する',
    deleteConfirmTitle: 'このメモを削除しますか？',
    deleteConfirmDesc: '削除後は元に戻せません',
    deleteConfirmAction: '削除する',
    clearArchiveConfirmTitle: 'アーカイブをすべて削除しますか？',
    reopenPrinter: '本体を表示',
    resizeEditorHint: '端やハンドルをドラッグしてサイズ調整（ダブルクリックで戻す）',
    resizeNoteHint: '右端や下端をドラッグしてサイズ調整（ダブルクリックで自動に戻す）',
    resetNoteSize: '元のサイズに戻す',
    translucentOn: '半透明表示',
    translucentOff: '不透明に戻す',
    loadToPrinter: '本体へ読込',
    copyNote: '本文をコピー',
    copySelection: '選択範囲をコピー',
    copiedNote: 'コピー済み',
    exportPng: 'PNG保存',
    exportedPng: '保存済み',
    copyImage: '画像をコピー',
    copiedImage: 'コピー済み',
    prevImage: '前へ（←）',
    nextImage: '次へ（→）',
    clearArchive: 'すべて削除',
    minimizeToTaskbar: 'タスクバーに最小化',
    hideToTray: 'トレイに格納',
    exitApp: 'アプリを終了',
    noActiveNotes: 'デスクトップにメモなし',
    undo: '元に戻す',
    archivedToast: '保管しました',
    deletedToast: '削除しました',
    onboardingSteps: ['入力', '印刷', '切り取り'],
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
      title: 'カスタマイズと設定',
      tabAppearance: '外観',
      tabSystem: 'システム',
      printerColor: '本体カラー',
      paperColor: '用紙カラー',
      fontFamily: 'フォント',
      textSize: '文字サイズ',
      receiptWidth: '用紙幅',
      accent: 'テープ・ステッカー',
      details: '印字オプション',
      showDateTime: '日時を印字する',
      showBarcode: 'バーコードを印字する',
      sound: '印刷・操作の効果音',
      autostart: 'ログイン時に静かに起動',
      defaultPinNewNote: '新しいメモを常に手前にする',
      closeAction: '閉じるボタンの動作',
      closeToTray: 'トレイ格納',
      closeExit: '終了',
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
      updateTitle: 'バージョン',
      updateIdleHint: '更新を確認',
      updateCheck: '更新を確認',
      updateChecking: '確認中…',
      updateUpToDate: '最新です',
      updateAvailable: '新しいバージョン',
      updateDownload: '今すぐ更新',
      updateDownloading: '更新をダウンロード中...',
      updateDownloadedPrefix: 'ダウンロード済み',
      updateInstalling: 'インストール中...',
      updateError: '更新サーバーに接続不可',
      updateManualDownload: '手動',
      updateRetry: '再試行',
      fonts: { mono: '等幅レシート', serif: 'レトロ明朝', sans: 'ゴシック' },
      sizes: { sm: '小', md: '中', lg: '大' },
      widths: { narrow: '58mm 細', standard: '68mm 標準', wide: '80mm 広' },
      printerNames: {
        cream: 'クリーム',
        butter: 'バター',
        matcha: '抹茶',
        teal: 'ミント青',
        mist: 'ミスト',
        lavender: 'ラベンダー',
        sakura: 'サクラ',
        persimmon: 'コーラル',
        cocoa: 'ココア',
        obsidian: 'ブラック',
      },
      paperNames: {
        thermal: 'ホワイト',
        vintage: 'クリーム',
        butter: 'レモン',
        peach: 'ピーチ',
        blush: 'ピンク',
        lavender: 'ライラック',
        sky: 'スカイ',
        mint: 'ミント',
        slate: 'スレート',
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
