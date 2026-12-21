/* ==========================================================================
   view-history.js — 시세 기록 화면
   위: 선택한 품목의 주간 꺾은선 그래프 (1일 · 3일 · 7일)
   아래: 품목별 이번 시세 · 지난 주기 대비 · 24시간 최고/최저 · 판매 신호
   ========================================================================== */
import { ELIXIRS, GRADE_KEYS, GRADE_NAME, splitGkey, gkey } from './data.js';
import { rangeOf } from './view-alchemy.js';
import { stats, sparkline, LEVEL } from './history.js';
import { fmtNum } from './calc.js';
import { $, $$, esc, icon } from './ui.js';

const CYCLE = 3 * 3600e3, KST = 9 * 3600e3;
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
let order = 'signal';       // 정렬: 신호순 · 기본순(위키 순서)
let selected = null;
let days = 7;
let current = null;            // 그래프에 그린 품목 (마우스 툴팁용)

export function initHistoryView() {
  $('#histSeg').addEventListener('click', e => {
    const b = e.target.closest('[data-order]');
    if (b) { order = b.dataset.order; renderHistoryView(); }
  });
  $('#histRange').addEventListener('click', e => {
    const b = e.target.closest('[data-days]');
    if (b) { days = +b.dataset.days; drawSelected(); }
  });
  $('#histTable').addEventListener('click', e => {
    if (e.target.closest('[data-hist-close]')) { closeChart(); return; }
    const tr = e.target.closest('[data-key]');
    if (tr) { if (selected === tr.dataset.key) closeChart(); else { selected = tr.dataset.key; openChart(); } }
  });
  // 그래프 위 마우스/터치 → 가장 가까운 점 표시
  const onMove = e => {
    const svg = e.target.closest('.wk-chart');
    if (!svg || !current) return;
    const r = svg.getBoundingClientRect();
    const x = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
    let best = 0, bd = Infinity;
    current.pts.forEach((p, i) => { const d = Math.abs(p.x - x); if (d < bd) { bd = d; best = i; } });
    showTip(best);
  };
  $('#histDetail').addEventListener('mousemove', onMove);
  $('#histDetail').addEventListener('touchmove', onMove, { passive: true });
  $('#histDetail').addEventListener('mouseleave', () => showTip(current ? current.pts.length - 1 : -1));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && selected) closeChart(); });
  let t; addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { if (selected) drawSelected(); }, 150); });
}

const changeText = c => c == null ? '<span class="faint">—</span>'
  : `<span class="${c > 0 ? 'gain' : c < 0 ? 'loss' : 'muted'}">${c > 0 ? '▲' : c < 0 ? '▼' : '–'} ${Math.abs(c).toFixed(1)}%</span>`;
/* 표 칸용: 색 배지 + 금액 차이 */
const changeBadge = (c, cur, prev) => c == null
  ? '<span class="hc-chg is-flat">첫 기록</span>'
  : `<span class="hc-chg ${c > 0 ? 'is-up' : c < 0 ? 'is-down' : 'is-flat'}">${c > 0 ? '▲' : c < 0 ? '▼' : '−'} ${Math.abs(c).toFixed(1)}%<small class="num">${c ? `${c > 0 ? '+' : '−'}${fmtNum(Math.abs(cur - prev))}` : '변동 없음'}</small></span>`;

/* 그래프 패널: 누른 칸의 줄 바로 아래에 펼침 (안 쓸 때는 #histStore 에 보관) */
const panel = () => $('.hist-sheet');
function parkPanel() { const el = panel(); if (el && el.parentElement.id !== 'histStore') $('#histStore').append(el); $$('#histTable .hc-expand').forEach(tr => tr.remove()); }
function placePanel() {
  const cell = $(`#histTable [data-key="${CSS.escape(selected)}"]`);
  if (!cell) return false;
  const tr = cell.closest('tr');
  const ex = document.createElement('tr');
  ex.className = 'hc-expand';
  ex.innerHTML = '<td colspan="4"></td>';
  tr.after(ex);
  ex.firstElementChild.append(panel());
  return true;
}

const RANK = { sell: 3, ok: 2, wait: 1, new: 0, stale: -1 };

/* 표: 비약 한 줄에 무별 · 은별 · 금별을 가로로 */
export function renderHistoryView() {
  $('#histSeg').innerHTML = [['signal', '신호순'], ['wiki', '기본순']]
    .map(([k, l]) => `<button type="button" data-order="${k}" class="${order === k ? 'is-on' : ''}">${l}</button>`).join('');
  const rows = ELIXIRS.map((e, i) => {
    const grades = Object.fromEntries(GRADE_KEYS.map(g => [g, stats('elixir', gkey(e.name, g))]));
    const best = Math.max(...GRADE_KEYS.map(g => (grades[g] ? RANK[grades[g].level] ?? 0 : -2)));
    return { e, i, grades, best, has: GRADE_KEYS.some(g => grades[g]) };
  }).filter(x => x.has);
  if (order === 'signal') rows.sort((a, b) => b.best - a.best || a.i - b.i);

  if (!rows.length) {
    $('#histTable').innerHTML = '';
    $('#histEmpty').hidden = false;
    $('#histAsOf').textContent = '';
    current = null;
    return;
  }
  $('#histEmpty').hidden = true;
  const keys = rows.flatMap(x => GRADE_KEYS.filter(g => x.grades[g]).map(g => gkey(x.e.name, g)));
  if (selected && !keys.includes(selected)) selected = null;
  // 가장 최근에 바뀐 주기 = 표의 기준 시각
  const lastC = Math.max(...rows.flatMap(x => GRADE_KEYS.map(g => x.grades[g]?.week.at(-1)?.c || 0)));
  $('#histAsOf').textContent = lastC ? `${fmtStamp(lastC)} 기준` : '';

  parkPanel();
  $('#histTable').innerHTML = `
    <thead><tr><th>비약</th>${GRADE_KEYS.map(g => `<th class="hc-th"><span class="gchip g-${g}">${GRADE_NAME[g]}</span></th>`).join('')}</tr></thead>
    <tbody>${rows.map(x => `
      <tr>
        <td class="hc-name"><div class="item-cell">${icon(x.e.name, 's')}<span class="name">${esc(x.e.name)}의 비약</span></div></td>
        ${GRADE_KEYS.map(g => {
          const st = x.grades[g], k = gkey(x.e.name, g);
          if (!st) return `<td class="hc"><span class="faint">—</span></td>`;
          return `<td class="hc">
            <button type="button" class="hc-cell${k === selected ? ' is-selected' : ''}" data-key="${esc(k)}" aria-label="${esc(x.e.name)}의 비약 ${GRADE_NAME[g]} 그래프 보기">
              <span class="hc-price num">${fmtNum(st.cur)}<small>쿠키</small></span>
              ${changeBadge(st.change, st.cur, st.prev)}
              ${sparkline(st.series, 88, 22)}
              <span class="hc-bot"><span class="sig ${LEVEL[st.level].cls}">${LEVEL[st.level].label}</span><small class="faint num">24h ${fmtNum(st.max)}</small></span>
            </button></td>`;
        }).join('')}
      </tr>`).join('')}</tbody>`;

  if (selected && placePanel()) drawSelected();
}

const fmtStamp = c => { const d = kstDate(c); const p = n => String(n).padStart(2, '0'); return `${d.getUTCFullYear()}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())} ${p(d.getUTCHours())}:00`; };

function drawSelected() {
  if (!selected) return;
  $('#histRange').querySelectorAll('button').forEach(b => b.classList.toggle('is-on', +b.dataset.days === days));
  $$('#histTable .hc-cell').forEach(b => b.classList.toggle('is-selected', b.dataset.key === selected));
  const { name, g } = splitGkey(selected);
  renderChart({ key: selected, name, g, label: `${name}의 비약`, s: stats('elixir', selected) });
}
function openChart() {
  parkPanel();
  if (!placePanel()) return;
  drawSelected();
  panel().closest('tr').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function closeChart() {
  if (!selected) return;
  selected = null;
  parkPanel();
  $$('#histTable .hc-cell').forEach(b => b.classList.remove('is-selected'));
}

/* 보기 좋은 눈금 간격 */
function niceStep(range, count) {
  const raw = range / count, mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
}
const kstDate = c => new Date(c + KST);
const hourOf = c => kstDate(c).getUTCHours();
const dayLabel = c => { const d = kstDate(c); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${DOW[d.getUTCDay()]})`; };

function renderChart(x) {
  const s = x.s;
  const data = s.week.filter(v => v.c > s.week[s.week.length - 1].c - days * 8 * CYCLE);
  const box = $('#histDetail');
  const W = Math.max(300, Math.floor(box.clientWidth - 36 || 900));
  const H = W < 560 ? 220 : 280;
  const P = { l: 52, r: 18, t: 18, b: 34 };

  const ps = data.map(v => v.p);
  const rg = rangeOf(x.name, x.g, s.cur);              // 이번 주기 변동 범위 (-20% ~ +10%)
  let lo = Math.min(...ps), hi = Math.max(...ps, rg ? rg.max : -Infinity);
  const step = niceStep((hi - lo) || hi * 0.1 || 1, 4);
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  if (hi === lo) hi = lo + step;
  const t0 = data[0].c, t1 = data[data.length - 1].c;
  const X = c => P.l + (t1 === t0 ? 0.5 : (c - t0) / (t1 - t0)) * (W - P.l - P.r);
  const Y = p => P.t + (1 - (p - lo) / (hi - lo)) * (H - P.t - P.b);

  const pts = data.map(v => ({ x: X(v.c), y: Y(v.p), c: v.c, p: v.p }));
  current = { pts, label: x.label };
  const line = pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  // 가로 눈금
  const yTicks = [];
  for (let v = lo; v <= hi + 1e-9; v += step) yTicks.push(v);
  // 세로 눈금: 1일 = 3시간마다, 그 외 = 날짜가 바뀌는 0시
  const xTicks = days === 1
    ? data.map(v => ({ c: v.c, label: `${String(hourOf(v.c)).padStart(2, '0')}시`, day: hourOf(v.c) === 0 }))
    : data.filter(v => hourOf(v.c) === 0).map(v => ({ c: v.c, label: dayLabel(v.c), day: true }));
  const max24 = s.max;
  const showPts = days <= 3;

  box.innerHTML = `
    <div class="wk-head">
      <div class="detail-hero">${icon(x.name, 'l')}<div><div class="dh-name">${esc(x.label)} <span class="gchip g-${x.g}">${GRADE_NAME[x.g]}</span></div>
        <div class="row" style="gap:6px;margin-top:4px"><span class="sig ${LEVEL[s.level].cls}">${LEVEL[s.level].label}</span><span class="faint" style="font-size:var(--fs-xs)">최근 24시간 최고가의 ${(s.ratio * 100).toFixed(0)}%</span></div></div></div>
      <div class="wk-legend"><span><i class="lg-line"></i>시세</span><span><i class="lg-max"></i>24시간 최고</span>${rg ? '<span><i class="lg-cap"></i>변동 최고가</span>' : ''}</div>
    </div>
    <div class="wk-wrap">
      <svg class="wk-chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(x.label)} 최근 ${days}일 시세 꺾은선 그래프">
        ${yTicks.map(v => `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="wk-grid"/>
          <text x="${P.l - 8}" y="${(Y(v) + 3.5).toFixed(1)}" class="wk-y">${fmtNum(v)}</text>`).join('')}
        ${xTicks.map(t => `${t.day ? `<line x1="${X(t.c).toFixed(1)}" x2="${X(t.c).toFixed(1)}" y1="${P.t}" y2="${H - P.b}" class="wk-day"/>` : ''}
          <text x="${X(t.c).toFixed(1)}" y="${H - P.b + 18}" class="wk-x">${t.label}</text>`).join('')}
        <line x1="${P.l}" x2="${W - P.r}" y1="${Y(max24).toFixed(1)}" y2="${Y(max24).toFixed(1)}" class="wk-max"/>
        ${rg ? `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(rg.max).toFixed(1)}" y2="${Y(rg.max).toFixed(1)}" class="wk-cap"/>
          <text x="${W - P.r}" y="${(Y(rg.max) - 5).toFixed(1)}" class="wk-cap-t">최고가 ${fmtNum(Math.floor(rg.max))} (+10%)</text>` : ''}
        <polygon points="${pts[0].x.toFixed(1)},${H - P.b} ${line} ${pts[pts.length - 1].x.toFixed(1)},${H - P.b}" class="wk-area"/>
        <polyline points="${line}" class="wk-line"/>
        ${showPts ? pts.map(p => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.6" class="wk-pt"/>`).join('') : ''}
        <g class="wk-hover">
          <line class="wk-guide" y1="${P.t}" y2="${H - P.b}"/>
          <circle class="wk-hdot" r="5.5"/>
        </g>
      </svg>
      <div class="wk-tip" role="status"></div>
    </div>
    <div class="stats">
      <div class="stat"><div class="k">이번 시세</div><div class="v num">${fmtNum(s.cur)}</div></div>
      <div class="stat"><div class="k">지난 주기 대비</div><div class="v num" style="font-size:var(--fs-m)">${changeText(s.change)}</div></div>
      <div class="stat"><div class="k">${days}일 최고</div><div class="v num">${fmtNum(Math.max(...ps))}</div></div>
      <div class="stat"><div class="k">${days}일 최저</div><div class="v num">${fmtNum(Math.min(...ps))}</div></div>
      ${rg ? `<div class="stat"><div class="k">최고가까지</div><div class="v num">${rg.toMax ? '+' + fmtNum(rg.toMax) : '최고'}</div></div>` : ''}
      <div class="stat"><div class="k">${days}일 평균</div><div class="v num">${fmtNum(ps.reduce((a, b) => a + b, 0) / ps.length)}</div></div>
    </div>`;
  showTip(pts.length - 1);
}

function showTip(i) {
  const svg = document.querySelector('#histDetail .wk-chart');
  const tip = document.querySelector('#histDetail .wk-tip');
  if (!svg || !current || i < 0) return;
  const p = current.pts[i];
  const g = svg.querySelector('.wk-hover');
  g.querySelector('.wk-guide').setAttribute('x1', p.x); g.querySelector('.wk-guide').setAttribute('x2', p.x);
  g.querySelector('.wk-hdot').setAttribute('cx', p.x); g.querySelector('.wk-hdot').setAttribute('cy', p.y);
  tip.innerHTML = `<b>${fmtNum(p.p)}</b> 쿠키<br><span>${dayLabel(p.c)} ${String(hourOf(p.c)).padStart(2, '0')}시${i === current.pts.length - 1 ? ' · 지금' : ''}</span>`;
  const w = svg.clientWidth;
  const left = Math.min(Math.max(p.x, 60), w - 60);
  tip.style.left = left + 'px';
  tip.style.top = Math.max(0, p.y - 58) + 'px';
}
