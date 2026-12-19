// 반달 렌즈 — 경쟁사 비교
import { createChart, LineSeries } from '../vendor/lightweight-charts.standalone.production.mjs';
import { h, clear, finite, big, pct, ratio, num, price, median } from './util.js';
import { chartTheme } from './candles.js';
import { avatar } from './ui.js';
import { nameOf } from './chain.js';

// Fixed slot order (validated against the panel surface): the company itself is the moon colour.
const FOCAL = '#F3EBD3', SLOTS = ['#338ced', '#e76624', '#00a888', '#d28e05'];

export async function renderPeers(host, { focal, focalModel, peers, loadLight, onPick }) {
  clear(host);
  if (!peers.length) { host.append(h('p', { class: 'note' }, '비교할 경쟁사가 정리되지 않은 기업이에요. 위 검색에서 경쟁사를 직접 열어 비교해 보세요.')); return { peerPer: null }; }
  const status = h('p', { class: 'note' }, '경쟁사 시세와 재무를 모으는 중이에요…');
  host.append(status);
  const loaded = await Promise.all(peers.slice(0, 4).map(async (node, i) => ({ node, color: SLOTS[i], model: await loadLight(node).catch(() => null) })));
  const rows = [{ node: focal, color: FOCAL, model: focalModel, focal: true }, ...loaded];
  status.remove();

  // ---- 1년 주가 흐름 (1년 전 = 100) ----
  const legend = h('div', { class: 'peer-legend' }), box = h('div', { class: 'peer-box' });
  host.append(h('div', { class: 'peer-chart glass-inner' }, h('div', { class: 'peer-chart-head' }, h('h3', {}, '1년 주가 흐름'), h('p', { class: 'note' }, '1년 전 종가를 100으로 맞췄어요. 통화가 달라도 같은 눈금으로 비교돼요.')), legend, box));
  const chart = createChart(box, chartTheme('USD'));
  for (const row of rows) {
    const closes = row.model?.closes || [];
    if (closes.length < 30) continue;
    const end = closes.at(-1).time, start = new Date(Date.parse(end) - 365 * 86400000).toISOString().slice(0, 10);
    const span = closes.filter(c => c.time >= start); if (span.length < 20) continue;
    const s = chart.addSeries(LineSeries, { priceFormat: { type: 'custom', formatter: v => num(v, 0), minMove: 0.1 }, color: row.color, lineWidth: row.focal ? 3 : 2, priceLineVisible: false, lastValueVisible: true, title: nameOf(row.node), crosshairMarkerRadius: 4 });
    s.setData(span.map(c => ({ time: c.time, value: c.value / span[0].value * 100 })));
    const r = (span.at(-1).value / span[0].value - 1) * 100;
    legend.append(h('button', { type: 'button', class: 'peer-key', onclick: () => !row.focal && onPick?.(row.node) }, h('i', { style: { background: row.color } }), h('span', {}, nameOf(row.node)), h('b', { class: r >= 0 ? 'up-text' : 'down-text' }, pct(r, 1, { sign: true }))));
  }
  if (!legend.childElementCount) {
    // no one had a year of prices: say so instead of showing an empty grid
    chart.remove();
    box.replaceWith(h('div', { class: 'empty' }, h('strong', {}, '1년 주가를 지금 불러오지 못했어요'), h('p', {}, '시세 연결이 돌아오면 다시 그려져요. 아래 표의 재무 지표는 받은 만큼 보여드려요.')));
  } else chart.timeScale().fitContent();

  // ---- 표 ----
  const cols = [
    ['현재가', m => price(m?.price, m?.currency), null],
    ['1년 수익률', m => pct(m?.returns?.y1, 1, { sign: true }), m => m?.returns?.y1, 'max'],
    ['시가총액', m => big(m?.marketCap, m?.currency), null],
    ['PER', m => m?.perStatus === 'loss' ? '적자' : ratio(m?.per, 1), m => m?.per, 'min'],
    ['PSR', m => ratio(m?.psr, 2), m => m?.psr, 'min'],
    ['영업이익률', m => pct(m?.opMargin, 1), m => m?.opMargin, 'max'],
    ['매출 증가율', m => pct(m?.revGrowth, 1, { sign: true }), m => m?.revGrowth, 'max'],
    ['배당수익률', m => finite(m?.dividendYield) && m.dividendYield === 0 ? '없음' : pct(m?.dividendYield, 2), m => m?.dividendYield, 'max'],
  ];
  const best = cols.map(([, , get, dir]) => { if (!get) return null; const vals = rows.map(r => get(r.model)).filter(finite); if (vals.length < 2) return null; return dir === 'max' ? Math.max(...vals) : Math.min(...vals.filter(v => v > 0)); });
  const table = h('table', { class: 'peer-table' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '기업'), cols.map(([label]) => h('th', { scope: 'col' }, label)))),
    h('tbody', {}, rows.map(row => h('tr', { class: row.focal ? 'focal-row' : '' },
      h('th', { scope: 'row' }, h('button', { type: 'button', class: 'peer-name', disabled: row.focal ? true : null, onclick: () => onPick?.(row.node) }, h('i', { class: 'swatch', style: { background: row.color } }), avatar(row.node, 26), h('span', {}, nameOf(row.node)))),
      cols.map(([, fmt, get], ci) => { const v = get ? get(row.model) : null; return h('td', { class: finite(v) && best[ci] !== null && v === best[ci] ? 'best' : '' }, row.model ? fmt(row.model) : '—'); })))));
  host.append(h('div', { class: 'table-scroll' }, table), h('p', { class: 'note' }, '굵은 값은 이 표 안에서 가장 좋은 값이에요(PER·PSR은 낮을수록). 회사마다 결산 시점과 통화가 달라요. 기업 이름을 누르면 그 기업을 분석해요.'));
  const peerPer = median(loaded.map(r => r.model?.per).filter(v => finite(v) && v > 0));
  let removed = !legend.childElementCount;
  return { peerPer, destroy() { if (!removed) { removed = true; chart.remove(); } } };
}
