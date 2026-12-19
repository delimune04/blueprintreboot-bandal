// BANDAL Lens — read-only public market data for /finance/lens/.
//
// Price candles: Yahoo's ordinary public chart route. No session, cookie, crumb,
// challenge solving or retry on 401/403/429. Requests declare who is asking.
// Financial series: SEC companyconcept with the operator's declared SEC_USER_AGENT.
// Every failure is an explicit state; nothing is interpolated or invented.
import { createAnalystService, loadAnalystResearch, validateAnalystResearch } from './analysts.mjs';

const YAHOO_UA = 'Mozilla/5.0 (compatible; BANDAL-Finance/1.0; +https://bandal.app/finance/lens/; support@bandal.app)';
// Equities (AAPL, 005930.KS, BRK-B), indices (^GSPC) and FX pairs used for currency conversion (TWDUSD=X).
const SYMBOL = /^\^?[A-Z0-9][A-Z0-9.\-]{0,14}(?:=X)?$/;
const TICKER = /^[A-Z0-9][A-Z0-9.\-]{0,11}$/;
const RANGES = { '1mo': '1d', '3mo': '1d', '6mo': '1d', '1y': '1d', '2y': '1d', '5y': '1d', '10y': '1wk', 'max': '1mo' };
const INTERVALS = new Set(['1d', '1wk', '1mo']);
const INSTRUMENTS = new Set(['EQUITY', 'ETF', 'INDEX', 'CURRENCY']);
const MAX_CHART_BYTES = 2 * 1024 * 1024;
const MAX_SEARCH_BYTES = 256 * 1024;
const MAX_CONCEPT_BYTES = 3 * 1024 * 1024;
const MAX_POINTS = 12000;
const DAY = 86400000;

const finite = value => typeof value === 'number' && Number.isFinite(value);
const positive = value => finite(value) && value > 0 ? value : null;
const text = (value, max = 120) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) || null : null;
const stamp = value => finite(value) && value > 0 && value < 1e11 ? new Date(value * 1000).toISOString() : null;

function dateInZone(unix, zone) {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date(unix * 1000)).map(part => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  } catch { return stamp(unix)?.slice(0, 10) || null; }
}

export function chartRequest(symbol, range = '5y', interval) {
  const cleanSymbol = String(symbol || '').trim().toUpperCase();
  if (!SYMBOL.test(cleanSymbol)) throw new Error('INVALID_SYMBOL');
  if (!Object.hasOwn(RANGES, range)) throw new Error('INVALID_RANGE');
  const step = interval || RANGES[range];
  if (!INTERVALS.has(step)) throw new Error('INVALID_INTERVAL');
  if (step === '1d' && ['10y', 'max'].includes(range)) throw new Error('INVALID_INTERVAL');
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cleanSymbol)}?range=${range}&interval=${step}&includePrePost=false&events=div%2Csplits`;
  return { symbol: cleanSymbol, range, interval: step, url };
}

// Yahoo OHLC values are split-adjusted, not dividend-adjusted. A row whose
// high/low cannot contain its open/close is dropped rather than repaired.
export function parseCandles(payload, symbol, { range, interval, retrievedAt = new Date().toISOString() } = {}) {
  const rows = payload?.chart?.result, retrieved = Date.parse(retrievedAt);
  if (!SYMBOL.test(symbol) || !Number.isFinite(retrieved) || payload?.chart?.error || !Array.isArray(rows) || rows.length !== 1) throw new Error('INVALID_CHART');
  const result = rows[0], meta = result?.meta || {};
  if (String(meta.symbol || '').toUpperCase() !== symbol) throw new Error('INVALID_IDENTITY');
  if (!/^[A-Z]{2}[A-Za-z]$/.test(meta.currency || '')) throw new Error('INVALID_CURRENCY');
  if (!INSTRUMENTS.has(meta.instrumentType)) throw new Error('UNSUPPORTED_INSTRUMENT');
  const marketTime = stamp(meta.regularMarketTime);
  if (marketTime && Date.parse(marketTime) > retrieved + 300000) throw new Error('INVALID_OBSERVATION_TIME');
  const times = Array.isArray(result.timestamp) ? result.timestamp : [];
  const quote = result.indicators?.quote?.[0] || {};
  if (times.length > MAX_POINTS) throw new Error('INVALID_SERIES');
  for (const key of ['open', 'high', 'low', 'close']) if (times.length && (!Array.isArray(quote[key]) || quote[key].length !== times.length)) throw new Error('INVALID_SERIES');
  const zone = text(meta.exchangeTimezoneName, 60) || 'UTC';
  const byDate = new Map(); let dropped = 0;
  for (let i = 0; i < times.length; i++) {
    const unix = times[i];
    const open = positive(quote.open[i]), high = positive(quote.high[i]), low = positive(quote.low[i]), close = positive(quote.close[i]);
    if (!stamp(unix) || unix * 1000 > retrieved + 300000 || !open || !high || !low || !close) { dropped++; continue; }
    const top = Math.max(open, close), bottom = Math.min(open, close);
    if (high < top * 0.9995 || low > bottom * 1.0005 || high < low) { dropped++; continue; }
    const volume = finite(quote.volume?.[i]) && quote.volume[i] >= 0 ? Math.round(quote.volume[i]) : null;
    const time = dateInZone(unix, zone);
    if (!time) { dropped++; continue; }
    byDate.set(time, { time, open, high: Math.max(high, top), low: Math.min(low, bottom), close, volume });
  }
  const candles = [...byDate.values()].sort((a, b) => a.time.localeCompare(b.time));
  const price = positive(meta.regularMarketPrice) ?? candles.at(-1)?.close ?? null;
  // chartPreviousClose is the first bar of the requested range, never "yesterday".
  let previousClose = null;
  if (interval === '1d' && candles.length >= 2) {
    const marketDay = finite(meta.regularMarketTime) ? dateInZone(meta.regularMarketTime, zone) : candles.at(-1).time;
    previousClose = candles.at(-1).time === marketDay ? candles.at(-2).close : candles.at(-1).close;
  } else previousClose = positive(meta.previousClose) ?? positive(meta.regularMarketPreviousClose);
  const change = price && previousClose ? price - previousClose : null;
  const events = list => Object.values(list || {}).slice(0, 600);
  const dividends = events(result.events?.dividends)
    .filter(row => positive(row?.amount) && stamp(row?.date) && row.date * 1000 <= retrieved + 300000)
    .map(row => ({ date: dateInZone(row.date, zone), amount: row.amount })).sort((a, b) => a.date.localeCompare(b.date));
  const splits = events(result.events?.splits)
    .filter(row => positive(row?.numerator) && positive(row?.denominator) && stamp(row?.date) && row.date * 1000 <= retrieved + 300000)
    .map(row => ({ date: dateInZone(row.date, zone), ratio: `${row.numerator}:${row.denominator}`, numerator: row.numerator, denominator: row.denominator }))
    .sort((a, b) => a.date.localeCompare(b.date));
  return {
    status: candles.length ? 'available' : 'partial', symbol, range, interval,
    name: text(meta.longName) || text(meta.shortName), currency: meta.currency,
    exchange: text(meta.fullExchangeName || meta.exchangeName, 60), timezone: zone, instrumentType: meta.instrumentType,
    candles, dividends, splits, dropped,
    quote: {
      price, previousClose, change, changePercent: change !== null ? change / previousClose * 100 : null, marketTime,
      dayHigh: positive(meta.regularMarketDayHigh), dayLow: positive(meta.regularMarketDayLow), volume: finite(meta.regularMarketVolume) ? meta.regularMarketVolume : null,
      fiftyTwoWeekHigh: positive(meta.fiftyTwoWeekHigh), fiftyTwoWeekLow: positive(meta.fiftyTwoWeekLow),
      delayMinutes: finite(meta.exchangeDataDelayedBy) ? meta.exchangeDataDelayedBy : null,
    },
    source: {
      provider: 'Yahoo Finance', url: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/history/`,
      basis: 'Yahoo 공개 차트 · 주식분할 조정 OHLC(배당 미조정) · 거래소 지연 시세', retrievedAt, asOf: marketTime,
    },
  };
}

export function parseSearch(payload, { news = false } = {}) {
  if (!payload || typeof payload !== 'object') throw new Error('INVALID_SEARCH');
  const quotes = (Array.isArray(payload.quotes) ? payload.quotes : []).slice(0, 12)
    .filter(row => typeof row?.symbol === 'string' && SYMBOL.test(row.symbol.toUpperCase()) && ['EQUITY', 'ETF'].includes(row.quoteType))
    .map(row => ({ symbol: row.symbol.toUpperCase(), name: text(row.longname) || text(row.shortname), exchange: text(row.exchDisp, 40), type: row.quoteType, sector: text(row.sector, 60), industry: text(row.industry, 80) }));
  const stories = !news ? [] : (Array.isArray(payload.news) ? payload.news : []).slice(0, 12)
    .filter(row => typeof row?.link === 'string' && /^https:\/\/[^\s]+$/.test(row.link) && text(row.title))
    .map(row => ({ title: text(row.title, 220), publisher: text(row.publisher, 80), url: row.link, publishedAt: stamp(row.providerPublishTime), tickers: Array.isArray(row.relatedTickers) ? row.relatedTickers.filter(t => typeof t === 'string').slice(0, 6) : [] }));
  return { quotes, news: stories };
}

// ---------- Yahoo public fundamentals (non-SEC issuers: KRX, TWSE, TSE …) ----------

const FUNDAMENTAL_FIELDS = {
  TotalRevenue: 'revenue', GrossProfit: 'grossProfit', OperatingIncome: 'operatingIncome', NetIncomeCommonStockholders: 'netIncome',
  DilutedEPS: 'eps', OperatingCashFlow: 'operatingCashFlow', CapitalExpenditure: 'capex', FreeCashFlow: 'freeCashFlow',
  StockholdersEquity: 'equity', CashAndCashEquivalents: 'cash', TotalDebt: 'debt', OrdinarySharesNumber: 'shares', DilutedAverageShares: 'dilutedShares',
  MarketCap: 'marketCap', PeRatio: 'pe', ForwardPeRatio: 'forwardPe', PbRatio: 'pb', PsRatio: 'ps', EnterpriseValue: 'ev',
  // Some non-US issuers only carry these variants; they fill gaps, never override.
  OperatingRevenue: 'revenueAlt', BasicEPS: 'epsBasic', BasicAverageShares: 'sharesBasic',
};
const FALLBACKS = [['revenue', 'revenueAlt'], ['eps', 'epsBasic'], ['dilutedShares', 'sharesBasic']];
const MONEY_FIELDS = new Set(['revenue', 'revenueAlt', 'operatingIncome', 'netIncome', 'grossProfit', 'operatingCashFlow']);
const ANNUAL_TYPES = ['TotalRevenue', 'OperatingRevenue', 'GrossProfit', 'OperatingIncome', 'NetIncomeCommonStockholders', 'DilutedEPS', 'BasicEPS', 'OperatingCashFlow', 'CapitalExpenditure', 'FreeCashFlow', 'StockholdersEquity', 'CashAndCashEquivalents', 'TotalDebt', 'OrdinarySharesNumber', 'DilutedAverageShares', 'BasicAverageShares'];
const QUARTER_TYPES = ['TotalRevenue', 'OperatingRevenue', 'GrossProfit', 'OperatingIncome', 'NetIncomeCommonStockholders', 'DilutedEPS', 'BasicEPS', 'OperatingCashFlow', 'CapitalExpenditure', 'FreeCashFlow', 'DilutedAverageShares', 'BasicAverageShares'];
const TRAILING_TYPES = ['MarketCap', 'PeRatio', 'ForwardPeRatio', 'PbRatio', 'PsRatio', 'EnterpriseValue'];

export function fundamentalsRequest(symbol, nowSeconds) {
  const clean = String(symbol || '').trim().toUpperCase();
  if (!SYMBOL.test(clean) || clean.startsWith('^') || clean.endsWith('=X')) throw new Error('INVALID_SYMBOL');
  const types = [...ANNUAL_TYPES.map(t => 'annual' + t), ...QUARTER_TYPES.map(t => 'quarterly' + t), ...TRAILING_TYPES.map(t => 'trailing' + t)].join(',');
  const end = Math.floor(nowSeconds / 86400) * 86400 + 86400; // day-aligned so the edge cache can share it
  return { symbol: clean, url: `https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(clean)}?symbol=${encodeURIComponent(clean)}&type=${types}&period1=1420070400&period2=${end}` };
}

export function parseFundamentals(payload, symbol) {
  const rows = payload?.timeseries?.result;
  if (!Array.isArray(rows) || payload?.timeseries?.error) throw new Error('INVALID_FUNDAMENTALS');
  const books = { annual: new Map(), quarterly: new Map() }, valuation = {};
  let currency = null;
  for (const row of rows.slice(0, 80)) {
    const type = Array.isArray(row?.meta?.type) ? row.meta.type[0] : null;
    const owner = Array.isArray(row?.meta?.symbol) ? String(row.meta.symbol[0] || '').toUpperCase() : symbol;
    const match = typeof type === 'string' ? /^(annual|quarterly|trailing)([A-Za-z]+)$/.exec(type) : null;
    if (!match || owner !== symbol || !FUNDAMENTAL_FIELDS[match[2]]) continue;
    const field = FUNDAMENTAL_FIELDS[match[2]];
    for (const point of (Array.isArray(row[type]) ? row[type] : []).slice(0, 80)) {
      let value = point?.reportedValue?.raw; const date = point?.asOfDate;
      if (!finite(value) || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      if (field === 'capex') value = Math.abs(value); // reported as a cash outflow (negative)
      if (match[1] === 'trailing') { if (!valuation[field] || date > valuation[field].asOf) valuation[field] = { value, asOf: date }; continue; }
      if (MONEY_FIELDS.has(field) && /^[A-Z]{3}$/.test(point.currencyCode || '')) currency = currency || point.currencyCode;
      const book = books[match[1]], entry = book.get(date) || { end: date };
      entry[field] = value; book.set(date, entry);
    }
  }
  const shape = map => [...map.values()].sort((a, b) => a.end.localeCompare(b.end)).map(raw => {
    const row = { ...raw };
    for (const [main, alt] of FALLBACKS) { if (!finite(row[main]) && finite(row[alt])) row[main] = row[alt]; delete row[alt]; }
    const margin = key => finite(row[key]) && finite(row.revenue) && row.revenue > 0 ? row[key] / row.revenue * 100 : null;
    const freeCashFlow = finite(row.freeCashFlow) ? row.freeCashFlow : finite(row.operatingCashFlow) && finite(row.capex) ? row.operatingCashFlow - row.capex : null;
    return { ...row, freeCashFlow, grossMargin: margin('grossProfit'), operatingMargin: margin('operatingIncome'), netMargin: margin('netIncome'), derived: [] };
  });
  const annual = shape(books.annual).slice(-12), quarters = shape(books.quarterly).slice(-12);
  if (!annual.length && !quarters.length && !Object.keys(valuation).length) throw new Error('EMPTY_FUNDAMENTALS');
  return { annual, quarters, valuation, currency };
}

// ---------- SEC financial series ----------

export const CONCEPTS = {
  revenue: [['us-gaap', 'RevenueFromContractWithCustomerExcludingAssessedTax'], ['us-gaap', 'Revenues'], ['us-gaap', 'SalesRevenueNet'], ['ifrs-full', 'Revenue']],
  netIncome: [['us-gaap', 'NetIncomeLoss'], ['ifrs-full', 'ProfitLossAttributableToOwnersOfParent'], ['ifrs-full', 'ProfitLoss']],
  operatingIncome: [['us-gaap', 'OperatingIncomeLoss'], ['ifrs-full', 'ProfitLossFromOperatingActivities']],
  grossProfit: [['us-gaap', 'GrossProfit'], ['ifrs-full', 'GrossProfit']],
  eps: [['us-gaap', 'EarningsPerShareDiluted'], ['ifrs-full', 'DilutedEarningsLossPerShare']],
  operatingCashFlow: [['us-gaap', 'NetCashProvidedByUsedInOperatingActivities'], ['ifrs-full', 'CashFlowsFromUsedInOperatingActivities']],
  capex: [['us-gaap', 'PaymentsToAcquirePropertyPlantAndEquipment'], ['ifrs-full', 'PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities']],
  dilutedShares: [['us-gaap', 'WeightedAverageNumberOfDilutedSharesOutstanding'], ['ifrs-full', 'AdjustedWeightedAverageShares']],
};
// Share counts are averages, not flows: a fourth quarter is never derived by subtraction.
const NO_DERIVE = new Set(['eps', 'dilutedShares']);
export const INSTANTS = {
  equity: [['us-gaap', 'StockholdersEquity'], ['ifrs-full', 'EquityAttributableToOwnersOfParent']],
  cash: [['us-gaap', 'CashAndCashEquivalentsAtCarryingValue'], ['ifrs-full', 'CashAndCashEquivalents']],
};
const FORMS = /^(?:10-K|10-Q|20-F|40-F)(?:\/A)?$/;
const days = (start, end) => (Date.parse(end) - Date.parse(start)) / DAY;
const near = (a, b, tolerance = 6) => Math.abs(days(a, b)) <= tolerance;

// One concept → deduplicated duration facts (latest filing wins for restatements).
function pickUnit(units, kind) {
  if (kind === 'perShare') return Object.keys(units).find(name => /\/shares$/.test(name));
  if (kind === 'shares') return Object.keys(units).find(name => name === 'shares');
  return units.USD ? 'USD' : Object.keys(units).find(name => /^[A-Z]{3}$/.test(name));
}
export function conceptFacts(concept, kind = 'money') {
  const units = concept?.units && typeof concept.units === 'object' ? concept.units : {};
  const unitName = pickUnit(units, kind === true ? 'perShare' : kind);
  if (!unitName || !Array.isArray(units[unitName])) return { unit: null, facts: [] };
  const byPeriod = new Map();
  for (const fact of units[unitName].slice(0, 20000)) {
    if (!finite(fact?.val) || typeof fact.start !== 'string' || typeof fact.end !== 'string' || !FORMS.test(fact.form || '')) continue;
    const length = days(fact.start, fact.end);
    if (!(length > 0)) continue;
    const key = fact.start + '|' + fact.end, prior = byPeriod.get(key);
    if (!prior || String(fact.filed || '') > String(prior.filed || '')) byPeriod.set(key, { start: fact.start, end: fact.end, value: fact.val, filed: fact.filed || null, form: fact.form, length });
  }
  return { unit: unitName, facts: [...byPeriod.values()] };
}

// Balance-sheet style facts have only an end date. The latest period end (then latest filing) wins.
export function latestInstant(concept, kind = 'money') {
  const units = concept?.units && typeof concept.units === 'object' ? concept.units : {};
  const unitName = pickUnit(units, kind);
  if (!unitName || !Array.isArray(units[unitName])) return null;
  let best = null;
  for (const fact of units[unitName].slice(0, 20000)) {
    if (!finite(fact?.val) || typeof fact.end !== 'string' || fact.start || !FORMS.test(fact.form || '')) continue;
    if (!best || fact.end > best.end || (fact.end === best.end && String(fact.filed || '') > String(best.filed || ''))) best = { end: fact.end, value: fact.val, filed: fact.filed || null, form: fact.form, unit: unitName };
  }
  return best;
}

// Quarterly values, with Q4 = fiscal year − nine-month YTD (or − Q1..Q3) when
// only the annual figure is filed. Derived rows are flagged.
export function seriesFromFacts(facts, { derive = true } = {}) {
  const quarters = new Map(), annual = [];
  for (const fact of facts) {
    if (fact.length >= 80 && fact.length <= 100) quarters.set(fact.end, { ...fact, derived: false });
    else if (fact.length >= 350 && fact.length <= 380) annual.push(fact);
  }
  if (derive) for (const year of annual) {
    if ([...quarters.keys()].some(end => near(end, year.end))) continue;
    const ytd = facts.find(f => f.length >= 255 && f.length <= 290 && near(f.start, year.start) && days(f.end, year.end) >= 80 && days(f.end, year.end) <= 100);
    let value = null, start = null;
    if (ytd) { value = year.value - ytd.value; start = ytd.end; }
    else {
      const inside = [...quarters.values()].filter(q => Date.parse(q.start) >= Date.parse(year.start) - 6 * DAY && Date.parse(q.end) < Date.parse(year.end) - 30 * DAY);
      if (inside.length === 3) { value = year.value - inside.reduce((sum, q) => sum + q.value, 0); start = inside.map(q => q.end).sort().at(-1); }
    }
    if (value !== null && finite(value)) quarters.set(year.end, { start, end: year.end, value, filed: year.filed, form: year.form, derived: true });
  }
  const sortedQuarters = [...quarters.values()].sort((a, b) => a.end.localeCompare(b.end)).slice(-48);
  const years = annual.sort((a, b) => a.end.localeCompare(b.end)).filter((row, i, rows) => i === rows.length - 1 || !near(row.end, rows[i + 1].end, 20)).slice(-15);
  return { quarters: sortedQuarters, annual: years };
}

function mergeSeries(seriesList) {
  // Earlier concepts in CONCEPTS order win for the same period; later ones fill older gaps.
  const out = { quarters: new Map(), annual: new Map() };
  for (const series of seriesList) for (const kind of ['quarters', 'annual']) for (const row of series[kind]) {
    const clash = [...out[kind].keys()].find(end => near(end, row.end, 10));
    if (!clash) out[kind].set(row.end, row);
  }
  const sort = map => [...map.values()].sort((a, b) => a.end.localeCompare(b.end));
  return { quarters: sort(out.quarters).slice(-48), annual: sort(out.annual).slice(-15) };
}

export function assembleFinancials(conceptSeries) {
  // conceptSeries: { metric: { unit, quarters:[...], annual:[...], tag } }
  const rows = kind => {
    const ends = new Map();
    for (const [metric, series] of Object.entries(conceptSeries)) for (const row of series?.[kind] || []) {
      const anchor = [...ends.keys()].find(end => near(end, row.end, 10)) || row.end;
      const entry = ends.get(anchor) || { end: anchor, start: row.start, derived: [] };
      entry[metric] = row.value; if (row.derived) entry.derived.push(metric);
      ends.set(anchor, entry);
    }
    return [...ends.values()].sort((a, b) => a.end.localeCompare(b.end)).map(row => {
      const margin = key => finite(row[key]) && finite(row.revenue) && row.revenue > 0 ? row[key] / row.revenue * 100 : null;
      const fcf = finite(row.operatingCashFlow) && finite(row.capex) ? row.operatingCashFlow - row.capex : null;
      return { ...row, freeCashFlow: fcf, grossMargin: margin('grossProfit'), operatingMargin: margin('operatingIncome'), netMargin: margin('netIncome') };
    });
  };
  return { quarters: rows('quarters'), annual: rows('annual') };
}

async function readBounded(response, max) {
  if (!response.ok) { await response.body?.cancel(); throw Object.assign(new Error('UPSTREAM_' + response.status), { upstreamStatus: response.status }); }
  if (Number(response.headers.get('Content-Length')) > max) { await response.body?.cancel(); throw new Error('RESPONSE_TOO_LARGE'); }
  const reader = response.body?.getReader(); if (!reader) throw new Error('EMPTY_RESPONSE');
  const chunks = []; let size = 0;
  while (true) {
    const { done, value } = await reader.read(); if (done) break;
    size += value.length; if (size > max) { await reader.cancel(); throw new Error('RESPONSE_TOO_LARGE'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder().decode(bytes));
}

const json = (value, status = 200, maxAge = 0) => Response.json(value, { status, headers: {
  'Cache-Control': status === 200 && maxAge ? `public, max-age=${maxAge}` : 'no-store',
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
} });

export function createLensService({ fetcher = globalThis.fetch, clock = () => Date.now() } = {}) {
  const cache = new Map(), pending = new Map();
  const remember = (key, value, ttl) => {
    if (cache.size >= 64) cache.delete(cache.keys().next().value);
    cache.set(key, { value, expires: clock() + ttl });
  };
  const once = async (key, ttl, work) => {
    const hit = cache.get(key); if (hit && hit.expires > clock()) return hit.value;
    if (pending.has(key)) return pending.get(key);
    const job = (async () => { const value = await work(); remember(key, value, typeof ttl === 'function' ? ttl(value) : ttl); return value; })();
    pending.set(key, job);
    try { return await job; } finally { pending.delete(key); }
  };
  const yahoo = (url, max) => fetcher(url, {
    headers: { Accept: 'application/json', 'User-Agent': YAHOO_UA }, redirect: 'manual', signal: AbortSignal.timeout(10000),
    cf: { cacheTtlByStatus: { '200-299': 300, '300-599': 0 } },
  }).then(response => readBounded(response, max));

  async function assetJson(request, env, pathname, max = 3 * 1024 * 1024) {
    if (!env?.ASSETS?.fetch) return null;
    return once('asset:' + pathname, 600000, async () => {
      try {
        const target = new URL(request.url); target.pathname = pathname; target.search = ''; target.hash = '';
        return await readBounded(await env.ASSETS.fetch(new Request(target, { method: 'GET' })), max);
      } catch { return null; }
    });
  }

  async function snapshotCloses(request, env, symbol) {
    if (!TICKER.test(symbol) || symbol.includes('.')) return null;
    const snapshot = await assetJson(request, env, `/finance/snapshots/${symbol}.json`, 768 * 1024);
    const history = snapshot?.payload?.priceHistory;
    if (!Array.isArray(history?.points) || !history.points.length) return null;
    return {
      status: 'snapshot', symbol, currency: history.currency || 'USD', name: snapshot.payload.company?.name || null,
      closes: history.points.filter(p => positive(p.close) && typeof p.date === 'string').map(p => ({ time: p.date, close: p.close, volume: finite(p.volume) ? p.volume : null })),
      candles: [], quote: { price: history.quote?.price ?? history.points.at(-1).close, marketTime: history.quote?.marketTime || history.asOf || null },
      source: { provider: 'Yahoo Finance (BANDAL 수집 스냅샷)', url: `https://finance.yahoo.com/quote/${symbol}/history/`, basis: '수집 당시 일별 종가만 보관 · 시가/고가/저가 없음', retrievedAt: snapshot.collectedAt || history.retrievedAt || null, asOf: history.asOf || null },
      reason: '실시간 공개 시세를 읽지 못해 이전에 수집한 종가 기록을 보여드려요. 캔들(시가·고가·저가)은 만들지 않았어요.',
    };
  }

  async function candles(request, env, symbol, params) {
    let spec;
    try { spec = chartRequest(symbol, params.get('range') || '5y', params.get('interval') || undefined); }
    catch (error) { return json({ error: '종목코드나 기간을 확인해 주세요.', code: error.message }, 422); }
    const retrievedAt = new Date(clock()).toISOString();
    const value = await once('chart:' + spec.url, v => v.status === 'available' ? 300000 : 60000, async () => {
      try { return parseCandles(await yahoo(spec.url, MAX_CHART_BYTES), spec.symbol, { range: spec.range, interval: spec.interval, retrievedAt }); }
      catch (error) { return { status: 'unavailable', symbol: spec.symbol, code: String(error.message || 'UNAVAILABLE').slice(0, 40), retrievedAt }; }
    });
    if (value.status === 'available' || value.status === 'partial') return json(value, 200, 120);
    const fallback = await snapshotCloses(request, env, spec.symbol);
    if (fallback) return json({ ...fallback, liveCode: value.code }, 200, 60);
    return json({ status: 'unavailable', symbol: spec.symbol, candles: [], code: value.code, retrievedAt,
      reason: '공개 시세를 지금 읽을 수 없어요. 접근 제한을 우회하지 않았어요. 잠시 뒤 다시 시도해 주세요.',
      source: { provider: 'Yahoo Finance', url: `https://finance.yahoo.com/quote/${encodeURIComponent(spec.symbol)}/history/` } }, 200);
  }

  async function search(params, withNews) {
    const q = String(params.get('q') || '').trim();
    if (!q || q.length > 60 || /[\u0000-\u001f]/.test(q)) return json({ error: '검색어를 60자 이내로 입력해 주세요.' }, 422);
    const url = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=${withNews ? 0 : 8}&newsCount=${withNews ? 10 : 0}&enableFuzzyQuery=false&lang=en-US&region=US`;
    const value = await once('search:' + url, v => v.status === 'available' ? 600000 : 60000, async () => {
      try { return { status: 'available', ...parseSearch(await yahoo(url, MAX_SEARCH_BYTES), { news: withNews }), retrievedAt: new Date(clock()).toISOString() }; }
      catch (error) { return { status: 'unavailable', quotes: [], news: [], code: String(error.message || '').slice(0, 40) }; }
    });
    return json({ ...value, query: q, source: { provider: 'Yahoo Finance 검색' } }, 200, value.status === 'available' ? 300 : 0);
  }

  const analystService = createAnalystService({ fetcher, clock });
  async function analysts(request, env, symbol) {
    if (!TICKER.test(symbol) || symbol.includes('.')) return json({ status: 'unsupported', symbol, reason: '애널리스트 집계는 지금 미국 상장 종목만 연결돼 있어요. 아래 리포트 링크에서 확인해 주세요.' }, 200, 3600);
    const live = await once('analyst:' + symbol, v => v.status === 'available' ? 900000 : 120000, async () => {
      try { return await analystService(symbol); } catch { return { status: 'unavailable' }; }
    });
    if (live?.status === 'available' && live.consensus) return json({ ...live, dataMode: 'live' }, 200, 600);
    const bundled = await loadAnalystResearch(request, env, symbol, { clock }).catch(() => null);
    if (bundled?.status === 'available') return json({ ...bundled, dataMode: 'bundled' }, 200, 600);
    const pack = (await assetJson(request, env, `/finance/snapshots/${symbol}.json`, 768 * 1024))?.payload?.analystResearch;
    if (pack) { try { return json({ ...validateAnalystResearch(pack, symbol, clock()), dataMode: 'snapshot', stale: true }, 200, 600); } catch { /* fall through */ } }
    return json({ status: 'unavailable', symbol, reason: '애널리스트 집계를 지금 읽을 수 없어요. 리포트 링크에서 직접 확인해 주세요.' }, 200);
  }

  async function fundamentals(symbol) {
    let spec;
    try { spec = fundamentalsRequest(symbol, clock() / 1000); }
    catch { return json({ error: '종목코드를 확인해 주세요.' }, 422); }
    const retrievedAt = new Date(clock()).toISOString();
    const value = await once('fund:' + spec.symbol, v => v.status === 'available' ? 6 * 3600000 : 300000, async () => {
      try {
        const parsed = parseFundamentals(await yahoo(spec.url, MAX_SEARCH_BYTES * 4), spec.symbol);
        return { status: 'available', symbol: spec.symbol, ...parsed, retrievedAt,
          source: { provider: 'Yahoo Finance 재무 시계열', url: `https://finance.yahoo.com/quote/${encodeURIComponent(spec.symbol)}/financials/`, basis: '제공자 정규화 재무(연간·분기) · 기업 원문 공시와 다를 수 있음', retrievedAt } };
      } catch (error) { return { status: 'unavailable', symbol: spec.symbol, code: String(error.message || 'UNAVAILABLE').slice(0, 40), retrievedAt }; }
    });
    if (value.status === 'available') return json(value, 200, 3600);
    return json({ ...value, reason: '공개 재무 시계열을 지금 읽을 수 없어요. 값을 추정해서 채우지 않았어요.' }, 200);
  }

  async function secConcept(env, cik, taxonomy, tag) {
    const ua = String(env?.SEC_USER_AGENT || '').trim();
    if (!/^[^\r\n]{8,200}$/.test(ua) || !ua.includes('@')) return { failed: 'SEC_USER_AGENT_NOT_CONFIGURED' };
    const url = `https://data.sec.gov/api/xbrl/companyconcept/CIK${cik}/${taxonomy}/${tag}.json`;
    return once('sec:' + url, 6 * 3600000, async () => {
      try {
        const response = await fetcher(url, { headers: { 'User-Agent': ua, Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(12000), cf: { cacheTtlByStatus: { '200-299': 21600, '404': 3600, '300-599': 0 } } });
        if (response.status === 404) { await response.body?.cancel(); return null; }
        const value = await readBounded(response, MAX_CONCEPT_BYTES);
        return String(value?.cik ?? '').replace(/^0+/, '') === String(Number(cik)) ? value : null;
      } catch (error) { return { failed: String(error.message || 'SEC_UNAVAILABLE').slice(0, 40) }; }
    });
  }

  async function cikFor(request, env, ticker) {
    const catalog = await assetJson(request, env, '/finance/snapshots/catalog.json', 4 * 1024 * 1024);
    const row = Array.isArray(catalog?.companies) ? catalog.companies.find(c => c.ticker === ticker) : null;
    return row && /^\d{1,10}$/.test(String(row.cik)) ? { cik: String(row.cik).padStart(10, '0'), name: row.name } : null;
  }

  async function financials(request, env, symbol) {
    if (!TICKER.test(symbol) || symbol.includes('.')) return json({ status: 'unsupported', symbol, reason: 'SEC 재무 시계열은 미국 SEC 공시 기업만 지원해요.' }, 200, 3600);
    const identity = await cikFor(request, env, symbol);
    if (!identity) return json({ status: 'unsupported', symbol, reason: 'SEC 기업 목록에 없는 종목이에요.' }, 200, 3600);
    const retrievedAt = new Date(clock()).toISOString();
    const value = await once('fin:' + symbol, v => v.status === 'available' ? 6 * 3600000 : 300000, async () => {
      const out = {}, tags = {}, failures = [];
      // Metrics run side by side (at most seven SEC reads in flight, under SEC's 10/s guidance);
      // each metric tries its tags in order. Revenue tags changed over the years, so up to three merge.
      await Promise.all(Object.entries(CONCEPTS).map(async ([metric, candidates]) => {
        const series = [], limit = metric === 'revenue' ? 3 : 1;
        for (const [taxonomy, tag] of candidates) {
          if (series.length >= limit) break;
          const concept = await secConcept(env, identity.cik, taxonomy, tag);
          if (concept?.failed) { failures.push(concept.failed); if (/USER_AGENT|_403|_429/.test(concept.failed)) break; continue; }
          if (!concept) continue;
          const { unit, facts } = conceptFacts(concept, metric === 'eps' ? 'perShare' : metric === 'dilutedShares' ? 'shares' : 'money');
          if (!facts.length) continue;
          series.push({ unit, tag: `${taxonomy}:${tag}`, ...seriesFromFacts(facts, { derive: !NO_DERIVE.has(metric) }) });
        }
        if (series.length) { out[metric] = { unit: series[0].unit, ...mergeSeries(series) }; tags[metric] = series.map(s => s.tag); }
      }));
      if (!out.revenue && !out.netIncome) return { status: 'unavailable', code: failures[0] || 'NO_SEC_SERIES' };
      // Balance-sheet instants run after the flow reads so SEC never sees a burst above its guidance.
      const balance = {};
      for (const [key, candidates] of Object.entries(INSTANTS)) for (const [taxonomy, tag] of candidates) {
        const concept = await secConcept(env, identity.cik, taxonomy, tag);
        const latest = concept && !concept.failed ? latestInstant(concept) : null;
        if (latest) { balance[key] = latest; break; }
      }
      const { quarters, annual } = assembleFinancials(out);
      return {
        status: 'available', symbol, name: identity.name, currency: out.revenue?.unit || out.netIncome?.unit || null,
        quarters, annual, balance, tags, retrievedAt,
        source: { provider: 'SEC EDGAR companyconcept', url: `https://www.sec.gov/edgar/browse/?CIK=${Number(identity.cik)}`, basis: '10-K·10-Q 원문 XBRL · 같은 기간 최신 제출본 우선 · 4분기는 연간−3분기 누적 차감(표시됨)', retrievedAt },
      };
    });
    if (value.status === 'available') return json(value, 200, 3600);
    // Fallback: the bundled verified snapshot's four-to-eight quarter history.
    const snapshot = await assetJson(request, env, `/finance/snapshots/${symbol}.json`, 768 * 1024);
    const q = snapshot?.payload?.quarterlyHistory?.quarters, a = snapshot?.payload?.annualHistory;
    if (Array.isArray(q) && q.length) {
      const quarters = q.map(row => ({ end: row.end, start: row.start, revenue: row.financials?.revenue ?? null, netIncome: row.financials?.netIncome ?? null, operatingIncome: row.financials?.operatingIncome ?? null, grossProfit: row.financials?.grossProfit ?? null, eps: row.financials?.dilutedEPS ?? null, operatingCashFlow: row.financials?.operatingCashFlow ?? null, capex: row.financials?.capex ?? null, derived: [] }));
      const annual = Array.isArray(a) ? a.map(row => ({ end: row.end, start: row.start, revenue: row.revenue ?? null, netIncome: row.netIncome ?? null, operatingIncome: row.operatingIncome ?? null, derived: [] })) : [];
      const withMargins = rows => rows.map(row => ({ ...row, freeCashFlow: finite(row.operatingCashFlow) && finite(row.capex) ? row.operatingCashFlow - row.capex : null,
        grossMargin: finite(row.grossProfit) && row.revenue > 0 ? row.grossProfit / row.revenue * 100 : null,
        operatingMargin: finite(row.operatingIncome) && row.revenue > 0 ? row.operatingIncome / row.revenue * 100 : null,
        netMargin: finite(row.netIncome) && row.revenue > 0 ? row.netIncome / row.revenue * 100 : null }));
      return json({ status: 'snapshot', symbol, name: identity.name, currency: 'USD', quarters: withMargins(quarters), annual: withMargins(annual), liveCode: value.code,
        source: { provider: 'SEC EDGAR (BANDAL 수집 스냅샷)', basis: '수집 당시 분기·연간 공시', retrievedAt: snapshot.collectedAt || null },
        reason: 'SEC 원문을 지금 읽지 못해 이전에 수집한 공시 기록을 보여드려요.' }, 200, 300);
    }
    return json({ status: 'unavailable', symbol, code: value.code, reason: 'SEC 공시 재무를 지금 읽을 수 없어요. 값을 추정해서 채우지 않았어요.' }, 200);
  }

  return async function handle(request, env, path) {
    if (!['GET', 'HEAD'].includes(request.method)) return json({ error: '읽기 전용 자료예요.' }, 405);
    const url = new URL(request.url), parts = path.split('/');
    if (parts[0] !== 'lens') return null;
    const decode = value => { try { return decodeURIComponent(value || '').trim().toUpperCase(); } catch { return ''; } };
    if (parts.length === 3 && parts[1] === 'candles') return candles(request, env, decode(parts[2]), url.searchParams);
    if (parts.length === 3 && parts[1] === 'financials') return financials(request, env, decode(parts[2]));
    if (parts.length === 3 && parts[1] === 'fundamentals') return fundamentals(decode(parts[2]));
    if (parts.length === 3 && parts[1] === 'analysts') return analysts(request, env, decode(parts[2]));
    if (parts.length === 2 && parts[1] === 'search') return search(url.searchParams, false);
    if (parts.length === 2 && parts[1] === 'news') return search(url.searchParams, true);
    if (parts.length === 2 && parts[1] === 'health') return json({ ok: true, secConfigured: /@/.test(String(env?.SEC_USER_AGENT || '')), at: new Date(clock()).toISOString() });
    return json({ error: '자료 경로를 확인해 주세요.' }, 404);
  };
}

const service = createLensService();
export const handleLensRequest = (request, env, path) => service(request, env, path);
