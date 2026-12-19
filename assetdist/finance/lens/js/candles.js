// 반달 렌즈 — 캔들 차트 (확대: 마우스 휠·두 손가락, 이동: 끌기)
import { createChart, CandlestickSeries, HistogramSeries, LineSeries, AreaSeries, CrosshairMode, ColorType, createSeriesMarkers } from '../vendor/lightweight-charts.standalone.production.mjs';
import { h, clear, finite, price, num, pct, fmtDate, big, compactAxis, motionOK } from './util.js';
import { api } from './api.js';

export const UP = '#eb6263', DOWN = '#338ced';
const MA = [{ n: 20, color: '#F3EBD3', label: '20일' }, { n: 60, color: '#A9B9FF', label: '60일' }, { n: 120, color: '#9887ef', label: '120일' }];

export function chartTheme(currency) {
  return {
    autoSize: true,
    layout: { background: { type: ColorType.Solid, color: 'rgba(0,0,0,0)' }, textColor: 'rgba(244,241,232,.62)', fontFamily: '"Pretendard Variable", Pretendard, system-ui, sans-serif', fontSize: 12, attributionLogo: true,
      panes: { separatorColor: 'rgba(255,255,255,.08)', separatorHoverColor: 'rgba(169,185,255,.25)' } },
    grid: { vertLines: { color: 'rgba(255,255,255,.045)' }, horzLines: { color: 'rgba(255,255,255,.06)' } },
    rightPriceScale: { borderColor: 'rgba(255,255,255,.12)', scaleMargins: { top: 0.08, bottom: 0.06 } },
    timeScale: { borderColor: 'rgba(255,255,255,.12)', rightOffset: 4, minBarSpacing: 0.6, fixLeftEdge: false },
    crosshair: { mode: CrosshairMode.Normal, vertLine: { color: 'rgba(243,235,211,.38)', labelBackgroundColor: '#2b3170' }, horzLine: { color: 'rgba(243,235,211,.28)', labelBackgroundColor: '#2b3170' } },
    // no global priceFormatter: it would override every series' own format (volume, margins)
    localization: { locale: 'ko-KR', dateFormat: 'yyyy.MM.dd' },
    handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
    handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
  };
}
export const priceFormatFor = currency => ({ type: 'custom', formatter: p => axisPrice(p, currency), minMove: currency === 'KRW' || currency === 'JPY' ? 1 : 0.01 });
export function axisPrice(p, currency) {
  if (!finite(p)) return '';
  if (currency === 'KRW' || currency === 'JPY') return num(p, Math.abs(p) < 100 ? 2 : 0);
  return num(p, Math.abs(p) < 10 ? 3 : 2);
}

function aggregate(candles, step) {
  if (step === '1d') return candles;
  const key = c => {
    if (step === '1mo') return c.time.slice(0, 7);
    const d = new Date(c.time + 'T00:00:00Z'); const day = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - day); return d.toISOString().slice(0, 10);
  };
  const out = [];
  for (const c of candles) {
    const k = key(c), lastBar = out.at(-1);
    if (lastBar && lastBar._k === k) { lastBar.high = Math.max(lastBar.high, c.high); lastBar.low = Math.min(lastBar.low, c.low); lastBar.close = c.close; lastBar.volume = (lastBar.volume || 0) + (c.volume || 0); }
    else out.push({ _k: k, time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume || 0 });
  }
  return out.map(({ _k, ...c }) => c);
}
function movingAverage(candles, n) {
  const out = []; let s = 0;
  for (let i = 0; i < candles.length; i++) { s += candles[i].close; if (i >= n) s -= candles[i - n].close; if (i >= n - 1) out.push({ time: candles[i].time, value: s / n }); }
  return out;
}
const RANGES = [['1M', 30], ['3M', 91], ['6M', 182], ['1Y', 365], ['2Y', 730], ['5Y', 1826], ['10Y', 'fetch10y'], ['전체', 'fetchmax']];
const RANGE_LABEL = { '1M': '1개월', '3M': '3개월', '6M': '6개월', '1Y': '1년', '2Y': '2년', '5Y': '5년', '10Y': '10년', '전체': '전체' };

export function renderCandles(host, { symbol, name, chart: initial, currency }) {
  clear(host);
  let chart = null, mainSeries = null, volSeries = null, maSeries = [], markersApi = null;
  let base = initial, step = '1d', rangeKey = '1Y', candles = [], extended = null;
  const maOn = new Set([20, 60]);
  const legend = h('div', { class: 'ohlc', 'aria-live': 'off' });
  const box = h('div', { class: 'candle-box' });
  const status = h('p', { class: 'note chart-note' });
  const whatIf = h('div', { class: 'whatif', hidden: true });
  const rangeBar = h('div', { class: 'seg', role: 'group', 'aria-label': '기간' }, RANGES.map(([k]) => h('button', { type: 'button', 'data-k': k, 'aria-pressed': String(k === rangeKey) }, RANGE_LABEL[k])));
  const stepBar = h('div', { class: 'seg', role: 'group', 'aria-label': '봉 간격' }, [['1d', '일봉'], ['1wk', '주봉'], ['1mo', '월봉']].map(([k, l]) => h('button', { type: 'button', 'data-k': k, 'aria-pressed': String(k === step) }, l)));
  const maBar = h('div', { class: 'ma-keys', role: 'group', 'aria-label': '이동평균선' }, MA.map(m => h('button', { type: 'button', 'data-n': m.n, 'aria-pressed': String(maOn.has(m.n)), style: { '--key': m.color } }, h('i'), `${m.label} 평균`)));
  const zoomBar = h('div', { class: 'zoom', role: 'group', 'aria-label': '확대' },
    h('button', { type: 'button', 'data-z': 'in', 'aria-label': '확대' }, '+'), h('button', { type: 'button', 'data-z': 'out', 'aria-label': '축소' }, '–'), h('button', { type: 'button', 'data-z': 'fit', 'aria-label': '전체 맞춤' }, '맞춤'));
  host.append(h('div', { class: 'chart-controls' }, rangeBar, stepBar), h('div', { class: 'chart-top' }, legend, zoomBar), h('div', { class: 'chart-wrap' }, box), h('div', { class: 'chart-foot' }, maBar, h('p', { class: 'hint' }, '휠·두 손가락으로 확대, 끌어서 이동. 봉을 누르면 그날 샀을 때 수익을 계산해요.')), whatIf, status);

  function sourceCandles() {
    if (rangeKey === '10Y' || rangeKey === '전체') return extended?.candles || [];
    return base?.candles || [];
  }
  function draw() {
    chart?.remove(); chart = null; maSeries = [];
    const live = base?.status === 'available' || base?.status === 'partial';
    status.textContent = '';
    if (!live && !(base?.closes?.length)) {
      box.replaceChildren(h('div', { class: 'empty' }, h('strong', {}, '시세를 불러오지 못했어요'), h('p', {}, base?.reason || '잠시 후 다시 시도해 주세요. 접근 제한을 우회하지 않았어요.')));
      return;
    }
    box.replaceChildren();
    chart = createChart(box, chartTheme(currency));
    stepBar.hidden = !live; maBar.hidden = !live; // candle-only controls
    if (!live) {
      // collected closes only: draw a line, never fabricated candles
      mainSeries = chart.addSeries(AreaSeries, { priceFormat: priceFormatFor(currency), lineColor: '#A9B9FF', topColor: 'rgba(169,185,255,.22)', bottomColor: 'rgba(169,185,255,0)', lineWidth: 2 });
      mainSeries.setData(base.closes.map(c => ({ time: c.time, value: c.close })));
      status.textContent = `${base.reason || ''} 자료: ${base.source?.provider || ''} (수집 ${fmtDate(base.source?.retrievedAt)})`;
      candles = base.closes.map(c => ({ time: c.time, open: c.close, high: c.close, low: c.close, close: c.close }));
      setLegend(null); applyRange(); wireCrosshair(); return;
    }
    const src = sourceCandles();
    if (rangeKey === '10Y') { if (step === '1d') { step = '1wk'; syncStep(); } candles = step === '1mo' ? aggregate(src, '1mo') : src; }
    else if (rangeKey === '전체') { step = '1mo'; syncStep(); candles = src; }
    else candles = aggregate(src, step);
    mainSeries = chart.addSeries(CandlestickSeries, { priceFormat: priceFormatFor(currency), upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN, priceLineColor: 'rgba(243,235,211,.5)' });
    mainSeries.setData(candles.map(({ volume, ...c }) => c));
    volSeries = chart.addSeries(HistogramSeries, { priceFormat: { type: 'custom', formatter: v => compactAxis(v) }, priceLineVisible: false, lastValueVisible: false }, 1);
    volSeries.setData(candles.map(c => ({ time: c.time, value: c.volume || 0, color: c.close >= c.open ? 'rgba(235,98,99,.42)' : 'rgba(51,140,237,.42)' })));
    try { const panes = chart.panes(); panes[0].setStretchFactor(4); panes[1].setStretchFactor(1); } catch { /* older API */ }
    for (const m of MA) {
      if (!maOn.has(m.n) || candles.length < m.n + 2) continue;
      const s = chart.addSeries(LineSeries, { priceFormat: priceFormatFor(currency), color: m.color, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      s.setData(movingAverage(candles, m.n)); maSeries.push(s);
    }
    if (step === '1d' && rangeKey !== '10Y' && rangeKey !== '전체' && base.dividends?.length) {
      const times = new Set(candles.map(c => c.time));
      const marks = base.dividends.filter(d => times.has(d.date)).map(d => ({ time: d.date, position: 'belowBar', color: '#A9B9FF', shape: 'circle', size: 0.6, text: '배당' }));
      try { markersApi = createSeriesMarkers(mainSeries, marks); } catch { /* optional */ }
    }
    setLegend(null); applyRange(); wireCrosshair();
  }
  function applyRange() {
    if (!chart || !candles.length) return;
    const spec = RANGES.find(r => r[0] === rangeKey)?.[1];
    if (typeof spec === 'number') {
      const end = candles.at(-1).time;
      const from = new Date(Date.parse(end) - spec * 86400000).toISOString().slice(0, 10);
      chart.timeScale().setVisibleRange({ from, to: end });
    } else chart.timeScale().fitContent();
  }
  function setLegend(param) {
    let bar = null;
    if (param?.time && mainSeries) { const d = param.seriesData.get(mainSeries); if (d) bar = { time: param.time, ...d }; }
    if (!bar) bar = candles.at(-1) ? { ...candles.at(-1) } : null;
    clear(legend); if (!bar) return;
    const idx = candles.findIndex(c => c.time === bar.time), prev = idx > 0 ? candles[idx - 1] : null;
    const chg = prev ? (bar.close / prev.close - 1) * 100 : null, vol = candles[idx]?.volume;
    // Element.append() would print a literal "null", so drop the parts that do not apply
    legend.append(...[h('b', {}, fmtDate(typeof bar.time === 'string' ? bar.time : '')),
      ...(bar.open !== undefined && bar.open !== bar.close || bar.high !== bar.low ? [['시', bar.open], ['고', bar.high], ['저', bar.low]].map(([k, v]) => h('span', {}, h('em', {}, k), axisPrice(v, currency))) : []),
      h('span', {}, h('em', {}, '종'), axisPrice(bar.close ?? bar.value, currency)),
      finite(chg) ? h('span', { class: chg >= 0 ? 'up-text' : 'down-text' }, pct(chg, 2, { sign: true })) : null,
      finite(vol) && vol > 0 ? h('span', {}, h('em', {}, '거래량'), compactAxis(vol)) : null].filter(Boolean));
  }
  function wireCrosshair() {
    chart.subscribeCrosshairMove(setLegend);
    chart.subscribeClick(param => {
      if (!param?.time || !candles.length) return;
      const pick = candles.find(c => c.time === param.time); if (!pick) return;
      const nowBar = candles.at(-1), r = (nowBar.close / pick.close - 1) * 100, amount = 1000000;
      whatIf.hidden = false;
      clear(whatIf).append(
        h('p', {}, h('b', {}, fmtDate(pick.time)), `에 100만 원어치 샀다면 ${fmtDate(nowBar.time)} 기준 `, h('b', { class: r >= 0 ? 'up-text' : 'down-text' }, `${num(Math.round(amount * (1 + r / 100) / 1000) * 1000)}원`), ` (${pct(r, 1, { sign: true })})`),
        h('small', {}, `종가 ${axisPrice(pick.close, currency)} → ${axisPrice(nowBar.close, currency)}. 환율 변화·배당·세금은 빼고 계산했어요.`));
    });
  }
  async function ensureExtended() {
    const want = rangeKey === '10Y' ? '10y' : 'max';
    if (extended?.range === want) return;
    status.textContent = '긴 기간 시세를 불러오는 중이에요…';
    const data = await api.candles(symbol, want);
    extended = data?.status === 'available' ? data : null;
    status.textContent = extended ? '' : '긴 기간 시세를 불러오지 못했어요.';
  }
  rangeBar.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    rangeKey = b.dataset.k; [...rangeBar.children].forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    if (rangeKey === '10Y' || rangeKey === '전체') { await ensureExtended(); step = rangeKey === '전체' ? '1mo' : '1wk'; syncStep(); draw(); }
    else { if (step !== '1d' && (rangeKey === '1M' || rangeKey === '3M')) { step = '1d'; syncStep(); } draw(); }
  });
  const syncStep = () => [...stepBar.children].forEach(x => x.setAttribute('aria-pressed', String(x.dataset.k === step)));
  stepBar.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; step = b.dataset.k; syncStep(); draw(); });
  maBar.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const n = Number(b.dataset.n); maOn.has(n) ? maOn.delete(n) : maOn.add(n); b.setAttribute('aria-pressed', String(maOn.has(n))); draw(); });
  zoomBar.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !chart) return;
    const ts = chart.timeScale();
    if (b.dataset.z === 'fit') { ts.fitContent(); return; }
    const r = ts.getVisibleLogicalRange(); if (!r) return;
    const mid = (r.from + r.to) / 2, half = (r.to - r.from) / 2 * (b.dataset.z === 'in' ? 0.6 : 1.6);
    ts.setVisibleLogicalRange({ from: mid - half, to: mid + half });
  });
  draw();
  return { destroy() { chart?.remove(); chart = null; } };
}
