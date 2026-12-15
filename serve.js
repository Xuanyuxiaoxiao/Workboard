// 工作管理看板 - 本地服务器
// 用法：node serve.js [--open]   然后访问 http://127.0.0.1:8765
// 数据保存在同目录的 data.json，每天自动备份到 backups/ 目录（保留最近 30 份）
const http = require('http'), fs = require('fs'), path = require('path'), { exec } = require('child_process');
const root = __dirname, port = process.env.PORT || 8765;
const url = `http://127.0.0.1:${port}`;
const DATA = path.join(root, 'data.json');
const BACKUP_DIR = path.join(root, 'backups');
const KEEP_BACKUPS = 30;
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const openBrowser = () => exec(process.platform === 'win32' ? `start "" "${url}"` : `open "${url}"`);
const pad = n => String(n).padStart(2, '0');
const stamp = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

function backup() {
  if (!fs.existsSync(DATA)) return;
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  fs.copyFileSync(DATA, path.join(BACKUP_DIR, `data-${stamp()}.json`)); // 每天一份，当天覆盖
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
        fs.renameSync(tmp, DATA); // 先写临时文件再替换，避免写一半损坏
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

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/api/data') return handleApi(req, res);
  if (p === '/') p = '/index.html';
  const file = path.join(root, path.normalize(p));
  if (!file.startsWith(root) || /[\\/](data\.json|backups)/.test(p)) return send(res, 403, 'Forbidden', 'text/plain');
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
