// 工作管理看板 - 本地服务器
// 用法：node serve.js [--open]   然后访问 http://127.0.0.1:8765
// 数据保存在同目录的 data.json，每天自动备份到 backups/ 目录（保留最近 30 份）
// 问题反馈保存在同目录的 问题反馈记录.xlsx（每次提交自动追加新行）
const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib'), { exec } = require('child_process');
const root = __dirname, port = process.env.PORT || 8765;
const url = `http://127.0.0.1:${port}`;
const DATA = path.join(root, 'data.json');
const FEEDBACK_XLSX = path.join(root, '问题反馈记录.xlsx');
const BACKUP_DIR = path.join(root, 'backups');
const KEEP_BACKUPS = 30;
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const openBrowser = () => exec(process.platform === 'win32' ? `start "" "${url}"` : `open "${url}"`);
const pad = n => String(n).padStart(2, '0');
const stamp = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const nowStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };

/* ---------- 轻量标准 .xlsx 读写（用于 问题反馈记录.xlsx 追加） ---------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function buildZip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nb = Buffer.from(name, 'utf8');
    const db = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
    const crc = crc32(db);
    const lh = Buffer.alloc(30 + nb.length);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(0, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(db.length, 18);
    lh.writeUInt32LE(db.length, 22);
    lh.writeUInt16LE(nb.length, 26);
    nb.copy(lh, 30);
    locals.push(lh, db);

    const ch = Buffer.alloc(46 + nb.length);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(0, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(db.length, 20);
    ch.writeUInt32LE(db.length, 24);
    ch.writeUInt16LE(nb.length, 28);
    ch.writeUInt32LE(offset, 42);
    nb.copy(ch, 46);
    centrals.push(ch);
    offset += lh.length + db.length;
  }
  const cLen = centrals.reduce((a, b) => a + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cLen, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, eocd]);
}
function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return {};
  const total = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let i = 0; i < total; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOff = buf.readUInt32LE(pos + 42);
    const name = buf.toString('utf8', pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(start, start + compSize);
    if (method === 0) files[name] = raw;
    else if (method === 8) files[name] = zlib.inflateRawSync(raw);
  }
  return files;
}
const xEsc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const xUnesc = s => String(s ?? '').replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
function colIdx(ref) {
  const m = /^([A-Z]+)/i.exec(ref || '');
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
function colLet(i) {
  let s = '', n = i + 1;
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

const FB_HEADERS = ['编号', '提交时间', '问题类型', '涉及页面', '问题标题', '详细描述', '处理状态'];
const FB_COLS = [12, 20, 14, 14, 28, 48, 12];

function readFeedbackRows() {
  if (!fs.existsSync(FEEDBACK_XLSX)) return [];
  try {
    const files = readZip(fs.readFileSync(FEEDBACK_XLSX));
    const shared = [];
    if (files['xl/sharedStrings.xml']) {
      const ss = files['xl/sharedStrings.xml'].toString('utf8');
      for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
        const parts = [...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(x => xUnesc(x[1]));
        shared.push(parts.join(''));
      }
    }
    const sheetKey = Object.keys(files).find(k => /^xl\/worksheets\/sheet1\.xml$/i.test(k));
    if (!sheetKey) return [];
    const xml = files[sheetKey].toString('utf8');
    const rows = [];
    for (const rm of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const row = [];
      for (const cm of rm[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
        const attrs = cm[1], body = cm[2];
        const ref = /r="([^"]+)"/.exec(attrs)?.[1];
        const t = /t="([^"]+)"/.exec(attrs)?.[1];
        const idx = colIdx(ref);
        const pos = idx >= 0 ? idx : row.length;
        let val = '';
        if (t === 's') {
          const v = /<v>([^<]*)<\/v>/.exec(body)?.[1];
          val = v != null ? (shared[Number(v)] ?? '') : '';
        } else if (t === 'inlineStr') {
          val = [...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(x => xUnesc(x[1])).join('');
        } else {
          val = xUnesc(/<v>([^<]*)<\/v>/.exec(body)?.[1] ?? '');
        }
        row[pos] = val;
      }
      if (row.some(v => v && String(v).trim() !== '')) rows.push(row);
    }
    // 跳过表头行
    return rows.slice(1).map(r => ({
      id: r[0] || '', time: r[1] || '', type: r[2] || '', page: r[3] || '',
      title: r[4] || '', desc: r[5] || '', status: r[6] || '待处理',
    }));
  } catch (e) {
    return [];
  }
}

function writeFeedbackRows(items) {
  const allRows = [FB_HEADERS, ...items.map(it => [it.id, it.time, it.type, it.page, it.title, it.desc, it.status || '待处理'])];
  const colsXml = `<cols>${FB_COLS.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`;
  const rowsXml = allRows.map((row, ri) => {
    const s = ri === 0 ? 1 : 0;
    const ht = ri === 0 ? ' ht="26" customHeight="1"' : ' ht="24" customHeight="1"';
    const cells = row.map((v, ci) => `<c r="${colLet(ci)}${ri + 1}" t="inlineStr" s="${s}"><is><t xml:space="preserve">${xEsc(v)}</t></is></c>`).join('');
    return `<row r="${ri + 1}"${ht}>${cells}</row>`;
  }).join('');
  const entries = [
    {
      name: '[Content_Types].xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    },
    {
      name: '_rels/.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      name: 'xl/workbook.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="问题反馈记录" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    {
      name: 'xl/styles.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Microsoft YaHei"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF4F46E5"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFE2E8F0"/></left><right style="thin"><color rgb="FFE2E8F0"/></right><top style="thin"><color rgb="FFE2E8F0"/></top><bottom style="thin"><color rgb="FFE2E8F0"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf></cellXfs></styleSheet>`,
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${colsXml}<sheetData>${rowsXml}</sheetData></worksheet>`,
    },
  ];
  const buf = buildZip(entries);
  const tmp = FEEDBACK_XLSX + '.tmp';
  fs.writeFileSync(tmp, buf);
  try {
    fs.renameSync(tmp, FEEDBACK_XLSX);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch {}
    const err = new Error('文件「问题反馈记录.xlsx」正被其他程序占用，请先在 Excel 中关闭它后再提交');
    err.code = 'LOCKED';
    throw err;
  }
}

/* ---------- 备份与接口 ---------- */
function backup() {
  if (!fs.existsSync(DATA)) return;
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  fs.copyFileSync(DATA, path.join(BACKUP_DIR, `data-${stamp()}.json`));
  const files = fs.readdirSync(BACKUP_DIR).filter(f => /^data-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  files.slice(0, Math.max(0, files.length - KEEP_BACKUPS)).forEach(f => fs.unlinkSync(path.join(BACKUP_DIR, f)));
}

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function handleApi(req, res) {
  if (req.method === 'GET') {
    if (!fs.existsSync(DATA)) return send(res, 404, '{"error":"no data"}');
    return send(res, 200, fs.readFileSync(DATA, 'utf8'));
  }
  if (req.method === 'PUT' || req.method === 'POST') {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', c => { body += c; if (body.length > 50 * 1024 * 1024) req.destroy(); });
    req.on('end', () => {
      try {
        const d = JSON.parse(body);
        if (!Array.isArray(d.projects) || !Array.isArray(d.tasks)) throw new Error('数据格式不正确');
        const tmp = DATA + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(d, null, 2), 'utf8');
        fs.renameSync(tmp, DATA);
        backup();
        send(res, 200, JSON.stringify({ ok: true, savedAt: new Date().toISOString() }));
      } catch (e) {
        send(res, 400, JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return;
  }
  send(res, 405, '{"error":"method not allowed"}');
}

function handleFeedback(req, res) {
  if (req.method === 'GET') {
    const items = readFeedbackRows();
    return send(res, 200, JSON.stringify({ ok: true, file: '问题反馈记录.xlsx', path: FEEDBACK_XLSX, items }));
  }
  if (req.method === 'POST') {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', c => { body += c; if (body.length > 5 * 1024 * 1024) req.destroy(); });
    req.on('end', () => {
      try {
        const d = JSON.parse(body);
        const title = String(d.title || '').trim();
        const desc = String(d.desc || '').trim();
        if (!title && !desc) throw new Error('请填写问题标题或详细描述');
        const items = readFeedbackRows();
        const nextNum = items.length + 1;
        const item = {
          id: 'FB-' + String(nextNum).padStart(3, '0'),
          time: nowStr(),
          type: String(d.type || '功能建议').trim(),
          page: String(d.page || '通用').trim(),
          title: title || desc.slice(0, 30),
          desc,
          status: '待处理',
        };
        items.push(item);
        writeFeedbackRows(items);
        send(res, 200, JSON.stringify({ ok: true, item, total: items.length, path: FEEDBACK_XLSX }));
      } catch (e) {
        send(res, e.code === 'LOCKED' ? 423 : 400, JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return;
  }
  send(res, 405, '{"error":"method not allowed"}');
}

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/api/data') return handleApi(req, res);
  if (p === '/api/feedback') return handleFeedback(req, res);
  if (p === '/api/feedback/download') {
    if (!fs.existsSync(FEEDBACK_XLSX)) return send(res, 404, '{"error":"暂无反馈记录"}');
    const data = fs.readFileSync(FEEDBACK_XLSX);
    res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('问题反馈记录.xlsx')}`,
      'Cache-Control': 'no-store',
    });
    return res.end(data);
  }
  if (p === '/') p = '/index.html';
  const file = path.join(root, path.normalize(p));
  if (!file.startsWith(root) || /[\\/](data\.json|backups|问题反馈记录\.xlsx)/.test(p)) return send(res, 403, 'Forbidden', 'text/plain');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    res.writeHead(200, { 'Content-Type': (types[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8' });
    res.end(data);
  });
});

server.on('error', e => {
  if (e.code === 'EADDRINUSE') {
    console.log(`看板服务已在运行：${url}`);
    if (process.argv.includes('--open')) openBrowser();
    setTimeout(() => process.exit(0), 500);
  } else { console.error(e); process.exit(1); }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`工作管理看板已启动：${url}`);
  console.log(`数据文件：${DATA}`);
  console.log('关闭此窗口即停止服务（数据已实时保存）');
  if (process.argv.includes('--open')) openBrowser();
});
