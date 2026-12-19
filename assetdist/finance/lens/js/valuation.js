// 반달 렌즈 — 내재가치 판독기 (가정 기반 계산기, 투자 권유 아님)
import { h, svg, clear, finite, num, pct, price, clamp, median, tween, motionOK, infoTip } from './util.js';
import { dcf, reverseDcf, graham, perValue } from './model.js';


export function renderValuation(host, model, { peerPer = null } = {}) {
  clear(host);
  const cur = model.currency;
  const fcfQuote = finite(model.ttm.freeCashFlow) && finite(model.fx) ? model.ttm.freeCashFlow * model.fx : null;
  const units = model.unitsOutstanding;
  const g0 = finite(model.cagr) ? Math.round(clamp(model.cagr, 0, 20) * 2) / 2 : 6;
  const state = {
    fcf: fcfQuote, g1: g0, g2: Math.round(g0 / 2 * 2) / 2, discount: 9, terminal: 2.5,
    netCash: finite(model.netCash) && finite(model.fx) ? model.netCash * model.fx : 0, yieldPct: 5,
    per: finite(model.perMedian5y) ? Math.round(model.perMedian5y * 10) / 10 : finite(peerPer) ? Math.round(peerPer * 10) / 10 : null,
  };
  const word = cur === 'KRW' ? '억 원' : cur === 'USD' ? '억 달러' : `억 ${cur}`;

  const field = (key, label, { min, max, step, unit, help, scale = 1, digits = 1 }) => {
    const value = finite(state[key]) ? state[key] / scale : '';
    const input = h('input', { type: 'number', inputmode: 'decimal', step: String(step), value: value === '' ? '' : String(Math.round(value * 10 ** digits) / 10 ** digits), 'aria-label': label });
    const slider = min !== undefined ? h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(finite(state[key]) ? state[key] / scale : min), 'aria-hidden': 'true', tabindex: '-1' }) : null;
    const sync = (v, from) => { state[key] = v === '' || !finite(Number(v)) ? null : Number(v) * scale; if (from !== input) input.value = v; if (slider && from !== slider) slider.value = v; compute(); };
    input.addEventListener('input', () => sync(input.value, input));
    slider?.addEventListener('input', () => sync(slider.value, slider));
    return h('label', { class: `vf${slider ? '' : ' wide'}` }, h('span', { class: 'vf-label' }, label, help ? infoTip(label, help) : null), h('span', { class: 'vf-row' }, slider, h('span', { class: 'vf-input' }, input, h('em', {}, unit))));
  };
  const inputs = h('div', { class: 'val-inputs glass-inner' },
    h('h3', {}, '가정'),
    field('fcf', '기준 잉여현금흐름', { step: 1, unit: word, scale: 1e8, digits: 0, help: `최근 4분기(없으면 최근 연간) 영업현금흐름에서 설비투자를 뺀 돈이에요. ${model.ttm.basis || ''}` }),
    field('g1', '1~5년 성장률', { min: -10, max: 40, step: 0.5, unit: '%', help: `기본값은 최근 몇 년 매출 연평균 성장률(${finite(model.cagr) ? pct(model.cagr, 1) : '자료 없음'})을 0~20% 사이로 자른 값이에요.` }),
    field('g2', '6~10년 성장률', { min: -10, max: 25, step: 0.5, unit: '%', help: '성장은 시간이 지나면 느려지는 게 보통이라 앞의 절반으로 시작해요.' }),
    field('discount', '할인율', { min: 5, max: 15, step: 0.5, unit: '%', help: '미래의 돈을 지금 가치로 바꿀 때 쓰는 기대수익률이에요. 높을수록 보수적이에요.' }),
    field('terminal', '영구성장률', { min: 0, max: 4.5, step: 0.25, unit: '%', help: '10년 뒤부터 영원히 이어진다고 보는 성장률이에요. 경제성장률보다 낮게 잡아요.' }),
    field('netCash', '순현금 (현금 - 차입금)', { step: 10, unit: word, scale: 1e8, digits: 0, help: finite(model.netCash) ? '최근 재무상태표의 현금에서 총차입금을 뺐어요.' : '부채 자료가 없어 0으로 시작해요. 아는 값으로 바꿔 넣을 수 있어요.' }),
    field('per', '기준 PER', { min: 5, max: 60, step: 0.5, unit: '배', help: finite(model.perMedian5y) ? `이 회사의 지난 5년 PER 중간값(${num(model.perMedian5y, 1)}배)이에요.` : '과거 PER 자료가 부족해 경쟁사 중간값을 썼어요. 직접 바꿀 수 있어요.' }),
    field('yieldPct', '우량 회사채 금리', { min: 2, max: 9, step: 0.25, unit: '%', help: '그레이엄 공식의 Y 값이에요. 금리가 높을수록 적정가가 낮아져요.' }),
    h('p', { class: 'note' }, `주식 수 ${finite(units) ? num(units / 1e6, 1) + '백만 주' : '—'}${model.adrRatio > 1 ? ` (ADR 1주 = 원주 ${model.adrRatio}주 기준)` : ''}${model.finCurrency !== cur && finite(model.fx) ? ` · 재무 ${model.finCurrency}→${cur} 환율 ${num(model.fx, 5)}` : ''}`));

  const gaugeBox = h('div', { class: 'gauge-box' });
  const verdict = h('div', { class: 'verdict', 'aria-live': 'polite' });
  const methods = h('div', { class: 'methods' });
  const sens = h('div', { class: 'sens' });
  host.append(h('div', { class: 'val-grid' }, inputs, h('div', { class: 'val-out' }, h('div', { class: 'gauge-row' }, gaugeBox, verdict), methods, sens)),
    h('p', { class: 'note' }, '가정에 따라 결과가 크게 달라지는 계산기예요. 목표주가나 투자 권유가 아니에요.'));
  const gauge = buildGauge(gaugeBox);

  function compute() {
    const base = { fcf: state.fcf, g1: state.g1, g2: state.g2, discount: state.discount, terminal: state.terminal, units, netCash: state.netCash || 0 };
    const d = finite(state.fcf) && state.fcf > 0 ? dcf(base) : null;
    const gr = graham(model.epsQuote, state.g1, state.yieldPct);
    const pv = perValue(model.epsQuote, state.per);
    const implied = d ? reverseDcf(base, model.price) : null;
    const values = [d?.perShare, gr, pv].filter(v => finite(v) && v > 0);
    const fair = median(values);
    clear(methods);
    const card = (title, value, sub, help) => {
      const mos = finite(value) && finite(model.price) ? (value / model.price - 1) * 100 : null;
      return h('div', { class: 'method' }, h('p', { class: 'm-title' }, title, help ? infoTip(title, help) : null),
        h('p', { class: 'm-value' }, finite(value) ? price(value, cur) : '계산 불가'),
        h('p', { class: `m-sub ${finite(mos) ? (mos >= 0 ? 'up-text' : 'down-text') : ''}` }, finite(mos) ? `현재가 대비 ${pct(mos, 1, { sign: true })}` : sub));
    };
    methods.append(
      card('현금흐름할인(DCF)', d?.perShare, !finite(state.fcf) ? '잉여현금흐름 자료가 없어요' : state.fcf <= 0 ? '잉여현금흐름이 0 이하라 계산하지 않아요' : '가정을 확인해 주세요', '앞으로 10년 동안 벌 현금과 그 뒤의 가치를 할인율로 오늘 가치로 바꿔 더한 값을 주식 수로 나눴어요.'),
      card('그레이엄 공식', gr, model.perStatus === 'loss' ? '적자라 계산하지 않아요' : 'EPS 자료가 없어요', '벤저민 그레이엄의 수정 공식: EPS × (8.5 + 2×성장률) × 4.4 ÷ 회사채 금리. 성장률은 최대 15%로 제한해요.'),
      card('PER 기준', pv, model.perStatus === 'loss' ? '적자라 계산하지 않아요' : '기준 PER이 없어요', '최근 4분기 EPS × 기준 PER(과거 5년 중간값 또는 경쟁사 중간값).'),
      h('div', { class: 'method implied' }, h('p', { class: 'm-title' }, '지금 주가가 가정한 성장률', infoTip('역DCF', '다른 가정은 그대로 두고, DCF 값이 현재 주가와 같아지는 1~5년 성장률을 거꾸로 찾았어요. 6~10년은 그 절반으로 둬요.')),
        h('p', { class: 'm-value' }, finite(implied) ? `연 ${num(implied, 1)}%` : '—'),
        h('p', { class: 'm-sub' }, finite(implied) ? `앞으로 5년간 현금흐름이 매년 ${num(implied, 1)}%씩 늘어야 지금 가격이 맞아요` : '계산 범위를 벗어났어요')));
    // verdict + gauge
    clear(verdict);
    if (finite(fair) && finite(model.price)) {
      const r = model.price / fair;
      const zone = r < 0.8 ? ['저평가 구간', 'low'] : r <= 1.2 ? ['적정 구간', 'mid'] : ['고평가 구간', 'high'];
      verdict.append(h('p', { class: 'v-label' }, '세 방법의 가운데 값'), h('p', { class: 'v-fair' }, price(fair, cur)),
        h('p', { class: `v-zone ${zone[1]}` }, zone[0]), h('p', { class: 'v-sub' }, `현재가 ${price(model.price, cur)}는 가운데 값의 ${num(r * 100, 0)}%예요. 80% 아래는 저평가, 120% 위는 고평가로 나눴어요.`));
      gauge.set(r);
    } else { verdict.append(h('p', { class: 'v-sub' }, '계산할 수 있는 방법이 부족해요. 가정을 직접 넣어 보세요.')); gauge.set(null); }
    // sensitivity: discount × growth
    clear(sens);
    if (d) {
      const gs = [state.g1 - 5, state.g1, state.g1 + 5], ds = [state.discount - 1, state.discount, state.discount + 1];
      sens.append(h('p', { class: 'm-title' }, '가정을 조금 바꾸면 (DCF 주당가치)'),
        h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, '할인율 \\ 성장률'), gs.map(g => h('th', {}, pct(g, 1))))),
          h('tbody', {}, ds.map(dr => h('tr', {}, h('th', {}, pct(dr, 1)), gs.map(g => {
            const v = dcf({ ...base, g1: g, g2: g / 2, discount: dr })?.perShare;
            const cls = finite(v) && finite(model.price) ? (v >= model.price ? 'up-cell' : 'down-cell') : '';
            return h('td', { class: `${cls} ${g === state.g1 && dr === state.discount ? 'center' : ''}` }, finite(v) ? price(v, cur) : '—');
          }))))));
    }
  }
  compute();
}

function buildGauge(host) {
  const W = 260, H = 166, cx = 130, cy = 146, r = 104;
  const arc = (a0, a1) => { const p = a => [cx + r * Math.cos(a), cy + r * Math.sin(a)]; const [x0, y0] = p(a0), [x1, y1] = p(a1); return `M${x0},${y0} A${r},${r} 0 0 1 ${x1},${y1}`; };
  // ratio 0.4 … 1.6 mapped to π … 2π
  const ang = q => Math.PI + (clamp(q, 0.4, 1.6) - 0.4) / 1.2 * Math.PI;
  const needle = svg('g', { class: 'needle', transform: `rotate(-90 ${cx} ${cy})` }, svg('line', { x1: cx, y1: cy, x2: cx, y2: cy - r + 14, 'stroke-width': 3, 'stroke-linecap': 'round' }), svg('circle', { cx, cy, r: 7 }));
  const el = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'gauge', role: 'img', 'aria-label': '현재가와 계산값 비교 게이지' },
    svg('path', { d: arc(ang(0.4), ang(0.8)), class: 'g-low' }), svg('path', { d: arc(ang(0.8), ang(1.2)), class: 'g-mid' }), svg('path', { d: arc(ang(1.2), ang(1.6)), class: 'g-high' }),
    svg('text', { x: 22, y: 163, class: 'g-tick' }, '저평가'), svg('text', { x: cx, y: 18, 'text-anchor': 'middle', class: 'g-tick' }, '적정'), svg('text', { x: W - 22, y: 163, 'text-anchor': 'end', class: 'g-tick' }, '고평가'),
    needle);
  host.append(el);
  let angle = -90;
  return {
    set(q) {
      const target = finite(q) ? (ang(q) - Math.PI * 1.5) * 180 / Math.PI : -90;
      el.classList.toggle('idle', !finite(q));
      const from = angle; angle = target;
      // a needle that overshoots and settles shows the reading changed
      if (!motionOK()) { needle.setAttribute('transform', `rotate(${target} ${cx} ${cy})`); return; }
      tween(0, 1, 900, (_, t) => {
        const e = 1 - Math.pow(1 - t, 3), wobble = Math.sin(t * Math.PI * 3) * (1 - t) * 6;
        needle.setAttribute('transform', `rotate(${from + (target - from) * e + wobble} ${cx} ${cy})`);
      }, t => t);
    },
  };
}
