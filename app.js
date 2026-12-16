/* ============ 工作管理看板 - 纯前端，数据存储于 localStorage ============ */
const STORE_KEY = 'workboard.v1';
const STATUS = {
  todo:    { label: '未开始', color: '#94a3b8' },
  doing:   { label: '进行中', color: '#3b82f6' },
  blocked: { label: '受阻',   color: '#ef4444' },
  review:  { label: '待验收', color: '#f59e0b' },
  done:    { label: '已完成', color: '#10b981' },
};
const PRIORITY = {
  high:   { label: '高', color: '#ef4444', w: 3 },
  medium: { label: '中', color: '#f59e0b', w: 2 },
  low:    { label: '低', color: '#10b981', w: 1 },
};
const COLORS = ['#6366f1', '#3b82f6', '#06b6d4', '#10b981', '#84cc16', '#f59e0b', '#f97316', '#ef4444', '#ec4899', '#8b5cf6', '#64748b'];
const VIEW_META = {
  dashboard: ['总览', '所有项目与任务的整体进展'],
  calendar: ['日历计划', '按日历查看工作计划安排，点击日期可新建任务'],
  tasks: ['任务跟踪', '拖拽卡片更新状态，点击任务记录进展'],
  gantt: ['甘特图', '按时间轴查看所有项目和任务的进度'],
  projects: ['项目', '管理项目并查看各项目完成情况'],
};

/* ---------- 工具函数 ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const pad = n => String(n).padStart(2, '0');
const fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return fmt(d); };
const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
const today = () => fmt(new Date());
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const md = s => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}`; };
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const timeAgo = iso => {
  const m = Math.floor((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} 天前`;
  return new Date(iso).toLocaleDateString('zh-CN');
};
const fmtTime = iso => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const hashColor = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
const toast = msg => { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show'), 2000); };

/* ---------- 数据 ---------- */
// 存储策略：通过 serve.js 启动时，数据实时写入本地文件 data.json；浏览器 localStorage 仅作缓存/备用
let state = loadLocal();
let fileMode = false, saveTimer = null, pendingSave = false;
const isValid = d => d && Array.isArray(d.projects) && Array.isArray(d.tasks);
function loadLocal() {
  try { const s = JSON.parse(localStorage.getItem(STORE_KEY)); if (isValid(s)) return s; } catch (e) {}
  return seed();
}
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
  if (!fileMode) return;
  pendingSave = true;
  setSyncStatus('saving');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => pushToFile(), 300);
}
async function pushToFile(keepalive = false) {
  pendingSave = false;
  try {
    const r = await fetch('/api/data', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state), keepalive });
    if (!r.ok) throw new Error();
    setSyncStatus('saved');
  } catch (e) {
    pendingSave = true;
    setSyncStatus('error');
  }
}
async function initStorage() {
  if (location.protocol === 'file:') return setSyncStatus('local');
  try {
    const r = await fetch('/api/data', { cache: 'no-store' });
    if (r.ok) {
      const d = await r.json();
      if (isValid(d)) { state = d; localStorage.setItem(STORE_KEY, JSON.stringify(d)); }
      fileMode = true; setSyncStatus('saved'); render();
    } else if (r.status === 404) {
      fileMode = true; await pushToFile(); // 首次使用：把浏览器里已有的数据迁移到文件
      render();
    } else setSyncStatus('local');
  } catch (e) { setSyncStatus('local'); }
}
function setSyncStatus(s) {
  const el = document.getElementById('sync-status');
  if (!el) return;
  const map = {
    saved: ['ok', '● 已保存到本地文件', '数据保存在看板目录下的 data.json，每天自动备份到 backups/'],
    saving: ['ing', '○ 正在保存…', ''],
    error: ['err', '● 保存失败，点击重试', '无法连接本地服务，请确认「启动看板.bat」窗口未关闭'],
    local: ['warn', '● 仅保存在浏览器', '请双击「启动看板.bat」打开看板，数据才会保存到本地文件'],
  };
  const [cls, text, tip] = map[s];
  el.className = 'sync ' + cls; el.textContent = text; el.title = tip;
}
window.addEventListener('beforeunload', () => { if (fileMode && pendingSave) { clearTimeout(saveTimer); pushToFile(true); } });

function seed() {
  const T = today();
  const ago = (days, h = 10) => { const d = new Date(); d.setDate(d.getDate() - days); d.setHours(h, 0, 0, 0); return d.toISOString(); };
  const projects = [
    { id: 'p1', name: '官网改版', color: '#6366f1', desc: '公司官网整体视觉与内容改版，提升转化率。' },
    { id: 'p2', name: '移动 App 2.0', color: '#06b6d4', desc: 'App 新版本迭代：会员体系、消息中心、性能优化。' },
    { id: 'p3', name: '年度市场活动', color: '#f97316', desc: '年终客户答谢会及线上推广活动策划执行。' },
    { id: 'p4', name: '内部系统运维', color: '#10b981', desc: 'OA、CRM 系统日常维护与数据迁移。' },
  ];
  let n = 0;
  const t = (title, projectId, status, priority, assignee, s, dur, progress, logs = [], desc = '') => ({
    id: 't' + (++n), title, projectId, status, priority, assignee,
    start: addDays(T, s), due: addDays(T, s + dur), progress, desc,
    logs: logs.map(([d, text, type = 'note']) => ({ id: uid(), time: ago(d), text, type })),
    createdAt: ago(20), updatedAt: logs.length ? ago(logs[0][0]) : ago(15),
  });
  const tasks = [
    t('需求调研与竞品分析', 'p1', 'done', 'high', '张伟', -18, 5, 100, [[12, '状态：进行中 → 已完成', 'system'], [14, '完成 8 家竞品分析报告，已发群共享。']], '输出竞品分析报告与改版需求清单'),
    t('首页视觉设计稿', 'p1', 'review', 'high', '李娜', -10, 9, 90, [[1, '设计稿已提交，等待产品确认。'], [4, '进度：60% → 80%', 'system']]),
    t('前端页面开发', 'p1', 'doing', 'high', '王强', -3, 12, 35, [[0, '首页与导航组件完成，开始产品页。'], [2, '搭建项目脚手架，接入组件库。']]),
    t('内容文案撰写', 'p1', 'doing', 'medium', '赵敏', -5, 8, 50, [[1, '关于我们、产品介绍文案已完成初稿。']]),
    t('SEO 优化与上线', 'p1', 'todo', 'medium', '王强', 10, 5, 0),
    t('会员体系接口设计', 'p2', 'done', 'high', '陈杰', -15, 6, 100, [[8, '接口文档评审通过。']]),
    t('消息中心开发', 'p2', 'doing', 'high', '刘洋', -7, 11, 60, [[0, '推送通道联调完成，剩余已读状态同步。'], [3, '进度：30% → 50%', 'system']]),
    t('性能优化：启动速度', 'p2', 'blocked', 'medium', '陈杰', -6, 6, 30, [[1, '依赖的 SDK 升级版本尚未发布，暂时受阻。']], '冷启动时间目标 < 1.5s'),
    t('UI 走查与 Bug 修复', 'p2', 'todo', 'medium', '李娜', 5, 6, 0),
    t('提交应用商店审核', 'p2', 'todo', 'high', '刘洋', 13, 3, 0),
    t('活动方案策划', 'p3', 'done', 'high', '赵敏', -20, 6, 100, [[13, '方案已获管理层批准。']]),
    t('场地与供应商确认', 'p3', 'doing', 'high', '孙丽', -8, 7, 70, [[2, '场地合同已签，餐饮供应商比价中。']]),
    t('邀请函设计与发放', 'p3', 'doing', 'medium', '李娜', -2, 6, 40, [[0, '设计定稿，已发放 120 份。']]),
    t('线上推广物料', 'p3', 'todo', 'low', '孙丽', 3, 8, 0),
    t('CRM 数据迁移', 'p4', 'doing', 'high', '周鹏', -12, 10, 75, [[1, '历史客户数据迁移完成 75%。'], [5, '迁移脚本测试通过。']]),
    t('OA 系统权限梳理', 'p4', 'review', 'low', '周鹏', -4, 5, 95, [[0, '权限清单已整理，待部门负责人确认。']]),
    t('服务器安全巡检', 'p4', 'todo', 'medium', '周鹏', 1, 2, 0),
    t('月度运维报告', 'p4', 'todo', 'low', '周鹏', 14, 2, 0),
  ];
  return { projects, tasks };
}

/* ---------- 计算 ---------- */
const projectOf = id => state.projects.find(p => p.id === id) || { id: '', name: '未分配', color: '#94a3b8' };
const isOverdue = t => t.status !== 'done' && t.due < today();
const taskProgress = t => (t.status === 'done' ? 100 : +t.progress || 0);
function projectStats(pid) {
  const ts = state.tasks.filter(t => t.projectId === pid);
  const total = ts.length;
  const done = ts.filter(t => t.status === 'done').length;
  const progress = total ? Math.round(ts.reduce((a, t) => a + taskProgress(t), 0) / total) : 0;
  const by = {}; Object.keys(STATUS).forEach(k => (by[k] = ts.filter(t => t.status === k).length));
  const overdue = ts.filter(isOverdue).length;
  const starts = ts.map(t => t.start).sort(), dues = ts.map(t => t.due).sort();
  return { ts, total, done, progress, by, overdue, start: starts[0], end: dues[dues.length - 1], members: [...new Set(ts.map(t => t.assignee).filter(Boolean))] };
}
function matchSearch(t) {
  const q = $('#search').value.trim().toLowerCase();
  if (!q) return true;
  return [t.title, t.assignee, t.desc, projectOf(t.projectId).name].some(v => String(v || '').toLowerCase().includes(q));
}

/* ---------- 视图切换 ---------- */
let currentView = 'dashboard';
function switchView(v) {
  if (currentView === 'tasks' && v !== 'tasks' && (batchMode || selectedIds.size)) {
    batchMode = false; selectedIds.clear();
  }
  currentView = v;
  $$('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  $$('.view').forEach(s => s.classList.toggle('active', s.id === 'view-' + v));
  $('#view-title').textContent = VIEW_META[v][0];
  $('#view-sub').textContent = VIEW_META[v][1];
  render();
}
function render() {
  renderSidebar();
  ({ dashboard: renderDashboard, calendar: renderCalendar, tasks: renderTasks, gantt: renderGantt, projects: renderProjects })[currentView]();
}

/* ---------- 侧边栏 ---------- */
function renderSidebar() {
  const od = state.tasks.filter(isOverdue).length;
  $('#badge-overdue').textContent = od || '';
  $('#count-tasks').textContent = state.tasks.filter(t => t.status !== 'done').length || '';
  $('#count-projects').textContent = state.projects.length || '';
  $('#side-projects').innerHTML = state.projects.map(p => `
    <div class="side-proj" data-pid="${p.id}"><span class="dot" style="background:${p.color}"></span>
    <span class="name">${esc(p.name)}</span><span class="pct">${projectStats(p.id).progress}%</span></div>`).join('');
  // 下拉选项同步
  const projOpts = `<option value="">全部项目</option>` + state.projects.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  ['#cal-project', '#f-project', '#g-project'].forEach(sel => { const el = $(sel), v = el.value; el.innerHTML = projOpts; el.value = state.projects.some(p => p.id === v) ? v : ''; });
  const st = $('#f-status'), sv = st.value;
  st.innerHTML = `<option value="">全部状态</option>` + Object.entries(STATUS).map(([k, s]) => `<option value="${k}">${s.label}</option>`).join('');
  st.value = sv;
}

/* ---------- 总览 ---------- */
function renderDashboard() {
  const T = today(), ts = state.tasks;
  const total = ts.length, done = ts.filter(t => t.status === 'done').length;
  const doing = ts.filter(t => t.status === 'doing').length;
  const overdue = ts.filter(isOverdue).length;
  const weekEnd = addDays(T, 7);
  const dueWeek = ts.filter(t => t.status !== 'done' && t.due >= T && t.due <= weekEnd).length;
  const avg = total ? Math.round(ts.reduce((a, t) => a + taskProgress(t), 0) / total) : 0;
  const cards = [
    ['任务总数', total, `${state.projects.length} 个项目`, '#6366f1'],
    ['进行中', doing, `受阻 ${ts.filter(t => t.status === 'blocked').length} 项`, '#3b82f6'],
    ['已完成', done, `完成率 ${total ? Math.round(done / total * 100) : 0}%`, '#10b981'],
    ['已逾期', overdue, overdue ? '需要尽快处理' : '暂无逾期 👍', '#ef4444'],
    ['整体进度', avg + '%', `7 天内到期 ${dueWeek} 项`, '#f59e0b'],
  ];
  $('#stats').innerHTML = cards.map(([l, n, h, c]) => `
    <div class="card stat" style="--c:${c}"><div class="label">${l}</div><div class="num" style="color:${c}">${n}</div><div class="hint">${h}</div></div>`).join('');

  // 项目进展
  $('#dash-projects').innerHTML = state.projects.length ? state.projects.map(p => {
    const s = projectStats(p.id);
    const stack = Object.keys(STATUS).map(k => s.by[k] ? `<i style="width:${s.by[k] / s.total * 100}%;background:${STATUS[k].color}" title="${STATUS[k].label} ${s.by[k]}"></i>` : '').join('');
    return `<div class="proj-row" data-pid="${p.id}">
      <div class="proj-name"><span class="dot" style="background:${p.color}"></span>${esc(p.name)}</div>
      <div><div class="bar"><i style="width:${s.progress}%;background:${p.color}"></i></div><div class="stack">${stack}</div></div>
      <div class="proj-meta"><b>${s.progress}%</b><br>${s.done}/${s.total} 完成${s.overdue ? ` · <span class="overdue-text">${s.overdue} 逾期</span>` : ''}</div>
    </div>`;
  }).join('') : '<div class="empty">还没有项目</div>';

  // 状态分布
  let acc = 0;
  const segs = Object.entries(STATUS).map(([k, s]) => {
    const c = ts.filter(t => t.status === k).length, from = acc; acc += total ? c / total * 360 : 0;
    return `${s.color} ${from}deg ${acc}deg`;
  });
  $('#dash-status').innerHTML = `
    <div class="donut" style="background:${total ? `conic-gradient(${segs.join(',')})` : '#edf0f6'}"><div class="donut-center"><div><b>${total}</b><span class="muted">任务</span></div></div></div>
    <div class="legend">${Object.entries(STATUS).map(([k, s]) => {
      const c = ts.filter(t => t.status === k).length;
      return `<div class="legend-item"><span class="dot" style="background:${s.color}"></span>${s.label}<b>${c}</b><span class="muted" style="width:36px;text-align:right">${total ? Math.round(c / total * 100) : 0}%</span></div>`;
    }).join('')}</div>`;

  // 今日工作
  const d = new Date();
  $('#today-label').textContent = `${d.getMonth() + 1}月${d.getDate()}日 周${WEEK[d.getDay()]}`;
  const todayTasks = ts.filter(t => t.start <= T && t.due >= T && t.status !== 'done').sort(byPriority);
  $('#dash-today').innerHTML = todayTasks.length ? todayTasks.map(miniTask).join('') : '<div class="empty">今天没有安排的任务</div>';

  // 逾期 / 即将到期
  const dueList = ts.filter(t => t.status !== 'done' && t.due <= weekEnd).sort((a, b) => a.due.localeCompare(b.due));
  $('#dash-due').innerHTML = dueList.length ? dueList.map(miniTask).join('') : '<div class="empty">近期没有到期任务</div>';

  // 最近动态（每项任务仅显示最新一条动作）
  const acts = ts
    .map(t => {
      const logs = t.logs || [];
      if (!logs.length) return null;
      const latest = logs.reduce((a, b) => (b.time > a.time ? b : a));
      return { ...latest, task: t };
    })
    .filter(Boolean)
    .sort((a, b) => b.time.localeCompare(a.time))
    .slice(0, 12);
  $('#dash-activity').innerHTML = acts.length ? acts.map(a => `
    <div class="act" data-tid="${a.task.id}">
      <div class="avatar" style="background:${hashColor(a.task.assignee)}">${esc((a.task.assignee || '?')[0])}</div>
      <div style="min-width:0"><div class="tt"><b>${esc(a.task.title)}</b></div>
      <div class="what">${esc(a.text)}</div><div class="muted">${esc(a.task.assignee || '')} · ${timeAgo(a.time)}</div></div>
    </div>`).join('') : '<div class="empty">暂无动态</div>';
}
const byPriority = (a, b) => PRIORITY[b.priority].w - PRIORITY[a.priority].w || a.due.localeCompare(b.due);
function dueText(t) {
  if (t.status === 'done') return '已完成';
  const d = diffDays(today(), t.due);
  if (d < 0) return `<span class="overdue-text">逾期 ${-d} 天</span>`;
  if (d === 0) return `<span class="overdue-text">今天到期</span>`;
  return `剩 ${d} 天`;
}
function miniTask(t) {
  const p = projectOf(t.projectId);
  return `<div class="mini-task" data-tid="${t.id}" style="--c:${p.color}">
    <span class="prio" style="background:${PRIORITY[t.priority].color}">${PRIORITY[t.priority].label}</span>
    <div class="info"><div class="t">${esc(t.title)}</div><div class="s">${esc(p.name)} · ${esc(t.assignee || '未指派')} · ${dueText(t)}</div></div>
    <span class="tag" style="background:${STATUS[t.status].color}1f;color:${STATUS[t.status].color}">${taskProgress(t)}%</span>
  </div>`;
}

/* ---------- 日历 ---------- */
let calMonth = (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })();
let selectedDay = today();
const MAX_LANES = 3;
function renderCalendar() {
  const y = calMonth.getFullYear(), m = calMonth.getMonth();
  $('#cal-title').textContent = `${y} 年 ${m + 1} 月`;
  const first = new Date(y, m, 1);
  const offset = (first.getDay() + 6) % 7; // 周一为第一天
  let cursor = fmt(new Date(y, m, 1 - offset));
  const pf = $('#cal-project').value;
  const tasks = state.tasks.filter(t => (!pf || t.projectId === pf) && matchSearch(t));
  const T = today();
  let html = '';
  for (let w = 0; w < 6; w++) {
    const ws = cursor, we = addDays(cursor, 6);
    // 本周涉及的任务，分配泳道
    const wt = tasks.filter(t => t.start <= we && t.due >= ws).sort((a, b) => a.start.localeCompare(b.start) || diffDays(b.start, b.due) - diffDays(a.start, a.due));
    const lanes = []; const placed = [];
    wt.forEach(t => {
      const s = t.start < ws ? 0 : diffDays(ws, t.start), e = t.due > we ? 6 : diffDays(ws, t.due);
      let lane = 0;
      while (lanes[lane] && lanes[lane].some(([a, b]) => !(e < a || s > b))) lane++;
      (lanes[lane] = lanes[lane] || []).push([s, e]);
      placed.push({ t, s, e, lane });
    });
    let days = '';
    const hidden = Array(7).fill(0);
    placed.forEach(p => { if (p.lane >= MAX_LANES) for (let i = p.s; i <= p.e; i++) hidden[i]++; });
    for (let i = 0; i < 7; i++) {
      const ds = addDays(ws, i), dd = parse(ds);
      const cls = ['cal-day', dd.getMonth() !== m && 'other', ds === T && 'today', ds === selectedDay && 'selected'].filter(Boolean).join(' ');
      days += `<div class="${cls}" data-date="${ds}" style="grid-column:${i + 1}"><span class="dnum">${dd.getDate()}</span></div>`;
    }
    const bars = placed.filter(p => p.lane < MAX_LANES).map(({ t, s, e, lane }) => {
      const p = projectOf(t.projectId);
      const cls = ['cal-bar', t.start < ws && 'cont-l', t.due > we && 'cont-r', t.status === 'done' && 'done'].filter(Boolean).join(' ');
      const color = isOverdue(t) ? '#ef4444' : p.color;
      return `<div class="${cls}" data-tid="${t.id}" title="${esc(t.title)}（${STATUS[t.status].label} ${taskProgress(t)}%）" style="grid-column:${s + 1}/${e + 2};grid-row:${lane + 2};background:${color}">
        <i class="pg" style="width:${taskProgress(t)}%"></i><span>${esc(t.title)}</span></div>`;
    }).join('');
    const more = hidden.map((c, i) => c ? `<div class="cal-more" data-date="${addDays(ws, i)}" style="grid-column:${i + 1};grid-row:${MAX_LANES + 2}">还有 ${c} 项…</div>` : '').join('');
    html += `<div class="cal-week" style="grid-template-rows:32px repeat(${MAX_LANES + 1},22px) 1fr">${days}${bars}${more}</div>`;
    cursor = addDays(cursor, 7);
  }
  $('#cal-body').innerHTML = html;
  renderDayPanel();
}
function renderDayPanel() {
  const d = parse(selectedDay);
  $('#day-title').textContent = `${d.getMonth() + 1}月${d.getDate()}日 周${WEEK[d.getDay()]}`;
  const pf = $('#cal-project').value;
  const list = state.tasks.filter(t => t.start <= selectedDay && t.due >= selectedDay && (!pf || t.projectId === pf) && matchSearch(t)).sort(byPriority);
  $('#day-list').innerHTML = list.length ? list.map(miniTask).join('') : '<div class="empty">当天没有任务安排<br>点击「添加」新建</div>';
}

/* ---------- 任务（看板 / 列表） ---------- */
let taskMode = 'board';
let batchMode = false;
const selectedIds = new Set();
function syncSelected() {
  const valid = new Set(state.tasks.map(t => t.id));
  for (const id of selectedIds) if (!valid.has(id)) selectedIds.delete(id);
}
function toggleSelect(id) {
  if (selectedIds.has(id)) selectedIds.delete(id); else selectedIds.add(id);
  renderTasks();
}
function updateBatchBar(visibleList) {
  const show = batchMode || selectedIds.size > 0;
  $('#btn-batch').classList.toggle('active', show);
  $('#btn-batch').textContent = show ? '✕ 退出批量' : '☑ 批量管理';
  $('#batch-bar').classList.toggle('hidden', !show);
  $('#batch-count').textContent = selectedIds.size;
  $('#batch-delete').disabled = selectedIds.size === 0;
  $('#batch-clear').disabled = selectedIds.size === 0;
  const allVisSelected = visibleList.length > 0 && visibleList.every(t => selectedIds.has(t.id));
  $('#batch-select-all').textContent = allVisSelected ? '取消全选' : `全选当前 (${visibleList.length})`;
  $('#batch-select-all').disabled = visibleList.length === 0;
}
function filteredTasks() {
  const fp = $('#f-project').value, fs = $('#f-status').value, fr = $('#f-priority').value, fo = $('#f-overdue').checked;
  const sort = $('#f-sort').value;
  const list = state.tasks.filter(t => (!fp || t.projectId === fp) && (!fs || t.status === fs) && (!fr || t.priority === fr) && (!fo || isOverdue(t)) && matchSearch(t));
  const sorters = {
    due: (a, b) => a.due.localeCompare(b.due),
    priority: byPriority,
    progress: (a, b) => taskProgress(b) - taskProgress(a),
    updated: (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''),
  };
  return list.sort(sorters[sort]);
}
function renderTasks() {
  syncSelected();
  $('#board').classList.toggle('hidden', taskMode !== 'board');
  $('#board').classList.toggle('batch-mode', batchMode);
  $('#list').classList.toggle('hidden', taskMode !== 'list');
  $('#f-status').style.display = taskMode === 'board' ? 'none' : '';
  const list = filteredTasks();
  updateBatchBar(list);
  if (taskMode === 'board') {
    $('#board').innerHTML = Object.entries(STATUS).map(([k, s]) => {
      const items = list.filter(t => t.status === k);
      const checkedCnt = items.filter(t => selectedIds.has(t.id)).length;
      const colAll = items.length > 0 && checkedCnt === items.length;
      const colChk = batchMode && items.length ? `<input type="checkbox" class="col-chk" data-col-status="${k}" title="全选「${s.label}」" ${colAll ? 'checked' : ''} />` : '';
      return `<div class="column" data-status="${k}">
        <div class="col-head"><span class="dot" style="background:${s.color}"></span>${s.label}<span class="cnt">${items.length}</span>${colChk}</div>
        <div class="col-body">${items.map(taskCard).join('')}</div>
        <button class="col-add" data-status="${k}">＋ 添加任务</button>
      </div>`;
    }).join('');
    if (batchMode) {
      Object.keys(STATUS).forEach(k => {
        const cb = $(`.col-chk[data-col-status="${k}"]`);
        if (!cb) return;
        const items = list.filter(t => t.status === k);
        const cnt = items.filter(t => selectedIds.has(t.id)).length;
        cb.indeterminate = cnt > 0 && cnt < items.length;
      });
    }
  } else {
    const allChecked = list.length > 0 && list.every(t => selectedIds.has(t.id));
    const someChecked = list.some(t => selectedIds.has(t.id));
    $('#list').innerHTML = list.length ? `<table><thead><tr>
      <th class="td-chk"><input type="checkbox" class="list-chk" id="list-chk-all" title="全选当前列表" ${allChecked ? 'checked' : ''} /></th>
      <th>任务</th><th>项目</th><th>状态</th><th>优先级</th><th>负责人</th><th>计划时间</th><th>进度</th><th>剩余</th><th>最近进展</th></tr></thead>
      <tbody>${list.map(t => {
        const p = projectOf(t.projectId), last = (t.logs || [])[0], sel = selectedIds.has(t.id);
        return `<tr data-tid="${t.id}" class="${sel ? 'selected' : ''}">
          <td class="td-chk"><input type="checkbox" class="task-chk" data-chk-id="${t.id}" ${sel ? 'checked' : ''} /></td>
          <td class="td-title">${esc(t.title)}</td>
          <td><span class="tag" style="background:${p.color}1a;color:${p.color}">${esc(p.name)}</span></td>
          <td><span class="tag" style="background:${STATUS[t.status].color}1f;color:${STATUS[t.status].color}">${STATUS[t.status].label}</span></td>
          <td><span class="prio" style="background:${PRIORITY[t.priority].color}">${PRIORITY[t.priority].label}</span></td>
          <td>${esc(t.assignee || '—')}</td>
          <td class="muted">${md(t.start)} - ${md(t.due)}</td>
          <td><div class="td-progress"><div class="bar"><i style="width:${taskProgress(t)}%;background:${STATUS[t.status].color}"></i></div>${taskProgress(t)}%</div></td>
          <td style="white-space:nowrap">${dueText(t)}</td>
          <td class="muted" style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${last ? esc(last.text) + ' · ' + timeAgo(last.time) : '—'}</td>
        </tr>`;
      }).join('')}</tbody></table>` : '<div class="empty">没有符合条件的任务</div>';
    const allCb = $('#list-chk-all');
    if (allCb) allCb.indeterminate = someChecked && !allChecked;
  }
}
function taskCard(t) {
  const p = projectOf(t.projectId);
  const sel = selectedIds.has(t.id);
  const chk = batchMode ? `<input type="checkbox" class="task-chk" data-chk-id="${t.id}" ${sel ? 'checked' : ''} />` : '';
  return `<div class="tcard ${sel ? 'selected' : ''}" draggable="${!batchMode}" data-tid="${t.id}" style="--c:${p.color}">
    <div class="top"><div class="top-left">${chk}<span class="tag" style="background:${p.color}1a;color:${p.color}">${esc(p.name)}</span></div>
      <span class="prio" style="background:${PRIORITY[t.priority].color}" title="优先级">${PRIORITY[t.priority].label}</span></div>
    <div class="title">${esc(t.title)}</div>
    <div class="pline"><div class="bar"><i style="width:${taskProgress(t)}%;background:${STATUS[t.status].color}"></i></div>${taskProgress(t)}%</div>
    <div class="meta"><span>👤 ${esc(t.assignee || '未指派')}</span><span>${md(t.start)}-${md(t.due)} · ${dueText(t)}</span></div>
  </div>`;
}

/* ---------- 甘特图 ---------- */
const G_DAYS = 42, G_W = 32, G_SIDE = 240;
let gStart = (() => { const t = today(); const d = parse(t); return addDays(t, -((d.getDay() + 6) % 7) - 14); })();
function renderGantt() {
  const gEnd = addDays(gStart, G_DAYS - 1), T = today();
  $('#g-title').textContent = `${md(gStart)} - ${md(gEnd)}`;
  const pf = $('#g-project').value;
  const W = G_DAYS * G_W;
  // 头部
  const months = []; let days = '', bg = '';
  for (let i = 0; i < G_DAYS; i++) {
    const ds = addDays(gStart, i), d = parse(ds), we = d.getDay() === 0 || d.getDay() === 6;
    const key = `${d.getFullYear()}年${d.getMonth() + 1}月`;
    if (!months.length || months[months.length - 1].k !== key) months.push({ k: key, n: 0 });
    months[months.length - 1].n++;
    days += `<div style="width:${G_W}px" class="${we ? 'we' : ''}"><span class="${ds === T ? 'td' : ''}" style="padding:2px 5px">${d.getDate()}</span></div>`;
    bg += `<div style="width:${G_W}px" class="${we ? 'we' : ''}"></div>`;
  }
  const head = `<div class="g-months">${months.map(m => `<div style="width:${m.n * G_W}px" title="${m.k}">${m.n < 4 ? m.k.split('年')[1] : m.k}</div>`).join('')}</div><div class="g-days">${days}</div>`;
  const pos = (s, e) => {
    const a = Math.max(0, diffDays(gStart, s)), b = Math.min(G_DAYS - 1, diffDays(gStart, e));
    return b < a ? null : { left: a * G_W + 2, width: (b - a + 1) * G_W - 4 };
  };
  let side = '', rows = '';
  const projs = state.projects.filter(p => !pf || p.id === pf);
  const groups = projs.map(p => ({ p, ts: state.tasks.filter(t => t.projectId === p.id && matchSearch(t)) }));
  const orphan = state.tasks.filter(t => !state.projects.some(p => p.id === t.projectId) && matchSearch(t));
  if (!pf && orphan.length) groups.push({ p: projectOf(''), ts: orphan });
  groups.forEach(({ p, ts }) => {
    if (!ts.length) return;
    ts.sort((a, b) => a.start.localeCompare(b.start));
    const s = projectStats(p.id);
    side += `<div class="g-label proj"><span class="dot" style="background:${p.color}"></span><span class="nm">${esc(p.name)}</span><span class="muted">${s.progress}%</span></div>`;
    const pp = s.start ? pos(s.start, s.end) : null;
    rows += `<div class="g-row proj"><div class="g-bg">${bg}</div>${pp ? `<div class="g-bar proj-bar" style="left:${pp.left}px;width:${pp.width}px;background:${p.color}"><i class="fill" style="width:${s.progress}%"></i></div>` : ''}</div>`;
    ts.forEach(t => {
      side += `<div class="g-label" data-tid="${t.id}"><span class="prio" style="background:${PRIORITY[t.priority].color}">${PRIORITY[t.priority].label}</span><span class="nm">${esc(t.title)}</span><span class="muted">${esc(t.assignee || '')}</span></div>`;
      const ps = pos(t.start, t.due);
      const color = isOverdue(t) ? '#ef4444' : STATUS[t.status].color;
      rows += `<div class="g-row"><div class="g-bg">${bg}</div>${ps ? `<div class="g-bar" data-tid="${t.id}" title="${esc(t.title)} ${md(t.start)}-${md(t.due)} ${taskProgress(t)}%" style="left:${ps.left}px;width:${ps.width}px;background:${color}"><i class="fill" style="width:${taskProgress(t)}%"></i><span>${taskProgress(t)}% ${esc(t.title)}</span></div>` : ''}</div>`;
    });
  });
  const todayIdx = diffDays(gStart, T);
  const todayLine = todayIdx >= 0 && todayIdx < G_DAYS ? `<div class="g-today" style="left:${G_SIDE + todayIdx * G_W + G_W / 2}px"></div>` : '';
  $('#gantt').innerHTML = side ? `<div class="gantt" style="grid-template-columns:${G_SIDE}px ${W}px">
    <div class="g-corner">项目 / 任务</div><div class="g-head">${head}</div>
    <div class="g-side">${side}</div><div class="g-body" style="position:relative">${rows}</div>${todayLine}
  </div>` : '<div class="empty">没有可显示的任务</div>';
}

/* ---------- 项目 ---------- */
function renderProjects() {
  $('#project-grid').innerHTML = state.projects.map(p => {
    const s = projectStats(p.id);
    return `<div class="card pcard" style="--c:${p.color}">
      <div class="pcard-head">
        <div style="min-width:0"><h3>${esc(p.name)}</h3><p>${esc(p.desc || '暂无说明')}</p></div>
        <div class="ring" style="background:conic-gradient(${p.color} ${s.progress * 3.6}deg,#edf0f6 0)"><b>${s.progress}%</b></div>
      </div>
      <div class="pcard-stats">
        <div><b>${s.total}</b><span>总任务</span></div>
        <div><b style="color:#3b82f6">${s.by.doing + s.by.review}</b><span>进行中</span></div>
        <div><b style="color:#10b981">${s.done}</b><span>已完成</span></div>
        <div><b style="color:${s.overdue ? '#ef4444' : 'inherit'}">${s.overdue}</b><span>逾期</span></div>
      </div>
      <div class="pcard-foot">
        <span>📅 ${s.start ? `${md(s.start)} - ${md(s.end)}` : '未排期'}</span>
        <div class="avatars">${s.members.slice(0, 5).map(m => `<span style="background:${hashColor(m)}" title="${esc(m)}">${esc(m[0])}</span>`).join('')}</div>
      </div>
      <div style="display:flex;gap:8px;align-items:center">
        <button class="btn small" data-view-proj="${p.id}">查看任务</button>
        <button class="btn small" data-edit-proj="${p.id}">编辑</button>
        <div class="spacer"></div>
        <button class="btn small danger" data-del-proj="${p.id}">删除</button>
      </div>
    </div>`;
  }).join('') || '<div class="empty">还没有项目，点击右上角新建</div>';
}

/* ---------- 任务弹窗 ---------- */
let editingTask = null;
function openTask(id, preset = {}) {
  if (!state.projects.length) { toast('请先创建一个项目'); openProject(); return; }
  const form = $('#task-form');
  form.elements.projectId.innerHTML = state.projects.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  form.elements.status.innerHTML = Object.entries(STATUS).map(([k, s]) => `<option value="${k}">${s.label}</option>`).join('');
  const t = id ? state.tasks.find(x => x.id === id) : null;
  editingTask = t;
  const T = today();
  const data = t || {
    title: '', projectId: $('#f-project').value || state.projects[0].id, assignee: '', status: 'todo', priority: 'medium',
    start: T, due: addDays(T, 3), progress: 0, desc: '', ...preset,
  };
  ['title', 'projectId', 'assignee', 'status', 'priority', 'start', 'due', 'progress', 'desc'].forEach(k => (form.elements[k].value = data[k] ?? ''));
  $('#progress-val').textContent = form.elements.progress.value + '%';
  $('#task-modal-title').textContent = t ? '任务详情' : '新建任务';
  $('#task-delete').style.display = t ? '' : 'none';
  $('.task-body').classList.toggle('new', !t);
  $('#log-text').value = '';
  renderLogs();
  $('#task-modal').classList.add('open');
  setTimeout(() => form.elements.title.focus(), 50);
}
function renderLogs() {
  const t = editingTask;
  if (!t) return;
  $('#log-list').innerHTML = (t.logs || []).length ? t.logs.map(l => `
    <div class="tl-item" style="--c:${l.type === 'system' ? '#94a3b8' : projectOf(t.projectId).color}">
      <button class="tl-del" data-log="${l.id}" title="删除">✕</button>
      <div class="tl-time">${fmtTime(l.time)} · ${timeAgo(l.time)}</div>
      <div class="${l.type === 'system' ? 'tl-sys' : 'tl-text'}">${esc(l.text)}</div>
    </div>`).join('') : '<div class="empty">还没有进展记录</div>';
}
function addLog(t, text, type = 'note') {
  t.logs = t.logs || [];
  t.logs.unshift({ id: uid(), time: new Date().toISOString(), text, type });
  t.updatedAt = new Date().toISOString();
}
function saveTask() {
  const form = $('#task-form');
  if (!form.reportValidity()) return;
  const v = Object.fromEntries(new FormData(form));
  v.progress = +v.progress;
  v.title = v.title.trim();
  if (v.due < v.start) { toast('截止日期不能早于开始日期'); return; }
  // 状态与进度联动
  if (v.status === 'done') v.progress = 100;
  else if (v.progress === 100 && (v.status === 'todo' || v.status === 'doing')) v.status = 'done';
  else if (v.progress > 0 && v.status === 'todo') v.status = 'doing';
  if (editingTask) {
    const t = editingTask;
    if (t.status !== v.status) addLog(t, `状态：${STATUS[t.status].label} → ${STATUS[v.status].label}`, 'system');
    if (+t.progress !== v.progress) addLog(t, `进度：${t.progress}% → ${v.progress}%`, 'system');
    if (t.due !== v.due) addLog(t, `截止日期：${t.due} → ${v.due}`, 'system');
    Object.assign(t, v, { updatedAt: new Date().toISOString() });
    toast('任务已更新');
  } else {
    const t = { id: uid(), ...v, logs: [], createdAt: new Date().toISOString() };
    addLog(t, '创建任务', 'system');
    state.tasks.push(t);
    toast('任务已创建');
  }
  save(); closeModals(); render();
}
function setStatus(t, status) {
  if (t.status === status) return;
  addLog(t, `状态：${STATUS[t.status].label} → ${STATUS[status].label}`, 'system');
  t.status = status;
  if (status === 'done' && t.progress !== 100) { addLog(t, `进度：${t.progress}% → 100%`, 'system'); t.progress = 100; }
  save(); render();
  toast(`「${t.title}」→ ${STATUS[status].label}`);
}

/* ---------- 项目弹窗 ---------- */
let editingProject = null, pickedColor = COLORS[0];
function openProject(id) {
  const p = id ? state.projects.find(x => x.id === id) : null;
  editingProject = p;
  const form = $('#project-form');
  form.elements.name.value = p ? p.name : '';
  form.elements.desc.value = p ? p.desc || '' : '';
  pickedColor = p ? p.color : COLORS[state.projects.length % COLORS.length];
  renderSwatches();
  $('#project-modal-title').textContent = p ? '编辑项目' : '新建项目';
  $('#project-delete').style.display = p ? '' : 'none';
  $('#project-modal').classList.add('open');
  setTimeout(() => form.elements.name.focus(), 50);
}
function renderSwatches() {
  $('#swatches').innerHTML = COLORS.map(c => `<span class="swatch ${c === pickedColor ? 'active' : ''}" data-color="${c}" style="background:${c}"></span>`).join('');
}
function saveProject() {
  const form = $('#project-form');
  if (!form.reportValidity()) return;
  const v = { name: form.elements.name.value.trim(), desc: form.elements.desc.value.trim(), color: pickedColor };
  if (editingProject) Object.assign(editingProject, v);
  else state.projects.push({ id: uid(), ...v });
  save(); closeModals(); render();
  toast(editingProject ? '项目已更新' : '项目已创建');
}
function closeModals() { $$('.modal-mask').forEach(m => m.classList.remove('open')); }

/* ---------- 事件绑定 ---------- */
document.addEventListener('click', e => {
  const el = e.target;
  const nav = el.closest('.nav-item'); if (nav) return switchView(nav.dataset.view);
  const go = el.closest('[data-goto]'); if (go) return switchView(go.dataset.goto);
  if (el.closest('[data-close]') || el.classList.contains('modal-mask')) return closeModals();

  const delLog = el.closest('[data-log]');
  if (delLog && editingTask) {
    editingTask.logs = editingTask.logs.filter(l => l.id !== delLog.dataset.log);
    save(); renderLogs(); render(); return;
  }
  const sw = el.closest('.swatch'); if (sw) { pickedColor = sw.dataset.color; return renderSwatches(); }
  const vp = el.closest('[data-view-proj], .side-proj, .proj-row');
  if (vp) {
    $('#f-project').value = vp.dataset.viewProj || vp.dataset.pid;
    return switchView('tasks');
  }
  const ep = el.closest('[data-edit-proj]'); if (ep) return openProject(ep.dataset.editProj);
  const dp = el.closest('[data-del-proj]'); if (dp) return deleteProject(dp.dataset.delProj);
  const ca = el.closest('.col-add'); if (ca) return openTask(null, { status: ca.dataset.status });
  const more = el.closest('.cal-more');
  if (more) { selectedDay = more.dataset.date; return renderCalendar(); }
  if (el.matches('.task-chk, .col-chk, .list-chk')) return;
  const tdChk = el.closest('.td-chk');
  if (tdChk) {
    const tr = tdChk.closest('tr[data-tid]');
    if (tr) toggleSelect(tr.dataset.tid);
    return;
  }
  const tk = el.closest('[data-tid]');
  if (tk && !el.closest('.modal')) {
    if (batchMode && el.closest('#view-tasks')) return toggleSelect(tk.dataset.tid);
    return openTask(tk.dataset.tid);
  }
  const day = el.closest('.cal-day');
  if (day) {
    if (selectedDay === day.dataset.date && e.detail >= 2) return openTask(null, { start: day.dataset.date, due: day.dataset.date });
    selectedDay = day.dataset.date; return renderCalendar();
  }
});

$('#btn-new-task').onclick = () => openTask(null, currentView === 'calendar' ? { start: selectedDay, due: addDays(selectedDay, 2) } : {});
$('#day-add').onclick = () => openTask(null, { start: selectedDay, due: selectedDay });
$('#btn-new-project').onclick = () => openProject();
$('#side-add-project').onclick = () => openProject();
$('#task-save').onclick = saveTask;
$('#project-save').onclick = saveProject;
$('#task-form').addEventListener('submit', e => { e.preventDefault(); saveTask(); });
$('#project-form').addEventListener('submit', e => { e.preventDefault(); saveProject(); });
$('#task-form').elements.progress.oninput = e => ($('#progress-val').textContent = e.target.value + '%');
$('#task-delete').onclick = () => {
  if (!editingTask || !confirm(`确定删除任务「${editingTask.title}」吗？`)) return;
  state.tasks = state.tasks.filter(t => t !== editingTask);
  save(); closeModals(); render(); toast('任务已删除');
};
function deleteProject(id) {
  const p = state.projects.find(x => x.id === id); if (!p) return;
  const n = state.tasks.filter(t => t.projectId === p.id).length;
  if (!confirm(`确定删除项目「${p.name}」吗？${n ? `\n该项目下的 ${n} 个任务也会一并删除。` : ''}`)) return;
  state.projects = state.projects.filter(x => x !== p);
  state.tasks = state.tasks.filter(t => t.projectId !== p.id);
  save(); closeModals(); render(); toast('项目已删除');
}
$('#project-delete').onclick = () => { if (editingProject) deleteProject(editingProject.id); };
$('#log-add').onclick = () => {
  const text = $('#log-text').value.trim();
  if (!text || !editingTask) return;
  addLog(editingTask, text);
  $('#log-text').value = '';
  save(); renderLogs(); render(); toast('已添加进展记录');
};
$('#log-text').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('#log-add').click(); });
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if ($('.modal-mask.open')) return closeModals();
  if (batchMode || selectedIds.size) { batchMode = false; selectedIds.clear(); renderTasks(); }
});

// 批量选择与删除
$('#btn-batch').onclick = () => {
  if (batchMode || selectedIds.size > 0) { batchMode = false; selectedIds.clear(); }
  else { batchMode = true; }
  renderTasks();
};
$('#batch-exit').onclick = () => { batchMode = false; selectedIds.clear(); renderTasks(); };
$('#batch-clear').onclick = () => { selectedIds.clear(); renderTasks(); };
$('#batch-select-all').onclick = () => {
  const list = filteredTasks();
  const allSel = list.length > 0 && list.every(t => selectedIds.has(t.id));
  list.forEach(t => (allSel ? selectedIds.delete(t.id) : selectedIds.add(t.id)));
  renderTasks();
};
$('#batch-delete').onclick = () => {
  syncSelected();
  const n = selectedIds.size;
  if (!n) return;
  if (!confirm(`确定批量删除选中的 ${n} 项任务吗？此操作不可撤销。`)) return;
  state.tasks = state.tasks.filter(t => !selectedIds.has(t.id));
  selectedIds.clear();
  batchMode = false;
  save(); render();
  toast(`已批量删除 ${n} 项任务`);
};
$('#view-tasks').addEventListener('change', e => {
  const el = e.target;
  if (el.matches('.task-chk')) {
    toggleSelect(el.dataset.chkId);
  } else if (el.matches('.col-chk')) {
    const status = el.dataset.colStatus;
    const items = filteredTasks().filter(t => t.status === status);
    items.forEach(t => (el.checked ? selectedIds.add(t.id) : selectedIds.delete(t.id)));
    renderTasks();
  } else if (el.id === 'list-chk-all') {
    const list = filteredTasks();
    list.forEach(t => (el.checked ? selectedIds.add(t.id) : selectedIds.delete(t.id)));
    renderTasks();
  }
});

// 日历 / 甘特导航
$('#cal-prev').onclick = () => { calMonth.setMonth(calMonth.getMonth() - 1); renderCalendar(); };
$('#cal-next').onclick = () => { calMonth.setMonth(calMonth.getMonth() + 1); renderCalendar(); };
$('#cal-today').onclick = () => { const d = new Date(); calMonth = new Date(d.getFullYear(), d.getMonth(), 1); selectedDay = today(); renderCalendar(); };
$('#g-prev').onclick = () => { gStart = addDays(gStart, -14); renderGantt(); };
$('#g-next').onclick = () => { gStart = addDays(gStart, 14); renderGantt(); };
$('#g-today').onclick = () => { const t = today(); gStart = addDays(t, -((parse(t).getDay() + 6) % 7) - 14); renderGantt(); };
['#cal-project', '#g-project'].forEach(s => $(s).addEventListener('change', render));
['#f-project', '#f-status', '#f-priority', '#f-overdue', '#f-sort'].forEach(s => $(s).addEventListener('change', renderTasks));
$('#search').addEventListener('input', () => { if (currentView === 'dashboard' || currentView === 'projects') switchView('tasks'); else render(); });
$('#task-mode').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  taskMode = b.dataset.mode;
  $$('#task-mode button').forEach(x => x.classList.toggle('active', x === b));
  renderTasks();
});

// 看板拖拽
let dragId = null;
$('#board').addEventListener('dragstart', e => {
  const c = e.target.closest('.tcard'); if (!c) return;
  dragId = c.dataset.tid; c.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', dragId);
});
$('#board').addEventListener('dragend', e => { e.target.closest('.tcard')?.classList.remove('dragging'); $$('.column').forEach(c => c.classList.remove('drag-over')); });
$('#board').addEventListener('dragover', e => {
  const col = e.target.closest('.column'); if (!col) return;
  e.preventDefault();
  $$('.column').forEach(c => c.classList.toggle('drag-over', c === col));
});
$('#board').addEventListener('drop', e => {
  const col = e.target.closest('.column'); if (!col) return;
  e.preventDefault();
  const t = state.tasks.find(x => x.id === dragId);
  if (t) setStatus(t, col.dataset.status);
  dragId = null;
});

// 导入导出
$('#btn-export').onclick = () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `工作看板备份-${today()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast('数据已导出');
};
$('#btn-import').onclick = () => $('#import-file').click();
$('#import-file').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const d = JSON.parse(r.result);
      if (!Array.isArray(d.projects) || !Array.isArray(d.tasks)) throw new Error();
      state = d; save(); render(); toast('数据导入成功');
    } catch { toast('文件格式不正确'); }
  };
  r.readAsText(f);
  e.target.value = '';
};
$('#btn-reset').onclick = () => {
  if (!confirm('恢复示例数据会覆盖当前所有数据，确定继续吗？')) return;
  state = seed(); save(); closeModals(); render(); toast('已恢复示例数据');
};

$('#sync-status').onclick = () => { if (fileMode) pushToFile(); else toast('请双击「启动看板.bat」打开看板，数据才会保存到本地文件'); };

/* ---------- 批量导入任务 / 项目（Excel / CSV） ---------- */
let pendingImport = null;

function openImportModal() {
  pendingImport = null;
  $('#excel-file').value = '';
  $('#import-filename').textContent = '未选择文件';
  $('#import-preview').classList.add('hidden');
  $('#import-preview').innerHTML = '';
  $('#import-summary').textContent = '';
  $('#import-confirm').disabled = true;
  $('#import-modal').classList.add('open');
}

function downloadExcelTemplate() {
  const T = today();
  const sampleProj = state.projects[0]?.name || '新产品上线';
  const sheets = [
    {
      name: '任务导入',
      hintRow: 1,
      cols: [24, 16, 12, 10, 12, 14, 14, 12, 34],
      rows: [
        ['任务名称*', '所属项目', '状态', '优先级', '负责人', '开始日期', '截止日期', '进度(%)', '任务描述'],
        ['【填写说明】本行自动跳过', '填新项目名会自动创建', '未开始/进行中/受阻/待验收/已完成', '高/中/低', '可留空', 'YYYY-MM-DD', 'YYYY-MM-DD', '0-100', '选填，可直接覆盖下方示例行'],
        ['需求评审与排期', sampleProj, '进行中', '高', '张伟', T, addDays(T, 4), 40, '完成核心功能需求评审'],
        ['UI 界面设计', sampleProj, '未开始', '中', '李娜', addDays(T, 2), addDays(T, 8), 0, '输出主要页面高保真设计稿'],
        ['客户验收准备', '新拓展项目', '未开始', '低', '王强', addDays(T, 6), addDays(T, 12), 0, '演示环境与验收清单（示例会自动创建「新拓展项目」）'],
      ],
    },
    {
      name: '项目导入',
      hintRow: 1,
      cols: [20, 42, 18],
      rows: [
        ['项目名称*', '项目说明', '项目颜色(可选)'],
        ['【填写说明】本行自动跳过', '选填，项目目标或简介', '十六进制色值如 #3b82f6，留空自动分配'],
        ['Q1 重点专项', '第一季度核心业务推进与交付', '#6366f1'],
      ],
    },
  ];
  const blob = XlsxLite.createXlsxBlob(sheets);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = '工作管理看板-批量导入模板.xlsx';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Excel 模板已下载');
}

function parseImportDate(raw, fallback) {
  const s = String(raw ?? '').trim();
  if (!s) return fallback;
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (n > 20000 && n < 80000) return XlsxLite.excelSerialToDate(n) || fallback;
  }
  const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  return fallback;
}
function parseStatus(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  const map = { '未开始': 'todo', '进行中': 'doing', '受阻': 'blocked', '待验收': 'review', '已完成': 'done', todo: 'todo', doing: 'doing', blocked: 'blocked', review: 'review', done: 'done' };
  return map[s] || 'todo';
}
function parsePriority(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s.includes('高') || s === 'high') return 'high';
  if (s.includes('低') || s === 'low') return 'low';
  return 'medium';
}
function isHintRow(row) {
  const first = String(row[0] ?? '').trim();
  return !first || first.startsWith('【填写说明】') || first.startsWith('填写说明');
}
function findCol(headers, candidates) {
  return headers.findIndex(h => candidates.some(c => h.includes(c)));
}

async function handleExcelUpload(file) {
  if (!file) return;
  $('#import-filename').textContent = `${file.name} (${(file.size / 1024).toFixed(1)} KB)`;
  try {
    const lower = file.name.toLowerCase();
    let sheets;
    if (lower.endsWith('.csv')) {
      const text = await file.text();
      sheets = XlsxLite.parseCsv(text);
    } else if (lower.endsWith('.xlsx')) {
      const buf = await file.arrayBuffer();
      sheets = await XlsxLite.parseXlsx(buf);
    } else {
      throw new Error('请上传 .xlsx 或 .csv 格式的文件');
    }

    const existingProjByName = new Map(state.projects.map(p => [p.name.trim(), p]));
    const newProjects = [];
    const newProjByName = new Map();
    const newTasks = [];
    const warnings = [];
    let colorIdx = state.projects.length;
    const T = today();

    const ensureProject = (name, desc = '', color = '') => {
      const clean = String(name ?? '').trim();
      if (!clean) return state.projects[0]?.id || (newProjects[0]?.id) || ensureProject('默认项目');
      if (existingProjByName.has(clean)) return existingProjByName.get(clean).id;
      if (newProjByName.has(clean)) return newProjByName.get(clean).id;
      const validColor = /^#[0-9a-f]{6}$/i.test(String(color).trim()) ? String(color).trim() : COLORS[(colorIdx++) % COLORS.length];
      const proj = { id: uid(), name: clean, desc: String(desc ?? '').trim(), color: validColor };
      newProjects.push(proj);
      newProjByName.set(clean, proj);
      return proj.id;
    };

    // 先处理项目表，再处理任务表
    const projectSheets = [], taskSheets = [];
    for (const sh of sheets) {
      if (!sh.rows.length) continue;
      const h = sh.rows[0].map(x => String(x ?? '').trim());
      if (sh.name.includes('项目') || (findCol(h, ['项目名称']) >= 0 && findCol(h, ['任务名称', '任务']) < 0)) {
        projectSheets.push(sh);
      } else if (findCol(h, ['任务名称', '任务', '标题', 'title']) >= 0) {
        taskSheets.push(sh);
      }
    }

    for (const sh of projectSheets) {
      const h = sh.rows[0].map(x => String(x ?? '').trim());
      const iName = findCol(h, ['项目名称', '名称', 'name']);
      const iDesc = findCol(h, ['说明', '描述', 'desc']);
      const iColor = findCol(h, ['颜色', 'color']);
      if (iName < 0) continue;
      for (let r = 1; r < sh.rows.length; r++) {
        const row = sh.rows[r];
        if (isHintRow(row)) continue;
        const name = (row[iName] || '').trim();
        if (!name) continue;
        if (existingProjByName.has(name) || newProjByName.has(name)) {
          warnings.push(`项目「${name}」已存在，已跳过重复创建`);
          continue;
        }
        ensureProject(name, iDesc >= 0 ? row[iDesc] : '', iColor >= 0 ? row[iColor] : '');
      }
    }

    for (const sh of taskSheets) {
      const h = sh.rows[0].map(x => String(x ?? '').trim());
      const iTitle = findCol(h, ['任务名称', '任务', '标题', 'title']);
      const iProj = findCol(h, ['所属项目', '项目', 'project']);
      const iStatus = findCol(h, ['状态', 'status']);
      const iPrio = findCol(h, ['优先级', 'priority']);
      const iAssignee = findCol(h, ['负责人', '执行人', 'assignee']);
      const iStart = findCol(h, ['开始', 'start']);
      const iDue = findCol(h, ['截止', '结束', 'due']);
      const iProg = findCol(h, ['进度', 'progress']);
      const iDesc = findCol(h, ['描述', '说明', '备注', 'desc']);
      for (let r = 1; r < sh.rows.length; r++) {
        const row = sh.rows[r];
        if (isHintRow(row)) continue;
        const title = (row[iTitle] || '').trim();
        if (!title) continue;
        const projName = iProj >= 0 ? (row[iProj] || '').trim() : '';
        const projectId = ensureProject(projName);
        let status = iStatus >= 0 ? parseStatus(row[iStatus]) : 'todo';
        const priority = iPrio >= 0 ? parsePriority(row[iPrio]) : 'medium';
        const assignee = iAssignee >= 0 ? (row[iAssignee] || '').trim() : '';
        const start = iStart >= 0 ? parseImportDate(row[iStart], T) : T;
        let due = iDue >= 0 ? parseImportDate(row[iDue], addDays(start, 3)) : addDays(start, 3);
        if (due < start) {
          warnings.push(`任务「${title}」截止日期早于开始日期，已自动调整为与开始日期相同`);
          due = start;
        }
        let progress = 0;
        if (iProg >= 0 && row[iProg] !== '') {
          const num = parseFloat(String(row[iProg]).replace('%', ''));
          if (!Number.isNaN(num)) progress = Math.max(0, Math.min(100, Math.round(num)));
        }
        if (status === 'done') progress = 100;
        else if (progress === 100 && (status === 'todo' || status === 'doing')) status = 'done';
        else if (progress > 0 && status === 'todo') status = 'doing';
        const desc = iDesc >= 0 ? (row[iDesc] || '').trim() : '';
        const projObj = existingProjByName.get(projName) || newProjByName.get(projName) || state.projects.find(p => p.id === projectId) || newProjects.find(p => p.id === projectId);
        newTasks.push({
          id: uid(), title, projectId, projectName: projObj?.name || '默认项目',
          status, priority, assignee, start, due, progress, desc,
          logs: [{ id: uid(), time: new Date().toISOString(), text: '批量导入创建', type: 'system' }],
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        });
      }
    }

    if (!newProjects.length && !newTasks.length) {
      throw new Error('未识别到可导入的项目或任务，请确认已按模板表头填写数据');
    }

    pendingImport = { newProjects, newTasks, warnings };
    renderImportPreview();
  } catch (err) {
    pendingImport = null;
    $('#import-confirm').disabled = true;
    $('#import-summary').textContent = '';
    $('#import-preview').classList.remove('hidden');
    $('#import-preview').innerHTML = `<div class="imp-warn">解析失败：${esc(err.message || '文件格式不正确')}</div>`;
  }
}

function renderImportPreview() {
  if (!pendingImport) return;
  const { newProjects, newTasks, warnings } = pendingImport;
  const parts = [];
  if (newProjects.length) parts.push(`新建 <b>${newProjects.length}</b> 个项目`);
  if (newTasks.length) parts.push(`导入 <b>${newTasks.length}</b> 条任务`);
  let html = `<div class="imp-stat">解析成功：将 ${parts.join('，')}</div>`;
  if (newProjects.length) {
    html += `<div class="imp-stat"><span class="muted">新建项目：</span>${newProjects.map(p => `<span class="tag" style="background:${p.color}1a;color:${p.color}">${esc(p.name)}</span>`).join('')}</div>`;
  }
  if (warnings.length) {
    html += `<div class="imp-warn">${warnings.slice(0, 5).map(w => `• ${esc(w)}`).join('<br>')}${warnings.length > 5 ? `<br>… 另有 ${warnings.length - 5} 条提示` : ''}</div>`;
  }
  if (newTasks.length) {
    const show = newTasks.slice(0, 20);
    html += `<div class="imp-table-wrap"><table><thead><tr><th>任务名称</th><th>所属项目</th><th>状态</th><th>优先级</th><th>负责人</th><th>日期</th><th>进度</th></tr></thead><tbody>` +
      show.map(t => `<tr><td>${esc(t.title)}</td><td>${esc(t.projectName)}</td><td>${STATUS[t.status].label}</td><td>${PRIORITY[t.priority].label}</td><td>${esc(t.assignee || '—')}</td><td>${t.start} ~ ${t.due}</td><td>${t.progress}%</td></tr>`).join('') +
      `</tbody></table></div>`;
    if (newTasks.length > 20) html += `<div class="muted">仅预览前 20 条，共 ${newTasks.length} 条任务</div>`;
  }
  $('#import-preview').innerHTML = html;
  $('#import-preview').classList.remove('hidden');
  $('#import-summary').textContent = `共 ${newProjects.length} 个新项目，${newTasks.length} 条任务`;
  $('#import-confirm').disabled = false;
}

function confirmBatchImport() {
  if (!pendingImport) return;
  const { newProjects, newTasks } = pendingImport;
  state.projects.push(...newProjects);
  newTasks.forEach(({ projectName, ...task }) => state.tasks.push(task));
  save();
  closeModals();
  render();
  const msg = [newProjects.length && `${newProjects.length} 个项目`, newTasks.length && `${newTasks.length} 条任务`].filter(Boolean).join('和');
  toast(`已成功导入 ${msg}`);
  pendingImport = null;
}

$('#btn-batch-import').onclick = openImportModal;
$('#btn-proj-import').onclick = openImportModal;
$('#btn-dl-template').onclick = downloadExcelTemplate;
$('#import-confirm').onclick = confirmBatchImport;
$('#import-drop').onclick = () => $('#excel-file').click();
$('#excel-file').onchange = e => { if (e.target.files[0]) handleExcelUpload(e.target.files[0]); };
$('#import-drop').addEventListener('dragover', e => { e.preventDefault(); $('#import-drop').classList.add('drag-over'); });
$('#import-drop').addEventListener('dragleave', () => $('#import-drop').classList.remove('drag-over'));
$('#import-drop').addEventListener('drop', e => {
  e.preventDefault();
  $('#import-drop').classList.remove('drag-over');
  if (e.dataTransfer.files[0]) handleExcelUpload(e.dataTransfer.files[0]);
});

/* ---------- 导出日历计划 / 甘特图为 PNG ---------- */
$('#btn-cal-export').onclick = async () => {
  try {
    const pf = $('#cal-project').value;
    const tasks = state.tasks.filter(t => (!pf || t.projectId === pf) && matchSearch(t));
    const projName = pf ? projectOf(pf).name : '全部项目';
    await ExportPng.exportCalendarPng({
      year: calMonth.getFullYear(),
      month: calMonth.getMonth(),
      tasks,
      projectFilterName: projName,
      projects: pf ? state.projects.filter(p => p.id === pf) : state.projects,
      todayStr: today(),
      helpers: { projectOf, isOverdue, taskProgress, addDays, diffDays, parse, fmt },
    });
    toast('日历计划 PNG 已导出');
  } catch (e) {
    toast('导出失败：' + e.message);
  }
};

$('#btn-gantt-export').onclick = async () => {
  try {
    const pf = $('#g-project').value;
    const projs = state.projects.filter(p => !pf || p.id === pf);
    const groups = projs.map(p => ({
      p,
      ts: state.tasks.filter(t => t.projectId === p.id && matchSearch(t)).sort((a, b) => a.start.localeCompare(b.start)),
      stats: projectStats(p.id),
    }));
    const orphan = state.tasks.filter(t => !state.projects.some(p => p.id === t.projectId) && matchSearch(t)).sort((a, b) => a.start.localeCompare(b.start));
    if (!pf && orphan.length) groups.push({ p: projectOf(''), ts: orphan, stats: projectStats('') });
    if (!groups.some(g => g.ts.length)) { toast('当前没有可导出的甘特图任务'); return; }
    await ExportPng.exportGanttPng({
      gStart,
      gDays: G_DAYS,
      groups,
      projectFilterName: pf ? projectOf(pf).name : '全部项目',
      todayStr: today(),
      STATUS,
      PRIORITY,
      helpers: { isOverdue, taskProgress, addDays, diffDays, parse, md },
    });
    toast('甘特图 PNG 已导出');
  } catch (e) {
    toast('导出失败：' + e.message);
  }
};

/* ---------- 设置：主题切换 & 问题反馈 ---------- */
const THEME_KEY = 'workboard.theme';
const FB_LOCAL_KEY = 'workboard.feedback.v1';

function applyTheme(theme) {
  const t = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem(THEME_KEY, t); } catch (e) {}
  $$('#theme-picker .theme-opt').forEach(b => b.classList.toggle('active', b.dataset.theme === t));
}
applyTheme(localStorage.getItem(THEME_KEY) || 'light');

function renderFeedbackList(items, filePath) {
  const info = $('#fb-file-info');
  const dlBtn = $('#btn-fb-download');
  const box = $('#fb-recent');
  if (items.length) {
    info.textContent = filePath ? `已记录 ${items.length} 条 · 保存位置：${filePath}` : `已记录 ${items.length} 条（本地浏览器模式）`;
    dlBtn.classList.remove('hidden');
    const recent = [...items].reverse().slice(0, 5);
    box.innerHTML = recent.map(it => `
      <div class="fb-row">
        <span class="fb-id">${esc(it.id)}</span>
        <span class="tag" style="background:var(--primary-soft);color:var(--primary)">${esc(it.type)}</span>
        <span class="fb-t" title="${esc(it.desc || it.title)}">${esc(it.title)}</span>
        <span class="muted">${esc((it.time || '').slice(5, 16))}</span>
      </div>`).join('');
    box.classList.remove('hidden');
  } else {
    info.textContent = filePath ? `暂无记录，首次提交将自动创建：${filePath}` : '暂无记录，提交后将生成 问题反馈记录.xlsx';
    dlBtn.classList.add('hidden');
    box.classList.add('hidden');
    box.innerHTML = '';
  }
}

function loadLocalFeedback() {
  try { const a = JSON.parse(localStorage.getItem(FB_LOCAL_KEY)); return Array.isArray(a) ? a : []; } catch { return []; }
}

function exportLocalFeedbackXlsx(items) {
  const sheets = [{
    name: '问题反馈记录',
    cols: [12, 20, 14, 14, 28, 48, 12],
    rows: [
      ['编号', '提交时间', '问题类型', '涉及页面', '问题标题', '详细描述', '处理状态'],
      ...items.map(it => [it.id, it.time, it.type, it.page, it.title, it.desc, it.status || '待处理']),
    ],
  }];
  const blob = XlsxLite.createXlsxBlob(sheets);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = '问题反馈记录.xlsx';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function refreshFeedbackList() {
  if (location.protocol === 'file:') {
    return renderFeedbackList(loadLocalFeedback(), '');
  }
  try {
    const r = await fetch('/api/feedback', { cache: 'no-store' });
    if (!r.ok) throw new Error();
    const d = await r.json();
    renderFeedbackList(d.items || [], d.path || '问题反馈记录.xlsx');
  } catch {
    renderFeedbackList(loadLocalFeedback(), '');
  }
}

function openSettingsModal() {
  applyTheme(document.documentElement.dataset.theme || 'light');
  // 默认把当前所在页面预选进反馈表单的“涉及页面”
  const pageMap = { dashboard: '总览', calendar: '日历计划', tasks: '任务跟踪', gantt: '甘特图', projects: '项目' };
  const form = $('#feedback-form');
  if (pageMap[currentView]) form.elements.page.value = pageMap[currentView];
  $('#settings-modal').classList.add('open');
  refreshFeedbackList();
}

$('#btn-settings').onclick = openSettingsModal;
$('#theme-picker').addEventListener('click', e => {
  const b = e.target.closest('.theme-opt');
  if (!b) return;
  applyTheme(b.dataset.theme);
  toast(b.dataset.theme === 'dark' ? '已切换为暗色调' : '已切换为亮色调');
});

$('#feedback-form').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target;
  const payload = {
    type: form.elements.type.value,
    page: form.elements.page.value,
    title: form.elements.title.value.trim(),
    desc: form.elements.desc.value.trim(),
  };
  if (!payload.title) { toast('请填写问题标题'); return; }
  const btn = $('#btn-fb-submit');
  btn.disabled = true;
  try {
    if (location.protocol !== 'file:') {
      const r = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || '提交失败');
      form.elements.title.value = '';
      form.elements.desc.value = '';
      await refreshFeedbackList();
      toast(`已写入 问题反馈记录.xlsx（第 ${d.total} 条）`);
    } else {
      const items = loadLocalFeedback();
      const now = new Date();
      const tStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
      items.push({ id: 'FB-' + String(items.length + 1).padStart(3, '0'), time: tStr, ...payload, status: '待处理' });
      localStorage.setItem(FB_LOCAL_KEY, JSON.stringify(items));
      exportLocalFeedbackXlsx(items);
      form.elements.title.value = '';
      form.elements.desc.value = '';
      renderFeedbackList(items, '');
      toast(`已生成并下载 问题反馈记录.xlsx（共 ${items.length} 条）`);
    }
  } catch (err) {
    toast(err.message || '提交失败');
  } finally {
    btn.disabled = false;
  }
});

$('#btn-fb-download').onclick = () => {
  if (location.protocol === 'file:') {
    exportLocalFeedbackXlsx(loadLocalFeedback());
  } else {
    window.location.href = '/api/feedback/download';
  }
};

switchView('dashboard');
initStorage();
