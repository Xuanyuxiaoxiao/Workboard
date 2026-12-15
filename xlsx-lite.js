/* ============ 轻量离线 Excel (.xlsx / .csv) 读写模块（零外部依赖） ============ */
(function (global) {
  const te = new TextEncoder();
  const td = new TextDecoder('utf-8');

  // CRC32 查表
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  // 打包无压缩 ZIP (Store, method=0)
  function buildZip(entries) {
    const locals = [], centrals = [];
    let offset = 0;
    for (const { name, data } of entries) {
      const nameB = te.encode(name);
      const dataB = typeof data === 'string' ? te.encode(data) : data;
      const crc = crc32(dataB);
      const lh = new Uint8Array(30 + nameB.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8
      lv.setUint16(8, 0, true); // Store
      lv.setUint32(14, crc, true);
      lv.setUint32(18, dataB.length, true);
      lv.setUint32(22, dataB.length, true);
      lv.setUint16(26, nameB.length, true);
      lh.set(nameB, 30);
      locals.push(lh, dataB);

      const ch = new Uint8Array(46 + nameB.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, dataB.length, true);
      cv.setUint32(24, dataB.length, true);
      cv.setUint16(28, nameB.length, true);
      cv.setUint32(42, offset, true);
      ch.set(nameB, 46);
      centrals.push(ch);
      offset += lh.length + dataB.length;
    }
    const centralLen = centrals.reduce((a, b) => a + b.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralLen, true);
    ev.setUint32(16, offset, true);

    const out = new Uint8Array(offset + centralLen + 22);
    let pos = 0;
    for (const part of [...locals, ...centrals, eocd]) { out.set(part, pos); pos += part.length; }
    return out;
  }

  // 解压 ZIP（支持 Store 与 Deflate）
  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('当前浏览器不支持内置解压，请升级浏览器或另存为 CSV 后导入');
    }
    const ds = new DecompressionStream('deflate-raw');
    const w = ds.writable.getWriter();
    w.write(bytes);
    w.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(buf);
  }

  async function readZip(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const view = new DataView(arrayBuffer);
    // 查找 EOCD
    let eocdPos = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocdPos = i; break; }
    }
    if (eocdPos < 0) throw new Error('不是有效的 Excel (.xlsx) 文件');
    const total = view.getUint16(eocdPos + 10, true);
    let cdPos = view.getUint32(eocdPos + 16, true);
    const files = {};
    for (let i = 0; i < total; i++) {
      if (view.getUint32(cdPos, true) !== 0x02014b50) break;
      const method = view.getUint16(cdPos + 10, true);
      const compSize = view.getUint32(cdPos + 20, true);
      const nameLen = view.getUint16(cdPos + 28, true);
      const extraLen = view.getUint16(cdPos + 30, true);
      const commentLen = view.getUint16(cdPos + 32, true);
      const localOff = view.getUint32(cdPos + 42, true);
      const name = td.decode(bytes.subarray(cdPos + 46, cdPos + 46 + nameLen));
      cdPos += 46 + nameLen + extraLen + commentLen;

      const lNameLen = view.getUint16(localOff + 26, true);
      const lExtraLen = view.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const raw = bytes.subarray(dataStart, dataStart + compSize);
      if (method === 0) files[name] = raw;
      else if (method === 8) files[name] = await inflateRaw(raw);
    }
    return files;
  }

  // XML 工具
  const xEsc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function colLetter(idx) {
    let s = '', n = idx + 1;
    while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }
  function colIndex(ref) {
    const m = /^([A-Z]+)/i.exec(ref || '');
    if (!m) return -1;
    let n = 0;
    for (const ch of m[1].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }

  // 生成多 Sheet .xlsx Blob（带表头样式和列宽）
  // sheets: [{ name, cols: [width...], rows: [[val...], ...] }]
  function createXlsxBlob(sheets) {
    const entries = [];
    const overrides = sheets.map((_, i) =>
      `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    ).join('');
    entries.push({
      name: '[Content_Types].xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        `${overrides}</Types>`,
    });
    entries.push({
      name: '_rels/.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
        `</Relationships>`,
    });
    const wbSheets = sheets.map((s, i) => `<sheet name="${xEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('');
    entries.push({
      name: 'xl/workbook.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<sheets>${wbSheets}</sheets></workbook>`,
    });
    const wbRels = sheets.map((_, i) =>
      `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    ).join('') +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`;
    entries.push({
      name: 'xl/_rels/workbook.xml.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wbRels}</Relationships>`,
    });
    // 样式：xf 0 普通，xf 1 表头（靛蓝底白字加粗），xf 2 说明行（浅灰斜体）
    entries.push({
      name: 'xl/styles.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        `<fonts count="3">` +
        `<font><sz val="11"/><name val="Microsoft YaHei"/></font>` +
        `<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font>` +
        `<font><i/><sz val="10"/><color rgb="FF64748B"/><name val="Microsoft YaHei"/></font>` +
        `</fonts>` +
        `<fills count="4">` +
        `<fill><patternFill patternType="none"/></fill>` +
        `<fill><patternFill patternType="gray125"/></fill>` +
        `<fill><patternFill patternType="solid"><fgColor rgb="FF4F46E5"/><bgColor indexed="64"/></patternFill></fill>` +
        `<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>` +
        `</fills>` +
        `<borders count="2">` +
        `<border><left/><right/><top/><bottom/><diagonal/></border>` +
        `<border><left style="thin"><color rgb="FFE2E8F0"/></left><right style="thin"><color rgb="FFE2E8F0"/></right><top style="thin"><color rgb="FFE2E8F0"/></top><bottom style="thin"><color rgb="FFE2E8F0"/></bottom><diagonal/></border>` +
        `</borders>` +
        `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
        `<cellXfs count="3">` +
        `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"><alignment vertical="center"/></xf>` +
        `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>` +
        `<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center"/></xf>` +
        `</cellXfs></styleSheet>`,
    });

    sheets.forEach((sh, si) => {
      const colsXml = sh.cols && sh.cols.length
        ? `<cols>${sh.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
        : '';
      const rowsXml = sh.rows.map((row, rIdx) => {
        const styleId = rIdx === 0 ? 1 : (sh.hintRow && rIdx === sh.hintRow ? 2 : 0);
        const ht = rIdx === 0 ? ' ht="26" customHeight="1"' : ' ht="22" customHeight="1"';
        const cells = row.map((val, cIdx) => {
          const ref = colLetter(cIdx) + (rIdx + 1);
          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<c r="${ref}" s="${styleId}"><v>${val}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr" s="${styleId}"><is><t>${xEsc(val)}</t></is></c>`;
        }).join('');
        return `<row r="${rIdx + 1}"${ht}>${cells}</row>`;
      }).join('');
      entries.push({
        name: `xl/worksheets/sheet${si + 1}.xml`,
        data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
          `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
          `${colsXml}<sheetData>${rowsXml}</sheetData></worksheet>`,
      });
    });

    const zipBytes = buildZip(entries);
    return new Blob([zipBytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  // 解析 Excel 日期序列号为 YYYY-MM-DD
  function excelSerialToDate(n) {
    const ms = Math.round((n - 25569) * 86400000);
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }

  // 解析 .xlsx 为 [{ name, rows: string[][] }]
  async function parseXlsx(arrayBuffer) {
    const files = await readZip(arrayBuffer);
    const parser = new DOMParser();
    const parseXml = key => {
      const b = files[key];
      if (!b) return null;
      return parser.parseFromString(td.decode(b), 'application/xml');
    };

    // 读取 sharedStrings
    const shared = [];
    const ssDoc = parseXml('xl/sharedStrings.xml');
    if (ssDoc) {
      for (const si of ssDoc.getElementsByTagName('si')) {
        const ts = si.getElementsByTagName('t');
        let text = '';
        for (const t of ts) text += t.textContent || '';
        shared.push(text);
      }
    }

    // 读取 workbook 和 rels，映射 sheet 名称到文件路径
    const wbDoc = parseXml('xl/workbook.xml');
    const relDoc = parseXml('xl/_rels/workbook.xml.rels');
    const relMap = {};
    if (relDoc) {
      for (const r of relDoc.getElementsByTagName('Relationship')) {
        relMap[r.getAttribute('Id')] = r.getAttribute('Target');
      }
    }
    const sheetEntries = [];
    if (wbDoc) {
      for (const s of wbDoc.getElementsByTagName('sheet')) {
        const name = s.getAttribute('name') || 'Sheet';
        const rId = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
        let target = relMap[rId] || '';
        target = target.replace(/^\/+/, '');
        if (target && !target.startsWith('xl/')) target = 'xl/' + target;
        sheetEntries.push({ name, target });
      }
    }
    if (!sheetEntries.length) {
      Object.keys(files).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k)).sort()
        .forEach((target, i) => sheetEntries.push({ name: 'Sheet' + (i + 1), target }));
    }

    const result = [];
    for (const se of sheetEntries) {
      const doc = parseXml(se.target);
      if (!doc) continue;
      const rows = [];
      for (const rowEl of doc.getElementsByTagName('row')) {
        const row = [];
        for (const c of rowEl.getElementsByTagName('c')) {
          const ref = c.getAttribute('r');
          const idx = colIndex(ref);
          const pos = idx >= 0 ? idx : row.length;
          const t = c.getAttribute('t');
          let val = '';
          if (t === 's') {
            const v = c.getElementsByTagName('v')[0]?.textContent;
            val = v != null ? (shared[Number(v)] ?? '') : '';
          } else if (t === 'inlineStr') {
            const ts = c.getElementsByTagName('t');
            for (const tn of ts) val += tn.textContent || '';
          } else if (t === 'b') {
            val = c.getElementsByTagName('v')[0]?.textContent === '1' ? 'TRUE' : 'FALSE';
          } else {
            val = c.getElementsByTagName('v')[0]?.textContent ?? '';
          }
          row[pos] = String(val).trim();
        }
        // 补齐空洞
        for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = '';
        if (row.some(v => v !== '')) rows.push(row);
      }
      result.push({ name: se.name, rows });
    }
    return result;
  }

  // 解析 CSV 文本
  function parseCsv(text) {
    const clean = text.replace(/^\uFEFF/, '');
    const rows = [];
    let row = [], cur = '', inQ = false;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQ) {
        if (ch === '"' && clean[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') inQ = false;
        else cur += ch;
      } else {
        if (ch === '"') inQ = true;
        else if (ch === ',') { row.push(cur.trim()); cur = ''; }
        else if (ch === '\r' || ch === '\n') {
          if (ch === '\r' && clean[i + 1] === '\n') i++;
          row.push(cur.trim());
          if (row.some(v => v !== '')) rows.push(row);
          row = []; cur = '';
        } else cur += ch;
      }
    }
    if (cur !== '' || row.length) {
      row.push(cur.trim());
      if (row.some(v => v !== '')) rows.push(row);
    }
    return [{ name: 'CSV', rows }];
  }

  global.XlsxLite = { createXlsxBlob, parseXlsx, parseCsv, excelSerialToDate };
})(window);
