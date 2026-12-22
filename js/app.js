/* ==========================================================================
   app.js — 시작점: 화면 전환(#해시) · 1초 시계 · 저장값 변경 시 다시 그리기
   새 화면을 추가하려면:
     1) index.html에 <section class="view" data-view="이름"> 와 메뉴 버튼 추가
     2) view-이름.js 에 init/render 작성
     3) 아래 VIEWS 에 등록
   ========================================================================== */
import * as store from './store.js';
import { KEYS } from './store.js';
import { cycleInfo, fmtDuration } from './calc.js';
import { $, $$ } from './ui.js';
import { initHome, renderHome } from './view-home.js';
import { initTax } from './view-tax.js';
import { initTown, renderTown } from './view-town.js';
import { initAlchemy, renderAlchemy } from './view-alchemy.js';
import { initAlarm, renderAlarm, tickAlarm } from './view-alarm.js';
import { initDock, onOpen, isOpen } from './dock.js';
import { initSettings, renderSettings } from './settings.js';
import { initSync } from './sync.js';
import { initMarket } from './market.js';
import { initHistory } from './history.js';
import { initHistoryView, renderHistoryView } from './view-history.js';
import { initPrices, renderPrices } from './view-prices.js';
import { initTrade, renderTrade } from './view-trade.js';
import { initLive, onLive } from './live.js';

const openPrices = () => document.querySelector('.dock-btn[data-open="prices"]').click();

const VIEWS = {
  home:    { init: initHome,    render: renderHome },
  calc:    { init: initAlchemy, render: renderAlchemy },
  history: { init: initHistoryView, render: renderHistoryView },
  trade:   { init: initTrade,   render: renderTrade },
  town:    { init: () => { initTax(); initTown(); }, render: renderTown },
};

let current = 'home';

function show(name) {
  if (name === 'alchemy' || name === 'cook') name = 'calc';   // 예전 주소(#cook)도 비약 계산기로
  if (name === 'prices') { history.replaceState(null, '', '#home'); name = 'home'; setTimeout(() => openPrices(), 0); }   // 예전 #prices 주소
  if (name === 'tax') name = 'town';   // 예전 #tax 주소
  if (!VIEWS[name]) name = 'home';
  current = name;
  $$('.view').forEach(v => v.classList.toggle('is-active', v.dataset.view === name));
  $$('.menu-btn').forEach(b => b.classList.toggle('is-active', b.dataset.view === name));
  VIEWS[name].render();
}

function tick() {
  const c = cycleInfo();
  $('#marketChipLeft').textContent = fmtDuration(c.remain);
  const next = String((c.startHour + 3) % 24).padStart(2, '0');
  if (tick.next !== next) {      // 다음 시각 · 8칸 띠는 주기가 바뀔 때만
    tick.next = next;
    $('#marketChipCap').textContent = `${next}시 시세까지`;
    $('#marketChipStrip').innerHTML = Array.from({ length: 8 }, (_, i) => `<i class="${i < c.index ? 'past' : i === c.index ? 'now' : ''}"></i>`).join('');
  }
  $('#marketChip').classList.toggle('is-soon', c.remain < 10 * 60e3);
  VIEWS[current].tick?.();
  tickAlarm();   // 알람은 어느 화면에서든 울리도록 항상 확인

  // 주기가 바뀌면 '이번 시세' 표시를 새로 그림
  if (tick.lastStart && tick.lastStart !== c.start) VIEWS[current].render();
  tick.lastStart = c.start;
}

/* 저장값이 바뀌면 지금 화면만 다시 그림 (알람은 팝업만) */
Object.values(KEYS).forEach(k => {
  if (k === KEYS.alarms) store.on(k, () => renderAlarm());
  else store.on(k, () => { VIEWS[current].render(); if (isOpen('prices')) renderPrices(); });
});

Object.values(VIEWS).forEach(v => v.init());
initPrices();
initDock();
onOpen('prices', renderPrices);   // 시세 입력은 팝업 (메뉴 · 오른쪽 아래 ₩ 버튼)
initAlarm();
initSettings();
initMarket();
initHistory();
renderSettings();
renderAlarm();
initSync();
initLive();     // 기린월드 공식 변동 시세 자동 반영
onLive(() => { if (isOpen('prices')) renderPrices(); });   // firebase-config.js 가 채워져 있으면 DB 연동 시작
window.addEventListener('hashchange', () => show(location.hash.slice(1)));
/* 김미루네 작업실 → 홈을 줌인되듯 열기 (이미 홈이어도) */
$('.brand').addEventListener('click', e => {
  e.preventDefault();
  if (location.hash !== '#home') history.pushState(null, '', '#home');
  show('home');
  const v = $('.view[data-view="home"]');
  v.classList.remove('zoom-in'); void v.offsetWidth; v.classList.add('zoom-in');
  scrollTo({ top: 0, behavior: 'smooth' });
});
$('.view[data-view="home"]').addEventListener('animationend', e => e.currentTarget.classList.remove('zoom-in'));
show(location.hash.slice(1) || 'home');
tick();
setInterval(tick, 1000);
