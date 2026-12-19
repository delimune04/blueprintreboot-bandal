// 반달 렌즈 — 실적 × 주가 겹쳐보기
// 두 개의 세로축은 쓰지 않아요(우연한 상관을 만들어 내기 쉬워서). 대신
//  · 겹치기: 둘 다 첫 날짜를 100으로 맞춘 지수로 한 축에
//  · 위아래: 같은 시간축의 두 칸(위 주가, 아래 실적)
import { createChart, LineSeries, HistogramSeries, LineType } from '../vendor/lightweight-charts.standalone.production.mjs';
import { h, clear, finite, big, pct, num, fmtDate, quarterLabel, price } from './util.js';
import { chartTheme, axisPrice, priceFormatFor } from './candles.js';
import { avatar } from './ui.js';
import { nameOf } from './chain.js';

const METRICS = [
  { key: 'revenue', label: '매출', kind: 'flow' },
  { key: 'operatingIncome', label: '영업이익', kind: 'flow' },
  { key: 'netIncome', label: '순이익', kind: 'flow' },
  { key: 'eps', label: 'EPS(주당순이익)', kind: 'perShare' },
  { key: 'freeCashFlow', label: '잉여현금흐름', kind: 'flow' },
  { key: 'operatingMargin', label: '영업이익률', kind: 'margin' },
  { key: 'netMargin', label: '순이익률', kind: 'margin' },
  { key: 'grossMargin', label: '매출총이익률', kind: 'margin' },
];
const PRICE_COLOR = '#F3EBD3', METRIC_COLOR = '#338ced';

function closeAt(closes, iso) { let ans = null; for (const c of closes) { if (c.time <= iso) ans = c; else break; } return ans; }

export function createOverlay(host, { loader, initial }) {
  clear(host);
  let subjects = [], current = null, metric = 'revenue', period = 'q', mode = 'index', chart = null, showTable = false;
  const subjectBar = h('div', { class: 'subjects', role: 'group', 'aria-label': '겹쳐 볼 기업' });
  const metricBar = h('div', { class: 'chips', role: 'group', 'aria-label': '실적 항목' }, METRICS.map(m => h('button', { type: 'button', 'data-k': m.key, 'aria-pressed': String(m.key === metric) }, m.label)));
  const periodBar = h('div', { class: 'seg', role: 'group', 'aria-label': '기간 단위' }, [['q', '분기'], ['y', '연간']].map(([k, l]) => h('button', { type: 'button', 'data-k': k, 'aria-pressed': String(k === period) }, l)));
  const modeBar = h('div', { class: 'seg', role: 'group', 'aria-label': '보는 방식' }, [['index', '한 축에 겹치기'], ['split', '위아래로 나누기']].map(([k, l]) => h('button', { type: 'button', 'data-k': k, 'aria-pressed': String(k === mode) }, l)));
  const tableBtn = h('button', { type: 'button', class: 'btn ghost small', 'aria-pressed': 'false' }, '표로 보기');
  const legend = h('div', { class: 'ov-legend' });
  const box = h('div', { class: 'ov-box' });
  const insight = h('p', { class: 'ov-insight', 'aria-live': 'polite' });
  const foot = h('p', { class: 'note' });
  const table = h('div', { class: 'ov-table', hidden: true });
  host.append(subjectBar, h('div', { class: 'ov-controls' }, metricBar, h('div', { class: 'ov-right' }, periodBar, modeBar, tableBtn)), insight, legend, h('div', { class: 'ov-wrap' }, box), table, foot);

  function renderSubjects() {
    clear(subjectBar);
    subjects.forEach(s => {
      const b = h('button', { type: 'button', class: 'subject', 'aria-pressed': String(s.symbol === current?.symbol) }, avatar(s.node, 24), h('span', {}, nameOf(s.node)));
      b.addEventListener('click', () => { current = s; renderSubjects(); draw(); });
      subjectBar.append(b);
    });
    subjectBar.append(h('span', { class: 'subject-hint' }, '별자리·경쟁사에서 기업을 눌러 더할 수 있어요'));
  }
  async function add(node, { focus = true } = {}) {
    if (!node?.symbol) return;
    let s = subjects.find(x => x.symbol === node.symbol);
    if (!s) {
      s = { symbol: node.symbol, node, model: null, loading: true };
      subjects.push(s); if (subjects.length > 6) subjects.splice(1, 1);
      if (focus) { current = s; }
      renderSubjects(); if (focus) draw();
      try { s.model = await loader(node); } catch { s.model = null; }
      s.loading = false;
    } else if (focus) current = s;
    renderSubjects(); if (current === s) draw();
  }
  function series(model) {
    const rows = period === 'q' ? model.quarters : model.annual;
    const def = METRICS.find(m => m.key === metric);
    return rows.filter(r => finite(r[metric])).map(r => ({ end: r.end, value: r[metric], derived: (r.derived || []).includes(metric) || (def.kind === 'margin' && (r.derived || []).length > 0) }));
  }
  function draw() {
    chart?.remove(); chart = null; clear(legend); clear(table); insight.textContent = ''; foot.textContent = '';
    const model = current?.model;
    if (!current || current.loading) { box.replaceChildren(h('div', { class: 'empty' }, h('span', { class: 'loading-line' }), h('p', {}, '실적과 시세를 모으는 중이에요…'))); return; }
    if (!model) { box.replaceChildren(h('div', { class: 'empty' }, h('strong', {}, '자료를 불러오지 못했어요'))); return; }
    const def = METRICS.find(m => m.key === metric);
    let pts = series(model);
    const closes = model.closes;
    if (pts.length < 2 || closes.length < 2) {
      box.replaceChildren(h('div', { class: 'empty' }, h('strong', {}, `${def.label} 자료가 부족해요`), h('p', {}, period === 'q' ? '연간으로 바꾸거나 다른 항목을 골라 보세요.' : '이 회사의 공개 재무 자료가 아직 연결되지 않았어요.')));
      return;
    }
    const firstClose = closes[0].time;
    pts = pts.filter(p => p.end >= firstClose);
    if (pts.length < 2) { box.replaceChildren(h('div', { class: 'empty' }, h('strong', {}, '시세 기간과 겹치는 실적이 부족해요'))); return; }
    const hasNonPositive = pts.some(p => p.value <= 0);
    let effective = mode;
    const notes = [];
    if (def.kind === 'margin' && mode === 'index') { effective = 'split'; notes.push('이익률은 이미 비율이라 지수로 겹치지 않고 위아래로 보여드려요.'); }
    if (hasNonPositive && effective === 'index') { effective = 'split'; notes.push('적자(0 이하) 구간이 있어 지수로 겹칠 수 없어 위아래로 보여드려요.'); }
    box.replaceChildren();
    chart = createChart(box, chartTheme(model.currency));
    const start = pts[0].end;
    const priceRows = closes.filter(c => c.time >= start);
    const base = closeAt(closes, start) || priceRows[0];
    const finCur = model.finCurrency;
    const fmtMetric = v => def.kind === 'margin' ? pct(v, 1) : def.kind === 'perShare' ? `${num(v, 2)} ${finCur === 'KRW' ? '원' : finCur}` : big(v, finCur);
    let priceSeries, metricSeries;
    if (effective === 'index') {
      const indexFormat = { type: 'custom', formatter: v => num(v, 0), minMove: 0.1 };
      priceSeries = chart.addSeries(LineSeries, { priceFormat: indexFormat, color: PRICE_COLOR, lineWidth: 2, priceLineVisible: false, lastValueVisible: true, title: '' });
      priceSeries.setData(priceRows.map(c => ({ time: c.time, value: c.value / base.value * 100 })));
      metricSeries = chart.addSeries(LineSeries, { priceFormat: indexFormat, color: METRIC_COLOR, lineWidth: 2, lineType: LineType.WithSteps, priceLineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 4 });
      metricSeries.setData(pts.map(p => ({ time: p.end, value: p.value / pts[0].value * 100 })));
      priceSeries.createPriceLine({ price: 100, color: 'rgba(244,241,232,.35)', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: '출발점 100' });
    } else {
      priceSeries = chart.addSeries(LineSeries, { priceFormat: priceFormatFor(model.currency), color: PRICE_COLOR, lineWidth: 2, priceLineVisible: false });
      priceSeries.setData(priceRows.map(c => ({ time: c.time, value: c.value })));
      if (def.kind === 'margin') {
        metricSeries = chart.addSeries(LineSeries, { color: METRIC_COLOR, lineWidth: 2, pointMarkersVisible: true, pointMarkersRadius: 4, priceLineVisible: false, priceFormat: { type: 'custom', formatter: v => pct(v, 1) } }, 1);
        metricSeries.setData(pts.map(p => ({ time: p.end, value: p.value })));
      } else {
        metricSeries = chart.addSeries(HistogramSeries, { priceLineVisible: false, priceFormat: { type: 'custom', formatter: v => def.kind === 'perShare' ? num(v, 2) : big(v, '') } }, 1);
        metricSeries.setData(pts.map(p => ({ time: p.end, value: p.value, color: p.value >= 0 ? (p.derived ? 'rgba(51,140,237,.55)' : METRIC_COLOR) : '#eb6263' })));
      }
      try { const panes = chart.panes(); panes[0].setStretchFactor(3); panes[1].setStretchFactor(2); } catch { /* */ }
    }
    chart.timeScale().fitContent();
    // legend (keys mirror the marks; values in text ink, never the series color)
    const keyRow = (color, label, value) => h('span', { class: 'ov-key' }, h('i', { style: { background: color } }), h('em', {}, label), h('b', {}, value));
    const lastPrice = priceRows.at(-1), lastPt = pts.at(-1);
    const setLegend = (time) => {
      clear(legend);
      const t = typeof time === 'string' ? time : lastPrice.time;
      const pc = closeAt(priceRows, t) || lastPrice; const mp = [...pts].reverse().find(p => p.end <= t) || pts[0];
      legend.append(h('span', { class: 'ov-date' }, fmtDate(t)),
        keyRow(PRICE_COLOR, '주가', `${axisPrice(pc.value, model.currency)}${effective === 'index' ? ` (${num(pc.value / base.value * 100, 0)})` : ''}`),
        keyRow(METRIC_COLOR, `${def.label} (${period === 'q' ? quarterLabel(mp.end) + ' 분기' : mp.end.slice(0, 4) + ' 연간'})`, `${fmtMetric(mp.value)}${effective === 'index' ? ` (${num(mp.value / pts[0].value * 100, 0)})` : ''}`));
    };
    setLegend(null);
    chart.subscribeCrosshairMove(p => setLegend(p?.time));
    // insight sentence: same window, same base
    const pxEnd = closeAt(priceRows, lastPt.end) || lastPrice;
    if (def.kind !== 'margin' && pts[0].value > 0 && lastPt.value > 0) {
      const mx = lastPt.value / pts[0].value, px = pxEnd.value / base.value;
      insight.textContent = `${fmtDate(pts[0].end)} → ${fmtDate(lastPt.end)}: ${def.label}은 ${num(mx, 2)}배, 같은 기간 주가는 ${num(px, 2)}배가 됐어요.`;
    } else if (def.kind === 'margin') {
      insight.textContent = `${def.label}: ${pct(pts[0].value, 1)} (${fmtDate(pts[0].end)}) → ${pct(lastPt.value, 1)} (${fmtDate(lastPt.end)}). 같은 기간 주가는 ${pct((pxEnd.value / base.value - 1) * 100, 1, { sign: true })}.`;
    }
    if (pts.some(p => p.derived)) notes.push('옅은 막대는 연간 공시에서 1~3분기를 빼서 구한 4분기 값이에요.');
    const src = model.sources.sec || model.sources.yf || model.sources.fallback;
    notes.push(`실적: ${src?.provider || src?.label || '—'}${src?.retrievedAt ? ` (조회 ${fmtDate(src.retrievedAt)})` : ''} · 재무 통화 ${finCur}. 주가: 일별 종가.`);
    foot.textContent = notes.join(' ');
    // table twin
    table.append(h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, period === 'q' ? '분기 말' : '결산'), h('th', {}, def.label), h('th', {}, '그날 주가'))),
      h('tbody', {}, [...pts].reverse().map(p => { const c = closeAt(closes, p.end); return h('tr', {}, h('td', {}, fmtDate(p.end) + (p.derived ? ' *' : '')), h('td', {}, fmtMetric(p.value)), h('td', {}, c ? axisPrice(c.value, model.currency) : '—')); }))));
    table.hidden = !showTable;
  }
  metricBar.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; metric = b.dataset.k; [...metricBar.children].forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(); });
  periodBar.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; period = b.dataset.k; [...periodBar.children].forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(); });
  modeBar.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; mode = b.dataset.k; [...modeBar.children].forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(); });
  tableBtn.addEventListener('click', () => { showTable = !showTable; tableBtn.setAttribute('aria-pressed', String(showTable)); table.hidden = !showTable; });
  if (initial) { subjects = [{ symbol: initial.symbol, node: initial.node, model: initial.model, loading: false }]; current = subjects[0]; renderSubjects(); draw(); }
  return { add, destroy() { chart?.remove(); } };
}
