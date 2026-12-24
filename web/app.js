/* ============================================================================
 * NillyDoc Pro v2.0 — Acrobat Pro+ Object & Point PDF Editor + Prepress Studio
 * created by Nilly graphics (Sotiris Christos) — https://nillygraphics.com/
 * 100% Offline Client-Side Engine (pdf.js + pdf-lib + NillyPrepress + NillyPdfEditor)
 * True Stream-Level PDF Text/Image/Vector Editing · Zero White Cover Boxes
 * Direct Anchor-Point & Bezier Curve Editing · CMYK/RGB/Spot/DPI Preflight
 * ============================================================================ */

(function () {
  'use strict';

  const BRAND_AUTHOR = 'Nilly graphics (Sotiris Christos)';
  const BRAND_PRODUCER = 'NillyDoc Pro — created by Nilly graphics (Sotiris Christos) — https://nillygraphics.com/';
  const REF_PAGE_WIDTH = 794;
  const LS_THEME = 'nillydoc_theme';
  const LS_SIGNS = 'nillydoc_saved_signs';
  const LS_UNIT = 'nillydoc_unit_v1';

  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.js';
  }

  const PP = window.NillyPrepress;
  const PE = window.NillyPdfEditor;
  const VI = window.NillyVectorImporters;
  const ST = window.NillyStudioTools;
  const urlParams = new URLSearchParams(window.location.search);
  const DESKTOP_MODE = urlParams.get('desktop') === '1';
  const SESSION_TOKEN = urlParams.get('t') || '';

  const FONT_MAP = {
    sans: '"Segoe UI", -apple-system, Arial, sans-serif',
    serif: 'Georgia, "Times New Roman", serif',
    mono: 'ui-monospace, "Cascadia Mono", Consolas, monospace'
  };

  const SUBTOOL_LABELS = {
    rect: 'Ορθογώνιο',
    roundrect: 'Στρογγ. Πλαίσιο',
    ellipse: 'Έλλειψη',
    polygon: 'Πολύγωνο',
    star: 'Αστέρι',
    line: 'Ευθεία Γραμμή',
    arrow: 'Βέλος',
    crop: 'Περικοπή',
    whiteout: 'Κάλυψη',
    highlight: 'Highlight',
    note: 'Σχόλιο',
    sign: 'Υπογραφή',
    stamp: 'Σφραγίδα'
  };

  // ==========================================================================
  // APPLICATION STATE
  // ==========================================================================
  const state = {
    originalPdfBytes: null,   // Pristine original bytes (stable byte offsets for lossless stream mutation!)
    pdfBytes: null,           // Current live PDF bytes (original or mutated)
    pdfDoc: null,
    fileName: 'document.pdf',
    hasDiskPath: false,
    pageCount: 0,
    currentPage: 1,
    zoom: 1,
    fitWidth: true,
    viewMode: 'single',
    spreadCover: true,
    pageBaseW: 595.28,
    pageBaseH: 841.89,

    // Native PDF Object-Level Editing Engine (Acrobat Pro+ mode!)
    pdfMutations: {},         // pageIdx -> { suppressedOps: [], promotedTextIds: [], imageEdits: {}, pathEdits: {} }
    pageObjects: {},          // pageIdx -> { texts, images, paths, textOps, crop, totalRot }
    pageScanPromises: {},
    selectedNativeObj: null,  // { pageIdx, kind: 'pdf-image' | 'pdf-path', id } (primary native selection)
    selectedNativeObjs: [],   // Multi-selection array of { pageIdx, kind: 'pdf-image' | 'pdf-path', id }!
    hoveredNativeObj: null,   // { pageIdx, kind, id, x, y, w, h, label }
    nativeDragPreview: null,  // Live 60fps transform/point preview (single native object)
    nativeDragPreviews: null, // Map<id, preview> for 60fps multi-native CorelDRAW drag/transform!
    clipboard: null,          // Studio Cut/Copy/Paste clipboard { items: [...] }
    activePointTarget: null,  // { pageIdx, source: 'native' | 'anno', id, activeNodeIdx: -1 }
    pointDrag: null,
    rotDrag: null,
    pendingReplaceNativeImg: null,
    mutationRebuildSeq: 0,
    contextTarget: null,

    // Studio Mode & Units (Calm Reader by Default — Edit Mode ONLY on click!)
    editMode: false,
    unit: 'mm',
    lockAspect: true,
    strokeDash: 'solid',
    cornerRadius: 0,
    objShadow: false,
    objMultiply: false,
    lockedNativeIds: {},      // pageIdx -> Set<id>
    nativeGroups: {},         // pageIdx -> Array<Array<id>>
    cropState: null,          // { pageIdx, source: 'anno'|'native', id, imgBox, cropBox, ratio, clipShape, natPxW, natPxH, dragHandle, dragStart, origCropBox }
    resizeMode: 'dim',
    resizeAnchor: 'c',
    resizeModalLock: true,
    pageResizeScope: 'current',

    // Multi-Document Tabs & Password-Protected PDF support (CorelDRAW / Illustrator / Acrobat!)
    tabs: [],
    activeTabId: null,
    _tabSwitchSeq: 0,
    _thumbGenSeq: 0,
    pdfPassword: null,
    pdfIsEncrypted: false,

    // Prepress & Preflight Analysis + Visual Canvas Overlays
    prepress: null,
    prepressScanId: 0,
    prepressScanning: false,
    prepressTab: 'summary',
    showRgbOverlay: false,
    showTrimBleed: false,
    showLowDpiOverlay: false,
    eyedropPickForStyle: false,
    focusFlash: null,         // { page, normBox, until, label }

    // Ruler / Measure state
    measureLine: null,        // { pageIdx, x1, y1, x2, y2 }

    // Continuous multi-page views array (indexed 0..pageCount-1)
    pageViews: [],
    pageObserver: null,
    scrollSyncLock: false,

    // Active editing tool & formatting
    tool: 'select',
    color: '#000000',
    strokePt: 1.6,
    brushWidthPt: 1.6,
    brushSmooth: 0.68,
    brushTapered: true,
    strokeSize: 14,
    fontFamily: 'sans',
    textBold: true,
    textItalic: false,
    textUnderline: false,
    textStrike: false,
    textUppercase: false,
    textAlign: 'left',
    textLineHeight: 1.24,
    textLetterSpacing: 0,
    textShadow: false,
    textStrokeColor: null,
    textStrokePt: 0,
    textBg: false,
    systemFontsLoaded: false,
    shapeFill: false,
    objOpacity: 100,
    watermark: null,
    pageNumbers: null,
    docMeta: { title: '', author: BRAND_AUTHOR },

    // Per-page annotations & undo/redo + multi-selection
    annotations: [],
    undoStack: [],
    redoStack: [],
    selectedPageIdx: -1,
    selectedIds: [],          // Multi-selection support!
    marquee: null,            // { pageIdx, x1, y1, x2, y2 }
    activeNoteId: null,
    pendingStamp: null,
    pendingSignSrc: null,
    pendingImgSrc: null,

    // Active WYSIWYG inline text editor on page
    inlineEditor: null,

    // Pointer interaction
    dragging: false,
    dragPageIdx: -1,
    dragMode: null,           // 'draw' | 'move' | 'resize' | 'marquee' | 'measure'
    resizeHandle: null,       // 'nw'|'n'|'ne'|'e'|'se'|'s'|'sw'|'w'
    draftAnno: null,
    dragStartNorm: null,
    dragOrigSnapshots: null,  // Map<id, snapshot>

    // Pan ergonomics
    spaceDown: false,
    panActive: false,
    panStart: null,

    // Cross-span Greek-aware Search
    searchIndexCache: new Map(),
    searchMatches: [],
    searchIdx: -1,
    searchVersion: 0,

    // Multi-Image -> PDF Queue
    imgQueue: [],
    imgSizePreset: 'medium',
    imgLayout: 'a4p',

    // Modal selections
    pageRotations: [],
    saveMode: 'vector',
    saveFormat: 'pdf',        // 'pdf' | 'ai' | 'eps' | 'svg' | 'jpeg' | 'webp' | 'png' | 'tiff'
    saveColorSpace: 'original', // 'original' | 'cmyk' | 'rgb' | 'gray'
    saveRasterDpi: 300,
    saveRasterQual: 92,
    saveRasterScope: 'current',
    saveTransparent: false,
    expTransparent: false,
    sourceFormat: 'PDF',

    // Studio v2.2.0: Fill/Stroke Palette, Canvas Rulers, Guides & Bezier Pen
    fillColor: '#000000',     // null = None
    strokeColor: '#000000',   // null = None (Crisp Black ink default!)
    activeColorSlot: 'fill',  // 'fill' | 'stroke'
    showRulers: true,
    guides: {},               // { [pageIdx]: [{ axis:'h'|'v', pos:0..1 }] }
    guideDrag: null,          // { pageIdx, guideIdx, axis }
    rulerCursor: null,        // { x, y } client coords
    bezierPen: null,          // { pageIdx, anchors:[...], draggingHandle:bool, cursor:{x,y} }
    expScope: 'current',
    expFmt: 'png',
    expDpi: 300,
    expQuality: 92,
    expColorSpace: 'original',
    wmColor: '#64748B',
    wmStyle: 'diag',
    pnPos: 'center',
    pnFmt: 'of',
    boxScope: 'current',

    // Signature pad (HiDPI smooth tapered ink)
    signInk: '#000000',
    signWidth: 2.4,
    signStrokes: [],
    signCurPts: null,
    signDrawing: false,
    signHasInk: false,
    signLastPt: null,

    pendingClosePrompt: null,
    pendingCloseAfterSave: null,
    bypassBeforeUnload: false,

    promptCallback: null,
    lastFocusedBeforeModal: null,
    imgCache: new Map(),
    dirty: false
  };

  // ==========================================================================
  // DOM REFERENCES
  // ==========================================================================
  const $ = (id) => document.getElementById(id);
  const el = {
    studioMenuBar: $('studioMenuBar'),
    docTabsBar: $('docTabsBar'),
    docTabsList: $('docTabsList'),
    btnTabOpenFile: $('btnTabOpenFile'),
    btnTabNewBlank: $('btnTabNewBlank'),
    btnToggleThumbs: $('btnToggleThumbs'),
    btnCloseThumbs: $('btnCloseThumbs'),
    docFileName: $('docFileName'),
    navControls: $('navControls'),
    btnPrevPage: $('btnPrevPage'),
    btnNextPage: $('btnNextPage'),
    inpPageNum: $('inpPageNum'),
    lblPageTotal: $('lblPageTotal'),
    btnZoomOut: $('btnZoomOut'),
    btnZoomIn: $('btnZoomIn'),
    btnZoomFit: $('btnZoomFit'),
    lblZoom: $('lblZoom'),
    btnViewSingle: $('btnViewSingle'),
    btnViewSpread: $('btnViewSpread'),
    btnSpreadCover: $('btnSpreadCover'),
    btnRotRight: $('btnRotRight'),
    btnMenuRotAll: $('btnMenuRotAll'),
    btnExportTop: $('btnExportTop'),

    btnOpenPdf: $('btnOpenPdf'),
    btnImgsToPdf: $('btnImgsToPdf'),
    btnEditMode: $('btnEditMode'),
    btnTogglePrepress: $('btnTogglePrepress'),
    prepressDot: $('prepressDot'),
    badgePrepress: $('badgePrepress'),
    btnSearchToggle: $('btnSearchToggle'),

    moreMenuWrap: $('moreMenuWrap'),
    btnMoreMenu: $('btnMoreMenu'),
    moreMenu: $('moreMenu'),
    btnMenuPrepress: $('btnMenuPrepress'),
    btnMenuFindRgb: $('btnMenuFindRgb'),
    btnMenuGuides: $('btnMenuGuides'),
    btnMenuMeasure: $('btnMenuMeasure'),
    btnMenuEyedrop: $('btnMenuEyedrop'),
    btnMenuPageBoxes: $('btnMenuPageBoxes'),
    btnMenuOpenPdf: $('btnMenuOpenPdf'),
    btnMenuImgsToPdf: $('btnMenuImgsToPdf'),
    btnMergePdf: $('btnMergePdf'),
    btnSplitPdf: $('btnSplitPdf'),
    btnExportImgsOpen: $('btnExportImgsOpen'),
    btnToggleComments: $('btnToggleComments'),
    btnCloseComments: $('btnCloseComments'),
    badgeComments: $('badgeComments'),
    btnWatermarkOpen: $('btnWatermarkOpen'),
    btnPageNumsOpen: $('btnPageNumsOpen'),
    btnMenuPrint: $('btnMenuPrint'),
    btnDocInfoOpen: $('btnDocInfoOpen'),
    btnSaveOpen: $('btnSaveOpen'),
    btnThemeToggle: $('btnThemeToggle'),

    searchBar: $('searchBar'),
    inpSearch: $('inpSearch'),
    lblSearchCount: $('lblSearchCount'),
    btnSearchPrev: $('btnSearchPrev'),
    btnSearchNext: $('btnSearchNext'),
    btnSearchClose: $('btnSearchClose'),

    toolStrip: $('toolStrip'),
    leftToolDock: $('leftToolDock'),
    drawMenuWrap: $('drawMenuWrap'),
    btnDrawMenu: $('btnDrawMenu'),
    drawMenu: $('drawMenu'),
    lblDrawTool: $('lblDrawTool'),
    colorMenuWrap: $('colorMenuWrap'),
    btnColorPop: $('btnColorPop'),
    colorPopover: $('colorPopover'),
    activeColorSwatch: $('activeColorSwatch'),
    activeColorCmyk: $('activeColorCmyk'),
    inkPalette: $('inkPalette'),
    inpCustomColor: $('inpCustomColor'),
    inpHexColor: $('inpHexColor'),
    btnPick100K: $('btnPick100K'),
    btnSampleColor: $('btnSampleColor'),
    lblPopCmyk: $('lblPopCmyk'),
    rngObjOpacity: $('rngObjOpacity'),
    lblObjOpacity: $('lblObjOpacity'),
    rngObjStroke: $('rngObjStroke'),
    lblObjStroke: $('lblObjStroke'),
    strokeDashRow: $('strokeDashRow'),
    rngCornerRadius: $('rngCornerRadius'),
    lblCornerRadius: $('lblCornerRadius'),
    chkShapeFill: $('chkShapeFill'),
    chkObjShadow: $('chkObjShadow'),
    chkObjMultiply: $('chkObjMultiply'),
    btnToggleLayers: $('btnToggleLayers'),
    textPropsGroup: $('textPropsGroup'),
    brushPropsGroup: $('brushPropsGroup'),
    brushQuickInks: $('brushQuickInks'),
    btnBrushDec: $('btnBrushDec'),
    inpBrushPt: $('inpBrushPt'),
    btnBrushInc: $('btnBrushInc'),
    rngBrushPt: $('rngBrushPt'),
    rngBrushSmooth: $('rngBrushSmooth'),
    lblBrushSmooth: $('lblBrushSmooth'),
    brushModeGroup: $('brushModeGroup'),
    btnQuickSignModal: $('btnQuickSignModal'),
    selFontFamily: $('selFontFamily'),
    btnFontDec: $('btnFontDec'),
    inpFontSize: $('inpFontSize'),
    btnFontInc: $('btnFontInc'),
    btnTextBold: $('btnTextBold'),
    btnTextItalic: $('btnTextItalic'),
    btnTextUnderline: $('btnTextUnderline'),
    btnTextStrike: $('btnTextStrike'),
    btnTextUppercase: $('btnTextUppercase'),
    textAlignGroup: $('textAlignGroup'),
    typoMenuWrap: $('typoMenuWrap'),
    btnTypoPop: $('btnTypoPop'),
    typoPopover: $('typoPopover'),
    rngLineHeight: $('rngLineHeight'),
    lblLineHeight: $('lblLineHeight'),
    rngLetterSpacing: $('rngLetterSpacing'),
    lblLetterSpacing: $('lblLetterSpacing'),
    rngTextStrokePt: $('rngTextStrokePt'),
    lblTextStrokePt: $('lblTextStrokePt'),
    inpTextStrokeColor: $('inpTextStrokeColor'),
    btnTextStrokeNone: $('btnTextStrokeNone'),
    chkTextShadow: $('chkTextShadow'),
    btnResetTypo: $('btnResetTypo'),
    btnTextBg: $('btnTextBg'),
    btnUndo: $('btnUndo'),
    btnRedo: $('btnRedo'),
    btnEditPageBoxes: $('btnEditPageBoxes'),
    btnExitEdit: $('btnExitEdit'),

    editDimBar: $('editDimBar'),
    lblDimPage: $('lblDimPage'),
    lblDimTotal: $('lblDimTotal'),
    selTransformGroup: $('selTransformGroup'),
    lblSelScope: $('lblSelScope'),
    inpSelX: $('inpSelX'),
    inpSelY: $('inpSelY'),
    inpSelW: $('inpSelW'),
    btnLockAspect: $('btnLockAspect'),
    inpSelH: $('inpSelH'),
    inpSelRot: $('inpSelRot'),
    lblSafeWarn: $('lblSafeWarn'),
    btnCropSelectedImg: $('btnCropSelectedImg'),
    btnResizeSelected: $('btnResizeSelected'),
    btnEditObjPoints: $('btnEditObjPoints'),
    btnReplacePdfImg: $('btnReplacePdfImg'),
    btnFlipObjH: $('btnFlipObjH'),
    btnFlipObjV: $('btnFlipObjV'),
    btnDupSelected: $('btnDupSelected'),
    btnLayerFront: $('btnLayerFront'),
    btnLayerBack: $('btnLayerBack'),
    btnDelSelected: $('btnDelSelected'),
    measureReadoutGroup: $('measureReadoutGroup'),
    lblMeasureLive: $('lblMeasureLive'),
    unitSwitch: $('unitSwitch'),

    dropTarget: $('dropTarget'),
    thumbRail: $('thumbRail'),
    btnAddBlankPage: $('btnAddBlankPage'),
    thumbList: $('thumbList'),
    deskWrap: $('deskWrap'),
    rulerCorner: $('rulerCorner'),
    rulerTop: $('rulerTop'),
    rulerLeft: $('rulerLeft'),
    btnToggleRulers: $('btnToggleRulers'),
    swatchDock: $('swatchDock'),
    btnDockFill: $('btnDockFill'),
    btnDockStroke: $('btnDockStroke'),
    btnDockSwap: $('btnDockSwap'),
    btnDockNone: $('btnDockNone'),
    docSwatchesWrap: $('docSwatchesWrap'),
    docSwatchList: $('docSwatchList'),
    printSwatchList: $('printSwatchList'),
    alignMicroGroup: $('alignMicroGroup'),
    rngCmykC: $('rngCmykC'),
    rngCmykM: $('rngCmykM'),
    rngCmykY: $('rngCmykY'),
    rngCmykK: $('rngCmykK'),
    valCmykC: $('valCmykC'),
    valCmykM: $('valCmykM'),
    valCmykY: $('valCmykY'),
    valCmykK: $('valCmykK'),
    deskViewport: $('deskViewport'),
    emptyState: $('emptyState'),
    btnEmptyOpenPdf: $('btnEmptyOpenPdf'),
    btnEmptyImgsPdf: $('btnEmptyImgsPdf'),
    btnEmptyBlank: $('btnEmptyBlank'),
    stageWrap: $('stageWrap'),
    pagesContainer: $('pagesContainer'),

    eyedropHud: $('eyedropHud'),
    edSwatch: $('edSwatch'),
    edPrimary: $('edPrimary'),
    edSecondary: $('edSecondary'),

    cropBar: $('cropBar'),
    cropRatioGroup: $('cropRatioGroup'),
    cropShapeGroup: $('cropShapeGroup'),
    btnCropReset: $('btnCropReset'),
    btnCropCancel: $('btnCropCancel'),
    btnCropApply: $('btnCropApply'),

    layersRail: $('layersRail'),
    lblLayersCount: $('lblLayersCount'),
    btnLayersUnlockAll: $('btnLayersUnlockAll'),
    btnCloseLayers: $('btnCloseLayers'),
    layersList: $('layersList'),

    prepressRail: $('prepressRail'),
    btnPrepressNote: $('btnPrepressNote'),
    btnPrepressCopy: $('btnPrepressCopy'),
    btnClosePrepress: $('btnClosePrepress'),
    ppVerdict: $('ppVerdict'),
    btnOvRgb: $('btnOvRgb'),
    cntOvRgb: $('cntOvRgb'),
    btnOvBoxes: $('btnOvBoxes'),
    btnOvDpi: $('btnOvDpi'),
    cntOvDpi: $('cntOvDpi'),
    btnOvEyedrop: $('btnOvEyedrop'),
    ppTabs: $('ppTabs'),
    ppPanelSummary: $('ppPanelSummary'),
    ppPanelColors: $('ppPanelColors'),
    ppPanelImages: $('ppPanelImages'),
    ppPanelBoxes: $('ppPanelBoxes'),

    commentsRail: $('commentsRail'),
    commentsList: $('commentsList'),
    statusText: $('statusText'),
    footerPrepressPill: $('footerPrepressPill'),

    fileOpenPdf: $('fileOpenPdf'),
    fileMergePdf: $('fileMergePdf'),
    fileImgsToPdf: $('fileImgsToPdf'),
    fileInsertImg: $('fileInsertImg'),
    fileReplaceImg: $('fileReplaceImg'),
    fileSignImg: $('fileSignImg'),
    objContextMenu: $('objContextMenu'),

    modalImgPdf: $('modalImgPdf'),
    lblImgPdfMeta: $('lblImgPdfMeta'),
    btnAddMoreImgs: $('btnAddMoreImgs'),
    btnClearImgs: $('btnClearImgs'),
    imgQueueList: $('imgQueueList'),
    imgSizeGrid: $('imgSizeGrid'),
    imgLayoutRow: $('imgLayoutRow'),
    btnBuildImgPdf: $('btnBuildImgPdf'),

    modalSave: $('modalSave'),
    lblSaveMeta: $('lblSaveMeta'),
    inpSaveName: $('inpSaveName'),
    pdfSaveFormatRow: $('pdfSaveFormatRow'),
    pdfSaveColorRow: $('pdfSaveColorRow'),
    savePdfOpts: $('savePdfOpts'),
    pdfSaveSizeGrid: $('pdfSaveSizeGrid'),
    chkEmbedNotes: $('chkEmbedNotes'),
    saveRasterOpts: $('saveRasterOpts'),
    lblSaveRasterRes: $('lblSaveRasterRes'),
    saveRasterDpiRow: $('saveRasterDpiRow'),
    saveRasterQualRow: $('saveRasterQualRow'),
    rngSaveRasterQual: $('rngSaveRasterQual'),
    lblSaveRasterQual: $('lblSaveRasterQual'),
    saveRasterScopeRow: $('saveRasterScopeRow'),
    saveTransWrap: $('saveTransWrap'),
    chkSaveTransparent: $('chkSaveTransparent'),
    saveProtectBox: $('saveProtectBox'),
    chkSavePassword: $('chkSavePassword'),
    savePasswordFields: $('savePasswordFields'),
    inpSavePassword: $('inpSavePassword'),
    btnToggleSavePassVis: $('btnToggleSavePassVis'),
    savePdfPermsRow: $('savePdfPermsRow'),
    chkPermPrint: $('chkPermPrint'),
    chkPermCopy: $('chkPermCopy'),
    chkPermModify: $('chkPermModify'),
    lblSavePassHint: $('lblSavePassHint'),
    btnSaveAsDesktop: $('btnSaveAsDesktop'),
    btnConfirmSave: $('btnConfirmSave'),

    modalSign: $('modalSign'),
    signCanvas: $('signCanvas'),
    signInks: $('signInks'),
    rngSignWidth: $('rngSignWidth'),
    lblSignWidth: $('lblSignWidth'),
    btnUploadSign: $('btnUploadSign'),
    btnClearSign: $('btnClearSign'),
    savedSignsRow: $('savedSignsRow'),
    btnApplySign: $('btnApplySign'),

    modalStamp: $('modalStamp'),
    stampGrid: $('stampGrid'),
    inpCustomStamp: $('inpCustomStamp'),
    btnUseCustomStamp: $('btnUseCustomStamp'),

    modalSplit: $('modalSplit'),
    lblSplitMeta: $('lblSplitMeta'),
    inpSplitRange: $('inpSplitRange'),
    btnConfirmSplit: $('btnConfirmSplit'),

    modalPrompt: $('modalPrompt'),
    lblPromptTitle: $('lblPromptTitle'),
    txtPromptInput: $('txtPromptInput'),
    btnPromptOk: $('btnPromptOk'),

    modalWatermark: $('modalWatermark'),
    inpWmText: $('inpWmText'),
    wmColors: $('wmColors'),
    rngWmOpacity: $('rngWmOpacity'),
    lblWmOpacity: $('lblWmOpacity'),
    wmStyleRow: $('wmStyleRow'),
    btnClearWatermark: $('btnClearWatermark'),
    btnApplyWatermark: $('btnApplyWatermark'),

    modalPageNums: $('modalPageNums'),
    pnPosRow: $('pnPosRow'),
    pnFmtRow: $('pnFmtRow'),
    btnClearPageNums: $('btnClearPageNums'),
    btnApplyPageNums: $('btnApplyPageNums'),

    modalExportImgs: $('modalExportImgs'),
    lblExportImgsMeta: $('lblExportImgsMeta'),
    expRasterOpts: $('expRasterOpts'),
    lblExpResMeta: $('lblExpResMeta'),
    expQualityRow: $('expQualityRow'),
    rngExpQuality: $('rngExpQuality'),
    lblExpQuality: $('lblExpQuality'),
    expTransWrap: $('expTransWrap'),
    chkExpTransparent: $('chkExpTransparent'),
    expProtectBox: $('expProtectBox'),
    chkExpPassword: $('chkExpPassword'),
    expPasswordFields: $('expPasswordFields'),
    inpExpPassword: $('inpExpPassword'),
    btnToggleExpPassVis: $('btnToggleExpPassVis'),
    expScopeRow: $('expScopeRow'),
    expScopeWrap: $('expScopeWrap'),
    expVectorOpts: $('expVectorOpts'),
    expColorRow: $('expColorRow'),
    expFmtRow: $('expFmtRow'),
    expDpiRow: $('expDpiRow'),
    btnConfirmExportImgs: $('btnConfirmExportImgs'),
    btnSaveToExport: $('btnSaveToExport'),

    modalDocInfo: $('modalDocInfo'),
    docSpecsGrid: $('docSpecsGrid'),
    inpMetaTitle: $('inpMetaTitle'),
    inpMetaAuthor: $('inpMetaAuthor'),
    btnSaveDocMeta: $('btnSaveDocMeta'),

    modalPageBoxes: $('modalPageBoxes'),
    lblPageBoxesMeta: $('lblPageBoxesMeta'),
    lblCurMediaBox: $('lblCurMediaBox'),
    lblCurTrimBox: $('lblCurTrimBox'),
    boxScopeRow: $('boxScopeRow'),
    inpBleedMm: $('inpBleedMm'),
    chkExpandMedia: $('chkExpandMedia'),
    btnApplyPageBoxes: $('btnApplyPageBoxes'),

    modalResizeObj: $('modalResizeObj'),
    lblResizeObjMeta: $('lblResizeObjMeta'),
    resizeModeRow: $('resizeModeRow'),
    tabResizePx: $('tabResizePx'),
    resizeDimPane: $('resizeDimPane'),
    resizePctPane: $('resizePctPane'),
    resizePxPane: $('resizePxPane'),
    lblResizeUnitW: $('lblResizeUnitW'),
    lblResizeUnitH: $('lblResizeUnitH'),
    inpResizeW: $('inpResizeW'),
    inpResizeH: $('inpResizeH'),
    btnResizeModalLock: $('btnResizeModalLock'),
    inpResizePctX: $('inpResizePctX'),
    inpResizePctY: $('inpResizePctY'),
    btnResizePctLock: $('btnResizePctLock'),
    inpResizePxW: $('inpResizePxW'),
    inpResizePxH: $('inpResizePxH'),
    btnResizePxLock: $('btnResizePxLock'),
    lblResizeDpiInfo: $('lblResizeDpiInfo'),
    resizeAnchorGrid: $('resizeAnchorGrid'),
    btnApplyResizeObj: $('btnApplyResizeObj'),

    modalStepRepeat: $('modalStepRepeat'),
    lblStepRepeatMeta: $('lblStepRepeatMeta'),
    inpSrCols: $('inpSrCols'),
    inpSrRows: $('inpSrRows'),
    inpSrGapX: $('inpSrGapX'),
    inpSrGapY: $('inpSrGapY'),
    chkSrCropMarks: $('chkSrCropMarks'),
    lblSrPreview: $('lblSrPreview'),
    btnApplyStepRepeat: $('btnApplyStepRepeat'),

    modalPageResize: $('modalPageResize'),
    lblPageResizeMeta: $('lblPageResizeMeta'),
    pagePresetGrid: $('pagePresetGrid'),
    inpPageWmm: $('inpPageWmm'),
    inpPageHmm: $('inpPageHmm'),
    btnSwapPageWH: $('btnSwapPageWH'),
    pageResizeScopeRow: $('pageResizeScopeRow'),
    chkPageScaleContent: $('chkPageScaleContent'),
    btnCropPageToSel: $('btnCropPageToSel'),
    btnApplyPageResize: $('btnApplyPageResize'),

    modalPdfPassword: $('modalPdfPassword'),
    lblPdfPassMeta: $('lblPdfPassMeta'),
    inpPdfPass: $('inpPdfPass'),
    btnTogglePdfPassVis: $('btnTogglePdfPassVis'),
    lblPdfPassErr: $('lblPdfPassErr'),
    btnCancelPdfPassX: $('btnCancelPdfPassX'),
    btnCancelPdfPass: $('btnCancelPdfPass'),
    btnSubmitPdfPass: $('btnSubmitPdfPass'),

    modalUnsavedClose: $('modalUnsavedClose'),
    lblUnsavedCloseSub: $('lblUnsavedCloseSub'),
    lblUnsavedFileBox: $('lblUnsavedFileBox'),
    btnUnsavedCancelX: $('btnUnsavedCancelX'),
    btnUnsavedDiscard: $('btnUnsavedDiscard'),
    btnUnsavedCancel: $('btnUnsavedCancel'),
    btnUnsavedSaveAs: $('btnUnsavedSaveAs'),
    btnUnsavedSave: $('btnUnsavedSave'),

    toast: $('toast')
  };

  // ==========================================================================
  // UTILITIES & UNIT FORMATTERS
  // ==========================================================================
  let toastTimer = null;
  function showToast(msg, ms = 2800) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), ms);
  }

  function setStatus(msg) {
    if (el.statusText) el.statusText.textContent = msg;
  }

  function uid() {
    return 'a_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function formatBytes(bytes) {
    if (!bytes || bytes < 0) return '0 B';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1048576).toFixed(2) + ' MB';
  }

  function fmtDim(pt, decimals) {
    return PP ? PP.fmtUnit(pt, state.unit, decimals) : ((pt * 25.4) / 72).toFixed(1);
  }

  function ptFromUnitInput(val) {
    return PP ? PP.unitToPt(val, state.unit) : (val * 72) / 25.4;
  }

  function normalizeGreek(str) {
    return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ς/g, 'σ');
  }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function ensurePdfExt(name, fmt) {
    const clean = (name || 'document.pdf').trim().replace(/[<>:"/\\|?*]+/g, '_');
    const extAlias = { jpeg: 'jpg', tiff: 'tif' };
    const rawFmt = fmt || (/\.(ai|eps|svg|jpe?g|webp|png|tiff?|zip)$/i.exec(clean)?.[1]?.toLowerCase()) || 'pdf';
    const targetExt = extAlias[rawFmt] || rawFmt;
    const base = clean.replace(/\.(pdf|ai|ait|eps|epsf|svg|svgz|cdr|cdt|cmx|des|jpe?g|webp|png|tiff?|bmp|zip)$/i, '');
    return `${base}.${targetExt}`;
  }

  // Unified importer for PDF, Adobe Illustrator (.ai/.ait/.eps), CorelDRAW (.cdr/.cdt/.cmx/.des) & SVG/SVGZ!
  async function openDesignOrPdfBytes(rawBytes, fileName, options = {}) {
    try {
      setStatus(`Άνοιγμα ${fileName || 'αρχείου'}…`);
      let pdfBytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
      let sourceFmt = 'PDF';
      let summary = null;
      let targetName = fileName || 'document.pdf';
      let allowDirectDiskSave = !!options.hasDiskPath;

      if (VI) {
        const imp = await VI.importFileToPdf(pdfBytes, targetName);
        pdfBytes = imp.pdfBytes;
        sourceFmt = imp.sourceFormat || 'PDF';
        summary = imp.summary;
      }

      if (sourceFmt === 'AI' || sourceFmt === 'AIT' || sourceFmt === 'AI-PS') {
        state.saveFormat = 'ai';
        targetName = targetName.replace(/\.ait$/i, '.ai');
      } else if (sourceFmt !== 'PDF') {
        state.saveFormat = 'pdf';
        allowDirectDiskSave = false;
        targetName = targetName.replace(/\.[^.]+$/, '') + '.pdf';
      } else {
        state.saveFormat = 'pdf';
      }
      if (options.newTab && state.pdfDoc && state.activeTabId) {
        captureActiveTabSnapshot();
      }
      state.sourceFormat = sourceFmt;
      state.guides = {};
      state.bezierPen = null;

      await loadPdfBytes(pdfBytes, targetName, { ...options, hasDiskPath: allowDirectDiskSave, newTab: !!options.newTab });
      // For CorelDRAW / Illustrator / EPS / SVG design files, auto-enter Studio Edit Mode so Rulers, Palette, Pen & Brush are immediately ready!
      if (sourceFmt !== 'PDF' && state.pdfDoc) {
        setEditMode(true);
      }
      if (summary) showToast(`Άνοιξε: ${summary}`, 4500);
    } catch (err) {
      console.error('openDesignOrPdfBytes error:', err);
      showToast('Αδυναμία ανοίγματος αρχείου: ' + (err && err.message ? err.message : ''), 4500);
    }
  }

  function getCachedImage(src) {
    if (state.imgCache.has(src)) return state.imgCache.get(src);
    const img = new Image();
    img.src = src;
    img.onload = () => redrawVisibleAnnotations();
    state.imgCache.set(src, img);
    return img;
  }

  function loadImageAsync(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  function openModal(m) {
    if (!m) return;
    state.lastFocusedBeforeModal = document.activeElement;
    m.hidden = false;
    setTimeout(() => {
      const first = m.querySelector('input:not([hidden]),textarea:not([hidden]),button.primary-btn,button:not([disabled])');
      if (first) first.focus();
    }, 15);
  }

  function closeModal(m) {
    if (!m) return;
    m.hidden = true;
    if (m === el.modalSave && state._saveModalCancelClearsPending) {
      state.pendingCloseAfterSave = null;
      state._saveModalCancelClearsPending = false;
    }
    if (state.lastFocusedBeforeModal && state.lastFocusedBeforeModal.isConnected) {
      try { state.lastFocusedBeforeModal.focus(); } catch (_) {}
      state.lastFocusedBeforeModal = null;
    }
  }

  function clonePageAnnos(arr) { return JSON.parse(JSON.stringify(arr || [])); }

  function getPageMutation(pageIdx) {
    if (!state.pdfMutations[pageIdx]) {
      state.pdfMutations[pageIdx] = { suppressedOps: [], promotedTextIds: [], imageEdits: {}, pathEdits: {} };
    }
    return state.pdfMutations[pageIdx];
  }

  function clonePageState(pageIdx) {
    return {
      annos: clonePageAnnos(state.annotations[pageIdx]),
      mut: JSON.parse(JSON.stringify(getPageMutation(pageIdx)))
    };
  }

  function syncDirtyIndicators() {
    if (state.activeTabId) {
      const curTab = state.tabs.find((t) => t.id === state.activeTabId);
      if (curTab) curTab.dirty = !!state.dirty;
      renderDocTabs();
    }
    if (state.pdfDoc && state.fileName) {
      document.title = `${state.dirty ? '● ' : ''}${state.fileName} — NillyDoc Pro`;
    }
  }

  function markDirty() {
    const changed = !state.dirty;
    state.dirty = true;
    if (changed || state.tabs.length > 0) syncDirtyIndicators();
  }

  function clearDirty() {
    state.dirty = false;
    syncDirtyIndicators();
  }

  function getUnsavedTabsList() {
    if (!state.pdfDoc) return [];
    if (state.tabs.length === 0) return state.dirty ? [{ id: null, fileName: state.fileName || 'document.pdf', dirty: true }] : [];
    return state.tabs
      .map((t) => ({ id: t.id, fileName: t.fileName || 'document.pdf', dirty: t.id === state.activeTabId ? !!state.dirty : !!t.dirty }))
      .filter((t) => t.dirty);
  }

  function hasAnyUnsavedDocs() {
    return getUnsavedTabsList().length > 0;
  }

  function pushUndo(pageIdx) {
    if (!state.undoStack[pageIdx]) state.undoStack[pageIdx] = [];
    state.undoStack[pageIdx].push(clonePageState(pageIdx));
    if (state.undoStack[pageIdx].length > 50) state.undoStack[pageIdx].shift();
    state.redoStack[pageIdx] = [];
    markDirty();
    updateUndoButtons();
  }

  function updateUndoButtons() {
    const idx = state.currentPage - 1;
    const canUndo = state.undoStack[idx] && state.undoStack[idx].length > 0;
    const canRedo = state.redoStack[idx] && state.redoStack[idx].length > 0;
    el.btnUndo.disabled = !canUndo;
    el.btnRedo.disabled = !canRedo;
  }

  function applyTheme(theme) {
    const t = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', t);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'light' ? '#FFFFFF' : '#141519');
    try { localStorage.setItem(LS_THEME, t); } catch (_) {}
    renderStudioRulers();
  }

  function stampPdfMetadata(pdfLibDoc) {
    try {
      if (state.docMeta && state.docMeta.title) pdfLibDoc.setTitle(state.docMeta.title);
      pdfLibDoc.setAuthor((state.docMeta && state.docMeta.author) || BRAND_AUTHOR);
      pdfLibDoc.setCreator(BRAND_PRODUCER);
      pdfLibDoc.setProducer(BRAND_PRODUCER);
    } catch (_) {}
  }

  function closeStudioMenus() {
    if (!el.studioMenuBar) return;
    el.studioMenuBar.querySelectorAll('.mb-item.open').forEach((it) => {
      it.classList.remove('open');
      const tr = it.querySelector('.mb-trigger');
      const dr = it.querySelector('.mb-drop');
      if (tr) tr.setAttribute('aria-expanded', 'false');
      if (dr) dr.hidden = true;
    });
  }

  function closeAllPopovers() {
    closeStudioMenus();
    if (el.moreMenu) { el.moreMenu.hidden = true; el.btnMoreMenu.setAttribute('aria-expanded', 'false'); }
    if (el.drawMenu) { el.drawMenu.hidden = true; el.btnDrawMenu.setAttribute('aria-expanded', 'false'); }
    if (el.colorPopover) { el.colorPopover.hidden = true; el.btnColorPop.setAttribute('aria-expanded', 'false'); }
    if (el.typoPopover) { el.typoPopover.hidden = true; if (el.btnTypoPop) el.btnTypoPop.setAttribute('aria-expanded', 'false'); }
    if (el.objContextMenu) el.objContextMenu.hidden = true;
  }

  // ==========================================================================
  // STUDIO EDIT MODE & LIVE COLOR / DIMENSIONS SYNCHRONIZATION
  // ==========================================================================
  function syncRulersUI() {
    const show = !!(state.editMode && state.showRulers && state.pdfDoc);
    if (el.deskWrap) el.deskWrap.classList.toggle('no-rulers', !show);
    if (el.rulerCorner) { el.rulerCorner.hidden = !show; el.rulerCorner.textContent = state.unit; }
    if (el.rulerTop) el.rulerTop.hidden = !show;
    if (el.rulerLeft) el.rulerLeft.hidden = !show;
    if (el.btnToggleRulers) el.btnToggleRulers.classList.toggle('active', !!state.showRulers);
    if (show) requestAnimationFrame(renderStudioRulers);
  }

  function renderStudioRulers() {
    if (!ST || !state.editMode || !state.showRulers || !state.pdfDoc) return;
    const activeView = state.pageViews[state.currentPage - 1] || state.pageViews[0];
    ST.drawCanvasRulers({
      topCanvas: el.rulerTop,
      leftCanvas: el.rulerLeft,
      deskEl: el.deskViewport,
      activeView,
      unit: state.unit,
      cursorClient: state.rulerCursor
    });
  }

  function refreshDocumentSwatches() {
    if (!el.docSwatchList || !el.docSwatchesWrap) return;
    const seen = new Set();
    const cols = [];
    const addCol = (hex) => {
      if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return;
      const u = hex.toUpperCase();
      if (!seen.has(u) && cols.length < 10) { seen.add(u); cols.push(u); }
    };
    const scan = state.pageObjects[state.currentPage - 1];
    if (scan) {
      for (const p of (scan.paths || [])) { addCol(p.fillHex); addCol(p.strokeHex); }
      for (const t of (scan.texts || [])) addCol(t.colorHex);
    }
    el.docSwatchList.innerHTML = '';
    el.docSwatchesWrap.hidden = cols.length === 0;
    for (const hex of cols) {
      const btn = document.createElement('button');
      btn.className = 'dock-swatch';
      btn.style.background = hex;
      btn.dataset.hex = hex;
      const cm = ST ? ST.hexToCmykPct(hex) : { c: 0, m: 0, y: 0, k: 100 };
      btn.title = `Χρώμα Εγγράφου ${hex} (C${cm.c} M${cm.m} Y${cm.y} K${cm.k})\nΑριστερό κλικ = Fill · Δεξί κλικ = Stroke`;
      btn.addEventListener('click', () => applySwatchColor(hex, 'fill'));
      btn.addEventListener('contextmenu', (e) => { e.preventDefault(); applySwatchColor(hex, 'stroke'); });
      el.docSwatchList.appendChild(btn);
    }
  }

  function syncSwatchDockUI() {
    if (!el.btnDockFill || !el.btnDockStroke) return;
    const fCol = state.fillColor;
    const sCol = state.strokeColor;
    el.btnDockFill.style.background = fCol || 'transparent';
    el.btnDockFill.classList.toggle('is-none', !fCol);
    el.btnDockFill.classList.toggle('active', state.activeColorSlot === 'fill');
    el.btnDockStroke.style.borderColor = sCol || 'rgba(148,163,184,0.35)';
    el.btnDockStroke.classList.toggle('is-none', !sCol);
    el.btnDockStroke.classList.toggle('active', state.activeColorSlot === 'stroke');
    const actHex = (state.activeColorSlot === 'stroke' ? sCol : fCol) || '';
    if (el.printSwatchList) {
      el.printSwatchList.querySelectorAll('.dock-swatch').forEach((b) => {
        b.classList.toggle('active', actHex && (b.dataset.hex || '').toUpperCase() === actHex.toUpperCase());
      });
    }
  }

  function isInkOrStrokeToolOrSel() {
    const selAnnos = getSelectedAnnos();
    if (selAnnos.length > 0) {
      return selAnnos.every((a) => a.isBrush || a.isInkStroke || a.type === 'pen' || a.type === 'line' || a.type === 'arrow' || (a.type === 'path' && !a.filled && !!a.strokeColor));
    }
    return ['brush', 'pen', 'line', 'arrow'].includes(state.tool);
  }

  function syncContextualPropBar() {
    const selAnnos = getSelectedAnnos();
    const isBrushCtx = state.tool === 'brush'
      || (selAnnos.length > 0 && selAnnos.every((a) => a.isBrush || a.isInkStroke || a.type === 'pen'));
    if (el.brushPropsGroup) el.brushPropsGroup.hidden = !isBrushCtx;
    if (el.textPropsGroup) el.textPropsGroup.hidden = isBrushCtx;
    if (!isBrushCtx) return;

    const single = selAnnos.length === 1 ? selAnnos[0] : null;
    const curW = clamp(Number(single && (single.brushWidthPt ?? single.stroke) || state.brushWidthPt) || 1.6, 0.3, 24);
    const curSm = clamp(single && single.brushSmooth !== undefined ? single.brushSmooth : state.brushSmooth, 0, 1);
    const curTap = single && single.brushTapered !== undefined ? !!single.brushTapered : !!state.brushTapered;
    const curCol = ((single && (single.color || single.fillColor || single.strokeColor)) || state.strokeColor || state.color || '#000000').toUpperCase();

    if (el.inpBrushPt && document.activeElement !== el.inpBrushPt) el.inpBrushPt.value = curW.toFixed(1);
    if (el.rngBrushPt) el.rngBrushPt.value = String(clamp(curW, 0.3, 16));
    if (el.rngObjStroke) el.rngObjStroke.value = String(clamp(curW, 0.3, 12));
    if (el.lblObjStroke) el.lblObjStroke.textContent = curW.toFixed(1) + ' pt';
    if (el.rngBrushSmooth) el.rngBrushSmooth.value = String(Math.round(curSm * 100));
    if (el.lblBrushSmooth) el.lblBrushSmooth.textContent = Math.round(curSm * 100) + '%';
    if (el.brushModeGroup) {
      el.brushModeGroup.querySelectorAll('[data-bmode]').forEach((b) => {
        const act = (b.dataset.bmode === 'taper') === curTap;
        b.classList.toggle('active', act);
        b.setAttribute('aria-checked', String(act));
      });
    }
    if (el.brushQuickInks) {
      el.brushQuickInks.querySelectorAll('.ink-dot').forEach((d) => {
        const dc = (d.dataset.bcolor || d.dataset.color || '').toUpperCase();
        d.classList.toggle('active', dc === curCol);
      });
    }
  }

  function applySwatchColor(hex, slot) {
    const targetSlot = slot || state.activeColorSlot || 'fill';
    state.activeColorSlot = targetSlot;
    const selAnnos = getSelectedAnnos();
    const isTextTarget = !!state.inlineEditor || (selAnnos.length > 0 && selAnnos.every((a) => a.type === 'text'));
    if (hex && isInkOrStrokeToolOrSel()) {
      state.color = hex;
      state.strokeColor = hex;
      state.fillColor = hex;
      syncColorControlsUI(hex, true);
      syncContextualPropBar();
      applyStyleToSelection({ inkColor: hex });
      showToast(`Μελάνι / Πινέλο: ${hex}`, 1500);
      return;
    }
    if (targetSlot === 'fill') {
      state.fillColor = hex;
      state.shapeFill = !!hex;
      if (el.chkShapeFill) el.chkShapeFill.checked = !!hex;
      if (hex) syncColorControlsUI(hex, true);
      else syncSwatchDockUI();
      if (state.inlineEditor && hex) { state.inlineEditor.color = hex; state.inlineEditor.el.style.color = hex; }
      applyStyleToSelection({ fillColor: hex, color: hex || undefined, filled: !!hex });
    } else {
      state.strokeColor = hex;
      if (hex) syncColorControlsUI(hex, true);
      else syncSwatchDockUI();
      if (isTextTarget) {
        // CorelDRAW-style Right-click swatch on Text sets crisp Text Outline (Behind Fill)!
        const nextPt = hex ? (state.textStrokePt > 0 ? state.textStrokePt : 1.5) : 0;
        state.textStrokeColor = hex;
        state.textStrokePt = nextPt;
        syncTypographyToolbarUI();
        applyStyleToSelection({ textStrokeColor: hex, textStrokePt: nextPt });
      } else {
        applyStyleToSelection({ strokeColor: hex });
      }
    }
    showToast(hex
      ? `${targetSlot === 'fill' ? 'Γέμισμα (Fill)' : (isTextTarget ? 'Περίγραμμα Κειμένου' : 'Περίγραμμα (Stroke)')}: ${hex}`
      : `${targetSlot === 'fill' ? 'Γέμισμα' : 'Περίγραμμα'}: Χωρίς χρώμα (None)`, 1800);
  }

  function setEditMode(on) {
    const next = !!on && !!state.pdfDoc;
    if (!next) {
      commitInlineEditor(true);
      commitBezierPen(false);
      if (state.cropState) cancelImageCrop();
      clearSelection();
      state.hoveredNativeObj = null;
      if (el.layersRail) el.layersRail.hidden = true;
      if (el.btnToggleLayers) el.btnToggleLayers.classList.remove('active');
      if (state.tool !== 'measure' && state.tool !== 'eyedrop') state.tool = 'select';
    }
    state.editMode = next;
    el.btnEditMode.classList.toggle('active', next);
    el.btnEditMode.setAttribute('aria-pressed', String(next));
    el.toolStrip.hidden = !next;
    el.editDimBar.hidden = !(next || state.tool === 'measure');
    if (el.leftToolDock) el.leftToolDock.hidden = !next;
    if (el.swatchDock) el.swatchDock.hidden = !next;
    syncRulersUI();
    syncSwatchDockUI();
    syncTypographyToolbarUI();
    syncContextualPropBar();
    if (next) {
      setTool(state.tool === 'measure' || state.tool === 'eyedrop' ? state.tool : 'select', true);
      ensurePageObjectsScanned(state.currentPage - 1).then(() => refreshDocumentSwatches());
      for (const v of state.pageViews) {
        if (v.renderedZoom > 0 && v.pageIdx !== state.currentPage - 1) ensurePageObjectsScanned(v.pageIdx);
      }
    } else {
      applyToolClassesToAllPages();
      redrawVisibleAnnotations();
    }
    updateDimensionsUI();
    if (state.fitWidth && state.pdfDoc) {
      setTimeout(() => { rescaleAllPagesForZoom(computeAutoFitZoom(state.pageBaseW, state.pageBaseH)); renderStudioRulers(); }, 45);
    }
  }

  function setUnit(u) {
    if (!['mm', 'cm', 'pt', 'in'].includes(u)) return;
    state.unit = u;
    try { localStorage.setItem(LS_UNIT, u); } catch (_) {}
    el.unitSwitch.querySelectorAll('.unit-btn').forEach((b) => {
      const act = b.dataset.unit === u;
      b.classList.toggle('active', act);
      b.setAttribute('aria-checked', String(act));
    });
    if (el.rulerCorner) el.rulerCorner.textContent = u;
    updateDimensionsUI();
    updateFooterSummary();
    updatePageBadges();
    renderStudioRulers();
    if (state.prepress && !el.prepressRail.hidden) renderPrepressPanels();
    redrawVisibleAnnotations();
  }

  function syncColorControlsUI(hex, skipSlotOverwrite) {
    const clean = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex.toUpperCase() : '#000000';
    state.color = clean;
    if (!skipSlotOverwrite) {
      if (state.activeColorSlot === 'stroke') state.strokeColor = clean;
      else state.fillColor = clean;
    }
    el.activeColorSwatch.style.background = clean;
    el.inpCustomColor.value = clean;
    el.inpHexColor.value = clean;
    const cm = PP ? PP.hexToApproxCmyk(clean) : { c: 0, m: 0, y: 0, k: 100, tac: 100 };
    el.activeColorCmyk.textContent = `${cm.c}/${cm.m}/${cm.y}/${cm.k}`;
    el.lblPopCmyk.textContent = `CMYK ≈ C${cm.c} M${cm.m} Y${cm.y} K${cm.k} · TAC ${cm.tac}%`;
    if (el.rngCmykC) {
      el.rngCmykC.value = String(cm.c); el.valCmykC.textContent = String(cm.c);
      el.rngCmykM.value = String(cm.m); el.valCmykM.textContent = String(cm.m);
      el.rngCmykY.value = String(cm.y); el.valCmykY.textContent = String(cm.y);
      el.rngCmykK.value = String(cm.k); el.valCmykK.textContent = String(cm.k);
    }
    el.inkPalette.querySelectorAll('.ink-dot').forEach((d) => {
      d.classList.toggle('active', (d.dataset.color || '').toUpperCase() === clean);
    });
    syncSwatchDockUI();
  }

  function getPageExtraRot(pageIdx) {
    return (((state.pageRotations && state.pageRotations[pageIdx]) || 0) % 360 + 360) % 360;
  }

  function getEffectiveViewport(page, pageNum, scale) {
    const extra = getPageExtraRot(pageNum - 1);
    const totalRot = (((page.rotate || 0) + extra) % 360 + 360) % 360;
    return page.getViewport({ scale, rotation: totalRot });
  }

  function getCurrentPageInfo() {
    const idx = state.currentPage - 1;
    const extra = getPageExtraRot(idx);
    const swapped = extra === 90 || extra === 270;
    if (state.prepress && state.prepress.pages && state.prepress.pages[idx]) {
      const base = state.prepress.pages[idx];
      if (!swapped) return base;
      return {
        ...base,
        trimVis: { wPt: base.trimVis.hPt, hPt: base.trimVis.wPt, wMm: base.trimVis.hMm, hMm: base.trimVis.wMm },
        mediaVis: { wPt: base.mediaVis.hPt, hPt: base.mediaVis.wPt, wMm: base.mediaVis.hMm, hMm: base.mediaVis.wMm },
        cropVis: { wPt: base.cropVis.hPt, hPt: base.cropVis.wPt, wMm: base.cropVis.hMm, hMm: base.cropVis.wMm }
      };
    }
    const v = state.pageViews[idx];
    const wPt = v ? v.baseW : state.pageBaseW;
    const hPt = v ? v.baseH : state.pageBaseH;
    return {
      pageNum: state.currentPage,
      hasTrim: false,
      trimVis: { wPt, hPt, wMm: wPt * PP.PT_TO_MM, hMm: hPt * PP.PT_TO_MM },
      mediaVis: { wPt, hPt, wMm: wPt * PP.PT_TO_MM, hMm: hPt * PP.PT_TO_MM },
      cropVis: { wPt, hPt, wMm: wPt * PP.PT_TO_MM, hMm: hPt * PP.PT_TO_MM },
      bleedMm: { l: 0, r: 0, t: 0, b: 0, min: 0, max: 0 },
      trimNorm: { x: 0, y: 0, w: 1, h: 1 },
      bleedNorm: { x: 0, y: 0, w: 1, h: 1 }
    };
  }

  function getSelectedAnnos(pageIdx = state.selectedPageIdx) {
    if (pageIdx < 0 || !state.selectedIds.length) return [];
    const list = getPageAnnos(pageIdx);
    const idSet = new Set(state.selectedIds);
    return list.filter((a) => idSet.has(a.id) && a.type !== 'note');
  }

  function setSelectedNativeObjs(arr) {
    const clean = [];
    const seen = new Set();
    for (const item of (arr || [])) {
      if (!item || !item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      clean.push(item);
    }
    state.selectedNativeObjs = clean;
    state.selectedNativeObj = clean.length ? clean[0] : null;
  }

  function clearSelection() {
    const prev = state.selectedPageIdx;
    const prevNativePages = new Set();
    if (state.selectedNativeObj) prevNativePages.add(state.selectedNativeObj.pageIdx);
    for (const sn of (state.selectedNativeObjs || [])) prevNativePages.add(sn.pageIdx);
    const prevPt = state.activePointTarget ? state.activePointTarget.pageIdx : -1;
    state.selectedIds = [];
    state.selectedPageIdx = -1;
    state.selectedNativeObj = null;
    state.selectedNativeObjs = [];
    state.activePointTarget = null;
    state.nativeDragPreview = null;
    state.nativeDragPreviews = null;
    if (prev >= 0) drawAnnotationsForPage(prev);
    for (const pIdx of prevNativePages) { if (pIdx >= 0 && pIdx !== prev) drawAnnotationsForPage(pIdx); }
    if (prevPt >= 0 && prevPt !== prev && !prevNativePages.has(prevPt)) drawAnnotationsForPage(prevPt);
    updateDimensionsUI();
  }

  function syncFontSizeUI(pt) {
    const v = clamp(Math.round((Number(pt) || 14) * 10) / 10, 4, 300);
    state.strokeSize = v;
    if (el.inpFontSize && document.activeElement !== el.inpFontSize) {
      el.inpFontSize.value = String(Math.round(v));
    }
  }

  function ensureFontOptionPresent(fontVal) {
    if (!el.selFontFamily || !fontVal) return;
    const exists = Array.from(el.selFontFamily.options).some((o) => o.value === fontVal);
    if (!exists) {
      const opt = document.createElement('option');
      opt.value = fontVal;
      opt.textContent = fontVal;
      el.selFontFamily.appendChild(opt);
    }
  }

  function syncTypographyToolbarUI(src) {
    const s = src || {
      font: state.fontFamily,
      size: state.strokeSize,
      bold: state.textBold,
      italic: state.textItalic,
      underline: state.textUnderline,
      strike: state.textStrike,
      uppercase: state.textUppercase,
      align: state.textAlign,
      lineHeight: state.textLineHeight,
      letterSpacing: state.textLetterSpacing,
      shadow: state.textShadow,
      textStrokeColor: state.textStrokeColor,
      textStrokePt: state.textStrokePt,
      bg: state.textBg ? '#FFFFFF' : null
    };
    const fam = s.font || 'sans';
    ensureFontOptionPresent(fam);
    if (el.selFontFamily && document.activeElement !== el.selFontFamily) el.selFontFamily.value = fam;
    syncFontSizeUI(s.size || state.strokeSize || 14);
    if (el.btnTextBold) el.btnTextBold.classList.toggle('active', s.bold !== false);
    if (el.btnTextItalic) el.btnTextItalic.classList.toggle('active', !!s.italic);
    if (el.btnTextUnderline) el.btnTextUnderline.classList.toggle('active', !!s.underline);
    if (el.btnTextStrike) el.btnTextStrike.classList.toggle('active', !!s.strike);
    if (el.btnTextUppercase) el.btnTextUppercase.classList.toggle('active', !!s.uppercase);
    if (el.btnTextBg) el.btnTextBg.classList.toggle('active', !!s.bg);

    const align = s.align || 'left';
    if (el.textAlignGroup) {
      el.textAlignGroup.querySelectorAll('[data-text-align]').forEach((b) => {
        const act = b.dataset.textAlign === align;
        b.classList.toggle('active', act);
        b.setAttribute('aria-checked', String(act));
      });
    }
    const lh = clamp(Number(s.lineHeight) || 1.24, 0.8, 3.0);
    const ls = clamp(Number(s.letterSpacing) || 0, -0.08, 0.6);
    const tsp = clamp(Number(s.textStrokePt) || 0, 0, 10);
    if (el.rngLineHeight) el.rngLineHeight.value = lh.toFixed(2);
    if (el.lblLineHeight) el.lblLineHeight.textContent = lh.toFixed(2);
    if (el.rngLetterSpacing) el.rngLetterSpacing.value = ls.toFixed(2);
    if (el.lblLetterSpacing) el.lblLetterSpacing.textContent = String(Math.round(ls * 1000));
    if (el.rngTextStrokePt) el.rngTextStrokePt.value = String(tsp);
    if (el.lblTextStrokePt) el.lblTextStrokePt.textContent = tsp > 0 ? `${tsp.toFixed(1)} pt` : '0 pt';
    if (el.inpTextStrokeColor && s.textStrokeColor) el.inpTextStrokeColor.value = s.textStrokeColor;
    if (el.chkTextShadow) el.chkTextShadow.checked = !!s.shadow;
    if (el.btnTypoPop) {
      const hasAdv = !!s.shadow || (!!s.textStrokeColor && tsp > 0) || Math.abs(lh - 1.24) > 0.03 || Math.abs(ls) > 0.005;
      el.btnTypoPop.classList.toggle('active', hasAdv);
    }
  }

  // Returns normalized bounding box { nx, ny, nw, nh } + physical pt box for a set of annotations
  function getSelectionBoundsPt(pageIdx, annos) {
    const view = state.pageViews[pageIdx];
    if (!view || !annos.length) return null;
    const cv = view.annoCanvas;
    const W = cv.width || Math.round(view.baseW);
    const H = cv.height || Math.round(view.baseH);
    const ctx = cv.getContext('2d');
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const a of annos) {
      const b = measureAnnoBox(ctx, a, W, H, view.baseW);
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.w);
      maxY = Math.max(maxY, b.y + b.h);
    }
    if (!Number.isFinite(minX)) return null;
    const nx = minX / W, ny = minY / H, nw = (maxX - minX) / W, nh = (maxY - minY) / H;
    const xPt = nx * view.baseW;
    const yPt = ny * view.baseH;
    const wPt = nw * view.baseW;
    const hPt = nh * view.baseH;
    return { nx, ny, nw, nh, xPt, yPt, wPt, hPt };
  }

  function updateFooterSummary() {
    if (!state.pdfDoc || !state.pdfBytes) return;
    const pInfo = getCurrentPageInfo();
    const u = state.unit;
    const dimStr = `${fmtDim(pInfo.trimVis.wPt)} × ${fmtDim(pInfo.trimVis.hPt)} ${u}`;
    const bleedStr = pInfo.bleedMm && pInfo.bleedMm.max > 0.1 ? ` · Bleed ${pInfo.bleedMm.min.toFixed(1)}mm` : '';
    const totStr = state.prepress && state.prepress.totalSummary
      ? (state.prepress.totalSummary.allSameSize
          ? `${state.pageCount} σελ.`
          : `${state.pageCount} σελ. (μεικτά · ${state.prepress.totalSummary.totalAreaCm2.toFixed(0)} cm²)`)
      : `${state.pageCount} σελ.`;
    setStatus(`Σελ. ${state.currentPage}: ${dimStr}${bleedStr} · Σύνολο: ${totStr} · ${formatBytes(state.pdfBytes.byteLength)}`);
  }

  function updatePageBadges() {
    for (const v of state.pageViews) {
      const badge = v.stageEl.querySelector('.page-badge');
      if (!badge) continue;
      const pInfo = state.prepress && state.prepress.pages ? state.prepress.pages[v.pageIdx] : null;
      const extra = getPageExtraRot(v.pageIdx);
      const sw = extra === 90 || extra === 270;
      const wPt = pInfo ? (sw ? pInfo.trimVis.hPt : pInfo.trimVis.wPt) : v.baseW;
      const hPt = pInfo ? (sw ? pInfo.trimVis.wPt : pInfo.trimVis.hPt) : v.baseH;
      badge.textContent = `${v.pageNum}/${state.pageCount} · ${fmtDim(wPt)} × ${fmtDim(hPt)} ${state.unit}`;
    }
  }

  function updateDimensionsUI(hoverLineDims) {
    if (!state.pdfDoc) return;
    const pInfo = getCurrentPageInfo();
    const u = state.unit;
    const bleedTxt = pInfo.bleedMm && pInfo.bleedMm.max > 0.1 ? ` (+${pInfo.bleedMm.min.toFixed(1)}mm bleed)` : '';
    el.lblDimPage.textContent = `Σελ. ${state.currentPage}: ${fmtDim(pInfo.trimVis.wPt)} × ${fmtDim(pInfo.trimVis.hPt)} ${u}${bleedTxt}`;

    // Total summary (Document total OR All page edits bounding box)
    const selAnnos = getSelectedAnnos();
    const selNative = getSelectedNativeObject();
    if (selAnnos.length > 1) {
      const sb = getSelectionBoundsPt(state.selectedPageIdx, selAnnos);
      el.lblDimTotal.textContent = sb
        ? `${selAnnos.length} αντικ. · Σύνολο ${fmtDim(sb.wPt)} × ${fmtDim(sb.hPt)} ${u}`
        : `${selAnnos.length} επιλεγμένα`;
    } else if (state.prepress && state.prepress.totalSummary) {
      const ts = state.prepress.totalSummary;
      const curEdits = getPageAnnos(state.currentPage - 1).filter((a) => a.type !== 'note');
      if (curEdits.length > 1) {
        const eb = getSelectionBoundsPt(state.currentPage - 1, curEdits);
        el.lblDimTotal.textContent = eb
          ? `${state.pageCount} σελ. (${ts.totalAreaCm2.toFixed(0)} cm²) · Όλες επεξ.: ${fmtDim(eb.wPt)}×${fmtDim(eb.hPt)} ${u}`
          : `${state.pageCount} σελ. · ${ts.totalAreaCm2.toFixed(0)} cm²`;
      } else if (ts.allSameSize) {
        el.lblDimTotal.textContent = `${state.pageCount} σελ. · ${ts.totalAreaCm2.toFixed(1)} cm²`;
      } else {
        el.lblDimTotal.textContent = `${state.pageCount} σελ. (μεικτά) · ${ts.totalAreaCm2.toFixed(1)} cm²`;
      }
    } else {
      el.lblDimTotal.textContent = `${state.pageCount} σελ.`;
    }

    const hideCtxMicroBtns = () => {
      if (el.btnCropSelectedImg) el.btnCropSelectedImg.hidden = true;
      if (el.btnResizeSelected) el.btnResizeSelected.hidden = true;
      if (el.btnEditObjPoints) el.btnEditObjPoints.hidden = true;
      if (el.btnReplacePdfImg) el.btnReplacePdfImg.hidden = true;
      if (el.btnFlipObjH) el.btnFlipObjH.hidden = true;
      if (el.btnFlipObjV) el.btnFlipObjV.hidden = true;
    };

    // Selected Overlay Annotations Transform Inputs
    if (selAnnos.length > 0 && state.selectedPageIdx >= 0) {
      const b = getSelectionBoundsPt(state.selectedPageIdx, selAnnos);
      if (b) {
        el.selTransformGroup.hidden = false;
        const single = selAnnos.length === 1 ? selAnnos[0] : null;
        const hasGrp = selAnnos.length > 1 && selAnnos.every((x) => x.groupId && x.groupId === selAnnos[0].groupId);
        el.lblSelScope.textContent = selAnnos.length > 1
          ? (hasGrp ? `ΟΜΑΔΑ (${selAnnos.length})` : `ΣΥΝΟΛΟ (${selAnnos.length})`)
          : (single && single.type === 'text' ? 'ΚΕΙΜΕΝΟ' : (single && single.type === 'image' ? 'ΕΙΚΟΝΑ' : (single && single.type === 'path' ? 'ΔΙΑΝΥΣΜΑ' : 'ΕΠΙΛΟΓΗ')));
        if (document.activeElement !== el.inpSelX) el.inpSelX.value = fmtDim(b.xPt);
        if (document.activeElement !== el.inpSelY) el.inpSelY.value = fmtDim(b.yPt);
        if (document.activeElement !== el.inpSelW) el.inpSelW.value = fmtDim(b.wPt);
        if (document.activeElement !== el.inpSelH) el.inpSelH.value = fmtDim(b.hPt);
        if (document.activeElement !== el.inpSelRot) el.inpSelRot.value = String(Math.round((single && single.rot) || 0));
        el.inpSelRot.disabled = !single;

        hideCtxMicroBtns();
        if (el.btnResizeSelected) el.btnResizeSelected.hidden = false;
        if (single && ['rect', 'ellipse', 'path', 'arrow', 'line', 'pen'].includes(single.type) && el.btnEditObjPoints) {
          el.btnEditObjPoints.hidden = false;
          el.btnEditObjPoints.classList.toggle('active', state.tool === 'points');
        }
        if (single && (single.type === 'image' || single.type === 'sign')) {
          if (el.btnCropSelectedImg) el.btnCropSelectedImg.hidden = false;
          if (el.btnReplacePdfImg) el.btnReplacePdfImg.hidden = false;
        }
        if (el.btnFlipObjH) el.btnFlipObjH.hidden = false;
        if (el.btnFlipObjV) el.btnFlipObjV.hidden = false;
        if (el.btnDupSelected) el.btnDupSelected.hidden = false;
        if (el.btnLayerFront) el.btnLayerFront.hidden = false;
        if (el.btnLayerBack) el.btnLayerBack.hidden = false;

        // Safe Zone check (< 3mm from TrimBox edge!)
        const pSel = (state.prepress && state.prepress.pages && state.prepress.pages[state.selectedPageIdx]) || pInfo;
        const tn = pSel.trimNorm || { x: 0, y: 0, w: 1, h: 1 };
        const view = state.pageViews[state.selectedPageIdx];
        if (view) {
          const dL = (b.nx - tn.x) * view.baseW * PP.PT_TO_MM;
          const dR = ((tn.x + tn.w) - (b.nx + b.nw)) * view.baseW * PP.PT_TO_MM;
          const dT = (b.ny - tn.y) * view.baseH * PP.PT_TO_MM;
          const dB = ((tn.y + tn.h) - (b.ny + b.nh)) * view.baseH * PP.PT_TO_MM;
          const minMargin = Math.min(dL, dR, dT, dB);
          el.lblSafeWarn.hidden = !(minMargin < 3.0 && minMargin > -50);
          if (!el.lblSafeWarn.hidden) {
            el.lblSafeWarn.textContent = minMargin < 0 ? '⚠ Έξω από Trim' : `⚠ ${minMargin.toFixed(1)}mm`;
          }
        }
        // Sync style controls to single selected item
        if (single) {
          if (single.color) syncColorControlsUI(single.color);
          if (single.opacity !== undefined) {
            el.rngObjOpacity.value = String(Math.round(single.opacity));
            el.lblObjOpacity.textContent = Math.round(single.opacity) + '%';
          }
          if (el.strokeDashRow) {
            const dk = single.strokeDash || 'solid';
            el.strokeDashRow.querySelectorAll('[data-dash]').forEach((btn) => btn.classList.toggle('active', btn.dataset.dash === dk));
          }
          if (el.rngCornerRadius) {
            const cr = Math.round((single.cornerRadius || 0) * 100);
            el.rngCornerRadius.value = String(cr);
            if (el.lblCornerRadius) el.lblCornerRadius.textContent = cr + '%';
          }
          if (el.chkObjShadow) el.chkObjShadow.checked = !!single.shadow;
          if (el.chkObjMultiply) el.chkObjMultiply.checked = single.blendMode === 'multiply';
          if (single.type === 'text') {
            state.fontFamily = single.font || 'sans';
            state.textBold = single.bold !== false;
            state.textItalic = !!single.italic;
            state.textUnderline = !!single.underline;
            state.textStrike = !!single.strike;
            state.textUppercase = !!single.uppercase;
            state.textAlign = single.align || 'left';
            state.textLineHeight = single.lineHeight || 1.24;
            state.textLetterSpacing = single.letterSpacing || 0;
            state.textShadow = !!single.shadow;
            state.textStrokeColor = single.textStrokeColor || null;
            state.textStrokePt = single.textStrokePt || 0;
            state.textBg = !!single.bg;
            syncTypographyToolbarUI(single);
          }
        }
      }
    } else if (getSelectedNativeObjects().length > 0) {
      // Selected NATIVE PDF/CDR/AI Image(s) or Vector Path(s) — Single OR Multi-Selection!
      const selNatives = getSelectedNativeObjects();
      const firstNat = selNatives[0];
      const view = state.pageViews[firstNat.pageIdx];
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const n of selNatives) {
        if (!n.curBox) continue;
        minX = Math.min(minX, n.curBox.x); minY = Math.min(minY, n.curBox.y);
        maxX = Math.max(maxX, n.curBox.x + n.curBox.w); maxY = Math.max(maxY, n.curBox.y + n.curBox.h);
      }
      const box = Number.isFinite(minX) ? { x: minX, y: minY, w: maxX - minX, h: maxY - minY } : firstNat.curBox;
      if (view && box) {
        el.selTransformGroup.hidden = false;
        el.lblSelScope.textContent = selNatives.length > 1
          ? `ΣΥΝΟΛΟ (${selNatives.length})`
          : (firstNat.kind === 'pdf-image' ? 'ΕΙΚΟΝΑ' : 'ΔΙΑΝΥΣΜΑ');
        const xPt = box.x * view.baseW, yPt = box.y * view.baseH;
        const wPt = box.w * view.baseW, hPt = box.h * view.baseH;
        if (document.activeElement !== el.inpSelX) el.inpSelX.value = fmtDim(xPt);
        if (document.activeElement !== el.inpSelY) el.inpSelY.value = fmtDim(yPt);
        if (document.activeElement !== el.inpSelW) el.inpSelW.value = fmtDim(wPt);
        if (document.activeElement !== el.inpSelH) el.inpSelH.value = fmtDim(hPt);
        if (document.activeElement !== el.inpSelRot) el.inpSelRot.value = String(Math.round(selNatives.length === 1 ? (firstNat.rot || 0) : 0));
        el.inpSelRot.disabled = selNatives.length !== 1;
        el.lblSafeWarn.hidden = true;

        hideCtxMicroBtns();
        if (el.btnResizeSelected) el.btnResizeSelected.hidden = false;
        if (selNatives.length === 1 && firstNat.kind === 'pdf-path') {
          if (el.btnEditObjPoints) {
            el.btnEditObjPoints.hidden = false;
            el.btnEditObjPoints.classList.toggle('active', state.tool === 'points');
          }
          syncColorControlsUI(firstNat.hasFill ? firstNat.fillHex : firstNat.strokeHex);
        } else if (selNatives.length === 1 && firstNat.kind === 'pdf-image') {
          if (el.btnCropSelectedImg) el.btnCropSelectedImg.hidden = false;
          if (el.btnReplacePdfImg) el.btnReplacePdfImg.hidden = false;
        }
        if (el.btnFlipObjH) el.btnFlipObjH.hidden = false;
        if (el.btnFlipObjV) el.btnFlipObjV.hidden = false;
        if (el.btnDupSelected) el.btnDupSelected.hidden = false;
        if (el.btnLayerFront) el.btnLayerFront.hidden = true;
        if (el.btnLayerBack) el.btnLayerBack.hidden = true;
      }
    } else if (hoverLineDims) {
      el.selTransformGroup.hidden = true;
      el.measureReadoutGroup.hidden = false;
      const lbl = hoverLineDims.label || 'Κείμενο PDF';
      el.lblMeasureLive.textContent = `${lbl}: ${fmtDim(hoverLineDims.wPt)} × ${fmtDim(hoverLineDims.hPt)} ${u} · X ${fmtDim(hoverLineDims.xPt)}, Y ${fmtDim(hoverLineDims.yPt)} ${u}`;
    } else {
      el.selTransformGroup.hidden = true;
      if (state.tool !== 'measure') el.measureReadoutGroup.hidden = true;
    }

    el.measureReadoutGroup.hidden = state.tool !== 'measure' && !hoverLineDims;
    syncContextualPropBar();
    if (el.layersRail && !el.layersRail.hidden) renderLayersPanel();
  }

  async function applyNumericTransformFromInputs(changedField) {
    const selAnnos = getSelectedAnnos();
    const selNatives = getSelectedNativeObjects();

    // Native PDF/CDR/AI Image(s) or Vector Path(s) numeric transform — Single AND Multi-Object Group Scale + Aspect Lock!
    if (!selAnnos.length && selNatives.length) {
      const pIdx = selNatives[0].pageIdx;
      const view = state.pageViews[pIdx];
      if (!view) return;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const n of selNatives) {
        if (!n.curBox) continue;
        minX = Math.min(minX, n.curBox.x); minY = Math.min(minY, n.curBox.y);
        maxX = Math.max(maxX, n.curBox.x + n.curBox.w); maxY = Math.max(maxY, n.curBox.y + n.curBox.h);
      }
      const curBox = Number.isFinite(minX) ? { x: minX, y: minY, w: Math.max(0.001, maxX - minX), h: Math.max(0.001, maxY - minY) } : selNatives[0].curBox;
      const nx = ptFromUnitInput(parseFloat(el.inpSelX.value) || 0) / view.baseW;
      const ny = ptFromUnitInput(parseFloat(el.inpSelY.value) || 0) / view.baseH;
      let nw = Math.max(0.004, ptFromUnitInput(parseFloat(el.inpSelW.value) || 1) / view.baseW);
      let nh = Math.max(0.004, ptFromUnitInput(parseFloat(el.inpSelH.value) || 1) / view.baseH);
      if (state.lockAspect) {
        const curWPt = curBox.w * view.baseW, curHPt = curBox.h * view.baseH;
        if (changedField === 'w' && curWPt > 0.1) nh = ((nw * view.baseW) * (curHPt / curWPt)) / view.baseH;
        else if (changedField === 'h' && curHPt > 0.1) nw = ((nh * view.baseH) * (curWPt / curHPt)) / view.baseW;
      }
      const rotDeg = clamp(parseFloat(el.inpSelRot.value) || 0, -180, 180);
      const targetBox = { x: nx, y: ny, w: nw, h: nh };
      const sx = nw / curBox.w, sy = nh / curBox.h;

      pushUndo(pIdx);
      const mut = getPageMutation(pIdx);
      for (const sn of selNatives) {
        if (sn.kind === 'pdf-image') {
          const origImg = state.pageObjects[pIdx]?.images?.find((x) => x.id === sn.id);
          if (!origImg) continue;
          const nb = selNatives.length === 1
            ? targetBox
            : { x: nx + (sn.curBox.x - curBox.x) * sx, y: ny + (sn.curBox.y - curBox.y) * sy, w: sn.curBox.w * sx, h: sn.curBox.h * sy };
          mut.imageEdits[origImg.id] = {
            streamKey: origImg.streamKey, opStart: origImg.opStart, opEnd: origImg.opEnd,
            ctm: origImg.ctm, clipGroup: origImg.clipGroup,
            origBox: { x: origImg.x, y: origImg.y, w: origImg.w, h: origImg.h },
            newBox: nb, rot: selNatives.length === 1 ? rotDeg : (sn.rot || 0),
            flipH: !!sn.flipH, flipV: !!sn.flipV,
            cropNorm: sn.cropNorm || null, clipShape: sn.clipShape || 'rect'
          };
        } else if (sn.kind === 'pdf-path') {
          let nextNodes = transformNodesBox(sn.nodes, curBox, targetBox);
          if (selNatives.length === 1) {
            const deltaRot = rotDeg - (sn.rot || 0);
            if (Math.abs(deltaRot) > 0.1) {
              nextNodes = rotateNodesAroundCenter(nextNodes, targetBox, deltaRot, view.baseW, view.baseH);
            }
          }
          mut.pathEdits[sn.id] = {
            streamKey: sn.streamKey, opStart: sn.opStart, opEnd: sn.opEnd,
            paintOp: sn.paintOp, ctm: sn.ctm, invCtm: sn.invCtm,
            hasFill: sn.hasFill, hasStroke: sn.hasStroke,
            fillHex: sn.fillHex, strokeHex: sn.strokeHex,
            lineWidthPt: sn.lineWidthPt, strokeDash: sn.strokeDash || 'solid',
            nodes: nextNodes, rot: selNatives.length === 1 ? rotDeg : (sn.rot || 0)
          };
        }
      }
      await rebuildMutatedPdfAndRerenderPage(pIdx);
      drawAnnotationsForPage(pIdx);
      updateDimensionsUI();
      return;
    }

    if (!selAnnos.length || state.selectedPageIdx < 0) return;
    const view = state.pageViews[state.selectedPageIdx];
    if (!view) return;
    const cur = getSelectionBoundsPt(state.selectedPageIdx, selAnnos);
    if (!cur) return;

    const nx = ptFromUnitInput(parseFloat(el.inpSelX.value) || 0) / view.baseW;
    const ny = ptFromUnitInput(parseFloat(el.inpSelY.value) || 0) / view.baseH;
    let nw = Math.max(0.004, ptFromUnitInput(parseFloat(el.inpSelW.value) || 1) / view.baseW);
    let nh = Math.max(0.004, ptFromUnitInput(parseFloat(el.inpSelH.value) || 1) / view.baseH);
    if (state.lockAspect) {
      if (changedField === 'w' && cur.wPt > 0.1) nh = ((nw * view.baseW) * (cur.hPt / cur.wPt)) / view.baseH;
      else if (changedField === 'h' && cur.hPt > 0.1) nw = ((nh * view.baseH) * (cur.wPt / cur.hPt)) / view.baseW;
    }
    const rotDeg = clamp(parseFloat(el.inpSelRot.value) || 0, -180, 180);

    pushUndo(state.selectedPageIdx);
    const sx = cur.nw > 0.0001 ? nw / cur.nw : 1;
    const sy = cur.nh > 0.0001 ? nh / cur.nh : 1;
    const fromBox = { x: cur.nx, y: cur.ny, w: cur.nw, h: cur.nh };
    const toBox = { x: nx, y: ny, w: nw, h: nh };

    for (const a of selAnnos) {
      if (selAnnos.length === 1) a.rot = rotDeg;
      if (a.type === 'text') {
        a.x = nx + (a.x - cur.nx) * sx;
        a.y = ny + (a.y - cur.ny) * sy;
        if (Math.abs(sy - 1) > 0.015) a.size = clamp(Math.round((a.size || 14) * sy * 2) / 2, 4, 300);
        if (a.boxW) a.boxW *= sx;
      } else if (a.type === 'path' && a.nodes) {
        a.nodes = transformNodesBox(a.nodes, fromBox, toBox);
      } else if (a.type === 'pen' && a.pts) {
        a.pts = a.pts.map(([px, py]) => [nx + (px - cur.nx) * sx, ny + (py - cur.ny) * sy]);
      } else if (a.type === 'arrow' || a.type === 'line') {
        a.x1 = nx + (a.x1 - cur.nx) * sx; a.y1 = ny + (a.y1 - cur.ny) * sy;
        a.x2 = nx + (a.x2 - cur.nx) * sx; a.y2 = ny + (a.y2 - cur.ny) * sy;
      } else {
        a.x = nx + (a.x - cur.nx) * sx;
        a.y = ny + (a.y - cur.ny) * sy;
        a.w = (a.w || 0.05) * sx;
        a.h = (a.h || 0.05) * sy;
      }
    }
    drawAnnotationsForPage(state.selectedPageIdx);
    updateDimensionsUI();
  }

  // ==========================================================================
  // NATIVE PDF OBJECT-LEVEL EDITOR ENGINE (TEXT / IMAGES / VECTOR NODES!)
  // ==========================================================================
  function computeNodesBox(nodes) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const nd of (nodes || [])) {
      if (nd.cmd === 'Z') continue;
      if (nd.x < minX) minX = nd.x;
      if (nd.y < minY) minY = nd.y;
      if (nd.x > maxX) maxX = nd.x;
      if (nd.y > maxY) maxY = nd.y;
      if (nd.cmd === 'C') {
        minX = Math.min(minX, nd.c1x, nd.c2x);
        minY = Math.min(minY, nd.c1y, nd.c2y);
        maxX = Math.max(maxX, nd.c1x, nd.c2x);
        maxY = Math.max(maxY, nd.c1y, nd.c2y);
      }
    }
    if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 0.01, h: 0.01 };
    return { x: minX, y: minY, w: Math.max(0.002, maxX - minX), h: Math.max(0.002, maxY - minY) };
  }

  function translateNodes(nodes, dx, dy) {
    return (nodes || []).map((nd) => {
      if (nd.cmd === 'Z') return { cmd: 'Z' };
      if (nd.cmd === 'C') {
        return { cmd: 'C', x: nd.x + dx, y: nd.y + dy, c1x: nd.c1x + dx, c1y: nd.c1y + dy, c2x: nd.c2x + dx, c2y: nd.c2y + dy };
      }
      return { cmd: nd.cmd, x: nd.x + dx, y: nd.y + dy };
    });
  }

  function transformNodesBox(nodes, fromBox, toBox) {
    const sx = fromBox.w > 1e-5 ? toBox.w / fromBox.w : 1;
    const sy = fromBox.h > 1e-5 ? toBox.h / fromBox.h : 1;
    return (nodes || []).map((nd) => {
      if (nd.cmd === 'Z') return { cmd: 'Z' };
      const tx = (v) => toBox.x + (v - fromBox.x) * sx;
      const ty = (v) => toBox.y + (v - fromBox.y) * sy;
      if (nd.cmd === 'C') {
        return { cmd: 'C', x: tx(nd.x), y: ty(nd.y), c1x: tx(nd.c1x), c1y: ty(nd.c1y), c2x: tx(nd.c2x), c2y: ty(nd.c2y) };
      }
      return { cmd: nd.cmd, x: tx(nd.x), y: ty(nd.y) };
    });
  }

  function rotateNodesAroundCenter(nodes, box, deg, baseW, baseH) {
    const rad = (deg * Math.PI) / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const cx = (box.x + box.w / 2) * baseW;
    const cy = (box.y + box.h / 2) * baseH;
    const rotPt = (nx, ny) => {
      const dx = nx * baseW - cx, dy = ny * baseH - cy;
      return [(cx + dx * cos - dy * sin) / baseW, (cy + dx * sin + dy * cos) / baseH];
    };
    return (nodes || []).map((nd) => {
      if (nd.cmd === 'Z') return { cmd: 'Z' };
      const [rx, ry] = rotPt(nd.x, nd.y);
      if (nd.cmd === 'C') {
        const [rc1x, rc1y] = rotPt(nd.c1x, nd.c1y);
        const [rc2x, rc2y] = rotPt(nd.c2x, nd.c2y);
        return { cmd: 'C', x: rx, y: ry, c1x: rc1x, c1y: rc1y, c2x: rc2x, c2y: rc2y };
      }
      return { cmd: nd.cmd, x: rx, y: ry };
    });
  }

  function shapeAnnoToPathNodes(a) {
    if (a.type === 'line' || a.type === 'arrow') {
      return [{ cmd: 'M', x: a.x1, y: a.y1 }, { cmd: 'L', x: a.x2, y: a.y2 }];
    }
    if (a.type === 'pen' && a.pts && a.pts.length >= 2) {
      return (ST && ST.freehandPointsToBezierNodes) ? ST.freehandPointsToBezierNodes(a.pts, 0.0022) : a.pts.map((p, i) => ({ cmd: i === 0 ? 'M' : 'L', x: p[0], y: p[1] }));
    }
    const x = Math.min(a.x, a.x + a.w), y = Math.min(a.y, a.y + a.h);
    const w = Math.max(0.004, Math.abs(a.w)), h = Math.max(0.004, Math.abs(a.h));
    if (a.type === 'rect' && a.cornerRadius && a.cornerRadius > 0.005 && ST && ST.makeRoundedRectNodes) {
      return ST.makeRoundedRectNodes(x, y, w, h, a.cornerRadius);
    }
    if (a.type === 'ellipse') {
      const cx = x + w / 2, cy = y + h / 2, rx = w / 2, ry = h / 2;
      const kx = rx * 0.55228475, ky = ry * 0.55228475;
      return [
        { cmd: 'M', x: cx, y: y },
        { cmd: 'C', c1x: cx + kx, c1y: y, c2x: x + w, c2y: cy - ky, x: x + w, y: cy },
        { cmd: 'C', c1x: x + w, c1y: cy + ky, c2x: cx + kx, c2y: y + h, x: cx, y: y + h },
        { cmd: 'C', c1x: cx - kx, c1y: y + h, c2x: x, c2y: cy + ky, x: x, y: cy },
        { cmd: 'C', c1x: x, c1y: cy - ky, c2x: cx - kx, c2y: y, x: cx, y: y },
        { cmd: 'Z' }
      ];
    }
    return [
      { cmd: 'M', x, y },
      { cmd: 'L', x: x + w, y },
      { cmd: 'L', x: x + w, y: y + h },
      { cmd: 'L', x, y: y + h },
      { cmd: 'Z' }
    ];
  }

  async function ensurePageObjectsScanned(pageIdx) {
    if (!PE || !state.originalPdfBytes || !state.pdfDoc || state.pdfIsEncrypted || pageIdx < 0 || pageIdx >= state.pageCount) return null;
    if (state.pageObjects[pageIdx]) return state.pageObjects[pageIdx];
    if (state.pageScanPromises[pageIdx]) return state.pageScanPromises[pageIdx];
    const p = (async () => {
      try {
        const page = await state.pdfDoc.getPage(pageIdx + 1);
        const vp1 = getEffectiveViewport(page, pageIdx + 1, 1);
        const tc = await page.getTextContent();
        const res = await PE.scanPageObjects(state.originalPdfBytes, pageIdx, getPageExtraRot(pageIdx), tc, vp1);
        state.pageObjects[pageIdx] = res;
        if (state.editMode) drawAnnotationsForPage(pageIdx);
        return res;
      } catch (err) {
        console.warn('Native page object scan failed:', err);
        return null;
      } finally {
        delete state.pageScanPromises[pageIdx];
      }
    })();
    state.pageScanPromises[pageIdx] = p;
    return p;
  }

  function getEffectiveNativeTexts(pageIdx) {
    const objs = state.pageObjects[pageIdx];
    if (!objs || !objs.texts) return [];
    const mut = state.pdfMutations[pageIdx];
    const promoted = new Set((mut && mut.promotedTextIds) || []);
    return objs.texts.filter((t) => !promoted.has(t.id));
  }

  function isNativeLocked(pageIdx, id) {
    const s = state.lockedNativeIds[pageIdx];
    return !!(s && s.has(id));
  }

  function getEffectiveNativeImages(pageIdx) {
    const objs = state.pageObjects[pageIdx];
    if (!objs || !objs.images) return [];
    const edits = (state.pdfMutations[pageIdx] && state.pdfMutations[pageIdx].imageEdits) || {};
    const out = [];
    for (const img of objs.images) {
      const ed = edits[img.id];
      if (ed && (ed.deleted || ed.replaced)) continue;
      const baseBox = (ed && ed.newBox) ? { ...ed.newBox } : { x: img.x, y: img.y, w: img.w, h: img.h };
      const cn = ed && ed.cropNorm ? { ...ed.cropNorm } : null;
      const visBox = cn
        ? { x: baseBox.x + cn.x * baseBox.w, y: baseBox.y + cn.y * baseBox.h, w: cn.w * baseBox.w, h: cn.h * baseBox.h }
        : baseBox;
      out.push({
        ...img,
        fullBox: baseBox,
        curBox: visBox,
        cropNorm: cn,
        clipShape: (ed && ed.clipShape) || 'rect',
        rot: (ed && ed.rot) || 0,
        flipH: !!(ed && ed.flipH),
        flipV: !!(ed && ed.flipV),
        locked: isNativeLocked(pageIdx, img.id)
      });
    }
    return out;
  }

  function getEffectiveNativePaths(pageIdx) {
    const objs = state.pageObjects[pageIdx];
    if (!objs || !objs.paths) return [];
    const edits = (state.pdfMutations[pageIdx] && state.pdfMutations[pageIdx].pathEdits) || {};
    const out = [];
    for (const p of objs.paths) {
      const ed = edits[p.id];
      if (ed && ed.deleted) continue;
      const nodes = (ed && ed.nodes) ? ed.nodes : p.nodes;
      out.push({
        ...p,
        nodes,
        fillHex: (ed && ed.fillHex) || p.fillHex,
        strokeHex: (ed && ed.strokeHex) || p.strokeHex,
        lineWidthPt: (ed && ed.lineWidthPt) || p.lineWidthPt,
        strokeDash: (ed && ed.strokeDash) || 'solid',
        hasFill: (ed && ed.hasFill !== undefined) ? ed.hasFill : p.hasFill,
        hasStroke: (ed && ed.hasStroke !== undefined) ? ed.hasStroke : p.hasStroke,
        rot: (ed && ed.rot) || 0,
        locked: isNativeLocked(pageIdx, p.id),
        curBox: computeNodesBox(nodes)
      });
    }
    return out;
  }

  function flipNodes(nodes, box, axis) {
    if (!nodes || !box) return nodes;
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    const fx = (v) => axis === 'h' ? (cx * 2 - v) : v;
    const fy = (v) => axis === 'v' ? (cy * 2 - v) : v;
    return nodes.map((nd) => {
      if (nd.cmd === 'Z') return { cmd: 'Z' };
      if (nd.cmd === 'C') {
        return { cmd: 'C', x: fx(nd.x), y: fy(nd.y), c1x: fx(nd.c1x), c1y: fy(nd.c1y), c2x: fx(nd.c2x), c2y: fy(nd.c2y) };
      }
      return { cmd: nd.cmd, x: fx(nd.x), y: fy(nd.y) };
    });
  }

  function nativePathToOverlayAnno(p, offsetX = 0, offsetY = 0) {
    return {
      id: uid(),
      type: 'path',
      nodes: translateNodes(p.nodes, offsetX, offsetY),
      color: (p.hasFill ? p.fillHex : p.strokeHex) || '#000000',
      fillColor: p.hasFill ? (p.fillHex || '#000000') : null,
      strokeColor: p.hasStroke ? (p.strokeHex || '#000000') : null,
      filled: !!p.hasFill,
      evenOdd: !!(p.paintOp && p.paintOp.endsWith('*')),
      stroke: p.lineWidthPt || 1,
      opacity: 100,
      rot: 0
    };
  }

  function getSelectedNativeObjects() {
    const refs = (state.selectedNativeObjs && state.selectedNativeObjs.length)
      ? state.selectedNativeObjs
      : (state.selectedNativeObj ? [state.selectedNativeObj] : []);
    if (!refs.length) return [];
    const out = [];
    for (const sn of refs) {
      if (!sn) continue;
      if (sn.kind === 'pdf-image') {
        const img = getEffectiveNativeImages(sn.pageIdx).find((x) => x.id === sn.id);
        if (!img) continue;
        const pv = (state.nativeDragPreviews && state.nativeDragPreviews.get(img.id))
          || (state.nativeDragPreview && state.nativeDragPreview.id === img.id && state.nativeDragPreview.kind === 'pdf-image' ? state.nativeDragPreview : null);
        out.push(pv ? { ...img, curBox: pv.box, rot: pv.rot } : img);
      } else if (sn.kind === 'pdf-path') {
        const p = getEffectiveNativePaths(sn.pageIdx).find((x) => x.id === sn.id);
        if (!p) continue;
        const pv = (state.nativeDragPreviews && state.nativeDragPreviews.get(p.id))
          || (state.nativeDragPreview && state.nativeDragPreview.id === p.id && state.nativeDragPreview.kind === 'pdf-path' ? state.nativeDragPreview : null);
        out.push(pv ? { ...p, nodes: pv.nodes, curBox: computeNodesBox(pv.nodes), rot: pv.rot ?? p.rot } : p);
      }
    }
    return out;
  }

  function getSelectedNativeObject() {
    const list = getSelectedNativeObjects();
    return list.length ? list[0] : null;
  }

  function distToSegmentSq(px, py, x1, y1, x2, y2) {
    const vx = x2 - x1, vy = y2 - y1;
    const l2 = vx * vx + vy * vy;
    if (l2 < 1e-10) return (px - x1) * (px - x1) + (py - y1) * (py - y1);
    const t = clamp(((px - x1) * vx + (py - y1) * vy) / l2, 0, 1);
    const cx = x1 + t * vx, cy = y1 + t * vy;
    return (px - cx) * (px - cx) + (py - cy) * (py - cy);
  }

  function hitTestNativeText(pageIdx, nx, ny) {
    const texts = getEffectiveNativeTexts(pageIdx);
    const padX = 0.005, padY = 0.004;
    let best = null, bestArea = Infinity;
    for (const t of texts) {
      if (nx >= t.x - padX && nx <= t.x + t.w + padX && ny >= t.y - padY && ny <= t.y + t.h + padY) {
        const area = t.w * t.h;
        if (area < bestArea) { bestArea = area; best = t; }
      }
    }
    return best;
  }

  function hitTestNativeImage(pageIdx, nx, ny) {
    const imgs = getEffectiveNativeImages(pageIdx);
    for (let i = imgs.length - 1; i >= 0; i--) {
      const im = imgs[i];
      if (im.locked) continue;
      const b = im.curBox;
      if (nx >= b.x - 0.003 && nx <= b.x + b.w + 0.003 && ny >= b.y - 0.003 && ny <= b.y + b.h + 0.003) return im;
    }
    return null;
  }

  function hitTestNativePath(pageIdx, nx, ny) {
    const paths = getEffectiveNativePaths(pageIdx);
    const view = state.pageViews[pageIdx];
    const sw = (view && view.stageW) || 900;
    const sh = (view && view.stageH) || 900;
    const candidates = [];
    for (const p of paths) {
      if (p.locked) continue;
      const b = p.curBox;
      const isThin = !p.hasFill || (b.w * sw < 10) || (b.h * sh < 10);
      const padPx = isThin ? 4.5 : 2.0;
      const padX = Math.max(0.0018, padPx / sw);
      const padY = Math.max(0.0018, padPx / sh);
      const pad = Math.max(padX, padY);
      if (nx < b.x - padX || nx > b.x + b.w + padX || ny < b.y - padY || ny > b.y + b.h + padY) continue;
      // For open/stroke-only shapes, check proximity to segments so big empty stroked frames don't swallow clicks inside them!
      if (!p.hasFill && p.nodes && p.nodes.length >= 2) {
        let near = false;
        let prev = null;
        for (const nd of p.nodes) {
          if (nd.cmd === 'Z') continue;
          if (prev && nd.cmd !== 'M') {
            if (distToSegmentSq(nx, ny, prev.x, prev.y, nd.x, nd.y) <= pad * pad * 2.4) { near = true; break; }
            if (nd.cmd === 'C') {
              const mx = 0.125 * prev.x + 0.375 * nd.c1x + 0.375 * nd.c2x + 0.125 * nd.x;
              const my = 0.125 * prev.y + 0.375 * nd.c1y + 0.375 * nd.c2y + 0.125 * nd.y;
              if (distToSegmentSq(nx, ny, prev.x, prev.y, mx, my) <= pad * pad * 2.6 ||
                  distToSegmentSq(nx, ny, mx, my, nd.x, nd.y) <= pad * pad * 2.6) { near = true; break; }
            }
          }
          prev = nd;
        }
        if (!near) continue;
      }
      candidates.push(p);
    }
    if (!candidates.length) return null;
    // Smallest area wins (so clicking a logo/word inside a black card picks it cleanly instead of the background rect!)
    candidates.sort((a, b) => (a.curBox.w * a.curBox.h) - (b.curBox.w * b.curBox.h));
    return candidates[0];
  }

  async function getCurrentMutatedBytes() {
    if (PE && state.originalPdfBytes && PE.hasAnyMutations(state.pdfMutations)) {
      return await PE.applyMutationsToPdfBytes(state.originalPdfBytes, state.pdfMutations, state.pageRotations);
    }
    return state.pdfBytes || state.originalPdfBytes;
  }

  // Atomic zero-flash PDF content stream rebuild + single-page canvas swap!
  async function rebuildMutatedPdfAndRerenderPage(pageIdx) {
    if (!PE || !state.originalPdfBytes) return;
    const seq = ++state.mutationRebuildSeq;
    try {
      const hasMut = PE.hasAnyMutations(state.pdfMutations);
      const newBytes = hasMut
        ? await PE.applyMutationsToPdfBytes(state.originalPdfBytes, state.pdfMutations, state.pageRotations)
        : state.originalPdfBytes;
      if (seq !== state.mutationRebuildSeq) return;

      const newDoc = await window.pdfjsLib.getDocument({ isEvalSupported: false, data: newBytes.slice() }).promise;
      if (seq !== state.mutationRebuildSeq) {
        try { newDoc.destroy(); } catch (_) {}
        return;
      }

      const view = state.pageViews[pageIdx];
      if (view && view.pdfCanvas && view.pdfCanvas.width > 0) {
        const page = await newDoc.getPage(pageIdx + 1);
        const dpr = Math.min(window.devicePixelRatio || 1, 2.0);
        const renderVp = getEffectiveViewport(page, pageIdx + 1, state.zoom * dpr);
        // Render offscreen first, then blit atomically -> ZERO white/black flicker!
        const tmpCv = document.createElement('canvas');
        tmpCv.width = Math.round(renderVp.width);
        tmpCv.height = Math.round(renderVp.height);
        const tctx = tmpCv.getContext('2d', { alpha: false });
        tctx.fillStyle = '#FFFFFF';
        tctx.fillRect(0, 0, tmpCv.width, tmpCv.height);
        await page.render({ canvasContext: tctx, viewport: renderVp }).promise;
        if (seq !== state.mutationRebuildSeq) {
          tmpCv.width = 0; tmpCv.height = 0;
          try { newDoc.destroy(); } catch (_) {}
          return;
        }
        if (view.pdfCanvas.width !== tmpCv.width || view.pdfCanvas.height !== tmpCv.height) {
          view.pdfCanvas.width = tmpCv.width;
          view.pdfCanvas.height = tmpCv.height;
        }
        view.pdfCanvas.getContext('2d', { alpha: false }).drawImage(tmpCv, 0, 0);
        tmpCv.width = 0; tmpCv.height = 0;
      }

      const oldDoc = state.pdfDoc;
      state.pdfDoc = newDoc;
      state.pdfBytes = newBytes;
      state.searchIndexCache.delete(pageIdx + 1);
      if (oldDoc && oldDoc !== newDoc) {
        setTimeout(() => { try { oldDoc.destroy(); } catch (_) {} }, 120);
      }

      const thumbCv = el.thumbList.querySelector(`.thumb-item[data-page="${pageIdx + 1}"] canvas`);
      if (thumbCv) renderThumbCanvas(pageIdx + 1, thumbCv);
      drawAnnotationsForPage(pageIdx);
    } catch (err) {
      console.error('Native PDF mutation rerender error:', err);
    }
  }

  // Promote existing native PDF text to an editable overlay with ZERO white cover box!
  async function promoteNativeTextToEditable(pageIdx, txtObj, openEditorImmediately) {
    const view = state.pageViews[pageIdx];
    if (!view || !txtObj) return null;
    pushUndo(pageIdx);
    const mut = getPageMutation(pageIdx);
    if (!mut.promotedTextIds.includes(txtObj.id)) mut.promotedTextIds.push(txtObj.id);

    const hasStreamOps = !!(txtObj.ops && txtObj.ops.length > 0);
    let fgColor = txtObj.colorHex;
    let fallbackBg = null;
    let fallbackCover = null;
    if (!fgColor || !hasStreamOps) {
      const sampled = sampleTextColors(view, txtObj.x, txtObj.y, txtObj.w, txtObj.h);
      if (!fgColor) fgColor = sampled.fg;
      if (!hasStreamOps) {
        // Fallback ONLY if text came from an unparseable stream (e.g. XObject glyph image)
        const padX = 0.003, padY = txtObj.h * 0.08;
        fallbackBg = sampled.bg;
        fallbackCover = {
          x: Math.max(0, txtObj.x - padX), y: Math.max(0, txtObj.y - padY),
          w: Math.min(1 - Math.max(0, txtObj.x - padX), txtObj.w + padX * 2),
          h: txtObj.h + padY * 2
        };
      }
    }
    if (hasStreamOps) {
      for (const op of txtObj.ops) mut.suppressedOps.push(op);
    }

    const sizePt = clamp(Math.round((txtObj.fontSizePt || 12) * 10) / 10, 5, 300);
    const item = {
      id: uid(),
      type: 'text',
      x: txtObj.x,
      y: txtObj.y,
      text: txtObj.text,
      color: fgColor || '#000000',
      size: sizePt,
      bold: !!txtObj.bold,
      italic: !!txtObj.italic,
      underline: false,
      strike: false,
      uppercase: false,
      align: 'left',
      lineHeight: 1.24,
      letterSpacing: 0,
      shadow: false,
      textStrokeColor: null,
      textStrokePt: 0,
      font: txtObj.family || 'sans',
      bg: fallbackBg,          // NULL when native stream suppression succeeded -> ZERO white box!!
      coverBox: fallbackCover, // NULL when native stream suppression succeeded -> stripes stay 100% intact!!
      opacity: 100,
      rot: txtObj.angleDeg || 0,
      fromNativeTextId: txtObj.id
    };
    getPageAnnos(pageIdx).push(item);
    state.selectedNativeObj = null;
    state.activePointTarget = null;
    state.selectedPageIdx = pageIdx;
    state.selectedIds = [item.id];
    syncColorControlsUI(item.color);
    state.fontFamily = item.font;
    state.textBold = item.bold;
    state.textItalic = item.italic;
    state.textUnderline = false;
    state.textStrike = false;
    state.textUppercase = false;
    state.textAlign = 'left';
    state.textLineHeight = 1.24;
    state.textLetterSpacing = 0;
    state.textShadow = false;
    state.textStrokeColor = null;
    state.textStrokePt = 0;
    state.textBg = !!item.bg;
    syncTypographyToolbarUI(item);

    // Trigger lossless PDF content-stream removal so original glyphs vanish cleanly underneath!
    if (hasStreamOps) {
      await rebuildMutatedPdfAndRerenderPage(pageIdx);
    }
    drawAnnotationsForPage(pageIdx);
    updateDimensionsUI();

    if (openEditorImmediately) {
      openInlineEditor({
        pageIdx, existingId: item.id, initialText: item.text,
        x: item.x, y: item.y, size: item.size, color: item.color,
        bold: item.bold, italic: item.italic, underline: false, strike: false, uppercase: false,
        align: 'left', lineHeight: 1.24, letterSpacing: 0, shadow: false, textStrokeColor: null, textStrokePt: 0,
        font: item.font, bg: item.bg, coverBox: item.coverBox, rot: item.rot
      });
    }
    return item;
  }

  // ==========================================================================
  // PREPRESS & PREFLIGHT PIPELINE (FAST + NON-BLOCKING DEEP SCAN + UI)
  // ==========================================================================
  async function runPrepressScan(bytes) {
    if (!PP || !bytes) return;
    const scanId = ++state.prepressScanId;
    state.prepress = null;
    state.prepressScanning = true;
    el.prepressDot.className = 'status-dot';
    el.badgePrepress.hidden = true;
    el.footerPrepressPill.hidden = true;

    try {
      // Phase 1: Instant Page Boxes, OutputIntents & Total Dimensions (< 15 ms)
      const quick = await PP.analyzeQuick(bytes);
      if (scanId !== state.prepressScanId || !quick) return;
      state.prepress = quick;
      updateFooterSummary();
      updateDimensionsUI();
      updatePageBadges();
      updateThumbnailDims();
      if (!el.prepressRail.hidden) renderPrepressPanels();

      // Phase 2: Deep Content Stream & Resource Audit (non-blocking yield!)
      await new Promise((r) => setTimeout(r, 60));
      if (scanId !== state.prepressScanId) return;
      const full = await PP.analyzeDeep(bytes, quick);
      if (scanId !== state.prepressScanId || !full) return;
      state.prepress = full;
      state.prepressScanning = false;

      updatePrepressBadges();
      updateFooterSummary();
      updateDimensionsUI();
      if (!el.prepressRail.hidden) renderPrepressPanels();
      redrawVisibleAnnotations();
    } catch (err) {
      console.warn('Prepress scan skipped:', err);
      state.prepressScanning = false;
    }
  }

  function updatePrepressBadges() {
    const pp = state.prepress;
    if (!pp || !pp.scanned) return;

    el.prepressDot.className = 'status-dot ' + pp.verdict;
    el.cntOvRgb.textContent = String(pp.rgbObjects.length);
    el.cntOvDpi.textContent = String(pp.lowDpiAll.length);

    if (pp.rgbObjects.length > 0) {
      el.badgePrepress.textContent = `${pp.rgbObjects.length} RGB`;
      el.badgePrepress.className = 'inline-pill-badge';
      el.badgePrepress.hidden = false;
    } else if (pp.lowDpiAll.length > 0) {
      el.badgePrepress.textContent = `${pp.lowDpiAll.length} DPI`;
      el.badgePrepress.className = 'inline-pill-badge warn';
      el.badgePrepress.hidden = false;
    } else if (pp.errorCount > 0) {
      el.badgePrepress.textContent = `${pp.errorCount} !`;
      el.badgePrepress.className = 'inline-pill-badge';
      el.badgePrepress.hidden = false;
    } else {
      el.badgePrepress.textContent = pp.colorModeSummary || 'CMYK';
      el.badgePrepress.className = 'inline-pill-badge ok';
      el.badgePrepress.hidden = false;
    }

    // Footer Prepress Pill
    const parts = [pp.colorModeSummary];
    if (pp.outputIntents && pp.outputIntents.length) parts.push(pp.outputIntents[0].display.slice(0, 22));
    if (pp.rgbObjects.length) parts.push(`${pp.rgbObjects.length} RGB!`);
    if (pp.lowDpiAll.length) parts.push(`${pp.lowDpiAll.length} <300 DPI`);
    else if (pp.images.length) parts.push(`${Math.min(...pp.images.map((i) => i.minDpi))}+ DPI`);
    el.footerPrepressPill.textContent = parts.join(' · ');
    el.footerPrepressPill.className = 'footer-pill ' + pp.verdict;
    el.footerPrepressPill.hidden = false;
  }

  function setPrepressTab(tabName) {
    state.prepressTab = tabName;
    el.ppTabs.querySelectorAll('.pp-tab').forEach((t) => {
      const act = t.dataset.pptab === tabName;
      t.classList.toggle('active', act);
      t.setAttribute('aria-selected', String(act));
    });
    el.ppPanelSummary.hidden = tabName !== 'summary';
    el.ppPanelColors.hidden = tabName !== 'colors';
    el.ppPanelImages.hidden = tabName !== 'images';
    el.ppPanelBoxes.hidden = tabName !== 'boxes';
  }

  function openPrepressRail(tabName) {
    el.commentsRail.hidden = true;
    el.prepressRail.hidden = false;
    el.btnTogglePrepress.classList.add('active');
    el.btnTogglePrepress.setAttribute('aria-pressed', 'true');
    if (tabName) setPrepressTab(tabName);
    renderPrepressPanels();
    if (state.fitWidth) setTimeout(() => rescaleAllPagesForZoom(computeAutoFitZoom(state.pageBaseW, state.pageBaseH)), 60);
  }

  function closePrepressRail() {
    el.prepressRail.hidden = true;
    el.btnTogglePrepress.classList.remove('active');
    el.btnTogglePrepress.setAttribute('aria-pressed', 'false');
    if (state.fitWidth) setTimeout(() => rescaleAllPagesForZoom(computeAutoFitZoom(state.pageBaseW, state.pageBaseH)), 60);
  }

  function mkEl(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function jumpToPrepressBox(pageNum, normBox, overlayKind, label) {
    if (overlayKind === 'rgb' && !state.showRgbOverlay) toggleRgbOverlay(true);
    if (overlayKind === 'dpi' && !state.showLowDpiOverlay) toggleLowDpiOverlay(true);

    const view = state.pageViews[pageNum - 1];
    if (!view) return;
    state.currentPage = pageNum;
    el.inpPageNum.value = String(pageNum);
    highlightActiveThumb(pageNum);

    const targetY = getStageTopInDesk(view) + (normBox ? (normBox.y + normBox.h / 2) * view.stageH : 0);
    state.scrollSyncLock = true;
    el.deskViewport.scrollTo({ top: Math.max(0, targetY - el.deskViewport.clientHeight * 0.45), behavior: 'smooth' });
    ensurePageRendered(pageNum).then(() => {
      state.focusFlash = { page: pageNum, normBox, label: label || '', until: performance.now() + 2000 };
      const pulse = () => {
        if (!state.focusFlash || performance.now() > state.focusFlash.until) {
          state.focusFlash = null;
          drawAnnotationsForPage(pageNum - 1);
          return;
        }
        drawAnnotationsForPage(pageNum - 1);
        requestAnimationFrame(pulse);
      };
      pulse();
    });
    setTimeout(() => { state.scrollSyncLock = false; }, 420);
  }

  function renderPrepressPanels() {
    const pp = state.prepress;
    if (!pp || !pp.scanned) {
      el.ppVerdict.className = 'pp-verdict loading';
      el.ppVerdict.innerHTML = '<span class="pp-verdict-title">Ανάλυση προεκτύπωσης…</span><span class="pp-verdict-sub">Σάρωση CMYK / RGB / Spot / DPI…</span>';
      return;
    }

    // Quiet Ariakit Verdict Header (no shouting neon boxes)
    el.ppVerdict.className = 'pp-verdict ' + pp.verdict;
    el.ppVerdict.innerHTML = '';
    const vTitle = pp.verdict === 'ok'
      ? 'Έτοιμο για εκτύπωση'
      : (pp.verdict === 'warn' ? `${pp.warnCount} επισημάνσεις προεκτύπωσης` : `${pp.errorCount} ${pp.errorCount === 1 ? 'πρόβλημα εκτύπωσης' : 'προβλήματα εκτύπωσης'}`);
    const iccTxt = pp.outputIntents.length ? pp.outputIntents[0].display : 'Χωρίς OutputIntent';
    const vRow = mkEl('div', 'pp-verdict-row');
    vRow.appendChild(mkEl('span', 'pp-verdict-dot'));
    vRow.appendChild(mkEl('span', 'pp-verdict-title', vTitle));
    el.ppVerdict.appendChild(vRow);
    el.ppVerdict.appendChild(mkEl('span', 'pp-verdict-sub', `PDF ${pp.pdfVersion}${pp.pdfx ? ' · ' + pp.pdfx : ''} · ${pp.colorModeSummary} · ${iccTxt}`));

    // TAB 1: SUMMARY / PREFLIGHT CHECKLIST
    el.ppPanelSummary.innerHTML = '';
    for (const chk of pp.checks) {
      const row = mkEl('div', 'pp-check');
      const ic = mkEl('span', 'pp-check-ic ' + chk.severity, chk.severity === 'ok' ? '✓' : (chk.severity === 'error' ? '!' : (chk.severity === 'warn' ? '⚠' : 'i')));
      const body = mkEl('div', 'pp-check-body');
      body.appendChild(mkEl('div', 'pp-check-title', chk.title));
      body.appendChild(mkEl('div', 'pp-check-desc', chk.desc));
      row.appendChild(ic);
      row.appendChild(body);
      row.addEventListener('click', () => {
        if (chk.id === 'rgb') { setPrepressTab('colors'); if (pp.rgbObjects.length) toggleRgbOverlay(true); }
        else if (chk.id === 'dpi') { setPrepressTab('images'); if (pp.lowDpiAll.length) toggleLowDpiOverlay(true); }
        else if (chk.id === 'fonts' || chk.id === 'bleed') { setPrepressTab('boxes'); if (chk.id === 'bleed') toggleTrimBleedOverlay(true); }
      });
      el.ppPanelSummary.appendChild(row);
    }

    // TAB 2: RGB FINDER, PROFILES, COLOR SPACES & SPOT/PANTONE INKS
    el.ppPanelColors.innerHTML = '';

    // Output Intent / ICC Profile Card
    el.ppPanelColors.appendChild(mkEl('div', 'pp-sec-title', 'Χρωματικό Προφίλ (OutputIntent / ICC)'));
    const profCard = mkEl('div', 'pp-card');
    if (pp.outputIntents.length) {
      for (const oi of pp.outputIntents) {
        profCard.appendChild(mkEl('div', 'pp-item-title', oi.display));
        profCard.appendChild(mkEl('div', 'pp-item-sub', [oi.subtype, oi.condId, oi.iccSpace].filter(Boolean).join(' · ') || 'PDF OutputIntent'));
      }
    } else {
      profCard.appendChild(mkEl('div', 'pp-item-title', 'Δεν έχει οριστεί OutputIntent ICC'));
      profCard.appendChild(mkEl('div', 'pp-item-sub', 'Χρησιμοποιούνται οι χρωματικοί χώροι των αντικειμένων'));
    }
    el.ppPanelColors.appendChild(profCard);

    // Color Spaces Used
    el.ppPanelColors.appendChild(mkEl('div', 'pp-sec-title', 'Χρωματικοί Χώροι στο Αρχείο'));
    const csPills = mkEl('div', 'pp-pills');
    if (pp.colorSpaces.length) {
      for (const cs of pp.colorSpaces) {
        const cls = cs.isRgb ? 'pp-pill rgb' : (cs.kind === 'cmyk' ? 'pp-pill cmyk' : (cs.kind === 'spot' ? 'pp-pill spot' : 'pp-pill'));
        csPills.appendChild(mkEl('span', cls, `${cs.label} (${cs.count})`));
      }
    } else {
      csPills.appendChild(mkEl('span', 'pp-pill', 'Κανένα ενεργό χρώμα'));
    }
    el.ppPanelColors.appendChild(csPills);

    // Spot / Pantone / DieLine Inks
    if (pp.spots.length) {
      el.ppPanelColors.appendChild(mkEl('div', 'pp-sec-title', `Spot / Pantone / Κοπτικά (${pp.spots.length})`));
      for (const sp of pp.spots) {
        const row = mkEl('div', 'pp-item-row');
        const sw = mkEl('span', 'pp-swatch');
        sw.style.background = sp.isDieLine ? '#EC008C' : '#FC961F';
        const main = mkEl('div', 'pp-item-main');
        main.appendChild(mkEl('div', 'pp-item-title', sp.name));
        main.appendChild(mkEl('div', 'pp-item-sub', `${sp.isDieLine ? 'Κοπτικό / Ειδικό μελάνι' : 'Spot / Pantone'} · Σελ. ${sp.pages.join(', ') || '—'}`));
        row.appendChild(sw);
        row.appendChild(main);
        row.appendChild(mkEl('span', 'pp-badge ok', sp.isDieLine ? 'DIE/SPOT' : 'SPOT'));
        if (sp.pages.length) row.addEventListener('click', () => goToPage(sp.pages[0], true));
        el.ppPanelColors.appendChild(row);
      }
    }

    // RGB OBJECT FINDER LIST!
    const rgbHead = mkEl('div', 'pp-sec-title');
    rgbHead.appendChild(mkEl('span', '', `Εντοπισμός RGB (${pp.rgbObjects.length})`));
    if (pp.rgbObjects.length > 0) {
      const btnShowAllRgb = mkEl('button', 'text-btn xs', state.showRgbOverlay ? 'Απόκρυψη' : 'Εμφάνιση όλων');
      btnShowAllRgb.style.color = 'var(--danger)';
      btnShowAllRgb.addEventListener('click', () => toggleRgbOverlay(!state.showRgbOverlay));
      rgbHead.appendChild(btnShowAllRgb);
    }
    el.ppPanelColors.appendChild(rgbHead);

    if (!pp.rgbObjects.length) {
      const okBox = mkEl('div', 'pp-card');
      okBox.appendChild(mkEl('div', 'pp-item-title', '✓ 0 RGB αντικείμενα'));
      okBox.appendChild(mkEl('div', 'pp-item-sub', 'Δεν εντοπίστηκαν RGB εικόνες, διανύσματα ή κείμενα.'));
      el.ppPanelColors.appendChild(okBox);
    } else {
      pp.rgbObjects.forEach((obj, idx) => {
        const row = mkEl('div', 'pp-item-row');
        const sw = mkEl('span', 'pp-swatch');
        sw.style.background = obj.hex || '#F92672';
        const main = mkEl('div', 'pp-item-main');
        main.appendChild(mkEl('div', 'pp-item-title', `#${idx + 1} ${obj.kindLabel} · Σελ. ${obj.page}`));
        main.appendChild(mkEl('div', 'pp-item-sub', `${obj.detail} · ${fmtDim(obj.wMm * PP.MM_TO_PT)}×${fmtDim(obj.hMm * PP.MM_TO_PT)} ${state.unit}`));
        row.appendChild(sw);
        row.appendChild(main);
        row.appendChild(mkEl('span', 'pp-badge crit', 'RGB'));
        row.addEventListener('click', () => jumpToPrepressBox(obj.page, obj.normBox, 'rgb', `RGB #${idx + 1}`));
        el.ppPanelColors.appendChild(row);
      });
    }

    // TAB 3: IMAGES & EFFECTIVE DPI
    el.ppPanelImages.innerHTML = '';
    el.ppPanelImages.appendChild(mkEl('div', 'pp-sec-title', `Εικόνες & Πραγματικό DPI (${pp.images.length})`));
    if (!pp.images.length) {
      const card = mkEl('div', 'pp-card');
      card.appendChild(mkEl('div', 'pp-item-title', 'Καμία raster εικόνα'));
      card.appendChild(mkEl('div', 'pp-item-sub', 'Το έγγραφο περιέχει μόνο διανυσματικά γραφικά / κείμενο.'));
      el.ppPanelImages.appendChild(card);
    } else {
      const sorted = pp.images.slice().sort((a, b) => a.minDpi - b.minDpi);
      for (const im of sorted) {
        const row = mkEl('div', 'pp-item-row');
        const main = mkEl('div', 'pp-item-main');
        main.appendChild(mkEl('div', 'pp-item-title', `Σελ. ${im.page} · ${im.name} (${im.colorSpace})`));
        const wD = fmtDim(im.placedMmW * PP.MM_TO_PT);
        const hD = fmtDim(im.placedMmH * PP.MM_TO_PT);
        main.appendChild(mkEl('div', 'pp-item-sub', `${im.pxW}×${im.pxH} px · ${wD}×${hD} ${state.unit} · ${im.filter}${im.hasAlpha ? ' · Alpha' : ''}`));
        row.appendChild(main);
        const dpiTxt = im.effDpiX === im.effDpiY ? `${im.minDpi} DPI` : `${im.effDpiX}×${im.effDpiY}`;
        row.appendChild(mkEl('span', 'pp-badge ' + im.dpiStatus, dpiTxt));
        row.addEventListener('click', () => jumpToPrepressBox(im.page, im.normBox, im.minDpi < 300 ? 'dpi' : '', `${im.minDpi} DPI`));
        el.ppPanelImages.appendChild(row);
      }
    }

    // TAB 4: PAGE BOXES (TRIM/BLEED/TOTAL) & FONTS AUDIT
    el.ppPanelBoxes.innerHTML = '';
    const totHead = mkEl('div', 'pp-sec-title');
    totHead.appendChild(mkEl('span', '', 'Σύνολο & Διαστάσεις Σελίδων'));
    const btnBoxesEdit = mkEl('button', 'text-btn xs', 'Επεξεργασία Boxes');
    btnBoxesEdit.style.color = 'var(--accent)';
    btnBoxesEdit.addEventListener('click', openPageBoxesModal);
    totHead.appendChild(btnBoxesEdit);
    el.ppPanelBoxes.appendChild(totHead);

    const totCard = mkEl('div', 'pp-card');
    totCard.appendChild(mkEl('div', 'pp-item-title', `${pp.pageCount} σελίδες · Εμβαδόν Trim: ${pp.totalSummary.totalAreaCm2.toFixed(1)} cm²`));
    totCard.appendChild(mkEl('div', 'pp-item-sub', pp.totalSummary.allSameSize
      ? `Όλες ίδιου μεγέθους (${fmtDim(pp.pages[0].trimVis.wPt)} × ${fmtDim(pp.pages[0].trimVis.hPt)} ${state.unit})`
      : `${pp.totalSummary.uniqueSizes.length} διαφορετικά μεγέθη · max ${fmtDim(pp.totalSummary.maxWMm * PP.MM_TO_PT)} × ${fmtDim(pp.totalSummary.maxHMm * PP.MM_TO_PT)} ${state.unit}`));
    el.ppPanelBoxes.appendChild(totCard);

    for (const p of pp.pages) {
      const row = mkEl('div', 'pp-item-row');
      const main = mkEl('div', 'pp-item-main');
      main.appendChild(mkEl('div', 'pp-item-title', `Σελ. ${p.pageNum}: Trim ${fmtDim(p.trimVis.wPt)} × ${fmtDim(p.trimVis.hPt)} ${state.unit}`));
      const bleedInfo = p.bleedMm.max > 0.05
        ? `Bleed ${p.bleedMm.min.toFixed(1)} mm · Media ${fmtDim(p.mediaVis.wPt)}×${fmtDim(p.mediaVis.hPt)}`
        : `Χωρίς Bleed · Media ${fmtDim(p.mediaVis.wPt)}×${fmtDim(p.mediaVis.hPt)}`;
      main.appendChild(mkEl('div', 'pp-item-sub', bleedInfo));
      row.appendChild(main);
      row.appendChild(mkEl('span', 'pp-badge ' + (p.hasTrim && p.bleedMm.min >= 2.5 ? 'ok' : 'warn'), p.hasTrim ? 'TRIM' : 'NO TRIM'));
      row.addEventListener('click', () => { toggleTrimBleedOverlay(true); goToPage(p.pageNum, true); });
      el.ppPanelBoxes.appendChild(row);
    }

    el.ppPanelBoxes.appendChild(mkEl('div', 'pp-sec-title', `Γραμματοσειρές (${pp.fonts.length})`));
    if (!pp.fonts.length) {
      const fCard = mkEl('div', 'pp-card');
      fCard.appendChild(mkEl('div', 'pp-item-title', '✓ 0 Fonts (Outlines / Καμπύλες)'));
      fCard.appendChild(mkEl('div', 'pp-item-sub', 'Κανένας κίνδυνος αλλοίωσης γραμματοσειρών.'));
      el.ppPanelBoxes.appendChild(fCard);
    } else {
      for (const f of pp.fonts) {
        const row = mkEl('div', 'pp-item-row');
        const main = mkEl('div', 'pp-item-main');
        main.appendChild(mkEl('div', 'pp-item-title', f.name));
        main.appendChild(mkEl('div', 'pp-item-sub', `${f.subtype} · Σελ. ${f.pages.slice(0, 6).join(', ')}${f.pages.length > 6 ? '…' : ''}`));
        row.appendChild(main);
        row.appendChild(mkEl('span', 'pp-badge ' + (f.embedded ? 'ok' : 'crit'), f.embedded ? (f.subset ? 'Subset' : 'Embed') : 'ΛΕΙΠΕΙ!'));
        el.ppPanelBoxes.appendChild(row);
      }
    }
  }

  function toggleRgbOverlay(force) {
    state.showRgbOverlay = force !== undefined ? !!force : !state.showRgbOverlay;
    el.btnOvRgb.classList.toggle('active', state.showRgbOverlay);
    el.btnOvRgb.setAttribute('aria-pressed', String(state.showRgbOverlay));
    if (!el.prepressRail.hidden && state.prepress && state.prepress.scanned) renderPrepressPanels();
    redrawVisibleAnnotations();
  }

  function toggleTrimBleedOverlay(force) {
    state.showTrimBleed = force !== undefined ? !!force : !state.showTrimBleed;
    el.btnOvBoxes.classList.toggle('active', state.showTrimBleed);
    el.btnOvBoxes.setAttribute('aria-pressed', String(state.showTrimBleed));
    redrawVisibleAnnotations();
  }

  function toggleLowDpiOverlay(force) {
    state.showLowDpiOverlay = force !== undefined ? !!force : !state.showLowDpiOverlay;
    el.btnOvDpi.classList.toggle('active', state.showLowDpiOverlay);
    el.btnOvDpi.setAttribute('aria-pressed', String(state.showLowDpiOverlay));
    redrawVisibleAnnotations();
  }

  function toggleEyedropperTool(forStyle) {
    const turningOn = state.tool !== 'eyedrop' || !!forStyle;
    state.eyedropPickForStyle = !!forStyle && turningOn;
    if (turningOn) {
      setTool('eyedrop', true);
      showToast(forStyle ? 'Κάνε κλικ πάνω στο PDF για επιλογή χρώματος' : 'Πιπέτα CMYK/TAC: Πέρασε πάνω από τη σελίδα ή κάνε κλικ για αντιγραφή');
    } else {
      el.eyedropHud.hidden = true;
      setTool('select', true);
    }
  }

  function promptPdfPassword(fileName, isWrongRetry) {
    return new Promise((resolve) => {
      if (!el.modalPdfPassword || !el.inpPdfPass) { resolve(null); return; }
      if (el.lblPdfPassMeta) el.lblPdfPassMeta.textContent = `Το αρχείο «${fileName || 'PDF'}» προστατεύεται με κωδικό πρόσβασης.`;
      if (el.lblPdfPassErr) el.lblPdfPassErr.hidden = !isWrongRetry;
      el.inpPdfPass.type = 'password';
      el.inpPdfPass.value = '';
      openModal(el.modalPdfPassword);

      const cleanup = () => {
        el.btnSubmitPdfPass.removeEventListener('click', onOk);
        el.btnCancelPdfPass.removeEventListener('click', onCancel);
        el.btnCancelPdfPassX.removeEventListener('click', onCancel);
        el.inpPdfPass.removeEventListener('keydown', onKey);
        el.btnTogglePdfPassVis.removeEventListener('click', onToggleVis);
      };
      const onOk = () => {
        const val = el.inpPdfPass.value;
        cleanup();
        closeModal(el.modalPdfPassword);
        resolve(val);
      };
      const onCancel = () => {
        cleanup();
        closeModal(el.modalPdfPassword);
        resolve(null);
      };
      const onKey = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); onOk(); }
        else if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
      };
      const onToggleVis = () => {
        el.inpPdfPass.type = el.inpPdfPass.type === 'password' ? 'text' : 'password';
        el.inpPdfPass.focus();
      };
      el.btnSubmitPdfPass.addEventListener('click', onOk);
      el.btnCancelPdfPass.addEventListener('click', onCancel);
      el.btnCancelPdfPassX.addEventListener('click', onCancel);
      el.inpPdfPass.addEventListener('keydown', onKey);
      el.btnTogglePdfPassVis.addEventListener('click', onToggleVis);
    });
  }

  // ==========================================================================
  // PDF LOADING & CONTINUOUS VIRTUALIZED MULTI-PAGE RENDERER
  // ==========================================================================
  async function loadPdfBytes(bytes, fileName, options = {}) {
    if (!window.pdfjsLib) {
      showToast('Σφάλμα: Δεν φορτώθηκε η μηχανή pdf.js');
      return false;
    }
    commitInlineEditor(false);
    const restored = options._restoreTab || null;
    let usedPassword = (restored && restored.pdfPassword) || options.password || null;
    let passwordCancelled = false;
    let isEncryptedDoc = !!(restored && restored.pdfIsEncrypted);

    try {
      setStatus('Φόρτωση PDF…');
      // Load new document FIRST before releasing old doc so a bad/cancelled file NEVER blanks the active PDF!
      const copy = new Uint8Array(bytes);
      const docOpts = { isEvalSupported: false, data: copy.slice() };
      if (usedPassword) docOpts.password = usedPassword;
      const loadingTask = window.pdfjsLib.getDocument(docOpts);
      loadingTask.onPassword = async (updatePassword, reason) => {
        isEncryptedDoc = true;
        const isRetry = reason === (window.pdfjsLib.PasswordResponses ? window.pdfjsLib.PasswordResponses.INCORRECT_PASSWORD : 2);
        const entered = await promptPdfPassword(fileName || state.fileName, isRetry);
        if (entered === null) {
          passwordCancelled = true;
          try { loadingTask.destroy(); } catch (_) {}
          return;
        }
        usedPassword = entered;
        updatePassword(entered);
      };
      const doc = await loadingTask.promise;

      const prevDoc = state.pdfDoc;
      if (state.pageObserver) { state.pageObserver.disconnect(); state.pageObserver = null; }
      for (const pv of state.pageViews) {
        if (pv.renderTask) { try { pv.renderTask.cancel(); } catch (_) {} pv.renderTask = null; }
        if (pv.pdfCanvas) { pv.pdfCanvas.width = 0; pv.pdfCanvas.height = 0; }
        if (pv.annoCanvas) { pv.annoCanvas.width = 0; pv.annoCanvas.height = 0; }
      }
      if (prevDoc) {
        try { prevDoc.destroy(); } catch (_) {}
      }

      if (options.newTab) state.activeTabId = null;

      state.originalPdfBytes = restored ? restored.originalPdfBytes : copy;
      state.pdfBytes = copy;
      state.pdfDoc = doc;
      state.pdfPassword = usedPassword;
      state.pdfIsEncrypted = isEncryptedDoc;
      state.prepressScanId++;
      state.prepress = null;
      state.prepressScanning = true;
      state.pdfMutations = restored ? restored.pdfMutations : {};
      state.pageObjects = restored ? restored.pageObjects : {};
      state.pageScanPromises = {};
      state.selectedNativeObj = null;
      state.selectedNativeObjs = [];
      state.hoveredNativeObj = null;
      state.nativeDragPreview = null;
      state.nativeDragPreviews = null;
      state.activePointTarget = null;
      state.fileName = ensurePdfExt(fileName || state.fileName);
      state.hasDiskPath = !!options.hasDiskPath;
      state.pageCount = doc.numPages;
      state.pageRotations = restored && restored.pageRotations ? restored.pageRotations : Array.from({ length: doc.numPages }, () => 0);
      state.currentPage = clamp((restored ? restored.currentPage : options.keepPage) || 1, 1, doc.numPages);
      state.selectedIds = [];
      state.selectedPageIdx = -1;
      state.measureLine = null;
      state.searchIndexCache.clear();
      state.searchMatches = [];
      state.searchIdx = -1;
      el.lblSearchCount.textContent = '';

      if (restored) {
        state.annotations = restored.annotations;
        state.undoStack = restored.undoStack;
        state.redoStack = restored.redoStack;
        state.guides = restored.guides || {};
        state.lockedNativeIds = restored.lockedNativeIds || {};
        state.nativeGroups = restored.nativeGroups || {};
        state.watermark = restored.watermark || null;
        state.pageNumbers = restored.pageNumbers || null;
        state.sourceFormat = restored.sourceFormat || 'PDF';
        state.saveFormat = restored.saveFormat || 'pdf';
        state.docMeta = restored.docMeta || { title: state.fileName.replace(/\.pdf$/i, ''), author: BRAND_AUTHOR };
        state.dirty = !!restored.dirty;
        state.zoom = restored.zoom || 1;
        state.fitWidth = restored.fitWidth !== undefined ? restored.fitWidth : true;
      } else if (!options.keepAnnotations) {
        state.annotations = Array.from({ length: doc.numPages }, () => []);
        state.undoStack = Array.from({ length: doc.numPages }, () => []);
        state.redoStack = Array.from({ length: doc.numPages }, () => []);
        state.guides = {};
        state.lockedNativeIds = {};
        state.nativeGroups = {};
        state.watermark = null;
        state.pageNumbers = null;
        state.dirty = !!options.markDirty;
      }

      if (!restored) {
        try {
          const meta = await doc.getMetadata();
          const info = (meta && meta.info) || {};
          state.docMeta = {
            title: info.Title || state.fileName.replace(/\.pdf$/i, ''),
            author: info.Author || BRAND_AUTHOR
          };
        } catch (_) {
          state.docMeta = { title: state.fileName.replace(/\.pdf$/i, ''), author: BRAND_AUTHOR };
        }
      }

      // Calm Clean Studio Topbar (Edit Ribbon stays HIDDEN until user clicks "Επεξεργασία"!)
      document.body.classList.add('has-doc');
      el.emptyState.hidden = true;
      el.stageWrap.hidden = false;
      el.btnToggleThumbs.hidden = false;
      el.navControls.hidden = false;
      el.btnOpenPdf.hidden = true;
      el.btnImgsToPdf.hidden = true;
      el.btnEditMode.hidden = false;
      el.btnTogglePrepress.hidden = false;
      el.btnSearchToggle.hidden = false;
      el.moreMenuWrap.hidden = false;
      if (el.btnExportTop) el.btnExportTop.hidden = false;
      el.btnSaveOpen.hidden = false;

      if (!options.keepEditMode) {
        state.editMode = false;
        state.tool = 'select';
        el.btnEditMode.classList.remove('active');
        el.btnEditMode.setAttribute('aria-pressed', 'false');
        el.toolStrip.hidden = true;
        el.editDimBar.hidden = true;
        if (el.leftToolDock) el.leftToolDock.hidden = true;
        if (el.swatchDock) el.swatchDock.hidden = true;
        syncRulersUI();
      }

      if (window.innerWidth > 960 && state.pageCount > 1) {
        el.thumbRail.hidden = false;
      }

      el.docFileName.textContent = state.fileName;
      el.docFileName.title = state.fileName;
      document.title = state.fileName + ' — NillyDoc Pro';
      el.lblPageTotal.textContent = String(state.pageCount);
      el.inpPageNum.max = String(state.pageCount);
      el.inpPageNum.value = String(state.currentPage);

      await buildAllPageStages(restored ? restored.fitWidth : true);
      if (state.currentPage > 1) goToPage(state.currentPage, false);
      else el.deskViewport.scrollTop = 0;

      buildThumbnails();
      refreshCommentsUI();
      updateUndoButtons();
      updateFooterSummary();
      registerOrUpdateActiveTab(!!options.newTab);

      if (isEncryptedDoc && !restored) {
        showToast('Ξεκλειδώθηκε το προστατευμένο PDF επιτυχώς!', 2200);
      }

      // Kick off lightweight non-blocking Prepress & Preflight scan (skip raw encrypted streams)!
      if (!isEncryptedDoc) {
        runPrepressScan(copy);
      } else {
        state.prepressScanning = false;
        updatePrepressBadges();
      }
      return true;
    } catch (err) {
      if (passwordCancelled) {
        setStatus(state.pdfDoc ? `${state.fileName}` : 'Ακυρώθηκε το άνοιγμα');
        showToast('Ακυρώθηκε το άνοιγμα του προστατευμένου PDF', 2000);
        return false;
      }
      console.error('loadPdfBytes error:', err);
      showToast('Αδυναμία ανοίγματος PDF (λάθος κωδικός ή κατεστραμμένο αρχείο).');
      setStatus('Σφάλμα φόρτωσης PDF');
      return false;
    }
  }

  // ==========================================================================
  // MULTI-DOCUMENT TABS MANAGER (Open 2, 3+ CDR/PDF/AI/EPS/SVG Files Together!)
  // ==========================================================================
  function captureActiveTabSnapshot() {
    if (!state.activeTabId || !state.pdfDoc) return;
    const tab = state.tabs.find((t) => t.id === state.activeTabId);
    if (!tab) return;
    const safeBytes = state.pdfBytes && state.pdfBytes.byteLength > 0 ? state.pdfBytes : tab.pdfBytes;
    const safeOrig = state.originalPdfBytes && state.originalPdfBytes.byteLength > 0 ? state.originalPdfBytes : (tab.originalPdfBytes || safeBytes);
    Object.assign(tab, {
      fileName: state.fileName,
      sourceFormat: state.sourceFormat || 'PDF',
      saveFormat: state.saveFormat || 'pdf',
      hasDiskPath: !!state.hasDiskPath,
      pdfPassword: state.pdfPassword || null,
      pdfIsEncrypted: !!state.pdfIsEncrypted,
      originalPdfBytes: safeOrig,
      pdfBytes: safeBytes,
      pageCount: state.pageCount,
      currentPage: state.currentPage,
      zoom: state.zoom,
      fitWidth: state.fitWidth,
      editMode: state.editMode,
      pageRotations: state.pageRotations,
      pdfMutations: state.pdfMutations,
      pageObjects: state.pageObjects,
      annotations: state.annotations,
      undoStack: state.undoStack,
      redoStack: state.redoStack,
      guides: state.guides,
      lockedNativeIds: state.lockedNativeIds,
      nativeGroups: state.nativeGroups,
      watermark: state.watermark,
      pageNumbers: state.pageNumbers,
      docMeta: state.docMeta,
      dirty: !!state.dirty
    });
  }

  function registerOrUpdateActiveTab(forceNew) {
    let tab = (!forceNew && state.activeTabId) ? state.tabs.find((t) => t.id === state.activeTabId) : null;
    if (!tab) {
      tab = { id: 'tab_' + uid() };
      state.tabs.push(tab);
      state.activeTabId = tab.id;
    }
    captureActiveTabSnapshot();
    renderDocTabs();
  }

  function renderDocTabs() {
    if (!el.docTabsBar || !el.docTabsList) return;
    const hasTabs = state.tabs.length > 0;
    el.docTabsBar.hidden = !hasTabs;
    if (!hasTabs) { el.docTabsList.innerHTML = ''; return; }

    // Update existing tab nodes in-place when tab order/IDs match — NEVER destroy clicked nodes between mousedown & click!
    const existingNodes = Array.from(el.docTabsList.children);
    const sameOrder = existingNodes.length === state.tabs.length
      && existingNodes.every((n, i) => n.dataset && n.dataset.tabId === state.tabs[i].id);

    for (let i = 0; i < state.tabs.length; i++) {
      const tab = state.tabs[i];
      const isAct = tab.id === state.activeTabId;
      const fmt = String(tab.sourceFormat || 'PDF').replace(/[^A-Z0-9]/gi, '').slice(0, 4).toUpperCase() || 'PDF';
      if (sameOrder) {
        const node = existingNodes[i];
        node.classList.toggle('active', isAct);
        node.setAttribute('aria-selected', String(isAct));
        const fmtEl = node.querySelector('.doc-tab-fmt');
        if (fmtEl && fmtEl.textContent !== fmt) fmtEl.textContent = fmt;
        const nameEl = node.querySelector('.doc-tab-name');
        if (nameEl && nameEl.textContent !== tab.fileName) { nameEl.textContent = tab.fileName; nameEl.title = tab.fileName; }
        const lockEl = node.querySelector('.doc-tab-lock');
        if (lockEl) lockEl.hidden = !tab.pdfIsEncrypted;
        const dirtyEl = node.querySelector('.doc-tab-dirty');
        if (dirtyEl) dirtyEl.hidden = !tab.dirty;
        continue;
      }
      if (i === 0) el.docTabsList.innerHTML = '';
      const btn = document.createElement('div');
      btn.className = 'doc-tab' + (isAct ? ' active' : '');
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(isAct));
      btn.dataset.tabId = tab.id;
      btn.innerHTML = `<span class="doc-tab-fmt">${fmt}</span><span class="doc-tab-lock" title="Προστατευμένο PDF" style="font-size:10px;"${tab.pdfIsEncrypted ? '' : ' hidden'}>🔒</span><span class="doc-tab-name" title="${tab.fileName}">${tab.fileName}</span><span class="doc-tab-dirty" title="Μη αποθηκευμένες αλλαγές"${tab.dirty ? '' : ' hidden'}></span><button type="button" class="doc-tab-close" title="Κλείσιμο καρτέλας (Ctrl+W)" aria-label="Κλείσιμο">✕</button>`;
      el.docTabsList.appendChild(btn);
    }
  }

  async function switchToTab(tabId) {
    if (!tabId || tabId === state.activeTabId) return false;
    const target = state.tabs.find((t) => t.id === tabId);
    if (!target) return false;
    if (!target.pdfBytes || target.pdfBytes.byteLength === 0) {
      showToast('Αδυναμία ανάκτησης δεδομένων καρτέλας.', 2500);
      return false;
    }
    const prevTabId = state.activeTabId;
    const swSeq = ++state._tabSwitchSeq;
    state._thumbGenSeq++; // Immediately cancel any running background thumbnail renders on old 15+ page tab!
    try {
      commitInlineEditor(true);
      if (state.cropState) cancelImageCrop();
      if (state.tool === 'bezierpen') commitBezierPen(false);
      captureActiveTabSnapshot();
      state.activeTabId = target.id;
      if (el.docTabsList) {
        el.docTabsList.querySelectorAll('.doc-tab').forEach((n) => {
          const act = n.dataset.tabId === target.id;
          n.classList.toggle('active', act);
          n.setAttribute('aria-selected', String(act));
        });
      }

      const ok = await loadPdfBytes(target.pdfBytes, target.fileName, {
        _restoreTab: target,
        hasDiskPath: target.hasDiskPath,
        keepPage: target.currentPage,
        keepEditMode: target.editMode,
        markDirty: target.dirty
      });
      if (swSeq !== state._tabSwitchSeq) return false;
      if (!ok) {
        state.activeTabId = prevTabId;
        renderDocTabs();
        return false;
      }
      if (target.editMode && !state.editMode) setEditMode(true);
      else if (state.editMode) {
        el.btnEditMode.classList.add('active');
        el.btnEditMode.setAttribute('aria-pressed', 'true');
        el.toolStrip.hidden = false;
        el.editDimBar.hidden = false;
        if (el.leftToolDock) el.leftToolDock.hidden = false;
        if (el.swatchDock) el.swatchDock.hidden = false;
        syncRulersUI();
        syncSwatchDockUI();
        syncContextualPropBar();
        updateDimensionsUI();
        if (!state.pdfIsEncrypted) {
          ensurePageObjectsScanned(state.currentPage - 1).then(() => { refreshDocumentSwatches(); if (el.layersRail && !el.layersRail.hidden) renderLayersPanel(); });
        }
      }
      renderDocTabs();
      return true;
    } catch (err) {
      console.error('switchToTab error:', err);
      state.activeTabId = prevTabId;
      renderDocTabs();
      showToast('Σφάλμα εναλλαγής καρτέλας.', 2500);
      return false;
    }
  }

  function openUnsavedCloseModal(ctx) {
    if (!el.modalUnsavedClose) return false;
    state.pendingClosePrompt = ctx || { kind: 'window' };
    let names = [];
    if (ctx && ctx.kind === 'tab') {
      const t = state.tabs.find((x) => x.id === ctx.tabId);
      names = [t ? t.fileName : (state.fileName || 'document.pdf')];
    } else {
      names = getUnsavedTabsList().map((t) => t.fileName);
      if (!names.length && state.fileName) names = [state.fileName];
    }
    if (el.lblUnsavedCloseSub) {
      el.lblUnsavedCloseSub.textContent = names.length > 1
        ? `Υπάρχουν ${names.length} αρχεία με μη αποθηκευμένες αλλαγές. Θέλεις να αποθηκεύσεις πριν το κλείσιμο;`
        : 'Έχεις μη αποθηκευμένες αλλαγές. Θέλεις να αποθηκεύσεις πριν το κλείσιμο;';
    }
    if (el.lblUnsavedFileBox) {
      el.lblUnsavedFileBox.textContent = names.map((n) => `• ${n}`).join('\n');
      el.lblUnsavedFileBox.style.whiteSpace = 'pre-line';
    }
    openModal(el.modalUnsavedClose);
    return true;
  }

  async function forceCloseWindow() {
    state.bypassBeforeUnload = true;
    state.pendingClosePrompt = null;
    state.pendingCloseAfterSave = null;
    if (DESKTOP_MODE && SESSION_TOKEN) {
      try { navigator.sendBeacon(`/api/bye?t=${encodeURIComponent(SESSION_TOKEN)}`); } catch (_) {}
    }
    try { window.close(); } catch (_) {}
    // Fallback if opened in regular browser tab where window.close() is blocked
    setTimeout(async () => {
      if (!document.hidden && state.tabs.length > 0) {
        while (state.tabs.length > 0) await closeTab(state.tabs[0].id, true);
        state.bypassBeforeUnload = false;
        showToast('Όλα τα έγγραφα έκλεισαν — μπορείς να κλείσεις το παράθυρο.');
      }
    }, 220);
  }

  async function finishPendingCloseAfterSave(pend) {
    if (!pend) return;
    if (pend.kind === 'tab') {
      await closeTab(pend.tabId, true);
      return;
    }
    if (pend.kind === 'window') {
      const remaining = getUnsavedTabsList();
      if (remaining.length > 0) {
        if (remaining[0].id && remaining[0].id !== state.activeTabId) {
          await switchToTab(remaining[0].id);
        }
        openUnsavedCloseModal({ kind: 'window' });
      } else {
        await forceCloseWindow();
      }
    }
  }

  async function closeTab(tabId, force = false) {
    const targetId = tabId || state.activeTabId;
    const idx = state.tabs.findIndex((t) => t.id === targetId);
    if (idx < 0) return false;
    const targetTab = state.tabs[idx];
    const wasActive = targetId === state.activeTabId;
    const isDirty = wasActive ? !!state.dirty : !!targetTab.dirty;
    if (!force && isDirty) {
      openUnsavedCloseModal({ kind: 'tab', tabId: targetId });
      return false;
    }
    state.tabs.splice(idx, 1);

    if (!wasActive) {
      renderDocTabs();
      return true;
    }

    if (state.tabs.length > 0) {
      const nextTab = state.tabs[Math.min(idx, state.tabs.length - 1)];
      state.activeTabId = null;
      await switchToTab(nextTab.id);
      return true;
    }

    commitInlineEditor(false);
    if (state.cropState) cancelImageCrop();
    if (state.pageObserver) { state.pageObserver.disconnect(); state.pageObserver = null; }
    for (const pv of state.pageViews) {
      if (pv.renderTask) { try { pv.renderTask.cancel(); } catch (_) {} }
      if (pv.pdfCanvas) { pv.pdfCanvas.width = 0; pv.pdfCanvas.height = 0; }
      if (pv.annoCanvas) { pv.annoCanvas.width = 0; pv.annoCanvas.height = 0; }
    }
    if (state.pdfDoc) { try { state.pdfDoc.destroy(); } catch (_) {} }
    state.pdfDoc = null;
    state.pdfBytes = null;
    state.originalPdfBytes = null;
    state.pdfPassword = null;
    state.pdfIsEncrypted = false;
    state.activeTabId = null;
    state.pageViews = [];
    state.pageCount = 0;
    state.dirty = false;
    state.editMode = false;
    clearSelection();
    el.pagesContainer.innerHTML = '';
    document.body.classList.remove('has-doc');
    el.emptyState.hidden = false;
    el.stageWrap.hidden = true;
    el.docTabsBar.hidden = true;
    el.navControls.hidden = true;
    el.btnToggleThumbs.hidden = true;
    el.thumbRail.hidden = true;
    el.btnOpenPdf.hidden = false;
    el.btnImgsToPdf.hidden = false;
    el.btnEditMode.hidden = true;
    el.btnTogglePrepress.hidden = true;
    el.moreMenuWrap.hidden = true;
    if (el.btnExportTop) el.btnExportTop.hidden = true;
    el.btnSaveOpen.hidden = true;
    el.toolStrip.hidden = true;
    el.editDimBar.hidden = true;
    if (el.leftToolDock) el.leftToolDock.hidden = true;
    if (el.swatchDock) el.swatchDock.hidden = true;
    if (el.layersRail) el.layersRail.hidden = true;
    closePrepressRail();
    el.docFileName.textContent = '';
    document.title = 'NillyDoc Pro — Prepress PDF Studio | Nilly graphics';
    setStatus('Έτοιμο · 100% τοπική επεξεργασία');
    return true;
  }

  async function openFilesInTabs(files) {
    const list = Array.from(files || []).filter(Boolean);
    if (!list.length) return;
    let opened = 0;
    for (const f of list) {
      await openDesignOrPdfBytes(new Uint8Array(await f.arrayBuffer()), f.name, { hasDiskPath: false, newTab: true });
      opened++;
    }
    if (opened > 1) showToast(`Άνοιξαν ${opened} αρχεία σε ξεχωριστές καρτέλες`, 2200);
  }

  async function createBlankA4Pdf(opts = {}) {
    if (opts.newTab !== false && state.pdfDoc && state.activeTabId) {
      captureActiveTabSnapshot();
    }
    const doc = await window.PDFLib.PDFDocument.create();
    doc.addPage([595.28, 841.89]);
    stampPdfMetadata(doc);
    const bytes = await doc.save();
    const num = state.tabs.length + 1;
    await loadPdfBytes(bytes, num > 1 ? `NillyDoc_A4_${num}.pdf` : 'NillyDoc_A4.pdf', { hasDiskPath: false, markDirty: true, newTab: true, keepEditMode: true });
    if (!state.editMode) setEditMode(true);
    showToast('Δημιουργήθηκε κενό έγγραφο A4 σε νέα καρτέλα');
  }

  function computeAutoFitZoom(baseW, baseH) {
    const isMob = window.innerWidth <= 820;
    const pad = isMob ? 22 : 64;
    const availW = Math.max(280, el.deskViewport.clientWidth - pad);
    if (isMob) return clamp(availW / baseW, 0.35, 2.0);
    const availH = Math.max(360, el.deskViewport.clientHeight - 56);
    if (state.viewMode === 'spread' && state.pageCount > 1) {
      return clamp(Math.min((availW - 14) / (baseW * 2), availH / baseH), 0.35, 1.35);
    }
    const fitPage = Math.min(availW / baseW, availH / baseH);
    return clamp(Math.max(fitPage, Math.min(availW / baseW, 1.05)), 0.45, 1.45);
  }

  function getSpreadGroups(count = state.pageCount) {
    const groups = [];
    if (!count) return groups;
    if (state.viewMode !== 'spread' || count <= 1) {
      for (let p = 1; p <= count; p++) groups.push([p]);
      return groups;
    }
    let p = 1;
    if (state.spreadCover) { groups.push([1]); p = 2; }
    while (p <= count) {
      if (p + 1 <= count) { groups.push([p, p + 1]); p += 2; }
      else { groups.push([p]); p += 1; }
    }
    return groups;
  }

  function getSpreadMatePage(pageNum) {
    if (state.viewMode !== 'spread' || state.pageCount <= 1) return 0;
    for (const g of getSpreadGroups()) {
      if (g.length === 2) {
        if (g[0] === pageNum) return g[1];
        if (g[1] === pageNum) return g[0];
      }
    }
    return 0;
  }

  function layoutPagesIntoContainer() {
    if (!state.pageViews.length) return;
    el.pagesContainer.innerHTML = '';
    for (const grp of getSpreadGroups()) {
      const row = document.createElement('div');
      row.className = 'spread-row ' + (grp.length === 2 ? 'two-up' : 'single-row');
      for (const p of grp) {
        const v = state.pageViews[p - 1];
        if (v) row.appendChild(v.stageEl);
      }
      el.pagesContainer.appendChild(row);
    }
  }

  function updateViewModeUI() {
    const isSpread = state.viewMode === 'spread';
    const lblSp = $('lblSpreadState');
    if (lblSp) lblSp.textContent = isSpread ? 'Ναι' : 'Όχι';
    if (el.btnViewSingle) el.btnViewSingle.classList.toggle('active', !isSpread);
    if (el.btnViewSpread) el.btnViewSpread.classList.toggle('active', isSpread);
    if (el.btnSpreadCover) {
      el.btnSpreadCover.hidden = !isSpread || state.pageCount <= 1;
      el.btnSpreadCover.classList.toggle('active', state.spreadCover);
      const lblCov = $('lblCoverState');
      if (lblCov) lblCov.textContent = state.spreadCover ? 'Ναι' : 'Όχι';
    }
  }

  function setViewMode(mode, cover = state.spreadCover) {
    state.viewMode = mode === 'spread' ? 'spread' : 'single';
    state.spreadCover = !!cover;
    try {
      localStorage.setItem('nillydoc_viewmode_v1', state.viewMode);
      localStorage.setItem('nillydoc_spreadcover_v1', state.spreadCover ? '1' : '0');
    } catch (_) {}
    updateViewModeUI();
    if (!state.pdfDoc || !state.pageViews.length) return;
    const anchorPage = state.currentPage;
    commitInlineEditor(true);
    layoutPagesIntoContainer();
    state.fitWidth = true;
    rescaleAllPagesForZoom(computeAutoFitZoom(state.pageBaseW, state.pageBaseH));
    goToPage(anchorPage, false);
    const mate = getSpreadMatePage(anchorPage);
    if (mate) ensurePageRendered(mate);
  }

  function stepPage(delta) {
    if (!state.pdfDoc) return;
    if (state.viewMode === 'spread' && state.pageCount > 1) {
      const groups = getSpreadGroups();
      let idx = groups.findIndex((g) => g.includes(state.currentPage));
      if (idx < 0) idx = 0;
      goToPage(groups[clamp(idx + (delta > 0 ? 1 : -1), 0, groups.length - 1)][0], true);
      return;
    }
    goToPage(state.currentPage + (delta > 0 ? 1 : -1), true);
  }

  async function buildAllPageStages(recalcFit = true) {
    if (!state.pdfDoc) return;
    if (state.pageObserver) { state.pageObserver.disconnect(); state.pageObserver = null; }

    const firstPage = await state.pdfDoc.getPage(1);
    const vp1 = getEffectiveViewport(firstPage, 1, 1);
    state.pageBaseW = vp1.width;
    state.pageBaseH = vp1.height;

    if ((state.fitWidth || recalcFit) && state.fitWidth) {
      state.zoom = computeAutoFitZoom(vp1.width, vp1.height);
    }
    el.lblZoom.textContent = Math.round(state.zoom * 100) + '%';

    el.pagesContainer.innerHTML = '';
    state.pageViews = [];

    for (let p = 1; p <= state.pageCount; p++) {
      let bw = vp1.width, bh = vp1.height;
      if (p > 1 && state.pageCount <= 30) {
        try {
          const pg = await state.pdfDoc.getPage(p);
          const v = getEffectiveViewport(pg, p, 1);
          bw = v.width; bh = v.height;
        } catch (_) {}
      }

      const stage = document.createElement('div');
      stage.className = 'page-stage';
      stage.dataset.page = String(p);

      const pdfCanvas = document.createElement('canvas');
      pdfCanvas.className = 'pdf-canvas';
      const annoCanvas = document.createElement('canvas');
      annoCanvas.className = 'anno-canvas';
      const textLayer = document.createElement('div');
      textLayer.className = 'text-layer';
      const pinLayer = document.createElement('div');
      pinLayer.className = 'pin-layer';

      stage.appendChild(pdfCanvas);
      stage.appendChild(annoCanvas);
      stage.appendChild(textLayer);
      stage.appendChild(pinLayer);

      const badge = document.createElement('span');
      badge.className = 'page-badge';
      badge.textContent = `${p}/${state.pageCount} · ${fmtDim(bw)} × ${fmtDim(bh)} ${state.unit}`;
      stage.appendChild(badge);

      const view = {
        pageNum: p, pageIdx: p - 1, stageEl: stage,
        pdfCanvas, annoCanvas, textLayer, pinLayer,
        baseW: bw, baseH: bh,
        stageW: Math.round(bw * state.zoom), stageH: Math.round(bh * state.zoom),
        renderedZoom: 0, renderTask: null
      };
      stage.style.width = view.stageW + 'px';
      stage.style.height = view.stageH + 'px';
      wireStagePointerEvents(view);
      state.pageViews.push(view);
    }

    layoutPagesIntoContainer();
    updateViewModeUI();
    applyToolClassesToAllPages();

    state.pageObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) ensurePageRendered(Number(entry.target.dataset.page));
      }
    }, { root: el.deskViewport, rootMargin: '900px 0px' });

    state.pageViews.forEach((v) => state.pageObserver.observe(v.stageEl));
    await ensurePageRendered(state.currentPage);
    const mate = getSpreadMatePage(state.currentPage);
    if (mate) ensurePageRendered(mate);
    if (state.currentPage < state.pageCount) ensurePageRendered(state.currentPage + 1);
  }

  async function ensurePageRendered(pageNum) {
    const view = state.pageViews[pageNum - 1];
    if (!view || !state.pdfDoc) return;
    const targetZoom = state.zoom;
    if (Math.abs(view.renderedZoom - targetZoom) < 0.002 && view.pdfCanvas.width > 0) {
      drawAnnotationsForPage(view.pageIdx);
      renderNotePinsForPage(view.pageIdx);
      return;
    }
    const seq = (view.renderSeq = (view.renderSeq || 0) + 1);
    if (view.renderTask) {
      const prevTask = view.renderTask;
      view.renderTask = null;
      try { prevTask.cancel(); } catch (_) {}
      try { await prevTask.promise; } catch (_) {}
    }
    if (seq !== view.renderSeq || !state.pdfDoc) return;

    const page = await state.pdfDoc.getPage(pageNum);
    if (seq !== view.renderSeq || !state.pdfDoc) return;
    const vp1 = getEffectiveViewport(page, pageNum, 1);
    view.baseW = vp1.width;
    view.baseH = vp1.height;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.0);
    const cssVp = getEffectiveViewport(page, pageNum, targetZoom);
    const renderVp = getEffectiveViewport(page, pageNum, targetZoom * dpr);

    view.stageW = Math.round(cssVp.width);
    view.stageH = Math.round(cssVp.height);
    view.stageEl.style.width = view.stageW + 'px';
    view.stageEl.style.height = view.stageH + 'px';

    view.pdfCanvas.width = Math.round(renderVp.width);
    view.pdfCanvas.height = Math.round(renderVp.height);
    view.annoCanvas.width = Math.round(renderVp.width);
    view.annoCanvas.height = Math.round(renderVp.height);

    const ctx = view.pdfCanvas.getContext('2d', { alpha: false, willReadFrequently: true });
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, view.pdfCanvas.width, view.pdfCanvas.height);

    const task = page.render({ canvasContext: ctx, viewport: renderVp });
    view.renderTask = task;
    try {
      await task.promise;
      if (seq !== view.renderSeq) return;
      view.renderedZoom = targetZoom;
    } catch (e) {
      if (e && e.name !== 'RenderingCancelledException') console.error(e);
      return;
    }
    if (view.renderTask === task) view.renderTask = null;

    drawAnnotationsForPage(view.pageIdx);
    renderNotePinsForPage(view.pageIdx);
    renderTextLayerForPage(view, page, cssVp);
    if (state.editMode) ensurePageObjectsScanned(view.pageIdx);

    if (state.pageCount > 8) {
      for (const other of state.pageViews) {
        if (Math.abs(other.pageNum - state.currentPage) > 5 && other.renderedZoom > 0) {
          other.pdfCanvas.width = 0; other.pdfCanvas.height = 0;
          other.annoCanvas.width = 0; other.annoCanvas.height = 0;
          other.textLayer.innerHTML = '';
          other.renderedZoom = 0;
        }
      }
    }
  }

  function rescaleAllPagesForZoom(newZoom) {
    if (!state.pdfDoc || !state.pageViews.length) return;
    commitInlineEditor(true);
    const desk = el.deskViewport;
    const prevScrollRatio = desk.scrollHeight > desk.clientHeight
      ? desk.scrollTop / (desk.scrollHeight - desk.clientHeight) : 0;

    state.zoom = clamp(newZoom, 0.35, 3.5);
    el.lblZoom.textContent = Math.round(state.zoom * 100) + '%';

    for (const v of state.pageViews) {
      v.stageW = Math.round(v.baseW * state.zoom);
      v.stageH = Math.round(v.baseH * state.zoom);
      v.stageEl.style.width = v.stageW + 'px';
      v.stageEl.style.height = v.stageH + 'px';
      v.renderedZoom = 0;
    }
    if (desk.scrollHeight > desk.clientHeight) {
      desk.scrollTop = prevScrollRatio * (desk.scrollHeight - desk.clientHeight);
    }
    const top = desk.scrollTop - 400;
    const bot = desk.scrollTop + desk.clientHeight + 500;
    for (const v of state.pageViews) {
      const ot = getStageTopInDesk(v);
      if (ot + v.stageH >= top && ot <= bot) ensurePageRendered(v.pageNum);
    }
    requestAnimationFrame(renderStudioRulers);
  }

  let sharedMeasureCtx = null;
  // Native Selectable + Click-to-Edit PDF Text Layer (with live hover mm dimensions!)
  async function renderTextLayerForPage(view, page, cssVp) {
    view.textLayer.innerHTML = '';
    try {
      const tc = await page.getTextContent();
      const styles = tc.styles || {};
      const frag = document.createDocumentFragment();
      if (!sharedMeasureCtx) sharedMeasureCtx = document.createElement('canvas').getContext('2d');
      const measureCtx = sharedMeasureCtx;
      const rawRuns = [];

      for (const it of tc.items) {
        if (!it.str) continue;
        const tx = window.pdfjsLib.Util.transform(cssVp.transform, it.transform);
        const fontH = Math.hypot(tx[2], tx[3]);
        if (fontH < 2) continue;
        const angle = Math.atan2(tx[1], tx[0]);
        const span = document.createElement('span');
        span.textContent = it.str;
        const leftPx = tx[4];
        const topPx = tx[5] - fontH * 0.88;
        const targetW = (it.width || 0) * cssVp.scale;
        const estW = targetW > 1 ? targetW : (fontH * it.str.length * 0.55);

        span.style.left = leftPx + 'px';
        span.style.top = topPx + 'px';
        span.style.fontSize = fontH + 'px';
        span.style.fontFamily = 'sans-serif';

        const st = styles[it.fontName] || {};
        const fnCombo = String(it.fontName || '') + ' ' + String(st.fontFamily || '');
        const isBold = /bold|semi|heavy|black|demi|med|600|700|800/i.test(fnCombo);

        let transformStr = '';
        if (Math.abs(angle) > 0.01) transformStr += `rotate(${angle}rad) `;
        if (targetW > 1) {
          measureCtx.font = `${fontH}px sans-serif`;
          const natW = measureCtx.measureText(it.str).width || targetW;
          transformStr += `scaleX(${clamp(targetW / natW, 0.35, 3.0).toFixed(3)})`;
        }
        if (transformStr) span.style.transform = transformStr.trim();
        frag.appendChild(span);

        if (Math.abs(angle) < 0.06 && it.str.trim()) {
          rawRuns.push({ str: it.str, x: leftPx, y: topPx, baseY: tx[5], w: estW, h: fontH, bold: isBold });
        }
      }

      rawRuns.sort((a, b) => (Math.abs(a.baseY - b.baseY) > Math.min(a.h, b.h) * 0.45) ? (a.baseY - b.baseY) : (a.x - b.x));
      const lines = [];
      for (const r of rawRuns) {
        let joined = false;
        for (let i = lines.length - 1; i >= Math.max(0, lines.length - 4); i--) {
          const ln = lines[i];
          const sizeRatio = r.h / ln.h;
          const sameLine = Math.abs(r.baseY - ln.baseY) <= Math.max(r.h, ln.h) * 0.48;
          const gap = r.x - (ln.x + ln.w);
          if (sameLine && sizeRatio >= 0.76 && sizeRatio <= 1.32 && gap >= -ln.h * 0.45 && gap <= ln.h * 1.85) {
            const needSpace = gap > ln.h * 0.18 && !ln.text.endsWith(' ') && !r.str.startsWith(' ');
            ln.text += (needSpace ? ' ' : '') + r.str;
            const newRight = Math.max(ln.x + ln.w, r.x + r.w);
            ln.x = Math.min(ln.x, r.x); ln.y = Math.min(ln.y, r.y);
            ln.w = newRight - ln.x; ln.h = Math.max(ln.h, r.h);
            if (r.bold) ln.bold = true;
            joined = true; break;
          }
        }
        if (!joined) lines.push({ text: r.str, x: r.x, y: r.y, baseY: r.baseY, w: r.w, h: r.h, bold: r.bold });
      }

      for (const ln of lines) {
        const cleanTxt = ln.text.replace(/\s+/g, ' ').trim();
        if (!cleanTxt) continue;
        const box = document.createElement('div');
        box.className = 'edit-line';
        const padX = Math.max(2, ln.h * 0.12);
        const padTop = Math.max(1, ln.h * 0.08);
        const padBot = Math.max(2, ln.h * 0.24);
        box.style.left = Math.max(0, ln.x - padX) + 'px';
        box.style.top = Math.max(0, ln.y - padTop) + 'px';
        box.style.width = Math.min(cssVp.width, ln.w + padX * 2) + 'px';
        box.style.height = (ln.h + padTop + padBot) + 'px';

        const nx = ln.x / cssVp.width, ny = ln.y / cssVp.height;
        const nw = ln.w / cssVp.width, nh = (ln.h * 1.24) / cssVp.height;
        const wPt = nw * view.baseW, hPt = nh * view.baseH;
        box.title = `${cleanTxt} (${fmtDim(wPt)} × ${fmtDim(hPt)} ${state.unit})`;
        box.dataset.text = cleanTxt;
        box.dataset.nx = nx.toFixed(5);
        box.dataset.ny = ny.toFixed(5);
        box.dataset.nw = nw.toFixed(5);
        box.dataset.nh = nh.toFixed(5);
        box.dataset.fs = String(Math.round((ln.h / cssVp.width) * REF_PAGE_WIDTH));
        box.dataset.bold = ln.bold ? '1' : '0';

        box.addEventListener('pointerenter', () => {
          if (state.editMode && (state.tool === 'edittext' || state.tool === 'text')) {
            updateDimensionsUI({ xPt: nx * view.baseW, yPt: ny * view.baseH, wPt, hPt });
          }
        });
        box.addEventListener('pointerleave', () => {
          if (state.editMode) updateDimensionsUI();
        });
        frag.appendChild(box);
      }

      view.textLayer.appendChild(frag);
    } catch (_) {}
  }

  function applyToolClassesToAllPages() {
    for (const v of state.pageViews) {
      v.annoCanvas.classList.remove('drawing-mode', 'text-mode', 'move-mode', 'points-mode', 'eyedrop-mode');
      if (state.tool === 'eyedrop') v.annoCanvas.classList.add('eyedrop-mode');
      else if (state.tool === 'select') v.annoCanvas.classList.add('move-mode');
      else if (state.tool === 'points') v.annoCanvas.classList.add('points-mode');
      else if (state.tool === 'text' || state.tool === 'edittext' || state.tool === 'note') v.annoCanvas.classList.add('text-mode');
      else v.annoCanvas.classList.add('drawing-mode');

      // In calm Reader mode, native text selection works effortlessly!
      // In Edit mode, ALL PDF text/images/vectors are selected & edited cleanly via canvas without .edit-line overlap bugs!
      v.textLayer.classList.toggle('selectable', !state.editMode && state.tool === 'select');
    }
    el.btnOvEyedrop.classList.toggle('active', state.tool === 'eyedrop');
    el.btnOvEyedrop.setAttribute('aria-pressed', String(state.tool === 'eyedrop'));
    if (state.tool !== 'eyedrop') el.eyedropHud.hidden = true;
  }

  function getStageTopInDesk(view) {
    return view.stageEl.getBoundingClientRect().top - el.deskViewport.getBoundingClientRect().top + el.deskViewport.scrollTop;
  }

  function syncCurrentPageFromScroll() {
    if (state.scrollSyncLock || !state.pageViews.length) return;
    const desk = el.deskViewport;
    const midY = desk.scrollTop + desk.clientHeight * 0.42;
    let bestPage = state.currentPage, bestDist = Infinity;
    for (const v of state.pageViews) {
      const dist = Math.abs((getStageTopInDesk(v) + v.stageH / 2) - midY);
      if (dist < bestDist) { bestDist = dist; bestPage = v.pageNum; }
    }
    if (bestPage !== state.currentPage) {
      state.currentPage = bestPage;
      el.inpPageNum.value = String(bestPage);
      const v = state.pageViews[bestPage - 1];
      if (v) { state.pageBaseW = v.baseW; state.pageBaseH = v.baseH; }
      highlightActiveThumb(bestPage);
      updateUndoButtons();
      updateFooterSummary();
      updateDimensionsUI();
    }
  }

  function highlightActiveThumb(pageNum) {
    const mate = getSpreadMatePage(pageNum);
    let activeNode = null;
    el.thumbList.querySelectorAll('.thumb-item').forEach((node) => {
      const p = Number(node.dataset.page);
      const isMain = p === pageNum;
      node.classList.toggle('active', isMain);
      node.classList.toggle('active-mate', mate > 0 && p === mate);
      if (isMain) activeNode = node;
    });
    if (activeNode && !el.thumbRail.hidden && el.thumbList.clientHeight > 0) {
      const list = el.thumbList;
      if (activeNode.offsetTop < list.scrollTop + 16) list.scrollTo({ top: Math.max(0, activeNode.offsetTop - 20), behavior: 'smooth' });
      else if (activeNode.offsetTop + activeNode.offsetHeight > list.scrollTop + list.clientHeight - 16) {
        list.scrollTo({ top: activeNode.offsetTop + activeNode.offsetHeight - list.clientHeight + 20, behavior: 'smooth' });
      }
    }
  }

  function goToPage(num, smooth = true) {
    if (!state.pdfDoc || !state.pageViews.length) return;
    const p = clamp(Math.round(num), 1, state.pageCount);
    const view = state.pageViews[p - 1];
    if (!view) return;
    state.currentPage = p;
    state.pageBaseW = view.baseW;
    state.pageBaseH = view.baseH;
    el.inpPageNum.value = String(p);
    highlightActiveThumb(p);
    updateUndoButtons();
    updateFooterSummary();
    updateDimensionsUI();

    state.scrollSyncLock = true;
    el.deskViewport.scrollTo({ top: Math.max(0, getStageTopInDesk(view) - 16), behavior: smooth ? 'smooth' : 'auto' });
    ensurePageRendered(p);
    const mate = getSpreadMatePage(p);
    if (mate) ensurePageRendered(mate);
    setTimeout(() => { state.scrollSyncLock = false; }, smooth ? 350 : 60);
  }

  // ==========================================================================
  // THUMBNAILS & PAGE MANAGEMENT
  // ==========================================================================
  function updateThumbnailDims() {
    el.thumbList.querySelectorAll('.thumb-item').forEach((item) => {
      const p = Number(item.dataset.page);
      const dimEl = item.querySelector('.thumb-dim');
      if (!dimEl) return;
      const pInfo = state.prepress && state.prepress.pages ? state.prepress.pages[p - 1] : null;
      const v = state.pageViews[p - 1];
      const extra = getPageExtraRot(p - 1);
      const sw = extra === 90 || extra === 270;
      const wPt = pInfo ? (sw ? pInfo.trimVis.hPt : pInfo.trimVis.wPt) : (v ? v.baseW : 0);
      const hPt = pInfo ? (sw ? pInfo.trimVis.wPt : pInfo.trimVis.hPt) : (v ? v.baseH : 0);
      if (wPt > 0) dimEl.textContent = `${fmtDim(wPt)}×${fmtDim(hPt)}`;
    });
  }

  async function buildThumbnails() {
    const genSeq = ++state._thumbGenSeq;
    el.thumbList.innerHTML = '';
    if (!state.pdfDoc) return;
    for (let p = 1; p <= state.pageCount; p++) {
      if (genSeq !== state._thumbGenSeq || !state.pdfDoc) return;
      const item = document.createElement('div');
      item.className = 'thumb-item' + (p === state.currentPage ? ' active' : '');
      item.dataset.page = String(p);

      const wrap = document.createElement('div');
      wrap.className = 'thumb-canvas-wrap';
      const cv = document.createElement('canvas');
      wrap.appendChild(cv);

      const v = state.pageViews[p - 1];
      const dimTxt = v ? `${fmtDim(v.baseW)}×${fmtDim(v.baseH)}` : '';
      const meta = document.createElement('div');
      meta.className = 'thumb-meta';
      meta.innerHTML = `
        <span>${p} <em class="thumb-dim">${dimTxt}</em></span>
        <div class="thumb-tools">
          <button class="thumb-act" data-act="up" title="Μετακίνηση πάνω">↑</button>
          <button class="thumb-act" data-act="down" title="Μετακίνηση κάτω">↓</button>
          <button class="thumb-act" data-act="rot" title="Περιστροφή 90°">↻</button>
          <button class="thumb-act" data-act="dup" title="Αντιγραφή σελίδας">⧉</button>
          <button class="thumb-act del" data-act="del" title="Διαγραφή σελίδας">✕</button>
        </div>
      `;
      item.appendChild(wrap);
      item.appendChild(meta);
      item.addEventListener('click', (e) => {
        const actBtn = e.target.closest('.thumb-act');
        if (actBtn) { e.stopPropagation(); handlePageAction(p, actBtn.dataset.act); return; }
        goToPage(p, true);
        if (window.innerWidth <= 820) el.thumbRail.hidden = true;
      });
      el.thumbList.appendChild(item);
      renderThumbCanvas(p, cv, genSeq);
    }
  }

  async function renderThumbCanvas(pageNum, canvas, genSeq) {
    try {
      const myGen = genSeq !== undefined ? genSeq : state._thumbGenSeq;
      if (!state.pdfDoc || !canvas || myGen !== state._thumbGenSeq) return;
      const seq = (canvas._thumbSeq = (canvas._thumbSeq || 0) + 1);
      if (canvas._thumbTask) {
        const old = canvas._thumbTask;
        canvas._thumbTask = null;
        try { old.cancel(); } catch (_) {}
        try { await old.promise; } catch (_) {}
      }
      if (seq !== canvas._thumbSeq || myGen !== state._thumbGenSeq || !state.pdfDoc) return;
      const page = await state.pdfDoc.getPage(pageNum);
      if (seq !== canvas._thumbSeq || myGen !== state._thumbGenSeq || !state.pdfDoc) return;
      const vp0 = getEffectiveViewport(page, pageNum, 1);
      const vp = getEffectiveViewport(page, pageNum, 150 / Math.max(vp0.width, 1));
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const task = page.render({ canvasContext: ctx, viewport: vp });
      canvas._thumbTask = task;
      await task.promise;
      if (canvas._thumbTask === task) canvas._thumbTask = null;
    } catch (_) {}
  }

  // Instant zero-reload native pdf.js viewport rotation (works on 100% of Illustrator/PDF-X/CMYK/encrypted PDFs!)
  async function rotatePagesInstant(pageNums, deltaDeg = 90) {
    commitInlineEditor(true);
    if (!state.pdfDoc || !pageNums.length) return;
    if (!state.pageRotations || state.pageRotations.length !== state.pageCount) {
      state.pageRotations = Array.from({ length: state.pageCount }, () => 0);
    }
    for (const p of pageNums) {
      const idx = p - 1;
      if (idx < 0 || idx >= state.pageCount) continue;
      state.pageRotations[idx] = (getPageExtraRot(idx) + deltaDeg) % 360;
      delete state.pageObjects[idx];
      const v = state.pageViews[idx];
      if (v) v.renderedZoom = 0;
      state.searchIndexCache.delete(p);
    }
    state.dirty = true;
    for (const p of pageNums) {
      await ensurePageRendered(p);
      const thumbCv = el.thumbList.querySelector(`.thumb-item[data-page="${p}"] canvas`);
      if (thumbCv) renderThumbCanvas(p, thumbCv);
    }
    if (state.pageViews[0]) {
      state.pageBaseW = state.pageViews[0].baseW;
      state.pageBaseH = state.pageViews[0].baseH;
    }
    updatePageBadges();
    updateThumbnailDims();
    updateFooterSummary();
    updateDimensionsUI();
    showToast(pageNums.length > 1
      ? `Περιστροφή όλων των ${pageNums.length} σελίδων (+90°)`
      : `Περιστροφή σελίδας ${pageNums[0]} (${deltaDeg === 270 ? '−90°' : '+90°'})`);
  }

  async function handlePageAction(pageNum, act) {
    commitInlineEditor(true);
    const idx = pageNum - 1;
    if (!state.pdfDoc || !state.pdfBytes) return;
    if (act === 'rot' || act === 'rotL') {
      await rotatePagesInstant([pageNum], act === 'rotL' ? 270 : 90);
      return;
    }
    if (act === 'rotAll') {
      const all = Array.from({ length: state.pageCount }, (_, i) => i + 1);
      await rotatePagesInstant(all, 90);
      return;
    }
    try {
      const bytes = await getCurrentMutatedBytes();
      const srcDoc = await window.PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
      const n = srcDoc.getPageCount();
      // Preserve any pending instant rotations before structural page edits
      for (let i = 0; i < n; i++) {
        const extra = getPageExtraRot(i);
        if (extra) {
          const pg = srcDoc.getPage(i);
          pg.setRotation(window.PDFLib.degrees(((pg.getRotation().angle || 0) + extra) % 360));
        }
      }
      if (act === 'del') {
        if (n <= 1) { showToast('Δεν μπορείς να διαγράψεις τη μοναδική σελίδα.'); return; }
        srcDoc.removePage(idx);
        state.annotations.splice(idx, 1); state.undoStack.splice(idx, 1); state.redoStack.splice(idx, 1);
        stampPdfMetadata(srcDoc);
        await loadPdfBytes(await srcDoc.save(), state.fileName, { hasDiskPath: state.hasDiskPath, keepPage: clamp(state.currentPage > pageNum ? state.currentPage - 1 : state.currentPage, 1, n - 1), keepAnnotations: true, keepEditMode: state.editMode, markDirty: true });
        showToast(`Διαγράφηκε η σελίδα ${pageNum}`);
        return;
      }
      if (act === 'up' || act === 'down') {
        const target = act === 'up' ? idx - 1 : idx + 1;
        if (target < 0 || target >= n) return;
        const order = Array.from({ length: n }, (_, i) => i);
        [order[idx], order[target]] = [order[target], order[idx]];
        const outDoc = await window.PDFLib.PDFDocument.create();
        (await outDoc.copyPages(srcDoc, order)).forEach((p) => outDoc.addPage(p));
        stampPdfMetadata(outDoc);
        [state.annotations[idx], state.annotations[target]] = [state.annotations[target], state.annotations[idx]];
        [state.undoStack[idx], state.undoStack[target]] = [state.undoStack[target], state.undoStack[idx]];
        [state.redoStack[idx], state.redoStack[target]] = [state.redoStack[target], state.redoStack[idx]];
        await loadPdfBytes(await outDoc.save(), state.fileName, { hasDiskPath: state.hasDiskPath, keepPage: target + 1, keepAnnotations: true, keepEditMode: state.editMode, markDirty: true });
        return;
      }
      if (act === 'dup') {
        const outDoc = await window.PDFLib.PDFDocument.create();
        const order = [];
        for (let i = 0; i < n; i++) { order.push(i); if (i === idx) order.push(i); }
        (await outDoc.copyPages(srcDoc, order)).forEach((p) => outDoc.addPage(p));
        stampPdfMetadata(outDoc);
        state.annotations.splice(idx + 1, 0, clonePageAnnos(state.annotations[idx]));
        state.undoStack.splice(idx + 1, 0, []);
        state.redoStack.splice(idx + 1, 0, []);
        await loadPdfBytes(await outDoc.save(), state.fileName, { hasDiskPath: state.hasDiskPath, keepPage: pageNum + 1, keepAnnotations: true, keepEditMode: state.editMode, markDirty: true });
        showToast(`Αντιγράφηκε η σελίδα ${pageNum}`);
      }
    } catch (err) {
      console.error('Page action failed:', err);
      showToast('Σφάλμα κατά την αλλαγή σελίδας.');
    }
  }

  async function addBlankPage() {
    commitInlineEditor(true);
    if (!state.pdfBytes) { await createBlankA4Pdf(); return; }
    const doc = await window.PDFLib.PDFDocument.load(await getCurrentMutatedBytes());
    doc.addPage([state.pageBaseW || 595.28, state.pageBaseH || 841.89]);
    stampPdfMetadata(doc);
    state.annotations.push([]); state.undoStack.push([]); state.redoStack.push([]);
    await loadPdfBytes(await doc.save(), state.fileName, { hasDiskPath: state.hasDiskPath, keepPage: doc.getPageCount(), keepAnnotations: true, keepEditMode: state.editMode, markDirty: true });
    showToast('Προστέθηκε νέα κενή σελίδα');
  }

  // Interactive TrimBox / BleedBox Editor!
  function openPageBoxesModal() {
    if (!state.pdfDoc) return;
    const pInfo = getCurrentPageInfo();
    el.lblCurMediaBox.textContent = `${fmtDim(pInfo.mediaVis.wPt)} × ${fmtDim(pInfo.mediaVis.hPt)} ${state.unit}`;
    el.lblCurTrimBox.textContent = `${fmtDim(pInfo.trimVis.wPt)} × ${fmtDim(pInfo.trimVis.hPt)} ${state.unit}`;
    el.inpBleedMm.value = pInfo.bleedMm.max > 0.1 ? pInfo.bleedMm.min.toFixed(1) : '3';
    openModal(el.modalPageBoxes);
  }

  async function applyPageBoxes() {
    if (!state.pdfBytes) return;
    const bleedMm = clamp(parseFloat(el.inpBleedMm.value) || 0, 0, 20);
    const bleedPt = bleedMm * PP.MM_TO_PT;
    const expand = !!el.chkExpandMedia.checked;
    try {
      const pdfDoc = await window.PDFLib.PDFDocument.load(await getCurrentMutatedBytes());
      const pages = pdfDoc.getPages();
      const targets = state.boxScope === 'all' ? pages.map((_, i) => i) : [state.currentPage - 1];

      for (const idx of targets) {
        const pg = pages[idx];
        const mb = pg.getMediaBox();
        if (expand && bleedPt > 0) {
          pg.setMediaBox(mb.x - bleedPt, mb.y - bleedPt, mb.width + bleedPt * 2, mb.height + bleedPt * 2);
          pg.setCropBox(mb.x - bleedPt, mb.y - bleedPt, mb.width + bleedPt * 2, mb.height + bleedPt * 2);
          pg.setBleedBox(mb.x - bleedPt, mb.y - bleedPt, mb.width + bleedPt * 2, mb.height + bleedPt * 2);
          pg.setTrimBox(mb.x, mb.y, mb.width, mb.height);
        } else {
          const inset = Math.min(bleedPt, Math.min(mb.width, mb.height) * 0.25);
          pg.setBleedBox(mb.x, mb.y, mb.width, mb.height);
          pg.setTrimBox(mb.x + inset, mb.y + inset, Math.max(10, mb.width - inset * 2), Math.max(10, mb.height - inset * 2));
        }
      }
      stampPdfMetadata(pdfDoc);
      const out = await pdfDoc.save();
      closeModal(el.modalPageBoxes);
      state.showTrimBleed = true;
      el.btnOvBoxes.classList.add('active');
      el.btnOvBoxes.setAttribute('aria-pressed', 'true');
      await loadPdfBytes(out, state.fileName, { hasDiskPath: state.hasDiskPath, keepPage: state.currentPage, keepAnnotations: true, keepEditMode: state.editMode, markDirty: true });
      showToast(`Ενημερώθηκαν TrimBox & BleedBox (${bleedMm.toFixed(1)} mm)`);
    } catch (err) {
      console.error('Page boxes update error:', err);
      showToast('Σφάλμα ενημέρωσης TrimBox / BleedBox.');
    }
  }

  async function mergePdfFiles(files) {
    commitInlineEditor(true);
    if (!files || !files.length || !state.pdfBytes) return;
    try {
      setStatus('Ένωση PDF…');
      const baseDoc = await window.PDFLib.PDFDocument.load(await getCurrentMutatedBytes());
      let added = 0;
      for (const f of files) {
        const other = await window.PDFLib.PDFDocument.load(await f.arrayBuffer());
        (await baseDoc.copyPages(other, other.getPageIndices())).forEach((p) => {
          baseDoc.addPage(p);
          state.annotations.push([]); state.undoStack.push([]); state.redoStack.push([]);
          added++;
        });
      }
      stampPdfMetadata(baseDoc);
      await loadPdfBytes(await baseDoc.save(), state.fileName, { hasDiskPath: state.hasDiskPath, keepPage: state.currentPage, keepAnnotations: true, keepEditMode: state.editMode, markDirty: true });
      showToast(`Ενώθηκαν +${added} σελίδες στο PDF`);
    } catch (err) {
      console.error('Merge failed:', err);
      showToast('Αδυναμία ένωσης του PDF.');
    }
  }

  function parsePageRanges(expr, maxPage) {
    const out = [], seen = new Set();
    for (const part of String(expr || '').split(/[,;\s]+/).filter(Boolean)) {
      const m = part.match(/^(\d+)(?:-(\d+))?$/);
      if (!m) continue;
      let a = parseInt(m[1], 10), b = m[2] ? parseInt(m[2], 10) : a;
      if (a > b) [a, b] = [b, a];
      for (let p = Math.max(1, a); p <= Math.min(maxPage, b); p++) {
        if (!seen.has(p)) { seen.add(p); out.push(p - 1); }
      }
    }
    return out;
  }

  async function splitAndDownload() {
    commitInlineEditor(true);
    if (!state.pdfBytes) return;
    const indices = parsePageRanges(el.inpSplitRange.value, state.pageCount);
    if (!indices.length) { showToast('Δώσε έγκυρες σελίδες, π.χ. 1-3, 5'); return; }
    try {
      const bakedBytes = await buildVectorPdfBytes({ embedNotes: false });
      const src = await window.PDFLib.PDFDocument.load(bakedBytes);
      const outDoc = await window.PDFLib.PDFDocument.create();
      (await outDoc.copyPages(src, indices)).forEach((p) => outDoc.addPage(p));
      stampPdfMetadata(outDoc);
      const bytes = await outDoc.save();
      closeModal(el.modalSplit);
      await deliverOutputBytes(bytes, `${state.fileName.replace(/\.pdf$/i, '')}_pages.pdf`, true);
      showToast(`Εξήχθησαν ${indices.length} σελίδες (${formatBytes(bytes.byteLength)})`);
    } catch (err) {
      console.error('Split failed:', err);
      showToast('Σφάλμα κατά την εξαγωγή σελίδων.');
    }
  }

  // ==========================================================================
  // ANNOTATIONS, 8-HANDLE SELECTION HUD & PREPRESS OVERLAYS RENDERER
  // ==========================================================================
  function getPageAnnos(pageIdx = state.currentPage - 1) {
    if (!state.annotations[pageIdx]) state.annotations[pageIdx] = [];
    return state.annotations[pageIdx];
  }

  function fontSpecForAnno(a, ptSf) {
    if (ST && ST.fontSpecForText) return ST.fontSpecForText(a, ptSf);
    const fs = (a.size || 14) * ptSf;
    const weight = a.bold === false ? '400' : '600';
    const italic = a.italic ? 'italic ' : '';
    const fam = FONT_MAP[a.font || 'sans'] || FONT_MAP.sans;
    return `${italic}${weight} ${fs}px ${fam}`;
  }

  function measureAnnoBox(ctx, a, W, H, pageBaseW) {
    const sf = W / REF_PAGE_WIDTH;
    const ptSf = W / (pageBaseW || state.pageBaseW || 595.28);
    if (a.type === 'text') {
      let bx, by, bw, bh;
      if (ST && ST.measureStyledTextBlock) {
        const m = ST.measureStyledTextBlock(ctx, a, W, H, pageBaseW || state.pageBaseW || 595.28);
        bx = a.x * W - m.strokePad;
        by = a.y * H - m.strokePad;
        bw = m.blockW + 4 * m.ptSf + m.strokePad * 2;
        bh = m.totalH + 2 * m.ptSf + m.strokePad * 2;
      } else {
        const fs = (a.size || 14) * ptSf;
        ctx.save();
        ctx.font = fontSpecForAnno(a, ptSf);
        const lines = String(a.text || '').split('\n');
        let maxW = 24 * ptSf;
        for (const ln of lines) maxW = Math.max(maxW, ctx.measureText(ln).width);
        ctx.restore();
        const lh = fs * 1.24;
        bx = a.x * W; by = a.y * H;
        bw = maxW + 4 * ptSf; bh = Math.max(lh, lines.length * lh) + 2 * ptSf;
      }
      if (a.coverBox) {
        const cx = a.coverBox.x * W, cy = a.coverBox.y * H;
        const cw = a.coverBox.w * W, ch = a.coverBox.h * H;
        const rX = Math.max(bx + bw, cx + cw), rY = Math.max(by + bh, cy + ch);
        bx = Math.min(bx, cx); by = Math.min(by, cy);
        bw = rX - bx; bh = rY - by;
      }
      return { x: bx, y: by, w: bw, h: bh };
    }
    if (a.type === 'path' && a.nodes && a.nodes.length) {
      const nb = computeNodesBox(a.nodes);
      return { x: nb.x * W, y: nb.y * H, w: Math.max(6, nb.w * W), h: Math.max(6, nb.h * H) };
    }
    if (a.type === 'stamp') return { x: a.x * W, y: a.y * H, w: (a.w || 0.24) * W, h: (a.h || 0.068) * H };
    if (['whiteout', 'rect', 'ellipse', 'highlight', 'sign', 'image'].includes(a.type)) {
      return {
        x: Math.min(a.x, a.x + a.w) * W,
        y: Math.min(a.y, a.y + a.h) * H,
        w: Math.max(6, Math.abs(a.w) * W),
        h: Math.max(6, Math.abs(a.h) * H)
      };
    }
    if (a.type === 'arrow' || a.type === 'line') {
      const x1 = a.x1 * W, y1 = a.y1 * H, x2 = a.x2 * W, y2 = a.y2 * H;
      return { x: Math.min(x1, x2) - 8 * sf, y: Math.min(y1, y2) - 8 * sf, w: Math.abs(x2 - x1) + 16 * sf, h: Math.abs(y2 - y1) + 16 * sf };
    }
    if (a.type === 'pen' && a.pts && a.pts.length) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const pt of a.pts) {
        minX = Math.min(minX, pt[0] * W); minY = Math.min(minY, pt[1] * H);
        maxX = Math.max(maxX, pt[0] * W); maxY = Math.max(maxY, pt[1] * H);
      }
      const pad = 8 * sf;
      return { x: minX - pad, y: minY - pad, w: (maxX - minX) + pad * 2, h: (maxY - minY) + pad * 2 };
    }
    return { x: 0, y: 0, w: 0, h: 0 };
  }

  function isResizable(a) {
    return ['text', 'whiteout', 'rect', 'ellipse', 'path', 'highlight', 'sign', 'image', 'stamp'].includes(a.type);
  }

  function get8Handles(box, sf) {
    const pad = 3 * sf;
    const x1 = box.x - pad, y1 = box.y - pad;
    const x2 = box.x + box.w + pad, y2 = box.y + box.h + pad;
    const xm = (x1 + x2) / 2, ym = (y1 + y2) / 2;
    return [
      { id: 'nw', x: x1, y: y1 }, { id: 'n', x: xm, y: y1 }, { id: 'ne', x: x2, y: y1 },
      { id: 'e', x: x2, y: ym }, { id: 'se', x: x2, y: y2 }, { id: 's', x: xm, y: y2 },
      { id: 'sw', x: x1, y: y2 }, { id: 'w', x: x1, y: ym }
    ];
  }

  function getRotateHandle(box, sf) {
    const pad = 3 * sf;
    return { x: box.x + box.w / 2, y: box.y - pad - 20 * sf, stemY: box.y - pad };
  }

  function drawRotateLollipop(ctx, box, sf) {
    const rh = getRotateHandle(box, sf);
    ctx.save();
    ctx.strokeStyle = '#FC961F';
    ctx.lineWidth = Math.max(1.2, 1.4 * sf);
    ctx.beginPath();
    ctx.moveTo(rh.x, rh.stemY);
    ctx.lineTo(rh.x, rh.y);
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#FC961F';
    ctx.lineWidth = Math.max(1.6, 1.8 * sf);
    ctx.beginPath();
    ctx.arc(rh.x, rh.y, 4.8 * sf, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function traceNodesOnCtx(ctx, nodes, W, H) {
    ctx.beginPath();
    for (const nd of (nodes || [])) {
      if (nd.cmd === 'M') ctx.moveTo(nd.x * W, nd.y * H);
      else if (nd.cmd === 'L') ctx.lineTo(nd.x * W, nd.y * H);
      else if (nd.cmd === 'C') ctx.bezierCurveTo(nd.c1x * W, nd.c1y * H, nd.c2x * W, nd.c2y * H, nd.x * W, nd.y * H);
      else if (nd.cmd === 'Z') ctx.closePath();
    }
  }

  function drawPointNodesOverlay(ctx, nodes, W, H, sf, activeIdx) {
    if (!nodes || !nodes.length) return;
    ctx.save();
    // 1. Hairline vector path highlight
    traceNodesOnCtx(ctx, nodes, W, H);
    ctx.strokeStyle = '#FC961F';
    ctx.lineWidth = Math.max(1.3, 1.5 * sf);
    ctx.stroke();

    // 2. Bezier control tangent arms & circular handles
    let prevPt = null;
    for (let i = 0; i < nodes.length; i++) {
      const nd = nodes[i];
      if (nd.cmd === 'Z') continue;
      if (nd.cmd === 'C' && prevPt) {
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = Math.max(1, 1.1 * sf);
        ctx.beginPath();
        ctx.moveTo(prevPt.x * W, prevPt.y * H);
        ctx.lineTo(nd.c1x * W, nd.c1y * H);
        ctx.moveTo(nd.x * W, nd.y * H);
        ctx.lineTo(nd.c2x * W, nd.c2y * H);
        ctx.stroke();

        for (const [hx, hy] of [[nd.c1x * W, nd.c1y * H], [nd.c2x * W, nd.c2y * H]]) {
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = '#0284C7';
          ctx.lineWidth = 1.4 * sf;
          ctx.beginPath();
          ctx.arc(hx, hy, 4.0 * sf, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      prevPt = nd;
    }

    // 3. Crisp square anchor points!
    const asz = 8.2 * sf;
    for (let i = 0; i < nodes.length; i++) {
      const nd = nodes[i];
      if (nd.cmd === 'Z') continue;
      const ax = nd.x * W, ay = nd.y * H;
      const isAct = i === activeIdx;
      ctx.fillStyle = isAct ? '#FC961F' : '#FFFFFF';
      ctx.strokeStyle = isAct ? '#141519' : '#FC961F';
      ctx.lineWidth = 1.6 * sf;
      ctx.fillRect(ax - asz / 2, ay - asz / 2, asz, asz);
      ctx.strokeRect(ax - asz / 2, ay - asz / 2, asz, asz);
    }
    ctx.restore();
  }

  function drawHudPill(ctx, x, y, text, sf, bg = 'rgba(20, 21, 25, 0.92)', accent = '#FC961F') {
    const fs = Math.max(10, 11 * sf);
    ctx.save();
    ctx.font = `600 ${fs}px ui-monospace, "Cascadia Mono", Consolas, monospace`;
    const padX = 7 * sf, padY = 4 * sf;
    const tw = ctx.measureText(text).width;
    const rw = tw + padX * 2, rh = fs + padY * 2;
    const rx = clamp(x, 4 * sf, ctx.canvas.width - rw - 4 * sf);
    const ry = clamp(y, 4 * sf, ctx.canvas.height - rh - 4 * sf);
    ctx.fillStyle = bg;
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(1, 1.2 * sf);
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(rx, ry, rw, rh, 5 * sf);
    else ctx.rect(rx, ry, rw, rh);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, rx + padX, ry + rh / 2 + 0.5 * sf);
    ctx.restore();
  }

  function renderAnnoListToContext(ctx, W, H, list, opts = {}) {
    const sf = W / REF_PAGE_WIDTH;
    const pageBaseW = (opts.view && opts.view.baseW) || opts.pageBaseW || state.pageBaseW || 595.28;
    const ptSf = W / pageBaseW;

    for (const a of list) {
      if (a.hidden) continue;
      if (opts.hideId && a.id === opts.hideId) continue;
      if (a.type === 'note') {
        if (opts.embedNotes) drawEmbeddedStickyNote(ctx, a, W, H, sf);
        continue;
      }

      ctx.save();
      if (a.opacity !== undefined && a.opacity < 100) {
        ctx.globalAlpha = clamp(a.opacity / 100, 0.05, 1);
      }
      if (a.blendMode === 'multiply') {
        ctx.globalCompositeOperation = 'multiply';
      }
      if (a.shadow && a.type !== 'text') {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
        ctx.shadowBlur = Math.max(4, 10 * ptSf);
        ctx.shadowOffsetX = 2.5 * ptSf;
        ctx.shadowOffsetY = 3.5 * ptSf;
      }

      // Optional Rotation & True Horizontal/Vertical Mirror Flip around item center!
      const needRot = a.rot && Math.abs(a.rot) > 0.1;
      const needFlip = !!(a.flipH || a.flipV);
      if (needRot || needFlip) {
        const mb = measureAnnoBox(ctx, a, W, H, pageBaseW);
        ctx.translate(mb.x + mb.w / 2, mb.y + mb.h / 2);
        if (needRot) ctx.rotate((a.rot * Math.PI) / 180);
        if (needFlip) ctx.scale(a.flipH ? -1 : 1, a.flipV ? -1 : 1);
        ctx.translate(-(mb.x + mb.w / 2), -(mb.y + mb.h / 2));
      }

      const applyDash = (lw) => {
        if (ST && ST.strokeDashArray && a.strokeDash && a.strokeDash !== 'solid') {
          ctx.setLineDash(ST.strokeDashArray(a.strokeDash, lw));
          if (a.strokeDash === 'dotted') ctx.lineCap = 'round';
        }
      };

      if (a.type === 'whiteout') {
        const bx = Math.min(a.x, a.x + a.w) * W, by = Math.min(a.y, a.y + a.h) * H;
        ctx.fillStyle = a.color || '#FFFFFF';
        ctx.fillRect(bx, by, Math.abs(a.w) * W, Math.abs(a.h) * H);
      } else if (a.type === 'highlight') {
        const bx = Math.min(a.x, a.x + a.w) * W, by = Math.min(a.y, a.y + a.h) * H;
        ctx.globalAlpha *= 0.34;
        ctx.fillStyle = a.color || '#EAB308';
        ctx.fillRect(bx, by, Math.abs(a.w) * W, Math.abs(a.h) * H);
      } else if (a.type === 'rect') {
        const bx = Math.min(a.x, a.x + a.w) * W, by = Math.min(a.y, a.y + a.h) * H;
        const bw = Math.abs(a.w) * W, bh = Math.abs(a.h) * H;
        const fCol = a.fillColor !== undefined ? a.fillColor : (a.filled ? (a.color || '#000000') : null);
        const sCol = a.strokeColor !== undefined ? a.strokeColor : (!a.filled ? (a.color || '#000000') : null);
        const lw = Math.max(1, (a.stroke || 2) * ptSf);
        if (a.cornerRadius && a.cornerRadius > 0.005 && ST && ST.applyRoundedRectClipPath) {
          ST.applyRoundedRectClipPath(ctx, bx, by, bw, bh, a.cornerRadius);
          if (fCol) { ctx.fillStyle = fCol; ctx.fill(); }
          if (sCol) { ctx.strokeStyle = sCol; ctx.lineWidth = lw; applyDash(lw); ctx.stroke(); }
        } else {
          if (fCol) { ctx.fillStyle = fCol; ctx.fillRect(bx, by, bw, bh); }
          if (sCol) { ctx.strokeStyle = sCol; ctx.lineWidth = lw; applyDash(lw); ctx.strokeRect(bx, by, bw, bh); }
        }
      } else if (a.type === 'ellipse') {
        const bx = Math.min(a.x, a.x + a.w) * W, by = Math.min(a.y, a.y + a.h) * H;
        const bw = Math.abs(a.w) * W, bh = Math.abs(a.h) * H;
        ctx.beginPath();
        ctx.ellipse(bx + bw / 2, by + bh / 2, Math.max(1, bw / 2), Math.max(1, bh / 2), 0, 0, Math.PI * 2);
        const fCol = a.fillColor !== undefined ? a.fillColor : (a.filled ? (a.color || '#000000') : null);
        const sCol = a.strokeColor !== undefined ? a.strokeColor : (!a.filled ? (a.color || '#000000') : null);
        const lw = Math.max(1, (a.stroke || 2) * ptSf);
        if (fCol) { ctx.fillStyle = fCol; ctx.fill(); }
        if (sCol) { ctx.strokeStyle = sCol; ctx.lineWidth = lw; applyDash(lw); ctx.stroke(); }
      } else if ((a.type === 'roundrect' || a.type === 'polygon' || a.type === 'star') && ST) {
        const nodes = a.type === 'roundrect'
          ? ST.makeRoundedRectNodes(a.x, a.y, a.w, a.h, a.cornerRadius || 0.16)
          : ST.makePolygonNodes(a.x, a.y, a.w, a.h, a.type === 'star' ? 5 : 6, a.type === 'star' ? 0.44 : 1.0);
        if (nodes) {
          traceNodesOnCtx(ctx, nodes, W, H);
          const fCol = a.fillColor !== undefined ? a.fillColor : (a.filled ? (a.color || '#000000') : null);
          const sCol = a.strokeColor !== undefined ? a.strokeColor : (!a.filled ? (a.color || '#000000') : null);
          const lw = Math.max(1, (a.stroke || 2) * ptSf);
          if (fCol) { ctx.fillStyle = fCol; ctx.fill(); }
          if (sCol) { ctx.strokeStyle = sCol; ctx.lineWidth = lw; ctx.lineJoin = 'round'; applyDash(lw); ctx.stroke(); }
        }
      } else if (a.type === 'ink-draft' && a._liveNodes && a._liveNodes.length >= 2) {
        traceNodesOnCtx(ctx, a._liveNodes, W, H);
        if (a._liveFilled) {
          ctx.fillStyle = a.color || '#000000';
          ctx.fill('nonzero');
          if ((a.widthPt || 1.6) <= 1.3) {
            ctx.strokeStyle = a.color || '#000000';
            ctx.lineWidth = Math.max(0.4, 0.22 * ptSf);
            ctx.lineJoin = 'round';
            ctx.stroke();
          }
        } else {
          const lw = Math.max(0.6, (a.widthPt || 1.6) * ptSf);
          ctx.strokeStyle = a.color || '#000000';
          ctx.lineWidth = lw;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();
        }
      } else if (a.type === 'path' && a.nodes && a.nodes.length >= 2) {
        traceNodesOnCtx(ctx, a.nodes, W, H);
        const fCol = a.fillColor !== undefined ? a.fillColor : (a.filled ? (a.color || '#000000') : null);
        const sCol = a.strokeColor !== undefined ? a.strokeColor : (!a.filled ? (a.color || '#000000') : null);
        const lw = Math.max(0.6, (a.stroke || 1.6) * ptSf);
        if (fCol) {
          ctx.fillStyle = fCol;
          ctx.fill(a.evenOdd ? 'evenodd' : 'nonzero');
          if (a.isInkStroke && (a.brushWidthPt || a.stroke || 1.6) <= 1.3) {
            ctx.strokeStyle = fCol;
            ctx.lineWidth = Math.max(0.4, 0.22 * ptSf);
            ctx.lineJoin = 'round';
            ctx.stroke();
          }
        }
        if (sCol) {
          ctx.strokeStyle = sCol;
          ctx.lineWidth = lw;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          applyDash(lw);
          ctx.stroke();
        }
      } else if (a.type === 'line') {
        const x1 = a.x1 * W, y1 = a.y1 * H, x2 = a.x2 * W, y2 = a.y2 * H;
        const lw = Math.max(1, (a.stroke || 2) * ptSf);
        ctx.strokeStyle = a.strokeColor || a.color || '#000000';
        ctx.lineWidth = lw; ctx.lineCap = 'round';
        applyDash(lw);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      } else if (a.type === 'arrow') {
        const x1 = a.x1 * W, y1 = a.y1 * H, x2 = a.x2 * W, y2 = a.y2 * H;
        const lw = Math.max(1.5, (a.stroke || 2.5) * ptSf);
        ctx.strokeStyle = a.color || '#DC2626';
        ctx.fillStyle = a.color || '#DC2626';
        ctx.lineWidth = lw; ctx.lineCap = 'round';
        applyDash(lw);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.setLineDash([]);
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const head = Math.max(10 * ptSf, lw * 4.0);
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6.5), y2 - head * Math.sin(angle - Math.PI / 6.5));
        ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6.5), y2 - head * Math.sin(angle + Math.PI / 6.5));
        ctx.closePath(); ctx.fill();
      } else if (a.type === 'pen' && a.pts && a.pts.length > 1) {
        const lw = Math.max(1.2, (a.stroke || 2.5) * ptSf);
        ctx.strokeStyle = a.color || '#DC2626';
        ctx.lineWidth = lw;
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        applyDash(lw);
        ctx.beginPath();
        ctx.moveTo(a.pts[0][0] * W, a.pts[0][1] * H);
        for (let i = 1; i < a.pts.length; i++) ctx.lineTo(a.pts[i][0] * W, a.pts[i][1] * H);
        ctx.stroke();
      } else if (a.type === 'text') {
        if (ST && ST.drawStyledTextOnCtx) {
          ST.drawStyledTextOnCtx(ctx, a, W, H, pageBaseW);
        } else {
          const fs = (a.size || 14) * ptSf;
          ctx.font = fontSpecForAnno(a, ptSf);
          ctx.textBaseline = 'top';
          const lines = String(a.text || '').split('\n');
          const lh = fs * 1.24;
          if (a.coverBox) {
            ctx.fillStyle = a.bg || '#FFFFFF';
            const pad = 2.0 * ptSf;
            ctx.fillRect(a.coverBox.x * W - pad, a.coverBox.y * H - pad, a.coverBox.w * W + pad * 2, a.coverBox.h * H + pad * 2);
          }
          if (a.bg) {
            let maxW = 16 * ptSf;
            for (const ln of lines) maxW = Math.max(maxW, ctx.measureText(ln).width);
            ctx.fillStyle = a.bg;
            ctx.fillRect(a.x * W - 2 * ptSf, a.y * H - 1 * ptSf, maxW + 6 * ptSf, lines.length * lh + 2 * ptSf);
          }
          ctx.fillStyle = a.color || '#000000';
          lines.forEach((ln, i) => ctx.fillText(ln, a.x * W + 1 * ptSf, a.y * H + i * lh));
        }
      } else if (a.type === 'stamp') {
        const bx = a.x * W, by = a.y * H, bw = (a.w || 0.24) * W, bh = (a.h || 0.068) * H;
        const col = a.color || '#059669';
        ctx.translate(bx + bw / 2, by + bh / 2);
        ctx.rotate(-0.075);
        ctx.strokeStyle = col; ctx.fillStyle = col;
        ctx.lineWidth = Math.max(2, 2.8 * sf); ctx.globalAlpha *= 0.88;
        ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
        ctx.lineWidth = Math.max(1, 1 * sf);
        ctx.strokeRect(-bw / 2 + 3.5 * sf, -bh / 2 + 3.5 * sf, bw - 7 * sf, bh - 7 * sf);
        const fontPx = Math.min(bh * 0.46, (bw * 0.84) / Math.max(4, String(a.text || '').length * 0.65));
        ctx.font = `800 ${fontPx}px "Segoe UI", Arial, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(a.text || '').toUpperCase(), 0, 1 * sf);
      } else if ((a.type === 'sign' || a.type === 'image') && a.src) {
        const img = opts.preloadedImages ? opts.preloadedImages.get(a.src) : getCachedImage(a.src);
        if (img && img.complete && img.naturalWidth > 0) {
          const bx = Math.min(a.x, a.x + a.w) * W, by = Math.min(a.y, a.y + a.h) * H;
          const bw = Math.abs(a.w) * W, bh = Math.abs(a.h) * H;
          if (a.clipShape === 'ellipse') {
            ctx.beginPath();
            ctx.ellipse(bx + bw / 2, by + bh / 2, Math.max(1, bw / 2), Math.max(1, bh / 2), 0, 0, Math.PI * 2);
            ctx.closePath();
            ctx.clip();
          } else if (a.clipShape === 'roundrect' && ST && ST.applyRoundedRectClipPath) {
            ST.applyRoundedRectClipPath(ctx, bx, by, bw, bh, 0.14);
            ctx.clip();
          }
          ctx.drawImage(img, bx, by, bw, bh);
        }
      }
      ctx.restore();
    }

    if (state.watermark && state.watermark.text) drawDocumentWatermark(ctx, W, H, sf, state.watermark);
    if (state.pageNumbers && opts.pageNum) drawDocumentPageNumber(ctx, W, H, sf, state.pageNumbers, opts.pageNum, opts.pageCount || state.pageCount);

    // Search highlights (Nilly Amber!)
    if (opts.drawSearch && state.searchMatches.length && opts.pageNum) {
      state.searchMatches.forEach((m, i) => {
        if (m.page !== opts.pageNum) return;
        const isActive = i === state.searchIdx;
        ctx.save();
        ctx.fillStyle = isActive ? 'rgba(252, 150, 31, 0.50)' : 'rgba(250, 204, 21, 0.34)';
        ctx.strokeStyle = isActive ? '#FC961F' : 'transparent';
        ctx.lineWidth = 2 * sf;
        for (const box of m.boxes) {
          const rx = box.x * W - 1.5 * sf, ry = box.y * H - 1 * sf;
          ctx.fillRect(rx, ry, box.w * W + 3 * sf, box.h * H + 2 * sf);
          if (isActive) ctx.strokeRect(rx, ry, box.w * W + 3 * sf, box.h * H + 2 * sf);
        }
        ctx.restore();
      });
    }

    // PREPRESS VISUAL OVERLAYS (Screen-Only — NEVER baked into saved PDF!)
    if (opts.drawOverlays && opts.pageNum) {
      drawPrepressOverlays(ctx, W, H, sf, opts.pageNum);
    }

    // SUBTLE ACROBAT-STYLE HOVER HIGHLIGHT FOR NATIVE PDF OBJECTS (Zero permanent clutter!)
    if (opts.drawOverlays && state.editMode && state.hoveredNativeObj && state.hoveredNativeObj.pageIdx === (opts.pageNum - 1) && !state.dragging &&
        !(state.selectedNativeObj && state.selectedNativeObj.id === state.hoveredNativeObj.id)) {
      const hv = state.hoveredNativeObj;
      ctx.save();
      ctx.strokeStyle = hv.kind === 'pdf-image' ? 'rgba(56, 189, 248, 0.85)' : 'rgba(252, 150, 31, 0.72)';
      ctx.fillStyle = hv.kind === 'pdf-image' ? 'rgba(56, 189, 248, 0.06)' : 'rgba(252, 150, 31, 0.06)';
      ctx.lineWidth = Math.max(1.1, 1.3 * sf);
      ctx.setLineDash([4 * sf, 3 * sf]);
      const hx = hv.x * W - 2 * sf, hy = hv.y * H - 2 * sf, hw = hv.w * W + 4 * sf, hh = hv.h * H + 4 * sf;
      ctx.fillRect(hx, hy, hw, hh);
      ctx.strokeRect(hx, hy, hw, hh);
      ctx.restore();
    }

    // ACTIVE INTERACTIVE IMAGE CROP OVERLAY (v2.5.0!)
    if (opts.drawOverlays && ST && state.cropState && state.cropState.pageIdx === (opts.pageNum - 1) && opts.view) {
      ST.drawCropOverlayOnCtx(ctx, state.cropState, W, H, sf, opts.view.baseW, opts.view.baseH, state.unit, fmtDim);
    }

    // ACTIVE SELECTION FRAME FOR OVERLAY ANNOTATIONS (8 Handles + Rotation Lollipop + Live mm HUD!)
    const cropOnPage = opts.drawOverlays && state.cropState && state.cropState.pageIdx === (opts.pageNum - 1);
    const pointEditOnPage = opts.drawOverlays && state.activePointTarget && state.activePointTarget.pageIdx === (opts.pageNum - 1);
    if (!cropOnPage && opts.selectedIds && opts.selectedIds.length && opts.view && !(pointEditOnPage && state.activePointTarget.source === 'anno')) {
      const selItems = list.filter((it) => opts.selectedIds.includes(it.id) && it.type !== 'note');
      if (selItems.length) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        ctx.save();
        for (const sel of selItems) {
          const box = measureAnnoBox(ctx, sel, W, H, pageBaseW);
          minX = Math.min(minX, box.x); minY = Math.min(minY, box.y);
          maxX = Math.max(maxX, box.x + box.w); maxY = Math.max(maxY, box.y + box.h);
          ctx.strokeStyle = '#FC961F';
          ctx.lineWidth = Math.max(1.5, 1.8 * sf);
          ctx.setLineDash([5 * sf, 3 * sf]);
          ctx.strokeRect(box.x - 3 * sf, box.y - 3 * sf, box.w + 6 * sf, box.h + 6 * sf);
          ctx.setLineDash([]);
        }

        const combBox = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
        if (selItems.length > 1) {
          ctx.strokeStyle = '#FC961F';
          ctx.lineWidth = Math.max(1.5, 2 * sf);
          ctx.strokeRect(combBox.x - 5 * sf, combBox.y - 5 * sf, combBox.w + 10 * sf, combBox.h + 10 * sf);
        } else if (isResizable(selItems[0])) {
          const hs = 8.5 * sf;
          for (const h of get8Handles(combBox, sf)) {
            ctx.fillStyle = '#FC961F';
            ctx.strokeStyle = '#141519';
            ctx.lineWidth = 1.4 * sf;
            ctx.fillRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
            ctx.strokeRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
          }
          drawRotateLollipop(ctx, combBox, sf);
        }
        ctx.restore();

        // Floating Live Dimension HUD
        const wPt = (combBox.w / W) * opts.view.baseW;
        const hPt = (combBox.h / H) * opts.view.baseH;
        const xPt = (combBox.x / W) * opts.view.baseW;
        const yPt = (combBox.y / H) * opts.view.baseH;
        const single = selItems.length === 1 ? selItems[0] : null;
        const extraInfo = single && single.type === 'text' ? ` · ${Math.round(single.size || 14)}pt` : '';
        const rotInfo = single && single.rot ? ` · ${Math.round(single.rot)}°` : '';
        const prefix = selItems.length > 1 ? `Σύνολο (${selItems.length}): ` : '';
        const hudText = `${prefix}${fmtDim(wPt)} × ${fmtDim(hPt)} ${state.unit}${extraInfo}${rotInfo}`;
        drawHudPill(ctx, combBox.x, combBox.y - 46 * sf, hudText, sf);
      }
    }

    // ACTIVE SELECTION FRAME FOR NATIVE PDF/CDR/AI OBJECTS (Single & Multi-Select — 8 Handles + Rotate + 60fps EvenOdd Drag Preview!)
    if (!cropOnPage && opts.drawOverlays && opts.view && !(pointEditOnPage && state.activePointTarget.source === 'native')) {
      const selNatives = getSelectedNativeObjects().filter((n) => n && n.pageIdx === (opts.pageNum - 1) && n.curBox);
      if (selNatives.length) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        ctx.save();
        for (const sn of selNatives) {
          const b = sn.curBox;
          const pxBox = { x: b.x * W, y: b.y * H, w: b.w * W, h: b.h * H };
          minX = Math.min(minX, pxBox.x); minY = Math.min(minY, pxBox.y);
          maxX = Math.max(maxX, pxBox.x + pxBox.w); maxY = Math.max(maxY, pxBox.y + pxBox.h);
          const isPreviewing = (state.nativeDragPreviews && state.nativeDragPreviews.has(sn.id))
            || (state.nativeDragPreview && state.nativeDragPreview.id === sn.id);
          if (sn.kind === 'pdf-path' && isPreviewing && sn.nodes) {
            traceNodesOnCtx(ctx, sn.nodes, W, H);
            const eo = sn.paintOp && sn.paintOp.endsWith('*');
            if (sn.hasFill) { ctx.fillStyle = sn.fillHex || '#FC961F'; ctx.globalAlpha = 0.88; ctx.fill(eo ? 'evenodd' : 'nonzero'); ctx.globalAlpha = 1; }
            ctx.strokeStyle = sn.hasStroke ? (sn.strokeHex || '#FC961F') : '#FC961F';
            ctx.lineWidth = Math.max(1.2, (sn.hasStroke ? (sn.lineWidthPt || 1) : 1.0) * ptSf);
            ctx.stroke();
          }
          if (sn.kind === 'pdf-image' && isPreviewing) {
            ctx.save();
            ctx.translate(pxBox.x + pxBox.w / 2, pxBox.y + pxBox.h / 2);
            if (sn.rot) ctx.rotate((sn.rot * Math.PI) / 180);
            ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
            ctx.fillRect(-pxBox.w / 2, -pxBox.h / 2, pxBox.w, pxBox.h);
            ctx.restore();
          }
          const accentCol = sn.kind === 'pdf-image' ? '#38BDF8' : '#FC961F';
          ctx.strokeStyle = accentCol;
          ctx.lineWidth = Math.max(1.3, (selNatives.length > 1 ? 1.35 : 1.8) * sf);
          ctx.setLineDash([5 * sf, 3 * sf]);
          ctx.strokeRect(pxBox.x - 3 * sf, pxBox.y - 3 * sf, pxBox.w + 6 * sf, pxBox.h + 6 * sf);
          ctx.setLineDash([]);
        }
        const combPx = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
        const singleSn = selNatives.length === 1 ? selNatives[0] : null;
        const accentCol = singleSn && singleSn.kind === 'pdf-image' ? '#38BDF8' : '#FC961F';
        if (selNatives.length > 1) {
          ctx.strokeStyle = '#FC961F';
          ctx.lineWidth = Math.max(1.6, 2 * sf);
          ctx.strokeRect(combPx.x - 5 * sf, combPx.y - 5 * sf, combPx.w + 10 * sf, combPx.h + 10 * sf);
        } else {
          const hs = 8.5 * sf;
          for (const h of get8Handles(combPx, sf)) {
            ctx.fillStyle = accentCol;
            ctx.strokeStyle = '#141519';
            ctx.lineWidth = 1.4 * sf;
            ctx.fillRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
            ctx.strokeRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
          }
          drawRotateLollipop(ctx, combPx, sf);
        }
        ctx.restore();

        const wPt = (combPx.w / W) * opts.view.baseW, hPt = (combPx.h / H) * opts.view.baseH;
        const tag = singleSn
          ? (singleSn.kind === 'pdf-image'
            ? `Εικόνα${singleSn.dpi ? ' ' + singleSn.dpi + ' DPI' : ''}`
            : `Διάνυσμα (${(singleSn.nodes || []).filter((n) => n.cmd !== 'Z').length} σημεία)`)
          : `Επιλογή (${selNatives.length} αντικ.)`;
        const rotStr = singleSn && singleSn.rot ? ` · ${Math.round(singleSn.rot)}°` : '';
        drawHudPill(ctx, combPx.x, combPx.y - 46 * sf, `${tag} · ${fmtDim(wPt)} × ${fmtDim(hPt)} ${state.unit}${rotStr}`, sf, 'rgba(20, 21, 25, 0.92)', accentCol);
      }
    }

    // DIRECT ANCHOR-POINT & BEZIER NODE EDITOR OVERLAY (`Σημεία` mode!)
    if (pointEditOnPage && opts.view) {
      const ptNodes = getActivePointTargetNodes();
      if (ptNodes && ptNodes.length) {
        // If dragging a native path's anchor point, preview filled/stroked shape live!
        if (state.activePointTarget.source === 'native' && state.nativeDragPreview && state.nativeDragPreview.nodes) {
          const sn = getSelectedNativeObject();
          if (sn) {
            ctx.save();
            traceNodesOnCtx(ctx, state.nativeDragPreview.nodes, W, H);
            if (sn.hasFill) { ctx.fillStyle = sn.fillHex || '#FC961F'; ctx.globalAlpha = 0.42; ctx.fill(); ctx.globalAlpha = 1; }
            if (sn.hasStroke) { ctx.strokeStyle = sn.strokeHex || '#FC961F'; ctx.lineWidth = Math.max(1.2, (sn.lineWidthPt || 1) * ptSf); ctx.stroke(); }
            ctx.restore();
          }
        }
        drawPointNodesOverlay(ctx, ptNodes, W, H, sf, state.activePointTarget.activeNodeIdx);
        const nb = computeNodesBox(ptNodes);
        const anchorCount = ptNodes.filter((n) => n.cmd !== 'Z').length;
        drawHudPill(ctx, nb.x * W, nb.y * H - 30 * sf, `Σημεία (${anchorCount}) · Σύρε κόμβους/λαβές · Alt+Κλικ διαγραφή`, sf);
      }
    }

    // Live Draft Dimension HUD while drawing a new shape/whiteout!
    if (opts.drawOverlays && state.draftAnno && state.dragPageIdx === (opts.pageNum - 1) && opts.view) {
      const db = measureAnnoBox(ctx, state.draftAnno, W, H, pageBaseW);
      if (db.w > 4 || db.h > 4) {
        const wPt = (db.w / W) * opts.view.baseW;
        const hPt = (db.h / H) * opts.view.baseH;
        drawHudPill(ctx, db.x, db.y - 26 * sf, `${fmtDim(wPt)} × ${fmtDim(hPt)} ${state.unit}`, sf);
      }
    }

    // Studio v2.2.0: Active Bezier Pen Tool Live Preview & Page Drag-out Guides!
    if (opts.drawOverlays && ST && state.bezierPen && state.bezierPen.pageIdx === (opts.pageNum - 1)) {
      ST.drawPenToolOverlay(ctx, state.bezierPen, W, H, sf, state.strokeColor || state.color, state.fillColor);
      const nA = state.bezierPen.anchors.length;
      drawHudPill(ctx, 10 * sf, 10 * sf, `Πένα Bezier (${nA} κόμβοι) · Κλικ = γωνία · Σύρε = καμπύλη · Enter = τέλος · Esc = ακύρωση`, sf);
    }
    if (opts.drawOverlays && ST && state.showRulers && state.guides && state.guides[opts.pageNum - 1] && opts.view) {
      const actG = (state.guideDrag && state.guideDrag.pageIdx === (opts.pageNum - 1)) ? state.guideDrag.guideIdx : -1;
      ST.drawGuidesOnPage(ctx, state.guides[opts.pageNum - 1], W, H, sf, opts.view.baseW, opts.view.baseH, state.unit, fmtDim, actG);
    }

    // Multi-Select Marquee Box
    if (opts.drawOverlays && state.marquee && state.marquee.pageIdx === (opts.pageNum - 1)) {
      const m = state.marquee;
      const mx = Math.min(m.x1, m.x2) * W, my = Math.min(m.y1, m.y2) * H;
      const mw = Math.abs(m.x2 - m.x1) * W, mh = Math.abs(m.y2 - m.y1) * H;
      ctx.save();
      ctx.fillStyle = 'rgba(252, 150, 31, 0.14)';
      ctx.strokeStyle = '#FC961F';
      ctx.lineWidth = Math.max(1.2, 1.5 * sf);
      ctx.setLineDash([4 * sf, 3 * sf]);
      ctx.fillRect(mx, my, mw, mh);
      ctx.strokeRect(mx, my, mw, mh);
      ctx.restore();
    }

    // Interactive Ruler / Measure Overlay
    if (opts.drawOverlays && state.measureLine && state.measureLine.pageIdx === (opts.pageNum - 1) && opts.view) {
      const ml = state.measureLine;
      const x1 = ml.x1 * W, y1 = ml.y1 * H, x2 = ml.x2 * W, y2 = ml.y2 * H;
      ctx.save();
      ctx.strokeStyle = 'rgba(252, 150, 31, 0.45)';
      ctx.lineWidth = Math.max(1, 1.2 * sf);
      ctx.setLineDash([4 * sf, 3 * sf]);
      ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
      ctx.setLineDash([]);
      ctx.strokeStyle = '#FC961F';
      ctx.lineWidth = Math.max(1.8, 2 * sf);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      for (const [px, py] of [[x1, y1], [x2, y2]]) {
        ctx.fillStyle = '#FC961F'; ctx.strokeStyle = '#141519'; ctx.lineWidth = 1.4 * sf;
        ctx.beginPath(); ctx.arc(px, py, 4 * sf, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.restore();

      const dxPt = Math.abs(ml.x2 - ml.x1) * opts.view.baseW;
      const dyPt = Math.abs(ml.y2 - ml.y1) * opts.view.baseH;
      const distPt = Math.hypot(dxPt, dyPt);
      const ang = (Math.atan2((ml.y2 - ml.y1) * opts.view.baseH, (ml.x2 - ml.x1) * opts.view.baseW) * 180 / Math.PI).toFixed(1);
      const txt = `W ${fmtDim(dxPt)} × H ${fmtDim(dyPt)} ${state.unit} · D ${fmtDim(distPt)} ${state.unit} · ${ang}°`;
      drawHudPill(ctx, (x1 + x2) / 2 - 90 * sf, Math.min(y1, y2) - 28 * sf, txt, sf);
      if (el.lblMeasureLive) el.lblMeasureLive.textContent = txt;
    }
  }

  function drawPrepressOverlays(ctx, W, H, sf, pageNum) {
    const pp = state.prepress;
    if (!pp) return;

    // 1. TrimBox (Emerald), BleedBox (Magenta dashed) & Safe Zone 3mm (Amber dotted)
    if (state.showTrimBleed && pp.pages && pp.pages[pageNum - 1]) {
      const pInfo = pp.pages[pageNum - 1];
      ctx.save();
      if (pInfo.bleedNorm && pInfo.bleedMm.max > 0.05) {
        const bn = pInfo.bleedNorm;
        ctx.strokeStyle = '#F92672';
        ctx.lineWidth = Math.max(1.5, 1.6 * sf);
        ctx.setLineDash([6 * sf, 4 * sf]);
        ctx.strokeRect(bn.x * W + 1, bn.y * H + 1, bn.w * W - 2, bn.h * H - 2);
      }
      if (pInfo.trimNorm) {
        const tn = pInfo.trimNorm;
        const tx = tn.x * W, ty = tn.y * H, tw = tn.w * W, th = tn.h * H;
        ctx.setLineDash([]);
        ctx.strokeStyle = '#10B981';
        ctx.lineWidth = Math.max(1.6, 1.8 * sf);
        ctx.strokeRect(tx, ty, tw, th);

        // 3 mm Safe Zone inside TrimBox!
        const safePxX = (3 * PP.MM_TO_PT / (pInfo.cropVis.wPt || 1)) * W;
        const safePxY = (3 * PP.MM_TO_PT / (pInfo.cropVis.hPt || 1)) * H;
        if (tw > safePxX * 2.5 && th > safePxY * 2.5) {
          ctx.strokeStyle = 'rgba(252, 150, 31, 0.85)';
          ctx.lineWidth = Math.max(1.2, 1.3 * sf);
          ctx.setLineDash([3 * sf, 4 * sf]);
          ctx.strokeRect(tx + safePxX, ty + safePxY, tw - safePxX * 2, th - safePxY * 2);
        }
        ctx.setLineDash([]);
        drawHudPill(ctx, tx + 6 * sf, ty + 6 * sf, `TRIM ${fmtDim(pInfo.trimVis.wPt)}×${fmtDim(pInfo.trimVis.hPt)} ${state.unit} · Safe 3mm`, sf, 'rgba(16, 185, 129, 0.92)', '#064E3B');
      }
      ctx.restore();
    }

    // 2. RGB Object Finder Highlight Boxes (Glowing Magenta!)
    if (state.showRgbOverlay && pp.rgbObjects && pp.rgbObjects.length) {
      pp.rgbObjects.forEach((obj, idx) => {
        if (obj.page !== pageNum || !obj.normBox) return;
        const b = obj.normBox;
        const rx = b.x * W, ry = b.y * H, rw = Math.max(12 * sf, b.w * W), rh = Math.max(12 * sf, b.h * H);
        ctx.save();
        ctx.fillStyle = 'rgba(249, 38, 114, 0.18)';
        ctx.strokeStyle = '#F92672';
        ctx.lineWidth = Math.max(2, 2.2 * sf);
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.restore();
        drawHudPill(ctx, rx, ry - 20 * sf, `RGB #${idx + 1}`, sf, '#F92672', '#FFFFFF');
      });
    }

    // 3. Low-DPI Image Highlights (< 300 DPI)
    if (state.showLowDpiOverlay && pp.lowDpiAll && pp.lowDpiAll.length) {
      for (const im of pp.lowDpiAll) {
        if (im.page !== pageNum || !im.normBox) continue;
        const b = im.normBox;
        const rx = b.x * W, ry = b.y * H, rw = Math.max(16 * sf, b.w * W), rh = Math.max(16 * sf, b.h * H);
        const col = im.dpiStatus === 'crit' ? '#F92672' : '#F59E0B';
        ctx.save();
        ctx.fillStyle = im.dpiStatus === 'crit' ? 'rgba(249, 38, 114, 0.16)' : 'rgba(245, 158, 11, 0.16)';
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(2, 2.2 * sf);
        ctx.setLineDash([6 * sf, 3 * sf]);
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.restore();
        drawHudPill(ctx, rx + 4 * sf, ry + 4 * sf, `${im.minDpi} DPI (${im.pxW}×${im.pxH})`, sf, 'rgba(20, 21, 25, 0.92)', col);
      }
    }

    // 4. Pulse Target Ring when clicking an item in Prepress Inspector!
    if (state.focusFlash && state.focusFlash.page === pageNum && state.focusFlash.normBox) {
      const rem = (state.focusFlash.until - performance.now()) / 2000;
      if (rem > 0) {
        const b = state.focusFlash.normBox;
        const pulse = 4 * sf + Math.sin(rem * Math.PI * 6) * 4 * sf;
        ctx.save();
        ctx.strokeStyle = '#FC961F';
        ctx.lineWidth = Math.max(3, 3.5 * sf);
        ctx.shadowColor = '#FC961F';
        ctx.shadowBlur = 14 * sf;
        ctx.strokeRect(b.x * W - pulse, b.y * H - pulse, b.w * W + pulse * 2, b.h * H + pulse * 2);
        ctx.restore();
      }
    }
  }

  function drawEmbeddedStickyNote(ctx, note, W, H, sf) {
    const px = clamp(note.x * W, 12 * sf, W - 210 * sf);
    const py = clamp(note.y * H, 12 * sf, H - 70 * sf);
    const maxW = 196 * sf, fs = 11.5 * sf;
    ctx.save();
    ctx.font = `500 ${fs}px "Segoe UI", Arial, sans-serif`;
    const lines = []; let cur = '';
    for (const w of String(note.text || '').split(/\s+/)) {
      const test = cur ? cur + ' ' + w : w;
      if (ctx.measureText(test).width > maxW - 16 * sf && cur) { lines.push(cur); cur = w; }
      else cur = test;
    }
    if (cur) lines.push(cur);
    const bh = Math.max(30 * sf, lines.length * (fs * 1.35) + 14 * sf);
    ctx.fillStyle = '#FEF3C7'; ctx.strokeStyle = '#D97706'; ctx.lineWidth = 1.5 * sf;
    ctx.fillRect(px, py, maxW, bh); ctx.strokeRect(px, py, maxW, bh);
    ctx.fillStyle = '#111827'; ctx.textBaseline = 'top';
    lines.forEach((ln, i) => ctx.fillText(ln, px + 8 * sf, py + 7 * sf + i * fs * 1.35));
    ctx.restore();
  }

  function drawDocumentWatermark(ctx, W, H, sf, wm) {
    ctx.save();
    ctx.globalAlpha = clamp((wm.opacity || 18) / 100, 0.05, 0.65);
    ctx.fillStyle = wm.color || '#64748B';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const txt = String(wm.text || '');
    if (wm.style === 'tile') {
      ctx.font = `700 ${22 * sf}px "Segoe UI", Arial, sans-serif`;
      const stepX = Math.max(220 * sf, ctx.measureText(txt).width + 72 * sf), stepY = 150 * sf;
      ctx.translate(W / 2, H / 2); ctx.rotate(-Math.PI / 5);
      for (let y = -H; y <= H; y += stepY) for (let x = -W; x <= W; x += stepX) ctx.fillText(txt, x, y);
    } else {
      const targetW = W * (wm.style === 'diag' ? 0.92 : 0.80);
      let fs = 54 * sf;
      ctx.font = `800 ${fs}px "Segoe UI", Arial, sans-serif`;
      const measured = ctx.measureText(txt).width || 1;
      if (measured > targetW) { fs = Math.max(14 * sf, fs * (targetW / measured)); ctx.font = `800 ${fs}px "Segoe UI", Arial, sans-serif`; }
      ctx.translate(W / 2, H / 2);
      if (wm.style === 'diag') ctx.rotate(-Math.PI / 4.5);
      ctx.fillText(txt, 0, 0);
    }
    ctx.restore();
  }

  function drawDocumentPageNumber(ctx, W, H, sf, pn, pageNum, pageCount) {
    const label = pn.fmt === 'num' ? String(pageNum) : `${pageNum} / ${pageCount}`;
    const marginX = 36 * sf, y = H - 24 * sf;
    ctx.save();
    ctx.font = `600 ${12 * sf}px "Segoe UI", Arial, sans-serif`;
    ctx.fillStyle = '#475569'; ctx.textBaseline = 'middle';
    ctx.textAlign = pn.pos === 'left' ? 'left' : (pn.pos === 'right' ? 'right' : 'center');
    ctx.fillText(label, pn.pos === 'left' ? marginX : (pn.pos === 'right' ? W - marginX : W / 2), y);
    ctx.restore();
  }

  function drawAnnotationsForPage(pageIdx) {
    const view = state.pageViews[pageIdx];
    if (!view || !view.annoCanvas.width) return;
    const ctx = view.annoCanvas.getContext('2d');
    ctx.clearRect(0, 0, view.annoCanvas.width, view.annoCanvas.height);

    const list = getPageAnnos(pageIdx).slice();
    if (state.draftAnno && state.dragPageIdx === pageIdx) list.push(state.draftAnno);
    renderAnnoListToContext(ctx, view.annoCanvas.width, view.annoCanvas.height, list, {
      selectedIds: state.selectedPageIdx === pageIdx ? state.selectedIds : [],
      hideId: (state.inlineEditor && state.inlineEditor.pageIdx === pageIdx) ? state.inlineEditor.existingId : null,
      drawSearch: true,
      drawOverlays: true,
      embedNotes: false,
      pageNum: pageIdx + 1,
      pageCount: state.pageCount,
      view
    });
  }

  function redrawVisibleAnnotations() {
    for (const v of state.pageViews) {
      if (v.renderedZoom > 0) drawAnnotationsForPage(v.pageIdx);
    }
  }

  // ==========================================================================
  // WYSIWYG DIRECT INLINE TEXT EDITOR & SMART COLOR SAMPLING
  // ==========================================================================
  function samplePixelRgb(view, nx, ny) {
    try {
      const cv = view.pdfCanvas;
      if (!cv.width || !cv.height) return null;
      const ctx = cv.getContext('2d');
      const px = clamp(Math.floor(nx * cv.width), 0, cv.width - 1);
      const py = clamp(Math.floor(ny * cv.height), 0, cv.height - 1);
      const d = ctx.getImageData(px, py, 1, 1).data;
      return { r: d[0], g: d[1], b: d[2], hex: PP.rgbToHex(d[0], d[1], d[2]) };
    } catch (_) { return null; }
  }

  function sampleTextColors(view, nx, ny, nw, nh) {
    try {
      const cv = view.pdfCanvas;
      if (!cv.width || !cv.height) return { bg: '#FFFFFF', fg: '#000000' };
      const ctx = cv.getContext('2d');
      const x1 = clamp(Math.floor(nx * cv.width), 0, cv.width - 1);
      const y1 = clamp(Math.floor(ny * cv.height), 0, cv.height - 1);
      const x2 = clamp(Math.ceil((nx + nw) * cv.width), x1 + 2, cv.width - 1);
      const y2 = clamp(Math.ceil((ny + nh) * cv.height), y1 + 2, cv.height - 1);
      const pad = Math.max(3, Math.round(cv.width * 0.004));
      const rx1 = clamp(x1 - pad, 0, cv.width - 1), ry1 = clamp(y1 - pad, 0, cv.height - 1);
      const rx2 = clamp(x2 + pad, 0, cv.width - 1), ry2 = clamp(y2 + pad, 0, cv.height - 1);

      const img = ctx.getImageData(rx1, ry1, Math.max(1, rx2 - rx1 + 1), Math.max(1, ry2 - ry1 + 1));
      const d = img.data, iw = img.width, ih = img.height;
      const px = (x, y) => {
        const idx = (clamp(y, 0, ih - 1) * iw + clamp(x, 0, iw - 1)) * 4;
        return [d[idx], d[idx + 1], d[idx + 2]];
      };

      const ringR = [], ringG = [], ringB = [];
      for (let i = 0; i <= 6; i++) {
        const sx = Math.round((iw - 1) * i / 6);
        const topC = px(sx, 0), botC = px(sx, ih - 1);
        ringR.push(topC[0], botC[0]); ringG.push(topC[1], botC[1]); ringB.push(topC[2], botC[2]);
      }
      const midY = Math.round(ih / 2);
      const lC = px(0, midY), rC = px(iw - 1, midY);
      ringR.push(lC[0], rC[0]); ringG.push(lC[1], rC[1]); ringB.push(lC[2], rC[2]);

      const med = (arr) => { arr.sort((a, b) => a - b); return arr[Math.floor(arr.length / 2)]; };
      const bgR = med(ringR), bgG = med(ringG), bgB = med(ringB);

      const candidates = [];
      const stepX = Math.max(1, Math.floor((x2 - x1) / 36));
      const stepY = Math.max(1, Math.floor((y2 - y1) / 14));
      for (let yy = y1 - ry1; yy <= y2 - ry1; yy += stepY) {
        for (let xx = x1 - rx1; xx <= x2 - rx1; xx += stepX) {
          const c = px(xx, yy);
          const dist = Math.hypot(c[0] - bgR, c[1] - bgG, c[2] - bgB);
          if (dist > 45) candidates.push({ dist, c });
        }
      }
      let fgHex = (bgR + bgG + bgB > 360) ? '#000000' : '#FFFFFF';
      if (candidates.length >= 3) {
        candidates.sort((a, b) => b.dist - a.dist);
        const topK = candidates.slice(0, Math.max(3, Math.floor(candidates.length * 0.25)));
        let sr = 0, sg = 0, sb = 0;
        for (const it of topK) { sr += it.c[0]; sg += it.c[1]; sb += it.c[2]; }
        fgHex = PP.rgbToHex(sr / topK.length, sg / topK.length, sb / topK.length);
      }
      return { bg: PP.rgbToHex(bgR, bgG, bgB), fg: fgHex };
    } catch (_) { return { bg: '#FFFFFF', fg: '#000000' }; }
  }

  function openInlineEditor(opts) {
    commitInlineEditor(true);
    const view = state.pageViews[opts.pageIdx];
    if (!view) return;

    const ta = document.createElement('textarea');
    ta.className = 'inline-editor';
    ta.value = opts.initialText || '';
    ta.placeholder = 'Γράψε κείμενο… (Enter = OK · Shift+Enter = νέα γραμμή)';
    ta.rows = Math.max(1, (opts.initialText || '').split('\n').length);

    const ptSf = view.stageW / (view.baseW || 595.28);
    const size = opts.size || state.strokeSize || 14;
    const color = opts.color || state.color;
    const bold = opts.bold !== undefined ? opts.bold : state.textBold;
    const italic = opts.italic !== undefined ? opts.italic : state.textItalic;
    const underline = opts.underline !== undefined ? !!opts.underline : !!state.textUnderline;
    const strike = opts.strike !== undefined ? !!opts.strike : !!state.textStrike;
    const uppercase = opts.uppercase !== undefined ? !!opts.uppercase : !!state.textUppercase;
    const align = opts.align || state.textAlign || 'left';
    const lineHeight = clamp(Number(opts.lineHeight !== undefined ? opts.lineHeight : state.textLineHeight) || 1.24, 0.8, 3.0);
    const letterSpacing = clamp(Number(opts.letterSpacing !== undefined ? opts.letterSpacing : state.textLetterSpacing) || 0, -0.08, 0.6);
    const shadow = opts.shadow !== undefined ? !!opts.shadow : !!state.textShadow;
    const textStrokeColor = opts.textStrokeColor !== undefined ? opts.textStrokeColor : state.textStrokeColor;
    const textStrokePt = clamp(Number(opts.textStrokePt !== undefined ? opts.textStrokePt : state.textStrokePt) || 0, 0, 10);
    const font = opts.font || state.fontFamily || 'sans';
    const bg = opts.bg !== undefined ? opts.bg : (state.textBg ? '#FFFFFF' : null);

    syncColorControlsUI(color);
    state.fontFamily = font;
    state.textBold = !!bold;
    state.textItalic = !!italic;
    state.textUnderline = underline;
    state.textStrike = strike;
    state.textUppercase = uppercase;
    state.textAlign = align;
    state.textLineHeight = lineHeight;
    state.textLetterSpacing = letterSpacing;
    state.textShadow = shadow;
    state.textStrokeColor = textStrokeColor || null;
    state.textStrokePt = textStrokePt;
    state.textBg = !!bg;
    syncTypographyToolbarUI({
      font, size, bold, italic, underline, strike, uppercase, align,
      lineHeight, letterSpacing, shadow, textStrokeColor, textStrokePt, bg
    });

    const edObj = {
      el: ta, pageIdx: opts.pageIdx, existingId: opts.existingId || null,
      x: opts.x, y: opts.y, size, color, bold, italic, underline, strike, uppercase,
      align, lineHeight, letterSpacing, shadow, textStrokeColor, textStrokePt,
      font, bg, boxW: opts.boxW || 0, coverBox: opts.coverBox || null, rot: opts.rot || 0, autoSize: null
    };

    const applyVisualCss = () => {
      const curPtSf = view.stageW / (view.baseW || 595.28);
      const curFs = Math.max(7, (edObj.size || 14) * curPtSf);
      ta.style.fontSize = curFs + 'px';
      ta.style.fontWeight = edObj.bold ? '600' : '400';
      ta.style.fontStyle = edObj.italic ? 'italic' : 'normal';
      ta.style.fontFamily = ST ? ST.resolveFontCss(edObj.font) : (FONT_MAP[edObj.font] || FONT_MAP.sans);
      ta.style.color = edObj.color;
      ta.style.background = edObj.bg || 'transparent';
      ta.style.lineHeight = String(edObj.lineHeight || 1.24);
      ta.style.letterSpacing = (edObj.letterSpacing || 0) + 'em';
      ta.style.textAlign = edObj.align || 'left';
      const decs = [];
      if (edObj.underline) decs.push('underline');
      if (edObj.strike) decs.push('line-through');
      ta.style.textDecoration = decs.length ? decs.join(' ') : 'none';
      ta.style.textTransform = edObj.uppercase ? 'uppercase' : 'none';
      ta.style.textShadow = edObj.shadow ? `1px 2px ${Math.max(3, Math.round(curFs * 0.16))}px rgba(0,0,0,0.42)` : 'none';
      if (edObj.textStrokeColor && edObj.textStrokePt > 0) {
        ta.style.webkitTextStroke = `${Math.max(0.5, edObj.textStrokePt * curPtSf * 0.65).toFixed(1)}px ${edObj.textStrokeColor}`;
      } else {
        ta.style.webkitTextStroke = '';
      }
      return { curPtSf, curFs };
    };

    ta.style.left = (opts.x * 100) + '%';
    ta.style.top = (opts.y * 100) + '%';
    if (opts.rot && Math.abs(opts.rot) > 0.5) {
      ta.style.transformOrigin = '0% 0%';
      ta.style.transform = `rotate(${opts.rot}deg)`;
    }

    const autoSize = () => {
      const { curPtSf, curFs } = applyVisualCss();
      const raw = ta.value || ta.placeholder;
      const disp = ST ? ST.formatDisplayText(raw, edObj.uppercase) : raw;
      const lines = disp.split('\n');
      const mctx = sharedMeasureCtx || (sharedMeasureCtx = document.createElement('canvas').getContext('2d'));
      mctx.font = ST ? ST.fontSpecForText(edObj, curPtSf) : `${edObj.italic ? 'italic ' : ''}${edObj.bold ? '600' : '400'} ${curFs}px ${FONT_MAP[edObj.font] || FONT_MAP.sans}`;
      const trackPx = (edObj.letterSpacing || 0) * curFs;
      let maxPx = edObj.boxW ? edObj.boxW * view.stageW : 56;
      for (const l of lines) {
        const lw = mctx.measureText(l).width + Math.max(0, l.length - 1) * Math.max(0, trackPx);
        maxPx = Math.max(maxPx, lw);
      }
      ta.style.width = Math.min(Math.max(72, view.stageW - edObj.x * view.stageW - 4), Math.max(72, maxPx + 24)) + 'px';
      ta.style.height = 'auto';
      const minH = Math.ceil(curFs * (edObj.lineHeight || 1.24) * Math.max(1, lines.length)) + 4;
      ta.style.height = Math.max(minH, ta.scrollHeight + 2) + 'px';
    };
    edObj.autoSize = autoSize;

    ta.addEventListener('input', autoSize);
    ta.addEventListener('pointerdown', (e) => e.stopPropagation());
    ta.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.altKey) {
        if (e.code === 'KeyB') { e.preventDefault(); e.stopPropagation(); el.btnTextBold.click(); return; }
        if (e.code === 'KeyI') { e.preventDefault(); e.stopPropagation(); el.btnTextItalic.click(); return; }
        if (e.code === 'KeyU') { e.preventDefault(); e.stopPropagation(); if (el.btnTextUnderline) el.btnTextUnderline.click(); return; }
        if (e.shiftKey && e.code === 'KeyK') { e.preventDefault(); e.stopPropagation(); if (el.btnTextUppercase) el.btnTextUppercase.click(); return; }
        if (e.shiftKey && e.code === 'KeyL') { e.preventDefault(); e.stopPropagation(); el.textAlignGroup?.querySelector('[data-text-align="left"]')?.click(); return; }
        if (e.shiftKey && e.code === 'KeyE') { e.preventDefault(); e.stopPropagation(); el.textAlignGroup?.querySelector('[data-text-align="center"]')?.click(); return; }
        if (e.shiftKey && e.code === 'KeyR') { e.preventDefault(); e.stopPropagation(); el.textAlignGroup?.querySelector('[data-text-align="right"]')?.click(); return; }
        if (e.shiftKey && e.code === 'KeyJ') { e.preventDefault(); e.stopPropagation(); el.textAlignGroup?.querySelector('[data-text-align="justify"]')?.click(); return; }
        if (e.shiftKey && (e.code === 'Period' || e.key === '>')) { e.preventDefault(); e.stopPropagation(); el.btnFontInc?.click(); el.btnFontInc?.click(); return; }
        if (e.shiftKey && (e.code === 'Comma' || e.key === '<')) { e.preventDefault(); e.stopPropagation(); el.btnFontDec?.click(); el.btnFontDec?.click(); return; }
      }
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitInlineEditor(true); }
      else if (e.key === 'Escape') { e.preventDefault(); commitInlineEditor(false); }
    });

    view.stageEl.appendChild(ta);
    state.inlineEditor = edObj;
    if (opts.existingId) drawAnnotationsForPage(opts.pageIdx);
    autoSize();
    ta.focus();
    if (opts.initialText) ta.select();
  }

  function updateLiveInlineEditor(patch) {
    const ed = state.inlineEditor;
    if (!ed) return;
    if (patch.color !== undefined) ed.color = patch.color;
    if (patch.size !== undefined) ed.size = clamp(patch.size, 4, 300);
    if (patch.bold !== undefined) ed.bold = !!patch.bold;
    if (patch.italic !== undefined) ed.italic = !!patch.italic;
    if (patch.underline !== undefined) ed.underline = !!patch.underline;
    if (patch.strike !== undefined) ed.strike = !!patch.strike;
    if (patch.uppercase !== undefined) ed.uppercase = !!patch.uppercase;
    if (patch.align !== undefined) ed.align = patch.align || 'left';
    if (patch.lineHeight !== undefined) ed.lineHeight = clamp(Number(patch.lineHeight) || 1.24, 0.8, 3.0);
    if (patch.letterSpacing !== undefined) ed.letterSpacing = clamp(Number(patch.letterSpacing) || 0, -0.08, 0.6);
    if (patch.shadow !== undefined) ed.shadow = !!patch.shadow;
    if (patch.textStrokeColor !== undefined) ed.textStrokeColor = patch.textStrokeColor;
    if (patch.textStrokePt !== undefined) ed.textStrokePt = clamp(Number(patch.textStrokePt) || 0, 0, 10);
    if (patch.font !== undefined) ed.font = patch.font;
    if (patch.bg !== undefined) ed.bg = patch.bg;
    if (typeof ed.autoSize === 'function') ed.autoSize();
  }

  function commitInlineEditor(save = true) {
    const ed = state.inlineEditor;
    if (!ed) return;
    const val = ed.el.value.trim();
    ed.el.remove();
    state.inlineEditor = null;

    let createdNew = false;
    if (save) {
      const list = getPageAnnos(ed.pageIdx);
      const typoPayload = {
        text: val, size: ed.size, color: ed.color, bold: ed.bold, italic: ed.italic,
        underline: !!ed.underline, strike: !!ed.strike, uppercase: !!ed.uppercase,
        align: ed.align || 'left', lineHeight: ed.lineHeight || 1.24,
        letterSpacing: ed.letterSpacing || 0, shadow: !!ed.shadow,
        textStrokeColor: ed.textStrokeColor || null, textStrokePt: ed.textStrokePt || 0,
        font: ed.font || 'sans', bg: ed.bg || null, boxW: ed.boxW || 0
      };
      if (ed.existingId) {
        const idx = list.findIndex((x) => x.id === ed.existingId);
        if (idx >= 0) {
          pushUndo(ed.pageIdx);
          if (!val) {
            list.splice(idx, 1);
            state.selectedIds = state.selectedIds.filter((id) => id !== ed.existingId);
          } else {
            Object.assign(list[idx], typoPayload);
            state.selectedPageIdx = ed.pageIdx;
            state.selectedIds = [list[idx].id];
          }
        }
      } else if (val) {
        pushUndo(ed.pageIdx);
        const item = {
          id: uid(), type: 'text', x: ed.x, y: ed.y, ...typoPayload,
          coverBox: ed.coverBox, opacity: state.objOpacity, rot: ed.rot || 0
        };
        list.push(item);
        state.selectedPageIdx = ed.pageIdx;
        state.selectedIds = [item.id];
        createdNew = true;
      }
    }
    // CorelDRAW / Studio UX: right after placing a new text object, switch seamlessly to Pick/Move (`select`)
    // keeping the text selected so the user can IMMEDIATELY grab & move it on the very next drag!
    if (createdNew && state.tool === 'text') {
      state.tool = 'select';
      syncToolStripButtonsUI();
    }
    drawAnnotationsForPage(ed.pageIdx);
    updateDimensionsUI();
  }

  // ==========================================================================
  // STICKY NOTES & COMMENTS DRAWER
  // ==========================================================================
  function renderNotePinsForPage(pageIdx) {
    const view = state.pageViews[pageIdx];
    if (!view) return;
    view.pinLayer.innerHTML = '';
    const notes = getPageAnnos(pageIdx).filter((a) => a.type === 'note');
    notes.forEach((note, idx) => {
      const pin = document.createElement('button');
      pin.className = 'note-pin' + (note.id === state.activeNoteId ? ' active' : '');
      pin.style.left = (note.x * 100) + '%';
      pin.style.top = (note.y * 100) + '%';
      pin.textContent = String(idx + 1);
      pin.title = note.text;
      pin.addEventListener('click', (e) => {
        e.stopPropagation();
        state.activeNoteId = note.id;
        closePrepressRail();
        el.commentsRail.hidden = false;
        renderNotePinsForPage(pageIdx);
        refreshCommentsUI();
      });
      view.pinLayer.appendChild(pin);
    });
  }

  function refreshCommentsUI() {
    const all = [];
    for (let p = 0; p < state.annotations.length; p++) {
      for (const a of (state.annotations[p] || [])) if (a.type === 'note') all.push({ page: p + 1, note: a });
    }
    el.badgeComments.textContent = String(all.length);
    el.badgeComments.hidden = all.length === 0;
    if (!all.length) {
      el.commentsList.innerHTML = '<div class="comment-empty">Δεν υπάρχουν ακόμα σχόλια.<br>Ενεργοποίησε <strong>Επεξεργασία → Σχεδίαση → Σχόλιο (N)</strong>.</div>';
      return;
    }
    el.commentsList.innerHTML = '';
    all.forEach(({ page, note }) => {
      const card = document.createElement('div');
      card.className = 'comment-card' + (note.id === state.activeNoteId ? ' active' : '');
      card.innerHTML = `
        <div class="comment-card-head"><span class="comment-page-tag">Σελίδα ${page}</span><span>${note.created || ''}</span></div>
        <div class="comment-body"></div>
        <div class="comment-card-acts">
          <button class="text-btn xs" data-act="edit">Επεξεργασία</button>
          <button class="text-btn xs" data-act="del" style="color:var(--danger)">Διαγραφή</button>
        </div>
      `;
      card.querySelector('.comment-body').textContent = note.text;
      card.addEventListener('click', (e) => {
        const act = e.target.closest('button')?.dataset?.act;
        if (act === 'edit') {
          e.stopPropagation();
          askPrompt('Επεξεργασία Σχολίου', note.text, (val) => {
            pushUndo(page - 1); note.text = val; refreshCommentsUI(); renderNotePinsForPage(page - 1);
          });
          return;
        }
        if (act === 'del') {
          e.stopPropagation();
          pushUndo(page - 1);
          state.annotations[page - 1] = state.annotations[page - 1].filter((x) => x.id !== note.id);
          if (state.activeNoteId === note.id) state.activeNoteId = null;
          refreshCommentsUI(); renderNotePinsForPage(page - 1); showToast('Διαγράφηκε το σχόλιο');
          return;
        }
        state.activeNoteId = note.id;
        goToPage(page, true); renderNotePinsForPage(page - 1); refreshCommentsUI();
      });
      el.commentsList.appendChild(card);
    });
  }

  // ==========================================================================
  // DIRECT ANCHOR-POINT & BEZIER NODE EDITING HELPERS (`Σημεία` / D)
  // ==========================================================================
  function getActivePointTargetNodes() {
    const pt = state.activePointTarget;
    if (!pt) return null;
    if (pt.source === 'native') {
      if (state.nativeDragPreview && state.nativeDragPreview.kind === 'pdf-path' && state.nativeDragPreview.id === pt.id) {
        return state.nativeDragPreview.nodes;
      }
      const p = getEffectiveNativePaths(pt.pageIdx).find((x) => x.id === pt.id);
      return p ? p.nodes : null;
    }
    const a = getPageAnnos(pt.pageIdx).find((x) => x.id === pt.id);
    if (!a) return null;
    if (a.type === 'path') return a.nodes;
    if (a.type === 'arrow') return [{ cmd: 'M', x: a.x1, y: a.y1 }, { cmd: 'L', x: a.x2, y: a.y2 }];
    if (a.type === 'pen' && a.pts) return a.pts.map(([x, y], i) => ({ cmd: i === 0 ? 'M' : 'L', x, y }));
    return null;
  }

  function applyNodesToAnnoTarget(a, nodes) {
    if (!a || !nodes) return;
    if (a.type === 'path') a.nodes = nodes;
    else if (a.type === 'arrow' && nodes.length >= 2) {
      a.x1 = nodes[0].x; a.y1 = nodes[0].y;
      a.x2 = nodes[1].x; a.y2 = nodes[1].y;
    } else if (a.type === 'pen') {
      a.pts = nodes.filter((n) => n.cmd !== 'Z').map((n) => [n.x, n.y]);
    }
  }

  function hitTestPointHandle(view, nx, ny, nodes) {
    if (!nodes || !nodes.length) return null;
    const cv = view.annoCanvas;
    const sf = cv.width / REF_PAGE_WIDTH;
    const px = nx * cv.width, py = ny * cv.height;
    const tol = Math.max(11, 12 * sf);
    // 1. Anchors first
    for (let i = 0; i < nodes.length; i++) {
      const nd = nodes[i];
      if (nd.cmd === 'Z') continue;
      if (Math.hypot(px - nd.x * cv.width, py - nd.y * cv.height) <= tol) {
        return { nodeIdx: i, kind: 'anchor' };
      }
    }
    // 2. Bezier control handles c1 & c2
    for (let i = 0; i < nodes.length; i++) {
      const nd = nodes[i];
      if (nd.cmd !== 'C') continue;
      if (Math.hypot(px - nd.c1x * cv.width, py - nd.c1y * cv.height) <= tol) return { nodeIdx: i, kind: 'c1' };
      if (Math.hypot(px - nd.c2x * cv.width, py - nd.c2y * cv.height) <= tol) return { nodeIdx: i, kind: 'c2' };
    }
    return null;
  }

  function findSegmentHitOnNodes(view, nx, ny, nodes) {
    if (!nodes || nodes.length < 2) return null;
    const cv = view.annoCanvas;
    const tolPx = Math.max(9, (cv.width / REF_PAGE_WIDTH) * 9);
    const tolSq = tolPx * tolPx;
    const px = nx * cv.width, py = ny * cv.height;
    let prev = null, prevIdx = -1;
    let subStart = null;
    for (let i = 0; i < nodes.length; i++) {
      const nd = nodes[i];
      if (nd.cmd === 'M') { prev = nd; prevIdx = i; subStart = nd; continue; }
      if (nd.cmd === 'Z') {
        if (prev && subStart && prev !== subStart) {
          const d2 = distToSegmentSq(px, py, prev.x * cv.width, prev.y * cv.height, subStart.x * cv.width, subStart.y * cv.height);
          if (d2 <= tolSq) return { insertIdx: i, kind: 'L', x: nx, y: ny };
        }
        prev = subStart; continue;
      }
      if (prev && nd.cmd === 'L') {
        const d2 = distToSegmentSq(px, py, prev.x * cv.width, prev.y * cv.height, nd.x * cv.width, nd.y * cv.height);
        if (d2 <= tolSq) return { insertIdx: i, kind: 'L', x: nx, y: ny };
      } else if (prev && nd.cmd === 'C') {
        // Sample cubic curve to find closest t in [0.08..0.92]
        let bestD2 = Infinity, bestT = 0.5;
        for (let s = 1; s <= 15; s++) {
          const t = s / 16, mt = 1 - t;
          const bx = (mt * mt * mt * prev.x + 3 * mt * mt * t * nd.c1x + 3 * mt * t * t * nd.c2x + t * t * t * nd.x) * cv.width;
          const by = (mt * mt * mt * prev.y + 3 * mt * mt * t * nd.c1y + 3 * mt * t * t * nd.c2y + t * t * t * nd.y) * cv.height;
          const d2 = (px - bx) * (px - bx) + (py - by) * (py - by);
          if (d2 < bestD2) { bestD2 = d2; bestT = t; }
        }
        if (bestD2 <= tolSq) return { insertIdx: i, kind: 'C', t: bestT, prevIdx };
      }
      prev = nd; prevIdx = i;
    }
    return null;
  }

  function insertPointOnNodes(nodes, segHit) {
    const next = JSON.parse(JSON.stringify(nodes));
    if (segHit.kind === 'L') {
      next.splice(segHit.insertIdx, 0, { cmd: 'L', x: segHit.x, y: segHit.y });
      return { nodes: next, newIdx: segHit.insertIdx };
    }
    // Exact de Casteljau cubic Bezier split at parameter t!
    const p0 = next[segHit.prevIdx];
    const seg = next[segHit.insertIdx];
    const t = segHit.t, mt = 1 - t;
    const lerp = (a, b) => a * mt + b * t;
    const p01x = lerp(p0.x, seg.c1x), p01y = lerp(p0.y, seg.c1y);
    const p12x = lerp(seg.c1x, seg.c2x), p12y = lerp(seg.c1y, seg.c2y);
    const p23x = lerp(seg.c2x, seg.x), p23y = lerp(seg.c2y, seg.y);
    const p012x = lerp(p01x, p12x), p012y = lerp(p01y, p12y);
    const p123x = lerp(p12x, p23x), p123y = lerp(p12y, p23y);
    const midx = lerp(p012x, p123x), midy = lerp(p012y, p123y);
    const firstHalf = { cmd: 'C', c1x: p01x, c1y: p01y, c2x: p012x, c2y: p012y, x: midx, y: midy };
    const secondHalf = { cmd: 'C', c1x: p123x, c1y: p123y, c2x: p23x, c2y: p23y, x: seg.x, y: seg.y };
    next.splice(segHit.insertIdx, 1, firstHalf, secondHalf);
    return { nodes: next, newIdx: segHit.insertIdx };
  }

  function enterPointEditForSelection() {
    const selAnnos = getSelectedAnnos();
    if (selAnnos.length === 1) {
      const a = selAnnos[0];
      const pIdx = state.selectedPageIdx;
      if (a.type === 'rect' || a.type === 'ellipse') {
        pushUndo(pIdx);
        a.nodes = shapeAnnoToPathNodes(a);
        a.type = 'path';
        delete a.x; delete a.y; delete a.w; delete a.h;
      }
      if (['path', 'arrow', 'pen'].includes(a.type)) {
        state.tool = 'points';
        state.activePointTarget = { pageIdx: pIdx, source: 'anno', id: a.id, activeNodeIdx: -1 };
        syncToolStripButtonsUI();
        drawAnnotationsForPage(pIdx);
        updateDimensionsUI();
        showToast('Λειτουργία Σημείων: Σύρε κόμβους/λαβές · Alt+Κλικ διαγραφή · Κλικ σε γραμμή προσθήκη');
        return;
      }
    }
    const selNative = getSelectedNativeObject();
    if (selNative && selNative.kind === 'pdf-path') {
      state.tool = 'points';
      state.activePointTarget = { pageIdx: selNative.pageIdx, source: 'native', id: selNative.id, activeNodeIdx: -1 };
      syncToolStripButtonsUI();
      drawAnnotationsForPage(selNative.pageIdx);
      updateDimensionsUI();
      showToast('Λειτουργία Σημείων PDF: Σύρε κόμβους/καμπύλες Bezier · Alt+Κλικ διαγραφή');
      return;
    }
    setTool('points');
  }

  function syncToolStripButtonsUI() {
    const activeVisualTool = state.tool === 'edittext' ? 'text' : state.tool;
    document.querySelectorAll('#leftToolDock .tool-btn[data-tool], #toolStrip .tool-btn[data-tool]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tool === activeVisualTool);
    });
    const isSub = !!SUBTOOL_LABELS[state.tool];
    if (el.btnDrawMenu) el.btnDrawMenu.classList.toggle('active', isSub);
    if (el.lblDrawTool) el.lblDrawTool.textContent = isSub ? SUBTOOL_LABELS[state.tool] : 'Σχήματα';
    applyToolClassesToAllPages();
  }

  // ==========================================================================
  // PER-PAGE POINTER INTERACTION (8-Handle Resize, Rotate, Native Objects, Points!)
  // ==========================================================================
  function getNormPoint(view, e) {
    const rect = view.annoCanvas.getBoundingClientRect();
    return { x: clamp((e.clientX - rect.left) / rect.width, 0, 1), y: clamp((e.clientY - rect.top) / rect.height, 0, 1) };
  }

  function hitTest8HandleOnBox(view, nx, ny, pxBox) {
    if (!pxBox) return null;
    const cv = view.annoCanvas;
    const sf = cv.width / REF_PAGE_WIDTH;
    const px = nx * cv.width, py = ny * cv.height;
    const tol = Math.max(13, 14 * sf);
    for (const h of get8Handles(pxBox, sf)) {
      if (Math.abs(px - h.x) <= tol && Math.abs(py - h.y) <= tol) return h.id;
    }
    return null;
  }

  function hitTestRotateHandleOnBox(view, nx, ny, pxBox) {
    if (!pxBox) return false;
    const cv = view.annoCanvas;
    const sf = cv.width / REF_PAGE_WIDTH;
    const rh = getRotateHandle(pxBox, sf);
    const px = nx * cv.width, py = ny * cv.height;
    return Math.hypot(px - rh.x, py - rh.y) <= Math.max(13, 14 * sf);
  }

  function hitTest8Handle(view, nx, ny, a) {
    if (!a || !isResizable(a)) return null;
    const cv = view.annoCanvas;
    const box = measureAnnoBox(cv.getContext('2d'), a, cv.width, cv.height, view.baseW);
    return hitTest8HandleOnBox(view, nx, ny, box);
  }

  function hitTestAnno(view, nx, ny) {
    const cv = view.annoCanvas;
    const ctx = cv.getContext('2d');
    const px = nx * cv.width, py = ny * cv.height;
    const list = getPageAnnos(view.pageIdx);
    const pad = Math.max(8, (cv.width / REF_PAGE_WIDTH) * 8);
    for (let i = list.length - 1; i >= 0; i--) {
      const a = list[i];
      if (a.type === 'note' || a.locked || a.hidden) continue;
      const b = measureAnnoBox(ctx, a, cv.width, cv.height, view.baseW);
      if (px >= b.x - pad && px <= b.x + b.w + pad && py >= b.y - pad && py <= b.y + b.h + pad) return a;
    }
    return null;
  }

  function setTool(toolName, keepMode) {
    commitInlineEditor(true);
    if (state.tool === 'bezierpen' && toolName !== 'bezierpen') commitBezierPen(false);
    if (state.cropState && toolName !== 'crop') cancelImageCrop();
    if (!keepMode && toolName !== 'select' && toolName !== 'measure' && toolName !== 'eyedrop' && !state.editMode) {
      setEditMode(true);
    }
    state.tool = toolName;
    if (toolName !== 'measure') state.measureLine = null;
    if (toolName !== 'points') state.activePointTarget = null;
    el.editDimBar.hidden = !(state.editMode || toolName === 'measure');

    syncToolStripButtonsUI();
    if (toolName !== 'select' && toolName !== 'edittext' && toolName !== 'points' && toolName !== 'crop') clearSelection();
    syncContextualPropBar();
    updateDimensionsUI();
    redrawVisibleAnnotations();

    if (toolName === 'crop') {
      if (!startImageCrop()) {
        ensurePageObjectsScanned(state.currentPage - 1);
        showToast('Εργαλείο Περικοπής (C): Κάνε κλικ σε οποιαδήποτε εικόνα για περικοπή & μάσκα');
      }
      return;
    }
    if (toolName === 'sign') openSignModal();
    else if (toolName === 'stamp') openModal(el.modalStamp);
    else if (toolName === 'image') { el.fileInsertImg.value = ''; el.fileInsertImg.click(); }
    else if (toolName === 'line') {
      showToast('Ευθεία Γραμμή (\\): Σύρε στη σελίδα (Shift = κλείδωμα γωνίας 0°/45°/90°)');
    } else if (toolName === 'bezierpen') {
      showToast('Πένα Bezier (P): Κλικ = ευθεία · Κλικ+Σύρσιμο = καμπύλη · Κλικ στο 1ο σημείο = κλείσιμο · Enter = τέλος');
    } else if (toolName === 'brush') {
      showToast('Πινέλο Υπογραφής & Μελανιού (B): Ρύθμισε μύτη (0.3–16pt), ομαλότητα & χρώμα από την πάνω μπάρα');
    } else if (toolName === 'eyedrop') {
      state.eyedropPickForStyle = true;
      showToast('Πιπέτα (I): Κλικ = επιλογή Γεμίσματος (Fill) · Shift+Κλικ = Περίγραμμα (Stroke)');
    } else if (toolName === 'points') {
      ensurePageObjectsScanned(state.currentPage - 1);
      showToast('Σημεία (D): Κλικ σε οποιοδήποτε σχήμα/διάνυσμα για επεξεργασία κόμβων & καμπυλών');
    } else if (toolName === 'edittext') {
      ensurePageObjectsScanned(state.currentPage - 1);
      showToast('Κείμενο: Κλικ σε υπάρχον κείμενο (χωρίς λευκό πλαίσιο) ή σε κενό σημείο για νέο κείμενο');
    } else if (toolName === 'measure') {
      showToast('Μέτρηση (L): Σύρε πάνω στη σελίδα για ακριβείς διαστάσεις mm ή κλικ σε εικόνα για DPI');
    }
  }

  function askPrompt(title, initialVal, cb) {
    el.lblPromptTitle.textContent = title;
    el.txtPromptInput.value = initialVal || '';
    state.promptCallback = cb;
    openModal(el.modalPrompt);
    setTimeout(() => { el.txtPromptInput.focus(); el.txtPromptInput.select(); }, 30);
  }

  function inspectEyedropAt(view, e, pt) {
    const px = samplePixelRgb(view, pt.x, pt.y);
    if (!px) return null;
    const cm = PP.rgbToApproxCmyk(px.r, px.g, px.b);

    let extraTag = '';
    if (state.prepress && state.prepress.scanned) {
      const hitImg = state.prepress.images.find((im) => im.page === view.pageNum && im.normBox &&
        pt.x >= im.normBox.x && pt.x <= im.normBox.x + im.normBox.w && pt.y >= im.normBox.y && pt.y <= im.normBox.y + im.normBox.h);
      if (hitImg) extraTag = ` · ${hitImg.colorSpace} ${hitImg.minDpi} DPI`;
      else {
        const hitRgb = state.prepress.rgbObjects.find((ro) => ro.page === view.pageNum && ro.normBox &&
          pt.x >= ro.normBox.x && pt.x <= ro.normBox.x + ro.normBox.w && pt.y >= ro.normBox.y && pt.y <= ro.normBox.y + ro.normBox.h);
        if (hitRgb) extraTag = ` · RGB (${hitRgb.kindLabel})`;
      }
    }

    el.edSwatch.style.background = px.hex;
    el.edPrimary.textContent = `C${cm.c} M${cm.m} Y${cm.y} K${cm.k} · ${px.hex}`;
    el.edSecondary.textContent = `TAC ${cm.tac}%${cm.tac > 300 ? ' ⚠>300%!' : ''} · RGB(${px.r},${px.g},${px.b})${extraTag}`;
    el.edSecondary.className = 'ed-secondary' + (cm.tac > 300 ? ' warn' : '');
    el.eyedropHud.hidden = false;
    el.eyedropHud.style.left = clamp(e.clientX + 18, 12, window.innerWidth - 280) + 'px';
    el.eyedropHud.style.top = clamp(e.clientY - 12, 56, window.innerHeight - 66) + 'px';
    return { px, cm };
  }

  function showObjectContextMenu(clientX, clientY, pageIdx, normPt) {
    const menu = el.objContextMenu;
    if (!menu) return;
    closeAllPopovers();
    const selAnnos = getSelectedAnnos(pageIdx);
    const single = selAnnos.length === 1 ? selAnnos[0] : null;
    const selNatives = getSelectedNativeObjects().filter((n) => n.pageIdx === pageIdx);
    const singleNative = selNatives.length === 1 ? selNatives[0] : null;
    const hasAnySel = selAnnos.length > 0 || selNatives.length > 0;
    const hasClip = !!(state.clipboard && state.clipboard.items && state.clipboard.items.length);
    state.contextTarget = { pageIdx, normPt: normPt || { x: 0.5, y: 0.5 } };

    const showItem = (key, visible) => {
      const btn = menu.querySelector(`[data-ctx="${key}"]`);
      if (btn) btn.hidden = !visible;
    };
    const showSep = (key, visible) => {
      const sep = menu.querySelector(`[data-ctx-sep="${key}"]`);
      if (sep) sep.hidden = !visible;
    };

    const canEditText = !!(single && single.type === 'text');
    const canEditPoints = !!((single && ['rect', 'ellipse', 'path', 'arrow', 'line', 'pen'].includes(single.type)) || (singleNative && singleNative.kind === 'pdf-path'));
    const canReplaceImg = !!((single && (single.type === 'image' || single.type === 'sign')) || (singleNative && singleNative.kind === 'pdf-image'));
    const canToCurves = !!(selAnnos.some((a) => ['rect', 'ellipse', 'arrow', 'line', 'pen'].includes(a.type)));
    const totalPaths = selAnnos.filter((a) => a.type === 'path' || ['rect', 'ellipse', 'line', 'arrow', 'pen'].includes(a.type)).length
      + selNatives.filter((n) => n.kind === 'pdf-path').length;
    const canCombine = totalPaths >= 2;
    const canBreakApart = !!(
      (single && single.type === 'path' && ST && ST.splitPathSubpaths(single.nodes).length > 1) ||
      (singleNative && singleNative.kind === 'pdf-path' && ST && ST.splitPathSubpaths(singleNative.nodes).length > 1)
    );
    const totalSelCount = selAnnos.length + selNatives.length;
    const hasGrouped = selAnnos.some((a) => !!a.groupId) || (selNatives.length > 0 && findNativeGroupIndex(pageIdx, selNatives[0].id) >= 0);
    const hasLocked = getPageAnnos(pageIdx).some((a) => a.locked) || (state.lockedNativeIds[pageIdx] && state.lockedNativeIds[pageIdx].size > 0);

    showItem('cut', hasAnySel);
    showItem('copy', hasAnySel);
    showItem('paste', hasClip);
    showItem('duplicate', hasAnySel);
    showSep('edit', (hasAnySel || hasClip));

    showItem('crop-img', canReplaceImg);
    showItem('resize-obj', hasAnySel);
    showItem('edit-text', canEditText);
    showItem('edit-points', canEditPoints);
    showItem('replace-img', canReplaceImg);
    showItem('to-curves', canToCurves);
    showItem('combine', canCombine);
    showItem('break-apart', canBreakApart);
    showSep('group', hasAnySel);

    showItem('group', totalSelCount >= 2);
    showItem('ungroup', hasGrouped);
    showItem('lock', hasAnySel);
    showItem('step-repeat', hasAnySel);
    showSep('xform', hasAnySel);

    showItem('flip-h', hasAnySel);
    showItem('flip-v', hasAnySel);
    showItem('rot-cw', hasAnySel);
    showItem('rot-ccw', hasAnySel);
    showItem('center-page', hasAnySel);
    showSep('order', hasAnySel);

    showItem('to-front', selAnnos.length >= 1);
    showItem('front', selAnnos.length >= 1);
    showItem('back', selAnnos.length >= 1);
    showItem('to-back', selAnnos.length >= 1);
    showItem('swap-fs', hasAnySel);
    showSep('canvas', hasAnySel);

    showItem('select-all', true);
    showItem('unlock-all', !!hasLocked);
    showItem('undo', true);
    showItem('redo', true);
    showItem('export', !hasAnySel);
    showSep('del', hasAnySel);
    showItem('delete', hasAnySel);

    menu.hidden = false;
    menu.style.right = 'auto';
    menu.style.bottom = 'auto';
    const mw = Math.min(280, menu.offsetWidth || 248);
    const mh = menu.offsetHeight || 280;
    menu.style.left = clamp(clientX, 8, Math.max(8, window.innerWidth - mw - 8)) + 'px';
    menu.style.top = clamp(clientY, 8, Math.max(8, window.innerHeight - mh - 8)) + 'px';
  }

  function wireStagePointerEvents(view) {
    const stage = view.stageEl;

    // Right-click CorelDRAW/Illustrator studio context menu on ANY object OR empty canvas!
    stage.addEventListener('contextmenu', async (e) => {
      if (!state.pdfDoc) return;
      if (e.target && e.target.closest && e.target.closest('.inline-editor')) return;
      e.preventDefault();
      if (!state.editMode) setEditMode(true);
      const pageIdx = view.pageIdx;
      const pt = getNormPoint(view, e);
      if (!state.pageObjects[pageIdx]) await ensurePageObjectsScanned(pageIdx);

      const hitA = hitTestAnno(view, pt.x, pt.y);
      if (hitA) {
        setSelectedNativeObjs([]);
        state.selectedPageIdx = pageIdx;
        if (!state.selectedIds.includes(hitA.id)) state.selectedIds = [hitA.id];
      } else {
        const hitTxt = hitTestNativeText(pageIdx, pt.x, pt.y);
        if (hitTxt) {
          await promoteNativeTextToEditable(pageIdx, hitTxt, false);
        } else {
          const hitImg = hitTestNativeImage(pageIdx, pt.x, pt.y);
          const hitPath = !hitImg ? hitTestNativePath(pageIdx, pt.x, pt.y) : null;
          const hitNat = hitImg ? { pageIdx, kind: 'pdf-image', id: hitImg.id } : (hitPath ? { pageIdx, kind: 'pdf-path', id: hitPath.id } : null);
          if (hitNat) {
            state.selectedIds = []; state.selectedPageIdx = -1;
            const alreadyInGroup = state.selectedNativeObjs.some((x) => x.id === hitNat.id && x.pageIdx === pageIdx);
            if (!alreadyInGroup) setSelectedNativeObjs([hitNat]);
          }
          // If empty canvas right-clicked, keep selection cleared/optional and show canvas menu (Paste / Select All / Undo / Export)!
        }
      }
      drawAnnotationsForPage(pageIdx);
      updateDimensionsUI();
      showObjectContextMenu(e.clientX, e.clientY, pageIdx, pt);
    });

    stage.addEventListener('pointerdown', async (e) => {
      if (!state.pdfDoc) return;
      if (e.target && e.target.closest && (e.target.closest('.note-pin') || e.target.closest('.inline-editor'))) return;
      if (state.spaceDown || e.button === 1) return;
      if (e.button && e.button !== 0) return;

      if (el.objContextMenu && !el.objContextMenu.hidden) el.objContextMenu.hidden = true;
      state.hoveredNativeObj = null;

      if (state.inlineEditor) {
        commitInlineEditor(true);
        if (state.tool === 'select') return;
      }

      const pageIdx = view.pageIdx;
      state.currentPage = view.pageNum;
      el.inpPageNum.value = String(view.pageNum);
      highlightActiveThumb(view.pageNum);
      const pt = getNormPoint(view, e);

      // ACTIVE INTERACTIVE IMAGE CROP MODE (8-Handle Crop Box + Pan + Aspect Ratios!)
      if (state.cropState && state.cropState.pageIdx === pageIdx && ST) {
        e.preventDefault();
        const cs = state.cropState;
        const cv = view.annoCanvas;
        const sf = cv.width / REF_PAGE_WIDTH;
        const cPx = { x: cs.cropBox.x * cv.width, y: cs.cropBox.y * cv.height, w: cs.cropBox.w * cv.width, h: cs.cropBox.h * cv.height };
        const ch = ST.hitTestCropHandles(pt.x * cv.width, pt.y * cv.height, cPx, sf);
        if (ch) {
          cs.dragHandle = ch;
          cs.dragStart = pt;
          cs.origCropBox = { ...cs.cropBox };
          state.dragging = true;
          state.dragPageIdx = pageIdx;
          state.dragMode = 'crop-drag';
          try { stage.setPointerCapture(e.pointerId); } catch (_) {}
          return;
        }
        // Clicked outside crop box -> keep crop bar open without losing work
        return;
      }

      // CROP TOOL (`crop` / C): click ANY overlay image OR native PDF image to start cropping immediately!
      if (state.tool === 'crop') {
        e.preventDefault();
        const hitA = hitTestAnno(view, pt.x, pt.y);
        if (hitA && (hitA.type === 'image' || hitA.type === 'sign')) {
          setSelectedNativeObjs([]);
          state.selectedPageIdx = pageIdx;
          state.selectedIds = [hitA.id];
          startImageCrop();
          return;
        }
        if (!state.pageObjects[pageIdx]) await ensurePageObjectsScanned(pageIdx);
        const hitIm = hitTestNativeImage(pageIdx, pt.x, pt.y);
        if (hitIm) {
          state.selectedIds = []; state.selectedPageIdx = -1;
          setSelectedNativeObjs([{ pageIdx, kind: 'pdf-image', id: hitIm.id }]);
          startImageCrop();
          return;
        }
        showToast('Κάνε κλικ πάνω σε μία εικόνα για περικοπή');
        return;
      }

      // Eyedropper / CMYK & TAC% Inspector (Left-click = Fill, Shift+Click = Stroke!)
      if (state.tool === 'eyedrop') {
        e.preventDefault();
        const res = inspectEyedropAt(view, e, pt);
        if (res) {
          if (state.eyedropPickForStyle) {
            const slot = e.shiftKey ? 'stroke' : 'fill';
            applySwatchColor(res.px.hex, slot);
            state.eyedropPickForStyle = false;
            setTool('select', true);
            showToast(`${slot === 'stroke' ? 'Περίγραμμα' : 'Γέμισμα'}: ${res.px.hex} (C${res.cm.c} M${res.cm.m} Y${res.cm.y} K${res.cm.k})`);
          } else {
            const clip = `C${res.cm.c} M${res.cm.m} Y${res.cm.y} K${res.cm.k} (TAC ${res.cm.tac}%) · ${res.px.hex}`;
            try { navigator.clipboard.writeText(clip); } catch (_) {}
            showToast(`Αντιγράφηκε: ${clip}`);
          }
        }
        return;
      }

      // REAL BEZIER PEN TOOL (`bezierpen` / Πένα / P — Illustrator & CorelDRAW style!)
      if (state.tool === 'bezierpen' && ST) {
        e.preventDefault();
        if (!state.editMode) setEditMode(true);
        if (!state.bezierPen || state.bezierPen.pageIdx !== pageIdx) {
          state.bezierPen = { pageIdx, anchors: [], draggingHandle: false, cursor: pt };
        }
        const bp = state.bezierPen;
        // Snap-close if clicking near the first anchor with >= 3 points!
        if (bp.anchors.length >= 3) {
          const first = bp.anchors[0];
          const distPx = Math.hypot((pt.x - first.x) * view.annoCanvas.width, (pt.y - first.y) * view.annoCanvas.height);
          if (distPx < 14 * (view.annoCanvas.width / REF_PAGE_WIDTH)) {
            commitBezierPen(true);
            return;
          }
        }
        bp.anchors.push({ x: pt.x, y: pt.y, inX: pt.x, inY: pt.y, outX: pt.x, outY: pt.y, smooth: false });
        bp.draggingHandle = true;
        bp.cursor = pt;
        state.dragging = true;
        state.dragPageIdx = pageIdx;
        state.dragMode = 'bezierpen-handle';
        try { stage.setPointerCapture(e.pointerId); } catch (_) {}
        drawAnnotationsForPage(pageIdx);
        return;
      }

      // Interactive Dragging of Existing Canvas Guides (in Select mode!)
      if (state.editMode && state.showRulers && state.tool === 'select' && state.guides[pageIdx] && state.guides[pageIdx].length) {
        const gList = state.guides[pageIdx];
        const hitTolX = 7 / Math.max(100, view.stageW);
        const hitTolY = 7 / Math.max(100, view.stageH);
        const gIdx = gList.findIndex((g) => (g.axis === 'h' ? Math.abs(g.pos - pt.y) < hitTolY : Math.abs(g.pos - pt.x) < hitTolX));
        if (gIdx >= 0) {
          e.preventDefault();
          state.dragging = true;
          state.dragPageIdx = pageIdx;
          state.dragMode = 'guide-drag';
          state.guideDrag = { pageIdx, guideIdx: gIdx, axis: gList[gIdx].axis };
          try { stage.setPointerCapture(e.pointerId); } catch (_) {}
          drawAnnotationsForPage(pageIdx);
          return;
        }
      }

      // Ruler / Measure Tool (L)
      if (state.tool === 'measure') {
        e.preventDefault();
        state.dragging = true;
        state.dragPageIdx = pageIdx;
        state.dragMode = 'measure';
        state.measureLine = { pageIdx, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
        try { stage.setPointerCapture(e.pointerId); } catch (_) {}
        drawAnnotationsForPage(pageIdx);
        return;
      }

      // DIRECT ANCHOR-POINT & BEZIER NODE EDITOR (`points` / Σημεία / D)
      if (state.tool === 'points') {
        if (!state.editMode) setEditMode(true);
        e.preventDefault();
        await ensurePageObjectsScanned(pageIdx);

        // 1. Check active target's anchors, Bezier handles, or segment click!
        if (state.activePointTarget && state.activePointTarget.pageIdx === pageIdx) {
          const curNodes = getActivePointTargetNodes();
          if (curNodes && curNodes.length) {
            const hHit = hitTestPointHandle(view, pt.x, pt.y, curNodes);
            if (hHit) {
              // Alt+Click anchor removes vertex!
              if (e.altKey && hHit.kind === 'anchor') {
                const anchorIndices = curNodes.map((n, i) => (n.cmd !== 'Z' ? i : -1)).filter((i) => i >= 0);
                if (anchorIndices.length > 2) {
                  pushUndo(pageIdx);
                  const next = JSON.parse(JSON.stringify(curNodes));
                  next.splice(hHit.nodeIdx, 1);
                  if (next[0] && next[0].cmd !== 'M') next[0] = { cmd: 'M', x: next[0].x, y: next[0].y };
                  if (state.activePointTarget.source === 'native') {
                    const p = getEffectiveNativePaths(pageIdx).find((x) => x.id === state.activePointTarget.id);
                    if (p) {
                      getPageMutation(pageIdx).pathEdits[p.id] = {
                        streamKey: p.streamKey, opStart: p.opStart, opEnd: p.opEnd, paintOp: p.paintOp,
                        ctm: p.ctm, invCtm: p.invCtm, hasFill: p.hasFill, hasStroke: p.hasStroke,
                        fillHex: p.fillHex, strokeHex: p.strokeHex, lineWidthPt: p.lineWidthPt, nodes: next
                      };
                      await rebuildMutatedPdfAndRerenderPage(pageIdx);
                    }
                  } else {
                    const a = getPageAnnos(pageIdx).find((x) => x.id === state.activePointTarget.id);
                    applyNodesToAnnoTarget(a, next);
                  }
                  state.activePointTarget.activeNodeIdx = -1;
                  drawAnnotationsForPage(pageIdx);
                  updateDimensionsUI();
                  showToast('Αφαιρέθηκε κόμβος');
                }
                return;
              }
              pushUndo(pageIdx);
              state.activePointTarget.activeNodeIdx = hHit.nodeIdx;
              state.dragging = true;
              state.dragPageIdx = pageIdx;
              state.dragMode = 'point-drag';
              state.pointDrag = {
                nodeIdx: hHit.nodeIdx,
                handleKind: hHit.kind,
                origNodes: JSON.parse(JSON.stringify(curNodes)),
                startPt: pt
              };
              try { stage.setPointerCapture(e.pointerId); } catch (_) {}
              drawAnnotationsForPage(pageIdx);
              return;
            }
            // Click directly on a segment edge -> insert new anchor point!
            const segHit = findSegmentHitOnNodes(view, pt.x, pt.y, curNodes);
            if (segHit) {
              pushUndo(pageIdx);
              const { nodes: inserted, newIdx } = insertPointOnNodes(curNodes, segHit);
              if (state.activePointTarget.source === 'native') {
                const p = getEffectiveNativePaths(pageIdx).find((x) => x.id === state.activePointTarget.id);
                if (p) {
                  getPageMutation(pageIdx).pathEdits[p.id] = {
                    streamKey: p.streamKey, opStart: p.opStart, opEnd: p.opEnd, paintOp: p.paintOp,
                    ctm: p.ctm, invCtm: p.invCtm, hasFill: p.hasFill, hasStroke: p.hasStroke,
                    fillHex: p.fillHex, strokeHex: p.strokeHex, lineWidthPt: p.lineWidthPt, nodes: inserted
                  };
                  await rebuildMutatedPdfAndRerenderPage(pageIdx);
                }
              } else {
                const a = getPageAnnos(pageIdx).find((x) => x.id === state.activePointTarget.id);
                applyNodesToAnnoTarget(a, inserted);
              }
              state.activePointTarget.activeNodeIdx = newIdx;
              drawAnnotationsForPage(pageIdx);
              updateDimensionsUI();
              showToast('Προστέθηκε νέος κόμβος στο σχήμα');
              return;
            }
          }
        }

        // 2. Otherwise pick any drawn vector annotation OR native PDF vector path to inspect & edit its nodes!
        const hitA = hitTestAnno(view, pt.x, pt.y);
        if (hitA && ['rect', 'ellipse', 'path', 'arrow', 'pen'].includes(hitA.type)) {
          if (hitA.type === 'rect' || hitA.type === 'ellipse') {
            pushUndo(pageIdx);
            hitA.nodes = shapeAnnoToPathNodes(hitA);
            hitA.type = 'path';
            delete hitA.x; delete hitA.y; delete hitA.w; delete hitA.h;
          }
          state.selectedNativeObj = null;
          state.selectedPageIdx = pageIdx;
          state.selectedIds = [hitA.id];
          state.activePointTarget = { pageIdx, source: 'anno', id: hitA.id, activeNodeIdx: -1 };
          drawAnnotationsForPage(pageIdx);
          updateDimensionsUI();
          return;
        }

        const hitPath = hitTestNativePath(pageIdx, pt.x, pt.y);
        if (hitPath) {
          state.selectedIds = [];
          state.selectedPageIdx = -1;
          state.selectedNativeObj = { pageIdx, kind: 'pdf-path', id: hitPath.id };
          state.activePointTarget = { pageIdx, source: 'native', id: hitPath.id, activeNodeIdx: -1 };
          drawAnnotationsForPage(pageIdx);
          updateDimensionsUI();
          return;
        }

        clearSelection();
        return;
      }

      // =====================================================================
      // HANDLE & ROTATION HIT-TESTING FIRST IN `select`, `text` & `edittext`!
      // 100% SYNCHRONOUS — NEVER awaits before capturing pointer!
      // =====================================================================
      if (state.editMode && (state.tool === 'select' || state.tool === 'text' || state.tool === 'edittext')) {
        const singleSel = state.selectedPageIdx === pageIdx && state.selectedIds.length === 1
          ? getPageAnnos(pageIdx).find((x) => x.id === state.selectedIds[0]) : null;
        if (singleSel && isResizable(singleSel)) {
          const cv = view.annoCanvas;
          const box = measureAnnoBox(cv.getContext('2d'), singleSel, cv.width, cv.height, view.baseW);
          if (hitTestRotateHandleOnBox(view, pt.x, pt.y, box)) {
            e.preventDefault();
            pushUndo(pageIdx);
            const cx = (box.x + box.w / 2) / cv.width, cy = (box.y + box.h / 2) / cv.height;
            state.dragging = true;
            state.dragPageIdx = pageIdx;
            state.dragMode = 'rotate';
            state.rotDrag = {
              targetKind: 'anno', id: singleSel.id, cx, cy,
              startAngle: Math.atan2((pt.y - cy) * view.baseH, (pt.x - cx) * view.baseW),
              origRot: singleSel.rot || 0
            };
            try { stage.setPointerCapture(e.pointerId); } catch (_) {}
            return;
          }
          const handle = hitTest8HandleOnBox(view, pt.x, pt.y, box);
          if (handle) {
            e.preventDefault();
            pushUndo(pageIdx);
            state.dragging = true;
            state.dragPageIdx = pageIdx;
            state.dragMode = 'resize';
            state.resizeHandle = handle;
            state.dragStartNorm = pt;
            const snap = JSON.parse(JSON.stringify(singleSel));
            snap._origNormBox = { x: box.x / cv.width, y: box.y / cv.height, w: box.w / cv.width, h: box.h / cv.height };
            state.dragOrigSnapshots = new Map([[singleSel.id, snap]]);
            try { stage.setPointerCapture(e.pointerId); } catch (_) {}
            return;
          }
        }

        // Handles & Rotate Lollipop for Single Selected NATIVE PDF Image or Vector Path (never phantom handles on multi-selection!)
        const selNativesForH = getSelectedNativeObjects();
        const selNative = selNativesForH.length === 1 ? selNativesForH[0] : null;
        if (selNative && selNative.pageIdx === pageIdx && selNative.curBox) {
          const cv = view.annoCanvas;
          const b = selNative.curBox;
          const pxBox = { x: b.x * cv.width, y: b.y * cv.height, w: b.w * cv.width, h: b.h * cv.height };
          if (hitTestRotateHandleOnBox(view, pt.x, pt.y, pxBox)) {
            e.preventDefault();
            pushUndo(pageIdx);
            const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
            state.dragging = true;
            state.dragPageIdx = pageIdx;
            state.dragMode = 'native-rotate';
            state.rotDrag = {
              targetKind: selNative.kind, id: selNative.id, cx, cy,
              startAngle: Math.atan2((pt.y - cy) * view.baseH, (pt.x - cx) * view.baseW),
              origRot: selNative.rot || 0,
              origBox: { ...b },
              origNodes: selNative.nodes ? JSON.parse(JSON.stringify(selNative.nodes)) : null
            };
            try { stage.setPointerCapture(e.pointerId); } catch (_) {}
            return;
          }
          const nh = hitTest8HandleOnBox(view, pt.x, pt.y, pxBox);
          if (nh) {
            e.preventDefault();
            pushUndo(pageIdx);
            state.dragging = true;
            state.dragPageIdx = pageIdx;
            state.dragMode = 'native-resize';
            state.resizeHandle = nh;
            state.dragStartNorm = pt;
            state.dragOrigSnapshots = {
              kind: selNative.kind, id: selNative.id,
              origBox: { ...b }, rot: selNative.rot || 0,
              origNodes: selNative.nodes ? JSON.parse(JSON.stringify(selNative.nodes)) : null
            };
            try { stage.setPointerCapture(e.pointerId); } catch (_) {}
            return;
          }
        }
      }

      // =====================================================================
      // CORELDRAW-SMOOTH PICK / MOVE MODE (`select` / `V`)
      // CRITICAL: Check overlay annotations & cached native objects 100% SYNCHRONOUSLY
      // BEFORE any `await` so setPointerCapture & 60fps dragging NEVER drop on heavy .cdr/.pdf files!
      // =====================================================================
      if (state.tool === 'select') {
        if (!state.editMode) return; // Calm Reader mode: native copy/select text!

        const prevSelPage = state.selectedPageIdx;

        // 1. Existing overlay annotations (Text, Shapes, Pen, Brush, Images) — 0ms SYNCHRONOUS!
        const hit = hitTestAnno(view, pt.x, pt.y);
        if (hit) {
          e.preventDefault();
          try { window.getSelection().removeAllRanges(); } catch (_) {}
          setSelectedNativeObjs([]);
          state.activePointTarget = null;
          if (e.shiftKey && state.selectedPageIdx === pageIdx) {
            const grpIds = expandOverlayGroupIds(pageIdx, [hit.id]);
            if (state.selectedIds.includes(hit.id)) state.selectedIds = state.selectedIds.filter((id) => !grpIds.includes(id));
            else state.selectedIds = Array.from(new Set(state.selectedIds.concat(grpIds)));
          } else if (!state.selectedIds.includes(hit.id) || state.selectedPageIdx !== pageIdx) {
            state.selectedPageIdx = pageIdx;
            state.selectedIds = expandOverlayGroupIds(pageIdx, [hit.id]);
          }
          if (prevSelPage >= 0 && prevSelPage !== pageIdx) drawAnnotationsForPage(prevSelPage);

          pushUndo(pageIdx);
          if (e.altKey) {
            const clones = [];
            for (const orig of getSelectedAnnos(pageIdx)) {
              const c = JSON.parse(JSON.stringify(orig));
              c.id = uid();
              getPageAnnos(pageIdx).push(c);
              clones.push(c.id);
            }
            state.selectedIds = clones;
          }
          state.dragOrigSnapshots = new Map(getSelectedAnnos(pageIdx).map((a) => [a.id, JSON.parse(JSON.stringify(a))]));
          state.dragging = true;
          state.dragPageIdx = pageIdx;
          state.dragMode = 'move';
          state.dragStartNorm = pt;
          try { stage.setPointerCapture(e.pointerId); } catch (_) {}
          drawAnnotationsForPage(pageIdx);
          updateDimensionsUI();
          return;
        }

        // 1b. If multiple NATIVE CorelDRAW/PDF objects are selected, clicking ANYWHERE inside their group box moves the WHOLE group at 60fps!
        if (!e.shiftKey && state.selectedNativeObjs.length > 1 && state.selectedNativeObjs[0].pageIdx === pageIdx) {
          const grp = getSelectedNativeObjects().filter((x) => x.pageIdx === pageIdx && x.curBox);
          if (grp.length > 1) {
            let gMinX = Infinity, gMinY = Infinity, gMaxX = -Infinity, gMaxY = -Infinity;
            for (const g of grp) {
              gMinX = Math.min(gMinX, g.curBox.x); gMinY = Math.min(gMinY, g.curBox.y);
              gMaxX = Math.max(gMaxX, g.curBox.x + g.curBox.w); gMaxY = Math.max(gMaxY, g.curBox.y + g.curBox.h);
            }
            if (pt.x >= gMinX - 0.005 && pt.x <= gMaxX + 0.005 && pt.y >= gMinY - 0.005 && pt.y <= gMaxY + 0.005) {
              e.preventDefault();
              pushUndo(pageIdx);
              if (e.altKey) {
                const clones = [];
                for (const g of grp) {
                  if (g.kind !== 'pdf-path') continue;
                  const c = nativePathToOverlayAnno(g, 0, 0);
                  getPageAnnos(pageIdx).push(c);
                  clones.push(c.id);
                }
                if (clones.length) {
                  setSelectedNativeObjs([]);
                  state.selectedPageIdx = pageIdx;
                  state.selectedIds = clones;
                  state.dragOrigSnapshots = new Map(getSelectedAnnos(pageIdx).map((a) => [a.id, JSON.parse(JSON.stringify(a))]));
                  state.dragging = true; state.dragPageIdx = pageIdx; state.dragMode = 'move'; state.dragStartNorm = pt;
                  try { stage.setPointerCapture(e.pointerId); } catch (_) {}
                  drawAnnotationsForPage(pageIdx); updateDimensionsUI();
                  return;
                }
              }
              state.dragOrigSnapshots = {
                multi: true,
                items: grp.map((g) => g.kind === 'pdf-image'
                  ? { kind: 'pdf-image', id: g.id, origBox: { ...g.curBox }, rot: g.rot || 0 }
                  : { kind: 'pdf-path', id: g.id, origBox: { ...g.curBox }, rot: g.rot || 0, origNodes: JSON.parse(JSON.stringify(g.nodes)) })
              };
              state.dragging = true;
              state.dragPageIdx = pageIdx;
              state.dragMode = 'native-multi-move';
              state.dragStartNorm = pt;
              try { stage.setPointerCapture(e.pointerId); } catch (_) {}
              drawAnnotationsForPage(pageIdx);
              updateDimensionsUI();
              return;
            }
          }
        }

        // Track pointerup across any async scan/promotion so fast clicks NEVER stick in dragging state!
        let ptrUpDuringAsync = false;
        const onEarlyUp = () => { ptrUpDuringAsync = true; };
        if (!state.pageObjects[pageIdx]) {
          window.addEventListener('pointerup', onEarlyUp, { once: true });
          await ensurePageObjectsScanned(pageIdx);
          window.removeEventListener('pointerup', onEarlyUp);
        }

        // 2. Native PDF Text -> promote seamlessly (ZERO white box!) & allow instant drag-move!
        const hitTxt = hitTestNativeText(pageIdx, pt.x, pt.y);
        if (hitTxt) {
          e.preventDefault();
          try { window.getSelection().removeAllRanges(); } catch (_) {}
          if (!ptrUpDuringAsync) window.addEventListener('pointerup', onEarlyUp, { once: true });
          const promoted = await promoteNativeTextToEditable(pageIdx, hitTxt, false);
          window.removeEventListener('pointerup', onEarlyUp);
          if (promoted && !ptrUpDuringAsync) {
            state.dragOrigSnapshots = new Map([[promoted.id, JSON.parse(JSON.stringify(promoted))]]);
            state.dragging = true;
            state.dragPageIdx = pageIdx;
            state.dragMode = 'move';
            state.dragStartNorm = pt;
            try { stage.setPointerCapture(e.pointerId); } catch (_) {}
          }
          return;
        }

        // 3 & 4. Native PDF/CDR/AI Embedded Images & Vector Paths (Single, Shift+Multi-Select & Alt+Drag Duplicate!)
        const hitImg = hitTestNativeImage(pageIdx, pt.x, pt.y);
        const hitPath = !hitImg ? hitTestNativePath(pageIdx, pt.x, pt.y) : null;
        if (hitImg || hitPath) {
          e.preventDefault();
          state.selectedIds = []; state.selectedPageIdx = -1; state.activePointTarget = null;
          const hitRef = hitImg ? { pageIdx, kind: 'pdf-image', id: hitImg.id } : { pageIdx, kind: 'pdf-path', id: hitPath.id };

          // Alt+Drag on a native CorelDRAW/PDF vector path clones it into an editable vector overlay and drags it smoothly!
          if (e.altKey && hitPath && !ptrUpDuringAsync) {
            pushUndo(pageIdx);
            const cloneAnno = nativePathToOverlayAnno(hitPath, 0, 0);
            getPageAnnos(pageIdx).push(cloneAnno);
            setSelectedNativeObjs([]);
            state.selectedPageIdx = pageIdx;
            state.selectedIds = [cloneAnno.id];
            state.dragOrigSnapshots = new Map([[cloneAnno.id, JSON.parse(JSON.stringify(cloneAnno))]]);
            state.dragging = true;
            state.dragPageIdx = pageIdx;
            state.dragMode = 'move';
            state.dragStartNorm = pt;
            try { stage.setPointerCapture(e.pointerId); } catch (_) {}
            drawAnnotationsForPage(pageIdx);
            updateDimensionsUI();
            return;
          }

          if (e.shiftKey) {
            const exists = state.selectedNativeObjs.some((x) => x.id === hitRef.id && x.pageIdx === pageIdx);
            if (exists) setSelectedNativeObjs(state.selectedNativeObjs.filter((x) => !(x.id === hitRef.id && x.pageIdx === pageIdx)));
            else setSelectedNativeObjs(state.selectedNativeObjs.filter((x) => x.pageIdx === pageIdx).concat([hitRef]));
            drawAnnotationsForPage(pageIdx);
            updateDimensionsUI();
            return;
          }

          const alreadyInGroup = state.selectedNativeObjs.some((x) => x.id === hitRef.id && x.pageIdx === pageIdx);
          if (!alreadyInGroup) setSelectedNativeObjs(expandNativeGroupRefs(pageIdx, [hitRef]));

          const groupObjs = getSelectedNativeObjects().filter((x) => x.pageIdx === pageIdx);
          if (!ptrUpDuringAsync && groupObjs.length) {
            pushUndo(pageIdx);
            if (groupObjs.length === 1) {
              const g0 = groupObjs[0];
              state.dragOrigSnapshots = g0.kind === 'pdf-image'
                ? { kind: 'pdf-image', id: g0.id, origBox: { ...g0.curBox }, rot: g0.rot || 0 }
                : { kind: 'pdf-path', id: g0.id, origBox: { ...g0.curBox }, rot: g0.rot || 0, origNodes: JSON.parse(JSON.stringify(g0.nodes)) };
              state.dragMode = 'native-move';
            } else {
              state.dragOrigSnapshots = {
                multi: true,
                items: groupObjs.map((g) => g.kind === 'pdf-image'
                  ? { kind: 'pdf-image', id: g.id, origBox: { ...g.curBox }, rot: g.rot || 0 }
                  : { kind: 'pdf-path', id: g.id, origBox: { ...g.curBox }, rot: g.rot || 0, origNodes: JSON.parse(JSON.stringify(g.nodes)) })
              };
              state.dragMode = 'native-multi-move';
            }
            state.dragging = true;
            state.dragPageIdx = pageIdx;
            state.dragStartNorm = pt;
            try { stage.setPointerCapture(e.pointerId); } catch (_) {}
          }
          drawAnnotationsForPage(pageIdx);
          updateDimensionsUI();
          return;
        }

        // 5. Empty space -> Marquee multi-select box!
        e.preventDefault();
        if (!e.shiftKey) clearSelection();
        if (!ptrUpDuringAsync) {
          state.dragging = true;
          state.dragPageIdx = pageIdx;
          state.dragMode = 'marquee';
          state.marquee = { pageIdx, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
          try { stage.setPointerCapture(e.pointerId); } catch (_) {}
        }
        drawAnnotationsForPage(pageIdx);
        return;
      }

      // DIRECT PRO TEXT TOOL (`text` / `edittext` — ZERO white cover box!
      // Dragging an ALREADY-selected text moves it smoothly; single click or dblclick edits it!)
      if (state.tool === 'text' || state.tool === 'edittext') {
        e.preventDefault();
        const hitAnno = hitTestAnno(view, pt.x, pt.y);
        if (hitAnno && hitAnno.type === 'text') {
          const alreadySelected = state.selectedPageIdx === pageIdx && state.selectedIds.includes(hitAnno.id);
          state.selectedNativeObj = null;
          state.selectedPageIdx = pageIdx;
          state.selectedIds = [hitAnno.id];
          if (alreadySelected) {
            // Allow dragging already-selected text immediately even without switching to Pick tool!
            state.dragOrigSnapshots = new Map([[hitAnno.id, JSON.parse(JSON.stringify(hitAnno))]]);
            state.dragging = true;
            state.dragPageIdx = pageIdx;
            state.dragMode = 'move-or-edit';
            state.dragStartNorm = pt;
            state._moveOrEditTarget = { pageIdx, id: hitAnno.id, clientX: e.clientX, clientY: e.clientY, undoPushed: false };
            try { stage.setPointerCapture(e.pointerId); } catch (_) {}
            drawAnnotationsForPage(pageIdx);
            updateDimensionsUI();
            return;
          }
          openInlineEditor({
            pageIdx, existingId: hitAnno.id, initialText: hitAnno.text, x: hitAnno.x, y: hitAnno.y,
            size: hitAnno.size, color: hitAnno.color, bold: hitAnno.bold, italic: hitAnno.italic,
            underline: hitAnno.underline, strike: hitAnno.strike, uppercase: hitAnno.uppercase,
            align: hitAnno.align, lineHeight: hitAnno.lineHeight, letterSpacing: hitAnno.letterSpacing,
            shadow: hitAnno.shadow, textStrokeColor: hitAnno.textStrokeColor, textStrokePt: hitAnno.textStrokePt,
            boxW: hitAnno.boxW, font: hitAnno.font, bg: hitAnno.bg, coverBox: hitAnno.coverBox, rot: hitAnno.rot || 0
          });
          return;
        }
        if (!state.pageObjects[pageIdx]) await ensurePageObjectsScanned(pageIdx);
        const hitTxt = hitTestNativeText(pageIdx, pt.x, pt.y);
        if (hitTxt) {
          await promoteNativeTextToEditable(pageIdx, hitTxt, true);
          return;
        }
        openInlineEditor({
          pageIdx, initialText: '', x: pt.x, y: pt.y, size: state.strokeSize, color: state.color,
          bold: state.textBold, italic: state.textItalic, underline: state.textUnderline,
          strike: state.textStrike, uppercase: state.textUppercase, align: state.textAlign,
          lineHeight: state.textLineHeight, letterSpacing: state.textLetterSpacing,
          shadow: state.textShadow, textStrokeColor: state.textStrokeColor, textStrokePt: state.textStrokePt,
          font: state.fontFamily, bg: state.textBg ? '#FFFFFF' : null
        });
        return;
      }

      if (state.tool === 'note') {
        e.preventDefault();
        askPrompt('Νέο Σχόλιο (Sticky Note)', '', (val) => {
          pushUndo(pageIdx);
          const note = { id: uid(), type: 'note', x: pt.x, y: pt.y, text: val, created: new Date().toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' }) };
          getPageAnnos(pageIdx).push(note);
          state.activeNoteId = note.id;
          closePrepressRail();
          if (window.innerWidth > 820) el.commentsRail.hidden = false;
          renderNotePinsForPage(pageIdx);
          refreshCommentsUI();
          showToast('Προστέθηκε σχόλιο στη σελίδα ' + (pageIdx + 1));
        });
        return;
      }

      if (state.tool === 'stamp' && state.pendingStamp) {
        e.preventDefault();
        pushUndo(pageIdx);
        const item = {
          id: uid(), type: 'stamp', x: clamp(pt.x - 0.12, 0.01, 0.74), y: clamp(pt.y - 0.034, 0.01, 0.92),
          w: 0.24, h: 0.068, text: state.pendingStamp.text, color: state.pendingStamp.color, opacity: state.objOpacity, rot: 0
        };
        getPageAnnos(pageIdx).push(item);
        setTool('select', true);
        state.selectedPageIdx = pageIdx;
        state.selectedIds = [item.id];
        drawAnnotationsForPage(pageIdx);
        updateDimensionsUI();
        return;
      }

      if (state.tool === 'sign' && state.pendingSignSrc) { e.preventDefault(); placeImageOverlay(state.pendingSignSrc, 'sign', pt.x, pt.y, 0.24, pageIdx); return; }
      if (state.tool === 'image' && state.pendingImgSrc) { e.preventDefault(); placeImageOverlay(state.pendingImgSrc, 'image', pt.x, pt.y, 0.30, pageIdx); return; }

      // Drag-drawing tools: brush, pen, whiteout, highlight, rect, roundrect, ellipse, polygon, star, arrow
      e.preventDefault();
      state.dragging = true;
      state.dragPageIdx = pageIdx;
      state.dragMode = 'draw';
      const strokeW = state.strokePt || 2.0;

      if (state.tool === 'brush') {
        if (state.selectedIds.length || state.selectedNativeObj) clearSelection();
        const bCol = state.strokeColor || state.color || '#000000';
        const wPt = clamp(Number(state.brushWidthPt) || 1.6, 0.3, 24);
        const sm = clamp(Number(state.brushSmooth ?? 0.68), 0, 1);
        const tap = state.brushTapered !== false;
        const p0 = { x: pt.x, y: pt.y, t: e.timeStamp || performance.now(), p: (e.pointerType === 'pen' && e.pressure > 0) ? e.pressure : 0.5 };
        const initBuilt = ST && ST.buildProInkStroke
          ? ST.buildProInkStroke([p0], { widthPt: wPt, smoothness: sm, tapered: tap, pageBaseW: view.baseW, pageBaseH: view.baseH })
          : null;
        state.draftAnno = {
          id: uid(), type: 'ink-draft', isBrush: true, color: bCol,
          widthPt: wPt, smoothness: sm, tapered: tap,
          shadow: !!state.objShadow, blendMode: state.objMultiply ? 'multiply' : 'normal',
          opacity: state.objOpacity, inkSpine: [p0],
          _liveNodes: initBuilt ? initBuilt.nodes : null,
          _liveFilled: initBuilt ? initBuilt.isFilledRibbon : tap
        };
      } else if (state.tool === 'pen') {
        const bCol = state.strokeColor || state.color || '#000000';
        state.draftAnno = { id: uid(), type: 'pen', isBrush: false, color: bCol, strokeColor: bCol, strokeDash: state.strokeDash || 'solid', shadow: !!state.objShadow, blendMode: state.objMultiply ? 'multiply' : 'normal', stroke: strokeW, opacity: state.objOpacity, pts: [[pt.x, pt.y]] };
      } else if (state.tool === 'line') {
        const lCol = state.strokeColor || state.color || '#000000';
        state.draftAnno = { id: uid(), type: 'line', color: lCol, strokeColor: lCol, strokeDash: state.strokeDash || 'solid', shadow: !!state.objShadow, blendMode: state.objMultiply ? 'multiply' : 'normal', stroke: strokeW, opacity: state.objOpacity, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
      } else if (state.tool === 'arrow') {
        const aCol = state.strokeColor || state.color || '#DC2626';
        state.draftAnno = { id: uid(), type: 'arrow', color: aCol, strokeDash: state.strokeDash || 'solid', shadow: !!state.objShadow, blendMode: state.objMultiply ? 'multiply' : 'normal', stroke: strokeW, opacity: state.objOpacity, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
      } else if (state.tool === 'whiteout') {
        const bgSample = samplePixelRgb(view, pt.x, pt.y);
        const coverCol = (bgSample && (state.color === '#000000' || state.color === '#FFFFFF')) ? bgSample.hex : state.color;
        state.draftAnno = { id: uid(), type: 'whiteout', color: coverCol || '#FFFFFF', x: pt.x, y: pt.y, w: 0, h: 0, opacity: 100, rot: 0 };
      } else {
        const fCol = state.shapeFill ? (state.fillColor || state.color) : null;
        const sCol = state.strokeColor || (!fCol ? (state.color || '#000000') : null);
        state.draftAnno = {
          id: uid(), type: state.tool,
          color: state.tool === 'highlight' && state.color === '#000000' ? '#EAB308' : (fCol || sCol || state.color),
          fillColor: fCol, strokeColor: sCol,
          stroke: strokeW, strokeDash: state.strokeDash || 'solid',
          cornerRadius: state.tool === 'rect' ? (state.cornerRadius || 0) : 0,
          shadow: !!state.objShadow, blendMode: state.objMultiply ? 'multiply' : 'normal',
          filled: !!fCol, opacity: state.objOpacity, rot: 0,
          x: pt.x, y: pt.y, w: 0, h: 0
        };
      }
      try { stage.setPointerCapture(e.pointerId); } catch (_) {}
      drawAnnotationsForPage(pageIdx);
    });

    stage.addEventListener('pointermove', (e) => {
      const pt = getNormPoint(view, e);
      if (state.editMode && state.showRulers) {
        state.rulerCursor = { x: e.clientX, y: e.clientY };
        renderStudioRulers();
      }
      if (state.tool === 'eyedrop') {
        inspectEyedropAt(view, e, pt);
        return;
      }
      if (state.tool === 'bezierpen' && state.bezierPen && state.bezierPen.pageIdx === view.pageIdx && !state.dragging) {
        state.bezierPen.cursor = pt;
        drawAnnotationsForPage(view.pageIdx);
        return;
      }

      // Live hover feedback & dynamic resize/rotate/crop cursor in Edit mode!
      if (!state.dragging) {
        if (state.cropState && state.cropState.pageIdx === view.pageIdx && ST) {
          const cv = view.annoCanvas;
          const sf = cv.width / REF_PAGE_WIDTH;
          const cb = state.cropState.cropBox;
          const ch = ST.hitTestCropHandles(pt.x * cv.width, pt.y * cv.height, { x: cb.x * cv.width, y: cb.y * cv.height, w: cb.w * cv.width, h: cb.h * cv.height }, sf);
          let cCur = 'crosshair';
          if (ch === 'nw' || ch === 'se') cCur = 'nwse-resize';
          else if (ch === 'ne' || ch === 'sw') cCur = 'nesw-resize';
          else if (ch === 'n' || ch === 's') cCur = 'ns-resize';
          else if (ch === 'e' || ch === 'w') cCur = 'ew-resize';
          else if (ch === 'move') cCur = 'move';
          view.annoCanvas.style.cursor = cCur;
          return;
        }
        if (state.editMode && (state.tool === 'select' || state.tool === 'text' || state.tool === 'edittext' || state.tool === 'points')) {
          const cv = view.annoCanvas;
          let cur = (state.tool === 'text' || state.tool === 'edittext') ? 'text' : 'default';
          const singleSel = state.selectedPageIdx === view.pageIdx && state.selectedIds.length === 1
            ? getPageAnnos(view.pageIdx).find((x) => x.id === state.selectedIds[0]) : null;
          const selNative = getSelectedNativeObject();
          let activePxBox = null;
          if (singleSel && isResizable(singleSel) && state.tool !== 'points') {
            activePxBox = measureAnnoBox(cv.getContext('2d'), singleSel, cv.width, cv.height, view.baseW);
          } else if (selNative && selNative.pageIdx === view.pageIdx && selNative.curBox && state.tool !== 'points') {
            const b = selNative.curBox;
            activePxBox = { x: b.x * cv.width, y: b.y * cv.height, w: b.w * cv.width, h: b.h * cv.height };
          }

          if (activePxBox) {
            if (hitTestRotateHandleOnBox(view, pt.x, pt.y, activePxBox)) cur = 'grab';
            else {
              const hh = hitTest8HandleOnBox(view, pt.x, pt.y, activePxBox);
              if (hh === 'nw' || hh === 'se') cur = 'nwse-resize';
              else if (hh === 'ne' || hh === 'sw') cur = 'nesw-resize';
              else if (hh === 'n' || hh === 's') cur = 'ns-resize';
              else if (hh === 'e' || hh === 'w') cur = 'ew-resize';
            }
          }

          let nextHover = null;
          if (cur === 'default' || cur === 'text') {
            if (state.tool === 'points') {
              const pNodes = state.activePointTarget && state.activePointTarget.pageIdx === view.pageIdx ? getActivePointTargetNodes() : null;
              if (pNodes && hitTestPointHandle(view, pt.x, pt.y, pNodes)) {
                cur = 'pointer';
              } else {
                const hp = hitTestNativePath(view.pageIdx, pt.x, pt.y);
                if (hp) {
                  nextHover = { pageIdx: view.pageIdx, kind: 'pdf-path', id: hp.id, ...hp.curBox, label: 'Διάνυσμα PDF (Σημεία)' };
                  cur = 'pointer';
                }
              }
            } else if (state.tool === 'edittext') {
              const ht = hitTestNativeText(view.pageIdx, pt.x, pt.y);
              if (ht) nextHover = { pageIdx: view.pageIdx, kind: 'pdf-text', id: ht.id, x: ht.x, y: ht.y, w: ht.w, h: ht.h, label: 'Κείμενο PDF' };
            } else if (state.tool === 'select') {
              const ha = hitTestAnno(view, pt.x, pt.y);
              if (ha) {
                cur = 'move';
              } else {
                const ht = hitTestNativeText(view.pageIdx, pt.x, pt.y);
                if (ht) { nextHover = { pageIdx: view.pageIdx, kind: 'pdf-text', id: ht.id, x: ht.x, y: ht.y, w: ht.w, h: ht.h, label: 'Κείμενο PDF' }; cur = 'move'; }
                else {
                  const hi = hitTestNativeImage(view.pageIdx, pt.x, pt.y);
                  if (hi) { nextHover = { pageIdx: view.pageIdx, kind: 'pdf-image', id: hi.id, ...hi.curBox, label: hi.dpi ? `Εικόνα (${hi.dpi} DPI)` : 'Εικόνα PDF' }; cur = 'move'; }
                  else {
                    const hp = hitTestNativePath(view.pageIdx, pt.x, pt.y);
                    if (hp) { nextHover = { pageIdx: view.pageIdx, kind: 'pdf-path', id: hp.id, ...hp.curBox, label: 'Διάνυσμα PDF' }; cur = 'move'; }
                  }
                }
              }
            }
          }
          view.annoCanvas.style.cursor = cur;
          const prevId = state.hoveredNativeObj ? state.hoveredNativeObj.id : null;
          const nextId = nextHover ? nextHover.id : null;
          if (prevId !== nextId) {
            state.hoveredNativeObj = nextHover;
            drawAnnotationsForPage(view.pageIdx);
            if (nextHover) {
              updateDimensionsUI({
                label: nextHover.label,
                xPt: nextHover.x * view.baseW, yPt: nextHover.y * view.baseH,
                wPt: nextHover.w * view.baseW, hPt: nextHover.h * view.baseH
              });
            } else {
              updateDimensionsUI();
            }
          }
        }
        return;
      }

      if (state.dragPageIdx !== view.pageIdx) return;

      if (state.dragMode === 'bezierpen-handle' && state.bezierPen && state.bezierPen.anchors.length) {
        const last = state.bezierPen.anchors[state.bezierPen.anchors.length - 1];
        last.outX = pt.x; last.outY = pt.y;
        last.inX = last.x * 2 - pt.x; last.inY = last.y * 2 - pt.y;
        last.smooth = true;
        state.bezierPen.cursor = pt;
        drawAnnotationsForPage(view.pageIdx);
        return;
      }

      if (state.dragMode === 'guide-drag' && state.guideDrag) {
        const gd = state.guideDrag;
        const g = state.guides[gd.pageIdx] && state.guides[gd.pageIdx][gd.guideIdx];
        if (g) {
          g.pos = clamp(gd.axis === 'h' ? pt.y : pt.x, -0.05, 1.05);
          drawAnnotationsForPage(gd.pageIdx);
        }
        return;
      }

      if (state.dragMode === 'measure' && state.measureLine) {
        state.measureLine.x2 = e.shiftKey && Math.abs(pt.x - state.measureLine.x1) < Math.abs(pt.y - state.measureLine.y1) ? state.measureLine.x1 : pt.x;
        state.measureLine.y2 = e.shiftKey && Math.abs(pt.y - state.measureLine.y1) <= Math.abs(pt.x - state.measureLine.x1) ? state.measureLine.y1 : pt.y;
        drawAnnotationsForPage(view.pageIdx);
        return;
      }

      if (state.dragMode === 'marquee' && state.marquee) {
        state.marquee.x2 = pt.x; state.marquee.y2 = pt.y;
        drawAnnotationsForPage(view.pageIdx);
        return;
      }

      // Interactive Crop Drag (8 handles + inside crop pan + aspect ratio lock!)
      if (state.dragMode === 'crop-drag' && state.cropState && state.cropState.origCropBox && ST) {
        const cs = state.cropState;
        const ob = cs.origCropBox;
        const ib = cs.imgBox;
        const dx = pt.x - cs.dragStart.x, dy = pt.y - cs.dragStart.y;
        const h = cs.dragHandle;
        if (h === 'move') {
          cs.cropBox = {
            x: clamp(ob.x + dx, ib.x, ib.x + ib.w - ob.w),
            y: clamp(ob.y + dy, ib.y, ib.y + ib.h - ob.h),
            w: ob.w, h: ob.h
          };
        } else {
          let nx = ob.x, ny = ob.y, nw = ob.w, nh = ob.h;
          if (h.includes('e')) nw = Math.max(0.01, ob.w + dx);
          if (h.includes('s')) nh = Math.max(0.01, ob.h + dy);
          if (h.includes('w')) { nw = Math.max(0.01, ob.w - dx); nx = ob.x + (ob.w - nw); }
          if (h.includes('n')) { nh = Math.max(0.01, ob.h - dy); ny = ob.y + (ob.h - nh); }
          cs.cropBox = ST.constrainCropRect({ x: nx, y: ny, w: nw, h: nh }, ib, cs.ratio, h, view.baseW, view.baseH);
        }
        drawAnnotationsForPage(view.pageIdx);
        return;
      }

      if (state.dragMode === 'draw' && state.draftAnno) {
        if (state.draftAnno.type === 'ink-draft') {
          const evs = (typeof e.getCoalescedEvents === 'function') ? e.getCoalescedEvents() : null;
          const evList = (evs && evs.length) ? evs : [e];
          for (const ev of evList) {
            const p2 = getNormPoint(view, ev);
            state.draftAnno.inkSpine.push({
              x: p2.x, y: p2.y, t: ev.timeStamp || performance.now(),
              p: (ev.pointerType === 'pen' && ev.pressure > 0) ? ev.pressure : 0.5
            });
          }
          if (ST && ST.buildProInkStroke) {
            const built = ST.buildProInkStroke(state.draftAnno.inkSpine, {
              widthPt: state.draftAnno.widthPt,
              smoothness: state.draftAnno.smoothness,
              tapered: state.draftAnno.tapered,
              pageBaseW: view.baseW,
              pageBaseH: view.baseH
            });
            if (built && built.nodes) {
              state.draftAnno._liveNodes = built.nodes;
              state.draftAnno._liveFilled = built.isFilledRibbon;
            }
          }
          drawAnnotationsForPage(view.pageIdx);
          return;
        }
        if (state.draftAnno.type === 'pen') state.draftAnno.pts.push([pt.x, pt.y]);
        else if (state.draftAnno.type === 'arrow' || state.draftAnno.type === 'line') {
          let x2 = pt.x, y2 = pt.y;
          if (e.shiftKey) {
            const dxPt = (pt.x - state.draftAnno.x1) * view.baseW;
            const dyPt = (pt.y - state.draftAnno.y1) * view.baseH;
            const dist = Math.hypot(dxPt, dyPt);
            const snapAng = Math.round(Math.atan2(dyPt, dxPt) / (Math.PI / 12)) * (Math.PI / 12);
            x2 = clamp(state.draftAnno.x1 + (Math.cos(snapAng) * dist) / view.baseW, 0, 1);
            y2 = clamp(state.draftAnno.y1 + (Math.sin(snapAng) * dist) / view.baseH, 0, 1);
          }
          state.draftAnno.x2 = x2; state.draftAnno.y2 = y2;
        } else {
          state.draftAnno.w = pt.x - state.draftAnno.x;
          state.draftAnno.h = pt.y - state.draftAnno.y;
          if (e.shiftKey) {
            const sidePt = Math.max(Math.abs(state.draftAnno.w) * view.baseW, Math.abs(state.draftAnno.h) * view.baseH);
            state.draftAnno.w = Math.sign(state.draftAnno.w || 1) * (sidePt / view.baseW);
            state.draftAnno.h = Math.sign(state.draftAnno.h || 1) * (sidePt / view.baseH);
          }
        }
        drawAnnotationsForPage(view.pageIdx);
        return;
      }

      // Direct Anchor-Point / Bezier Handle Dragging (60 fps!)
      if (state.dragMode === 'point-drag' && state.pointDrag && state.activePointTarget) {
        const pd = state.pointDrag;
        const dx = pt.x - pd.startPt.x, dy = pt.y - pd.startPt.y;
        const nodes = JSON.parse(JSON.stringify(pd.origNodes));
        const nd = nodes[pd.nodeIdx];
        if (nd) {
          if (pd.handleKind === 'anchor') {
            nd.x = clamp(nd.x + dx, 0, 1);
            nd.y = clamp(nd.y + dy, 0, 1);
            // Move incoming handle c2 and outgoing handle c1 along with anchor!
            if (nd.cmd === 'C') { nd.c2x = clamp(nd.c2x + dx, 0, 1); nd.c2y = clamp(nd.c2y + dy, 0, 1); }
            const nxt = nodes[pd.nodeIdx + 1];
            if (nxt && nxt.cmd === 'C') { nxt.c1x = clamp(nxt.c1x + dx, 0, 1); nxt.c1y = clamp(nxt.c1y + dy, 0, 1); }
            // Closed loop wraparound: if moving first M and last anchor overlaps it, keep closed loop intact!
            if (pd.nodeIdx === 0) {
              const lastA = nodes.length >= 2 && nodes[nodes.length - 1].cmd === 'Z' ? nodes[nodes.length - 2] : null;
              const orig0 = pd.origNodes[0];
              if (lastA && Math.hypot(lastA.x - orig0.x, lastA.y - orig0.y) < 0.002) {
                lastA.x = nd.x; lastA.y = nd.y;
                if (lastA.cmd === 'C') { lastA.c2x = clamp(lastA.c2x + dx, 0, 1); lastA.c2y = clamp(lastA.c2y + dy, 0, 1); }
              }
            }
          } else if (pd.handleKind === 'c1' && nd.cmd === 'C') {
            nd.c1x = clamp(nd.c1x + dx, 0, 1); nd.c1y = clamp(nd.c1y + dy, 0, 1);
          } else if (pd.handleKind === 'c2' && nd.cmd === 'C') {
            nd.c2x = clamp(nd.c2x + dx, 0, 1); nd.c2y = clamp(nd.c2y + dy, 0, 1);
          }
        }
        if (state.activePointTarget.source === 'native') {
          state.nativeDragPreview = { kind: 'pdf-path', id: state.activePointTarget.id, nodes };
        } else {
          const a = getPageAnnos(view.pageIdx).find((x) => x.id === state.activePointTarget.id);
          applyNodesToAnnoTarget(a, nodes);
        }
        drawAnnotationsForPage(view.pageIdx);
        updateDimensionsUI();
        return;
      }

      // Live Rotation Drag (Annotations & Native PDF Objects!)
      if ((state.dragMode === 'rotate' || state.dragMode === 'native-rotate') && state.rotDrag) {
        const rd = state.rotDrag;
        const curAngle = Math.atan2((pt.y - rd.cy) * view.baseH, (pt.x - rd.cx) * view.baseW);
        let deg = rd.origRot + ((curAngle - rd.startAngle) * 180) / Math.PI;
        if (e.shiftKey) deg = Math.round(deg / 15) * 15;
        while (deg > 180) deg -= 360;
        while (deg < -180) deg += 360;
        deg = Math.round(deg);

        if (state.dragMode === 'rotate') {
          const a = getPageAnnos(view.pageIdx).find((x) => x.id === rd.id);
          if (a) a.rot = deg;
        } else if (rd.targetKind === 'pdf-image') {
          state.nativeDragPreview = { kind: 'pdf-image', id: rd.id, box: { ...rd.origBox }, rot: deg };
        } else if (rd.targetKind === 'pdf-path' && rd.origNodes) {
          const rotNodes = rotateNodesAroundCenter(rd.origNodes, rd.origBox, deg - rd.origRot, view.baseW, view.baseH);
          state.nativeDragPreview = { kind: 'pdf-path', id: rd.id, nodes: rotNodes, rot: deg };
        }
        drawAnnotationsForPage(view.pageIdx);
        updateDimensionsUI();
        return;
      }

      // Multi-Native CorelDRAW/PDF Objects Group Move (60 fps preview + Shift axis-lock!)
      if (state.dragMode === 'native-multi-move' && state.dragOrigSnapshots && state.dragOrigSnapshots.multi) {
        let dx = pt.x - state.dragStartNorm.x, dy = pt.y - state.dragStartNorm.y;
        if (!state.nativeDragPreviews && Math.hypot(dx, dy) < 0.0012) return;
        if (e.shiftKey) {
          if (Math.abs(dx * view.baseW) >= Math.abs(dy * view.baseH)) dy = 0; else dx = 0;
        }
        const map = new Map();
        for (const it of state.dragOrigSnapshots.items) {
          if (it.kind === 'pdf-image') {
            map.set(it.id, { kind: 'pdf-image', id: it.id, box: { x: it.origBox.x + dx, y: it.origBox.y + dy, w: it.origBox.w, h: it.origBox.h }, rot: it.rot || 0 });
          } else if (it.kind === 'pdf-path' && it.origNodes) {
            map.set(it.id, { kind: 'pdf-path', id: it.id, nodes: translateNodes(it.origNodes, dx, dy), rot: it.rot || 0 });
          }
        }
        state.nativeDragPreviews = map;
        drawAnnotationsForPage(view.pageIdx);
        updateDimensionsUI();
        return;
      }

      // Native PDF Image / Vector Path Move & 8-Handle Resize (60 fps preview + Shift axis-lock + Alt center-resize!)
      if ((state.dragMode === 'native-move' || state.dragMode === 'native-resize') && state.dragOrigSnapshots) {
        const snap = state.dragOrigSnapshots;
        let dx = pt.x - state.dragStartNorm.x, dy = pt.y - state.dragStartNorm.y;
        // Ignore sub-pixel click tremor on single click-to-select so we don't trigger a redundant PDF rebuild!
        if (state.dragMode === 'native-move' && !state.nativeDragPreview && Math.hypot(dx, dy) < 0.0012) return;
        if (state.dragMode === 'native-move' && e.shiftKey) {
          if (Math.abs(dx * view.baseW) >= Math.abs(dy * view.baseH)) dy = 0; else dx = 0;
        }
        const ob = snap.origBox;
        let nb = { ...ob };
        if (state.dragMode === 'native-move') {
          nb = { x: ob.x + dx, y: ob.y + dy, w: ob.w, h: ob.h };
        } else {
          const h = state.resizeHandle || 'se';
          let nx = ob.x, ny = ob.y, nw = ob.w, nh = ob.h;
          if (h.includes('e')) nw = Math.max(0.012, ob.w + dx);
          if (h.includes('s')) nh = Math.max(0.01, ob.h + dy);
          if (h.includes('w')) { nw = Math.max(0.012, ob.w - dx); nx = ob.x + (ob.w - nw); }
          if (h.includes('n')) { nh = Math.max(0.01, ob.h - dy); ny = ob.y + (ob.h - nh); }
          // Keep aspect ratio on corner drag for images (unlock Shift!) OR Shift-lock aspect for vector paths!
          const keepAspect = snap.kind === 'pdf-image' ? (h.length === 2 && !e.shiftKey) : (h.length === 2 && e.shiftKey);
          if (keepAspect) {
            const aspect = (ob.h || 0.01) / (ob.w || 0.01);
            nh = Math.max(0.01, nw * aspect);
            if (h.includes('n')) ny = ob.y + (ob.h - nh);
          }
          if (e.altKey) {
            const cx = ob.x + ob.w / 2, cy = ob.y + ob.h / 2;
            const dw = nw - ob.w, dh = nh - ob.h;
            nw = Math.max(0.012, ob.w + dw * 2);
            nh = Math.max(0.01, ob.h + dh * 2);
            nx = cx - nw / 2; ny = cy - nh / 2;
          }
          nb = { x: nx, y: ny, w: nw, h: nh };
        }
        if (snap.kind === 'pdf-image') {
          state.nativeDragPreview = { kind: 'pdf-image', id: snap.id, box: nb, rot: snap.rot || 0 };
        } else if (snap.kind === 'pdf-path' && snap.origNodes) {
          const nodes = state.dragMode === 'native-move'
            ? translateNodes(snap.origNodes, dx, dy)
            : transformNodesBox(snap.origNodes, ob, nb);
          state.nativeDragPreview = { kind: 'pdf-path', id: snap.id, nodes, rot: snap.rot || 0 };
        }
        drawAnnotationsForPage(view.pageIdx);
        updateDimensionsUI();
        return;
      }

      if (!state.dragOrigSnapshots || !(state.dragOrigSnapshots instanceof Map)) return;
      const dx = pt.x - state.dragStartNorm.x;
      const dy = pt.y - state.dragStartNorm.y;

      if (state.dragMode === 'move-or-edit' && state._moveOrEditTarget) {
        if (Math.hypot(e.clientX - state._moveOrEditTarget.clientX, e.clientY - state._moveOrEditTarget.clientY) < 4) return;
        if (!state._moveOrEditTarget.undoPushed) {
          pushUndo(view.pageIdx);
          state._moveOrEditTarget.undoPushed = true;
        }
        state.dragMode = 'move';
        state._moveOrEditTarget = null;
      }

      if (state.dragMode === 'move') {
        let sDx = dx, sDy = dy;
        // Shift + Drag = strict Horizontal or Vertical axis lock (CorelDRAW / Illustrator!)
        if (e.shiftKey) {
          if (Math.abs(sDx * view.baseW) >= Math.abs(sDy * view.baseH)) sDy = 0;
          else sDx = 0;
        }
        // Snap single selected object to page Guides if Rulers are active!
        const pageGuides = state.showRulers && state.guides[view.pageIdx];
        if (ST && pageGuides && pageGuides.length && state.selectedIds.length === 1) {
          const orig = state.dragOrigSnapshots.get(state.selectedIds[0]);
          if (orig && orig.x !== undefined) {
            const snappedX = ST.snapCoordToGuides(orig.x + dx, 'v', pageGuides);
            const snappedY = ST.snapCoordToGuides(orig.y + dy, 'h', pageGuides);
            sDx = snappedX - orig.x;
            sDy = snappedY - orig.y;
          }
        }
        for (const sel of getSelectedAnnos(view.pageIdx)) {
          const orig = state.dragOrigSnapshots.get(sel.id);
          if (!orig) continue;
          if (sel.type === 'path' && orig.nodes) {
            sel.nodes = translateNodes(orig.nodes, sDx, sDy);
            if (orig.inkSpine) sel.inkSpine = orig.inkSpine.map((p) => ({ ...p, x: p.x + sDx, y: p.y + sDy }));
          }
          else if (sel.type === 'pen') sel.pts = orig.pts.map(([px, py]) => [px + sDx, py + sDy]);
          else if (sel.type === 'arrow' || sel.type === 'line') {
            sel.x1 = orig.x1 + sDx; sel.y1 = orig.y1 + sDy; sel.x2 = orig.x2 + sDx; sel.y2 = orig.y2 + sDy;
          } else { sel.x = orig.x + sDx; sel.y = orig.y + sDy; }
        }
        drawAnnotationsForPage(view.pageIdx);
        updateDimensionsUI();
      } else if (state.dragMode === 'resize' && state.selectedIds.length === 1) {
        const sel = getPageAnnos(view.pageIdx).find((x) => x.id === state.selectedIds[0]);
        const orig = sel && state.dragOrigSnapshots.get(sel.id);
        if (!sel || !orig) return;
        const h = state.resizeHandle || 'se';

        if (sel.type === 'text') {
          // Smooth, exact proportional font-size scaling from ANY of the 8 handles!
          const ob = orig._origNormBox || { x: orig.x, y: orig.y, w: 0.15, h: 0.03 };
          const ow = Math.max(0.015, ob.w), oh = Math.max(0.01, ob.h);
          let scale = 1;
          if (h === 'e') scale = (ow + dx) / ow;
          else if (h === 'w') scale = (ow - dx) / ow;
          else if (h === 's') scale = (oh + dy) / oh;
          else if (h === 'n') scale = (oh - dy) / oh;
          else {
            const sx = (h.includes('e') ? (ow + dx) : (ow - dx)) / ow;
            const sy = (h.includes('s') ? (oh + dy) : (oh - dy)) / oh;
            scale = Math.abs(sx - 1) >= Math.abs(sy - 1) ? sx : sy;
          }
          scale = clamp(scale, 0.25, 10);
          const nextSize = clamp(Math.round((orig.size || 14) * scale * 2) / 2, 4, 300);
          const actualScale = nextSize / Math.max(4, orig.size || 14);
          sel.size = nextSize;
          sel.x = h.includes('w') ? orig.x + ow * (1 - actualScale) : orig.x;
          sel.y = h.includes('n') ? orig.y + oh * (1 - actualScale) : orig.y;
          syncFontSizeUI(sel.size);
        } else if (sel.type === 'path' && orig.nodes && orig._origNormBox) {
          const ob = orig._origNormBox;
          let nx = ob.x, ny = ob.y, nw = ob.w, nh = ob.h;
          if (h.includes('e')) nw = Math.max(0.012, ob.w + dx);
          if (h.includes('s')) nh = Math.max(0.01, ob.h + dy);
          if (h.includes('w')) { nw = Math.max(0.012, ob.w - dx); nx = ob.x + (ob.w - nw); }
          if (h.includes('n')) { nh = Math.max(0.01, ob.h - dy); ny = ob.y + (ob.h - nh); }
          sel.nodes = transformNodesBox(orig.nodes, ob, { x: nx, y: ny, w: nw, h: nh });
          if (orig.inkSpine && ob.w > 1e-6 && ob.h > 1e-6) {
            sel.inkSpine = orig.inkSpine.map((p) => ({
              ...p,
              x: nx + ((p.x - ob.x) / ob.w) * nw,
              y: ny + ((p.y - ob.y) / ob.h) * nh
            }));
          }
        } else {
          let nx = orig.x, ny = orig.y, nw = orig.w, nh = orig.h;
          if (h.includes('e')) nw = Math.max(0.015, orig.w + dx);
          if (h.includes('s')) nh = Math.max(0.012, orig.h + dy);
          if (h.includes('w')) { nw = Math.max(0.015, orig.w - dx); nx = orig.x + (orig.w - nw); }
          if (h.includes('n')) { nh = Math.max(0.012, orig.h - dy); ny = orig.y + (orig.h - nh); }
          if ((sel.type === 'sign' || sel.type === 'image' || e.shiftKey) && h.length === 2) {
            const aspect = (orig.h || 0.01) / (orig.w || 0.01);
            nh = Math.max(0.012, nw * aspect);
            if (h.includes('n')) ny = orig.y + (orig.h - nh);
          }
          sel.x = nx; sel.y = ny; sel.w = nw; sel.h = nh;
        }
        drawAnnotationsForPage(view.pageIdx);
        updateDimensionsUI();
      }
    });

    stage.addEventListener('pointerleave', () => {
      if (state.tool === 'eyedrop') el.eyedropHud.hidden = true;
      if (state.hoveredNativeObj && state.hoveredNativeObj.pageIdx === view.pageIdx) {
        state.hoveredNativeObj = null;
        drawAnnotationsForPage(view.pageIdx);
        updateDimensionsUI();
      }
    });

    const endPtr = async (e) => {
      if (!state.dragging || state.dragPageIdx !== view.pageIdx) return;
      const mode = state.dragMode;
      const preview = state.nativeDragPreview;
      const multiPreviews = state.nativeDragPreviews;
      state.dragging = false;
      state.dragMode = null;
      state.resizeHandle = null;
      state.dragPageIdx = -1;
      state.dragOrigSnapshots = null;
      state.pointDrag = null;
      state.rotDrag = null;
      try { stage.releasePointerCapture(e.pointerId); } catch (_) {}

      // Commit Multi-Native CorelDRAW/PDF objects group move atomically in ONE single PDF stream rebuild!
      if (mode === 'native-multi-move' && multiPreviews && multiPreviews.size > 0) {
        const mut = getPageMutation(view.pageIdx);
        for (const [, pv] of multiPreviews.entries()) {
          if (pv.kind === 'pdf-image') {
            const origImg = state.pageObjects[view.pageIdx]?.images?.find((x) => x.id === pv.id);
            const curImg = getEffectiveNativeImages(view.pageIdx).find((x) => x.id === pv.id);
            if (origImg) {
              mut.imageEdits[origImg.id] = {
                streamKey: origImg.streamKey, opStart: origImg.opStart, opEnd: origImg.opEnd,
                ctm: origImg.ctm, clipGroup: origImg.clipGroup,
                origBox: { x: origImg.x, y: origImg.y, w: origImg.w, h: origImg.h },
                newBox: { ...pv.box }, rot: pv.rot || 0,
                flipH: !!(curImg && curImg.flipH), flipV: !!(curImg && curImg.flipV)
              };
            }
          } else if (pv.kind === 'pdf-path') {
            const curPath = getEffectiveNativePaths(view.pageIdx).find((x) => x.id === pv.id);
            if (curPath) {
              mut.pathEdits[curPath.id] = {
                streamKey: curPath.streamKey, opStart: curPath.opStart, opEnd: curPath.opEnd,
                paintOp: curPath.paintOp, ctm: curPath.ctm, invCtm: curPath.invCtm,
                hasFill: curPath.hasFill, hasStroke: curPath.hasStroke,
                fillHex: curPath.fillHex, strokeHex: curPath.strokeHex,
                lineWidthPt: curPath.lineWidthPt, nodes: pv.nodes, rot: pv.rot ?? curPath.rot ?? 0
              };
            }
          }
        }
        state.nativeDragPreviews = null;
        await rebuildMutatedPdfAndRerenderPage(view.pageIdx);
        updateDimensionsUI();
        return;
      }
      state.nativeDragPreviews = null;

      // Commit native PDF image/path transform or point edit directly into the real PDF content stream!
      if ((mode === 'native-move' || mode === 'native-resize' || mode === 'native-rotate' || (mode === 'point-drag' && state.activePointTarget && state.activePointTarget.source === 'native')) && preview) {
        const mut = getPageMutation(view.pageIdx);
        if (preview.kind === 'pdf-image') {
          const origImg = state.pageObjects[view.pageIdx]?.images?.find((x) => x.id === preview.id);
          const curImg = getEffectiveNativeImages(view.pageIdx).find((x) => x.id === preview.id);
          if (origImg) {
            mut.imageEdits[origImg.id] = {
              streamKey: origImg.streamKey, opStart: origImg.opStart, opEnd: origImg.opEnd,
              ctm: origImg.ctm, clipGroup: origImg.clipGroup,
              origBox: { x: origImg.x, y: origImg.y, w: origImg.w, h: origImg.h },
              newBox: { ...preview.box },
              rot: preview.rot || 0,
              flipH: !!(curImg && curImg.flipH),
              flipV: !!(curImg && curImg.flipV)
            };
            state.nativeDragPreview = null;
            await rebuildMutatedPdfAndRerenderPage(view.pageIdx);
            updateDimensionsUI();
          }
        } else if (preview.kind === 'pdf-path') {
          const curPath = getEffectiveNativePaths(view.pageIdx).find((x) => x.id === preview.id);
          if (curPath) {
            mut.pathEdits[curPath.id] = {
              streamKey: curPath.streamKey, opStart: curPath.opStart, opEnd: curPath.opEnd,
              paintOp: curPath.paintOp, ctm: curPath.ctm, invCtm: curPath.invCtm,
              hasFill: curPath.hasFill, hasStroke: curPath.hasStroke,
              fillHex: curPath.fillHex, strokeHex: curPath.strokeHex,
              lineWidthPt: curPath.lineWidthPt, nodes: preview.nodes,
              rot: preview.rot ?? curPath.rot ?? 0
            };
            state.nativeDragPreview = null;
            await rebuildMutatedPdfAndRerenderPage(view.pageIdx);
            updateDimensionsUI();
          }
        }
        state.nativeDragPreview = null;
        return;
      }
      state.nativeDragPreview = null;

      if (mode === 'move-or-edit' && state._moveOrEditTarget) {
        const t = state._moveOrEditTarget;
        state._moveOrEditTarget = null;
        const hitAnno = getPageAnnos(t.pageIdx).find((x) => x.id === t.id);
        if (hitAnno && hitAnno.type === 'text') {
          openInlineEditor({
            pageIdx: t.pageIdx, existingId: hitAnno.id, initialText: hitAnno.text, x: hitAnno.x, y: hitAnno.y,
            size: hitAnno.size, color: hitAnno.color, bold: hitAnno.bold, italic: hitAnno.italic,
            underline: hitAnno.underline, strike: hitAnno.strike, uppercase: hitAnno.uppercase,
            align: hitAnno.align, lineHeight: hitAnno.lineHeight, letterSpacing: hitAnno.letterSpacing,
            shadow: hitAnno.shadow, textStrokeColor: hitAnno.textStrokeColor, textStrokePt: hitAnno.textStrokePt,
            boxW: hitAnno.boxW, font: hitAnno.font, bg: hitAnno.bg, coverBox: hitAnno.coverBox, rot: hitAnno.rot || 0
          });
        }
        return;
      }
      state._moveOrEditTarget = null;

      if (mode === 'crop-drag' && state.cropState) {
        state.cropState.dragHandle = null;
        state.cropState.origCropBox = null;
        drawAnnotationsForPage(view.pageIdx);
        return;
      }

      if (mode === 'bezierpen-handle') {
        if (state.bezierPen) state.bezierPen.draggingHandle = false;
        drawAnnotationsForPage(view.pageIdx);
        return;
      }

      if (mode === 'guide-drag' && state.guideDrag) {
        const gd = state.guideDrag;
        const gList = state.guides[gd.pageIdx];
        if (gList && gList[gd.guideIdx]) {
          // Dragging guide outside page edges deletes it cleanly (just like CorelDRAW & Illustrator!)
          const p = gList[gd.guideIdx].pos;
          if (p < 0 || p > 1) { gList.splice(gd.guideIdx, 1); showToast('Αφαιρέθηκε ο οδηγός'); }
        }
        state.guideDrag = null;
        drawAnnotationsForPage(view.pageIdx);
        return;
      }

      if (mode === 'measure' && state.measureLine) {
        const ml = state.measureLine;
        const dist = Math.hypot((ml.x2 - ml.x1) * view.baseW, (ml.y2 - ml.y1) * view.baseH);
        if (dist < 2 && state.prepress && state.prepress.images) {
          const hitImg = state.prepress.images.find((im) => im.page === view.pageNum && im.normBox &&
            ml.x1 >= im.normBox.x && ml.x1 <= im.normBox.x + im.normBox.w && ml.y1 >= im.normBox.y && ml.y1 <= im.normBox.y + im.normBox.h);
          if (hitImg) {
            const msg = `Εικόνα ${hitImg.name}: ${fmtDim(hitImg.placedMmW * PP.MM_TO_PT)} × ${fmtDim(hitImg.placedMmH * PP.MM_TO_PT)} ${state.unit} · ${hitImg.pxW}×${hitImg.pxH} px · ${hitImg.minDpi} DPI · ${hitImg.colorSpace}`;
            el.lblMeasureLive.textContent = msg;
            showToast(msg, 4000);
          }
          state.measureLine = null;
        }
        drawAnnotationsForPage(view.pageIdx);
      } else if (mode === 'marquee' && state.marquee) {
        const m = state.marquee;
        state.marquee = null;
        const x1 = Math.min(m.x1, m.x2), y1 = Math.min(m.y1, m.y2);
        const x2 = Math.max(m.x1, m.x2), y2 = Math.max(m.y1, m.y2);
        const isCrossing = m.x2 < m.x1; // Right-to-left drag = crossing select (AutoCAD/Corel style!)
        if ((x2 - x1) > 0.008 || (y2 - y1) > 0.008) {
          const cv = view.annoCanvas, ctx = cv.getContext('2d');
          const hits = [];
          for (const a of getPageAnnos(view.pageIdx)) {
            if (a.type === 'note' || a.locked || a.hidden) continue;
            const b = measureAnnoBox(ctx, a, cv.width, cv.height, view.baseW);
            const bx1 = b.x / cv.width, by1 = b.y / cv.height, bx2 = (b.x + b.w) / cv.width, by2 = (b.y + b.h) / cv.height;
            if (bx1 <= x2 && bx2 >= x1 && by1 <= y2 && by2 >= y1) hits.push(a.id);
          }
          if (hits.length) {
            state.selectedPageIdx = view.pageIdx;
            state.selectedIds = expandOverlayGroupIds(view.pageIdx, hits);
            setSelectedNativeObjs([]);
          } else {
            // Also marquee-select NATIVE CorelDRAW / Illustrator / PDF vector paths & images (skipping locked)!
            const natHits = [];
            const boxMatches = (b) => {
              if (!b) return false;
              const bx1 = b.x, by1 = b.y, bx2 = b.x + b.w, by2 = b.y + b.h;
              if (bx1 > x2 || bx2 < x1 || by1 > y2 || by2 < y1) return false;
              if (isCrossing) return true;
              const interW = Math.min(bx2, x2) - Math.max(bx1, x1);
              const interH = Math.min(by2, y2) - Math.max(by1, y1);
              const objArea = Math.max(1e-6, b.w * b.h);
              return (interW * interH) / objArea >= 0.55;
            };
            for (const im of getEffectiveNativeImages(view.pageIdx)) {
              if (!im.locked && boxMatches(im.curBox)) natHits.push({ pageIdx: view.pageIdx, kind: 'pdf-image', id: im.id });
            }
            for (const p of getEffectiveNativePaths(view.pageIdx)) {
              if (!p.locked && boxMatches(p.curBox)) natHits.push({ pageIdx: view.pageIdx, kind: 'pdf-path', id: p.id });
            }
            if (natHits.length) setSelectedNativeObjs(expandNativeGroupRefs(view.pageIdx, natHits));
          }
        }
        drawAnnotationsForPage(view.pageIdx);
        updateDimensionsUI();
      } else if (mode === 'draw' && state.draftAnno) {
        let d = state.draftAnno;
        state.draftAnno = null;
        let valid = true;
        let isBrushStroke = false;
        if (d.type === 'ink-draft') {
          isBrushStroke = true;
          valid = Array.isArray(d.inkSpine) && d.inkSpine.length >= 1;
          if (valid && ST && ST.buildProInkStroke) {
            const built = ST.buildProInkStroke(d.inkSpine, {
              widthPt: d.widthPt, smoothness: d.smoothness, tapered: d.tapered,
              pageBaseW: view.baseW, pageBaseH: view.baseH
            });
            if (built && built.nodes && built.nodes.length >= 2) {
              d = {
                id: d.id, type: 'path', isBrush: true, isInkStroke: !!built.isFilledRibbon,
                inkSpine: d.inkSpine, brushWidthPt: d.widthPt, brushSmooth: d.smoothness, brushTapered: d.tapered,
                nodes: built.nodes, color: d.color,
                fillColor: built.isFilledRibbon ? d.color : null,
                strokeColor: built.isFilledRibbon ? null : d.color,
                filled: !!built.isFilledRibbon, stroke: d.widthPt,
                shadow: !!d.shadow, blendMode: d.blendMode || 'normal',
                opacity: d.opacity, rot: 0
              };
            } else {
              valid = false;
            }
          } else {
            valid = false;
          }
        } else if (d.type === 'pen') {
          valid = d.pts.length > 2;
        } else if (d.type === 'arrow' || d.type === 'line') {
          valid = Math.hypot(d.x2 - d.x1, d.y2 - d.y1) > 0.012;
        } else {
          if (d.w < 0) { d.x += d.w; d.w = Math.abs(d.w); }
          if (d.h < 0) { d.y += d.h; d.h = Math.abs(d.h); }
          valid = d.w > 0.006 && d.h > 0.005;
          // Convert Rounded Rect / Polygon / Star into native editable vector Bezier paths!
          if (valid && ST && (d.type === 'roundrect' || d.type === 'polygon' || d.type === 'star')) {
            const nodes = d.type === 'roundrect'
              ? ST.makeRoundedRectNodes(d.x, d.y, d.w, d.h, 0.16)
              : ST.makePolygonNodes(d.x, d.y, d.w, d.h, d.type === 'star' ? 5 : 6, d.type === 'star' ? 0.44 : 1.0);
            if (nodes) {
              d = {
                id: d.id, type: 'path', nodes, color: d.color,
                fillColor: d.fillColor, strokeColor: d.strokeColor,
                filled: !!d.fillColor, stroke: d.stroke, opacity: d.opacity, rot: 0
              };
            }
          }
        }
        if (valid) {
          pushUndo(view.pageIdx);
          getPageAnnos(view.pageIdx).push(d);
          // Continuous signing: do NOT auto-select brush strokes (no orange box blocking next signature stroke!)
          if (!isBrushStroke) {
            state.selectedPageIdx = view.pageIdx;
            state.selectedIds = [d.id];
          }
        }
        drawAnnotationsForPage(view.pageIdx);
        updateDimensionsUI();
      }
    };
    stage.addEventListener('pointerup', endPtr);
    stage.addEventListener('pointercancel', endPtr);

    stage.addEventListener('dblclick', async (e) => {
      if (!state.pdfDoc) return;
      if (e.target && e.target.closest && e.target.closest('.inline-editor')) return;
      // Double-click finishes open Bezier Pen curve!
      if (state.tool === 'bezierpen' && state.bezierPen && state.bezierPen.anchors.length >= 2) {
        e.preventDefault();
        // Remove duplicate anchor placed by 2nd click of dblclick
        if (state.bezierPen.anchors.length >= 3) state.bezierPen.anchors.pop();
        commitBezierPen(false);
        return;
      }
      const pt = getNormPoint(view, e);
      // Double-click on a Guide removes it cleanly!
      if (state.editMode && state.showRulers && state.guides[view.pageIdx] && state.guides[view.pageIdx].length) {
        const gList = state.guides[view.pageIdx];
        const hitTolX = 8 / Math.max(100, view.stageW), hitTolY = 8 / Math.max(100, view.stageH);
        const gi = gList.findIndex((g) => (g.axis === 'h' ? Math.abs(g.pos - pt.y) < hitTolY : Math.abs(g.pos - pt.x) < hitTolX));
        if (gi >= 0) {
          gList.splice(gi, 1);
          drawAnnotationsForPage(view.pageIdx);
          showToast('Αφαιρέθηκε ο οδηγός');
          return;
        }
      }
      const hit = hitTestAnno(view, pt.x, pt.y);
      if (hit && hit.type === 'text') {
        if (!state.editMode) setEditMode(true);
        openInlineEditor({
          pageIdx: view.pageIdx, existingId: hit.id, initialText: hit.text, x: hit.x, y: hit.y,
          size: hit.size, color: hit.color, bold: hit.bold, italic: hit.italic,
          underline: hit.underline, strike: hit.strike, uppercase: hit.uppercase,
          align: hit.align, lineHeight: hit.lineHeight, letterSpacing: hit.letterSpacing,
          shadow: hit.shadow, textStrokeColor: hit.textStrokeColor, textStrokePt: hit.textStrokePt,
          boxW: hit.boxW, font: hit.font, bg: hit.bg, coverBox: hit.coverBox, rot: hit.rot || 0
        });
        return;
      }
      if (hit && hit.type === 'stamp') {
        askPrompt('Επεξεργασία Σφραγίδας', hit.text, (val) => {
          pushUndo(view.pageIdx); hit.text = val; drawAnnotationsForPage(view.pageIdx);
        });
        return;
      }
      if (hit && ['rect', 'ellipse', 'path', 'arrow', 'pen'].includes(hit.type) && state.editMode) {
        state.selectedPageIdx = view.pageIdx;
        state.selectedIds = [hit.id];
        enterPointEditForSelection();
        return;
      }
      if (state.editMode) {
        await ensurePageObjectsScanned(view.pageIdx);
        const hitTxt = hitTestNativeText(view.pageIdx, pt.x, pt.y);
        if (hitTxt) {
          try { window.getSelection().removeAllRanges(); } catch (_) {}
          await promoteNativeTextToEditable(view.pageIdx, hitTxt, true);
          return;
        }
        const hitPath = hitTestNativePath(view.pageIdx, pt.x, pt.y);
        if (hitPath) {
          state.selectedIds = []; state.selectedPageIdx = -1;
          setSelectedNativeObjs([{ pageIdx: view.pageIdx, kind: 'pdf-path', id: hitPath.id }]);
          enterPointEditForSelection();
        }
      }
    });
  }

  async function placeImageOverlay(src, type, cx, cy, defaultW, pageIdx = state.currentPage - 1) {
    try {
      if (!state.editMode) setEditMode(true);
      const img = await loadImageAsync(src);
      state.imgCache.set(src, img);
      const view = state.pageViews[pageIdx] || { baseW: state.pageBaseW, baseH: state.pageBaseH };
      const pageRatio = view.baseW / (view.baseH || 1);
      const w = defaultW;
      const h = w * (img.naturalHeight / (img.naturalWidth || 1)) * pageRatio;
      const item = { id: uid(), type, src, x: clamp(cx - w / 2, 0.01, 1 - w - 0.01), y: clamp(cy - h / 2, 0.01, 1 - h - 0.01), w, h, opacity: 100, rot: 0 };
      pushUndo(pageIdx);
      getPageAnnos(pageIdx).push(item);
      setTool('select', true);
      state.selectedPageIdx = pageIdx;
      state.selectedIds = [item.id];
      drawAnnotationsForPage(pageIdx);
      updateDimensionsUI();
      showToast('Σύρε για μετακίνηση ή ρύθμισε ακριβή mm από την μπάρα διαστάσεων');
    } catch (_) { showToast('Αδυναμία φόρτωσης εικόνας.'); }
  }

  async function flipSelected(axis) {
    const selNatives = getSelectedNativeObjects();
    if (selNatives.length) {
      const pIdx = selNatives[0].pageIdx;
      pushUndo(pIdx);
      const mut = getPageMutation(pIdx);
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const sn of selNatives) {
        if (!sn.curBox) continue;
        minX = Math.min(minX, sn.curBox.x); minY = Math.min(minY, sn.curBox.y);
        maxX = Math.max(maxX, sn.curBox.x + sn.curBox.w); maxY = Math.max(maxY, sn.curBox.y + sn.curBox.h);
      }
      const groupBox = { x: minX, y: minY, w: Math.max(0.001, maxX - minX), h: Math.max(0.001, maxY - minY) };
      for (const sn of selNatives) {
        if (sn.kind === 'pdf-image') {
          const origImg = state.pageObjects[pIdx]?.images?.find((x) => x.id === sn.id);
          if (origImg) {
            mut.imageEdits[origImg.id] = {
              streamKey: origImg.streamKey, opStart: origImg.opStart, opEnd: origImg.opEnd,
              ctm: origImg.ctm, clipGroup: origImg.clipGroup,
              origBox: { x: origImg.x, y: origImg.y, w: origImg.w, h: origImg.h },
              newBox: { ...sn.curBox }, rot: sn.rot || 0,
              flipH: axis === 'h' ? !sn.flipH : !!sn.flipH,
              flipV: axis === 'v' ? !sn.flipV : !!sn.flipV
            };
          }
        } else if (sn.kind === 'pdf-path') {
          mut.pathEdits[sn.id] = {
            streamKey: sn.streamKey, opStart: sn.opStart, opEnd: sn.opEnd, paintOp: sn.paintOp,
            ctm: sn.ctm, invCtm: sn.invCtm, hasFill: sn.hasFill, hasStroke: sn.hasStroke,
            fillHex: sn.fillHex, strokeHex: sn.strokeHex, lineWidthPt: sn.lineWidthPt,
            nodes: flipNodes(sn.nodes, selNatives.length > 1 ? groupBox : sn.curBox, axis),
            rot: sn.rot || 0
          };
        }
      }
      await rebuildMutatedPdfAndRerenderPage(pIdx);
      updateDimensionsUI();
      showToast(axis === 'h' ? 'Οριζόντια αναστροφή (Flip H)' : 'Κάθετη αναστροφή (Flip V)', 1500);
      return;
    }
    const selAnnos = getSelectedAnnos();
    if (!selAnnos.length || state.selectedPageIdx < 0) return;
    const pIdx = state.selectedPageIdx;
    pushUndo(pIdx);
    for (const a of selAnnos) {
      if (a.type === 'path' && a.nodes) {
        a.nodes = flipNodes(a.nodes, computeNodesBox(a.nodes), axis);
      } else if (a.type === 'arrow' || a.type === 'line') {
        if (axis === 'h') { const t = a.x1; a.x1 = a.x2; a.x2 = t; }
        else { const t = a.y1; a.y1 = a.y2; a.y2 = t; }
      } else if (a.type === 'pen' && a.pts && a.pts.length) {
        const xs = a.pts.map((p) => p[0]), ys = a.pts.map((p) => p[1]);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
        a.pts = a.pts.map(([x, y]) => [axis === 'h' ? cx * 2 - x : x, axis === 'v' ? cy * 2 - y : y]);
      } else {
        if (axis === 'h') a.flipH = !a.flipH;
        else a.flipV = !a.flipV;
      }
    }
    drawAnnotationsForPage(pIdx);
    updateDimensionsUI();
    showToast(axis === 'h' ? 'Οριζόντια αναστροφή (Flip H)' : 'Κάθετη αναστροφή (Flip V)', 1500);
  }

  async function rotateSelectedBy(deltaDeg) {
    const selNatives = getSelectedNativeObjects();
    if (selNatives.length) {
      const pIdx = selNatives[0].pageIdx;
      const view = state.pageViews[pIdx];
      if (!view) return;
      pushUndo(pIdx);
      const mut = getPageMutation(pIdx);
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const sn of selNatives) {
        if (!sn.curBox) continue;
        minX = Math.min(minX, sn.curBox.x); minY = Math.min(minY, sn.curBox.y);
        maxX = Math.max(maxX, sn.curBox.x + sn.curBox.w); maxY = Math.max(maxY, sn.curBox.y + sn.curBox.h);
      }
      const groupBox = { x: minX, y: minY, w: Math.max(0.001, maxX - minX), h: Math.max(0.001, maxY - minY) };
      for (const sn of selNatives) {
        if (sn.kind === 'pdf-image') {
          const origImg = state.pageObjects[pIdx]?.images?.find((x) => x.id === sn.id);
          if (origImg) {
            let nextRot = ((sn.rot || 0) + deltaDeg) % 360;
            if (nextRot > 180) nextRot -= 360;
            if (nextRot < -180) nextRot += 360;
            mut.imageEdits[origImg.id] = {
              streamKey: origImg.streamKey, opStart: origImg.opStart, opEnd: origImg.opEnd,
              ctm: origImg.ctm, clipGroup: origImg.clipGroup,
              origBox: { x: origImg.x, y: origImg.y, w: origImg.w, h: origImg.h },
              newBox: { ...sn.curBox }, rot: nextRot, flipH: !!sn.flipH, flipV: !!sn.flipV
            };
          }
        } else if (sn.kind === 'pdf-path') {
          const nextNodes = rotateNodesAroundCenter(sn.nodes, selNatives.length > 1 ? groupBox : sn.curBox, deltaDeg, view.baseW, view.baseH);
          mut.pathEdits[sn.id] = {
            streamKey: sn.streamKey, opStart: sn.opStart, opEnd: sn.opEnd, paintOp: sn.paintOp,
            ctm: sn.ctm, invCtm: sn.invCtm, hasFill: sn.hasFill, hasStroke: sn.hasStroke,
            fillHex: sn.fillHex, strokeHex: sn.strokeHex, lineWidthPt: sn.lineWidthPt,
            nodes: nextNodes, rot: ((sn.rot || 0) + deltaDeg) % 360
          };
        }
      }
      await rebuildMutatedPdfAndRerenderPage(pIdx);
      updateDimensionsUI();
      showToast(`Περιστροφή ${deltaDeg > 0 ? '+' : ''}${deltaDeg}°`, 1400);
      return;
    }
    const selAnnos = getSelectedAnnos();
    if (!selAnnos.length || state.selectedPageIdx < 0) return;
    const pIdx = state.selectedPageIdx;
    const view = state.pageViews[pIdx];
    pushUndo(pIdx);
    for (const a of selAnnos) {
      if (a.type === 'path' && a.nodes && view) {
        a.nodes = rotateNodesAroundCenter(a.nodes, computeNodesBox(a.nodes), deltaDeg, view.baseW, view.baseH);
      } else {
        let nr = ((a.rot || 0) + deltaDeg) % 360;
        if (nr > 180) nr -= 360;
        if (nr < -180) nr += 360;
        a.rot = nr;
      }
    }
    drawAnnotationsForPage(pIdx);
    updateDimensionsUI();
    showToast(`Περιστροφή ${deltaDeg > 0 ? '+' : ''}${deltaDeg}°`, 1400);
  }

  async function centerSelectedOnPage() {
    await alignSelectedObjects('centerH');
    await alignSelectedObjects('centerV');
    showToast('Κεντράρισμα στη σελίδα', 1400);
  }

  function copySelected() {
    const selAnnos = getSelectedAnnos();
    const selNatives = getSelectedNativeObjects();
    const items = [];
    if (selAnnos.length) {
      for (const a of selAnnos) {
        const c = JSON.parse(JSON.stringify(a));
        delete c.coverBox;
        items.push(c);
      }
    } else if (selNatives.length) {
      for (const sn of selNatives) {
        if (sn.kind === 'pdf-path') items.push(nativePathToOverlayAnno(sn, 0, 0));
      }
    }
    if (!items.length) return false;
    state.clipboard = { items };
    showToast(`Αντιγράφηκε${items.length > 1 ? ` (${items.length} αντικ.)` : ''} — Ctrl+V για επικόλληση`, 1600);
    return true;
  }

  async function cutSelected() {
    if (!copySelected()) return;
    await deleteSelected();
    showToast('Αποκοπή αντικειμένου — Ctrl+V για επικόλληση', 1600);
  }

  function pasteClipboard(targetPt) {
    if (!state.pdfDoc || !state.clipboard || !state.clipboard.items || !state.clipboard.items.length) return false;
    if (!state.editMode) setEditMode(true);
    const idx = state.currentPage - 1;
    pushUndo(idx);
    const list = getPageAnnos(idx);
    const newIds = [];
    let minX = Infinity, minY = Infinity;
    for (const orig of state.clipboard.items) {
      if (orig.type === 'path' && orig.nodes) { const b = computeNodesBox(orig.nodes); minX = Math.min(minX, b.x); minY = Math.min(minY, b.y); }
      else if (orig.type === 'pen' && orig.pts && orig.pts.length) { minX = Math.min(minX, orig.pts[0][0]); minY = Math.min(minY, orig.pts[0][1]); }
      else if (orig.type === 'arrow') { minX = Math.min(minX, Math.min(orig.x1, orig.x2)); minY = Math.min(minY, Math.min(orig.y1, orig.y2)); }
      else { minX = Math.min(minX, orig.x || 0); minY = Math.min(minY, orig.y || 0); }
    }
    const dx = targetPt ? (targetPt.x - (Number.isFinite(minX) ? minX : 0.1)) : 0.02;
    const dy = targetPt ? (targetPt.y - (Number.isFinite(minY) ? minY : 0.1)) : 0.02;
    for (const orig of state.clipboard.items) {
      const c = JSON.parse(JSON.stringify(orig));
      c.id = uid();
      if (c.type === 'path' && c.nodes) c.nodes = translateNodes(c.nodes, dx, dy);
      else if (c.type === 'pen' && c.pts) c.pts = c.pts.map(([x, y]) => [x + dx, y + dy]);
      else if (c.type === 'arrow') { c.x1 += dx; c.y1 += dy; c.x2 += dx; c.y2 += dy; }
      else { c.x = clamp((c.x || 0) + dx, 0, 0.96); c.y = clamp((c.y || 0) + dy, 0, 0.96); }
      list.push(c);
      newIds.push(c.id);
    }
    setSelectedNativeObjs([]);
    state.selectedPageIdx = idx;
    state.selectedIds = newIds;
    drawAnnotationsForPage(idx);
    updateDimensionsUI();
    showToast(`Επικολλήθηκε${newIds.length > 1 ? ` (${newIds.length} αντικ.)` : ''}`, 1500);
    return true;
  }

  async function selectAllOnPage() {
    if (!state.pdfDoc) return;
    if (!state.editMode) setEditMode(true);
    const idx = state.currentPage - 1;
    const annos = getPageAnnos(idx).filter((a) => a.type !== 'note');
    if (annos.length) {
      setSelectedNativeObjs([]);
      state.selectedPageIdx = idx;
      state.selectedIds = annos.map((a) => a.id);
      drawAnnotationsForPage(idx);
      updateDimensionsUI();
      showToast(`Επιλέχθηκαν ${annos.length} αντικείμενα`, 1400);
      return;
    }
    if (!state.pageObjects[idx]) await ensurePageObjectsScanned(idx);
    const natives = [];
    for (const im of getEffectiveNativeImages(idx)) natives.push({ pageIdx: idx, kind: 'pdf-image', id: im.id });
    for (const p of getEffectiveNativePaths(idx)) natives.push({ pageIdx: idx, kind: 'pdf-path', id: p.id });
    if (natives.length) {
      state.selectedIds = []; state.selectedPageIdx = -1;
      setSelectedNativeObjs(natives);
      drawAnnotationsForPage(idx);
      updateDimensionsUI();
      showToast(`Επιλέχθηκαν ${natives.length} διανύσματα / εικόνες`, 1600);
    }
  }

  async function flipSelectedNativeImage(axis) { return flipSelected(axis); }

  function triggerReplaceSelectedImage() {
    const selAnnos = getSelectedAnnos();
    if (selAnnos.length === 1 && (selAnnos[0].type === 'image' || selAnnos[0].type === 'sign')) {
      state.pendingReplaceNativeImg = { source: 'anno', pageIdx: state.selectedPageIdx, id: selAnnos[0].id };
      el.fileReplaceImg.value = '';
      el.fileReplaceImg.click();
      return;
    }
    const sn = getSelectedNativeObject();
    if (sn && sn.kind === 'pdf-image') {
      state.pendingReplaceNativeImg = { source: 'native', pageIdx: sn.pageIdx, id: sn.id, box: { ...sn.curBox }, rot: sn.rot || 0 };
      el.fileReplaceImg.value = '';
      el.fileReplaceImg.click();
    }
  }

  function commitBezierPen(closed) {
    const bp = state.bezierPen;
    state.bezierPen = null;
    if (!bp || !ST || !bp.anchors || bp.anchors.length < 2) {
      if (bp) drawAnnotationsForPage(bp.pageIdx);
      return;
    }
    const nodes = ST.penAnchorsToNodes(bp.anchors, !!closed);
    if (!nodes || nodes.length < 2) { drawAnnotationsForPage(bp.pageIdx); return; }
    const fCol = closed && state.shapeFill ? (state.fillColor || state.color) : null;
    const sCol = state.strokeColor || (!fCol ? (state.color || '#000000') : null);
    const item = {
      id: uid(), type: 'path', nodes,
      color: fCol || sCol || '#000000',
      fillColor: fCol, strokeColor: sCol,
      filled: !!fCol, stroke: state.strokePt || 2.0, opacity: state.objOpacity, rot: 0
    };
    pushUndo(bp.pageIdx);
    getPageAnnos(bp.pageIdx).push(item);
    state.selectedPageIdx = bp.pageIdx;
    state.selectedIds = [item.id];
    drawAnnotationsForPage(bp.pageIdx);
    updateDimensionsUI();
    showToast(closed ? 'Δημιουργήθηκε κλειστό διάνυσμα Bezier (Σημεία D για επεξεργασία)' : 'Δημιουργήθηκε καμπύλη Bezier');
  }

  async function alignSelectedObjects(mode) {
    const selAnnos = getSelectedAnnos();
    const selNatives = getSelectedNativeObjects();
    if (!selAnnos.length && !selNatives.length) return;

    // Align single OR multi-selected native PDF/CDR/AI images or paths relative to Page (or group)!
    if (!selAnnos.length && selNatives.length) {
      const pIdx = selNatives[0].pageIdx;
      const margin = 0.03;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const sn of selNatives) {
        if (!sn.curBox) continue;
        minX = Math.min(minX, sn.curBox.x); minY = Math.min(minY, sn.curBox.y);
        maxX = Math.max(maxX, sn.curBox.x + sn.curBox.w); maxY = Math.max(maxY, sn.curBox.y + sn.curBox.h);
      }
      const b = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
      let dx = 0, dy = 0;
      if (mode === 'left') dx = margin - b.x;
      else if (mode === 'centerH') dx = (0.5 - b.w / 2) - b.x;
      else if (mode === 'right') dx = (1 - margin - b.w) - b.x;
      else if (mode === 'top') dy = margin - b.y;
      else if (mode === 'centerV') dy = (0.5 - b.h / 2) - b.y;
      else if (mode === 'bottom') dy = (1 - margin - b.h) - b.y;
      if (Math.abs(dx) < 1e-5 && Math.abs(dy) < 1e-5) return;
      pushUndo(pIdx);
      const mut = getPageMutation(pIdx);
      for (const sn of selNatives) {
        const nb = { x: sn.curBox.x + dx, y: sn.curBox.y + dy, w: sn.curBox.w, h: sn.curBox.h };
        if (sn.kind === 'pdf-image') {
          const origImg = state.pageObjects[pIdx]?.images?.find((x) => x.id === sn.id);
          if (origImg) {
            mut.imageEdits[origImg.id] = {
              streamKey: origImg.streamKey, opStart: origImg.opStart, opEnd: origImg.opEnd, ctm: origImg.ctm, clipGroup: origImg.clipGroup,
              origBox: { x: origImg.x, y: origImg.y, w: origImg.w, h: origImg.h }, newBox: nb,
              rot: sn.rot || 0, flipH: !!sn.flipH, flipV: !!sn.flipV
            };
          }
        } else if (sn.kind === 'pdf-path') {
          mut.pathEdits[sn.id] = {
            streamKey: sn.streamKey, opStart: sn.opStart, opEnd: sn.opEnd, paintOp: sn.paintOp,
            ctm: sn.ctm, invCtm: sn.invCtm, hasFill: sn.hasFill, hasStroke: sn.hasStroke,
            fillHex: sn.fillHex, strokeHex: sn.strokeHex, lineWidthPt: sn.lineWidthPt,
            nodes: translateNodes(sn.nodes, dx, dy), rot: sn.rot || 0
          };
        }
      }
      await rebuildMutatedPdfAndRerenderPage(pIdx);
      updateDimensionsUI();
      return;
    }

    // Align overlays (1 object -> relative to Page; multiple objects -> relative to Selection Bounds!)
    const pageIdx = state.selectedPageIdx;
    const view = state.pageViews[pageIdx];
    if (!view) return;
    const cv = view.annoCanvas, ctx = cv.getContext('2d');
    const W = cv.width || view.baseW, H = cv.height || view.baseH;
    const boxes = selAnnos.map((a) => {
      const px = measureAnnoBox(ctx, a, W, H, view.baseW);
      return { a, x: px.x / W, y: px.y / H, w: px.w / W, h: px.h / H };
    });
    const ref = selAnnos.length === 1
      ? { x: 0.03, y: 0.03, w: 0.94, h: 0.94 }
      : {
          x: Math.min(...boxes.map((b) => b.x)),
          y: Math.min(...boxes.map((b) => b.y)),
          w: Math.max(...boxes.map((b) => b.x + b.w)) - Math.min(...boxes.map((b) => b.x)),
          h: Math.max(...boxes.map((b) => b.y + b.h)) - Math.min(...boxes.map((b) => b.y))
        };
    pushUndo(pageIdx);
    for (const item of boxes) {
      let dx = 0, dy = 0;
      if (mode === 'left') dx = ref.x - item.x;
      else if (mode === 'centerH') dx = (ref.x + ref.w / 2 - item.w / 2) - item.x;
      else if (mode === 'right') dx = (ref.x + ref.w - item.w) - item.x;
      else if (mode === 'top') dy = ref.y - item.y;
      else if (mode === 'centerV') dy = (ref.y + ref.h / 2 - item.h / 2) - item.y;
      else if (mode === 'bottom') dy = (ref.y + ref.h - item.h) - item.y;
      const a = item.a;
      if (a.type === 'path' && a.nodes) a.nodes = translateNodes(a.nodes, dx, dy);
      else if (a.type === 'pen' && a.pts) a.pts = a.pts.map(([x, y]) => [x + dx, y + dy]);
      else if (a.type === 'arrow') { a.x1 += dx; a.y1 += dy; a.x2 += dx; a.y2 += dy; }
      else { a.x += dx; a.y += dy; }
    }
    drawAnnotationsForPage(pageIdx);
    updateDimensionsUI();
  }

  async function applyStyleToSelection(patch) {
    // 1. Live-update any currently open inline text editor!
    if (state.inlineEditor) updateLiveInlineEditor(patch);

    // 2. Update selected native PDF/CDR/AI vector path(s) (Single OR Multi-Select!) directly in PDF stream!
    const selNatPaths = getSelectedNativeObjects().filter((x) => x.kind === 'pdf-path');
    if (selNatPaths.length) {
      if (patch.color !== undefined || patch.fillColor !== undefined || patch.strokeColor !== undefined || patch.stroke !== undefined || patch.filled !== undefined || patch.strokeDash !== undefined) {
        const pIdx = selNatPaths[0].pageIdx;
        pushUndo(pIdx);
        const mut = getPageMutation(pIdx);
        for (const sn of selNatPaths) {
          let hasFill = sn.hasFill, hasStroke = sn.hasStroke;
          let nextFill = sn.fillHex, nextStroke = sn.strokeHex;
          if (patch.fillColor !== undefined) {
            hasFill = !!patch.fillColor;
            if (patch.fillColor) nextFill = patch.fillColor;
          } else if (patch.filled !== undefined) {
            hasFill = !!patch.filled;
          }
          if (patch.strokeColor !== undefined) {
            hasStroke = !!patch.strokeColor;
            if (patch.strokeColor) nextStroke = patch.strokeColor;
          }
          if (patch.color !== undefined && patch.fillColor === undefined && patch.strokeColor === undefined) {
            if (hasFill) nextFill = patch.color;
            if (hasStroke || !hasFill) nextStroke = patch.color;
          }
          mut.pathEdits[sn.id] = {
            streamKey: sn.streamKey, opStart: sn.opStart, opEnd: sn.opEnd, paintOp: sn.paintOp,
            ctm: sn.ctm, invCtm: sn.invCtm,
            hasFill, hasStroke,
            fillHex: nextFill || '#000000',
            strokeHex: nextStroke || '#000000',
            lineWidthPt: patch.stroke !== undefined ? patch.stroke : (sn.lineWidthPt || 1),
            strokeDash: patch.strokeDash !== undefined ? patch.strokeDash : (sn.strokeDash || 'solid'),
            nodes: sn.nodes, rot: sn.rot || 0
          };
        }
        await rebuildMutatedPdfAndRerenderPage(pIdx);
        updateDimensionsUI();
      }
      return;
    }

    // 3. Update selected overlay annotations!
    const selAnnos = getSelectedAnnos();
    if (!selAnnos.length || state.selectedPageIdx < 0) return;
    pushUndo(state.selectedPageIdx);
    const selView = state.pageViews[state.selectedPageIdx] || { baseW: state.pageBaseW, baseH: state.pageBaseH };
    for (const a of selAnnos) {
      const inkHex = patch.inkColor || (a.isInkStroke ? (patch.color || patch.fillColor || patch.strokeColor) : null);
      if (a.isInkStroke && inkHex) {
        a.color = inkHex;
        a.fillColor = inkHex;
        a.filled = true;
        a.strokeColor = null;
      } else if ((a.isBrush || a.type === 'pen' || a.type === 'line' || a.type === 'arrow' || (a.type === 'path' && !a.filled && a.strokeColor)) && (patch.inkColor || patch.color) && patch.fillColor === undefined) {
        const c = patch.inkColor || patch.color;
        a.color = c;
        a.strokeColor = c;
      } else if (patch.fillColor !== undefined && (a.type === 'rect' || a.type === 'ellipse' || a.type === 'path')) {
        a.fillColor = patch.fillColor;
        a.filled = !!patch.fillColor;
        if (patch.fillColor) a.color = patch.fillColor;
      } else if (patch.color !== undefined && a.color !== undefined && patch.strokeColor === undefined) {
        a.color = patch.color;
        if ((a.type === 'rect' || a.type === 'ellipse' || a.type === 'path') && a.fillColor !== undefined && a.filled) a.fillColor = patch.color;
      }
      if (!a.isInkStroke && patch.strokeColor !== undefined && (a.type === 'rect' || a.type === 'ellipse' || a.type === 'path' || a.type === 'pen' || a.type === 'arrow' || a.type === 'line')) {
        a.strokeColor = patch.strokeColor;
        if ((a.type === 'pen' || a.type === 'arrow' || a.type === 'line' || a.isBrush) && patch.strokeColor) a.color = patch.strokeColor;
      }
      if (patch.opacity !== undefined) a.opacity = patch.opacity;
      const rebuildBrush = (a.isBrush || a.isInkStroke) && (patch.brushWidthPt !== undefined || patch.brushSmooth !== undefined || patch.brushTapered !== undefined || patch.stroke !== undefined);
      if (rebuildBrush) {
        const nextW = clamp(Number(patch.brushWidthPt ?? patch.stroke ?? a.brushWidthPt ?? a.stroke) || 1.6, 0.3, 24);
        const nextSm = clamp(Number(patch.brushSmooth ?? a.brushSmooth ?? 0.68), 0, 1);
        const nextTap = patch.brushTapered !== undefined ? !!patch.brushTapered : (a.brushTapered !== undefined ? !!a.brushTapered : !!a.isInkStroke);
        a.brushWidthPt = nextW;
        a.brushSmooth = nextSm;
        a.brushTapered = nextTap;
        a.stroke = nextW;
        if (a.inkSpine && ST && ST.buildProInkStroke) {
          const built = ST.buildProInkStroke(a.inkSpine, {
            widthPt: nextW, smoothness: nextSm, tapered: nextTap,
            pageBaseW: selView.baseW, pageBaseH: selView.baseH
          });
          if (built && built.nodes && built.nodes.length >= 2) {
            const col = a.color || a.fillColor || a.strokeColor || '#000000';
            a.nodes = built.nodes;
            a.isInkStroke = !!built.isFilledRibbon;
            a.fillColor = built.isFilledRibbon ? col : null;
            a.strokeColor = built.isFilledRibbon ? null : col;
            a.filled = !!built.isFilledRibbon;
          }
        }
      } else if (patch.stroke !== undefined && a.stroke !== undefined) {
        a.stroke = patch.stroke;
      }
      if (patch.strokeDash !== undefined) a.strokeDash = patch.strokeDash;
      if (patch.cornerRadius !== undefined && a.type === 'rect') a.cornerRadius = clamp(Number(patch.cornerRadius) || 0, 0, 0.45);
      if (patch.objShadow !== undefined) a.shadow = !!patch.objShadow;
      if (patch.blendMode !== undefined) a.blendMode = patch.blendMode;
      if (patch.filled !== undefined && patch.fillColor === undefined && (a.type === 'rect' || a.type === 'ellipse' || a.type === 'path')) {
        a.filled = patch.filled;
        a.fillColor = patch.filled ? (a.fillColor || a.color || state.fillColor || '#000000') : null;
      }
      if (patch.size !== undefined && a.type === 'text') a.size = clamp(patch.size, 4, 300);
      if (patch.bold !== undefined && a.type === 'text') a.bold = patch.bold;
      if (patch.italic !== undefined && a.type === 'text') a.italic = patch.italic;
      if (patch.underline !== undefined && a.type === 'text') a.underline = !!patch.underline;
      if (patch.strike !== undefined && a.type === 'text') a.strike = !!patch.strike;
      if (patch.uppercase !== undefined && a.type === 'text') a.uppercase = !!patch.uppercase;
      if (patch.align !== undefined && a.type === 'text') a.align = patch.align || 'left';
      if (patch.lineHeight !== undefined && a.type === 'text') a.lineHeight = clamp(Number(patch.lineHeight) || 1.24, 0.8, 3.0);
      if (patch.letterSpacing !== undefined && a.type === 'text') a.letterSpacing = clamp(Number(patch.letterSpacing) || 0, -0.08, 0.6);
      if (patch.shadow !== undefined && a.type === 'text') a.shadow = !!patch.shadow;
      if (patch.textStrokeColor !== undefined && a.type === 'text') a.textStrokeColor = patch.textStrokeColor;
      if (patch.textStrokePt !== undefined && a.type === 'text') a.textStrokePt = clamp(Number(patch.textStrokePt) || 0, 0, 10);
      if (patch.font !== undefined && a.type === 'text') a.font = patch.font;
      if (patch.bg !== undefined && a.type === 'text') a.bg = patch.bg;
    }
    drawAnnotationsForPage(state.selectedPageIdx);
    updateDimensionsUI();
  }

  function duplicateSelected() {
    const selAnnos = getSelectedAnnos();
    if (selAnnos.length && state.selectedPageIdx >= 0) {
      const idx = state.selectedPageIdx;
      pushUndo(idx);
      const list = getPageAnnos(idx);
      const newIds = [];
      for (const a of selAnnos) {
        const c = JSON.parse(JSON.stringify(a));
        c.id = uid();
        delete c.coverBox;
        if (c.type === 'path' && c.nodes) c.nodes = translateNodes(c.nodes, 0.015, 0.015);
        else if (c.type === 'pen' && c.pts) c.pts = c.pts.map(([x, y]) => [x + 0.015, y + 0.015]);
        else if (c.type === 'arrow') { c.x1 += 0.015; c.y1 += 0.015; c.x2 += 0.015; c.y2 += 0.015; }
        else { c.x += 0.015; c.y += 0.015; }
        list.push(c);
        newIds.push(c.id);
      }
      state.selectedIds = newIds;
      drawAnnotationsForPage(idx);
      updateDimensionsUI();
      return;
    }
    // Also duplicate native CorelDRAW / Illustrator / PDF vector paths seamlessly!
    const selNatives = getSelectedNativeObjects().filter((x) => x.kind === 'pdf-path');
    if (!selNatives.length) return;
    const idx = selNatives[0].pageIdx;
    pushUndo(idx);
    const list = getPageAnnos(idx);
    const newIds = [];
    for (const p of selNatives) {
      const clone = nativePathToOverlayAnno(p, 0.018, 0.018);
      list.push(clone);
      newIds.push(clone.id);
    }
    setSelectedNativeObjs([]);
    state.selectedPageIdx = idx;
    state.selectedIds = newIds;
    drawAnnotationsForPage(idx);
    updateDimensionsUI();
    showToast(`Διπλότυπο${newIds.length > 1 ? ` (${newIds.length} διανύσματα)` : ''}`, 1500);
  }

  function reorderSelectedLayer(dir) {
    if (!state.selectedIds.length || state.selectedPageIdx < 0) return;
    const idx = state.selectedPageIdx;
    const list = getPageAnnos(idx);
    const selSet = new Set(state.selectedIds);
    pushUndo(idx);
    if (dir === 'front') {
      const keep = list.filter((a) => !selSet.has(a.id));
      const moved = list.filter((a) => selSet.has(a.id));
      state.annotations[idx] = keep.concat(moved);
    } else if (dir === 'back') {
      const moved = list.filter((a) => selSet.has(a.id));
      const keep = list.filter((a) => !selSet.has(a.id));
      state.annotations[idx] = moved.concat(keep);
    } else if (dir > 0) {
      for (let i = list.length - 2; i >= 0; i--) {
        if (selSet.has(list[i].id) && !selSet.has(list[i + 1].id)) {
          const tmp = list[i]; list[i] = list[i + 1]; list[i + 1] = tmp;
        }
      }
    } else {
      for (let i = 1; i < list.length; i++) {
        if (selSet.has(list[i].id) && !selSet.has(list[i - 1].id)) {
          const tmp = list[i]; list[i] = list[i - 1]; list[i - 1] = tmp;
        }
      }
    }
    drawAnnotationsForPage(idx);
    if (el.layersRail && !el.layersRail.hidden) renderLayersPanel();
  }

  async function nudgeSelected(dxMm, dyMm) {
    const selNatives = getSelectedNativeObjects();
    if (selNatives.length) {
      const pIdx = selNatives[0].pageIdx;
      const view = state.pageViews[pIdx];
      if (!view) return;
      const dx = (dxMm * PP.MM_TO_PT) / view.baseW;
      const dy = (dyMm * PP.MM_TO_PT) / view.baseH;
      pushUndo(pIdx);
      const mut = getPageMutation(pIdx);
      for (const sn of selNatives) {
        if (sn.kind === 'pdf-image') {
          const origImg = state.pageObjects[pIdx]?.images?.find((x) => x.id === sn.id);
          if (origImg) {
            mut.imageEdits[origImg.id] = {
              streamKey: origImg.streamKey, opStart: origImg.opStart, opEnd: origImg.opEnd,
              ctm: origImg.ctm, clipGroup: origImg.clipGroup,
              origBox: { x: origImg.x, y: origImg.y, w: origImg.w, h: origImg.h },
              newBox: { x: sn.curBox.x + dx, y: sn.curBox.y + dy, w: sn.curBox.w, h: sn.curBox.h },
              rot: sn.rot || 0, flipH: !!sn.flipH, flipV: !!sn.flipV
            };
          }
        } else if (sn.kind === 'pdf-path') {
          mut.pathEdits[sn.id] = {
            streamKey: sn.streamKey, opStart: sn.opStart, opEnd: sn.opEnd, paintOp: sn.paintOp,
            ctm: sn.ctm, invCtm: sn.invCtm, hasFill: sn.hasFill, hasStroke: sn.hasStroke,
            fillHex: sn.fillHex, strokeHex: sn.strokeHex, lineWidthPt: sn.lineWidthPt,
            nodes: translateNodes(sn.nodes, dx, dy), rot: sn.rot || 0
          };
        }
      }
      await rebuildMutatedPdfAndRerenderPage(pIdx);
      updateDimensionsUI();
      return;
    }

    const selAnnos = getSelectedAnnos();
    if (!selAnnos.length || state.selectedPageIdx < 0) return;
    const view = state.pageViews[state.selectedPageIdx];
    if (!view) return;
    const dx = (dxMm * PP.MM_TO_PT) / view.baseW;
    const dy = (dyMm * PP.MM_TO_PT) / view.baseH;
    pushUndo(state.selectedPageIdx);
    for (const a of selAnnos) {
      if (a.type === 'path' && a.nodes) a.nodes = translateNodes(a.nodes, dx, dy);
      else if (a.type === 'pen' && a.pts) a.pts = a.pts.map(([x, y]) => [x + dx, y + dy]);
      else if (a.type === 'arrow') { a.x1 += dx; a.y1 += dy; a.x2 += dx; a.y2 += dy; }
      else { a.x += dx; a.y += dy; }
    }
    drawAnnotationsForPage(state.selectedPageIdx);
    updateDimensionsUI();
  }

  async function deleteSelected() {
    const selNatives = getSelectedNativeObjects();
    if (selNatives.length) {
      const pIdx = selNatives[0].pageIdx;
      pushUndo(pIdx);
      const mut = getPageMutation(pIdx);
      for (const sn of selNatives) {
        if (sn.kind === 'pdf-image') {
          const origImg = state.pageObjects[pIdx]?.images?.find((x) => x.id === sn.id);
          if (origImg) {
            mut.imageEdits[origImg.id] = {
              streamKey: origImg.streamKey, opStart: origImg.opStart, opEnd: origImg.opEnd,
              clipGroup: origImg.clipGroup, deleted: true
            };
          }
        } else if (sn.kind === 'pdf-path') {
          mut.pathEdits[sn.id] = { streamKey: sn.streamKey, opStart: sn.opStart, opEnd: sn.opEnd, deleted: true };
        }
      }
      clearSelection();
      await rebuildMutatedPdfAndRerenderPage(pIdx);
      return;
    }

    if (!state.selectedIds.length || state.selectedPageIdx < 0) return;
    const idx = state.selectedPageIdx;
    const delSet = new Set(state.selectedIds);
    pushUndo(idx);
    state.annotations[idx] = getPageAnnos(idx).filter((a) => !delSet.has(a.id));
    clearSelection();
    drawAnnotationsForPage(idx);
  }

  // ==========================================================================
  // STUDIO v2.5.0: GROUP / LOCK / INTERACTIVE IMAGE CROP / PRECISION RESIZE /
  // COREL PATH OPERATIONS / DISTRIBUTE / STEP & REPEAT / ARTBOARD / LAYERS
  // ==========================================================================
  function expandOverlayGroupIds(pageIdx, ids) {
    const list = getPageAnnos(pageIdx);
    const gids = new Set();
    for (const id of ids) {
      const a = list.find((x) => x.id === id);
      if (a && a.groupId) gids.add(a.groupId);
    }
    if (!gids.size) return ids;
    const out = new Set(ids);
    for (const a of list) {
      if (a.groupId && gids.has(a.groupId) && !a.locked && !a.hidden) out.add(a.id);
    }
    return Array.from(out);
  }

  function findNativeGroupIndex(pageIdx, id) {
    const groups = state.nativeGroups[pageIdx] || [];
    return groups.findIndex((g) => g.includes(id));
  }

  function expandNativeGroupRefs(pageIdx, refs) {
    const groups = state.nativeGroups[pageIdx] || [];
    if (!groups.length) return refs;
    const idSet = new Set(refs.map((r) => r.id));
    for (const g of groups) {
      if (g.some((id) => idSet.has(id))) {
        for (const id of g) if (!isNativeLocked(pageIdx, id)) idSet.add(id);
      }
    }
    const imgs = new Set(getEffectiveNativeImages(pageIdx).map((x) => x.id));
    const paths = new Set(getEffectiveNativePaths(pageIdx).map((x) => x.id));
    const out = [];
    for (const id of idSet) {
      if (imgs.has(id)) out.push({ pageIdx, kind: 'pdf-image', id });
      else if (paths.has(id)) out.push({ pageIdx, kind: 'pdf-path', id });
    }
    return out;
  }

  function groupSelected() {
    const selAnnos = getSelectedAnnos();
    if (selAnnos.length >= 2 && state.selectedPageIdx >= 0) {
      const pIdx = state.selectedPageIdx;
      pushUndo(pIdx);
      const gid = 'grp_' + uid();
      for (const a of selAnnos) a.groupId = gid;
      drawAnnotationsForPage(pIdx);
      updateDimensionsUI();
      showToast(`Ομαδοποιήθηκαν ${selAnnos.length} αντικείμενα (Ctrl+Shift+G για αποομαδοποίηση)`, 1800);
      return true;
    }
    const selNatives = getSelectedNativeObjects();
    if (selNatives.length >= 2) {
      const pIdx = selNatives[0].pageIdx;
      const ids = selNatives.map((x) => x.id);
      if (!state.nativeGroups[pIdx]) state.nativeGroups[pIdx] = [];
      state.nativeGroups[pIdx] = state.nativeGroups[pIdx].filter((g) => !g.some((id) => ids.includes(id)));
      state.nativeGroups[pIdx].push(ids);
      drawAnnotationsForPage(pIdx);
      updateDimensionsUI();
      showToast(`Ομαδοποιήθηκαν ${ids.length} διανύσματα / εικόνες`, 1800);
      return true;
    }
    showToast('Επίλεξε 2 ή περισσότερα αντικείμενα για Ομαδοποίηση (Ctrl+G)');
    return false;
  }

  function ungroupSelected() {
    const selAnnos = getSelectedAnnos();
    if (selAnnos.length && state.selectedPageIdx >= 0) {
      const pIdx = state.selectedPageIdx;
      const had = selAnnos.some((a) => !!a.groupId);
      if (had) {
        pushUndo(pIdx);
        for (const a of selAnnos) delete a.groupId;
        drawAnnotationsForPage(pIdx);
        updateDimensionsUI();
        showToast('Έγινε αποομαδοποίηση (Ungroup)', 1500);
        return true;
      }
    }
    const selNatives = getSelectedNativeObjects();
    if (selNatives.length) {
      const pIdx = selNatives[0].pageIdx;
      const ids = new Set(selNatives.map((x) => x.id));
      const before = (state.nativeGroups[pIdx] || []).length;
      state.nativeGroups[pIdx] = (state.nativeGroups[pIdx] || []).filter((g) => !g.some((id) => ids.has(id)));
      if ((state.nativeGroups[pIdx] || []).length < before) {
        drawAnnotationsForPage(pIdx);
        updateDimensionsUI();
        showToast('Έγινε αποομαδοποίηση (Ungroup)', 1500);
        return true;
      }
    }
    return false;
  }

  function lockSelected() {
    const selAnnos = getSelectedAnnos();
    if (selAnnos.length && state.selectedPageIdx >= 0) {
      const pIdx = state.selectedPageIdx;
      pushUndo(pIdx);
      for (const a of selAnnos) a.locked = true;
      clearSelection();
      drawAnnotationsForPage(pIdx);
      showToast(`Κλειδώθηκαν ${selAnnos.length} αντικείμενα (Ctrl+Alt+L για ξεκλείδωμα)`, 1800);
      return true;
    }
    const selNatives = getSelectedNativeObjects();
    if (selNatives.length) {
      const pIdx = selNatives[0].pageIdx;
      if (!state.lockedNativeIds[pIdx]) state.lockedNativeIds[pIdx] = new Set();
      for (const n of selNatives) state.lockedNativeIds[pIdx].add(n.id);
      clearSelection();
      drawAnnotationsForPage(pIdx);
      showToast(`Κλειδώθηκαν ${selNatives.length} αντικείμενα (Ctrl+Alt+L για ξεκλείδωμα)`, 1800);
      return true;
    }
    return false;
  }

  function unlockAllOnPage(pageIdx = state.currentPage - 1) {
    let count = 0;
    for (const a of getPageAnnos(pageIdx)) {
      if (a.locked) { a.locked = false; count++; }
    }
    if (state.lockedNativeIds[pageIdx]) {
      count += state.lockedNativeIds[pageIdx].size;
      state.lockedNativeIds[pageIdx].clear();
    }
    drawAnnotationsForPage(pageIdx);
    updateDimensionsUI();
    showToast(count ? `Ξεκλειδώθηκαν ${count} αντικείμενα` : 'Δεν υπάρχουν κλειδωμένα αντικείμενα', 1600);
    return count;
  }

  // --- INTERACTIVE IMAGE CROP & MASK ENGINE (Works on BOTH Overlay & Native PDF Images!) ---
  function updateCropBarUI() {
    if (!el.cropBar) return;
    const cs = state.cropState;
    el.cropBar.hidden = !cs;
    if (!cs) return;
    if (el.cropRatioGroup) {
      el.cropRatioGroup.querySelectorAll('[data-cropratio]').forEach((b) => b.classList.toggle('active', b.dataset.cropratio === cs.ratio));
    }
    if (el.cropShapeGroup) {
      el.cropShapeGroup.querySelectorAll('[data-cropshape]').forEach((b) => b.classList.toggle('active', b.dataset.cropshape === cs.clipShape));
    }
  }

  function startImageCrop() {
    if (!state.pdfDoc || !ST) return false;
    const selAnnos = getSelectedAnnos();
    const single = selAnnos.length === 1 && (selAnnos[0].type === 'image' || selAnnos[0].type === 'sign') ? selAnnos[0] : null;
    if (single && state.selectedPageIdx >= 0) {
      const pIdx = state.selectedPageIdx;
      const img = getCachedImage(single.src);
      const ib = {
        x: Math.min(single.x, single.x + single.w),
        y: Math.min(single.y, single.y + single.h),
        w: Math.max(0.01, Math.abs(single.w)),
        h: Math.max(0.01, Math.abs(single.h))
      };
      state.cropState = {
        pageIdx: pIdx, source: 'anno', id: single.id,
        imgBox: { ...ib }, cropBox: { ...ib },
        ratio: 'free', clipShape: single.clipShape || 'rect',
        natPxW: img ? img.naturalWidth : 0, natPxH: img ? img.naturalHeight : 0,
        dragHandle: null, dragStart: null, origCropBox: null
      };
      updateCropBarUI();
      drawAnnotationsForPage(pIdx);
      showToast('Σύρε τις γωνίες για περικοπή · Enter = Εφαρμογή · Esc = Ακύρωση', 2600);
      return true;
    }
    const selNative = getSelectedNativeObject();
    if (selNative && selNative.kind === 'pdf-image') {
      const pIdx = selNative.pageIdx;
      const fb = selNative.fullBox || selNative.curBox;
      const cb = selNative.curBox || fb;
      state.cropState = {
        pageIdx: pIdx, source: 'native', id: selNative.id,
        imgBox: { ...fb }, cropBox: { ...cb },
        ratio: 'free', clipShape: selNative.clipShape || 'rect',
        natPxW: selNative.pxW || 0, natPxH: selNative.pxH || 0,
        dragHandle: null, dragStart: null, origCropBox: null
      };
      updateCropBarUI();
      drawAnnotationsForPage(pIdx);
      showToast('Περικοπή εικόνας PDF (lossless vector clip) · Enter = Εφαρμογή', 2600);
      return true;
    }
    return false;
  }

  function setCropRatio(ratioKey) {
    const cs = state.cropState;
    if (!cs || !ST) return;
    cs.ratio = ratioKey || 'free';
    const view = state.pageViews[cs.pageIdx] || { baseW: state.pageBaseW, baseH: state.pageBaseH };
    if (cs.ratio !== 'free') {
      const constrained = ST.constrainCropRect(cs.cropBox, cs.imgBox, cs.ratio, 'se', view.baseW, view.baseH);
      // Re-center constrained box cleanly inside image bounds!
      constrained.x = clamp(cs.imgBox.x + (cs.imgBox.w - constrained.w) / 2, cs.imgBox.x, cs.imgBox.x + cs.imgBox.w - constrained.w);
      constrained.y = clamp(cs.imgBox.y + (cs.imgBox.h - constrained.h) / 2, cs.imgBox.y, cs.imgBox.y + cs.imgBox.h - constrained.h);
      cs.cropBox = constrained;
    }
    updateCropBarUI();
    drawAnnotationsForPage(cs.pageIdx);
  }

  function setCropShape(shapeKey) {
    const cs = state.cropState;
    if (!cs) return;
    cs.clipShape = shapeKey || 'rect';
    updateCropBarUI();
    drawAnnotationsForPage(cs.pageIdx);
  }

  async function resetImageCrop() {
    const cs = state.cropState;
    if (!cs) return;
    cs.ratio = 'free';
    cs.clipShape = 'rect';
    if (cs.source === 'anno') {
      const a = getPageAnnos(cs.pageIdx).find((x) => x.id === cs.id);
      if (a && a.origSrc) {
        pushUndo(cs.pageIdx);
        a.src = a.origSrc;
        delete a.clipShape;
        const img = await loadImageAsync(a.src);
        state.imgCache.set(a.src, img);
        if (a.origBox) { a.x = a.origBox.x; a.y = a.origBox.y; a.w = a.origBox.w; a.h = a.origBox.h; }
        cs.imgBox = { x: a.x, y: a.y, w: a.w, h: a.h };
        cs.cropBox = { ...cs.imgBox };
        cs.natPxW = img.naturalWidth; cs.natPxH = img.naturalHeight;
        showToast('Επαναφέρθηκε η αρχική εικόνα', 1500);
      } else {
        cs.cropBox = { ...cs.imgBox };
      }
    } else if (cs.source === 'native') {
      cs.cropBox = { ...cs.imgBox };
    }
    updateCropBarUI();
    drawAnnotationsForPage(cs.pageIdx);
  }

  function cancelImageCrop() {
    const cs = state.cropState;
    if (!cs) return;
    const pIdx = cs.pageIdx;
    state.cropState = null;
    updateCropBarUI();
    if (state.tool === 'crop') { state.tool = 'select'; syncToolStripButtonsUI(); }
    drawAnnotationsForPage(pIdx);
    updateDimensionsUI();
  }

  async function applyImageCrop() {
    const cs = state.cropState;
    if (!cs || !ST) return false;
    const pIdx = cs.pageIdx;
    const ib = cs.imgBox, cb = cs.cropBox;
    const cropNorm = {
      x: clamp((cb.x - ib.x) / Math.max(0.0001, ib.w), 0, 0.99),
      y: clamp((cb.y - ib.y) / Math.max(0.0001, ib.h), 0, 0.99),
      w: clamp(cb.w / Math.max(0.0001, ib.w), 0.01, 1),
      h: clamp(cb.h / Math.max(0.0001, ib.h), 0.01, 1)
    };
    const shape = cs.clipShape || 'rect';
    state.cropState = null;
    updateCropBarUI();
    if (state.tool === 'crop') { state.tool = 'select'; syncToolStripButtonsUI(); }

    if (cs.source === 'anno') {
      const a = getPageAnnos(pIdx).find((x) => x.id === cs.id);
      if (!a || !a.src) return false;
      const img = await loadImageAsync(a.src);
      const res = ST.cropImageDataUrl(img, cropNorm, shape);
      if (!res || !res.dataUrl) return false;
      pushUndo(pIdx);
      if (!a.origSrc) {
        a.origSrc = a.src;
        a.origBox = { x: a.x, y: a.y, w: a.w, h: a.h };
      }
      const newImg = await loadImageAsync(res.dataUrl);
      state.imgCache.set(res.dataUrl, newImg);
      a.src = res.dataUrl;
      a.x = cb.x; a.y = cb.y; a.w = cb.w; a.h = cb.h;
      a.clipShape = 'rect'; // Already baked cleanly with transparent alpha mask into PNG!
      drawAnnotationsForPage(pIdx);
      updateDimensionsUI();
      showToast(`Εφαρμόστηκε περικοπή (${res.pxW}×${res.pxH} px)`, 1800);
      return true;
    }

    if (cs.source === 'native') {
      const origImg = state.pageObjects[pIdx]?.images?.find((x) => x.id === cs.id);
      const curImg = getEffectiveNativeImages(pIdx).find((x) => x.id === cs.id);
      if (!origImg) return false;
      pushUndo(pIdx);
      const fullBox = (curImg && curImg.fullBox) ? { ...curImg.fullBox } : { x: origImg.x, y: origImg.y, w: origImg.w, h: origImg.h };
      getPageMutation(pIdx).imageEdits[origImg.id] = {
        streamKey: origImg.streamKey, opStart: origImg.opStart, opEnd: origImg.opEnd,
        ctm: origImg.ctm, clipGroup: origImg.clipGroup,
        origBox: { x: origImg.x, y: origImg.y, w: origImg.w, h: origImg.h },
        newBox: fullBox,
        cropNorm, clipShape: shape,
        rot: (curImg && curImg.rot) || 0,
        flipH: !!(curImg && curImg.flipH),
        flipV: !!(curImg && curImg.flipV)
      };
      await rebuildMutatedPdfAndRerenderPage(pIdx);
      updateDimensionsUI();
      showToast('Εφαρμόστηκε lossless περικοπή στην εικόνα PDF', 1800);
      return true;
    }
    return false;
  }

  // --- PRECISION OBJECT & IMAGE RESIZE / SCALE STUDIO (mm / % / px + 9-Point Anchor!) ---
  function getActiveSelectionSnapshotForResize() {
    const selAnnos = getSelectedAnnos();
    if (selAnnos.length && state.selectedPageIdx >= 0) {
      const view = state.pageViews[state.selectedPageIdx];
      const b = getSelectionBoundsPt(state.selectedPageIdx, selAnnos);
      if (!view || !b) return null;
      const singleImg = selAnnos.length === 1 && (selAnnos[0].type === 'image' || selAnnos[0].type === 'sign') ? selAnnos[0] : null;
      const im = singleImg ? getCachedImage(singleImg.src) : null;
      return {
        kind: 'anno', pageIdx: state.selectedPageIdx, view,
        box: { x: b.nx, y: b.ny, w: b.nw, h: b.nh },
        wPt: b.wPt, hPt: b.hPt,
        canPx: !!(singleImg && im && im.naturalWidth > 0),
        pxW: im ? im.naturalWidth : 0, pxH: im ? im.naturalHeight : 0,
        singleImg
      };
    }
    const selNatives = getSelectedNativeObjects();
    if (selNatives.length) {
      const pIdx = selNatives[0].pageIdx;
      const view = state.pageViews[pIdx];
      if (!view) return null;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const n of selNatives) {
        if (!n.curBox) continue;
        minX = Math.min(minX, n.curBox.x); minY = Math.min(minY, n.curBox.y);
        maxX = Math.max(maxX, n.curBox.x + n.curBox.w); maxY = Math.max(maxY, n.curBox.y + n.curBox.h);
      }
      if (!Number.isFinite(minX)) return null;
      const box = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
      return {
        kind: 'native', pageIdx: pIdx, view, box,
        wPt: box.w * view.baseW, hPt: box.h * view.baseH,
        canPx: false, pxW: 0, pxH: 0
      };
    }
    return null;
  }

  function openResizeObjModal() {
    const snap = getActiveSelectionSnapshotForResize();
    if (!snap) { showToast('Επίλεξε πρώτα ένα αντικείμενο ή εικόνα'); return; }
    state._resizeSnap = snap;
    state.resizeMode = 'dim';
    state.resizeModalLock = state.lockAspect;
    if (el.lblResizeUnitW) el.lblResizeUnitW.textContent = state.unit;
    if (el.lblResizeUnitH) el.lblResizeUnitH.textContent = state.unit;
    if (el.inpResizeW) el.inpResizeW.value = fmtDim(snap.wPt);
    if (el.inpResizeH) el.inpResizeH.value = fmtDim(snap.hPt);
    if (el.inpResizePctX) el.inpResizePctX.value = '100';
    if (el.inpResizePctY) el.inpResizePctY.value = '100';
    if (el.tabResizePx) el.tabResizePx.hidden = !snap.canPx;
    if (snap.canPx && el.inpResizePxW && el.inpResizePxH) {
      el.inpResizePxW.value = String(snap.pxW);
      el.inpResizePxH.value = String(snap.pxH);
      const dpi = Math.round(Math.min(snap.pxW / Math.max(0.05, snap.wPt / 72), snap.pxH / Math.max(0.05, snap.hPt / 72)));
      if (el.lblResizeDpiInfo) el.lblResizeDpiInfo.textContent = `Τρέχουσα ανάλυση εκτύπωσης: ${snap.pxW}×${snap.pxH} px (≈ ${dpi} DPI)`;
    }
    const syncModalMode = (m) => {
      state.resizeMode = m;
      el.resizeModeRow.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.rmode === m));
      if (el.resizeDimPane) el.resizeDimPane.hidden = m !== 'dim';
      if (el.resizePctPane) el.resizePctPane.hidden = m !== 'pct';
      if (el.resizePxPane) el.resizePxPane.hidden = m !== 'px';
    };
    syncModalMode('dim');
    [el.btnResizeModalLock, el.btnResizePctLock, el.btnResizePxLock].forEach((b) => { if (b) b.classList.toggle('active', state.resizeModalLock); });
    openModal(el.modalResizeObj);
  }

  async function applyResizeObjModal() {
    const snap = state._resizeSnap;
    if (!snap) return;
    const { view, box, pageIdx } = snap;
    let targetW = box.w, targetH = box.h;

    if (state.resizeMode === 'px' && snap.canPx && snap.singleImg && ST) {
      const pxW = clamp(parseInt(el.inpResizePxW.value, 10) || snap.pxW, 8, 6000);
      const pxH = clamp(parseInt(el.inpResizePxH.value, 10) || snap.pxH, 8, 6000);
      const img = await loadImageAsync(snap.singleImg.src);
      const res = ST.cropImageDataUrl(img, { x: 0, y: 0, w: 1, h: 1 }, 'rect', pxW, pxH);
      if (res && res.dataUrl) {
        pushUndo(pageIdx);
        const newImg = await loadImageAsync(res.dataUrl);
        state.imgCache.set(res.dataUrl, newImg);
        snap.singleImg.src = res.dataUrl;
        // Adjust physical box proportionally if aspect ratio changed
        const scaleX = pxW / Math.max(1, snap.pxW), scaleY = pxH / Math.max(1, snap.pxH);
        targetW = box.w * scaleX;
        targetH = box.h * scaleY;
        snap.singleImg.w = targetW;
        snap.singleImg.h = targetH;
        closeModal(el.modalResizeObj);
        drawAnnotationsForPage(pageIdx);
        updateDimensionsUI();
        showToast(`Εικόνα resized σε ${pxW}×${pxH} px`, 1800);
        return;
      }
    } else if (state.resizeMode === 'pct') {
      const px = clamp(parseFloat(el.inpResizePctX.value) || 100, 5, 1000) / 100;
      const py = clamp(parseFloat(el.inpResizePctY.value) || 100, 5, 1000) / 100;
      targetW = Math.max(0.004, box.w * px);
      targetH = Math.max(0.004, box.h * py);
    } else {
      targetW = Math.max(0.004, ptFromUnitInput(parseFloat(el.inpResizeW.value) || 10) / view.baseW);
      targetH = Math.max(0.004, ptFromUnitInput(parseFloat(el.inpResizeH.value) || 10) / view.baseH);
    }

    // Compute exact new X, Y using the 9-point CorelDRAW / Illustrator Anchor!
    const anc = state.resizeAnchor || 'c';
    let nx = box.x, ny = box.y;
    if (anc.includes('e')) nx = box.x + box.w - targetW;
    else if (!anc.includes('w')) nx = box.x + (box.w - targetW) / 2;
    if (anc.includes('s')) ny = box.y + box.h - targetH;
    else if (!anc.includes('n')) ny = box.y + (box.h - targetH) / 2;

    const prevLock = state.lockAspect;
    state.lockAspect = false;
    el.inpSelX.value = fmtDim(nx * view.baseW);
    el.inpSelY.value = fmtDim(ny * view.baseH);
    el.inpSelW.value = fmtDim(targetW * view.baseW);
    el.inpSelH.value = fmtDim(targetH * view.baseH);
    await applyNumericTransformFromInputs('modal');
    state.lockAspect = prevLock;
    closeModal(el.modalResizeObj);
    showToast(`Μέγεθος: ${fmtDim(targetW * view.baseW)} × ${fmtDim(targetH * view.baseH)} ${state.unit}`, 1800);
  }

  // --- CORELDRAW VECTOR PATH TOOLS: CONVERT TO CURVES, COMBINE, BREAK APART, SIMPLIFY ---
  function convertSelectedToCurves() {
    const selAnnos = getSelectedAnnos();
    if (!selAnnos.length || state.selectedPageIdx < 0) { showToast('Επίλεξε ένα σχήμα (Ορθογώνιο, Έλλειψη, Γραμμή) για μετατροπή σε καμπύλες'); return 0; }
    const pIdx = state.selectedPageIdx;
    let conv = 0;
    pushUndo(pIdx);
    for (const a of selAnnos) {
      if (!['rect', 'ellipse', 'arrow', 'line', 'pen'].includes(a.type)) continue;
      const nodes = shapeAnnoToPathNodes(a);
      if (!nodes || nodes.length < 2) continue;
      a.nodes = nodes;
      a.type = 'path';
      delete a.x; delete a.y; delete a.w; delete a.h;
      delete a.x1; delete a.y1; delete a.x2; delete a.y2; delete a.pts;
      conv++;
    }
    if (conv) {
      drawAnnotationsForPage(pIdx);
      updateDimensionsUI();
      showToast(`Μετατράπηκαν ${conv} σχήματα σε επεξεργάσιμες καμπύλες Bezier (D για κόμβους)`, 2200);
    }
    return conv;
  }

  async function combineSelectedPaths() {
    if (!ST) return false;
    const selAnnos = getSelectedAnnos();
    const selNatives = getSelectedNativeObjects().filter((x) => x.kind === 'pdf-path');
    if (selAnnos.length >= 2 && state.selectedPageIdx >= 0) {
      const pIdx = state.selectedPageIdx;
      const nodesList = [];
      const toRemove = new Set();
      let firstStyle = null;
      for (const a of selAnnos) {
        let nds = null;
        if (a.type === 'path' && a.nodes) nds = a.nodes;
        else if (['rect', 'ellipse', 'arrow', 'line', 'pen'].includes(a.type)) nds = shapeAnnoToPathNodes(a);
        if (nds && nds.length >= 2) {
          nodesList.push(nds);
          toRemove.add(a.id);
          if (!firstStyle) firstStyle = a;
        }
      }
      if (nodesList.length < 2) { showToast('Επίλεξε 2+ διανύσματα ή σχήματα για Συνένωση (Combine)'); return false; }
      pushUndo(pIdx);
      const combined = {
        id: uid(), type: 'path',
        nodes: ST.combinePathNodesList(nodesList),
        color: firstStyle.color || '#000000',
        fillColor: firstStyle.fillColor !== undefined ? firstStyle.fillColor : (firstStyle.filled ? firstStyle.color : null),
        strokeColor: firstStyle.strokeColor !== undefined ? firstStyle.strokeColor : (!firstStyle.filled ? firstStyle.color : null),
        filled: !!firstStyle.filled, evenOdd: true,
        stroke: firstStyle.stroke || 2, strokeDash: firstStyle.strokeDash || 'solid',
        opacity: firstStyle.opacity || 100, rot: 0
      };
      state.annotations[pIdx] = getPageAnnos(pIdx).filter((a) => !toRemove.has(a.id));
      state.annotations[pIdx].push(combined);
      state.selectedIds = [combined.id];
      drawAnnotationsForPage(pIdx);
      updateDimensionsUI();
      showToast(`Συνενώθηκαν ${nodesList.length} διανύσματα σε 1 Compound Path`, 1800);
      return true;
    }
    if (selNatives.length >= 2) {
      const pIdx = selNatives[0].pageIdx;
      pushUndo(pIdx);
      const mut = getPageMutation(pIdx);
      const nodesList = selNatives.map((p) => p.nodes).filter((n) => n && n.length >= 2);
      const first = selNatives[0];
      const combined = {
        id: uid(), type: 'path',
        nodes: ST.combinePathNodesList(nodesList),
        color: (first.hasFill ? first.fillHex : first.strokeHex) || '#000000',
        fillColor: first.hasFill ? first.fillHex : null,
        strokeColor: first.hasStroke ? first.strokeHex : null,
        filled: !!first.hasFill, evenOdd: true,
        stroke: first.lineWidthPt || 1, strokeDash: first.strokeDash || 'solid',
        opacity: 100, rot: 0
      };
      for (const p of selNatives) {
        mut.pathEdits[p.id] = { streamKey: p.streamKey, opStart: p.opStart, opEnd: p.opEnd, deleted: true };
      }
      getPageAnnos(pIdx).push(combined);
      setSelectedNativeObjs([]);
      state.selectedPageIdx = pIdx;
      state.selectedIds = [combined.id];
      await rebuildMutatedPdfAndRerenderPage(pIdx);
      updateDimensionsUI();
      showToast(`Συνενώθηκαν ${nodesList.length} διανύσματα Corel/PDF σε 1 Compound Path`, 1800);
      return true;
    }
    showToast('Επίλεξε 2+ διανύσματα για Συνένωση (Ctrl+K)');
    return false;
  }

  async function breakApartSelectedPath() {
    if (!ST) return false;
    const selAnnos = getSelectedAnnos();
    if (selAnnos.length === 1 && selAnnos[0].type === 'path' && state.selectedPageIdx >= 0) {
      const pIdx = state.selectedPageIdx;
      const a = selAnnos[0];
      const subs = ST.splitPathSubpaths(a.nodes);
      if (subs.length < 2) { showToast('Αυτό το διάνυσμα έχει μόνο 1 υπο-διαδρομή'); return false; }
      pushUndo(pIdx);
      const list = getPageAnnos(pIdx).filter((x) => x.id !== a.id);
      const newIds = [];
      for (const sub of subs) {
        const part = { ...JSON.parse(JSON.stringify(a)), id: uid(), nodes: sub };
        delete part.groupId;
        list.push(part);
        newIds.push(part.id);
      }
      state.annotations[pIdx] = list;
      state.selectedIds = newIds;
      drawAnnotationsForPage(pIdx);
      updateDimensionsUI();
      showToast(`Διαχωρίστηκε σε ${subs.length} ανεξάρτητα διανύσματα!`, 1800);
      return true;
    }
    const selNative = getSelectedNativeObject();
    if (selNative && selNative.kind === 'pdf-path') {
      const pIdx = selNative.pageIdx;
      const subs = ST.splitPathSubpaths(selNative.nodes);
      if (subs.length < 2) { showToast('Αυτό το διάνυσμα έχει μόνο 1 υπο-διαδρομή'); return false; }
      pushUndo(pIdx);
      getPageMutation(pIdx).pathEdits[selNative.id] = {
        streamKey: selNative.streamKey, opStart: selNative.opStart, opEnd: selNative.opEnd, deleted: true
      };
      const newIds = [];
      for (const sub of subs) {
        const part = {
          id: uid(), type: 'path', nodes: sub,
          color: (selNative.hasFill ? selNative.fillHex : selNative.strokeHex) || '#000000',
          fillColor: selNative.hasFill ? selNative.fillHex : null,
          strokeColor: selNative.hasStroke ? selNative.strokeHex : null,
          filled: !!selNative.hasFill, evenOdd: !!(selNative.paintOp && selNative.paintOp.endsWith('*')),
          stroke: selNative.lineWidthPt || 1, strokeDash: selNative.strokeDash || 'solid',
          opacity: 100, rot: 0
        };
        getPageAnnos(pIdx).push(part);
        newIds.push(part.id);
      }
      setSelectedNativeObjs([]);
      state.selectedPageIdx = pIdx;
      state.selectedIds = newIds;
      await rebuildMutatedPdfAndRerenderPage(pIdx);
      updateDimensionsUI();
      showToast(`Διαχωρίστηκε το διάνυσμα Corel/PDF σε ${subs.length} ανεξάρτητα μέρη!`, 2000);
      return true;
    }
    showToast('Επίλεξε ένα σύνθετο διάνυσμα για Διαχωρισμό (Break Apart)');
    return false;
  }

  async function simplifySelectedPath() {
    if (!ST) return false;
    const selAnnos = getSelectedAnnos();
    if (selAnnos.length === 1 && selAnnos[0].type === 'path' && state.selectedPageIdx >= 0) {
      const pIdx = state.selectedPageIdx, a = selAnnos[0];
      const before = a.nodes.filter((n) => n.cmd !== 'Z').length;
      pushUndo(pIdx);
      a.nodes = ST.simplifyPathNodes(a.nodes, 0.0032);
      const after = a.nodes.filter((n) => n.cmd !== 'Z').length;
      drawAnnotationsForPage(pIdx);
      updateDimensionsUI();
      showToast(`Εξομάλυνση καμπύλης: ${before} → ${after} κόμβοι`, 1800);
      return true;
    }
    const selNative = getSelectedNativeObject();
    if (selNative && selNative.kind === 'pdf-path') {
      const pIdx = selNative.pageIdx;
      const before = selNative.nodes.filter((n) => n.cmd !== 'Z').length;
      const nextNodes = ST.simplifyPathNodes(selNative.nodes, 0.0032);
      const after = nextNodes.filter((n) => n.cmd !== 'Z').length;
      pushUndo(pIdx);
      getPageMutation(pIdx).pathEdits[selNative.id] = {
        streamKey: selNative.streamKey, opStart: selNative.opStart, opEnd: selNative.opEnd,
        paintOp: selNative.paintOp, ctm: selNative.ctm, invCtm: selNative.invCtm,
        hasFill: selNative.hasFill, hasStroke: selNative.hasStroke,
        fillHex: selNative.fillHex, strokeHex: selNative.strokeHex,
        lineWidthPt: selNative.lineWidthPt, strokeDash: selNative.strokeDash || 'solid',
        nodes: nextNodes, rot: selNative.rot || 0
      };
      await rebuildMutatedPdfAndRerenderPage(pIdx);
      updateDimensionsUI();
      showToast(`Εξομάλυνση καμπύλης: ${before} → ${after} κόμβοι`, 1800);
      return true;
    }
    showToast('Επίλεξε ένα διάνυσμα για Εξομάλυνση');
    return false;
  }

  // --- DISTRIBUTE & MATCH SIZE (CorelDRAW / Illustrator Alignment Suite!) ---
  async function distributeSelectedObjects(axis) {
    const selAnnos = getSelectedAnnos();
    if (selAnnos.length >= 3 && state.selectedPageIdx >= 0) {
      const pIdx = state.selectedPageIdx;
      const view = state.pageViews[pIdx];
      if (!view) return;
      const cv = view.annoCanvas, ctx = cv.getContext('2d');
      const W = cv.width || view.baseW, H = cv.height || view.baseH;
      const items = selAnnos.map((a) => {
        const px = measureAnnoBox(ctx, a, W, H, view.baseW);
        return { a, x: px.x / W, y: px.y / H, w: px.w / W, h: px.h / H };
      });
      items.sort((p, q) => axis === 'h' ? (p.x + p.w / 2) - (q.x + q.w / 2) : (p.y + p.h / 2) - (q.y + q.h / 2));
      const first = items[0], last = items[items.length - 1];
      const totalSpan = axis === 'h' ? ((last.x + last.w) - first.x) : ((last.y + last.h) - first.y);
      const sumSize = items.reduce((s, it) => s + (axis === 'h' ? it.w : it.h), 0);
      const gap = (totalSpan - sumSize) / (items.length - 1);
      pushUndo(pIdx);
      let cursor = axis === 'h' ? (first.x + first.w + gap) : (first.y + first.h + gap);
      for (let i = 1; i < items.length - 1; i++) {
        const it = items[i], a = it.a;
        const dx = axis === 'h' ? (cursor - it.x) : 0;
        const dy = axis === 'v' ? (cursor - it.y) : 0;
        if (a.type === 'path' && a.nodes) a.nodes = translateNodes(a.nodes, dx, dy);
        else if (a.type === 'pen' && a.pts) a.pts = a.pts.map(([x, y]) => [x + dx, y + dy]);
        else if (a.type === 'arrow' || a.type === 'line') { a.x1 += dx; a.y1 += dy; a.x2 += dx; a.y2 += dy; }
        else { a.x += dx; a.y += dy; }
        cursor += (axis === 'h' ? it.w : it.h) + gap;
      }
      drawAnnotationsForPage(pIdx);
      updateDimensionsUI();
      showToast(axis === 'h' ? 'Οριζόντια ισοκατανομή' : 'Κάθετη ισοκατανομή', 1500);
      return;
    }
    showToast('Επίλεξε 3 ή περισσότερα αντικείμενα για Κατανομή');
  }

  function matchSelectedSize(dim) {
    const selAnnos = getSelectedAnnos();
    if (selAnnos.length < 2 || state.selectedPageIdx < 0) { showToast('Επίλεξε 2+ αντικείμενα για Ίδιο Πλάτος/Ύψος'); return; }
    const pIdx = state.selectedPageIdx;
    const view = state.pageViews[pIdx];
    if (!view) return;
    const cv = view.annoCanvas, ctx = cv.getContext('2d');
    const W = cv.width || view.baseW, H = cv.height || view.baseH;
    const boxes = selAnnos.map((a) => {
      const px = measureAnnoBox(ctx, a, W, H, view.baseW);
      return { a, x: px.x / W, y: px.y / H, w: px.w / W, h: px.h / H };
    });
    const ref = boxes[0];
    pushUndo(pIdx);
    for (let i = 1; i < boxes.length; i++) {
      const it = boxes[i], a = it.a;
      const nw = dim === 'w' ? ref.w : it.w;
      const nh = dim === 'h' ? ref.h : it.h;
      if (a.type === 'path' && a.nodes) a.nodes = transformNodesBox(a.nodes, { x: it.x, y: it.y, w: it.w, h: it.h }, { x: it.x, y: it.y, w: nw, h: nh });
      else if (a.w !== undefined && a.h !== undefined) { a.w = nw; a.h = nh; }
    }
    drawAnnotationsForPage(pIdx);
    updateDimensionsUI();
    showToast(dim === 'w' ? 'Ίδιο Πλάτος σε όλα τα επιλεγμένα' : 'Ίδιο Ύψος σε όλα τα επιλεγμένα', 1500);
  }

  // --- CORELDRAW STEP & REPEAT GRID + PRINT CROP MARKS ---
  function updateStepRepeatPreview() {
    if (!el.lblSrPreview) return;
    const cols = clamp(parseInt(el.inpSrCols.value, 10) || 1, 1, 20);
    const rows = clamp(parseInt(el.inpSrRows.value, 10) || 1, 1, 20);
    const gx = Math.max(0, parseFloat(el.inpSrGapX.value) || 0);
    const gy = Math.max(0, parseFloat(el.inpSrGapY.value) || 0);
    const snap = state._srSnap;
    if (snap) {
      const tw = (snap.wMm * cols + gx * (cols - 1)).toFixed(1);
      const th = (snap.hMm * rows + gy * (rows - 1)).toFixed(1);
      el.lblSrPreview.textContent = `${cols}×${rows} = ${cols * rows} αντίγραφα · Σύνολο ${tw} × ${th} mm`;
    } else {
      el.lblSrPreview.textContent = `${cols}×${rows} = ${cols * rows} αντίγραφα`;
    }
  }

  function openStepRepeatModal() {
    const snap = getActiveSelectionSnapshotForResize();
    if (!snap) { showToast('Επίλεξε πρώτα ένα αντικείμενο ή ομάδα για Step & Repeat'); return; }
    state._srSnap = { ...snap, wMm: snap.wPt * PP.PT_TO_MM, hMm: snap.hPt * PP.PT_TO_MM };
    updateStepRepeatPreview();
    openModal(el.modalStepRepeat);
  }

  function applyStepRepeat() {
    const snap = state._srSnap;
    if (!snap) return;
    const cols = clamp(parseInt(el.inpSrCols.value, 10) || 1, 1, 20);
    const rows = clamp(parseInt(el.inpSrRows.value, 10) || 1, 1, 20);
    const gapXNorm = (Math.max(0, parseFloat(el.inpSrGapX.value) || 0) * PP.MM_TO_PT) / snap.view.baseW;
    const gapYNorm = (Math.max(0, parseFloat(el.inpSrGapY.value) || 0) * PP.MM_TO_PT) / snap.view.baseH;
    const pIdx = snap.pageIdx;

    // Gather base items to repeat (either overlay annos OR converted native CorelDRAW paths!)
    const baseItems = [];
    if (snap.kind === 'anno') {
      for (const a of getSelectedAnnos(pIdx)) baseItems.push(JSON.parse(JSON.stringify(a)));
    } else {
      for (const sn of getSelectedNativeObjects().filter((x) => x.kind === 'pdf-path')) {
        baseItems.push(nativePathToOverlayAnno(sn, 0, 0));
      }
    }
    if (!baseItems.length) { showToast('Δεν βρέθηκαν αντικείμενα για επανάληψη'); closeModal(el.modalStepRepeat); return; }

    pushUndo(pIdx);
    const list = getPageAnnos(pIdx);
    const createdIds = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (r === 0 && c === 0 && snap.kind === 'anno') continue;
        const dx = c * (snap.box.w + gapXNorm);
        const dy = r * (snap.box.h + gapYNorm);
        for (const orig of baseItems) {
          const item = JSON.parse(JSON.stringify(orig));
          item.id = uid();
          delete item.groupId;
          delete item.coverBox;
          if (item.type === 'path' && item.nodes) item.nodes = translateNodes(item.nodes, dx, dy);
          else if (item.type === 'pen' && item.pts) item.pts = item.pts.map(([x, y]) => [x + dx, y + dy]);
          else if (item.type === 'arrow' || item.type === 'line') { item.x1 += dx; item.y1 += dy; item.x2 += dx; item.y2 += dy; }
          else { item.x += dx; item.y += dy; }
          list.push(item);
          createdIds.push(item.id);
        }
      }
    }
    if (el.chkSrCropMarks && el.chkSrCropMarks.checked && ST) {
      const totalBox = {
        x: snap.box.x, y: snap.box.y,
        w: snap.box.w * cols + gapXNorm * (cols - 1),
        h: snap.box.h * rows + gapYNorm * (rows - 1)
      };
      const markNodes = ST.makeCropMarksNodesForBox(totalBox, snap.view.baseW, snap.view.baseH, 4.5, 2.0);
      const markItem = {
        id: uid(), type: 'path', nodes: markNodes, color: '#000000',
        fillColor: null, strokeColor: '#000000', filled: false, stroke: 0.5, opacity: 100, rot: 0
      };
      list.push(markItem);
      createdIds.push(markItem.id);
    }
    setSelectedNativeObjs([]);
    state.selectedPageIdx = pIdx;
    state.selectedIds = createdIds;
    closeModal(el.modalStepRepeat);
    drawAnnotationsForPage(pIdx);
    updateDimensionsUI();
    showToast(`Δημιουργήθηκε πλέγμα ${cols}×${rows} (${cols * rows} αντίγραφα)!`, 2000);
  }

  function addPrintCropMarks() {
    if (!state.pdfDoc || !ST) return;
    if (!state.editMode) setEditMode(true);
    const pIdx = state.currentPage - 1;
    const view = state.pageViews[pIdx];
    if (!view) return;
    const snap = getActiveSelectionSnapshotForResize();
    const pInfo = getCurrentPageInfo();
    const targetBox = snap ? snap.box : (pInfo.hasTrim && pInfo.trimNorm ? pInfo.trimNorm : { x: 0.03, y: 0.03, w: 0.94, h: 0.94 });
    const nodes = ST.makeCropMarksNodesForBox(targetBox, view.baseW, view.baseH, 4.5, 2.0);
    pushUndo(pIdx);
    const markItem = {
      id: uid(), type: 'path', nodes, color: '#000000',
      fillColor: null, strokeColor: '#000000', filled: false, stroke: 0.5, opacity: 100, rot: 0
    };
    getPageAnnos(pIdx).push(markItem);
    setSelectedNativeObjs([]);
    state.selectedPageIdx = pIdx;
    state.selectedIds = [markItem.id];
    drawAnnotationsForPage(pIdx);
    updateDimensionsUI();
    showToast('Προστέθηκαν διανυσματικά Σημάδια Κοπής (100% K · 0.5 pt)', 2000);
  }

  // --- PAGE / ARTBOARD RESIZE & CROP TO SELECTION ---
  function openPageResizeModal() {
    if (!state.pdfDoc) return;
    const pInfo = getCurrentPageInfo();
    if (el.inpPageWmm) el.inpPageWmm.value = (pInfo.mediaVis.wMm || 210).toFixed(1);
    if (el.inpPageHmm) el.inpPageHmm.value = (pInfo.mediaVis.hMm || 297).toFixed(1);
    if (el.pagePresetGrid && ST && ST.PAGE_PRESETS && !el.pagePresetGrid.childElementCount) {
      for (const pr of ST.PAGE_PRESETS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'preset-chip';
        b.innerHTML = `<strong>${pr.label}</strong><span>${pr.wMm}×${pr.hMm} mm</span>`;
        b.addEventListener('click', () => {
          el.inpPageWmm.value = String(pr.wMm);
          el.inpPageHmm.value = String(pr.hMm);
          el.pagePresetGrid.querySelectorAll('.preset-chip').forEach((x) => x.classList.toggle('active', x === b));
        });
        el.pagePresetGrid.appendChild(b);
      }
    }
    if (el.btnCropPageToSel) el.btnCropPageToSel.disabled = !getActiveSelectionSnapshotForResize();
    openModal(el.modalPageResize);
  }

  async function applyPageResize() {
    if (!state.pdfBytes) return;
    const newWmm = clamp(parseFloat(el.inpPageWmm.value) || 210, 10, 3000);
    const newHmm = clamp(parseFloat(el.inpPageHmm.value) || 297, 10, 3000);
    const newWPt = newWmm * PP.MM_TO_PT;
    const newHPt = newHmm * PP.MM_TO_PT;
    const scaleContent = !!(el.chkPageScaleContent && el.chkPageScaleContent.checked);
    try {
      const PL = window.PDFLib;
      const srcBytes = await getCurrentMutatedBytes();
      const srcDoc = await PL.PDFDocument.load(srcBytes, { ignoreEncryption: true });
      const outDoc = await PL.PDFDocument.create();
      const pages = srcDoc.getPages();
      const targets = new Set(state.pageResizeScope === 'all' ? pages.map((_, i) => i) : [state.currentPage - 1]);

      for (let i = 0; i < pages.length; i++) {
        if (!targets.has(i)) {
          const [copied] = await outDoc.copyPages(srcDoc, [i]);
          outDoc.addPage(copied);
          continue;
        }
        const sp = pages[i];
        const { width: ow, height: oh } = sp.getSize();
        const np = outDoc.addPage([newWPt, newHPt]);
        try {
          const emb = await outDoc.embedPage(sp);
          if (scaleContent) {
            const sc = Math.min(newWPt / Math.max(1, ow), newHPt / Math.max(1, oh));
            const dw = ow * sc, dh = oh * sc;
            np.drawPage(emb, { x: (newWPt - dw) / 2, y: (newHPt - dh) / 2, xScale: sc, yScale: sc });
          } else {
            np.drawPage(emb, { x: (newWPt - ow) / 2, y: (newHPt - oh) / 2, xScale: 1, yScale: 1 });
          }
        } catch (_) {}
      }
      stampPdfMetadata(outDoc);
      const outBytes = await outDoc.save({ useObjectStreams: false });
      closeModal(el.modalPageResize);
      await loadPdfBytes(outBytes, state.fileName, { hasDiskPath: state.hasDiskPath, keepPage: state.currentPage, keepAnnotations: true, keepEditMode: state.editMode, markDirty: true });
      showToast(`Νέα διάσταση Artboard: ${newWmm.toFixed(1)} × ${newHmm.toFixed(1)} mm`, 2000);
    } catch (err) {
      console.error('Artboard resize failed:', err);
      showToast('Σφάλμα αλλαγής μεγέθους σελίδας.');
    }
  }

  async function cropPageToSelection() {
    const snap = getActiveSelectionSnapshotForResize();
    if (!snap || !state.pdfBytes) { showToast('Επίλεξε πρώτα ένα αντικείμενο για περικοπή σελίδας'); return; }
    try {
      const PL = window.PDFLib;
      const pdfDoc = await PL.PDFDocument.load(await getCurrentMutatedBytes(), { ignoreEncryption: true });
      const pg = pdfDoc.getPages()[snap.pageIdx];
      const mb = pg.getMediaBox();
      const padPt = 2.0 * PP.MM_TO_PT;
      const x0 = Math.max(mb.x, mb.x + snap.box.x * mb.width - padPt);
      const w = Math.min(mb.width - (x0 - mb.x), snap.box.w * mb.width + padPt * 2);
      const yTop = mb.y + mb.height - snap.box.y * mb.height + padPt;
      const h = Math.min(mb.height, snap.box.h * mb.height + padPt * 2);
      const y0 = Math.max(mb.y, yTop - h);
      pg.setMediaBox(x0, y0, Math.max(12, w), Math.max(12, h));
      pg.setCropBox(x0, y0, Math.max(12, w), Math.max(12, h));
      pg.setTrimBox(x0, y0, Math.max(12, w), Math.max(12, h));
      stampPdfMetadata(pdfDoc);
      const outBytes = await pdfDoc.save({ useObjectStreams: false });
      closeModal(el.modalPageResize);
      await loadPdfBytes(outBytes, state.fileName, { hasDiskPath: state.hasDiskPath, keepPage: snap.pageIdx + 1, keepAnnotations: false, keepEditMode: state.editMode, markDirty: true });
      showToast(`Περικοπή σελίδας: ${(w * PP.PT_TO_MM).toFixed(1)} × ${(h * PP.PT_TO_MM).toFixed(1)} mm`, 2000);
    } catch (err) {
      console.error('Crop page to selection failed:', err);
      showToast('Σφάλμα περικοπής σελίδας.');
    }
  }

  // --- OBJECTS / LAYERS MANAGER DRAWER (CorelDRAW Object Manager / Illustrator Layers — F7) ---
  function toggleLayersRail(force) {
    if (!el.layersRail || !state.pdfDoc) return;
    const willOpen = force !== undefined ? !!force : el.layersRail.hidden;
    if (willOpen) {
      closePrepressRail();
      if (el.commentsRail) el.commentsRail.hidden = true;
      if (!state.editMode) setEditMode(true);
    }
    el.layersRail.hidden = !willOpen;
    if (el.btnToggleLayers) el.btnToggleLayers.classList.toggle('active', willOpen);
    if (willOpen) {
      ensurePageObjectsScanned(state.currentPage - 1).then(() => renderLayersPanel());
      renderLayersPanel();
    }
    if (state.fitWidth) setTimeout(() => rescaleAllPagesForZoom(computeAutoFitZoom(state.pageBaseW, state.pageBaseH)), 60);
  }

  function renderLayersPanel() {
    if (!el.layersList || !state.pdfDoc) return;
    const pIdx = state.currentPage - 1;
    const annos = getPageAnnos(pIdx).filter((a) => a.type !== 'note');
    const natImgs = getEffectiveNativeImages(pIdx);
    const natPaths = getEffectiveNativePaths(pIdx);
    const total = annos.length + natImgs.length + natPaths.length;
    if (el.lblLayersCount) el.lblLayersCount.textContent = String(total);
    el.layersList.innerHTML = '';

    const typeLabels = {
      text: 'Κείμενο', rect: 'Ορθογώνιο', ellipse: 'Έλλειψη', path: 'Διάνυσμα',
      line: 'Γραμμή', arrow: 'Βέλος', pen: 'Πινέλο', image: 'Εικόνα',
      sign: 'Υπογραφή', stamp: 'Σφραγίδα', whiteout: 'Κάλυψη', highlight: 'Highlight'
    };

    if (annos.length) {
      const hdr = document.createElement('div');
      hdr.className = 'layer-sec-hdr';
      hdr.innerHTML = `<span>Επεξεργασίες (${annos.length})</span><span>Z-Order</span>`;
      el.layersList.appendChild(hdr);
      for (let i = annos.length - 1; i >= 0; i--) {
        const a = annos[i];
        const row = document.createElement('div');
        row.className = 'layer-row' + (state.selectedPageIdx === pIdx && state.selectedIds.includes(a.id) ? ' selected' : '')
          + (a.hidden ? ' is-hidden' : '') + (a.locked ? ' is-locked' : '');
        const col = a.fillColor || a.strokeColor || a.color || '#FC961F';
        const nm = a.type === 'text' ? (`"${String(a.text || '').slice(0, 18)}"`) : (typeLabels[a.type] || a.type);
        const grpTag = a.groupId ? '<span class="layer-tag">GRP</span>' : '';
        row.innerHTML = `<span class="layer-swatch" style="background:${col}"></span>`
          + `<span class="layer-name">${nm}</span>${grpTag}`
          + `<span class="layer-acts">`
          + `<button class="icon-btn xs" data-lact="vis" title="${a.hidden ? 'Εμφάνιση' : 'Απόκρυψη'}">${a.hidden ? '🚫' : '👁'}</button>`
          + `<button class="icon-btn xs" data-lact="lock" title="${a.locked ? 'Ξεκλείδωμα' : 'Κλείδωμα'}">${a.locked ? '🔒' : '🔓'}</button>`
          + `<button class="icon-btn xs danger" data-lact="del" title="Διαγραφή">✕</button>`
          + `</span>`;
        row.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-lact]');
          if (btn) {
            e.stopPropagation();
            const act = btn.dataset.lact;
            pushUndo(pIdx);
            if (act === 'vis') a.hidden = !a.hidden;
            else if (act === 'lock') { a.locked = !a.locked; if (a.locked) state.selectedIds = state.selectedIds.filter((id) => id !== a.id); }
            else if (act === 'del') { state.annotations[pIdx] = getPageAnnos(pIdx).filter((x) => x.id !== a.id); state.selectedIds = state.selectedIds.filter((id) => id !== a.id); }
            drawAnnotationsForPage(pIdx);
            updateDimensionsUI();
            return;
          }
          if (a.locked) { showToast('Κλειδωμένο αντικείμενο — πάτα 🔒 για ξεκλείδωμα', 1500); return; }
          setSelectedNativeObjs([]);
          state.selectedPageIdx = pIdx;
          state.selectedIds = expandOverlayGroupIds(pIdx, [a.id]);
          drawAnnotationsForPage(pIdx);
          updateDimensionsUI();
        });
        el.layersList.appendChild(row);
      }
    }

    if (natImgs.length || natPaths.length) {
      const hdr = document.createElement('div');
      hdr.className = 'layer-sec-hdr';
      hdr.innerHTML = `<span>Αρχείο PDF / Corel (${natImgs.length} εικ. · ${natPaths.length} διαν.)</span>`;
      el.layersList.appendChild(hdr);
      const selSet = new Set(state.selectedNativeObjs.filter((x) => x.pageIdx === pIdx).map((x) => x.id));
      const allNat = natImgs.map((im, idx) => ({ kind: 'pdf-image', obj: im, label: `Εικόνα #${idx + 1}${im.dpi ? ' (' + im.dpi + ' DPI)' : ''}`, col: '#38BDF8' }))
        .concat(natPaths.slice(0, 80).map((p, idx) => ({ kind: 'pdf-path', obj: p, label: `Διάνυσμα #${idx + 1} (${(p.nodes || []).length} σημ.)`, col: p.hasFill ? p.fillHex : p.strokeHex })));
      for (const it of allNat) {
        const row = document.createElement('div');
        row.className = 'layer-row' + (selSet.has(it.obj.id) ? ' selected' : '') + (it.obj.locked ? ' is-locked' : '');
        row.innerHTML = `<span class="layer-swatch" style="background:${it.col || '#FC961F'}"></span>`
          + `<span class="layer-name">${it.label}</span>`
          + `<span class="layer-acts">`
          + `<button class="icon-btn xs" data-nlact="lock" title="${it.obj.locked ? 'Ξεκλείδωμα' : 'Κλείδωμα'}">${it.obj.locked ? '🔒' : '🔓'}</button>`
          + `</span>`;
        row.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-nlact="lock"]');
          if (btn) {
            e.stopPropagation();
            if (!state.lockedNativeIds[pIdx]) state.lockedNativeIds[pIdx] = new Set();
            if (state.lockedNativeIds[pIdx].has(it.obj.id)) state.lockedNativeIds[pIdx].delete(it.obj.id);
            else { state.lockedNativeIds[pIdx].add(it.obj.id); setSelectedNativeObjs(state.selectedNativeObjs.filter((x) => x.id !== it.obj.id)); }
            drawAnnotationsForPage(pIdx);
            updateDimensionsUI();
            return;
          }
          if (it.obj.locked) { showToast('Κλειδωμένο αντικείμενο — πάτα 🔒 για ξεκλείδωμα', 1500); return; }
          state.selectedIds = []; state.selectedPageIdx = -1;
          setSelectedNativeObjs(expandNativeGroupRefs(pIdx, [{ pageIdx: pIdx, kind: it.kind, id: it.obj.id }]));
          drawAnnotationsForPage(pIdx);
          updateDimensionsUI();
        });
        el.layersList.appendChild(row);
      }
      if (natPaths.length > 80) {
        const more = document.createElement('div');
        more.className = 'layer-empty';
        more.style.padding = '8px';
        more.textContent = `… και +${natPaths.length - 80} ακόμα διανύσματα στη σελίδα`;
        el.layersList.appendChild(more);
      }
    }

    if (!total) {
      el.layersList.innerHTML = '<div class="layer-empty">Δεν υπάρχουν αντικείμενα ακόμα σε αυτή τη σελίδα.<br>Σχεδίασε σχήματα, κείμενο ή εισήγαγε εικόνα από την αριστερή μπάρα.</div>';
    }
  }

  async function undo() {
    commitInlineEditor(false);
    const idx = state.currentPage - 1;
    const stack = state.undoStack[idx];
    if (!stack || !stack.length) return;
    if (!state.redoStack[idx]) state.redoStack[idx] = [];
    const beforeMutStr = JSON.stringify(getPageMutation(idx));
    state.redoStack[idx].push(clonePageState(idx));
    const snap = stack.pop();
    if (snap && snap.annos !== undefined) {
      state.annotations[idx] = snap.annos;
      state.pdfMutations[idx] = snap.mut || { suppressedOps: [], promotedTextIds: [], imageEdits: {}, pathEdits: {} };
    } else {
      state.annotations[idx] = snap || [];
    }
    clearSelection();
    if (JSON.stringify(getPageMutation(idx)) !== beforeMutStr) {
      await rebuildMutatedPdfAndRerenderPage(idx);
    }
    drawAnnotationsForPage(idx); renderNotePinsForPage(idx); refreshCommentsUI(); updateUndoButtons();
  }

  async function redo() {
    commitInlineEditor(false);
    const idx = state.currentPage - 1;
    const stack = state.redoStack[idx];
    if (!stack || !stack.length) return;
    const beforeMutStr = JSON.stringify(getPageMutation(idx));
    state.undoStack[idx].push(clonePageState(idx));
    const snap = stack.pop();
    if (snap && snap.annos !== undefined) {
      state.annotations[idx] = snap.annos;
      state.pdfMutations[idx] = snap.mut || { suppressedOps: [], promotedTextIds: [], imageEdits: {}, pathEdits: {} };
    } else {
      state.annotations[idx] = snap || [];
    }
    clearSelection();
    if (JSON.stringify(getPageMutation(idx)) !== beforeMutStr) {
      await rebuildMutatedPdfAndRerenderPage(idx);
    }
    drawAnnotationsForPage(idx); renderNotePinsForPage(idx); refreshCommentsUI(); updateUndoButtons();
  }

  // ==========================================================================
  // CROSS-SPAN GREEK CTRL+F SEARCH
  // ==========================================================================
  async function getPageSearchIndex(pageNum) {
    if (state.searchIndexCache.has(pageNum)) return state.searchIndexCache.get(pageNum);
    const page = await state.pdfDoc.getPage(pageNum);
    const vp = getEffectiveViewport(page, pageNum, 1);
    const tc = await page.getTextContent();
    let fullNorm = '';
    const charBoxes = [];
    let prevRight = null, prevY = null;

    for (const it of tc.items) {
      if (!it.str) continue;
      const tx = window.pdfjsLib.Util.transform(vp.transform, it.transform);
      const fontH = Math.hypot(tx[2], tx[3]) || 12;
      const x = tx[4] / vp.width, y = (tx[5] - fontH * 0.9) / vp.height;
      const w = (it.width || fontH * it.str.length * 0.5) / vp.width, h = (fontH * 1.15) / vp.height;
      if (fullNorm.length > 0 && !fullNorm.endsWith(' ')) {
        if ((prevY !== null && Math.abs(y - prevY) > h * 0.6) || (prevRight !== null && (x - prevRight) > (fontH / vp.width) * 0.22)) {
          fullNorm += ' '; charBoxes.push(null);
        }
      }
      const norm = normalizeGreek(it.str), len = norm.length || 1;
      for (let ci = 0; ci < norm.length; ci++) {
        fullNorm += norm[ci];
        charBoxes.push({ x: x + (w * ci) / len, y, w: Math.max(w / len, 0.004), h });
      }
      prevRight = x + w; prevY = y;
    }
    const entry = { fullNorm, charBoxes };
    state.searchIndexCache.set(pageNum, entry);
    return entry;
  }

  function mergeMatchBoxes(rawBoxes) {
    const valid = rawBoxes.filter(Boolean);
    if (!valid.length) return [];
    const merged = [{ ...valid[0] }];
    for (let i = 1; i < valid.length; i++) {
      const b = valid[i], last = merged[merged.length - 1];
      if (Math.abs(b.y - last.y) <= Math.max(b.h, last.h) * 0.6) {
        const minX = Math.min(last.x, b.x), maxX = Math.max(last.x + last.w, b.x + b.w);
        const minY = Math.min(last.y, b.y), maxY = Math.max(last.y + last.h, b.y + b.h);
        last.x = minX; last.y = minY; last.w = maxX - minX; last.h = maxY - minY;
      } else merged.push({ ...b });
    }
    return merged;
  }

  async function runSearch(query) {
    const myVer = ++state.searchVersion;
    const q = normalizeGreek(query).replace(/\s+/g, ' ').trim();
    state.searchMatches = []; state.searchIdx = -1;
    if (!q || !state.pdfDoc) { el.lblSearchCount.textContent = ''; redrawVisibleAnnotations(); return; }
    el.lblSearchCount.textContent = 'Αναζήτηση…';
    const matches = [];
    for (let p = 1; p <= state.pageCount; p++) {
      if (myVer !== state.searchVersion) return;
      const idx = await getPageSearchIndex(p);
      let pos = 0;
      while ((pos = idx.fullNorm.indexOf(q, pos)) !== -1) {
        const boxes = mergeMatchBoxes(idx.charBoxes.slice(pos, pos + q.length));
        if (boxes.length) matches.push({ page: p, boxes });
        pos += Math.max(1, q.length);
      }
    }
    if (myVer !== state.searchVersion) return;
    state.searchMatches = matches;
    if (!matches.length) { el.lblSearchCount.textContent = '0 αποτελέσματα'; redrawVisibleAnnotations(); return; }
    let startIdx = matches.findIndex((m) => m.page >= state.currentPage);
    if (startIdx < 0) startIdx = 0;
    state.searchIdx = startIdx;
    await jumpToSearchMatch();
  }

  async function jumpToSearchMatch() {
    if (!state.searchMatches.length || state.searchIdx < 0) return;
    const m = state.searchMatches[state.searchIdx];
    el.lblSearchCount.textContent = `${state.searchIdx + 1} / ${state.searchMatches.length} · Σελ. ${m.page}`;
    const view = state.pageViews[m.page - 1];
    if (!view) return;
    state.currentPage = m.page; el.inpPageNum.value = String(m.page); highlightActiveThumb(m.page);
    const box = m.boxes[0];
    const matchAbsY = getStageTopInDesk(view) + (box ? box.y * view.stageH : 0);
    state.scrollSyncLock = true;
    el.deskViewport.scrollTo({ top: Math.max(0, matchAbsY - el.deskViewport.clientHeight * 0.42), behavior: 'smooth' });
    await ensurePageRendered(m.page);
    redrawVisibleAnnotations();
    setTimeout(() => { state.scrollSyncLock = false; }, 380);
  }

  // ==========================================================================
  // SIGNATURE PAD & MULTI-IMAGE -> PDF
  // ==========================================================================
  function openSignModal() {
    openModal(el.modalSign);
    clearSignPad();
    renderSavedSigns();
    if (el.rngSignWidth) el.rngSignWidth.value = String(state.signWidth || 2.4);
    if (el.lblSignWidth) el.lblSignWidth.textContent = (state.signWidth || 2.4).toFixed(1);
  }
  function clearSignPad() {
    el.signCanvas.getContext('2d').clearRect(0, 0, el.signCanvas.width, el.signCanvas.height);
    state.signHasInk = false;
    state.signStrokes = [];
    state.signCurPts = null;
  }
  function redrawSignPad() {
    const cv = el.signCanvas;
    if (!cv) return;
    const sCtx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    sCtx.clearRect(0, 0, W, H);
    const drawOne = (pts, color, width) => {
      if (!pts || !pts.length) return;
      if (ST && ST.buildProInkStroke) {
        const built = ST.buildProInkStroke(pts, {
          widthPt: (width || 2.4) * 2.2,
          smoothness: 0.74,
          tapered: true,
          pageBaseW: W,
          pageBaseH: H
        });
        if (built && built.nodes && built.nodes.length >= 2) {
          traceNodesOnCtx(sCtx, built.nodes, W, H);
          sCtx.fillStyle = color || '#000000';
          sCtx.fill('nonzero');
          return;
        }
      }
      sCtx.strokeStyle = color || '#000000';
      sCtx.lineWidth = (width || 2.4) * 2;
      sCtx.lineCap = 'round'; sCtx.lineJoin = 'round';
      sCtx.beginPath();
      sCtx.moveTo(pts[0].x * W, pts[0].y * H);
      for (let i = 1; i < pts.length; i++) sCtx.lineTo(pts[i].x * W, pts[i].y * H);
      sCtx.stroke();
    };
    for (const st of (state.signStrokes || [])) drawOne(st.pts, st.color, st.width);
    if (state.signCurPts && state.signCurPts.length) drawOne(state.signCurPts, state.signInk, state.signWidth);
  }
  function getSavedSigns() { try { return JSON.parse(localStorage.getItem(LS_SIGNS) || '[]'); } catch (_) { return []; } }
  function saveSignToStorage(url) { try { localStorage.setItem(LS_SIGNS, JSON.stringify([url, ...getSavedSigns().filter((s) => s !== url)].slice(0, 4))); } catch (_) {} }
  function renderSavedSigns() {
    el.savedSignsRow.innerHTML = '';
    getSavedSigns().forEach((src, i) => {
      const chip = document.createElement('div');
      chip.className = 'saved-sign-chip';
      chip.innerHTML = `<img src="${src}" alt="Υπογραφή" /><button class="saved-sign-del" title="Διαγραφή">✕</button>`;
      chip.addEventListener('click', (e) => {
        if (e.target.closest('.saved-sign-del')) {
          try { localStorage.setItem(LS_SIGNS, JSON.stringify(getSavedSigns().filter((_, idx) => idx !== i))); } catch (_) {}
          renderSavedSigns(); return;
        }
        state.pendingSignSrc = src; closeModal(el.modalSign);
        placeImageOverlay(src, 'sign', 0.5, 0.72, 0.24, state.currentPage - 1);
      });
      el.savedSignsRow.appendChild(chip);
    });
  }

  function cropSignatureCanvas(cv) {
    const { width, height } = cv, data = cv.getContext('2d').getImageData(0, 0, width, height).data;
    let minX = width, minY = height, maxX = 0, maxY = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] > 12) {
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    if (maxX <= minX || maxY <= minY) return null;
    const pad = 10, sx = Math.max(0, minX - pad), sy = Math.max(0, minY - pad);
    const sw = Math.min(width - sx, maxX - minX + pad * 2), sh = Math.min(height - sy, maxY - minY + pad * 2);
    const out = document.createElement('canvas'); out.width = sw; out.height = sh;
    out.getContext('2d').drawImage(cv, sx, sy, sw, sh, 0, 0, sw, sh);
    return out.toDataURL('image/png');
  }

  const IMG_PRESETS = {
    small: { maxDim: 1200, quality: 0.72, bpp: 0.14 },
    medium: { maxDim: 1920, quality: 0.84, bpp: 0.23 },
    large: { maxDim: 3000, quality: 0.94, bpp: 0.38 },
    original: { maxDim: 0, quality: 0.98, bpp: 1.00 }
  };

  async function enqueueImagesForPdf(files) {
    const imgs = Array.from(files || []).filter((f) => /^image\//i.test(f.type) || /\.(jpe?g|png|webp|bmp|gif)$/i.test(f.name));
    if (!imgs.length) return;
    for (const file of imgs) {
      const url = URL.createObjectURL(file);
      try {
        const img = await loadImageAsync(url);
        state.imgQueue.push({ id: uid(), file, name: file.name, url, w: img.naturalWidth, h: img.naturalHeight, size: file.size });
      } catch (_) { URL.revokeObjectURL(url); }
    }
    renderImgQueue(); openModal(el.modalImgPdf);
  }

  function estimatePresetBytes(presetKey) {
    const p = IMG_PRESETS[presetKey];
    let total = 18000;
    for (const item of state.imgQueue) {
      if (presetKey === 'original') total += item.size;
      else {
        const scale = p.maxDim > 0 ? Math.min(1, p.maxDim / Math.max(item.w, item.h)) : 1;
        total += Math.min(item.size, Math.max(25000, Math.round(item.w * scale) * Math.round(item.h * scale) * p.bpp));
      }
    }
    return total;
  }

  function renderImgQueue() {
    el.imgQueueList.innerHTML = '';
    const count = state.imgQueue.length;
    el.lblImgPdfMeta.textContent = count ? `${count} ${count === 1 ? 'εικόνα έτοιμη' : 'εικόνες έτοιμες'} — διάλεξε μέγεθος εξαγωγής:` : 'Πρόσθεσε εικόνες (JPG, PNG, WebP) για μετατροπή σε 1 PDF';
    el.btnBuildImgPdf.disabled = count === 0;
    state.imgQueue.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'img-row';
      row.innerHTML = `
        <img src="${item.url}" alt="" />
        <div class="img-row-info"><div class="img-row-name"></div><div class="img-row-dim">${item.w} × ${item.h} px · ${formatBytes(item.size)}</div></div>
        <div class="img-row-acts">
          <button class="icon-btn xs" data-act="up">↑</button>
          <button class="icon-btn xs" data-act="down">↓</button>
          <button class="icon-btn xs danger" data-act="del">✕</button>
        </div>
      `;
      row.querySelector('.img-row-name').textContent = `${idx + 1}. ${item.name}`;
      row.addEventListener('click', (e) => {
        const act = e.target.closest('button')?.dataset?.act;
        if (!act) return;
        if (act === 'del') { URL.revokeObjectURL(item.url); state.imgQueue.splice(idx, 1); }
        else if (act === 'up' && idx > 0) [state.imgQueue[idx - 1], state.imgQueue[idx]] = [state.imgQueue[idx], state.imgQueue[idx - 1]];
        else if (act === 'down' && idx < state.imgQueue.length - 1) [state.imgQueue[idx + 1], state.imgQueue[idx]] = [state.imgQueue[idx], state.imgQueue[idx + 1]];
        renderImgQueue();
      });
      el.imgQueueList.appendChild(row);
    });
    ['small', 'medium', 'large', 'original'].forEach((k) => {
      const tag = el.imgSizeGrid.querySelector(`.est-tag[data-est="${k}"]`);
      if (tag) tag.textContent = count ? '~' + formatBytes(estimatePresetBytes(k)) : '~';
    });
  }

  async function buildPdfFromImageQueue() {
    if (!state.imgQueue.length) return;
    const preset = IMG_PRESETS[state.imgSizePreset] || IMG_PRESETS.medium;
    const layout = state.imgLayout;
    const origLabel = el.btnBuildImgPdf.textContent;
    el.btnBuildImgPdf.disabled = true;
    try {
      const pdfDoc = await window.PDFLib.PDFDocument.create();
      stampPdfMetadata(pdfDoc);
      for (let i = 0; i < state.imgQueue.length; i++) {
        const item = state.imgQueue[i];
        el.btnBuildImgPdf.textContent = `Εικόνα ${i + 1}/${state.imgQueue.length}…`;
        const img = await loadImageAsync(item.url);
        let tw = img.naturalWidth, th = img.naturalHeight, embeddedImg;
        if (state.imgSizePreset === 'original' && /^image\/(jpeg|jpg|png)$/i.test(item.file.type)) {
          const raw = new Uint8Array(await item.file.arrayBuffer());
          embeddedImg = /png$/i.test(item.file.type) ? await pdfDoc.embedPng(raw) : await pdfDoc.embedJpg(raw);
        } else {
          if (preset.maxDim > 0 && Math.max(tw, th) > preset.maxDim) {
            const s = preset.maxDim / Math.max(tw, th);
            tw = Math.max(1, Math.round(tw * s)); th = Math.max(1, Math.round(th * s));
          }
          const cv = document.createElement('canvas'); cv.width = tw; cv.height = th;
          const ctx = cv.getContext('2d', { alpha: false });
          ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, tw, th);
          ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, tw, th);
          const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', preset.quality));
          embeddedImg = await pdfDoc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
        }
        const iw = embeddedImg.width, ih = embeddedImg.height;
        let pw, ph, dw, dh, dx, dy;
        if (layout === 'fit') {
          const s = Math.min(1, 842 / Math.max(iw, ih));
          pw = Math.max(72, iw * s); ph = Math.max(72, ih * s); dw = pw; dh = ph; dx = 0; dy = 0;
        } else {
          pw = layout === 'a4l' ? 841.89 : 595.28; ph = layout === 'a4l' ? 595.28 : 841.89;
          const ratio = Math.min((pw - 40) / iw, (ph - 40) / ih);
          dw = iw * ratio; dh = ih * ratio; dx = (pw - dw) / 2; dy = (ph - dh) / 2;
        }
        pdfDoc.addPage([pw, ph]).drawImage(embeddedImg, { x: dx, y: dy, width: dw, height: dh });
      }
      const outBytes = await pdfDoc.save();
      const totalImgs = state.imgQueue.length;
      const baseName = state.imgQueue[0].name.replace(/\.[^.]+$/, '') + (totalImgs > 1 ? `_${totalImgs}imgs.pdf` : '.pdf');
      state.imgQueue.forEach((x) => URL.revokeObjectURL(x.url)); state.imgQueue = [];
      closeModal(el.modalImgPdf);
      await loadPdfBytes(outBytes, baseName, { hasDiskPath: false, markDirty: true });
      showToast(`Έτοιμο PDF (${totalImgs} εικόνες · ${formatBytes(outBytes.byteLength)})`, 3600);
    } catch (err) {
      console.error('Images->PDF failed:', err);
      showToast('Σφάλμα κατά τη δημιουργία PDF από εικόνες.');
    } finally {
      el.btnBuildImgPdf.disabled = false; el.btnBuildImgPdf.textContent = origLabel;
    }
  }

  // ==========================================================================
  // SMART SAVE, COMPRESS, EXPORT IMAGES & REPORT EXPORT
  // ==========================================================================
  async function preloadAnnoImages(list) {
    const map = new Map();
    for (const a of list) if ((a.type === 'sign' || a.type === 'image') && a.src && !map.has(a.src)) {
      try { map.set(a.src, await loadImageAsync(a.src)); } catch (_) {}
    }
    return map;
  }

  async function buildVectorPdfBytes(opts = {}) {
    commitInlineEditor(true);
    // For password-encrypted PDFs that pdf-lib cannot decrypt natively, render unlocked crisp 240-DPI pages cleanly via pdf.js!
    if (state.pdfIsEncrypted) {
      return await buildCompressedPdfBytes('large', !!opts.embedNotes, opts.colorSpace || state.saveColorSpace || 'original');
    }
    const PL = window.PDFLib;
    // Step 1: Apply all lossless native PDF stream mutations (text removals, image moves/resizes/flips/deletes, vector point edits!)
    const baseBytes = await getCurrentMutatedBytes();
    const pdfDoc = await PL.PDFDocument.load(baseBytes, { ignoreEncryption: true });
    stampPdfMetadata(pdfDoc);
    const pages = pdfDoc.getPages();

    const embeddedFontCache = new Map();
    const getStdFont = async (family, bold, italic) => {
      const key = `${family || 'sans'}_${bold ? 'b' : 'r'}_${italic ? 'i' : 'n'}`;
      if (embeddedFontCache.has(key)) return embeddedFontCache.get(key);
      let sf = PL.StandardFonts.Helvetica;
      if (family === 'serif') {
        sf = bold && italic ? PL.StandardFonts.TimesRomanBoldItalic
          : (bold ? PL.StandardFonts.TimesRomanBold : (italic ? PL.StandardFonts.TimesRomanItalic : PL.StandardFonts.TimesRoman));
      } else if (family === 'mono') {
        sf = bold && italic ? PL.StandardFonts.CourierBoldOblique
          : (bold ? PL.StandardFonts.CourierBold : (italic ? PL.StandardFonts.CourierOblique : PL.StandardFonts.Courier));
      } else {
        sf = bold && italic ? PL.StandardFonts.HelveticaBoldOblique
          : (bold ? PL.StandardFonts.HelveticaBold : (italic ? PL.StandardFonts.HelveticaOblique : PL.StandardFonts.Helvetica));
      }
      const f = await pdfDoc.embedFont(sf);
      embeddedFontCache.set(key, f);
      return f;
    };

    const targetCs = opts.colorSpace || state.saveColorSpace || 'original';
    const hexToPlRgb = (hex) => {
      const [r, g, b] = PE ? PE.hexToRgb01(hex) : [0, 0, 0];
      if (targetCs === 'cmyk' && PE && PE.rgb01ToCmyk01) {
        const [c, m, y, k] = PE.rgb01ToCmyk01(r, g, b);
        return PL.cmyk(c, m, y, k);
      }
      if (targetCs === 'gray' && PE && PE.rgb01ToGray01) {
        return PL.grayscale(PE.rgb01ToGray01(r, g, b));
      }
      return PL.rgb(r, g, b);
    };

    for (let i = 0; i < pages.length; i++) {
      const pg = pages[i];
      const extraRot = getPageExtraRot(i);
      if (extraRot) {
        pg.setRotation(PL.degrees(((pg.getRotation().angle || 0) + extraRot) % 360));
      }
      if (opts.onlyPageIdx !== undefined && opts.onlyPageIdx !== i) continue;
      const list = state.annotations[i] || [];
      const hasDrawable = list.some((a) => a.type !== 'note' || opts.embedNotes)
        || !!(state.watermark && state.watermark.text) || !!state.pageNumbers;
      if (!hasDrawable) continue;

      const { width, height } = pg.getSize();
      const cb = pg.getCropBox ? pg.getCropBox() : { x: 0, y: 0, width, height };
      const bx0 = cb.x || 0, by0 = cb.y || 0, bw = cb.width || width, bh = cb.height || height;
      const rot = (((pg.getRotation().angle || 0) % 360) + 360) % 360;
      const swapped = rot === 90 || rot === 270;
      const visW = swapped ? bh : bw, visH = swapped ? bw : bh;

      const rasterRemainder = [];

      if (rot === 0) {
        for (const a of list) {
          if (a.hidden) continue;
          if (a.type === 'note') {
            if (opts.embedNotes) rasterRemainder.push(a);
            continue;
          }
          const op01 = clamp((a.opacity !== undefined ? a.opacity : 100) / 100, 0.05, 1);
          const hasFx = !!(a.flipH || a.flipV || a.shadow || a.blendMode === 'multiply' || (a.rot && Math.abs(a.rot) >= 0.5));

          // 1. REAL SELECTABLE VECTOR PDF TEXT (Plain WinAnsi) OR CRISP 4x TIGHT-CROPPED TRANSPARENT PNG (Greek/System Fonts/Pro Typography)!
          if (a.type === 'text' && !a.coverBox) {
            const textStr = String(a.text || '');
            const fsPt = clamp(a.size || 14, 4, 300);
            const lines = textStr.split('\n');
            const lhPt = fsPt * (Number(a.lineHeight) || 1.24);
            const winSafe = PE && PE.isWinAnsiSafe(textStr);
            const isPlain = !ST || ST.isPlainWinAnsiStyledText(a);

            if (winSafe && isPlain && !hasFx) {
              try {
                const font = await getStdFont(a.font, a.bold !== false, !!a.italic);
                const px = bx0 + a.x * bw;
                const pyTop = by0 + bh - a.y * bh;
                if (a.bg) {
                  let maxW = 16;
                  for (const ln of lines) maxW = Math.max(maxW, font.widthOfTextAtSize(ln, fsPt));
                  pg.drawRectangle({
                    x: px - 2, y: pyTop - lines.length * lhPt - 2,
                    width: maxW + 6, height: lines.length * lhPt + 3,
                    color: hexToPlRgb(a.bg), opacity: op01
                  });
                }
                const col = hexToPlRgb(a.color || '#000000');
                for (let li = 0; li < lines.length; li++) {
                  if (!lines[li]) continue;
                  pg.drawText(lines[li], {
                    x: px + 1,
                    y: pyTop - fsPt * 0.78 - li * lhPt,
                    size: fsPt,
                    font,
                    color: col,
                    opacity: op01
                  });
                }
                continue;
              } catch (_) {}
            }

            // Tight-cropped 4x print-DPI transparent PNG for Greek, System Fonts, Align/Justify, Outline & Shadow (ZERO full-page raster!)
            if (!a.flipH && !a.flipV && a.blendMode !== 'multiply' && Math.abs(a.rot || 0) < 0.5) {
              try {
                const scale = 4.0;
                const mctx = sharedMeasureCtx || (sharedMeasureCtx = document.createElement('canvas').getContext('2d'));
                if (ST && ST.measureStyledTextBlock && ST.drawStyledTextOnCtx) {
                  const m = ST.measureStyledTextBlock(mctx, a, bw * scale, bh * scale, bw);
                  const shadowPad = a.shadow ? Math.ceil(m.fs * 0.35) : 0;
                  const padPx = Math.ceil(4 * scale + m.strokePad + shadowPad);
                  const cw = Math.ceil(m.blockW + padPx * 2);
                  const ch = Math.ceil(m.totalH + padPx * 2 + m.fs * 0.16);
                  const tcv = document.createElement('canvas');
                  tcv.width = Math.max(4, cw); tcv.height = Math.max(4, ch);
                  const tctx = tcv.getContext('2d');
                  tctx.globalAlpha = op01;
                  ST.drawStyledTextOnCtx(tctx, a, bw * scale, bh * scale, bw, { x: padPx, y: padPx });
                  const blob = await new Promise((r) => tcv.toBlob(r, 'image/png'));
                  tcv.width = 0; tcv.height = 0;
                  if (blob) {
                    const emb = await pdfDoc.embedPng(new Uint8Array(await blob.arrayBuffer()));
                    const wPt = cw / scale, hPt = ch / scale;
                    const px = bx0 + a.x * bw - (padPx / scale) + 1;
                    const pyTop = by0 + bh - a.y * bh + (padPx / scale);
                    pg.drawImage(emb, { x: px, y: pyTop - hPt, width: wPt, height: hPt });
                    continue;
                  }
                }
              } catch (_) {}
            }
            rasterRemainder.push(a);
            continue;
          }

          // 2. NATIVE VECTOR RECTANGLES, ELLIPSES, LINES, WHITEOUT & HIGHLIGHTS (BUG FIX: simultaneous Fill + Stroke + Dash + Rounded Corners!)
          if ((a.type === 'rect' || a.type === 'whiteout' || a.type === 'highlight') && !hasFx && (!a.strokeDash || a.strokeDash === 'solid') && !(a.type === 'rect' && a.cornerRadius > 0.005)) {
            const rx = bx0 + Math.min(a.x, a.x + a.w) * bw;
            const rw = Math.abs(a.w) * bw;
            const rh = Math.abs(a.h) * bh;
            const ry = by0 + bh - (Math.min(a.y, a.y + a.h) * bh) - rh;
            const optsRect = { x: rx, y: ry, width: rw, height: rh };
            if (a.type === 'whiteout' || a.type === 'highlight') {
              optsRect.color = hexToPlRgb(a.color || (a.type === 'highlight' ? '#EAB308' : '#FFFFFF'));
              optsRect.opacity = a.type === 'highlight' ? op01 * 0.34 : op01;
            } else {
              const fHex = a.fillColor !== undefined ? a.fillColor : (a.filled ? (a.color || '#000000') : null);
              const sHex = a.strokeColor !== undefined ? a.strokeColor : (!a.filled ? (a.color || '#000000') : null);
              if (fHex) { optsRect.color = hexToPlRgb(fHex); optsRect.opacity = op01; }
              if (sHex) { optsRect.borderColor = hexToPlRgb(sHex); optsRect.borderWidth = Math.max(0.5, a.stroke || 2); optsRect.borderOpacity = op01; }
            }
            pg.drawRectangle(optsRect);
            continue;
          }

          if (a.type === 'ellipse' && !hasFx && (!a.strokeDash || a.strokeDash === 'solid')) {
            const rx = bx0 + Math.min(a.x, a.x + a.w) * bw;
            const rw = Math.abs(a.w) * bw, rh = Math.abs(a.h) * bh;
            const ry = by0 + bh - (Math.min(a.y, a.y + a.h) * bh) - rh;
            const fHex = a.fillColor !== undefined ? a.fillColor : (a.filled ? (a.color || '#000000') : null);
            const sHex = a.strokeColor !== undefined ? a.strokeColor : (!a.filled ? (a.color || '#000000') : null);
            const optsEll = { x: rx + rw / 2, y: ry + rh / 2, xScale: rw / 2, yScale: rh / 2 };
            if (fHex) { optsEll.color = hexToPlRgb(fHex); optsEll.opacity = op01; }
            if (sHex) { optsEll.borderColor = hexToPlRgb(sHex); optsEll.borderWidth = Math.max(0.5, a.stroke || 2); optsEll.borderOpacity = op01; }
            pg.drawEllipse(optsEll);
            continue;
          }

          if (a.type === 'line' && !hasFx) {
            const lw = Math.max(0.5, a.stroke || 2);
            const optsLine = {
              start: { x: bx0 + a.x1 * bw, y: by0 + bh - a.y1 * bh },
              end: { x: bx0 + a.x2 * bw, y: by0 + bh - a.y2 * bh },
              thickness: lw,
              color: hexToPlRgb(a.strokeColor || a.color || '#000000'),
              opacity: op01
            };
            if (a.strokeDash && a.strokeDash !== 'solid' && ST && ST.strokeDashArray) {
              optsLine.dashArray = ST.strokeDashArray(a.strokeDash, lw);
            }
            pg.drawLine(optsLine);
            continue;
          }

          // 3. NATIVE VECTOR BEZIER PATHS (`type === 'path'` or rounded `rect` — supports Fill + Stroke + Dash!)
          const vecNodes = (a.type === 'path' && a.nodes && a.nodes.length >= 2)
            ? a.nodes
            : (a.type === 'rect' && a.cornerRadius > 0.005 && ST ? ST.makeRoundedRectNodes(a.x, a.y, a.w, a.h, a.cornerRadius) : null);
          if (vecNodes && !hasFx && op01 >= 0.98) {
            try {
              const fHex = a.fillColor !== undefined ? a.fillColor : (a.filled ? (a.color || '#000000') : null);
              const sHex = a.strokeColor !== undefined ? a.strokeColor : (!a.filled ? (a.color || '#000000') : null);
              const ops = [PL.pushGraphicsState()];
              if (fHex) {
                const [fr, fg, fb] = PE ? PE.hexToRgb01(fHex) : [0, 0, 0];
                ops.push(PL.setFillingRgbColor(fr, fg, fb));
              }
              if (sHex) {
                const [sr, sg, sb] = PE ? PE.hexToRgb01(sHex) : [0, 0, 0];
                const lw = Math.max(0.3, a.stroke || 1.6);
                ops.push(PL.setStrokingRgbColor(sr, sg, sb));
                ops.push(PL.setLineWidth(lw));
                if (PL.setLineCap) ops.push(PL.setLineCap(1));
                if (PL.setLineJoin) ops.push(PL.setLineJoin(1));
                if (a.strokeDash && a.strokeDash !== 'solid' && ST && ST.strokeDashArray && PL.setDashPattern) {
                  ops.push(PL.setDashPattern(ST.strokeDashArray(a.strokeDash, lw), 0));
                }
              }
              for (const nd of vecNodes) {
                if (nd.cmd === 'Z') { ops.push(PL.closePath()); continue; }
                const px = bx0 + nd.x * bw, py = by0 + bh - nd.y * bh;
                if (nd.cmd === 'M') ops.push(PL.moveTo(px, py));
                else if (nd.cmd === 'L') ops.push(PL.lineTo(px, py));
                else if (nd.cmd === 'C') {
                  ops.push(PL.appendBezierCurve(
                    bx0 + nd.c1x * bw, by0 + bh - nd.c1y * bh,
                    bx0 + nd.c2x * bw, by0 + bh - nd.c2y * bh,
                    px, py
                  ));
                }
              }
              if (fHex && sHex) ops.push(a.evenOdd && PL.fillEvenOddAndStroke ? PL.fillEvenOddAndStroke() : PL.fillAndStroke());
              else if (fHex) ops.push(a.evenOdd && PL.fillEvenOdd ? PL.fillEvenOdd() : PL.fill());
              else ops.push(PL.stroke());
              ops.push(PL.popGraphicsState());
              pg.pushOperators(...ops);
              continue;
            } catch (_) {}
          }

          // 4. DIRECT FULL-RES IMAGE / SIGNATURE EMBEDDING!
          if ((a.type === 'image' || a.type === 'sign') && a.src && !hasFx && (!a.clipShape || a.clipShape === 'rect')) {
            try {
              const resp = await fetch(a.src);
              const ab = new Uint8Array(await resp.arrayBuffer());
              const isJpg = /^data:image\/jpe?g/i.test(a.src) || (ab[0] === 0xFF && ab[1] === 0xD8);
              const emb = isJpg ? await pdfDoc.embedJpg(ab) : await pdfDoc.embedPng(ab);
              const rx = bx0 + Math.min(a.x, a.x + a.w) * bw;
              const rw = Math.abs(a.w) * bw, rh = Math.abs(a.h) * bh;
              const ry = by0 + bh - (Math.min(a.y, a.y + a.h) * bh) - rh;
              pg.drawImage(emb, { x: rx, y: ry, width: rw, height: rh, opacity: op01 });
              continue;
            } catch (_) {}
          }

          rasterRemainder.push(a);
        }
      } else {
        rasterRemainder.push(...list);
      }

      // Only rasterize remainder (arrows, freehand pen, stamps, watermark, page numbers, or rotated overlays)
      const needsRemainderCanvas = rasterRemainder.some((a) => a.type !== 'note' || opts.embedNotes)
        || !!(state.watermark && state.watermark.text) || !!state.pageNumbers;
      if (!needsRemainderCanvas) continue;

      const scale = 3.0;
      const cv = document.createElement('canvas');
      cv.width = Math.round(visW * scale); cv.height = Math.round(visH * scale);
      renderAnnoListToContext(cv.getContext('2d'), cv.width, cv.height, rasterRemainder, {
        embedNotes: !!opts.embedNotes, preloadedImages: await preloadAnnoImages(rasterRemainder),
        pageNum: i + 1, pageCount: pages.length, pageBaseW: visW
      });

      let finalCv = cv;
      if (rot !== 0) {
        finalCv = document.createElement('canvas');
        finalCv.width = Math.round(bw * scale); finalCv.height = Math.round(bh * scale);
        const rctx = finalCv.getContext('2d');
        rctx.translate(finalCv.width / 2, finalCv.height / 2);
        rctx.rotate((-rot * Math.PI) / 180);
        rctx.drawImage(cv, -cv.width / 2, -cv.height / 2);
      }

      const blob = await new Promise((r) => finalCv.toBlob(r, 'image/png'));
      cv.width = 0; cv.height = 0;
      if (finalCv !== cv) { finalCv.width = 0; finalCv.height = 0; }
      const embedded = await pdfDoc.embedPng(new Uint8Array(await blob.arrayBuffer()));
      pg.drawImage(embedded, { x: bx0, y: by0, width: bw, height: bh });
    }
    let outBytes = await pdfDoc.save({ useObjectStreams: false });
    if (targetCs !== 'original' && PE && typeof PE.convertPdfColorSpace === 'function') {
      outBytes = await PE.convertPdfColorSpace(outBytes, targetCs);
    }
    return outBytes;
  }

  async function buildCompressedPdfBytes(mode, embedNotes, colorSpace) {
    commitInlineEditor(true);
    const targetCs = colorSpace || state.saveColorSpace || 'original';
    const presets = { micro: { dpi: 72, quality: 0.46 }, ultrasmall: { dpi: 90, quality: 0.58 }, small: { dpi: 115, quality: 0.70 }, medium: { dpi: 150, quality: 0.82 }, large: { dpi: 240, quality: 0.90 } };
    const cfg = presets[mode] || presets.medium;
    const scale = cfg.dpi / 72;
    const outDoc = await window.PDFLib.PDFDocument.create();
    stampPdfMetadata(outDoc);

    for (let p = 1; p <= state.pageCount; p++) {
      el.btnConfirmSave.textContent = `Συμπίεση ${p}/${state.pageCount}…`;
      await new Promise((r) => setTimeout(r, 0));
      const page = await state.pdfDoc.getPage(p);
      const vp1 = getEffectiveViewport(page, p, 1), vp = getEffectiveViewport(page, p, scale);
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(vp.width)); cv.height = Math.max(1, Math.round(vp.height));
      const ctx = cv.getContext('2d', { alpha: false });
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const list = state.annotations[p - 1] || [];
      if (list.length || (state.watermark && state.watermark.text) || state.pageNumbers) {
        renderAnnoListToContext(ctx, cv.width, cv.height, list, { embedNotes, preloadedImages: await preloadAnnoImages(list), pageNum: p, pageCount: state.pageCount, pageBaseW: vp1.width });
      }
      const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', cfg.quality));
      cv.width = 0; cv.height = 0;
      try { if (typeof page.cleanup === 'function') page.cleanup(); } catch (_) {}
      if (!blob) throw new Error('Αποτυχία συμπίεσης σελίδας ' + p);
      const img = await outDoc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
      outDoc.addPage([vp1.width, vp1.height]).drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
    }
    el.btnConfirmSave.textContent = targetCs !== 'original' ? `Μετατροπή ${targetCs.toUpperCase()}…` : 'Δημιουργία PDF…';
    await new Promise((r) => setTimeout(r, 0));
    let outBytes = await outDoc.save({ useObjectStreams: false });
    if (targetCs !== 'original' && PE && typeof PE.convertPdfColorSpace === 'function') {
      outBytes = await PE.convertPdfColorSpace(outBytes, targetCs);
    }
    return outBytes;
  }

  function browserDownloadBytes(bytes, safeName, keepDirty) {
    const low = String(safeName || '').toLowerCase();
    const mime = low.endsWith('.svg') ? 'image/svg+xml'
      : (low.endsWith('.eps') || low.endsWith('.ai') ? 'application/postscript'
      : (low.endsWith('.jpg') || low.endsWith('.jpeg') ? 'image/jpeg'
      : (low.endsWith('.webp') ? 'image/webp'
      : (low.endsWith('.png') ? 'image/png'
      : (low.endsWith('.tif') || low.endsWith('.tiff') ? 'image/tiff'
      : (low.endsWith('.zip') ? 'application/zip' : 'application/pdf'))))));
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const a = document.createElement('a'); a.href = url; a.download = safeName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    if (!keepDirty) clearDirty();
    return true;
  }

  async function deliverOutputBytes(bytes, fileName, forceSaveAs = false, prePickedHandle = null, opts = {}) {
    const safeName = ensurePdfExt(fileName);
    const keepDocName = !!opts.isExportCopy;
    if (prePickedHandle) {
      el.btnConfirmSave.textContent = 'Εγγραφή αρχείου…';
      const writable = await prePickedHandle.createWritable();
      await writable.write(bytes); await writable.close();
      if (!keepDocName && /\.(pdf|ai)$/i.test(prePickedHandle.name || safeName)) {
        state.fileName = ensurePdfExt(prePickedHandle.name || safeName);
        el.docFileName.textContent = state.fileName;
      }
      clearDirty();
      return true;
    }
    const nameChanged = safeName.toLowerCase() !== ensurePdfExt(state.fileName || '').toLowerCase();
    if (DESKTOP_MODE && SESSION_TOKEN && !forceSaveAs && !keepDocName && state.hasDiskPath && !nameChanged) {
      el.btnConfirmSave.textContent = 'Αποθήκευση…';
      try {
        const resp = await fetch(`/api/save?t=${encodeURIComponent(SESSION_TOKEN)}`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: bytes });
        if (resp.ok) {
          const savedName = resp.headers.get('X-Saved-Name');
          if (savedName) { state.fileName = decodeURIComponent(savedName); el.docFileName.textContent = state.fileName; }
          clearDirty();
          return true;
        }
      } catch (_) {}
    }
    el.btnConfirmSave.textContent = 'Λήψη αρχείου…';
    return browserDownloadBytes(bytes, safeName, false);
  }

  async function renderPageToImageBytes(pageNum, fmt = 'jpeg', dpi = 300, qual01 = 0.92, transparent = false, grayscale = false) {
    const page = await state.pdfDoc.getPage(pageNum);
    const vp1 = getEffectiveViewport(page, pageNum, 1);
    const scale = clamp(dpi / 72, 1.0, 8.34);
    const safeScale = Math.min(scale, 8192 / Math.max(vp1.width, vp1.height, 1));
    const vp = getEffectiveViewport(page, pageNum, safeScale);
    const allowAlpha = transparent && (fmt === 'png' || fmt === 'webp');
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(vp.width));
    cv.height = Math.max(1, Math.round(vp.height));
    const ctx = cv.getContext('2d', { alpha: allowAlpha });
    if (!allowAlpha) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, cv.width, cv.height);
    }
    await page.render({ canvasContext: ctx, viewport: vp, background: allowAlpha ? 'rgba(0,0,0,0)' : '#FFFFFF' }).promise;
    const list = state.annotations[pageNum - 1] || [];
    if (list.length || (state.watermark && state.watermark.text) || state.pageNumbers) {
      renderAnnoListToContext(ctx, cv.width, cv.height, list, {
        preloadedImages: await preloadAnnoImages(list),
        pageNum, pageCount: state.pageCount, pageBaseW: vp1.width
      });
    }
    if (grayscale) {
      const imgData = ctx.getImageData(0, 0, cv.width, cv.height);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
        d[i] = g; d[i + 1] = g; d[i + 2] = g;
      }
      ctx.putImageData(imgData, 0, 0);
    }

    let blob;
    let ext = 'png';
    let mime = 'image/png';
    if (fmt === 'tiff') {
      blob = encodeCanvasToTiffBlob(cv, dpi); ext = 'tif'; mime = 'image/tiff';
    } else if (fmt === 'bmp') {
      blob = encodeCanvasToBmpBlob(cv, dpi); ext = 'bmp'; mime = 'image/bmp';
    } else {
      mime = fmt === 'jpeg' ? 'image/jpeg' : (fmt === 'webp' ? 'image/webp' : 'image/png');
      ext = fmt === 'jpeg' ? 'jpg' : (fmt === 'webp' ? 'webp' : 'png');
      blob = await new Promise((r) => cv.toBlob(r, mime, clamp(qual01, 0.4, 1.0)));
    }
    const width = cv.width, height = cv.height;
    cv.width = 0; cv.height = 0;
    try { if (typeof page.cleanup === 'function') page.cleanup(); } catch (_) {}
    if (!blob) throw new Error('Αποτυχία δημιουργίας εικόνας ' + ext.toUpperCase());
    return { bytes: new Uint8Array(await blob.arrayBuffer()), mime, ext, width, height };
  }

  async function executeSave(forceSaveAs = false) {
    if (!state.pdfBytes) return false;
    const origSize = state.pdfBytes.byteLength;
    const saveFmt = state.saveFormat || 'pdf';
    const saveCs = state.saveColorSpace || 'original';
    const isRasterFmt = ['jpeg', 'webp', 'png', 'tiff'].includes(saveFmt);
    const isVectorConvert = saveFmt === 'eps' || saveFmt === 'svg';
    const usePass = !!(el.chkSavePassword && el.chkSavePassword.checked);
    const userPass = usePass ? String(el.inpSavePassword?.value || '') : '';
    if (usePass && !userPass.length) {
      showToast('Πληκτρολόγησε πρώτα τον κωδικό προστασίας.', 2600);
      if (el.inpSavePassword) el.inpSavePassword.focus();
      return false;
    }

    const wrapZip = usePass && saveFmt !== 'pdf';
    const targetName = wrapZip
      ? ensurePdfExt(el.inpSaveName.value || state.fileName, 'zip')
      : ensurePdfExt(el.inpSaveName.value || state.fileName, saveFmt);
    const embedNotes = !!(el.chkEmbedNotes && el.chkEmbedNotes.checked);
    const nameChanged = targetName.toLowerCase() !== ensurePdfExt(state.fileName || '', saveFmt).toLowerCase();
    const isMultiRaster = isRasterFmt && state.saveRasterScope === 'all' && state.pageCount > 1;
    const needsPicker = forceSaveAs || isVectorConvert || isRasterFmt || usePass || !DESKTOP_MODE || !state.hasDiskPath || nameChanged;

    let pickedHandle = null;
    if (needsPicker && !isMultiRaster && typeof window.showSaveFilePicker === 'function') {
      try {
        const typesMap = {
          pdf:  [{ description: 'Ανοιχτό PDF (.pdf)', accept: { 'application/pdf': ['.pdf'] } }],
          ai:   [{ description: 'Adobe Illustrator Vector (.ai)', accept: { 'application/postscript': ['.ai'], 'application/pdf': ['.pdf'] } }],
          eps:  [{ description: 'CorelDRAW / Print Vector EPS (.eps)', accept: { 'application/postscript': ['.eps'] } }],
          svg:  [{ description: 'Pure Vector SVG (.svg)', accept: { 'image/svg+xml': ['.svg'] } }],
          jpeg: [{ description: 'JPEG Image (.jpg)', accept: { 'image/jpeg': ['.jpg', '.jpeg'] } }],
          webp: [{ description: 'WebP Image (.webp)', accept: { 'image/webp': ['.webp'] } }],
          png:  [{ description: 'PNG Image (.png)', accept: { 'image/png': ['.png'] } }],
          tiff: [{ description: 'TIFF Print Image (.tif)', accept: { 'image/tiff': ['.tif', '.tiff'] } }],
          zip:  [{ description: 'Κλειδωμένο Αρχείο ZIP (.zip)', accept: { 'application/zip': ['.zip'] } }]
        };
        pickedHandle = await window.showSaveFilePicker({ suggestedName: targetName, types: typesMap[wrapZip ? 'zip' : saveFmt] || typesMap.pdf });
      } catch (pickErr) {
        if (pickErr && pickErr.name === 'AbortError') return false;
        pickedHandle = null;
      }
    }

    const origLabel = el.btnConfirmSave.textContent;
    el.btnConfirmSave.disabled = true; el.btnSaveAsDesktop.disabled = true;
    el.btnConfirmSave.textContent = usePass
      ? 'Κρυπτογράφηση…'
      : (isRasterFmt ? `Εξαγωγή ${saveFmt.toUpperCase()}…` : (isVectorConvert ? `Μετατροπή σε .${saveFmt.toUpperCase()}…` : (saveCs !== 'original' ? `Μετατροπή ${saveCs.toUpperCase()}…` : 'Προετοιμασία…')));
    try {
      let outBytes = null;
      const baseClean = (el.inpSaveName.value || state.fileName || 'document').replace(/\.(pdf|ai|eps|svg|jpe?g|webp|png|tiff?|zip)$/i, '');

      if (isRasterFmt) {
        const dpi = state.saveRasterDpi || 300;
        const qual = clamp((state.saveRasterQual || 92) / 100, 0.4, 1.0);
        const trans = !!state.saveTransparent;
        const gray = saveCs === 'gray';
        const pages = state.saveRasterScope === 'all' ? Array.from({ length: state.pageCount }, (_, i) => i + 1) : [state.currentPage];

        if (wrapZip && PE && PE.createEncryptedZipBytes) {
          const entries = [];
          for (const p of pages) {
            const img = await renderPageToImageBytes(p, saveFmt, dpi, qual, trans, gray);
            entries.push({ name: pages.length > 1 ? `${baseClean}_p${p}.${img.ext}` : `${baseClean}.${img.ext}`, bytes: img.bytes });
          }
          outBytes = PE.createEncryptedZipBytes(entries, userPass);
        } else if (pages.length === 1) {
          const img = await renderPageToImageBytes(pages[0], saveFmt, dpi, qual, trans, gray);
          outBytes = img.bytes;
        } else {
          for (const p of pages) {
            const img = await renderPageToImageBytes(p, saveFmt, dpi, qual, trans, gray);
            browserDownloadBytes(img.bytes, `${baseClean}_p${p}.${img.ext}`, true);
            await new Promise((r) => setTimeout(r, 160));
          }
          state._saveModalCancelClearsPending = false;
          closeModal(el.modalSave);
          showToast(`Αποθηκεύτηκαν ${pages.length} σελίδες (${saveFmt.toUpperCase()} · ${dpi} DPI)`, 4200);
          return true;
        }
      } else if (saveFmt === 'eps' && VI) {
        const vecPdf = await buildVectorPdfBytes({ embedNotes, colorSpace: saveCs });
        outBytes = await VI.exportPdfPageToVectorEps(vecPdf, state.currentPage - 1, saveCs);
        if (wrapZip && PE && PE.createEncryptedZipBytes) outBytes = PE.createEncryptedZipBytes([{ name: `${baseClean}.eps`, bytes: outBytes }], userPass);
      } else if (saveFmt === 'svg' && VI) {
        const vecPdf = await buildVectorPdfBytes({ embedNotes, colorSpace: saveCs === 'gray' ? 'gray' : 'original' });
        const svgStr = await VI.exportPdfPageToPureVectorSvg(vecPdf, state.currentPage - 1);
        outBytes = new TextEncoder().encode(svgStr);
        if (wrapZip && PE && PE.createEncryptedZipBytes) outBytes = PE.createEncryptedZipBytes([{ name: `${baseClean}.svg`, bytes: outBytes }], userPass);
      } else {
        outBytes = state.saveMode === 'vector'
          ? await buildVectorPdfBytes({ embedNotes, colorSpace: saveCs })
          : await buildCompressedPdfBytes(state.saveMode, embedNotes, saveCs);
        if (saveFmt === 'pdf' && usePass && PE && typeof PE.encryptPdfBytes === 'function') {
          outBytes = PE.encryptPdfBytes(outBytes, {
            userPassword: userPass,
            ownerPassword: userPass,
            allowPrint: !el.chkPermPrint || !!el.chkPermPrint.checked,
            allowCopy: !el.chkPermCopy || !!el.chkPermCopy.checked,
            allowModify: !el.chkPermModify || !!el.chkPermModify.checked
          });
        } else if (wrapZip && PE && PE.createEncryptedZipBytes) {
          outBytes = PE.createEncryptedZipBytes([{ name: `${baseClean}.${saveFmt}`, bytes: outBytes }], userPass);
        }
      }

      const finalName = pickedHandle && pickedHandle.name ? ensurePdfExt(pickedHandle.name, wrapZip ? 'zip' : saveFmt) : targetName;
      if (await deliverOutputBytes(outBytes, finalName, forceSaveAs || isVectorConvert || isRasterFmt || usePass, pickedHandle, { isExportCopy: isRasterFmt || wrapZip })) {
        state._saveModalCancelClearsPending = false;
        closeModal(el.modalSave);
        const csTag = saveCs !== 'original' ? ` · ${saveCs.toUpperCase()}` : '';
        const lockTag = usePass ? ' · 🔒 Κλειδωμένο' : '';
        const msg = (state.saveMode === 'vector' || isVectorConvert || isRasterFmt)
          ? `Αποθηκεύτηκε: ${finalName}${csTag}${lockTag} (${formatBytes(outBytes.byteLength)})`
          : `Αποθηκεύτηκε: ${finalName}${csTag}${lockTag} (${formatBytes(origSize)} → ${formatBytes(outBytes.byteLength)})`;
        showToast(msg, 4500);
        const pend = state.pendingCloseAfterSave;
        state.pendingCloseAfterSave = null;
        if (pend) await finishPendingCloseAfterSave(pend);
        return true;
      }
      return false;
    } catch (err) {
      console.error('Save error:', err);
      showToast('Σφάλμα κατά την αποθήκευση: ' + (err && err.message ? err.message : ''), 4500);
      return false;
    } finally {
      el.btnConfirmSave.disabled = false; el.btnSaveAsDesktop.disabled = false; el.btnConfirmSave.textContent = origLabel;
    }
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  // Zero-DLL Baseline 24-bit RGB TIFF 6.0 encoder with real XResolution/YResolution DPI tags!
  function encodeCanvasToTiffBlob(cv, dpi) {
    const w = cv.width, h = cv.height;
    const rgba = cv.getContext('2d').getImageData(0, 0, w, h).data;
    const rgbLen = w * h * 3;
    const headerLen = 8;
    const numTags = 12;
    const ifdOff = headerLen + rgbLen + (rgbLen % 2);
    const ifdLen = 2 + numTags * 12 + 4;
    const extraOff = ifdOff + ifdLen;
    const extraLen = 6 + 16; // BitsPerSample(3x2) + XRes(8) + YRes(8)
    const buf = new ArrayBuffer(extraOff + extraLen);
    const u8 = new Uint8Array(buf);
    const dv = new DataView(buf);

    // Little-endian TIFF header 'II', magic 42, IFD offset
    u8[0] = 0x49; u8[1] = 0x49;
    dv.setUint16(2, 42, true);
    dv.setUint32(4, ifdOff, true);

    // RGB pixel strip
    let dst = headerLen;
    for (let i = 0; i < rgba.length; i += 4) {
      u8[dst++] = rgba[i];
      u8[dst++] = rgba[i + 1];
      u8[dst++] = rgba[i + 2];
    }

    // Extra values: BitsPerSample [8,8,8], XRes [dpi,1], YRes [dpi,1]
    const bpsOff = extraOff;
    dv.setUint16(bpsOff, 8, true); dv.setUint16(bpsOff + 2, 8, true); dv.setUint16(bpsOff + 4, 8, true);
    const xresOff = bpsOff + 6;
    dv.setUint32(xresOff, Math.round(dpi || 300), true); dv.setUint32(xresOff + 4, 1, true);
    const yresOff = xresOff + 8;
    dv.setUint32(yresOff, Math.round(dpi || 300), true); dv.setUint32(yresOff + 4, 1, true);

    // IFD entries (must be sorted ascending by tag ID)
    let p = ifdOff;
    dv.setUint16(p, numTags, true); p += 2;
    const putTag = (tag, type, count, val) => {
      dv.setUint16(p, tag, true); dv.setUint16(p + 2, type, true);
      dv.setUint32(p + 4, count, true); dv.setUint32(p + 8, val, true);
      p += 12;
    };
    putTag(256, 4, 1, w);             // ImageWidth
    putTag(257, 4, 1, h);             // ImageLength
    putTag(258, 3, 3, bpsOff);        // BitsPerSample = 8,8,8
    putTag(259, 3, 1, 1);             // Compression = None
    putTag(262, 3, 1, 2);             // Photometric = RGB
    putTag(273, 4, 1, headerLen);     // StripOffsets
    putTag(277, 3, 1, 3);             // SamplesPerPixel = 3
    putTag(278, 4, 1, h);             // RowsPerStrip
    putTag(279, 4, 1, rgbLen);        // StripByteCounts
    putTag(282, 5, 1, xresOff);       // XResolution
    putTag(283, 5, 1, yresOff);       // YResolution
    putTag(296, 3, 1, 2);             // ResolutionUnit = Inch
    dv.setUint32(p, 0, true);         // Next IFD = 0
    return new Blob([buf], { type: 'image/tiff' });
  }

  // Zero-DLL 24-bit Windows BMP encoder
  function encodeCanvasToBmpBlob(cv, dpi) {
    const w = cv.width, h = cv.height;
    const rgba = cv.getContext('2d').getImageData(0, 0, w, h).data;
    const rowStride = (w * 3 + 3) & ~3;
    const imgSize = rowStride * h;
    const buf = new ArrayBuffer(54 + imgSize);
    const u8 = new Uint8Array(buf);
    const dv = new DataView(buf);
    u8[0] = 0x42; u8[1] = 0x4D; // BM
    dv.setUint32(2, 54 + imgSize, true);
    dv.setUint32(10, 54, true);
    dv.setUint32(14, 40, true);
    dv.setInt32(18, w, true);
    dv.setInt32(22, h, true);
    dv.setUint16(26, 1, true);
    dv.setUint16(28, 24, true);
    dv.setUint32(34, imgSize, true);
    const ppm = Math.round((dpi || 300) / 0.0254);
    dv.setInt32(38, ppm, true);
    dv.setInt32(42, ppm, true);
    for (let y = 0; y < h; y++) {
      const dstRow = 54 + (h - 1 - y) * rowStride;
      const srcRow = y * w * 4;
      for (let x = 0; x < w; x++) {
        u8[dstRow + x * 3] = rgba[srcRow + x * 4 + 2];
        u8[dstRow + x * 3 + 1] = rgba[srcRow + x * 4 + 1];
        u8[dstRow + x * 3 + 2] = rgba[srcRow + x * 4];
      }
    }
    return new Blob([buf], { type: 'image/bmp' });
  }

  async function extractDocumentTextPages() {
    const pagesOut = [];
    for (let p = 1; p <= state.pageCount; p++) {
      const page = await state.pdfDoc.getPage(p);
      const tc = await page.getTextContent();
      let out = '';
      let lastY = null;
      for (const it of tc.items) {
        if (!it.str) continue;
        const y = it.transform ? it.transform[5] : 0;
        if (lastY !== null && Math.abs(y - lastY) > 4) out += '\r\n';
        else if (out && !out.endsWith(' ') && !out.endsWith('\n')) out += ' ';
        out += it.str;
        lastY = y;
      }
      pagesOut.push(out.trim());
    }
    return pagesOut;
  }

  function encodeRtfUnicode(str) {
    let out = '';
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c === 92 || c === 123 || c === 125) out += '\\' + str[i];
      else if (c === 13) continue;
      else if (c === 10) out += '\\par\r\n';
      else if (c < 128) out += str[i];
      else out += `\\u${c > 32767 ? c - 65536 : c}?`;
    }
    return out;
  }

  function buildPrepressHtmlReport() {
    const esc = (s) => String(s || '').replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
    const txt = (state.prepress && PP) ? PP.formatReportText(state.prepress, state.fileName, state.pdfBytes.byteLength) : state.fileName;
    return `<!DOCTYPE html><html lang="el"><head><meta charset="UTF-8"><title>Prepress Report — ${esc(state.fileName)}</title>` +
      `<style>body{font-family:"Segoe UI",Arial,sans-serif;background:#141519;color:#F2F4F8;margin:0;padding:32px;}main{max-width:860px;margin:0 auto;background:#1E2027;border:1px solid #2E323D;border-radius:14px;padding:28px;}h1{margin:0 0 8px;color:#FC961F;font-size:20px;}pre{white-space:pre-wrap;font-family:Consolas,monospace;font-size:13px;line-height:1.6;background:#141519;padding:18px;border-radius:10px;border:1px solid #2A2E38;}</style>` +
      `</head><body><main><h1>NillyDoc Pro — Prepress Preflight Report</h1><pre>${esc(txt)}</pre></main></body></html>`;
  }

  async function exportPagesToImages(scope = 'current', fmt = 'png', dpi = 300, colorSpace, opts = {}) {
    commitInlineEditor(true);
    if (!state.pdfDoc) return;
    const base = state.fileName.replace(/\.(pdf|ai|eps|svg|cdr)$/i, '');
    const cs = colorSpace || state.expColorSpace || 'original';
    const pass = String(opts.password || '');
    const usePass = pass.length > 0;
    const transparent = opts.transparent !== undefined ? !!opts.transparent : !!state.expTransparent;
    const qual01 = clamp(((opts.quality ?? state.expQuality) || 92) / 100, 0.4, 1.0);

    try {
      // 1. PURE VECTOR EXPORTS (PDF, Adobe Illustrator .ai, CorelDRAW/Print .eps, Pure Vector .svg in mm!)
      if (fmt === 'pdf' || fmt === 'ai') {
        let bytes = await buildVectorPdfBytes({ embedNotes: false, colorSpace: cs });
        const ext = fmt === 'ai' ? 'ai' : 'pdf';
        if (usePass && fmt === 'pdf' && PE && PE.encryptPdfBytes) {
          bytes = PE.encryptPdfBytes(bytes, { userPassword: pass, ownerPassword: pass });
          triggerBlobDownload(new Blob([bytes], { type: 'application/pdf' }), `${base}.pdf`);
        } else if (usePass && PE && PE.createEncryptedZipBytes) {
          const zBytes = PE.createEncryptedZipBytes([{ name: `${base}.${ext}`, bytes }], pass);
          triggerBlobDownload(new Blob([zBytes], { type: 'application/zip' }), `${base}_${ext}_protected.zip`);
        } else {
          const mime = fmt === 'ai' ? 'application/postscript' : 'application/pdf';
          triggerBlobDownload(new Blob([bytes], { type: mime }), `${base}.${ext}`);
        }
        showToast(`Εξήχθη Vector ${ext.toUpperCase()}${cs !== 'original' ? ' · ' + cs.toUpperCase() : ''}${usePass ? ' · 🔒 Κλειδωμένο' : ''} (${formatBytes(bytes.byteLength)})`, 3600);
        return;
      }
      if (fmt === 'eps' && VI) {
        const vecPdf = await buildVectorPdfBytes({ embedNotes: false, colorSpace: cs });
        const pages = scope === 'all' ? Array.from({ length: state.pageCount }, (_, i) => i + 1) : [state.currentPage];
        const zipEntries = [];
        for (const p of pages) {
          const epsBytes = await VI.exportPdfPageToVectorEps(vecPdf, p - 1, cs);
          const outName = pages.length > 1 ? `${base}_p${p}.eps` : `${base}.eps`;
          if (usePass) zipEntries.push({ name: outName, bytes: epsBytes });
          else {
            triggerBlobDownload(new Blob([epsBytes], { type: 'application/postscript' }), outName);
            if (pages.length > 1) await new Promise((r) => setTimeout(r, 180));
          }
        }
        if (usePass && PE && PE.createEncryptedZipBytes) {
          triggerBlobDownload(new Blob([PE.createEncryptedZipBytes(zipEntries, pass)], { type: 'application/zip' }), `${base}_eps_protected.zip`);
        }
        showToast(`Εξήχθη Corel / Print Vector EPS${cs !== 'original' ? ' · ' + cs.toUpperCase() : ''}${usePass ? ' · 🔒 ZIP' : ''}`, 3400);
        return;
      }
      if (fmt === 'svg' && VI) {
        const vecPdf = await buildVectorPdfBytes({ embedNotes: false, colorSpace: cs === 'gray' ? 'gray' : 'original' });
        const pages = scope === 'all' ? Array.from({ length: state.pageCount }, (_, i) => i + 1) : [state.currentPage];
        const zipEntries = [];
        for (const p of pages) {
          const svgStr = await VI.exportPdfPageToPureVectorSvg(vecPdf, p - 1);
          const outName = pages.length > 1 ? `${base}_p${p}.svg` : `${base}.svg`;
          if (usePass) zipEntries.push({ name: outName, bytes: new TextEncoder().encode(svgStr) });
          else {
            triggerBlobDownload(new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' }), outName);
            if (pages.length > 1) await new Promise((r) => setTimeout(r, 180));
          }
        }
        if (usePass && PE && PE.createEncryptedZipBytes) {
          triggerBlobDownload(new Blob([PE.createEncryptedZipBytes(zipEntries, pass)], { type: 'application/zip' }), `${base}_svg_protected.zip`);
        }
        showToast(`Εξήχθη 100% Pure Vector SVG (mm)${usePass ? ' · 🔒 ZIP' : ''}`, 3400);
        return;
      }

      // 2. Document / Text / Report exports
      if (fmt === 'txt') {
        const pgTexts = await extractDocumentTextPages();
        const body = '\uFEFF' + pgTexts.map((t, i) => `--- Σελίδα ${i + 1} ---\r\n${t}`).join('\r\n\r\n');
        if (usePass && PE && PE.createEncryptedZipBytes) {
          triggerBlobDownload(new Blob([PE.createEncryptedZipBytes([{ name: `${base}.txt`, bytes: new TextEncoder().encode(body) }], pass)], { type: 'application/zip' }), `${base}_txt_protected.zip`);
        } else {
          triggerBlobDownload(new Blob([body], { type: 'text/plain;charset=utf-8' }), `${base}.txt`);
        }
        showToast(`Εξήχθη κείμενο (${base}.txt)${usePass ? ' · 🔒 ZIP' : ''}`);
        return;
      }
      if (fmt === 'rtf') {
        const pgTexts = await extractDocumentTextPages();
        const rtfBody = pgTexts.map((t, i) => (i > 0 ? '\\page\r\n' : '') + encodeRtfUnicode(t)).join('\r\n');
        const rtf = `{\\rtf1\\ansi\\ansicpg1253\\deff0{\\fonttbl{\\f0\\fnil\\fcharset161 Segoe UI;}}\\uc1\\f0\\fs22 ${rtfBody}}`;
        if (usePass && PE && PE.createEncryptedZipBytes) {
          triggerBlobDownload(new Blob([PE.createEncryptedZipBytes([{ name: `${base}.rtf`, bytes: new TextEncoder().encode(rtf) }], pass)], { type: 'application/zip' }), `${base}_rtf_protected.zip`);
        } else {
          triggerBlobDownload(new Blob([rtf], { type: 'application/rtf' }), `${base}.rtf`);
        }
        showToast(`Εξήχθη αρχείο Word (${base}.rtf)${usePass ? ' · 🔒 ZIP' : ''}`);
        return;
      }
      if (fmt === 'report') {
        const html = buildPrepressHtmlReport();
        if (usePass && PE && PE.createEncryptedZipBytes) {
          triggerBlobDownload(new Blob([PE.createEncryptedZipBytes([{ name: `${base}_prepress_report.html`, bytes: new TextEncoder().encode(html) }], pass)], { type: 'application/zip' }), `${base}_report_protected.zip`);
        } else {
          triggerBlobDownload(new Blob([html], { type: 'text/html;charset=utf-8' }), `${base}_prepress_report.html`);
        }
        showToast(`Εξήχθη Prepress Report${usePass ? ' · 🔒 ZIP' : ''}`);
        return;
      }

      // 3. Pro High-Res Raster Image Exports (PNG, JPEG, WebP, TIFF, BMP — with Transparent BG, Grayscale & Password ZIP!)
      const pages = scope === 'all' ? Array.from({ length: state.pageCount }, (_, i) => i + 1) : [state.currentPage];
      const zipEntries = [];
      let lastExt = 'png';
      for (const p of pages) {
        const img = await renderPageToImageBytes(p, fmt, dpi, qual01, transparent, cs === 'gray');
        lastExt = img.ext;
        const outName = pages.length > 1 ? `${base}_p${p}.${img.ext}` : `${base}.${img.ext}`;
        if (usePass) {
          zipEntries.push({ name: outName, bytes: img.bytes });
        } else {
          triggerBlobDownload(new Blob([img.bytes], { type: img.mime }), outName);
          if (pages.length > 1) await new Promise((r) => setTimeout(r, 180));
        }
      }
      if (usePass && PE && PE.createEncryptedZipBytes) {
        triggerBlobDownload(new Blob([PE.createEncryptedZipBytes(zipEntries, pass)], { type: 'application/zip' }), `${base}_${lastExt}_protected.zip`);
      }
      showToast(pages.length > 1
        ? `Εξήχθησαν ${pages.length} σελίδες (${lastExt.toUpperCase()} · ${dpi} DPI${usePass ? ' · 🔒 ZIP' : ''})`
        : `Εξήχθη: ${base}.${lastExt} (${dpi} DPI${usePass ? ' · 🔒 ZIP' : ''})`);
    } catch (err) {
      console.error('Export error:', err);
      showToast('Σφάλμα εξαγωγής αρχείου.');
    }
  }

  function detectPaperFormat(wMm, hMm) {
    const lo = Math.min(wMm, hMm), hi = Math.max(wMm, hMm);
    const orient = wMm > hMm + 2 ? 'Οριζόντιο' : (hMm > wMm + 2 ? 'Κάθετο' : 'Τετράγωνο');
    for (const [name, pw, ph] of [['A3', 297, 420], ['A4', 210, 297], ['A5', 148, 210], ['A6', 105, 148], ['B5', 176, 250], ['US Letter', 215.9, 279.4]]) {
      if (Math.abs(lo - pw) <= 2.5 && Math.abs(hi - ph) <= 2.5) return `${name} · ${orient}`;
    }
    return `Custom · ${orient}`;
  }

  function openDocInfoModal() {
    if (!state.pdfDoc) return;
    const pInfo = getCurrentPageInfo();
    const wMm = pInfo.trimVis.wMm, hMm = pInfo.trimVis.hMm;
    const pp = state.prepress;
    el.docSpecsGrid.innerHTML = '';
    const specs = [
      ['Trim Σελίδας (mm)', `${wMm.toFixed(1)} × ${hMm.toFixed(1)} mm (${detectPaperFormat(wMm, hMm)})`],
      ['MediaBox & Bleed', `${pInfo.mediaVis.wMm.toFixed(1)} × ${pInfo.mediaVis.hMm.toFixed(1)} mm · Bleed ${pInfo.bleedMm.min.toFixed(1)} mm`],
      ['Σύνολο Εγγράφου', `${state.pageCount} σελ. · ${pp && pp.totalSummary ? pp.totalSummary.totalAreaCm2.toFixed(1) + ' cm²' : '—'} · ${formatBytes(state.pdfBytes.byteLength)}`],
      ['Χρώμα & Profile', pp && pp.scanned ? `${pp.colorModeSummary}${pp.outputIntents.length ? ' · ' + pp.outputIntents[0].display : ''}` : 'Ανάλυση…'],
      ['RGB / Εικόνες', pp && pp.scanned ? `${pp.rgbObjects.length} RGB · ${pp.images.length} εικόνες (${pp.lowDpiAll.length} <300 DPI)` : '—'],
      ['Γραμματοσειρές', pp && pp.scanned ? `${pp.fonts.length} (${pp.unembeddedFonts.length} μη ενσωμ.)` : '—']
    ];
    for (const [k, v] of specs) {
      const box = mkEl('div', 'spec-box');
      box.appendChild(mkEl('span', '', k));
      box.appendChild(mkEl('strong', '', v));
      el.docSpecsGrid.appendChild(box);
    }
    el.inpMetaTitle.value = (state.docMeta && state.docMeta.title) || '';
    el.inpMetaAuthor.value = (state.docMeta && state.docMeta.author) || BRAND_AUTHOR;
    openModal(el.modalDocInfo);
  }

  async function sendPrepressReportToNote(copyOnly) {
    if (!state.pdfDoc) return;
    const txt = (state.prepress && PP)
      ? PP.formatReportText(state.prepress, state.fileName, state.pdfBytes.byteLength)
      : `NillyDoc Pro — ${state.fileName} (${state.pageCount} σελ.)`;
    if (!copyOnly && DESKTOP_MODE && SESSION_TOKEN) {
      try {
        const r = await fetch(`/api/send-note?t=${encodeURIComponent(SESSION_TOKEN)}`, { method: 'POST', body: txt });
        if (r.status === 200) { showToast('↗ Το Prepress Report εστάλη στο NillyNote Pro!'); return; }
      } catch (_) {}
    }
    try { await navigator.clipboard.writeText(txt); showToast('✓ Αντιγράφηκε το Prepress Report στο πρόχειρο'); } catch (_) {}
  }

  // ==========================================================================
  // DESKTOP LOOPBACK BRIDGE
  // ==========================================================================
  async function initDesktopBridge() {
    if (!DESKTOP_MODE || !SESSION_TOKEN) return;
    el.btnSaveAsDesktop.hidden = false;
    const btnRev = $('btnRevealPdf');
    if (btnRev) btnRev.hidden = false;
    fetch(`/api/suite-theme?t=${encodeURIComponent(SESSION_TOKEN)}`).then((r) => r.status === 200 ? r.text() : '').then((th) => {
      if (th === 'light' || th === 'dark') applyTheme(th);
    }).catch(() => {});
    // Load real installed Windows Fonts into #selFontFamily (async, zero startup cost!)
    fetch(`/api/fonts?t=${encodeURIComponent(SESSION_TOKEN)}`).then((r) => r.ok ? r.json() : null).then((fonts) => {
      if (!Array.isArray(fonts) || !fonts.length || !el.selFontFamily) return;
      const existing = new Set(Array.from(el.selFontFamily.options).map((o) => o.value.toLowerCase()));
      const grp = document.createElement('optgroup');
      grp.label = `Γραμματοσειρές Windows (${fonts.length})`;
      let added = 0;
      for (const name of fonts) {
        if (!name || existing.has(name.toLowerCase())) continue;
        const opt = document.createElement('option');
        opt.value = name;
        opt.textContent = name;
        grp.appendChild(opt);
        added++;
      }
      if (added > 0) el.selFontFamily.appendChild(grp);
      state.systemFontsLoaded = true;
    }).catch(() => {});
    setTimeout(() => {
      fetch(`/api/update-info?t=${encodeURIComponent(SESSION_TOKEN)}`).then((r) => r.ok ? r.json() : null).then((d) => {
        if (!d || !d.available || !d.latest) return;
        const themeBtn = document.getElementById('btnThemeToggle');
        if (!themeBtn || !themeBtn.parentNode || document.getElementById('btnSuiteUpdate')) return;
        const b = document.createElement('button');
        b.id = 'btnSuiteUpdate';
        b.className = 'primary-btn';
        b.textContent = `↑ ${d.latest}`;
        b.title = `Νέα έκδοση ${d.latest} διαθέσιμη (έχεις ${d.current}) — Κλικ για αυτόματη SHA-256 ενημέρωση`;
        b.addEventListener('click', () => {
          b.disabled = true; b.textContent = 'Ενημέρωση...';
          fetch(`/api/update-apply?t=${encodeURIComponent(SESSION_TOKEN)}`, { method: 'POST' })
            .then((r) => { if (!r.ok) throw new Error(); b.textContent = 'Επανεκκίνηση...'; })
            .catch(() => { b.disabled = false; b.textContent = `↑ ${d.latest}`; });
        });
        themeBtn.parentNode.insertBefore(b, themeBtn);
      }).catch(() => {});
    }, 2200);
    const ping = () => fetch(`/api/heartbeat?t=${encodeURIComponent(SESSION_TOKEN)}`, { method: 'POST', keepalive: true }).catch(() => {});
    ping(); setInterval(ping, 2500);
    // Send /api/bye ONLY on actual unload (pagehide), NOT beforeunload — so canceling exit never kills the loopback server!
    window.addEventListener('pagehide', () => { try { navigator.sendBeacon(`/api/bye?t=${encodeURIComponent(SESSION_TOKEN)}`); } catch (_) {} });
    try {
      const resp = await fetch(`/api/file?t=${encodeURIComponent(SESSION_TOKEN)}`);
      if (resp.status === 200) {
        const buf = await resp.arrayBuffer();
        const name = decodeURIComponent(resp.headers.get('X-File-Name') || 'document.pdf');
        if (buf.byteLength > 0) await openDesignOrPdfBytes(new Uint8Array(buf), name, { hasDiskPath: true });
      }
    } catch (_) {}
  }

  // ==========================================================================
  // EVENT WIRING
  // ==========================================================================
  function bindEvents() {
    try { applyTheme(localStorage.getItem(LS_THEME) || 'dark'); } catch (_) { applyTheme('dark'); }
    try { const su = localStorage.getItem(LS_UNIT); if (su && ['mm', 'cm', 'pt', 'in'].includes(su)) setUnit(su); } catch (_) {}
    syncColorControlsUI('#000000');

    el.btnThemeToggle.addEventListener('click', () => { closeAllPopovers(); applyTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light'); });

    el.btnToggleThumbs.addEventListener('click', () => {
      if (!state.pdfDoc) return;
      el.thumbRail.hidden = !el.thumbRail.hidden;
      if (state.fitWidth) setTimeout(() => rescaleAllPagesForZoom(computeAutoFitZoom(state.pageBaseW, state.pageBaseH)), 60);
    });
    el.btnCloseThumbs.addEventListener('click', () => { el.thumbRail.hidden = true; });

    // Edit Mode & Prepress Drawer Toggles
    el.btnEditMode.addEventListener('click', () => setEditMode(!state.editMode));
    el.btnExitEdit.addEventListener('click', () => setEditMode(false));

    el.btnTogglePrepress.addEventListener('click', () => {
      if (el.prepressRail.hidden) openPrepressRail();
      else closePrepressRail();
    });
    el.footerPrepressPill.addEventListener('click', () => openPrepressRail());
    el.btnClosePrepress.addEventListener('click', closePrepressRail);
    el.btnPrepressCopy.addEventListener('click', () => sendPrepressReportToNote(true));
    el.btnPrepressNote.addEventListener('click', () => sendPrepressReportToNote(false));

    el.ppTabs.querySelectorAll('.pp-tab').forEach((t) => t.addEventListener('click', () => setPrepressTab(t.dataset.pptab)));
    el.btnOvRgb.addEventListener('click', () => toggleRgbOverlay());
    el.btnOvBoxes.addEventListener('click', () => toggleTrimBleedOverlay());
    el.btnOvDpi.addEventListener('click', () => toggleLowDpiOverlay());
    el.btnOvEyedrop.addEventListener('click', () => toggleEyedropperTool(false));

    el.btnToggleComments.addEventListener('click', () => {
      closeAllPopovers();
      closePrepressRail();
      el.commentsRail.hidden = !el.commentsRail.hidden;
      if (state.fitWidth) setTimeout(() => rescaleAllPagesForZoom(computeAutoFitZoom(state.pageBaseW, state.pageBaseH)), 60);
    });
    el.btnCloseComments.addEventListener('click', () => { el.commentsRail.hidden = true; });

    // Continuous scroll tracker
    let scrollRaf = 0;
    el.deskViewport.addEventListener('scroll', () => {
      if (scrollRaf) return;
      scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; syncCurrentPageFromScroll(); });
    }, { passive: true });

    // Nav, Zoom & Spread
    try {
      const savedVm = localStorage.getItem('nillydoc_viewmode_v1');
      if (savedVm === 'spread' || savedVm === 'single') state.viewMode = savedVm;
      const savedCov = localStorage.getItem('nillydoc_spreadcover_v1');
      if (savedCov === '0' || savedCov === '1') state.spreadCover = savedCov === '1';
    } catch (_) {}
    updateViewModeUI();
    if (el.btnViewSingle) el.btnViewSingle.addEventListener('click', () => { closeAllPopovers(); setViewMode('single'); });
    if (el.btnViewSpread) el.btnViewSpread.addEventListener('click', () => { closeAllPopovers(); setViewMode(state.viewMode === 'spread' ? 'single' : 'spread'); });
    if (el.btnSpreadCover) el.btnSpreadCover.addEventListener('click', () => { closeAllPopovers(); setViewMode('spread', !state.spreadCover); });
    const formatResBadge = (dpi) => {
      const view = state.pageViews[state.currentPage - 1] || { baseW: state.pageBaseW, baseH: state.pageBaseH };
      const scale = Math.min(clamp(dpi / 72, 1.0, 8.34), 8192 / Math.max(view.baseW, view.baseH, 1));
      const pw = Math.round(view.baseW * scale), ph = Math.round(view.baseH * scale);
      const wMm = (view.baseW * (PP ? PP.PT_TO_MM : 0.352778)).toFixed(1);
      const hMm = (view.baseH * (PP ? PP.PT_TO_MM : 0.352778)).toFixed(1);
      return `${pw} × ${ph} px · ${dpi} DPI (${wMm} × ${hMm} mm)`;
    };
    const syncExportOptsUI = () => {
      const isVec = ['pdf', 'ai', 'eps', 'svg'].includes(state.expFmt);
      const isDoc = ['txt', 'rtf', 'report'].includes(state.expFmt);
      const isRaster = !isVec && !isDoc;
      if (el.expVectorOpts) el.expVectorOpts.hidden = !isVec;
      if (el.expRasterOpts) el.expRasterOpts.hidden = !isRaster;
      if (el.expScopeWrap) el.expScopeWrap.hidden = isDoc || state.expFmt === 'pdf' || state.expFmt === 'ai';
      if (el.expQualityRow) el.expQualityRow.hidden = !(state.expFmt === 'jpeg' || state.expFmt === 'webp');
      if (el.expTransWrap) el.expTransWrap.hidden = !(state.expFmt === 'png' || state.expFmt === 'webp');
      if (el.lblExpResMeta) el.lblExpResMeta.textContent = formatResBadge(state.expDpi || 300);
      if (el.expColorRow) {
        el.expColorRow.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.expcs === state.expColorSpace));
      }
    };
    const openExportModal = (presetFmt, presetCs) => {
      if (!state.pdfDoc) return;
      const fmtStr = typeof presetFmt === 'string' && presetFmt ? presetFmt : (state.expFmt || 'png');
      state.expFmt = fmtStr;
      el.expFmtRow.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.fmt === fmtStr));
      if (typeof presetCs === 'string' && presetCs) state.expColorSpace = presetCs;
      if (el.chkExpPassword) el.chkExpPassword.checked = false;
      if (el.inpExpPassword) { el.inpExpPassword.value = ''; el.inpExpPassword.type = 'password'; }
      if (el.expPasswordFields) el.expPasswordFields.hidden = true;
      syncExportOptsUI();
      el.lblExportImgsMeta.textContent = `Σύνολο ${state.pageCount} ${state.pageCount === 1 ? 'σελίδα' : 'σελίδες'} — Vector (PDF, AI, EPS, SVG), Εικόνες (PNG, JPG, WebP, TIFF, BMP), Word, TXT & Prepress Report`;
      openModal(el.modalExportImgs);
    };
    if (el.btnRotRight) el.btnRotRight.addEventListener('click', (e) => { if (state.pdfDoc) handlePageAction(state.currentPage, e.shiftKey ? 'rotL' : 'rot'); });
    if (el.btnMenuRotAll) el.btnMenuRotAll.addEventListener('click', () => { closeAllPopovers(); if (state.pdfDoc) handlePageAction(state.currentPage, 'rotAll'); });
    if (el.btnExportTop) el.btnExportTop.addEventListener('click', () => openExportModal());
    el.btnPrevPage.addEventListener('click', () => stepPage(-1));
    el.btnNextPage.addEventListener('click', () => stepPage(1));
    el.inpPageNum.addEventListener('change', () => goToPage(parseInt(el.inpPageNum.value, 10) || 1, true));
    el.btnZoomOut.addEventListener('click', () => { state.fitWidth = false; rescaleAllPagesForZoom(state.zoom - 0.15); });
    el.btnZoomIn.addEventListener('click', () => { state.fitWidth = false; rescaleAllPagesForZoom(state.zoom + 0.15); });
    el.btnZoomFit.addEventListener('click', () => { state.fitWidth = true; rescaleAllPagesForZoom(computeAutoFitZoom(state.pageBaseW, state.pageBaseH)); });

    let rzTimer = null;
    window.addEventListener('resize', () => {
      if (!state.pdfDoc || !state.fitWidth) return;
      clearTimeout(rzTimer);
      rzTimer = setTimeout(() => rescaleAllPagesForZoom(computeAutoFitZoom(state.pageBaseW, state.pageBaseH)), 120);
    });

    const triggerOpenPdf = () => { el.fileOpenPdf.value = ''; el.fileOpenPdf.click(); };
    const triggerImgsPdf = () => { el.fileImgsToPdf.value = ''; el.fileImgsToPdf.click(); };
    el.btnOpenPdf.addEventListener('click', triggerOpenPdf);
    el.btnEmptyOpenPdf.addEventListener('click', triggerOpenPdf);
    el.btnImgsToPdf.addEventListener('click', () => { if (state.imgQueue.length) openModal(el.modalImgPdf); else triggerImgsPdf(); });
    el.btnEmptyImgsPdf.addEventListener('click', triggerImgsPdf);
    el.btnEmptyBlank.addEventListener('click', createBlankA4Pdf);
    el.btnAddBlankPage.addEventListener('click', addBlankPage);

    // Popover Menus (Tools, Draw Shapes, Color)
    el.btnMoreMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = el.moreMenu.hidden;
      closeAllPopovers();
      el.moreMenu.hidden = !willOpen;
      el.btnMoreMenu.setAttribute('aria-expanded', String(willOpen));
    });
    el.btnDrawMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = el.drawMenu.hidden;
      closeAllPopovers();
      el.drawMenu.hidden = !willOpen;
      el.btnDrawMenu.setAttribute('aria-expanded', String(willOpen));
    });
    el.btnColorPop.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = el.colorPopover.hidden;
      closeAllPopovers();
      el.colorPopover.hidden = !willOpen;
      el.btnColorPop.setAttribute('aria-expanded', String(willOpen));
    });
    el.colorPopover.addEventListener('click', (e) => e.stopPropagation());
    if (el.btnTypoPop && el.typoPopover) {
      el.btnTypoPop.addEventListener('mousedown', (e) => { if (state.inlineEditor) e.preventDefault(); });
      el.btnTypoPop.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = el.typoPopover.hidden;
        closeAllPopovers();
        el.typoPopover.hidden = !willOpen;
        el.btnTypoPop.setAttribute('aria-expanded', String(willOpen));
      });
      el.typoPopover.addEventListener('click', (e) => e.stopPropagation());
      el.typoPopover.addEventListener('mousedown', (e) => {
        if (state.inlineEditor && e.target.tagName !== 'INPUT') e.preventDefault();
      });
    }
    document.addEventListener('click', (e) => {
      const inTypo = el.typoMenuWrap && el.typoMenuWrap.contains(e.target);
      const inMb = el.studioMenuBar && el.studioMenuBar.contains(e.target);
      if (!el.moreMenuWrap.contains(e.target) && !el.drawMenuWrap.contains(e.target) && !el.colorMenuWrap.contains(e.target) && !inTypo && !inMb) {
        closeAllPopovers();
      }
    });

    // Classic Desktop Studio Menu Bar (Αρχείο · Επεξεργασία · Προβολή · Αντικείμενο · Κείμενο · Prepress · Εξαγωγή)
    if (el.studioMenuBar) {
      const mbItems = Array.from(el.studioMenuBar.querySelectorAll('.mb-item'));
      const openMenuItem = (item) => {
        closeAllPopovers();
        item.classList.add('open');
        const tr = item.querySelector('.mb-trigger');
        const dr = item.querySelector('.mb-drop');
        if (tr) tr.setAttribute('aria-expanded', 'true');
        if (dr) dr.hidden = false;
      };
      mbItems.forEach((item) => {
        const tr = item.querySelector('.mb-trigger');
        if (!tr) return;
        tr.addEventListener('click', (e) => {
          e.stopPropagation();
          if (item.classList.contains('open')) closeStudioMenus();
          else openMenuItem(item);
        });
        tr.addEventListener('mouseenter', () => {
          if (el.studioMenuBar.querySelector('.mb-item.open') && !item.classList.contains('open')) {
            openMenuItem(item);
          }
        });
      });
      el.studioMenuBar.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        e.stopPropagation();
        const act = btn.dataset.act;
        closeStudioMenus();
        const needDoc = !['file-new', 'file-open', 'file-imgs-pdf', 'file-exit', 'view-theme'].includes(act);
        if (needDoc && !state.pdfDoc) { showToast('Άνοιξε πρώτα ένα αρχείο (Ctrl+O)'); return; }
        switch (act) {
          case 'file-new': await createBlankA4Pdf({ newTab: true }); break;
          case 'file-open': triggerOpenPdf(); break;
          case 'file-close-tab': await closeTab(); break;
          case 'file-exit':
            if (hasAnyUnsavedDocs()) openUnsavedCloseModal({ kind: 'window' });
            else await forceCloseWindow();
            break;
          case 'file-imgs-pdf': if (state.imgQueue.length) openModal(el.modalImgPdf); else triggerImgsPdf(); break;
          case 'file-save': el.btnSaveOpen.click(); break;
          case 'file-save-as': el.btnSaveOpen.click(); break;
          case 'file-export': openExportModal(); break;
          case 'file-merge': el.fileMergePdf.value = ''; el.fileMergePdf.click(); break;
          case 'file-split': el.btnSplitPdf.click(); break;
          case 'file-print': el.btnMenuPrint.click(); break;
          case 'file-info': openDocInfoModal(); break;
          case 'file-reveal': if (DESKTOP_MODE && SESSION_TOKEN) fetch(`/api/reveal?t=${encodeURIComponent(SESSION_TOKEN)}`, { method: 'POST' }).catch(() => {}); break;

          case 'edit-undo': undo(); break;
          case 'edit-redo': redo(); break;
          case 'edit-cut': cutSelected(); break;
          case 'edit-copy': copySelected(); break;
          case 'edit-paste': pasteClipboard(); break;
          case 'edit-dup': duplicateSelected(); break;
          case 'edit-select-all': selectAllOnPage(); break;
          case 'edit-deselect': clearSelection(); break;
          case 'edit-delete': deleteSelected(); break;
          case 'edit-search': openSearchBar(); break;

          case 'view-zoom-in': state.fitWidth = false; rescaleAllPagesForZoom(state.zoom + 0.15); break;
          case 'view-zoom-out': state.fitWidth = false; rescaleAllPagesForZoom(state.zoom - 0.15); break;
          case 'view-fit': state.fitWidth = true; rescaleAllPagesForZoom(computeAutoFitZoom(state.pageBaseW, state.pageBaseH)); break;
          case 'view-100': state.fitWidth = false; rescaleAllPagesForZoom(1.0); break;
          case 'view-single': setViewMode('single'); break;
          case 'view-spread': setViewMode('spread'); break;
          case 'view-thumbs': el.btnToggleThumbs.click(); break;
          case 'view-layers': toggleLayersRail(); break;
          case 'view-rulers': if (!state.editMode) setEditMode(true); state.showRulers = !state.showRulers; syncRulersUI(); redrawVisibleAnnotations(); break;
          case 'view-clear-guides': state.guides = {}; redrawVisibleAnnotations(); showToast('Καθαρίστηκαν όλοι οι οδηγοί'); break;
          case 'view-trim': toggleTrimBleedOverlay(); break;
          case 'view-theme': applyTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light'); break;

          case 'obj-crop': if (!state.editMode) setEditMode(true); if (!startImageCrop()) setTool('crop'); break;
          case 'obj-resize': if (!state.editMode) setEditMode(true); openResizeObjModal(); break;
          case 'obj-points': if (!state.editMode) setEditMode(true); enterPointEditForSelection(); break;
          case 'obj-group': groupSelected(); break;
          case 'obj-ungroup': ungroupSelected(); break;
          case 'obj-lock': lockSelected(); break;
          case 'obj-unlock-all': unlockAllOnPage(); break;
          case 'obj-to-curves': convertSelectedToCurves(); break;
          case 'obj-combine': await combineSelectedPaths(); break;
          case 'obj-break-apart': await breakApartSelectedPath(); break;
          case 'obj-simplify': await simplifySelectedPath(); break;
          case 'obj-flip-h': flipSelected('h'); break;
          case 'obj-flip-v': flipSelected('v'); break;
          case 'obj-rot-cw': rotateSelectedBy(90); break;
          case 'obj-rot-ccw': rotateSelectedBy(-90); break;
          case 'obj-center-page': centerSelectedOnPage(); break;
          case 'obj-align-left': alignSelectedObjects('left'); break;
          case 'obj-align-centerH': alignSelectedObjects('centerH'); break;
          case 'obj-align-right': alignSelectedObjects('right'); break;
          case 'obj-align-top': alignSelectedObjects('top'); break;
          case 'obj-align-bottom': alignSelectedObjects('bottom'); break;
          case 'obj-dist-h': await distributeSelectedObjects('h'); break;
          case 'obj-dist-v': await distributeSelectedObjects('v'); break;
          case 'obj-match-w': matchSelectedSize('w'); break;
          case 'obj-match-h': matchSelectedSize('h'); break;
          case 'obj-step-repeat': openStepRepeatModal(); break;
          case 'obj-to-front': reorderSelectedLayer('front'); break;
          case 'obj-front': reorderSelectedLayer(1); break;
          case 'obj-back': reorderSelectedLayer(-1); break;
          case 'obj-to-back': reorderSelectedLayer('back'); break;
          case 'obj-swap-fs': if (el.btnDockSwap) el.btnDockSwap.click(); break;
          case 'page-resize': openPageResizeModal(); break;
          case 'page-crop-marks': addPrintCropMarks(); break;
          case 'page-boxes': openPageBoxesModal(); break;
          case 'page-add': addBlankPage(); break;
          case 'page-rot-cw': handlePageAction(state.currentPage, 'rot'); break;
          case 'page-rot-all': handlePageAction(state.currentPage, 'rotAll'); break;

          case 'text-tool': if (!state.editMode) setEditMode(true); setTool('text'); break;
          case 'text-bold': el.btnTextBold.click(); break;
          case 'text-italic': el.btnTextItalic.click(); break;
          case 'text-underline': el.btnTextUnderline?.click(); break;
          case 'text-strike': el.btnTextStrike?.click(); break;
          case 'text-upper': el.btnTextUppercase?.click(); break;
          case 'text-align-left': el.textAlignGroup?.querySelector('[data-text-align="left"]')?.click(); break;
          case 'text-align-center': el.textAlignGroup?.querySelector('[data-text-align="center"]')?.click(); break;
          case 'text-align-right': el.textAlignGroup?.querySelector('[data-text-align="right"]')?.click(); break;
          case 'text-align-justify': el.textAlignGroup?.querySelector('[data-text-align="justify"]')?.click(); break;
          case 'text-inc': el.btnFontInc?.click(); el.btnFontInc?.click(); break;
          case 'text-dec': el.btnFontDec?.click(); el.btnFontDec?.click(); break;
          case 'text-shadow': if (el.chkTextShadow) { el.chkTextShadow.checked = !el.chkTextShadow.checked; el.chkTextShadow.dispatchEvent(new Event('change')); } break;
          case 'text-typo-pop': if (!state.editMode) setEditMode(true); el.btnTypoPop?.click(); break;
          case 'text-reset': el.btnResetTypo?.click(); break;

          case 'pp-open': openPrepressRail('summary'); break;
          case 'pp-rgb': toggleRgbOverlay(true); openPrepressRail('colors'); break;
          case 'pp-dpi': toggleLowDpiOverlay(true); openPrepressRail('images'); break;
          case 'pp-trim': toggleTrimBleedOverlay(); break;
          case 'pp-eyedrop': toggleEyedropperTool(false); break;
          case 'pp-measure': setTool('measure', true); break;
          case 'pp-watermark': el.btnWatermarkOpen.click(); break;
          case 'pp-pagenums': el.btnPageNumsOpen.click(); break;
          case 'pp-notes': el.btnToggleComments.click(); break;
          case 'pp-send-note': sendPrepressReportToNote(false); break;

          case 'exp-studio': openExportModal(); break;
          case 'exp-pdf-cmyk': await exportPagesToImages('all', 'pdf', 300, 'cmyk'); break;
          case 'exp-ai-cmyk': await exportPagesToImages('all', 'ai', 300, 'cmyk'); break;
          case 'exp-eps-cmyk': await exportPagesToImages('current', 'eps', 300, 'cmyk'); break;
          case 'exp-svg': await exportPagesToImages('current', 'svg', 300, 'original'); break;
          case 'exp-png': await exportPagesToImages('current', 'png', 300); break;
          case 'exp-jpg': await exportPagesToImages('current', 'jpeg', 300); break;
          case 'exp-tiff': await exportPagesToImages('current', 'tiff', 300); break;
          case 'exp-rtf': await exportPagesToImages('all', 'rtf', 300); break;
          case 'exp-txt': await exportPagesToImages('all', 'txt', 300); break;
          case 'exp-report': await exportPagesToImages('all', 'report', 300); break;
        }
      });
    }

    // Tools Menu Items (safely guarded for minimal Ariakit menus)
    if (el.btnMenuPrepress) el.btnMenuPrepress.addEventListener('click', () => { closeAllPopovers(); openPrepressRail('summary'); });
    if (el.btnMenuFindRgb) el.btnMenuFindRgb.addEventListener('click', () => { closeAllPopovers(); toggleRgbOverlay(true); openPrepressRail('colors'); });
    if (el.btnMenuGuides) el.btnMenuGuides.addEventListener('click', () => { closeAllPopovers(); toggleTrimBleedOverlay(); });
    if (el.btnMenuMeasure) el.btnMenuMeasure.addEventListener('click', () => { closeAllPopovers(); setTool('measure', true); });
    if (el.btnMenuEyedrop) el.btnMenuEyedrop.addEventListener('click', () => { closeAllPopovers(); toggleEyedropperTool(false); });
    if (el.btnMenuPageBoxes) el.btnMenuPageBoxes.addEventListener('click', () => { closeAllPopovers(); openPageBoxesModal(); });
    if (el.btnMenuOpenPdf) el.btnMenuOpenPdf.addEventListener('click', () => { closeAllPopovers(); triggerOpenPdf(); });
    if (el.btnMenuImgsToPdf) el.btnMenuImgsToPdf.addEventListener('click', () => { closeAllPopovers(); if (state.imgQueue.length) openModal(el.modalImgPdf); else triggerImgsPdf(); });
    if (el.btnMergePdf) el.btnMergePdf.addEventListener('click', () => { closeAllPopovers(); el.fileMergePdf.value = ''; el.fileMergePdf.click(); });
    if (el.btnSplitPdf) el.btnSplitPdf.addEventListener('click', () => {
      closeAllPopovers(); closeModal(el.modalExportImgs); if (!state.pdfDoc) return;
      el.lblSplitMeta.textContent = `Έγγραφο ${state.pageCount} σελίδων — γράψε ποιες θες να εξάγεις`;
      el.inpSplitRange.value = state.pageCount > 1 ? `1-${state.pageCount}` : '1';
      openModal(el.modalSplit);
    });
    if (el.btnWatermarkOpen) el.btnWatermarkOpen.addEventListener('click', () => {
      closeAllPopovers(); if (!state.pdfDoc) return;
      if (state.watermark) { el.inpWmText.value = state.watermark.text; el.rngWmOpacity.value = String(state.watermark.opacity); el.lblWmOpacity.textContent = state.watermark.opacity + '%'; }
      openModal(el.modalWatermark);
    });
    if (el.btnPageNumsOpen) el.btnPageNumsOpen.addEventListener('click', () => { closeAllPopovers(); if (state.pdfDoc) openModal(el.modalPageNums); });
    if (el.btnExportImgsOpen) el.btnExportImgsOpen.addEventListener('click', () => {
      closeAllPopovers();
      openExportModal();
    });
    el.btnMenuPrint.addEventListener('click', async () => {
      closeAllPopovers();
      for (let p = 1; p <= state.pageCount; p++) await ensurePageRendered(p);
      window.print();
    });
    el.btnDocInfoOpen.addEventListener('click', () => { closeAllPopovers(); openDocInfoModal(); });
    const btnRevPdf = $('btnRevealPdf');
    if (btnRevPdf) btnRevPdf.addEventListener('click', () => {
      closeAllPopovers();
      if (DESKTOP_MODE && SESSION_TOKEN) fetch(`/api/reveal?t=${encodeURIComponent(SESSION_TOKEN)}`, { method: 'POST' }).catch(() => {});
    });
    const btnSendNote = $('btnSendSpecsNote');
    if (btnSendNote) btnSendNote.addEventListener('click', () => sendPrepressReportToNote(false));

    const mMerge = $('btnMobileMerge'), mSplit = $('btnMobileSplit');
    if (mMerge) mMerge.addEventListener('click', () => { el.thumbRail.hidden = true; el.btnMergePdf.click(); });
    if (mSplit) mSplit.addEventListener('click', () => { el.thumbRail.hidden = true; el.btnSplitPdf.click(); });
    el.btnConfirmSplit.addEventListener('click', splitAndDownload);

    // Left Vertical Tool Dock + Top Strip Tool Buttons & Shapes Flyout
    document.querySelectorAll('#leftToolDock .tool-btn[data-tool], #toolStrip .tool-btn[data-tool]').forEach((b) => {
      b.addEventListener('click', () => { closeAllPopovers(); setTool(b.dataset.tool); });
    });
    el.drawMenu.querySelectorAll('[data-subtool]').forEach((b) => b.addEventListener('click', () => {
      closeAllPopovers();
      const st = b.dataset.subtool;
      if (st === 'eyedrop') toggleEyedropperTool(false);
      else setTool(st);
    }));

    // Pro Color Popover & Contextual Brush / Typography Controls
    const setColorAll = (hex) => {
      const inkMode = isInkOrStrokeToolOrSel();
      if (inkMode) {
        state.color = hex;
        state.strokeColor = hex;
        state.fillColor = hex;
        syncColorControlsUI(hex, true);
        syncSwatchDockUI();
        syncContextualPropBar();
        applyStyleToSelection({ color: state.color, inkColor: state.color });
        return;
      }
      syncColorControlsUI(hex);
      if (state.inlineEditor) { state.inlineEditor.color = state.color; state.inlineEditor.el.style.color = state.color; }
      applyStyleToSelection({ color: state.color });
    };
    const setBrushWidthPt = (nextW) => {
      const w = clamp(Math.round((Number(nextW) || 1.6) * 10) / 10, 0.3, 24);
      state.brushWidthPt = w;
      state.strokePt = w;
      syncContextualPropBar();
      applyStyleToSelection({ brushWidthPt: w });
    };
    if (el.brushQuickInks) {
      el.brushQuickInks.querySelectorAll('.ink-dot').forEach((dot) => dot.addEventListener('click', () => {
        const hex = dot.dataset.bcolor || dot.dataset.color || '#000000';
        state.color = hex;
        state.strokeColor = hex;
        state.fillColor = hex;
        syncColorControlsUI(hex, true);
        syncSwatchDockUI();
        syncContextualPropBar();
        applyStyleToSelection({ inkColor: hex });
      }));
    }
    if (el.btnBrushDec) el.btnBrushDec.addEventListener('click', () => {
      const cur = parseFloat(el.inpBrushPt?.value) || state.brushWidthPt;
      setBrushWidthPt(cur - (cur > 4 ? 0.5 : (cur > 1.2 ? 0.2 : 0.1)));
    });
    if (el.btnBrushInc) el.btnBrushInc.addEventListener('click', () => {
      const cur = parseFloat(el.inpBrushPt?.value) || state.brushWidthPt;
      setBrushWidthPt(cur + (cur >= 4 ? 0.5 : (cur >= 1.2 ? 0.2 : 0.1)));
    });
    if (el.inpBrushPt) {
      el.inpBrushPt.addEventListener('input', () => {
        const v = parseFloat(el.inpBrushPt.value);
        if (v >= 0.3 && v <= 24) { state.brushWidthPt = v; state.strokePt = v; if (el.rngBrushPt) el.rngBrushPt.value = String(clamp(v, 0.3, 16)); applyStyleToSelection({ brushWidthPt: v }); }
      });
      el.inpBrushPt.addEventListener('change', () => setBrushWidthPt(parseFloat(el.inpBrushPt.value) || 1.6));
    }
    if (el.rngBrushPt) el.rngBrushPt.addEventListener('input', () => setBrushWidthPt(parseFloat(el.rngBrushPt.value) || 1.6));
    if (el.rngBrushSmooth) el.rngBrushSmooth.addEventListener('input', () => {
      const pct = clamp(parseInt(el.rngBrushSmooth.value, 10) || 0, 0, 100);
      state.brushSmooth = pct / 100;
      if (el.lblBrushSmooth) el.lblBrushSmooth.textContent = pct + '%';
      applyStyleToSelection({ brushSmooth: state.brushSmooth });
    });
    if (el.brushModeGroup) {
      el.brushModeGroup.querySelectorAll('[data-bmode]').forEach((b) => b.addEventListener('click', () => {
        state.brushTapered = b.dataset.bmode === 'taper';
        syncContextualPropBar();
        applyStyleToSelection({ brushTapered: state.brushTapered });
      }));
    }
    if (el.btnQuickSignModal) el.btnQuickSignModal.addEventListener('click', () => openSignModal());
    el.inkPalette.querySelectorAll('.ink-dot').forEach((dot) => dot.addEventListener('click', () => setColorAll(dot.dataset.color)));
    el.inpCustomColor.addEventListener('input', () => setColorAll(el.inpCustomColor.value));
    el.inpHexColor.addEventListener('change', () => {
      const v = el.inpHexColor.value.trim();
      const hex = v.startsWith('#') ? v : '#' + v;
      if (/^#[0-9a-f]{6}$/i.test(hex)) setColorAll(hex);
    });
    el.btnPick100K.addEventListener('click', () => { setColorAll('#000000'); showToast('100% K Καθαρό Μαύρο (C0 M0 Y0 K100)'); });
    el.btnSampleColor.addEventListener('click', () => { closeAllPopovers(); toggleEyedropperTool(true); });
    el.rngObjOpacity.addEventListener('input', () => {
      state.objOpacity = parseInt(el.rngObjOpacity.value, 10) || 100;
      el.lblObjOpacity.textContent = state.objOpacity + '%';
      applyStyleToSelection({ opacity: state.objOpacity });
    });
    el.rngObjStroke.addEventListener('input', () => {
      const v = clamp(parseFloat(el.rngObjStroke.value) || 1.6, 0.3, 24);
      state.strokePt = v;
      if (isInkOrStrokeToolOrSel()) state.brushWidthPt = v;
      el.lblObjStroke.textContent = v.toFixed(1) + ' pt';
      syncContextualPropBar();
      applyStyleToSelection({ stroke: v, brushWidthPt: isInkOrStrokeToolOrSel() ? v : undefined });
    });
    el.chkShapeFill.addEventListener('change', () => {
      state.shapeFill = !!el.chkShapeFill.checked;
      applyStyleToSelection({ filled: state.shapeFill });
    });
    if (el.strokeDashRow) {
      el.strokeDashRow.querySelectorAll('[data-dash]').forEach((b) => b.addEventListener('click', () => {
        state.strokeDash = b.dataset.dash || 'solid';
        el.strokeDashRow.querySelectorAll('[data-dash]').forEach((x) => x.classList.toggle('active', x === b));
        applyStyleToSelection({ strokeDash: state.strokeDash });
      }));
    }
    if (el.rngCornerRadius) {
      el.rngCornerRadius.addEventListener('input', () => {
        const pct = clamp(parseInt(el.rngCornerRadius.value, 10) || 0, 0, 45);
        state.cornerRadius = pct / 100;
        if (el.lblCornerRadius) el.lblCornerRadius.textContent = pct + '%';
        applyStyleToSelection({ cornerRadius: state.cornerRadius });
      });
    }
    if (el.chkObjShadow) {
      el.chkObjShadow.addEventListener('change', () => {
        state.objShadow = !!el.chkObjShadow.checked;
        applyStyleToSelection({ objShadow: state.objShadow });
      });
    }
    if (el.chkObjMultiply) {
      el.chkObjMultiply.addEventListener('change', () => {
        state.objMultiply = !!el.chkObjMultiply.checked;
        applyStyleToSelection({ blendMode: state.objMultiply ? 'multiply' : 'normal' });
      });
    }
    if (el.btnToggleLayers) el.btnToggleLayers.addEventListener('click', () => toggleLayersRail());
    if (el.btnCloseLayers) el.btnCloseLayers.addEventListener('click', () => toggleLayersRail(false));
    if (el.btnLayersUnlockAll) el.btnLayersUnlockAll.addEventListener('click', () => unlockAllOnPage());
    el.selFontFamily.addEventListener('change', () => {
      state.fontFamily = el.selFontFamily.value || 'sans';
      applyStyleToSelection({ font: state.fontFamily });
      if (state.inlineEditor && state.inlineEditor.el) state.inlineEditor.el.focus();
    });

    // Numeric Font Size Stepper (− [14] + pt) — updates BOTH selected text AND live inline editor!
    const applyFontSizePt = (nextPt) => {
      const clamped = clamp(Math.round((Number(nextPt) || 14) * 10) / 10, 4, 300);
      state.strokeSize = clamped;
      if (el.inpFontSize) el.inpFontSize.value = String(Math.round(clamped));
      applyStyleToSelection({ size: clamped });
    };
    const keepInlineFocus = (btn) => { if (btn) btn.addEventListener('mousedown', (e) => { if (state.inlineEditor) e.preventDefault(); }); };
    keepInlineFocus(el.btnFontDec);
    keepInlineFocus(el.btnFontInc);
    keepInlineFocus(el.btnTextBold);
    keepInlineFocus(el.btnTextItalic);
    keepInlineFocus(el.btnTextUnderline);
    keepInlineFocus(el.btnTextStrike);
    keepInlineFocus(el.btnTextUppercase);
    keepInlineFocus(el.btnTextBg);
    keepInlineFocus(el.btnTextStrokeNone);
    keepInlineFocus(el.btnResetTypo);
    if (el.textAlignGroup) el.textAlignGroup.querySelectorAll('[data-text-align]').forEach(keepInlineFocus);

    if (el.btnFontDec) el.btnFontDec.addEventListener('click', () => {
      const cur = state.inlineEditor ? state.inlineEditor.size : (parseFloat(el.inpFontSize.value) || state.strokeSize);
      applyFontSizePt(cur - (cur > 24 ? 2 : 1));
    });
    if (el.btnFontInc) el.btnFontInc.addEventListener('click', () => {
      const cur = state.inlineEditor ? state.inlineEditor.size : (parseFloat(el.inpFontSize.value) || state.strokeSize);
      applyFontSizePt(cur + (cur >= 24 ? 2 : 1));
    });
    if (el.inpFontSize) {
      el.inpFontSize.addEventListener('input', () => {
        const v = parseFloat(el.inpFontSize.value);
        if (v >= 4 && v <= 300) { state.strokeSize = v; applyStyleToSelection({ size: v }); }
      });
      el.inpFontSize.addEventListener('change', () => applyFontSizePt(parseFloat(el.inpFontSize.value) || 14));
      el.inpFontSize.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); applyFontSizePt(parseFloat(el.inpFontSize.value) || 14); el.inpFontSize.blur(); }
      });
    }

    el.btnTextBold.addEventListener('click', () => {
      state.textBold = !state.textBold;
      el.btnTextBold.classList.toggle('active', state.textBold);
      applyStyleToSelection({ bold: state.textBold });
    });
    el.btnTextItalic.addEventListener('click', () => {
      state.textItalic = !state.textItalic;
      el.btnTextItalic.classList.toggle('active', state.textItalic);
      applyStyleToSelection({ italic: state.textItalic });
    });
    if (el.btnTextUnderline) el.btnTextUnderline.addEventListener('click', () => {
      state.textUnderline = !state.textUnderline;
      el.btnTextUnderline.classList.toggle('active', state.textUnderline);
      applyStyleToSelection({ underline: state.textUnderline });
    });
    if (el.btnTextStrike) el.btnTextStrike.addEventListener('click', () => {
      state.textStrike = !state.textStrike;
      el.btnTextStrike.classList.toggle('active', state.textStrike);
      applyStyleToSelection({ strike: state.textStrike });
    });
    if (el.btnTextUppercase) el.btnTextUppercase.addEventListener('click', () => {
      state.textUppercase = !state.textUppercase;
      el.btnTextUppercase.classList.toggle('active', state.textUppercase);
      applyStyleToSelection({ uppercase: state.textUppercase });
    });
    if (el.textAlignGroup) {
      el.textAlignGroup.querySelectorAll('[data-text-align]').forEach((b) => {
        b.addEventListener('click', () => {
          state.textAlign = b.dataset.textAlign || 'left';
          syncTypographyToolbarUI();
          applyStyleToSelection({ align: state.textAlign });
        });
      });
    }
    if (el.rngLineHeight) {
      el.rngLineHeight.addEventListener('input', () => {
        state.textLineHeight = clamp(parseFloat(el.rngLineHeight.value) || 1.24, 0.8, 3.0);
        if (el.lblLineHeight) el.lblLineHeight.textContent = state.textLineHeight.toFixed(2);
        syncTypographyToolbarUI();
        applyStyleToSelection({ lineHeight: state.textLineHeight });
      });
    }
    if (el.rngLetterSpacing) {
      el.rngLetterSpacing.addEventListener('input', () => {
        state.textLetterSpacing = clamp(parseFloat(el.rngLetterSpacing.value) || 0, -0.08, 0.6);
        if (el.lblLetterSpacing) el.lblLetterSpacing.textContent = String(Math.round(state.textLetterSpacing * 1000));
        syncTypographyToolbarUI();
        applyStyleToSelection({ letterSpacing: state.textLetterSpacing });
      });
    }
    if (el.rngTextStrokePt) {
      el.rngTextStrokePt.addEventListener('input', () => {
        state.textStrokePt = clamp(parseFloat(el.rngTextStrokePt.value) || 0, 0, 10);
        if (state.textStrokePt > 0 && !state.textStrokeColor) {
          state.textStrokeColor = (el.inpTextStrokeColor && el.inpTextStrokeColor.value) || '#FC961F';
        }
        syncTypographyToolbarUI();
        applyStyleToSelection({ textStrokeColor: state.textStrokePt > 0 ? state.textStrokeColor : null, textStrokePt: state.textStrokePt });
      });
    }
    if (el.inpTextStrokeColor) {
      el.inpTextStrokeColor.addEventListener('input', () => {
        state.textStrokeColor = el.inpTextStrokeColor.value;
        if (state.textStrokePt <= 0) state.textStrokePt = 1.5;
        syncTypographyToolbarUI();
        applyStyleToSelection({ textStrokeColor: state.textStrokeColor, textStrokePt: state.textStrokePt });
      });
    }
    if (el.btnTextStrokeNone) {
      el.btnTextStrokeNone.addEventListener('click', () => {
        state.textStrokeColor = null;
        state.textStrokePt = 0;
        syncTypographyToolbarUI();
        applyStyleToSelection({ textStrokeColor: null, textStrokePt: 0 });
      });
    }
    if (el.chkTextShadow) {
      el.chkTextShadow.addEventListener('change', () => {
        state.textShadow = !!el.chkTextShadow.checked;
        syncTypographyToolbarUI();
        applyStyleToSelection({ shadow: state.textShadow });
      });
    }
    if (el.btnResetTypo) {
      el.btnResetTypo.addEventListener('click', () => {
        state.textUnderline = false;
        state.textStrike = false;
        state.textUppercase = false;
        state.textAlign = 'left';
        state.textLineHeight = 1.24;
        state.textLetterSpacing = 0;
        state.textShadow = false;
        state.textStrokeColor = null;
        state.textStrokePt = 0;
        syncTypographyToolbarUI();
        applyStyleToSelection({
          underline: false, strike: false, uppercase: false, align: 'left',
          lineHeight: 1.24, letterSpacing: 0, shadow: false, textStrokeColor: null, textStrokePt: 0
        });
      });
    }
    el.btnTextBg.addEventListener('click', () => {
      state.textBg = !state.textBg;
      el.btnTextBg.classList.toggle('active', state.textBg);
      applyStyleToSelection({ bg: state.textBg ? '#FFFFFF' : null });
    });

    // Contextual Object Micro-Actions & Right-Click Menu!
    if (el.btnLockAspect) {
      el.btnLockAspect.addEventListener('click', () => {
        state.lockAspect = !state.lockAspect;
        el.btnLockAspect.classList.toggle('active', state.lockAspect);
        el.btnLockAspect.setAttribute('aria-pressed', String(state.lockAspect));
        showToast(state.lockAspect ? 'Κλείδωμα αναλογιών W/H: Ενεργό' : 'Ελεύθερη αλλαγή W/H', 1400);
      });
    }
    if (el.btnCropSelectedImg) el.btnCropSelectedImg.addEventListener('click', () => startImageCrop());
    if (el.btnResizeSelected) el.btnResizeSelected.addEventListener('click', () => openResizeObjModal());
    if (el.btnEditObjPoints) el.btnEditObjPoints.addEventListener('click', enterPointEditForSelection);
    if (el.btnReplacePdfImg) el.btnReplacePdfImg.addEventListener('click', triggerReplaceSelectedImage);
    if (el.btnFlipObjH) el.btnFlipObjH.addEventListener('click', () => flipSelectedNativeImage('h'));
    if (el.btnFlipObjV) el.btnFlipObjV.addEventListener('click', () => flipSelectedNativeImage('v'));

    // Floating Image Crop Bar
    if (el.cropRatioGroup) {
      el.cropRatioGroup.querySelectorAll('[data-cropratio]').forEach((b) => b.addEventListener('click', () => setCropRatio(b.dataset.cropratio)));
    }
    if (el.cropShapeGroup) {
      el.cropShapeGroup.querySelectorAll('[data-cropshape]').forEach((b) => b.addEventListener('click', () => setCropShape(b.dataset.cropshape)));
    }
    if (el.btnCropReset) el.btnCropReset.addEventListener('click', () => resetImageCrop());
    if (el.btnCropCancel) el.btnCropCancel.addEventListener('click', () => cancelImageCrop());
    if (el.btnCropApply) el.btnCropApply.addEventListener('click', () => applyImageCrop());

    // Modal 12: Precision Resize / Scale Studio
    if (el.resizeModeRow) {
      el.resizeModeRow.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
        state.resizeMode = b.dataset.rmode || 'dim';
        el.resizeModeRow.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b));
        if (el.resizeDimPane) el.resizeDimPane.hidden = state.resizeMode !== 'dim';
        if (el.resizePctPane) el.resizePctPane.hidden = state.resizeMode !== 'pct';
        if (el.resizePxPane) el.resizePxPane.hidden = state.resizeMode !== 'px';
      }));
    }
    const syncResizeModalLocks = () => {
      [el.btnResizeModalLock, el.btnResizePctLock, el.btnResizePxLock].forEach((b) => { if (b) b.classList.toggle('active', state.resizeModalLock); });
    };
    [el.btnResizeModalLock, el.btnResizePctLock, el.btnResizePxLock].forEach((b) => {
      if (b) b.addEventListener('click', () => { state.resizeModalLock = !state.resizeModalLock; syncResizeModalLocks(); });
    });
    if (el.inpResizeW) el.inpResizeW.addEventListener('input', () => {
      const s = state._resizeSnap;
      if (state.resizeModalLock && s && s.wPt > 0.1) {
        const w = parseFloat(el.inpResizeW.value) || 0;
        if (w > 0) el.inpResizeH.value = (w * (s.hPt / s.wPt)).toFixed(1);
      }
    });
    if (el.inpResizeH) el.inpResizeH.addEventListener('input', () => {
      const s = state._resizeSnap;
      if (state.resizeModalLock && s && s.hPt > 0.1) {
        const h = parseFloat(el.inpResizeH.value) || 0;
        if (h > 0) el.inpResizeW.value = (h * (s.wPt / s.hPt)).toFixed(1);
      }
    });
    if (el.inpResizePctX) el.inpResizePctX.addEventListener('input', () => { if (state.resizeModalLock && el.inpResizePctY) el.inpResizePctY.value = el.inpResizePctX.value; });
    if (el.inpResizePctY) el.inpResizePctY.addEventListener('input', () => { if (state.resizeModalLock && el.inpResizePctX) el.inpResizePctX.value = el.inpResizePctY.value; });
    if (el.modalResizeObj) {
      el.modalResizeObj.querySelectorAll('[data-pctpreset]').forEach((b) => b.addEventListener('click', () => {
        if (el.inpResizePctX) el.inpResizePctX.value = b.dataset.pctpreset;
        if (el.inpResizePctY) el.inpResizePctY.value = b.dataset.pctpreset;
      }));
    }
    const updatePxDpiLabel = () => {
      const s = state._resizeSnap;
      if (!s || !el.lblResizeDpiInfo) return;
      const pw = parseInt(el.inpResizePxW.value, 10) || s.pxW;
      const ph = parseInt(el.inpResizePxH.value, 10) || s.pxH;
      const dpi = Math.round(Math.min(pw / Math.max(0.05, s.wPt / 72), ph / Math.max(0.05, s.hPt / 72)));
      el.lblResizeDpiInfo.textContent = `Νέα ανάλυση: ${pw}×${ph} px (≈ ${dpi} DPI εκτύπωσης)`;
    };
    if (el.inpResizePxW) el.inpResizePxW.addEventListener('input', () => {
      const s = state._resizeSnap;
      if (state.resizeModalLock && s && s.pxW > 0) {
        const pw = parseInt(el.inpResizePxW.value, 10) || 0;
        if (pw > 0 && el.inpResizePxH) el.inpResizePxH.value = String(Math.max(8, Math.round(pw * (s.pxH / s.pxW))));
      }
      updatePxDpiLabel();
    });
    if (el.inpResizePxH) el.inpResizePxH.addEventListener('input', () => {
      const s = state._resizeSnap;
      if (state.resizeModalLock && s && s.pxH > 0) {
        const ph = parseInt(el.inpResizePxH.value, 10) || 0;
        if (ph > 0 && el.inpResizePxW) el.inpResizePxW.value = String(Math.max(8, Math.round(ph * (s.pxW / s.pxH))));
      }
      updatePxDpiLabel();
    });
    if (el.resizeAnchorGrid) {
      el.resizeAnchorGrid.querySelectorAll('[data-anchor]').forEach((b) => b.addEventListener('click', () => {
        state.resizeAnchor = b.dataset.anchor || 'c';
        el.resizeAnchorGrid.querySelectorAll('[data-anchor]').forEach((x) => x.classList.toggle('active', x === b));
      }));
    }
    if (el.btnApplyResizeObj) el.btnApplyResizeObj.addEventListener('click', applyResizeObjModal);

    // Modal 13: CorelDRAW Step & Repeat Grid
    [el.inpSrCols, el.inpSrRows, el.inpSrGapX, el.inpSrGapY].forEach((inp) => {
      if (inp) inp.addEventListener('input', updateStepRepeatPreview);
    });
    if (el.btnApplyStepRepeat) el.btnApplyStepRepeat.addEventListener('click', applyStepRepeat);

    // Modal 14: Page / Artboard Resize & Crop
    if (el.btnSwapPageWH) el.btnSwapPageWH.addEventListener('click', () => {
      const w = el.inpPageWmm.value;
      el.inpPageWmm.value = el.inpPageHmm.value;
      el.inpPageHmm.value = w;
    });
    if (el.pageResizeScopeRow) {
      el.pageResizeScopeRow.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
        state.pageResizeScope = b.dataset.prscope || 'current';
        el.pageResizeScopeRow.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b));
      }));
    }
    if (el.btnApplyPageResize) el.btnApplyPageResize.addEventListener('click', applyPageResize);
    if (el.btnCropPageToSel) el.btnCropPageToSel.addEventListener('click', cropPageToSelection);

    if (el.objContextMenu) {
      el.objContextMenu.addEventListener('click', (e) => {
        const item = e.target.closest('[data-ctx]');
        if (!item) return;
        const act = item.dataset.ctx;
        el.objContextMenu.hidden = true;
        if (act === 'cut') cutSelected();
        else if (act === 'copy') copySelected();
        else if (act === 'paste') pasteClipboard(state.contextTarget ? state.contextTarget.normPt : null);
        else if (act === 'duplicate') duplicateSelected();
        else if (act === 'crop-img') startImageCrop();
        else if (act === 'resize-obj') openResizeObjModal();
        else if (act === 'edit-text') {
          const sel = getSelectedAnnos();
          if (sel.length === 1 && sel[0].type === 'text') {
            const a = sel[0];
            openInlineEditor({
              pageIdx: state.selectedPageIdx, existingId: a.id, initialText: a.text, x: a.x, y: a.y,
              size: a.size, color: a.color, bold: a.bold, italic: a.italic,
              underline: a.underline, strike: a.strike, uppercase: a.uppercase,
              align: a.align, lineHeight: a.lineHeight, letterSpacing: a.letterSpacing,
              shadow: a.shadow, textStrokeColor: a.textStrokeColor, textStrokePt: a.textStrokePt,
              boxW: a.boxW, font: a.font, bg: a.bg, coverBox: a.coverBox, rot: a.rot || 0
            });
          }
        } else if (act === 'edit-points') enterPointEditForSelection();
        else if (act === 'replace-img') triggerReplaceSelectedImage();
        else if (act === 'to-curves') convertSelectedToCurves();
        else if (act === 'combine') combineSelectedPaths();
        else if (act === 'break-apart') breakApartSelectedPath();
        else if (act === 'group') groupSelected();
        else if (act === 'ungroup') ungroupSelected();
        else if (act === 'lock') lockSelected();
        else if (act === 'unlock-all') unlockAllOnPage();
        else if (act === 'step-repeat') openStepRepeatModal();
        else if (act === 'flip-h') flipSelected('h');
        else if (act === 'flip-v') flipSelected('v');
        else if (act === 'rot-cw') rotateSelectedBy(90);
        else if (act === 'rot-ccw') rotateSelectedBy(-90);
        else if (act === 'center-page') centerSelectedOnPage();
        else if (act === 'to-front') reorderSelectedLayer('front');
        else if (act === 'front') reorderSelectedLayer(1);
        else if (act === 'back') reorderSelectedLayer(-1);
        else if (act === 'to-back') reorderSelectedLayer('back');
        else if (act === 'swap-fs') { if (el.btnDockSwap) el.btnDockSwap.click(); }
        else if (act === 'select-all') selectAllOnPage();
        else if (act === 'undo') undo();
        else if (act === 'redo') redo();
        else if (act === 'export') openExportModal();
        else if (act === 'delete') deleteSelected();
      });
    }

    el.btnUndo.addEventListener('click', undo);
    el.btnRedo.addEventListener('click', redo);
    el.btnEditPageBoxes.addEventListener('click', openPageBoxesModal);
    el.lblDimPage.addEventListener('click', openPageResizeModal);

    // Live Numeric Dimensions & Transform Inputs (passing changed field for Aspect Ratio Lock!)
    [
      [el.inpSelX, 'x'], [el.inpSelY, 'y'], [el.inpSelW, 'w'], [el.inpSelH, 'h'], [el.inpSelRot, 'rot']
    ].forEach(([inp, field]) => {
      inp.addEventListener('change', () => applyNumericTransformFromInputs(field));
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyNumericTransformFromInputs(field); inp.blur(); } });
    });
    el.btnDupSelected.addEventListener('click', duplicateSelected);
    el.btnLayerFront.addEventListener('click', () => reorderSelectedLayer(1));
    el.btnLayerBack.addEventListener('click', () => reorderSelectedLayer(-1));
    el.btnDelSelected.addEventListener('click', deleteSelected);
    el.unitSwitch.querySelectorAll('.unit-btn').forEach((b) => b.addEventListener('click', () => setUnit(b.dataset.unit)));

    // Page Boxes Modal
    el.boxScopeRow.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
      state.boxScope = b.dataset.bscope;
      el.boxScopeRow.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b));
    }));
    el.modalPageBoxes.querySelectorAll('[data-bleedpreset]').forEach((b) => b.addEventListener('click', () => {
      el.inpBleedMm.value = b.dataset.bleedpreset;
    }));
    el.btnApplyPageBoxes.addEventListener('click', applyPageBoxes);

    // File Inputs, Bulletproof Delegated Tab Switching & Drag/Drop (2, 3+ files in Tabs!)
    if (el.docTabsList) {
      el.docTabsList.addEventListener('click', (e) => {
        const closeBtn = e.target && e.target.closest ? e.target.closest('.doc-tab-close') : null;
        const tabEl = e.target && e.target.closest ? e.target.closest('.doc-tab[data-tab-id]') : null;
        if (!tabEl) return;
        const tid = tabEl.dataset.tabId;
        if (closeBtn) {
          e.stopPropagation();
          closeTab(tid);
          return;
        }
        switchToTab(tid);
      });
      el.docTabsList.addEventListener('auxclick', (e) => {
        if (e.button !== 1) return;
        const tabEl = e.target && e.target.closest ? e.target.closest('.doc-tab[data-tab-id]') : null;
        if (!tabEl) return;
        e.preventDefault();
        closeTab(tabEl.dataset.tabId);
      });
    }
    if (el.btnTabOpenFile) el.btnTabOpenFile.addEventListener('click', triggerOpenPdf);
    if (el.btnTabNewBlank) el.btnTabNewBlank.addEventListener('click', () => createBlankA4Pdf({ newTab: true }));
    el.fileOpenPdf.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length) await openFilesInTabs(files);
    });
    el.fileMergePdf.addEventListener('change', (e) => mergePdfFiles(Array.from(e.target.files || [])));
    el.fileImgsToPdf.addEventListener('change', (e) => enqueueImagesForPdf(e.target.files));
    el.fileInsertImg.addEventListener('change', (e) => {
      const f = e.target.files[0]; if (!f) { setTool('select', true); return; }
      const r = new FileReader(); r.onload = () => { state.pendingImgSrc = r.result; placeImageOverlay(r.result, 'image', 0.5, 0.45, 0.32, state.currentPage - 1); };
      r.readAsDataURL(f);
    });
    if (el.fileReplaceImg) {
      el.fileReplaceImg.addEventListener('change', (e) => {
        const f = e.target.files[0];
        const target = state.pendingReplaceNativeImg;
        state.pendingReplaceNativeImg = null;
        if (!f || !target) return;
        const r = new FileReader();
        r.onload = async () => {
          try {
            const img = await loadImageAsync(r.result);
            state.imgCache.set(r.result, img);
            pushUndo(target.pageIdx);
            if (target.source === 'anno') {
              const a = getPageAnnos(target.pageIdx).find((x) => x.id === target.id);
              if (a) a.src = r.result;
              drawAnnotationsForPage(target.pageIdx);
            } else if (target.source === 'native') {
              const origImg = state.pageObjects[target.pageIdx]?.images?.find((x) => x.id === target.id);
              if (origImg) {
                getPageMutation(target.pageIdx).imageEdits[origImg.id] = {
                  streamKey: origImg.streamKey, opStart: origImg.opStart, opEnd: origImg.opEnd,
                  clipGroup: origImg.clipGroup, replaced: true
                };
              }
              const item = {
                id: uid(), type: 'image', src: r.result,
                x: target.box.x, y: target.box.y, w: target.box.w, h: target.box.h,
                opacity: 100, rot: target.rot || 0
              };
              getPageAnnos(target.pageIdx).push(item);
              state.selectedNativeObj = null;
              state.selectedPageIdx = target.pageIdx;
              state.selectedIds = [item.id];
              await rebuildMutatedPdfAndRerenderPage(target.pageIdx);
              updateDimensionsUI();
            }
            showToast('Η εικόνα αντικαταστάθηκε επιτυχώς!');
          } catch (_) { showToast('Αδυναμία φόρτωσης νέας εικόνας.'); }
        };
        r.readAsDataURL(f);
      });
    }

    let dragC = 0;
    window.addEventListener('dragenter', (e) => { e.preventDefault(); dragC++; el.dropTarget.classList.add('drop-active'); });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('dragleave', () => { dragC = Math.max(0, dragC - 1); if (dragC === 0) el.dropTarget.classList.remove('drop-active'); });
    window.addEventListener('drop', async (e) => {
      e.preventDefault(); dragC = 0; el.dropTarget.classList.remove('drop-active');
      const files = Array.from(e.dataTransfer?.files || []); if (!files.length) return;
      const docs = files.filter((f) => (VI && VI.isSupportedDesignFile(f.name)) || /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
      const imgs = files.filter((f) => !docs.includes(f) && (/^image\//i.test(f.type) || /\.(jpe?g|png|webp|bmp|gif)$/i.test(f.name)));
      if (docs.length) {
        await openFilesInTabs(docs);
      }
      if (imgs.length) {
        if (state.pdfDoc) {
          // Direct Drag-and-Drop Image Placement right onto the open PDF page at exact drop coordinates!
          let targetPageIdx = Math.max(0, state.currentPage - 1);
          let dropNx = 0.5, dropNy = 0.45;
          const underEls = typeof document.elementsFromPoint === 'function' ? document.elementsFromPoint(e.clientX, e.clientY) : [];
          const hitStage = underEls.find((node) => node && node.classList && node.classList.contains('page-stage'));
          const hitView = hitStage
            ? state.pageViews.find((v) => v.stageEl === hitStage)
            : state.pageViews.find((v) => {
                if (!v.stageEl) return false;
                const r = v.stageEl.getBoundingClientRect();
                return r.width > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
              });
          if (hitView && hitView.annoCanvas) {
            targetPageIdx = hitView.pageIdx;
            const r = hitView.annoCanvas.getBoundingClientRect();
            if (r.width > 10 && r.height > 10) {
              dropNx = clamp((e.clientX - r.left) / r.width, 0.08, 0.92);
              dropNy = clamp((e.clientY - r.top) / r.height, 0.08, 0.92);
            }
          }
          const readAsDataUrl = (file) => new Promise((res, rej) => {
            const fr = new FileReader();
            fr.onload = () => res(fr.result);
            fr.onerror = rej;
            fr.readAsDataURL(file);
          });
          let placed = 0;
          for (let i = 0; i < imgs.length; i++) {
            try {
              const dataUrl = await readAsDataUrl(imgs[i]);
              await placeImageOverlay(dataUrl, 'image', clamp(dropNx + i * 0.03, 0.08, 0.92), clamp(dropNy + i * 0.03, 0.08, 0.92), 0.30, targetPageIdx);
              placed++;
            } catch (_) {}
          }
          if (placed > 0) {
            showToast(placed > 1
              ? `Τοποθετήθηκαν ${placed} εικόνες στη σελίδα — σύρε, κάνε resize ή περικοπή (C)`
              : 'Τοποθετήθηκε η εικόνα στη σελίδα — σύρε, κάνε resize ή περικοπή (C)', 3200);
          }
        } else {
          await enqueueImagesForPdf(imgs);
        }
      }
    });

    // Zoom Wheel (Ctrl+Wheel) & Horizontal Pan (Shift+Wheel)
    el.deskViewport.addEventListener('wheel', (e) => {
      if (!state.pdfDoc) return;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault(); state.fitWidth = false;
        rescaleAllPagesForZoom(state.zoom + (e.deltaY < 0 ? 0.12 : -0.12));
        return;
      }
      if (e.shiftKey && Math.abs(e.deltaY) > 0 && Math.abs(e.deltaX) === 0) {
        e.preventDefault();
        el.deskViewport.scrollLeft += e.deltaY;
      }
    }, { passive: false });

    el.deskViewport.addEventListener('pointerdown', (e) => {
      if (!state.pdfDoc) return;
      if (state.spaceDown || e.button === 1) {
        e.preventDefault(); state.panActive = true;
        state.panStart = { x: e.clientX, y: e.clientY, sl: el.deskViewport.scrollLeft, st: el.deskViewport.scrollTop };
        el.deskViewport.classList.add('panning-active');
        try { el.deskViewport.setPointerCapture(e.pointerId); } catch (_) {}
      }
    });
    el.deskViewport.addEventListener('pointermove', (e) => {
      if (!state.panActive || !state.panStart) return;
      el.deskViewport.scrollLeft = state.panStart.sl - (e.clientX - state.panStart.x);
      el.deskViewport.scrollTop = state.panStart.st - (e.clientY - state.panStart.y);
    });
    const endPan = (e) => {
      if (!state.panActive) return;
      state.panActive = false; state.panStart = null;
      el.deskViewport.classList.remove('panning-active');
      try { el.deskViewport.releasePointerCapture(e.pointerId); } catch (_) {}
    };
    el.deskViewport.addEventListener('pointerup', endPan);
    el.deskViewport.addEventListener('pointercancel', endPan);

    window.addEventListener('paste', async (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const it = Array.from(e.clipboardData?.items || []).find((x) => x.type && x.type.startsWith('image/'));
      if (!it) return;
      const blob = it.getAsFile(); if (!blob) return;
      e.preventDefault();
      if (!state.pdfDoc) { await enqueueImagesForPdf([new File([blob], `clipboard_${Date.now()}.png`, { type: blob.type || 'image/png' })]); return; }
      const r = new FileReader();
      r.onload = () => { placeImageOverlay(r.result, 'image', 0.5, 0.45, 0.36, state.currentPage - 1); showToast('Επικολλήθηκε εικόνα από το πρόχειρο (Ctrl+V)'); };
      r.readAsDataURL(blob);
    });

    // Search bar
    const openSearchBar = () => { if (!state.pdfDoc) return; el.searchBar.hidden = false; el.inpSearch.focus(); el.inpSearch.select(); if (el.inpSearch.value.trim()) runSearch(el.inpSearch.value); };
    el.btnSearchToggle.addEventListener('click', () => { closeAllPopovers(); if (el.searchBar.hidden) openSearchBar(); else el.btnSearchClose.click(); });
    el.btnSearchClose.addEventListener('click', () => { el.searchBar.hidden = true; state.searchMatches = []; state.searchIdx = -1; el.lblSearchCount.textContent = ''; redrawVisibleAnnotations(); });
    let searchDebounce = null;
    el.inpSearch.addEventListener('input', () => { clearTimeout(searchDebounce); searchDebounce = setTimeout(() => runSearch(el.inpSearch.value), 160); });
    el.inpSearch.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!state.searchMatches.length) { runSearch(el.inpSearch.value); return; }
        state.searchIdx = (state.searchIdx + (e.shiftKey ? -1 : 1) + state.searchMatches.length) % state.searchMatches.length;
        jumpToSearchMatch();
      } else if (e.key === 'Escape') el.btnSearchClose.click();
    });
    el.btnSearchNext.addEventListener('click', () => { if (!state.searchMatches.length) return; state.searchIdx = (state.searchIdx + 1) % state.searchMatches.length; jumpToSearchMatch(); });
    el.btnSearchPrev.addEventListener('click', () => { if (!state.searchMatches.length) return; state.searchIdx = (state.searchIdx - 1 + state.searchMatches.length) % state.searchMatches.length; jumpToSearchMatch(); });

    // Remaining Modals
    el.btnAddMoreImgs.addEventListener('click', triggerImgsPdf);
    el.btnClearImgs.addEventListener('click', () => { state.imgQueue.forEach((x) => URL.revokeObjectURL(x.url)); state.imgQueue = []; renderImgQueue(); });
    el.imgSizeGrid.querySelectorAll('.size-card').forEach((c) => c.addEventListener('click', () => { state.imgSizePreset = c.dataset.size; el.imgSizeGrid.querySelectorAll('.size-card').forEach((x) => x.classList.toggle('active', x === c)); }));
    el.imgLayoutRow.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => { state.imgLayout = b.dataset.layout; el.imgLayoutRow.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b)); }));
    el.btnBuildImgPdf.addEventListener('click', buildPdfFromImageQueue);

    const saveBtnLabels = {
      pdf: 'Αποθήκευση PDF', ai: 'Αποθήκευση .AI', eps: 'Αποθήκευση .EPS', svg: 'Αποθήκευση .SVG',
      jpeg: 'Αποθήκευση JPEG', webp: 'Αποθήκευση WebP', png: 'Αποθήκευση PNG', tiff: 'Αποθήκευση TIFF'
    };
    const syncSaveModalUI = () => {
      const fmt = state.saveFormat || 'pdf';
      const isRaster = ['jpeg', 'webp', 'png', 'tiff'].includes(fmt);
      const isPdf = fmt === 'pdf';
      const usePass = !!(el.chkSavePassword && el.chkSavePassword.checked);
      if (el.savePdfOpts) el.savePdfOpts.hidden = isRaster;
      if (el.saveRasterOpts) el.saveRasterOpts.hidden = !isRaster;
      if (el.saveRasterQualRow) el.saveRasterQualRow.hidden = !(fmt === 'jpeg' || fmt === 'webp');
      if (el.saveTransWrap) el.saveTransWrap.hidden = !(fmt === 'png' || fmt === 'webp');
      if (el.lblSaveRasterRes) el.lblSaveRasterRes.textContent = formatResBadge(state.saveRasterDpi || 300);
      if (el.savePasswordFields) el.savePasswordFields.hidden = !usePass;
      if (el.savePdfPermsRow) el.savePdfPermsRow.hidden = !isPdf;
      if (el.lblSavePassHint) {
        el.lblSavePassHint.textContent = isPdf
          ? 'Το PDF κρυπτογραφείται εγγενώς (ISO 32000-1 128-bit) και ζητά κωδικό σε Adobe Acrobat, Edge, Chrome & NillyDoc.'
          : 'Το εξαγόμενο αρχείο συσκευάζεται αυτόματα σε κλειδωμένο .ZIP με κωδικό (ανοίγει σε Windows, WinRAR, 7-Zip & NillyZip).';
      }
      el.btnConfirmSave.textContent = usePass
        ? (isPdf ? '🔒 Κλειδωμένο PDF' : '🔒 Κλειδωμένο ZIP')
        : (saveBtnLabels[fmt] || 'Αποθήκευση PDF');
    };
    el.btnSaveOpen.addEventListener('click', () => {
      commitInlineEditor(true); if (!state.pdfBytes) return;
      el.inpSaveName.value = ensurePdfExt(state.fileName, state.saveFormat);
      el.lblSaveMeta.textContent = `Τρέχον μέγεθος: ${formatBytes(state.pdfBytes.byteLength)} · ${state.pageCount} σελίδες${state.sourceFormat && state.sourceFormat !== 'PDF' ? ' · από ' + state.sourceFormat : ''}`;
      if (el.pdfSaveFormatRow) {
        el.pdfSaveFormatRow.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.savefmt === state.saveFormat));
      }
      if (el.pdfSaveColorRow) {
        el.pdfSaveColorRow.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.savecs === state.saveColorSpace));
      }
      if (el.chkSavePassword) el.chkSavePassword.checked = false;
      if (el.inpSavePassword) { el.inpSavePassword.value = ''; el.inpSavePassword.type = 'password'; }
      syncSaveModalUI();
      el.btnSaveAsDesktop.hidden = !DESKTOP_MODE;
      openModal(el.modalSave);
    });
    if (el.pdfSaveFormatRow) {
      el.pdfSaveFormatRow.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
        state.saveFormat = b.dataset.savefmt || 'pdf';
        el.pdfSaveFormatRow.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b));
        el.inpSaveName.value = ensurePdfExt(el.inpSaveName.value || state.fileName, state.saveFormat);
        syncSaveModalUI();
      }));
    }
    if (el.pdfSaveColorRow) {
      el.pdfSaveColorRow.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
        state.saveColorSpace = b.dataset.savecs || 'original';
        el.pdfSaveColorRow.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b));
      }));
    }
    if (el.saveRasterDpiRow) {
      el.saveRasterDpiRow.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
        state.saveRasterDpi = parseInt(b.dataset.sdpi, 10) || 300;
        el.saveRasterDpiRow.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b));
        syncSaveModalUI();
      }));
    }
    if (el.rngSaveRasterQual) {
      el.rngSaveRasterQual.addEventListener('input', () => {
        state.saveRasterQual = parseInt(el.rngSaveRasterQual.value, 10) || 92;
        if (el.lblSaveRasterQual) el.lblSaveRasterQual.textContent = state.saveRasterQual + '%';
      });
    }
    if (el.saveRasterScopeRow) {
      el.saveRasterScopeRow.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
        state.saveRasterScope = b.dataset.sscope || 'current';
        el.saveRasterScopeRow.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b));
      }));
    }
    if (el.chkSaveTransparent) el.chkSaveTransparent.addEventListener('change', () => { state.saveTransparent = !!el.chkSaveTransparent.checked; });
    if (el.chkSavePassword) el.chkSavePassword.addEventListener('change', () => {
      syncSaveModalUI();
      if (el.chkSavePassword.checked && el.inpSavePassword) setTimeout(() => el.inpSavePassword.focus(), 20);
    });
    if (el.btnToggleSavePassVis && el.inpSavePassword) {
      el.btnToggleSavePassVis.addEventListener('click', () => {
        el.inpSavePassword.type = el.inpSavePassword.type === 'password' ? 'text' : 'password';
        el.inpSavePassword.focus();
      });
    }
    el.pdfSaveSizeGrid.querySelectorAll('.size-card').forEach((c) => c.addEventListener('click', () => { state.saveMode = c.dataset.mode; el.pdfSaveSizeGrid.querySelectorAll('.size-card').forEach((x) => x.classList.toggle('active', x === c)); }));
    el.btnConfirmSave.addEventListener('click', () => executeSave(false));
    el.btnSaveAsDesktop.addEventListener('click', () => executeSave(true));

    // Signature pad (HiDPI smooth tapered fountain-pen ink with coalesced pointer sampling!)
    const getSignPt = (e) => {
      const r = el.signCanvas.getBoundingClientRect();
      return {
        x: clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1),
        y: clamp((e.clientY - r.top) / Math.max(1, r.height), 0, 1),
        t: e.timeStamp || performance.now(),
        p: (e.pointerType === 'pen' && e.pressure > 0) ? e.pressure : 0.5
      };
    };
    el.signCanvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      state.signDrawing = true;
      state.signHasInk = true;
      state.signCurPts = [getSignPt(e)];
      try { el.signCanvas.setPointerCapture(e.pointerId); } catch (_) {}
      redrawSignPad();
    });
    el.signCanvas.addEventListener('pointermove', (e) => {
      if (!state.signDrawing || !state.signCurPts) return;
      const evs = (typeof e.getCoalescedEvents === 'function') ? e.getCoalescedEvents() : null;
      const listEv = (evs && evs.length) ? evs : [e];
      for (const ev of listEv) state.signCurPts.push(getSignPt(ev));
      redrawSignPad();
    });
    const endSign = () => {
      if (!state.signDrawing) return;
      state.signDrawing = false;
      if (state.signCurPts && state.signCurPts.length) {
        state.signStrokes.push({ pts: state.signCurPts, color: state.signInk, width: state.signWidth || 2.4 });
      }
      state.signCurPts = null;
      redrawSignPad();
    };
    el.signCanvas.addEventListener('pointerup', endSign); el.signCanvas.addEventListener('pointercancel', endSign);
    el.signInks.querySelectorAll('.ink-dot').forEach((d) => d.addEventListener('click', () => { state.signInk = d.dataset.color; el.signInks.querySelectorAll('.ink-dot').forEach((x) => x.classList.toggle('active', x === d)); }));
    if (el.rngSignWidth) el.rngSignWidth.addEventListener('input', () => {
      state.signWidth = clamp(parseFloat(el.rngSignWidth.value) || 2.4, 1.0, 6.0);
      if (el.lblSignWidth) el.lblSignWidth.textContent = state.signWidth.toFixed(1);
    });
    el.btnClearSign.addEventListener('click', clearSignPad);
    el.btnUploadSign.addEventListener('click', () => { el.fileSignImg.value = ''; el.fileSignImg.click(); });
    el.fileSignImg.addEventListener('change', (e) => {
      const f = e.target.files[0]; if (!f) return;
      const r = new FileReader(); r.onload = () => { saveSignToStorage(r.result); closeModal(el.modalSign); placeImageOverlay(r.result, 'sign', 0.5, 0.72, 0.24, state.currentPage - 1); };
      r.readAsDataURL(f);
    });
    el.btnApplySign.addEventListener('click', () => {
      const png = cropSignatureCanvas(el.signCanvas); if (!png) { showToast('Σχεδίασε πρώτα την υπογραφή σου.'); return; }
      saveSignToStorage(png); closeModal(el.modalSign); placeImageOverlay(png, 'sign', 0.5, 0.72, 0.24, state.currentPage - 1);
    });

    el.stampGrid.querySelectorAll('.stamp-opt').forEach((b) => b.addEventListener('click', () => { state.pendingStamp = { text: b.dataset.text, color: b.dataset.color }; closeModal(el.modalStamp); showToast('Κάνε κλικ στη σελίδα για να βάλεις τη σφραγίδα'); }));
    el.btnUseCustomStamp.addEventListener('click', () => { const txt = el.inpCustomStamp.value.trim(); if (!txt) return; state.pendingStamp = { text: txt, color: state.color }; closeModal(el.modalStamp); showToast('Κάνε κλικ στη σελίδα για να βάλεις τη σφραγίδα'); });

    const commitPrompt = () => { const val = el.txtPromptInput.value.trim(); closeModal(el.modalPrompt); if (val && typeof state.promptCallback === 'function') state.promptCallback(val); state.promptCallback = null; };
    el.btnPromptOk.addEventListener('click', commitPrompt);
    el.txtPromptInput.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitPrompt(); } });

    el.wmColors.querySelectorAll('.ink-dot').forEach((d) => d.addEventListener('click', () => { state.wmColor = d.dataset.color; el.wmColors.querySelectorAll('.ink-dot').forEach((x) => x.classList.toggle('active', x === d)); }));
    el.rngWmOpacity.addEventListener('input', () => { el.lblWmOpacity.textContent = el.rngWmOpacity.value + '%'; });
    el.wmStyleRow.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => { state.wmStyle = b.dataset.wmstyle; el.wmStyleRow.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b)); }));
    el.btnApplyWatermark.addEventListener('click', () => {
      const text = el.inpWmText.value.trim(); if (!text) { showToast('Γράψε κείμενο για το υδατογράφημα.'); return; }
      state.watermark = { text, color: state.wmColor, opacity: parseInt(el.rngWmOpacity.value, 10) || 18, style: state.wmStyle };
      state.dirty = true; closeModal(el.modalWatermark); redrawVisibleAnnotations(); showToast('Εφαρμόστηκε υδατογράφημα σε όλες τις σελίδες');
    });
    el.btnClearWatermark.addEventListener('click', () => { state.watermark = null; closeModal(el.modalWatermark); redrawVisibleAnnotations(); showToast('Αφαιρέθηκε το υδατογράφημα'); });

    el.pnPosRow.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => { state.pnPos = b.dataset.pos; el.pnPosRow.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b)); }));
    el.pnFmtRow.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => { state.pnFmt = b.dataset.fmt; el.pnFmtRow.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b)); }));
    el.btnApplyPageNums.addEventListener('click', () => { state.pageNumbers = { pos: state.pnPos, fmt: state.pnFmt }; state.dirty = true; closeModal(el.modalPageNums); redrawVisibleAnnotations(); showToast('Ενεργοποιήθηκε αρίθμηση σε όλες τις σελίδες'); });
    el.btnClearPageNums.addEventListener('click', () => { state.pageNumbers = null; closeModal(el.modalPageNums); redrawVisibleAnnotations(); showToast('Αφαιρέθηκε η αρίθμηση σελίδων'); });

    el.expScopeRow.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => { state.expScope = b.dataset.scope; el.expScopeRow.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b)); }));
    el.expFmtRow.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
      state.expFmt = b.dataset.fmt;
      el.expFmtRow.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b));
      syncExportOptsUI();
    }));
    if (el.expColorRow) {
      el.expColorRow.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
        state.expColorSpace = b.dataset.expcs || 'original';
        el.expColorRow.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b));
      }));
    }
    el.expDpiRow.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
      state.expDpi = parseInt(b.dataset.dpi, 10) || 300;
      el.expDpiRow.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b));
      syncExportOptsUI();
    }));
    if (el.rngExpQuality) el.rngExpQuality.addEventListener('input', () => {
      state.expQuality = parseInt(el.rngExpQuality.value, 10) || 92;
      if (el.lblExpQuality) el.lblExpQuality.textContent = state.expQuality + '%';
    });
    if (el.chkExpTransparent) el.chkExpTransparent.addEventListener('change', () => { state.expTransparent = !!el.chkExpTransparent.checked; });
    if (el.chkExpPassword) el.chkExpPassword.addEventListener('change', () => {
      if (el.expPasswordFields) el.expPasswordFields.hidden = !el.chkExpPassword.checked;
      if (el.chkExpPassword.checked && el.inpExpPassword) setTimeout(() => el.inpExpPassword.focus(), 20);
    });
    if (el.btnToggleExpPassVis && el.inpExpPassword) {
      el.btnToggleExpPassVis.addEventListener('click', () => {
        el.inpExpPassword.type = el.inpExpPassword.type === 'password' ? 'text' : 'password';
        el.inpExpPassword.focus();
      });
    }
    if (el.btnSaveToExport) el.btnSaveToExport.addEventListener('click', () => {
      closeModal(el.modalSave);
      openExportModal();
    });
    el.btnConfirmExportImgs.addEventListener('click', async () => {
      const usePass = !!(el.chkExpPassword && el.chkExpPassword.checked);
      const pass = usePass ? String(el.inpExpPassword?.value || '') : '';
      if (usePass && !pass.length) {
        showToast('Πληκτρολόγησε πρώτα τον κωδικό προστασίας.', 2500);
        if (el.inpExpPassword) el.inpExpPassword.focus();
        return;
      }
      closeModal(el.modalExportImgs);
      await exportPagesToImages(state.expScope, state.expFmt, state.expDpi, state.expColorSpace, {
        password: pass, transparent: state.expTransparent, quality: state.expQuality
      });
    });

    el.btnSaveDocMeta.addEventListener('click', () => {
      state.docMeta = { title: el.inpMetaTitle.value.trim(), author: el.inpMetaAuthor.value.trim() || BRAND_AUTHOR };
      state.dirty = true; closeModal(el.modalDocInfo); showToast('Ενημερώθηκαν τα μεταδεδομένα (θα γραφτούν στην Αποθήκευση)');
    });

    // Modal 16: Unsaved Changes Close Prompt (Save / Save As / Discard / Cancel)
    const cancelUnsavedModal = () => {
      state.pendingClosePrompt = null;
      state.pendingCloseAfterSave = null;
      closeModal(el.modalUnsavedClose);
    };
    if (el.btnUnsavedCancel) el.btnUnsavedCancel.addEventListener('click', cancelUnsavedModal);
    if (el.btnUnsavedCancelX) el.btnUnsavedCancelX.addEventListener('click', cancelUnsavedModal);
    if (el.btnUnsavedDiscard) {
      el.btnUnsavedDiscard.addEventListener('click', async () => {
        const ctx = state.pendingClosePrompt || { kind: 'window' };
        state.pendingClosePrompt = null;
        closeModal(el.modalUnsavedClose);
        if (ctx.kind === 'tab') await closeTab(ctx.tabId, true);
        else await forceCloseWindow();
      });
    }
    const prepareUnsavedSaveTarget = async (ctx) => {
      if (ctx && ctx.kind === 'tab' && ctx.tabId && ctx.tabId !== state.activeTabId) {
        await switchToTab(ctx.tabId);
      } else if (ctx && ctx.kind === 'window' && !state.dirty) {
        const unsaved = getUnsavedTabsList();
        if (unsaved.length && unsaved[0].id && unsaved[0].id !== state.activeTabId) {
          await switchToTab(unsaved[0].id);
        }
      }
    };
    if (el.btnUnsavedSave) {
      el.btnUnsavedSave.addEventListener('click', async () => {
        const ctx = state.pendingClosePrompt || { kind: 'window' };
        state.pendingClosePrompt = null;
        closeModal(el.modalUnsavedClose);
        await prepareUnsavedSaveTarget(ctx);
        state.pendingCloseAfterSave = ctx;
        if (state.hasDiskPath && DESKTOP_MODE && !state.pdfIsEncrypted) {
          el.inpSaveName.value = ensurePdfExt(state.fileName, 'pdf');
          state.saveFormat = 'pdf';
          const ok = await executeSave(false);
          if (!ok) state.pendingCloseAfterSave = null;
        } else {
          state._saveModalCancelClearsPending = true;
          el.btnSaveOpen.click();
        }
      });
    }
    if (el.btnUnsavedSaveAs) {
      el.btnUnsavedSaveAs.addEventListener('click', async () => {
        const ctx = state.pendingClosePrompt || { kind: 'window' };
        state.pendingClosePrompt = null;
        closeModal(el.modalUnsavedClose);
        await prepareUnsavedSaveTarget(ctx);
        state.pendingCloseAfterSave = ctx;
        state._saveModalCancelClearsPending = true;
        el.btnSaveOpen.click();
      });
    }

    document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal($(b.dataset.close))));
    document.querySelectorAll('.modal-backdrop').forEach((bd) => bd.addEventListener('click', (e) => { if (e.target === bd) closeModal(bd); }));

    window.addEventListener('keyup', (e) => { if (e.code === 'Space' && state.spaceDown) { state.spaceDown = false; el.deskViewport.classList.remove('panning'); } });
    window.addEventListener('beforeunload', (e) => {
      if (!state.bypassBeforeUnload && hasAnyUnsavedDocs()) {
        e.preventDefault();
        e.returnValue = 'Υπάρχουν μη αποθηκευμένες αλλαγές. Αποθηκεύστε πριν κλείσετε.';
        // If user chooses Stay/Cancel on browser guard, immediately surface full Save / Save As / Discard dialog!
        setTimeout(() => {
          if (!state.bypassBeforeUnload && hasAnyUnsavedDocs() && el.modalUnsavedClose && el.modalUnsavedClose.hidden) {
            openUnsavedCloseModal({ kind: 'window' });
          }
        }, 120);
      }
    });

    // Global Keyboard Shortcuts (Full CorelDRAW / Illustrator Ctrl · Shift · Alt Suite — Greek + English layout safe via e.code!)
    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const mod = e.ctrlKey || e.metaKey;
      const k = (e.key || '').toLowerCase();
      const hasSel = state.selectedIds.length > 0 || state.selectedNativeObjs.length > 0 || !!state.selectedNativeObj;

      // File, Tab & Global Navigation Shortcuts (Ctrl+N, Ctrl+O, Ctrl+W, Ctrl+Tab, Ctrl+PageUp/PageDown!)
      if (mod && !e.shiftKey && (e.code === 'KeyN' || k === 'n')) { e.preventDefault(); createBlankA4Pdf({ newTab: true }); return; }
      if (mod && !e.shiftKey && e.code === 'KeyW' && state.tabs.length > 0) { e.preventDefault(); closeTab(); return; }
      if (mod && (e.key === 'Tab' || e.code === 'PageDown' || e.code === 'PageUp') && state.tabs.length > 1) {
        e.preventDefault();
        const curIdx = state.tabs.findIndex((t) => t.id === state.activeTabId);
        const step = (e.shiftKey || e.code === 'PageUp') ? -1 : 1;
        const nextIdx = (curIdx + step + state.tabs.length) % state.tabs.length;
        switchToTab(state.tabs[nextIdx].id);
        return;
      }
      if (mod && (e.code === 'KeyF' || k === 'f')) { e.preventDefault(); openSearchBar(); return; }
      if (e.key === 'F3' && state.pdfDoc) {
        e.preventDefault();
        if (el.searchBar.hidden) openSearchBar();
        else if (state.searchMatches.length) { state.searchIdx = (state.searchIdx + (e.shiftKey ? -1 : 1) + state.searchMatches.length) % state.searchMatches.length; jumpToSearchMatch(); }
        return;
      }
      if (mod && e.shiftKey && e.code === 'KeyE') {
        e.preventDefault();
        if (state.editMode && hasSel && getSelectedAnnos().some((a) => a.type === 'text')) {
          el.textAlignGroup?.querySelector('[data-text-align="center"]')?.click();
        } else if (state.pdfDoc) {
          openExportModal();
        }
        return;
      }
      if (mod && e.altKey && (e.code === 'KeyS' || k === 's') && state.editMode && hasSel) { e.preventDefault(); openResizeObjModal(); return; }
      if (mod && (e.code === 'KeyS' || k === 's')) { e.preventDefault(); if (state.pdfBytes) el.btnSaveOpen.click(); return; }
      if (mod && (e.code === 'KeyO' || k === 'o')) { e.preventDefault(); triggerOpenPdf(); return; }
      if (mod && !e.shiftKey && e.code === 'KeyP' && state.pdfDoc) { e.preventDefault(); el.btnMenuPrint.click(); return; }
      if (e.key === 'F7' && state.pdfDoc) { e.preventDefault(); toggleLayersRail(); return; }

      // Zoom Shortcuts (Ctrl + / Ctrl - / Ctrl 0 / Ctrl 1)
      if (mod && (e.code === 'Equal' || e.code === 'NumpadAdd' || e.key === '+')) { e.preventDefault(); if (state.pdfDoc) { state.fitWidth = false; rescaleAllPagesForZoom(state.zoom + 0.15); } return; }
      if (mod && (e.code === 'Minus' || e.code === 'NumpadSubtract' || e.key === '-')) { e.preventDefault(); if (state.pdfDoc) { state.fitWidth = false; rescaleAllPagesForZoom(state.zoom - 0.15); } return; }
      if (mod && (e.code === 'Digit0' || e.code === 'Numpad0' || k === '0')) { e.preventDefault(); if (state.pdfDoc) { state.fitWidth = true; rescaleAllPagesForZoom(computeAutoFitZoom(state.pageBaseW, state.pageBaseH)); } return; }
      if (mod && (e.code === 'Digit1' || e.code === 'Numpad1' || k === '1')) { e.preventDefault(); if (state.pdfDoc) { state.fitWidth = false; rescaleAllPagesForZoom(1.0); } return; }
      if (mod && e.altKey && e.code === 'KeyG' && state.pdfDoc) { e.preventDefault(); toggleTrimBleedOverlay(); return; }
      if (mod && e.shiftKey && e.code === 'KeyG' && state.pdfDoc) {
        e.preventDefault();
        if (state.editMode && ungroupSelected()) return;
        toggleTrimBleedOverlay();
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyG' && state.editMode) { e.preventDefault(); groupSelected(); return; }
      if (mod && e.altKey && e.code === 'KeyL' && state.pdfDoc) { e.preventDefault(); unlockAllOnPage(); return; }
      if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyL' && state.editMode && hasSel) { e.preventDefault(); lockSelected(); return; }
      if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyQ' && state.editMode && hasSel) { e.preventDefault(); convertSelectedToCurves(); return; }
      if (mod && e.altKey && e.code === 'KeyK' && state.editMode && hasSel) { e.preventDefault(); breakApartSelectedPath(); return; }
      if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyK' && state.editMode && hasSel) { e.preventDefault(); combineSelectedPaths(); return; }
      if (mod && e.shiftKey && e.code === 'KeyD' && state.editMode && hasSel) { e.preventDefault(); openStepRepeatModal(); return; }
      if (mod && !e.shiftKey && (e.code === 'KeyR' || k === 'r') && state.pdfDoc) {
        e.preventDefault();
        if (!state.editMode) setEditMode(true);
        state.showRulers = !state.showRulers;
        syncRulersUI();
        redrawVisibleAnnotations();
        return;
      }

      if (e.key === 'Escape') {
        if (state.cropState) { cancelImageCrop(); return; }
        if (state.bezierPen) { state.bezierPen = null; redrawVisibleAnnotations(); showToast('Ακυρώθηκε η καμπύλη Πένας'); return; }
        commitInlineEditor(false);
        closeAllPopovers();
        document.querySelectorAll('.modal-backdrop:not([hidden])').forEach((m) => closeModal(m));
        if (!el.searchBar.hidden) el.btnSearchClose.click();
        else if (state.tool !== 'select') setTool('select', true);
        else if (hasSel || state.activePointTarget) clearSelection();
        return;
      }

      if (e.key === 'Enter' && state.cropState && !typing) {
        e.preventDefault();
        applyImageCrop();
        return;
      }

      if (typing || !state.pdfDoc) return;

      // Edit & Clipboard Shortcuts (Ctrl+Z/Y/X/C/V/D/A!)
      if (mod && (e.code === 'KeyZ' || k === 'z')) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && (e.code === 'KeyY' || k === 'y')) { e.preventDefault(); redo(); return; }
      if (mod && e.code === 'KeyD') {
        e.preventDefault();
        if (state.editMode && hasSel) duplicateSelected();
        else openDocInfoModal();
        return;
      }
      if (mod && e.code === 'KeyA' && state.editMode) { e.preventDefault(); selectAllOnPage(); return; }
      if (mod && e.code === 'KeyX' && state.editMode && hasSel) { e.preventDefault(); cutSelected(); return; }
      if (mod && e.code === 'KeyC' && state.editMode && hasSel) { e.preventDefault(); copySelected(); return; }
      if (mod && e.code === 'KeyV' && state.clipboard && state.clipboard.items && state.clipboard.items.length) {
        e.preventDefault();
        pasteClipboard();
        return;
      }

      // Typography & Layer Order Shortcuts (Ctrl+B/I/U, Ctrl+Shift+K/L/R/J/./,/[/])
      if (mod && !e.shiftKey && state.editMode && e.code === 'KeyB') { e.preventDefault(); el.btnTextBold.click(); return; }
      if (mod && !e.shiftKey && state.editMode && e.code === 'KeyI') { e.preventDefault(); el.btnTextItalic.click(); return; }
      if (mod && !e.shiftKey && state.editMode && e.code === 'KeyU') { e.preventDefault(); el.btnTextUnderline?.click(); return; }
      if (mod && e.shiftKey && state.editMode && e.code === 'KeyK') { e.preventDefault(); el.btnTextUppercase?.click(); return; }
      if (mod && e.shiftKey && state.editMode && e.code === 'KeyL') { e.preventDefault(); el.textAlignGroup?.querySelector('[data-text-align="left"]')?.click(); return; }
      if (mod && e.shiftKey && state.editMode && e.code === 'KeyR') { e.preventDefault(); el.textAlignGroup?.querySelector('[data-text-align="right"]')?.click(); return; }
      if (mod && e.shiftKey && state.editMode && e.code === 'KeyJ') { e.preventDefault(); el.textAlignGroup?.querySelector('[data-text-align="justify"]')?.click(); return; }
      if (mod && e.shiftKey && state.editMode && (e.code === 'Period' || e.key === '>')) { e.preventDefault(); el.btnFontInc?.click(); el.btnFontInc?.click(); return; }
      if (mod && e.shiftKey && state.editMode && (e.code === 'Comma' || e.key === '<')) { e.preventDefault(); el.btnFontDec?.click(); el.btnFontDec?.click(); return; }
      if (mod && e.shiftKey && state.editMode && e.code === 'BracketRight') { e.preventDefault(); reorderSelectedLayer(1); return; }
      if (mod && e.shiftKey && state.editMode && e.code === 'BracketLeft') { e.preventDefault(); reorderSelectedLayer(-1); return; }

      // Alt+P = CorelDRAW Center Selected on Page!
      if (e.altKey && !mod && state.editMode && e.code === 'KeyP' && hasSel) {
        e.preventDefault();
        centerSelectedOnPage();
        return;
      }

      if (e.shiftKey && !mod && e.code === 'KeyP') {
        e.preventDefault();
        if (el.prepressRail.hidden) openPrepressRail(); else closePrepressRail();
        return;
      }
      if (e.shiftKey && !mod && e.code === 'KeyX' && state.editMode) {
        e.preventDefault();
        if (el.btnDockSwap) el.btnDockSwap.click();
        return;
      }

      if (e.key === 'Enter' && state.tool === 'bezierpen' && state.bezierPen && state.bezierPen.anchors.length >= 2) {
        e.preventDefault();
        commitBezierPen(false);
        return;
      }

      if (e.code === 'Space' && !e.repeat) { e.preventDefault(); state.spaceDown = true; el.deskViewport.classList.add('panning'); return; }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (hasSel) { e.preventDefault(); deleteSelected(); }
        return;
      }

      // Precision mm arrow-key nudging (Ctrl = 0.1 mm, Plain = 0.5 mm, Shift = 2.0 mm!)
      if (state.editMode && hasSel && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        const step = e.shiftKey ? 2.0 : (mod ? 0.1 : 0.5);
        if (e.key === 'ArrowLeft') nudgeSelected(-step, 0);
        else if (e.key === 'ArrowRight') nudgeSelected(step, 0);
        else if (e.key === 'ArrowUp') nudgeSelected(0, -step);
        else if (e.key === 'ArrowDown') nudgeSelected(0, step);
        return;
      }

      if (e.key === 'PageDown') { e.preventDefault(); stepPage(1); }
      else if (e.key === 'PageUp') { e.preventDefault(); stepPage(-1); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); el.deskViewport.scrollBy({ top: 120, behavior: 'smooth' }); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); el.deskViewport.scrollBy({ top: -120, behavior: 'smooth' }); }
      else if (e.key === 'Home') { e.preventDefault(); goToPage(1, true); }
      else if (e.key === 'End') { e.preventDefault(); goToPage(state.pageCount, true); }
      else if (!mod && !e.altKey) {
        if (e.code === 'Digit1') { setViewMode('single'); return; }
        if (e.code === 'Digit2') { setViewMode('spread'); return; }
        if (e.code === 'KeyL') { setTool('measure', true); return; }
        if (e.code === 'KeyK') { toggleEyedropperTool(false); return; }
        if (e.code === 'KeyE') {
          if (!state.editMode) setEditMode(true);
          setTool('text');
          return;
        }
        if (state.editMode) {
          if (e.code === 'KeyD') { enterPointEditForSelection(); return; }
          if (e.code === 'KeyC') { if (!startImageCrop()) setTool('crop'); return; }
          if (e.code === 'Backslash') { setTool('line'); return; }
          const mapped = {
            KeyV: 'select', KeyP: 'bezierpen', KeyB: 'brush', KeyI: 'eyedrop',
            KeyT: 'text', KeyW: 'whiteout', KeyN: 'note', KeyH: 'highlight',
            KeyA: 'arrow', KeyR: 'rect', KeyU: 'roundrect', KeyO: 'ellipse',
            KeyG: 'polygon', KeyS: 'sign', KeyM: 'stamp'
          }[e.code];
          if (mapped) setTool(mapped);
        } else if (e.code === 'KeyG') {
          toggleTrimBleedOverlay();
        }
      }
    }, true);

    // =========================================================================
    // STUDIO v2.2.0: RULERS, DRAG-OUT GUIDES, CORELDRAW SWATCH DOCK & ALIGN
    // =========================================================================
    if (el.btnToggleRulers) {
      el.btnToggleRulers.addEventListener('click', () => {
        state.showRulers = !state.showRulers;
        syncRulersUI();
        redrawVisibleAnnotations();
      });
    }
    if (el.rulerCorner) {
      el.rulerCorner.addEventListener('click', () => {
        const order = ['mm', 'cm', 'pt', 'in'];
        setUnit(order[(order.indexOf(state.unit) + 1) % order.length]);
      });
      el.rulerCorner.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        state.guides = {};
        redrawVisibleAnnotations();
        showToast('Καθαρίστηκαν όλοι οι οδηγοί (Guides)');
      });
    }
    el.deskViewport.addEventListener('scroll', () => { if (state.editMode && state.showRulers) renderStudioRulers(); }, { passive: true });
    window.addEventListener('resize', () => { if (state.editMode && state.showRulers) renderStudioRulers(); });

    // Drag-out Guides directly from Top Ruler (horizontal) and Left Ruler (vertical)!
    const wireRulerGuidePull = (rulerEl, axis) => {
      if (!rulerEl) return;
      rulerEl.addEventListener('pointerdown', (e) => {
        if (!state.pdfDoc || !state.editMode) return;
        e.preventDefault();
        const pageIdx = state.currentPage - 1;
        const view = state.pageViews[pageIdx];
        if (!view || !view.stageEl) return;
        if (!state.guides[pageIdx]) state.guides[pageIdx] = [];
        const gIdx = state.guides[pageIdx].length;
        state.guides[pageIdx].push({ axis, pos: 0.02 });
        state.guideDrag = { pageIdx, guideIdx: gIdx, axis };

        const onMove = (ev) => {
          const r = view.stageEl.getBoundingClientRect();
          const pos = axis === 'h' ? (ev.clientY - r.top) / Math.max(1, r.height) : (ev.clientX - r.left) / Math.max(1, r.width);
          state.guides[pageIdx][gIdx].pos = clamp(pos, -0.05, 1.05);
          state.rulerCursor = { x: ev.clientX, y: ev.clientY };
          renderStudioRulers();
          drawAnnotationsForPage(pageIdx);
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          const g = state.guides[pageIdx] && state.guides[pageIdx][gIdx];
          if (g && (g.pos < 0 || g.pos > 1)) state.guides[pageIdx].splice(gIdx, 1);
          else if (g) {
            const valPt = axis === 'h' ? g.pos * view.baseH : g.pos * view.baseW;
            showToast(`Νέος οδηγός ${axis === 'h' ? 'Y' : 'X'} = ${fmtDim(valPt)} ${state.unit} (Διπλό κλικ για διαγραφή)`, 2400);
          }
          state.guideDrag = null;
          drawAnnotationsForPage(pageIdx);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });
    };
    wireRulerGuidePull(el.rulerTop, 'h');
    wireRulerGuidePull(el.rulerLeft, 'v');

    // Build 24 CMYK Print Swatches in CorelDRAW-style Right Dock!
    if (el.printSwatchList && ST) {
      el.printSwatchList.innerHTML = '';
      for (const sw of ST.PRINT_SWATCHES) {
        const b = document.createElement('button');
        b.className = 'dock-swatch';
        b.style.background = sw.hex;
        b.dataset.hex = sw.hex;
        b.title = `${sw.name} (${sw.hex})\nΑριστερό κλικ = Γέμισμα (Fill) · Δεξί κλικ = Περίγραμμα (Stroke)`;
        b.addEventListener('click', () => applySwatchColor(sw.hex, 'fill'));
        b.addEventListener('contextmenu', (e) => { e.preventDefault(); applySwatchColor(sw.hex, 'stroke'); });
        el.printSwatchList.appendChild(b);
      }
    }
    if (el.btnDockFill) {
      el.btnDockFill.addEventListener('click', () => {
        state.activeColorSlot = 'fill';
        syncSwatchDockUI();
        if (state.fillColor) syncColorControlsUI(state.fillColor, true);
        if (el.btnColorPop) el.btnColorPop.click();
      });
    }
    if (el.btnDockStroke) {
      el.btnDockStroke.addEventListener('click', () => {
        state.activeColorSlot = 'stroke';
        syncSwatchDockUI();
        if (state.strokeColor) syncColorControlsUI(state.strokeColor, true);
        if (el.btnColorPop) el.btnColorPop.click();
      });
    }
    if (el.btnDockSwap) {
      el.btnDockSwap.addEventListener('click', () => {
        const tmp = state.fillColor;
        state.fillColor = state.strokeColor;
        state.strokeColor = tmp;
        syncSwatchDockUI();
        applyStyleToSelection({ fillColor: state.fillColor, strokeColor: state.strokeColor });
        showToast('Εναλλαγή Fill ↔ Stroke', 1400);
      });
    }
    if (el.btnDockNone) {
      el.btnDockNone.addEventListener('click', () => applySwatchColor(null, state.activeColorSlot));
    }

    // Live CMYK Sliders inside Color Studio Popover!
    if (ST && el.rngCmykC && el.rngCmykM && el.rngCmykY && el.rngCmykK) {
      const onCmykSlide = () => {
        const c = parseInt(el.rngCmykC.value, 10) || 0;
        const m = parseInt(el.rngCmykM.value, 10) || 0;
        const y = parseInt(el.rngCmykY.value, 10) || 0;
        const k = parseInt(el.rngCmykK.value, 10) || 0;
        el.valCmykC.textContent = String(c); el.valCmykM.textContent = String(m);
        el.valCmykY.textContent = String(y); el.valCmykK.textContent = String(k);
        const hex = ST.cmykPctToHex(c, m, y, k);
        applySwatchColor(hex, state.activeColorSlot);
        if (el.lblPopCmyk) el.lblPopCmyk.textContent = `CMYK C${c} M${m} Y${y} K${k} · TAC ${c + m + y + k}%`;
      };
      [el.rngCmykC, el.rngCmykM, el.rngCmykY, el.rngCmykK].forEach((r) => r.addEventListener('input', onCmykSlide));
    }

    // Align Micro-Bar buttons!
    if (el.alignMicroGroup) {
      el.alignMicroGroup.querySelectorAll('[data-align]').forEach((b) => b.addEventListener('click', () => alignSelectedObjects(b.dataset.align)));
    }
  }

  window.__nillyDocApi = {
    getState: () => state,
    buildVectorPdfBytes,
    buildCompressedPdfBytes,
    renderPageToImageBytes,
    openDesignOrPdfBytes,
    ensurePageObjectsScanned,
    commitBezierPen,
    alignSelectedObjects,
    applySwatchColor,
    renderStudioRulers,
    placeImageOverlay,
    startImageCrop,
    setCropRatio,
    setCropShape,
    applyImageCrop,
    cancelImageCrop,
    openResizeObjModal,
    applyResizeObjModal,
    openStepRepeatModal,
    applyStepRepeat,
    openPageResizeModal,
    applyPageResize,
    cropPageToSelection,
    groupSelected,
    ungroupSelected,
    lockSelected,
    unlockAllOnPage,
    convertSelectedToCurves,
    combineSelectedPaths,
    breakApartSelectedPath,
    simplifySelectedPath,
    distributeSelectedObjects,
    matchSelectedSize,
    addPrintCropMarks,
    toggleLayersRail,
    flipSelected,
    switchToTab,
    closeTab,
    openUnsavedCloseModal,
    hasAnyUnsavedDocs,
    setTool,
    applyStyleToSelection,
    syncContextualPropBar,
    openFilesInTabs,
    createBlankA4Pdf
  };

  bindEvents();
  initDesktopBridge();
})();
