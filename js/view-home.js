/* ==========================================================================
   view-home.js — 홈: 지금 팔면 좋은 비약 (시세 시계는 상단 바, 거래소 검색은 market.js)
   ========================================================================== */
import { ELIXIRS, GRADE_KEYS, GRADE_NAME } from './data.js';
import * as store from './store.js';
import { KEYS } from './store.js';
import { fmtNum } from './calc.js';
import { $, esc, icon, profile } from './ui.js';
import { rangeOf, rangeBar } from './view-alchemy.js';

export function initHome() {}

export function renderHome() { renderSell(); }

/* 공식 시세 → 해금된 비약 × 등급 줄 */
function liveRows(sel = 'all') {
  const live = (store.get(KEYS.live, {}) || {}).elixir || {};
  const lv = profile().alchLv;
  const rows = [];
  for (const e of ELIXIRS) {
    const m = live[e.name];
    if (!m || e.lv > lv) continue;
    for (const g of GRADE_KEYS) {
      if (!m[g] || (sel !== 'all' && sel !== g)) continue;
      const cur = m[g].price, r = rangeOf(e.name, g, cur);
      if (!r) continue;
      rows.push({ key: e.name, label: `${e.name}의 비약`, g, cur, r, diff: r.base - cur, pct: (cur - r.base) / r.base * 100 });
    }
  }
  return rows;
}
const WAITING = `<div class="empty"><b>공식 시세를 기다리는 중이에요.</b><br>기린월드 변동 시세가 연결되면 바로 채워져요.</div>`;

/* 사이드: 지금 팔면 좋은 비약 = -20% ~ +10% 범위에서 최고가에 가까운 순 */
function renderSell() {
  const rows = liveRows().sort((a, b) => b.r.pos - a.r.pos || b.cur - a.cur).slice(0, 6);
  $('#homeSellAlch').innerHTML = !rows.length ? WAITING : `<div class="sell-list">${rows.map(x => {
    const lvl = x.r.pos >= 0.9 ? ['지금 팔기', 'sig-sell'] : x.r.pos >= 0.67 ? ['괜찮음', 'sig-ok'] : ['기다리기', 'sig-wait'];
    return `
    <div class="sell-it">
      ${icon(x.key, 'm')}
      <div class="sell-main">
        <div class="sell-top"><span class="nm">${esc(x.label)} <span class="gchip g-${x.g}">${GRADE_NAME[x.g]}</span></span><span class="sig ${lvl[1]}">${lvl[0]}</span></div>
        <div class="sell-bot"><span class="num"><b>${fmtNum(x.cur)}</b> <span class="${x.pct >= 0 ? 'gain' : 'loss'}">${x.pct >= 0 ? '▲' : '▼'}${Math.abs(x.pct).toFixed(1)}%</span></span>
          <span class="faint num">${x.r.toMax ? `최고가까지 +${fmtNum(x.r.toMax)}` : '최고가'}</span></div>
        ${rangeBar(x.r, true)}
      </div>
    </div>`;
  }).join('')}</div>
  <p class="note" style="margin-top:6px">막대: 기준가 -20% ~ +10% 안에서 지금 값 위치 · 세로줄 = 기준가</p>`;
}

