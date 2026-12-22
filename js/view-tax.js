/* ==========================================================================
   view-tax.js — 마을 세금 현황
   구글 시트 '[기린월드] 스텔라 › 마을 세금' 탭을 CSV 로 읽어 와서 보여 줍니다.
     · 시트는 '링크가 있는 모든 사용자: 뷰어' 공유면 로그인 없이 읽힙니다 (Apps Script 필요 없음).
     · 화면이 열려 있는 동안 1분마다, 그리고 '새로 불러오기'를 누를 때 다시 읽습니다.
     · 마지막으로 읽은 내용은 이 브라우저에 보관해 두고, 못 읽을 때 대신 보여 줍니다.
   시트 모양이 바뀌면 parseTax() 만 고치면 됩니다.
     '이름' 줄 + 바로 아래 '마을 세금 합' 줄 → 마을원별 납부 합계
     '총 마을 세금 합' 줄                     → 전체 합계
     '날짜 · 이름 · 포인트' 머리줄 아래        → 납부 기록
     2번째 줄 '인당 10만원 1월 19일까지'      → 1인 목표 · 마감일
   ========================================================================== */
import * as store from './store.js';
import { fmtNum } from './calc.js';
import { $, esc, toast } from './ui.js';

/* 시트 주소 (다른 시트로 바꾸려면 여기만) */
export const TAX_SHEET = {
  id: '1xMD7xAggf7YZ0q6J5uaVeAvwm5E0em53CwiN9d3ZczY',
  gid: '96336632',
};
const CSV_URL = () => `https://docs.google.com/spreadsheets/d/${TAX_SHEET.id}/export?format=csv&gid=${TAX_SHEET.gid}`;
const SHEET_URL = () => `https://docs.google.com/spreadsheets/d/${TAX_SHEET.id}/edit?gid=${TAX_SHEET.gid}#gid=${TAX_SHEET.gid}`;
const CACHE = 'taxCache';            // { at, data }
const REFRESH_MS = 60e3;            // 1분마다 (창이 숨겨져 있으면 쉼)

let state = { status: 'idle', error: '' };
const subs = new Set();
export const onTax = fn => subs.add(fn);
const notify = () => subs.forEach(fn => fn());
const ago = t => { const m = Math.round((Date.now() - t) / 60e3); return m < 1 ? '방금' : m < 60 ? `${m}분 전` : `${Math.floor(m / 60)}시간 전`; };
/* 설정 팝업에 보여 줄 상태 */
export function taxInfo() {
  const cache = store.get(CACHE, null);
  return {
    status: state.status, sheetUrl: SHEET_URL(),
    text: state.status === 'loading' ? '시트를 읽는 중…' : state.status === 'error' ? state.error
      : cache ? `${ago(cache.at)} 읽음 · 마을 › 세금 화면을 보는 동안 1분마다 다시 읽어요` : '마을 › 세금 화면을 열면 시트를 읽어 와요',
  };
}
export const refreshTax = () => load(true);
export const taxError = () => (state.status === 'error' ? state.error : '');
/* 다른 탭(마을원 등)에서 쓰는 시트 데이터 — 없거나 오래됐으면 불러오기 */
export function taxData() {
  const c = store.get(CACHE, null);
  // 처음이거나(idle) 잘 읽은 뒤 1분이 지났을 때만. 실패(error) 직후엔 자동으로 다시 부르지 않음
  //  → 실패 → 알림 → 다시 그리기 → 또 불러오기… 가 끝없이 돌며 화면이 멈추던 문제 수정
  if (state.status === 'idle' || (state.status === 'online' && (!c || Date.now() - c.at > REFRESH_MS))) load();
  return c?.data || null;
}
let sort = 'paid';                   // paid · name · sheet
let timer = null;

/* ── CSV ── */
function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(c => c.trim()));
}
const toNum = v => { const n = +String(v ?? '').replace(/[^\d.-]/g, ''); return Number.isFinite(n) ? n : 0; };

/* '2026- 12월-20' · '2026-12-20' · '12/20' → '2026.12.20' (못 읽으면 그대로) */
function normDate(s) {
  const m = String(s).match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  if (m) return `${m[1]}.${m[2].padStart(2, '0')}.${m[3].padStart(2, '0')}`;
  return s;
}

export function parseTax(rows) {
  const members = [], log = [];
  let total = null, title = rows[0]?.[0] || '마을 세금 기록', note = '';
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], head = r[0];
    if (/인당|목표/.test(head) && !note) note = head.replace(/^\*\s*/, '');
    if (head === '이름' && rows[i + 1]?.[0] === '마을 세금 합') {
      const sums = rows[i + 1];
      r.forEach((name, j) => { if (j > 0 && name) members.push({ name, paid: toNum(sums[j]), order: members.length }); });
      i++;
      continue;
    }
    if (head === '총 마을 세금 합') total = toNum(r[1]);
    if (head === '날짜' && r[1] === '이름') {
      for (let k = i + 1; k < rows.length; k++) {
        const [d, n, p] = rows[k];
        if (!d && !n) { if (rows.slice(k, k + 3).every(x => !x[0] && !x[1])) break; else continue; }
        if (n) log.push({ date: normDate(d), raw: d, name: n, amount: toNum(p) });
      }
      break;
    }
  }
  // 목표: '인당 10만원 1월 19일까지'
  const g = note.match(/인당\s*([\d.,]+)\s*(만)?\s*원?/);
  const goal = g ? toNum(g[1]) * (g[2] ? 10000 : 1) : 0;
  const dm = note.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  let deadline = null;
  if (dm) {
    const now = new Date(), y = now.getFullYear();
    let d = new Date(y, +dm[1] - 1, +dm[2], 23, 59, 59);
    if (d < now - 30 * 864e5) d = new Date(y + 1, +dm[1] - 1, +dm[2], 23, 59, 59);   // 12월에 '1월 19일' → 다음 해
    deadline = d.getTime();
  }
  const sum = members.reduce((a, m) => a + m.paid, 0);
  return { title, note, goal, deadline, members, log, total: total ?? sum };
}

/* ── 불러오기 ── */
async function load(manual = false) {
  clearTimeout(timer);
  state = { ...state, status: 'loading' };
  notify();
  if (isOn()) renderTax();
  try {
    const res = await fetch(CSV_URL(), { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (/<html/i.test(text.slice(0, 200))) throw new Error('시트가 공개돼 있지 않아요');
    const data = parseTax(parseCsv(text));
    store.set(CACHE, { at: Date.now(), data });
    state = { status: 'online', error: '' };
    if (manual) toast('마을 세금 시트를 새로 불러왔어요');
  } catch (e) {
    state = { status: 'error', error: e.message.includes('공개') ? e.message : '시트를 불러오지 못했어요 (공유 설정이나 인터넷 연결을 확인해 주세요)' };
  }
  notify();
  if (isOn()) renderTax();
  timer = setTimeout(() => { if (inTown() && !document.hidden) load(); else timer = null; }, state.status === 'error' ? REFRESH_MS * 2 : REFRESH_MS);
}
const inTown = () => !!document.querySelector('.view[data-view="town"].is-active #townMain:not([hidden])');
const isOn = () => !!document.querySelector('.view[data-view="town"].is-active [data-tpane="tax"].is-on');

export function initTax() {
  const v = $('[data-tpane="tax"]');
  v.addEventListener('click', e => {
    const s = e.target.closest('[data-tsort]');
    if (s) { sort = s.dataset.tsort; renderTax(); }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && isOn() && !timer) load(); });
}

export function renderTax() {
  const cache = store.get(CACHE, null);
  // 처음 열거나 1분이 지났으면 다시 읽기
  if (state.status === 'idle' || (state.status === 'online' && cache && Date.now() - cache.at > REFRESH_MS)) { load(); if (!cache) return; }
  const box = $('#taxBody');
  const statusHtml = '';   // 불러오기 상태 · 새로 불러오기는 설정 팝업에
  if (!cache) { box.innerHTML = statusHtml + '<div class="empty">시트를 읽어 오는 중이에요.</div>'; return; }

  const d = cache.data;
  const n = d.members.length;
  const target = d.goal * n;
  const pct = target ? Math.min(100, d.total / target * 100) : 0;
  const done = d.goal ? d.members.filter(m => m.paid >= d.goal).length : 0;
  const days = d.deadline ? Math.ceil((d.deadline - Date.now()) / 864e5) : null;
  const list = [...d.members].sort((a, b) => sort === 'paid' ? b.paid - a.paid || a.order - b.order : sort === 'name' ? a.name.localeCompare(b.name, 'ko') : a.order - b.order);
  const log = [...d.log].reverse();

  box.innerHTML = `
    ${statusHtml}
    <div class="tax-kpis">
      <div class="tax-kpi is-main">
        <div class="kpi-k">총 마을 세금</div>
        <div class="tk-v num">${fmtNum(d.total)}<small>쿠키</small></div>
        ${target ? `<div class="tax-bar"><i style="width:${pct.toFixed(1)}%"></i></div>
        <div class="kpi-s num">목표 ${fmtNum(target)} (${n}명 × ${fmtNum(d.goal)}) · <b>${pct.toFixed(1)}%</b></div>` : ''}
      </div>
      <div class="tax-kpi"><div class="kpi-k">목표 채운 사람</div><div class="tk-v num">${done}<small>/ ${n}명</small></div>
        <div class="kpi-s">1인 목표 ${d.goal ? fmtNum(d.goal) + ' 쿠키' : '—'}</div></div>
      <div class="tax-kpi"><div class="kpi-k">마감</div><div class="tk-v num">${days == null ? '—' : days > 0 ? `D-${days}` : days === 0 ? 'D-day' : '마감'}</div>
        <div class="kpi-s">${esc(d.note || '')}</div></div>
    </div>

    <div class="tax-grid">
      <article class="win">
        <div class="win-title"><h2>마을원별 납부</h2><span class="spacer"></span>
          <div class="seg seg-sm">${[['paid', '많이 낸 순'], ['sheet', '시트 순'], ['name', '이름순']].map(([k, l]) => `<button type="button" data-tsort="${k}" class="${sort === k ? 'is-on' : ''}">${l}</button>`).join('')}</div></div>
        <div class="win-body tax-members">${list.map(m => {
          const p = d.goal ? Math.min(100, m.paid / d.goal * 100) : 0;
          return `<div class="tm${m.paid >= d.goal && d.goal ? ' is-done' : m.paid ? '' : ' is-zero'}">
            <div class="tm-top"><span class="tm-name">${esc(m.name)}</span><span class="tm-v num">${fmtNum(m.paid)}</span></div>
            ${d.goal ? `<div class="tax-bar sm"><i style="width:${p.toFixed(1)}%"></i></div>
            <div class="tm-sub num">${m.paid >= d.goal ? '목표 달성' : `${fmtNum(d.goal - m.paid)} 남음`}</div>` : ''}
          </div>`;
        }).join('')}</div>
      </article>
      <article class="win">
        <div class="win-title"><h2>납부 기록</h2><span class="sub">최근 순 · ${log.length}건</span></div>
        <div class="win-body tight">${log.length ? `<table class="table tax-log">
          <thead><tr><th>날짜</th><th>이름</th><th class="r">포인트</th></tr></thead>
          <tbody>${log.map(x => `<tr><td class="num">${esc(x.date)}</td><td>${esc(x.name)}</td><td class="r num"><b>${fmtNum(x.amount)}</b></td></tr>`).join('')}</tbody>
        </table>` : '<div class="empty" style="margin:16px">아직 납부 기록이 없어요.</div>'}</div>
      </article>
    </div>
    <p class="note">시트 '${esc(d.title)}'를 그대로 읽어 와요. 값을 고치려면 시트에서 고치면 다음에 불러올 때 바로 반영돼요.</p>`;
}
