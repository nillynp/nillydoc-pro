/* ============================================================================
 * NillyDoc Pro v1.6 — Ultra-Light Prepress & Pro PDF Studio
 * created by Nilly graphics (Sotiris Christos) — https://nillygraphics.com/
 * 100% Offline Client-Side Engine (pdf.js + pdf-lib + NillyPrepress)
 * Clean Default Reader · On-Demand Edit Mode · CMYK/RGB/Spot/DPI Preflight
 * Live Dimensions (Selected / Total / Page) · 8-Handle Transform & Multi-Select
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
  const urlParams = new URLSearchParams(window.location.search);
  const DESKTOP_MODE = urlParams.get('desktop') === '1';
  const SESSION_TOKEN = urlParams.get('t') || '';

  const FONT_MAP = {
    sans: '"Segoe UI", -apple-system, Arial, sans-serif',
    serif: 'Georgia, "Times New Roman", serif',
    mono: 'ui-monospace, "Cascadia Mono", Consolas, monospace'
  };

  const SUBTOOL_LABELS = {
    rect: 'Πλαίσιο',
    ellipse: 'Έλλειψη',
    arrow: 'Βέλος',
    pen: 'Στυλό',
    highlight: 'Highlight',
    note: 'Σχόλιο',
    sign: 'Υπογραφή',
    stamp: 'Σφραγίδα',
    measure: 'Μέτρηση',
    eyedrop: 'Πιπέτα'
  };

  // ==========================================================================
  // APPLICATION STATE
  // ==========================================================================
  const state = {
    pdfBytes: null,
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

    // Studio Mode & Units (Calm Reader by Default — Edit Mode ONLY on click!)
    editMode: false,
    unit: 'mm',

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
    strokePt: 2.0,
    strokeSize: 16,
    fontFamily: 'sans',
    textBold: true,
    textItalic: false,
    textBg: false,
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
    expScope: 'current',
    expFmt: 'png',
    expDpi: 300,
    expQuality: 92,
    wmColor: '#64748B',
    wmStyle: 'diag',
    pnPos: 'center',
    pnFmt: 'of',
    boxScope: 'current',

    // Signature pad
    signInk: '#111827',
    signDrawing: false,
    signHasInk: false,
    signLastPt: null,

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
    chkShapeFill: $('chkShapeFill'),
    selFontFamily: $('selFontFamily'),
    selStrokeSize: $('selStrokeSize'),
    btnTextBold: $('btnTextBold'),
    btnTextItalic: $('btnTextItalic'),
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
    inpSelH: $('inpSelH'),
    inpSelRot: $('inpSelRot'),
    lblSafeWarn: $('lblSafeWarn'),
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
    fileSignImg: $('fileSignImg'),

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
    pdfSaveSizeGrid: $('pdfSaveSizeGrid'),
    chkEmbedNotes: $('chkEmbedNotes'),
    btnSaveAsDesktop: $('btnSaveAsDesktop'),
    btnConfirmSave: $('btnConfirmSave'),

    modalSign: $('modalSign'),
    signCanvas: $('signCanvas'),
    signInks: $('signInks'),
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
    expQualityRow: $('expQualityRow'),
    rngExpQuality: $('rngExpQuality'),
    lblExpQuality: $('lblExpQuality'),
    expScopeRow: $('expScopeRow'),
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

  function ensurePdfExt(name) {
    const clean = (name || 'document.pdf').trim().replace(/[<>:"/\\|?*]+/g, '_');
    return /\.pdf$/i.test(clean) ? clean : clean + '.pdf';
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
    if (state.lastFocusedBeforeModal && state.lastFocusedBeforeModal.isConnected) {
      try { state.lastFocusedBeforeModal.focus(); } catch (_) {}
      state.lastFocusedBeforeModal = null;
    }
  }

  function clonePageAnnos(arr) { return JSON.parse(JSON.stringify(arr || [])); }

  function pushUndo(pageIdx) {
    if (!state.undoStack[pageIdx]) state.undoStack[pageIdx] = [];
    state.undoStack[pageIdx].push(clonePageAnnos(state.annotations[pageIdx]));
    if (state.undoStack[pageIdx].length > 50) state.undoStack[pageIdx].shift();
    state.redoStack[pageIdx] = [];
    state.dirty = true;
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
  }

  function stampPdfMetadata(pdfLibDoc) {
    try {
      if (state.docMeta && state.docMeta.title) pdfLibDoc.setTitle(state.docMeta.title);
      pdfLibDoc.setAuthor((state.docMeta && state.docMeta.author) || BRAND_AUTHOR);
      pdfLibDoc.setCreator(BRAND_PRODUCER);
      pdfLibDoc.setProducer(BRAND_PRODUCER);
    } catch (_) {}
  }

  function closeAllPopovers() {
    if (el.moreMenu) { el.moreMenu.hidden = true; el.btnMoreMenu.setAttribute('aria-expanded', 'false'); }
    if (el.drawMenu) { el.drawMenu.hidden = true; el.btnDrawMenu.setAttribute('aria-expanded', 'false'); }
    if (el.colorPopover) { el.colorPopover.hidden = true; el.btnColorPop.setAttribute('aria-expanded', 'false'); }
  }

  // ==========================================================================
  // STUDIO EDIT MODE & LIVE COLOR / DIMENSIONS SYNCHRONIZATION
  // ==========================================================================
  function setEditMode(on) {
    const next = !!on && !!state.pdfDoc;
    if (!next) {
      commitInlineEditor(true);
      clearSelection();
      if (state.tool !== 'measure' && state.tool !== 'eyedrop') state.tool = 'select';
    }
    state.editMode = next;
    el.btnEditMode.classList.toggle('active', next);
    el.btnEditMode.setAttribute('aria-pressed', String(next));
    el.toolStrip.hidden = !next;
    el.editDimBar.hidden = !(next || state.tool === 'measure');
    if (next) {
      setTool(state.tool === 'measure' || state.tool === 'eyedrop' ? state.tool : 'select', true);
    } else {
      applyToolClassesToAllPages();
    }
    updateDimensionsUI();
    if (state.fitWidth && state.pdfDoc) {
      setTimeout(() => rescaleAllPagesForZoom(computeAutoFitZoom(state.pageBaseW, state.pageBaseH)), 40);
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
    updateDimensionsUI();
    updateFooterSummary();
    updatePageBadges();
    if (state.prepress && !el.prepressRail.hidden) renderPrepressPanels();
    redrawVisibleAnnotations();
  }

  function syncColorControlsUI(hex) {
    const clean = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex.toUpperCase() : '#000000';
    state.color = clean;
    el.activeColorSwatch.style.background = clean;
    el.inpCustomColor.value = clean;
    el.inpHexColor.value = clean;
    const cm = PP ? PP.hexToApproxCmyk(clean) : { c: 0, m: 0, y: 0, k: 100, tac: 100 };
    el.activeColorCmyk.textContent = `${cm.c}/${cm.m}/${cm.y}/${cm.k}`;
    el.lblPopCmyk.textContent = `CMYK ≈ C${cm.c} M${cm.m} Y${cm.y} K${cm.k} · TAC ${cm.tac}%`;
    el.inkPalette.querySelectorAll('.ink-dot').forEach((d) => {
      d.classList.toggle('active', (d.dataset.color || '').toUpperCase() === clean);
    });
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

  function clearSelection() {
    const prev = state.selectedPageIdx;
    state.selectedIds = [];
    state.selectedPageIdx = -1;
    if (prev >= 0) drawAnnotationsForPage(prev);
    updateDimensionsUI();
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
      const b = measureAnnoBox(ctx, a, W, H);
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

    // Selected Object Transform Inputs
    if (selAnnos.length > 0 && state.selectedPageIdx >= 0) {
      const b = getSelectionBoundsPt(state.selectedPageIdx, selAnnos);
      if (b) {
        el.selTransformGroup.hidden = false;
        el.lblSelScope.textContent = selAnnos.length > 1 ? `ΣΥΝΟΛΟ (${selAnnos.length})` : 'ΕΠΙΛΟΓΗ';
        if (document.activeElement !== el.inpSelX) el.inpSelX.value = fmtDim(b.xPt);
        if (document.activeElement !== el.inpSelY) el.inpSelY.value = fmtDim(b.yPt);
        if (document.activeElement !== el.inpSelW) el.inpSelW.value = fmtDim(b.wPt);
        if (document.activeElement !== el.inpSelH) el.inpSelH.value = fmtDim(b.hPt);
        const single = selAnnos.length === 1 ? selAnnos[0] : null;
        if (document.activeElement !== el.inpSelRot) el.inpSelRot.value = String(Math.round((single && single.rot) || 0));
        el.inpSelRot.disabled = !single;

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
          if (single.type === 'text') {
            el.btnTextBold.classList.toggle('active', single.bold !== false);
            el.btnTextItalic.classList.toggle('active', !!single.italic);
            el.btnTextBg.classList.toggle('active', !!single.bg);
            if (single.font) el.selFontFamily.value = single.font;
          }
        }
      }
    } else if (hoverLineDims) {
      el.selTransformGroup.hidden = true;
      el.measureReadoutGroup.hidden = false;
      el.lblMeasureLive.textContent = `Κείμενο PDF: ${fmtDim(hoverLineDims.wPt)} × ${fmtDim(hoverLineDims.hPt)} ${u} · X ${fmtDim(hoverLineDims.xPt)}, Y ${fmtDim(hoverLineDims.yPt)} ${u}`;
    } else {
      el.selTransformGroup.hidden = true;
      if (state.tool !== 'measure') el.measureReadoutGroup.hidden = true;
    }

    el.measureReadoutGroup.hidden = state.tool !== 'measure' && !hoverLineDims;
  }

  function applyNumericTransformFromInputs() {
    const selAnnos = getSelectedAnnos();
    if (!selAnnos.length || state.selectedPageIdx < 0) return;
    const view = state.pageViews[state.selectedPageIdx];
    if (!view) return;
    const cur = getSelectionBoundsPt(state.selectedPageIdx, selAnnos);
    if (!cur) return;

    const nx = ptFromUnitInput(parseFloat(el.inpSelX.value) || 0) / view.baseW;
    const ny = ptFromUnitInput(parseFloat(el.inpSelY.value) || 0) / view.baseH;
    const nw = Math.max(0.004, ptFromUnitInput(parseFloat(el.inpSelW.value) || 1) / view.baseW);
    const nh = Math.max(0.004, ptFromUnitInput(parseFloat(el.inpSelH.value) || 1) / view.baseH);
    const rotDeg = clamp(parseFloat(el.inpSelRot.value) || 0, -180, 180);

    pushUndo(state.selectedPageIdx);
    const dx = nx - cur.nx;
    const dy = ny - cur.ny;
    const sx = cur.nw > 0.0001 ? nw / cur.nw : 1;
    const sy = cur.nh > 0.0001 ? nh / cur.nh : 1;

    if (selAnnos.length === 1) {
      const a = selAnnos[0];
      a.rot = rotDeg;
      if (a.type === 'text') {
        a.x = nx;
        a.y = ny;
        if (Math.abs(sy - 1) > 0.015) a.size = clamp(Math.round((a.size || 16) * sy), 6, 120);
      } else if (a.type === 'pen' && a.pts) {
        a.pts = a.pts.map(([px, py]) => [nx + (px - cur.nx) * sx, ny + (py - cur.ny) * sy]);
      } else if (a.type === 'arrow') {
        a.x1 = nx + (a.x1 - cur.nx) * sx; a.y1 = ny + (a.y1 - cur.ny) * sy;
        a.x2 = nx + (a.x2 - cur.nx) * sx; a.y2 = ny + (a.y2 - cur.ny) * sy;
      } else {
        a.x = nx; a.y = ny; a.w = nw; a.h = nh;
      }
    } else {
      for (const a of selAnnos) {
        if (a.type === 'pen' && a.pts) {
          a.pts = a.pts.map(([px, py]) => [px + dx, py + dy]);
        } else if (a.type === 'arrow') {
          a.x1 += dx; a.y1 += dy; a.x2 += dx; a.y2 += dy;
        } else {
          a.x += dx; a.y += dy;
        }
      }
    }
    drawAnnotationsForPage(state.selectedPageIdx);
    updateDimensionsUI();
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

  // ==========================================================================
  // PDF LOADING & CONTINUOUS VIRTUALIZED MULTI-PAGE RENDERER
  // ==========================================================================
  async function loadPdfBytes(bytes, fileName, options = {}) {
    if (!window.pdfjsLib) {
      showToast('Σφάλμα: Δεν φορτώθηκε η μηχανή pdf.js');
      return;
    }
    commitInlineEditor(false);
    try {
      setStatus('Φόρτωση PDF…');
      // Load new document FIRST before releasing old doc so a bad file never blanks the active PDF!
      const copy = new Uint8Array(bytes);
      const loadingTask = window.pdfjsLib.getDocument({ isEvalSupported: false, data: copy.slice() });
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

      state.pdfBytes = copy;
      state.pdfDoc = doc;
      state.fileName = ensurePdfExt(fileName || state.fileName);
      state.hasDiskPath = !!options.hasDiskPath;
      state.pageCount = doc.numPages;
      state.pageRotations = Array.from({ length: doc.numPages }, () => 0);
      state.currentPage = clamp(options.keepPage || 1, 1, doc.numPages);
      state.selectedIds = [];
      state.selectedPageIdx = -1;
      state.measureLine = null;
      state.searchIndexCache.clear();
      state.searchMatches = [];
      state.searchIdx = -1;
      el.lblSearchCount.textContent = '';

      if (!options.keepAnnotations) {
        state.annotations = Array.from({ length: doc.numPages }, () => []);
        state.undoStack = Array.from({ length: doc.numPages }, () => []);
        state.redoStack = Array.from({ length: doc.numPages }, () => []);
        state.watermark = null;
        state.pageNumbers = null;
        state.dirty = !!options.markDirty;
      }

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

      await buildAllPageStages(true);
      if (state.currentPage > 1) goToPage(state.currentPage, false);
      else el.deskViewport.scrollTop = 0;

      buildThumbnails();
      refreshCommentsUI();
      updateUndoButtons();
      updateFooterSummary();

      // Kick off lightweight non-blocking Prepress & Preflight scan!
      runPrepressScan(copy);
    } catch (err) {
      console.error('loadPdfBytes error:', err);
      showToast('Αδυναμία ανοίγματος PDF (ίσως είναι προστατευμένο ή κατεστραμμένο).');
      setStatus('Σφάλμα φόρτωσης PDF');
    }
  }

  async function createBlankA4Pdf() {
    const doc = await window.PDFLib.PDFDocument.create();
    doc.addPage([595.28, 841.89]);
    stampPdfMetadata(doc);
    const bytes = await doc.save();
    await loadPdfBytes(bytes, 'NillyDoc_A4.pdf', { hasDiskPath: false, markDirty: true });
    showToast('Δημιουργήθηκε κενό έγγραφο A4');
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
      v.annoCanvas.classList.remove('drawing-mode', 'text-mode', 'move-mode', 'eyedrop-mode');
      if (state.tool === 'eyedrop') v.annoCanvas.classList.add('eyedrop-mode');
      else if (state.tool === 'select') v.annoCanvas.classList.add('move-mode');
      else if (state.tool === 'text' || state.tool === 'edittext' || state.tool === 'note') v.annoCanvas.classList.add('text-mode');
      else v.annoCanvas.classList.add('drawing-mode');

      // In calm Reader mode, native text selection works effortlessly! In Edit Select mode, allow marquee/object dragging cleanly!
      v.textLayer.classList.toggle('selectable', !state.editMode && state.tool === 'select');
      v.textLayer.classList.toggle('text-edit-mode', state.editMode && state.tool === 'text');
      v.textLayer.classList.toggle('edit-all-mode', state.editMode && state.tool === 'edittext');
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
    el.thumbList.innerHTML = '';
    if (!state.pdfDoc) return;
    for (let p = 1; p <= state.pageCount; p++) {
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
      renderThumbCanvas(p, cv);
    }
  }

  async function renderThumbCanvas(pageNum, canvas) {
    try {
      if (!state.pdfDoc || !canvas) return;
      const seq = (canvas._thumbSeq = (canvas._thumbSeq || 0) + 1);
      if (canvas._thumbTask) {
        const old = canvas._thumbTask;
        canvas._thumbTask = null;
        try { old.cancel(); } catch (_) {}
        try { await old.promise; } catch (_) {}
      }
      if (seq !== canvas._thumbSeq || !state.pdfDoc) return;
      const page = await state.pdfDoc.getPage(pageNum);
      if (seq !== canvas._thumbSeq || !state.pdfDoc) return;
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
      const bytes = state.pdfBytes;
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
    const doc = await window.PDFLib.PDFDocument.load(state.pdfBytes);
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
      const pdfDoc = await window.PDFLib.PDFDocument.load(state.pdfBytes);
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
      const baseDoc = await window.PDFLib.PDFDocument.load(state.pdfBytes);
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

  function fontSpecForAnno(a, sf) {
    const fs = (a.size || 16) * sf;
    const weight = a.bold === false ? '400' : '600';
    const italic = a.italic ? 'italic ' : '';
    const fam = FONT_MAP[a.font || 'sans'] || FONT_MAP.sans;
    return `${italic}${weight} ${fs}px ${fam}`;
  }

  function measureAnnoBox(ctx, a, W, H) {
    const sf = W / REF_PAGE_WIDTH;
    if (a.type === 'text') {
      const fs = (a.size || 16) * sf;
      ctx.save();
      ctx.font = fontSpecForAnno(a, sf);
      const lines = String(a.text || '').split('\n');
      let maxW = 36 * sf;
      for (const ln of lines) maxW = Math.max(maxW, ctx.measureText(ln).width);
      ctx.restore();
      const lh = fs * 1.28;
      let bx = a.x * W, by = a.y * H;
      let bw = maxW + 10 * sf, bh = Math.max(lh, lines.length * lh) + 4 * sf;
      if (a.coverBox) {
        const cx = a.coverBox.x * W, cy = a.coverBox.y * H;
        const cw = a.coverBox.w * W, ch = a.coverBox.h * H;
        const rX = Math.max(bx + bw, cx + cw), rY = Math.max(by + bh, cy + ch);
        bx = Math.min(bx, cx); by = Math.min(by, cy);
        bw = rX - bx; bh = rY - by;
      }
      return { x: bx, y: by, w: bw, h: bh };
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
    if (a.type === 'arrow') {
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
    return ['text', 'whiteout', 'rect', 'ellipse', 'highlight', 'sign', 'image', 'stamp'].includes(a.type);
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

    for (const a of list) {
      if (opts.hideId && a.id === opts.hideId) continue;
      if (a.type === 'note') {
        if (opts.embedNotes) drawEmbeddedStickyNote(ctx, a, W, H, sf);
        continue;
      }

      ctx.save();
      if (a.opacity !== undefined && a.opacity < 100) {
        ctx.globalAlpha = clamp(a.opacity / 100, 0.05, 1);
      }

      // Optional Rotation around item center
      if (a.rot && Math.abs(a.rot) > 0.1) {
        const mb = measureAnnoBox(ctx, a, W, H);
        ctx.translate(mb.x + mb.w / 2, mb.y + mb.h / 2);
        ctx.rotate((a.rot * Math.PI) / 180);
        ctx.translate(-(mb.x + mb.w / 2), -(mb.y + mb.h / 2));
      }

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
        if (a.filled) {
          ctx.fillStyle = a.color || '#000000';
          ctx.fillRect(bx, by, bw, bh);
        } else {
          ctx.strokeStyle = a.color || '#000000';
          ctx.lineWidth = Math.max(1, (a.stroke || 2) * sf);
          ctx.strokeRect(bx, by, bw, bh);
        }
      } else if (a.type === 'ellipse') {
        const bx = Math.min(a.x, a.x + a.w) * W, by = Math.min(a.y, a.y + a.h) * H;
        const bw = Math.abs(a.w) * W, bh = Math.abs(a.h) * H;
        ctx.beginPath();
        ctx.ellipse(bx + bw / 2, by + bh / 2, Math.max(1, bw / 2), Math.max(1, bh / 2), 0, 0, Math.PI * 2);
        if (a.filled) {
          ctx.fillStyle = a.color || '#000000';
          ctx.fill();
        } else {
          ctx.strokeStyle = a.color || '#000000';
          ctx.lineWidth = Math.max(1, (a.stroke || 2) * sf);
          ctx.stroke();
        }
      } else if (a.type === 'arrow') {
        const x1 = a.x1 * W, y1 = a.y1 * H, x2 = a.x2 * W, y2 = a.y2 * H;
        const lw = Math.max(1.5, (a.stroke || 2.5) * sf);
        ctx.strokeStyle = a.color || '#DC2626';
        ctx.fillStyle = a.color || '#DC2626';
        ctx.lineWidth = lw; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const head = Math.max(11 * sf, lw * 4.2);
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6.5), y2 - head * Math.sin(angle - Math.PI / 6.5));
        ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6.5), y2 - head * Math.sin(angle + Math.PI / 6.5));
        ctx.closePath(); ctx.fill();
      } else if (a.type === 'pen' && a.pts && a.pts.length > 1) {
        ctx.strokeStyle = a.color || '#DC2626';
        ctx.lineWidth = Math.max(1.2, (a.stroke || 2.5) * sf);
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(a.pts[0][0] * W, a.pts[0][1] * H);
        for (let i = 1; i < a.pts.length; i++) ctx.lineTo(a.pts[i][0] * W, a.pts[i][1] * H);
        ctx.stroke();
      } else if (a.type === 'text') {
        const fs = (a.size || 16) * sf;
        ctx.font = fontSpecForAnno(a, sf);
        ctx.textBaseline = 'top';
        const lines = String(a.text || '').split('\n');
        const lh = fs * 1.28;
        if (a.coverBox) {
          ctx.fillStyle = a.bg || '#FFFFFF';
          const pad = 2.5 * sf;
          ctx.fillRect(a.coverBox.x * W - pad, a.coverBox.y * H - pad, a.coverBox.w * W + pad * 2, a.coverBox.h * H + pad * 2);
        }
        if (a.bg) {
          let maxW = 20 * sf;
          for (const ln of lines) maxW = Math.max(maxW, ctx.measureText(ln).width);
          ctx.fillStyle = a.bg;
          ctx.fillRect(a.x * W - 2 * sf, a.y * H - 1 * sf, maxW + 10 * sf, lines.length * lh + 4 * sf);
        }
        ctx.fillStyle = a.color || '#000000';
        lines.forEach((ln, i) => ctx.fillText(ln, a.x * W + 2 * sf, a.y * H + i * lh + 1 * sf));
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
          ctx.drawImage(img, bx, by, Math.abs(a.w) * W, Math.abs(a.h) * H);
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

    // ACTIVE SELECTION FRAME (Nilly Orange #FC961F + 8 Handles + Live Floating mm HUD!)
    if (opts.selectedIds && opts.selectedIds.length && opts.view) {
      const selItems = list.filter((it) => opts.selectedIds.includes(it.id) && it.type !== 'note');
      if (selItems.length) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        ctx.save();
        for (const sel of selItems) {
          const box = measureAnnoBox(ctx, sel, W, H);
          minX = Math.min(minX, box.x); minY = Math.min(minY, box.y);
          maxX = Math.max(maxX, box.x + box.w); maxY = Math.max(maxY, box.y + box.h);
          ctx.strokeStyle = '#FC961F';
          ctx.lineWidth = Math.max(1.5, 1.8 * sf);
          ctx.setLineDash([5 * sf, 3 * sf]);
          ctx.strokeRect(box.x - 3 * sf, box.y - 3 * sf, box.w + 6 * sf, box.h + 6 * sf);
          ctx.setLineDash([]);
        }

        // Combined bounding box for multi-selection OR 8 resize handles for single resizable item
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
        }
        ctx.restore();

        // Floating Live Dimension HUD right above the selection!
        const wPt = (combBox.w / W) * opts.view.baseW;
        const hPt = (combBox.h / H) * opts.view.baseH;
        const xPt = (combBox.x / W) * opts.view.baseW;
        const yPt = (combBox.y / H) * opts.view.baseH;
        const prefix = selItems.length > 1 ? `Σύνολο (${selItems.length}): ` : '';
        const hudText = `${prefix}${fmtDim(wPt)} × ${fmtDim(hPt)} ${state.unit}  ·  X ${fmtDim(xPt)}  Y ${fmtDim(yPt)}`;
        drawHudPill(ctx, combBox.x, combBox.y - 28 * sf, hudText, sf);
      }
    }

    // Live Draft Dimension HUD while drawing a new shape/whiteout!
    if (opts.drawOverlays && state.draftAnno && state.dragPageIdx === (opts.pageNum - 1) && opts.view) {
      const db = measureAnnoBox(ctx, state.draftAnno, W, H);
      if (db.w > 4 || db.h > 4) {
        const wPt = (db.w / W) * opts.view.baseW;
        const hPt = (db.h / H) * opts.view.baseH;
        drawHudPill(ctx, db.x, db.y - 26 * sf, `${fmtDim(wPt)} × ${fmtDim(hPt)} ${state.unit}`, sf);
      }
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

  function openPdfLineEditor(view, lineEl) {
    if (!state.editMode) setEditMode(true);
    const nx = parseFloat(lineEl.dataset.nx), ny = parseFloat(lineEl.dataset.ny);
    const nw = parseFloat(lineEl.dataset.nw) || 0.14, nh = parseFloat(lineEl.dataset.nh) || 0.026;
    const estFs = clamp(parseInt(lineEl.dataset.fs, 10) || state.strokeSize, 7, 72);
    const isBold = lineEl.dataset.bold === '1';
    const sampled = sampleTextColors(view, nx, ny, nw, nh);

    state.textBold = isBold;
    el.btnTextBold.classList.toggle('active', isBold);
    syncColorControlsUI(sampled.fg);

    const padX = 0.004, padTop = nh * 0.10, padBot = nh * 0.22;
    openInlineEditor({
      pageIdx: view.pageIdx,
      initialText: lineEl.dataset.text || lineEl.textContent || '',
      x: nx, y: ny, size: estFs, color: sampled.fg, bold: isBold, italic: false, font: state.fontFamily,
      bg: sampled.bg,
      coverBox: { x: Math.max(0, nx - padX), y: Math.max(0, ny - padTop), w: Math.min(1 - Math.max(0, nx - padX), nw + padX * 2), h: nh + padTop + padBot }
    });
  }

  function findEditLineAt(view, nx, ny) {
    for (const ln of view.textLayer.querySelectorAll('.edit-line')) {
      const lx = parseFloat(ln.dataset.nx), ly = parseFloat(ln.dataset.ny);
      const lw = parseFloat(ln.dataset.nw), lh = parseFloat(ln.dataset.nh);
      if (nx >= lx - 0.006 && nx <= lx + lw + 0.006 && ny >= ly - 0.006 && ny <= ly + lh + 0.008) return ln;
    }
    return null;
  }

  function openInlineEditor(opts) {
    commitInlineEditor(true);
    const view = state.pageViews[opts.pageIdx];
    if (!view) return;

    const ta = document.createElement('textarea');
    ta.className = 'inline-editor';
    ta.value = opts.initialText || '';
    ta.placeholder = 'Γράψε κείμενο… (Enter = OK)';
    ta.rows = Math.max(1, (opts.initialText || '').split('\n').length);

    const sf = view.stageW / REF_PAGE_WIDTH;
    const size = opts.size || state.strokeSize;
    const color = opts.color || state.color;
    const bold = opts.bold !== undefined ? opts.bold : state.textBold;
    const italic = opts.italic !== undefined ? opts.italic : state.textItalic;
    const font = opts.font || state.fontFamily;
    const bg = opts.bg !== undefined ? opts.bg : (state.textBg ? '#FFFFFF' : null);

    ta.style.left = (opts.x * 100) + '%';
    ta.style.top = (opts.y * 100) + '%';
    ta.style.fontSize = Math.max(10, size * sf) + 'px';
    ta.style.fontWeight = bold ? '600' : '400';
    ta.style.fontStyle = italic ? 'italic' : 'normal';
    ta.style.fontFamily = FONT_MAP[font] || FONT_MAP.sans;
    ta.style.color = color;
    ta.style.background = bg || 'rgba(255, 255, 255, 0.92)';

    const autoSize = () => {
      const lines = (ta.value || ta.placeholder).split('\n');
      const longest = Math.max(8, ...lines.map((l) => l.length));
      ta.style.width = Math.min(view.stageW - opts.x * view.stageW - 6, Math.max(110, longest * size * sf * 0.68 + 26)) + 'px';
      ta.style.height = 'auto';
      ta.style.height = Math.max(26, ta.scrollHeight + 2) + 'px';
    };

    ta.addEventListener('input', autoSize);
    ta.addEventListener('pointerdown', (e) => e.stopPropagation());
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitInlineEditor(true); }
      else if (e.key === 'Escape') { e.preventDefault(); commitInlineEditor(false); }
    });

    view.stageEl.appendChild(ta);
    state.inlineEditor = { el: ta, pageIdx: opts.pageIdx, existingId: opts.existingId || null, x: opts.x, y: opts.y, size, color, bold, italic, font, bg, coverBox: opts.coverBox || null };
    if (opts.existingId) drawAnnotationsForPage(opts.pageIdx);
    autoSize();
    setTimeout(() => { ta.focus(); if (opts.initialText) ta.select(); }, 10);
  }

  function commitInlineEditor(save = true) {
    const ed = state.inlineEditor;
    if (!ed) return;
    const val = ed.el.value.trim();
    ed.el.remove();
    state.inlineEditor = null;

    if (save) {
      const list = getPageAnnos(ed.pageIdx);
      if (ed.existingId) {
        const idx = list.findIndex((x) => x.id === ed.existingId);
        if (idx >= 0) {
          pushUndo(ed.pageIdx);
          if (!val) {
            list.splice(idx, 1);
            state.selectedIds = state.selectedIds.filter((id) => id !== ed.existingId);
          } else {
            Object.assign(list[idx], { text: val, size: ed.size, color: ed.color, bold: ed.bold, italic: ed.italic, font: ed.font, bg: ed.bg });
          }
        }
      } else if (val) {
        pushUndo(ed.pageIdx);
        const item = {
          id: uid(), type: 'text', x: ed.x, y: ed.y, text: val, color: ed.color,
          size: ed.size, bold: ed.bold, italic: ed.italic, font: ed.font, bg: ed.bg, coverBox: ed.coverBox, opacity: state.objOpacity, rot: 0
        };
        list.push(item);
        state.selectedPageIdx = ed.pageIdx;
        state.selectedIds = [item.id];
      }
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
  // PER-PAGE POINTER INTERACTION (8-Handle Resize, Multi-Select, Ruler, Eyedrop)
  // ==========================================================================
  function getNormPoint(view, e) {
    const rect = view.annoCanvas.getBoundingClientRect();
    return { x: clamp((e.clientX - rect.left) / rect.width, 0, 1), y: clamp((e.clientY - rect.top) / rect.height, 0, 1) };
  }

  function hitTest8Handle(view, nx, ny, a) {
    if (!a || !isResizable(a)) return null;
    const cv = view.annoCanvas;
    const sf = cv.width / REF_PAGE_WIDTH;
    const box = measureAnnoBox(cv.getContext('2d'), a, cv.width, cv.height);
    const px = nx * cv.width, py = ny * cv.height;
    const tol = Math.max(14, 15 * sf);
    for (const h of get8Handles(box, sf)) {
      if (Math.abs(px - h.x) <= tol && Math.abs(py - h.y) <= tol) return h.id;
    }
    return null;
  }

  function hitTestAnno(view, nx, ny) {
    const cv = view.annoCanvas;
    const ctx = cv.getContext('2d');
    const px = nx * cv.width, py = ny * cv.height;
    const list = getPageAnnos(view.pageIdx);
    const pad = Math.max(8, (cv.width / REF_PAGE_WIDTH) * 8);
    for (let i = list.length - 1; i >= 0; i--) {
      const a = list[i];
      if (a.type === 'note') continue;
      const b = measureAnnoBox(ctx, a, cv.width, cv.height);
      if (px >= b.x - pad && px <= b.x + b.w + pad && py >= b.y - pad && py <= b.y + b.h + pad) return a;
    }
    return null;
  }

  function setTool(toolName, keepMode) {
    commitInlineEditor(true);
    if (!keepMode && toolName !== 'select' && toolName !== 'measure' && toolName !== 'eyedrop' && !state.editMode) {
      setEditMode(true);
    }
    state.tool = toolName;
    if (toolName !== 'measure') state.measureLine = null;
    el.editDimBar.hidden = !(state.editMode || toolName === 'measure');

    el.toolStrip.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tool === toolName);
    });
    const isSub = !!SUBTOOL_LABELS[toolName] && toolName !== 'measure';
    el.btnDrawMenu.classList.toggle('active', isSub);
    el.lblDrawTool.textContent = isSub ? SUBTOOL_LABELS[toolName] : 'Σχεδίαση';

    applyToolClassesToAllPages();
    if (toolName !== 'select') clearSelection();
    updateDimensionsUI();

    if (toolName === 'sign') openSignModal();
    else if (toolName === 'stamp') openModal(el.modalStamp);
    else if (toolName === 'image') { el.fileInsertImg.value = ''; el.fileInsertImg.click(); }
    else if (toolName === 'edittext') showToast('Κάνε κλικ σε οποιαδήποτε γραμμή κειμένου PDF για άμεση αλλαγή!');
    else if (toolName === 'measure') showToast('Χάρακας (mm): Σύρε πάνω στη σελίδα για μέτρηση ή κλικ σε εικόνα για DPI');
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

    // Check if cursor is directly over a known analyzed image or RGB object!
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

  function wireStagePointerEvents(view) {
    const stage = view.stageEl;

    stage.addEventListener('pointerdown', (e) => {
      if (!state.pdfDoc) return;
      if (e.target && e.target.closest && (e.target.closest('.note-pin') || e.target.closest('.inline-editor'))) return;
      if (state.spaceDown || e.button === 1) return;
      if (e.button && e.button !== 0) return;

      if (state.inlineEditor) {
        commitInlineEditor(true);
        if (state.tool === 'select') return;
      }

      const pageIdx = view.pageIdx;
      state.currentPage = view.pageNum;
      el.inpPageNum.value = String(view.pageNum);
      highlightActiveThumb(view.pageNum);
      const pt = getNormPoint(view, e);

      // Eyedropper / CMYK & TAC% Inspector
      if (state.tool === 'eyedrop') {
        e.preventDefault();
        const res = inspectEyedropAt(view, e, pt);
        if (res) {
          if (state.eyedropPickForStyle) {
            syncColorControlsUI(res.px.hex);
            applyStyleToSelection({ color: res.px.hex });
            state.eyedropPickForStyle = false;
            setTool('select', true);
            showToast(`Επιλέχθηκε χρώμα ${res.px.hex} (C${res.cm.c} M${res.cm.m} Y${res.cm.y} K${res.cm.k})`);
          } else {
            const clip = `C${res.cm.c} M${res.cm.m} Y${res.cm.y} K${res.cm.k} (TAC ${res.cm.tac}%) · ${res.px.hex}`;
            try { navigator.clipboard.writeText(clip); } catch (_) {}
            showToast(`Αντιγράφηκε: ${clip}`);
          }
        }
        return;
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

      // Select / Multi-Select / 8-Handle Resize
      if (state.tool === 'select') {
        if (!state.editMode) return; // Calm Reader mode: let user select/copy native PDF text effortlessly!

        const prevSelPage = state.selectedPageIdx;
        const singleSel = prevSelPage === pageIdx && state.selectedIds.length === 1
          ? getPageAnnos(pageIdx).find((x) => x.id === state.selectedIds[0]) : null;
        if (singleSel) {
          const handle = hitTest8Handle(view, pt.x, pt.y, singleSel);
          if (handle) {
            e.preventDefault();
            state.dragging = true;
            state.dragPageIdx = pageIdx;
            state.dragMode = 'resize';
            state.resizeHandle = handle;
            state.dragStartNorm = pt;
            state.dragOrigSnapshots = new Map([[singleSel.id, JSON.parse(JSON.stringify(singleSel))]]);
            pushUndo(pageIdx);
            try { stage.setPointerCapture(e.pointerId); } catch (_) {}
            return;
          }
        }

        const hit = hitTestAnno(view, pt.x, pt.y);
        if (hit) {
          e.preventDefault();
          try { window.getSelection().removeAllRanges(); } catch (_) {}
          if (e.shiftKey && state.selectedPageIdx === pageIdx) {
            if (state.selectedIds.includes(hit.id)) state.selectedIds = state.selectedIds.filter((id) => id !== hit.id);
            else state.selectedIds.push(hit.id);
          } else if (!state.selectedIds.includes(hit.id) || state.selectedPageIdx !== pageIdx) {
            state.selectedPageIdx = pageIdx;
            state.selectedIds = [hit.id];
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
        } else {
          // Marquee multi-select box!
          e.preventDefault();
          if (!e.shiftKey) clearSelection();
          state.dragging = true;
          state.dragPageIdx = pageIdx;
          state.dragMode = 'marquee';
          state.marquee = { pageIdx, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
          try { stage.setPointerCapture(e.pointerId); } catch (_) {}
          drawAnnotationsForPage(pageIdx);
        }
        return;
      }

      if (state.tool === 'text' || state.tool === 'edittext') {
        e.preventDefault();
        const hitAnno = hitTestAnno(view, pt.x, pt.y);
        if (hitAnno && hitAnno.type === 'text') {
          openInlineEditor({
            pageIdx, existingId: hitAnno.id, initialText: hitAnno.text, x: hitAnno.x, y: hitAnno.y,
            size: hitAnno.size, color: hitAnno.color, bold: hitAnno.bold, italic: hitAnno.italic, font: hitAnno.font, bg: hitAnno.bg, coverBox: hitAnno.coverBox
          });
          return;
        }
        const editLine = (e.target && e.target.closest && e.target.closest('.edit-line')) || findEditLineAt(view, pt.x, pt.y);
        if (editLine) { openPdfLineEditor(view, editLine); return; }
        openInlineEditor({
          pageIdx, initialText: '', x: pt.x, y: pt.y, size: state.strokeSize, color: state.color,
          bold: state.textBold, italic: state.textItalic, font: state.fontFamily, bg: state.textBg ? '#FFFFFF' : null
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

      // Drag-drawing tools: whiteout (smart bg match!), highlight, rect, ellipse, arrow, pen
      e.preventDefault();
      state.dragging = true;
      state.dragPageIdx = pageIdx;
      state.dragMode = 'draw';
      const strokeW = state.strokePt || 2.0;

      if (state.tool === 'pen') {
        state.draftAnno = { id: uid(), type: 'pen', color: state.color, stroke: strokeW, opacity: state.objOpacity, pts: [[pt.x, pt.y]] };
      } else if (state.tool === 'arrow') {
        state.draftAnno = { id: uid(), type: 'arrow', color: state.color, stroke: strokeW, opacity: state.objOpacity, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
      } else if (state.tool === 'whiteout') {
        // Smart Background-Matched Cover! Samples underlying paper color (works on beige/colored packaging labels too!)
        const bgSample = samplePixelRgb(view, pt.x, pt.y);
        const coverCol = (bgSample && (state.color === '#000000' || state.color === '#FFFFFF')) ? bgSample.hex : state.color;
        state.draftAnno = { id: uid(), type: 'whiteout', color: coverCol || '#FFFFFF', x: pt.x, y: pt.y, w: 0, h: 0, opacity: 100, rot: 0 };
      } else {
        state.draftAnno = {
          id: uid(), type: state.tool,
          color: state.tool === 'highlight' && state.color === '#000000' ? '#EAB308' : state.color,
          stroke: strokeW, filled: !!state.shapeFill, opacity: state.objOpacity, rot: 0,
          x: pt.x, y: pt.y, w: 0, h: 0
        };
      }
      try { stage.setPointerCapture(e.pointerId); } catch (_) {}
      drawAnnotationsForPage(pageIdx);
    });

    stage.addEventListener('pointermove', (e) => {
      const pt = getNormPoint(view, e);
      if (state.tool === 'eyedrop') {
        inspectEyedropAt(view, e, pt);
        return;
      }
      if (!state.dragging || state.dragPageIdx !== view.pageIdx) return;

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

      if (state.dragMode === 'draw' && state.draftAnno) {
        if (state.draftAnno.type === 'pen') state.draftAnno.pts.push([pt.x, pt.y]);
        else if (state.draftAnno.type === 'arrow') { state.draftAnno.x2 = pt.x; state.draftAnno.y2 = pt.y; }
        else {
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

      if (!state.dragOrigSnapshots) return;
      const dx = pt.x - state.dragStartNorm.x;
      const dy = pt.y - state.dragStartNorm.y;

      if (state.dragMode === 'move') {
        for (const sel of getSelectedAnnos(view.pageIdx)) {
          const orig = state.dragOrigSnapshots.get(sel.id);
          if (!orig) continue;
          if (sel.type === 'pen') sel.pts = orig.pts.map(([px, py]) => [px + dx, py + dy]);
          else if (sel.type === 'arrow') {
            sel.x1 = orig.x1 + dx; sel.y1 = orig.y1 + dy; sel.x2 = orig.x2 + dx; sel.y2 = orig.y2 + dy;
          } else { sel.x = orig.x + dx; sel.y = orig.y + dy; }
        }
        drawAnnotationsForPage(view.pageIdx);
        updateDimensionsUI();
      } else if (state.dragMode === 'resize' && state.selectedIds.length === 1) {
        const sel = getPageAnnos(view.pageIdx).find((x) => x.id === state.selectedIds[0]);
        const orig = sel && state.dragOrigSnapshots.get(sel.id);
        if (!sel || !orig) return;
        const h = state.resizeHandle || 'se';

        if (sel.type === 'text') {
          const sign = (h.includes('w') || h.includes('n')) ? -1 : 1;
          const deltaPx = (dx * sign + dy * sign) * REF_PAGE_WIDTH * 0.42;
          sel.size = clamp(Math.round((orig.size || 16) + deltaPx), 6, 120);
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
    });

    const endPtr = (e) => {
      if (!state.dragging || state.dragPageIdx !== view.pageIdx) return;
      state.dragging = false;
      try { stage.releasePointerCapture(e.pointerId); } catch (_) {}

      if (state.dragMode === 'measure' && state.measureLine) {
        const ml = state.measureLine;
        const dist = Math.hypot((ml.x2 - ml.x1) * view.baseW, (ml.y2 - ml.y1) * view.baseH);
        if (dist < 2 && state.prepress && state.prepress.images) {
          // Single-click in Measure mode inspects any clicked PDF raster image's dimensions & DPI!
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
      } else if (state.dragMode === 'marquee' && state.marquee) {
        const m = state.marquee;
        state.marquee = null;
        const x1 = Math.min(m.x1, m.x2), y1 = Math.min(m.y1, m.y2);
        const x2 = Math.max(m.x1, m.x2), y2 = Math.max(m.y1, m.y2);
        if ((x2 - x1) > 0.008 || (y2 - y1) > 0.008) {
          const cv = view.annoCanvas, ctx = cv.getContext('2d');
          const hits = [];
          for (const a of getPageAnnos(view.pageIdx)) {
            if (a.type === 'note') continue;
            const b = measureAnnoBox(ctx, a, cv.width, cv.height);
            const bx1 = b.x / cv.width, by1 = b.y / cv.height, bx2 = (b.x + b.w) / cv.width, by2 = (b.y + b.h) / cv.height;
            if (bx1 <= x2 && bx2 >= x1 && by1 <= y2 && by2 >= y1) hits.push(a.id);
          }
          if (hits.length) {
            state.selectedPageIdx = view.pageIdx;
            state.selectedIds = hits;
          }
        }
        drawAnnotationsForPage(view.pageIdx);
        updateDimensionsUI();
      } else if (state.dragMode === 'draw' && state.draftAnno) {
        const d = state.draftAnno;
        state.draftAnno = null;
        let valid = true;
        if (d.type === 'pen') valid = d.pts.length > 2;
        else if (d.type === 'arrow') valid = Math.hypot(d.x2 - d.x1, d.y2 - d.y1) > 0.012;
        else {
          if (d.w < 0) { d.x += d.w; d.w = Math.abs(d.w); }
          if (d.h < 0) { d.y += d.h; d.h = Math.abs(d.h); }
          valid = d.w > 0.006 && d.h > 0.005;
        }
        if (valid) {
          pushUndo(view.pageIdx);
          getPageAnnos(view.pageIdx).push(d);
          state.selectedPageIdx = view.pageIdx;
          state.selectedIds = [d.id];
        }
        drawAnnotationsForPage(view.pageIdx);
        updateDimensionsUI();
      }

      state.dragMode = null;
      state.resizeHandle = null;
      state.dragPageIdx = -1;
      state.dragOrigSnapshots = null;
    };
    stage.addEventListener('pointerup', endPtr);
    stage.addEventListener('pointercancel', endPtr);

    stage.addEventListener('dblclick', (e) => {
      if (!state.pdfDoc) return;
      if (e.target && e.target.closest && e.target.closest('.inline-editor')) return;
      const pt = getNormPoint(view, e);
      const hit = hitTestAnno(view, pt.x, pt.y);
      if (hit && hit.type === 'text') {
        if (!state.editMode) setEditMode(true);
        openInlineEditor({
          pageIdx: view.pageIdx, existingId: hit.id, initialText: hit.text, x: hit.x, y: hit.y,
          size: hit.size, color: hit.color, bold: hit.bold, italic: hit.italic, font: hit.font, bg: hit.bg, coverBox: hit.coverBox
        });
      } else if (hit && hit.type === 'stamp') {
        askPrompt('Επεξεργασία Σφραγίδας', hit.text, (val) => {
          pushUndo(view.pageIdx); hit.text = val; drawAnnotationsForPage(view.pageIdx);
        });
      } else if (state.editMode) {
        const editLine = (e.target && e.target.closest && e.target.closest('.edit-line')) || findEditLineAt(view, pt.x, pt.y);
        if (editLine) {
          try { window.getSelection().removeAllRanges(); } catch (_) {}
          openPdfLineEditor(view, editLine);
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

  function applyStyleToSelection(patch) {
    const selAnnos = getSelectedAnnos();
    if (!selAnnos.length || state.selectedPageIdx < 0) return;
    pushUndo(state.selectedPageIdx);
    for (const a of selAnnos) {
      if (patch.color !== undefined && a.color !== undefined) a.color = patch.color;
      if (patch.opacity !== undefined) a.opacity = patch.opacity;
      if (patch.stroke !== undefined && a.stroke !== undefined) a.stroke = patch.stroke;
      if (patch.filled !== undefined && (a.type === 'rect' || a.type === 'ellipse')) a.filled = patch.filled;
      if (patch.size !== undefined && a.type === 'text') a.size = patch.size;
      if (patch.bold !== undefined && a.type === 'text') a.bold = patch.bold;
      if (patch.italic !== undefined && a.type === 'text') a.italic = patch.italic;
      if (patch.font !== undefined && a.type === 'text') a.font = patch.font;
      if (patch.bg !== undefined && a.type === 'text') a.bg = patch.bg;
    }
    drawAnnotationsForPage(state.selectedPageIdx);
    updateDimensionsUI();
  }

  function duplicateSelected() {
    const selAnnos = getSelectedAnnos();
    if (!selAnnos.length || state.selectedPageIdx < 0) return;
    const idx = state.selectedPageIdx;
    pushUndo(idx);
    const list = getPageAnnos(idx);
    const newIds = [];
    for (const a of selAnnos) {
      const c = JSON.parse(JSON.stringify(a));
      c.id = uid();
      if (c.type === 'pen' && c.pts) c.pts = c.pts.map(([x, y]) => [x + 0.015, y + 0.015]);
      else if (c.type === 'arrow') { c.x1 += 0.015; c.y1 += 0.015; c.x2 += 0.015; c.y2 += 0.015; }
      else { c.x += 0.015; c.y += 0.015; }
      list.push(c);
      newIds.push(c.id);
    }
    state.selectedIds = newIds;
    drawAnnotationsForPage(idx);
    updateDimensionsUI();
  }

  function reorderSelectedLayer(dir) {
    if (state.selectedIds.length !== 1 || state.selectedPageIdx < 0) return;
    const idx = state.selectedPageIdx;
    const list = getPageAnnos(idx);
    const pos = list.findIndex((a) => a.id === state.selectedIds[0]);
    if (pos < 0) return;
    pushUndo(idx);
    const [item] = list.splice(pos, 1);
    if (dir > 0) list.push(item); else list.unshift(item);
    drawAnnotationsForPage(idx);
  }

  function nudgeSelected(dxMm, dyMm) {
    const selAnnos = getSelectedAnnos();
    if (!selAnnos.length || state.selectedPageIdx < 0) return;
    const view = state.pageViews[state.selectedPageIdx];
    if (!view) return;
    const dx = (dxMm * PP.MM_TO_PT) / view.baseW;
    const dy = (dyMm * PP.MM_TO_PT) / view.baseH;
    pushUndo(state.selectedPageIdx);
    for (const a of selAnnos) {
      if (a.type === 'pen' && a.pts) a.pts = a.pts.map(([x, y]) => [x + dx, y + dy]);
      else if (a.type === 'arrow') { a.x1 += dx; a.y1 += dy; a.x2 += dx; a.y2 += dy; }
      else { a.x += dx; a.y += dy; }
    }
    drawAnnotationsForPage(state.selectedPageIdx);
    updateDimensionsUI();
  }

  function deleteSelected() {
    if (!state.selectedIds.length || state.selectedPageIdx < 0) return;
    const idx = state.selectedPageIdx;
    const delSet = new Set(state.selectedIds);
    pushUndo(idx);
    state.annotations[idx] = getPageAnnos(idx).filter((a) => !delSet.has(a.id));
    clearSelection();
    drawAnnotationsForPage(idx);
  }

  function undo() {
    commitInlineEditor(false);
    const idx = state.currentPage - 1;
    const stack = state.undoStack[idx];
    if (!stack || !stack.length) return;
    if (!state.redoStack[idx]) state.redoStack[idx] = [];
    state.redoStack[idx].push(clonePageAnnos(state.annotations[idx]));
    state.annotations[idx] = stack.pop();
    clearSelection();
    drawAnnotationsForPage(idx); renderNotePinsForPage(idx); refreshCommentsUI(); updateUndoButtons();
  }

  function redo() {
    commitInlineEditor(false);
    const idx = state.currentPage - 1;
    const stack = state.redoStack[idx];
    if (!stack || !stack.length) return;
    state.undoStack[idx].push(clonePageAnnos(state.annotations[idx]));
    state.annotations[idx] = stack.pop();
    clearSelection();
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
  function openSignModal() { openModal(el.modalSign); clearSignPad(); renderSavedSigns(); }
  function clearSignPad() { el.signCanvas.getContext('2d').clearRect(0, 0, el.signCanvas.width, el.signCanvas.height); state.signHasInk = false; }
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
    const pdfDoc = await window.PDFLib.PDFDocument.load(state.pdfBytes, { ignoreEncryption: true });
    stampPdfMetadata(pdfDoc);
    const pages = pdfDoc.getPages();

    for (let i = 0; i < pages.length; i++) {
      const pg = pages[i];
      const extraRot = getPageExtraRot(i);
      if (extraRot) {
        pg.setRotation(window.PDFLib.degrees(((pg.getRotation().angle || 0) + extraRot) % 360));
      }
      if (opts.onlyPageIdx !== undefined && opts.onlyPageIdx !== i) continue;
      const list = state.annotations[i] || [];
      const hasDrawable = list.some((a) => a.type !== 'note' || opts.embedNotes)
        || !!(state.watermark && state.watermark.text) || !!state.pageNumbers;
      if (!hasDrawable) continue;

      const { width, height } = pg.getSize();
      const rot = (pg.getRotation().angle || 0) % 360;
      const swapped = rot === 90 || rot === 270;
      const visW = swapped ? height : width, visH = swapped ? width : height;

      const scale = 3.0; // Print-grade crisp overlay rasterization
      const cv = document.createElement('canvas');
      cv.width = Math.round(visW * scale); cv.height = Math.round(visH * scale);
      renderAnnoListToContext(cv.getContext('2d'), cv.width, cv.height, list, {
        embedNotes: !!opts.embedNotes, preloadedImages: await preloadAnnoImages(list), pageNum: i + 1, pageCount: pages.length
      });

      let finalCv = cv;
      if (rot !== 0) {
        finalCv = document.createElement('canvas');
        finalCv.width = Math.round(width * scale); finalCv.height = Math.round(height * scale);
        const rctx = finalCv.getContext('2d');
        rctx.translate(finalCv.width / 2, finalCv.height / 2);
        rctx.rotate((-rot * Math.PI) / 180);
        rctx.drawImage(cv, -cv.width / 2, -cv.height / 2);
      }

      const blob = await new Promise((r) => finalCv.toBlob(r, 'image/png'));
      const embedded = await pdfDoc.embedPng(new Uint8Array(await blob.arrayBuffer()));
      pg.drawImage(embedded, { x: 0, y: 0, width, height });
    }
    return await pdfDoc.save({ useObjectStreams: false });
  }

  async function buildCompressedPdfBytes(mode, embedNotes) {
    commitInlineEditor(true);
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
        renderAnnoListToContext(ctx, cv.width, cv.height, list, { embedNotes, preloadedImages: await preloadAnnoImages(list), pageNum: p, pageCount: state.pageCount });
      }
      const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', cfg.quality));
      cv.width = 0; cv.height = 0;
      try { if (typeof page.cleanup === 'function') page.cleanup(); } catch (_) {}
      if (!blob) throw new Error('Αποτυχία συμπίεσης σελίδας ' + p);
      const img = await outDoc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
      outDoc.addPage([vp1.width, vp1.height]).drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
    }
    el.btnConfirmSave.textContent = 'Δημιουργία PDF…';
    await new Promise((r) => setTimeout(r, 0));
    return await outDoc.save();
  }

  function browserDownloadBytes(bytes, safeName) {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const a = document.createElement('a'); a.href = url; a.download = safeName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    state.dirty = false;
    return true;
  }

  async function deliverOutputBytes(bytes, fileName, forceSaveAs = false, prePickedHandle = null) {
    const safeName = ensurePdfExt(fileName);
    if (prePickedHandle) {
      el.btnConfirmSave.textContent = 'Εγγραφή αρχείου…';
      const writable = await prePickedHandle.createWritable();
      await writable.write(bytes); await writable.close();
      state.fileName = ensurePdfExt(prePickedHandle.name || safeName);
      el.docFileName.textContent = state.fileName;
      state.dirty = false;
      return true;
    }
    const nameChanged = safeName.toLowerCase() !== ensurePdfExt(state.fileName || '').toLowerCase();
    if (DESKTOP_MODE && SESSION_TOKEN && !forceSaveAs && state.hasDiskPath && !nameChanged) {
      el.btnConfirmSave.textContent = 'Αποθήκευση…';
      try {
        const resp = await fetch(`/api/save?t=${encodeURIComponent(SESSION_TOKEN)}`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: bytes });
        if (resp.ok) {
          const savedName = resp.headers.get('X-Saved-Name');
          if (savedName) { state.fileName = decodeURIComponent(savedName); el.docFileName.textContent = state.fileName; }
          state.dirty = false;
          return true;
        }
      } catch (_) {}
    }
    el.btnConfirmSave.textContent = 'Λήψη αρχείου…';
    return browserDownloadBytes(bytes, safeName);
  }

  async function executeSave(forceSaveAs = false) {
    if (!state.pdfBytes) return;
    const origSize = state.pdfBytes.byteLength;
    const targetName = ensurePdfExt(el.inpSaveName.value || state.fileName);
    const embedNotes = !!el.chkEmbedNotes.checked;
    const nameChanged = targetName.toLowerCase() !== ensurePdfExt(state.fileName || '').toLowerCase();
    const needsPicker = forceSaveAs || !DESKTOP_MODE || !state.hasDiskPath || nameChanged;

    let pickedHandle = null;
    if (needsPicker && typeof window.showSaveFilePicker === 'function') {
      try {
        pickedHandle = await window.showSaveFilePicker({ suggestedName: targetName, types: [{ description: 'PDF Document', accept: { 'application/pdf': ['.pdf'] } }] });
      } catch (pickErr) {
        if (pickErr && pickErr.name === 'AbortError') return;
        pickedHandle = null;
      }
    }

    const origLabel = el.btnConfirmSave.textContent;
    el.btnConfirmSave.disabled = true; el.btnSaveAsDesktop.disabled = true;
    el.btnConfirmSave.textContent = 'Προετοιμασία…';
    try {
      const outBytes = state.saveMode === 'vector' ? await buildVectorPdfBytes({ embedNotes }) : await buildCompressedPdfBytes(state.saveMode, embedNotes);
      const finalName = pickedHandle && pickedHandle.name ? ensurePdfExt(pickedHandle.name) : targetName;
      if (await deliverOutputBytes(outBytes, finalName, forceSaveAs, pickedHandle)) {
        closeModal(el.modalSave);
        const msg = state.saveMode === 'vector'
          ? `Αποθηκεύτηκε: ${finalName} (${formatBytes(outBytes.byteLength)})`
          : `Αποθηκεύτηκε: ${finalName} (${formatBytes(origSize)} → ${formatBytes(outBytes.byteLength)})`;
        showToast(msg, 4500);
      }
    } catch (err) {
      console.error('Save error:', err);
      showToast('Σφάλμα κατά την αποθήκευση PDF: ' + (err && err.message ? err.message : ''), 4500);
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

  async function exportPagesToImages(scope = 'current', fmt = 'png', dpi = 300) {
    commitInlineEditor(true);
    if (!state.pdfDoc) return;
    const base = state.fileName.replace(/\.pdf$/i, '');

    try {
      // Document / Text / Report exports
      if (fmt === 'txt') {
        const pgTexts = await extractDocumentTextPages();
        const body = pgTexts.map((t, i) => `--- Σελίδα ${i + 1} ---\r\n${t}`).join('\r\n\r\n');
        triggerBlobDownload(new Blob(['\uFEFF' + body], { type: 'text/plain;charset=utf-8' }), `${base}.txt`);
        showToast(`Εξήχθη κείμενο (${base}.txt)`);
        return;
      }
      if (fmt === 'rtf') {
        const pgTexts = await extractDocumentTextPages();
        const rtfBody = pgTexts.map((t, i) => (i > 0 ? '\\page\r\n' : '') + encodeRtfUnicode(t)).join('\r\n');
        const rtf = `{\\rtf1\\ansi\\ansicpg1253\\deff0{\\fonttbl{\\f0\\fnil\\fcharset161 Segoe UI;}}\\uc1\\f0\\fs22 ${rtfBody}}`;
        triggerBlobDownload(new Blob([rtf], { type: 'application/rtf' }), `${base}.rtf`);
        showToast(`Εξήχθη αρχείο Word (${base}.rtf)`);
        return;
      }
      if (fmt === 'report') {
        triggerBlobDownload(new Blob([buildPrepressHtmlReport()], { type: 'text/html;charset=utf-8' }), `${base}_prepress_report.html`);
        showToast(`Εξήχθη Prepress Report (${base}_prepress_report.html)`);
        return;
      }

      // Image & SVG exports (PNG, JPG, WebP, TIFF, BMP, SVG)
      const pages = scope === 'all' ? Array.from({ length: state.pageCount }, (_, i) => i + 1) : [state.currentPage];
      const scale = clamp(dpi / 72, 1.0, 8.34);
      const qual = clamp((state.expQuality || 92) / 100, 0.5, 1.0);
      const extMap = { png: 'png', jpeg: 'jpg', webp: 'webp', tiff: 'tif', bmp: 'bmp', svg: 'svg' };
      const ext = extMap[fmt] || 'png';

      for (const p of pages) {
        const page = await state.pdfDoc.getPage(p);
        const vp1 = getEffectiveViewport(page, p, 1);
        // Cap max dimension at 8192px so huge posters/banners never spike RAM at 600 DPI
        const safeScale = Math.min(scale, 8192 / Math.max(vp1.width, vp1.height, 1));
        const vp = getEffectiveViewport(page, p, safeScale);
        const cv = document.createElement('canvas');
        cv.width = Math.round(vp.width);
        cv.height = Math.round(vp.height);
        const ctx = cv.getContext('2d', { alpha: false });
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, cv.width, cv.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        const list = state.annotations[p - 1] || [];
        if (list.length || (state.watermark && state.watermark.text) || state.pageNumbers) {
          renderAnnoListToContext(ctx, cv.width, cv.height, list, { preloadedImages: await preloadAnnoImages(list), pageNum: p, pageCount: state.pageCount });
        }

        const outName = pages.length > 1 ? `${base}_p${p}.${ext}` : `${base}.${ext}`;
        if (fmt === 'tiff') {
          triggerBlobDownload(encodeCanvasToTiffBlob(cv, dpi), outName);
        } else if (fmt === 'bmp') {
          triggerBlobDownload(encodeCanvasToBmpBlob(cv, dpi), outName);
        } else if (fmt === 'svg') {
          const wMm = (vp1.width * PP.PT_TO_MM).toFixed(2);
          const hMm = (vp1.height * PP.PT_TO_MM).toFixed(2);
          const pngData = cv.toDataURL('image/png');
          const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${wMm}mm" height="${hMm}mm" viewBox="0 0 ${cv.width} ${cv.height}">\n  <image width="${cv.width}" height="${cv.height}" href="${pngData}" />\n</svg>`;
          triggerBlobDownload(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), outName);
        } else {
          const mime = fmt === 'jpeg' ? 'image/jpeg' : (fmt === 'webp' ? 'image/webp' : 'image/png');
          const blob = await new Promise((r) => cv.toBlob(r, mime, qual));
          if (blob) triggerBlobDownload(blob, outName);
        }
        cv.width = 0; cv.height = 0;
        if (pages.length > 1) await new Promise((r) => setTimeout(r, 180));
      }
      showToast(pages.length > 1 ? `Εξήχθησαν ${pages.length} σελίδες (${ext.toUpperCase()} ${dpi} DPI)` : `Εξήχθη: ${base}.${ext} (${dpi} DPI)`);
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
    window.addEventListener('beforeunload', () => { try { navigator.sendBeacon(`/api/bye?t=${encodeURIComponent(SESSION_TOKEN)}`); } catch (_) {} });
    try {
      const resp = await fetch(`/api/file?t=${encodeURIComponent(SESSION_TOKEN)}`);
      if (resp.status === 200) {
        const buf = await resp.arrayBuffer();
        const name = decodeURIComponent(resp.headers.get('X-File-Name') || 'document.pdf');
        if (buf.byteLength > 0) await loadPdfBytes(new Uint8Array(buf), name, { hasDiskPath: true });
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
    const syncExportOptsUI = () => {
      const isDoc = ['txt', 'rtf', 'report'].includes(state.expFmt);
      if (el.expRasterOpts) el.expRasterOpts.hidden = isDoc;
      if (el.expQualityRow) el.expQualityRow.hidden = !(state.expFmt === 'jpeg' || state.expFmt === 'webp');
    };
    const openExportModal = () => {
      if (!state.pdfDoc) return;
      syncExportOptsUI();
      el.lblExportImgsMeta.textContent = `Σύνολο ${state.pageCount} ${state.pageCount === 1 ? 'σελίδα' : 'σελίδες'} — διάλεξε μορφή εξαγωγής (PNG, JPG, WebP, TIFF, BMP, SVG, Word, TXT, Report)`;
      openModal(el.modalExportImgs);
    };
    if (el.btnRotRight) el.btnRotRight.addEventListener('click', (e) => { if (state.pdfDoc) handlePageAction(state.currentPage, e.shiftKey ? 'rotL' : 'rot'); });
    if (el.btnMenuRotAll) el.btnMenuRotAll.addEventListener('click', () => { closeAllPopovers(); if (state.pdfDoc) handlePageAction(state.currentPage, 'rotAll'); });
    if (el.btnExportTop) el.btnExportTop.addEventListener('click', openExportModal);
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
    document.addEventListener('click', (e) => {
      if (!el.moreMenuWrap.contains(e.target) && !el.drawMenuWrap.contains(e.target) && !el.colorMenuWrap.contains(e.target)) {
        closeAllPopovers();
      }
    });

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

    // Edit Ribbon Tools & Grouped Shapes Menu
    el.toolStrip.querySelectorAll('.tool-btn[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
    el.drawMenu.querySelectorAll('[data-subtool]').forEach((b) => b.addEventListener('click', () => {
      closeAllPopovers();
      const st = b.dataset.subtool;
      if (st === 'eyedrop') toggleEyedropperTool(false);
      else setTool(st);
    }));

    // Pro Color Popover & Typography Controls
    const setColorAll = (hex) => {
      syncColorControlsUI(hex);
      if (state.inlineEditor) { state.inlineEditor.color = state.color; state.inlineEditor.el.style.color = state.color; }
      applyStyleToSelection({ color: state.color });
    };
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
      state.strokePt = parseFloat(el.rngObjStroke.value) || 2.0;
      el.lblObjStroke.textContent = state.strokePt.toFixed(1) + ' pt';
      applyStyleToSelection({ stroke: state.strokePt });
    });
    el.chkShapeFill.addEventListener('change', () => {
      state.shapeFill = !!el.chkShapeFill.checked;
      applyStyleToSelection({ filled: state.shapeFill });
    });
    el.selFontFamily.addEventListener('change', () => {
      state.fontFamily = el.selFontFamily.value || 'sans';
      if (state.inlineEditor) { state.inlineEditor.font = state.fontFamily; state.inlineEditor.el.style.fontFamily = FONT_MAP[state.fontFamily]; }
      applyStyleToSelection({ font: state.fontFamily });
    });
    el.selStrokeSize.addEventListener('change', () => {
      state.strokeSize = parseInt(el.selStrokeSize.value, 10) || 16;
      if (state.inlineEditor) {
        const v = state.pageViews[state.inlineEditor.pageIdx];
        state.inlineEditor.size = state.strokeSize;
        if (v) state.inlineEditor.el.style.fontSize = Math.max(10, state.strokeSize * (v.stageW / REF_PAGE_WIDTH)) + 'px';
      }
      applyStyleToSelection({ size: state.strokeSize });
    });
    el.btnTextBold.addEventListener('click', () => {
      state.textBold = !state.textBold;
      el.btnTextBold.classList.toggle('active', state.textBold);
      if (state.inlineEditor) { state.inlineEditor.bold = state.textBold; state.inlineEditor.el.style.fontWeight = state.textBold ? '600' : '400'; }
      applyStyleToSelection({ bold: state.textBold });
    });
    el.btnTextItalic.addEventListener('click', () => {
      state.textItalic = !state.textItalic;
      el.btnTextItalic.classList.toggle('active', state.textItalic);
      if (state.inlineEditor) { state.inlineEditor.italic = state.textItalic; state.inlineEditor.el.style.fontStyle = state.textItalic ? 'italic' : 'normal'; }
      applyStyleToSelection({ italic: state.textItalic });
    });
    el.btnTextBg.addEventListener('click', () => {
      state.textBg = !state.textBg;
      el.btnTextBg.classList.toggle('active', state.textBg);
      if (state.inlineEditor) { state.inlineEditor.bg = state.textBg ? '#FFFFFF' : null; state.inlineEditor.el.style.background = state.textBg ? '#FFFFFF' : 'rgba(255,255,255,0.92)'; }
      applyStyleToSelection({ bg: state.textBg ? '#FFFFFF' : null });
    });

    el.btnUndo.addEventListener('click', undo);
    el.btnRedo.addEventListener('click', redo);
    el.btnEditPageBoxes.addEventListener('click', openPageBoxesModal);
    el.lblDimPage.addEventListener('click', openPageBoxesModal);

    // Live Numeric Dimensions & Transform Inputs
    [el.inpSelX, el.inpSelY, el.inpSelW, el.inpSelH, el.inpSelRot].forEach((inp) => {
      inp.addEventListener('change', applyNumericTransformFromInputs);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyNumericTransformFromInputs(); inp.blur(); } });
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

    // File Inputs & Drag/Drop
    el.fileOpenPdf.addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (f) await loadPdfBytes(new Uint8Array(await f.arrayBuffer()), f.name, { hasDiskPath: false });
    });
    el.fileMergePdf.addEventListener('change', (e) => mergePdfFiles(Array.from(e.target.files || [])));
    el.fileImgsToPdf.addEventListener('change', (e) => enqueueImagesForPdf(e.target.files));
    el.fileInsertImg.addEventListener('change', (e) => {
      const f = e.target.files[0]; if (!f) { setTool('select', true); return; }
      const r = new FileReader(); r.onload = () => { state.pendingImgSrc = r.result; placeImageOverlay(r.result, 'image', 0.5, 0.45, 0.32, state.currentPage - 1); };
      r.readAsDataURL(f);
    });

    let dragC = 0;
    window.addEventListener('dragenter', (e) => { e.preventDefault(); dragC++; el.dropTarget.classList.add('drop-active'); });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('dragleave', () => { dragC = Math.max(0, dragC - 1); if (dragC === 0) el.dropTarget.classList.remove('drop-active'); });
    window.addEventListener('drop', async (e) => {
      e.preventDefault(); dragC = 0; el.dropTarget.classList.remove('drop-active');
      const files = Array.from(e.dataTransfer?.files || []); if (!files.length) return;
      const pdfs = files.filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
      const imgs = files.filter((f) => /^image\//i.test(f.type) || /\.(jpe?g|png|webp|bmp)$/i.test(f.name));
      if (imgs.length) await enqueueImagesForPdf(imgs);
      else if (pdfs.length) {
        await loadPdfBytes(new Uint8Array(await pdfs[0].arrayBuffer()), pdfs[0].name, { hasDiskPath: false });
        if (pdfs.length > 1) await mergePdfFiles(pdfs.slice(1));
      }
    });

    // Zoom Wheel & Pan & Clipboard Paste
    el.deskViewport.addEventListener('wheel', (e) => {
      if (!state.pdfDoc || (!e.ctrlKey && !e.metaKey)) return;
      e.preventDefault(); state.fitWidth = false;
      rescaleAllPagesForZoom(state.zoom + (e.deltaY < 0 ? 0.12 : -0.12));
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

    el.btnSaveOpen.addEventListener('click', () => {
      commitInlineEditor(true); if (!state.pdfBytes) return;
      el.inpSaveName.value = state.fileName;
      el.lblSaveMeta.textContent = `Τρέχον μέγεθος: ${formatBytes(state.pdfBytes.byteLength)} · ${state.pageCount} σελίδες`;
      el.btnSaveAsDesktop.hidden = !DESKTOP_MODE;
      openModal(el.modalSave);
    });
    el.pdfSaveSizeGrid.querySelectorAll('.size-card').forEach((c) => c.addEventListener('click', () => { state.saveMode = c.dataset.mode; el.pdfSaveSizeGrid.querySelectorAll('.size-card').forEach((x) => x.classList.toggle('active', x === c)); }));
    el.btnConfirmSave.addEventListener('click', () => executeSave(false));
    el.btnSaveAsDesktop.addEventListener('click', () => executeSave(true));

    // Signature pad
    const sCtx = el.signCanvas.getContext('2d');
    const getSignPt = (e) => { const r = el.signCanvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * (el.signCanvas.width / r.width), y: (e.clientY - r.top) * (el.signCanvas.height / r.height) }; };
    el.signCanvas.addEventListener('pointerdown', (e) => { state.signDrawing = true; state.signHasInk = true; state.signLastPt = getSignPt(e); el.signCanvas.setPointerCapture(e.pointerId); });
    el.signCanvas.addEventListener('pointermove', (e) => {
      if (!state.signDrawing || !state.signLastPt) return;
      const pt = getSignPt(e);
      sCtx.strokeStyle = state.signInk; sCtx.lineWidth = 3.2; sCtx.lineCap = 'round'; sCtx.lineJoin = 'round';
      sCtx.beginPath(); sCtx.moveTo(state.signLastPt.x, state.signLastPt.y); sCtx.lineTo(pt.x, pt.y); sCtx.stroke();
      state.signLastPt = pt;
    });
    const endSign = () => { state.signDrawing = false; state.signLastPt = null; };
    el.signCanvas.addEventListener('pointerup', endSign); el.signCanvas.addEventListener('pointercancel', endSign);
    el.signInks.querySelectorAll('.ink-dot').forEach((d) => d.addEventListener('click', () => { state.signInk = d.dataset.color; el.signInks.querySelectorAll('.ink-dot').forEach((x) => x.classList.toggle('active', x === d)); }));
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
    el.expDpiRow.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => { state.expDpi = parseInt(b.dataset.dpi, 10) || 300; el.expDpiRow.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b)); }));
    if (el.rngExpQuality) el.rngExpQuality.addEventListener('input', () => {
      state.expQuality = parseInt(el.rngExpQuality.value, 10) || 92;
      if (el.lblExpQuality) el.lblExpQuality.textContent = state.expQuality + '%';
    });
    if (el.btnSaveToExport) el.btnSaveToExport.addEventListener('click', () => {
      closeModal(el.modalSave);
      openExportModal();
    });
    el.btnConfirmExportImgs.addEventListener('click', async () => { closeModal(el.modalExportImgs); await exportPagesToImages(state.expScope, state.expFmt, state.expDpi); });

    el.btnSaveDocMeta.addEventListener('click', () => {
      state.docMeta = { title: el.inpMetaTitle.value.trim(), author: el.inpMetaAuthor.value.trim() || BRAND_AUTHOR };
      state.dirty = true; closeModal(el.modalDocInfo); showToast('Ενημερώθηκαν τα μεταδεδομένα (θα γραφτούν στην Αποθήκευση)');
    });

    document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal($(b.dataset.close))));
    document.querySelectorAll('.modal-backdrop').forEach((bd) => bd.addEventListener('click', (e) => { if (e.target === bd) closeModal(bd); }));

    window.addEventListener('keyup', (e) => { if (e.code === 'Space' && state.spaceDown) { state.spaceDown = false; el.deskViewport.classList.remove('panning'); } });
    window.addEventListener('beforeunload', (e) => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });

    // Global Keyboard Shortcuts (Greek + English layout safe via e.code!)
    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const mod = e.ctrlKey || e.metaKey;
      const k = (e.key || '').toLowerCase();

      if (mod && (e.code === 'KeyF' || k === 'f')) { e.preventDefault(); openSearchBar(); return; }
      if (e.key === 'F3' && state.pdfDoc) {
        e.preventDefault();
        if (el.searchBar.hidden) openSearchBar();
        else if (state.searchMatches.length) { state.searchIdx = (state.searchIdx + (e.shiftKey ? -1 : 1) + state.searchMatches.length) % state.searchMatches.length; jumpToSearchMatch(); }
        return;
      }
      if (mod && (e.code === 'KeyS' || k === 's')) { e.preventDefault(); if (state.pdfBytes) el.btnSaveOpen.click(); return; }
      if (mod && (e.code === 'KeyO' || k === 'o')) { e.preventDefault(); triggerOpenPdf(); return; }
      if (mod && (e.code === 'KeyD' || k === 'd')) {
        e.preventDefault();
        if (state.editMode && state.selectedIds.length) duplicateSelected();
        else if (state.pdfDoc) openDocInfoModal();
        return;
      }
      if (mod && (e.code === 'Digit0' || e.code === 'Numpad0' || k === '0')) { e.preventDefault(); if (state.pdfDoc) { state.fitWidth = true; rescaleAllPagesForZoom(computeAutoFitZoom(state.pageBaseW, state.pageBaseH)); } return; }
      if (mod && (e.code === 'Digit1' || e.code === 'Numpad1' || k === '1')) { e.preventDefault(); if (state.pdfDoc) { state.fitWidth = false; rescaleAllPagesForZoom(1.0); } return; }
      if (mod && (e.code === 'KeyZ' || k === 'z') && !typing) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && (e.code === 'KeyY' || k === 'y') && !typing) { e.preventDefault(); redo(); return; }
      if (e.shiftKey && !mod && !typing && e.code === 'KeyP' && state.pdfDoc) {
        e.preventDefault();
        if (el.prepressRail.hidden) openPrepressRail(); else closePrepressRail();
        return;
      }

      if (e.key === 'Escape') {
        commitInlineEditor(false);
        closeAllPopovers();
        document.querySelectorAll('.modal-backdrop:not([hidden])').forEach((m) => closeModal(m));
        if (!el.searchBar.hidden) el.btnSearchClose.click();
        else if (state.tool !== 'select') setTool('select', true);
        else if (state.selectedIds.length) clearSelection();
        return;
      }

      if (typing || !state.pdfDoc) return;
      if (e.code === 'Space' && !e.repeat) { e.preventDefault(); state.spaceDown = true; el.deskViewport.classList.add('panning'); return; }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (state.selectedIds.length) { e.preventDefault(); deleteSelected(); }
        return;
      }

      // Precision mm arrow-key nudging when an object is selected in Edit Mode!
      if (state.editMode && state.selectedIds.length && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        const step = e.shiftKey ? 2.0 : 0.5;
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
        if (e.code === 'KeyG') { toggleTrimBleedOverlay(); return; }
        if (e.code === 'KeyL') { setTool('measure', true); return; }
        if (e.code === 'KeyK') { toggleEyedropperTool(false); return; }
        if (e.code === 'KeyE') {
          if (!state.editMode) setEditMode(true);
          setTool('edittext');
          return;
        }
        if (state.editMode) {
          const mapped = {
            KeyV: 'select', KeyT: 'text', KeyW: 'whiteout', KeyN: 'note',
            KeyH: 'highlight', KeyP: 'pen', KeyA: 'arrow', KeyR: 'rect', KeyO: 'ellipse',
            KeyS: 'sign', KeyM: 'stamp', KeyI: 'image'
          }[e.code];
          if (mapped) setTool(mapped);
        }
      }
    }, true);
  }

  bindEvents();
  initDesktopBridge();
})();
