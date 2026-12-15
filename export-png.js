/* ============ 日历计划 & 甘特图 高清 PNG 导出模块（纯 Canvas 2D，零依赖） ============ */
(function (global) {
  const FONT = '-apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
  const DPR = 2;

  function roundRect(ctx, x, y, w, h, r) {
    const rr = typeof r === 'number' ? [r, r, r, r] : r;
    const [tl, tr, br, bl] = rr.map(v => Math.min(v, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + tl, y);
    ctx.lineTo(x + w - tr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
    ctx.lineTo(x + w, y + h - br);
    ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
    ctx.lineTo(x + bl, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
    ctx.lineTo(x, y + tl);
    ctx.quadraticCurveTo(x, y, x + tl, y);
    ctx.closePath();
  }

  function clipText(ctx, text, maxW) {
    const s = String(text ?? '');
    if (maxW <= 4) return '';
    if (ctx.measureText(s).width <= maxW) return s;
    let lo = 0, hi = s.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(s.slice(0, mid) + '…').width <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return lo > 0 ? s.slice(0, lo) + '…' : '';
  }

  function createCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.round(w * DPR);
    c.height = Math.round(h * DPR);
    const ctx = c.getContext('2d');
    ctx.scale(DPR, DPR);
    ctx.textBaseline = 'middle';
    return { c, ctx };
  }

  function downloadCanvas(canvas, filename) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => {
        if (!blob) return reject(new Error('生成图片失败'));
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        resolve();
      }, 'image/png');
    });
  }

  function drawHeader(ctx, x, y, w, title, sub) {
    ctx.fillStyle = '#1e293b';
    ctx.font = `700 22px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(title, x, y + 18);

    ctx.fillStyle = '#64748b';
    ctx.font = `400 12px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(sub, x + w, y + 18);
    ctx.textAlign = 'left';
  }

  function drawLegend(ctx, x, y, items) {
    let cx = x;
    ctx.font = `400 12px ${FONT}`;
    for (const item of items) {
      ctx.fillStyle = item.color;
      roundRect(ctx, cx, y - 5, 10, 10, 3);
      ctx.fill();
      cx += 15;
      ctx.fillStyle = '#475569';
      ctx.fillText(item.label, cx, y);
      cx += ctx.measureText(item.label).width + 18;
    }
  }

  /* ---------- 导出日历计划为 PNG ---------- */
  async function exportCalendarPng(opts) {
    const { year, month, tasks, projectFilterName, projects, todayStr, helpers } = opts;
    const { projectOf, isOverdue, taskProgress, addDays, diffDays, parse, fmt } = helpers;

    const first = new Date(year, month, 1);
    const offset = (first.getDay() + 6) % 7;
    let cursor = fmt(new Date(year, month, 1 - offset));
    const MAX_LANES = 5;

    // 预计算 6 周布局
    const weeks = [];
    for (let w = 0; w < 6; w++) {
      const ws = cursor, we = addDays(cursor, 6);
      const wt = tasks
        .filter(t => t.start <= we && t.due >= ws)
        .sort((a, b) => a.start.localeCompare(b.start) || diffDays(b.start, b.due) - diffDays(a.start, a.due));
      const lanes = [], placed = [];
      wt.forEach(t => {
        const s = t.start < ws ? 0 : diffDays(ws, t.start);
        const e = t.due > we ? 6 : diffDays(ws, t.due);
        let lane = 0;
        while (lanes[lane] && lanes[lane].some(([a, b]) => !(e < a || s > b))) lane++;
        (lanes[lane] = lanes[lane] || []).push([s, e]);
        placed.push({ t, s, e, lane });
      });
      const hidden = Array(7).fill(0);
      placed.forEach(p => { if (p.lane >= MAX_LANES) for (let i = p.s; i <= p.e; i++) hidden[i]++; });
      const usedLanes = Math.min(lanes.length, MAX_LANES) + (hidden.some(n => n > 0) ? 1 : 0);
      const rowH = Math.max(114, 38 + usedLanes * 24 + 8);
      weeks.push({ ws, we, placed, hidden, rowH });
      cursor = addDays(cursor, 7);
    }

    const PAD = 28;
    const CARD_W = 1220;
    const COL_W = CARD_W / 7;
    const HEAD_H = 52;
    const WD_H = 36;
    const GRID_H = weeks.reduce((a, b) => a + b.rowH, 0);
    const FOOT_H = 44;
    const TOTAL_W = CARD_W + PAD * 2;
    const TOTAL_H = PAD + HEAD_H + WD_H + GRID_H + FOOT_H + PAD;

    const { c, ctx } = createCanvas(TOTAL_W, TOTAL_H);

    // 整体背景
    ctx.fillStyle = '#f4f6fb';
    ctx.fillRect(0, 0, TOTAL_W, TOTAL_H);

    // 顶部标题
    const now = new Date();
    const expTime = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    drawHeader(
      ctx, PAD, PAD, CARD_W,
      `日历计划 · ${year} 年 ${month + 1} 月`,
      `筛选：${projectFilterName || '全部项目'}  |  共 ${tasks.length} 项任务  |  导出于 ${expTime}`
    );

    // 主卡片
    const cardY = PAD + HEAD_H;
    const cardH = WD_H + GRID_H;
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#e5e9f2';
    ctx.lineWidth = 1;
    roundRect(ctx, PAD, cardY, CARD_W, cardH, 12);
    ctx.fill();
    ctx.stroke();
    ctx.clip();

    // 星期表头
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(PAD, cardY, CARD_W, WD_H);
    const wds = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
    ctx.font = `600 13px ${FONT}`;
    ctx.textAlign = 'center';
    wds.forEach((wd, i) => {
      ctx.fillStyle = i >= 5 ? '#f97316' : '#64748b';
      ctx.fillText(wd, PAD + i * COL_W + COL_W / 2, cardY + WD_H / 2);
    });
    ctx.strokeStyle = '#e5e9f2';
    ctx.beginPath();
    ctx.moveTo(PAD, cardY + WD_H);
    ctx.lineTo(PAD + CARD_W, cardY + WD_H);
    ctx.stroke();

    // 周行与日期格
    let wy = cardY + WD_H;
    ctx.textAlign = 'left';
    weeks.forEach((wk, wi) => {
      for (let i = 0; i < 7; i++) {
        const cx = PAD + i * COL_W;
        const ds = addDays(wk.ws, i);
        const dd = parse(ds);
        const isOther = dd.getMonth() !== month;
        const isToday = ds === todayStr;

        if (isOther) {
          ctx.fillStyle = '#fafafa';
          ctx.fillRect(cx, wy, COL_W, wk.rowH);
        }
        // 竖分割线
        if (i > 0) {
          ctx.strokeStyle = '#e5e9f2';
          ctx.beginPath();
          ctx.moveTo(cx, wy);
          ctx.lineTo(cx, wy + wk.rowH);
          ctx.stroke();
        }
        // 日期数字
        if (isToday) {
          ctx.fillStyle = '#4f46e5';
          ctx.beginPath();
          ctx.arc(cx + 20, wy + 18, 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
        } else {
          ctx.fillStyle = isOther ? '#cbd5e1' : '#1e293b';
        }
        ctx.font = `600 13px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(String(dd.getDate()), cx + 20, wy + 18);
        ctx.textAlign = 'left';
      }

      // 绘制任务条
      wk.placed.filter(p => p.lane < MAX_LANES).forEach(({ t, s, e, lane }) => {
        const p = projectOf(t.projectId);
        const color = isOverdue(t) ? '#ef4444' : p.color;
        const contL = t.start < wk.ws;
        const contR = t.due > wk.we;
        const bx = PAD + s * COL_W + (contL ? 0 : 4);
        const bw = (e - s + 1) * COL_W - (contL ? 0 : 4) - (contR ? 0 : 4);
        const by = wy + 36 + lane * 24;
        const bh = 20;
        const radii = [contL ? 0 : 5, contR ? 0 : 5, contR ? 0 : 5, contL ? 0 : 5];

        ctx.save();
        if (t.status === 'done') ctx.globalAlpha = 0.58;
        ctx.fillStyle = color;
        roundRect(ctx, bx, by, bw, bh, radii);
        ctx.fill();

        // 进度半透明遮罩
        const pg = taskProgress(t);
        if (pg > 0 && pg < 100) {
          ctx.save();
          roundRect(ctx, bx, by, bw, bh, radii);
          ctx.clip();
          ctx.fillStyle = 'rgba(255,255,255,0.22)';
          ctx.fillRect(bx, by, bw * (pg / 100), bh);
          ctx.restore();
        }

        // 标题文字
        ctx.fillStyle = '#ffffff';
        ctx.font = `500 12px ${FONT}`;
        const label = clipText(ctx, t.title, bw - 12);
        ctx.fillText(label, bx + 6, by + bh / 2);
        ctx.restore();
      });

      // 溢出提示
      wk.hidden.forEach((cnt, i) => {
        if (!cnt) return;
        ctx.fillStyle = '#64748b';
        ctx.font = `400 11px ${FONT}`;
        ctx.fillText(`还有 ${cnt} 项…`, PAD + i * COL_W + 8, wy + 36 + MAX_LANES * 24 + 9);
      });

      wy += wk.rowH;
      if (wi < 5) {
        ctx.strokeStyle = '#e5e9f2';
        ctx.beginPath();
        ctx.moveTo(PAD, wy);
        ctx.lineTo(PAD + CARD_W, wy);
        ctx.stroke();
      }
    });
    ctx.restore();

    // 底部图例
    const legendItems = projects.map(p => ({ label: p.name, color: p.color }));
    legendItems.push({ label: '已逾期', color: '#ef4444' });
    drawLegend(ctx, PAD + 4, cardY + cardH + 26, legendItems);

    await downloadCanvas(c, `日历计划-${year}年${month + 1}月.png`);
  }

  /* ---------- 导出甘特图为 PNG ---------- */
  async function exportGanttPng(opts) {
    const { gStart, gDays, groups, projectFilterName, todayStr, STATUS, PRIORITY, helpers } = opts;
    const { isOverdue, taskProgress, addDays, diffDays, parse, md } = helpers;

    const PAD = 28;
    const SIDE_W = 260;
    const DAY_W = 32;
    const BODY_W = gDays * DAY_W;
    const CARD_W = SIDE_W + BODY_W;
    const HEAD_H = 52;
    const TABLE_HEAD_H = 54;
    const ROW_H = 38;
    const FOOT_H = 44;

    // 展开所有行（项目行 + 任务行）
    const flatRows = [];
    groups.forEach(({ p, ts, stats }) => {
      if (!ts.length) return;
      flatRows.push({ type: 'proj', p, stats });
      ts.forEach(t => flatRows.push({ type: 'task', p, t }));
    });

    const BODY_H = Math.max(ROW_H * 3, flatRows.length * ROW_H);
    const TOTAL_W = CARD_W + PAD * 2;
    const TOTAL_H = PAD + HEAD_H + TABLE_HEAD_H + BODY_H + FOOT_H + PAD;

    const { c, ctx } = createCanvas(TOTAL_W, TOTAL_H);
    ctx.fillStyle = '#f4f6fb';
    ctx.fillRect(0, 0, TOTAL_W, TOTAL_H);

    const gEnd = addDays(gStart, gDays - 1);
    const now = new Date();
    const expTime = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    drawHeader(
      ctx, PAD, PAD, CARD_W,
      `甘特图 · ${md(gStart)} - ${md(gEnd)}`,
      `筛选：${projectFilterName || '全部项目'}  |  导出于 ${expTime}`
    );

    const cardY = PAD + HEAD_H;
    const cardH = TABLE_HEAD_H + BODY_H;

    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#e5e9f2';
    ctx.lineWidth = 1;
    roundRect(ctx, PAD, cardY, CARD_W, cardH, 12);
    ctx.fill();
    ctx.stroke();
    ctx.clip();

    // 表格头部背景
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(PAD, cardY, CARD_W, TABLE_HEAD_H);

    // 左上角标题
    ctx.fillStyle = '#64748b';
    ctx.font = `600 13px ${FONT}`;
    ctx.fillText('项目 / 任务', PAD + 14, cardY + TABLE_HEAD_H / 2);

    // 月份与日期计算
    const months = [];
    const dayMeta = [];
    for (let i = 0; i < gDays; i++) {
      const ds = addDays(gStart, i);
      const d = parse(ds);
      const we = d.getDay() === 0 || d.getDay() === 6;
      const key = `${d.getFullYear()}年${d.getMonth() + 1}月`;
      if (!months.length || months[months.length - 1].k !== key) months.push({ k: key, n: 0 });
      months[months.length - 1].n++;
      dayMeta.push({ ds, d, we, isToday: ds === todayStr });
    }

    // 绘制月份行
    let mx = PAD + SIDE_W;
    ctx.font = `600 12px ${FONT}`;
    months.forEach(m => {
      const mw = m.n * DAY_W;
      ctx.fillStyle = '#1e293b';
      const txt = m.n < 4 ? m.k.split('年')[1] : m.k;
      ctx.fillText(clipText(ctx, txt, mw - 10), mx + 8, cardY + 14);
      mx += mw;
      ctx.strokeStyle = '#e5e9f2';
      ctx.beginPath();
      ctx.moveTo(mx, cardY);
      ctx.lineTo(mx, cardY + 27);
      ctx.stroke();
    });

    // 月/日分隔线
    ctx.strokeStyle = '#e5e9f2';
    ctx.beginPath();
    ctx.moveTo(PAD + SIDE_W, cardY + 27);
    ctx.lineTo(PAD + CARD_W, cardY + 27);
    ctx.stroke();

    // 日期行
    dayMeta.forEach((dm, i) => {
      const dx = PAD + SIDE_W + i * DAY_W;
      if (dm.we) {
        ctx.fillStyle = '#fff7ed';
        ctx.fillRect(dx, cardY + 27, DAY_W, 27);
      }
      if (dm.isToday) {
        ctx.fillStyle = '#4f46e5';
        roundRect(ctx, dx + 4, cardY + 31, DAY_W - 8, 19, 4);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
      } else {
        ctx.fillStyle = dm.we ? '#f97316' : '#64748b';
      }
      ctx.font = `600 11px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(String(dm.d.getDate()), dx + DAY_W / 2, cardY + 41);
      ctx.textAlign = 'left';
    });

    // 头部底线
    ctx.strokeStyle = '#e5e9f2';
    ctx.beginPath();
    ctx.moveTo(PAD, cardY + TABLE_HEAD_H);
    ctx.lineTo(PAD + CARD_W, cardY + TABLE_HEAD_H);
    ctx.stroke();

    const pos = (s, e) => {
      const a = Math.max(0, diffDays(gStart, s));
      const b = Math.min(gDays - 1, diffDays(gStart, e));
      return b < a ? null : { left: a * DAY_W + 2, width: (b - a + 1) * DAY_W - 4 };
    };

    // 绘制行
    let ry = cardY + TABLE_HEAD_H;
    flatRows.forEach(item => {
      const isProj = item.type === 'proj';
      if (isProj) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(PAD, ry, CARD_W, ROW_H);
      }

      // 周末竖条底色 + 日期网格线
      dayMeta.forEach((dm, i) => {
        const dx = PAD + SIDE_W + i * DAY_W;
        if (dm.we) {
          ctx.fillStyle = 'rgba(249,115,22,0.045)';
          ctx.fillRect(dx, ry, DAY_W, ROW_H);
        }
        ctx.strokeStyle = '#f1f4f9';
        ctx.beginPath();
        ctx.moveTo(dx + DAY_W, ry);
        ctx.lineTo(dx + DAY_W, ry + ROW_H);
        ctx.stroke();
      });

      if (isProj) {
        // 左侧项目名
        ctx.fillStyle = item.p.color;
        roundRect(ctx, PAD + 14, ry + ROW_H / 2 - 5, 10, 10, 3);
        ctx.fill();
        ctx.fillStyle = '#1e293b';
        ctx.font = `700 13px ${FONT}`;
        ctx.fillText(clipText(ctx, item.p.name, SIDE_W - 72), PAD + 32, ry + ROW_H / 2);
        ctx.fillStyle = '#64748b';
        ctx.font = `600 12px ${FONT}`;
        ctx.textAlign = 'right';
        ctx.fillText(`${item.stats.progress}%`, PAD + SIDE_W - 12, ry + ROW_H / 2);
        ctx.textAlign = 'left';

        // 右侧项目汇总条
        const pp = item.stats.start ? pos(item.stats.start, item.stats.end) : null;
        if (pp) {
          const bx = PAD + SIDE_W + pp.left, by = ry + 13, bh = 12;
          ctx.save();
          ctx.globalAlpha = 0.88;
          ctx.fillStyle = item.p.color;
          roundRect(ctx, bx, by, pp.width, bh, 3);
          ctx.fill();
          ctx.clip();
          ctx.fillStyle = 'rgba(0,0,0,0.22)';
          ctx.fillRect(bx, by, pp.width * (item.stats.progress / 100), bh);
          ctx.restore();
        }
      } else {
        const t = item.t;
        const prio = PRIORITY[t.priority] || PRIORITY.medium;
        // 优先级徽章
        ctx.fillStyle = prio.color;
        roundRect(ctx, PAD + 14, ry + ROW_H / 2 - 9, 18, 18, 5);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 11px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(prio.label, PAD + 23, ry + ROW_H / 2);
        ctx.textAlign = 'left';

        // 任务名 + 负责人
        ctx.fillStyle = '#1e293b';
        ctx.font = `400 13px ${FONT}`;
        const assigneeW = t.assignee ? Math.min(54, ctx.measureText(t.assignee).width + 8) : 0;
        ctx.fillText(clipText(ctx, t.title, SIDE_W - 46 - assigneeW), PAD + 40, ry + ROW_H / 2);
        if (t.assignee) {
          ctx.fillStyle = '#64748b';
          ctx.font = `400 12px ${FONT}`;
          ctx.textAlign = 'right';
          ctx.fillText(clipText(ctx, t.assignee, 50), PAD + SIDE_W - 12, ry + ROW_H / 2);
          ctx.textAlign = 'left';
        }

        // 任务条
        const ps = pos(t.start, t.due);
        if (ps) {
          const color = isOverdue(t) ? '#ef4444' : STATUS[t.status].color;
          const pg = taskProgress(t);
          const bx = PAD + SIDE_W + ps.left, by = ry + 8, bh = 22;
          ctx.save();
          ctx.fillStyle = color;
          roundRect(ctx, bx, by, ps.width, bh, 6);
          ctx.fill();
          ctx.clip();
          if (pg > 0) {
            ctx.fillStyle = 'rgba(0,0,0,0.18)';
            ctx.fillRect(bx, by, ps.width * (pg / 100), bh);
          }
          ctx.fillStyle = '#ffffff';
          ctx.font = `500 11px ${FONT}`;
          ctx.fillText(clipText(ctx, `${pg}% ${t.title}`, ps.width - 14), bx + 7, by + bh / 2);
          ctx.restore();
        }
      }

      ry += ROW_H;
      ctx.strokeStyle = '#e5e9f2';
      ctx.beginPath();
      ctx.moveTo(PAD, ry);
      ctx.lineTo(PAD + CARD_W, ry);
      ctx.stroke();
    });

    // 左侧与时间轴分隔竖线
    ctx.strokeStyle = '#e5e9f2';
    ctx.beginPath();
    ctx.moveTo(PAD + SIDE_W, cardY);
    ctx.lineTo(PAD + SIDE_W, cardY + cardH);
    ctx.stroke();

    // 今日红线
    const todayIdx = diffDays(gStart, todayStr);
    if (todayIdx >= 0 && todayIdx < gDays) {
      const tx = PAD + SIDE_W + todayIdx * DAY_W + DAY_W / 2;
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tx, cardY + TABLE_HEAD_H);
      ctx.lineTo(tx, cardY + cardH);
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    ctx.restore();

    // 底部状态图例
    const legendItems = Object.values(STATUS).map(s => ({ label: s.label, color: s.color }));
    legendItems.push({ label: '已逾期（红条）', color: '#ef4444' });
    drawLegend(ctx, PAD + 4, cardY + cardH + 26, legendItems);

    const safeRange = `${md(gStart)}-${md(gEnd)}`.replace(/\//g, '.');
    await downloadCanvas(c, `甘特图-${safeRange}.png`);
  }

  global.ExportPng = { exportCalendarPng, exportGanttPng };
})(window);
