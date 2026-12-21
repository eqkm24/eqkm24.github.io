/* ==========================================================================
   settings.js — 화면 설정 팝업
   설정값은 <html data-*> 속성으로 걸고, 색·크기는 base.css 가 처리합니다.
   ========================================================================== */
import * as store from './store.js';
import { KEYS } from './store.js';
import { setCompact } from './calc.js';
import { $, esc, toast, armButton, profile, patch as patchKey, clampLv, stepper, wireSteppers } from './ui.js';
import { MAX_LV } from './data.js';
import { syncState, onSyncState } from './sync.js';
import { liveState, onLive } from './live.js';
import { taxInfo, onTax, refreshTax } from './view-tax.js';

const DEFAULT = { accent: 'yellow', font: 'm', compact: false, dots: true, motion: true };

const ACCENTS = [
  { id: 'yellow', name: '버터', sw: ['#ffd84a', '#fff4cf'] },
  { id: 'mint',   name: '민트', sw: ['#5fd6a8', '#e6f8ef'] },
  { id: 'peach',  name: '복숭아', sw: ['#ff9f86', '#fff0ea'] },
  { id: 'sky',    name: '하늘', sw: ['#6cbcff', '#eaf5ff'] },
  { id: 'grape',  name: '포도', sw: ['#b79cff', '#f3eeff'] },
];
const FONTS = [['s', '작게'], ['m', '보통'], ['l', '크게']];

export const settings = () => ({ ...DEFAULT, ...store.get(KEYS.settings, {}) });

export function applySettings(s = settings()) {
  const root = document.documentElement.dataset;
  root.accent = s.accent;
  root.font = s.font;
  root.dots = s.dots ? 'on' : 'off';
  root.motion = s.motion ? 'on' : 'off';
  setCompact(s.compact);
}

function patch(p) {
  const next = { ...settings(), ...p };
  applySettings(next);              // 화면을 다시 그리기 전에 먼저 적용
  store.set(KEYS.settings, next);
}

export function initSettings() {
  applySettings();
  store.on(KEYS.settings, () => { applySettings(); renderSettings(); });
  onSyncState(() => renderSettings());
  onLive(() => renderSettings());
  onTax(() => renderSettings());

  const body = $('#settingsBody');
  wireSteppers(body);
  body.addEventListener('change', e => {
    if (e.target.id === 'setAlchLv') patchKey(KEYS.profile, { alchLv: clampLv(e.target.value) });
  });
  body.addEventListener('click', e => {
    const a = e.target.closest('[data-accent]');
    if (a) patch({ accent: a.dataset.accent });
    const f = e.target.closest('[data-font]');
    if (f) patch({ font: f.dataset.font });
    const t = e.target.closest('[data-toggle]');
    if (t) patch({ [t.dataset.toggle]: !settings()[t.dataset.toggle] });
    if (e.target.closest('#taxRefresh')) refreshTax();
    if (e.target.closest('#setReset')) { applySettings({ ...DEFAULT }); store.set(KEYS.settings, { ...DEFAULT }); toast('설정을 처음으로 되돌렸어요'); }
    const wipe = e.target.closest('#setWipe');
    if (wipe) armButton(wipe, '입력한 시세·단가 지우기', () => {
      [KEYS.cookPrices, KEYS.elixirPrices, KEYS.ingPrices].forEach(k => store.set(k, {}));
      toast('시세와 재료 단가를 모두 지웠어요');
    });
  });
}

const SYNC_TEXT = {
  off:        ['chip', '이 브라우저에만 저장', '시세와 단가가 이 브라우저에만 저장돼요. js/firebase-config.js 를 채우면 연동돼요.'],
  connecting: ['chip season', '연결 중…', 'Firebase 에 연결하고 있어요.'],
  online:     ['chip fresh', '실시간 연동 중', '판매가 · 재료 단가가 다른 PC와 공유받은 사람에게 바로 반영돼요. 숙련도 · 알람 · 화면 설정은 각자 저장돼요.'],
  offline:    ['chip stale', '연결 끊김', '다시 연결되면 그동안 고친 값을 자동으로 올려요.'],
  error:      ['chip stale', '연동 안 됨', ''],
};
function liveRow() {
  const s = liveState();
  const [cls, label] = s.status === 'online' ? ['chip fresh', '자동 반영 중'] : s.status === 'error' ? ['chip stale', '연결 안 됨'] : ['chip season', '불러오는 중…'];
  const desc = s.status === 'online' ? `연금술사 상점 비약 ${s.counts.elixir}가지 (무별 · 은별 · 금별)를 2분마다 확인해요` : (s.error || '기린월드 prices.json 을 불러오고 있어요');
  return `
    <div class="set-row">
      <div class="set-text"><div class="set-title">기린월드 공식 시세</div><div class="set-desc">${esc(desc)}</div></div>
      <span class="${cls}">${label}</span>
    </div>`;
}

function taxRow() {
  const t = taxInfo();
  const [cls, label] = t.status === 'online' ? ['chip fresh', '연결됨'] : t.status === 'error' ? ['chip stale', '못 읽음'] : t.status === 'loading' ? ['chip season', '읽는 중…'] : ['chip', '대기'];
  return `
    <div class="set-row">
      <div class="set-text"><div class="set-title">마을 세금 시트</div><div class="set-desc">${esc(t.text)}</div>
        <div class="row" style="gap:6px;margin-top:6px">
          <button class="btn btn-sm" type="button" id="taxRefresh">새로 불러오기</button>
          <a class="btn btn-sm btn-ghost" href="${t.sheetUrl}" target="_blank" rel="noopener">시트 열기 ↗</a>
        </div></div>
      <span class="${cls}">${label}</span>
    </div>`;
}

function syncRow() {
  const { state, detail } = syncState();
  const [cls, label, desc] = SYNC_TEXT[state];
  return `
    <div class="set-row">
      <div class="set-text"><div class="set-title">DB 연동</div><div class="set-desc">${esc(detail || desc)}</div></div>
      <span class="${cls}">${label}</span>
    </div>`;
}

function toggleRow(key, title, desc, on) {
  return `
    <div class="set-row">
      <div class="set-text"><div class="set-title">${title}</div><div class="set-desc">${desc}</div></div>
      <button class="switch${on ? ' is-on' : ''}" type="button" data-toggle="${key}" role="switch" aria-checked="${on}" aria-label="${esc(title)}"><i></i></button>
    </div>`;
}

export function renderSettings() {
  const s = settings();
  $('#settingsBody').innerHTML = `
    <div class="set-group">
      <h3>내 연금술사</h3>
      <div class="set-row">
        <div class="set-text"><div class="set-title">숙련도</div><div class="set-desc">작업당 병 수 · 재료 손실 방지 · 해금 계산에 써요 (1~${MAX_LV})</div></div>
        <div class="set-lv">${stepper('setAlchLv', profile().alchLv, { label: '연금술사 숙련도' })}</div>
      </div>
    </div>

    <div class="set-group">
      <h3>포인트 색</h3>
      <div class="swatches">${ACCENTS.map(a => `
        <button type="button" class="swatch${s.accent === a.id ? ' is-on' : ''}" data-accent="${a.id}" aria-pressed="${s.accent === a.id}">
          <span class="sw" style="background:linear-gradient(135deg, ${a.sw[0]} 50%, ${a.sw[1]} 50%)"></span>
          <span>${a.name}</span>
        </button>`).join('')}</div>
    </div>

    <div class="set-group">
      <h3>글자 크기</h3>
      <div class="seg seg-fill">${FONTS.map(([id, n]) =>
        `<button type="button" data-font="${id}" class="${s.font === id ? 'is-on' : ''}">${n}</button>`).join('')}</div>
    </div>

    <div class="set-group">
      <h3>보기</h3>
      ${toggleRow('compact', '큰 숫자 줄여 보기', '551,747 → 55.2만', s.compact)}
      ${toggleRow('dots', '배경 도트 무늬', '바탕에 작은 점 무늬를 깔아요', s.dots)}
      ${toggleRow('motion', '움직임 효과', '버튼 · 화면 전환 애니메이션', s.motion)}
    </div>

    <div class="set-group">
      <h3>데이터</h3>
      ${syncRow()}
      ${liveRow()}
      ${taxRow()}
      <div class="row">
        <button class="btn btn-sm" type="button" id="setReset">설정 처음으로</button>
        <button class="btn btn-sm btn-danger" type="button" id="setWipe">입력한 시세·단가 지우기</button>
      </div>
    </div>`;
}
