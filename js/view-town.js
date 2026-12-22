/* ==========================================================================
   view-town.js — 마을 (비밀번호로 입장)
   탭: 마을원 · 세금 · 땅 (마을 공지는 나중에)
   · 비밀번호는 SHA-256 값만 코드에 둡니다. 다만 화면 쪽 잠금이라 '가벼운 잠금'일 뿐,
     코드를 뜯어보면 우회할 수 있고 세금 시트 자체도 공개 시트입니다. 진짜 비공개가
     필요하면 시트를 비공개로 돌리고 Apps Script · Cloudflare Worker 를 거쳐야 합니다.
   · 마을원은 세금 시트의 '이름' 줄에서, 세금은 view-tax.js 가 그립니다.
   ========================================================================== */
import * as store from './store.js';
import { fmtNum } from './calc.js';
import { $, $$, esc, toast } from './ui.js';
import { renderTax, taxData, onTax, taxError, refreshTax } from './view-tax.js';
import { KEYS } from './store.js';

/* 마을원 정보 팝업 — 3D 스킨은 skinview3d (필요할 때만 불러옴) */
const SKINVIEW_URL = 'https://cdn.jsdelivr.net/npm/skinview3d@3.4.2/bundles/skinview3d.bundle.js';
const SKIN_URL = n => `https://mc-heads.net/skin/${encodeURIComponent(n)}`;
const SKIN_URL_2 = n => `https://minotar.net/skin/${encodeURIComponent(n)}`;
const HEAD_URL = n => `https://mc-heads.net/avatar/${encodeURIComponent(n)}/64`;
const JOBS = [['farmer', '농부', '🌾'], ['miner', '광부', '⛏️'], ['fisher', '어부', '🎣'], ['carpenter', '목수', '🪓'], ['cook', '요리사', '🍳'], ['alchemist', '연금술사', '⚗️']];
const JOB = Object.fromEntries(JOBS.map(([k, n, ic]) => [k, { n, ic }]));
const MC_RE = /^[A-Za-z0-9_]{3,16}$/;
const memberInfo = () => store.get(KEYS.townMembers, {}) || {};

/* '0207' 의 SHA-256 */
const PIN_HASH = '2e3c969e2e9b367ade00279743f88ea0e32f283152223e3d9aaf1c14669d7cbe';
const UNLOCK_KEY = 'townUnlock';      // 이 기기에서 기억 (localStorage)
let unlocked = false;
let tab = 'members';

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
  if (!['members', 'tax', 'land'].includes(tab)) tab = 'members';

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
  store.on(KEYS.townMembers, () => { if (unlocked && isActive() && tab === 'members') renderMembers(); if (!$('#memberModal').hidden) fillMember(true); });

  /* 마을원 카드 → 정보 팝업 */
  $('#townMembers').addEventListener('click', e => {
    const f = e.target.closest('[data-job-filter]');
    if (f) { const k = f.dataset.jobFilter || null; jobFilter = jobFilter === k ? null : k; renderMembers(); return; }
    const c = e.target.closest('[data-member]'); if (c) openMember(c.dataset.member);
  });
  $('#townMembers').addEventListener('keydown', e => { const c = e.target.closest('[data-member]'); if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openMember(c.dataset.member); } });
  $('#memberModal').addEventListener('click', e => { if (e.target.id === 'memberModal' || e.target.closest('[data-mm-close]')) closeMember(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#memberModal').hidden) closeMember(); });
  let t;
  $('#mmNick').addEventListener('input', () => {
    clearTimeout(t);
    const v = $('#mmNick').value.trim();
    $('#mmNickErr').textContent = v && !MC_RE.test(v) ? '영문 · 숫자 · _ 3~16자로 넣어 주세요' : '';
    t = setTimeout(() => { if (!v || MC_RE.test(v)) { saveMember({ mc: v }); loadSkin(v); } }, 600);
  });
  $('#mmJob').addEventListener('click', e => { const b = e.target.closest('[data-job]'); if (b) { saveMember({ job: b.dataset.job === memberInfo()[current]?.job ? '' : b.dataset.job }); fillMember(true); } });
  $('#mmSpin').addEventListener('click', () => { if (viewer) { viewer.autoRotate = !viewer.autoRotate; $('#mmSpin').classList.toggle('is-on', viewer.autoRotate); } });
  $('#mmWalk').addEventListener('click', () => {
    if (!viewer || !window.skinview3d) return;
    const on = !(viewer.animation instanceof window.skinview3d.WalkingAnimation);
    viewer.animation = on ? new window.skinview3d.WalkingAnimation() : new window.skinview3d.IdleAnimation();
    $('#mmWalk').classList.toggle('is-on', on);
  });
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
  else if (tab === 'tax') renderTax();
  else if (tab === 'land') renderLand();
}

/* ── 마을원 ── */
function renderMembers() {
  const d = taxData();
  const box = $('#townMembers');
  if (!d) {
    const err = taxError();
    box.innerHTML = err
      ? `<div class="empty">${esc(err)}<br><button class="btn btn-sm" type="button" data-town-retry style="margin-top:10px">다시 불러오기</button></div>`
      : '<div class="empty">마을원 목록을 시트에서 불러오는 중이에요…</div>';
    box.querySelector('[data-town-retry]')?.addEventListener('click', () => refreshTax());
    return;
  }
  const all = [...d.members].sort((a, b) => a.order - b.order);
  const done = d.goal ? all.filter(m => m.paid >= d.goal).length : 0;
  const infos = memberInfo();
  const jobOf = m => (JOB[infos[m.name]?.job] ? infos[m.name].job : 'none');
  if (jobFilter && !all.some(m => jobOf(m) === jobFilter)) jobFilter = null;
  const list = jobFilter ? all.filter(m => jobOf(m) === jobFilter) : all;
  box.innerHTML = `
    ${jobChart(all, jobOf)}
    <article class="win">
      <div class="win-title"><h2>마을원</h2><span class="sub">${jobFilter ? `${jobFilter === 'none' ? '직업 미정' : JOB[jobFilter].ic + ' ' + JOB[jobFilter].n} ${list.length}명 · <button type="button" class="link-btn" data-job-filter="">전체 보기</button>` : `${all.length}명 · 세금 목표 채운 사람 ${done}명`}</span></div>
      <div class="win-body town-people">${list.map(m => {
        const st = !d.goal ? '' : m.paid >= d.goal ? 'is-done' : m.paid > 0 ? 'is-part' : 'is-zero';
        const info = memberInfo()[m.name] || {};
        return `<div class="tp ${st}" data-member="${esc(m.name)}" tabindex="0" role="button" aria-label="${esc(m.name)} 마을원 정보 보기">
          <span class="tp-av" aria-hidden="true">${info.mc ? `<img src="${HEAD_URL(info.mc)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<b>${esc([...m.name][0] || '?')}</b></span>
          <span class="tp-name">${esc(m.name)}</span>
          ${info.mc || info.job ? `<span class="tp-meta">${info.job ? `${JOB[info.job]?.ic || ''} ${JOB[info.job]?.n || ''}` : ''}${info.mc && info.job ? ' · ' : ''}${info.mc ? esc(info.mc) : ''}</span>` : ''}
          <span class="tp-sub num">${d.goal ? (m.paid >= d.goal ? '세금 완료' : m.paid ? `세금 ${fmtNum(m.paid)}` : '세금 아직') : fmtNum(m.paid)}</span>
        </div>`;
      }).join('')}</div>
      <div class="win-foot">이름을 누르면 마을원 정보(마인크래프트 닉네임 · 직업)를 보고 고칠 수 있어요. 목록은 세금 시트의 '이름' 줄에서 가져와요.</div>
    </article>`;
}

/* ── 직업 분포 (가로 막대) — 막대를 누르면 아래 마을원 목록을 그 직업으로 거름 ── */
let jobFilter = null;
function jobChart(all, jobOf) {
  const rows = [...JOBS.map(([k, n, ic]) => ({ k, label: `${ic} ${n}` })), { k: 'none', label: '❔ 미정' }]
    .map(r => ({ ...r, people: all.filter(m => jobOf(m) === r.k).map(m => m.name) }));
  const set = all.length - rows.at(-1).people.length;
  const max = Math.max(1, ...rows.map(r => r.people.length));
  const top = rows.slice(0, -1).filter(r => r.people.length).sort((a, b) => b.people.length - a.people.length);
  const lead = top[0] && top[0].people.length > (top[1]?.people.length || 0) ? top[0] : null;
  return `
    <article class="win">
      <div class="win-title"><h2>직업 분포</h2><span class="sub">${set}/${all.length}명이 직업을 정했어요${lead ? ` · 가장 많은 직업 ${lead.label}` : ''}</span></div>
      <div class="win-body job-chart" role="list">${rows.map(r => {
        const n = r.people.length, pct = all.length ? n / all.length * 100 : 0;
        return `<button type="button" class="jc-row${r.k === 'none' ? ' is-none' : ''}${jobFilter === r.k ? ' is-on' : ''}${jobFilter && jobFilter !== r.k ? ' is-dim' : ''}" data-job-filter="${r.k}" role="listitem"
            title="${esc(r.people.join(', ') || '없음')}" aria-label="${esc(r.label)} ${n}명">
          <span class="jc-label">${r.label}</span>
          <span class="jc-track"><i style="width:${(n / max * 100).toFixed(1)}%"></i></span>
          <span class="jc-n num"><b>${n}</b>명 <small>${pct.toFixed(0)}%</small></span>
        </button>`;
      }).join('')}</div>
      <div class="win-foot">막대를 누르면 그 직업 마을원만 보여요. 마우스를 올리면 이름이 나와요.</div>
    </article>`;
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

/* ── 마을원 정보 팝업 ── */
let current = null, viewer = null, svLoading = null;

function loadSkinview() {
  if (window.skinview3d) return Promise.resolve(window.skinview3d);
  if (!svLoading) svLoading = new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = SKINVIEW_URL; s.async = true; s.crossOrigin = 'anonymous';
    s.onload = () => (window.skinview3d ? ok(window.skinview3d) : no(new Error('no skinview3d')));
    s.onerror = () => { svLoading = null; no(new Error('load')); };
    document.head.append(s);
  });
  return svLoading;
}

function openMember(name) {
  current = name;
  $('#memberModal').hidden = false;
  document.body.classList.add('eff-lock');
  fillMember();
  const info = memberInfo()[name] || {};
  setupViewer().then(() => loadSkin(info.mc || ''));
  setTimeout(() => (info.mc ? $('#mmJob button') : $('#mmNick'))?.focus(), 60);
}
function closeMember() {
  $('#memberModal').hidden = true;
  document.body.classList.remove('eff-lock');
  if (viewer) { viewer.renderPaused = true; }
  current = null;
}

function fillMember(keepNick = false) {
  if (!current) return;
  const d = taxData();
  const m = d?.members.find(x => x.name === current);
  const info = memberInfo()[current] || {};
  $('#mmName').textContent = current;
  if (!keepNick || document.activeElement !== $('#mmNick')) $('#mmNick').value = info.mc || '';
  $('#mmJob').innerHTML = JOBS.map(([k, n, ic]) => `<button type="button" class="pill${info.job === k ? ' is-on' : ''}" data-job="${k}" aria-pressed="${info.job === k}">${ic} ${n}</button>`).join('');
  $('#mmTax').innerHTML = m && d.goal
    ? `<div class="kpi-k">마을 세금</div><div class="mm-tax-v num">${fmtNum(m.paid)}<small>/ ${fmtNum(d.goal)}</small></div>
       <div class="tax-bar sm"><i style="width:${Math.min(100, m.paid / d.goal * 100).toFixed(1)}%"></i></div>
       <div class="kpi-s">${m.paid >= d.goal ? '목표 달성 🎉' : `${fmtNum(d.goal - m.paid)} 남음`}</div>`
    : '';
  $('#mmSaved').textContent = info.at ? `마지막 수정 ${new Date(info.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}` : '';
}

function saveMember(part) {
  if (!current) return;
  const name = current;
  store.update(KEYS.townMembers, {}, all => {
    const next = { ...(all[name] || {}), ...part, at: Date.now() };
    if (!next.mc) delete next.mc;
    if (!next.job) delete next.job;
    if (!next.mc && !next.job) delete all[name]; else all[name] = next;
    return all;
  });
  $('#mmSaved').textContent = '저장했어요 · 다른 마을원 화면에도 바로 반영돼요';
}

async function setupViewer() {
  const stage = $('#mmStage');
  try {
    const sv = await loadSkinview();
    if (!viewer) {
      viewer = new sv.SkinViewer({ canvas: $('#mmCanvas'), width: stage.clientWidth || 300, height: stage.clientHeight || 380 });
      viewer.fov = 45; viewer.zoom = 0.72;
      viewer.controls.enableRotate = true; viewer.controls.enableZoom = true; viewer.controls.enablePan = false;
      viewer.animation = new sv.IdleAnimation();
      viewer.autoRotate = false;
      new ResizeObserver(() => { if (viewer && stage.clientWidth) viewer.setSize(stage.clientWidth, stage.clientHeight); }).observe(stage);
    }
    viewer.renderPaused = false;
    stage.classList.remove('is-err');
  } catch {
    stage.classList.add('is-err');
    $('#mmStageMsg').textContent = '3D 뷰어를 불러오지 못했어요';
  }
}

async function loadSkin(nick) {
  const stage = $('#mmStage');
  if (!viewer) return;
  const name = nick && MC_RE.test(nick) ? nick : 'MHF_Steve';
  stage.classList.add('is-loading'); stage.classList.remove('is-err');
  $('#mmStageMsg').textContent = '스킨 불러오는 중…';
  for (const url of [SKIN_URL(name), SKIN_URL_2(name)]) {
    try { await viewer.loadSkin(url, { model: 'auto-detect' }); stage.classList.remove('is-loading'); $('#mmStageMsg').textContent = nick ? '' : '닉네임을 넣으면 그 플레이어 스킨이 보여요'; return; } catch { /* 다음 주소로 */ }
  }
  stage.classList.remove('is-loading'); stage.classList.add('is-err');
  $('#mmStageMsg').textContent = '스킨을 불러오지 못했어요';
}
