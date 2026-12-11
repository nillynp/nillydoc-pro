/* ============================================================================
 * NillyDoc Pro — Offline Prepress, Preflight, RGB Finder & Effective DPI Engine
 * created by Nilly graphics (Sotiris Christos) — https://nillygraphics.com/
 * 100% client-side, zero external deps (operates directly on raw PDF objects
 * and content streams via bundled pdf-lib for ZERO false-positive CMYK/RGB).
 * ============================================================================ */

(function (global) {
  'use strict';

  const PT_TO_MM = 25.4 / 72;
  const MM_TO_PT = 72 / 25.4;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function ptToUnit(pt, unit) {
    if (unit === 'cm') return (pt * PT_TO_MM) / 10;
    if (unit === 'pt') return pt;
    if (unit === 'in') return pt / 72;
    return pt * PT_TO_MM; // default mm
  }

  function unitToPt(val, unit) {
    if (unit === 'cm') return (val * 10) * MM_TO_PT;
    if (unit === 'pt') return val;
    if (unit === 'in') return val * 72;
    return val * MM_TO_PT;
  }

  function fmtUnit(pt, unit, decimals) {
    const u = unit || 'mm';
    const d = decimals !== undefined ? decimals : (u === 'pt' ? 0 : (u === 'in' ? 2 : 1));
    return ptToUnit(pt, u).toFixed(d);
  }

  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map((c) => clamp(Math.round(c), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  // Approximate visual CMYK & Total Area Coverage (TAC%) from sRGB for Eyedropper / Swatches
  function rgbToApproxCmyk(r, g, b) {
    const rn = clamp(r / 255, 0, 1);
    const gn = clamp(g / 255, 0, 1);
    const bn = clamp(b / 255, 0, 1);
    const k = 1 - Math.max(rn, gn, bn);
    if (k >= 0.999) {
      return { c: 0, m: 0, y: 0, k: 100, tac: 100 };
    }
    const c = Math.round(((1 - rn - k) / (1 - k)) * 100);
    const m = Math.round(((1 - gn - k) / (1 - k)) * 100);
    const y = Math.round(((1 - bn - k) / (1 - k)) * 100);
    const kp = Math.round(k * 100);
    return { c, m, y, k: kp, tac: c + m + y + kp };
  }

  function hexToApproxCmyk(hex) {
    const clean = String(hex || '#000000').replace('#', '');
    if (clean.length !== 6) return { c: 0, m: 0, y: 0, k: 100, tac: 100 };
    return rgbToApproxCmyk(
      parseInt(clean.slice(0, 2), 16) || 0,
      parseInt(clean.slice(2, 4), 16) || 0,
      parseInt(clean.slice(4, 6), 16) || 0
    );
  }

  function cmykToCssRgb(c, m, y, k) {
    const r = Math.round(255 * (1 - clamp(c, 0, 1)) * (1 - clamp(k, 0, 1)));
    const g = Math.round(255 * (1 - clamp(m, 0, 1)) * (1 - clamp(k, 0, 1)));
    const b = Math.round(255 * (1 - clamp(y, 0, 1)) * (1 - clamp(k, 0, 1)));
    return rgbToHex(r, g, b);
  }

  // ==========================================================================
  // PDF-LIB LOW-LEVEL HELPERS
  // ==========================================================================
  function deref(ctx, obj) {
    if (!obj) return null;
    const PL = global.PDFLib;
    if (PL && obj instanceof PL.PDFRef) {
      try { return ctx.lookup(obj); } catch (_) { return null; }
    }
    return obj;
  }

  function dictGet(ctx, dict, key) {
    if (!dict || typeof dict.get !== 'function') return null;
    const PL = global.PDFLib;
    try {
      const raw = dict.get(PL.PDFName.of(key));
      return deref(ctx, raw);
    } catch (_) {
      return null;
    }
  }

  function dictGetRaw(dict, key) {
    if (!dict || typeof dict.get !== 'function') return null;
    const PL = global.PDFLib;
    try { return dict.get(PL.PDFName.of(key)); } catch (_) { return null; }
  }

  function pdfNameStr(obj) {
    if (!obj) return '';
    if (typeof obj.decodeText === 'function') {
      try { return String(obj.decodeText()).replace(/^\//, ''); } catch (_) {}
    }
    if (typeof obj.asString === 'function') {
      try {
        return String(obj.asString()).replace(/^\//, '').replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
      } catch (_) {}
    }
    return String(obj).replace(/^\//, '').replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }

  function pdfStr(obj) {
    if (!obj) return '';
    if (typeof obj.decodeText === 'function') {
      try { return String(obj.decodeText()); } catch (_) {}
    }
    if (typeof obj.asString === 'function') {
      try { return String(obj.asString()); } catch (_) {}
    }
    return pdfNameStr(obj);
  }

  function pdfNum(obj, fallback) {
    if (!obj) return fallback || 0;
    if (typeof obj.asNumber === 'function') return obj.asNumber();
    const n = Number(obj);
    return Number.isFinite(n) ? n : (fallback || 0);
  }

  function pdfBool(obj) {
    if (!obj) return false;
    if (typeof obj.asBoolean === 'function') return obj.asBoolean();
    return String(obj) === 'true';
  }

  function pdfArrayNums(ctx, obj) {
    const arr = deref(ctx, obj);
    if (!arr || typeof arr.size !== 'function') return null;
    const out = [];
    for (let i = 0; i < arr.size(); i++) {
      out.push(pdfNum(deref(ctx, arr.get(i)), 0));
    }
    return out;
  }

  function decodeStreamBytes(obj) {
    if (!obj) return null;
    const PL = global.PDFLib;
    if (PL && typeof PL.decodePDFRawStream === 'function' && obj instanceof PL.PDFRawStream) {
      try {
        const decoded = PL.decodePDFRawStream(obj).decode();
        if (decoded && decoded.length) return decoded;
      } catch (_) {}
    }
    if (obj.contents instanceof Uint8Array) return obj.contents;
    if (typeof obj.getContents === 'function') {
      try { return obj.getContents(); } catch (_) {}
    }
    return null;
  }

  function isDict(obj) {
    return !!(obj && typeof obj.entries === 'function' && typeof obj.get === 'function');
  }

  function isArray(obj) {
    return !!(obj && typeof obj.size === 'function' && typeof obj.get === 'function' && typeof obj.entries !== 'function');
  }

  function isStream(obj) {
    return !!(obj && obj.dict && (obj.contents instanceof Uint8Array || typeof obj.getContents === 'function'));
  }

  // ==========================================================================
  // ICC PROFILE HEADER & 'desc' TAG PARSER (v2 ASCII & v4 mluc UTF-16BE)
  // ==========================================================================
  function parseIccProfile(bytes) {
    if (!bytes || bytes.length < 132) return null;
    // Verify ICC signature 'acsp' at byte 36..40
    if (bytes[36] !== 0x61 || bytes[37] !== 0x63 || bytes[38] !== 0x73 || bytes[39] !== 0x70) {
      return null;
    }
    const readU32 = (off) => ((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>> 0;
    const readAscii = (off, len) => {
      let s = '';
      const end = Math.min(bytes.length, off + len);
      for (let i = off; i < end; i++) {
        const c = bytes[i];
        if (c === 0) break;
        if (c >= 32 && c < 127) s += String.fromCharCode(c);
      }
      return s.trim();
    };

    const csSig = readAscii(16, 4).trim().toUpperCase(); // CMYK, RGB, GRAY, LAB
    const tagCount = Math.min(readU32(128), 256);
    let desc = '';

    for (let i = 0; i < tagCount; i++) {
      const base = 132 + i * 12;
      if (base + 12 > bytes.length) break;
      const sig = readAscii(base, 4);
      if (sig === 'desc') {
        const off = readU32(base + 4);
        const size = readU32(base + 8);
        if (off + 12 <= bytes.length && size >= 12) {
          const typeSig = readAscii(off, 4);
          if (typeSig === 'desc') {
            const asciiLen = Math.min(readU32(off + 8), Math.max(0, bytes.length - (off + 12)), 200);
            desc = readAscii(off + 12, asciiLen);
          } else if (typeSig === 'mluc' && off + 28 <= bytes.length) {
            const recCount = readU32(off + 8);
            if (recCount >= 1) {
              const strLen = Math.min(readU32(off + 20), 400);
              const strOff = off + readU32(off + 24);
              if (strOff + strLen <= bytes.length) {
                let u = '';
                for (let j = 0; j + 1 < strLen; j += 2) {
                  const code = (bytes[strOff + j] << 8) | bytes[strOff + j + 1];
                  if (code >= 32) u += String.fromCharCode(code);
                }
                desc = u.trim();
              }
            }
          }
        }
        break;
      }
    }

    return { colorSpace: csSig, name: desc || (csSig ? `ICC ${csSig}` : 'ICC Profile') };
  }

  // ==========================================================================
  // COLOR SPACE DESCRIPTOR RESOLVER
  // ==========================================================================
  function describeColorSpace(ctx, csObj, resColorSpaces, iccCache, depth) {
    if (!csObj || (depth || 0) > 6) return { kind: 'unknown', label: 'Άγνωστο', isRgb: false };
    let obj = deref(ctx, csObj);

    // If named reference into page/form /Resources /ColorSpace
    if (obj && typeof obj.asString === 'function' && !isArray(obj) && !isDict(obj)) {
      const n = pdfNameStr(obj);
      if (n === 'DeviceCMYK' || n === 'CMYK') return { kind: 'cmyk', label: 'DeviceCMYK', isRgb: false };
      if (n === 'DeviceRGB' || n === 'RGB') return { kind: 'rgb', label: 'DeviceRGB', isRgb: true };
      if (n === 'DeviceGray' || n === 'G') return { kind: 'gray', label: 'DeviceGray', isRgb: false };
      if (n === 'Pattern') return { kind: 'pattern', label: 'Pattern', isRgb: false };
      if (resColorSpaces && isDict(resColorSpaces)) {
        const looked = dictGet(ctx, resColorSpaces, n);
        if (looked && looked !== obj) {
          return describeColorSpace(ctx, looked, resColorSpaces, iccCache, (depth || 0) + 1);
        }
      }
      return { kind: 'other', label: n || 'Άγνωστο', isRgb: false };
    }

    if (isArray(obj) && obj.size() >= 1) {
      const head = pdfNameStr(deref(ctx, obj.get(0)));
      if (head === 'DeviceCMYK') return { kind: 'cmyk', label: 'DeviceCMYK', isRgb: false };
      if (head === 'DeviceRGB') return { kind: 'rgb', label: 'DeviceRGB', isRgb: true };
      if (head === 'DeviceGray') return { kind: 'gray', label: 'DeviceGray', isRgb: false };
      if (head === 'CalRGB') return { kind: 'rgb', label: 'CalRGB', profile: 'CalRGB', isRgb: true };
      if (head === 'CalGray') return { kind: 'gray', label: 'CalGray', profile: 'CalGray', isRgb: false };
      if (head === 'Lab') return { kind: 'lab', label: 'CIE Lab', isRgb: false };

      if (head === 'ICCBased' && obj.size() >= 2) {
        const rawRef = obj.get(1);
        const cacheKey = rawRef && typeof rawRef.toString === 'function' ? rawRef.toString() : null;
        if (cacheKey && iccCache && iccCache.has(cacheKey)) return iccCache.get(cacheKey);
        const st = deref(ctx, rawRef);
        let nComp = 0;
        let profName = '';
        if (isStream(st)) {
          nComp = pdfNum(dictGet(ctx, st.dict, 'N'), 0);
          const iccBytes = decodeStreamBytes(st);
          const parsed = parseIccProfile(iccBytes);
          if (parsed) {
            profName = parsed.name;
            if (!nComp) {
              if (parsed.colorSpace === 'CMYK') nComp = 4;
              else if (parsed.colorSpace === 'RGB') nComp = 3;
              else if (parsed.colorSpace === 'GRAY') nComp = 1;
            }
          }
        }
        let info;
        if (nComp === 3) {
          info = { kind: 'rgb', label: profName ? `ICC RGB (${profName})` : 'ICCBased RGB', profile: profName || 'ICCBased RGB', isRgb: true };
        } else if (nComp === 4) {
          info = { kind: 'cmyk', label: profName ? `ICC CMYK (${profName})` : 'ICCBased CMYK', profile: profName || 'ICCBased CMYK', isRgb: false };
        } else if (nComp === 1) {
          info = { kind: 'gray', label: profName ? `ICC Gray (${profName})` : 'ICCBased Gray', profile: profName || 'ICCBased Gray', isRgb: false };
        } else {
          info = { kind: 'icc', label: profName || 'ICCBased', profile: profName, isRgb: false };
        }
        if (cacheKey && iccCache) iccCache.set(cacheKey, info);
        return info;
      }

      if (head === 'Separation' && obj.size() >= 2) {
        const spotName = pdfNameStr(deref(ctx, obj.get(1)));
        const alt = obj.size() >= 3 ? describeColorSpace(ctx, obj.get(2), resColorSpaces, iccCache, (depth || 0) + 1) : null;
        return {
          kind: 'spot',
          label: `Spot: ${spotName}`,
          spotNames: [spotName],
          altKind: alt ? alt.kind : 'cmyk',
          isRgb: false // Spot inks print on their own separation plate (even if preview alt is RGB/Lab)
        };
      }

      if (head === 'DeviceN' && obj.size() >= 2) {
        const namesArr = deref(ctx, obj.get(1));
        const spots = [];
        if (isArray(namesArr)) {
          for (let i = 0; i < namesArr.size(); i++) {
            const sn = pdfNameStr(deref(ctx, namesArr.get(i)));
            if (sn && !['Cyan', 'Magenta', 'Yellow', 'Black', 'None'].includes(sn)) spots.push(sn);
          }
        }
        return {
          kind: spots.length ? 'spot' : 'cmyk',
          label: spots.length ? `DeviceN (${spots.join(', ')})` : 'DeviceN CMYK',
          spotNames: spots,
          isRgb: false
        };
      }

      if (head === 'Indexed' && obj.size() >= 2) {
        const base = describeColorSpace(ctx, obj.get(1), resColorSpaces, iccCache, (depth || 0) + 1);
        return {
          kind: base.kind,
          label: `Indexed (${base.label})`,
          profile: base.profile || '',
          spotNames: base.spotNames,
          isRgb: !!base.isRgb
        };
      }

      if (head === 'Pattern') {
        if (obj.size() >= 2) {
          const base = describeColorSpace(ctx, obj.get(1), resColorSpaces, iccCache, (depth || 0) + 1);
          return { kind: 'pattern', label: `Pattern (${base.label})`, isRgb: !!base.isRgb };
        }
        return { kind: 'pattern', label: 'Pattern', isRgb: false };
      }

      return { kind: 'other', label: head || 'Άγνωστο', isRgb: false };
    }

    return { kind: 'unknown', label: 'Άγνωστο', isRgb: false };
  }

  // ==========================================================================
  // FAST PHASE: PAGE BOXES, OUTPUT INTENTS, PDF/X & TOTAL DOCUMENT DIMENSIONS
  // ==========================================================================
  function readInheritedBox(ctx, pageNode, key) {
    let cur = pageNode;
    let guard = 0;
    while (cur && guard++ < 12) {
      const box = pdfArrayNums(ctx, dictGet(ctx, cur, key));
      if (box && box.length === 4) {
        const x0 = Math.min(box[0], box[2]);
        const y0 = Math.min(box[1], box[3]);
        const x1 = Math.max(box[0], box[2]);
        const y1 = Math.max(box[1], box[3]);
        return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
      }
      cur = dictGet(ctx, cur, 'Parent');
    }
    return null;
  }

  function readInheritedRotate(ctx, pageNode) {
    let cur = pageNode;
    let guard = 0;
    while (cur && guard++ < 12) {
      const r = dictGet(ctx, cur, 'Rotate');
      if (r) return ((Math.round(pdfNum(r, 0)) % 360) + 360) % 360;
      cur = dictGet(ctx, cur, 'Parent');
    }
    return 0;
  }

  function boxVisSize(box, rot) {
    if (!box) return null;
    const swap = rot === 90 || rot === 270;
    return {
      wPt: swap ? box.h : box.w,
      hPt: swap ? box.w : box.h,
      wMm: (swap ? box.h : box.w) * PT_TO_MM,
      hMm: (swap ? box.w : box.h) * PT_TO_MM
    };
  }

  function detectPdfVersion(bytes) {
    try {
      const head = String.fromCharCode.apply(null, bytes.subarray(0, Math.min(32, bytes.length)));
      const m = head.match(/%PDF-(\d+\.\d+)/);
      return m ? m[1] : '1.4';
    } catch (_) {
      return '1.4';
    }
  }

  function extractOutputIntents(ctx, catalog, iccCache) {
    const out = [];
    const oiArr = dictGet(ctx, catalog, 'OutputIntents');
    if (!isArray(oiArr)) return out;
    for (let i = 0; i < oiArr.size(); i++) {
      const d = deref(ctx, oiArr.get(i));
      if (!isDict(d)) continue;
      const subtype = pdfNameStr(dictGet(ctx, d, 'S'));
      const condId = pdfStr(dictGet(ctx, d, 'OutputConditionIdentifier'));
      const cond = pdfStr(dictGet(ctx, d, 'OutputCondition'));
      const info = pdfStr(dictGet(ctx, d, 'Info'));
      const registry = pdfStr(dictGet(ctx, d, 'RegistryName'));
      let iccName = '';
      let iccSpace = '';
      const destProf = dictGet(ctx, d, 'DestOutputProfile');
      if (isStream(destProf)) {
        const parsed = parseIccProfile(decodeStreamBytes(destProf));
        if (parsed) {
          iccName = parsed.name;
          iccSpace = parsed.colorSpace;
        }
      }
      const display = iccName || info || condId || cond || subtype || 'OutputIntent';
      out.push({ subtype, condId, cond, info, registry, iccName, iccSpace, display });
    }
    return out;
  }

  function extractPdfXStandard(ctx, pdfDoc, catalog) {
    try {
      const infoRef = pdfDoc.context.trailerInfo && pdfDoc.context.trailerInfo.Info;
      const infoDict = deref(ctx, infoRef);
      if (isDict(infoDict)) {
        const ver = pdfStr(dictGet(ctx, infoDict, 'GTS_PDFXVersion'));
        const conf = pdfStr(dictGet(ctx, infoDict, 'GTS_PDFXConformance'));
        if (ver) return conf && !ver.includes(conf) ? `${ver} (${conf})` : ver;
      }
      const metaStream = dictGet(ctx, catalog, 'Metadata');
      if (isStream(metaStream)) {
        const raw = decodeStreamBytes(metaStream);
        if (raw && raw.length) {
          const txt = new TextDecoder('utf-8', { fatal: false }).decode(raw.subarray(0, Math.min(raw.length, 32768)));
          const m = txt.match(/GTS_PDFXVersion[^>]*>([^<]+)</i) || txt.match(/GTS_PDFXVersion="([^"]+)"/i);
          if (m && m[1]) return m[1].trim();
        }
      }
    } catch (_) {}
    return '';
  }

  async function analyzeQuick(bytes) {
    const PL = global.PDFLib;
    if (!PL) return null;
    const pdfVersion = detectPdfVersion(bytes);
    const pdfDoc = await PL.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const ctx = pdfDoc.context;
    const catalog = pdfDoc.catalog;
    const iccCache = new Map();

    const outputIntents = extractOutputIntents(ctx, catalog, iccCache);
    const pdfx = extractPdfXStandard(ctx, pdfDoc, catalog);

    const pages = pdfDoc.getPages();
    const pageInfos = [];
    let totalAreaCm2 = 0;
    let maxWMm = 0;
    let maxHMm = 0;
    const sizeBuckets = new Map();

    for (let i = 0; i < pages.length; i++) {
      const node = pages[i].node;
      const rot = readInheritedRotate(ctx, node);
      const media = readInheritedBox(ctx, node, 'MediaBox') || { x0: 0, y0: 0, x1: 595.28, y1: 841.89, w: 595.28, h: 841.89 };
      const cropRaw = readInheritedBox(ctx, node, 'CropBox');
      const trimRaw = readInheritedBox(ctx, node, 'TrimBox');
      const bleedRaw = readInheritedBox(ctx, node, 'BleedBox');
      const artRaw = readInheritedBox(ctx, node, 'ArtBox');

      const crop = cropRaw || media;
      const hasTrim = !!trimRaw;
      const hasBleed = !!bleedRaw;
      const trim = trimRaw || crop;
      const bleed = bleedRaw || (hasTrim ? media : crop);

      const trimVis = boxVisSize(trim, rot);
      const mediaVis = boxVisSize(media, rot);
      const cropVis = boxVisSize(crop, rot);
      const bleedVis = boxVisSize(bleed, rot);

      // Compute bleed per edge in mm relative to TrimBox
      const bleedL = Math.max(0, (trim.x0 - bleed.x0) * PT_TO_MM);
      const bleedR = Math.max(0, (bleed.x1 - trim.x1) * PT_TO_MM);
      const bleedB = Math.max(0, (trim.y0 - bleed.y0) * PT_TO_MM);
      const bleedT = Math.max(0, (bleed.y1 - trim.y1) * PT_TO_MM);
      const minBleedMm = Math.min(bleedL, bleedR, bleedB, bleedT);
      const maxBleedMm = Math.max(bleedL, bleedR, bleedB, bleedT);

      // Compute normalized overlay rects relative to displayed CropBox!
      const toNormRect = (box) => {
        if (!box) return null;
        const p1 = pdfPtToNorm(box.x0, box.y0, crop, rot);
        const p2 = pdfPtToNorm(box.x1, box.y1, crop, rot);
        const x = Math.min(p1.x, p2.x);
        const y = Math.min(p1.y, p2.y);
        return { x, y, w: Math.abs(p2.x - p1.x), h: Math.abs(p2.y - p1.y) };
      };

      const areaCm2 = (trimVis.wMm * trimVis.hMm) / 100;
      totalAreaCm2 += areaCm2;
      maxWMm = Math.max(maxWMm, trimVis.wMm);
      maxHMm = Math.max(maxHMm, trimVis.hMm);

      const key = `${trimVis.wMm.toFixed(1)}×${trimVis.hMm.toFixed(1)}`;
      if (!sizeBuckets.has(key)) sizeBuckets.set(key, { wMm: trimVis.wMm, hMm: trimVis.hMm, pages: [] });
      sizeBuckets.get(key).pages.push(i + 1);

      pageInfos.push({
        pageNum: i + 1,
        rotate: rot,
        media,
        crop,
        trim,
        bleed,
        art: artRaw,
        hasTrim,
        hasBleed,
        trimVis,
        mediaVis,
        cropVis,
        bleedVis,
        bleedMm: { l: bleedL, r: bleedR, t: bleedT, b: bleedB, min: minBleedMm, max: maxBleedMm },
        trimNorm: toNormRect(trim),
        bleedNorm: toNormRect(bleed)
      });
    }

    const uniqueSizes = Array.from(sizeBuckets.values());
    return {
      pdfVersion,
      pdfx,
      outputIntents,
      pageCount: pages.length,
      pages: pageInfos,
      totalSummary: {
        allSameSize: uniqueSizes.length <= 1,
        uniqueSizes,
        totalAreaCm2,
        maxWMm,
        maxHMm
      },
      _pdfDoc: pdfDoc,
      _iccCache: iccCache
    };
  }

  // ==========================================================================
  // COORDINATE TRANSFORM HELPERS (PDF User Space -> Visual Canvas [0..1])
  // ==========================================================================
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

  function pdfPtToNorm(px, py, crop, rot) {
    const cw = crop.w || 1;
    const ch = crop.h || 1;
    const u = (px - crop.x0) / cw;
    const v = (crop.y1 - py) / ch;
    if (rot === 90) return { x: 1 - v, y: u };
    if (rot === 180) return { x: 1 - u, y: 1 - v };
    if (rot === 270) return { x: v, y: 1 - u };
    return { x: u, y: v };
  }

  function pdfPtsToNormBox(pts, crop, rot) {
    if (!pts || !pts.length) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const n = pdfPtToNorm(pts[i][0], pts[i][1], crop, rot);
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x > maxX) maxX = n.x;
      if (n.y > maxY) maxY = n.y;
    }
    if (!Number.isFinite(minX)) return null;
    const x = clamp(minX, 0, 1);
    const y = clamp(minY, 0, 1);
    const x2 = clamp(maxX, 0, 1);
    const y2 = clamp(maxY, 0, 1);
    const w = Math.max(0.002, x2 - x);
    const h = Math.max(0.002, y2 - y);
    return { x, y, w, h };
  }

  // ==========================================================================
  // ZERO-DEPENDENCY PDF CONTENT STREAM LEXER (ISO 32000-1)
  // ==========================================================================
  function isWs(c) {
    return c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
  }
  function isDelim(c) {
    return c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
  }

  function tokenizeContentStream(bytes) {
    const tokens = [];
    const len = bytes.length;
    let i = 0;
    const MAX_TOKENS = 220000;

    while (i < len && tokens.length < MAX_TOKENS) {
      let c = bytes[i];
      if (isWs(c)) { i++; continue; }
      // Comment %...
      if (c === 37) {
        while (i < len && bytes[i] !== 10 && bytes[i] !== 13) i++;
        continue;
      }
      // Literal string (...)
      if (c === 40) {
        i++;
        let depth = 1;
        let str = '';
        while (i < len && depth > 0) {
          c = bytes[i++];
          if (c === 92) { // backslash escape
            if (i < len) {
              const esc = bytes[i++];
              if (esc === 110) str += '\n';
              else if (esc === 114) str += '\r';
              else if (esc === 116) str += '\t';
              else if (esc >= 48 && esc <= 55) {
                let oct = esc - 48;
                if (i < len && bytes[i] >= 48 && bytes[i] <= 55) oct = oct * 8 + (bytes[i++] - 48);
                if (i < len && bytes[i] >= 48 && bytes[i] <= 55) oct = oct * 8 + (bytes[i++] - 48);
                str += String.fromCharCode(oct & 0xFF);
              } else str += String.fromCharCode(esc);
            }
          } else if (c === 40) {
            depth++;
            str += '(';
          } else if (c === 41) {
            depth--;
            if (depth > 0) str += ')';
          } else if (str.length < 120) {
            str += String.fromCharCode(c);
          }
        }
        tokens.push({ t: 'str', v: str });
        continue;
      }
      // Dict << ... >> or Hex string <...>
      if (c === 60) {
        if (i + 1 < len && bytes[i + 1] === 60) {
          tokens.push({ t: 'delim', v: '<<' });
          i += 2;
          continue;
        }
        i++;
        let hexLen = 0;
        while (i < len && bytes[i] !== 62) {
          if (!isWs(bytes[i])) hexLen++;
          i++;
        }
        if (i < len) i++;
        tokens.push({ t: 'str', v: 'x'.repeat(Math.min(60, Math.ceil(hexLen / 2))) });
        continue;
      }
      if (c === 62 && i + 1 < len && bytes[i + 1] === 62) {
        tokens.push({ t: 'delim', v: '>>' });
        i += 2;
        continue;
      }
      if (c === 91 || c === 93) {
        tokens.push({ t: 'delim', v: String.fromCharCode(c) });
        i++;
        continue;
      }
      // Name /Foo
      if (c === 47) {
        i++;
        let name = '';
        while (i < len && !isWs(bytes[i]) && !isDelim(bytes[i])) {
          name += String.fromCharCode(bytes[i++]);
        }
        name = name.replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
        tokens.push({ t: 'name', v: name });
        continue;
      }
      // Number or Operator
      let word = '';
      while (i < len && !isWs(bytes[i]) && !isDelim(bytes[i])) {
        word += String.fromCharCode(bytes[i++]);
      }
      if (!word) { i++; continue; }

      // Inline image BI ... ID <binary> EI -> capture basic dict params then skip binary cleanly!
      if (word === 'BI') {
        const inlineMeta = {};
        let curKey = null;
        while (i < len) {
          while (i < len && isWs(bytes[i])) i++;
          if (i >= len) break;
          // Check ID operator
          if (bytes[i] === 73 && i + 1 < len && bytes[i + 1] === 68 && (i + 2 >= len || isWs(bytes[i + 2]))) {
            i += 3;
            // Scan ahead for EI preceded by whitespace and followed by whitespace/EOF
            while (i + 2 < len) {
              if (isWs(bytes[i]) && bytes[i + 1] === 69 && bytes[i + 2] === 73 && (i + 3 >= len || isWs(bytes[i + 3]) || isDelim(bytes[i + 3]))) {
                i += 3;
                break;
              }
              i++;
            }
            break;
          }
          if (bytes[i] === 47) {
            i++;
            let nm = '';
            while (i < len && !isWs(bytes[i]) && !isDelim(bytes[i])) nm += String.fromCharCode(bytes[i++]);
            if (!curKey) curKey = nm;
            else { inlineMeta[curKey] = nm; curKey = null; }
          } else {
            let w2 = '';
            while (i < len && !isWs(bytes[i]) && !isDelim(bytes[i])) w2 += String.fromCharCode(bytes[i++]);
            if (curKey) { inlineMeta[curKey] = w2; curKey = null; }
          }
        }
        tokens.push({ t: 'inlineImg', v: inlineMeta });
        continue;
      }

      const first = word.charCodeAt(0);
      if ((first >= 48 && first <= 57) || first === 43 || first === 45 || first === 46) {
        const num = parseFloat(word);
        if (Number.isFinite(num)) {
          tokens.push({ t: 'num', v: num });
          continue;
        }
      }
      tokens.push({ t: 'op', v: word });
    }
    return tokens;
  }

  function getPageContentBytes(ctx, pageNode) {
    const contents = dictGet(ctx, pageNode, 'Contents');
    if (!contents) return new Uint8Array(0);
    if (isStream(contents)) {
      return decodeStreamBytes(contents) || new Uint8Array(0);
    }
    if (isArray(contents)) {
      const chunks = [];
      let total = 0;
      for (let i = 0; i < contents.size(); i++) {
        const st = deref(ctx, contents.get(i));
        const b = decodeStreamBytes(st);
        if (b && b.length) {
          chunks.push(b);
          total += b.length + 1;
        }
      }
      const out = new Uint8Array(total);
      let off = 0;
      for (const ch of chunks) {
        out.set(ch, off);
        off += ch.length;
        out[off++] = 10; // newline separator between concatenated content streams
      }
      return out;
    }
    return new Uint8Array(0);
  }

  // ==========================================================================
  // DEEP PHASE: RESOURCES + CONTENT STREAM INTERPRETER (ZERO FALSE POSITIVES)
  // ==========================================================================
  async function analyzeDeep(bytes, quickReport, onProgress) {
    const quick = (quickReport && quickReport._pdfDoc) ? quickReport : await analyzeQuick(bytes);
    if (!quick || !quick._pdfDoc) return null;

    const pdfDoc = quick._pdfDoc;
    const ctx = pdfDoc.context;
    const iccCache = quick._iccCache || new Map();
    const pages = pdfDoc.getPages();

    const fontsMap = new Map();       // baseFont -> { name, subtype, embedded, subset, pages: Set }
    const colorSpacesMap = new Map(); // label -> { kind, label, profile, isRgb, count }
    const spotsMap = new Map();       // spotName -> { name, pages: Set, isDieLine, count, previewHex }
    const images = [];
    const rgbObjects = [];
    const hairlines = [];
    const richBlackTexts = [];
    const highTacObjects = [];
    const whiteOverprints = [];
    const overprintPages = new Set();
    const transparencyPages = new Set();

    const registerColorSpace = (csInfo) => {
      if (!csInfo || !csInfo.label) return;
      const key = csInfo.label;
      if (!colorSpacesMap.has(key)) {
        colorSpacesMap.set(key, { kind: csInfo.kind, label: csInfo.label, profile: csInfo.profile || '', isRgb: !!csInfo.isRgb, count: 0 });
      }
      colorSpacesMap.get(key).count++;
      if (csInfo.spotNames && csInfo.spotNames.length) {
        for (const sn of csInfo.spotNames) registerSpot(sn, null);
      }
    };

    const registerSpot = (spotName, pageNum) => {
      if (!spotName || spotName === 'None') return;
      const key = spotName.trim();
      if (!key) return;
      if (!spotsMap.has(key)) {
        const isDie = /cut|die|crease|fold|kiss|perfor|varnish|foil|emboss|spot\s*uv|white|λευκ|κοπ|καλουπ|βερνικ/i.test(key);
        const isReg = key === 'All';
        spotsMap.set(key, { name: key, pages: new Set(), isDieLine: isDie, isRegistration: isReg, count: 0 });
      }
      const entry = spotsMap.get(key);
      entry.count++;
      if (pageNum) entry.pages.add(pageNum);
    };

    const auditFontDict = (fontDict, pageNum) => {
      if (!isDict(fontDict)) return;
      for (const [, rawVal] of fontDict.entries()) {
        const f = deref(ctx, rawVal);
        if (!isDict(f)) continue;
        const rawBase = pdfNameStr(dictGet(ctx, f, 'BaseFont')) || pdfNameStr(dictGet(ctx, f, 'Name')) || 'Unnamed Font';
        const subtype = pdfNameStr(dictGet(ctx, f, 'Subtype')) || 'Font';
        const isSubset = /^[A-Z]{6}\+/.test(rawBase);
        const cleanName = isSubset ? rawBase.slice(7) : rawBase;
        let embedded = false;

        const checkDesc = (desc) => {
          if (!isDict(desc)) return false;
          return !!(dictGetRaw(desc, 'FontFile') || dictGetRaw(desc, 'FontFile2') || dictGetRaw(desc, 'FontFile3'));
        };

        if (checkDesc(dictGet(ctx, f, 'FontDescriptor'))) {
          embedded = true;
        } else {
          // Type0 CIDFont (Greek / Unicode fonts!) store FontDescriptor inside /DescendantFonts[0]
          const descArr = dictGet(ctx, f, 'DescendantFonts');
          if (isArray(descArr) && descArr.size() > 0) {
            const cid = deref(ctx, descArr.get(0));
            if (isDict(cid) && checkDesc(dictGet(ctx, cid, 'FontDescriptor'))) embedded = true;
          }
        }
        // Type3 fonts are always defined inline via CharProcs
        if (subtype === 'Type3') embedded = true;

        const key = `${cleanName}|${subtype}`;
        if (!fontsMap.has(key)) {
          fontsMap.set(key, { name: cleanName, rawName: rawBase, subtype, embedded, subset: isSubset, pages: new Set() });
        }
        const entry = fontsMap.get(key);
        if (embedded) entry.embedded = true;
        if (isSubset) entry.subset = true;
        entry.pages.add(pageNum);
      }
    };

    const auditResourceDict = (resDict, pageNum, visitedForms, depth) => {
      if (!isDict(resDict) || depth > 10) return;
      auditFontDict(dictGet(ctx, resDict, 'Font'), pageNum);

      // ColorSpaces declared in Resources
      const csDict = dictGet(ctx, resDict, 'ColorSpace');
      if (isDict(csDict)) {
        for (const [, rv] of csDict.entries()) {
          const info = describeColorSpace(ctx, rv, csDict, iccCache, 0);
          if (info.spotNames) {
            for (const sn of info.spotNames) registerSpot(sn, pageNum);
          }
        }
      }

      // ExtGState (Overprint / Transparency)
      const gsDict = dictGet(ctx, resDict, 'ExtGState');
      if (isDict(gsDict)) {
        for (const [, rv] of gsDict.entries()) {
          const gs = deref(ctx, rv);
          if (!isDict(gs)) continue;
          if (pdfBool(dictGet(ctx, gs, 'OP')) || pdfBool(dictGet(ctx, gs, 'op'))) {
            overprintPages.add(pageNum);
          }
          const ca = dictGet(ctx, gs, 'ca');
          const CA = dictGet(ctx, gs, 'CA');
          const bm = dictGet(ctx, gs, 'BM');
          const sm = dictGet(ctx, gs, 'SMask');
          if ((ca && pdfNum(ca, 1) < 0.999) || (CA && pdfNum(CA, 1) < 0.999)) transparencyPages.add(pageNum);
          if (bm) {
            const bmName = pdfNameStr(bm);
            if (bmName && bmName !== 'Normal' && bmName !== 'Compatible') transparencyPages.add(pageNum);
          }
          if (sm && pdfNameStr(sm) !== 'None') transparencyPages.add(pageNum);
        }
      }

      // Recurse into Form XObjects for nested fonts/spot inks/transparency
      const xoDict = dictGet(ctx, resDict, 'XObject');
      if (isDict(xoDict)) {
        for (const [, rv] of xoDict.entries()) {
          const refKey = rv && typeof rv.toString === 'function' ? rv.toString() : null;
          if (refKey && visitedForms.has(refKey)) continue;
          const xo = deref(ctx, rv);
          if (!isStream(xo)) continue;
          const sub = pdfNameStr(dictGet(ctx, xo.dict, 'Subtype'));
          if (sub === 'Form') {
            if (refKey) visitedForms.add(refKey);
            const grp = dictGet(ctx, xo.dict, 'Group');
            if (isDict(grp) && pdfNameStr(dictGet(ctx, grp, 'S')) === 'Transparency') transparencyPages.add(pageNum);
            const subRes = dictGet(ctx, xo.dict, 'Resources');
            if (isDict(subRes)) auditResourceDict(subRes, pageNum, visitedForms, depth + 1);
          }
        }
      }
    };

    const readImageFilterName = (imgDict) => {
      const f = dictGet(ctx, imgDict, 'Filter');
      if (!f) return 'Raw';
      const raw = isArray(f) && f.size() > 0 ? pdfNameStr(deref(ctx, f.get(0))) : pdfNameStr(f);
      if (raw === 'DCTDecode') return 'JPEG';
      if (raw === 'FlateDecode') return 'Flate (ZIP)';
      if (raw === 'JPXDecode') return 'JPEG2000';
      if (raw === 'CCITTFaxDecode') return 'CCITT Fax';
      if (raw === 'JBIG2Decode') return 'JBIG2';
      return raw || 'Raw';
    };

    // Content stream interpreter (recursively enters Form XObjects!)
    const interpretStream = (streamBytes, resDict, pageInfo, stateIn, formDepth, formStack) => {
      if (!streamBytes || !streamBytes.length || formDepth > 10) return;
      const tokens = tokenizeContentStream(streamBytes);
      const crop = pageInfo.crop;
      const rot = pageInfo.rotate;
      const pageNum = pageInfo.pageNum;
      const resCS = isDict(resDict) ? dictGet(ctx, resDict, 'ColorSpace') : null;
      const resXO = isDict(resDict) ? dictGet(ctx, resDict, 'XObject') : null;
      const resGS = isDict(resDict) ? dictGet(ctx, resDict, 'ExtGState') : null;
      const resSH = isDict(resDict) ? dictGet(ctx, resDict, 'Shading') : null;

      let gs = stateIn ? Object.assign({}, stateIn, { ctm: stateIn.ctm.slice() }) : {
        ctm: [1, 0, 0, 1, 0, 0],
        fillCS: { kind: 'gray', label: 'DeviceGray', isRgb: false },
        strokeCS: { kind: 'gray', label: 'DeviceGray', isRgb: false },
        fillVal: [0],
        strokeVal: [0],
        lineWidth: 1,
        fontSize: 12,
        opFill: false,
        opStroke: false,
        ca: 1,
        CA: 1
      };
      const stack = [];
      let args = [];
      let pathPts = [];
      let curPt = [0, 0];
      let inText = false;
      let tm = [1, 0, 0, 1, 0, 0];
      let tlm = [1, 0, 0, 1, 0, 0];
      let leading = 0;
      let inArray = false;
      let curArr = [];

      const pushPathPt = (ux, uy) => {
        pathPts.push(applyMat(gs.ctm, ux, uy));
      };

      const formatColorDetail = (cs, vals) => {
        if (cs.kind === 'rgb' && vals && vals.length >= 3) {
          const r = Math.round(clamp(vals[0], 0, 1) * 255);
          const g = Math.round(clamp(vals[1], 0, 1) * 255);
          const b = Math.round(clamp(vals[2], 0, 1) * 255);
          return { hex: rgbToHex(r, g, b), text: `RGB(${r}, ${g}, ${b}) · ${rgbToHex(r, g, b)}${cs.profile ? ' · ' + cs.profile : ''}` };
        }
        if (cs.kind === 'cmyk' && vals && vals.length >= 4) {
          const c = Math.round(clamp(vals[0], 0, 1) * 100);
          const m = Math.round(clamp(vals[1], 0, 1) * 100);
          const y = Math.round(clamp(vals[2], 0, 1) * 100);
          const k = Math.round(clamp(vals[3], 0, 1) * 100);
          return { hex: cmykToCssRgb(vals[0], vals[1], vals[2], vals[3]), text: `C${c} M${m} Y${y} K${k}`, tac: c + m + y + k, c, m, y, k };
        }
        return { hex: '#FF2A7A', text: cs.label || 'Color' };
      };

      const checkPaint = (doFill, doStroke, kindLabel) => {
        if (!pathPts.length) return;
        const normBox = pdfPtsToNormBox(pathPts, crop, rot);
        if (!normBox) return;
        const wMm = normBox.w * pageInfo.cropVis.wMm;
        const hMm = normBox.h * pageInfo.cropVis.hMm;

        if (doFill) {
          registerColorSpace(gs.fillCS);
          if (gs.fillCS.spotNames) for (const sn of gs.fillCS.spotNames) registerSpot(sn, pageNum);
          if (gs.fillCS.isRgb && rgbObjects.length < 400) {
            const det = formatColorDetail(gs.fillCS, gs.fillVal);
            rgbObjects.push({
              id: 'rgb_' + (rgbObjects.length + 1),
              page: pageNum,
              kind: kindLabel || 'vector',
              kindLabel: kindLabel === 'text' ? 'Κείμενο RGB' : 'Διάνυσμα RGB (Fill)',
              detail: det.text,
              hex: det.hex,
              wMm, hMm,
              normBox
            });
          } else if (gs.fillCS.kind === 'cmyk' && gs.fillVal.length >= 4) {
            const det = formatColorDetail(gs.fillCS, gs.fillVal);
            if (det.tac > 300 && highTacObjects.length < 100) {
              highTacObjects.push({ page: pageNum, kind: kindLabel || 'vector', detail: `${det.text} (TAC ${det.tac}%)`, tac: det.tac, normBox });
            }
            if (gs.opFill && det.c === 0 && det.m === 0 && det.y === 0 && det.k === 0 && whiteOverprints.length < 50) {
              whiteOverprints.push({ page: pageNum, kind: kindLabel || 'vector', normBox });
            }
          }
        }
        if (doStroke) {
          registerColorSpace(gs.strokeCS);
          if (gs.strokeCS.spotNames) for (const sn of gs.strokeCS.spotNames) registerSpot(sn, pageNum);
          const scale = (Math.hypot(gs.ctm[0], gs.ctm[1]) + Math.hypot(gs.ctm[2], gs.ctm[3])) / 2;
          const effLw = gs.lineWidth * scale;
          if (effLw > 0.001 && effLw < 0.25 && hairlines.length < 80) {
            hairlines.push({ page: pageNum, pt: effLw, wMm, hMm, normBox });
          }
          if (gs.strokeCS.isRgb && rgbObjects.length < 400) {
            const det = formatColorDetail(gs.strokeCS, gs.strokeVal);
            rgbObjects.push({
              id: 'rgb_' + (rgbObjects.length + 1),
              page: pageNum,
              kind: 'vector',
              kindLabel: 'Περίγραμμα RGB (Stroke)',
              detail: det.text,
              hex: det.hex,
              wMm, hMm,
              normBox
            });
          } else if (gs.strokeCS.kind === 'cmyk' && gs.strokeVal.length >= 4) {
            const det = formatColorDetail(gs.strokeCS, gs.strokeVal);
            if (gs.opStroke && det.c === 0 && det.m === 0 && det.y === 0 && det.k === 0 && whiteOverprints.length < 50) {
              whiteOverprints.push({ page: pageNum, kind: 'stroke', normBox });
            }
          }
        }
      };

      const recordTextPaint = (approxChars, sampleText) => {
        const comb = mulMat(gs.ctm, tm);
        const effSizePt = Math.hypot(comb[2], comb[3]) * Math.abs(gs.fontSize || 12);
        const upperCount = sampleText ? (sampleText.match(/[A-ZΑ-Ω0-9]/g) || []).length : 0;
        const charFactor = sampleText && upperCount > sampleText.length * 0.5 ? 0.66 : 0.56;
        const estW = Math.max(effSizePt * 0.6, effSizePt * charFactor * Math.max(1, approxChars || 4));
        const p0 = applyMat(comb, 0, -0.2 * Math.abs(gs.fontSize || 12));
        const p1 = applyMat(comb, estW / (Math.hypot(comb[0], comb[1]) || 1), 0.9 * Math.abs(gs.fontSize || 12));
        const p2 = applyMat(comb, 0, 0.9 * Math.abs(gs.fontSize || 12));
        const p3 = applyMat(comb, estW / (Math.hypot(comb[0], comb[1]) || 1), -0.2 * Math.abs(gs.fontSize || 12));
        const normBox = pdfPtsToNormBox([p0, p1, p2, p3], crop, rot);
        if (!normBox) return;

        registerColorSpace(gs.fillCS);
        if (gs.fillCS.spotNames) for (const sn of gs.fillCS.spotNames) registerSpot(sn, pageNum);

        if (gs.fillCS.isRgb && rgbObjects.length < 400) {
          const det = formatColorDetail(gs.fillCS, gs.fillVal);
          // Merge with immediately preceding RGB text on the same baseline to avoid per-glyph spam
          const prev = rgbObjects[rgbObjects.length - 1];
          if (prev && prev.page === pageNum && prev.kind === 'text' && prev.hex === det.hex &&
              Math.abs(prev.normBox.y - normBox.y) < Math.max(prev.normBox.h, normBox.h) * 0.7 &&
              normBox.x <= prev.normBox.x + prev.normBox.w + 0.08 &&
              normBox.x + normBox.w >= prev.normBox.x - 0.04) {
            const nx0 = Math.min(prev.normBox.x, normBox.x);
            const ny0 = Math.min(prev.normBox.y, normBox.y);
            const nx1 = Math.max(prev.normBox.x + prev.normBox.w, normBox.x + normBox.w);
            const ny1 = Math.max(prev.normBox.y + prev.normBox.h, normBox.y + normBox.h);
            prev.normBox = { x: nx0, y: ny0, w: nx1 - nx0, h: ny1 - ny0 };
            prev.wMm = prev.normBox.w * pageInfo.cropVis.wMm;
            prev.hMm = prev.normBox.h * pageInfo.cropVis.hMm;
          } else {
            rgbObjects.push({
              id: 'rgb_' + (rgbObjects.length + 1),
              page: pageNum,
              kind: 'text',
              kindLabel: `Κείμενο RGB (${effSizePt.toFixed(1)} pt)`,
              detail: det.text,
              hex: det.hex,
              wMm: normBox.w * pageInfo.cropVis.wMm,
              hMm: normBox.h * pageInfo.cropVis.hMm,
              normBox
            });
          }
        } else if (gs.fillCS.kind === 'cmyk' && gs.fillVal.length >= 4) {
          const det = formatColorDetail(gs.fillCS, gs.fillVal);
          // Rich black / multi-ink small text (< 12 pt) registration risk check!
          const activeChannels = (det.c > 4 ? 1 : 0) + (det.m > 4 ? 1 : 0) + (det.y > 4 ? 1 : 0) + (det.k > 4 ? 1 : 0);
          if (effSizePt > 1 && effSizePt < 12 && activeChannels >= 3 && det.k >= 30 && richBlackTexts.length < 60) {
            const prev = richBlackTexts[richBlackTexts.length - 1];
            if (!prev || prev.page !== pageNum || Math.abs(prev.normBox.y - normBox.y) > 0.025) {
              richBlackTexts.push({
                page: pageNum,
                pt: effSizePt,
                detail: `${det.text} (${effSizePt.toFixed(1)} pt)`,
                normBox
              });
            }
          }
          if (gs.opFill && det.c === 0 && det.m === 0 && det.y === 0 && det.k === 0 && whiteOverprints.length < 50) {
            whiteOverprints.push({ page: pageNum, kind: 'text', normBox });
          }
        }
      };

      for (let ti = 0; ti < tokens.length; ti++) {
        const tok = tokens[ti];

        if (tok.t === 'inlineImg') {
          const meta = tok.v || {};
          const pxW = parseInt(meta.W || meta.Width || '0', 10) || 0;
          const pxH = parseInt(meta.H || meta.Height || '0', 10) || 0;
          const csRaw = meta.CS || meta.ColorSpace || 'RGB';
          const isRgb = csRaw === 'RGB' || csRaw === 'DeviceRGB';
          const isCmyk = csRaw === 'CMYK' || csRaw === 'DeviceCMYK';
          const placedPtW = Math.hypot(gs.ctm[0], gs.ctm[1]);
          const placedPtH = Math.hypot(gs.ctm[2], gs.ctm[3]);
          if (pxW > 0 && pxH > 0 && placedPtW > 1 && placedPtH > 1) {
            const p0 = applyMat(gs.ctm, 0, 0), p1 = applyMat(gs.ctm, 1, 0), p2 = applyMat(gs.ctm, 1, 1), p3 = applyMat(gs.ctm, 0, 1);
            const normBox = pdfPtsToNormBox([p0, p1, p2, p3], crop, rot);
            const effDpiX = Math.round(pxW / (placedPtW / 72));
            const effDpiY = Math.round(pxH / (placedPtH / 72));
            const minDpi = Math.min(effDpiX, effDpiY);
            const imgEntry = {
              id: 'img_' + (images.length + 1),
              page: pageNum,
              name: 'Inline Image',
              pxW, pxH,
              bpc: parseInt(meta.BPC || '8', 10) || 8,
              filter: meta.F || 'Inline',
              colorSpace: isCmyk ? 'DeviceCMYK' : (isRgb ? 'DeviceRGB' : csRaw),
              profile: '',
              isRgb,
              hasAlpha: false,
              placedMmW: placedPtW * PT_TO_MM,
              placedMmH: placedPtH * PT_TO_MM,
              effDpiX, effDpiY, minDpi,
              dpiStatus: minDpi < 150 ? 'crit' : (minDpi < 300 ? 'warn' : 'ok'),
              normBox
            };
            images.push(imgEntry);
            if (isRgb && normBox && rgbObjects.length < 400) {
              rgbObjects.push({
                id: 'rgb_' + (rgbObjects.length + 1),
                page: pageNum,
                kind: 'image',
                kindLabel: 'Εικόνα RGB (Inline)',
                detail: `${pxW}×${pxH} px · ${minDpi} DPI · ${imgEntry.colorSpace}`,
                hex: '#F92672',
                wMm: imgEntry.placedMmW,
                hMm: imgEntry.placedMmH,
                normBox
              });
            }
          }
          args = [];
          continue;
        }

        if (tok.t === 'delim') {
          if (tok.v === '[') { inArray = true; curArr = []; }
          else if (tok.v === ']') { inArray = false; args.push({ t: 'arr', v: curArr }); curArr = []; }
          continue;
        }

        if (tok.t !== 'op') {
          if (inArray) curArr.push(tok);
          else args.push(tok);
          continue;
        }

        const op = tok.v;
        const numArg = (idx) => (args[idx] && args[idx].t === 'num' ? args[idx].v : 0);
        const lastNums = (n) => {
          const res = [];
          for (let k = Math.max(0, args.length - n); k < args.length; k++) {
            res.push(args[k] && args[k].t === 'num' ? args[k].v : 0);
          }
          return res;
        };

        switch (op) {
          case 'q':
            if (stack.length < 64) {
              stack.push({
                ctm: gs.ctm.slice(),
                fillCS: gs.fillCS,
                strokeCS: gs.strokeCS,
                fillVal: gs.fillVal.slice(),
                strokeVal: gs.strokeVal.slice(),
                lineWidth: gs.lineWidth,
                fontSize: gs.fontSize,
                opFill: gs.opFill,
                opStroke: gs.opStroke,
                ca: gs.ca,
                CA: gs.CA
              });
            }
            break;
          case 'Q':
            if (stack.length > 0) gs = stack.pop();
            break;
          case 'cm':
            if (args.length >= 6) {
              gs.ctm = mulMat(gs.ctm, [numArg(0), numArg(1), numArg(2), numArg(3), numArg(4), numArg(5)]);
            }
            break;
          case 'w':
            if (args.length >= 1) gs.lineWidth = Math.abs(numArg(0));
            break;
          case 'gs':
            if (args.length >= 1 && resGS && isDict(resGS)) {
              const gName = args[args.length - 1].v;
              const gObj = dictGet(ctx, resGS, gName);
              if (isDict(gObj)) {
                const opS = dictGet(ctx, gObj, 'OP');
                const opF = dictGet(ctx, gObj, 'op');
                if (opS !== null) gs.opStroke = pdfBool(opS);
                if (opF !== null) gs.opFill = pdfBool(opF);
                else if (opS !== null) gs.opFill = pdfBool(opS);
                const caV = dictGet(ctx, gObj, 'ca');
                const CAV = dictGet(ctx, gObj, 'CA');
                if (caV !== null) gs.ca = pdfNum(caV, 1);
                if (CAV !== null) gs.CA = pdfNum(CAV, 1);
              }
            }
            break;

          // Color Operators
          case 'rg':
            gs.fillCS = { kind: 'rgb', label: 'DeviceRGB', isRgb: true };
            gs.fillVal = lastNums(3);
            break;
          case 'RG':
            gs.strokeCS = { kind: 'rgb', label: 'DeviceRGB', isRgb: true };
            gs.strokeVal = lastNums(3);
            break;
          case 'k':
            gs.fillCS = { kind: 'cmyk', label: 'DeviceCMYK', isRgb: false };
            gs.fillVal = lastNums(4);
            break;
          case 'K':
            gs.strokeCS = { kind: 'cmyk', label: 'DeviceCMYK', isRgb: false };
            gs.strokeVal = lastNums(4);
            break;
          case 'g':
            gs.fillCS = { kind: 'gray', label: 'DeviceGray', isRgb: false };
            gs.fillVal = lastNums(1);
            break;
          case 'G':
            gs.strokeCS = { kind: 'gray', label: 'DeviceGray', isRgb: false };
            gs.strokeVal = lastNums(1);
            break;
          case 'cs':
            if (args.length >= 1) {
              const nm = args[args.length - 1].v;
              const looked = resCS ? dictGet(ctx, resCS, nm) : null;
              gs.fillCS = looked ? describeColorSpace(ctx, looked, resCS, iccCache, 0)
                : describeColorSpace(ctx, global.PDFLib.PDFName.of(nm), resCS, iccCache, 0);
            }
            break;
          case 'CS':
            if (args.length >= 1) {
              const nm = args[args.length - 1].v;
              const looked = resCS ? dictGet(ctx, resCS, nm) : null;
              gs.strokeCS = looked ? describeColorSpace(ctx, looked, resCS, iccCache, 0)
                : describeColorSpace(ctx, global.PDFLib.PDFName.of(nm), resCS, iccCache, 0);
            }
            break;
          case 'sc':
          case 'scn':
            gs.fillVal = args.filter((a) => a.t === 'num').map((a) => a.v);
            break;
          case 'SC':
          case 'SCN':
            gs.strokeVal = args.filter((a) => a.t === 'num').map((a) => a.v);
            break;

          // Path Construction
          case 'm':
            if (args.length >= 2) {
              curPt = [numArg(0), numArg(1)];
              pushPathPt(curPt[0], curPt[1]);
            }
            break;
          case 'l':
            if (args.length >= 2) {
              curPt = [numArg(0), numArg(1)];
              pushPathPt(curPt[0], curPt[1]);
            }
            break;
          case 'c':
            if (args.length >= 6) {
              pushPathPt(numArg(0), numArg(1));
              pushPathPt(numArg(2), numArg(3));
              curPt = [numArg(4), numArg(5)];
              pushPathPt(curPt[0], curPt[1]);
            }
            break;
          case 'v':
          case 'y':
            if (args.length >= 4) {
              pushPathPt(numArg(0), numArg(1));
              curPt = [numArg(2), numArg(3)];
              pushPathPt(curPt[0], curPt[1]);
            }
            break;
          case 're':
            if (args.length >= 4) {
              const rx = numArg(0), ry = numArg(1), rw = numArg(2), rh = numArg(3);
              pushPathPt(rx, ry);
              pushPathPt(rx + rw, ry);
              pushPathPt(rx + rw, ry + rh);
              pushPathPt(rx, ry + rh);
              curPt = [rx, ry];
            }
            break;

          // Path Painting
          case 'f':
          case 'F':
          case 'f*':
            checkPaint(true, false, 'vector');
            pathPts = [];
            break;
          case 'S':
          case 's':
            checkPaint(false, true, 'vector');
            pathPts = [];
            break;
          case 'B':
          case 'B*':
          case 'b':
          case 'b*':
            checkPaint(true, true, 'vector');
            pathPts = [];
            break;
          case 'n':
            pathPts = [];
            break;

          // Text Operations
          case 'BT':
            inText = true;
            tm = [1, 0, 0, 1, 0, 0];
            tlm = [1, 0, 0, 1, 0, 0];
            break;
          case 'ET':
            inText = false;
            break;
          case 'Tf':
            if (args.length >= 2) gs.fontSize = numArg(args.length - 1) || 12;
            break;
          case 'TL':
            if (args.length >= 1) leading = numArg(0);
            break;
          case 'Tm':
            if (args.length >= 6) {
              tm = [numArg(0), numArg(1), numArg(2), numArg(3), numArg(4), numArg(5)];
              tlm = tm.slice();
            }
            break;
          case 'Td':
            if (args.length >= 2) {
              tlm = mulMat(tlm, [1, 0, 0, 1, numArg(0), numArg(1)]);
              tm = tlm.slice();
            }
            break;
          case 'TD':
            if (args.length >= 2) {
              leading = -numArg(1);
              tlm = mulMat(tlm, [1, 0, 0, 1, numArg(0), numArg(1)]);
              tm = tlm.slice();
            }
            break;
          case 'T*':
            tlm = mulMat(tlm, [1, 0, 0, 1, 0, -leading]);
            tm = tlm.slice();
            break;
          case 'Tj':
          case '\'':
          case '"': {
            if (op === '\'' || op === '"') {
              tlm = mulMat(tlm, [1, 0, 0, 1, 0, -leading]);
              tm = tlm.slice();
            }
            const strArg = args.find((a) => a.t === 'str');
            if (inText && strArg && strArg.v.length > 0) recordTextPaint(strArg.v.length, strArg.v);
            break;
          }
          case 'TJ': {
            const arrArg = args.find((a) => a.t === 'arr');
            if (inText && arrArg) {
              let chars = 0;
              let joined = '';
              for (const it of arrArg.v) if (it.t === 'str') { chars += it.v.length; joined += it.v; }
              if (chars > 0) recordTextPaint(chars, joined);
            }
            break;
          }

          // Shading (Gradients)
          case 'sh':
            if (args.length >= 1 && resSH && isDict(resSH)) {
              const shName = args[args.length - 1].v;
              const shObj = dictGet(ctx, resSH, shName);
              const shDict = isStream(shObj) ? shObj.dict : shObj;
              if (isDict(shDict)) {
                const cs = describeColorSpace(ctx, dictGet(ctx, shDict, 'ColorSpace'), resCS, iccCache, 0);
                registerColorSpace(cs);
                if (cs.isRgb && rgbObjects.length < 400) {
                  const bbox = pdfArrayNums(ctx, dictGet(ctx, shDict, 'BBox'));
                  let normBox = { x: 0.05, y: 0.05, w: 0.9, h: 0.9 };
                  if (bbox && bbox.length === 4) {
                    const pts = [
                      applyMat(gs.ctm, bbox[0], bbox[1]),
                      applyMat(gs.ctm, bbox[2], bbox[1]),
                      applyMat(gs.ctm, bbox[2], bbox[3]),
                      applyMat(gs.ctm, bbox[0], bbox[3])
                    ];
                    normBox = pdfPtsToNormBox(pts, crop, rot) || normBox;
                  }
                  rgbObjects.push({
                    id: 'rgb_' + (rgbObjects.length + 1),
                    page: pageNum,
                    kind: 'shading',
                    kindLabel: 'Gradient RGB',
                    detail: `${shName} · ${cs.label}`,
                    hex: '#FF3B7F',
                    wMm: normBox.w * pageInfo.cropVis.wMm,
                    hMm: normBox.h * pageInfo.cropVis.hMm,
                    normBox
                  });
                }
              }
            }
            break;

          // XObject (Raster Images & Nested Form XObjects!)
          case 'Do':
            if (args.length >= 1 && resXO && isDict(resXO)) {
              const xName = args[args.length - 1].v;
              const rawXo = dictGetRaw(resXO, xName);
              const xoKey = rawXo && typeof rawXo.toString === 'function' ? rawXo.toString() : xName;
              const xo = deref(ctx, rawXo);
              if (isStream(xo)) {
                const sub = pdfNameStr(dictGet(ctx, xo.dict, 'Subtype'));
                if (sub === 'Image') {
                  const isImageMask = pdfBool(dictGet(ctx, xo.dict, 'ImageMask'));
                  const pxW = pdfNum(dictGet(ctx, xo.dict, 'Width'), 0);
                  const pxH = pdfNum(dictGet(ctx, xo.dict, 'Height'), 0);
                  const bpc = pdfNum(dictGet(ctx, xo.dict, 'BitsPerComponent'), isImageMask ? 1 : 8);
                  const hasAlpha = !!dictGetRaw(xo.dict, 'SMask');
                  if (hasAlpha) transparencyPages.add(pageNum);

                  const csInfo = isImageMask
                    ? gs.fillCS
                    : describeColorSpace(ctx, dictGet(ctx, xo.dict, 'ColorSpace'), resCS, iccCache, 0);
                  registerColorSpace(csInfo);
                  if (csInfo.spotNames) for (const sn of csInfo.spotNames) registerSpot(sn, pageNum);

                  const placedPtW = Math.hypot(gs.ctm[0], gs.ctm[1]);
                  const placedPtH = Math.hypot(gs.ctm[2], gs.ctm[3]);
                  const p0 = applyMat(gs.ctm, 0, 0), p1 = applyMat(gs.ctm, 1, 0), p2 = applyMat(gs.ctm, 1, 1), p3 = applyMat(gs.ctm, 0, 1);
                  const normBox = pdfPtsToNormBox([p0, p1, p2, p3], crop, rot);

                  if (pxW > 0 && pxH > 0 && placedPtW > 0.5 && placedPtH > 0.5) {
                    const effDpiX = Math.round(pxW / (placedPtW / 72));
                    const effDpiY = Math.round(pxH / (placedPtH / 72));
                    const minDpi = Math.min(effDpiX, effDpiY);
                    const imgEntry = {
                      id: 'img_' + (images.length + 1),
                      page: pageNum,
                      name: xName,
                      pxW, pxH, bpc,
                      filter: readImageFilterName(xo.dict),
                      colorSpace: csInfo.label,
                      kind: csInfo.kind,
                      profile: csInfo.profile || '',
                      isRgb: !!csInfo.isRgb,
                      isMask: isImageMask,
                      hasAlpha,
                      placedMmW: placedPtW * PT_TO_MM,
                      placedMmH: placedPtH * PT_TO_MM,
                      effDpiX, effDpiY, minDpi,
                      dpiStatus: minDpi < 150 ? 'crit' : (minDpi < 300 ? 'warn' : 'ok'),
                      normBox
                    };
                    images.push(imgEntry);

                    if (csInfo.isRgb && normBox && rgbObjects.length < 400) {
                      rgbObjects.push({
                        id: 'rgb_' + (rgbObjects.length + 1),
                        page: pageNum,
                        kind: 'image',
                        kindLabel: 'Εικόνα RGB',
                        detail: `${xName} · ${pxW}×${pxH} px · ${minDpi} DPI · ${csInfo.label}`,
                        hex: '#F92672',
                        wMm: imgEntry.placedMmW,
                        hMm: imgEntry.placedMmH,
                        normBox
                      });
                    }
                  }
                } else if (sub === 'Form' && !formStack.has(xoKey)) {
                  const subBytes = decodeStreamBytes(xo);
                  if (subBytes && subBytes.length) {
                    const fMat = pdfArrayNums(ctx, dictGet(ctx, xo.dict, 'Matrix')) || [1, 0, 0, 1, 0, 0];
                    const subRes = dictGet(ctx, xo.dict, 'Resources') || resDict;
                    const childState = Object.assign({}, gs, { ctm: mulMat(gs.ctm, fMat) });
                    formStack.add(xoKey);
                    interpretStream(subBytes, subRes, pageInfo, childState, formDepth + 1, formStack);
                    formStack.delete(xoKey);
                  }
                }
              }
            }
            break;
        }
        args = [];
      }
    };

    const visitedForms = new Set();
    for (let i = 0; i < pages.length; i++) {
      const node = pages[i].node;
      const pInfo = quick.pages[i];
      const pageNum = i + 1;

      const grp = dictGet(ctx, node, 'Group');
      if (isDict(grp) && pdfNameStr(dictGet(ctx, grp, 'S')) === 'Transparency') {
        transparencyPages.add(pageNum);
      }

      const resDict = dictGet(ctx, node, 'Resources');
      if (isDict(resDict)) auditResourceDict(resDict, pageNum, visitedForms, 0);

      const contentBytes = getPageContentBytes(ctx, node);
      if (contentBytes && contentBytes.length) {
        interpretStream(contentBytes, resDict, pInfo, null, 0, new Set());
      }

      if (typeof onProgress === 'function') onProgress(pageNum, pages.length);
      // Yield every 2 pages so large catalogs never freeze the UI!
      if ((i + 1) % 2 === 0 && i + 1 < pages.length) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    const fonts = Array.from(fontsMap.values()).map((f) => ({
      name: f.name,
      subtype: f.subtype,
      embedded: f.embedded,
      subset: f.subset,
      pages: Array.from(f.pages).sort((a, b) => a - b)
    }));
    const unembeddedFonts = fonts.filter((f) => !f.embedded);

    const spots = Array.from(spotsMap.values()).map((s) => ({
      name: s.name,
      pages: Array.from(s.pages).sort((a, b) => a - b),
      isDieLine: s.isDieLine,
      isRegistration: s.isRegistration,
      count: s.count
    }));

    const colorSpaces = Array.from(colorSpacesMap.values());
    const hasCmyk = colorSpaces.some((c) => c.kind === 'cmyk') || quick.outputIntents.some((o) => o.iccSpace === 'CMYK' || /cmyk|fogra|coated|swop|uncoated|gracol/i.test(o.display));
    const hasRgb = rgbObjects.length > 0;
    const hasGray = colorSpaces.some((c) => c.kind === 'gray');
    const lowDpiCrit = images.filter((im) => im.dpiStatus === 'crit');
    const lowDpiWarn = images.filter((im) => im.dpiStatus === 'warn');
    const lowDpiAll = images.filter((im) => im.minDpi < 300);

    const pagesMissingBleed = quick.pages.filter((p) => !p.hasTrim || p.bleedMm.min < 2.5);

    // Build structured Preflight Checks list (Acrobat Preflight / PitStop style!)
    const checks = [];
    if (hasRgb) {
      checks.push({
        id: 'rgb',
        severity: 'error',
        title: `Βρέθηκαν ${rgbObjects.length} αντικείμενα RGB`,
        desc: 'Τα RGB στοιχεία μετατρέπονται απρόβλεπτα στο RIP του τυπογραφείου. Πάτα "Επισήμανση RGB" για να τα δεις πάνω στη σελίδα.',
        count: rgbObjects.length
      });
    } else {
      checks.push({
        id: 'rgb',
        severity: 'ok',
        title: 'Κανένα RGB αντικείμενο (Καθαρό για εκτύπωση)',
        desc: hasCmyk ? 'Όλα τα στοιχεία είναι CMYK / Grayscale / Spot.' : 'Καθαρή κλίμακα γκρι / Spot χωρίς RGB.',
        count: 0
      });
    }

    if (lowDpiCrit.length > 0) {
      checks.push({
        id: 'dpi',
        severity: 'error',
        title: `${lowDpiCrit.length} εικόνες < 150 DPI (${lowDpiAll.length} συνολικά < 300 DPI)`,
        desc: 'Χαμηλή πραγματική ανάλυση εκτύπωσης — πιθανό πιξέλιασμα.',
        count: lowDpiAll.length
      });
    } else if (lowDpiWarn.length > 0) {
      checks.push({
        id: 'dpi',
        severity: 'warn',
        title: `${lowDpiWarn.length} εικόνες μεταξύ 150–299 DPI`,
        desc: 'Για offset/συσκευασία προτείνεται ≥ 300 DPI στην τελική διάσταση.',
        count: lowDpiWarn.length
      });
    } else {
      checks.push({
        id: 'dpi',
        severity: 'ok',
        title: images.length ? `Όλες οι ${images.length} εικόνες ≥ 300 DPI` : '100% Vector (0 raster εικόνες)',
        desc: images.length ? 'Ιδανική ανάλυση για επαγγελματική εκτύπωση.' : 'Όλα τα γραφικά είναι διανυσματικά.',
        count: 0
      });
    }

    if (unembeddedFonts.length > 0) {
      checks.push({
        id: 'fonts',
        severity: 'error',
        title: `${unembeddedFonts.length} μη ενσωματωμένες γραμματοσειρές`,
        desc: unembeddedFonts.map((f) => f.name).join(', '),
        count: unembeddedFonts.length
      });
    } else {
      checks.push({
        id: 'fonts',
        severity: 'ok',
        title: fonts.length ? `Όλες οι ${fonts.length} γραμματοσειρές ενσωματωμένες` : 'Κείμενο σε καμπύλες (Outlines / 0 fonts)',
        desc: fonts.length ? 'Ασφαλές για άνοιγμα σε οποιοδήποτε τυπογραφείο.' : 'Μηδενικός κίνδυνος αντικατάστασης γραμματοσειρών.',
        count: 0
      });
    }

    if (pagesMissingBleed.length > 0) {
      const noTrimCount = quick.pages.filter((p) => !p.hasTrim).length;
      checks.push({
        id: 'bleed',
        severity: 'warn',
        title: noTrimCount === quick.pageCount ? 'Χωρίς ορισμένο TrimBox / BleedBox' : `${pagesMissingBleed.length}/${quick.pageCount} σελίδες με Bleed < 3 mm`,
        desc: 'Για κοπή χωρίς λευκά περιθώρια προτείνεται TrimBox + 3 mm Bleed.',
        count: pagesMissingBleed.length
      });
    } else {
      checks.push({
        id: 'bleed',
        severity: 'ok',
        title: 'TrimBox & Bleed ≥ 3 mm σε όλες τις σελίδες',
        desc: 'Σωστά ξακρίσματα προεκτύπωσης.',
        count: 0
      });
    }

    if (whiteOverprints.length > 0) {
      checks.push({
        id: 'whiteOverprint',
        severity: 'error',
        title: `ΠΡΟΣΟΧΗ: ${whiteOverprints.length} λευκά αντικείμενα με Overprint!`,
        desc: 'Το λευκό (0/0/0/0) με Overprint εξαφανίζεται κατά την εκτύπωση!',
        count: whiteOverprints.length
      });
    }

    if (richBlackTexts.length > 0) {
      checks.push({
        id: 'richBlack',
        severity: 'warn',
        title: `${richBlackTexts.length} μικρά κείμενα (<12 pt) σε τετραχρωμία (Rich Black)`,
        desc: 'Προτείνεται 100% K (0/0/0/100) για καθαρή σύμπτωση στο ψιλό κείμενο.',
        count: richBlackTexts.length
      });
    }

    if (highTacObjects.length > 0) {
      checks.push({
        id: 'tac',
        severity: 'warn',
        title: `${highTacObjects.length} στοιχεία με κάλυψη μελανιού TAC > 300%`,
        desc: 'Υπερβολικό μελάνι μπορεί να προκαλέσει μουτζούρωμα (set-off).',
        count: highTacObjects.length
      });
    }

    if (hairlines.length > 0) {
      checks.push({
        id: 'hairlines',
        severity: 'warn',
        title: `${hairlines.length} πολύ λεπτές γραμμές (< 0.25 pt)`,
        desc: 'Γραμμές κάτω από 0.25 pt μπορεί να χαθούν στην πλάκα εκτύπωσης.',
        count: hairlines.length
      });
    }

    if (overprintPages.size > 0) {
      checks.push({
        id: 'overprint',
        severity: 'info',
        title: `Ενεργό Overprint σε ${overprintPages.size} σελ.`,
        desc: `Σελίδες: ${Array.from(overprintPages).sort((a, b) => a - b).join(', ')}`,
        count: overprintPages.size
      });
    }

    if (transparencyPages.size > 0) {
      checks.push({
        id: 'transparency',
        severity: 'info',
        title: `Ζωντανή διαφάνεια / Blend modes σε ${transparencyPages.size} σελ.`,
        desc: 'Επιτρεπτό σε PDF/X-4. Για PDF/X-1a απαιτείται flattening.',
        count: transparencyPages.size
      });
    }

    const errorCount = checks.filter((c) => c.severity === 'error').length;
    const warnCount = checks.filter((c) => c.severity === 'warn').length;
    const verdict = errorCount > 0 ? 'error' : (warnCount > 0 ? 'warn' : 'ok');

    // Release temporary internal PDFDocument reference so GC reclaims memory immediately!
    const cleanQuick = Object.assign({}, quick);
    delete cleanQuick._pdfDoc;
    delete cleanQuick._iccCache;
    if (quickReport) {
      delete quickReport._pdfDoc;
      delete quickReport._iccCache;
    }

    return Object.assign(cleanQuick, {
      scanned: true,
      verdict,
      errorCount,
      warnCount,
      colorModeSummary: hasCmyk && hasRgb ? 'CMYK + RGB'
        : (hasRgb ? 'RGB' : (hasCmyk ? (spots.length ? 'CMYK + Spot' : 'CMYK') : (spots.length ? 'Spot / Gray' : (hasGray ? 'Grayscale' : 'Vector')))),
      hasCmyk,
      hasRgb,
      colorSpaces,
      spots,
      images,
      lowDpiAll,
      rgbObjects,
      fonts,
      unembeddedFonts,
      hairlines,
      richBlackTexts,
      highTacObjects,
      whiteOverprints,
      overprintPages: Array.from(overprintPages).sort((a, b) => a - b),
      transparencyPages: Array.from(transparencyPages).sort((a, b) => a - b),
      checks
    });
  }

  // Generate plain-text Prepress Preflight Report for Clipboard / NillyNote Pro
  function formatReportText(report, fileName, fileBytes) {
    if (!report) return '';
    const lines = [
      '=== NillyDoc Pro — Prepress Preflight Report ===',
      `Αρχείο: ${fileName || 'document.pdf'}  |  PDF ${report.pdfVersion}${report.pdfx ? ' · ' + report.pdfx : ''}`,
      `Σελίδες: ${report.pageCount}  |  Μέγεθος: ${fileBytes ? (fileBytes / 1024).toFixed(1) + ' KB' : '—'}`,
      `Χρωματικός χώρος: ${report.colorModeSummary || '—'}`,
      `Output Intent / ICC: ${report.outputIntents && report.outputIntents.length ? report.outputIntents.map((o) => o.display).join(', ') : 'Δεν έχει οριστεί'}`,
      ''
    ];
    lines.push('--- Διαστάσεις Σελίδων (Trim / Media / Bleed) ---');
    for (const p of report.pages) {
      const bStr = p.bleedMm.max > 0.05 ? ` · Bleed ${p.bleedMm.min.toFixed(1)} mm` : ' · Χωρίς Bleed';
      lines.push(`Σελ. ${p.pageNum}: Trim ${p.trimVis.wMm.toFixed(1)} × ${p.trimVis.hMm.toFixed(1)} mm (Media ${p.mediaVis.wMm.toFixed(1)} × ${p.mediaVis.hMm.toFixed(1)} mm${bStr})`);
    }
    if (report.totalSummary) {
      lines.push(`Συνολικό εμβαδόν εκτύπωσης: ${report.totalSummary.totalAreaCm2.toFixed(1)} cm²`);
    }
    if (report.spots && report.spots.length) {
      lines.push('', '--- Spot / Pantone / Κοπτικά Μελάνια ---');
      for (const s of report.spots) lines.push(`• ${s.name} (Σελ. ${s.pages.join(', ')})`);
    }
    if (report.rgbObjects && report.rgbObjects.length) {
      lines.push('', `--- ΕΝΤΟΠΙΣΜΕΝΑ RGB ΑΝΤΙΚΕΙΜΕΝΑ (${report.rgbObjects.length}) ---`);
      for (const r of report.rgbObjects.slice(0, 40)) {
        lines.push(`• Σελ. ${r.page} | ${r.kindLabel} | ${r.detail} | ${r.wMm.toFixed(1)}×${r.hMm.toFixed(1)} mm`);
      }
    }
    if (report.images && report.images.length) {
      lines.push('', `--- Εικόνες & Effective DPI (${report.images.length}) ---`);
      for (const im of report.images) {
        const flag = im.dpiStatus === 'crit' ? ' [ΧΑΜΗΛΟ!]' : (im.dpiStatus === 'warn' ? ' [ΠΡΟΣΟΧΗ]' : ' [OK]');
        lines.push(`• Σελ. ${im.page} | ${im.name}: ${im.effDpiX}×${im.effDpiY} DPI${flag} | ${im.pxW}×${im.pxH} px | ${im.placedMmW.toFixed(1)}×${im.placedMmH.toFixed(1)} mm | ${im.colorSpace}`);
      }
    }
    if (report.fonts && report.fonts.length) {
      lines.push('', `--- Γραμματοσειρές (${report.fonts.length}) ---`);
      for (const f of report.fonts) {
        lines.push(`• ${f.name} (${f.subtype}) — ${f.embedded ? (f.subset ? 'Embedded Subset' : 'Embedded') : 'ΜΗ ΕΝΣΩΜΑΤΩΜΕΝΗ!'}`);
      }
    }
    lines.push('', 'created by Nilly graphics (Sotiris Christos) — https://nillygraphics.com/');
    return lines.join('\r\n');
  }

  global.NillyPrepress = {
    PT_TO_MM,
    MM_TO_PT,
    ptToUnit,
    unitToPt,
    fmtUnit,
    rgbToHex,
    rgbToApproxCmyk,
    hexToApproxCmyk,
    cmykToCssRgb,
    parseIccProfile,
    analyzeQuick,
    analyzeDeep,
    formatReportText
  };
})(window);
