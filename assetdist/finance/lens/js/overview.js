// 반달 렌즈 — 한눈에 보기
import { h, clear, finite, big, pct, ratio, num, price, countUp, infoTip, revealOnce, motionOK, currencyWord } from './util.js';
import { scorecard } from './model.js';
import { sourceLinks } from './ui.js';

export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']; // 밝은 바탕용 단계
const GLOSSARY = {
  marketCap: ['시가총액', '회사 전체 몸값', '회사 전체의 지금 몸값이에요. 주가 × 주식 수.'],
  per: ['PER', '주가수익비율', '주가가 1년 이익의 몇 배인지예요. 낮으면 이익에 비해 싸다는 뜻이지만, 빨리 크는 회사는 보통 높게 거래돼요.'],
  pbr: ['PBR', '주가순자산비율', '주가가 장부상 순자산의 몇 배인지예요. 1배보다 낮으면 장부가치보다 싸게 거래된다는 뜻이에요.'],
  psr: ['PSR', '주가매출비율', '주가가 1년 매출의 몇 배인지예요. 아직 이익이 작은 회사를 비교할 때 써요.'],
  roe: ['ROE', '자기자본이익률', '주주의 돈(자기자본)으로 1년에 얼마를 벌었는지예요. 높을수록 돈을 효율적으로 굴려요.'],
  opMargin: ['영업이익률', '본업 마진', '매출 100원 중 본업으로 남긴 이익이에요.'],
  revGrowth: ['매출 증가율', '1년 성장', '1년 전보다 매출이 얼마나 늘었는지예요.'],
  dividendYield: ['배당수익률', '주가 대비 배당', '지난 1년 동안 받은 배당금을 지금 주가로 나눈 값이에요.'],
};

export function renderOverview(host, { node, profile, model }) {
  clear(host);
  const left = h('div', { class: 'ov-about glass-inner' });
  const right = h('div', { class: 'ov-metrics' });
  host.append(h('div', { class: 'overview-grid' }, left, right));

  // ---- 무슨 회사예요? ----
  if (profile) {
    left.append(h('p', { class: 'tagline' }, profile.tagline), h('p', { class: 'sector-line' }, node.sector || ''),
      h('ul', { class: 'what' }, profile.what.map(t => h('li', {}, t))));
    for (const mix of [profile.mix, profile.mix2].filter(Boolean)) left.append(mixBar(mix));
    if (profile.facts?.length) left.append(h('dl', { class: 'facts' }, profile.facts.map(f => h('div', {}, h('dt', {}, f.label), h('dd', {}, f.value), h('small', {}, f.period)))));
  } else {
    left.append(h('p', { class: 'tagline' }, node.ko || node.en || node.symbol), h('p', { class: 'sector-line' }, [node.sector, node.industry].filter(Boolean).join(' · ') || '업종 정보 없음'),
      h('p', { class: 'note' }, '이 기업은 아직 반달이 정리한 설명과 가치사슬이 없어요. 공개 시세와 재무로 계산한 지표는 오른쪽에서 볼 수 있어요.'));
  }

  // ---- 지표 ----
  const tiles = h('div', { class: 'tiles' });
  const t = (key, value, fmt, sub, unit) => {
    const [label, alias, help] = GLOSSARY[key];
    const v = h('span', { class: 'tile-num' }, '—');
    const el = h('div', { class: 'tile' },
      h('div', { class: 'tile-label' }, h('span', { class: 'tile-key' }, label), infoTip(`${label} (${alias})`, help)),
      h('p', { class: 'tile-alias' }, alias),
      h('p', { class: 'tile-value' }, v, unit && finite(value) ? h('small', { class: 'tile-unit' }, unit) : null),
      h('p', { class: 'tile-sub' }, sub || ''));
    tiles.append(el);
    revealOnce(el, () => countUp(v, value, fmt, 900));
    if (!finite(value)) v.textContent = fmt(value);
  };
  const m = model;
  t('marketCap', m.marketCap, v => big(v, null), finite(m.unitsOutstanding) ? `${m.adrRatio > 1 ? 'ADR 기준 ' : ''}주식 ${num(m.unitsOutstanding / 1e6, 0)}백만 주` : '', currencyWord(m.currency));
  t('per', m.per, v => m.perStatus === 'loss' ? '적자' : ratio(v, 1), finite(m.perMedian5y) ? `5년 중간값 ${num(m.perMedian5y, 1)}배` : m.perStatus === 'loss' ? '최근 이익이 마이너스' : '최근 4분기 이익 기준');
  t('pbr', m.pbr, v => ratio(v, 2), finite(m.equity) ? '최근 자기자본 기준' : '자본 자료 없음');
  t('psr', m.psr, v => ratio(v, 2), m.ttm.basis || '');
  t('roe', m.roe, v => pct(v, 1), '최근 4분기 순이익 ÷ 자기자본');
  t('opMargin', m.opMargin, v => pct(v, 1), finite(m.netMargin) ? `순이익률 ${pct(m.netMargin, 1)}` : '');
  t('revGrowth', m.revGrowth, v => pct(v, 1, { sign: true }), m.ttm.growthBasis || '');
  t('dividendYield', m.dividendYield, v => finite(v) && v === 0 ? '배당 없음' : pct(v, 2), finite(m.dividendTTM) ? `지난 1년 주당 ${price(m.dividendTTM, m.currency)}` : '');
  right.append(tiles);

  // ---- 반달 체크 ----
  const axes = scorecard(m);
  const card = h('div', { class: 'check glass-inner' }, h('div', { class: 'check-head' }, h('h3', {}, '반달 체크'), infoTip('반달 체크', '공개 숫자로 계산한 규칙 기반 점수예요(0~100). 사람이 고른 의견이 아니고, 투자 권유도 아니에요. 점수 기준은 각 줄의 근거를 보세요.')));
  for (const a of axes) {
    const fill = h('i', { style: { width: '0%' } });
    const row = h('div', { class: `axis ${a.score === null ? 'na' : ''}` }, h('span', { class: 'axis-label' }, a.label), h('span', { class: 'axis-bar' }, fill), h('b', { class: 'axis-score' }, a.score === null ? '—' : String(a.score)), h('small', { class: 'axis-reason' }, a.reason));
    card.append(row);
    revealOnce(row, () => { const w = a.score === null ? 0 : a.score; if (motionOK()) requestAnimationFrame(() => { fill.style.width = w + '%'; }); else { fill.style.transition = 'none'; fill.style.width = w + '%'; } });
  }
  right.append(card);

  if (profile) {
    right.append(h('div', { class: 'bullbear' },
      h('div', { class: 'bb bull' }, h('h3', {}, '투자 포인트'), h('ul', {}, profile.bull.map(x => h('li', {}, x)))),
      h('div', { class: 'bb bear' }, h('h3', {}, '조심할 점'), h('ul', {}, profile.bear.map(x => h('li', {}, x))))));
  }
  const src = m.sources;
  right.append(h('p', { class: 'note' }, `지표 기준: ${m.ttm.basis || '자료 부족'}. 재무 ${src.sec?.provider || src.yf?.provider || src.fallback?.label || '없음'}, 시세 ${src.chart?.provider || '없음'}.${m.notes.length ? ' ' + m.notes.join(' ') : ''}`));
}

function mixBar(mix) {
  const total = mix.items.reduce((s, i) => s + i.share, 0) || 100;
  const bar = h('div', { class: 'mix-bar', role: 'img', 'aria-label': `${mix.title}: ${mix.items.map(i => `${i.label} ${i.share}%`).join(', ')}` });
  const keys = h('ul', { class: 'mix-keys' });
  // one decimal rule per bar, so 2.0% sits next to 3.8% and 147.1조 keeps its decimal
  const shareDigits = mix.items.some(i => i.share % 1) ? 1 : 0;
  const valueDigits = mix.items.some(i => i.value % 1) ? 1 : 0, fine = /^조/.test(mix.unit || '');
  const valueText = v => num(v, v >= 1000 || (v >= 100 && !fine) ? 0 : valueDigits);
  mix.items.forEach((item, i) => {
    const seg = h('span', { class: 'mix-seg', style: { flexGrow: String(item.share / total * 100), background: SERIES[i % SERIES.length] }, title: `${item.label} ${item.share}%` });
    bar.append(seg);
    keys.append(h('li', {}, h('i', { style: { background: SERIES[i % SERIES.length] } }), h('span', {}, item.label), h('b', {}, `${num(item.share, shareDigits)}%`), mix.unit !== '%' ? h('small', {}, `${valueText(item.value)}${mix.unit}`) : null));
  });
  return h('div', { class: 'mix' }, h('p', { class: 'mix-title' }, mix.title, h('small', {}, mix.period)), bar, keys, mix.note ? h('p', { class: 'note' }, mix.note) : null, mix.source ? h('p', { class: 'note' }, '출처 ', sourceLinks([mix.source])) : null);
}
