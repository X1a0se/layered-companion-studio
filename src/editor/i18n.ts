export type UiLanguage = 'zh' | 'en' | 'ja';

export const UI_LANGUAGES: { code: UiLanguage; label: string; short: string }[] = [
  { code: 'zh', label: '简体中文', short: '中文' },
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'ja', label: '日本語', short: '日本語' },
];

export const HTML_LANG: Record<UiLanguage, string> = {
  zh: 'zh-CN',
  en: 'en',
  ja: 'ja',
};

export interface UiStrings {
  // App & root
  appTitle: string;
  stageLabel: string;
  loading: string;
  loadingParts: (done: number, total: number) => string;
  checkingModels: string;
  modelNotLoaded: string;
  cannotGenerateImage: string;
  // Stage toolbar
  importModel: string;
  personaStudio: string;
  chatHistory: string;
  saveSettingsBtn: string;
  settingsSavedToast: string;
  saveFailed: (err: string) => string;
  // Menu toggle & panel header
  openMenu: string;
  closeMenu: string;
  modelLabel: string;
  modelSelectTitle: string;
  importShort: string;
  rigSourceFile: string;
  rigSourceStale: string;
  rigSourceAuto: string;
  rigSourceImported: string;
  rigSourceTuned: string;
  rigStaleWarningPrefix: string;
  rigStaleWarningMid: string;
  rigStaleWarningSuffix: string;
  metaParts: (parts: number, deformers: number) => string;
  metaMissing: (count: number) => string;
  // Section headings
  displaySettings: string;
  motionControl: string;
  presetMotions: string;
  lipSync: string;
  aiPersonaMemory: string;
  openHarnessSettings: string;
  openPersonaStudio: string;
  openHistory: string;
  consolidateMemory: string;
  expressions: string;
  rigExport: string;
  partsLayers: string;
  paramControls: string;
  localSettingsSection: string;
  localSettingsHint: string;
  saveLocalSettings: string;
  resetLocalSettings: string;
  // Display settings
  presetUpper: string;
  presetFull: string;
  presetFace: string;
  resetView: string;
  resetViewTitle: string;
  bgLabel: string;
  bgArt: string;
  bgArtTitle: string;
  bgChecker: string;
  bgCheckerTitle: string;
  bgNone: string;
  bgNoneTitle: string;
  bgGray: string;
  bgGrayTitle: string;
  bgGreen: string;
  bgGreenTitle: string;
  bgImageLabel: string;
  bgImageImport: string;
  bgImageImportTitle: string;
  bgImageOn: string;
  bgImageOff: string;
  bgImageToggleTitle: (name: string) => string;
  bgPresetFlandreRoom: string;
  bgSetImageTitle: (name: string) => string;
  bgDelete: string;
  bgDeleteAria: (name: string) => string;
  bgDeleteTitle: string;
  bgImportedHint: string;
  bgFitLabel: string;
  bgFitCover: string;
  bgFitCoverTitle: string;
  bgFitContain: string;
  bgFitContainTitle: string;
  bgFitNone: string;
  bgFitNoneTitle: string;
  bgFitDisabledTitle: string;
  bgLoadFailed: (name: string) => string;
  bgStoreFailed: (name: string) => string;
  bgDeleteFailed: (name: string) => string;
  brightnessLabel: string;
  brightnessTitle: string;
  resetBtn: string;
  brightnessResetTitle: string;
  pngLabel: string;
  pngCanvas: string;
  pngCanvasTitle: string;
  pngView: string;
  pngViewTitle: string;
  pngExported: (filename: string, w: number, h: number) => string;
  exportFailed: (err: string) => string;
  meshLabel: string;
  onLabel: string;
  offLabel: string;
  selectedPartChip: (id: string) => string;
  deselectPartTitle: string;
  compareLabel: string;
  compareNone: string;
  compareBase: string;
  compareDiff: string;
  stageHint: (canHop: boolean) => string;
  // Motion & physics
  toggleBreath: string;
  toggleHead: string;
  toggleBlink: string;
  toggleGaze: string;
  togglePhysics: string;
  togglePointer: string;
  toggleAutoIdle: string;
  blinkBtn: string;
  stopAllMotionBtn: string;
  enableAllMotionBtn: string;
  pauseBtn: string;
  resumeBtn: string;
  physIntensityLabel: string;
  physWindLabel: string;
  stopBtn: string;
  idleMotionsLabel: string;
  // Lip sync
  selectVoiceFiles: string;
  voiceVowelsLabel: string;
  voiceReady: (name: string) => string;
  voiceNeedAudio: string;
  voiceNeedVowels: string;
  readFailed: (err: string) => string;
  autoTalkPrefix: string;
  autoTalkPlaying: (name: string) => string;
  autoTalkOffline: string;
  autoTalkStandby: string;
  // AI Engine, Persona & Memory panel
  chatModelLabel: string;
  chatModelTitle: string;
  followCliDefault: string;
  summaryModelLabel: string;
  summaryModelTitle: string;
  reuseMainModel: string;
  engineStatusLine: (harness: string, turns: number, memoryUpdating: boolean) => string;
  saving: string;
  savedNextTurn: string;
  memoryConsolidateTriggered: string;
  memoryConsolidateFailed: string;
  sendFailedHttp: (status: number) => string;
  replyVoiceWarning: (warn: string) => string;
  chatServiceUnreachable: (err: string) => string;
  resetFailed: string;
  newChatArchiving: string;
  // Expressions
  exprNone: string;
  sweatLabel: string;
  sweatBig: string;
  sweatSmall: string;
  browGhostLabel: string;
  expressionsHint: string;
  // Rig export & tuning
  exportRigBtn: string;
  importRigBtn: string;
  restoreDefaultsBtn: string;
  rigExportDone: (kb: string, parts: number, deformers: number) => string;
  rigImportDone: (label: string, parts: number, deformers: number, chains: number) => string;
  rigMissingParts: (list: string) => string;
  rigTunedApplied: string;
  rigResetAutoDone: string;
  rigExportHintPrefix: string;
  rigExportHintSuffix: string;
  manualTuningSummary: string;
  // Part layers
  showAllParts: string;
  deselectPart: string;
  partMeshLabel: (cols: number, rows: number) => string;
  partParentLabel: string;
  noneLabel: string;
  partClipToLabel: string;
  partsListSummary: string;
  autoRigNotesSummary: string;
  // Parameters
  clearManualOverrides: string;
  paramControlsHint: string;
  segmentPhysicsSummary: (count: number) => string;
  // Chat bar & caption
  clickEnableAudio: string;
  clickContinue: string;
  clickCloseCaption: string;
  textOnlyCaptionHint: string;
  chatPlaceholder: string;
  chatThinking: string;
  send: string;
  sending: string;
  stopWaiting: string;
  retrySend: string;
  newChat: string;
  skipSpeech: string;
  doubleClickSkipHint: string;
  volumeLabel: string;
  muteAudio: string;
  unmuteAudio: string;
  noVowelLipSyncHint: string;
  confirmDiscardChanges: string;
  deleteTurn: string;
  replayVoice: string;
  replayingVoice: string;
  replayFailed: (err: string) => string;
  // History modal
  historyTitle: string;
  historySub: string;
  tabDialogue: string;
  tabMemory: string;
  searchPlaceholder: string;
  exportMd: string;
  clearHistory: string;
  confirmClear: string;
  noHistory: string;
  you: string;
  memCharTitle: string;
  memUserTitle: string;
  memWorldTitle: string;
  memEditHint: string;
  memSaveBtn: string;
  memDiscardBtn: string;
  memSavedToast: string;
  memUnsavedBadge: string;
  refresh: string;
  close: string;
  cancel: string;
  // Memory Ledger v2
  tabSummaries: string;
  tabDetails: string;
  tabBonds: string;
  memHealthSummary: (unconsolidated: number, dirty: number) => string;
  memHealthClean: string;
  memBackfillAll: string;
  memConsolidating: string;
  memOmitBtn: string;
  memOmittedBadge: string;
  memUnomitBtn: string;
  memForestEmpty: string;
  memMergeSelected: (count: number) => string;
  memMerging: string;
  memNodeLeaf: string;
  memNodeSeed: string;
  memNodeDirty: string;
  memNodeLevel: (lvl: number) => string;
  memExpandChildren: (count: number) => string;
  memCollapseChildren: string;
  memEdit: string;
  memSave: string;
  memDelete: string;
  memLifeTitle: string;
  memLifeUser: string;
  memLifeChar: string;
  memTierPinned: string;
  memTierActive: string;
  memTierArchive: string;
  memLifeAddPlaceholder: string;
  memLifeAnchorsPlaceholder: string;
  memLifeUntilLabel: string;
  memAddBtn: string;
  memKnowledgeTitle: string;
  memKnowledgeHint: string;
  memKnowledgeAddPlaceholder: string;
  memRelTitle: string;
  memRelRelationLabel: string;
  memRelRelationPh: string;
  memRelInnerLabel: string;
  memRelOuterLabel: string;
  memRelNoteLabel: string;
  memRelNotePh: string;
  memRelUnknown: string;
  memFocusTitle: string;
  memFocusEmpty: string;
  memFocusClear: string;
  memPlansTitle: string;
  memPlansOpen: string;
  memPlansResolved: string;
  memPlanKindPromise: string;
  memPlanKindFollowup: string;
  memPlanAddPh: string;
  memPlanTimePh: string;
  memPlanDone: string;
  memPlanCancelled: string;
  memPlanFailed: string;
  memPlanReopen: string;
  memPlanReasonPh: string;
  memSharedSectionTitle: string;
  memPublicCardTitle: string;
  memPublicNicknamePh: string;
  memPublicTimezonePh: string;
  memPublicNotesPh: string;
  memWorldEventsEmpty: string;
  memActionDone: string;
  // Persona Studio
  personaTitle: string;
  personaSubPrefix: string;
  personaSubSuffix: string;
  personaTabTemplates: string;
  personaTabGuided: string;
  personaTabAi: string;
  personaTabRaw: string;
  personaDisplayName: string;
  personaDisplayNamePh: string;
  personaVoiceLabel: string;
  personaRateLabel: string;
  personaPitchLabel: string;
  voiceScaleLabel: string;
  aiVoiceBtn: string;
  aiVoiceRunning: string;
  aiVoiceHintPlaceholder: string;
  personaTplMeta: (voice: string, rate: string, pitch: string) => string;
  personaApplyTpl: string;
  personaTplApplied: (title: string) => string;
  personaGuidedName: string;
  personaGuidedUserTitle: string;
  personaGuidedUserTitlePh: string;
  personaGuidedIdentity: string;
  personaGuidedIdentityPh: string;
  personaGuidedPersonality: string;
  personaGuidedPersonalityPh: string;
  personaGuidedContrast: string;
  personaGuidedContrastPh: string;
  personaGuidedSpeech: string;
  personaGuidedTaboos: string;
  personaGuidedCompileBtn: string;
  personaGuidedCompiled: string;
  personaGuidedDefaultUserTitle: string;
  personaGuidedDefaultSpeech: string;
  personaGuidedDefaultTaboos: string;
  personaAiDesc: string;
  personaAiIdeasLabel: string;
  personaAiIdeaChip: (index: number) => string;
  personaAiPlaceholder: string;
  personaAiGenerateBtn: string;
  personaAiGenerating: string;
  personaAiNeedIdea: string;
  personaAiRunningStatus: string;
  personaAiFailed: string;
  personaAiDoneStatus: string;
  personaGenerateFailed: (err: string) => string;
  personaVoiceRecStatus: string;
  personaVoiceRecFailed: string;
  personaVoiceRecDone: (voice: string, rate: string, pitch: string, scale: number, reason?: string) => string;
  personaRecommendFailed: (err: string) => string;
  personaRawPlaceholder: string;
  personaSampleDefault: string;
  personaSamplePlaceholder: string;
  personaPreviewExprTitle: string;
  personaPreviewBtn: string;
  personaPreviewing: string;
  personaPreviewStatus: string;
  personaPreviewFailed: string;
  personaPreviewSent: string;
  personaPreviewErr: (err: string) => string;
  personaSavingStatus: string;
  personaSavedStatus: (model: string) => string;
  personaSaveBtn: string;
  // Harness Settings Modal
  harnessTitle: string;
  harnessSub: string;
  harnessTabCli: string;
  harnessTabOpenai: string;
  harnessTabCustom: string;
  harnessCliDetected: string;
  harnessCliNotInstalled: string;
  harnessCliModelLabel: string;
  harnessCliModelPh: string;
  harnessCliSummaryLabel: string;
  harnessCliSummaryPh: string;
  harnessPresetLabel: string;
  harnessBaseUrlLabel: string;
  harnessApiKeyPrefix: string;
  harnessApiKeySaved: (mask: string) => string;
  harnessApiKeyKeepPh: string;
  harnessApiKeyNoKeyPh: string;
  harnessClearKey: string;
  harnessOpenaiModelLabel: string;
  harnessOpenaiSummaryLabel: string;
  harnessOpenaiSummaryPh: string;
  harnessMaxTurnsLabel: (turns: number) => string;
  harnessCustomDescPrefix: string;
  harnessCustomDescMid: string;
  harnessCustomDescSuffix: string;
  harnessCustomCmdLabel: string;
  harnessCustomCmdPh: string;
  harnessCustomStdinLabel: string;
  harnessCustomTimeoutLabel: string;
  harnessSavingStatus: string;
  harnessSavedStatus: string;
  harnessTestingStatus: string;
  harnessTestFailed: string;
  harnessTestSuccess: (ms: number, reply: string) => string;
  harnessTestErr: (err: string) => string;
  harnessTestBtn: string;
  harnessTestingBtn: string;
  harnessSaveBtn: string;
  // Multi-profile API & Protocol UI
  harnessTabApi: string;
  harnessProfilesTitle: string;
  harnessProfileAdd: string;
  harnessProfileDuplicate: string;
  harnessProfileDelete: string;
  harnessProfileActiveBadge: string;
  harnessProfileNameLabel: string;
  harnessProfileNamePh: string;
  harnessProtocolLabel: string;
  harnessProtocolOpenai: string;
  harnessProtocolAnthropic: string;
  harnessProtocolGemini: string;
  harnessEndpointPreview: (url: string, verbatim: boolean) => string;
  harnessBaseUrlTip: string;
  harnessApiKeyShow: string;
  harnessApiKeyHide: string;
  harnessFetchModelsBtn: string;
  harnessFetchingModelsBtn: string;
  harnessModelsLoaded: (count: number) => string;
  harnessModelsFilterPh: string;
  harnessModelsEmpty: string;
  harnessAdvancedToggle: string;
  harnessTemperatureLabel: (val: number) => string;
  harnessMaxTokensLabel: string;
  harnessMaxTokensPh: string;
  harnessTopPLabel: string;
  harnessTopPPh: string;
  harnessTimeoutLabel: string;
  harnessThinkingLabel: string;
  harnessThinkingDefault: string;
  harnessThinkingOff: string;
  harnessThinkingLow: string;
  harnessThinkingMedium: string;
  harnessThinkingHigh: string;
  harnessThinkingHint: string;
  harnessMobileSavedStatus: string;
  // Model Import Modal
  importWelcomeTitle: string;
  importModalTitle: string;
  importWelcomeSub: string;
  importModalSub: string;
  importInstalledLabel: string;
  importCurrentBadge: string;
  importTabZip: string;
  importTabSample: string;
  importTabCreate: string;
  importCustomIdLabel: string;
  importCustomIdPh: string;
  importDropTitle: string;
  importDropHintPrefix: string;
  importDropHintAnd: string;
  importDropHintSuffix: string;
  importZipOnlyErr: string;
  importZipUploading: (name: string) => string;
  importFailedHttp: (status: number) => string;
  importZipSuccess: (modelId: string, parts: number) => string;
  importFailedErr: (err: string) => string;
  importSampleDescPrefix: string;
  importSampleDescBold: string;
  importSampleDescSuffix: string;
  importSampleLicenseFallback: string;
  importAcceptLicensePrefix: string;
  importAcceptLicenseSuffix: string;
  importNeedLicenseErr: string;
  importSampleDownloading: string;
  importDownloadFailedHttp: (status: number) => string;
  importSampleReady: (parts: number) => string;
  importDownloadFailedErr: (err: string) => string;
  importSampleBtn: string;
  importSampleBusyBtn: string;
  importSampleManualLink: string;
  importStep1Title: string;
  importStep1Desc: string;
  importStep2Title: string;
  importStep3Title: string;
  importCopy: string;
  importCopied: string;
  importGuideSummary: string;
  importCopyAll: string;
  importCopiedAll: string;
  // Panel tabs & voice input & streaming & enhanced import
  panelTabCompanion: string;
  panelTabDebug: string;
  debugDisplayExport: string;
  quickActionsSection: string;
  micStartTitle: string;
  micStopTitle: string;
  micListening: string;
  micAutoSendLabel: string;
  micError: (err: string) => string;
  chatStreaming: string;
  importUploadProgress: (name: string, pct: number) => string;
  importUploadProcessing: (name: string) => string;
  importOverwriteTitle: (modelId: string) => string;
  importOverwriteDesc: (modelId: string) => string;
  importOverwriteConfirm: string;
  importPromptsHeading: string;
  importCopyPrompt: string;
  importCopyWithConstraints: string;
  importFullGuideToggle: string;
  // Onboarding spotlight tour
  tourTriggerTitle: string;
  tourReplayBtn: string;
  tourSkip: string;
  tourPrev: string;
  tourNext: string;
  tourDone: string;
  tourOpenHarness: string;
  tourStepCounter: (current: number, total: number) => string;
  tourKeyboardHint: string;
  tourStageTitle: string;
  tourStageDesc: (canHop: boolean) => string;
  tourHarnessTitle: string;
  tourHarnessDesc: string;
  tourChatTitle: string;
  tourChatDesc: string;
  tourPersonaTitle: string;
  tourPersonaDesc: string;
  tourHistoryTitle: string;
  tourHistoryDesc: string;
  tourPanelTitle: string;
  tourPanelDesc: string;
}

export const I18N: Record<UiLanguage, UiStrings> = {
  zh: {
    appTitle: 'Layered Avatar Studio — 预览',
    stageLabel: '阶段 5',
    loading: '加载中…',
    loadingParts: (d, t) => `正在加载部件 ${d}/${t}`,
    checkingModels: '正在检测已安装的模型…',
    modelNotLoaded: '模型尚未加载完成',
    cannotGenerateImage: '无法生成图片',
    importModel: '📦 导入模型',
    personaStudio: '🎭 人设工坊',
    chatHistory: '💬 对话历史',
    saveSettingsBtn: '💾 保存设置',
    settingsSavedToast: '本地设置已保存',
    saveFailed: e => `保存失败: ${e}`,
    openMenu: '展开菜单',
    closeMenu: '收起菜单',
    modelLabel: '模型',
    modelSelectTitle: '位于 models/ 目录下的模型，切换后会重新加载',
    importShort: '导入…',
    rigSourceFile: 'rig.layered.json',
    rigSourceStale: '自动绑定（rig.layered.json 已过期）',
    rigSourceAuto: '自动绑定',
    rigSourceImported: '已导入',
    rigSourceTuned: '手动微调中',
    rigStaleWarningPrefix: '⚠ rig.layered.json 已过期（',
    rigStaleWarningMid: '），当前正以自动绑定显示。请运行 ',
    rigStaleWarningSuffix: ' 重新生成。',
    metaParts: (p, d) => `部件 ${p} 个 ／ 变形器 ${d} 个`,
    metaMissing: c => ` ／ 缺失 ${c}: `,
    displaySettings: '显示设置',
    motionControl: '动态控制',
    presetMotions: '预设动作（E5）',
    lipSync: '口型同步',
    aiPersonaMemory: 'AI 引擎、人设与记忆',
    openHarnessSettings: '⚡ AI 引擎与模式设置',
    openPersonaStudio: '🎭 打开人设工坊',
    openHistory: '💬 查看对话历史',
    consolidateMemory: '立即整理记忆',
    expressions: '表情（SPEC §8）',
    rigExport: '绑定导出与微调（5-5）',
    partsLayers: '部件图层',
    paramControls: '参数调节',
    localSettingsSection: '本地设置与语言',
    localSettingsHint: '将界面语言、背景、亮度、物理强度与动态开关保存到本机 config/studio-settings.local.json（不提交 Git）。',
    saveLocalSettings: '💾 保存当前设置到本地',
    resetLocalSettings: '恢复默认设置',
    presetUpper: '上半身',
    presetFull: '全身',
    presetFace: '面部特写',
    resetView: '重置视角',
    resetViewTitle: '恢复默认上半身视角',
    bgLabel: '背景',
    bgArt: '模型自带背景',
    bgArtTitle: '显示模型内置的背景绘（默认显示）',
    bgChecker: '透明（棋盘格）',
    bgCheckerTitle: '去除背景，用棋盘格标示透明区域',
    bgNone: '透明（无底色）',
    bgNoneTitle: '去除背景且不绘制底色，接入 OBS 浏览器源时可直接透明叠加',
    bgGray: '灰色',
    bgGrayTitle: '去除背景，填充灰色底色',
    bgGreen: '绿幕',
    bgGreenTitle: '去除背景，填充绿幕底色',
    bgImageLabel: '背景图片',
    bgImageImport: '导入',
    bgImageImportTitle: '选择图片文件，也可直接拖拽图片到画面中',
    bgImageOn: '开启',
    bgImageOff: '关闭',
    bgImageToggleTitle: n => `${n}。关闭后恢复上方选择的背景`,
    bgPresetFlandreRoom: '芙兰的房间',
    bgSetImageTitle: n => `将背景图片设为“${n}”`,
    bgDelete: '删除',
    bgDeleteAria: n => `删除“${n}”`,
    bgDeleteTitle: '从列表中移除，不会删除原文件',
    bgImportedHint: '导入的图片会保存在当前浏览器中，直到手动删除。',
    bgFitLabel: '图片适配方式',
    bgFitCover: '铺满画面',
    bgFitCoverTitle: '裁切超出部分以铺满整个画面',
    bgFitContain: '完整显示',
    bgFitContainTitle: '不裁切，完整容纳整张图片，四周可能出现留白',
    bgFitNone: '原始尺寸',
    bgFitNoneTitle: '不缩放并居中显示，大图超出部分会被裁切',
    bgFitDisabledTitle: '选择或导入背景图片后可用',
    bgLoadFailed: n => `无法将“${n}”作为图片加载`,
    bgStoreFailed: n => `无法将“${n}”保存到浏览器缓存，关闭页面后将不再保留`,
    bgDeleteFailed: n => `无法从浏览器缓存删除“${n}”，刷新页面后会重新出现`,
    brightnessLabel: '亮度',
    brightnessTitle: '仅调节角色亮度，不影响背景',
    resetBtn: '重置',
    brightnessResetTitle: '恢复为 1.00（原始亮度）',
    pngLabel: '透明 PNG',
    pngCanvas: '完整画布（原寸）',
    pngCanvasTitle: '按原始分辨率导出整张画布',
    pngView: '当前视角',
    pngViewTitle: '导出当前画面可见区域',
    pngExported: (f, w, h) => `导出完成: ${f}（${w}×${h}，透明背景）`,
    exportFailed: e => `导出失败: ${e}`,
    meshLabel: '网格显示',
    onLabel: '开启',
    offLabel: '关闭',
    selectedPartChip: id => `已选: ${id} ×`,
    deselectPartTitle: '取消选中部件',
    compareLabel: '与原图对比',
    compareNone: '关闭',
    compareBase: '原图',
    compareDiff: '差值',
    stageHint: canHop => `左键拖拽：头部与视线跟随 ／ ${canHop ? '左键单击：蹦跳 ／ ' : ''}右键拖拽（或 Shift+左键）：平移视角 ／ 滚轮：缩放。`,
    toggleBreath: '呼吸与身体轻晃',
    toggleHead: '头部微动',
    toggleBlink: '自动眨眼',
    toggleGaze: '视线游移',
    togglePhysics: '物理晃动',
    togglePointer: '鼠标跟随',
    toggleAutoIdle: '随机待机动作',
    blinkBtn: '眨眼',
    stopAllMotionBtn: '停止全部动作',
    enableAllMotionBtn: '全部开启',
    pauseBtn: '暂停',
    resumeBtn: '继续',
    physIntensityLabel: '物理强度',
    physWindLabel: '风力',
    stopBtn: '停止',
    idleMotionsLabel: '待机动作',
    selectVoiceFiles: '选择音频与 .vowels.json',
    voiceVowelsLabel: '元音口型（关闭 = 仅按音量）',
    voiceReady: n => `已就绪: ${n}`,
    voiceNeedAudio: '请同时选择音频文件',
    voiceNeedVowels: '请同时选择 .vowels.json 文件',
    readFailed: e => `读取失败: ${e}`,
    autoTalkPrefix: '自动语音联动: ',
    autoTalkPlaying: n => `正在播放 ${n}`,
    autoTalkOffline: '无法连接到服务器',
    autoTalkStandby: '待命中',
    chatModelLabel: '聊天模型',
    chatModelTitle: '括号内的 Low / Medium / High / XHigh 即为思考强度，切换后自动写入角色配置',
    followCliDefault: '跟随 CLI 默认',
    summaryModelLabel: '记忆整理',
    summaryModelTitle: '后台静默提炼长期记忆与跨角色见闻所使用的模型',
    reuseMainModel: '复用主对话模型',
    engineStatusLine: (h, turns, mem) => `引擎：${h} · 本轮 ${turns} 轮 · ${mem ? '记忆整理中…' : '长期记忆已启用'}`,
    saving: '正在保存…',
    savedNextTurn: '已保存，下一句对话生效',
    memoryConsolidateTriggered: '已触发后台整理长期记忆…',
    memoryConsolidateFailed: '触发记忆整理失败',
    sendFailedHttp: s => `发送失败 (${s})`,
    replyVoiceWarning: w => `已收到回复，但语音播报失败：${w}`,
    chatServiceUnreachable: e => `无法连接本地对话服务: ${e}`,
    resetFailed: '重置失败',
    newChatArchiving: '已开启新对话，旧对话正在后台归档至长期记忆',
    exprNone: '无',
    sweatLabel: '汗滴（可叠加任意表情）',
    sweatBig: '大',
    sweatSmall: '小',
    browGhostLabel: '眉毛透出刘海',
    expressionsHint: '眼睛睁开度在 1.18～1.23 时切换为睁大（eye_wide），期间瞳孔不随视线移动。笑眼在 0～0.6 闭眼，0.62～0.68 转为笑眼弧线。眉毛透出默认值（0.35）由绑定配置决定。',
    exportRigBtn: '导出 rig.layered.json',
    importRigBtn: '导入 rig.layered.json',
    restoreDefaultsBtn: '恢复默认',
    rigExportDone: (kb, p, d) => `导出完成: ${kb} KB（${p} 部件 / ${d} 变形器）`,
    rigImportDone: (l, p, d, c) => `导入完成: ${l}（${p} 部件 / ${d} 变形器 / ${c} 条物理链）`,
    rigMissingParts: list => `存在未加载的部件: ${list}`,
    rigTunedApplied: '已应用 AutoRigOptions 微调（未保存）',
    rigResetAutoDone: '已恢复为自动绑定默认值',
    rigExportHintPrefix: '将当前绑定（部件、网格、变形器、关键帧、物理、表情、动作与微调参数）以 JSON 导出或重新导入。部署到模型目录请运行 ',
    rigExportHintSuffix: '。',
    manualTuningSummary: '手动微调（AutoRigOptions）',
    showAllParts: '全部显示',
    deselectPart: '取消选择',
    partMeshLabel: (c, r) => `网格 ${c}×${r}`,
    partParentLabel: '父级: ',
    noneLabel: '无',
    partClipToLabel: ' ／ 裁剪至: ',
    partsListSummary: '部件列表（按 zIndex 排序 · 网格尺寸 · 变形器）',
    autoRigNotesSummary: '自动绑定备注',
    clearManualOverrides: '清除全部手动值',
    paramControlsHint: '拖动滑块即进入手动覆盖（加粗显示），双击滑块行可恢复自动控制。',
    segmentPhysicsSummary: c => `分段物理输出（${c}）`,
    clickEnableAudio: '请先点击一次画面以启用语音播放',
    clickContinue: '点击继续 ▼',
    clickCloseCaption: '点击关闭对话框',
    textOnlyCaptionHint: '语音合成失败 · 本次仅文字展示',
    chatPlaceholder: '和她聊点什么…（按 Enter 发送，↑ 召回上句，/ 聚焦）',
    chatThinking: '思考中…',
    send: '发送',
    sending: '思考中…',
    stopWaiting: '停止',
    retrySend: '重试',
    newChat: '新对话',
    skipSpeech: '跳过',
    doubleClickSkipHint: '双击对话框或点击「跳过」中断当前朗读',
    volumeLabel: '语音音量',
    muteAudio: '静音',
    unmuteAudio: '取消静音',
    noVowelLipSyncHint: '当前模型无元音口型轴，已自动降级为音量驱动张嘴或纯字幕模式。',
    confirmDiscardChanges: '存在未保存的修改，确定要关闭并丢弃这些内容吗？',
    deleteTurn: '删除此条',
    replayVoice: '🔊 重播',
    replayingVoice: '合成中…',
    replayFailed: err => `重播失败：${err}`,
    historyTitle: '💬 对话历史与长期记忆',
    historySub: '查看本地归档的完整对话记录，或检视角色当前的长期记忆与跨角色见闻。',
    tabDialogue: '对话记录',
    tabMemory: '三层长期记忆',
    searchPlaceholder: '搜索关键词…',
    exportMd: '导出 Markdown',
    clearHistory: '清空记录',
    confirmClear: '确认清空全部记录？',
    noHistory: '还没有和这个角色的对话记录，快在底部输入框说点什么吧！',
    you: '你',
    memCharTitle: '角色专属私密记忆 (memory.md)',
    memUserTitle: '用户共享画像 (user-profile.md)',
    memWorldTitle: '跨角色公共见闻 (world-events.md)',
    memEditHint: '可直接编辑下方三层 Markdown 记忆，点击「保存记忆」后立即写入本地文件。',
    memSaveBtn: '💾 保存记忆',
    memDiscardBtn: '放弃修改',
    memSavedToast: '长期记忆已保存，下一轮对话立即生效！',
    memUnsavedBadge: '未保存',
    refresh: '刷新',
    close: '关闭',
    cancel: '取消',
    tabSummaries: '🌲 摘要森林',
    tabDetails: '📒 生活与认知',
    tabBonds: '💞 约定与情感',
    memHealthSummary: (u, d) => `未归档 ${u} 轮${d > 0 ? ` · 待重摘脏片段 ${d} 个` : ''}`,
    memHealthClean: '所有对话已归档，记忆账本状态健康',
    memBackfillAll: '⚡ 批量补摘全部',
    memConsolidating: '整理中…',
    memOmitBtn: '🎭 番外忽略',
    memOmittedBadge: '已忽略，不计入记忆',
    memUnomitBtn: '恢复计入',
    memForestEmpty: '还没有归档的记忆片段，聊满几轮或点击「立即整理」即可生成。',
    memMergeSelected: c => `🔗 手动合并压缩 (${c})`,
    memMerging: '合并压缩中…',
    memNodeLeaf: '片段 L0',
    memNodeSeed: '种子记忆',
    memNodeDirty: '待重摘',
    memNodeLevel: lvl => `总结 L${lvl}`,
    memExpandChildren: c => `展开下层 (${c})`,
    memCollapseChildren: '收起下层',
    memEdit: '编辑',
    memSave: '保存',
    memDelete: '删除',
    memLifeTitle: '生活小档案（记住 ≠ 每回合硬提）',
    memLifeUser: '关于你',
    memLifeChar: '关于角色',
    memTierPinned: '📌 置顶常驻',
    memTierActive: '✨ 活跃时效',
    memTierArchive: '📦 沉降归档',
    memLifeAddPlaceholder: '新增一条生活习惯/偏好/近况…',
    memLifeAnchorsPlaceholder: '触发锚点词（逗号分隔，如：咖啡, 熬夜）',
    memLifeUntilLabel: '到期日',
    memAddBtn: '+ 新增',
    memKnowledgeTitle: '认知边界清单（她知道 / 以为的你的事）',
    memKnowledgeHint: '防全知隔离：仅列于此或当前对话提及的用户私事才为她所知，可随时补录或纠偏。',
    memKnowledgeAddPlaceholder: '例如：用户告诉过她自己最近在写 TypeScript 项目…',
    memRelTitle: '双轴关系与对话氛围',
    memRelRelationLabel: '关系定位',
    memRelRelationPh: '例如：亲密搭档 / 嘴硬心软的妹妹',
    memRelInnerLabel: '内心好感',
    memRelOuterLabel: '外在态度',
    memRelNoteLabel: '关系备注',
    memRelNotePh: '描述两人的相处模式或反差感…',
    memRelUnknown: '未定',
    memFocusTitle: '当前对话氛围卡',
    memFocusEmpty: '暂无记录的对话氛围快照',
    memFocusClear: '清空氛围卡',
    memPlansTitle: '约定与挂念簿',
    memPlansOpen: '进行中',
    memPlansResolved: '已了结',
    memPlanKindPromise: '双向约定',
    memPlanKindFollowup: '待跟进话题',
    memPlanAddPh: '新增一条约定或挂念…',
    memPlanTimePh: '目标时机（可选，如：周末晚上）',
    memPlanDone: '已兑现',
    memPlanCancelled: '已取消',
    memPlanFailed: '未达成',
    memPlanReopen: '重开',
    memPlanReasonPh: '可选：补充一句了结原因…',
    memSharedSectionTitle: '🌐 跨角色公共传闻与公开名片',
    memPublicCardTitle: '极简公开名片（默认全空，仅填写后才跨角色共享）',
    memPublicNicknamePh: '公开称呼（可选）',
    memPublicTimezonePh: '时区（可选，如 Asia/Shanghai）',
    memPublicNotesPh: '希望所有角色都知道的极简公开备注（可选）',
    memWorldEventsEmpty: '暂无跨角色公共传闻',
    memActionDone: '已更新记忆账本',
    personaTitle: '🎭 人设工坊',
    personaSubPrefix: '统一保存为跨 Harness 通用的 ',
    personaSubSuffix: '，切换任何 CLI 或直连 API 都能保持角色灵魂一致。',
    personaTabTemplates: '📚 预设模板库',
    personaTabGuided: '📝 引导表单编写',
    personaTabAi: '✨ AI 一键生成 / 扩写',
    personaTabRaw: '📄 Markdown 原文精修',
    personaDisplayName: '角色显示名（对话框名牌）',
    personaDisplayNamePh: '例如：芙兰朵露',
    personaVoiceLabel: '语音音色 (edge-tts)',
    personaRateLabel: '语速',
    personaPitchLabel: '音调',
    voiceScaleLabel: '共振峰',
    aiVoiceBtn: '✨ AI 推荐声线',
    aiVoiceRunning: 'AI 选角中…',
    aiVoiceHintPlaceholder: '可选：补充声线偏好（如“甜软萝莉 / 日文温柔御姐 / 毒舌少年”）',
    personaTplMeta: (v, r, p) => `音色：${v} · 语速 ${r} · 音调 ${p}`,
    personaApplyTpl: '套用此模板',
    personaTplApplied: title => `已套用模板「${title}」，可点击下方「试听语音」或切到 Markdown 精修后保存。`,
    personaGuidedName: '角色名字',
    personaGuidedUserTitle: '对用户的称呼',
    personaGuidedUserTitlePh: '例如：哥哥 / 前辈 / 搭档',
    personaGuidedIdentity: '身份与世界观锚点',
    personaGuidedIdentityPh: '例如：住在红魔馆地下室的吸血鬼少女 / 住在你桌面上的赛博程序员搭档',
    personaGuidedPersonality: '核心性格（基调）',
    personaGuidedPersonalityPh: '例如：甜软粘人、直球撒娇、好奇心强',
    personaGuidedContrast: '反差魅力（升温与记忆点）',
    personaGuidedContrastPh: '例如：平时嘴硬毒舌，但熬夜时会很心疼地督促休息',
    personaGuidedSpeech: '说话风格与口癖',
    personaGuidedTaboos: '绝对禁忌（去 AI 味）',
    personaGuidedCompileBtn: '合成到人设 Markdown 并预览 →',
    personaGuidedCompiled: '已由引导表单生成人设 Markdown，可继续微调或直接保存。',
    personaGuidedDefaultUserTitle: '你',
    personaGuidedDefaultSpeech: '每次 1～3 句自然口语，短而鲜活；括号内描写动作与神态，括号外写纯净中文口语',
    personaGuidedDefaultTaboos: '绝不说“希望这能帮到你”等 AI 客服套话，不列 1-2-3 清单',
    personaAiDesc: '用 1～2 句话描述你想要的角色感觉，系统会调用你当前配置的 Harness 自动扩写完整人设、推荐最贴合的语音声线，并生成一句试听开场白。',
    personaAiIdeasLabel: '灵感示例：',
    personaAiIdeaChip: i => `灵感 ${i}`,
    personaAiPlaceholder: '例如：表面高冷但特别护短的红茶馆老板娘，喜欢叫我笨蛋学徒，被夸时会耳根发红转移话题…',
    personaAiGenerateBtn: '✨ 使用当前 AI 引擎一键生成完整人设',
    personaAiGenerating: '正在生成人设…',
    personaAiNeedIdea: '请先输入 1～2 句你想要的角色灵感',
    personaAiRunningStatus: '正在调用当前 AI 引擎为你撰写完整人设与推荐声线…',
    personaAiFailed: 'AI 生成失败，请先确认已在「AI 引擎 / 模式」中配置好可用 Harness',
    personaAiDoneStatus: 'AI 人设生成完成！建议先点「试听语音 & 预览表情」感受效果，满意后点「保存人设」。',
    personaGenerateFailed: e => `生成失败: ${e}`,
    personaVoiceRecStatus: '正在调用当前 AI 引擎根据人设挑选最合适的音色、语速与音调…',
    personaVoiceRecFailed: 'AI 推荐声线失败，请先在「AI 引擎 / 模式」中配置好可用 Harness',
    personaVoiceRecDone: (v, r, p, s, reason) =>
      `AI 已推荐声线：${v}（语速 ${r}，音调 ${p}，共振峰 ${s}）${reason ? ` — ${reason}` : ''}。点击下方「试听语音」即可现场聆听！`,
    personaRecommendFailed: e => `推荐失败: ${e}`,
    personaRawPlaceholder: '在这里编写或精修 Markdown 格式的角色人设…',
    personaSampleDefault: '（微微歪过头，眼睛亮晶晶地看着你）你好呀，今天的我听起来怎么样？',
    personaSamplePlaceholder: '输入一句带括号描写的试听台词，例如：（歪头微笑）你好呀！',
    personaPreviewExprTitle: '试听表情',
    personaPreviewBtn: '🔊 试听语音 & 预览表情',
    personaPreviewing: '合成中…',
    personaPreviewStatus: '正在合成试听语音并驱动舞台表情…',
    personaPreviewFailed: '语音试听失败（请确认已运行 npm run setup 初始化语音环境）',
    personaPreviewSent: '已发送试听语音到舞台，请听声线效果！',
    personaPreviewErr: e => `试听失败: ${e}`,
    personaSavingStatus: '正在保存人设与声线配置…',
    personaSavedStatus: m => `已保存到 characters/${m}.persona.md，所有 Harness（CLI / API）下一轮对话立即生效！`,
    personaSaveBtn: '💾 保存人设与声线',
    harnessTitle: '⚡ AI 引擎（Harness）设置',
    harnessSub: '自由切换本机 CLI 引擎、直连 OpenAI / Claude / Gemini API（含 DeepSeek / Ollama 等）或自定义命令，驱动角色对话与演出。',
    harnessTabCli: '🖥️ 本机 CLI 引擎（自动探测）',
    harnessTabOpenai: '🌐 直连 OpenAI 兼容 API（含本地 Ollama）',
    harnessTabCustom: '🛠️ 自定义 CLI 命令适配器',
    harnessCliDetected: '已检测到',
    harnessCliNotInstalled: '未安装',
    harnessCliModelLabel: '指定对话模型（留空则跟随 CLI 默认）',
    harnessCliModelPh: '留空或从下拉建议选择',
    harnessCliSummaryLabel: '后台记忆整理模型（可选，建议轻量模型）',
    harnessCliSummaryPh: '留空则复用主对话模型',
    harnessPresetLabel: '服务商一键预设',
    harnessBaseUrlLabel: 'Base URL',
    harnessApiKeyPrefix: 'API Key（仅保存在本机 ',
    harnessApiKeySaved: mask => `已保存: ${mask}`,
    harnessApiKeyKeepPh: '留空保持已保存的 Key；输入新 Key 则覆盖',
    harnessApiKeyNoKeyPh: '本地服务无需填写',
    harnessClearKey: '清除 Key',
    harnessOpenaiModelLabel: '对话模型名',
    harnessOpenaiSummaryLabel: '记忆整理模型名（可选）',
    harnessOpenaiSummaryPh: '留空则与对话模型一致',
    harnessMaxTurnsLabel: turns => `上下文保留轮数（${turns} 轮）`,
    harnessCustomDescPrefix: '适配 OpenCode、Aider 或任何自研 CLI 工具。默认通过标准输入（stdin）传入完整提示词，也可在命令中使用 ',
    harnessCustomDescMid: ' 和 ',
    harnessCustomDescSuffix: ' 占位符。',
    harnessCustomCmdLabel: 'CLI 命令模板',
    harnessCustomCmdPh: '例如：opencode run --model {{model}}',
    harnessCustomStdinLabel: '通过 stdin 传入提示词（推荐，避免命令行转义问题）',
    harnessCustomTimeoutLabel: '超时时间（秒）',
    harnessSavingStatus: '正在保存 Harness 配置…',
    harnessSavedStatus: '已保存到 config/harness.local.json（仅存本机，不提交 Git），立即生效！',
    harnessTestingStatus: '正在保存并测试当前 Harness 连通性…',
    harnessTestFailed: '连接测试失败',
    harnessTestSuccess: (ms, reply) => `连接成功！（耗时 ${ms}ms，回复：“${reply}”）`,
    harnessTestErr: e => `测试失败: ${e}`,
    harnessTestBtn: '🧪 测试连接',
    harnessTestingBtn: '测试中…',
    harnessSaveBtn: '💾 保存配置',
    harnessTabApi: '🌐 直连 API（多档案 · OpenAI / Claude / Gemini）',
    harnessProfilesTitle: 'API 配置档案',
    harnessProfileAdd: '+ 新建档案',
    harnessProfileDuplicate: '复制',
    harnessProfileDelete: '删除',
    harnessProfileActiveBadge: '使用中',
    harnessProfileNameLabel: '档案名称',
    harnessProfileNamePh: '例如：DeepSeek 主力 / 我的中转站 / 本地 Ollama',
    harnessProtocolLabel: '接口协议',
    harnessProtocolOpenai: 'OpenAI 兼容',
    harnessProtocolAnthropic: 'Anthropic 原生',
    harnessProtocolGemini: 'Gemini 原生',
    harnessEndpointPreview: (url, verbatim) => `${verbatim ? '原样地址' : '实际请求'}：POST ${url}`,
    harnessBaseUrlTip: '支持自动补全 /v1 或 /v1beta；末尾加 # 可禁用自动补全',
    harnessApiKeyShow: '显示',
    harnessApiKeyHide: '隐藏',
    harnessFetchModelsBtn: '🔄 拉取模型',
    harnessFetchingModelsBtn: '拉取中…',
    harnessModelsLoaded: count => `已拉取 ${count} 个可用模型`,
    harnessModelsFilterPh: '搜索筛选模型名…',
    harnessModelsEmpty: '未匹配到模型，可直接手填任意模型名',
    harnessAdvancedToggle: '高级请求参数（温度 / Max Tokens / 思考模式 / 超时）',
    harnessTemperatureLabel: val => `采样温度 Temperature (${val.toFixed(2)})`,
    harnessMaxTokensLabel: '最大输出 Token（可选）',
    harnessMaxTokensPh: '留空由服务端决定',
    harnessTopPLabel: 'Top-P（可选）',
    harnessTopPPh: '留空默认，例如 0.95',
    harnessTimeoutLabel: '请求超时（秒）',
    harnessThinkingLabel: '思考模式（Reasoning / Thinking）',
    harnessThinkingDefault: '默认（跟随模型）',
    harnessThinkingOff: '关闭思考（推荐陪聊，防长延迟）',
    harnessThinkingLow: '轻度思考 (Low)',
    harnessThinkingMedium: '中等思考 (Medium)',
    harnessThinkingHigh: '深度思考 (High)',
    harnessThinkingHint: '回复中的 <think> 标签与思考块会自动过滤，不会念出思考过程。',
    harnessMobileSavedStatus: '已保存到手机本地存储，立即生效！',
    importWelcomeTitle: '欢迎使用 Layered Avatar Studio',
    importModalTitle: '模型导入与角色管理',
    importWelcomeSub: '当前尚未检测到模型文件，选择以下任一方式导入模型后即可开始语音陪聊与互动。',
    importModalSub: '支持拖拽 .zip 模型包导入、一键下载官方示例模型，或按指南将单张立绘拆分为可动模型。',
    importInstalledLabel: '已安装模型：',
    importCurrentBadge: ' (当前)',
    importTabZip: '📦 导入模型包 (.zip)',
    importTabSample: '✨ 一键下载示例模型（芙兰）',
    importTabCreate: '🎨 从单张立绘制作新模型',
    importCustomIdLabel: '自定义模型 ID（可选，留空自动从压缩包推断）',
    importCustomIdPh: '例如：my-oc、flandre、remilia（仅限字母/数字/连字符）',
    importDropTitle: '将模型 .zip 压缩包拖到这里，或点击选择文件',
    importDropHintPrefix: '压缩包内需包含 ',
    importDropHintAnd: ' 与底图 ',
    importDropHintSuffix: '（自动兼容顶层嵌套文件夹，自动执行 pack-model 与角色配置初始化）',
    importZipOnlyErr: '请选择 .zip 格式的 Layered Avatar Studio 模型包',
    importZipUploading: n => `正在上传并校验 ${n}…`,
    importFailedHttp: s => `导入失败 (HTTP ${s})`,
    importZipSuccess: (id, p) => `导入成功！已加载模型「${id}」（共 ${p} 个部件）`,
    importFailedErr: e => `导入失败: ${e}`,
    importSampleDescPrefix: '上游项目 ',
    importSampleDescBold: '芙兰朵露·斯卡雷特（Flandre Scarlet）',
    importSampleDescSuffix: ' 示例模型包。勾选同意模型许可后，可一键自动下载、校验并完成部件打包。',
    importSampleLicenseFallback: '原作：东方 Project（上海アリス幻樂団） / 模型制作：Tenshi Hinanawi。仅限个人非商业使用、本地体验与个人非商用直播/视频；禁止商用、禁止二次分发（含修改版）、禁止用于 AI / 机器学习训练。完整条款请参阅 models/flandre/MODEL_LICENSE.md。',
    importAcceptLicensePrefix: '我已阅读并同意上述 ',
    importAcceptLicenseSuffix: ' 使用条款',
    importNeedLicenseErr: '请先勾选同意 MODEL_LICENSE.md 使用条款',
    importSampleDownloading: '正在从 GitHub Releases 下载官方示例模型（flandre-model.zip）并自动打包部件，请稍候…',
    importDownloadFailedHttp: s => `下载失败 (HTTP ${s})`,
    importSampleReady: p => `芙兰示例模型已就绪（${p} 个部件），正在进入舞台…`,
    importDownloadFailedErr: e => `下载失败: ${e}`,
    importSampleBtn: '一键下载并导入芙兰示例模型',
    importSampleBusyBtn: '正在下载并打包…',
    importSampleManualLink: '网络受限？手动下载 zip 后切到左侧拖入 →',
    importStep1Title: '第 1 步：准备单张正面半身/全身立绘并拆分为透明部件',
    importStep1Desc: '使用 AI 图像编辑（如 NanoBanana / Gemini 图像模型）或 Photoshop/CSP，将角色立绘拆分为背景、后发、身体、头部、五官、前发等独立 PNG 部件。',
    importStep2Title: '第 2 步：使用内置 Python Toolkit 归一化、对齐与去白边',
    importStep3Title: '第 3 步：打包部件并导入（或直接放进 models/<你的角色名>/）',
    importCopy: '复制',
    importCopied: '已复制',
    importGuideSummary: '完整立绘拆分指南与 NanoBanana 提示词（可一键复制）',
    importCopyAll: '复制全文',
    importCopiedAll: '已复制全文',
    panelTabCompanion: '🌸 伴侣模式',
    panelTabDebug: '🛠️ 调试工坊',
    debugDisplayExport: '调试显示与导出',
    quickActionsSection: '快捷动作',
    micStartTitle: '点击或按住说话（语音转文字）',
    micStopTitle: '停止语音输入',
    micListening: '正在聆听…',
    micAutoSendLabel: '语音识别后自动发送',
    micError: e => `语音识别失败: ${e}`,
    chatStreaming: '正在回复…',
    importUploadProgress: (name, pct) => `正在上传 ${name}（${pct}%）…`,
    importUploadProcessing: name => `已上传 ${name}，正在解压校验与打包部件…`,
    importOverwriteTitle: id => `模型「${id}」已存在`,
    importOverwriteDesc: id => `继续导入将覆盖现有模型「${id}」的部件与绑定文件，确定要覆盖吗？`,
    importOverwriteConfirm: '确认覆盖导入',
    importPromptsHeading: '🎯 NanoBanana 提示词快捷复制',
    importCopyPrompt: '复制提示词',
    importCopyWithConstraints: '复制（含全局约束）',
    importFullGuideToggle: '展开完整立绘拆分指南（含规范与验收清单）',
    tourTriggerTitle: '新手引导教程',
    tourReplayBtn: '重看新手引导',
    tourSkip: '跳过引导',
    tourPrev: '上一步',
    tourNext: '下一步',
    tourDone: '完成引导',
    tourOpenHarness: '⚡ 立即配置 AI 引擎',
    tourStepCounter: (cur, total) => `第 ${cur} / ${total} 步`,
    tourKeyboardHint: '快捷键：← / → 切换，Esc 退出',
    tourStageTitle: '👋 欢迎来到 Layered Avatar Studio',
    tourStageDesc: canHop =>
      `这里是你与角色互动的主舞台：移动鼠标可让视线跟随，左键拖拽可带动转头，${canHop ? '单击角色可触发互动动作，' : ''}右键（或 Shift+左键）拖拽可平移画面，滚轮可自由缩放。`,
    tourHarnessTitle: '⚡ 配置 AI 引擎与双模式',
    tourHarnessDesc:
      '点击这里连接你的 AI 大脑：支持自动探测本机 CLI Agent（Antigravity / Claude Code / Codex / Gemini），也支持直连 DeepSeek、OpenAI、Ollama 等兼容 API，并可随时切换「纯粹桌宠」与「电脑助手」模式。',
    tourChatTitle: '💬 文字聊天与语音输入',
    tourChatDesc:
      '在底部输入框发送消息即可让角色开口说话并对口型。支持点击/长按麦克风语音转文字、调节语音音量或一键静音，以及快速开启新对话。',
    tourPersonaTitle: '🎭 人设工坊与声线定制',
    tourPersonaDesc:
      '想改变角色的性格、称呼或声音？打开人设工坊即可套用预设模板、填写引导表单或让 AI 一键生成人设，还能现场试听语音并预览表情效果。',
    tourHistoryTitle: '🗂️ 对话历史与长期记忆',
    tourHistoryDesc:
      '这里会保存你与角色的对话记录（支持检索、导出与语音回放），也能随时查看和手动编辑「用户画像」「世界见闻」与「角色专属记忆」三层长期记忆。',
    tourPanelTitle: '🎛️ 右侧控制面板（伴侣 / 调试）',
    tourPanelDesc:
      '展开右侧菜单即可在「伴侣模式」中切换模型、构图预设、背景图片、表情与快捷动作；切到「调试工坊」还可查看网格、物理参数、口型与导出透明 PNG / Rig。',
  },
  en: {
    appTitle: 'Layered Avatar Studio — Preview',
    stageLabel: 'Stage 5',
    loading: 'Loading…',
    loadingParts: (d, t) => `Loading parts ${d}/${t}`,
    checkingModels: 'Checking installed models…',
    modelNotLoaded: 'Model is not loaded yet',
    cannotGenerateImage: 'Failed to generate image',
    importModel: '📦 Import Model',
    personaStudio: '🎭 Persona Studio',
    chatHistory: '💬 History',
    saveSettingsBtn: '💾 Save Settings',
    settingsSavedToast: 'Local settings saved',
    saveFailed: e => `Save failed: ${e}`,
    openMenu: 'Open Menu',
    closeMenu: 'Hide Menu',
    modelLabel: 'Model',
    modelSelectTitle: 'Models under models/; switching reloads the page',
    importShort: 'Import…',
    rigSourceFile: 'rig.layered.json',
    rigSourceStale: 'Auto Rig (rig.layered.json is stale)',
    rigSourceAuto: 'Auto Rig',
    rigSourceImported: 'Imported',
    rigSourceTuned: 'Manual Tuning',
    rigStaleWarningPrefix: '⚠ rig.layered.json is stale (',
    rigStaleWarningMid: '), falling back to Auto Rig. Run ',
    rigStaleWarningSuffix: ' to regenerate it.',
    metaParts: (p, d) => `${p} parts / ${d} deformers`,
    metaMissing: c => ` / missing ${c}: `,
    displaySettings: 'Display Settings',
    motionControl: 'Motion & Physics',
    presetMotions: 'Preset Motions (E5)',
    lipSync: 'Lip Sync',
    aiPersonaMemory: 'AI Engine, Persona & Memory',
    openHarnessSettings: '⚡ AI Engine & Mode',
    openPersonaStudio: '🎭 Persona Studio',
    openHistory: '💬 View Chat History',
    consolidateMemory: 'Consolidate Memory',
    expressions: 'Expressions (SPEC §8)',
    rigExport: 'Rig Export & Tuning (5-5)',
    partsLayers: 'Part Layers',
    paramControls: 'Parameters',
    localSettingsSection: 'Local Settings & Language',
    localSettingsHint: 'Saves language, background, brightness, physics, and motion toggles to local config/studio-settings.local.json (gitignored).',
    saveLocalSettings: '💾 Save Local Settings',
    resetLocalSettings: 'Reset Defaults',
    presetUpper: 'Upper Body',
    presetFull: 'Full Body',
    presetFace: 'Close-Up',
    resetView: 'Reset View',
    resetViewTitle: 'Reset to default upper-body view',
    bgLabel: 'Background',
    bgArt: 'Model Art',
    bgArtTitle: 'Show the painted background layer bundled with the model',
    bgChecker: 'Checkerboard',
    bgCheckerTitle: 'Hide background and show a transparency checkerboard',
    bgNone: 'Transparent',
    bgNoneTitle: 'Transparent canvas with no backdrop (ideal for OBS Browser Source)',
    bgGray: 'Gray',
    bgGrayTitle: 'Solid neutral gray backdrop',
    bgGreen: 'Chroma Green',
    bgGreenTitle: 'Solid green-screen backdrop for chroma keying',
    bgImageLabel: 'Backdrop Image',
    bgImageImport: 'Import',
    bgImageImportTitle: 'Choose an image file, or drag & drop an image onto the stage',
    bgImageOn: 'On',
    bgImageOff: 'Off',
    bgImageToggleTitle: n => `${n}. Turn off to restore the selected backdrop above`,
    bgPresetFlandreRoom: "Flandre's Room",
    bgSetImageTitle: n => `Use "${n}" as backdrop`,
    bgDelete: 'Delete',
    bgDeleteAria: n => `Delete "${n}"`,
    bgDeleteTitle: 'Remove from list (does not delete the original file)',
    bgImportedHint: 'Imported images stay cached in this browser until deleted.',
    bgFitLabel: 'Image Fit',
    bgFitCover: 'Cover',
    bgFitCoverTitle: 'Scale and crop to fill the entire stage',
    bgFitContain: 'Contain',
    bgFitContainTitle: 'Show the entire image without cropping (may letterbox)',
    bgFitNone: 'Original',
    bgFitNoneTitle: 'Center at original pixel size without scaling',
    bgFitDisabledTitle: 'Select or import a backdrop image first',
    bgLoadFailed: n => `Could not load "${n}" as an image`,
    bgStoreFailed: n => `Could not cache "${n}" in browser storage; it will not persist after closing`,
    bgDeleteFailed: n => `Could not delete "${n}" from browser storage; it may reappear on reload`,
    brightnessLabel: 'Brightness',
    brightnessTitle: 'Adjust character brightness only, without affecting the backdrop',
    resetBtn: 'Reset',
    brightnessResetTitle: 'Reset to 1.00 (original brightness)',
    pngLabel: 'Transparent PNG',
    pngCanvas: 'Full Canvas',
    pngCanvasTitle: 'Export the full canvas at native resolution',
    pngView: 'Current View',
    pngViewTitle: 'Export the currently visible stage area',
    pngExported: (f, w, h) => `Exported: ${f} (${w}×${h}, transparent)`,
    exportFailed: e => `Export failed: ${e}`,
    meshLabel: 'Mesh Overlay',
    onLabel: 'On',
    offLabel: 'Off',
    selectedPartChip: id => `Selected: ${id} ×`,
    deselectPartTitle: 'Deselect part',
    compareLabel: 'Compare Base',
    compareNone: 'Off',
    compareBase: 'Base',
    compareDiff: 'Diff',
    stageHint: canHop => `Left-drag: head & gaze follow / ${canHop ? 'Left-click: hop / ' : ''}Right-drag (or Shift+Left): pan / Wheel: zoom.`,
    toggleBreath: 'Breath & Body Sway',
    toggleHead: 'Head Drift',
    toggleBlink: 'Auto Blink',
    toggleGaze: 'Gaze Saccades',
    togglePhysics: 'Physics Sway',
    togglePointer: 'Pointer Follow',
    toggleAutoIdle: 'Random Idle Clips',
    blinkBtn: 'Blink',
    stopAllMotionBtn: 'Stop All',
    enableAllMotionBtn: 'Enable All',
    pauseBtn: 'Pause',
    resumeBtn: 'Resume',
    physIntensityLabel: 'Physics',
    physWindLabel: 'Wind',
    stopBtn: 'Stop',
    idleMotionsLabel: 'Idle Clips',
    selectVoiceFiles: 'Load Audio & .vowels.json',
    voiceVowelsLabel: 'Vowel Shapes (off = volume only)',
    voiceReady: n => `Ready: ${n}`,
    voiceNeedAudio: 'Please also select an audio file',
    voiceNeedVowels: 'Please also select a .vowels.json file',
    readFailed: e => `Read failed: ${e}`,
    autoTalkPrefix: 'Live Speech Link: ',
    autoTalkPlaying: n => `Playing ${n}`,
    autoTalkOffline: 'Server unreachable',
    autoTalkStandby: 'Standby',
    chatModelLabel: 'Chat Model',
    chatModelTitle: 'Low / Medium / High / XHigh indicates reasoning effort; saved automatically',
    followCliDefault: 'Follow CLI Default',
    summaryModelLabel: 'Memory Model',
    summaryModelTitle: 'Model used in the background to consolidate long-term memory',
    reuseMainModel: 'Reuse Chat Model',
    engineStatusLine: (h, turns, mem) => `Engine: ${h} · ${turns} turns · ${mem ? 'Updating memory…' : 'Long-term memory active'}`,
    saving: 'Saving…',
    savedNextTurn: 'Saved; applies on next turn',
    memoryConsolidateTriggered: 'Triggered background memory consolidation…',
    memoryConsolidateFailed: 'Failed to trigger memory consolidation',
    sendFailedHttp: s => `Send failed (${s})`,
    replyVoiceWarning: w => `Reply received, but TTS playback failed: ${w}`,
    chatServiceUnreachable: e => `Cannot reach local chat server: ${e}`,
    resetFailed: 'Reset failed',
    newChatArchiving: 'Started new chat; archiving previous session to long-term memory',
    exprNone: 'None',
    sweatLabel: 'Sweat Drops (stackable)',
    sweatBig: 'Large',
    sweatSmall: 'Small',
    browGhostLabel: 'Brow Through Bangs',
    expressionsHint: 'Eye openness 1.18–1.23 switches to wide eyes (gaze locked). Eye smile closes at 0–0.6 and switches to curved smile eyes at 0.62–0.68. Default brow ghosting (0.35) comes from the rig.',
    exportRigBtn: 'Export rig.layered.json',
    importRigBtn: 'Import rig.layered.json',
    restoreDefaultsBtn: 'Restore Defaults',
    rigExportDone: (kb, p, d) => `Exported: ${kb} KB (${p} parts / ${d} deformers)`,
    rigImportDone: (l, p, d, c) => `Imported: ${l} (${p} parts / ${d} deformers / ${c} physics chains)`,
    rigMissingParts: list => `Missing unloaded parts: ${list}`,
    rigTunedApplied: 'Applied AutoRigOptions tuning (unsaved)',
    rigResetAutoDone: 'Restored default Auto Rig',
    rigExportHintPrefix: 'Export or re-import the full rig (parts, meshes, deformers, keyforms, physics, expressions, motions, and tuning) as JSON. To deploy into the model folder, run ',
    rigExportHintSuffix: '.',
    manualTuningSummary: 'Manual Tuning (AutoRigOptions)',
    showAllParts: 'Show All',
    deselectPart: 'Deselect',
    partMeshLabel: (c, r) => `Mesh ${c}×${r}`,
    partParentLabel: 'Parent: ',
    noneLabel: 'None',
    partClipToLabel: ' / Clip to: ',
    partsListSummary: 'Part List (sorted by zIndex · Mesh · Deformer)',
    autoRigNotesSummary: 'Auto-Rig Notes',
    clearManualOverrides: 'Clear Overrides',
    paramControlsHint: 'Drag any slider to override manually (bold). Double-click a row to return to automatic control.',
    segmentPhysicsSummary: c => `Physics Segments (${c})`,
    clickEnableAudio: 'Click anywhere on stage to unlock audio playback',
    clickContinue: 'Click to continue ▼',
    clickCloseCaption: 'Click to close dialogue box',
    textOnlyCaptionHint: 'TTS failed · Text-only reply',
    chatPlaceholder: 'Say something… (Enter send, ↑ recall, / focus)',
    chatThinking: 'Thinking…',
    send: 'Send',
    sending: 'Thinking…',
    stopWaiting: 'Stop',
    retrySend: 'Retry',
    newChat: 'New Chat',
    skipSpeech: 'Skip',
    doubleClickSkipHint: 'Double-click the dialogue box or click Skip to interrupt speech',
    volumeLabel: 'Voice Volume',
    muteAudio: 'Mute',
    unmuteAudio: 'Unmute',
    noVowelLipSyncHint: 'This model lacks vowel lip-sync axes; gracefully falling back to loudness-driven mouth or subtitle-only mode.',
    confirmDiscardChanges: 'You have unsaved changes. Close and discard them?',
    deleteTurn: 'Delete',
    replayVoice: '🔊 Replay',
    replayingVoice: 'Speaking…',
    replayFailed: err => `Replay failed: ${err}`,
    historyTitle: '💬 Chat History & Long-Term Memory',
    historySub: 'Browse archived conversations with this character or inspect the three-tier long-term memory.',
    tabDialogue: 'Dialogue Log',
    tabMemory: 'Long-Term Memory',
    searchPlaceholder: 'Filter messages…',
    exportMd: 'Export Markdown',
    clearHistory: 'Clear Log',
    confirmClear: 'Confirm clear all?',
    noHistory: 'No messages yet. Say hello using the chat bar below!',
    you: 'You',
    memCharTitle: 'Character Private Memory (memory.md)',
    memUserTitle: 'Shared User Profile (user-profile.md)',
    memWorldTitle: 'Cross-Character Events (world-events.md)',
    memEditHint: 'Edit the three-tier Markdown memories directly below and click "Save Memory" to write them to disk.',
    memSaveBtn: '💾 Save Memory',
    memDiscardBtn: 'Discard Changes',
    memSavedToast: 'Long-term memory saved; active immediately on the next turn!',
    memUnsavedBadge: 'Unsaved',
    refresh: 'Refresh',
    close: 'Close',
    cancel: 'Cancel',
    tabSummaries: '🌲 Summary Forest',
    tabDetails: '📒 Life & Knowledge',
    tabBonds: '💞 Plans & Bonds',
    memHealthSummary: (u, d) => `${u} unconsolidated turns${d > 0 ? ` · ${d} dirty leaves` : ''}`,
    memHealthClean: 'All turns archived — memory ledger is clean',
    memBackfillAll: '⚡ Backfill All',
    memConsolidating: 'Consolidating…',
    memOmitBtn: '🎭 Omit',
    memOmittedBadge: 'Omitted from memory',
    memUnomitBtn: 'Restore',
    memForestEmpty: 'No archived summary nodes yet. Chat a few turns or click Consolidate.',
    memMergeSelected: c => `🔗 Merge Selected (${c})`,
    memMerging: 'Merging…',
    memNodeLeaf: 'Episode L0',
    memNodeSeed: 'Seed',
    memNodeDirty: 'Dirty',
    memNodeLevel: lvl => `Summary L${lvl}`,
    memExpandChildren: c => `Expand (${c})`,
    memCollapseChildren: 'Collapse',
    memEdit: 'Edit',
    memSave: 'Save',
    memDelete: 'Delete',
    memLifeTitle: 'Life Details (Remembered ≠ Mentioned Every Turn)',
    memLifeUser: 'About You',
    memLifeChar: 'About Character',
    memTierPinned: '📌 Pinned',
    memTierActive: '✨ Active',
    memTierArchive: '📦 Archive',
    memLifeAddPlaceholder: 'Add a habit, preference, or recent status…',
    memLifeAnchorsPlaceholder: 'Anchor keywords (comma-separated)',
    memLifeUntilLabel: 'Until',
    memAddBtn: '+ Add',
    memKnowledgeTitle: 'Epistemic Boundary (What She Knows / Believes)',
    memKnowledgeHint: 'Anti-omniscience isolation: only facts listed here or spoken in the current chat are known to her.',
    memKnowledgeAddPlaceholder: 'e.g., User told her they are working on a TypeScript project…',
    memRelTitle: 'Dual-Axis Relationship & Dialogue Vibe',
    memRelRelationLabel: 'Relationship',
    memRelRelationPh: 'e.g., Close partner / Tsundere junior',
    memRelInnerLabel: 'Inner Affinity',
    memRelOuterLabel: 'Outer Attitude',
    memRelNoteLabel: 'Notes',
    memRelNotePh: 'Describe relationship dynamic or contrast…',
    memRelUnknown: 'Unset',
    memFocusTitle: 'Current Dialogue Vibe Card',
    memFocusEmpty: 'No active dialogue vibe snapshot',
    memFocusClear: 'Clear Vibe',
    memPlansTitle: 'Promises & Follow-ups',
    memPlansOpen: 'Open',
    memPlansResolved: 'Resolved',
    memPlanKindPromise: 'Promise',
    memPlanKindFollowup: 'Follow-up',
    memPlanAddPh: 'Add a promise or follow-up topic…',
    memPlanTimePh: 'Target timing (optional)',
    memPlanDone: 'Done',
    memPlanCancelled: 'Cancelled',
    memPlanFailed: 'Failed',
    memPlanReopen: 'Reopen',
    memPlanReasonPh: 'Optional resolution note…',
    memSharedSectionTitle: '🌐 Cross-Character Rumors & Public Card',
    memPublicCardTitle: 'Minimal Public Card (empty by default; shared only if filled)',
    memPublicNicknamePh: 'Public nickname (optional)',
    memPublicTimezonePh: 'Timezone (optional)',
    memPublicNotesPh: 'Minimal public notes visible to all characters (optional)',
    memWorldEventsEmpty: 'No cross-character rumors yet',
    memActionDone: 'Memory ledger updated',
    personaTitle: '🎭 Persona Studio',
    personaSubPrefix: 'Saved as a cross-harness ',
    personaSubSuffix: ' so your character keeps the same soul across every CLI and API.',
    personaTabTemplates: '📚 Templates',
    personaTabGuided: '📝 Guided Form',
    personaTabAi: '✨ AI Generate',
    personaTabRaw: '📄 Raw Markdown',
    personaDisplayName: 'Display Name (Dialogue Plate)',
    personaDisplayNamePh: 'e.g., Flandre Scarlet',
    personaVoiceLabel: 'TTS Voice (edge-tts)',
    personaRateLabel: 'Rate',
    personaPitchLabel: 'Pitch',
    voiceScaleLabel: 'Formant',
    aiVoiceBtn: '✨ AI Pick Voice',
    aiVoiceRunning: 'Picking…',
    aiVoiceHintPlaceholder: 'Optional voice vibe (e.g., "playful anime girl / warm Japanese voice / calm English")',
    personaTplMeta: (v, r, p) => `Voice: ${v} · Rate ${r} · Pitch ${p}`,
    personaApplyTpl: 'Apply Template',
    personaTplApplied: title => `Applied template "${title}". Click "Preview Voice" below or refine in Raw Markdown before saving.`,
    personaGuidedName: 'Character Name',
    personaGuidedUserTitle: 'How She Calls You',
    personaGuidedUserTitlePh: 'e.g., Big Brother / Senpai / Partner',
    personaGuidedIdentity: 'Identity & Worldview',
    personaGuidedIdentityPh: 'e.g., A vampire girl living in the Scarlet Devil Mansion / A cyber coding partner on your desktop',
    personaGuidedPersonality: 'Core Personality',
    personaGuidedPersonalityPh: 'e.g., Sweet, clingy, playful, curious',
    personaGuidedContrast: 'Charming Contrast (Gap Moe)',
    personaGuidedContrastPh: 'e.g., Sharp-tongued during the day, secretly worried when you stay up late',
    personaGuidedSpeech: 'Speech Style & Quirks',
    personaGuidedTaboos: 'Hard Taboos (No AI-Speak)',
    personaGuidedCompileBtn: 'Compile to Persona Markdown & Preview →',
    personaGuidedCompiled: 'Compiled guided form into Persona Markdown. Fine-tune or save directly.',
    personaGuidedDefaultUserTitle: 'you',
    personaGuidedDefaultSpeech: '1–3 short, natural spoken sentences per reply; put actions/expressions in parentheses and pure dialogue outside',
    personaGuidedDefaultTaboos: 'Never use robotic assistant phrases like "I hope this helps", never output numbered 1-2-3 lists',
    personaAiDesc: 'Describe the character vibe in 1–2 sentences. Your active AI harness will expand a full persona, recommend a matching TTS voice, and write a sample greeting.',
    personaAiIdeasLabel: 'Ideas:',
    personaAiIdeaChip: i => `Idea ${i}`,
    personaAiPlaceholder: 'e.g., A cool, sharp-tongued tearoom owner who calls me her clumsy apprentice and blushes whenever praised…',
    personaAiGenerateBtn: '✨ Generate Full Persona with Active AI Engine',
    personaAiGenerating: 'Generating…',
    personaAiNeedIdea: 'Please enter 1–2 sentences describing your character idea first',
    personaAiRunningStatus: 'Calling your active AI engine to draft a full persona and recommend a voice…',
    personaAiFailed: 'AI generation failed. Please verify your active harness in "AI Engine & Mode".',
    personaAiDoneStatus: 'Persona generated! Try "Preview Voice & Expression" below, then click "Save Persona".',
    personaGenerateFailed: e => `Generation failed: ${e}`,
    personaVoiceRecStatus: 'Asking your active AI engine to choose the best voice, rate, and pitch for this persona…',
    personaVoiceRecFailed: 'AI voice recommendation failed. Please verify your active harness in "AI Engine & Mode".',
    personaVoiceRecDone: (v, r, p, s, reason) =>
      `AI picked ${v} (rate ${r}, pitch ${p}, formant ${s})${reason ? ` — ${reason}` : ''}. Click "Preview Voice" below to audition!`,
    personaRecommendFailed: e => `Recommendation failed: ${e}`,
    personaRawPlaceholder: 'Write or refine the character persona in Markdown here…',
    personaSampleDefault: '(Tilts her head with sparkling eyes) Hi there! How does my voice sound today?',
    personaSamplePlaceholder: 'Enter a sample line with action cues, e.g.: (Tilts head and smiles) Hello!',
    personaPreviewExprTitle: 'Preview Expression',
    personaPreviewBtn: '🔊 Preview Voice & Expression',
    personaPreviewing: 'Synthesizing…',
    personaPreviewStatus: 'Synthesizing preview audio and driving stage expression…',
    personaPreviewFailed: 'Voice preview failed (make sure you ran npm run setup for the voice environment)',
    personaPreviewSent: 'Preview sent to the stage—listen to the voice!',
    personaPreviewErr: e => `Preview failed: ${e}`,
    personaSavingStatus: 'Saving persona and voice settings…',
    personaSavedStatus: m => `Saved to characters/${m}.persona.md. Active immediately on the next turn across all harnesses!`,
    personaSaveBtn: '💾 Save Persona & Voice',
    harnessTitle: '⚡ AI Engine (Harness) Settings',
    harnessSub: 'Switch freely between local CLI engines, direct OpenAI / Claude / Gemini APIs (DeepSeek / Ollama / etc.), or a custom CLI command.',
    harnessTabCli: '🖥️ Local CLI Engines (Auto-Detect)',
    harnessTabOpenai: '🌐 OpenAI-Compatible API (incl. Ollama)',
    harnessTabCustom: '🛠️ Custom CLI Command Adapter',
    harnessCliDetected: 'Detected',
    harnessCliNotInstalled: 'Not Found',
    harnessCliModelLabel: 'Chat Model Override (leave blank for CLI default)',
    harnessCliModelPh: 'Blank or pick from suggestions',
    harnessCliSummaryLabel: 'Background Memory Model (optional, lightweight recommended)',
    harnessCliSummaryPh: 'Leave blank to reuse chat model',
    harnessPresetLabel: 'Provider Preset',
    harnessBaseUrlLabel: 'Base URL',
    harnessApiKeyPrefix: 'API Key (stored locally only in ',
    harnessApiKeySaved: mask => `Saved: ${mask}`,
    harnessApiKeyKeepPh: 'Leave blank to keep saved key; enter a new one to replace',
    harnessApiKeyNoKeyPh: 'Not required for local services',
    harnessClearKey: 'Clear Key',
    harnessOpenaiModelLabel: 'Chat Model Name',
    harnessOpenaiSummaryLabel: 'Memory Model Name (optional)',
    harnessOpenaiSummaryPh: 'Leave blank to match chat model',
    harnessMaxTurnsLabel: turns => `Context Window (${turns} turns)`,
    harnessCustomDescPrefix: 'Adapt OpenCode, Aider, or any custom CLI tool. Prompts are piped via stdin by default, or use ',
    harnessCustomDescMid: ' and ',
    harnessCustomDescSuffix: ' placeholders in the command.',
    harnessCustomCmdLabel: 'CLI Command Template',
    harnessCustomCmdPh: 'e.g., opencode run --model {{model}}',
    harnessCustomStdinLabel: 'Pass prompt via stdin (recommended to avoid shell escaping issues)',
    harnessCustomTimeoutLabel: 'Timeout (seconds)',
    harnessSavingStatus: 'Saving harness configuration…',
    harnessSavedStatus: 'Saved to config/harness.local.json (local only, gitignored). Active immediately!',
    harnessTestingStatus: 'Saving and testing harness connectivity…',
    harnessTestFailed: 'Connection test failed',
    harnessTestSuccess: (ms, reply) => `Connected! (${ms}ms, reply: "${reply}")`,
    harnessTestErr: e => `Test failed: ${e}`,
    harnessTestBtn: '🧪 Test Connection',
    harnessTestingBtn: 'Testing…',
    harnessSaveBtn: '💾 Save Config',
    harnessTabApi: '🌐 Direct API (Profiles · OpenAI / Claude / Gemini)',
    harnessProfilesTitle: 'API Profiles',
    harnessProfileAdd: '+ New Profile',
    harnessProfileDuplicate: 'Duplicate',
    harnessProfileDelete: 'Delete',
    harnessProfileActiveBadge: 'Active',
    harnessProfileNameLabel: 'Profile Name',
    harnessProfileNamePh: 'e.g., DeepSeek / My Relay / Local Ollama',
    harnessProtocolLabel: 'API Protocol',
    harnessProtocolOpenai: 'OpenAI Compatible',
    harnessProtocolAnthropic: 'Anthropic Native',
    harnessProtocolGemini: 'Gemini Native',
    harnessEndpointPreview: (url, verbatim) => `${verbatim ? 'Verbatim' : 'Resolved'}: POST ${url}`,
    harnessBaseUrlTip: 'Auto-completes /v1 or /v1beta; append # to force verbatim URL',
    harnessApiKeyShow: 'Show',
    harnessApiKeyHide: 'Hide',
    harnessFetchModelsBtn: '🔄 Fetch Models',
    harnessFetchingModelsBtn: 'Fetching…',
    harnessModelsLoaded: count => `Loaded ${count} available models`,
    harnessModelsFilterPh: 'Filter models…',
    harnessModelsEmpty: 'No matching models; you can type any model name directly',
    harnessAdvancedToggle: 'Advanced Parameters (Temperature / Max Tokens / Thinking / Timeout)',
    harnessTemperatureLabel: val => `Temperature (${val.toFixed(2)})`,
    harnessMaxTokensLabel: 'Max Output Tokens (optional)',
    harnessMaxTokensPh: 'Blank for provider default',
    harnessTopPLabel: 'Top-P (optional)',
    harnessTopPPh: 'Blank for default, e.g. 0.95',
    harnessTimeoutLabel: 'Request Timeout (sec)',
    harnessThinkingLabel: 'Thinking / Reasoning Mode',
    harnessThinkingDefault: 'Default (Model decides)',
    harnessThinkingOff: 'Off (Recommended for fast chat)',
    harnessThinkingLow: 'Low',
    harnessThinkingMedium: 'Medium',
    harnessThinkingHigh: 'High',
    harnessThinkingHint: '<think> tags and reasoning blocks are automatically stripped from spoken dialogue.',
    harnessMobileSavedStatus: 'Saved to local device storage. Active immediately!',
    importWelcomeTitle: 'Welcome to Layered Avatar Studio',
    importModalTitle: 'Import Model & Character Manager',
    importWelcomeSub: 'No models detected yet. Import a model using any option below to start live voice chat and interaction.',
    importModalSub: 'Drop a .zip model package, download the official sample model in one click, or follow the guide to split a single illustration.',
    importInstalledLabel: 'Installed Models:',
    importCurrentBadge: ' (current)',
    importTabZip: '📦 Import Package (.zip)',
    importTabSample: '✨ Download Sample (Flandre)',
    importTabCreate: '🎨 Create from Single Art',
    importCustomIdLabel: 'Custom Model ID (optional; inferred from zip if blank)',
    importCustomIdPh: 'e.g., my-oc, flandre, remilia (letters, digits, hyphens)',
    importDropTitle: 'Drop a model .zip package here, or click to browse',
    importDropHintPrefix: 'Package should contain ',
    importDropHintAnd: ' and base art ',
    importDropHintSuffix: ' (nested root folders supported; auto-runs pack-model & character setup)',
    importZipOnlyErr: 'Please choose a .zip Layered Avatar Studio model package',
    importZipUploading: n => `Uploading and validating ${n}…`,
    importFailedHttp: s => `Import failed (HTTP ${s})`,
    importZipSuccess: (id, p) => `Imported "${id}" (${p} parts)!`,
    importFailedErr: e => `Import failed: ${e}`,
    importSampleDescPrefix: 'The upstream repository ',
    importSampleDescBold: 'Flandre Scarlet',
    importSampleDescSuffix: ' sample package is hosted on GitHub Releases. Accept the model license to download, verify, and pack it automatically.',
    importSampleLicenseFallback: 'Original: Touhou Project (Team Shanghai Alice) / Model: Tenshi Hinanawi. Non-commercial personal use and personal streaming/videos only. Commercial use, redistribution (including modified versions), and AI/ML training are prohibited. See models/flandre/MODEL_LICENSE.md.',
    importAcceptLicensePrefix: 'I have read and agree to the ',
    importAcceptLicenseSuffix: ' terms above',
    importNeedLicenseErr: 'Please check the box to accept MODEL_LICENSE.md first',
    importSampleDownloading: 'Downloading official sample (flandre-model.zip) from GitHub Releases and packing parts…',
    importDownloadFailedHttp: s => `Download failed (HTTP ${s})`,
    importSampleReady: p => `Flandre sample model is ready (${p} parts). Entering stage…`,
    importDownloadFailedErr: e => `Download failed: ${e}`,
    importSampleBtn: 'Download & Import Flandre Sample',
    importSampleBusyBtn: 'Downloading & Packing…',
    importSampleManualLink: 'Network restricted? Download zip manually and drop it on the left tab →',
    importStep1Title: 'Step 1: Split a front-facing illustration into transparent PNG parts',
    importStep1Desc: 'Use AI image editing (NanoBanana / Gemini) or Photoshop/CSP to separate background, back hair, body, head, facial features, and bangs into individual PNG layers.',
    importStep2Title: 'Step 2: Normalize, align, and defringe with the built-in Python Toolkit',
    importStep3Title: 'Step 3: Pack parts and import (or place under models/<your-model>/)',
    importCopy: 'Copy',
    importCopied: 'Copied',
    importGuideSummary: 'Full Illustration Splitting Guide & NanoBanana Prompts (click to copy)',
    importCopyAll: 'Copy All',
    importCopiedAll: 'Copied All',
    panelTabCompanion: '🌸 Companion',
    panelTabDebug: '🛠️ Debug Studio',
    debugDisplayExport: 'Debug Display & Export',
    quickActionsSection: 'Quick Actions',
    micStartTitle: 'Click or hold to speak (voice input)',
    micStopTitle: 'Stop voice input',
    micListening: 'Listening…',
    micAutoSendLabel: 'Auto-send after voice recognition',
    micError: e => `Voice recognition error: ${e}`,
    chatStreaming: 'Replying…',
    importUploadProgress: (name, pct) => `Uploading ${name} (${pct}%)…`,
    importUploadProcessing: name => `Uploaded ${name}, extracting and packing parts…`,
    importOverwriteTitle: id => `Model "${id}" already exists`,
    importOverwriteDesc: id => `Importing will overwrite existing parts and rig files for "${id}". Continue?`,
    importOverwriteConfirm: 'Overwrite & Import',
    importPromptsHeading: '🎯 Quick Copy NanoBanana Prompts',
    importCopyPrompt: 'Copy Prompt',
    importCopyWithConstraints: 'Copy + Constraints',
    importFullGuideToggle: 'Show full splitting guide (specs & QC checklist)',
    tourTriggerTitle: 'Quick-Start Guide',
    tourReplayBtn: 'Replay Tutorial',
    tourSkip: 'Skip',
    tourPrev: 'Back',
    tourNext: 'Next',
    tourDone: 'Finish',
    tourOpenHarness: '⚡ Configure AI Engine',
    tourStepCounter: (cur, total) => `Step ${cur} of ${total}`,
    tourKeyboardHint: 'Keys: ← / → to navigate, Esc to exit',
    tourStageTitle: '👋 Welcome to Layered Avatar Studio',
    tourStageDesc: canHop =>
      `This is your interactive avatar stage: move the cursor for gaze tracking, left-drag to turn the head, ${canHop ? 'click the character to trigger a bounce, ' : ''}right-drag (or Shift+drag) to pan, and scroll to zoom.`,
    tourHarnessTitle: '⚡ AI Engine & Dual Modes',
    tourHarnessDesc:
      'Connect your AI backend here: auto-detect local CLI agents (Antigravity, Claude Code, Codex, Gemini) or connect any OpenAI-compatible API (DeepSeek, OpenAI, Ollama), and switch between Companion and Agent modes.',
    tourChatTitle: '💬 Text & Voice Chat',
    tourChatDesc:
      'Type a message here to chat with live speech and lip-sync. You can also click/hold the mic for voice input, adjust or mute volume, and start a fresh conversation anytime.',
    tourPersonaTitle: '🎭 Persona Studio & Voice',
    tourPersonaDesc:
      'Customize your avatar’s personality, voice, speed, and pitch. Pick a starter template, fill the guided form, or let AI draft a persona — then preview voice and expressions live.',
    tourHistoryTitle: '🗂️ Chat History & Long-Term Memory',
    tourHistoryDesc:
      'Browse, search, export, or replay past conversations, and inspect or edit the three-tier long-term memory (User Profile, World Events, and Character Memory).',
    tourPanelTitle: '🎛️ Control Panel (Companion / Debug)',
    tourPanelDesc:
      'Open the side panel to switch models, framing presets, backgrounds, expressions, and quick motions in Companion mode — or switch to Debug Studio for mesh, physics, rig tuning, and PNG export.',
  },
  ja: {
    appTitle: 'Layered Avatar Studio — プレビュー',
    stageLabel: 'ステージ 5',
    loading: '読み込み中…',
    loadingParts: (d, t) => `パーツ読み込み中 ${d}/${t}`,
    checkingModels: 'インストール済みモデルを確認中…',
    modelNotLoaded: 'モデルがまだ読み込まれていません',
    cannotGenerateImage: '画像を生成できませんでした',
    importModel: '📦 モデル導入',
    personaStudio: '🎭 ペルソナ工房',
    chatHistory: '💬 会話履歴',
    saveSettingsBtn: '💾 設定を保存',
    settingsSavedToast: 'ローカル設定を保存しました',
    saveFailed: e => `保存失敗: ${e}`,
    openMenu: 'メニューを開く',
    closeMenu: 'メニューを閉じる',
    modelLabel: 'モデル',
    modelSelectTitle: 'models/ 配下のモデル一覧。切り替えると再読み込みします',
    importShort: '導入…',
    rigSourceFile: 'rig.layered.json',
    rigSourceStale: '自動リグ（rig.layered.json は期限切れ）',
    rigSourceAuto: '自動リグ',
    rigSourceImported: 'インポート済み',
    rigSourceTuned: '手動微調整中',
    rigStaleWarningPrefix: '⚠ rig.layered.json が古くなっています（',
    rigStaleWarningMid: '）。現在は自動リグで表示しています。',
    rigStaleWarningSuffix: ' を実行して再生成してください。',
    metaParts: (p, d) => `パーツ ${p} 個 ／ デフォーマ ${d} 個`,
    metaMissing: c => ` ／ 欠損 ${c}: `,
    displaySettings: '表示設定',
    motionControl: 'モーション・物理制御',
    presetMotions: 'プリセット動作 (E5)',
    lipSync: 'リップシンク',
    aiPersonaMemory: 'AI エンジン・ペルソナ・記憶',
    openHarnessSettings: '⚡ AI エンジンとモード設定',
    openPersonaStudio: '🎭 ペルソナ工房を開く',
    openHistory: '💬 会話履歴を見る',
    consolidateMemory: '今すぐ記憶整理',
    expressions: '表情 (SPEC §8)',
    rigExport: 'リグ出力と微調整 (5-5)',
    partsLayers: 'パーツレイヤー',
    paramControls: 'パラメータ調整',
    localSettingsSection: 'ローカル設定と言語',
    localSettingsHint: '言語・背景・明るさ・物理強度・モーション設定をローカルの config/studio-settings.local.json に保存します（Git 除外）。',
    saveLocalSettings: '💾 現在の設定を保存',
    resetLocalSettings: '初期設定に戻す',
    presetUpper: 'バストアップ',
    presetFull: '全身',
    presetFace: '顔アップ',
    resetView: '視点リセット',
    resetViewTitle: 'デフォルトのバストアップ視点に戻す',
    bgLabel: '背景',
    bgArt: 'モデル付属背景',
    bgArtTitle: 'モデルに付属する背景イラストを表示（デフォルト）',
    bgChecker: '透過（市松模様）',
    bgCheckerTitle: '背景を消し、透過部分を市松模様で表示',
    bgNone: '透過（背景なし）',
    bgNoneTitle: '背景を描画せず透過（OBS ブラウザソースに最適）',
    bgGray: 'グレー',
    bgGrayTitle: '背景を消し、グレー単色で塗りつぶす',
    bgGreen: 'グリーンバック',
    bgGreenTitle: 'クロマキー用の緑単色背景',
    bgImageLabel: '背景画像',
    bgImageImport: '読み込み',
    bgImageImportTitle: '画像ファイルを選択、または画面へドラッグ＆ドロップ',
    bgImageOn: 'オン',
    bgImageOff: 'オフ',
    bgImageToggleTitle: n => `${n}。オフにすると上の背景選択に戻ります`,
    bgPresetFlandreRoom: 'フランの部屋',
    bgSetImageTitle: n => `背景画像を「${n}」に設定`,
    bgDelete: '削除',
    bgDeleteAria: n => `「${n}」を削除`,
    bgDeleteTitle: 'リストから削除（元ファイルは消えません）',
    bgImportedHint: '読み込んだ画像は削除するまでこのブラウザに保存されます。',
    bgFitLabel: '画像の表示方法',
    bgFitCover: '画面いっぱい',
    bgFitCoverTitle: '余白が出ないようにトリミングして全面表示',
    bgFitContain: '全体表示',
    bgFitContainTitle: '切り抜かず画像全体を表示（余白が出る場合があります）',
    bgFitNone: '原寸大',
    bgFitNoneTitle: '拡大縮小せず中央に表示',
    bgFitDisabledTitle: '背景画像を選択または読み込むと有効になります',
    bgLoadFailed: n => `「${n}」を画像として読み込めませんでした`,
    bgStoreFailed: n => `「${n}」をブラウザに保存できませんでした（ページを閉じると消えます）`,
    bgDeleteFailed: n => `「${n}」をブラウザから削除できませんでした（再読み込みで復元されます）`,
    brightnessLabel: '明るさ',
    brightnessTitle: 'キャラクターのみ明るさを調整（背景には影響しません）',
    resetBtn: 'リセット',
    brightnessResetTitle: '1.00（元の明るさ）に戻す',
    pngLabel: '透過 PNG',
    pngCanvas: 'キャンバス全体',
    pngCanvasTitle: '元の解像度でキャンバス全体を書き出し',
    pngView: '現在の表示範囲',
    pngViewTitle: '現在画面に見えている範囲を書き出し',
    pngExported: (f, w, h) => `書き出し完了: ${f}（${w}×${h}、透過背景）`,
    exportFailed: e => `書き出し失敗: ${e}`,
    meshLabel: 'メッシュ表示',
    onLabel: 'オン',
    offLabel: 'オフ',
    selectedPartChip: id => `選択中: ${id} ×`,
    deselectPartTitle: '選択を解除',
    compareLabel: '元絵と比較',
    compareNone: 'オフ',
    compareBase: '元絵',
    compareDiff: '差分',
    stageHint: canHop => `左ドラッグ：顔と視線の追従 ／ ${canHop ? '左クリック：ぴょん ／ ' : ''}右ドラッグ（または Shift+左）：視点移動 ／ ホイール：拡大縮小。`,
    toggleBreath: '呼吸・体の揺れ',
    toggleHead: '頭の微動',
    toggleBlink: '自動まばたき',
    toggleGaze: '視線移動',
    togglePhysics: '物理揺れ',
    togglePointer: 'マウス追従',
    toggleAutoIdle: 'ランダム待機動作',
    blinkBtn: 'まばたき',
    stopAllMotionBtn: 'すべて停止',
    enableAllMotionBtn: 'すべてオン',
    pauseBtn: '一時停止',
    resumeBtn: '再開',
    physIntensityLabel: '物理強度',
    physWindLabel: '風力',
    stopBtn: '停止',
    idleMotionsLabel: '待機モーション',
    selectVoiceFiles: '音声と .vowels.json を選択',
    voiceVowelsLabel: '母音リップシンク（オフ = 音量のみ）',
    voiceReady: n => `準備完了: ${n}`,
    voiceNeedAudio: '音声ファイルも選択してください',
    voiceNeedVowels: '.vowels.json ファイルも選択してください',
    readFailed: e => `読み込み失敗: ${e}`,
    autoTalkPrefix: '自動音声連携: ',
    autoTalkPlaying: n => `再生中 ${n}`,
    autoTalkOffline: 'サーバーに接続できません',
    autoTalkStandby: '待機中',
    chatModelLabel: '会話モデル',
    chatModelTitle: 'カッコ内の Low / Medium / High / XHigh は思考強度です。切り替え時に自動保存されます',
    followCliDefault: 'CLI デフォルトに従う',
    summaryModelLabel: '記憶整理モデル',
    summaryModelTitle: 'バックグラウンドで長期記憶を整理する際に使うモデル',
    reuseMainModel: '会話モデルを流用',
    engineStatusLine: (h, turns, mem) => `エンジン：${h}・今回 ${turns} 往復・${mem ? '記憶整理中…' : '長期記憶オン'}`,
    saving: '保存中…',
    savedNextTurn: '保存しました（次の発話から反映）',
    memoryConsolidateTriggered: 'バックグラウンドで長期記憶の整理を開始しました…',
    memoryConsolidateFailed: '記憶整理の開始に失敗しました',
    sendFailedHttp: s => `送信失敗 (${s})`,
    replyVoiceWarning: w => `返答を受信しましたが音声再生に失敗しました：${w}`,
    chatServiceUnreachable: e => `ローカル会話サーバーに接続できません: ${e}`,
    resetFailed: 'リセット失敗',
    newChatArchiving: '新しい会話を開始しました（前の会話はバックグラウンドで長期記憶へ整理されます）',
    exprNone: 'なし',
    sweatLabel: '汗マーク（任意の表情に重ね可）',
    sweatBig: '大',
    sweatSmall: '小',
    browGhostLabel: '前髪透け眉',
    expressionsHint: '目の開き 1.18〜1.23 で見開き（eye_wide）に切り替わり、視線追従が固定されます。笑顔目は 0〜0.6 で閉じ、0.62〜0.68 で弧線になります。眉透けの初期値（0.35）はリグ設定に依存します。',
    exportRigBtn: 'rig.layered.json を出力',
    importRigBtn: 'rig.layered.json を読込',
    restoreDefaultsBtn: '初期値に戻す',
    rigExportDone: (kb, p, d) => `出力完了: ${kb} KB（${p} パーツ / ${d} デフォーマ）`,
    rigImportDone: (l, p, d, c) => `読込完了: ${l}（${p} パーツ / ${d} デフォーマ / 物理チェーン ${c} 本）`,
    rigMissingParts: list => `未読み込みのパーツがあります: ${list}`,
    rigTunedApplied: 'AutoRigOptions の微調整を適用しました（未保存）',
    rigResetAutoDone: '自動リグの初期値に戻しました',
    rigExportHintPrefix: '現在のリグ（パーツ・メッシュ・デフォーマ・キーフォーム・物理・表情・動作・微調整）を JSON で出力／読込できます。モデルフォルダへ反映するには ',
    rigExportHintSuffix: ' を実行してください。',
    manualTuningSummary: '手動微調整（AutoRigOptions）',
    showAllParts: 'すべて表示',
    deselectPart: '選択解除',
    partMeshLabel: (c, r) => `メッシュ ${c}×${r}`,
    partParentLabel: '親: ',
    noneLabel: 'なし',
    partClipToLabel: ' ／ クリッピング: ',
    partsListSummary: 'パーツ一覧（zIndex 順・メッシュ・デフォーマ）',
    autoRigNotesSummary: '自動リグメモ',
    clearManualOverrides: '手動値をすべて解除',
    paramControlsHint: 'スライダーを動かすと手動上書き（太字）になります。行をダブルクリックで自動制御に戻ります。',
    segmentPhysicsSummary: c => `物理セグメント出力（${c}）`,
    clickEnableAudio: '音声再生を有効にするには画面をクリックしてください',
    clickContinue: 'クリックして続ける ▼',
    clickCloseCaption: 'クリックしてダイアログを閉じる',
    textOnlyCaptionHint: '音声合成に失敗 · テキストのみ表示',
    chatPlaceholder: '話しかけてみよう…（Enter 送信、↑ 履歴、/ フォーカス）',
    chatThinking: '考え中…',
    send: '送信',
    sending: '考え中…',
    stopWaiting: '停止',
    retrySend: '再試行',
    newChat: '新しい会話',
    skipSpeech: 'スキップ',
    doubleClickSkipHint: 'ダブルクリックまたは「スキップ」で読み上げを中断',
    volumeLabel: '音声音量',
    muteAudio: 'ミュート',
    unmuteAudio: 'ミュート解除',
    noVowelLipSyncHint: 'このモデルには母音リップシンク軸がないため、音量連動の口開閉または字幕のみモードで動作します。',
    confirmDiscardChanges: '未保存の変更があります。閉じて破棄してもよろしいですか？',
    deleteTurn: '削除',
    replayVoice: '🔊 再生',
    replayingVoice: '生成中…',
    replayFailed: err => `再生失敗：${err}`,
    historyTitle: '💬 会話履歴と長期記憶',
    historySub: 'ローカルに保存された会話ログの閲覧・検索・出力や、3 層長期記憶の確認ができます。',
    tabDialogue: '会話ログ',
    tabMemory: '3 層長期記憶',
    searchPlaceholder: 'キーワードで検索…',
    exportMd: 'Markdown 出力',
    clearHistory: '履歴をクリア',
    confirmClear: '本当に全件削除しますか？',
    noHistory: 'まだ会話履歴がありません。下の入力欄から話しかけてみてください！',
    you: 'あなた',
    memCharTitle: 'キャラクター専用記憶 (memory.md)',
    memUserTitle: '共有ユーザープロフィール (user-profile.md)',
    memWorldTitle: 'キャラクター間共有メモ (world-events.md)',
    memEditHint: '下の 3 層 Markdown 記憶を直接編集し、「記憶を保存」を押すとローカルファイルへ即座に保存されます。',
    memSaveBtn: '💾 記憶を保存',
    memDiscardBtn: '変更を破棄',
    memSavedToast: '長期記憶を保存しました（次の会話から反映されます）',
    memUnsavedBadge: '未保存',
    refresh: '更新',
    close: '閉じる',
    cancel: 'キャンセル',
    tabSummaries: '🌲 要約フォレスト',
    tabDetails: '📒 生活と認知',
    tabBonds: '💞 約束と関係',
    memHealthSummary: (u, d) => `未整理 ${u} ターン${d > 0 ? ` · 要再抽出 ${d} 件` : ''}`,
    memHealthClean: 'すべての会話が整理済みです',
    memBackfillAll: '⚡ すべて一括整理',
    memConsolidating: '整理中…',
    memOmitBtn: '🎭 番外除外',
    memOmittedBadge: '除外済み（記憶対象外）',
    memUnomitBtn: '記憶に戻す',
    memForestEmpty: 'まだ整理された記憶ノードがありません。会話するか「記憶を整理」を押してください。',
    memMergeSelected: c => `🔗 選択ノードを統合 (${c})`,
    memMerging: '統合中…',
    memNodeLeaf: '断片 L0',
    memNodeSeed: 'シード記憶',
    memNodeDirty: '要再抽出',
    memNodeLevel: lvl => `要約 L${lvl}`,
    memExpandChildren: c => `下位を展開 (${c})`,
    memCollapseChildren: '閉じる',
    memEdit: '編集',
    memSave: '保存',
    memDelete: '削除',
    memLifeTitle: '生活メモ（覚えている ≠ 毎回話す）',
    memLifeUser: 'あなたについて',
    memLifeChar: 'キャラについて',
    memTierPinned: '📌 固定常駐',
    memTierActive: '✨ アクティブ',
    memTierArchive: '📦 アーカイブ',
    memLifeAddPlaceholder: '習慣・好み・近況を追加…',
    memLifeAnchorsPlaceholder: '起動キーワード（カンマ区切り）',
    memLifeUntilLabel: '期限',
    memAddBtn: '+ 追加',
    memKnowledgeTitle: '認知境界リスト（彼女が知っている／思っていること）',
    memKnowledgeHint: '全知防止：ここに記録されたこと、または今の会話で話したことだけを彼女は知っています。',
    memKnowledgeAddPlaceholder: '例：最近 TypeScript プロジェクトを進めていると話した…',
    memRelTitle: '二軸関係と会話ムード',
    memRelRelationLabel: '関係性',
    memRelRelationPh: '例：親しい相棒 / ツンデレな後輩',
    memRelInnerLabel: '内面の好感',
    memRelOuterLabel: '外面の態度',
    memRelNoteLabel: '関係メモ',
    memRelNotePh: '距離感やギャップのメモ…',
    memRelUnknown: '未設定',
    memFocusTitle: '現在の会話ムードカード',
    memFocusEmpty: '現在のムード記録はありません',
    memFocusClear: 'クリア',
    memPlansTitle: '約束と気がかり帳',
    memPlansOpen: '進行中',
    memPlansResolved: '完了済み',
    memPlanKindPromise: '約束',
    memPlanKindFollowup: '続きの話題',
    memPlanAddPh: '約束や気がかりを追加…',
    memPlanTimePh: '時期（任意）',
    memPlanDone: '達成',
    memPlanCancelled: 'キャンセル',
    memPlanFailed: '未達成',
    memPlanReopen: '再開',
    memPlanReasonPh: '理由メモ（任意）…',
    memSharedSectionTitle: '🌐 キャラ間の噂と公開カード',
    memPublicCardTitle: '最小公開カード（未入力なら共有されません）',
    memPublicNicknamePh: '公開ニックネーム（任意）',
    memPublicTimezonePh: 'タイムゾーン（任意）',
    memPublicNotesPh: '全キャラに公開する最小メモ（任意）',
    memWorldEventsEmpty: 'キャラ間の噂はまだありません',
    memActionDone: '記憶帳を更新しました',
    personaTitle: '🎭 ペルソナ工房',
    personaSubPrefix: '全 Harness 共通の ',
    personaSubSuffix: ' に保存されるため、CLI や直結 API を切り替えてもキャラの個性が保たれます。',
    personaTabTemplates: '📚 プリセット一覧',
    personaTabGuided: '📝 ガイド入力',
    personaTabAi: '✨ AI 自動生成',
    personaTabRaw: '📄 Markdown 編集',
    personaDisplayName: '表示名（ネームプレート）',
    personaDisplayNamePh: '例：フランドール',
    personaVoiceLabel: '音声ボイス (edge-tts)',
    personaRateLabel: '話速',
    personaPitchLabel: '音程',
    voiceScaleLabel: 'フォルマント',
    aiVoiceBtn: '✨ AI 音声おすすめ',
    aiVoiceRunning: '選定中…',
    aiVoiceHintPlaceholder: '任意：声のイメージ（例：「元気な日本語少女 / 優しいお姉さん / クール系」）',
    personaTplMeta: (v, r, p) => `ボイス：${v}・話速 ${r}・音程 ${p}`,
    personaApplyTpl: 'このテンプレートを適用',
    personaTplApplied: title => `テンプレート「${title}」を適用しました。下の「音声試聴」で確認するか、Markdown で微調整して保存してください。`,
    personaGuidedName: 'キャラクター名',
    personaGuidedUserTitle: 'ユーザーの呼び方',
    personaGuidedUserTitlePh: '例：お兄ちゃん / 先輩 / 相棒',
    personaGuidedIdentity: '立場・世界観の軸',
    personaGuidedIdentityPh: '例：紅魔館の地下室に住む吸血鬼の妹 / デスクトップに住み着くサイバー相棒',
    personaGuidedPersonality: '基本性格',
    personaGuidedPersonalityPh: '例：甘えん坊、素直、好奇心旺盛',
    personaGuidedContrast: 'ギャップ・魅力ポイント',
    personaGuidedContrastPh: '例：普段は毒舌だけど、夜更かししていると心配して休ませてくる',
    personaGuidedSpeech: '話し方・口癖',
    personaGuidedTaboos: '禁止事項（AI っぽさ排除）',
    personaGuidedCompileBtn: 'ペルソナ Markdown を生成して確認 →',
    personaGuidedCompiled: 'ガイド入力からペルソナ Markdown を生成しました。そのまま保存または微調整できます。',
    personaGuidedDefaultUserTitle: 'あなた',
    personaGuidedDefaultSpeech: '1〜3 文の自然な話し言葉。括弧内に仕草や表情を描写し、括弧外に純粋なセリフを書く',
    personaGuidedDefaultTaboos: '「お役に立てれば幸いです」などの定型 AI 口調や 1-2-3 箇条書きを使わない',
    personaAiDesc: '1〜2 文でキャラの雰囲気を入力すると、現在の AI エンジンが完全なペルソナを作成し、最適な声と試聴セリフを提案します。',
    personaAiIdeasLabel: 'アイデア例：',
    personaAiIdeaChip: i => `例 ${i}`,
    personaAiPlaceholder: '例：クールで毒舌だけど身内思いの紅茶店の店主。私のことを「ドジ見習い」と呼び、褒められると耳まで赤くなって話を逸らす…',
    personaAiGenerateBtn: '✨ 現在の AI エンジンでペルソナを自動生成',
    personaAiGenerating: '生成中…',
    personaAiNeedIdea: '先に 1〜2 文でキャラクターのイメージを入力してください',
    personaAiRunningStatus: '現在の AI エンジンでペルソナとおすすめボイスを生成中…',
    personaAiFailed: 'AI 生成に失敗しました。「AI エンジンとモード設定」で Harness を確認してください',
    personaAiDoneStatus: 'ペルソナを生成しました！「音声試聴＆表情プレビュー」で確認してから保存してください。',
    personaGenerateFailed: e => `生成失敗: ${e}`,
    personaVoiceRecStatus: '現在の AI エンジンでペルソナに最適なボイス・話速・音程を選定中…',
    personaVoiceRecFailed: 'AI 音声おすすめに失敗しました。「AI エンジンとモード設定」を確認してください',
    personaVoiceRecDone: (v, r, p, s, reason) =>
      `AI おすすめボイス：${v}（話速 ${r}、音程 ${p}、フォルマント ${s}）${reason ? ` — ${reason}` : ''}。下の「音声試聴」でお試しください！`,
    personaRecommendFailed: e => `選定失敗: ${e}`,
    personaRawPlaceholder: 'Markdown 形式でキャラクター設定を記述・編集…',
    personaSampleDefault: '（少し首をかしげて、目を輝かせながらこちらを見る）こんにちは！今日の私の声、どう聞こえる？',
    personaSamplePlaceholder: '括弧付きの試聴セリフを入力（例：（首をかしげて微笑む）こんにちは！）',
    personaPreviewExprTitle: '試聴時の表情',
    personaPreviewBtn: '🔊 音声試聴＆表情プレビュー',
    personaPreviewing: '合成中…',
    personaPreviewStatus: '試聴音声を合成し、ステージの表情を再生中…',
    personaPreviewFailed: '音声試聴に失敗しました（npm run setup で音声環境を初期化済みか確認してください）',
    personaPreviewSent: 'ステージへ試聴音声を送信しました！',
    personaPreviewErr: e => `試聴失敗: ${e}`,
    personaSavingStatus: 'ペルソナと音声設定を保存中…',
    personaSavedStatus: m => `characters/${m}.persona.md に保存しました。次の会話から全 Harness に反映されます！`,
    personaSaveBtn: '💾 ペルソナと音声を保存',
    harnessTitle: '⚡ AI エンジン（Harness）設定',
    harnessSub: 'ローカル CLI エンジン、OpenAI / Claude / Gemini 互換 API（DeepSeek / Ollama 等）、カスタム CLI を自由に切り替えられます。',
    harnessTabCli: '🖥️ ローカル CLI エンジン（自動検出）',
    harnessTabOpenai: '🌐 OpenAI 互換 API（Ollama 対応）',
    harnessTabCustom: '🛠️ カスタム CLI コマンド',
    harnessCliDetected: '検出済み',
    harnessCliNotInstalled: '未インストール',
    harnessCliModelLabel: '会話モデル指定（空欄で CLI デフォルト）',
    harnessCliModelPh: '空欄または候補から選択',
    harnessCliSummaryLabel: '裏側の記憶整理モデル（任意・軽量モデル推奨）',
    harnessCliSummaryPh: '空欄で会話モデルを流用',
    harnessPresetLabel: 'プロバイダープリセット',
    harnessBaseUrlLabel: 'Base URL',
    harnessApiKeyPrefix: 'API Key（ローカルの ',
    harnessApiKeySaved: mask => `保存済み: ${mask}`,
    harnessApiKeyKeepPh: '空欄で既存の Key を維持・新しい Key を入力すると上書き',
    harnessApiKeyNoKeyPh: 'ローカルサービスのため不要',
    harnessClearKey: 'Key を消去',
    harnessOpenaiModelLabel: '会話モデル名',
    harnessOpenaiSummaryLabel: '記憶整理モデル名（任意）',
    harnessOpenaiSummaryPh: '空欄で会話モデルと同じ',
    harnessMaxTurnsLabel: turns => `コンテキスト保持ターン数（${turns} 往復）`,
    harnessCustomDescPrefix: 'OpenCode や Aider などの独自 CLI に対応。既定では標準入力（stdin）でプロンプトを渡し、コマンド内で ',
    harnessCustomDescMid: ' や ',
    harnessCustomDescSuffix: ' も使えます。',
    harnessCustomCmdLabel: 'CLI コマンドテンプレート',
    harnessCustomCmdPh: '例：opencode run --model {{model}}',
    harnessCustomStdinLabel: 'stdin 経由でプロンプトを渡す（エスケープ問題回避のため推奨）',
    harnessCustomTimeoutLabel: 'タイムアウト（秒）',
    harnessSavingStatus: 'Harness 設定を保存中…',
    harnessSavedStatus: 'config/harness.local.json に保存しました（ローカル専用・Git 除外）。即時反映されます！',
    harnessTestingStatus: '設定を保存して接続テストを実行中…',
    harnessTestFailed: '接続テストに失敗しました',
    harnessTestSuccess: (ms, reply) => `接続成功！（${ms}ms、返答：「${reply}」）`,
    harnessTestErr: e => `テスト失敗: ${e}`,
    harnessTestBtn: '🧪 接続テスト',
    harnessTestingBtn: 'テスト中…',
    harnessSaveBtn: '💾 設定を保存',
    harnessTabApi: '🌐 API 直結（複数プロファイル · OpenAI / Claude / Gemini）',
    harnessProfilesTitle: 'API プロファイル',
    harnessProfileAdd: '+ 新規追加',
    harnessProfileDuplicate: '複製',
    harnessProfileDelete: '削除',
    harnessProfileActiveBadge: '使用中',
    harnessProfileNameLabel: 'プロファイル名',
    harnessProfileNamePh: '例：DeepSeek 公式 / 中継サーバー / ローカル Ollama',
    harnessProtocolLabel: 'API プロトコル',
    harnessProtocolOpenai: 'OpenAI 互換',
    harnessProtocolAnthropic: 'Anthropic ネイティブ',
    harnessProtocolGemini: 'Gemini ネイティブ',
    harnessEndpointPreview: (url, verbatim) => `${verbatim ? 'そのまま使用' : '実際のリクエスト'}: POST ${url}`,
    harnessBaseUrlTip: '/v1 や /v1beta を自動補完。末尾に # を付けると補完を無効化します',
    harnessApiKeyShow: '表示',
    harnessApiKeyHide: '隠す',
    harnessFetchModelsBtn: '🔄 モデル取得',
    harnessFetchingModelsBtn: '取得中…',
    harnessModelsLoaded: count => `${count} 件のモデルを取得しました`,
    harnessModelsFilterPh: 'モデル名を検索…',
    harnessModelsEmpty: '一致するモデルがありません（任意の名前を直接入力可能）',
    harnessAdvancedToggle: '詳細パラメータ（Temperature / Max Tokens / 思考モード / タイムアウト）',
    harnessTemperatureLabel: val => `Temperature (${val.toFixed(2)})`,
    harnessMaxTokensLabel: '最大出力トークン（任意）',
    harnessMaxTokensPh: '空欄でサーバー既定値',
    harnessTopPLabel: 'Top-P（任意）',
    harnessTopPPh: '空欄で既定値（例：0.95）',
    harnessTimeoutLabel: 'タイムアウト（秒）',
    harnessThinkingLabel: '思考モード（Reasoning / Thinking）',
    harnessThinkingDefault: 'デフォルト（モデル任せ）',
    harnessThinkingOff: 'オフ（会話向け・低遅延推奨）',
    harnessThinkingLow: '低 (Low)',
    harnessThinkingMedium: '中 (Medium)',
    harnessThinkingHigh: '高 (High)',
    harnessThinkingHint: '<think> タグや思考ブロックは自動的に除去され、音声には読み上げられません。',
    harnessMobileSavedStatus: '端末ローカルに保存しました。即時反映されます！',
    importWelcomeTitle: 'Layered Avatar Studio へようこそ',
    importModalTitle: 'モデル導入・キャラクター管理',
    importWelcomeSub: 'まだモデルが見つかりません。下のいずれかの方法でモデルを導入すると音声会話とインタラクションを始められます。',
    importModalSub: '.zip モデルパッケージのドロップ導入、公式サンプルのワンクリック取得、または 1 枚絵からの分割ガイドを利用できます。',
    importInstalledLabel: '導入済みモデル：',
    importCurrentBadge: ' (現在)',
    importTabZip: '📦 モデル導入 (.zip)',
    importTabSample: '✨ サンプル取得（フラン）',
    importTabCreate: '🎨 1 枚絵から新規作成',
    importCustomIdLabel: 'カスタムモデル ID（任意・空欄で zip 名から自動推定）',
    importCustomIdPh: '例：my-oc、flandre、remilia（英数字とハイフンのみ）',
    importDropTitle: 'モデルの .zip ファイルをここにドロップ、またはクリックして選択',
    importDropHintPrefix: 'zip 内に ',
    importDropHintAnd: ' と元絵 ',
    importDropHintSuffix: ' が必要です（トップフォルダ入れ子対応・pack-model とキャラ設定を自動実行）',
    importZipOnlyErr: '.zip 形式の Layered Avatar Studio モデルを選択してください',
    importZipUploading: n => `${n} をアップロードして検証中…`,
    importFailedHttp: s => `導入失敗 (HTTP ${s})`,
    importZipSuccess: (id, p) => `導入完了！モデル「${id}」（${p} パーツ）を読み込みました`,
    importFailedErr: e => `導入失敗: ${e}`,
    importSampleDescPrefix: '上流リポジトリ ',
    importSampleDescBold: 'フランドール・スカーレット（Flandre Scarlet）',
    importSampleDescSuffix: ' の公式サンプルモデルが GitHub Releases で配布されています。ライセンスに同意すると自動ダウンロード・検証・パックを行います。',
    importSampleLicenseFallback: '原作：東方Project（上海アリス幻樂団） / モデル制作：Tenshi Hinanawi。非商用の個人利用・個人配信/動画のみ許可されます。商用利用、再配布（改変版を含む）、AI/機械学習への転用は禁止です。詳細は models/flandre/MODEL_LICENSE.md をご覧ください。',
    importAcceptLicensePrefix: '上記の ',
    importAcceptLicenseSuffix: ' の利用規約に同意します',
    importNeedLicenseErr: '先に MODEL_LICENSE.md への同意チェックを入れてください',
    importSampleDownloading: 'GitHub Releases から公式サンプル（flandre-model.zip）をダウンロードして自動パック中…',
    importDownloadFailedHttp: s => `ダウンロード失敗 (HTTP ${s})`,
    importSampleReady: p => `フランのサンプルモデル（${p} パーツ）の準備が完了しました。ステージへ移動します…`,
    importDownloadFailedErr: e => `ダウンロード失敗: ${e}`,
    importSampleBtn: 'フラン公式サンプルを自動取得＆導入',
    importSampleBusyBtn: 'ダウンロード＆パック中…',
    importSampleManualLink: '通信が不安定な場合は手動で zip をダウンロードして左のタブへドロップ →',
    importStep1Title: 'ステップ 1：正面立ち絵を透過 PNG パーツへ分割する',
    importStep1Desc: 'AI 画像編集（NanoBanana / Gemini など）や Photoshop / CLIP STUDIO PAINT で、背景・後ろ髪・体・頭・顔パーツ・前髪などを独立した PNG に分けます。',
    importStep2Title: 'ステップ 2：内蔵 Python Toolkit で正規化・位置合わせ・白縁除去',
    importStep3Title: 'ステップ 3：パーツをパックして導入（または models/<モデル名>/ に配置）',
    importCopy: 'コピー',
    importCopied: 'コピー済み',
    importGuideSummary: '立ち絵分割ガイド＆NanoBanana プロンプト全文（ワンクリックコピー）',
    importCopyAll: '全文コピー',
    importCopiedAll: 'コピー済み',
    panelTabCompanion: '🌸 パートナー',
    panelTabDebug: '🛠️ デバッグ工房',
    debugDisplayExport: 'デバッグ表示と書き出し',
    quickActionsSection: 'クイック動作',
    micStartTitle: 'クリックまたは長押しで音声入力',
    micStopTitle: '音声入力を停止',
    micListening: '聞き取り中…',
    micAutoSendLabel: '音声認識後に自動送信',
    micError: e => `音声認識エラー: ${e}`,
    chatStreaming: '応答中…',
    importUploadProgress: (name, pct) => `${name} をアップロード中（${pct}%）…`,
    importUploadProcessing: name => `${name} のアップロード完了、展開・パック処理中…`,
    importOverwriteTitle: id => `モデル「${id}」は既に存在します`,
    importOverwriteDesc: id => `続行すると既存のモデル「${id}」のパーツとリグを上書きします。よろしいですか？`,
    importOverwriteConfirm: '上書きして導入',
    importPromptsHeading: '🎯 NanoBanana プロンプト クイックコピー',
    importCopyPrompt: 'プロンプトをコピー',
    importCopyWithConstraints: '共通制約付きでコピー',
    importFullGuideToggle: '立ち絵分割ガイド全文を表示（仕様・検収チェックリスト）',
    tourTriggerTitle: 'クイックガイド',
    tourReplayBtn: 'チュートリアルを再表示',
    tourSkip: 'スキップ',
    tourPrev: '戻る',
    tourNext: '次へ',
    tourDone: '完了',
    tourOpenHarness: '⚡ AI エンジンを設定',
    tourStepCounter: (cur, total) => `${cur} / ${total}`,
    tourKeyboardHint: '操作：← / → で切替、Esc で終了',
    tourStageTitle: '👋 Layered Avatar Studio へようこそ',
    tourStageDesc: canHop =>
      `ここはキャラクターと触れ合うステージです。カーソル移動で視線追従、左ドラッグで顔の向き操作、${canHop ? 'クリックでリアクション再生、' : ''}右ドラッグ（または Shift+左ドラッグ）で移動、ホイールで拡大縮小できます。`,
    tourHarnessTitle: '⚡ AI エンジンとデュアルモード',
    tourHarnessDesc:
      'ここから AI エンジンを設定します。ローカル CLI エージェントの自動検出や DeepSeek・OpenAI・Ollama などの互換 API 接続に対応し、「パートナー」と「エージェント」モードを切り替えられます。',
    tourChatTitle: '💬 チャット＆音声入力',
    tourChatDesc:
      '下部の入力欄から話しかけると音声とリップシンクで応答します。マイクでの音声入力、音量調整・ミュート、新しい会話の開始もここで行えます。',
    tourPersonaTitle: '🎭 ペルソナ工房とボイス調整',
    tourPersonaDesc:
      'キャラクターの性格や口調、声質・速度・ピッチを自由にカスタマイズできます。テンプレート適用や AI 自動生成、音声と表情のリアルタイム試聴にも対応しています。',
    tourHistoryTitle: '🗂️ 会話履歴と長期記憶',
    tourHistoryDesc:
      'これまでの会話の検索・エクスポート・音声リプレイに加え、「ユーザー像」「世界メモ」「キャラ専用記憶」の 3 層メモリを確認・編集できます。',
    tourPanelTitle: '🎛️ 右側コントロールパネル（パートナー / デバッグ）',
    tourPanelDesc:
      '「パートナー」タブではモデル切替・構図・背景・表情・クイック動作を操作できます。「デバッグ工房」ではメッシュ表示、物理調整、パラメーター操作や PNG / Rig 書き出しが可能です。',
  },
};

export const MOTION_LABELS: Record<UiLanguage, Record<string, string>> = {
  zh: {
    nod: '点头',
    nodSmall: '轻点头',
    shake: '轻轻摇头',
    tilt: '歪头',
    tiltL: '左歪头',
    lean: '向右倾身',
    leanL: '向左倾身',
    yura: '大幅摇晃',
    flutter: '扑扇翅膀',
    talk: '说话',
    breeze: '微风',
    hop: '蹦跳',
    lookAround: '左顾右盼',
    sway: '轻轻摇晃',
    sigh: '轻叹',
  },
  en: {
    nod: 'Nod',
    nodSmall: 'Small Nod',
    shake: 'Head Shake',
    tilt: 'Tilt Right',
    tiltL: 'Tilt Left',
    lean: 'Lean Right',
    leanL: 'Lean Left',
    yura: 'Big Sway',
    flutter: 'Wing Flutter',
    talk: 'Talk',
    breeze: 'Breeze',
    hop: 'Hop',
    lookAround: 'Look Around',
    sway: 'Gentle Sway',
    sigh: 'Sigh',
  },
  ja: {
    nod: 'うなずく',
    nodSmall: '小さくうなずく',
    shake: '首を振る',
    tilt: '右に首かしげ',
    tiltL: '左に首かしげ',
    lean: '右へ傾く',
    leanL: '左へ傾く',
    yura: 'ゆらゆら',
    flutter: 'はねぱた',
    talk: 'おしゃべり',
    breeze: 'そよ風',
    hop: 'ぴょん',
    lookAround: 'きょろきょろ',
    sway: 'ゆらり',
    sigh: 'ため息',
  },
};

export function localizeMotionLabel(id: string, fallback: string, lang: UiLanguage): string {
  return MOTION_LABELS[lang][id] ?? fallback;
}

export const EXPRESSION_LABELS: Record<UiLanguage, Record<string, string>> = {
  zh: {
    smug: '得意（默认）',
    pout: '鼓嘴',
    shy: '害羞',
    surprise: '惊讶',
    sad: '难过',
    wink: '眨眼（Wink）',
    sleepy: '闭眼休息',
    smile: '微笑',
    worried: '八字眉',
    jito: '半眯眼',
    jito_worried: '无语（半眯眼+八字眉）',
    teary: '泪眼',
    teary_worried: '泪眼+八字眉',
    flat: '撇嘴',
    angry: '生气',
    jito_angry: '生气（半眯眼）',
    smirk: '坏笑',
    void: '空洞眼',
    gloom: '阴沉发青',
    dark: '黑化（阴影+空洞眼）',
    brow_up: '挑眉',
    brow_down: '压眉',
  },
  en: {
    smug: 'Smug (Default)',
    pout: 'Pout',
    shy: 'Shy',
    surprise: 'Surprised',
    sad: 'Sad',
    wink: 'Wink',
    sleepy: 'Eyes Closed',
    smile: 'Smile',
    worried: 'Worried Brows',
    jito: 'Half-Lidded',
    jito_worried: 'Deadpan (Half-Lidded + Worried)',
    teary: 'Teary Eyes',
    teary_worried: 'Teary + Worried',
    flat: 'Flat Mouth',
    angry: 'Angry',
    jito_angry: 'Glare (Angry + Half-Lidded)',
    smirk: 'Smirk',
    void: 'Hollow Eyes',
    gloom: 'Gloomy',
    dark: 'Yandere (Gloom + Hollow)',
    brow_up: 'Raised Brows',
    brow_down: 'Lowered Brows',
  },
  ja: {
    smug: 'ドヤ顔（既定）',
    pout: 'むっ',
    shy: '照れ',
    surprise: '驚き',
    sad: '悲しみ',
    wink: 'ウインク',
    sleepy: '目閉じ',
    smile: '笑顔',
    worried: '困り眉',
    jito: 'ジト目',
    jito_worried: '呆れ（ジト目＋困り眉）',
    teary: 'うる目',
    teary_worried: 'うる目＋困り眉',
    flat: '真顔口',
    angry: '怒り',
    jito_angry: '怒り（ジト目）',
    smirk: 'ニヤリ',
    void: 'ハイライト消し',
    gloom: '青ざめ',
    dark: '闇落ち（影＋虚無目）',
    brow_up: '眉上げ',
    brow_down: '眉下げ',
  },
};

export function localizeExpressionLabel(id: string, fallback: string, lang: UiLanguage): string {
  return EXPRESSION_LABELS[lang][id] ?? fallback;
}

export const TUNING_SLIDER_LABELS: Record<UiLanguage, Record<string, string>> = {
  zh: {
    turnYaw: '头部旋转 X°',
    turnPitch: '头部旋转 Y°',
    bodyTurnYaw: '身体扭转 X°',
    bodyTurnPitch: '身体前后 Y°',
    featureDepth: '五官景深',
    bangsDepth: '刘海景深',
    sideDepth: '侧发景深',
    backDepth: '后发景深',
    neckDepth: '颈部景深',
    bodyBackDepth: '后发身体景深',
    hairBackSwayPx: '后发晃动 px',
    hairSideSwayPx: '侧发晃动 px',
    bangsSwayPx: '刘海晃动 px',
    skirtSwayPx: '裙摆晃动 px (≤10)',
    apronSwayPx: '围裙晃动 px (≤8)',
    chestBouncePx: '胸部晃动 px',
    eyeSmileShut: '笑眼闭合位置',
  },
  en: {
    turnYaw: 'Head Yaw X°',
    turnPitch: 'Head Pitch Y°',
    bodyTurnYaw: 'Body Yaw X°',
    bodyTurnPitch: 'Body Pitch Y°',
    featureDepth: 'Face Depth',
    bangsDepth: 'Bangs Depth',
    sideDepth: 'Side Hair Depth',
    backDepth: 'Back Hair Depth',
    neckDepth: 'Neck Depth',
    bodyBackDepth: 'Body Back Depth',
    hairBackSwayPx: 'Back Hair Sway px',
    hairSideSwayPx: 'Side Hair Sway px',
    bangsSwayPx: 'Bangs Sway px',
    skirtSwayPx: 'Skirt Sway px (≤10)',
    apronSwayPx: 'Apron Sway px (≤8)',
    chestBouncePx: 'Chest Bounce px',
    eyeSmileShut: 'Smile Eye Shut',
  },
  ja: {
    turnYaw: '頭回転 X°',
    turnPitch: '頭回転 Y°',
    bodyTurnYaw: '体ひねり X°',
    bodyTurnPitch: '体前後 Y°',
    featureDepth: '顔パーツ深度',
    bangsDepth: '前髪深度',
    sideDepth: '横髪深度',
    backDepth: '後ろ髪深度',
    neckDepth: '首深度',
    bodyBackDepth: '後ろ髪（体）深度',
    hairBackSwayPx: '後ろ髪揺れ px',
    hairSideSwayPx: '横髪揺れ px',
    bangsSwayPx: '前髪揺れ px',
    skirtSwayPx: 'スカート揺れ px (≤10)',
    apronSwayPx: 'エプロン揺れ px (≤8)',
    chestBouncePx: '胸揺れ px',
    eyeSmileShut: '笑顔目の閉じ位置',
  },
};

export const PARAM_GROUP_LABELS: Record<UiLanguage, Record<string, string>> = {
  zh: {
    头部: '头部',
    身体: '身体',
    眼睛: '眼睛',
    眉毛: '眉毛',
    嘴部: '嘴部',
    手臂: '手臂',
    物理: '物理',
    表情: '表情',
    特效: '特效',
  },
  en: {
    头部: 'Head',
    身体: 'Body',
    眼睛: 'Eyes',
    眉毛: 'Brows',
    嘴部: 'Mouth',
    手臂: 'Arms',
    物理: 'Physics',
    表情: 'Expressions',
    特效: 'Effects',
  },
  ja: {
    头部: '頭部',
    身体: '体',
    眼睛: '目',
    眉毛: '眉',
    嘴部: '口',
    手臂: '腕',
    物理: '物理',
    表情: '表情',
    特效: 'エフェクト',
  },
};

export function localizeParamGroup(group: string, lang: UiLanguage): string {
  return PARAM_GROUP_LABELS[lang][group] ?? group;
}

const PARAM_BASE_LABELS: Record<UiLanguage, Record<string, string>> = {
  zh: {},
  en: {
    angleX: 'Head Yaw',
    angleY: 'Head Pitch',
    angleZ: 'Head Roll',
    bodyAngleX: 'Body Yaw',
    bodyAngleY: 'Body Pitch',
    bodyAngleZ: 'Body Roll',
    bodyY: 'Body Y',
    breath: 'Breath',
    weightShift: 'Weight Shift',
    eyeLOpen: 'Eye L Open',
    eyeROpen: 'Eye R Open',
    eyeSmile: 'Eye Smile',
    eyeLSmile: 'Eye L Smile',
    eyeRSmile: 'Eye R Smile',
    gazeX: 'Gaze X',
    gazeY: 'Gaze Y',
    browY: 'Brow Y',
    browAngle: 'Brow Angle',
    browLY: 'Brow L Y',
    browRY: 'Brow R Y',
    browForm: 'Brow Angry↔Worried',
    mouthOpen: 'Mouth Open',
    mouthForm: 'Mouth Form',
    mouthWide: 'Mouth Pucker↔Wide',
    mouthRound: 'Mouth Round',
    blush: 'Blush',
    armSwingL: 'Arm Swing L',
    elbowBendL: 'Elbow L',
    armLiftL: 'Arm Lift L',
    handPoseL: 'Hand Pose L',
    armSwingR: 'Arm Swing R',
    elbowBendR: 'Elbow R',
    armLiftR: 'Arm Lift R',
    handPoseR: 'Hand Pose R',
    hairFront: 'Bangs',
    hairSideL: 'Side Hair L',
    hairSideR: 'Side Hair R',
    hairBack: 'Back Hair',
    skirtSway: 'Skirt',
    apronSway: 'Apron',
    bowSway: 'Ribbon Bow',
    chest: 'Chest Sway',
    hatSway: 'Hat',
    peachSway: 'Peach Charm',
    wingL: 'Wing L',
    wingR: 'Wing R',
    'exp:smug': 'Smug',
    'exp:pout': 'Pout',
    'exp:shy': 'Shy',
    'exp:surprise': 'Surprise',
    'exp:sad': 'Sad',
    'exp:worried': 'Worried Brows',
    'exp:jito': 'Half-Lidded Eyes',
    'exp:angry': 'Angry Brows',
    'exp:flat': 'Flat Mouth',
    'exp:smirk': 'Smirk (Fang)',
    'exp:void': 'Hollow Eyes',
    'exp:gloom': 'Face Shadow',
    'exp:teary': 'Teary Eyes',
    sweatBig: 'Sweat (Large)',
    sweatSmall: 'Sweat (Small)',
    voice: 'Voice Volume',
    wingGlow: 'Wing Glow',
    wingFlap: 'Wing Flap',
    eyeShine: 'Eye Catchlight',
  },
  ja: {
    angleX: '頭 左右',
    angleY: '頭 上下',
    angleZ: '頭 傾き',
    bodyAngleX: '体 左右',
    bodyAngleY: '体 前後',
    bodyAngleZ: '体 傾き',
    bodyY: '体 上下',
    breath: '呼吸',
    weightShift: '重心移動',
    eyeLOpen: '左目 開き',
    eyeROpen: '右目 開き',
    eyeSmile: '笑顔目',
    eyeLSmile: '左 笑顔目',
    eyeRSmile: '右 笑顔目',
    gazeX: '視線 左右',
    gazeY: '視線 上下',
    browY: '眉 上下',
    browAngle: '眉 角度',
    browLY: '左眉 上下',
    browRY: '右眉 上下',
    browForm: '眉形 怒り↔困り',
    mouthOpen: '口 開閉',
    mouthForm: '口形',
    mouthWide: '口 すぼめ↔広げ',
    mouthRound: '口 丸み',
    blush: '赤面',
    armSwingL: '腕 振り L',
    elbowBendL: '肘 L',
    armLiftL: '腕 上げ L',
    handPoseL: '手ポーズ L',
    armSwingR: '腕 振り R',
    elbowBendR: '肘 R',
    armLiftR: '腕 上げ R',
    handPoseR: '手ポーズ R',
    hairFront: '前髪',
    hairSideL: '横髪 L',
    hairSideR: '横髪 R',
    hairBack: '後ろ髪',
    skirtSway: 'スカート',
    apronSway: 'エプロン',
    bowSway: 'リボン',
    chest: '胸 揺れ',
    hatSway: '帽子',
    peachSway: '桃飾り',
    wingL: '翼 L',
    wingR: '翼 R',
    'exp:smug': 'ドヤ顔',
    'exp:pout': 'むっ',
    'exp:shy': '照れ',
    'exp:surprise': '驚き',
    'exp:sad': '悲しみ',
    'exp:worried': '困り眉',
    'exp:jito': 'ジト目',
    'exp:angry': '怒り眉',
    'exp:flat': '真顔口',
    'exp:smirk': 'ニヤリ（八重歯）',
    'exp:void': '虚無目（ハイライト消去）',
    'exp:gloom': '顔の影',
    'exp:teary': 'うる目',
    sweatBig: '汗・大',
    sweatSmall: '汗・小',
    voice: '音量強度',
    wingGlow: '翼の発光',
    wingFlap: '翼の羽ばたき',
    eyeShine: '瞳ハイライト揺れ',
  },
};

export function localizeParamLabel(id: string, fallback: string, lang: UiLanguage): string {
  if (lang === 'zh') return fallback;
  const hashIdx = id.indexOf('#');
  if (hashIdx > 0) {
    const base = id.slice(0, hashIdx);
    const suffix = id.slice(hashIdx);
    const baseLabel = PARAM_BASE_LABELS[lang][base];
    return baseLabel ? `${baseLabel} ${suffix}` : fallback;
  }
  return PARAM_BASE_LABELS[lang][id] ?? fallback;
}

export const AI_PERSONA_IDEAS: Record<UiLanguage, string[]> = {
  zh: [
    '表面高冷毒舌但其实极其护短的红茶馆老板娘，称呼我为笨蛋学徒',
    '住在旧书店阁楼里的温柔星象少女，说话轻柔且喜欢和我约定一起看星星',
    '元气爆棚的赛博朋克黑客少女，一边吐槽我的代码一边熬夜陪我修 Bug',
    '古灵精怪的小恶魔学妹，喜欢直球撩人又会在被反夸时害羞炸毛',
  ],
  en: [
    'A cool, sharp-tongued tearoom owner who is fiercely protective and calls me her clumsy apprentice',
    'A gentle stargazing girl living in an old bookshop attic who speaks softly and loves promising to watch the stars together',
    'An energetic cyberpunk hacker girl who roasts my code while staying up late to fix bugs with me',
    'A mischievous impish junior who flirts shamelessly yet gets flustered whenever praised back',
  ],
  ja: [
    'クールで毒舌だけど身内にはとことん甘い紅茶店の店主。私のことを「ドジ見習い」と呼ぶ',
    '古本屋の屋根裏に住む優しい星詠みの少女。穏やかな口調で一緒に星を見る約束をしたがる',
    '元気いっぱいのサイバーパンクハッカー少女。コードにツッコミを入れつつ徹夜でバグ修正に付き合ってくれる',
    '小悪魔気質の後輩少女。直球でからかってくるくせに褒め返されるとすぐ照れて慌てる',
  ],
};

export const VOICE_LABELS: Record<UiLanguage, Record<string, string>> = {
  zh: {},
  en: {
    'zh-CN-XiaoyiNeural': 'Xiaoyi (Sweet Girl · Recommended)',
    'zh-CN-XiaoxiaoNeural': 'Xiaoxiao (Clear & Natural)',
    'zh-CN-XiaohanNeural': 'Xiaohan (Warm & Gentle)',
    'zh-CN-XiaoshuangNeural': 'Xiaoshuang (Energetic Young)',
    'zh-CN-XiaomengNeural': 'Xiaomeng (Playful & Light)',
    'zh-CN-XiaoruiNeural': 'Xiaorui (Calm & Mature)',
    'zh-CN-YunxiNeural': 'Yunxi (Bright Boy)',
    'zh-CN-YunjianNeural': 'Yunjian (Deep Male)',
    'ja-JP-NanamiNeural': 'Nanami (Natural Japanese Female)',
    'ja-JP-AoiNeural': 'Aoi (Energetic Japanese Girl)',
    'ja-JP-MayuNeural': 'Mayu (Soft & Cute Japanese)',
    'en-US-AnaNeural': 'Ana (Playful English Girl)',
    'en-US-JennyNeural': 'Jenny (Warm Natural English)',
  },
  ja: {
    'zh-CN-XiaoyiNeural': 'Xiaoyi（甘い少女声・おすすめ）',
    'zh-CN-XiaoxiaoNeural': 'Xiaoxiao（クリアで自然）',
    'zh-CN-XiaohanNeural': 'Xiaohan（優しいお姉さん）',
    'zh-CN-XiaoshuangNeural': 'Xiaoshuang（元気な幼女声）',
    'zh-CN-XiaomengNeural': 'Xiaomeng（軽快・おちゃめ）',
    'zh-CN-XiaoruiNeural': 'Xiaorui（落ち着いた大人声）',
    'zh-CN-YunxiNeural': 'Yunxi（爽やかな少年声）',
    'zh-CN-YunjianNeural': 'Yunjian（落ち着いた男性声）',
    'ja-JP-NanamiNeural': 'Nanami（自然な日本語女性）',
    'ja-JP-AoiNeural': 'Aoi（元気な日本語少女）',
    'ja-JP-MayuNeural': 'Mayu（やわらか可愛い日本語）',
    'en-US-AnaNeural': 'Ana（元気な英語少女）',
    'en-US-JennyNeural': 'Jenny（自然な英語女性）',
  },
};

export function localizeVoiceLabel(id: string, fallback: string, lang: UiLanguage): string {
  return VOICE_LABELS[lang][id] ?? fallback;
}

export const PERSONA_TEMPLATE_I18N: Record<UiLanguage, Record<string, { title: string; summary: string }>> = {
  zh: {},
  en: {
    'cyber-catgirl': {
      title: 'Cyber Catgirl',
      summary: 'Lazy, clingy, and teasing cyber catgirl who loves playful mischief.',
    },
    'energetic-buddy': {
      title: 'Energetic Sunshine Buddy',
      summary: 'Full of energy and curiosity, always cheering you on.',
    },
    flandre: {
      title: 'Flandre Scarlet (Sweet & Slightly Yandere Vampire)',
      summary: 'Sweet, clingy, straightforward impish second daughter of the Scarlet Devil Mansion.',
    },
    'gentle-companion': {
      title: 'Gentle Healing Big Sister',
      summary: 'Warm, soothing, emotionally supportive listener who helps you unwind.',
    },
    'tsundere-coder': {
      title: 'Tsundere Coder Partner',
      summary: 'Sharp-tongued yet deeply reliable coding partner who secretly cares.',
    },
  },
  ja: {
    'cyber-catgirl': {
      title: 'サイバー毒舌猫娘',
      summary: '気まぐれで甘えん坊、いたずら好きなデスクトップのサイバー猫娘。',
    },
    'energetic-buddy': {
      title: '元気いっぱい太陽パートナー',
      summary: '好奇心旺盛で明るく、いつでもあなたを応援してくれる元気な相棒。',
    },
    flandre: {
      title: 'フランドール（甘々・微ヤンデレ吸血鬼）',
      summary: '甘えん坊×小悪魔×ちょっと独占欲のある紅魔館の妹様。',
    },
    'gentle-companion': {
      title: '優しい癒やし系お姉さん',
      summary: '穏やかな口調で寄り添い、話を聞いて癒やしてくれるお姉さん。',
    },
    'tsundere-coder': {
      title: 'ツンデレ凄腕プログラマー相棒',
      summary: '口は悪いがいざという時とことん頼りになるツンデレ技術パートナー。',
    },
  },
};

export const OPENAI_PRESET_I18N: Record<UiLanguage, Record<string, { label: string; hint: string }>> = {
  zh: {},
  en: {
    deepseek: {
      label: 'DeepSeek Official',
      hint: 'Cost-effective and natural for roleplay; get an API key at platform.deepseek.com',
    },
    openai: {
      label: 'OpenAI Official',
      hint: 'Supports GPT-4o / GPT-4.1 / GPT-5 and other official OpenAI models',
    },
    'gemini-native': {
      label: 'Google Gemini Official (Native)',
      hint: 'Native Gemini API with streaming and thinking budget control via Google AI Studio key',
    },
    'anthropic-native': {
      label: 'Anthropic Claude Official (Native)',
      hint: 'Native Anthropic /v1/messages protocol with expressive roleplay and streaming',
    },
    openrouter: {
      label: 'OpenRouter (Multi-Model)',
      hint: 'One API key to switch across Claude, Gemini, GPT, DeepSeek, and hundreds more',
    },
    siliconflow: {
      label: 'SiliconFlow',
      hint: 'Fast access to open-source models like DeepSeek and Qwen',
    },
    moonshot: {
      label: 'Moonshot / Kimi',
      hint: 'Strong long-context and conversational performance',
    },
    zhipu: {
      label: 'Zhipu GLM',
      hint: 'Fast GLM-4 series models with OpenAI-compatible API',
    },
    dashscope: {
      label: 'Alibaba DashScope (Qwen)',
      hint: 'Alibaba Cloud Qwen series OpenAI-compatible API',
    },
    ollama: {
      label: 'Ollama (100% Local Offline)',
      hint: 'No API key required; run `ollama serve` and pull a model locally first',
    },
    lmstudio: {
      label: 'LM Studio (Local Server)',
      hint: 'Enable Local Server inside LM Studio to connect',
    },
    custom: {
      label: 'Custom OpenAI-Compatible Endpoint',
      hint: 'Compatible with any proxy or self-hosted server implementing /v1/chat/completions',
    },
    'custom-gemini': {
      label: 'Custom Gemini Native Endpoint',
      hint: 'For Gemini-format relays or reverse proxies supporting :generateContent',
    },
    'custom-anthropic': {
      label: 'Custom Anthropic Native Endpoint',
      hint: 'For Claude-format relays or reverse proxies supporting /v1/messages',
    },
  },
  ja: {
    deepseek: {
      label: 'DeepSeek 公式',
      hint: '高コスパでロールプレイが自然。platform.deepseek.com で API Key を取得できます',
    },
    openai: {
      label: 'OpenAI 公式',
      hint: 'GPT-4o / GPT-4.1 / GPT-5 などの公式モデルに対応',
    },
    'gemini-native': {
      label: 'Google Gemini 公式（ネイティブ）',
      hint: 'Google AI Studio Key で直結するネイティブ Gemini API（思考予算制御・ストリーミング対応）',
    },
    'anthropic-native': {
      label: 'Anthropic Claude 公式（ネイティブ）',
      hint: 'ネイティブ /v1/messages プロトコル。自然なロールプレイと表現力に優れます',
    },
    openrouter: {
      label: 'OpenRouter（マルチモデル）',
      hint: '1 つの Key で Claude / Gemini / GPT / DeepSeek など数百モデルを切替可能',
    },
    siliconflow: {
      label: 'SiliconFlow',
      hint: 'DeepSeek / Qwen などのオープンソースモデルに安定接続',
    },
    moonshot: {
      label: 'Moonshot / Kimi',
      hint: '長文コンテキストと自然な会話に強いモデル',
    },
    zhipu: {
      label: 'Zhipu GLM',
      hint: '高速な GLM-4 シリーズ（OpenAI 互換）',
    },
    dashscope: {
      label: 'Alibaba DashScope（Qwen）',
      hint: 'Alibaba Cloud の Qwen シリーズ OpenAI 互換 API',
    },
    ollama: {
      label: 'Ollama（完全ローカル・オフライン）',
      hint: 'API Key 不要。事前にローカルで ollama serve を起動しモデルを pull してください',
    },
    lmstudio: {
      label: 'LM Studio（ローカルサーバー）',
      hint: 'LM Studio 内で Local Server を有効にすると接続できます',
    },
    custom: {
      label: 'カスタム OpenAI 互換エンドポイント',
      hint: '/v1/chat/completions に対応する任意の中継サーバーや自前環境に接続',
    },
    'custom-gemini': {
      label: 'カスタム Gemini ネイティブ',
      hint: ':generateContent に対応する Gemini 形式の中継サーバーやプロキシ向け',
    },
    'custom-anthropic': {
      label: 'カスタム Anthropic ネイティブ',
      hint: '/v1/messages に対応する Claude 形式の中継サーバーやプロキシ向け',
    },
  },
};

export const CLI_INSTALL_HINTS: Record<UiLanguage, Record<string, string>> = {
  zh: {},
  en: {
    antigravity: 'Install Antigravity and make sure `agy` is on your PATH',
  },
  ja: {
    antigravity: 'Antigravity をインストールし、agy に PATH を通してください',
  },
};

export function detectBrowserLanguage(): UiLanguage {
  const nav = (typeof navigator !== 'undefined' ? navigator.language : '').toLowerCase();
  if (nav.startsWith('ja')) return 'ja';
  if (nav.startsWith('en')) return 'en';
  return 'zh';
}

export function loadInitialLanguage(): UiLanguage {
  try {
    const saved = localStorage.getItem('las.lang');
    if (saved === 'zh' || saved === 'en' || saved === 'ja') return saved;
  } catch { /* ignore */ }
  return detectBrowserLanguage();
}
