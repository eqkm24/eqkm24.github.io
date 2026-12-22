/* ==========================================================================
   view-alchemy.js — 비약 효율 계산기
   화면: 왼쪽 설정 · 보기 / 오른쪽 등급별 1위 요약 + 순위 카드 / 카드 누르면 상세 팝업
   비약마다 무별 · 은별 · 금별 3등급을 따로 계산합니다.
     1병당 원가  = 작업당 재료비 ÷ 작업당 나온 병 수 (등급과 무관)
     차액(이윤)  = 현재 변동가 − 1병당 원가  (현재 변동가: 이번 주기 직접 입력 → 공식 시세 → 저장값)
     마진율      = 1병당 이윤 ÷ 판매가 · 원가율 = 1병당 원가 ÷ 판매가
     시세 위치   = 기준가 -20% ~ +10% 범위 안에서 지금 값이 어디쯤인지
   판매가 입력은 '시세 입력' 탭에서만 합니다.
   ========================================================================== */
import { ELIXIRS, ALCH_RULES, GRADE_KEYS, GRADE_NAME, GRADE_SUB, PRICE_RANGE, ELIXIR_BASE, ELIXIR_JOBS, MINERALS, ING_DEFAULT } from './data.js';
import * as store from './store.js';
import { KEYS } from './store.js';
import { elixirEfficiency, unitStats, fmtNum, fmtSigned, cycleInfo } from './calc.js';
import {
  $, $$, esc, profile, alchOpts, patch, clampLv, stepper, wireSteppers, alchContext,
  ingPrices, freshChip, icon, toolOptions, gradedPrices, ingPricesRaw, selfSupply,
} from './ui.js';

let selected = null;
let query = '';

const GROUPS = [['rank', '순위'], ['job', '직업'], ['mineral', '광물'], ['wood', '심재'], ['lv', '숙련도']];
const WOODS = ['참나무 심재', '자작나무 심재', '가문비나무 심재', '정글나무 심재', '짙은 참나무 심재', '벚나무 심재', '창백한 참나무 심재'];
const JOB_OF = Object.fromEntries(ELIXIR_JOBS.map(([k, n, ic]) => [k, { n, ic }]));
const MIN_SHORT = { pure: '순수', alch: '연금', hard: '강화' };
/* 묶음: [키, 제목] 목록과 비약 → 키 */
function groupsOf(by) {
  if (by === 'job') return { list: ELIXIR_JOBS.map(([k, n, ic]) => [k, `${ic} ${n}`]), of: e => e.job };
  if (by === 'mineral') return { list: [...MINERALS.map(m => [m, m]), ['none', '광물 없음 (바닐라)']], of: e => e.min?.m || 'none' };
  if (by === 'wood') return { list: [...WOODS.map(w => [w, w]), ['none', '심재 없음 (바닐라)']], of: e => e.wood?.[0] || 'none' };
  if (by === 'lv') return { list: [[0, '바닐라'], [1, '숙련도 1'], [10, '숙련도 10'], [20, '숙련도 20']], of: e => e.lv };
  return null;
}
const SORTS = [['profit', '1병당 이윤'], ['margin', '마진율'], ['pos', '시세 위치']];
const pct = v => (v == null ? '—' : `${v.toFixed(1)}%`);
const tone = v => (v == null ? 'faint' : v >= 0 ? 'gain' : 'loss');
const norm = s => String(s).replace(/\s+/g, '');

/* 기준가 · 범위 (공식 시세 기준가 → 없으면 위키 상점 기준가) */
export function rangeOf(name, g, cur) {
  const m = (store.get(KEYS.live, {}) || {}).elixir?.[name]?.[g];
  // 공식 시세의 기준가 → 없으면 위키 상점 기준가
  const base = m?.base ?? (m?.pct != null && cur ? Math.round(cur / (1 + m.pct / 100)) : null) ?? ELIXIR_BASE[name]?.[GRADE_KEYS.indexOf(g)];
  if (!base) return null;
  const min = base * (1 + PRICE_RANGE.min / 100), max = base * (1 + PRICE_RANGE.max / 100);
  const pos = cur ? Math.min(1, Math.max(0, (cur - min) / (max - min))) : null;
  return { base, min, max, pos, toMax: cur ? Math.max(0, Math.floor(max) - cur) : null };
}
export function rangeBar(r, compact = false) {
  if (!r) return '';
  const basePos = (-PRICE_RANGE.min) / (PRICE_RANGE.max - PRICE_RANGE.min) * 100;   // 기준가 위치 (약 67%)
  return `<div class="rg${compact ? ' rg-sm' : ''}" title="최저 ${fmtNum(r.min)} · 기준 ${fmtNum(r.base)} · 최고 ${fmtNum(r.max)}">
    <i class="rg-base" style="left:${basePos}%"></i>${r.pos != null ? `<i class="rg-dot" style="left:${(r.pos * 100).toFixed(1)}%"></i>` : ''}
  </div>${compact ? '' : `<div class="rg-lbl num"><span>${fmtNum(r.min)}</span><span>기준 ${fmtNum(r.base)}</span><span>${fmtNum(r.max)}</span></div>`}`;
}

export function initAlchemy() {
  const side = $('.eff-side');
  wireSteppers(side);
  side.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'alLv') patch(KEYS.profile, { alchLv: clampLv(t.value) });
    if (t.id === 'alPestle') patch(KEYS.profile, { tools: { ...profile().tools, pestle: +t.value } });
    if (t.id === 'alScale') patch(KEYS.alchOpts, { scaleIngredients: t.checked });
    if (t.id === 'alMineral') patch(KEYS.alchOpts, { mineralMode: t.value });
  });
  side.addEventListener('click', e => {
    const b = e.target.closest('[data-mm]');
    if (b) patch(KEYS.alchOpts, { mineralMode: b.dataset.mm });
  });
  $('#effTools').addEventListener('click', e => {
    const t = e.target.closest('[data-group]');
    if (t) patch(KEYS.alchOpts, { groupBy: t.dataset.group });
  });
  $('#effSearch').addEventListener('input', e => { query = e.target.value.trim(); renderAlchemy(); });

  /* 카드 · 요약 → 상세 팝업 */
  const open = name => { selected = name; renderAlchemy(); $('#effModal').hidden = false; document.body.classList.add('eff-lock'); $('#effModal [data-eff-close]').focus(); };
  const close = () => { $('#effModal').hidden = true; document.body.classList.remove('eff-lock'); };
  $('.eff-main').addEventListener('click', e => {
    const c = e.target.closest('[data-name]');
    if (c) open(c.dataset.name);
  });
  $('.eff-main').addEventListener('keydown', e => {
    const c = e.target.closest('[data-name]');
    if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(c.dataset.name); }
  });
  $('#effModal').addEventListener('click', e => { if (e.target.id === 'effModal' || e.target.closest('[data-eff-close], [data-goto-cat]')) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#effModal').hidden) close(); });
  addEventListener('hashchange', close);
}

let liveNow = {}, cycleStart = 0;
function rowOf(e, prices, ip, ctx) {
  const x = elixirEfficiency(e, 0, ip, ctx);           // 원가 · 나온 병 수 (판매가와 무관)
  const grades = {};
  for (const g of GRADE_KEYS) {
    // 현재 변동가: 이번 주기에 직접 넣은 값 → 공식 변동 시세(지금) → 저장된 값 순
    const entry = prices[g][e.name];
    const live = liveNow[e.name]?.[g]?.price;
    const manual = entry && !entry.auto && entry.at >= cycleStart;
    const price = (manual ? entry.price : live ?? entry?.price) || 0;
    const src = manual ? 'manual' : live != null ? 'live' : entry ? 'saved' : '';
    grades[g] = { price, src, entry, ...unitStats(x, price), range: rangeOf(e.name, g, price) };
  }
  return { e, key: e.name, ...x, unitCost: x.made > 0 ? x.cost / x.made : 0, grades };
}

export function renderAlchemy() {
  const ctx = alchContext();
  const o = alchOpts();
  renderOptions(ctx, o);

  const prices = Object.fromEntries(GRADE_KEYS.map(g => [g, gradedPrices('elixir', g)]));
  liveNow = (store.get(KEYS.live, {}) || {}).elixir || {};
  cycleStart = cycleInfo().start;
  const ip = ingPrices();
  const all = ELIXIRS.map(e => rowOf(e, prices, ip, ctx));
  let rows = all;
  if (query) rows = rows.filter(x => norm(`${x.e.name}의 비약`).includes(norm(query)));

  // 카드 대표 값 = 변동가가 있는 등급 중 (현재 변동가 − 1병당 원가)가 가장 큰 등급
  const gOf = x => {
    if (x.rareSure && x.grades.rare.price) return 'rare';
    const has = GRADE_KEYS.filter(g => x.grades[g].price);
    return has.length ? has.reduce((a, b) => (x.grades[b].unitProfit > x.grades[a].unitProfit ? b : a)) : null;
  };
  const val = x => { const g = gOf(x); return g ? x.grades[g].unitProfit : -Infinity; };
  rows.sort((a, b) => (a.locked - b.locked) || (val(b) - val(a)) || ELIXIRS.indexOf(a.e) - ELIXIRS.indexOf(b.e));
  if (!selected || !ELIXIRS.some(e => e.name === selected)) selected = rows[0]?.e.name ?? ELIXIRS[0].name;

  /* 등급별 1위 (해금된 것 중 현재 변동가 − 1병당 원가) */
  $('#effTop').innerHTML = GRADE_KEYS.map(g => {
    const best = all.filter(x => !x.locked && x.grades[g].price).sort((a, b) => b.grades[g].unitProfit - a.grades[g].unitProfit)[0];
    if (!best) return `<div class="eff-best g-${g} is-empty"><div class="eb-h"><span class="gchip g-${g}">${GRADE_NAME[g]}</span> 1위</div><div class="faint">판매가가 들어오면 보여요</div></div>`;
    const v = best.grades[g];
    return `<button type="button" class="eff-best g-${g}" data-name="${esc(best.key)}">
      <div class="eb-h"><span class="gchip g-${g}">${GRADE_NAME[g]}</span> 1위</div>
      <div class="eb-n">${icon(best.e.name, 's')}${esc(best.e.name)}의 비약</div>
      <div class="eb-v num ${tone(v.unitProfit)}">${fmtSigned(v.unitProfit)}<small>/병</small></div>
      <div class="eb-f num">변동가 ${fmtNum(v.price)} − 원가 ${fmtNum(best.unitCost, best.unitCost && best.unitCost < 10 ? 1 : 0)}</div>
      <div class="eb-s num">마진 ${pct(v.margin)}</div>
    </button>`;
  }).join('');

  const by = GROUPS.some(([k]) => k === o.groupBy) ? o.groupBy : 'rank';
  $('#effCount').textContent = `${rows.length}가지 · (현재 변동가 − 1병당 원가) 큰 순${by !== 'rank' ? ` · ${GROUPS.find(([k]) => k === by)[1]}별로 묶음` : ''}`;

  const grp = groupsOf(by);
  const sections = grp ? grp.list.map(([k, title]) => [title, rows.filter(x => grp.of(x.e) === k)]).filter(([, r]) => r.length) : [[null, rows]];
  $('#effGrid').classList.toggle('is-grouped', !!grp);
  $('#effGrid').innerHTML = rows.length ? sections.map(([title, list]) => {
    let rank = 0;
    const cards = list.map(x => cardHtml(x, gOf(x), () => ++rank));
    return title == null ? cards.join('') : `<section class="eff-group"><h3 class="eff-gh">${esc(title)} <span class="chip">${list.length}</span></h3><div class="eff-grid">${cards.join('')}</div></section>`;
  }).join('') : `<div class="empty">조건에 맞는 비약이 없어요.</div>`;

  renderDetail(all.find(r => r.key === selected), ctx);
}

/* 카드: 모든 카드가 같은 칸 구성 → 높이가 같아 줄이 반듯하게 맞음
   머리(순위 · 아이콘 · 이름 · 칩 한 줄) / 대표 이윤 / 무별 · 은별 · 금별 3칸 */
function cardHtml(x, G, nextRank) {
  const v = G ? x.grades[G] : null;
  const ok = !x.locked && !!v;
  const rank = ok ? nextRank() : 0;
  const job = JOB_OF[x.e.job];
  const tags = [
    `<span class="chip stage">${x.e.vanilla ? '바닐라' : 'Lv ' + x.e.lv}</span>`,
    job ? `<span class="chip">${job.ic} ${job.n}</span>` : '',
    x.e.min ? `<span class="chip" title="순수 ${x.e.min.pure}${x.e.min.alch ? ` = 연금 ${x.e.min.alch}` : ''}${x.e.min.hard ? ` = 강화 ${x.e.min.hard}` : ''}">순수한 ${esc(x.e.min.m)} ${x.e.min.pure}</span>` : '',
  ].join('');
  return `
  <article class="eff-card${x.locked ? ' is-locked' : ''}${ok && rank <= 3 ? ' is-top' : ''}${v ? '' : ' is-empty'}" data-name="${esc(x.key)}" tabindex="0" role="button" aria-label="${esc(x.e.name)}의 비약 상세 보기">
    <div class="ec-head">
      ${ok ? `<span class="medal num${rank <= 3 ? ' m' + rank : ''}">${rank}</span>` : '<span class="medal is-none">–</span>'}
      ${icon(x.e.name, 'm')}
      <div class="ec-title"><div class="ec-name">${esc(x.e.name)}의 비약</div><div class="ec-tags">${tags}</div></div>
      ${x.locked ? `<span class="ec-lock" title="숙련도 ${x.e.lv} 해금">🔒 Lv ${x.e.lv}</span>` : ''}
    </div>
    <div class="ec-main">
      ${v ? `<div class="ec-best">
          <div class="kpi-k">현재 변동가 − 원가 <span class="gchip g-${G}">${GRADE_NAME[G]}</span>${x.rareSure ? '<span class="chip sure">확정</span>' : ''}</div>
          <div class="ec-profit num ${tone(v.unitProfit)}">${fmtSigned(v.unitProfit)}<small>쿠키</small></div>
          <div class="ec-formula num">${fmtNum(v.price)} − ${fmtNum(x.unitCost, x.unitCost && x.unitCost < 10 ? 1 : 0)}</div>
        </div>
        <div class="ec-kv"><span>변동가</span><b class="num">${fmtNum(v.price)}</b><span>마진율</span><b class="num ${tone(v.margin)}">${pct(v.margin)}</b></div>`
      : `<div class="ec-none">변동가가 아직 없어요</div>`}
    </div>
    <div class="ec-grades">${GRADE_KEYS.map(g => {
      const w = x.grades[g];
      return `<span class="ec-g${g === G ? ' is-on' : ''}"><span class="gchip g-${g}">${GRADE_NAME[g]}</span><b class="num">${w.price ? fmtNum(w.price) : '—'}</b><small class="num ${w.price ? tone(w.unitProfit) : 'faint'}">${w.price ? fmtSigned(w.unitProfit) : '&nbsp;'}</small></span>`;
    }).join('')}</div>
  </article>`;
}

function renderOptions(ctx, o) {
  const p = profile();
  $('#alchSummary').innerHTML = `${ctx.mineralMode === 'pure' ? '<b>순수한 광물</b> · 9종 금별 확정 · ' : '<b>가장 싼 광물 등급</b> · 등급은 확률대로 · '}<b>${ctx.tier.tier}차</b> · 작업당 <b>${ctx.tier.perTask}병</b> · 재료 손실 방지 <b>${fmtNum(ctx.lvFx.lossGuard, 1)}%</b>${ctx.bonusPct ? ` · 축복 <b>+${ctx.bonusPct}%</b>` : ''}`;
  if (!$('#alPestle')) {   // 처음 한 번만 그림
    $('#alchOptions').innerHTML = `
      <div class="field"><label for="alPestle">막자 강화 · 토트의 축복</label>
        <select class="select" id="alPestle">${toolOptions('pestle', p.tools.pestle)}</select></div>
      <div class="field mm-field"><span class="label">광물</span>
        <div class="seg seg-sm" id="alMineral" role="group" aria-label="광물 넣는 방법">
          <button type="button" data-mm="pure" title="광물 칸을 모두 순수한 광물로 · 9종은 금별 확정">순수한 광물</button>
          <button type="button" data-mm="cheap" title="순수 1 = 연금 3 = 강화 6 중 가장 싼 등급 · 등급은 확률대로">가장 싼 등급</button>
        </div></div>
      <label class="check"><input type="checkbox" id="alScale"> 작업당 개수만큼 재료 소모</label>`;
  }
  $$('#alMineral [data-mm]').forEach(b => b.classList.toggle('is-on', b.dataset.mm === ctx.mineralMode));
  $('#alPestle').value = p.tools.pestle;
  $('#alScale').checked = !!o.scaleIngredients;
  const by = GROUPS.some(([k]) => k === o.groupBy) ? o.groupBy : 'rank';
  $('#alchTierSeg').innerHTML = GROUPS.map(([k, l]) => `<button type="button" role="tab" aria-selected="${by === k}" data-group="${k}" class="pill${by === k ? ' is-on' : ''}">${l}</button>`).join('');
}

function renderDetail(x, ctx) {
  const e = x.e;
  const ings = x.ings;
  const raw = ingPricesRaw(), self = selfSupply();
  const kindOf = i => i.name.includes('심재') ? '희귀 심재' : i.mineral ? `광물 · 순수 ${e.min.pure}${e.min.alch ? ` = 연금 ${e.min.alch}` : ''}${e.min.hard ? ` = 강화 ${e.min.hard}` : ''}` : i.name === '물병' ? '공통' : '바닐라';
  const priceTxt = n => self[n] ? '직접 수급 · 0원' : raw[n] ? `${fmtNum(raw[n])} 쿠키` : ING_DEFAULT[n] ? `${fmtNum(ING_DEFAULT[n])} 쿠키 · 상점` : '단가 없음';

  $('#alchDetailTitle').textContent = `${e.name}의 비약`;
  $('#alchDetail').innerHTML = `
    <div class="detail-hero">${icon(e.name, 'l')}<div><div class="dh-name">${esc(e.name)}의 비약</div>
      <div class="dh-sub">${JOB_OF[e.job] ? `${JOB_OF[e.job].ic} ${JOB_OF[e.job].n} · ` : ''}${esc(e.effect)} · ${e.vals.map((v, i) => `${GRADE_NAME[GRADE_KEYS[i]]} ${v}${e.unit}`).join(' / ')}</div></div></div>
    ${x.rareSure ? '<p class="sure-note">광물 칸을 모두 <b>순수한 광물</b>로 채워서 확률과 상관없이 <b>금별(희귀)</b>로 나와요. 이 비약은 금별 값으로 계산해요.</p>'
      : e.rareSure ? '<p class="sure-note is-hint">광물 칸을 모두 순수한 광물로 채우면 확률과 상관없이 금별(희귀)로 나와요.</p>' : ''}

    <div class="gcards">${GRADE_KEYS.map(g => {
      const v = x.grades[g];
      if (!v.price) return `<div class="gcard g-${g} is-empty"><div class="gcard-h"><span class="gchip g-${g}">${GRADE_NAME[g]}</span><span class="faint">${GRADE_SUB[g]}</span></div><div class="empty" style="padding:14px 6px">변동가가 없어요</div></div>`;
      return `
      <div class="gcard g-${g} ${v.unitProfit >= 0 ? 'is-gain' : 'is-loss'}">
        <div class="gcard-h"><span class="gchip g-${g}">${GRADE_NAME[g]}</span><span class="faint">${GRADE_SUB[g]}</span><span class="spacer"></span>${freshChip(v.entry)}</div>
        <div class="kpi-k">현재 변동가 − 1병당 원가</div>
        <div class="gcard-v num">${fmtSigned(v.unitProfit)}<small>쿠키</small></div>
        <div class="kpi-s num">변동가 ${fmtNum(v.price)}${v.src === 'manual' ? ' (직접 입력)' : v.src === 'live' ? ' (공식 시세)' : v.src === 'saved' ? ' (저장된 값)' : ''} − 원가 ${fmtNum(x.unitCost, x.unitCost > 0 && x.unitCost < 10 ? 1 : 0)}</div>
        <div class="gcard-m">
          <div><span class="kpi-k">마진율</span><b class="num ${tone(v.margin)}">${pct(v.margin)}</b></div>
          <div><span class="kpi-k">원가율</span><b class="num">${pct(v.costRatio)}</b></div>
        </div>
        ${v.range ? `<div class="gcard-r"><div class="kpi-k">시세 위치 <span class="faint">기준가 -20% ~ +10%</span></div>${rangeBar(v.range)}
          <div class="kpi-s">${v.range.toMax ? `최고가까지 <b class="num">+${fmtNum(v.range.toMax)}</b>` : '<b>최고가예요</b>'}</div></div>` : ''}
      </div>`;
    }).join('')}</div>

    <div class="slots">${ings.map(i => `
      <div class="slot">
        <span class="nm">${icon(i.name, 's')}${esc(i.name)}</span><span class="qty num">×${i.qty}</span>
        <span class="kind">${kindOf(i)}</span>
        <span class="slot-price${self[i.name] ? ' is-self' : raw[i.name] || ING_DEFAULT[i.name] ? '' : ' is-empty'}">${priceTxt(i.name)}</span>
      </div>`).join('')}
    </div>
    <div class="row" style="justify-content:flex-end;gap:6px">
      <button class="btn btn-sm" type="button" data-open="prices" data-goto-cat="elixir">판매가 수정</button>
      <button class="btn btn-sm" type="button" data-open="prices" data-goto-cat="alchIng">재료 단가 수정</button>
    </div>
    <div class="calc-lines">
      <div class="calc-line"><span class="k">재료 1세트 (물병 포함)</span><span class="num">${fmtNum(x.perSet)} 쿠키</span></div>
      <div class="calc-line"><span class="k">작업당 재료비 (총) · 손실 방지 ${fmtNum(x.lossGuard, 1)}%</span><span class="num">${fmtNum(x.cost)} 쿠키</span></div>
      <div class="calc-line"><span class="k">작업당 결과${ctx.bonusPct ? ` (축복 +${ctx.bonusPct}%)` : ''}</span><span class="num">${fmtNum(x.made, 2)}병</span></div>
      <div class="calc-line total"><span class="k">1병당 원가</span><span class="num">${fmtNum(x.unitCost, 1)} 쿠키</span></div>
    </div>
    <p class="note">원가는 등급과 상관없이 같고, 판매가만 등급마다 달라요. 심재 · 광물은 따로 넣지 않으면 위키 상점 판매 값으로, 직접 수급 재료는 0원으로 계산해요. 비약 판매기한은 ${ALCH_RULES.sellDeadlineH}시간이에요.</p>`;
}
