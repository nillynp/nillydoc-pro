/* ============================================================================
 * NillyDoc Pro v2.0 — Native PDF Object-Level Content Stream Editor Engine
 * created by Nilly graphics (Sotiris Christos) — https://nillygraphics.com/
 *
 * 100% Client-Side, Zero External Dependencies (operates directly on raw PDF
 * content streams & Form XObjects via bundled pdf-lib):
 *  - Extracts native PDF Text blocks (BT..ET) with exact byte ranges & colors
 *  - Extracts native PDF Images (Do XObjects + circular/shape clip groups)
 *  - Extracts native PDF Vector Paths (m/l/c/v/y/h/re) with editable anchor
 *    points & Bezier control handles!
 *  - Mutates real PDF streams losslessly (suppresses original text/objects
 *    with ZERO white cover boxes, transforms images natively at full DPI,
 *    and rewrites edited vector paths natively as PDF vector operators!)
 * ============================================================================ */

(function (global) {
  'use strict';

  const PP = global.NillyPrepress;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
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

  function invertMat(m) {
    const det = m[0] * m[3] - m[1] * m[2];
    if (Math.abs(det) < 1e-12) return [1, 0, 0, 1, 0, 0];
    const id = 1 / det;
    return [
      m[3] * id,
      -m[1] * id,
      -m[2] * id,
      m[0] * id,
      (m[2] * m[5] - m[3] * m[4]) * id,
      (m[1] * m[4] - m[0] * m[5]) * id
    ];
  }

  function fmtPdfNum(n) {
    if (!Number.isFinite(n)) return '0';
    if (Math.abs(n) < 1e-5) return '0';
    return Number(n.toFixed(4)).toString();
  }

  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map((c) => clamp(Math.round(c), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  function hexToRgb01(hex) {
    const clean = String(hex || '#000000').replace('#', '');
    if (clean.length !== 6) return [0, 0, 0];
    return [
      (parseInt(clean.slice(0, 2), 16) || 0) / 255,
      (parseInt(clean.slice(2, 4), 16) || 0) / 255,
      (parseInt(clean.slice(4, 6), 16) || 0) / 255
    ];
  }

  function cmykToHex(c, m, y, k) {
    const r = Math.round(255 * (1 - clamp(c, 0, 1)) * (1 - clamp(k, 0, 1)));
    const g = Math.round(255 * (1 - clamp(m, 0, 1)) * (1 - clamp(k, 0, 1)));
    const b = Math.round(255 * (1 - clamp(y, 0, 1)) * (1 - clamp(k, 0, 1)));
    return rgbToHex(r, g, b);
  }

  function colorStateToHex(csKind, vals) {
    if (!vals || !vals.length) return '#000000';
    if (csKind === 'rgb' && vals.length >= 3) {
      return rgbToHex(vals[0] * 255, vals[1] * 255, vals[2] * 255);
    }
    if (csKind === 'cmyk' && vals.length >= 4) {
      return cmykToHex(vals[0], vals[1], vals[2], vals[3]);
    }
    if (csKind === 'gray' && vals.length >= 1) {
      const g = vals[0] * 255;
      return rgbToHex(g, g, g);
    }
    if (vals.length >= 4) return cmykToHex(vals[0], vals[1], vals[2], vals[3]);
    if (vals.length === 3) return rgbToHex(vals[0] * 255, vals[1] * 255, vals[2] * 255);
    const g = vals[0] * 255;
    return rgbToHex(g, g, g);
  }

  // Coordinate conversions between PDF User Space and Visual Normalized [0..1]
  function pdfPtToNorm(px, py, crop, rot) {
    const cw = crop.w || 1;
    const ch = crop.h || 1;
    const u = (px - crop.x0) / cw;
    const v = (crop.y1 - py) / ch;
    const r = ((rot % 360) + 360) % 360;
    if (r === 90) return { x: 1 - v, y: u };
    if (r === 180) return { x: 1 - u, y: 1 - v };
    if (r === 270) return { x: v, y: 1 - u };
    return { x: u, y: v };
  }

  function normToPdfPt(nx, ny, crop, rot) {
    const r = ((rot % 360) + 360) % 360;
    let u = nx, v = ny;
    if (r === 90) { u = ny; v = 1 - nx; }
    else if (r === 180) { u = 1 - nx; v = 1 - ny; }
    else if (r === 270) { u = 1 - ny; v = nx; }
    return [crop.x0 + u * (crop.w || 1), crop.y1 - v * (crop.h || 1)];
  }

  function ptsToNormBox(pdfPts, crop, rot) {
    if (!pdfPts || !pdfPts.length) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < pdfPts.length; i++) {
      const n = pdfPtToNorm(pdfPts[i][0], pdfPts[i][1], crop, rot);
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x > maxX) maxX = n.x;
      if (n.y > maxY) maxY = n.y;
    }
    if (!Number.isFinite(minX)) return null;
    return {
      x: minX,
      y: minY,
      w: Math.max(0.001, maxX - minX),
      h: Math.max(0.001, maxY - minY)
    };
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
    try { return deref(ctx, dict.get(global.PDFLib.PDFName.of(key))); } catch (_) { return null; }
  }

  function dictGetRaw(dict, key) {
    if (!dict || typeof dict.get !== 'function') return null;
    try { return dict.get(global.PDFLib.PDFName.of(key)); } catch (_) { return null; }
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

  function pdfNameStr(obj) {
    if (!obj) return '';
    if (typeof obj.decodeText === 'function') {
      try { return String(obj.decodeText()).replace(/^\//, ''); } catch (_) {}
    }
    if (typeof obj.asString === 'function') {
      try { return String(obj.asString()).replace(/^\//, '').replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))); } catch (_) {}
    }
    return String(obj).replace(/^\//, '');
  }

  function pdfNum(obj, fb) {
    if (!obj) return fb || 0;
    if (typeof obj.asNumber === 'function') return obj.asNumber();
    const n = Number(obj);
    return Number.isFinite(n) ? n : (fb || 0);
  }

  function pdfArrayNums(ctx, obj) {
    const arr = deref(ctx, obj);
    if (!arr || typeof arr.size !== 'function') return null;
    const out = [];
    for (let i = 0; i < arr.size(); i++) out.push(pdfNum(deref(ctx, arr.get(i)), 0));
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

  function getPageCropAndRot(ctx, page, extraRot) {
    const node = page.node;
    const mediaArr = pdfArrayNums(ctx, dictGet(ctx, node, 'MediaBox')) || [0, 0, page.getWidth(), page.getHeight()];
    const cropArr = pdfArrayNums(ctx, dictGet(ctx, node, 'CropBox')) || mediaArr;
    const x0 = Math.min(cropArr[0], cropArr[2]), y0 = Math.min(cropArr[1], cropArr[3]);
    const x1 = Math.max(cropArr[0], cropArr[2]), y1 = Math.max(cropArr[1], cropArr[3]);
    const pageRot = pdfNum(dictGet(ctx, node, 'Rotate'), 0);
    const totalRot = (((pageRot + (extraRot || 0)) % 360) + 360) % 360;
    return { crop: { x0, y0, x1, y1, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) }, pageRot, totalRot };
  }

  function getPageContentStreamEntries(ctx, pageNode, pageIdx) {
    const rawContents = dictGetRaw(pageNode, 'Contents');
    const contents = deref(ctx, rawContents);
    const entries = [];
    if (!contents) return entries;
    if (isStream(contents)) {
      const b = decodeStreamBytes(contents);
      if (b && b.length) {
        const refKey = rawContents && typeof rawContents.toString === 'function' ? rawContents.toString() : `page:${pageIdx}:0`;
        entries.push({ streamKey: `p${pageIdx}:s0:${refKey}`, streamObj: contents, ref: rawContents, bytes: b, isPageContent: true, pageIdx, contentIndex: 0 });
      }
    } else if (isArray(contents)) {
      for (let i = 0; i < contents.size(); i++) {
        const rawItem = contents.get(i);
        const st = deref(ctx, rawItem);
        const b = decodeStreamBytes(st);
        if (b && b.length) {
          const refKey = rawItem && typeof rawItem.toString === 'function' ? rawItem.toString() : `page:${pageIdx}:${i}`;
          entries.push({ streamKey: `p${pageIdx}:s${i}:${refKey}`, streamObj: st, ref: rawItem, bytes: b, isPageContent: true, pageIdx, contentIndex: i });
        }
      }
    }
    return entries;
  }

  // ==========================================================================
  // BYTE-EXACT ISO 32000-1 CONTENT STREAM LEXER
  // Every token records exact byte offsets { t, v, start, end }!
  // ==========================================================================
  function isWs(c) {
    return c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
  }
  function isDelim(c) {
    return c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
  }

  function tokenizeExact(bytes) {
    const tokens = [];
    const len = bytes.length;
    let i = 0;
    const MAX_TOKENS = 2500000;

    while (i < len && tokens.length < MAX_TOKENS) {
      let c = bytes[i];
      if (isWs(c)) { i++; continue; }
      if (c === 37) { // Comment
        while (i < len && bytes[i] !== 10 && bytes[i] !== 13) i++;
        continue;
      }
      const start = i;
      // Literal string (...)
      if (c === 40) {
        i++;
        let depth = 1;
        let str = '';
        while (i < len && depth > 0) {
          c = bytes[i++];
          if (c === 92) {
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
          } else if (str.length < 240) {
            str += String.fromCharCode(c);
          }
        }
        tokens.push({ t: 'str', v: str, start, end: i });
        continue;
      }
      // Dict << >> or Hex string <...>
      if (c === 60) {
        if (i + 1 < len && bytes[i + 1] === 60) {
          tokens.push({ t: 'delim', v: '<<', start, end: i + 2 });
          i += 2;
          continue;
        }
        i++;
        let hexLen = 0;
        let hexChars = '';
        while (i < len && bytes[i] !== 62) {
          if (!isWs(bytes[i])) {
            hexLen++;
            if (hexChars.length < 80) hexChars += String.fromCharCode(bytes[i]);
          }
          i++;
        }
        if (i < len) i++;
        tokens.push({ t: 'str', v: 'x'.repeat(Math.min(80, Math.ceil(hexLen / 2))), hex: hexChars, start, end: i });
        continue;
      }
      if (c === 62 && i + 1 < len && bytes[i + 1] === 62) {
        tokens.push({ t: 'delim', v: '>>', start, end: i + 2 });
        i += 2;
        continue;
      }
      if (c === 91 || c === 93) {
        tokens.push({ t: 'delim', v: String.fromCharCode(c), start, end: i + 1 });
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
        tokens.push({ t: 'name', v: name, start, end: i });
        continue;
      }
      // Number or Operator
      let word = '';
      while (i < len && !isWs(bytes[i]) && !isDelim(bytes[i])) {
        word += String.fromCharCode(bytes[i++]);
      }
      if (!word) { i++; continue; }

      if (word === 'BI') {
        while (i < len) {
          while (i < len && isWs(bytes[i])) i++;
          if (i >= len) break;
          if (bytes[i] === 73 && i + 1 < len && bytes[i + 1] === 68 && (i + 2 >= len || isWs(bytes[i + 2]))) {
            i += 3;
            while (i + 2 < len) {
              if (isWs(bytes[i]) && bytes[i + 1] === 69 && bytes[i + 2] === 73 && (i + 3 >= len || isWs(bytes[i + 3]) || isDelim(bytes[i + 3]))) {
                i += 3;
                break;
              }
              i++;
            }
            break;
          }
          i++;
        }
        tokens.push({ t: 'inlineImg', v: null, start, end: i });
        continue;
      }

      const first = word.charCodeAt(0);
      if ((first >= 48 && first <= 57) || first === 43 || first === 45 || first === 46) {
        const num = parseFloat(word);
        if (Number.isFinite(num)) {
          tokens.push({ t: 'num', v: num, start, end: i });
          continue;
        }
      }
      tokens.push({ t: 'op', v: word, start, end: i });
    }
    return tokens;
  }

  // ==========================================================================
  // STREAM OBJECT EXTRACTOR (TEXT OPS, IMAGES + CLIP GROUPS, VECTOR PATHS!)
  // ==========================================================================
  function extractFontMetaMap(ctx, resDict) {
    const map = new Map();
    if (!isDict(resDict)) return map;
    const fDict = dictGet(ctx, resDict, 'Font');
    if (!isDict(fDict)) return map;
    for (const [kObj, rawVal] of fDict.entries()) {
      const key = pdfNameStr(kObj);
      const f = deref(ctx, rawVal);
      if (!isDict(f)) continue;
      const base = pdfNameStr(dictGet(ctx, f, 'BaseFont')) || key;
      const clean = base.replace(/^[A-Z]{6}\+/, '');
      const bold = /bold|semi|heavy|black|demi|med|600|700|800/i.test(clean);
      const italic = /italic|oblique|slant/i.test(clean);
      const family = /times|georgia|serif|garamond|cambria|palatino|minion/i.test(clean)
        ? 'serif'
        : (/courier|mono|consolas|code|fira/i.test(clean) ? 'mono' : 'sans');
      map.set(key, { name: clean, bold, italic, family });
    }
    return map;
  }

  async function scanPageObjects(pdfBytes, pageIdx, extraRot, pdfJsTextContent, pdfJsViewport) {
    const empty = { pageIdx, texts: [], images: [], paths: [], textOps: [], crop: null, totalRot: 0 };
    if (!pdfBytes || !global.PDFLib) return empty;
    try {
      const pdfDoc = await global.PDFLib.PDFDocument.load(pdfBytes, { ignoreEncryption: true });
      const ctx = pdfDoc.context;
      const pages = pdfDoc.getPages();
      if (pageIdx < 0 || pageIdx >= pages.length) return empty;
      const page = pages[pageIdx];
      const { crop, totalRot } = getPageCropAndRot(ctx, page, extraRot);
      const pageRes = dictGet(ctx, page.node, 'Resources');
      const contentEntries = getPageContentStreamEntries(ctx, page.node, pageIdx);

      const textOps = [];
      const images = [];
      const paths = [];
      let opCounter = 0;

      const walkStream = (streamKey, bytes, resDict, parentCtm, formDepth, formStack, parentClipDepth) => {
        if (!bytes || !bytes.length || formDepth > 8) return;
        const tokens = tokenizeExact(bytes);
        const fontMap = extractFontMetaMap(ctx, resDict);
        const xoDict = isDict(resDict) ? dictGet(ctx, resDict, 'XObject') : null;

        let gs = {
          ctm: parentCtm ? parentCtm.slice() : [1, 0, 0, 1, 0, 0],
          fillKind: 'gray',
          strokeKind: 'gray',
          fillVal: [0],
          strokeVal: [0],
          lineWidth: 1,
          fontKey: '',
          fontSize: 12,
          charSpace: 0,
          horizScale: 100
        };
        const stack = [];
        // Track q/Q scopes to detect clipped image groups (e.g. circular portrait photo: q ... W n ... /ImX Do Q)
        const qStack = [];

        let args = [];
        let inArray = false;
        let arrStart = 0;
        let curArr = [];
        let inText = false;
        let tm = [1, 0, 0, 1, 0, 0];
        let tlm = [1, 0, 0, 1, 0, 0];
        let leading = 0;

        // Current path accumulator (in local user space of this stream, with exact byte start!)
        let curSub = [];
        let pathStartByte = -1;
        let curPt = [0, 0];
        let subStartPt = [0, 0];
        let pathClosed = false;

        const clearPath = () => {
          curSub = [];
          pathStartByte = -1;
          pathClosed = false;
        };

        const markPathStart = (bytePos) => {
          if (pathStartByte < 0) pathStartByte = bytePos;
        };

        for (let ti = 0; ti < tokens.length; ti++) {
          const tok = tokens[ti];
          if (tok.t === 'delim') {
            if (tok.v === '[') { inArray = true; arrStart = tok.start; curArr = []; }
            else if (tok.v === ']') { inArray = false; args.push({ t: 'arr', v: curArr, start: arrStart, end: tok.end }); curArr = []; }
            else if (tok.v === '<<') {
              let d = 1;
              while (ti + 1 < tokens.length && d > 0) {
                ti++;
                if (tokens[ti].t === 'delim' && tokens[ti].v === '<<') d++;
                else if (tokens[ti].t === 'delim' && tokens[ti].v === '>>') d--;
              }
            }
            continue;
          }
          if (tok.t !== 'op') {
            if (inArray) curArr.push(tok);
            else args.push(tok);
            continue;
          }

          const op = tok.v;
          const argNums = () => args.filter((a) => a.t === 'num').map((a) => a.v);
          const stmtStart = args.length ? args[0].start : tok.start;
          const stmtEnd = tok.end;

          // Graphics state stack
          if (op === 'q') {
            stack.push({
              ctm: gs.ctm.slice(), fillKind: gs.fillKind, strokeKind: gs.strokeKind,
              fillVal: gs.fillVal.slice(), strokeVal: gs.strokeVal.slice(),
              lineWidth: gs.lineWidth, fontKey: gs.fontKey, fontSize: gs.fontSize,
              charSpace: gs.charSpace, horizScale: gs.horizScale
            });
            qStack.push({ qStart: tok.start, qCtm: gs.ctm.slice(), hasClip: false, imageIdxList: [], otherPaintCount: 0, formDepth });
          } else if (op === 'Q') {
            if (stack.length) gs = stack.pop();
            if (qStack.length) {
              const scope = qStack.pop();
              // If this q..Q block contained ONLY a single image + clip path (e.g. round avatar),
              // attach the whole q..Q byte range as the image's clipGroup so moving/resizing moves BOTH photo & circle mask!
              if (scope.imageIdxList.length === 1 && scope.otherPaintCount === 0 && scope.hasClip) {
                const imgObj = images[scope.imageIdxList[0]];
                if (imgObj && !imgObj.clipGroup) {
                  imgObj.clipGroup = { start: scope.qStart, end: tok.end, preCtm: scope.qCtm };
                }
              }
              if (qStack.length) {
                const parentScope = qStack[qStack.length - 1];
                if (scope.imageIdxList.length === 1 && scope.otherPaintCount === 0 && !scope.hasClip) {
                  // Propagate nested q <cm> /ImX Do Q up into an enclosing clipped q ... W n ... Q!
                  parentScope.imageIdxList.push(scope.imageIdxList[0]);
                } else {
                  parentScope.otherPaintCount += scope.otherPaintCount + (scope.imageIdxList.length > 0 ? 1 : 0);
                }
              }
            }
          } else if (op === 'cm') {
            const ns = argNums();
            if (ns.length >= 6) gs.ctm = mulMat(gs.ctm, ns.slice(-6));
          } else if (op === 'w') {
            const ns = argNums();
            if (ns.length >= 1) gs.lineWidth = Math.abs(ns[ns.length - 1]);
          }
          // Colors
          else if (op === 'g') { const ns = argNums(); if (ns.length >= 1) { gs.fillKind = 'gray'; gs.fillVal = [ns[ns.length - 1]]; } }
          else if (op === 'G') { const ns = argNums(); if (ns.length >= 1) { gs.strokeKind = 'gray'; gs.strokeVal = [ns[ns.length - 1]]; } }
          else if (op === 'rg') { const ns = argNums(); if (ns.length >= 3) { gs.fillKind = 'rgb'; gs.fillVal = ns.slice(-3); } }
          else if (op === 'RG') { const ns = argNums(); if (ns.length >= 3) { gs.strokeKind = 'rgb'; gs.strokeVal = ns.slice(-3); } }
          else if (op === 'k') { const ns = argNums(); if (ns.length >= 4) { gs.fillKind = 'cmyk'; gs.fillVal = ns.slice(-4); } }
          else if (op === 'K') { const ns = argNums(); if (ns.length >= 4) { gs.strokeKind = 'cmyk'; gs.strokeVal = ns.slice(-4); } }
          else if (op === 'cs') {
            const nm = args.find((a) => a.t === 'name');
            if (nm) {
              const v = nm.v.toLowerCase();
              if (v.includes('cmyk')) gs.fillKind = 'cmyk';
              else if (v.includes('rgb')) gs.fillKind = 'rgb';
              else if (v.includes('gray')) gs.fillKind = 'gray';
            }
          } else if (op === 'CS') {
            const nm = args.find((a) => a.t === 'name');
            if (nm) {
              const v = nm.v.toLowerCase();
              if (v.includes('cmyk')) gs.strokeKind = 'cmyk';
              else if (v.includes('rgb')) gs.strokeKind = 'rgb';
              else if (v.includes('gray')) gs.strokeKind = 'gray';
            }
          } else if (op === 'sc' || op === 'scn') {
            const ns = argNums();
            if (ns.length) gs.fillVal = ns;
          } else if (op === 'SC' || op === 'SCN') {
            const ns = argNums();
            if (ns.length) gs.strokeVal = ns;
          }
          // Path construction
          else if (op === 'm') {
            const ns = argNums();
            if (ns.length >= 2) {
              markPathStart(stmtStart);
              curPt = [ns[0], ns[1]];
              subStartPt = [ns[0], ns[1]];
              curSub.push({ cmd: 'M', x: ns[0], y: ns[1] });
            }
          } else if (op === 'l') {
            const ns = argNums();
            if (ns.length >= 2) {
              markPathStart(stmtStart);
              curPt = [ns[0], ns[1]];
              curSub.push({ cmd: 'L', x: ns[0], y: ns[1] });
            }
          } else if (op === 'c') {
            const ns = argNums();
            if (ns.length >= 6) {
              markPathStart(stmtStart);
              curSub.push({ cmd: 'C', c1x: ns[0], c1y: ns[1], c2x: ns[2], c2y: ns[3], x: ns[4], y: ns[5] });
              curPt = [ns[4], ns[5]];
            }
          } else if (op === 'v') {
            const ns = argNums();
            if (ns.length >= 4) {
              markPathStart(stmtStart);
              curSub.push({ cmd: 'C', c1x: curPt[0], c1y: curPt[1], c2x: ns[0], c2y: ns[1], x: ns[2], y: ns[3] });
              curPt = [ns[2], ns[3]];
            }
          } else if (op === 'y') {
            const ns = argNums();
            if (ns.length >= 4) {
              markPathStart(stmtStart);
              curSub.push({ cmd: 'C', c1x: ns[0], c1y: ns[1], c2x: ns[2], c2y: ns[3], x: ns[2], y: ns[3] });
              curPt = [ns[2], ns[3]];
            }
          } else if (op === 're') {
            const ns = argNums();
            if (ns.length >= 4) {
              markPathStart(stmtStart);
              const rx = ns[0], ry = ns[1], rw = ns[2], rh = ns[3];
              curSub.push({ cmd: 'M', x: rx, y: ry });
              curSub.push({ cmd: 'L', x: rx + rw, y: ry });
              curSub.push({ cmd: 'L', x: rx + rw, y: ry + rh });
              curSub.push({ cmd: 'L', x: rx, y: ry + rh });
              curSub.push({ cmd: 'Z' });
              curPt = [rx, ry];
              subStartPt = [rx, ry];
              pathClosed = true;
            }
          } else if (op === 'h') {
            if (curSub.length) {
              curSub.push({ cmd: 'Z' });
              curPt = [subStartPt[0], subStartPt[1]];
              pathClosed = true;
            }
          } else if (op === 'W' || op === 'W*') {
            if (qStack.length) qStack[qStack.length - 1].hasClip = true;
          } else if (op === 'n') {
            clearPath();
          } else if (op === 'f' || op === 'F' || op === 'f*' || op === 'S' || op === 's' || op === 'B' || op === 'B*' || op === 'b' || op === 'b*') {
            if (qStack.length) qStack[qStack.length - 1].otherPaintCount++;
            if (curSub.length >= 2 && curSub.length <= 16000 && pathStartByte >= 0 && paths.length < 6000) {
              const hasFill = op === 'f' || op === 'F' || op === 'f*' || op === 'B' || op === 'B*' || op === 'b' || op === 'b*';
              const hasStroke = op === 'S' || op === 's' || op === 'B' || op === 'B*' || op === 'b' || op === 'b*';
              const closed = pathClosed || op === 's' || op === 'b' || op === 'b*';
              const pdfPts = [];
              const normNodes = [];
              for (let k = 0; k < curSub.length; k++) {
                const seg = curSub[k];
                if (seg.cmd === 'Z') {
                  normNodes.push({ cmd: 'Z' });
                  continue;
                }
                const wp = applyMat(gs.ctm, seg.x, seg.y);
                pdfPts.push(wp);
                const np = pdfPtToNorm(wp[0], wp[1], crop, totalRot);
                if (seg.cmd === 'C') {
                  const wc1 = applyMat(gs.ctm, seg.c1x, seg.c1y);
                  const wc2 = applyMat(gs.ctm, seg.c2x, seg.c2y);
                  pdfPts.push(wc1, wc2);
                  const nc1 = pdfPtToNorm(wc1[0], wc1[1], crop, totalRot);
                  const nc2 = pdfPtToNorm(wc2[0], wc2[1], crop, totalRot);
                  normNodes.push({ cmd: 'C', x: np.x, y: np.y, c1x: nc1.x, c1y: nc1.y, c2x: nc2.x, c2y: nc2.y });
                } else {
                  normNodes.push({ cmd: seg.cmd, x: np.x, y: np.y });
                }
              }
              const box = ptsToNormBox(pdfPts, crop, totalRot);
              // Ignore microscopic noise (< 1pt) or full-page white paper background fills
              const isFullPageBg = box && box.w > 0.96 && box.h > 0.96 && hasFill && !hasStroke;
              if (box && (box.w > 0.0025 || box.h > 0.0025) && !isFullPageBg) {
                const ctmScale = (Math.hypot(gs.ctm[0], gs.ctm[1]) + Math.hypot(gs.ctm[2], gs.ctm[3])) / 2;
                paths.push({
                  id: `pdfp_${pageIdx}_${++opCounter}`,
                  kind: 'pdf-path',
                  pageIdx,
                  streamKey,
                  opStart: pathStartByte,
                  opEnd: stmtEnd,
                  paintOp: op,
                  ctm: gs.ctm.slice(),
                  invCtm: invertMat(gs.ctm),
                  hasFill,
                  hasStroke,
                  closed,
                  fillHex: colorStateToHex(gs.fillKind, gs.fillVal),
                  strokeHex: colorStateToHex(gs.strokeKind, gs.strokeVal),
                  lineWidthPt: Math.max(0.25, gs.lineWidth * (ctmScale || 1)),
                  x: box.x, y: box.y, w: box.w, h: box.h,
                  nodes: normNodes
                });
              }
            }
            clearPath();
          }
          // Text state & text painting
          else if (op === 'BT') {
            inText = true;
            tm = [1, 0, 0, 1, 0, 0];
            tlm = [1, 0, 0, 1, 0, 0];
          } else if (op === 'ET') {
            inText = false;
          } else if (op === 'Tf') {
            const nm = args.find((a) => a.t === 'name');
            const ns = argNums();
            if (nm) gs.fontKey = nm.v;
            if (ns.length) gs.fontSize = Math.abs(ns[ns.length - 1]) || 12;
          } else if (op === 'TL') {
            const ns = argNums();
            if (ns.length) leading = ns[ns.length - 1];
          } else if (op === 'Tc') {
            const ns = argNums();
            if (ns.length) gs.charSpace = ns[ns.length - 1];
          } else if (op === 'Tz') {
            const ns = argNums();
            if (ns.length) gs.horizScale = ns[ns.length - 1] || 100;
          } else if (op === 'Tm' && inText) {
            const ns = argNums();
            if (ns.length >= 6) { tm = ns.slice(-6); tlm = tm.slice(); }
          } else if ((op === 'Td' || op === 'TD') && inText) {
            const ns = argNums();
            if (ns.length >= 2) {
              const tx = ns[ns.length - 2], ty = ns[ns.length - 1];
              if (op === 'TD') leading = -ty;
              tlm = mulMat(tlm, [1, 0, 0, 1, tx, ty]);
              tm = tlm.slice();
            }
          } else if (op === 'T*' && inText) {
            tlm = mulMat(tlm, [1, 0, 0, 1, 0, -leading]);
            tm = tlm.slice();
          } else if ((op === 'Tj' || op === 'TJ' || op === "'" || op === '"') && inText) {
            if (qStack.length) qStack[qStack.length - 1].otherPaintCount++;
            if (op === "'" || op === '"') {
              tlm = mulMat(tlm, [1, 0, 0, 1, 0, -leading]);
              tm = tlm.slice();
            }
            let approxChars = 0;
            let rawStr = '';
            if (op === 'TJ') {
              const arrArg = args.find((a) => a.t === 'arr');
              if (arrArg && arrArg.v) {
                for (const el of arrArg.v) {
                  if (el.t === 'str') { approxChars += el.v.length; rawStr += el.v; }
                }
              }
            } else {
              const strArg = args.find((a) => a.t === 'str');
              if (strArg) { approxChars = strArg.v.length; rawStr = strArg.v; }
            }

            if (approxChars > 0) {
              const comb = mulMat(gs.ctm, tm);
              const effSizePt = Math.max(2, Math.hypot(comb[2], comb[3]) * Math.abs(gs.fontSize || 12));
              const scaleX = Math.hypot(comb[0], comb[1]) || 1;
              const estW = Math.max(effSizePt * 0.55, effSizePt * 0.52 * approxChars);
              const p0 = applyMat(comb, 0, -0.22 * gs.fontSize);
              const p1 = applyMat(comb, estW / scaleX, 0.92 * gs.fontSize);
              const p2 = applyMat(comb, 0, 0.92 * gs.fontSize);
              const p3 = applyMat(comb, estW / scaleX, -0.22 * gs.fontSize);
              const box = ptsToNormBox([p0, p1, p2, p3], crop, totalRot);
              const basePt = applyMat(comb, 0, 0);
              const baseNorm = pdfPtToNorm(basePt[0], basePt[1], crop, totalRot);
              const fMeta = fontMap.get(gs.fontKey) || { name: '', bold: false, italic: false, family: 'sans' };
              const angleRad = Math.atan2(comb[1], comb[0]);

              if (box) {
                textOps.push({
                  id: `pdft_${pageIdx}_${++opCounter}`,
                  streamKey,
                  opStart: stmtStart,
                  opEnd: stmtEnd,
                  opName: op,
                  box,
                  baseNorm,
                  fontSizePt: effSizePt,
                  colorHex: colorStateToHex(gs.fillKind, gs.fillVal),
                  bold: fMeta.bold,
                  italic: fMeta.italic,
                  family: fMeta.family,
                  fontName: fMeta.name,
                  angleRad,
                  rawStr
                });
              }
              // Advance estimated horizontal text position for consecutive Tj inside same BT..ET
              tm = mulMat(tm, [1, 0, 0, 1, estW / scaleX, 0]);
            }
          }
          // XObject (Image or nested Form XObject)
          else if (op === 'Do') {
            const nm = args.find((a) => a.t === 'name');
            if (nm && xoDict && isDict(xoDict)) {
              const rawXo = dictGetRaw(xoDict, nm.v);
              const xo = deref(ctx, rawXo);
              if (isStream(xo)) {
                const sub = pdfNameStr(dictGet(ctx, xo.dict, 'Subtype'));
                if (sub === 'Image') {
                  const p0 = applyMat(gs.ctm, 0, 0), p1 = applyMat(gs.ctm, 1, 0);
                  const p2 = applyMat(gs.ctm, 1, 1), p3 = applyMat(gs.ctm, 0, 1);
                  const box = ptsToNormBox([p0, p1, p2, p3], crop, totalRot);
                  const pxW = pdfNum(dictGet(ctx, xo.dict, 'Width'), 0);
                  const pxH = pdfNum(dictGet(ctx, xo.dict, 'Height'), 0);
                  const placedPtW = Math.hypot(gs.ctm[0], gs.ctm[1]);
                  const placedPtH = Math.hypot(gs.ctm[2], gs.ctm[3]);
                  if (box && placedPtW > 4 && placedPtH > 4 && (box.w < 0.985 || box.h < 0.985)) {
                    const imgIdx = images.length;
                    images.push({
                      id: `pdfi_${pageIdx}_${++opCounter}`,
                      kind: 'pdf-image',
                      pageIdx,
                      streamKey,
                      opStart: stmtStart,
                      opEnd: stmtEnd,
                      xoName: nm.v,
                      ctm: gs.ctm.slice(),
                      parentCtm: parentCtm ? parentCtm.slice() : [1, 0, 0, 1, 0, 0],
                      x: box.x, y: box.y, w: box.w, h: box.h,
                      pxW, pxH,
                      dpi: placedPtW > 1 ? Math.round(pxW / (placedPtW / 72)) : 0,
                      clipGroup: null
                    });
                    if (qStack.length) qStack[qStack.length - 1].imageIdxList.push(imgIdx);
                  }
                } else if (sub === 'Form') {
                  const fRefKey = rawXo && typeof rawXo.toString === 'function' ? rawXo.toString() : `form:${nm.v}:${formDepth}`;
                  if (!formStack.has(fRefKey)) {
                    const fMat = pdfArrayNums(ctx, dictGet(ctx, xo.dict, 'Matrix')) || [1, 0, 0, 1, 0, 0];
                    const nextCtm = mulMat(gs.ctm, fMat);
                    const fRes = dictGet(ctx, xo.dict, 'Resources') || resDict;
                    const fBytes = decodeStreamBytes(xo);
                    if (fBytes && fBytes.length) {
                      const nextStack = new Set(formStack);
                      nextStack.add(fRefKey);
                      walkStream(`form:${fRefKey}`, fBytes, fRes, nextCtm, formDepth + 1, nextStack, qStack.length);
                    }
                  }
                }
              }
            }
          }

          args = [];
        }
      };

      for (const entry of contentEntries) {
        walkStream(entry.streamKey, entry.bytes, pageRes, [1, 0, 0, 1, 0, 0], 0, new Set(), 0);
      }

      // Build grouped editable PDF text blocks by fusing pdf.js Unicode runs + exact stream opIds!
      const texts = buildEditableTextBlocks(pageIdx, textOps, pdfJsTextContent, pdfJsViewport, crop);

      return { pageIdx, texts, images, paths, textOps, crop, totalRot };
    } catch (err) {
      console.warn('PdfEditorEngine scan warning:', err);
      return empty;
    }
  }

  function buildEditableTextBlocks(pageIdx, textOps, pdfJsTextContent, cssVp, crop) {
    const blocks = [];
    if (!pdfJsTextContent || !pdfJsTextContent.items || !cssVp) return blocks;
    const styles = pdfJsTextContent.styles || {};
    const vpW = cssVp.width || 1, vpH = cssVp.height || 1;
    const runs = [];

    for (const it of pdfJsTextContent.items) {
      if (!it.str || !it.str.trim()) continue;
      const tx = global.pdfjsLib.Util.transform(cssVp.transform, it.transform);
      const fontH = Math.hypot(tx[2], tx[3]);
      if (fontH < 2) continue;
      const angle = Math.atan2(tx[1], tx[0]);
      const cosA = Math.cos(angle), sinA = Math.sin(angle);
      const targetW = (it.width || 0) * cssVp.scale;
      const estW = targetW > 1 ? targetW : (fontH * it.str.length * 0.55);
      let leftPx = tx[4];
      let topPx = tx[5] - fontH * 0.88;
      let boxW = estW;
      let boxH = fontH;
      if (Math.abs(angle) > 0.05) {
        // Compute exact axis-aligned screen bbox for rotated text runs!
        const bx = tx[4], by = tx[5];
        const ux = cosA * estW, uy = sinA * estW;
        const vx = sinA * fontH * 0.9, vy = -cosA * fontH * 0.9;
        const xs = [bx, bx + ux, bx + vx, bx + ux + vx];
        const ys = [by, by + uy, by + vy, by + uy + vy];
        leftPx = Math.min(...xs);
        topPx = Math.min(...ys);
        boxW = Math.max(fontH, Math.max(...xs) - leftPx);
        boxH = Math.max(fontH, Math.max(...ys) - topPx);
      }

      const st = styles[it.fontName] || {};
      const fnCombo = String(it.fontName || '') + ' ' + String(st.fontFamily || '');
      const isBold = /bold|semi|heavy|black|demi|med|600|700|800/i.test(fnCombo);
      const isItalic = /italic|oblique/i.test(fnCombo);
      const fam = /serif|times|georgia|garamond/i.test(fnCombo) ? 'serif' : (/mono|courier|consolas/i.test(fnCombo) ? 'mono' : 'sans');

      runs.push({
        str: it.str,
        x: leftPx / vpW,
        y: topPx / vpH,
        baseY: tx[5] / vpH,
        w: boxW / vpW,
        h: boxH / vpH,
        fontSizePt: (fontH / cssVp.scale),
        bold: isBold,
        italic: isItalic,
        family: fam,
        angleDeg: Math.round((angle * 180) / Math.PI)
      });
    }

    // Group runs cleanly into lines (same baseline, compatible font size & angle)
    runs.sort((a, b) => (Math.abs(a.baseY - b.baseY) > Math.min(a.h, b.h) * 0.45) ? (a.baseY - b.baseY) : (a.x - b.x));
    const lines = [];
    for (const r of runs) {
      let joined = false;
      for (let i = lines.length - 1; i >= Math.max(0, lines.length - 6); i--) {
        const ln = lines[i];
        const angleDiff = Math.abs(r.angleDeg - ln.angleDeg);
        const sizeRatio = r.h / ln.h;
        const sameLine = Math.abs(r.baseY - ln.baseY) <= Math.max(r.h, ln.h) * 0.45;
        const gap = r.x - (ln.x + ln.w);
        if (angleDiff <= 4 && sameLine && sizeRatio >= 0.78 && sizeRatio <= 1.28 && gap >= -ln.h * 0.5 && gap <= ln.h * 1.65) {
          const needSpace = gap > ln.h * 0.16 && !ln.text.endsWith(' ') && !r.str.startsWith(' ');
          ln.text += (needSpace ? ' ' : '') + r.str;
          const newRight = Math.max(ln.x + ln.w, r.x + r.w);
          ln.x = Math.min(ln.x, r.x);
          ln.y = Math.min(ln.y, r.y);
          ln.w = newRight - ln.x;
          ln.h = Math.max(ln.h, r.h);
          ln.fontSizePt = Math.max(ln.fontSizePt, r.fontSizePt);
          if (r.bold) ln.bold = true;
          if (r.italic) ln.italic = true;
          joined = true;
          break;
        }
      }
      if (!joined) {
        lines.push({
          text: r.str, x: r.x, y: r.y, baseY: r.baseY, w: r.w, h: r.h,
          fontSizePt: r.fontSizePt, bold: r.bold, italic: r.italic, family: r.family, angleDeg: r.angleDeg
        });
      }
    }

    // Assign each raw PDF textOp to its SINGLE BEST matching visual line (column-safe, zero bleed across columns!)
    const validLines = lines
      .map((ln) => ({ ...ln, cleanTxt: ln.text.replace(/\s+/g, ' ').trim(), matchedOps: [] }))
      .filter((ln) => ln.cleanTxt.length > 0);

    for (const op of textOps) {
      let bestLine = null;
      let bestScore = -1;
      const b = op.box;
      const bx1 = b.x, bx2 = b.x + b.w, by1 = b.y, by2 = b.y + b.h;
      const bCx = (bx1 + bx2) / 2;

      for (const ln of validLines) {
        const tolX = Math.max(0.008, Math.min(0.025, ln.h * 0.6));
        const tolY = Math.max(0.006, ln.h * 0.65);
        const lx1 = ln.x - tolX, lx2 = ln.x + ln.w + tolX;
        const ly1 = ln.y - tolY, ly2 = ln.y + ln.h * 1.25 + tolY;
        const baseDiff = Math.abs(op.baseNorm.y - ln.baseY);
        const baseNear = baseDiff <= Math.max(ln.h * 0.78, 0.013);
        const ovX = Math.min(bx2, lx2) - Math.max(bx1, lx1);
        const ovY = Math.min(by2, ly2) - Math.max(by1, ly1);
        const startInside = op.baseNorm.x >= lx1 && op.baseNorm.x <= lx2;

        if (!((baseNear && (startInside || ovX > 0)) || (ovX > 0 && ovY > 0))) continue;
        // Require either startInside or meaningful horizontal overlap so adjacent columns never collide!
        if (!startInside && (bCx < lx1 || bCx > lx2) && ovX < Math.min(b.w, ln.w) * 0.25) continue;

        const sizeDiff = Math.abs(op.fontSizePt - ln.fontSizePt) / Math.max(6, ln.fontSizePt);
        if (sizeDiff > 0.65) continue;

        const score = (startInside ? 2.0 : 0) + Math.max(0, ovX / Math.max(0.005, b.w)) * 2.0 - baseDiff * 30 - sizeDiff * 1.5;
        if (score > bestScore) {
          bestScore = score;
          bestLine = ln;
        }
      }
      if (bestLine) bestLine.matchedOps.push(op);
    }

    validLines.forEach((ln, idx) => {
      let bestColor = null;
      let bestBold = ln.bold;
      let bestItalic = ln.italic;
      let bestFamily = ln.family;
      if (ln.matchedOps.length) {
        const firstOp = ln.matchedOps[0];
        bestColor = firstOp.colorHex;
        if (firstOp.bold) bestBold = true;
        if (firstOp.italic) bestItalic = true;
        if (firstOp.family) bestFamily = firstOp.family;
      }

      blocks.push({
        id: `txtblk_${pageIdx}_${idx}`,
        kind: 'pdf-text',
        pageIdx,
        text: ln.cleanTxt,
        x: ln.x,
        y: ln.y,
        w: Math.max(0.012, ln.w),
        h: Math.max(0.01, ln.h * 1.22),
        fontSizePt: clamp(ln.fontSizePt, 5, 180),
        bold: bestBold,
        italic: bestItalic,
        family: bestFamily,
        colorHex: bestColor, // null if unmatched -> app falls back to smart foreground sampling
        angleDeg: Math.abs(ln.angleDeg) < 2 ? 0 : ln.angleDeg,
        ops: ln.matchedOps.map((o) => ({ streamKey: o.streamKey, opStart: o.opStart, opEnd: o.opEnd, opName: o.opName }))
      });
    });

    return blocks;
  }

  // ==========================================================================
  // LOSSLESS PDF CONTENT-STREAM MUTATION ENGINE
  // Applies all native text removals, image moves/resizes/deletes, and
  // vector path / anchor-point edits directly into real PDF bytes!
  // ==========================================================================
  function encodeAscii(str) {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xFF;
    return out;
  }

  function applyBytePatches(origBytes, patches) {
    if (!patches || !patches.length) return origBytes;
    // Sort by start offset ascending, filter out overlapping duplicates cleanly
    const sorted = patches.slice().sort((a, b) => a.start - b.start || b.end - a.end);
    const clean = [];
    let lastEnd = 0;
    for (const p of sorted) {
      if (p.start < 0 || p.end > origBytes.length || p.start > p.end) continue;
      if (p.start < lastEnd) continue;
      clean.push(p);
      lastEnd = p.end;
    }
    if (!clean.length) return origBytes;

    const chunks = [];
    let cursor = 0;
    let totalLen = 0;
    for (const p of clean) {
      if (p.start > cursor) {
        const pre = origBytes.subarray(cursor, p.start);
        chunks.push(pre);
        totalLen += pre.length;
      }
      const rep = typeof p.replacement === 'string' ? encodeAscii(p.replacement) : p.replacement;
      if (rep && rep.length) {
        chunks.push(rep);
        totalLen += rep.length;
      }
      cursor = p.end;
    }
    if (cursor < origBytes.length) {
      const tail = origBytes.subarray(cursor);
      chunks.push(tail);
      totalLen += tail.length;
    }
    const out = new Uint8Array(totalLen);
    let off = 0;
    for (const ch of chunks) {
      out.set(ch, off);
      off += ch.length;
    }
    return out;
  }

  function buildVectorPathPdfSnippet(pathEdit, crop, totalRot) {
    // Convert edited normalized nodes back into native PDF User Space vector commands!
    const invCtm = pathEdit.invCtm || [1, 0, 0, 1, 0, 0];
    const parts = ['\nq'];
    if (pathEdit.hasFill && pathEdit.fillHex) {
      const [r, g, b] = hexToRgb01(pathEdit.fillHex);
      parts.push(`${fmtPdfNum(r)} ${fmtPdfNum(g)} ${fmtPdfNum(b)} rg`);
    }
    if (pathEdit.hasStroke && pathEdit.strokeHex) {
      const [r, g, b] = hexToRgb01(pathEdit.strokeHex);
      parts.push(`${fmtPdfNum(r)} ${fmtPdfNum(g)} ${fmtPdfNum(b)} RG`);
      const ctm = pathEdit.ctm || [1, 0, 0, 1, 0, 0];
      const sc = (Math.hypot(ctm[0], ctm[1]) + Math.hypot(ctm[2], ctm[3])) / 2 || 1;
      const lw = (pathEdit.lineWidthPt || 1) / sc;
      parts.push(`${fmtPdfNum(lw)} w`);
      const dash = pathEdit.strokeDash || 'solid';
      if (dash === 'dashed') parts.push(`[${fmtPdfNum(Math.max(3, lw * 4))} ${fmtPdfNum(Math.max(2, lw * 2.5))}] 0 d`);
      else if (dash === 'dotted') parts.push(`1 J [${fmtPdfNum(Math.max(0.6, lw * 0.4))} ${fmtPdfNum(Math.max(2.2, lw * 2.4))}] 0 d`);
      else if (dash === 'dashdot') parts.push(`[${fmtPdfNum(Math.max(4, lw * 5))} ${fmtPdfNum(Math.max(2, lw * 2))} ${fmtPdfNum(Math.max(1, lw * 1.2))} ${fmtPdfNum(Math.max(2, lw * 2))}] 0 d`);
      else parts.push('[] 0 d');
    }
    for (const nd of (pathEdit.nodes || [])) {
      if (nd.cmd === 'Z') {
        parts.push('h');
        continue;
      }
      const wp = normToPdfPt(nd.x, nd.y, crop, totalRot);
      const lp = applyMat(invCtm, wp[0], wp[1]);
      if (nd.cmd === 'M') {
        parts.push(`${fmtPdfNum(lp[0])} ${fmtPdfNum(lp[1])} m`);
      } else if (nd.cmd === 'L') {
        parts.push(`${fmtPdfNum(lp[0])} ${fmtPdfNum(lp[1])} l`);
      } else if (nd.cmd === 'C') {
        const wc1 = normToPdfPt(nd.c1x, nd.c1y, crop, totalRot);
        const wc2 = normToPdfPt(nd.c2x, nd.c2y, crop, totalRot);
        const lc1 = applyMat(invCtm, wc1[0], wc1[1]);
        const lc2 = applyMat(invCtm, wc2[0], wc2[1]);
        parts.push(`${fmtPdfNum(lc1[0])} ${fmtPdfNum(lc1[1])} ${fmtPdfNum(lc2[0])} ${fmtPdfNum(lc2[1])} ${fmtPdfNum(lp[0])} ${fmtPdfNum(lp[1])} c`);
      }
    }
    const origEo = pathEdit.paintOp && pathEdit.paintOp.endsWith('*');
    let finalOp = pathEdit.paintOp;
    if (pathEdit.hasFill && pathEdit.hasStroke) finalOp = origEo ? 'B*' : 'B';
    else if (pathEdit.hasFill) finalOp = origEo ? 'f*' : 'f';
    else if (pathEdit.hasStroke) finalOp = 'S';
    parts.push(finalOp || 'f');
    parts.push('Q\n');
    return parts.join('\n');
  }

  function buildImageTransformMatrix(imgEdit, crop, totalRot) {
    // Compute exact affine matrix in PDF User Space mapping origBox -> newBox (with optional rotation & flip!)
    const oBox = imgEdit.origBox;
    const nBox = imgEdit.newBox;
    const oTL = normToPdfPt(oBox.x, oBox.y, crop, totalRot);
    const oBR = normToPdfPt(oBox.x + oBox.w, oBox.y + oBox.h, crop, totalRot);
    const oCx = (oTL[0] + oBR[0]) / 2, oCy = (oTL[1] + oBR[1]) / 2;
    const oW = Math.abs(oBR[0] - oTL[0]) || 1, oH = Math.abs(oBR[1] - oTL[1]) || 1;

    const nTL = normToPdfPt(nBox.x, nBox.y, crop, totalRot);
    const nBR = normToPdfPt(nBox.x + nBox.w, nBox.y + nBox.h, crop, totalRot);
    const nCx = (nTL[0] + nBR[0]) / 2, nCy = (nTL[1] + nBR[1]) / 2;
    const nW = Math.abs(nBR[0] - nTL[0]) || 1, nH = Math.abs(nBR[1] - nTL[1]) || 1;

    const sx = (nW / oW) * (imgEdit.flipH ? -1 : 1);
    const sy = (nH / oH) * (imgEdit.flipV ? -1 : 1);
    const rad = -((imgEdit.rot || 0) * Math.PI) / 180; // PDF Y is up -> negate CSS clockwise angle
    const cos = Math.cos(rad), sin = Math.sin(rad);

    // M_world = T(nCx, nCy) * R(rad) * S(sx, sy) * T(-oCx, -oCy)
    let m = [1, 0, 0, 1, -oCx, -oCy];
    m = mulMat([sx, 0, 0, sy, 0, 0], m);
    m = mulMat([cos, sin, -sin, cos, 0, 0], m);
    m = mulMat([1, 0, 0, 1, nCx, nCy], m);

    // Convert into exact local coordinate space active right before the wrapped slice:
    // We want C_active * X = M_world * C_active  =>  X = C_active^-1 * M_world * C_active!
    const activeCtm = (imgEdit.clipGroup && imgEdit.clipGroup.preCtm) ? imgEdit.clipGroup.preCtm : (imgEdit.ctm || [1, 0, 0, 1, 0, 0]);
    const invActive = invertMat(activeCtm);
    return mulMat(invActive, mulMat(m, activeCtm));
  }

  function buildImageClipPathSnippet(imgEdit, crop, totalRot) {
    const cn = imgEdit.cropNorm;
    const shape = imgEdit.clipShape || 'rect';
    const hasCrop = cn && (cn.x > 0.001 || cn.y > 0.001 || cn.w < 0.999 || cn.h < 0.999);
    const hasShape = shape === 'ellipse' || shape === 'roundrect';
    if (!hasCrop && !hasShape) return '';
    const nb = imgEdit.newBox || imgEdit.origBox;
    if (!nb) return '';
    const x0 = nb.x + (cn ? cn.x : 0) * nb.w;
    const y0 = nb.y + (cn ? cn.y : 0) * nb.h;
    const w = (cn ? cn.w : 1) * nb.w;
    const h = (cn ? cn.h : 1) * nb.h;
    const activeCtm = (imgEdit.clipGroup && imgEdit.clipGroup.preCtm) ? imgEdit.clipGroup.preCtm : (imgEdit.ctm || [1, 0, 0, 1, 0, 0]);
    const invActive = invertMat(activeCtm);
    const toLocal = (nx, ny) => {
      const wp = normToPdfPt(nx, ny, crop, totalRot);
      return applyMat(invActive, wp[0], wp[1]);
    };
    const ops = [];
    if (shape === 'ellipse') {
      const cx = x0 + w / 2, cy = y0 + h / 2, rx = w / 2, ry = h / 2, k = 0.55228475;
      const p0 = toLocal(cx + rx, cy);
      const p1 = toLocal(cx, cy + ry);
      const p2 = toLocal(cx - rx, cy);
      const p3 = toLocal(cx, cy - ry);
      const c0a = toLocal(cx + rx, cy + ry * k), c0b = toLocal(cx + rx * k, cy + ry);
      const c1a = toLocal(cx - rx * k, cy + ry), c1b = toLocal(cx - rx, cy + ry * k);
      const c2a = toLocal(cx - rx, cy - ry * k), c2b = toLocal(cx - rx * k, cy - ry);
      const c3a = toLocal(cx + rx * k, cy - ry), c3b = toLocal(cx + rx, cy - ry * k);
      ops.push(`${fmtPdfNum(p0[0])} ${fmtPdfNum(p0[1])} m`);
      ops.push(`${fmtPdfNum(c0a[0])} ${fmtPdfNum(c0a[1])} ${fmtPdfNum(c0b[0])} ${fmtPdfNum(c0b[1])} ${fmtPdfNum(p1[0])} ${fmtPdfNum(p1[1])} c`);
      ops.push(`${fmtPdfNum(c1a[0])} ${fmtPdfNum(c1a[1])} ${fmtPdfNum(c1b[0])} ${fmtPdfNum(c1b[1])} ${fmtPdfNum(p2[0])} ${fmtPdfNum(p2[1])} c`);
      ops.push(`${fmtPdfNum(c2a[0])} ${fmtPdfNum(c2a[1])} ${fmtPdfNum(c2b[0])} ${fmtPdfNum(c2b[1])} ${fmtPdfNum(p3[0])} ${fmtPdfNum(p3[1])} c`);
      ops.push(`${fmtPdfNum(c3a[0])} ${fmtPdfNum(c3a[1])} ${fmtPdfNum(c3b[0])} ${fmtPdfNum(c3b[1])} ${fmtPdfNum(p0[0])} ${fmtPdfNum(p0[1])} c h W n`);
    } else if (shape === 'roundrect') {
      const r = Math.min(w, h) * 0.14;
      const k = r * 0.55228475;
      const segs = [
        ['M', x0 + r, y0], ['L', x0 + w - r, y0],
        ['C', x0 + w - r + k, y0, x0 + w, y0 + r - k, x0 + w, y0 + r],
        ['L', x0 + w, y0 + h - r],
        ['C', x0 + w, y0 + h - r + k, x0 + w - r + k, y0 + h, x0 + w - r, y0 + h],
        ['L', x0 + r, y0 + h],
        ['C', x0 + r - k, y0 + h, x0, y0 + h - r + k, x0, y0 + h - r],
        ['L', x0, y0 + r],
        ['C', x0, y0 + r - k, x0 + r - k, y0, x0 + r, y0]
      ];
      for (const s of segs) {
        if (s[0] === 'M') { const p = toLocal(s[1], s[2]); ops.push(`${fmtPdfNum(p[0])} ${fmtPdfNum(p[1])} m`); }
        else if (s[0] === 'L') { const p = toLocal(s[1], s[2]); ops.push(`${fmtPdfNum(p[0])} ${fmtPdfNum(p[1])} l`); }
        else if (s[0] === 'C') {
          const c1 = toLocal(s[1], s[2]), c2 = toLocal(s[3], s[4]), p = toLocal(s[5], s[6]);
          ops.push(`${fmtPdfNum(c1[0])} ${fmtPdfNum(c1[1])} ${fmtPdfNum(c2[0])} ${fmtPdfNum(c2[1])} ${fmtPdfNum(p[0])} ${fmtPdfNum(p[1])} c`);
        }
      }
      ops.push('h W n');
    } else {
      const p0 = toLocal(x0, y0), p1 = toLocal(x0 + w, y0), p2 = toLocal(x0 + w, y0 + h), p3 = toLocal(x0, y0 + h);
      ops.push(`${fmtPdfNum(p0[0])} ${fmtPdfNum(p0[1])} m ${fmtPdfNum(p1[0])} ${fmtPdfNum(p1[1])} l ${fmtPdfNum(p2[0])} ${fmtPdfNum(p2[1])} l ${fmtPdfNum(p3[0])} ${fmtPdfNum(p3[1])} l h W n`);
    }
    return ops.join('\n') + '\n';
  }

  function hasAnyMutations(mutationsByPage) {
    if (!mutationsByPage) return false;
    for (const k of Object.keys(mutationsByPage)) {
      const m = mutationsByPage[k];
      if (!m) continue;
      if ((m.suppressedOps && m.suppressedOps.length) ||
          (m.imageEdits && Object.keys(m.imageEdits).length) ||
          (m.pathEdits && Object.keys(m.pathEdits).length)) {
        return true;
      }
    }
    return false;
  }

  async function applyMutationsToPdfBytes(originalPdfBytes, mutationsByPage, pageRotations) {
    if (!hasAnyMutations(mutationsByPage)) return originalPdfBytes;
    const PL = global.PDFLib;
    const pdfDoc = await PL.PDFDocument.load(originalPdfBytes, { ignoreEncryption: true });
    const ctx = pdfDoc.context;
    const pages = pdfDoc.getPages();

    // Map every streamKey -> { streamObj, ref, bytes, patches: [] }
    const streamMap = new Map();
    const collectFormStreams = (resDict, visited) => {
      if (!isDict(resDict)) return;
      const xoDict = dictGet(ctx, resDict, 'XObject');
      if (!isDict(xoDict)) return;
      for (const [, rawXo] of xoDict.entries()) {
        const refKey = rawXo && typeof rawXo.toString === 'function' ? rawXo.toString() : null;
        if (!refKey || visited.has(refKey)) continue;
        const xo = deref(ctx, rawXo);
        if (!isStream(xo)) continue;
        if (pdfNameStr(dictGet(ctx, xo.dict, 'Subtype')) === 'Form') {
          visited.add(refKey);
          const sk = `form:${refKey}`;
          if (!streamMap.has(sk)) {
            const b = decodeStreamBytes(xo);
            if (b) streamMap.set(sk, { streamObj: xo, ref: rawXo, bytes: b, patches: [] });
          }
          collectFormStreams(dictGet(ctx, xo.dict, 'Resources'), visited);
        }
      }
    };

    const visitedForms = new Set();
    for (let pIdx = 0; pIdx < pages.length; pIdx++) {
      const m = mutationsByPage[pIdx];
      if (!m) continue;
      const pg = pages[pIdx];
      const extraRot = (pageRotations && pageRotations[pIdx]) || 0;
      const { crop, totalRot } = getPageCropAndRot(ctx, pg, extraRot);

      for (const entry of getPageContentStreamEntries(ctx, pg.node, pIdx)) {
        if (!streamMap.has(entry.streamKey)) {
          streamMap.set(entry.streamKey, { streamObj: entry.streamObj, ref: entry.ref, bytes: entry.bytes, patches: [], pageNode: pg.node, isPageContent: true });
        }
      }
      collectFormStreams(dictGet(ctx, pg.node, 'Resources'), visitedForms);

      // 1. Suppressed Text Ops (TRUE text removal — ZERO white boxes!)
      for (const sop of (m.suppressedOps || [])) {
        const target = streamMap.get(sop.streamKey);
        if (!target) continue;
        // Preserve vertical line leading for ' and " operators!
        const rep = (sop.opName === "'" || sop.opName === '"') ? ' T* ' : ' ';
        target.patches.push({ start: sop.opStart, end: sop.opEnd, replacement: rep });
      }

      // 2. Native PDF Image Mutations (Delete, Move, Resize, Rotate, Flip — 100% original print DPI!)
      for (const imgId of Object.keys(m.imageEdits || {})) {
        const ie = m.imageEdits[imgId];
        if (!ie) continue;
        const target = streamMap.get(ie.streamKey);
        if (!target) continue;
        const rangeStart = ie.clipGroup ? ie.clipGroup.start : ie.opStart;
        const rangeEnd = ie.clipGroup ? ie.clipGroup.end : ie.opEnd;
        if (ie.deleted || ie.replaced) {
          target.patches.push({ start: rangeStart, end: rangeEnd, replacement: ' ' });
        } else if (ie.newBox) {
          const origSlice = target.bytes.subarray(rangeStart, rangeEnd);
          const mat = buildImageTransformMatrix(ie, crop, totalRot);
          const clipSnippet = buildImageClipPathSnippet(ie, crop, totalRot);
          const pre = encodeAscii(`\nq\n${clipSnippet}${mat.map(fmtPdfNum).join(' ')} cm\n`);
          const post = encodeAscii('\nQ\n');
          const combined = new Uint8Array(pre.length + origSlice.length + post.length);
          combined.set(pre, 0);
          combined.set(origSlice, pre.length);
          combined.set(post, pre.length + origSlice.length);
          target.patches.push({ start: rangeStart, end: rangeEnd, replacement: combined });
        }
      }

      // 3. Native PDF Vector Path & Anchor Point Mutations!
      for (const pathId of Object.keys(m.pathEdits || {})) {
        const pe = m.pathEdits[pathId];
        if (!pe) continue;
        const target = streamMap.get(pe.streamKey);
        if (!target) continue;
        if (pe.deleted) {
          target.patches.push({ start: pe.opStart, end: pe.opEnd, replacement: ' n ' });
        } else if (pe.nodes && pe.nodes.length >= 2) {
          const snippet = ' n ' + buildVectorPathPdfSnippet(pe, crop, totalRot);
          target.patches.push({ start: pe.opStart, end: pe.opEnd, replacement: snippet });
        }
      }
    }

    // Write all patched streams cleanly back into pdfDoc!
    for (const [, st] of streamMap.entries()) {
      if (!st.patches.length) continue;
      const newBytes = applyBytePatches(st.bytes, st.patches);
      // Clone existing stream dictionary (keeps Form /BBox /Matrix /Resources intact!) via PDFRawStream.of
      const newStream = makeFlateStreamWithDict(ctx, newBytes, st.streamObj.dict);
      if (st.ref instanceof PL.PDFRef) {
        ctx.assign(st.ref, newStream);
      } else if (st.isPageContent && st.pageNode) {
        st.pageNode.set(PL.PDFName.of('Contents'), ctx.register(newStream));
      }
    }

    return await pdfDoc.save({ useObjectStreams: false });
  }

  // ==========================================================================
  // PRINT-ACCURATE PDF COLOR SPACE CONVERTER (CMYK FOGRA39 / RGB / GRAYSCALE)
  // Converts ALL Page & Form content streams + embedded Image XObjects!
  // ==========================================================================
  function rgb01ToCmyk01(r, g, b) {
    const rr = clamp(r, 0, 1), gg = clamp(g, 0, 1), bb = clamp(b, 0, 1);
    const maxC = Math.max(rr, gg, bb), minC = Math.min(rr, gg, bb);
    // Pure / near-neutral black & grays -> 100% K only (ZERO Rich Black trap on text!)
    if (maxC <= 0.08 && (maxC - minC) <= 0.03) {
      return [0, 0, 0, clamp(1 - (rr + gg + bb) / 3, 0, 1)];
    }
    if ((maxC - minC) <= 0.015) {
      return [0, 0, 0, clamp(1 - (rr + gg + bb) / 3, 0, 1)];
    }
    const c0 = 1 - rr, m0 = 1 - gg, y0 = 1 - bb;
    const k = Math.min(c0, m0, y0);
    if (k >= 0.999) return [0, 0, 0, 1];
    const inv = 1 / (1 - k);
    let c = (c0 - k) * inv;
    let m = (m0 - k) * inv;
    let y = (y0 - k) * inv;
    // Enforce print-safe Total Area Coverage (TAC <= 300%)
    const tac = c + m + y + k;
    if (tac > 3.0 && (c + m + y) > 0.001) {
      const avail = Math.max(0, 3.0 - k);
      const scale = avail / (c + m + y);
      c *= scale; m *= scale; y *= scale;
    }
    return [clamp(c, 0, 1), clamp(m, 0, 1), clamp(y, 0, 1), clamp(k, 0, 1)];
  }

  function cmyk01ToRgb01(c, m, y, k) {
    const ik = 1 - clamp(k, 0, 1);
    return [
      clamp((1 - clamp(c, 0, 1)) * ik, 0, 1),
      clamp((1 - clamp(m, 0, 1)) * ik, 0, 1),
      clamp((1 - clamp(y, 0, 1)) * ik, 0, 1)
    ];
  }

  function rgb01ToGray01(r, g, b) {
    return clamp(0.2126 * clamp(r, 0, 1) + 0.7152 * clamp(g, 0, 1) + 0.0722 * clamp(b, 0, 1), 0, 1);
  }

  function makeFlateStreamWithDict(ctx, rawBytes, baseDict) {
    const PL = global.PDFLib;
    const tmp = ctx.flateStream(rawBytes);
    const compressed = tmp.contents;
    const d = baseDict ? baseDict.clone(ctx) : ctx.obj({});
    d.delete(PL.PDFName.of('DecodeParms'));
    d.set(PL.PDFName.of('Filter'), PL.PDFName.of('FlateDecode'));
    d.set(PL.PDFName.of('Length'), PL.PDFNumber.of(compressed.length));
    return PL.PDFRawStream.of(d, compressed);
  }

  function extractResourceColorSpaceMap(ctx, resDict) {
    const map = {};
    if (!isDict(resDict)) return map;
    const csDict = dictGet(ctx, resDict, 'ColorSpace');
    if (!isDict(csDict)) return map;
    for (const [k, rawV] of csDict.entries()) {
      const name = pdfNameStr(k);
      const val = deref(ctx, rawV);
      map[name] = detectImageColorKind(ctx, val);
    }
    return map;
  }

  function convertStreamColorOps(bytes, targetSpace, resCsMap) {
    const tokens = tokenizeExact(bytes);
    const patches = [];
    let args = [];
    let fillCs = '', strokeCs = '';
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.t === 'delim') {
        if (tok.v === '<<') {
          let d = 1;
          while (i + 1 < tokens.length && d > 0) {
            i++;
            if (tokens[i].t === 'delim' && tokens[i].v === '<<') d++;
            else if (tokens[i].t === 'delim' && tokens[i].v === '>>') d--;
          }
        }
        args = [];
        continue;
      }
      if (tok.t !== 'op') { args.push(tok); continue; }
      const op = tok.v;
      const numArgs = args.filter((a) => a.t === 'num');
      const stmtStart = args.length ? args[0].start : tok.start;
      const stmtEnd = tok.end;

      if (op === 'cs' || op === 'CS') {
        const nm = args.find((a) => a.t === 'name');
        if (nm) {
          const low = nm.v.toLowerCase();
          const mapped = (resCsMap && resCsMap[nm.v]) || '';
          const kind = mapped || (low.includes('cmyk') ? 'cmyk' : (low.includes('rgb') ? 'rgb' : (low.includes('gray') ? 'gray' : 'other')));
          if (op === 'cs') fillCs = kind; else strokeCs = kind;
          if (targetSpace === 'cmyk' && kind === 'rgb') {
            patches.push({ start: stmtStart, end: stmtEnd, replacement: `/DeviceCMYK ${op}` });
          } else if (targetSpace === 'rgb' && kind === 'cmyk') {
            patches.push({ start: stmtStart, end: stmtEnd, replacement: `/DeviceRGB ${op}` });
          } else if (targetSpace === 'gray' && (kind === 'rgb' || kind === 'cmyk')) {
            patches.push({ start: stmtStart, end: stmtEnd, replacement: `/DeviceGray ${op}` });
          }
        }
      } else if ((op === 'rg' || op === 'RG') && numArgs.length >= 3) {
        const r = numArgs[numArgs.length - 3].v, g = numArgs[numArgs.length - 2].v, b = numArgs[numArgs.length - 1].v;
        if (targetSpace === 'cmyk') {
          const cmyk = rgb01ToCmyk01(r, g, b);
          patches.push({ start: stmtStart, end: stmtEnd, replacement: `${cmyk.map(fmtPdfNum).join(' ')} ${op === 'rg' ? 'k' : 'K'}` });
        } else if (targetSpace === 'gray') {
          const l = rgb01ToGray01(r, g, b);
          patches.push({ start: stmtStart, end: stmtEnd, replacement: `${fmtPdfNum(l)} ${op === 'rg' ? 'g' : 'G'}` });
        }
      } else if ((op === 'k' || op === 'K') && numArgs.length >= 4) {
        const c = numArgs[numArgs.length - 4].v, m = numArgs[numArgs.length - 3].v, y = numArgs[numArgs.length - 2].v, k = numArgs[numArgs.length - 1].v;
        if (targetSpace === 'rgb') {
          const rgb = cmyk01ToRgb01(c, m, y, k);
          patches.push({ start: stmtStart, end: stmtEnd, replacement: `${rgb.map(fmtPdfNum).join(' ')} ${op === 'k' ? 'rg' : 'RG'}` });
        } else if (targetSpace === 'gray') {
          const rgb = cmyk01ToRgb01(c, m, y, k);
          patches.push({ start: stmtStart, end: stmtEnd, replacement: `${fmtPdfNum(rgb01ToGray01(rgb[0], rgb[1], rgb[2]))} ${op === 'k' ? 'g' : 'G'}` });
        }
      } else if ((op === 'sc' || op === 'scn' || op === 'SC' || op === 'SCN') && numArgs.length >= 3) {
        const isFill = op === 'sc' || op === 'scn';
        const curCs = isFill ? fillCs : strokeCs;
        if (curCs === 'rgb' && numArgs.length === 3) {
          const r = numArgs[0].v, g = numArgs[1].v, b = numArgs[2].v;
          if (targetSpace === 'cmyk') {
            const cmyk = rgb01ToCmyk01(r, g, b);
            patches.push({ start: stmtStart, end: stmtEnd, replacement: `${cmyk.map(fmtPdfNum).join(' ')} ${isFill ? 'k' : 'K'}` });
          } else if (targetSpace === 'gray') {
            patches.push({ start: stmtStart, end: stmtEnd, replacement: `${fmtPdfNum(rgb01ToGray01(r, g, b))} ${isFill ? 'g' : 'G'}` });
          }
        } else if (curCs === 'cmyk' && numArgs.length === 4) {
          const c = numArgs[0].v, m = numArgs[1].v, y = numArgs[2].v, k = numArgs[3].v;
          if (targetSpace === 'rgb') {
            const rgb = cmyk01ToRgb01(c, m, y, k);
            patches.push({ start: stmtStart, end: stmtEnd, replacement: `${rgb.map(fmtPdfNum).join(' ')} ${isFill ? 'rg' : 'RG'}` });
          } else if (targetSpace === 'gray') {
            const rgb = cmyk01ToRgb01(c, m, y, k);
            patches.push({ start: stmtStart, end: stmtEnd, replacement: `${fmtPdfNum(rgb01ToGray01(rgb[0], rgb[1], rgb[2]))} ${isFill ? 'g' : 'G'}` });
          }
        }
      }
      args = [];
    }
    return patches.length ? applyBytePatches(bytes, patches) : null;
  }

  async function decodeJpegBytesToRgb(jpgBytes, w, h) {
    const blob = new Blob([jpgBytes], { type: 'image/jpeg' });
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = url;
      });
      const cv = document.createElement('canvas');
      cv.width = w || img.naturalWidth;
      cv.height = h || img.naturalHeight;
      const ctx2 = cv.getContext('2d');
      ctx2.drawImage(img, 0, 0, cv.width, cv.height);
      const rgba = ctx2.getImageData(0, 0, cv.width, cv.height).data;
      cv.width = 0; cv.height = 0;
      const out = new Uint8Array(w * h * 3);
      for (let i = 0, j = 0; i < w * h; i++, j += 3) {
        out[j] = rgba[i * 4];
        out[j + 1] = rgba[i * 4 + 1];
        out[j + 2] = rgba[i * 4 + 2];
      }
      return out;
    } catch (_) {
      return null;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function detectImageColorKind(ctx, csObj) {
    if (!csObj) return 'other';
    if (isArray(csObj) && csObj.size() >= 1) {
      const tag = pdfNameStr(deref(ctx, csObj.get(0))).toLowerCase();
      if (tag === 'iccbased' && csObj.size() >= 2) {
        const icc = deref(ctx, csObj.get(1));
        if (isStream(icc)) {
          const n = pdfNum(dictGet(ctx, icc.dict, 'N'), 0);
          if (n === 3) return 'rgb';
          if (n === 4) return 'cmyk';
          if (n === 1) return 'gray';
        }
      }
      if (tag === 'calrgb') return 'rgb';
      if (tag === 'calgray') return 'gray';
      if (tag === 'devicergb') return 'rgb';
      if (tag === 'devicecmyk') return 'cmyk';
      if (tag === 'devicegray') return 'gray';
      return 'other';
    }
    const nm = pdfNameStr(csObj).toLowerCase();
    if (nm === 'devicergb' || nm === 'rgb') return 'rgb';
    if (nm === 'devicecmyk' || nm === 'cmyk') return 'cmyk';
    if (nm === 'devicegray' || nm === 'gray') return 'gray';
    return 'other';
  }

  async function convertImageXObject(ctx, ref, imgStream, targetSpace) {
    const PL = global.PDFLib;
    const dict = imgStream.dict;
    // Skip ImageMask stencil masks!
    const isMask = dictGet(ctx, dict, 'ImageMask');
    if (isMask && String(isMask) === 'true') return;
    const bpc = pdfNum(dictGet(ctx, dict, 'BitsPerComponent'), 8);
    if (bpc !== 8) return;
    const w = pdfNum(dictGet(ctx, dict, 'Width'), 0);
    const h = pdfNum(dictGet(ctx, dict, 'Height'), 0);
    if (w <= 0 || h <= 0 || w * h > 16000000) return;

    const csObj = dictGet(ctx, dict, 'ColorSpace');
    const srcKind = detectImageColorKind(ctx, csObj);
    if (srcKind === targetSpace || (srcKind !== 'rgb' && srcKind !== 'cmyk')) return;

    const filterObj = dictGet(ctx, dict, 'Filter');
    let filterName = '';
    if (isArray(filterObj) && filterObj.size() === 1) filterName = pdfNameStr(deref(ctx, filterObj.get(0)));
    else if (filterObj) filterName = pdfNameStr(filterObj);

    let srcPixels = null;
    if (filterName === 'DCTDecode' && srcKind === 'rgb') {
      const raw = imgStream.contents instanceof Uint8Array ? imgStream.contents : (typeof imgStream.getContents === 'function' ? imgStream.getContents() : null);
      if (raw && raw.length > 16) srcPixels = await decodeJpegBytesToRgb(raw, w, h);
    } else if (!filterName || filterName === 'FlateDecode') {
      srcPixels = decodeStreamBytes(imgStream);
    }
    const expectedSrcLen = w * h * (srcKind === 'cmyk' ? 4 : 3);
    if (!srcPixels || srcPixels.length < expectedSrcLen) return;

    const pixCount = w * h;
    let outBuf = null;
    let outCsName = null;
    if (targetSpace === 'cmyk' && srcKind === 'rgb') {
      outBuf = new Uint8Array(pixCount * 4);
      for (let i = 0; i < pixCount; i++) {
        const [c, m, y, k] = rgb01ToCmyk01(srcPixels[i * 3] / 255, srcPixels[i * 3 + 1] / 255, srcPixels[i * 3 + 2] / 255);
        outBuf[i * 4] = Math.round(c * 255);
        outBuf[i * 4 + 1] = Math.round(m * 255);
        outBuf[i * 4 + 2] = Math.round(y * 255);
        outBuf[i * 4 + 3] = Math.round(k * 255);
      }
      outCsName = 'DeviceCMYK';
    } else if (targetSpace === 'rgb' && srcKind === 'cmyk') {
      outBuf = new Uint8Array(pixCount * 3);
      for (let i = 0; i < pixCount; i++) {
        const [r, g, b] = cmyk01ToRgb01(srcPixels[i * 4] / 255, srcPixels[i * 4 + 1] / 255, srcPixels[i * 4 + 2] / 255, srcPixels[i * 4 + 3] / 255);
        outBuf[i * 3] = Math.round(r * 255);
        outBuf[i * 3 + 1] = Math.round(g * 255);
        outBuf[i * 3 + 2] = Math.round(b * 255);
      }
      outCsName = 'DeviceRGB';
    } else if (targetSpace === 'gray') {
      outBuf = new Uint8Array(pixCount);
      for (let i = 0; i < pixCount; i++) {
        let r, g, b;
        if (srcKind === 'rgb') { r = srcPixels[i * 3] / 255; g = srcPixels[i * 3 + 1] / 255; b = srcPixels[i * 3 + 2] / 255; }
        else { [r, g, b] = cmyk01ToRgb01(srcPixels[i * 4] / 255, srcPixels[i * 4 + 1] / 255, srcPixels[i * 4 + 2] / 255, srcPixels[i * 4 + 3] / 255); }
        outBuf[i] = Math.round(rgb01ToGray01(r, g, b) * 255);
      }
      outCsName = 'DeviceGray';
    }
    if (!outBuf || !outCsName) return;

    const newDict = dict.clone(ctx);
    newDict.set(PL.PDFName.of('ColorSpace'), PL.PDFName.of(outCsName));
    newDict.set(PL.PDFName.of('BitsPerComponent'), PL.PDFNumber.of(8));
    newDict.delete(PL.PDFName.of('Decode'));
    const newStream = makeFlateStreamWithDict(ctx, outBuf, newDict);
    if (ref instanceof PL.PDFRef) ctx.assign(ref, newStream);
  }

  async function convertPdfColorSpace(pdfBytes, targetSpace) {
    if (!pdfBytes || !targetSpace || targetSpace === 'original' || !global.PDFLib) return pdfBytes;
    const PL = global.PDFLib;
    const pdfDoc = await PL.PDFDocument.load(pdfBytes, { ignoreEncryption: true });
    const ctx = pdfDoc.context;
    const pages = pdfDoc.getPages();

    const visitedStreams = new Set();
    const visitedImages = new Set();

    const replaceStream = (ref, stObj, newBytes, pageNode) => {
      const ns = makeFlateStreamWithDict(ctx, newBytes, stObj.dict);
      if (ref instanceof PL.PDFRef) ctx.assign(ref, ns);
      else if (pageNode) pageNode.set(PL.PDFName.of('Contents'), ctx.register(ns));
    };

    const walkResources = async (resDict, depth) => {
      if (!isDict(resDict) || depth > 8) return;
      const xoDict = dictGet(ctx, resDict, 'XObject');
      if (!isDict(xoDict)) return;
      for (const [, rawXo] of xoDict.entries()) {
        const refKey = rawXo && typeof rawXo.toString === 'function' ? rawXo.toString() : null;
        const xo = deref(ctx, rawXo);
        if (!isStream(xo)) continue;
        const sub = pdfNameStr(dictGet(ctx, xo.dict, 'Subtype'));
        if (sub === 'Image') {
          if (refKey && visitedImages.has(refKey)) continue;
          if (refKey) visitedImages.add(refKey);
          await convertImageXObject(ctx, rawXo, xo, targetSpace);
        } else if (sub === 'Form') {
          if (refKey && visitedStreams.has(refKey)) continue;
          if (refKey) visitedStreams.add(refKey);
          const fRes = dictGet(ctx, xo.dict, 'Resources');
          const fBytes = decodeStreamBytes(xo);
          if (fBytes && fBytes.length) {
            const conv = convertStreamColorOps(fBytes, targetSpace, extractResourceColorSpaceMap(ctx, fRes));
            if (conv) replaceStream(rawXo, xo, conv, null);
          }
          await walkResources(fRes, depth + 1);
        }
      }
    };

    for (let i = 0; i < pages.length; i++) {
      const pg = pages[i];
      const pRes = dictGet(ctx, pg.node, 'Resources');
      const pCsMap = extractResourceColorSpaceMap(ctx, pRes);
      for (const entry of getPageContentStreamEntries(ctx, pg.node, i)) {
        if (visitedStreams.has(entry.streamKey)) continue;
        visitedStreams.add(entry.streamKey);
        const conv = convertStreamColorOps(entry.bytes, targetSpace, pCsMap);
        if (conv) replaceStream(entry.ref, entry.streamObj, conv, pg.node);
      }
      await walkResources(pRes, 0);
    }

    // Tag PDF/X Coated FOGRA39 OutputIntent for CMYK Print-Ready output (or strip CMYK OutputIntents for RGB!)
    if (targetSpace === 'cmyk') {
      const intentDict = ctx.obj({
        Type: PL.PDFName.of('OutputIntent'),
        S: PL.PDFName.of('GTS_PDFX'),
        OutputConditionIdentifier: PL.PDFString.of('FOGRA39'),
        RegistryName: PL.PDFString.of('http://www.color.org'),
        Info: PL.PDFString.of('Coated FOGRA39 (ISO 12647-2:2004)')
      });
      pdfDoc.catalog.set(PL.PDFName.of('OutputIntents'), ctx.obj([ctx.register(intentDict)]));
    } else if (targetSpace === 'rgb') {
      pdfDoc.catalog.delete(PL.PDFName.of('OutputIntents'));
    }

    return await pdfDoc.save({ useObjectStreams: false });
  }

  // ==========================================================================
  // ISO 32000-1 RC4-128 PDF PASSWORD ENCRYPTION & PKWARE ZIPCRYPTO (100% OFFLINE)
  // ==========================================================================
  function md5Bytes(input) {
    const msg = input instanceof Uint8Array ? input : new Uint8Array(input);
    const len = msg.length;
    const bitLen = len * 8;
    const padLen = ((len + 8) >>> 6) * 64 + 64;
    const buf = new Uint8Array(padLen);
    buf.set(msg, 0);
    buf[len] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(padLen - 8, bitLen >>> 0, true);
    dv.setUint32(padLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

    const S = [
      7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,
      5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,
      4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,
      6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21
    ];
    const K = new Uint32Array(64);
    for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;

    let a0 = 0x67452301 >>> 0, b0 = 0xefcdab89 >>> 0, c0 = 0x98badcfe >>> 0, d0 = 0x10325476 >>> 0;
    const M = new Uint32Array(16);
    for (let off = 0; off < padLen; off += 64) {
      for (let i = 0; i < 16; i++) M[i] = dv.getUint32(off + i * 4, true);
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | ((~B) & D); g = i; }
        else if (i < 32) { F = (D & B) | ((~D) & C); g = (5 * i + 1) & 15; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15; }
        else { F = C ^ (B | (~D)); g = (7 * i) & 15; }
        F = (F + A + K[i] + M[g]) >>> 0;
        A = D; D = C; C = B;
        const s = S[i];
        B = (B + (((F << s) | (F >>> (32 - s))) >>> 0)) >>> 0;
      }
      a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
    }
    const out = new Uint8Array(16);
    const odv = new DataView(out.buffer);
    odv.setUint32(0, a0, true); odv.setUint32(4, b0, true); odv.setUint32(8, c0, true); odv.setUint32(12, d0, true);
    return out;
  }

  function rc4Bytes(key, data) {
    const S = new Uint8Array(256);
    for (let i = 0; i < 256; i++) S[i] = i;
    let j = 0;
    const kLen = key.length;
    for (let i = 0; i < 256; i++) {
      j = (j + S[i] + key[i % kLen]) & 255;
      const t = S[i]; S[i] = S[j]; S[j] = t;
    }
    const out = new Uint8Array(data.length);
    let i = 0; j = 0;
    for (let n = 0; n < data.length; n++) {
      i = (i + 1) & 255;
      j = (j + S[i]) & 255;
      const t = S[i]; S[i] = S[j]; S[j] = t;
      out[n] = data[n] ^ S[(S[i] + S[j]) & 255];
    }
    return out;
  }

  function bytesToHexUpper(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i++) s += u8[i].toString(16).padStart(2, '0').toUpperCase();
    return s;
  }

  function hexToBytes(hexStr) {
    const clean = hexStr.replace(/\s+/g, '');
    const padded = clean.length % 2 === 1 ? clean + '0' : clean;
    const out = new Uint8Array(padded.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(padded.slice(i * 2, i * 2 + 2), 16) || 0;
    return out;
  }

  function concatU8(parts) {
    let total = 0;
    for (const p of parts) total += p.length;
    const out = new Uint8Array(total);
    let off = 0;
    for (const p of parts) { out.set(p, off); off += p.length; }
    return out;
  }

  function asciiBytes(str) {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xFF;
    return out;
  }

  function encryptPdfObjectBody(bodyU8, objKey) {
    const chunks = [];
    let segStart = 0;
    const len = bodyU8.length;
    const isWs = (b) => b === 32 || b === 9 || b === 10 || b === 13 || b === 12 || b === 0;
    const isDelim = (b) => b === 40 || b === 41 || b === 60 || b === 62 || b === 91 || b === 93 || b === 123 || b === 125 || b === 47 || b === 37;

    let i = 0;
    while (i < len) {
      const b = bodyU8[i];

      // Comment % ... \n
      if (b === 37) {
        while (i < len && bodyU8[i] !== 10 && bodyU8[i] !== 13) i++;
        continue;
      }

      // Literal PDF string (...)
      if (b === 40) {
        if (i > segStart) chunks.push(bodyU8.subarray(segStart, i));
        let depth = 1;
        i++;
        const raw = [];
        while (i < len && depth > 0) {
          const c = bodyU8[i++];
          if (c === 92 && i < len) { // backslash escape
            const n = bodyU8[i++];
            if (n === 110) raw.push(10);
            else if (n === 114) raw.push(13);
            else if (n === 116) raw.push(9);
            else if (n === 98) raw.push(8);
            else if (n === 102) raw.push(12);
            else if (n === 13) { if (i < len && bodyU8[i] === 10) i++; }
            else if (n === 10) { /* line continuation */ }
            else if (n >= 48 && n <= 55) {
              let oct = String.fromCharCode(n);
              if (i < len && bodyU8[i] >= 48 && bodyU8[i] <= 55) oct += String.fromCharCode(bodyU8[i++]);
              if (i < len && bodyU8[i] >= 48 && bodyU8[i] <= 55) oct += String.fromCharCode(bodyU8[i++]);
              raw.push(parseInt(oct, 8) & 0xFF);
            } else {
              raw.push(n);
            }
          } else if (c === 40) {
            depth++;
            raw.push(c);
          } else if (c === 41) {
            depth--;
            if (depth > 0) raw.push(c);
          } else {
            raw.push(c);
          }
        }
        const enc = rc4Bytes(objKey, new Uint8Array(raw));
        chunks.push(asciiBytes('<' + bytesToHexUpper(enc) + '>'));
        segStart = i;
        continue;
      }

      // Dictionary << / >> vs Hex string <...>
      if (b === 60) {
        if (i + 1 < len && bodyU8[i + 1] === 60) { i += 2; continue; }
        if (i > segStart) chunks.push(bodyU8.subarray(segStart, i));
        i++;
        let hex = '';
        while (i < len && bodyU8[i] !== 62) {
          hex += String.fromCharCode(bodyU8[i++]);
        }
        if (i < len && bodyU8[i] === 62) i++;
        const enc = rc4Bytes(objKey, hexToBytes(hex));
        chunks.push(asciiBytes('<' + bytesToHexUpper(enc) + '>'));
        segStart = i;
        continue;
      }
      if (b === 62 && i + 1 < len && bodyU8[i + 1] === 62) { i += 2; continue; }

      // Check for `stream` keyword right after dict
      if (b === 115 && i + 6 <= len
        && bodyU8[i + 1] === 116 && bodyU8[i + 2] === 114 && bodyU8[i + 3] === 101 && bodyU8[i + 4] === 97 && bodyU8[i + 5] === 109
        && (i === 0 || isWs(bodyU8[i - 1]) || isDelim(bodyU8[i - 1]))
        && (i + 6 < len && (bodyU8[i + 6] === 10 || bodyU8[i + 6] === 13))) {
        let dataStart = i + 6;
        if (bodyU8[dataStart] === 13 && dataStart + 1 < len && bodyU8[dataStart + 1] === 10) dataStart += 2;
        else dataStart += 1;

        // Locate matching `endstream` scanning backwards from end of object body
        let endIdx = -1;
        for (let k = len - 9; k >= dataStart; k--) {
          if (bodyU8[k] === 101 && bodyU8[k + 1] === 110 && bodyU8[k + 2] === 100 && bodyU8[k + 3] === 115
            && bodyU8[k + 4] === 116 && bodyU8[k + 5] === 114 && bodyU8[k + 6] === 101 && bodyU8[k + 7] === 97 && bodyU8[k + 8] === 109) {
            endIdx = k;
            break;
          }
        }
        if (endIdx >= dataStart) {
          let dataEnd = endIdx;
          if (dataEnd >= dataStart + 2 && bodyU8[dataEnd - 2] === 13 && bodyU8[dataEnd - 1] === 10) dataEnd -= 2;
          else if (dataEnd >= dataStart + 1 && (bodyU8[dataEnd - 1] === 10 || bodyU8[dataEnd - 1] === 13)) dataEnd -= 1;

          chunks.push(bodyU8.subarray(segStart, dataStart));
          const encStream = rc4Bytes(objKey, bodyU8.subarray(dataStart, dataEnd));
          chunks.push(encStream);
          chunks.push(bodyU8.subarray(dataEnd, len));
          return concatU8(chunks);
        }
      }
      i++;
    }
    if (segStart < len) chunks.push(bodyU8.subarray(segStart, len));
    return concatU8(chunks);
  }

  function encryptPdfBytes(pdfBytes, opts = {}) {
    const src = pdfBytes instanceof Uint8Array ? pdfBytes : new Uint8Array(pdfBytes);
    const userPass = String(opts.userPassword || '');
    const ownerPass = String(opts.ownerPassword || userPass || 'NillyOwner2026');
    const allowPrint = opts.allowPrint !== false;
    const allowCopy = opts.allowCopy !== false;
    const allowModify = opts.allowModify !== false;
    if (!userPass && !opts.ownerPassword) return src;

    const PAD = new Uint8Array([
      0x28,0xBF,0x4E,0x5E,0x4E,0x75,0x8A,0x41,0x64,0x00,0x4E,0x56,0xFF,0xFA,0x01,0x08,
      0x2E,0x2E,0x00,0xB6,0xD0,0x68,0x3E,0x80,0x2F,0x0C,0xA9,0xFE,0x64,0x53,0x69,0x7A
    ]);
    const padPwd = (str) => {
      const raw = new TextEncoder().encode(str);
      const out = new Uint8Array(32);
      const n = Math.min(32, raw.length);
      out.set(raw.subarray(0, n), 0);
      if (n < 32) out.set(PAD.subarray(0, 32 - n), n);
      return out;
    };

    const fileId = new Uint8Array(16);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(fileId);
    else for (let i = 0; i < 16; i++) fileId[i] = (Math.random() * 256) | 0;

    // Permission flags (ISO 32000-1 Table 22, Revision 3)
    let pBits = 0xFFFFF0C0 >>> 0;
    if (allowPrint) pBits = (pBits | 0x0004 | 0x0800) >>> 0;
    if (allowModify) pBits = (pBits | 0x0008 | 0x0020 | 0x0100 | 0x0400) >>> 0;
    if (allowCopy) pBits = (pBits | 0x0010 | 0x0200) >>> 0;
    const P = (pBits | 0);
    const pBytes = new Uint8Array(4);
    new DataView(pBytes.buffer).setInt32(0, P, true);

    const up = padPwd(userPass);
    const op = padPwd(ownerPass);

    // Algorithm 3: O value
    let h = md5Bytes(op);
    for (let r = 0; r < 50; r++) h = md5Bytes(h);
    const oKey = h.subarray(0, 16);
    let OVal = up;
    for (let i = 0; i < 20; i++) {
      const xk = new Uint8Array(16);
      for (let j = 0; j < 16; j++) xk[j] = oKey[j] ^ i;
      OVal = rc4Bytes(xk, OVal);
    }

    // Algorithm 2: Encryption key (128-bit)
    h = md5Bytes(concatU8([up, OVal, pBytes, fileId]));
    for (let r = 0; r < 50; r++) h = md5Bytes(h.subarray(0, 16));
    const encKey = h.subarray(0, 16);

    // Algorithm 5: U value
    let uEnc = md5Bytes(concatU8([PAD, fileId]));
    for (let i = 0; i < 20; i++) {
      const xk = new Uint8Array(16);
      for (let j = 0; j < 16; j++) xk[j] = encKey[j] ^ i;
      uEnc = rc4Bytes(xk, uEnc);
    }
    const UVal = concatU8([uEnc, new Uint8Array(16)]);

    // Parse all top-level indirect objects & trailer from uncompressed pdf-lib output
    let latin = '';
    for (let off = 0; off < src.length; off += 32768) {
      latin += String.fromCharCode.apply(null, src.subarray(off, Math.min(src.length, off + 32768)));
    }
    const trailerIdx = latin.lastIndexOf('trailer');
    if (trailerIdx < 0) throw new Error('Invalid PDF trailer for encryption');
    const trailerTail = latin.slice(trailerIdx);
    const rootMatch = trailerTail.match(/\/Root\s+(\d+\s+\d+\s+R)/);
    const infoMatch = trailerTail.match(/\/Info\s+(\d+\s+\d+\s+R)/);
    if (!rootMatch) throw new Error('Missing PDF /Root in trailer');

    const objects = new Map();
    let maxObjNum = 0;
    const objHeaderRe = /(?:^|[\r\n])(\d+)\s+(\d+)\s+obj(?=[\r\n\s<\[\/\(])/g;
    let m;
    while ((m = objHeaderRe.exec(latin)) !== null) {
      if (m.index >= trailerIdx) break;
      const objNum = parseInt(m[1], 10);
      const genNum = parseInt(m[2], 10);
      const bodyStart = m.index + m[0].length;
      // Locate matching endobj (skipping inside stream if any)
      let searchFrom = bodyStart;
      const sliceAfter = latin.slice(bodyStart, Math.min(trailerIdx, bodyStart + 4096));
      const streamRel = sliceAfter.search(/[\r\n\s>\]\)]stream(?:\r\n|\n)/);
      const endObjDirect = latin.indexOf('endobj', bodyStart);
      if (streamRel >= 0 && (endObjDirect < 0 || bodyStart + streamRel < endObjDirect)) {
        const esIdx = latin.indexOf('endstream', bodyStart + streamRel + 7);
        if (esIdx >= 0) searchFrom = esIdx + 9;
      }
      const endObjIdx = latin.indexOf('endobj', searchFrom);
      if (endObjIdx < 0 || endObjIdx > trailerIdx) continue;
      if (objNum > maxObjNum) maxObjNum = objNum;
      objects.set(objNum, { objNum, genNum, body: src.subarray(bodyStart, endObjIdx) });
      objHeaderRe.lastIndex = endObjIdx + 6;
    }

    const encryptObjNum = maxObjNum + 1;
    const totalSize = encryptObjNum + 1;
    const outParts = [new Uint8Array([0x25,0x50,0x44,0x46,0x2D,0x31,0x2E,0x34,0x0A,0x25,0xE2,0xE3,0xCF,0xD3,0x0A])];
    let curOff = outParts[0].length;
    const offsets = new Array(totalSize).fill(-1);

    for (let num = 1; num <= maxObjNum; num++) {
      const obj = objects.get(num);
      if (!obj) continue;
      const keyInput = new Uint8Array(21);
      keyInput.set(encKey, 0);
      keyInput[16] = obj.objNum & 0xFF;
      keyInput[17] = (obj.objNum >>> 8) & 0xFF;
      keyInput[18] = (obj.objNum >>> 16) & 0xFF;
      keyInput[19] = obj.genNum & 0xFF;
      keyInput[20] = (obj.genNum >>> 8) & 0xFF;
      const objKey = md5Bytes(keyInput).subarray(0, 16);

      const encBody = encryptPdfObjectBody(obj.body, objKey);
      const hdr = asciiBytes(`${obj.objNum} ${obj.genNum} obj`);
      const ftr = asciiBytes('endobj\n');
      offsets[num] = curOff;
      outParts.push(hdr, encBody, ftr);
      curOff += hdr.length + encBody.length + ftr.length;
    }

    const encDictStr = `${encryptObjNum} 0 obj\n<< /Filter /Standard /V 2 /R 3 /Length 128 /P ${P} /O <${bytesToHexUpper(OVal)}> /U <${bytesToHexUpper(UVal)}> >>\nendobj\n`;
    const encDictBytes = asciiBytes(encDictStr);
    offsets[encryptObjNum] = curOff;
    outParts.push(encDictBytes);
    curOff += encDictBytes.length;

    const xrefOff = curOff;
    let xref = `xref\n0 ${totalSize}\n0000000000 65535 f \n`;
    for (let num = 1; num < totalSize; num++) {
      if (offsets[num] >= 0) xref += String(offsets[num]).padStart(10, '0') + ' 00000 n \n';
      else xref += '0000000000 65535 f \n';
    }
    const idHex = bytesToHexUpper(fileId);
    const infoPart = infoMatch ? ` /Info ${infoMatch[1]}` : '';
    xref += `trailer\n<< /Size ${totalSize} /Root ${rootMatch[1]}${infoPart} /ID [<${idHex}> <${idHex}>] /Encrypt ${encryptObjNum} 0 R >>\nstartxref\n${xrefOff}\n%%EOF\n`;
    outParts.push(asciiBytes(xref));
    return concatU8(outParts);
  }

  // Standard PKWARE ZipCrypto password-protected ZIP (Windows Explorer / WinRAR / 7-Zip / NillyZip compatible!)
  const CRC32_TBL = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32Bytes(u8) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u8.length; i++) c = CRC32_TBL[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function createEncryptedZipBytes(files, password) {
    const pwdBytes = new TextEncoder().encode(String(password || ''));
    const useEnc = pwdBytes.length > 0;
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const file of (files || [])) {
      const nameU8 = new TextEncoder().encode(String(file.name || 'export.bin'));
      const raw = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes);
      const crc = crc32Bytes(raw);
      let payload = raw;

      if (useEnc) {
        let k0 = 0x12345678, k1 = 0x23456789, k2 = 0x34567890;
        const upd = (b) => {
          k0 = (CRC32_TBL[(k0 ^ b) & 0xFF] ^ (k0 >>> 8)) >>> 0;
          k1 = (Math.imul((k1 + (k0 & 0xFF)) >>> 0, 134775813) + 1) >>> 0;
          k2 = (CRC32_TBL[(k2 ^ (k1 >>> 24)) & 0xFF] ^ (k2 >>> 8)) >>> 0;
        };
        const decByte = () => {
          const t = (k2 | 2) & 0xFFFF;
          return ((t * (t ^ 1)) >>> 8) & 0xFF;
        };
        for (let i = 0; i < pwdBytes.length; i++) upd(pwdBytes[i]);

        const hdr12 = new Uint8Array(12);
        if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(hdr12);
        else for (let i = 0; i < 11; i++) hdr12[i] = (Math.random() * 256) | 0;
        hdr12[11] = (crc >>> 24) & 0xFF; // Standard PKWARE check byte!

        payload = new Uint8Array(12 + raw.length);
        for (let i = 0; i < 12; i++) {
          const p = hdr12[i];
          payload[i] = p ^ decByte();
          upd(p);
        }
        for (let i = 0; i < raw.length; i++) {
          const p = raw[i];
          payload[12 + i] = p ^ decByte();
          upd(p);
        }
      }

      const flags = 0x0800 | (useEnc ? 0x0001 : 0);
      const lh = new Uint8Array(30);
      const ldv = new DataView(lh.buffer);
      ldv.setUint32(0, 0x04034B50, true);
      ldv.setUint16(4, 20, true);
      ldv.setUint16(6, flags, true);
      ldv.setUint16(8, 0, true); // STORE
      ldv.setUint32(14, crc, true);
      ldv.setUint32(18, payload.length, true);
      ldv.setUint32(22, raw.length, true);
      ldv.setUint16(26, nameU8.length, true);

      localParts.push(lh, nameU8, payload);

      const ch = new Uint8Array(46);
      const cdv = new DataView(ch.buffer);
      cdv.setUint32(0, 0x02014B50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint16(8, flags, true);
      cdv.setUint16(10, 0, true);
      cdv.setUint32(16, crc, true);
      cdv.setUint32(20, payload.length, true);
      cdv.setUint32(24, raw.length, true);
      cdv.setUint16(28, nameU8.length, true);
      cdv.setUint32(42, offset, true);

      centralParts.push(ch, nameU8);
      offset += lh.length + nameU8.length + payload.length;
    }

    const centralBytes = concatU8(centralParts);
    const eocd = new Uint8Array(22);
    const edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054B50, true);
    edv.setUint16(8, files.length, true);
    edv.setUint16(10, files.length, true);
    edv.setUint32(12, centralBytes.length, true);
    edv.setUint32(16, offset, true);
    return concatU8([...localParts, centralBytes, eocd]);
  }

  // ==========================================================================
  // PURE VECTOR ANNOTATION WRITER FOR FINAL SAVE (pdf-lib native operators!)
  // ==========================================================================
  function isWinAnsiSafe(str) {
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c === 10 || c === 13 || c === 9) continue;
      if (c < 32 || (c > 126 && c < 160) || c > 255) return false;
    }
    return true;
  }

  global.NillyPdfEditor = {
    scanPageObjects,
    applyMutationsToPdfBytes,
    hasAnyMutations,
    convertPdfColorSpace,
    encryptPdfBytes,
    createEncryptedZipBytes,
    rgb01ToCmyk01,
    cmyk01ToRgb01,
    rgb01ToGray01,
    pdfPtToNorm,
    normToPdfPt,
    hexToRgb01,
    isWinAnsiSafe,
    fmtPdfNum
  };
})(window);
