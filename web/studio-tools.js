/* ============================================================================
 * NillyDoc Pro — Vector Graphic Studio Tools (Rulers, Guides, Swatch Palette,
 * CMYK/RGB Color Studio, Bezier Pen Tool & Smooth Vector Brush)
 * created by Nilly graphics (Sotiris Christos) — https://nillygraphics.com/
 * 100% client-side, zero external dependencies, ultra-lightweight.
 * ============================================================================ */

(function (global) {
  'use strict';

  const PT_TO_MM = 25.4 / 72;
  const MM_TO_PT = 72 / 25.4;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // Curated 24-swatch CorelDRAW / Print CMYK Palette (C, M, Y, K in 0..100 + display hex)
  const PRINT_SWATCHES = [
    { name: '100% K Καθαρό Μαύρο', hex: '#000000', cmyk: [0, 0, 0, 100] },
    { name: 'Rich Black (C40 M30 Y30 K100)', hex: '#141519', cmyk: [40, 30, 30, 100] },
    { name: 'Γκρι 80% K', hex: '#333333', cmyk: [0, 0, 0, 80] },
    { name: 'Γκρι 60% K', hex: '#666666', cmyk: [0, 0, 0, 60] },
    { name: 'Γκρι 35% K', hex: '#A6A6A6', cmyk: [0, 0, 0, 35] },
    { name: 'Γκρι 15% K', hex: '#D9D9D9', cmyk: [0, 0, 0, 15] },
    { name: 'Λευκό (0/0/0/0)', hex: '#FFFFFF', cmyk: [0, 0, 0, 0] },
    { name: 'Process Cyan (100/0/0/0)', hex: '#00AEEF', cmyk: [100, 0, 0, 0] },
    { name: 'Process Magenta (0/100/0/0)', hex: '#EC008C', cmyk: [0, 100, 0, 0] },
    { name: 'Process Yellow (0/0/100/0)', hex: '#FFF200', cmyk: [0, 0, 100, 0] },
    { name: 'Print Red (0/100/100/0)', hex: '#ED1C24', cmyk: [0, 100, 100, 0] },
    { name: 'Crimson (0/100/80/25)', hex: '#B91C1C', cmyk: [0, 100, 80, 25] },
    { name: 'Orange (0/60/100/0)', hex: '#F37021', cmyk: [0, 60, 100, 0] },
    { name: 'Nilly Amber (0/45/90/0)', hex: '#FC961F', cmyk: [0, 45, 90, 0] },
    { name: 'Gold (0/25/100/0)', hex: '#FDB913', cmyk: [0, 25, 100, 0] },
    { name: 'Lime (35/0/100/0)', hex: '#8DC63F', cmyk: [35, 0, 100, 0] },
    { name: 'Emerald (85/0/75/0)', hex: '#00A651', cmyk: [85, 0, 75, 0] },
    { name: 'Forest (85/20/95/35)', hex: '#0F6A38', cmyk: [85, 20, 95, 35] },
    { name: 'Teal (85/10/45/0)', hex: '#00A99D', cmyk: [85, 10, 45, 0] },
    { name: 'Sky Blue (60/10/0/0)', hex: '#38BDF8', cmyk: [60, 10, 0, 0] },
    { name: 'Royal Blue (95/75/0/0)', hex: '#1D4ED8', cmyk: [95, 75, 0, 0] },
    { name: 'Navy (100/85/20/35)', hex: '#1E2952', cmyk: [100, 85, 20, 35] },
    { name: 'Violet (55/90/0/0)', hex: '#7C3AED', cmyk: [55, 90, 0, 0] },
    { name: 'Rose Pink (0/80/20/0)', hex: '#F43F5E', cmyk: [0, 80, 20, 0] }
  ];

  function cmykPctToHex(c, m, y, k) {
    const cn = clamp(c / 100, 0, 1), mn = clamp(m / 100, 0, 1), yn = clamp(y / 100, 0, 1), kn = clamp(k / 100, 0, 1);
    const r = Math.round(255 * (1 - cn) * (1 - kn));
    const g = Math.round(255 * (1 - mn) * (1 - kn));
    const b = Math.round(255 * (1 - yn) * (1 - kn));
    return '#' + [r, g, b].map((x) => clamp(x, 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  function hexToCmykPct(hex) {
    const clean = String(hex || '#000000').replace('#', '');
    if (clean.length !== 6) return { c: 0, m: 0, y: 0, k: 100, tac: 100 };
    const r = (parseInt(clean.slice(0, 2), 16) || 0) / 255;
    const g = (parseInt(clean.slice(2, 4), 16) || 0) / 255;
    const b = (parseInt(clean.slice(4, 6), 16) || 0) / 255;
    const k = 1 - Math.max(r, g, b);
    if (k >= 0.999) return { c: 0, m: 0, y: 0, k: 100, tac: 100 };
    const c = Math.round(((1 - r - k) / (1 - k)) * 100);
    const m = Math.round(((1 - g - k) / (1 - k)) * 100);
    const y = Math.round(((1 - b - k) / (1 - k)) * 100);
    const kp = Math.round(k * 100);
    return { c, m, y, k: kp, tac: c + m + y + kp };
  }

  // ==========================================================================
  // 1. SMOOTH VECTOR BRUSH: Douglas-Peucker + Catmull-Rom -> Cubic Bezier Nodes!
  // Produces silky, crisp, infinite-zoom native PDF/AI/EPS/SVG Bezier curves!
  // ==========================================================================
  function rdpSimplify(pts, eps) {
    if (!pts || pts.length <= 2) return pts || [];
    let maxD = 0, idx = 0;
    const [x1, y1] = pts[0], [x2, y2] = pts[pts.length - 1];
    const dx = x2 - x1, dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    for (let i = 1; i < pts.length - 1; i++) {
      let d;
      if (lenSq < 1e-12) {
        d = Math.hypot(pts[i][0] - x1, pts[i][1] - y1);
      } else {
        const t = clamp(((pts[i][0] - x1) * dx + (pts[i][1] - y1) * dy) / lenSq, 0, 1);
        d = Math.hypot(pts[i][0] - (x1 + t * dx), pts[i][1] - (y1 + t * dy));
      }
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > eps) {
      const left = rdpSimplify(pts.slice(0, idx + 1), eps);
      const right = rdpSimplify(pts.slice(idx), eps);
      return left.slice(0, -1).concat(right);
    }
    return [pts[0], pts[pts.length - 1]];
  }

  function freehandPointsToBezierNodes(rawPts, eps = 0.0022) {
    if (!rawPts || rawPts.length < 2) return null;
    const pts = rdpSimplify(rawPts, eps);
    if (pts.length < 2) return null;
    const nodes = [{ cmd: 'M', x: pts[0][0], y: pts[0][1] }];
    if (pts.length === 2) {
      nodes.push({ cmd: 'L', x: pts[1][0], y: pts[1][1] });
      return nodes;
    }
    // Catmull-Rom spline converted to exact Cubic Bezier control points (tension = 1/6)
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];
      const c1x = p1[0] + (p2[0] - p0[0]) / 6;
      const c1y = p1[1] + (p2[1] - p0[1]) / 6;
      const c2x = p2[0] - (p3[0] - p1[0]) / 6;
      const c2y = p2[1] - (p3[1] - p1[1]) / 6;
      nodes.push({ cmd: 'C', c1x, c1y, c2x, c2y, x: p2[0], y: p2[1] });
    }
    return nodes;
  }

  // ==========================================================================
  // 2. POLYGON / STAR & ROUNDED-RECT VECTOR NODE GENERATORS
  // ==========================================================================
  function makePolygonNodes(x, y, w, h, sides = 5, innerRatio = 1.0) {
    const cx = x + w / 2, cy = y + h / 2;
    const rx = Math.abs(w) / 2, ry = Math.abs(h) / 2;
    if (rx < 0.001 || ry < 0.001) return null;
    const count = innerRatio < 0.99 ? sides * 2 : sides;
    const nodes = [];
    for (let i = 0; i < count; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI * 2) / count;
      const rScale = (innerRatio < 0.99 && i % 2 === 1) ? innerRatio : 1.0;
      const px = cx + Math.cos(ang) * rx * rScale;
      const py = cy + Math.sin(ang) * ry * rScale;
      nodes.push({ cmd: i === 0 ? 'M' : 'L', x: px, y: py });
    }
    nodes.push({ cmd: 'Z' });
    return nodes;
  }

  function makeRoundedRectNodes(x, y, w, h, radiusFrac = 0.16) {
    const x0 = Math.min(x, x + w), y0 = Math.min(y, y + h);
    const aw = Math.abs(w), ah = Math.abs(h);
    const r = Math.min(aw, ah) * clamp(radiusFrac, 0.02, 0.45);
    const k = r * 0.55228475;
    return [
      { cmd: 'M', x: x0 + r, y: y0 },
      { cmd: 'L', x: x0 + aw - r, y: y0 },
      { cmd: 'C', c1x: x0 + aw - r + k, c1y: y0, c2x: x0 + aw, c2y: y0 + r - k, x: x0 + aw, y: y0 + r },
      { cmd: 'L', x: x0 + aw, y: y0 + ah - r },
      { cmd: 'C', c1x: x0 + aw, c1y: y0 + ah - r + k, c2x: x0 + aw - r + k, c2y: y0 + ah, x: x0 + aw - r, y: y0 + ah },
      { cmd: 'L', x: x0 + r, y: y0 + ah },
      { cmd: 'C', c1x: x0 + r - k, c1y: y0 + ah, c2x: x0, c2y: y0 + ah - r + k, x: x0, y: y0 + ah - r },
      { cmd: 'L', x: x0, y: y0 + r },
      { cmd: 'C', c1x: x0, c1y: y0 + r - k, c2x: x0 + r - k, c2y: y0, x: x0 + r, y: y0 },
      { cmd: 'Z' }
    ];
  }

  // ==========================================================================
  // 3. REAL BEZIER PEN TOOL (Illustrator / CorelDRAW Style!)
  // ==========================================================================
  // Anchors: [{ x, y, inX, inY, outX, outY, smooth }]
  function penAnchorsToNodes(anchors, closed) {
    if (!anchors || anchors.length < 2) return null;
    const nodes = [{ cmd: 'M', x: anchors[0].x, y: anchors[0].y }];
    const segCount = closed ? anchors.length : anchors.length - 1;
    for (let i = 0; i < segCount; i++) {
      const a = anchors[i];
      const b = anchors[(i + 1) % anchors.length];
      const hasOut = Math.hypot(a.outX - a.x, a.outY - a.y) > 0.0008;
      const hasIn = Math.hypot(b.inX - b.x, b.inY - b.y) > 0.0008;
      if (hasOut || hasIn) {
        nodes.push({ cmd: 'C', c1x: a.outX, c1y: a.outY, c2x: b.inX, c2y: b.inY, x: b.x, y: b.y });
      } else {
        nodes.push({ cmd: 'L', x: b.x, y: b.y });
      }
    }
    if (closed) nodes.push({ cmd: 'Z' });
    return nodes;
  }

  function drawPenToolOverlay(ctx, penState, W, H, sf, strokeHex, fillHex) {
    if (!penState || !penState.anchors || !penState.anchors.length) return;
    const anchors = penState.anchors;
    ctx.save();

    // Draw path segments committed so far
    ctx.beginPath();
    ctx.moveTo(anchors[0].x * W, anchors[0].y * H);
    for (let i = 0; i < anchors.length - 1; i++) {
      const a = anchors[i], b = anchors[i + 1];
      ctx.bezierCurveTo(a.outX * W, a.outY * H, b.inX * W, b.inY * H, b.x * W, b.y * H);
    }
    // Live rubber-band preview curve to current cursor!
    if (penState.cursor && !penState.draggingHandle) {
      const last = anchors[anchors.length - 1];
      const cx = penState.cursor.x, cy = penState.cursor.y;
      ctx.bezierCurveTo(last.outX * W, last.outY * H, cx * W, cy * H, cx * W, cy * H);
    }
    if (fillHex && anchors.length >= 3) {
      ctx.fillStyle = fillHex;
      ctx.globalAlpha = 0.16;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = strokeHex || '#FC961F';
    ctx.lineWidth = Math.max(1.6, 1.8 * sf);
    ctx.stroke();

    // Draw tangent handles and anchor squares
    const asz = 7.5 * sf;
    const hRad = 3.8 * sf;
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      const ax = a.x * W, ay = a.y * H;
      const drawH = (hx, hy) => {
        if (Math.hypot(hx - a.x, hy - a.y) < 0.001) return;
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = Math.max(1, 1.2 * sf);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(hx * W, hy * H); ctx.stroke();
        ctx.fillStyle = '#38BDF8'; ctx.strokeStyle = '#141519'; ctx.lineWidth = 1.2 * sf;
        ctx.beginPath(); ctx.arc(hx * W, hy * H, hRad, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      };
      drawH(a.inX, a.inY);
      drawH(a.outX, a.outY);

      const snapClose = i === 0 && anchors.length >= 3 && penState.cursor &&
        Math.hypot((penState.cursor.x - a.x) * W, (penState.cursor.y - a.y) * H) < 12 * sf;
      if (snapClose) {
        ctx.strokeStyle = '#10B981';
        ctx.lineWidth = 2.2 * sf;
        ctx.beginPath(); ctx.arc(ax, ay, 8 * sf, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = i === anchors.length - 1 ? '#FC961F' : '#FFFFFF';
      ctx.strokeStyle = '#FC961F';
      ctx.lineWidth = 1.6 * sf;
      ctx.fillRect(ax - asz / 2, ay - asz / 2, asz, asz);
      ctx.strokeRect(ax - asz / 2, ay - asz / 2, asz, asz);
    }
    ctx.restore();
  }

  // ==========================================================================
  // 4. PRECISION CANVAS RULERS (Top + Left in mm/cm/pt/in) & DRAG-OUT GUIDES!
  // ==========================================================================
  function unitFactorFromPt(unit) {
    if (unit === 'cm') return PT_TO_MM / 10;
    if (unit === 'pt') return 1;
    if (unit === 'in') return 1 / 72;
    return PT_TO_MM; // mm
  }

  function niceStepForPx(pxPerUnit) {
    const candidates = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
    for (const s of candidates) {
      if (s * pxPerUnit >= 46) return s;
    }
    return 1000;
  }

  function drawCanvasRulers(opts) {
    const { topCanvas, leftCanvas, deskEl, activeView, unit, cursorClient } = opts;
    if (!topCanvas || !leftCanvas || !deskEl) return;
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const bgCol = isLight ? '#F1F3F6' : '#181A20';
    const borderCol = isLight ? '#D4D8E1' : '#2C303A';
    const tickCol = isLight ? '#64748B' : '#7B8499';
    const textCol = isLight ? '#334155' : '#9AA4B8';
    const accentCol = '#FC961F';

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const deskRect = deskEl.getBoundingClientRect();
    const tW = Math.max(10, Math.round(topCanvas.clientWidth));
    const tH = Math.max(10, Math.round(topCanvas.clientHeight));
    const lW = Math.max(10, Math.round(leftCanvas.clientWidth));
    const lH = Math.max(10, Math.round(leftCanvas.clientHeight));

    if (topCanvas.width !== Math.round(tW * dpr) || topCanvas.height !== Math.round(tH * dpr)) {
      topCanvas.width = Math.round(tW * dpr); topCanvas.height = Math.round(tH * dpr);
    }
    if (leftCanvas.width !== Math.round(lW * dpr) || leftCanvas.height !== Math.round(lH * dpr)) {
      leftCanvas.width = Math.round(lW * dpr); leftCanvas.height = Math.round(lH * dpr);
    }

    const tCtx = topCanvas.getContext('2d');
    const lCtx = leftCanvas.getContext('2d');
    tCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    lCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    tCtx.fillStyle = bgCol; tCtx.fillRect(0, 0, tW, tH);
    lCtx.fillStyle = bgCol; lCtx.fillRect(0, 0, lW, lH);
    tCtx.strokeStyle = borderCol; tCtx.beginPath(); tCtx.moveTo(0, tH - 0.5); tCtx.lineTo(tW, tH - 0.5); tCtx.stroke();
    lCtx.strokeStyle = borderCol; lCtx.beginPath(); lCtx.moveTo(lW - 0.5, 0); lCtx.lineTo(lW - 0.5, lH); lCtx.stroke();

    if (!activeView || !activeView.stageEl) return;
    const stageRect = activeView.stageEl.getBoundingClientRect();
    if (stageRect.width < 10 || stageRect.height < 10) return;

    const uFactor = unitFactorFromPt(unit);
    const pageWUnits = (activeView.baseW || 595.28) * uFactor;
    const pageHUnits = (activeView.baseH || 841.89) * uFactor;
    const pxPerUnitX = stageRect.width / Math.max(0.01, pageWUnits);
    const pxPerUnitY = stageRect.height / Math.max(0.01, pageHUnits);
    const stepX = niceStepForPx(pxPerUnitX);
    const stepY = niceStepForPx(pxPerUnitY);

    const topRect = topCanvas.getBoundingClientRect();
    const leftRect = leftCanvas.getBoundingClientRect();
    const originX = stageRect.left - topRect.left;
    const originY = stageRect.top - leftRect.top;

    // Highlight active page span on rulers!
    tCtx.fillStyle = isLight ? 'rgba(252,150,31,0.10)' : 'rgba(252,150,31,0.08)';
    tCtx.fillRect(originX, 0, stageRect.width, tH - 1);
    lCtx.fillStyle = isLight ? 'rgba(252,150,31,0.10)' : 'rgba(252,150,31,0.08)';
    lCtx.fillRect(0, originY, lW - 1, stageRect.height);

    tCtx.font = '500 9px ui-monospace, Consolas, monospace';
    tCtx.fillStyle = textCol;
    tCtx.strokeStyle = tickCol;
    tCtx.lineWidth = 1;
    const startU = Math.floor((-originX / pxPerUnitX) / stepX) * stepX;
    const endU = Math.ceil(((tW - originX) / pxPerUnitX) / stepX) * stepX;
    const subDivs = stepX >= 5 ? 5 : 2;
    const subStepX = stepX / subDivs;

    tCtx.beginPath();
    for (let u = startU; u <= endU + subStepX * 0.5; u += subStepX) {
      const x = Math.round(originX + u * pxPerUnitX) + 0.5;
      if (x < -2 || x > tW + 2) continue;
      const isMajor = Math.abs(Math.round(u / stepX) * stepX - u) < subStepX * 0.15;
      tCtx.moveTo(x, tH);
      tCtx.lineTo(x, isMajor ? tH - 10 : tH - 5);
      if (isMajor) {
        const lbl = Number.isInteger(Math.round(u * 10) / 10) ? String(Math.round(u)) : u.toFixed(1);
        tCtx.fillText(lbl, x + 2.5, 9);
      }
    }
    tCtx.stroke();

    lCtx.font = '500 9px ui-monospace, Consolas, monospace';
    lCtx.fillStyle = textCol;
    lCtx.strokeStyle = tickCol;
    lCtx.lineWidth = 1;
    const startV = Math.floor((-originY / pxPerUnitY) / stepY) * stepY;
    const endV = Math.ceil(((lH - originY) / pxPerUnitY) / stepY) * stepY;
    const subDivY = stepY >= 5 ? 5 : 2;
    const subStepY = stepY / subDivY;

    lCtx.beginPath();
    for (let v = startV; v <= endV + subStepY * 0.5; v += subStepY) {
      const y = Math.round(originY + v * pxPerUnitY) + 0.5;
      if (y < -2 || y > lH + 2) continue;
      const isMajor = Math.abs(Math.round(v / stepY) * stepY - v) < subStepY * 0.15;
      lCtx.moveTo(lW, y);
      lCtx.lineTo(isMajor ? lW - 10 : lW - 5, y);
      if (isMajor) {
        const lbl = Number.isInteger(Math.round(v * 10) / 10) ? String(Math.round(v)) : v.toFixed(1);
        lCtx.save();
        lCtx.translate(9, y + 3);
        lCtx.rotate(-Math.PI / 2);
        lCtx.textAlign = 'right';
        lCtx.fillText(lbl, 0, 0);
        lCtx.restore();
      }
    }
    lCtx.stroke();

    // Live cursor tracking hairlines on BOTH rulers!
    if (cursorClient && Number.isFinite(cursorClient.x)) {
      const cx = cursorClient.x - topRect.left;
      const cy = cursorClient.y - leftRect.top;
      if (cx >= 0 && cx <= tW) {
        tCtx.strokeStyle = accentCol;
        tCtx.lineWidth = 1.5;
        tCtx.beginPath(); tCtx.moveTo(cx, 0); tCtx.lineTo(cx, tH); tCtx.stroke();
      }
      if (cy >= 0 && cy <= lH) {
        lCtx.strokeStyle = accentCol;
        lCtx.lineWidth = 1.5;
        lCtx.beginPath(); lCtx.moveTo(0, cy); lCtx.lineTo(lW, cy); lCtx.stroke();
      }
    }
  }

  function drawGuidesOnPage(ctx, guides, W, H, sf, pageBaseW, pageBaseH, unit, fmtDimFn, activeGuideIdx) {
    if (!guides || !guides.length) return;
    ctx.save();
    for (let i = 0; i < guides.length; i++) {
      const g = guides[i];
      const isAct = i === activeGuideIdx;
      ctx.strokeStyle = isAct ? '#FC961F' : '#00D8FF';
      ctx.lineWidth = Math.max(1, (isAct ? 1.8 : 1.1) * sf);
      ctx.setLineDash([5 * sf, 4 * sf]);
      ctx.beginPath();
      if (g.axis === 'h') {
        const y = g.pos * H;
        ctx.moveTo(0, y); ctx.lineTo(W, y);
      } else {
        const x = g.pos * W;
        ctx.moveTo(x, 0); ctx.lineTo(x, H);
      }
      ctx.stroke();
      if (isAct && fmtDimFn) {
        ctx.setLineDash([]);
        const valPt = g.axis === 'h' ? g.pos * pageBaseH : g.pos * pageBaseW;
        const lbl = `${g.axis === 'h' ? 'Y' : 'X'} ${fmtDimFn(valPt)} ${unit}`;
        ctx.font = `600 ${Math.max(10, 10.5 * sf)}px ui-monospace, Consolas, monospace`;
        const tw = ctx.measureText(lbl).width + 10 * sf;
        const th = 18 * sf;
        const rx = g.axis === 'h' ? 8 * sf : clamp(g.pos * W + 6 * sf, 4, W - tw - 4);
        const ry = g.axis === 'h' ? clamp(g.pos * H - th - 4 * sf, 4, H - th - 4) : 8 * sf;
        ctx.fillStyle = 'rgba(20,21,25,0.92)';
        ctx.fillRect(rx, ry, tw, th);
        ctx.fillStyle = '#00D8FF';
        ctx.textBaseline = 'middle';
        ctx.fillText(lbl, rx + 5 * sf, ry + th / 2);
      }
    }
    ctx.restore();
  }

  function snapCoordToGuides(valNorm, axis, guides, thresholdNorm = 0.009) {
    if (!guides || !guides.length) return valNorm;
    let best = valNorm, bestD = thresholdNorm;
    for (const g of guides) {
      if (g.axis !== axis) continue;
      const d = Math.abs(g.pos - valNorm);
      if (d < bestD) { bestD = d; best = g.pos; }
    }
    return best;
  }

  global.NillyStudioTools = {
    PRINT_SWATCHES,
    cmykPctToHex,
    hexToCmykPct,
    freehandPointsToBezierNodes,
    makePolygonNodes,
    makeRoundedRectNodes,
    penAnchorsToNodes,
    drawPenToolOverlay,
    drawCanvasRulers,
    drawGuidesOnPage,
    snapCoordToGuides
  };
})(window);
