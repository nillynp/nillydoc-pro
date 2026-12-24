/* ============================================================================
 * NillyDoc Pro v2.1 — Universal Design & Vector Importer Engine
 * created by Nilly graphics (Sotiris Christos) — https://nillygraphics.com/
 *
 * 100% Client-Side, Zero External Dependencies:
 *  - Adobe Illustrator (.ai / .ait): Direct PDF-stream extraction (100% native
 *    Artboards, CMYK/Spot, Bezier paths & text) + PostScript Level 1-3 fallback
 *  - Encapsulated PostScript (.eps / .epsf / .epsi): Native PS vector parser
 *    (CMYK/RGB/Gray/Spot paths & text) + DOS-EPS preview fallback
 *  - SVG & SVGZ (.svg / .svgz): Full DOM + path (M/L/H/V/C/S/Q/T/A/Z) +
 *    transforms + CSS styles + text + embedded images -> real Vector PDF!
 *  - CorelDRAW (.cdr / .cdt / .cmx / .des): Native ZIP (X4-2025) & Classic RIFF
 *    (v7-X3, cmpr zlib) vector parser (mcfg mm pages, fild CMYK/RGB fills,
 *    outl strokes, trfd matrices, loda rects/ellipses/Bezier curves, txsm text)
 *    with automatic high-res preview fallback so every Corel file opens cleanly!
 * ============================================================================ */

(function (global) {
  'use strict';

  const PT_PER_MM = 72 / 25.4;
  const PT_PER_PX = 0.75; // 96 CSS px = 72 pt

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function fmt(n) {
    if (!Number.isFinite(n) || Math.abs(n) < 1e-5) return '0';
    return Number(n.toFixed(4)).toString();
  }

  function mulMat(m1, m2) {
    return [
      m1[0] * m2[0] + m1[2] * m2[1],
      m1[1] * m2[0] + m1[3] * m2[1],
      m1[0] * m2[2] + m1[2] * m2[3],
      m1[1] * m2[2] + m1[3] * m2[3],
      m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
      m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
    ];
  }

  function applyMat(m, x, y) {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }

  function asciiOf(u8, start, len) {
    let s = '';
    const end = Math.min(u8.length, start + len);
    for (let i = start; i < end; i++) s += String.fromCharCode(u8[i]);
    return s;
  }

  function findBytes(u8, needleStr, maxScan) {
    const n = needleStr.length;
    const limit = Math.min(u8.length - n, maxScan || u8.length);
    const first = needleStr.charCodeAt(0);
    for (let i = 0; i <= limit; i++) {
      if (u8[i] !== first) continue;
      let ok = true;
      for (let j = 1; j < n; j++) {
        if (u8[i + j] !== needleStr.charCodeAt(j)) { ok = false; break; }
      }
      if (ok) return i;
    }
    return -1;
  }

  function encodeAscii(str) {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xFF;
    return out;
  }

  function escapePdfStr(s) {
    return String(s || '').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  }

  function isWinAnsiSafe(str) {
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c === 10 || c === 13 || c === 9) continue;
      if (c < 32 || (c > 126 && c < 160) || c > 255) return false;
    }
    return true;
  }

  // Native Browser DecompressionStream helper (gzip / deflate / deflate-raw — 0 external libs!)
  async function inflateBytes(u8, format) {
    if (typeof DecompressionStream !== 'function') throw new Error('DecompressionStream unavailable');
    const ds = new DecompressionStream(format);
    const writer = ds.writable.getWriter();
    writer.write(u8);
    writer.close();
    const reader = ds.readable.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.length; }
    return out;
  }

  // Lightweight Pure-JS ZIP Reader (reads Central Directory + inflates entries via deflate-raw)
  function parseZipDirectory(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    // Find End of Central Directory (PK\x05\x06)
    let eocd = -1;
    const minPos = Math.max(0, u8.length - 65560);
    for (let i = u8.length - 22; i >= minPos; i--) {
      if (u8[i] === 0x50 && u8[i + 1] === 0x4B && u8[i + 2] === 0x05 && u8[i + 3] === 0x06) {
        eocd = i; break;
      }
    }
    if (eocd < 0) return [];
    const totalEntries = dv.getUint16(eocd + 10, true);
    const cdOffset = dv.getUint32(eocd + 16, true);
    const entries = [];
    let pos = cdOffset;
    const td = new TextDecoder('utf-8');
    for (let i = 0; i < totalEntries && pos + 46 <= u8.length; i++) {
      if (dv.getUint32(pos, true) !== 0x02014B50) break;
      const method = dv.getUint16(pos + 10, true);
      const compSize = dv.getUint32(pos + 20, true);
      const uncompSize = dv.getUint32(pos + 24, true);
      const nameLen = dv.getUint16(pos + 28, true);
      const extraLen = dv.getUint16(pos + 30, true);
      const commentLen = dv.getUint16(pos + 32, true);
      const localOff = dv.getUint32(pos + 42, true);
      const name = td.decode(u8.subarray(pos + 46, pos + 46 + nameLen)).replace(/\\/g, '/');
      entries.push({ name, method, compSize, uncompSize, localOff });
      pos += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  async function extractZipEntry(u8, entry) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const lo = entry.localOff;
    if (lo + 30 > u8.length || dv.getUint32(lo, true) !== 0x04034B50) return null;
    const nameLen = dv.getUint16(lo + 26, true);
    const extraLen = dv.getUint16(lo + 28, true);
    const dataStart = lo + 30 + nameLen + extraLen;
    const raw = u8.subarray(dataStart, dataStart + entry.compSize);
    if (entry.method === 0) return raw.slice();
    if (entry.method === 8) return await inflateBytes(raw, 'deflate-raw');
    return null;
  }

  // Convert raw Windows DIB (BITMAPINFOHEADER + pixels, e.g. Corel RIFF DISP) to PNG data bytes via Canvas
  async function dibToPngBytes(dib) {
    if (!dib || dib.length < 44) return null;
    // Prepend 14-byte BITMAPFILEHEADER so browser decodes BMP natively!
    const dv = new DataView(dib.buffer, dib.byteOffset, dib.byteLength);
    const hdrSize = dv.getUint32(0, true);
    const bpp = dv.getUint16(14, true);
    let clrUsed = hdrSize >= 36 ? dv.getUint32(32, true) : 0;
    if (clrUsed === 0 && bpp <= 8) clrUsed = 1 << bpp;
    const pixelOff = 14 + hdrSize + clrUsed * 4;
    const bmp = new Uint8Array(14 + dib.length);
    const bdv = new DataView(bmp.buffer);
    bmp[0] = 0x42; bmp[1] = 0x4D; // 'BM'
    bdv.setUint32(2, bmp.length, true);
    bdv.setUint32(10, pixelOff, true);
    bmp.set(dib, 14);
    return await imageBytesToPng(bmp, 'image/bmp');
  }

  async function imageBytesToPng(rawBytes, mime) {
    const blob = new Blob([rawBytes], { type: mime || 'image/png' });
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = url;
      });
      const cv = document.createElement('canvas');
      cv.width = img.naturalWidth || 1;
      cv.height = img.naturalHeight || 1;
      cv.getContext('2d').drawImage(img, 0, 0);
      const outBlob = await new Promise((r) => cv.toBlob(r, 'image/png'));
      cv.width = 0; cv.height = 0;
      return outBlob ? new Uint8Array(await outBlob.arrayBuffer()) : null;
    } catch (_) {
      return null;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // Helper: Attach a raw PDF content stream cleanly to a newly created pdf-lib page!
  async function createPdfFromPageSpecs(pageSpecs, metaTitle) {
    const PL = global.PDFLib;
    const pdfDoc = await PL.PDFDocument.create();
    if (metaTitle) pdfDoc.setTitle(metaTitle);
    pdfDoc.setCreator('NillyDoc Pro — created by Nilly graphics (Sotiris Christos)');
    pdfDoc.setProducer('NillyDoc Pro — https://nillygraphics.com/');

    const fontReg = await pdfDoc.embedFont(PL.StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(PL.StandardFonts.HelveticaBold);
    const fontSerif = await pdfDoc.embedFont(PL.StandardFonts.TimesRoman);
    const fontMono = await pdfDoc.embedFont(PL.StandardFonts.Courier);
    const ctx = pdfDoc.context;

    for (const spec of pageSpecs) {
      const pw = clamp(spec.widthPt || 595.28, 18, 14400);
      const ph = clamp(spec.heightPt || 841.89, 18, 14400);
      const pg = pdfDoc.addPage([pw, ph]);

      // Optional background raster preview (for fallback CDR/EPS)
      if (spec.bgImageBytes) {
        try {
          const isJpg = spec.bgImageBytes[0] === 0xFF && spec.bgImageBytes[1] === 0xD8;
          const emb = isJpg ? await pdfDoc.embedJpg(spec.bgImageBytes) : await pdfDoc.embedPng(spec.bgImageBytes);
          const scale = Math.min(pw / emb.width, ph / emb.height);
          const dw = emb.width * scale, dh = emb.height * scale;
          pg.drawImage(emb, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
        } catch (_) {}
      }

      // Optional embedded raster images inside SVG/CDR
      if (spec.images && spec.images.length) {
        for (const im of spec.images) {
          try {
            const isJpg = im.bytes[0] === 0xFF && im.bytes[1] === 0xD8;
            const emb = isJpg ? await pdfDoc.embedJpg(im.bytes) : await pdfDoc.embedPng(im.bytes);
            pg.drawImage(emb, { x: im.x, y: im.y, width: im.w, height: im.h });
          } catch (_) {}
        }
      }

      // Raw native PDF vector content stream (CMYK / RGB paths!)
      if (spec.streamStr && spec.streamStr.trim().length > 0) {
        const streamBytes = encodeAscii('\nq\n' + spec.streamStr + '\nQ\n');
        const contentStream = ctx.flateStream(streamBytes);
        const contentRef = ctx.register(contentStream);
        pg.node.addContentStream(contentRef);
      }

      // Selectable text items (WinAnsi native vector text OR 4x transparent PNG for Greek/Unicode!)
      if (spec.texts && spec.texts.length) {
        for (const t of spec.texts) {
          if (!t.text || !t.text.trim()) continue;
          const fs = clamp(t.sizePt || 12, 4, 300);
          if (isWinAnsiSafe(t.text)) {
            const f = t.family === 'serif' ? fontSerif : (t.family === 'mono' ? fontMono : (t.bold ? fontBold : fontReg));
            const col = t.cmyk
              ? PL.cmyk(clamp(t.cmyk[0], 0, 1), clamp(t.cmyk[1], 0, 1), clamp(t.cmyk[2], 0, 1), clamp(t.cmyk[3], 0, 1))
              : (t.gray !== undefined
                ? PL.grayscale(clamp(t.gray, 0, 1))
                : PL.rgb(clamp(t.rgb ? t.rgb[0] : 0, 0, 1), clamp(t.rgb ? t.rgb[1] : 0, 0, 1), clamp(t.rgb ? t.rgb[2] : 0, 0, 1)));
            pg.drawText(t.text, { x: t.x, y: t.y, size: fs, font: f, color: col });
          } else {
            // Crisp 4x transparent PNG for Greek/Unicode text
            try {
              const sc = 4;
              const cv = document.createElement('canvas');
              const c2 = cv.getContext('2d');
              const fSpec = `${t.bold ? '600' : '400'} ${fs * sc}px "Segoe UI", Arial, sans-serif`;
              c2.font = fSpec;
              const tw = Math.ceil(c2.measureText(t.text).width + 8 * sc);
              const th = Math.ceil(fs * sc * 1.35);
              cv.width = Math.max(4, tw); cv.height = Math.max(4, th);
              const c3 = cv.getContext('2d');
              c3.font = fSpec;
              c3.textBaseline = 'top';
              const r = Math.round((t.rgb ? t.rgb[0] : 0) * 255);
              const g = Math.round((t.rgb ? t.rgb[1] : 0) * 255);
              const b = Math.round((t.rgb ? t.rgb[2] : 0) * 255);
              c3.fillStyle = `rgb(${r},${g},${b})`;
              c3.fillText(t.text, 2 * sc, 1 * sc);
              const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
              cv.width = 0; cv.height = 0;
              if (blob) {
                const emb = await pdfDoc.embedPng(new Uint8Array(await blob.arrayBuffer()));
                pg.drawImage(emb, { x: t.x - 2, y: t.y - fs * 0.25, width: tw / sc, height: th / sc });
              }
            } catch (_) {}
          }
        }
      }
    }

    return await pdfDoc.save({ useObjectStreams: false });
  }

  // ==========================================================================
  // 1. SVG / SVGZ -> TRUE NATIVE VECTOR PDF CONVERTER
  // ==========================================================================
  function parseCssLengthPt(val, fallbackPt) {
    if (!val) return fallbackPt;
    const m = String(val).trim().match(/^([+-]?\d*\.?\d+)\s*(mm|cm|in|pt|pc|px|%)?$/i);
    if (!m) return fallbackPt;
    const n = parseFloat(m[1]);
    if (!Number.isFinite(n) || n <= 0) return fallbackPt;
    const u = (m[2] || 'px').toLowerCase();
    if (u === 'mm') return n * PT_PER_MM;
    if (u === 'cm') return n * 10 * PT_PER_MM;
    if (u === 'in') return n * 72;
    if (u === 'pt') return n;
    if (u === 'pc') return n * 12;
    if (u === 'px') return n * PT_PER_PX;
    return fallbackPt;
  }

  const NAMED_COLORS = {
    black: [0, 0, 0], white: [1, 1, 1], red: [1, 0, 0], green: [0, 0.502, 0], blue: [0, 0, 1],
    yellow: [1, 1, 0], cyan: [0, 1, 1], magenta: [1, 0, 1], gray: [0.5, 0.5, 0.5], grey: [0.5, 0.5, 0.5],
    orange: [1, 0.647, 0], purple: [0.502, 0, 0.502], navy: [0, 0, 0.502], teal: [0, 0.502, 0.502],
    lime: [0, 1, 0], silver: [0.753, 0.753, 0.753], maroon: [0.502, 0, 0], olive: [0.502, 0.502, 0]
  };

  function parseSvgColor(val) {
    if (!val) return null;
    const s = String(val).trim().toLowerCase();
    if (!s || s === 'none' || s === 'transparent' || s.startsWith('url(')) return null;
    if (NAMED_COLORS[s]) return NAMED_COLORS[s];
    if (s.startsWith('#')) {
      let h = s.slice(1);
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      if (h.length >= 6) {
        return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
      }
    }
    const rgbm = s.match(/^rgba?\(\s*([\d.]+%?)\s*[,\s]\s*([\d.]+%?)\s*[,\s]\s*([\d.]+%?)/);
    if (rgbm) {
      const ch = (x) => x.endsWith('%') ? clamp(parseFloat(x) / 100, 0, 1) : clamp(parseFloat(x) / 255, 0, 1);
      return [ch(rgbm[1]), ch(rgbm[2]), ch(rgbm[3])];
    }
    return null;
  }

  function parseSvgTransform(str) {
    let m = [1, 0, 0, 1, 0, 0];
    if (!str) return m;
    const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]+)\)/gi;
    let match;
    while ((match = re.exec(str))) {
      const fn = match[1].toLowerCase();
      const nums = match[2].trim().split(/[\s,]+/).map(parseFloat).filter(Number.isFinite);
      let t = [1, 0, 0, 1, 0, 0];
      if (fn === 'matrix' && nums.length >= 6) t = nums.slice(0, 6);
      else if (fn === 'translate') t = [1, 0, 0, 1, nums[0] || 0, nums[1] || 0];
      else if (fn === 'scale') t = [nums[0] ?? 1, 0, 0, nums[1] ?? nums[0] ?? 1, 0, 0];
      else if (fn === 'rotate' && nums.length >= 1) {
        const rad = (nums[0] * Math.PI) / 180;
        const c = Math.cos(rad), s = Math.sin(rad);
        if (nums.length >= 3) {
          const cx = nums[1], cy = nums[2];
          t = mulMat([1, 0, 0, 1, cx, cy], mulMat([c, s, -s, c, 0, 0], [1, 0, 0, 1, -cx, -cy]));
        } else {
          t = [c, s, -s, c, 0, 0];
        }
      } else if (fn === 'skewx' && nums.length >= 1) t = [1, 0, Math.tan((nums[0] * Math.PI) / 180), 1, 0, 0];
      else if (fn === 'skewy' && nums.length >= 1) t = [1, Math.tan((nums[0] * Math.PI) / 180), 0, 1, 0, 0];
      m = mulMat(m, t);
    }
    return m;
  }

  // Exact SVG elliptical arc (A/a) -> cubic Bezier segments
  function svgArcToCubics(x1, y1, rxIn, ryIn, phiDeg, largeArc, sweep, x2, y2) {
    if (Math.hypot(x2 - x1, y2 - y1) < 1e-6) return [];
    let rx = Math.abs(rxIn), ry = Math.abs(ryIn);
    if (rx < 1e-6 || ry < 1e-6) return [[x1, y1, x2, y2, x2, y2]];
    const phi = (phiDeg * Math.PI) / 180;
    const cosP = Math.cos(phi), sinP = Math.sin(phi);
    const dx2 = (x1 - x2) / 2, dy2 = (y1 - y2) / 2;
    const x1p = cosP * dx2 + sinP * dy2;
    const y1p = -sinP * dx2 + cosP * dy2;
    const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (lam > 1) { const sl = Math.sqrt(lam); rx *= sl; ry *= sl; }
    const rx2 = rx * rx, ry2 = ry * ry;
    const num = Math.max(0, rx2 * ry2 - rx2 * y1p * y1p - ry2 * x1p * x1p);
    const den = rx2 * y1p * y1p + ry2 * x1p * x1p;
    const coef = (largeArc === sweep ? -1 : 1) * Math.sqrt(den > 1e-12 ? num / den : 0);
    const cxp = coef * ((rx * y1p) / ry);
    const cyp = coef * (-(ry * x1p) / rx);
    const cx = cosP * cxp - sinP * cyp + (x1 + x2) / 2;
    const cy = sinP * cxp + cosP * cyp + (y1 + y2) / 2;
    const ang = (ux, uy, vx, vy) => {
      const dot = ux * vx + uy * vy;
      const len = Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1;
      const a = Math.acos(clamp(dot / len, -1, 1));
      return (ux * vy - uy * vx) < 0 ? -a : a;
    };
    const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!sweep && dt > 0) dt -= Math.PI * 2;
    if (sweep && dt < 0) dt += Math.PI * 2;
    const segs = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2)));
    const delta = dt / segs;
    const alpha = (4 / 3) * Math.tan(delta / 4);
    const out = [];
    for (let i = 0; i < segs; i++) {
      const a1 = t1 + i * delta, a2 = a1 + delta;
      const c1 = Math.cos(a1), s1 = Math.sin(a1), c2 = Math.cos(a2), s2 = Math.sin(a2);
      const mapP = (px, py) => [cosP * px * rx - sinP * py * ry + cx, sinP * px * rx + cosP * py * ry + cy];
      const cp1 = mapP(c1 - alpha * s1, s1 + alpha * c1);
      const cp2 = mapP(c2 + alpha * s2, s2 - alpha * c2);
      const ep = mapP(c2, s2);
      out.push([cp1[0], cp1[1], cp2[0], cp2[1], ep[0], ep[1]]);
    }
    return out;
  }

  function svgPathToPdfCmds(dStr, ctm) {
    const tokens = [];
    const re = /([AaCcHhLlMmQqSsTtVvZz])|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g;
    let m;
    while ((m = re.exec(dStr || ''))) {
      if (m[1]) tokens.push({ cmd: m[1] });
      else tokens.push({ num: parseFloat(m[2]) });
    }
    const cmds = [];
    let i = 0, cmd = '', cx = 0, cy = 0, sx = 0, sy = 0, lcx = 0, lcy = 0, prevCmd = '';
    const nextN = () => (i < tokens.length && tokens[i].num !== undefined ? tokens[i++].num : 0);
    const hasN = () => i < tokens.length && tokens[i].num !== undefined;
    const pt = (x, y) => applyMat(ctm, x, y);

    while (i < tokens.length) {
      if (tokens[i].cmd) { cmd = tokens[i++].cmd; }
      const rel = cmd === cmd.toLowerCase();
      const C = cmd.toUpperCase();
      if (C === 'M') {
        let first = true;
        while (hasN()) {
          const x = nextN() + (rel ? cx : 0), y = nextN() + (rel ? cy : 0);
          const p = pt(x, y);
          cmds.push(first ? `${fmt(p[0])} ${fmt(p[1])} m` : `${fmt(p[0])} ${fmt(p[1])} l`);
          cx = x; cy = y;
          if (first) { sx = x; sy = y; first = false; }
        }
        prevCmd = C;
      } else if (C === 'L') {
        while (hasN()) {
          const x = nextN() + (rel ? cx : 0), y = nextN() + (rel ? cy : 0);
          const p = pt(x, y);
          cmds.push(`${fmt(p[0])} ${fmt(p[1])} l`);
          cx = x; cy = y;
        }
        prevCmd = C;
      } else if (C === 'H') {
        while (hasN()) {
          cx = nextN() + (rel ? cx : 0);
          const p = pt(cx, cy);
          cmds.push(`${fmt(p[0])} ${fmt(p[1])} l`);
        }
        prevCmd = C;
      } else if (C === 'V') {
        while (hasN()) {
          cy = nextN() + (rel ? cy : 0);
          const p = pt(cx, cy);
          cmds.push(`${fmt(p[0])} ${fmt(p[1])} l`);
        }
        prevCmd = C;
      } else if (C === 'C') {
        while (hasN()) {
          const x1 = nextN() + (rel ? cx : 0), y1 = nextN() + (rel ? cy : 0);
          const x2 = nextN() + (rel ? cx : 0), y2 = nextN() + (rel ? cy : 0);
          const x = nextN() + (rel ? cx : 0), y = nextN() + (rel ? cy : 0);
          const p1 = pt(x1, y1), p2 = pt(x2, y2), p3 = pt(x, y);
          cmds.push(`${fmt(p1[0])} ${fmt(p1[1])} ${fmt(p2[0])} ${fmt(p2[1])} ${fmt(p3[0])} ${fmt(p3[1])} c`);
          lcx = x2; lcy = y2; cx = x; cy = y; prevCmd = 'C';
        }
      } else if (C === 'S') {
        while (hasN()) {
          const x1 = (prevCmd === 'C' || prevCmd === 'S') ? 2 * cx - lcx : cx;
          const y1 = (prevCmd === 'C' || prevCmd === 'S') ? 2 * cy - lcy : cy;
          const x2 = nextN() + (rel ? cx : 0), y2 = nextN() + (rel ? cy : 0);
          const x = nextN() + (rel ? cx : 0), y = nextN() + (rel ? cy : 0);
          const p1 = pt(x1, y1), p2 = pt(x2, y2), p3 = pt(x, y);
          cmds.push(`${fmt(p1[0])} ${fmt(p1[1])} ${fmt(p2[0])} ${fmt(p2[1])} ${fmt(p3[0])} ${fmt(p3[1])} c`);
          lcx = x2; lcy = y2; cx = x; cy = y; prevCmd = 'S';
        }
      } else if (C === 'Q') {
        while (hasN()) {
          const qx = nextN() + (rel ? cx : 0), qy = nextN() + (rel ? cy : 0);
          const x = nextN() + (rel ? cx : 0), y = nextN() + (rel ? cy : 0);
          const p1 = pt(cx + (2 / 3) * (qx - cx), cy + (2 / 3) * (qy - cy));
          const p2 = pt(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y));
          const p3 = pt(x, y);
          cmds.push(`${fmt(p1[0])} ${fmt(p1[1])} ${fmt(p2[0])} ${fmt(p2[1])} ${fmt(p3[0])} ${fmt(p3[1])} c`);
          lcx = qx; lcy = qy; cx = x; cy = y; prevCmd = 'Q';
        }
      } else if (C === 'T') {
        while (hasN()) {
          const qx = (prevCmd === 'Q' || prevCmd === 'T') ? 2 * cx - lcx : cx;
          const qy = (prevCmd === 'Q' || prevCmd === 'T') ? 2 * cy - lcy : cy;
          const x = nextN() + (rel ? cx : 0), y = nextN() + (rel ? cy : 0);
          const p1 = pt(cx + (2 / 3) * (qx - cx), cy + (2 / 3) * (qy - cy));
          const p2 = pt(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y));
          const p3 = pt(x, y);
          cmds.push(`${fmt(p1[0])} ${fmt(p1[1])} ${fmt(p2[0])} ${fmt(p2[1])} ${fmt(p3[0])} ${fmt(p3[1])} c`);
          lcx = qx; lcy = qy; cx = x; cy = y; prevCmd = 'T';
        }
      } else if (C === 'A') {
        while (hasN()) {
          const rx = nextN(), ry = nextN(), rot = nextN(), laf = nextN(), swf = nextN();
          const x = nextN() + (rel ? cx : 0), y = nextN() + (rel ? cy : 0);
          for (const seg of svgArcToCubics(cx, cy, rx, ry, rot, !!laf, !!swf, x, y)) {
            const p1 = pt(seg[0], seg[1]), p2 = pt(seg[2], seg[3]), p3 = pt(seg[4], seg[5]);
            cmds.push(`${fmt(p1[0])} ${fmt(p1[1])} ${fmt(p2[0])} ${fmt(p2[1])} ${fmt(p3[0])} ${fmt(p3[1])} c`);
          }
          cx = x; cy = y; prevCmd = 'A';
        }
      } else if (C === 'Z') {
        cmds.push('h');
        cx = sx; cy = sy; prevCmd = 'Z';
      } else {
        i++;
      }
    }
    return cmds;
  }

  async function importSvgToPdf(rawBytes, fileName) {
    let bytes = rawBytes;
    // Decompress .svgz (GZip 1F 8B) automatically!
    if (bytes.length > 2 && bytes[0] === 0x1F && bytes[1] === 0x8B) {
      bytes = await inflateBytes(bytes, 'gzip');
    }
    const svgText = new TextDecoder('utf-8').decode(bytes);
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    const root = doc.documentElement;
    if (!root || root.tagName.toLowerCase() !== 'svg') throw new Error('Μη έγκυρο αρχείο SVG.');

    const vbAttr = root.getAttribute('viewBox');
    let vbX = 0, vbY = 0, vbW = 0, vbH = 0;
    if (vbAttr) {
      const nums = vbAttr.trim().split(/[\s,]+/).map(parseFloat);
      if (nums.length === 4 && nums[2] > 0 && nums[3] > 0) [vbX, vbY, vbW, vbH] = nums;
    }
    let pageW = parseCssLengthPt(root.getAttribute('width'), vbW > 0 ? vbW * PT_PER_PX : 595.28);
    let pageH = parseCssLengthPt(root.getAttribute('height'), vbH > 0 ? vbH * PT_PER_PX : 841.89);
    if (!vbW || !vbH) { vbW = pageW / PT_PER_PX; vbH = pageH / PT_PER_PX; }

    // Parse simple CSS class rules inside <style>
    const cssRules = {};
    root.querySelectorAll('style').forEach((st) => {
      const txt = st.textContent || '';
      const re = /([.#]?[a-zA-Z0-9_-]+)\s*\{([^}]+)\}/g;
      let rm;
      while ((rm = re.exec(txt))) {
        const decls = {};
        rm[2].split(';').forEach((kv) => {
          const idx = kv.indexOf(':');
          if (idx > 0) decls[kv.slice(0, idx).trim().toLowerCase()] = kv.slice(idx + 1).trim();
        });
        cssRules[rm[1].trim()] = { ...(cssRules[rm[1].trim()] || {}), ...decls };
      }
    });

    // Base coordinate matrix: SVG (vbX..vbX+vbW, vbY..vbY+vbH, Y-down) -> PDF (0..pageW, 0..pageH, Y-up)
    const sx = pageW / vbW, sy = pageH / vbH;
    const baseCtm = [sx, 0, 0, -sy, -vbX * sx, pageH + vbY * sy];

    const ops = [];
    const texts = [];
    const images = [];
    let vectorCount = 0;

    const getStyle = (el, inherited) => {
      const st = { ...inherited };
      const tag = el.tagName.toLowerCase();
      if (cssRules[tag]) Object.assign(st, cssRules[tag]);
      const cls = el.getAttribute('class');
      if (cls) cls.trim().split(/\s+/).forEach((c) => { if (cssRules['.' + c]) Object.assign(st, cssRules['.' + c]); });
      const id = el.getAttribute('id');
      if (id && cssRules['#' + id]) Object.assign(st, cssRules['#' + id]);
      for (const attr of ['fill', 'stroke', 'stroke-width', 'fill-rule', 'font-size', 'font-weight', 'font-family', 'display', 'visibility']) {
        const v = el.getAttribute(attr);
        if (v !== null && v !== '') st[attr] = v;
      }
      const inline = el.getAttribute('style');
      if (inline) {
        inline.split(';').forEach((kv) => {
          const idx = kv.indexOf(':');
          if (idx > 0) st[kv.slice(0, idx).trim().toLowerCase()] = kv.slice(idx + 1).trim();
        });
      }
      return st;
    };

    const emitPath = (pathCmds, st, ctm) => {
      if (!pathCmds.length) return;
      const fillCol = st.fill === undefined ? [0, 0, 0] : parseSvgColor(st.fill);
      const strokeCol = parseSvgColor(st.stroke);
      if (!fillCol && !strokeCol) return;
      const ctmScale = (Math.hypot(ctm[0], ctm[1]) + Math.hypot(ctm[2], ctm[3])) / 2 || 1;
      const lw = Math.max(0.25, (parseFloat(st['stroke-width']) || 1) * ctmScale);
      ops.push('q');
      if (fillCol) ops.push(`${fmt(fillCol[0])} ${fmt(fillCol[1])} ${fmt(fillCol[2])} rg`);
      if (strokeCol) ops.push(`${fmt(strokeCol[0])} ${fmt(strokeCol[1])} ${fmt(strokeCol[2])} RG ${fmt(lw)} w`);
      ops.push(pathCmds.join('\n'));
      const eo = st['fill-rule'] === 'evenodd';
      if (fillCol && strokeCol) ops.push(eo ? 'B*' : 'B');
      else if (fillCol) ops.push(eo ? 'f*' : 'f');
      else ops.push('S');
      ops.push('Q');
      vectorCount++;
    };

    const walk = async (node, parentCtm, parentStyle) => {
      if (!node || node.nodeType !== 1) return;
      const tag = node.tagName.toLowerCase().replace(/^svg:/, '');
      if (['defs', 'style', 'title', 'desc', 'metadata', 'clippath', 'mask', 'lineargradient', 'radialgradient', 'filter'].includes(tag)) return;
      const st = getStyle(node, parentStyle);
      if (st.display === 'none' || st.visibility === 'hidden') return;
      const localT = parseSvgTransform(node.getAttribute('transform'));
      const ctm = mulMat(parentCtm, localT);

      if (tag === 'g' || tag === 'svg' || tag === 'a') {
        for (const ch of node.children) await walk(ch, ctm, st);
        return;
      }

      if (tag === 'path') {
        emitPath(svgPathToPdfCmds(node.getAttribute('d') || '', ctm), st, ctm);
      } else if (tag === 'rect') {
        const x = parseFloat(node.getAttribute('x')) || 0;
        const y = parseFloat(node.getAttribute('y')) || 0;
        const w = parseFloat(node.getAttribute('width')) || 0;
        const h = parseFloat(node.getAttribute('height')) || 0;
        if (w > 0 && h > 0) {
          let rx = Math.min(w / 2, parseFloat(node.getAttribute('rx')) || 0);
          let ry = Math.min(h / 2, parseFloat(node.getAttribute('ry')) || rx);
          if (rx === 0 && ry > 0) rx = ry;
          if (rx > 0.01) {
            const k = 0.55228475;
            const d = `M${x + rx} ${y} L${x + w - rx} ${y} C${x + w - rx + rx * k} ${y} ${x + w} ${y + ry - ry * k} ${x + w} ${y + ry} ` +
              `L${x + w} ${y + h - ry} C${x + w} ${y + h - ry + ry * k} ${x + w - rx + rx * k} ${y + h} ${x + w - rx} ${y + h} ` +
              `L${x + rx} ${y + h} C${x + rx - rx * k} ${y + h} ${x} ${y + h - ry + ry * k} ${x} ${y + h - ry} ` +
              `L${x} ${y + ry} C${x} ${y + ry - ry * k} ${x + rx - rx * k} ${y} ${x + rx} ${y} Z`;
            emitPath(svgPathToPdfCmds(d, ctm), st, ctm);
          } else {
            const p0 = applyMat(ctm, x, y), p1 = applyMat(ctm, x + w, y), p2 = applyMat(ctm, x + w, y + h), p3 = applyMat(ctm, x, y + h);
            emitPath([`${fmt(p0[0])} ${fmt(p0[1])} m`, `${fmt(p1[0])} ${fmt(p1[1])} l`, `${fmt(p2[0])} ${fmt(p2[1])} l`, `${fmt(p3[0])} ${fmt(p3[1])} l`, 'h'], st, ctm);
          }
        }
      } else if (tag === 'circle' || tag === 'ellipse') {
        const cx = parseFloat(node.getAttribute('cx')) || 0;
        const cy = parseFloat(node.getAttribute('cy')) || 0;
        const rx = tag === 'circle' ? (parseFloat(node.getAttribute('r')) || 0) : (parseFloat(node.getAttribute('rx')) || 0);
        const ry = tag === 'circle' ? rx : (parseFloat(node.getAttribute('ry')) || rx);
        if (rx > 0 && ry > 0) {
          const kx = rx * 0.55228475, ky = ry * 0.55228475;
          const d = `M${cx} ${cy - ry} C${cx + kx} ${cy - ry} ${cx + rx} ${cy - ky} ${cx + rx} ${cy} ` +
            `C${cx + rx} ${cy + ky} ${cx + kx} ${cy + ry} ${cx} ${cy + ry} ` +
            `C${cx - kx} ${cy + ry} ${cx - rx} ${cy + ky} ${cx - rx} ${cy} ` +
            `C${cx - rx} ${cy - ky} ${cx - kx} ${cy - ry} ${cx} ${cy - ry} Z`;
          emitPath(svgPathToPdfCmds(d, ctm), st, ctm);
        }
      } else if (tag === 'line') {
        const p0 = applyMat(ctm, parseFloat(node.getAttribute('x1')) || 0, parseFloat(node.getAttribute('y1')) || 0);
        const p1 = applyMat(ctm, parseFloat(node.getAttribute('x2')) || 0, parseFloat(node.getAttribute('y2')) || 0);
        emitPath([`${fmt(p0[0])} ${fmt(p0[1])} m`, `${fmt(p1[0])} ${fmt(p1[1])} l`], { ...st, fill: 'none' }, ctm);
      } else if (tag === 'polyline' || tag === 'polygon') {
        const nums = (node.getAttribute('points') || '').trim().split(/[\s,]+/).map(parseFloat).filter(Number.isFinite);
        if (nums.length >= 4) {
          const cmds = [];
          for (let k = 0; k + 1 < nums.length; k += 2) {
            const p = applyMat(ctm, nums[k], nums[k + 1]);
            cmds.push(`${fmt(p[0])} ${fmt(p[1])} ${k === 0 ? 'm' : 'l'}`);
          }
          if (tag === 'polygon') cmds.push('h');
          emitPath(cmds, tag === 'polyline' ? { ...st, fill: st.fill || 'none' } : st, ctm);
        }
      } else if (tag === 'text') {
        const txt = (node.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt) {
          const x = parseFloat(node.getAttribute('x')) || 0;
          const y = parseFloat(node.getAttribute('y')) || 0;
          const p = applyMat(ctm, x, y);
          const scaleY = Math.hypot(ctm[2], ctm[3]) || 1;
          const fs = clamp((parseFloat(st['font-size']) || 16) * scaleY, 4, 240);
          const col = st.fill === undefined ? [0, 0, 0] : (parseSvgColor(st.fill) || [0, 0, 0]);
          const bold = /bold|[6-9]00/i.test(String(st['font-weight'] || ''));
          const fam = /serif|times|georgia/i.test(String(st['font-family'] || '')) ? 'serif' : (/mono|courier/i.test(String(st['font-family'] || '')) ? 'mono' : 'sans');
          texts.push({ text: txt, x: p[0], y: p[1], sizePt: fs, rgb: col, bold, family: fam });
        }
      } else if (tag === 'image') {
        const href = node.getAttribute('href') || node.getAttribute('xlink:href') || '';
        if (href.startsWith('data:image/')) {
          try {
            const resp = await fetch(href);
            const ab = new Uint8Array(await resp.arrayBuffer());
            const x = parseFloat(node.getAttribute('x')) || 0, y = parseFloat(node.getAttribute('y')) || 0;
            const w = parseFloat(node.getAttribute('width')) || vbW, h = parseFloat(node.getAttribute('height')) || vbH;
            const pTL = applyMat(ctm, x, y), pBR = applyMat(ctm, x + w, y + h);
            images.push({
              bytes: ab,
              x: Math.min(pTL[0], pBR[0]),
              y: Math.min(pTL[1], pBR[1]),
              w: Math.abs(pBR[0] - pTL[0]),
              h: Math.abs(pBR[1] - pTL[1])
            });
          } catch (_) {}
        }
      }
    };

    await walk(root, baseCtm, {});
    const pdfBytes = await createPdfFromPageSpecs([{ widthPt: pageW, heightPt: pageH, streamStr: ops.join('\n'), texts, images }], fileName);
    return {
      pdfBytes,
      sourceFormat: 'SVG',
      summary: `SVG Vector (${vectorCount} διανύσματα, ${texts.length} κείμενα · ${(pageW / PT_PER_MM).toFixed(1)}×${(pageH / PT_PER_MM).toFixed(1)} mm)`
    };
  }

  // ==========================================================================
  // 2. ADOBE ILLUSTRATOR (.AI / .AIT) & EPS (.EPS) IMPORTER
  // ==========================================================================
  async function importAiOrEpsToPdf(rawBytes, fileName) {
    // Fast Path: 95%+ of Illustrator .ai / .ait files contain a 100% native PDF stream!
    const pdfPos = findBytes(rawBytes, '%PDF-', 65536);
    if (pdfPos >= 0) {
      const sliced = pdfPos === 0 ? rawBytes : rawBytes.slice(pdfPos);
      return {
        pdfBytes: sliced,
        sourceFormat: /\.ait$/i.test(fileName) ? 'AIT' : 'AI',
        summary: 'Adobe Illustrator (Native PDF Artboards · CMYK/Spot & Vector)'
      };
    }

    // Handle DOS-EPS Binary Wrapper (C5 D0 D3 C6) if present!
    let psBytes = rawBytes;
    let tiffPreview = null;
    if (rawBytes.length >= 30 && rawBytes[0] === 0xC5 && rawBytes[1] === 0xD0 && rawBytes[2] === 0xD3 && rawBytes[3] === 0xC6) {
      const dv = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
      const psOff = dv.getUint32(4, true), psLen = dv.getUint32(8, true);
      const tiffOff = dv.getUint32(20, true), tiffLen = dv.getUint32(24, true);
      if (psOff > 0 && psOff + psLen <= rawBytes.length) psBytes = rawBytes.subarray(psOff, psOff + psLen);
      if (tiffOff > 0 && tiffLen > 32 && tiffOff + tiffLen <= rawBytes.length) tiffPreview = rawBytes.subarray(tiffOff, tiffOff + tiffLen);
    }

    // Decode PostScript / Classic Illustrator vector operators -> native PDF!
    const psText = new TextDecoder('latin1').decode(psBytes);
    let minX = 0, minY = 0, maxX = 595.28, maxY = 841.89;
    const hbb = psText.match(/%%HiResBoundingBox:\s*([+-]?[\d.]+)\s+([+-]?[\d.]+)\s+([+-]?[\d.]+)\s+([+-]?[\d.]+)/);
    const bb = hbb || psText.match(/%%BoundingBox:\s*([+-]?[\d.]+)\s+([+-]?[\d.]+)\s+([+-]?[\d.]+)\s+([+-]?[\d.]+)/);
    if (bb) {
      const x1 = parseFloat(bb[1]), y1 = parseFloat(bb[2]), x2 = parseFloat(bb[3]), y2 = parseFloat(bb[4]);
      if (x2 > x1 && y2 > y1) { minX = x1; minY = y1; maxX = x2; maxY = y2; }
    }
    const pw = clamp(maxX - minX, 18, 14400);
    const ph = clamp(maxY - minY, 18, 14400);

    // Strip binary preview / setup boilerplate where possible, tokenize PostScript ops cleanly
    const ops = [`1 0 0 1 ${fmt(-minX)} ${fmt(-minY)} cm`];
    const texts = [];
    let vecCount = 0;

    let args = [];
    let curX = 0, curY = 0;
    let fillColor = { kind: 'cmyk', vals: [0, 0, 0, 1] };
    let fontSize = 12;
    let textPos = [minX + 36, maxY - 48];
    const tokenRe = /%[^\r\n]*|\((?:\\.|[^\\)])*\)|\/[^\s()<>[\]{}/%]+|[^\s()<>[\]{}/%]+/g;
    let tm;
    let inPreview = false;
    let tokGuard = 0;

    while ((tm = tokenRe.exec(psText)) && ++tokGuard < 220000) {
      const tok = tm[0];
      if (tok.startsWith('%')) {
        if (tok.includes('%%BeginPreview')) inPreview = true;
        else if (tok.includes('%%EndPreview')) inPreview = false;
        continue;
      }
      if (inPreview) continue;
      if (tok.startsWith('(')) {
        args.push({ t: 'str', v: tok.slice(1, -1).replace(/\\([()\\])/g, '$1') });
        continue;
      }
      if (tok.startsWith('/')) { args.push({ t: 'name', v: tok.slice(1) }); continue; }
      const n = Number(tok);
      if (tok !== '' && Number.isFinite(n)) { args.push({ t: 'num', v: n }); continue; }

      const nums = () => args.filter((a) => a.t === 'num').map((a) => a.v);
      const op = tok;
      if (op === 'gsave' || op === 'q') ops.push('q');
      else if (op === 'grestore' || op === 'Q') ops.push('Q');
      else if (op === 'w' || op === 'setlinewidth') { const ns = nums(); if (ns.length) ops.push(`${fmt(Math.abs(ns[ns.length - 1]))} w`); }
      else if (op === 'g' || op === 'setgray') { const ns = nums(); if (ns.length) { const v = clamp(ns[ns.length - 1], 0, 1); ops.push(`${fmt(v)} g`); fillColor = { kind: 'rgb', vals: [v, v, v] }; } }
      else if (op === 'G') { const ns = nums(); if (ns.length) ops.push(`${fmt(clamp(ns[ns.length - 1], 0, 1))} G`); }
      else if (op === 'k' || op === 'setcmykcolor') {
        const ns = nums();
        if (ns.length >= 4) { const c = ns.slice(-4).map((x) => clamp(x, 0, 1)); ops.push(`${c.map(fmt).join(' ')} k`); fillColor = { kind: 'cmyk', vals: c }; }
      } else if (op === 'K') {
        const ns = nums();
        if (ns.length >= 4) { const c = ns.slice(-4).map((x) => clamp(x, 0, 1)); ops.push(`${c.map(fmt).join(' ')} K`); }
      } else if (op === 'Xa' || op === 'rg' || op === 'setrgbcolor') {
        const ns = nums();
        if (ns.length >= 3) { const c = ns.slice(-3).map((x) => clamp(x, 0, 1)); ops.push(`${c.map(fmt).join(' ')} rg`); fillColor = { kind: 'rgb', vals: c }; }
      } else if (op === 'XA' || op === 'RG') {
        const ns = nums();
        if (ns.length >= 3) { const c = ns.slice(-3).map((x) => clamp(x, 0, 1)); ops.push(`${c.map(fmt).join(' ')} RG`); }
      } else if (op === 'x' || op === 'X') {
        // Illustrator Spot Color: c m y k (SpotName) tint x/X
        const ns = nums();
        if (ns.length >= 5) {
          const tint = 1 - clamp(ns[ns.length - 1], 0, 1);
          const c = ns.slice(0, 4).map((v) => clamp(v * tint, 0, 1));
          ops.push(`${c.map(fmt).join(' ')} ${op === 'x' ? 'k' : 'K'}`);
          if (op === 'x') fillColor = { kind: 'cmyk', vals: c };
        }
      } else if (op === 'translate') {
        const ns = nums(); if (ns.length >= 2) ops.push(`1 0 0 1 ${fmt(ns[0])} ${fmt(ns[1])} cm`);
      } else if (op === 'scale') {
        const ns = nums(); if (ns.length >= 2) ops.push(`${fmt(ns[0])} 0 0 ${fmt(ns[1])} 0 0 cm`);
      } else if (op === 'rotate') {
        const ns = nums(); if (ns.length >= 1) { const r = (ns[0] * Math.PI) / 180; ops.push(`${fmt(Math.cos(r))} ${fmt(Math.sin(r))} ${fmt(-Math.sin(r))} ${fmt(Math.cos(r))} 0 0 cm`); }
      } else if (op === 'cm' || op === 'concat') {
        const ns = nums(); if (ns.length >= 6) ops.push(`${ns.slice(-6).map(fmt).join(' ')} cm`);
      } else if (op === 'm' || op === 'moveto') {
        const ns = nums(); if (ns.length >= 2) { curX = ns[ns.length - 2]; curY = ns[ns.length - 1]; textPos = [curX - minX, curY - minY]; ops.push(`${fmt(curX)} ${fmt(curY)} m`); }
      } else if (op === 'l' || op === 'L' || op === 'lineto') {
        const ns = nums(); if (ns.length >= 2) { curX = ns[ns.length - 2]; curY = ns[ns.length - 1]; ops.push(`${fmt(curX)} ${fmt(curY)} l`); }
      } else if (op === 'rmoveto') {
        const ns = nums(); if (ns.length >= 2) { curX += ns[0]; curY += ns[1]; ops.push(`${fmt(curX)} ${fmt(curY)} m`); }
      } else if (op === 'rlineto') {
        const ns = nums(); if (ns.length >= 2) { curX += ns[0]; curY += ns[1]; ops.push(`${fmt(curX)} ${fmt(curY)} l`); }
      } else if (op === 'c' || op === 'C' || op === 'curveto') {
        const ns = nums();
        if (ns.length >= 6) { const s = ns.slice(-6); curX = s[4]; curY = s[5]; ops.push(`${s.map(fmt).join(' ')} c`); }
      } else if (op === 'v' || op === 'V') {
        const ns = nums(); if (ns.length >= 4) { const s = ns.slice(-4); curX = s[2]; curY = s[3]; ops.push(`${s.map(fmt).join(' ')} v`); }
      } else if (op === 'y' || op === 'Y') {
        const ns = nums(); if (ns.length >= 4) { const s = ns.slice(-4); curX = s[2]; curY = s[3]; ops.push(`${s.map(fmt).join(' ')} y`); }
      } else if (op === 're') {
        const ns = nums(); if (ns.length >= 4) ops.push(`${ns.slice(-4).map(fmt).join(' ')} re`);
      } else if (op === 'h' || op === 'closepath') {
        ops.push('h');
      } else if (op === 'f' || op === 'F' || op === 'fill') {
        ops.push(op === 'f' ? 'h f' : 'f'); vecCount++;
      } else if (op === 'eofill') {
        ops.push('f*'); vecCount++;
      } else if (op === 's' || op === 'S' || op === 'stroke') {
        ops.push(op === 's' ? 'h S' : 'S'); vecCount++;
      } else if (op === 'b' || op === 'B') {
        ops.push(op === 'b' ? 'h B' : 'B'); vecCount++;
      } else if (op === 'n' || op === 'N' || op === 'newpath') {
        ops.push('n');
      } else if (op === 'Tf' || op === 'scalefont') {
        const ns = nums(); if (ns.length) fontSize = clamp(Math.abs(ns[ns.length - 1]), 5, 240);
      } else if (op === 'Tm') {
        const ns = nums(); if (ns.length >= 6) textPos = [ns[4] - minX, ns[5] - minY];
      } else if (op === 'Tx' || op === 'show') {
        const sArg = args.find((a) => a.t === 'str');
        if (sArg && sArg.v.trim()) {
          texts.push({
            text: sArg.v.trim(), x: textPos[0], y: textPos[1], sizePt: fontSize,
            cmyk: fillColor.kind === 'cmyk' ? fillColor.vals : null,
            gray: fillColor.kind === 'gray' ? fillColor.vals[0] : undefined,
            rgb: fillColor.kind === 'rgb' ? fillColor.vals : null
          });
        }
      }
      args = [];
    }

    let bgImageBytes = null;
    if (vecCount === 0 && texts.length === 0 && tiffPreview) {
      bgImageBytes = await imageBytesToPng(tiffPreview, 'image/tiff');
    }

    const pdfBytes = await createPdfFromPageSpecs([{ widthPt: pw, heightPt: ph, streamStr: ops.join('\n'), texts, bgImageBytes }], fileName);
    return {
      pdfBytes,
      sourceFormat: /\.eps/i.test(fileName) ? 'EPS' : 'AI-PS',
      summary: `PostScript Vector (${vecCount} διανύσματα, ${texts.length} κείμενα · ${(pw / PT_PER_MM).toFixed(1)}×${(ph / PT_PER_MM).toFixed(1)} mm)`
    };
  }

  // ==========================================================================
  // 3. CORELDRAW (.CDR / .CDT / .CMX / .DES) UNIVERSAL VECTOR IMPORTER (v7–2025)
  // Supports:
  //   - CorelDRAW X6–2025 ZIP (content/root.dat + content/dataFileList.dat + content/data/*.dat)
  //   - CorelDRAW X4–X5 ZIP (content/riffData.cdr + LIST cmpr block-size tables)
  //   - Classic CorelDRAW v7–X3 RIFF (LIST cmpr block-size tables + uncompressed)
  //   - Automatic high-res preview fallback if a file is bitmap-only / encrypted
  // ==========================================================================
  function decodeCorelColorAt(u8, dv, offModel, offBytes) {
    if (offBytes + 4 > u8.length || offModel + 2 > u8.length) return null;
    const model = dv.getUint16(offModel, true);
    const b0 = u8[offBytes], b1 = u8[offBytes + 1], b2 = u8[offBytes + 2], b3 = u8[offBytes + 3];
    if (model === 2 || model === 3 || model === 4) {
      const scale = (model === 2 || (b0 <= 100 && b1 <= 100 && b2 <= 100 && b3 <= 100)) ? 100 : 255;
      return { kind: 'cmyk', vals: [clamp(b0 / scale, 0, 1), clamp(b1 / scale, 0, 1), clamp(b2 / scale, 0, 1), clamp(b3 / scale, 0, 1)] };
    }
    if (model === 0x11) {
      // CMYK255 (0..255 per channel — very common in CorelDRAW X4–2025!)
      return { kind: 'cmyk', vals: [b0 / 255, b1 / 255, b2 / 255, b3 / 255] };
    }
    if (model === 5 || model === 6) {
      // BGR (model 5) / RGB (model 6)
      return model === 5
        ? { kind: 'rgb', vals: [b2 / 255, b1 / 255, b0 / 255] }
        : { kind: 'rgb', vals: [b0 / 255, b1 / 255, b2 / 255] };
    }
    if (model === 9) {
      return { kind: 'gray', vals: [b0 / 255] };
    }
    return null;
  }

  function findCorelX6Color(u8, dv, startOff) {
    // CorelDRAW X6–2025 embeds a 5-byte marker [01 0C 00 00 00] followed by u16 model (+5) and 4 color bytes (+13)
    const lim = u8.length - 17;
    for (let i = startOff; i <= lim; i++) {
      if (u8[i] === 0x01 && u8[i + 1] === 0x0C && u8[i + 2] === 0x00 && u8[i + 3] === 0x00 && u8[i + 4] === 0x00) {
        const col = decodeCorelColorAt(u8, dv, i + 5, i + 13);
        if (col) return col;
      }
    }
    return null;
  }

  function mulCorelMat(a, b) {
    return [
      a[0] * b[0] + a[1] * b[3],
      a[0] * b[1] + a[1] * b[4],
      a[0] * b[2] + a[1] * b[5] + a[2],
      a[3] * b[0] + a[4] * b[3],
      a[3] * b[1] + a[4] * b[4],
      a[3] * b[2] + a[4] * b[5] + a[5]
    ];
  }

  function parseCorelTrfd(buf) {
    if (!buf || buf.length < 64) return null;
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    // X6–2025: u16 type 0x0008 at offset 32 -> 6 IEEE-754 doubles at offset 40
    // v7–X5:   u16 type 0x0008 at offset 24 -> 6 IEEE-754 doubles at offset 32
    const tryOffsets = [];
    if (buf.length >= 88 && dv.getUint16(32, true) === 8) tryOffsets.push(40);
    else if (buf.length >= 80 && dv.getUint16(24, true) === 8) tryOffsets.push(32);
    else {
      if (buf.length >= 88) tryOffsets.push(40);
      if (buf.length >= 80) tryOffsets.push(32);
      if (buf.length >= 64) tryOffsets.push(16);
    }
    for (const off of tryOffsets) {
      if (off + 48 > buf.length) continue;
      const a = dv.getFloat64(off, true), b = dv.getFloat64(off + 8, true), tx = dv.getFloat64(off + 16, true);
      const c = dv.getFloat64(off + 24, true), d = dv.getFloat64(off + 32, true), ty = dv.getFloat64(off + 40, true);
      const linMag = Math.hypot(a, b, c, d);
      if ([a, b, tx, c, d, ty].every(Number.isFinite) && linMag > 1e-6 && linMag < 1e4 && Math.abs(tx) < 1e10 && Math.abs(ty) < 1e10) {
        return [a, b, tx, c, d, ty];
      }
    }
    return null;
  }

  async function decompressCorelCmpr(body) {
    if (!body || body.length < 28) return null;
    const dv = new DataView(body.buffer, body.byteOffset, body.byteLength);
    const compLen = dv.getUint32(0, true);
    const blocksLen = dv.getUint32(8, true);
    const sig = asciiOf(body, 16, 4);
    const z1Start = sig === 'CPng' ? 24 : 16;
    // Note: compLen INCLUDES the 8-byte 'CPng'+flags header at offset 16..23!
    // Chromium DecompressionStream('deflate') requires exact stream end with ZERO trailing bytes.
    const z1End = Math.min(body.length, sig === 'CPng' ? (16 + compLen) : (16 + compLen));
    if (z1Start >= z1End) return null;

    let mainData = null;
    try {
      mainData = await inflateBytes(body.subarray(z1Start, z1End), 'deflate');
    } catch (_) {
      try { mainData = await inflateBytes(body.subarray(z1Start, Math.min(body.length, z1Start + compLen)), 'deflate'); } catch (_2) { return null; }
    }
    if (!mainData || mainData.length < 8) return null;

    // Locate second 'CPng' header containing the uint32[] block-size lookup table!
    let sizes = null;
    const searchFrom = Math.max(z1Start, z1End - 16);
    const relP2 = findBytes(body.subarray(searchFrom), 'CPng', body.length - searchFrom);
    if (relP2 >= 0) {
      const p2 = searchFrom + relP2;
      const z2Start = p2 + 8;
      const z2End = blocksLen > 8 ? Math.min(body.length, p2 + blocksLen) : body.length;
      if (z2Start < z2End) {
        try {
          const sBytes = await inflateBytes(body.subarray(z2Start, z2End), 'deflate');
          if (sBytes && sBytes.length >= 4) {
            const sdv = new DataView(sBytes.buffer, sBytes.byteOffset, sBytes.byteLength);
            const count = Math.floor(sBytes.length / 4);
            sizes = new Uint32Array(count);
            for (let i = 0; i < count; i++) sizes[i] = sdv.getUint32(i * 4, true);
          }
        } catch (_) {}
      }
    }
    return { data: mainData, sizes };
  }

  async function parseCorelRiffDocument(riffBytes, x6DataFiles) {
    if (!riffBytes || riffBytes.length < 16 || asciiOf(riffBytes, 0, 4) !== 'RIFF') return null;
    const isX6 = Array.isArray(x6DataFiles) && x6DataFiles.length > 0;
    const form = asciiOf(riffBytes, 8, 4);
    let cdrVer = 12;
    if (form.startsWith('CDR')) {
      const ch = form.charCodeAt(3);
      if (ch >= 48 && ch <= 57) cdrVer = ch - 48;
      else if (ch >= 65 && ch <= 90) cdrVer = ch - 55;
    }

    const resolveChunk = (slice) => {
      if (isX6 && slice.length === 16) {
        const dv = new DataView(slice.buffer, slice.byteOffset, slice.byteLength);
        const fidx = dv.getUint32(0, true);
        const ln = dv.getUint32(4, true);
        const off = dv.getUint32(8, true);
        const df = x6DataFiles[fidx];
        if (df && off + ln <= df.length) return df.subarray(off, off + ln);
        return new Uint8Array(0);
      }
      return slice;
    };

    const fills = new Map();
    const outlines = new Map();
    const pages = [];
    let curPage = null;
    let docW = 595.28, docH = 841.89;
    let dispDib = null;
    let pageCounter = 0;
    const coordToPt = cdrVer >= 7 ? (PT_PER_MM / 10000) : 0.072;

    const ensurePage = () => {
      if (!curPage) {
        curPage = { widthPt: docW, heightPt: docH, objects: [], texts: [], vectorCount: 0, isMaster: false };
        pages.push(curPage);
      }
      return curPage;
    };

    const parseLodaObject = (buf, objMatrix, targetPage) => {
      if (!buf || buf.length < 16) return;
      const ldv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

      // Auto-detect X4–2025 & v12 header [csize, numArgs, argsOff, typesOff, objType] vs legacy [numArgs, argsOff, typesOff, objType]
      let numArgs, argsOff, typesOff, objType, hasEndOff = false;
      const w0 = ldv.getUint32(0, true);
      if (buf.length >= 20 && (w0 === buf.length || (w0 > 64 && ldv.getUint32(4, true) > 0 && ldv.getUint32(4, true) <= 64))) {
        numArgs = ldv.getUint32(4, true);
        argsOff = ldv.getUint32(8, true);
        typesOff = ldv.getUint32(12, true);
        objType = ldv.getUint32(16, true);
        hasEndOff = argsOff + (numArgs + 1) * 4 <= buf.length;
      } else {
        numArgs = w0;
        argsOff = ldv.getUint32(4, true);
        typesOff = ldv.getUint32(8, true);
        objType = ldv.getUint32(12, true);
      }
      if (numArgs === 0 || numArgs > 64 || argsOff + numArgs * 4 > buf.length || typesOff + numArgs * 4 > buf.length) return;

      let fillId = null, outlId = null, coordsStart = -1, coordsEnd = -1;
      for (let i = 0; i < numArgs; i++) {
        const aType = ldv.getUint32(typesOff + (numArgs - 1 - i) * 4, true);
        const aOff = ldv.getUint32(argsOff + i * 4, true);
        const nextOff = (i + 1 < numArgs || hasEndOff)
          ? ldv.getUint32(argsOff + (i + 1) * 4, true)
          : typesOff;
        if (aOff >= buf.length) continue;
        if (aType === 0x14 && aOff + 4 <= buf.length) fillId = ldv.getUint32(aOff, true);
        else if (aType === 0x0A && aOff + 4 <= buf.length) outlId = ldv.getUint32(aOff, true);
        else if (aType === 0x1E) {
          coordsStart = aOff;
          coordsEnd = Math.min(buf.length, (nextOff > aOff && nextOff <= buf.length) ? nextOff : buf.length);
        }
      }
      if (coordsStart < 0 || coordsEnd <= coordsStart + 4) return;

      const pg = targetPage || ensurePage();
      const ox = pg.widthPt / 2, oy = pg.heightPt / 2;
      const toPagePt = (cx, cy) => {
        if (objMatrix) {
          const tx = objMatrix[0] * cx + objMatrix[1] * cy + objMatrix[2];
          const ty = objMatrix[3] * cx + objMatrix[4] * cy + objMatrix[5];
          return [ox + tx * coordToPt, oy + ty * coordToPt];
        }
        return [ox + cx * coordToPt, oy + cy * coordToPt];
      };

      const cmds = [];
      if (objType === 1 && coordsStart + 8 <= coordsEnd) {
        const rw = ldv.getInt32(coordsStart, true);
        const rh = ldv.getInt32(coordsStart + 4, true);
        if (Math.abs(rw) > 10 && Math.abs(rh) > 10) {
          const p0 = toPagePt(0, 0), p1 = toPagePt(rw, 0), p2 = toPagePt(rw, rh), p3 = toPagePt(0, rh);
          cmds.push(`${fmt(p0[0])} ${fmt(p0[1])} m`, `${fmt(p1[0])} ${fmt(p1[1])} l`, `${fmt(p2[0])} ${fmt(p2[1])} l`, `${fmt(p3[0])} ${fmt(p3[1])} l`, 'h');
        }
      } else if (objType === 2 && coordsStart + 8 <= coordsEnd) {
        const rx = Math.abs(ldv.getInt32(coordsStart, true)) / 2;
        const ry = Math.abs(ldv.getInt32(coordsStart + 4, true)) / 2;
        if (rx > 10 && ry > 10) {
          const kx = rx * 0.55228475, ky = ry * 0.55228475;
          const p0 = toPagePt(rx, 0), p1 = toPagePt(rx + kx, 0), p2 = toPagePt(rx * 2, ry - ky), p3 = toPagePt(rx * 2, ry);
          const p4 = toPagePt(rx * 2, ry + ky), p5 = toPagePt(rx + kx, ry * 2), p6 = toPagePt(rx, ry * 2);
          const p7 = toPagePt(rx - kx, ry * 2), p8 = toPagePt(0, ry + ky), p9 = toPagePt(0, ry);
          const p10 = toPagePt(0, ry - ky), p11 = toPagePt(rx - kx, 0);
          cmds.push(
            `${fmt(p0[0])} ${fmt(p0[1])} m`,
            `${fmt(p1[0])} ${fmt(p1[1])} ${fmt(p2[0])} ${fmt(p2[1])} ${fmt(p3[0])} ${fmt(p3[1])} c`,
            `${fmt(p4[0])} ${fmt(p4[1])} ${fmt(p5[0])} ${fmt(p5[1])} ${fmt(p6[0])} ${fmt(p6[1])} c`,
            `${fmt(p7[0])} ${fmt(p7[1])} ${fmt(p8[0])} ${fmt(p8[1])} ${fmt(p9[0])} ${fmt(p9[1])} c`,
            `${fmt(p10[0])} ${fmt(p10[1])} ${fmt(p11[0])} ${fmt(p11[1])} ${fmt(p0[0])} ${fmt(p0[1])} c`,
            'h'
          );
        }
      } else if ((objType === 3 || objType === 20) && coordsStart + 6 <= coordsEnd) {
        let ptCount = ldv.getUint32(coordsStart, true);
        let ptsOff = coordsStart + 4;
        if (ptCount === 0 || ptCount > 50000 || ptsOff + ptCount * 9 > coordsEnd) {
          ptCount = ldv.getUint16(coordsStart, true);
          ptsOff = coordsStart + 4;
        }
        if (ptCount >= 2 && ptCount <= 50000 && ptsOff + ptCount * 9 <= coordsEnd) {
          const typesArrOff = ptsOff + ptCount * 8;
          const pts = new Array(ptCount);
          const nTypes = new Uint8Array(ptCount);
          for (let k = 0; k < ptCount; k++) {
            const x = ldv.getInt32(ptsOff + k * 8, true);
            const y = ldv.getInt32(ptsOff + k * 8 + 4, true);
            pts[k] = toPagePt(x, y);
            nTypes[k] = buf[typesArrOff + k];
          }
          // CorelDRAW Bezier layout: [anchor0] [ctrl1 (0xC0)] [ctrl2 (0xC0)] [anchor1 (0x80)]!
          // (Also supports synthetic [0x80, ctrl2, end] fallback if no 0xC0 precedes 0x80!)
          let k = 0;
          while (k < ptCount) {
            const nt = nTypes[k];
            const kind = nt & 0xC0;
            const closed = !!(nt & 0x08);
            if (kind === 0x00 || k === 0) {
              cmds.push(`${fmt(pts[k][0])} ${fmt(pts[k][1])} m`);
              k++;
            } else if (kind === 0x40) {
              cmds.push(`${fmt(pts[k][0])} ${fmt(pts[k][1])} l`);
              if (closed) cmds.push('h');
              k++;
            } else if (kind === 0xC0) {
              // Control point — consumed by the following 0x80 curve anchor!
              k++;
            } else if (kind === 0x80) {
              if (k >= 2 && (nTypes[k - 1] & 0xC0) === 0xC0 && (nTypes[k - 2] & 0xC0) === 0xC0) {
                cmds.push(`${fmt(pts[k - 2][0])} ${fmt(pts[k - 2][1])} ${fmt(pts[k - 1][0])} ${fmt(pts[k - 1][1])} ${fmt(pts[k][0])} ${fmt(pts[k][1])} c`);
                if (closed) cmds.push('h');
                k++;
              } else if (k + 2 < ptCount && (nTypes[k + 1] & 0xC0) !== 0xC0) {
                cmds.push(`${fmt(pts[k][0])} ${fmt(pts[k][1])} ${fmt(pts[k + 1][0])} ${fmt(pts[k + 1][1])} ${fmt(pts[k + 2][0])} ${fmt(pts[k + 2][1])} c`);
                if (nTypes[k + 2] & 0x08) cmds.push('h');
                k += 3;
              } else {
                cmds.push(`${fmt(pts[k][0])} ${fmt(pts[k][1])} l`);
                if (closed) cmds.push('h');
                k++;
              }
            } else {
              k++;
            }
          }
        }
      }

      if (!cmds.length) return;
      const hasFillKey = fillId !== null && fills.has(fillId);
      const fill = hasFillKey ? fills.get(fillId) : null;
      const outl = outlId !== null ? outlines.get(outlId) : null;
      const hasStroke = !!(outl && outl.visible && outl.color);
      const useFill = fill || (!hasFillKey && !hasStroke ? { kind: 'cmyk', vals: [0, 0, 0, 0.85] } : null);
      if (!useFill && !hasStroke) return;

      const objOps = ['q'];
      if (useFill) {
        if (useFill.kind === 'cmyk') objOps.push(`${useFill.vals.map(fmt).join(' ')} k`);
        else if (useFill.kind === 'gray') objOps.push(`${fmt(useFill.vals[0])} g`);
        else objOps.push(`${useFill.vals.map(fmt).join(' ')} rg`);
      }
      if (hasStroke) {
        if (outl.color.kind === 'cmyk') objOps.push(`${outl.color.vals.map(fmt).join(' ')} K`);
        else if (outl.color.kind === 'gray') objOps.push(`${fmt(outl.color.vals[0])} G`);
        else objOps.push(`${outl.color.vals.map(fmt).join(' ')} RG`);
        objOps.push(`${fmt(clamp(outl.widthPt || 0.5, 0.2, 36))} w`);
      }
      objOps.push(cmds.join('\n'));
      // Use PDF even-odd fill (f* / B*) matching CorelDRAW's compound path holes (letters, deer logos, rings!)
      objOps.push(useFill && hasStroke ? 'B*' : (useFill ? 'f*' : 'S'));
      objOps.push('Q');
      pg.objects.push(objOps.join('\n'));
      pg.vectorCount++;
    };

    const walkRiff = async (u8, start, end, sizes, parentMatrix, depth) => {
      if (depth > 28) return;
      const rdv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      let pos = start;
      let localMatrix = parentMatrix;
      let pendingLoda = null;

      while (pos + 8 <= end) {
        const id = asciiOf(u8, pos, 4);
        const rawSz = rdv.getUint32(pos + 4, true);
        const sz = (sizes && rawSz < sizes.length) ? sizes[rawSz] : rawSz;
        const dStart = pos + 8;
        const dEnd = Math.min(end, dStart + sz);
        const nextPos = dStart + sz + (sz & 1);
        if (nextPos <= pos || dEnd > end) break;

        if ((id === 'LIST' || id === 'RIFF') && dStart + 4 <= dEnd) {
          const lt = asciiOf(u8, dStart, 4);
          if (id === 'LIST' && lt === 'cmpr' && dStart + 28 <= dEnd) {
            const dec = await decompressCorelCmpr(u8.subarray(dStart + 4, dEnd));
            if (dec && dec.data && dec.data.length > 8) {
              await walkRiff(dec.data, 0, dec.data.length, dec.sizes, localMatrix, depth + 1);
            }
          } else if (lt === 'page') {
            pageCounter++;
            // In CorelDRAW v12+, page #1 inside root is the Master Page (guides/grid); real pages start at #2!
            curPage = { widthPt: docW, heightPt: docH, objects: [], texts: [], vectorCount: 0, isMaster: pageCounter === 1 };
            pages.push(curPage);
            await walkRiff(u8, dStart + 4, dEnd, sizes, null, depth + 1);
          } else if (lt === 'lgob') {
            // Collect loda + nested trfl/trfd inside lgob together so transform applies cleanly to this object!
            let lgLoda = null;
            let lgMat = localMatrix;
            let lp = dStart + 4;
            while (lp + 8 <= dEnd) {
              const lc = asciiOf(u8, lp, 4);
              const lrs = rdv.getUint32(lp + 4, true);
              const lsz = (sizes && lrs < sizes.length) ? sizes[lrs] : lrs;
              const ls = lp + 8, le = Math.min(dEnd, ls + lsz);
              const lnxt = ls + lsz + (lsz & 1);
              if (lnxt <= lp || le > dEnd) break;
              if (lc === 'loda' || lc === 'lodt') {
                lgLoda = resolveChunk(u8.subarray(ls, le));
              } else if (lc === 'LIST' && ls + 4 <= le && asciiOf(u8, ls, 4) === 'trfl') {
                let tp = ls + 4;
                while (tp + 8 <= le) {
                  const tc = asciiOf(u8, tp, 4);
                  const trs = rdv.getUint32(tp + 4, true);
                  const tsz = (sizes && trs < sizes.length) ? sizes[trs] : trs;
                  const ts = tp + 8, te = Math.min(le, ts + tsz);
                  if (tc === 'trfd') {
                    const m = parseCorelTrfd(resolveChunk(u8.subarray(ts, te)));
                    if (m) lgMat = lgMat ? mulCorelMat(m, lgMat) : m;
                  }
                  const tnxt = ts + tsz + (tsz & 1);
                  if (tnxt <= tp) break;
                  tp = tnxt;
                }
              }
              lp = lnxt;
            }
            if (lgLoda && curPage) parseLodaObject(lgLoda, lgMat, curPage);
          } else {
            await walkRiff(u8, dStart + 4, dEnd, sizes, localMatrix, depth + 1);
          }
        } else {
          const payload = resolveChunk(u8.subarray(dStart, dEnd));
          const pdv = payload.length >= 2 ? new DataView(payload.buffer, payload.byteOffset, payload.byteLength) : null;
          if (id === 'vrsn' && payload.length >= 2) {
            const v = Math.round(pdv.getUint16(0, true) / 100);
            if (v >= 5 && v <= 30) cdrVer = v;
          } else if (id === 'mcfg' && payload.length >= 16) {
            // Try X4–2025 offset 12, then v7–v12 offset 4, then offset 0
            for (const offW of [12, 4, 0]) {
              if (offW + 8 <= payload.length) {
                const wRaw = pdv.getUint32(offW, true);
                const hRaw = pdv.getUint32(offW + 4, true);
                const wPt = wRaw * coordToPt, hPt = hRaw * coordToPt;
                if (wPt >= 28 && wPt <= 14400 && hPt >= 28 && hPt <= 14400) {
                  docW = wPt; docH = hPt;
                  if (curPage && curPage.vectorCount === 0) { curPage.widthPt = docW; curPage.heightPt = docH; }
                  break;
                }
              }
            }
          } else if (id === 'fild' && payload.length >= 20) {
            const fid = pdv.getUint32(0, true);
            const x6Col = findCorelX6Color(payload, pdv, 12);
            if (x6Col !== null) {
              const ft = pdv.getUint16(12, true);
              fills.set(fid, ft === 1 ? x6Col : null);
            } else {
              const ft = pdv.getUint16(4, true);
              if (ft === 1) {
                const col = decodeCorelColorAt(payload, pdv, 8, 16) || decodeCorelColorAt(payload, pdv, 12, 20);
                fills.set(fid, col);
              } else {
                fills.set(fid, null);
              }
            }
          } else if (id === 'outl' && payload.length >= 28) {
            const oid = pdv.getUint32(0, true);
            const x6Col = findCorelX6Color(payload, pdv, 12);
            if (x6Col !== null && payload.length >= 86) {
              const ltype = payload[75];
              const lwPt = pdv.getUint32(81, true) * coordToPt;
              // CorelDRAW lineType: 0x01 alone = NO OUTLINE; bit 0x02 or 0x20 = visible solid outline
              const visible = (ltype & 0x01) === 0 || (ltype & 0x22) !== 0;
              outlines.set(oid, { visible, widthPt: lwPt || 0.5, color: x6Col });
            } else {
              const ltype = pdv.getUint16(4, true);
              const lwPt = Math.abs(pdv.getInt32(12, true)) * coordToPt;
              const col = (payload.length >= 88 ? decodeCorelColorAt(payload, pdv, 76, 84) : null)
                || decodeCorelColorAt(payload, pdv, 16, 24)
                || decodeCorelColorAt(payload, pdv, 20, 28)
                || { kind: 'cmyk', vals: [0, 0, 0, 1] };
              const visible = (ltype & 0x01) === 0 || (ltype & 0x22) !== 0;
              outlines.set(oid, { visible, widthPt: lwPt || 0.5, color: col });
            }
          } else if (id === 'trfd' && payload.length >= 64) {
            const m = parseCorelTrfd(payload);
            if (m) localMatrix = localMatrix ? mulCorelMat(m, localMatrix) : m;
          } else if (id === 'loda' || id === 'lodt') {
            pendingLoda = payload;
          } else if (id === 'DISP' && payload.length > 44 && !dispDib) {
            if (pdv.getUint32(0, true) === 8) dispDib = payload.subarray(4);
          } else if (id === 'txsm' && payload.length > 24 && !isX6 && (!curPage || !curPage.isMaster)) {
            const rawStr = asciiOf(payload, 0, payload.length);
            const m = rawStr.match(/[A-Za-z][A-Za-z0-9 .,/&-]{4,80}/);
            if (m && m[0].includes(' ') && !/^(Calibri|Arial|Times|Helvetica|CMYK|RGB|character)/i.test(m[0])) {
              const pg = ensurePage();
              pg.texts.push({ text: m[0].trim(), x: 48, y: pg.heightPt - 64 - pg.texts.length * 22, sizePt: 14, cmyk: [0, 0, 0, 0.92] });
            }
          }
        }
        pos = nextPos;
      }

      if (pendingLoda) parseLodaObject(pendingLoda, localMatrix, curPage);
    };

    await walkRiff(riffBytes, 12, riffBytes.length, null, null, 0);

    // Filter out Master Page if non-master pages have artwork, and REVERSE Z-order (CorelDRAW stores top-to-bottom -> PDF draws bottom-to-top!)
    const nonMaster = pages.filter((p) => !p.isMaster && (p.vectorCount > 0 || p.texts.length > 0));
    const chosen = nonMaster.length ? nonMaster : pages.filter((p) => p.vectorCount > 0 || p.texts.length > 0);
    for (const p of chosen) {
      p.objects.reverse();
      p.ops = p.objects;
    }
    return { cdrVer, docW, docH, pages: chosen, dispDib };
  }

  async function importCorelToPdf(rawBytes, fileName) {
    let riffBytes = null;
    let x6DataFiles = null;
    let previewImages = [];

    // Case A: Modern CorelDRAW X4–2025 ZIP container (PK\x03\x04)
    if (rawBytes.length > 30 && rawBytes[0] === 0x50 && rawBytes[1] === 0x4B) {
      const entries = parseZipDirectory(rawBytes);
      const byLower = new Map();
      const previewCandidates = [];
      for (const e of entries) {
        const low = e.name.toLowerCase();
        byLower.set(low, e);
        if ((low.includes('preview') || low.includes('thumb')) && /\.(png|jpe?g|bmp)$/i.test(low)) {
          previewCandidates.push(e);
        }
      }

      // X6–2025 format: content/root.dat + content/dataFileList.dat + content/data/<file>
      const rootEntry = byLower.get('content/root.dat');
      const listEntry = byLower.get('content/datafilelist.dat');
      const riffEntry = byLower.get('content/riffdata.cdr');
      if (rootEntry && listEntry) {
        riffBytes = await extractZipEntry(rawBytes, rootEntry);
        const listBytes = await extractZipEntry(rawBytes, listEntry);
        if (listBytes) {
          const names = new TextDecoder('utf-8', { fatal: false }).decode(listBytes)
            .split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
          x6DataFiles = [];
          for (const dn of names) {
            const de = byLower.get(('content/data/' + dn).toLowerCase());
            x6DataFiles.push(de ? (await extractZipEntry(rawBytes, de) || new Uint8Array(0)) : new Uint8Array(0));
          }
        }
      } else if (riffEntry) {
        // X4–X5 format: content/riffData.cdr (with LIST cmpr!)
        riffBytes = await extractZipEntry(rawBytes, riffEntry);
      }

      previewCandidates.sort((a, b) => b.uncompSize - a.uncompSize);
      for (const pe of previewCandidates.slice(0, 8)) {
        const b = await extractZipEntry(rawBytes, pe);
        if (b && b.length > 64) {
          const isBmp = b[0] === 0x42 && b[1] === 0x4D;
          const imgB = isBmp ? await imageBytesToPng(b, 'image/bmp') : b;
          if (imgB) previewImages.push(imgB);
        }
      }
    } else if (rawBytes.length > 16 && asciiOf(rawBytes, 0, 4) === 'RIFF') {
      // Case B: Classic CorelDRAW v7–X3 RIFF (.cdr / .cmx)
      riffBytes = rawBytes;
    }

    let parsed = null;
    if (riffBytes) {
      try { parsed = await parseCorelRiffDocument(riffBytes, x6DataFiles); } catch (e) { console.warn('CDR RIFF parse note:', e); }
    }

    // Prefer native decoded CorelDRAW vector pages whenever vector primitives were extracted!
    if (parsed && parsed.pages && parsed.pages.length > 0) {
      const totalVecs = parsed.pages.reduce((s, p) => s + p.vectorCount, 0);
      const totalTexts = parsed.pages.reduce((s, p) => s + p.texts.length, 0);
      const pageSpecs = parsed.pages.map((p) => ({
        widthPt: p.widthPt, heightPt: p.heightPt,
        streamStr: p.ops.join('\n'), texts: p.texts
      }));
      const pdfBytes = await createPdfFromPageSpecs(pageSpecs, fileName);
      return {
        pdfBytes,
        sourceFormat: 'CDR',
        summary: `CorelDRAW v${parsed.cdrVer} Native Vector (${totalVecs} διανύσματα${totalTexts ? ', ' + totalTexts + ' κείμενα' : ''} · ${(parsed.docW / PT_PER_MM).toFixed(1)}×${(parsed.docH / PT_PER_MM).toFixed(1)} mm)`
      };
    }

    // Fallback: High-res embedded preview(s) at exact CorelDRAW page mm dimensions so user can ALWAYS open, edit & export!
    if (!previewImages.length && parsed && parsed.dispDib) {
      const png = await dibToPngBytes(parsed.dispDib);
      if (png) previewImages.push(png);
    }
    if (previewImages.length) {
      const pw = (parsed && parsed.docW) || 595.28;
      const ph = (parsed && parsed.docH) || 841.89;
      const specs = previewImages.map((imgBytes) => ({ widthPt: pw, heightPt: ph, bgImageBytes: imgBytes }));
      const pdfBytes = await createPdfFromPageSpecs(specs, fileName);
      return {
        pdfBytes,
        sourceFormat: 'CDR-PREVIEW',
        summary: `CorelDRAW (${specs.length} σελ. προεπισκόπηση · ${(pw / PT_PER_MM).toFixed(1)}×${(ph / PT_PER_MM).toFixed(1)} mm)`
      };
    }

    throw new Error('Δεν βρέθηκαν αναγνώσιμα διανύσματα ή προεπισκόπηση μέσα στο αρχείο Corel.');
  }

  // ==========================================================================
  // 4. PURE VECTOR EXPORTERS: EPS (CorelDRAW / Illustrator / Print CMYK/RGB) & SVG (mm)
  // Converts ANY edited PDF / AI / CDR / EPS / SVG into 100% pure vector .eps or .svg!
  // ==========================================================================
  function hexToRgb01(hex) {
    const clean = String(hex || '#000000').replace('#', '');
    if (clean.length !== 6) return [0, 0, 0];
    return [
      (parseInt(clean.slice(0, 2), 16) || 0) / 255,
      (parseInt(clean.slice(2, 4), 16) || 0) / 255,
      (parseInt(clean.slice(4, 6), 16) || 0) / 255
    ];
  }

  function formatPsColor(hex, colorSpace, isStroke) {
    const [r, g, b] = hexToRgb01(hex);
    if (colorSpace === 'cmyk') {
      const ed = global.NillyPdfEditor;
      const cmyk = (ed && typeof ed.rgb01ToCmyk01 === 'function')
        ? ed.rgb01ToCmyk01(r, g, b)
        : [0, 0, 0, 1];
      return `${cmyk.map(fmt).join(' ')} setcmykcolor`;
    }
    if (colorSpace === 'gray') {
      const l = clamp(0.2126 * r + 0.7152 * g + 0.0722 * b, 0, 1);
      return `${fmt(l)} setgray`;
    }
    return `${fmt(r)} ${fmt(g)} ${fmt(b)} setrgbcolor`;
  }

  function escapePsStr(s) {
    return String(s || '').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  }

  function escapeXml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  async function exportPdfPageToVectorEps(pdfBytes, pageIdx, colorSpace) {
    const ed = global.NillyPdfEditor;
    if (!ed || typeof ed.scanPageObjects !== 'function') throw new Error('Vector engine unavailable');
    const scan = await ed.scanPageObjects(pdfBytes, pageIdx || 0);
    const pw = scan.pageW || 595.28, ph = scan.pageH || 841.89;
    const cs = colorSpace === 'original' ? 'cmyk' : (colorSpace || 'cmyk');

    const lines = [
      '%!PS-Adobe-3.0 EPSF-3.0',
      `%%BoundingBox: 0 0 ${Math.ceil(pw)} ${Math.ceil(ph)}`,
      `%%HiResBoundingBox: 0.000 0.000 ${pw.toFixed(3)} ${ph.toFixed(3)}`,
      '%%Creator: NillyDoc Pro — created by Nilly graphics (Sotiris Christos) — https://nillygraphics.com/',
      '%%LanguageLevel: 2',
      '%%DocumentData: Clean7Bit',
      '%%EndComments',
      'gsave',
      '1 setlinecap 1 setlinejoin'
    ];

    // Emit every native vector path as exact PostScript curves!
    for (const p of (scan.paths || [])) {
      if (!p.nodes || p.nodes.length < 2) continue;
      const buildPathOps = () => {
        const out = ['newpath'];
        for (let i = 0; i < p.nodes.length; i++) {
          const n = p.nodes[i];
          if (n.cmd === 'Z') { out.push('closepath'); continue; }
          const x = n.x * pw, y = (1 - n.y) * ph;
          if (n.cmd === 'M' || i === 0) out.push(`${fmt(x)} ${fmt(y)} moveto`);
          else if (n.cmd === 'L') out.push(`${fmt(x)} ${fmt(y)} lineto`);
          else if (n.cmd === 'C') {
            const c1x = (n.c1x ?? n.cp1x ?? n.x) * pw, c1y = (1 - (n.c1y ?? n.cp1y ?? n.y)) * ph;
            const c2x = (n.c2x ?? n.cp2x ?? n.x) * pw, c2y = (1 - (n.c2y ?? n.cp2y ?? n.y)) * ph;
            out.push(`${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(x)} ${fmt(y)} curveto`);
          }
          if (n.close) out.push('closepath');
        }
        return out;
      };
      if (p.hasFill && p.fillHex) {
        lines.push('gsave');
        lines.push(...buildPathOps());
        lines.push(formatPsColor(p.fillHex, cs, false));
        lines.push('eofill');
        lines.push('grestore');
      }
      if (p.hasStroke && p.strokeHex) {
        lines.push('gsave');
        lines.push(...buildPathOps());
        lines.push(`${fmt(clamp(p.strokeW || 0.75, 0.2, 72))} setlinewidth`);
        lines.push(formatPsColor(p.strokeHex, cs, true));
        lines.push('stroke');
        lines.push('grestore');
      }
    }

    // Emit selectable text lines!
    for (const t of (scan.texts || [])) {
      if (!t.text || !isWinAnsiSafe(t.text)) continue;
      const x = t.box.x * pw;
      const y = (1 - (t.box.y + t.box.h * 0.82)) * ph;
      const fs = clamp(t.fontSize || 12, 4, 300);
      lines.push('gsave');
      lines.push(`/Helvetica findfont ${fmt(fs)} scalefont setfont`);
      lines.push(formatPsColor(t.color || '#000000', cs, false));
      lines.push(`${fmt(x)} ${fmt(y)} moveto (${escapePsStr(t.text)}) show`);
      lines.push('grestore');
    }

    lines.push('grestore', 'showpage', '%%EOF');
    return encodeAscii(lines.join('\n') + '\n');
  }

  async function exportPdfPageToPureVectorSvg(pdfBytes, pageIdx) {
    const ed = global.NillyPdfEditor;
    if (!ed || typeof ed.scanPageObjects !== 'function') throw new Error('Vector engine unavailable');
    const scan = await ed.scanPageObjects(pdfBytes, pageIdx || 0);
    const pw = scan.pageW || 595.28, ph = scan.pageH || 841.89;
    const wMm = (pw / PT_PER_MM).toFixed(2), hMm = (ph / PT_PER_MM).toFixed(2);
    const body = [];

    for (const p of (scan.paths || [])) {
      if (!p.nodes || p.nodes.length < 2) continue;
      const d = [];
      for (let i = 0; i < p.nodes.length; i++) {
        const n = p.nodes[i];
        if (n.cmd === 'Z') { d.push('Z'); continue; }
        const x = (n.x * pw / PT_PER_MM).toFixed(3);
        const y = (n.y * ph / PT_PER_MM).toFixed(3);
        if (n.cmd === 'M' || i === 0) d.push(`M${x},${y}`);
        else if (n.cmd === 'L') d.push(`L${x},${y}`);
        else if (n.cmd === 'C') {
          const c1x = ((n.c1x ?? n.cp1x ?? n.x) * pw / PT_PER_MM).toFixed(3), c1y = ((n.c1y ?? n.cp1y ?? n.y) * ph / PT_PER_MM).toFixed(3);
          const c2x = ((n.c2x ?? n.cp2x ?? n.x) * pw / PT_PER_MM).toFixed(3), c2y = ((n.c2y ?? n.cp2y ?? n.y) * ph / PT_PER_MM).toFixed(3);
          d.push(`C${c1x},${c1y} ${c2x},${c2y} ${x},${y}`);
        }
        if (n.close) d.push('Z');
      }
      if (!d.length) continue;
      const fill = p.hasFill && p.fillHex ? p.fillHex : 'none';
      const stroke = p.hasStroke && p.strokeHex ? p.strokeHex : 'none';
      const sw = ((p.strokeW || 0.75) / PT_PER_MM).toFixed(3);
      body.push(`  <path d="${d.join(' ')}" fill="${fill}" fill-rule="evenodd" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`);
    }

    for (const t of (scan.texts || [])) {
      if (!t.text) continue;
      const x = (t.box.x * pw / PT_PER_MM).toFixed(3);
      const y = ((t.box.y + t.box.h * 0.82) * ph / PT_PER_MM).toFixed(3);
      const fsMm = ((t.fontSize || 12) / PT_PER_MM).toFixed(3);
      body.push(`  <text x="${x}" y="${y}" font-family="Helvetica, Arial, sans-serif" font-size="${fsMm}" fill="${t.color || '#000000'}">${escapeXml(t.text)}</text>`);
    }

    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<!-- Generated by NillyDoc Pro — created by Nilly graphics (Sotiris Christos) — https://nillygraphics.com/ -->`,
      `<svg xmlns="http://www.w3.org/2000/svg" width="${wMm}mm" height="${hMm}mm" viewBox="0 0 ${wMm} ${hMm}">`,
      ...body,
      '</svg>'
    ].join('\n');
  }

  // ==========================================================================
  // UNIFIED ENTRY POINT: Open PDF, Illustrator (.ai/.ait/.eps), Corel (.cdr/.cdt/.cmx), SVG/SVGZ!
  // ==========================================================================
  function isSupportedDesignFile(fileName) {
    return /\.(pdf|ai|ait|eps|epsf|epsi|svg|svgz|cdr|cdt|cmx|des)$/i.test(String(fileName || ''));
  }

  async function importFileToPdf(rawBytes, fileName) {
    const u8 = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
    const low = String(fileName || '').toLowerCase();

    if (low.endsWith('.pdf') || (!isSupportedDesignFile(low) && findBytes(u8, '%PDF-', 1024) >= 0)) {
      const pos = findBytes(u8, '%PDF-', 1024);
      return { pdfBytes: pos > 0 ? u8.slice(pos) : u8, sourceFormat: 'PDF', summary: null };
    }
    if (low.endsWith('.ai') || low.endsWith('.ait') || low.endsWith('.eps') || low.endsWith('.epsf') || low.endsWith('.epsi')) {
      return await importAiOrEpsToPdf(u8, fileName);
    }
    if (low.endsWith('.svg') || low.endsWith('.svgz')) {
      return await importSvgToPdf(u8, fileName);
    }
    if (low.endsWith('.cdr') || low.endsWith('.cdt') || low.endsWith('.cmx') || low.endsWith('.des')) {
      return await importCorelToPdf(u8, fileName);
    }
    throw new Error('Μη υποστηριζόμενος τύπος αρχείου: ' + fileName);
  }

  global.NillyVectorImporters = {
    importFileToPdf,
    isSupportedDesignFile,
    exportPdfPageToVectorEps,
    exportPdfPageToPureVectorSvg
  };
})(window);
