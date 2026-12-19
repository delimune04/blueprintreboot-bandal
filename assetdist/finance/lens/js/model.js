// 반달 렌즈 — 받은 자료로 지표를 계산해요. 없는 값은 만들지 않고 null로 둬요.
import { finite, median, clamp } from './util.js';

const DAY = 86400000;
const days = (a, b) => (Date.parse(b) - Date.parse(a)) / DAY;

function contiguous(rows) {
  for (let i = 1; i < rows.length; i++) { const d = days(rows[i - 1].end, rows[i].end); if (d < 75 || d > 105) return false; }
  return true;
}
const sum = (rows, key) => rows.every(r => finite(r[key])) ? rows.reduce((s, r) => s + r[key], 0) : null;

// Merge provider rows by period end (±10 days). Earlier sources win; later ones only fill gaps.
function mergeRows(...lists) {
  const out = [];
  for (const list of lists) for (const row of list || []) {
    if (!row?.end) continue;
    const hit = out.find(r => Math.abs(days(r.end, row.end)) <= 10);
    if (!hit) { out.push({ ...row, derived: [...(row.derived || [])] }); continue; }
    for (const [k, v] of Object.entries(row)) if (hit[k] === undefined || hit[k] === null) hit[k] = v;
  }
  return out.sort((a, b) => a.end.localeCompare(b.end)).map(r => {
    const m = k => finite(r[k]) && finite(r.revenue) && r.revenue > 0 ? r[k] / r.revenue * 100 : null;
    const fcf = finite(r.freeCashFlow) ? r.freeCashFlow : finite(r.operatingCashFlow) && finite(r.capex) ? r.operatingCashFlow - r.capex : null;
    return { ...r, freeCashFlow: fcf, grossMargin: m('grossProfit'), operatingMargin: m('operatingIncome'), netMargin: m('netIncome') };
  });
}

function closeAtOrBefore(closes, iso) {
  let lo = 0, hi = closes.length - 1, ans = null;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (closes[mid].time <= iso) { ans = closes[mid]; lo = mid + 1; } else hi = mid - 1; }
  return ans;
}
const shiftDays = (iso, n) => new Date(Date.parse(iso) - n * DAY).toISOString().slice(0, 10);

export function buildModel({ node, profile, chart, sec, yf, fxRate = 1 }) {
  const notes = [];
  const currency = chart?.currency || (node?.market === 'KR' ? 'KRW' : 'USD');
  const adrRatio = profile?.adr?.ratio || 1;
  const live = chart?.status === 'available' || chart?.status === 'partial';
  const closes = live ? (chart.candles || []).map(c => ({ time: c.time, value: c.close }))
    : (chart?.closes || []).map(c => ({ time: c.time, value: c.close }));
  const last = closes.at(-1);
  const quote = chart?.quote || {};
  const priceNow = finite(quote.price) ? quote.price : last?.value ?? null;

  // Financial rows: SEC (US) first, then Yahoo, then curated fallback.
  const fb = profile?.fallback;
  const secOK = sec?.status === 'available' || sec?.status === 'snapshot';
  const yfOK = yf?.status === 'available';
  const quarters = mergeRows(secOK ? sec.quarters : [], yfOK ? yf.quarters : []);
  const annual = mergeRows(secOK ? sec.annual : [], yfOK ? yf.annual : [], fb?.annual || []);
  const finCurrency = (secOK && sec.currency) || (yfOK && yf.currency) || fb?.currency || currency;
  const fx = finCurrency === currency ? 1 : fxRate;
  if (finCurrency !== currency && !finite(fxRate)) notes.push(`재무 통화(${finCurrency})와 주가 통화(${currency})가 달라 환율을 못 받으면 배수 지표를 계산하지 않아요.`);
  const perShareFactor = finite(fx) ? fx * adrRatio : null; // fin-currency per-ordinary-share → quote currency per traded unit

  // ---- trailing twelve months ----
  const last4 = quarters.slice(-4), prev4 = quarters.slice(-8, -4);
  const latestAnnual = annual.at(-1) || null;
  // four quarters only count when their revenue is there; otherwise the latest fiscal year keeps every ratio on one basis
  const q4ok = last4.length === 4 && contiguous(last4) && (finite(sum(last4, 'revenue')) || !finite(latestAnnual?.revenue));
  const ttm = { basis: null };
  if (q4ok) {
    ttm.basis = `최근 4분기 (${last4[0].end.slice(0, 7)} ~ ${last4[3].end.slice(0, 7)})`;
    for (const k of ['revenue', 'operatingIncome', 'netIncome', 'grossProfit', 'freeCashFlow', 'operatingCashFlow']) ttm[k] = sum(last4, k);
    ttm.end = last4[3].end;
    const fyMatch = annual.find(a => Math.abs(days(a.end, ttm.end)) <= 10);
    ttm.eps = sum(last4, 'eps') ?? (fyMatch && finite(fyMatch.eps) ? fyMatch.eps : null);
    if (prev4.length === 4 && contiguous([...prev4, ...last4]) && finite(sum(prev4, 'revenue')) && finite(ttm.revenue)) {
      ttm.revenuePrior = sum(prev4, 'revenue'); ttm.growth = (ttm.revenue / ttm.revenuePrior - 1) * 100; ttm.growthBasis = '최근 4분기 매출 vs 직전 4분기';
    }
    if (finite(sum(prev4, 'netIncome')) && finite(ttm.netIncome) && sum(prev4, 'netIncome') > 0) ttm.niGrowth = (ttm.netIncome / sum(prev4, 'netIncome') - 1) * 100;
  } else if (latestAnnual) {
    ttm.basis = `최근 연간 (${latestAnnual.end.slice(0, 7)} 결산)`;
    for (const k of ['revenue', 'operatingIncome', 'netIncome', 'grossProfit', 'freeCashFlow', 'operatingCashFlow', 'eps']) ttm[k] = finite(latestAnnual[k]) ? latestAnnual[k] : null;
    ttm.end = latestAnnual.end;
  }
  if (!finite(ttm.growth) && annual.length >= 2) {
    const a = annual.at(-1), b = annual.at(-2);
    if (finite(a.revenue) && finite(b.revenue) && b.revenue > 0 && Math.abs(days(b.end, a.end) - 365) < 40) { ttm.growth = (a.revenue / b.revenue - 1) * 100; ttm.growthBasis = `연간 매출 (${b.end.slice(0, 4)}→${a.end.slice(0, 4)})`; }
  }
  const margin = k => finite(ttm[k]) && finite(ttm.revenue) && ttm.revenue > 0 ? ttm[k] / ttm.revenue * 100 : null;

  // ---- shares & balance ----
  const yfA = yfOK ? [...yf.annual].reverse() : [];
  const pick = (rows, k) => rows.find(r => finite(r[k]))?.[k] ?? null;
  const lastQ = quarters.at(-1);
  let shares = (lastQ && finite(lastQ.dilutedShares) ? lastQ.dilutedShares : null) ?? pick([...quarters].reverse(), 'dilutedShares') ?? pick(yfA, 'shares') ?? pick(yfA, 'dilutedShares') ?? fb?.shares ?? null;
  if (!finite(shares) && finite(ttm.netIncome) && finite(ttm.eps) && ttm.eps !== 0) { shares = ttm.netIncome / ttm.eps; notes.push('주식 수는 순이익 ÷ EPS로 어림했어요.'); }
  const equity = (secOK && sec.balance?.equity?.value) ?? pick(yfA, 'equity');
  const cash = (secOK && sec.balance?.cash?.value) ?? pick(yfA, 'cash');
  const debt = pick(yfA, 'debt');
  const netCash = finite(cash) && finite(debt) ? cash - debt : null;
  if (!finite(ttm.eps) && finite(ttm.netIncome) && finite(shares) && shares > 0) ttm.eps = ttm.netIncome / shares;

  // ---- valuation multiples (quote currency) ----
  const unitsOutstanding = finite(shares) ? shares / adrRatio : null;
  const marketCap = finite(yf?.valuation?.marketCap?.value) ? yf.valuation.marketCap.value : finite(priceNow) && finite(unitsOutstanding) ? priceNow * unitsOutstanding : null;
  const epsQuote = finite(ttm.eps) && finite(perShareFactor) ? ttm.eps * perShareFactor : null;
  const per = finite(epsQuote) && epsQuote > 0 && finite(priceNow) ? priceNow / epsQuote : null;
  const perStatus = finite(epsQuote) && epsQuote <= 0 ? 'loss' : per ? 'ok' : 'na';
  const pbr = finite(marketCap) && finite(equity) && equity > 0 && finite(fx) ? marketCap / (equity * fx) : null;
  const psr = finite(marketCap) && finite(ttm.revenue) && ttm.revenue > 0 && finite(fx) ? marketCap / (ttm.revenue * fx) : null;
  const roe = finite(ttm.netIncome) && finite(equity) && equity > 0 ? ttm.netIncome / equity * 100 : null;

  // ---- price behaviour ----
  const returns = {};
  if (last) {
    const ytdBase = closeAtOrBefore(closes, `${Number(last.time.slice(0, 4)) - 1}-12-31`);
    const r = n => { const base = closeAtOrBefore(closes, shiftDays(last.time, n)); return base && base.time < last.time && (Date.parse(last.time) - Date.parse(base.time)) / DAY > n * 0.6 ? (last.value / base.value - 1) * 100 : null; };
    Object.assign(returns, { m1: r(30), m3: r(91), m6: r(182), y1: r(365), y3: r(1095), y5: r(1826), ytd: ytdBase ? (last.value / ytdBase.value - 1) * 100 : null });
  }
  const year = closes.filter(c => last && c.time >= shiftDays(last.time, 365));
  const high52 = finite(quote.fiftyTwoWeekHigh) ? quote.fiftyTwoWeekHigh : year.length ? Math.max(...year.map(c => c.value)) : null;
  const low52 = finite(quote.fiftyTwoWeekLow) ? quote.fiftyTwoWeekLow : year.length ? Math.min(...year.map(c => c.value)) : null;
  const ma200 = closes.length >= 200 ? closes.slice(-200).reduce((s, c) => s + c.value, 0) / 200 : null;
  const divs = (chart?.dividends || []).filter(d => last && d.date > shiftDays(last.time, 365));
  const dividendTTM = divs.length ? divs.reduce((s, d) => s + d.amount, 0) : null;
  const dividendYield = finite(dividendTTM) && finite(priceNow) && priceNow > 0 ? dividendTTM / priceNow * 100 : (live && chart?.dividends ? 0 : null);

  // ---- historical PER (price at each period end ÷ trailing EPS at that time) ----
  const perHistory = [];
  if (closes.length && finite(perShareFactor)) {
    if (quarters.length >= 8) {
      for (let i = 3; i < quarters.length; i++) {
        const w = quarters.slice(i - 3, i + 1); if (!contiguous(w)) continue;
        let eps = sum(w, 'eps');
        if (!finite(eps)) { const fy = annual.find(a => Math.abs(days(a.end, w[3].end)) <= 10); eps = fy && finite(fy.eps) ? fy.eps : null; }
        const px = closeAtOrBefore(closes, w[3].end);
        if (finite(eps) && eps > 0 && px && days(px.time, w[3].end) < 10) perHistory.push({ end: w[3].end, per: px.value / (eps * perShareFactor) });
      }
    } else for (const a of annual) {
      const px = closeAtOrBefore(closes, a.end);
      if (finite(a.eps) && a.eps > 0 && px && days(px.time, a.end) < 10) perHistory.push({ end: a.end, per: px.value / (a.eps * perShareFactor) });
    }
  }
  const recentPer = perHistory.filter(p => last && p.end >= shiftDays(last.time, 365 * 5)).map(p => p.per);
  const perMedian5y = recentPer.length >= 3 ? median(recentPer) : null;

  // ---- growth for valuation defaults ----
  let cagr = null;
  const withRev = annual.filter(a => finite(a.revenue) && a.revenue > 0);
  if (withRev.length >= 2) {
    const a = withRev.at(-1), b = withRev[Math.max(0, withRev.length - 4)];
    const years = days(b.end, a.end) / 365.25; if (years >= 0.9) cagr = (Math.pow(a.revenue / b.revenue, 1 / years) - 1) * 100;
  }

  return {
    symbol: node?.symbol || chart?.symbol, currency, finCurrency, fx, adrRatio, perShareFactor,
    price: priceNow, change: quote.change ?? null, changePct: quote.changePercent ?? null,
    marketTime: quote.marketTime || chart?.source?.asOf || null, delay: quote.delayMinutes ?? null,
    live, chartStatus: chart?.status || 'unavailable', closes, returns, high52, low52,
    fromHigh: finite(priceNow) && finite(high52) && high52 > 0 ? (priceNow / high52 - 1) * 100 : null,
    ma200, aboveMa200: finite(ma200) && finite(priceNow) ? priceNow >= ma200 : null,
    dividendYield, dividendTTM,
    quarters, annual, ttm, shares, unitsOutstanding, equity, cash, debt, netCash,
    marketCap, eps: ttm.eps ?? null, epsQuote, per, perStatus, pbr, psr, roe,
    opMargin: margin('operatingIncome'), netMargin: margin('netIncome'), grossMargin: margin('grossProfit'),
    revGrowth: ttm.growth ?? null, perHistory, perMedian5y, cagr,
    sources: { sec: secOK ? sec.source : null, yf: yfOK ? yf.source : null, fallback: !secOK && !yfOK && fb ? fb.source : null, chart: chart?.source || null },
    notes,
  };
}

// ---------- 반달 체크: 규칙 기반 5축 점수 ----------
const band = (v, steps) => { for (const [limit, score] of steps) if (v < limit) return score; return steps.at(-1)[1]; };
export function scorecard(m) {
  const axes = [];
  const g = m.revGrowth;
  axes.push(finite(g) ? { key: 'growth', label: '성장성', score: band(g, [[-5, 15], [0, 30], [5, 45], [10, 58], [20, 72], [40, 86], [Infinity, 95]]), reason: `매출 증가율 ${g.toFixed(1)}% (${m.ttm.growthBasis || '최근 기준'})` }
    : { key: 'growth', label: '성장성', score: null, reason: '매출 비교 자료가 부족해요' });
  const om = m.opMargin;
  axes.push(finite(om) ? { key: 'profit', label: '수익성', score: clamp(band(om, [[0, 12], [5, 32], [10, 46], [20, 62], [30, 76], [45, 88], [Infinity, 95]]) + (finite(m.roe) && m.roe > 20 ? 4 : 0), 0, 99), reason: `영업이익률 ${om.toFixed(1)}%${finite(m.roe) ? ` · ROE ${m.roe.toFixed(1)}%` : ''}` }
    : { key: 'profit', label: '수익성', score: null, reason: '이익 자료가 부족해요' });
  if (finite(m.netCash) && finite(m.marketCap) && finite(m.fx)) {
    const nc = m.netCash * m.fx / m.marketCap * 100;
    const de = finite(m.debt) && finite(m.equity) && m.equity > 0 ? m.debt / m.equity : null;
    const s = m.netCash >= 0 ? 86 : band(de ?? 9, [[0.3, 76], [0.7, 64], [1.2, 50], [2, 36], [Infinity, 22]]);
    axes.push({ key: 'safety', label: '재무 안정성', score: s, reason: m.netCash >= 0 ? `현금이 빚보다 많아요 (순현금, 시총의 ${nc.toFixed(1)}%)` : `부채비율(총차입금÷자본) ${de !== null ? (de * 100).toFixed(0) + '%' : '—'}` });
  } else axes.push({ key: 'safety', label: '재무 안정성', score: null, reason: '부채·현금 자료가 부족해요' });
  if (m.perStatus === 'loss') axes.push({ key: 'value', label: '가격 매력', score: 12, reason: '최근 이익이 적자라 PER을 계산할 수 없어요' });
  else if (finite(m.per) && finite(m.perMedian5y)) {
    const r = m.per / m.perMedian5y;
    axes.push({ key: 'value', label: '가격 매력', score: band(r, [[0.7, 86], [0.9, 72], [1.1, 56], [1.4, 40], [Infinity, 24]]), reason: `PER ${m.per.toFixed(1)}배 · 5년 중간값 ${m.perMedian5y.toFixed(1)}배의 ${(r * 100).toFixed(0)}%` });
  } else if (finite(m.per)) axes.push({ key: 'value', label: '가격 매력', score: band(m.per, [[10, 80], [15, 68], [22, 54], [35, 40], [60, 28], [Infinity, 18]]), reason: `PER ${m.per.toFixed(1)}배 (과거 비교 자료 부족 · 절대 수준으로 평가)` });
  else axes.push({ key: 'value', label: '가격 매력', score: null, reason: 'PER 자료가 부족해요' });
  if (finite(m.returns.y1) || m.aboveMa200 !== null) {
    let s = 50; if (m.aboveMa200 === true) s += 14; if (m.aboveMa200 === false) s -= 14;
    if (finite(m.returns.y1)) s += clamp(m.returns.y1 / 3, -24, 24);
    axes.push({ key: 'momentum', label: '주가 흐름', score: Math.round(clamp(s, 5, 95)), reason: `1년 ${finite(m.returns.y1) ? (m.returns.y1 > 0 ? '+' : '') + m.returns.y1.toFixed(1) + '%' : '—'} · 200일 평균선 ${m.aboveMa200 === null ? '—' : m.aboveMa200 ? '위' : '아래'}` });
  } else axes.push({ key: 'momentum', label: '주가 흐름', score: null, reason: '시세 기록이 부족해요' });
  return axes;
}

// ---------- 가치 계산 ----------
// Two-stage DCF on free cash flow. All money in quote currency; growth/discount in %.
export function dcf({ fcf, g1, g2, years1 = 5, years2 = 5, discount, terminal, units, netCash = 0 }) {
  if (![fcf, g1, g2, discount, terminal, units].every(finite) || units <= 0 || discount <= terminal) return null;
  let cash = fcf, pv = 0; const r = discount / 100; const flows = [];
  for (let t = 1; t <= years1 + years2; t++) {
    cash *= 1 + (t <= years1 ? g1 : g2) / 100;
    const d = cash / Math.pow(1 + r, t); pv += d; flows.push({ t, cash, pv: d });
  }
  const tv = cash * (1 + terminal / 100) / (r - terminal / 100), tvPv = tv / Math.pow(1 + r, years1 + years2);
  const equity = pv + tvPv + (finite(netCash) ? netCash : 0);
  return { perShare: equity / units, equity, pvFlows: pv, pvTerminal: tvPv, terminalShare: tvPv / (pv + tvPv), flows };
}
export function reverseDcf(base, priceNow) {
  if (!finite(priceNow) || priceNow <= 0) return null;
  const f = g => dcf({ ...base, g1: g, g2: g / 2 })?.perShare;
  let lo = -30, hi = 80;
  const flo = f(lo), fhi = f(hi);
  if (!finite(flo) || !finite(fhi) || priceNow < flo || priceNow > fhi) return null;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; (f(mid) < priceNow) ? lo = mid : hi = mid; }
  return (lo + hi) / 2;
}
// Benjamin Graham (revised): V = EPS × (8.5 + 2g) × 4.4 / Y
export function graham(eps, g, yieldPct) {
  if (![eps, g, yieldPct].every(finite) || eps <= 0 || yieldPct <= 0) return null;
  return eps * (8.5 + 2 * clamp(g, 0, 15)) * 4.4 / yieldPct;
}
export const perValue = (eps, per) => finite(eps) && eps > 0 && finite(per) && per > 0 ? eps * per : null;
