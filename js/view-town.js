/* ==========================================================================
   view-town.js — 마을 (비밀번호로 입장)
   탭: 마을원 · 마을 공지 · 세금 · 땅
   · 비밀번호는 SHA-256 값만 코드에 둡니다. 다만 화면 쪽 잠금이라 '가벼운 잠금'일 뿐,
     코드를 뜯어보면 우회할 수 있고 세금 시트 자체도 공개 시트입니다. 진짜 비공개가
     필요하면 시트를 비공개로 돌리고 Apps Script · Cloudflare Worker 를 거쳐야 합니다.
   · 마을원은 세금 시트의 '이름' 줄에서, 세금은 view-tax.js 가 그립니다.
   · 공지는 NOTICE_URL(디스코드 포럼 글을 JSON 으로 내주는 주소)이 생기면 바로 붙습니다.
   ========================================================================== */
import * as store from './store.js';
import { fmtNum } from './calc.js';
import { $, $$, esc, toast } from './ui.js';
import { renderTax, taxData, onTax } from './view-tax.js';

/* '0207' 의 SHA-256 */
const PIN_HASH = '2e3c969e2e9b367ade00279743f88ea0e32f283152223e3d9aaf1c14669d7cbe';
const UNLOCK_KEY = 'townUnlock';      // 이 기기에서 기억 (localStorage)
let unlocked = false;
let tab = 'members';

/* 디스코드 포럼 공지 → JSON 주소 (Cloudflare Worker 등). 생기면 여기에.
   기대하는 모양: [{ title, author, createdAt, content, tags: [], url, pinned }] */
export const NOTICE_URL = null;

/* 땅: 청크 구매 비용 (마을 세금 시트의 표) */
const CHUNK_TIERS = [
  { from: 1, to: 192, price: 1000 },
  { from: 193, to: 925, price: 5000 },
  { from: 926, to: 1600, price: 13000 },
];
const CHUNK_MAX = 1600;

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function initTown() {
  try { unlocked = sessionStorage.getItem(UNLOCK_KEY) === '1' || localStorage.getItem(UNLOCK_KEY) === '1'; } catch { unlocked = false; }
  try { tab = sessionStorage.getItem('townTab') || tab; } catch { /* */ }

  $('#townLockForm').addEventListener('submit', async e => {
    e.preventDefault();
    const pin = $('#townPin').value.trim();
    let ok = false;
    try { ok = (await sha256(pin)) === PIN_HASH; } catch { ok = false; }
    if (!ok) {
      $('#townErr').textContent = '비밀번호가 달라요';
      $('#townLockForm').classList.remove('is-shake'); void $('#townLockForm').offsetWidth; $('#townLockForm').classList.add('is-shake');
      $('#townPin').select();
      return;
    }
    unlocked = true;
    try {
      sessionStorage.setItem(UNLOCK_KEY, '1');
      if ($('#townRemember').checked) localStorage.setItem(UNLOCK_KEY, '1');
    } catch { /* 저장 못 해도 이번엔 열림 */ }
    $('#townPin').value = ''; $('#townErr').textContent = '';
    renderTown();
    toast('스텔라 마을에 오신 걸 환영해요');
  });
  $('#townLockBtn').addEventListener('click', () => {
    unlocked = false;
    try { sessionStorage.removeItem(UNLOCK_KEY); localStorage.removeItem(UNLOCK_KEY); } catch { /* */ }
    renderTown();
  });
  $('#townTabs').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    tab = b.dataset.tab;
    try { sessionStorage.setItem('townTab', tab); } catch { /* */ }
    renderTown();
  });
  $('#townLand').addEventListener('input', e => {
    if (e.target.id === 'landNow') { store.set('townChunks', Math.max(0, Math.min(CHUNK_MAX, Math.round(+e.target.value || 0)))); renderLand(true); }
    if (e.target.id === 'landAdd') renderLand(true);
  });
  onTax(() => { if (unlocked && isActive() && (tab === 'members' || tab === 'land')) renderPane(); });
}
const isActive = () => !!document.querySelector('.view[data-view="town"].is-active');

export function renderTown() {
  $('#townLock').hidden = unlocked;
  $('#townMain').hidden = !unlocked;
  if (!unlocked) { setTimeout(() => $('#townPin')?.focus(), 50); return; }
  $$('#townTabs [data-tab]').forEach(b => { b.classList.toggle('is-on', b.dataset.tab === tab); b.setAttribute('aria-selected', b.dataset.tab === tab); });
  $$('.town-pane').forEach(p => p.classList.toggle('is-on', p.dataset.tpane === tab));
  renderPane();
}
function renderPane() {
  if (tab === 'members') renderMembers();
  else if (tab === 'notice') renderNotice();
  else if (tab === 'tax') renderTax();
  else if (tab === 'land') renderLand();
}

/* ── 마을원 ── */
function renderMembers() {
  const d = taxData();
  const box = $('#townMembers');
  if (!d) { box.innerHTML = '<div class="empty">마을원 목록을 시트에서 불러오는 중이에요…</div>'; return; }
  const list = [...d.members].sort((a, b) => a.order - b.order);
  const done = d.goal ? list.filter(m => m.paid >= d.goal).length : 0;
  box.innerHTML = `
    <article class="win">
      <div class="win-title"><h2>마을원</h2><span class="sub">${list.length}명 · 세금 목표 채운 사람 ${done}명</span></div>
      <div class="win-body town-people">${list.map(m => {
        const st = !d.goal ? '' : m.paid >= d.goal ? 'is-done' : m.paid > 0 ? 'is-part' : 'is-zero';
        return `<div class="tp ${st}">
          <span class="tp-av" aria-hidden="true">${esc([...m.name][0] || '?')}</span>
          <span class="tp-name">${esc(m.name)}</span>
          <span class="tp-sub num">${d.goal ? (m.paid >= d.goal ? '세금 완료' : m.paid ? `세금 ${fmtNum(m.paid)}` : '세금 아직') : fmtNum(m.paid)}</span>
        </div>`;
      }).join('')}</div>
      <div class="win-foot">마을원 목록은 세금 시트의 '이름' 줄에서 가져와요. 시트에 사람을 추가하면 여기에도 바로 생겨요.</div>
    </article>`;
}

/* ── 마을 공지 (디스코드) ── */
let notices = null, noticeErr = '';
async function loadNotices() {
  try {
    const res = await fetch(NOTICE_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    notices = Array.isArray(j) ? j : (j.posts || []);
    noticeErr = '';
  } catch { noticeErr = '공지를 불러오지 못했어요'; }
  if (tab === 'notice') renderNotice();
}
const fmtDate = t => { const d = new Date(t); return Number.isFinite(+d) ? `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : ''; };
function renderNotice() {
  const box = $('#townNotice');
  if (!NOTICE_URL) {
    box.innerHTML = `
      <article class="win">
        <div class="win-title"><h2>마을 공지</h2><span class="sub">디스코드 포럼 연동 준비 중</span></div>
        <div class="win-body">
          <div class="notice-empty">
            <div class="ne-ico" aria-hidden="true">📌</div>
            <b>디스코드 공지 게시판을 연결하면 여기에 글이 올라와요</b>
            <p>최신 글이 위로, 고정 글은 맨 위에 따로 보여요. 연결 주소가 생기면 <code>js/view-town.js</code>의 <code>NOTICE_URL</code>에 넣으면 돼요.</p>
          </div>
        </div>
      </article>`;
    return;
  }
  if (notices == null && !noticeErr) { box.innerHTML = '<div class="empty">공지를 불러오는 중이에요…</div>'; loadNotices(); return; }
  const list = [...(notices || [])].sort((a, b) => (b.pinned - a.pinned) || (Date.parse(b.createdAt) - Date.parse(a.createdAt)));
  box.innerHTML = `
    <article class="win">
      <div class="win-title"><h2>마을 공지</h2><span class="sub">디스코드 공지 게시판 · ${list.length}개</span><span class="spacer"></span>
        <button class="btn btn-sm btn-ghost" type="button" id="noticeReload">새로 불러오기</button></div>
      <div class="win-body notice-list">${noticeErr ? `<div class="empty">${esc(noticeErr)}</div>` : list.length ? list.map(p => `
        <article class="nt${p.pinned ? ' is-pinned' : ''}">
          <div class="nt-head">${p.pinned ? '<span class="chip sure">고정</span>' : ''}<h3>${esc(p.title || '(제목 없음)')}</h3><span class="spacer"></span><span class="nt-meta num">${esc(p.author || '')} · ${fmtDate(p.createdAt)}</span></div>
          ${(p.tags || []).length ? `<div class="nt-tags">${p.tags.map(t => `<span class="chip">${esc(t)}</span>`).join('')}</div>` : ''}
          <div class="nt-body">${esc(p.content || '').replace(/\n/g, '<br>')}</div>
          ${p.url ? `<a class="nt-link" href="${esc(p.url)}" target="_blank" rel="noopener">디스코드에서 보기 ↗</a>` : ''}
        </article>`).join('') : '<div class="empty">아직 공지가 없어요.</div>'}</div>
    </article>`;
  $('#noticeReload')?.addEventListener('click', () => { notices = null; noticeErr = ''; renderNotice(); });
}

/* ── 땅: 청크 비용 계산 ── */
function chunkCost(from, count) {   // from번째 다음부터 count개
  let cost = 0, n = from;
  for (let i = 0; i < count && n < CHUNK_MAX; i++) { n++; cost += CHUNK_TIERS.find(t => n >= t.from && n <= t.to)?.price || 0; }
  return { cost, last: n };
}
function affordable(from, money) {
  let n = from, left = money;
  while (n < CHUNK_MAX) { const p = CHUNK_TIERS.find(t => n + 1 >= t.from && n + 1 <= t.to).price; if (left < p) break; left -= p; n++; }
  return { count: n - from, left };
}
function renderLand(keepFocus = false) {
  const box = $('#townLand');
  const now = +store.get('townChunks', 0) || 0;
  const addEl = $('#landAdd');
  const add = keepFocus && addEl ? Math.max(0, Math.round(+addEl.value || 0)) : (+box.dataset.add || 10);
  box.dataset.add = add;
  const { cost, last } = chunkCost(now, add);
  const d = taxData();
  const can = d ? affordable(now, d.total) : null;
  const tierNow = CHUNK_TIERS.find(t => now + 1 >= t.from && now + 1 <= t.to);
  const html = `
    <div class="land-grid">
      <article class="win">
        <div class="win-title"><h2>청크 비용 계산</h2><span class="sub">마을 땅 늘리기</span></div>
        <div class="win-body land-calc">
          <div class="land-in">
            <div class="field"><label for="landNow">지금 가진 청크</label><input class="input num" id="landNow" type="number" min="0" max="${CHUNK_MAX}" inputmode="numeric" value="${now}"></div>
            <div class="field"><label for="landAdd">더 살 청크</label><input class="input num" id="landAdd" type="number" min="0" max="${CHUNK_MAX}" inputmode="numeric" value="${add}"></div>
          </div>
          <div class="land-out">
            <div class="kpi-k">${now + 1}번째 ~ ${last}번째 청크</div>
            <div class="tk-v num">${fmtNum(cost)}<small>쿠키</small></div>
            <div class="kpi-s">${tierNow ? `지금 구간: 1청크당 ${fmtNum(tierNow.price)} 쿠키` : '최대 청크에 도달했어요'}</div>
          </div>
          ${can ? `<div class="land-can">모인 세금 <b class="num">${fmtNum(d.total)}</b> 쿠키로 <b class="num">${fmtNum(can.count)}청크</b>를 더 살 수 있어요 <span class="faint num">(남는 돈 ${fmtNum(can.left)})</span></div>` : ''}
          <div class="tax-bar"><i style="width:${(now / CHUNK_MAX * 100).toFixed(1)}%"></i></div>
          <div class="kpi-s num">${fmtNum(now)} / ${fmtNum(CHUNK_MAX)} 청크</div>
        </div>
      </article>
      <article class="win">
        <div class="win-title"><h2>청크당 비용</h2></div>
        <div class="win-body tight"><table class="table">
          <thead><tr><th>몇 번째 청크</th><th class="r">1청크당 비용</th><th class="r">구간 전체</th></tr></thead>
          <tbody>${CHUNK_TIERS.map(t => `<tr class="${tierNow === t ? 'is-selected' : ''}"><td class="num">${fmtNum(t.from)} ~ ${fmtNum(t.to)}번째</td><td class="r num"><b>${fmtNum(t.price)}</b> 쿠키</td><td class="r num faint">${fmtNum(t.price * (t.to - t.from + 1))}</td></tr>`).join('')}</tbody>
        </table></div>
        <div class="win-foot">지금 가진 청크 수는 이 브라우저에만 저장돼요.</div>
      </article>
    </div>`;
  if (keepFocus && addEl) {   // 입력 중엔 결과만 바꿔 포커스 유지
    const tmp = document.createElement('div'); tmp.innerHTML = html;
    box.querySelector('.land-out').replaceWith(tmp.querySelector('.land-out'));
    const c1 = box.querySelector('.land-can'), c2 = tmp.querySelector('.land-can');
    if (c1 && c2) c1.replaceWith(c2);
    box.querySelector('.land-calc .tax-bar').replaceWith(tmp.querySelector('.land-calc .tax-bar'));
    box.querySelector('.land-calc > .kpi-s').replaceWith(tmp.querySelector('.land-calc > .kpi-s'));
    box.querySelector('tbody').replaceWith(tmp.querySelector('tbody'));
    return;
  }
  box.innerHTML = html;
}
