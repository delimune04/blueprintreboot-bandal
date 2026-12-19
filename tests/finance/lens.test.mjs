import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chartRequest, parseCandles, parseSearch, conceptFacts, seriesFromFacts, assembleFinancials, createLensService } from '../../hosting/finance/lens.mjs';
import { handleFinanceApi } from '../../hosting/finance/api.mjs';
import { createPriceService } from '../../hosting/finance/prices.mjs';

const retrievedAt = '2026-12-18T23:00:00.000Z';
// 2026-12-14..18 market opens (14:30Z) — New York calendar days.
const opens = [1797258600, 1797345000, 1797431400, 1797517800, 1797604200];
function chart(symbol = 'AAPL', overrides = {}) {
  return { chart: { error: null, result: [{
    meta: { symbol, currency: 'USD', instrumentType: 'EQUITY', exchangeTimezoneName: 'America/New_York', fullExchangeName: 'NasdaqGS', longName: 'Apple Inc.',
      regularMarketPrice: 105, regularMarketTime: opens[4] + 23400, chartPreviousClose: 50, fiftyTwoWeekHigh: 120, fiftyTwoWeekLow: 80, exchangeDataDelayedBy: 0, ...overrides },
    timestamp: [...opens],
    indicators: { quote: [{ open: [100, 101, 102, 103, 104], high: [102, 103, 104, 105, 106], low: [99, 100, 101, 102, 103], close: [101, 102, 103, 104, 105], volume: [10, 11, 12, 13, 14] }] },
    events: { dividends: { a: { amount: 0.26, date: opens[1] } }, splits: { b: { numerator: 4, denominator: 1, date: opens[0] } } },
  }] } };
}

test('chart requests are built only for validated symbols, ranges and intervals', () => {
  assert.equal(chartRequest('aapl', '5y').url, 'https://query1.finance.yahoo.com/v8/finance/chart/AAPL?range=5y&interval=1d&includePrePost=false&events=div%2Csplits');
  assert.equal(chartRequest('005930.KS', '1y').symbol, '005930.KS');
  assert.equal(chartRequest('^GSPC', '10y').interval, '1wk');
  for (const bad of ['https://evil.example', '../AAPL', 'AA PL', '', 'A'.repeat(20)]) assert.throws(() => chartRequest(bad, '1y'), /SYMBOL/);
  assert.throws(() => chartRequest('AAPL', '7y'), /RANGE/);
  assert.throws(() => chartRequest('AAPL', 'max', '1d'), /INTERVAL/);
});

test('candles keep real OHLCV in exchange dates, daily change uses the prior session close', () => {
  const found = parseCandles(chart(), 'AAPL', { range: '5y', interval: '1d', retrievedAt });
  assert.equal(found.status, 'available');
  assert.deepEqual(found.candles.map(c => c.time), ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']);
  assert.deepEqual(found.candles[0], { time: '2026-12-14', open: 100, high: 102, low: 99, close: 101, volume: 10 });
  assert.equal(found.quote.price, 105); assert.equal(found.quote.previousClose, 104, 'never the range-start chartPreviousClose');
  assert.ok(Math.abs(found.quote.changePercent - (1 / 104 * 100)) < 1e-9);
  assert.equal(found.dividends[0].amount, 0.26); assert.equal(found.splits[0].ratio, '4:1');
  assert.equal(found.source.url, 'https://finance.yahoo.com/quote/AAPL/history/');
});

test('impossible, missing and future bars are dropped instead of repaired', () => {
  const p = chart();
  const q = p.chart.result[0].indicators.quote[0];
  q.high[1] = 90;            // high below close: impossible
  q.open[2] = null;          // missing open
  p.chart.result[0].timestamp[4] = 1798000000; // after retrieval
  const found = parseCandles(p, 'AAPL', { range: '5y', interval: '1d', retrievedAt });
  assert.deepEqual(found.candles.map(c => c.close), [101, 104]);
  assert.equal(found.dropped, 3);
});

test('identity, instrument and currency mismatches are rejected; non-USD markets keep their currency', () => {
  assert.throws(() => parseCandles(chart('MSFT'), 'AAPL', { retrievedAt }), /IDENTITY/);
  assert.throws(() => parseCandles(chart('AAPL', { instrumentType: 'CRYPTOCURRENCY' }), 'AAPL', { retrievedAt }), /INSTRUMENT/);
  assert.throws(() => parseCandles(chart('AAPL', { currency: '$$' }), 'AAPL', { retrievedAt }), /CURRENCY/);
  const krx = parseCandles(chart('005930.KS', { currency: 'KRW', exchangeTimezoneName: 'Asia/Seoul' }), '005930.KS', { range: '1y', interval: '1d', retrievedAt });
  assert.equal(krx.currency, 'KRW'); assert.equal(krx.timezone, 'Asia/Seoul');
});

test('search keeps equities/ETFs and https news links only', () => {
  const found = parseSearch({ quotes: [{ symbol: 'TSM', quoteType: 'EQUITY', longname: 'Taiwan Semiconductor', exchDisp: 'NYSE' }, { symbol: 'BTC-USD', quoteType: 'CRYPTOCURRENCY' }],
    news: [{ title: 'ok', link: 'https://example.com/a', publisher: 'X', providerPublishTime: 1797500000 }, { title: 'bad', link: 'javascript:alert(1)' }] }, { news: true });
  assert.deepEqual(found.quotes.map(q => q.symbol), ['TSM']);
  assert.deepEqual(found.news.map(n => n.title), ['ok']);
});

const usd = (start, end, val, form, filed) => ({ start, end, val, form, filed, fy: 2025, fp: 'Q' });
test('SEC facts: latest filing wins, Q4 is derived from annual minus nine-month YTD and flagged', () => {
  const concept = { cik: 320193, units: { USD: [
    usd('2024-09-29', '2024-12-28', 120, '10-Q', '2025-01-31'),
    usd('2024-09-29', '2024-12-28', 124, '10-Q', '2025-05-02'), // restated later
    usd('2024-12-29', '2025-03-29', 95, '10-Q', '2025-05-02'),
    usd('2025-03-30', '2025-06-28', 94, '10-Q', '2025-08-01'),
    usd('2024-09-29', '2025-06-28', 313, '10-Q', '2025-08-01'), // nine-month YTD
    usd('2024-09-29', '2025-09-27', 416, '10-K', '2025-10-31'),
    usd('2024-09-29', '2025-09-27', 416, '8-K', '2025-10-30'),  // not a periodic report
  ] } };
  const { facts, unit } = conceptFacts(concept);
  assert.equal(unit, 'USD');
  const series = seriesFromFacts(facts);
  assert.deepEqual(series.quarters.map(q => [q.end, q.value, q.derived]), [['2024-12-28', 124, false], ['2025-03-29', 95, false], ['2025-06-28', 94, false], ['2025-09-27', 103, true]]);
  assert.equal(series.annual.at(-1).value, 416);
});

test('assembled rows compute margins and free cash flow only from real inputs', () => {
  const rows = assembleFinancials({
    revenue: { quarters: [{ end: '2025-09-27', value: 100 }], annual: [] },
    netIncome: { quarters: [{ end: '2025-09-27', value: 25, derived: true }], annual: [] },
    operatingCashFlow: { quarters: [{ end: '2025-09-27', value: 30 }], annual: [] },
  });
  assert.equal(rows.quarters[0].netMargin, 25); assert.equal(rows.quarters[0].operatingMargin, null);
  assert.equal(rows.quarters[0].freeCashFlow, null, 'no capex → no FCF'); assert.deepEqual(rows.quarters[0].derived, ['netIncome']);
});

function assets(files) {
  return { async fetch(request) { const name = new URL(request.url).pathname; return files[name] ? Response.json(files[name]) : new Response('missing', { status: 404 }); } };
}

test('candles: fixed Yahoo destination with a declared client, no cookies, cached and coalesced', async () => {
  let calls = 0;
  const handle = createLensService({ clock: () => Date.parse(retrievedAt), fetcher: async (url, init) => {
    calls++;
    assert.equal(url, 'https://query1.finance.yahoo.com/v8/finance/chart/AAPL?range=5y&interval=1d&includePrePost=false&events=div%2Csplits');
    assert.match(init.headers['User-Agent'], /BANDAL-Finance\/1\.0; \+https:\/\/bandal\.app/);
    assert.equal(init.headers.Cookie, undefined); assert.equal(init.redirect, 'manual');
    return Response.json(chart());
  } });
  const req = new Request('https://bandal.app/finance/api/lens/candles/AAPL');
  const [a, b] = await Promise.all([handle(req, {}, 'lens/candles/AAPL'), handle(req, {}, 'lens/candles/aapl')]);
  assert.equal((await a.json()).candles.length, 5); assert.equal((await b.json()).status, 'available');
  await handle(req, {}, 'lens/candles/AAPL'); assert.equal(calls, 1);
});

test('blocked live prices fall back to collected closes without inventing candles', async () => {
  const snapshot = { collectedAt: '2026-10-24T04:46:52.351Z', payload: { company: { name: 'Apple Inc.' }, priceHistory: { currency: 'USD', asOf: '2026-10-23T20:00:01.000Z', points: [{ date: '2026-10-22', close: 348.2 }, { date: '2026-10-23', close: 347.7 }] } } };
  const handle = createLensService({ clock: () => Date.parse(retrievedAt), fetcher: async () => new Response('Too Many Requests', { status: 429 }) });
  const found = await (await handle(new Request('https://bandal.app/finance/api/lens/candles/AAPL'), { ASSETS: assets({ '/finance/snapshots/AAPL.json': snapshot }) }, 'lens/candles/AAPL')).json();
  assert.equal(found.status, 'snapshot'); assert.deepEqual(found.candles, []); assert.equal(found.closes.length, 2); assert.equal(found.liveCode, 'UPSTREAM_429');
  const none = await (await handle(new Request('https://bandal.app/finance/api/lens/candles/2317.TW'), {}, 'lens/candles/2317.TW')).json();
  assert.equal(none.status, 'unavailable'); assert.deepEqual(none.candles, []);
});

test('financials: non-SEC symbols are unsupported; missing SEC identity never reaches the network', async () => {
  let network = 0;
  const handle = createLensService({ clock: () => Date.parse(retrievedAt), fetcher: async () => { network++; return new Response('{}'); } });
  const env = { ASSETS: assets({ '/finance/snapshots/catalog.json': { companies: [{ ticker: 'AAPL', name: 'Apple Inc.', cik: '320193' }] } }) };
  const kr = await (await handle(new Request('https://bandal.app/x'), env, 'lens/financials/005930.KS')).json();
  assert.equal(kr.status, 'unsupported');
  const noUa = await (await handle(new Request('https://bandal.app/x'), env, 'lens/financials/AAPL')).json();
  assert.equal(noUa.status, 'unavailable'); assert.equal(network, 0);
});

test('financials: SEC companyconcept reads use the declared user agent and merge revenue tags', async () => {
  const seen = [];
  const facts = (values) => ({ cik: 320193, units: { USD: values } });
  const responses = {
    'RevenueFromContractWithCustomerExcludingAssessedTax': facts([usd('2024-09-29', '2025-09-27', 416, '10-K', '2025-10-31'), usd('2025-06-29', '2025-09-27', 102, '10-Q', '2025-10-31')]),
    'SalesRevenueNet': facts([usd('2016-09-25', '2017-09-30', 229, '10-K', '2017-11-03')]),
    'NetIncomeLoss': facts([usd('2024-09-29', '2025-09-27', 112, '10-K', '2025-10-31'), usd('2025-06-29', '2025-09-27', 27, '10-Q', '2025-10-31')]),
  };
  const handle = createLensService({ clock: () => Date.parse(retrievedAt), fetcher: async (url, init) => {
    seen.push(url); assert.equal(init.headers['User-Agent'], 'BANDAL Finance tests contact@example.com');
    assert.match(url, /^https:\/\/data\.sec\.gov\/api\/xbrl\/companyconcept\/CIK0000320193\/(?:us-gaap|ifrs-full)\/[A-Za-z]+\.json$/);
    const tag = url.split('/').at(-1).replace('.json', '');
    return responses[tag] ? Response.json(responses[tag]) : new Response('not found', { status: 404 });
  } });
  const env = { SEC_USER_AGENT: 'BANDAL Finance tests contact@example.com', ASSETS: assets({ '/finance/snapshots/catalog.json': { companies: [{ ticker: 'AAPL', name: 'Apple Inc.', cik: '320193' }] } }) };
  const found = await (await handle(new Request('https://bandal.app/x'), env, 'lens/financials/AAPL')).json();
  assert.equal(found.status, 'available');
  assert.deepEqual(found.annual.map(r => [r.end, r.revenue]), [['2017-09-30', 229], ['2025-09-27', 416]]);
  assert.equal(found.quarters.at(-1).netMargin, 27 / 102 * 100);
  assert.deepEqual(found.tags.revenue, ['us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax', 'us-gaap:SalesRevenueNet']);
});

test('lens routes are public GETs inside the Finance API; writes are refused', async () => {
  const get = await handleFinanceApi(new Request('https://bandal.app/finance/api/lens/health'), {});
  assert.equal(get.status, 200); assert.equal((await get.json()).ok, true);
  const bad = await handleFinanceApi(new Request('https://bandal.app/finance/api/lens/nope'), {});
  assert.equal(bad.status, 404);
  const post = await handleFinanceApi(new Request('https://bandal.app/finance/api/lens/health', { method: 'POST', headers: { origin: 'https://bandal.app', 'content-type': 'application/json' }, body: '{}' }), {});
  assert.notEqual(post.status, 200);
});

// Cloudflare's workerd rejects fetch(..., { redirect: 'error' }) outright; the old mode made every
// live read fail on the new host. 'manual' plus the existing !response.ok checks never follows a redirect.
function workerdFetch(respond) {
  return async (url, init = {}) => {
    if (init.redirect !== undefined && !['follow', 'manual'].includes(init.redirect)) throw new TypeError('Invalid redirect value, must be one of "follow" or "manual"');
    return respond(url, init);
  };
}
test('live readers use a redirect mode Workers accepts, and a redirect is still a failure', async () => {
  const clock = () => Date.parse(retrievedAt);
  const lens = createLensService({ clock, fetcher: workerdFetch(() => Response.json(chart())) });
  assert.equal((await (await lens(new Request('https://bandal.app/x'), {}, 'lens/candles/AAPL')).json()).status, 'available');
  const prices = createPriceService({ clock, fetcher: workerdFetch(() => Response.json(chart())) });
  assert.equal((await prices('AAPL')).status, 'available');
  const moved = () => new Response(null, { status: 302, headers: { Location: 'https://evil.example/' } });
  assert.equal((await (await createLensService({ clock, fetcher: workerdFetch(moved) })(new Request('https://bandal.app/x'), {}, 'lens/candles/MSFT')).json()).status, 'unavailable');
  assert.equal((await createPriceService({ clock, fetcher: workerdFetch(moved) })('MSFT')).status, 'unavailable');
});

test('Yahoo fundamentals keep reporting currency, flip capex sign and reject other symbols', async () => {
  const { parseFundamentals, fundamentalsRequest } = await import('../../hosting/finance/lens.mjs');
  const point = (date, raw, currencyCode = 'KRW') => ({ asOfDate: date, periodType: '12M', currencyCode, reportedValue: { raw } });
  const payload = { timeseries: { error: null, result: [
    { meta: { symbol: ['005930.KS'], type: ['annualTotalRevenue'] }, annualTotalRevenue: [point('2024-12-31', 300.9e12), point('2025-12-31', 333.6e12)] },
    { meta: { symbol: ['005930.KS'], type: ['annualOperatingIncome'] }, annualOperatingIncome: [point('2025-12-31', 43.6e12)] },
    { meta: { symbol: ['005930.KS'], type: ['annualCapitalExpenditure'] }, annualCapitalExpenditure: [point('2025-12-31', -50e12)] },
    { meta: { symbol: ['005930.KS'], type: ['annualOperatingCashFlow'] }, annualOperatingCashFlow: [point('2025-12-31', 80e12)] },
    { meta: { symbol: ['005930.KS'], type: ['trailingPeRatio'] }, trailingPeRatio: [{ asOfDate: '2026-12-18', reportedValue: { raw: 18.2 } }] },
    { meta: { symbol: ['000660.KS'], type: ['annualTotalRevenue'] }, annualTotalRevenue: [point('2025-12-31', 1)] },
  ] } };
  const found = parseFundamentals(payload, '005930.KS');
  assert.equal(found.currency, 'KRW'); assert.equal(found.annual.length, 2);
  const y25 = found.annual.at(-1);
  assert.equal(y25.capex, 50e12); assert.equal(y25.freeCashFlow, 30e12); assert.ok(Math.abs(y25.operatingMargin - 43.6 / 333.6 * 100) < 1e-9);
  assert.equal(found.valuation.pe.value, 18.2);
  assert.throws(() => fundamentalsRequest('^KS11', 0), /SYMBOL/);
  assert.match(fundamentalsRequest('2330.tw', 1797600000).url, /^https:\/\/query2\.finance\.yahoo\.com\/ws\/fundamentals-timeseries\/v1\/finance\/timeseries\/2330\.TW\?symbol=2330\.TW&type=annualTotalRevenue,/);
});

test('SEC instants pick the latest balance-sheet value; share averages are never derived for Q4', async () => {
  const { latestInstant, seriesFromFacts } = await import('../../hosting/finance/lens.mjs');
  const found = latestInstant({ units: { USD: [{ end: '2025-06-28', val: 5, form: '10-Q', filed: '2025-08-01' }, { end: '2025-09-27', val: 7, form: '10-K', filed: '2025-10-31' }, { start: '2024-09-29', end: '2025-09-27', val: 99, form: '10-K' }] } });
  assert.deepEqual([found.end, found.value], ['2025-09-27', 7]);
  const facts = [{ start: '2024-09-29', end: '2025-09-27', value: 100, length: 363 }, { start: '2024-09-29', end: '2025-06-28', value: 75, length: 272 }];
  assert.equal(seriesFromFacts(facts, { derive: false }).quarters.length, 0);
  assert.equal(seriesFromFacts(facts).quarters[0].value, 25);
});

test('FX pairs are accepted for currency conversion; fundamentals refuse FX and indices', async () => {
  const { fundamentalsRequest } = await import('../../hosting/finance/lens.mjs');
  assert.equal(chartRequest('TWDUSD=X', '5d' === '5d' ? '1mo' : '1mo').symbol, 'TWDUSD=X');
  assert.throws(() => chartRequest('A=B', '1mo'), /SYMBOL/);
  const fx = parseCandles(chart('KRWUSD=X', { instrumentType: 'CURRENCY', currency: 'USD' }), 'KRWUSD=X', { range: '1mo', interval: '1d', retrievedAt });
  assert.equal(fx.instrumentType, 'CURRENCY');
  assert.throws(() => fundamentalsRequest('KRWUSD=X', 0), /SYMBOL/);
});

test('analysts: non-US symbols are unsupported; bundled snapshot pack is the fallback when live pages fail', async () => {
  const handle = createLensService({ clock: () => Date.parse(retrievedAt), fetcher: async () => new Response('blocked', { status: 403 }) });
  const kr = await (await handle(new Request('https://bandal.app/x'), {}, 'lens/analysts/005930.KS')).json();
  assert.equal(kr.status, 'unsupported');
  const none = await (await handle(new Request('https://bandal.app/x'), {}, 'lens/analysts/ZZZZ')).json();
  assert.equal(none.status, 'unavailable');
});

test('fundamentals fill revenue, EPS and share gaps from Yahoo variants without overriding primary values', async () => {
  const { parseFundamentals } = await import('../../hosting/finance/lens.mjs');
  const p = (date, raw) => ({ asOfDate: date, currencyCode: 'KRW', reportedValue: { raw } });
  const found = parseFundamentals({ timeseries: { result: [
    { meta: { symbol: ['005930.KS'], type: ['annualOperatingRevenue'] }, annualOperatingRevenue: [p('2025-12-31', 333.6e12)] },
    { meta: { symbol: ['005930.KS'], type: ['annualOperatingIncome'] }, annualOperatingIncome: [p('2025-12-31', 43.6e12)] },
    { meta: { symbol: ['005930.KS'], type: ['annualBasicEPS'] }, annualBasicEPS: [p('2025-12-31', 6600)] },
    { meta: { symbol: ['005930.KS'], type: ['annualDilutedEPS'] }, annualDilutedEPS: [p('2025-12-31', 6500)] },
    { meta: { symbol: ['005930.KS'], type: ['annualTotalRevenue'] } },
  ] } }, '005930.KS');
  const row = found.annual[0];
  assert.equal(row.revenue, 333.6e12); assert.equal(row.eps, 6500); assert.equal(found.currency, 'KRW');
  assert.equal(row.revenueAlt, undefined); assert.ok(Math.abs(row.operatingMargin - 43.6 / 333.6 * 100) < 1e-9);
});
