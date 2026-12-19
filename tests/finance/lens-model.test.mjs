import test from 'node:test';
import assert from 'node:assert/strict';
import { buildModel, dcf, reverseDcf, graham, perValue, scorecard } from '../../assetdist/finance/lens/js/model.js';

// Synthetic, test-only inputs: plain numbers chosen so the expected results are easy to check by hand.
const closeSeries = (endIso, days, from, to) => {
  const out = []; const end = Date.parse(endIso);
  for (let i = days; i >= 0; i--) {
    const t = new Date(end - i * 86400000); if (t.getUTCDay() === 0 || t.getUTCDay() === 6) continue;
    const k = 1 - i / days; const close = from + (to - from) * k;
    out.push({ time: t.toISOString().slice(0, 10), open: close, high: close, low: close, close, volume: 1 });
  }
  return out;
};
const chartOf = (candles, extra = {}) => ({ status: 'available', currency: 'USD', candles, quote: { price: candles.at(-1).close }, source: { provider: 'test' }, ...extra });
const quarter = (end, revenue, operatingIncome, netIncome, eps, dilutedShares) => ({ end, revenue, operatingIncome, netIncome, eps, dilutedShares, derived: [] });

test('trailing four quarters drive revenue, margins and growth when quarterly revenue exists', () => {
  const quarters = [
    quarter('2025-03-31', 90, 18, 15, 1.5, 10), quarter('2025-06-30', 90, 18, 15, 1.5, 10), quarter('2025-09-30', 90, 18, 15, 1.5, 10), quarter('2025-12-31', 90, 18, 15, 1.5, 10),
    quarter('2026-03-31', 100, 30, 20, 2, 10), quarter('2026-06-30', 100, 30, 20, 2, 10), quarter('2026-09-30', 100, 30, 20, 2, 10), quarter('2026-12-31', 100, 30, 20, 2, 10),
  ];
  const chart = chartOf(closeSeries('2026-12-31', 400, 100, 160));
  const m = buildModel({ node: { symbol: 'TEST' }, chart, sec: { status: 'available', currency: 'USD', quarters, annual: [], source: { provider: 'test' } } });
  assert.equal(m.ttm.revenue, 400);
  assert.match(m.ttm.basis, /최근 4분기/);
  assert.equal(m.opMargin, 30);
  assert.equal(m.netMargin, 20);
  assert.ok(Math.abs(m.revGrowth - (400 / 360 - 1) * 100) < 1e-9);
  assert.equal(m.eps, 8);
  assert.equal(m.per, 160 / 8);
  assert.equal(m.marketCap, 160 * 10);
  assert.equal(m.psr, 1600 / 400);
});

test('missing quarterly revenue falls back to the latest fiscal year for every ratio (one basis, nothing invented)', () => {
  const quarters = ['2026-03-31', '2026-06-30', '2026-09-30', '2026-12-31'].map(end => ({ end, netIncome: 5, eps: 0.5, derived: [] }));
  const annual = [{ end: '2024-12-31', revenue: 300, operatingIncome: 30, netIncome: 20, eps: 2, derived: [] }, { end: '2025-12-31', revenue: 330, operatingIncome: 44, netIncome: 22, eps: 2.2, derived: [] }];
  const chart = chartOf(closeSeries('2026-12-31', 400, 20, 40));
  const m = buildModel({ node: { symbol: 'TEST' }, chart, yf: { status: 'available', currency: 'USD', quarters, annual: annual.map(a => ({ ...a, shares: 10 })), valuation: {}, source: { provider: 'test' } } });
  assert.match(m.ttm.basis, /최근 연간/);
  assert.equal(m.ttm.revenue, 330);
  assert.ok(Math.abs(m.opMargin - 44 / 330 * 100) < 1e-9, 'margin uses annual numerator and denominator together');
  assert.ok(Math.abs(m.revGrowth - 10) < 1e-9);
  assert.match(m.ttm.growthBasis, /연간 매출/);
});

test('ADR prices convert financial-currency EPS per ordinary share into the traded unit', () => {
  // 1 ADR = 5 ordinary shares; financials in TWD; 1 TWD = 0.03 USD
  const quarters = ['2026-03-31', '2026-06-30', '2026-09-30', '2026-12-31'].map(end => quarter(end, 1000, 500, 400, 16, 25));
  const chart = chartOf(closeSeries('2026-12-31', 400, 200, 240));
  const m = buildModel({ node: { symbol: 'ADR' }, profile: { adr: { ratio: 5 } }, chart, fxRate: 0.03, yf: { status: 'available', currency: 'TWD', quarters, annual: [], valuation: {}, source: { provider: 'test' } } });
  assert.equal(m.finCurrency, 'TWD');
  assert.ok(Math.abs(m.epsQuote - 64 * 0.03 * 5) < 1e-9);
  assert.ok(Math.abs(m.per - 240 / (64 * 0.03 * 5)) < 1e-9);
  assert.equal(m.unitsOutstanding, 5);
  assert.equal(m.marketCap, 240 * 5);
  assert.ok(Math.abs(m.psr - 1200 / (4000 * 0.03)) < 1e-9);
});

test('without financial data the ratios stay empty instead of being guessed', () => {
  const chart = chartOf(closeSeries('2026-12-31', 400, 10, 12));
  const m = buildModel({ node: { symbol: 'NONE' }, chart });
  for (const k of ['per', 'pbr', 'psr', 'roe', 'opMargin', 'netMargin', 'revGrowth', 'marketCap', 'eps']) assert.equal(m[k], null, k);
  assert.equal(m.perStatus, 'na');
  const axes = scorecard(m);
  assert.equal(axes.length, 5);
  assert.ok(axes.filter(a => a.key !== 'momentum').every(a => a.score === null));
});

test('a loss-making year is reported as a loss, not as a negative PER', () => {
  const quarters = ['2026-03-31', '2026-06-30', '2026-09-30', '2026-12-31'].map(end => quarter(end, 100, -10, -8, -0.8, 10));
  const m = buildModel({ node: { symbol: 'LOSS' }, chart: chartOf(closeSeries('2026-12-31', 400, 10, 12)), sec: { status: 'available', currency: 'USD', quarters, annual: [], source: {} } });
  assert.equal(m.per, null);
  assert.equal(m.perStatus, 'loss');
});

test('two-stage DCF matches a hand-computed perpetuity and refuses impossible inputs', () => {
  // flat 100 forever at 10% is worth 1,000 (10 explicit years + terminal value)
  const flat = dcf({ fcf: 100, g1: 0, g2: 0, discount: 10, terminal: 0, units: 1 });
  assert.ok(Math.abs(flat.perShare - 1000) < 1e-6);
  assert.ok(Math.abs(flat.pvFlows - 614.4567105704685) < 1e-6);
  assert.equal(dcf({ fcf: 100, g1: 5, g2: 5, discount: 3, terminal: 3, units: 1 }), null, 'discount must exceed terminal growth');
  assert.equal(dcf({ fcf: 100, g1: 5, g2: 5, discount: 9, terminal: 2, units: 0 }), null);
  const withCash = dcf({ fcf: 100, g1: 0, g2: 0, discount: 10, terminal: 0, units: 2, netCash: 200 });
  assert.ok(Math.abs(withCash.perShare - 600) < 1e-6);
});

test('reverse DCF finds the growth that reproduces the current price', () => {
  const base = { fcf: 50, discount: 9, terminal: 2.5, units: 10, netCash: 0 };
  const g = reverseDcf(base, 150);
  assert.ok(Number.isFinite(g));
  const back = dcf({ ...base, g1: g, g2: g / 2 }).perShare;
  assert.ok(Math.abs(back - 150) < 1e-6);
  assert.equal(reverseDcf(base, 1e12), null, 'out of the searchable range gives no answer');
});

test('Graham value and PER value follow their formulas with growth capped at 15%', () => {
  assert.ok(Math.abs(graham(5, 10, 4.4) - 142.5) < 1e-9);
  assert.ok(Math.abs(graham(5, 40, 4.4) - 5 * (8.5 + 30)) < 1e-9);
  assert.equal(graham(-1, 10, 4.4), null);
  assert.equal(perValue(2, 15), 30);
  assert.equal(perValue(-2, 15), null);
});
