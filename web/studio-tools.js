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

  // ==========================================================================
  // 6. PRO TYPOGRAPHY ENGINE (System Fonts, Alignments, Justify, Tracking,
  //    Line Height, Greek ALL CAPS, Underline/Strike, Corel Behind-Fill Outline & Shadow)
  // ==========================================================================
  const BASE_FONT_STACKS = {
    sans: '"Segoe UI", -apple-system, Arial, sans-serif',
    serif: 'Georgia, "Times New Roman", serif',
    mono: 'ui-monospace, "Cascadia Mono", Consolas, monospace'
  };

  function resolveFontCss(fontName) {
    const key = String(fontName || 'sans').trim();
    if (BASE_FONT_STACKS[key]) return BASE_FONT_STACKS[key];
    const safe = key.replace(/["'`;\\<>]/g, '').trim();
    if (!safe) return BASE_FONT_STACKS.sans;
    return `"${safe}", "Segoe UI", Arial, sans-serif`;
  }

  function formatDisplayText(str, uppercase) {
    const s = String(str || '');
    if (!uppercase) return s;
    return s.toLocaleUpperCase('el-GR')
      .replace(/Ά/g, 'Α').replace(/Έ/g, 'Ε').replace(/Ή/g, 'Η')
      .replace(/Ί/g, 'Ι').replace(/Ό/g, 'Ο').replace(/Ύ/g, 'Υ').replace(/Ώ/g, 'Ω');
  }

  function fontSpecForText(a, ptSf) {
    const fs = Math.max(2, (a.size || 14) * ptSf);
    const weight = a.bold === false ? '400' : '600';
    const italic = a.italic ? 'italic ' : '';
    return `${italic}${weight} ${fs}px ${resolveFontCss(a.font)}`;
  }

  function measureLineWithTracking(ctx, line, trackPx) {
    if (!line) return 0;
    if (!trackPx || Math.abs(trackPx) < 0.04) return ctx.measureText(line).width;
    const chars = Array.from(line);
    let w = 0;
    for (let i = 0; i < chars.length; i++) {
      w += ctx.measureText(chars[i]).width;
      if (i < chars.length - 1) w += trackPx;
    }
    return Math.max(0, w);
  }

  function drawLineWithTracking(ctx, line, x, y, trackPx, mode) {
    if (!line) return;
    if (!trackPx || Math.abs(trackPx) < 0.04) {
      if (mode === 'stroke') ctx.strokeText(line, x, y);
      else ctx.fillText(line, x, y);
      return;
    }
    const chars = Array.from(line);
    let cx = x;
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (mode === 'stroke') ctx.strokeText(ch, cx, y);
      else ctx.fillText(ch, cx, y);
      cx += ctx.measureText(ch).width + trackPx;
    }
  }

  function measureStyledTextBlock(ctx, a, W, H, pageBaseW) {
    const ptSf = W / (pageBaseW || 595.28);
    const fs = Math.max(2, (a.size || 14) * ptSf);
    const lineHeight = clamp(Number(a.lineHeight) || 1.24, 0.75, 3.5);
    const lh = fs * lineHeight;
    const trackPx = (Number(a.letterSpacing) || 0) * fs;
    const displayStr = formatDisplayText(a.text || '', !!a.uppercase);
    const lines = displayStr.split('\n');

    ctx.save();
    ctx.font = fontSpecForText(a, ptSf);
    const lineWidths = lines.map((ln) => measureLineWithTracking(ctx, ln, trackPx));
    ctx.restore();

    let maxLineW = 24 * ptSf;
    for (const lw of lineWidths) if (lw > maxLineW) maxLineW = lw;
    const explicitW = a.boxW && a.boxW > 0 ? a.boxW * W : 0;
    const blockW = Math.max(maxLineW, explicitW);
    const strokePad = (a.textStrokeColor && (Number(a.textStrokePt) || 0) > 0)
      ? Math.max(0, Number(a.textStrokePt) * ptSf) : 0;
    const totalH = Math.max(lh, lines.length * lh);
    return { lines, lineWidths, fs, lh, lineHeight, trackPx, maxLineW, blockW, totalH, strokePad, ptSf };
  }

  function drawStyledTextOnCtx(ctx, a, W, H, pageBaseW, originOverride) {
    const m = measureStyledTextBlock(ctx, a, W, H, pageBaseW);
    const { lines, lineWidths, fs, lh, trackPx, blockW, totalH, strokePad, ptSf } = m;
    const startX = originOverride ? originOverride.x : (a.x * W + 1 * ptSf);
    const startY = originOverride ? originOverride.y : (a.y * H);
    const align = a.align || 'left';

    ctx.save();
    ctx.font = fontSpecForText(a, ptSf);
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';

    if (!originOverride && a.coverBox) {
      ctx.fillStyle = a.bg || '#FFFFFF';
      const pad = 2.0 * ptSf;
      ctx.fillRect(a.coverBox.x * W - pad, a.coverBox.y * H - pad, a.coverBox.w * W + pad * 2, a.coverBox.h * H + pad * 2);
    }
    if (a.bg) {
      ctx.fillStyle = a.bg;
      ctx.fillRect(
        startX - 3 * ptSf - strokePad,
        startY - 1.5 * ptSf - strokePad,
        blockW + 6 * ptSf + strokePad * 2,
        totalH + 3 * ptSf + strokePad * 2
      );
    }

    const hasShadow = !!a.shadow;
    const hasOutline = !!(a.textStrokeColor && (Number(a.textStrokePt) || 0) > 0);
    const fillCol = a.color || '#000000';

    const applyShadow = () => {
      if (!hasShadow) return;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
      ctx.shadowBlur = Math.max(2, fs * 0.16);
      ctx.shadowOffsetX = fs * 0.05;
      ctx.shadowOffsetY = fs * 0.08;
    };
    const clearShadow = () => {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    };

    const drawSingleLine = (ln, li, ly, pass) => {
      const lw = lineWidths[li] || 0;
      const isLastLine = li === lines.length - 1;
      const words = ln.trim().split(/\s+/).filter(Boolean);
      const canJustify = align === 'justify' && words.length >= 2 && blockW > lw + 1.5 && (!isLastLine || (a.boxW && a.boxW * W > lw + 4));

      if (canJustify) {
        let wordsTotalW = 0;
        const wordWidths = words.map((w) => {
          const ww = measureLineWithTracking(ctx, w, trackPx);
          wordsTotalW += ww;
          return ww;
        });
        const gap = Math.max(ctx.measureText(' ').width + trackPx, (blockW - wordsTotalW) / (words.length - 1));
        let wx = startX;
        for (let wi = 0; wi < words.length; wi++) {
          drawLineWithTracking(ctx, words[wi], wx, ly, trackPx, pass);
          wx += wordWidths[wi] + gap;
        }
        return { rx: startX, rw: blockW };
      }

      let lx = startX;
      if (align === 'center') lx = startX + (blockW - lw) / 2;
      else if (align === 'right') lx = startX + (blockW - lw);
      drawLineWithTracking(ctx, ln, lx, ly, trackPx, pass);
      return { rx: lx, rw: lw };
    };

    const lineSpans = [];
    // Pass 1: CorelDRAW-style "Behind Fill" Text Outline (never thins out glyphs!)
    if (hasOutline) {
      ctx.save();
      applyShadow();
      ctx.strokeStyle = a.textStrokeColor;
      ctx.lineWidth = Math.max(0.8, Number(a.textStrokePt) * ptSf * 2);
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      for (let li = 0; li < lines.length; li++) {
        drawSingleLine(lines[li], li, startY + li * lh, 'stroke');
      }
      ctx.restore();
    }

    // Pass 2: Main Text Fill
    ctx.save();
    if (!hasOutline) applyShadow();
    else clearShadow();
    ctx.fillStyle = fillCol;
    for (let li = 0; li < lines.length; li++) {
      const span = drawSingleLine(lines[li], li, startY + li * lh, 'fill');
      lineSpans.push({ ...span, ly: startY + li * lh, empty: !lines[li].trim() });
    }
    ctx.restore();

    // Pass 3: Underline & Strikethrough
    if (a.underline || a.strike) {
      ctx.save();
      clearShadow();
      ctx.strokeStyle = fillCol;
      ctx.lineWidth = Math.max(1, fs * 0.065);
      ctx.lineCap = 'butt';
      for (const sp of lineSpans) {
        if (sp.empty || sp.rw <= 0) continue;
        if (a.underline) {
          const uy = sp.ly + fs * 1.02;
          ctx.beginPath(); ctx.moveTo(sp.rx, uy); ctx.lineTo(sp.rx + sp.rw, uy); ctx.stroke();
        }
        if (a.strike) {
          const sy = sp.ly + fs * 0.56;
          ctx.beginPath(); ctx.moveTo(sp.rx, sy); ctx.lineTo(sp.rx + sp.rw, sy); ctx.stroke();
        }
      }
      ctx.restore();
    }

    ctx.restore();
    return m;
  }

  function isPlainWinAnsiStyledText(a) {
    if (!a) return false;
    const fam = a.font || 'sans';
    if (fam !== 'sans' && fam !== 'serif' && fam !== 'mono') return false;
    if (a.underline || a.strike || a.uppercase || a.shadow) return false;
    if (a.textStrokeColor && (Number(a.textStrokePt) || 0) > 0) return false;
    if (a.align && a.align !== 'left') return false;
    if (Math.abs((Number(a.lineHeight) || 1.24) - 1.24) > 0.02) return false;
    if (Math.abs(Number(a.letterSpacing) || 0) > 0.005) return false;
    return true;
  }

  // ==========================================================================
  // 7. STUDIO v2.5.0: IMAGE CROP & RESIZE, VECTOR PATH OPERATIONS (COMBINE,
  //    BREAK APART, SIMPLIFY), STROKE DASH, CROP MARKS & PAGE/ARTBOARD PRESETS
  // ==========================================================================
  const PAGE_PRESETS = [
    { id: 'a4p', label: 'A4 Κάθετο', wMm: 210, hMm: 297 },
    { id: 'a4l', label: 'A4 Οριζόντιο', wMm: 297, hMm: 210 },
    { id: 'a3p', label: 'A3', wMm: 297, hMm: 420 },
    { id: 'a5p', label: 'A5', wMm: 148, hMm: 210 },
    { id: 'a6p', label: 'A6', wMm: 105, hMm: 148 },
    { id: 'sra3', label: 'SRA3 (Εκτύπωση)', wMm: 320, hMm: 450 },
    { id: 'card_eu', label: 'Κάρτα EU (85×55)', wMm: 85, hMm: 55 },
    { id: 'card_gr', label: 'Κάρτα GR (90×50)', wMm: 90, hMm: 50 },
    { id: 'dl', label: 'Flyer DL (99×210)', wMm: 99, hMm: 210 },
    { id: 'sq200', label: 'Τετράγωνο 200×200', wMm: 200, hMm: 200 },
    { id: 'ig_sq', label: 'Social 1:1 (1080px)', wMm: 381, hMm: 381 },
    { id: 'ig_story', label: 'Story 9:16 (1080×1920)', wMm: 381, hMm: 677.3 }
  ];

  function strokeDashArray(dashKey, lw) {
    const w = Math.max(1, lw || 1.5);
    if (dashKey === 'dashed') return [w * 4.2, w * 2.6];
    if (dashKey === 'dotted') return [Math.max(1, w * 0.9), w * 2.3];
    if (dashKey === 'dashdot') return [w * 5.0, w * 2.2, Math.max(1, w * 1.1), w * 2.2];
    return [];
  }

  function applyRoundedRectClipPath(ctx, x, y, w, h, radius) {
    const r = Math.min(Math.abs(w), Math.abs(h)) * clamp(radius || 0.14, 0.01, 0.5);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function cropImageDataUrl(img, cropNorm, clipShape, targetPxW, targetPxH) {
    if (!img || !img.naturalWidth || !img.naturalHeight) return null;
    const cn = cropNorm || { x: 0, y: 0, w: 1, h: 1 };
    const sx = Math.round(clamp(cn.x, 0, 0.99) * img.naturalWidth);
    const sy = Math.round(clamp(cn.y, 0, 0.99) * img.naturalHeight);
    const sw = Math.max(2, Math.round(clamp(cn.w, 0.01, 1 - clamp(cn.x, 0, 0.99)) * img.naturalWidth));
    const sh = Math.max(2, Math.round(clamp(cn.h, 0.01, 1 - clamp(cn.y, 0, 0.99)) * img.naturalHeight));
    const outW = clamp(Math.round(targetPxW || sw), 4, 6000);
    const outH = clamp(Math.round(targetPxH || sh), 4, 6000);
    const cv = document.createElement('canvas');
    cv.width = outW;
    cv.height = outH;
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (clipShape === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(outW / 2, outH / 2, outW / 2, outH / 2, 0, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
    } else if (clipShape === 'roundrect') {
      applyRoundedRectClipPath(ctx, 0, 0, outW, outH, 0.14);
      ctx.clip();
    }
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
    const url = cv.toDataURL('image/png');
    cv.width = 0;
    cv.height = 0;
    return { dataUrl: url, pxW: outW, pxH: outH };
  }

  function constrainCropRect(box, bounds, ratioKey, handle, pageBaseW, pageBaseH) {
    const b = {
      x: clamp(box.x, bounds.x, bounds.x + bounds.w - 0.008),
      y: clamp(box.y, bounds.y, bounds.y + bounds.h - 0.008),
      w: Math.max(0.008, box.w),
      h: Math.max(0.008, box.h)
    };
    if (b.x + b.w > bounds.x + bounds.w) b.w = Math.max(0.008, bounds.x + bounds.w - b.x);
    if (b.y + b.h > bounds.y + bounds.h) b.h = Math.max(0.008, bounds.y + bounds.h - b.y);
    const ratios = { '1:1': 1, '4:3': 4 / 3, '16:9': 16 / 9, '3:2': 3 / 2, 'a4': 210 / 297 };
    const r = ratios[ratioKey];
    if (!r) return b;
    const pW = pageBaseW || 595.28, pH = pageBaseH || 841.89;
    let wPt = b.w * pW;
    let hPt = b.h * pH;
    const hCode = handle || 'se';
    if (hCode === 'n' || hCode === 's') {
      wPt = hPt * r;
    } else {
      hPt = wPt / r;
    }
    let nw = wPt / pW, nh = hPt / pH;
    const maxW = bounds.w, maxH = bounds.h;
    if (nw > maxW) { nw = maxW; nh = (nw * pW / r) / pH; }
    if (nh > maxH) { nh = maxH; nw = (nh * pH * r) / pW; }
    let nx = hCode.includes('w') ? (b.x + b.w - nw) : b.x;
    let ny = hCode.includes('n') ? (b.y + b.h - nh) : b.y;
    nx = clamp(nx, bounds.x, bounds.x + bounds.w - nw);
    ny = clamp(ny, bounds.y, bounds.y + bounds.h - nh);
    return { x: nx, y: ny, w: nw, h: nh };
  }

  function hitTestCropHandles(px, py, cBox, sf) {
    const pad = 12 * sf;
    const x1 = cBox.x, y1 = cBox.y, x2 = cBox.x + cBox.w, y2 = cBox.y + cBox.h;
    const xm = (x1 + x2) / 2, ym = (y1 + y2) / 2;
    const handles = [
      { id: 'nw', x: x1, y: y1 }, { id: 'ne', x: x2, y: y1 },
      { id: 'se', x: x2, y: y2 }, { id: 'sw', x: x1, y: y2 },
      { id: 'n', x: xm, y: y1 }, { id: 'e', x: x2, y: ym },
      { id: 's', x: xm, y: y2 }, { id: 'w', x: x1, y: ym }
    ];
    for (const h of handles) {
      if (Math.hypot(px - h.x, py - h.y) <= pad) return h.id;
    }
    if (px >= x1 && px <= x2 && py >= y1 && py <= y2) return 'move';
    return null;
  }

  function drawCropOverlayOnCtx(ctx, cropState, W, H, sf, pageBaseW, pageBaseH, unit, fmtDimFn) {
    if (!cropState || !cropState.imgBox || !cropState.cropBox) return;
    const ib = cropState.imgBox;
    const cb = cropState.cropBox;
    const ix = ib.x * W, iy = ib.y * H, iw = ib.w * W, ih = ib.h * H;
    const cx = cb.x * W, cy = cb.y * H, cw = cb.w * W, ch = cb.h * H;
    ctx.save();
    // Dark translucent scrim outside crop region (even-odd mask inside image bounds!)
    ctx.fillStyle = 'rgba(12, 14, 18, 0.62)';
    ctx.beginPath();
    ctx.rect(ix, iy, iw, ih);
    if (cropState.clipShape === 'ellipse') {
      ctx.ellipse(cx + cw / 2, cy + ch / 2, Math.max(1, cw / 2), Math.max(1, ch / 2), 0, 0, Math.PI * 2, true);
    } else {
      ctx.rect(cx + cw, cy, -cw, ch);
    }
    ctx.fill('evenodd');

    // Dashed original image bounds reference
    ctx.strokeStyle = 'rgba(255,255,255,0.30)';
    ctx.lineWidth = Math.max(1, sf);
    ctx.setLineDash([4 * sf, 3 * sf]);
    ctx.strokeRect(ix, iy, iw, ih);
    ctx.setLineDash([]);

    // Rule of Thirds Grid inside crop box
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = Math.max(0.8, 0.9 * sf);
    ctx.beginPath();
    ctx.moveTo(cx + cw / 3, cy); ctx.lineTo(cx + cw / 3, cy + ch);
    ctx.moveTo(cx + (cw * 2) / 3, cy); ctx.lineTo(cx + (cw * 2) / 3, cy + ch);
    ctx.moveTo(cx, cy + ch / 3); ctx.lineTo(cx + cw, cy + ch / 3);
    ctx.moveTo(cx, cy + (ch * 2) / 3); ctx.lineTo(cx + cw, cy + (ch * 2) / 3);
    ctx.stroke();

    // Crop Shape Preview Outline
    ctx.strokeStyle = '#FC961F';
    ctx.lineWidth = Math.max(1.8, 2 * sf);
    if (cropState.clipShape === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(cx + cw / 2, cy + ch / 2, Math.max(1, cw / 2), Math.max(1, ch / 2), 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(252,150,31,0.45)';
      ctx.lineWidth = Math.max(1, sf);
      ctx.strokeRect(cx, cy, cw, ch);
    } else if (cropState.clipShape === 'roundrect') {
      applyRoundedRectClipPath(ctx, cx, cy, cw, ch, 0.14);
      ctx.stroke();
    } else {
      ctx.strokeRect(cx, cy, cw, ch);
    }

    // Thick Corner L-Brackets + Edge Bars (Photoshop / Corel / Illustrator Crop handles!)
    const arm = Math.min(14 * sf, Math.min(cw, ch) * 0.28);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = Math.max(2.6, 3.2 * sf);
    ctx.lineCap = 'square';
    const corners = [
      [cx, cy, 1, 1], [cx + cw, cy, -1, 1], [cx + cw, cy + ch, -1, -1], [cx, cy + ch, 1, -1]
    ];
    for (const [x, y, sx, sy] of corners) {
      ctx.beginPath();
      ctx.moveTo(x + sx * arm, y); ctx.lineTo(x, y); ctx.lineTo(x, y + sy * arm);
      ctx.stroke();
    }
    const bar = Math.min(12 * sf, Math.min(cw, ch) * 0.24);
    ctx.beginPath();
    ctx.moveTo(cx + cw / 2 - bar / 2, cy); ctx.lineTo(cx + cw / 2 + bar / 2, cy);
    ctx.moveTo(cx + cw / 2 - bar / 2, cy + ch); ctx.lineTo(cx + cw / 2 + bar / 2, cy + ch);
    ctx.moveTo(cx, cy + ch / 2 - bar / 2); ctx.lineTo(cx, cy + ch / 2 + bar / 2);
    ctx.moveTo(cx + cw, cy + ch / 2 - bar / 2); ctx.lineTo(cx + cw, cy + ch / 2 + bar / 2);
    ctx.stroke();

    // Live Crop Dimension Pill
    if (fmtDimFn) {
      const wPt = cb.w * (pageBaseW || 595.28), hPt = cb.h * (pageBaseH || 841.89);
      const pxStr = cropState.natPxW && cropState.natPxH
        ? ` · ${Math.round((cb.w / Math.max(0.001, ib.w)) * cropState.natPxW)}×${Math.round((cb.h / Math.max(0.001, ib.h)) * cropState.natPxH)} px`
        : '';
      const lbl = `Περικοπή: ${fmtDimFn(wPt)} × ${fmtDimFn(hPt)} ${unit}${pxStr}`;
      ctx.font = `600 ${Math.max(10.5, 11 * sf)}px ui-monospace, Consolas, monospace`;
      const tw = ctx.measureText(lbl).width + 14 * sf;
      const th = 22 * sf;
      const rx = clamp(cx, 6 * sf, W - tw - 6 * sf);
      const ry = cy - th - 8 * sf >= 4 ? cy - th - 8 * sf : cy + ch + 8 * sf;
      ctx.fillStyle = 'rgba(20,21,25,0.94)';
      ctx.strokeStyle = '#FC961F';
      ctx.lineWidth = Math.max(1, 1.3 * sf);
      ctx.fillRect(rx, ry, tw, th);
      ctx.strokeRect(rx, ry, tw, th);
      ctx.fillStyle = '#FC961F';
      ctx.textBaseline = 'middle';
      ctx.fillText(lbl, rx + 7 * sf, ry + th / 2);
    }
    ctx.restore();
  }

  function splitPathSubpaths(nodes) {
    if (!nodes || !nodes.length) return [];
    const groups = [];
    let cur = null;
    for (const nd of nodes) {
      if (nd.cmd === 'M') {
        if (cur && cur.length >= 2) groups.push(cur);
        cur = [{ cmd: 'M', x: nd.x, y: nd.y }];
      } else if (cur) {
        cur.push({ ...nd });
      }
    }
    if (cur && cur.length >= 2) groups.push(cur);
    return groups;
  }

  function combinePathNodesList(nodesList) {
    const out = [];
    for (const nodes of (nodesList || [])) {
      if (!nodes || nodes.length < 2) continue;
      for (const nd of nodes) out.push({ ...nd });
    }
    return out;
  }

  function simplifyPathNodes(nodes, eps = 0.0032) {
    const subs = splitPathSubpaths(nodes);
    if (!subs.length) return nodes;
    const out = [];
    for (const sub of subs) {
      const closed = sub.some((n) => n.cmd === 'Z');
      const pts = [];
      let prev = null;
      for (const nd of sub) {
        if (nd.cmd === 'Z') continue;
        if (nd.cmd === 'C' && prev) {
          for (let s = 1; s <= 4; s++) {
            const t = s / 4, mt = 1 - t;
            pts.push([
              mt * mt * mt * prev.x + 3 * mt * mt * t * nd.c1x + 3 * mt * t * t * nd.c2x + t * t * t * nd.x,
              mt * mt * mt * prev.y + 3 * mt * mt * t * nd.c1y + 3 * mt * t * t * nd.c2y + t * t * t * nd.y
            ]);
          }
        } else {
          pts.push([nd.x, nd.y]);
        }
        prev = nd;
      }
      const simp = freehandPointsToBezierNodes(pts, eps);
      if (simp && simp.length >= 2) {
        for (const n of simp) out.push(n);
        if (closed) out.push({ cmd: 'Z' });
      }
    }
    return out.length >= 2 ? out : nodes;
  }

  function makeCropMarksNodesForBox(box, pageBaseW, pageBaseH, markLenMm = 4.5, offsetMm = 2.0) {
    const lx = (markLenMm * MM_TO_PT) / (pageBaseW || 595.28);
    const ly = (markLenMm * MM_TO_PT) / (pageBaseH || 841.89);
    const ox = (offsetMm * MM_TO_PT) / (pageBaseW || 595.28);
    const oy = (offsetMm * MM_TO_PT) / (pageBaseH || 841.89);
    const x1 = box.x, y1 = box.y, x2 = box.x + box.w, y2 = box.y + box.h;
    const segs = [
      [x1 - ox - lx, y1, x1 - ox, y1], [x1, y1 - oy - ly, x1, y1 - oy],
      [x2 + ox, y1, x2 + ox + lx, y1], [x2, y1 - oy - ly, x2, y1 - oy],
      [x1 - ox - lx, y2, x1 - ox, y2], [x1, y2 + oy, x1, y2 + oy + ly],
      [x2 + ox, y2, x2 + ox + lx, y2], [x2, y2 + oy, x2, y2 + oy + ly]
    ];
    const nodes = [];
    for (const [ax, ay, bx, by] of segs) {
      nodes.push({ cmd: 'M', x: ax, y: ay }, { cmd: 'L', x: bx, y: by });
    }
    return nodes;
  }

  // ==========================================================================
  // 8. STUDIO v2.5.1: PRO VARIABLE-WIDTH INK & SIGNATURE BRUSH ENGINE
  //    (Stabilized Chaikin + Velocity/Pressure Tapering — Zero Overshoot Loops!)
  // ==========================================================================
  function chaikinSmoothPts(pts, passes = 2) {
    if (!pts || pts.length < 3) return pts || [];
    let cur = pts;
    for (let pass = 0; pass < passes; pass++) {
      const next = [cur[0]];
      for (let i = 0; i < cur.length - 1; i++) {
        const a = cur[i], b = cur[i + 1];
        next.push({
          x: a.x * 0.75 + b.x * 0.25,
          y: a.y * 0.75 + b.y * 0.25,
          t: a.t * 0.75 + b.t * 0.25,
          p: a.p * 0.75 + b.p * 0.25
        });
        next.push({
          x: a.x * 0.25 + b.x * 0.75,
          y: a.y * 0.25 + b.y * 0.75,
          t: a.t * 0.25 + b.t * 0.75,
          p: a.p * 0.25 + b.p * 0.75
        });
      }
      next.push(cur[cur.length - 1]);
      cur = next;
    }
    return cur;
  }

  function quadChainToCubicNodes(pts, invW, invH, closed) {
    if (!pts || pts.length < 2) return null;
    if (pts.length === 2) {
      const out = [
        { cmd: 'M', x: pts[0].x * invW, y: pts[0].y * invH },
        { cmd: 'L', x: pts[1].x * invW, y: pts[1].y * invH }
      ];
      if (closed) out.push({ cmd: 'Z' });
      return out;
    }
    // Smooth quadratic midpoint spline converted EXACTLY to Cubic Bezier (zero overshoot!)
    const nodes = [];
    if (closed) {
      const n = pts.length;
      const m0x = (pts[n - 1].x + pts[0].x) * 0.5;
      const m0y = (pts[n - 1].y + pts[0].y) * 0.5;
      nodes.push({ cmd: 'M', x: m0x * invW, y: m0y * invH });
      let prevX = m0x, prevY = m0y;
      for (let i = 0; i < n; i++) {
        const cur = pts[i];
        const nxt = pts[(i + 1) % n];
        const mx = (cur.x + nxt.x) * 0.5;
        const my = (cur.y + nxt.y) * 0.5;
        const c1x = prevX + (2 / 3) * (cur.x - prevX);
        const c1y = prevY + (2 / 3) * (cur.y - prevY);
        const c2x = mx + (2 / 3) * (cur.x - mx);
        const c2y = my + (2 / 3) * (cur.y - my);
        nodes.push({ cmd: 'C', c1x: c1x * invW, c1y: c1y * invH, c2x: c2x * invW, c2y: c2y * invH, x: mx * invW, y: my * invH });
        prevX = mx; prevY = my;
      }
      nodes.push({ cmd: 'Z' });
      return nodes;
    }
    nodes.push({ cmd: 'M', x: pts[0].x * invW, y: pts[0].y * invH });
    let prevX = pts[0].x, prevY = pts[0].y;
    for (let i = 1; i < pts.length - 1; i++) {
      const cur = pts[i];
      const nxt = pts[i + 1];
      const mx = (cur.x + nxt.x) * 0.5;
      const my = (cur.y + nxt.y) * 0.5;
      const c1x = prevX + (2 / 3) * (cur.x - prevX);
      const c1y = prevY + (2 / 3) * (cur.y - prevY);
      const c2x = mx + (2 / 3) * (cur.x - mx);
      const c2y = my + (2 / 3) * (cur.y - my);
      nodes.push({ cmd: 'C', c1x: c1x * invW, c1y: c1y * invH, c2x: c2x * invW, c2y: c2y * invH, x: mx * invW, y: my * invH });
      prevX = mx; prevY = my;
    }
    const last = pts[pts.length - 1];
    nodes.push({ cmd: 'L', x: last.x * invW, y: last.y * invH });
    return nodes;
  }

  function makeCircleDotNodes(cx, cy, rPt, invW, invH) {
    const k = rPt * 0.55228475;
    return [
      { cmd: 'M', x: (cx + rPt) * invW, y: cy * invH },
      { cmd: 'C', c1x: (cx + rPt) * invW, c1y: (cy + k) * invH, c2x: (cx + k) * invW, c2y: (cy + rPt) * invH, x: cx * invW, y: (cy + rPt) * invH },
      { cmd: 'C', c1x: (cx - k) * invW, c1y: (cy + rPt) * invH, c2x: (cx - rPt) * invW, c2y: (cy + k) * invH, x: (cx - rPt) * invW, y: cy * invH },
      { cmd: 'C', c1x: (cx - rPt) * invW, c1y: (cy - k) * invH, c2x: (cx - k) * invW, c2y: (cy - rPt) * invH, x: cx * invW, y: (cy - rPt) * invH },
      { cmd: 'C', c1x: (cx + k) * invW, c1y: (cy - rPt) * invH, c2x: (cx + rPt) * invW, c2y: (cy - k) * invH, x: (cx + rPt) * invW, y: cy * invH },
      { cmd: 'Z' }
    ];
  }

  function buildProInkStroke(rawPts, opts = {}) {
    if (!rawPts || !rawPts.length) return null;
    const pW = opts.pageBaseW || 595.28;
    const pH = opts.pageBaseH || 841.89;
    const invW = 1 / pW, invH = 1 / pH;
    const widthPt = clamp(Number(opts.widthPt) || 1.6, 0.25, 36);
    const smooth = clamp(opts.smoothness !== undefined ? Number(opts.smoothness) : 0.68, 0, 1);
    const tapered = opts.tapered !== false;

    // 1. Convert normalized [0..1] spine to isotropic PDF points & drop micro-jitter (< 0.55 pt)
    const minDist = Math.max(0.45, Math.min(1.6, widthPt * 0.28));
    const filtered = [];
    for (let i = 0; i < rawPts.length; i++) {
      const rp = rawPts[i];
      const px = (Array.isArray(rp) ? rp[0] : rp.x) * pW;
      const py = (Array.isArray(rp) ? rp[1] : rp.y) * pH;
      const t = (Array.isArray(rp) ? (rp[2] || i * 12) : (rp.t || i * 12));
      const p = (Array.isArray(rp) ? (rp[3] ?? 0.5) : (rp.p ?? 0.5));
      if (!filtered.length) {
        filtered.push({ x: px, y: py, t, p });
      } else {
        const last = filtered[filtered.length - 1];
        const d = Math.hypot(px - last.x, py - last.y);
        if (d >= minDist || i === rawPts.length - 1) {
          filtered.push({ x: px, y: py, t, p });
        }
      }
    }

    // Single dot tap (period / dot on 'i' / signature dot!)
    let rawLen = 0;
    for (let i = 1; i < filtered.length; i++) rawLen += Math.hypot(filtered[i].x - filtered[i - 1].x, filtered[i].y - filtered[i - 1].y);
    if (filtered.length < 2 || rawLen < Math.max(0.8, widthPt * 0.45)) {
      const c = filtered[0];
      return {
        nodes: makeCircleDotNodes(c.x, c.y, Math.max(0.35, widthPt * 0.52), invW, invH),
        isFilledRibbon: true
      };
    }

    // 2. Real-time bidirectional exponential smoothing (pinned endpoints -> zero phase lag!)
    let pts = filtered.map((q) => ({ ...q }));
    if (smooth > 0.04 && pts.length >= 3) {
      const alpha = clamp(1 - smooth * 0.68, 0.22, 0.96);
      const fwd = [pts[0]];
      for (let i = 1; i < pts.length - 1; i++) {
        const pr = fwd[i - 1], cur = pts[i];
        fwd.push({ x: pr.x + (cur.x - pr.x) * alpha, y: pr.y + (cur.y - pr.y) * alpha, t: cur.t, p: cur.p });
      }
      fwd.push(pts[pts.length - 1]);
      const bwd = new Array(pts.length);
      bwd[pts.length - 1] = fwd[pts.length - 1];
      for (let i = pts.length - 2; i >= 1; i--) {
        const nx = bwd[i + 1], cur = fwd[i];
        bwd[i] = { x: nx.x + (cur.x - nx.x) * alpha, y: nx.y + (cur.y - nx.y) * alpha, t: cur.t, p: cur.p };
      }
      bwd[0] = fwd[0];
      pts = bwd;
    }

    // 3. Gentle Chaikin corner-cutting (guaranteed silky smooth, ZERO overshoot loops!)
    const chaikinPasses = smooth >= 0.55 ? 2 : (smooth >= 0.2 ? 1 : 0);
    if (chaikinPasses > 0 && pts.length >= 3) {
      pts = chaikinSmoothPts(pts, chaikinPasses);
    }

    // Thin dense points slightly so output vector PDF stays featherweight!
    const compact = [pts[0]];
    const decimateDist = Math.max(0.85, Math.min(2.4, widthPt * 0.42));
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = compact[compact.length - 1];
      if (Math.hypot(pts[i].x - prev.x, pts[i].y - prev.y) >= decimateDist) compact.push(pts[i]);
    }
    compact.push(pts[pts.length - 1]);
    pts = compact;

    // MODE B: Uniform Smooth Vector Stroke (constant-width clean Bezier)
    if (!tapered) {
      return {
        nodes: quadChainToCubicNodes(pts, invW, invH, false),
        isFilledRibbon: false
      };
    }

    // MODE A: Calligraphic / Fountain-Pen Variable-Width Tapered Ink Ribbon!
    const n = pts.length;
    const arc = new Float64Array(n);
    for (let i = 1; i < n; i++) {
      arc[i] = arc[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }
    const totalLen = Math.max(1e-3, arc[n - 1]);
    const baseR = widthPt * 0.5;
    const startTaperLen = Math.min(totalLen * 0.16, Math.max(widthPt * 4.5, 8));
    const endTaperLen = Math.min(totalLen * 0.26, Math.max(widthPt * 8.0, 14));

    const radii = new Float64Array(n);
    let smoothScale = 0.85;
    for (let i = 0; i < n; i++) {
      let targetScale = 0.92;
      if (i > 0) {
        const ds = arc[i] - arc[i - 1];
        const dt = Math.max(1, Math.abs(pts[i].t - pts[i - 1].t));
        const vel = ds / dt; // pt per ms (~0.1 slow, ~1.5 fast)
        const velScale = clamp(1.14 - vel * 0.40, 0.44, 1.08);
        const hasRealPressure = Math.abs((pts[i].p ?? 0.5) - 0.5) > 0.04 && pts[i].p > 0.01;
        targetScale = hasRealPressure ? clamp(0.32 + pts[i].p * 0.92, 0.30, 1.25) : velScale;
      }
      smoothScale = smoothScale * 0.78 + targetScale * 0.22;
      let r = baseR * smoothScale;

      // Crisp natural fountain-pen entry & tapered exit tail!
      if (startTaperLen > 0.1 && arc[i] < startTaperLen) {
        const u = arc[i] / startTaperLen;
        r *= 0.28 + 0.72 * Math.sin(u * Math.PI * 0.5);
      }
      const rem = totalLen - arc[i];
      if (endTaperLen > 0.1 && rem < endTaperLen) {
        const u = rem / endTaperLen;
        r *= 0.12 + 0.88 * Math.sin(u * Math.PI * 0.5);
      }
      radii[i] = Math.max(0.10, r);
    }

    const leftPts = [];
    const rightPts = [];
    let lastTx = 1, lastTy = 0;
    for (let i = 0; i < n; i++) {
      const pPrev = pts[Math.max(0, i - 1)];
      const pNext = pts[Math.min(n - 1, i + 1)];
      let tx = pNext.x - pPrev.x, ty = pNext.y - pPrev.y;
      const len = Math.hypot(tx, ty);
      if (len > 1e-4) { tx /= len; ty /= len; lastTx = tx; lastTy = ty; }
      else { tx = lastTx; ty = lastTy; }
      const nx = -ty, ny = tx;
      const r = radii[i];
      leftPts.push({ x: pts[i].x + nx * r, y: pts[i].y + ny * r });
      rightPts.push({ x: pts[i].x - nx * r, y: pts[i].y - ny * r });
    }

    // Round start cap + sharp tapered finish tip
    const t0x = pts[1].x - pts[0].x, t0y = pts[1].y - pts[0].y;
    const t0l = Math.hypot(t0x, t0y) || 1;
    const startTip = { x: pts[0].x - (t0x / t0l) * radii[0] * 0.85, y: pts[0].y - (t0y / t0l) * radii[0] * 0.85 };

    const tEx = pts[n - 1].x - pts[n - 2].x, tEy = pts[n - 1].y - pts[n - 2].y;
    const tEl = Math.hypot(tEx, tEy) || 1;
    const endTip = { x: pts[n - 1].x + (tEx / tEl) * Math.max(0.25, radii[n - 1] * 1.4), y: pts[n - 1].y + (tEy / tEl) * Math.max(0.25, radii[n - 1] * 1.4) };

    const contour = [startTip, ...leftPts, endTip, ...rightPts.reverse()];
    return {
      nodes: quadChainToCubicNodes(contour, invW, invH, true),
      isFilledRibbon: true
    };
  }

  global.NillyStudioTools = {
    PRINT_SWATCHES,
    PAGE_PRESETS,
    cmykPctToHex,
    hexToCmykPct,
    freehandPointsToBezierNodes,
    buildProInkStroke,
    makePolygonNodes,
    makeRoundedRectNodes,
    penAnchorsToNodes,
    drawPenToolOverlay,
    drawCanvasRulers,
    drawGuidesOnPage,
    snapCoordToGuides,
    resolveFontCss,
    formatDisplayText,
    fontSpecForText,
    measureStyledTextBlock,
    drawStyledTextOnCtx,
    isPlainWinAnsiStyledText,
    strokeDashArray,
    applyRoundedRectClipPath,
    cropImageDataUrl,
    constrainCropRect,
    hitTestCropHandles,
    drawCropOverlayOnCtx,
    splitPathSubpaths,
    combinePathNodesList,
    simplifyPathNodes,
    makeCropMarksNodesForBox
  };
})(window);
