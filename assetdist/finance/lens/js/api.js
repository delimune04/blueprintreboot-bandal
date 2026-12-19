// 반달 렌즈 — 데이터 접근. 모든 요청은 같은 사이트(/finance/...)로만 가요.
const BASE = '/finance/api/lens';
const cache = new Map();

async function getJSON(url, { timeout = 20000, ttl = 300000 } = {}) {
  const hit = cache.get(url);
  if (hit && hit.expires > Date.now()) return hit.promise;
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeout);
  const promise = fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal, credentials: 'same-origin' })
    .then(async r => { if (!r.ok) throw Object.assign(new Error('HTTP_' + r.status), { status: r.status }); return r.json(); })
    .finally(() => clearTimeout(timer));
  cache.set(url, { promise, expires: Date.now() + ttl });
  promise.catch(() => cache.delete(url));
  return promise;
}
const enc = s => encodeURIComponent(s);
const settle = p => p.then(v => v, e => ({ status: 'unavailable', error: String(e?.message || e) }));

export const api = {
  universe: () => getJSON('/finance/lens/data/universe.json', { ttl: 36e5 }),
  profiles: () => getJSON('/finance/lens/data/profiles.json', { ttl: 36e5 }),
  candles: (symbol, range = '5y', interval) => settle(getJSON(`${BASE}/candles/${enc(symbol)}?range=${range}${interval ? `&interval=${interval}` : ''}`, { ttl: 120000 })),
  financials: symbol => settle(getJSON(`${BASE}/financials/${enc(symbol)}`, { timeout: 30000, ttl: 6e5 })),
  fundamentals: symbol => settle(getJSON(`${BASE}/fundamentals/${enc(symbol)}`, { ttl: 6e5 })),
  analysts: symbol => settle(getJSON(`${BASE}/analysts/${enc(symbol)}`, { timeout: 25000, ttl: 6e5 })),
  news: q => settle(getJSON(`${BASE}/news?q=${enc(q)}`, { ttl: 6e5 })),
  search: q => settle(getJSON(`${BASE}/search?q=${enc(q)}`, { ttl: 6e5 })),
  secSearch: q => settle(getJSON(`/finance/api/companies/search?q=${enc(q)}`, { ttl: 6e5 })),
  // Units of `from` currency per 1 `to`? No: returns how many `to` one `from` buys (TWD→USD ≈ 0.031).
  async fx(from, to) {
    if (!from || !to || from === to) return 1;
    const data = await this.candles(`${from}${to}=X`, '1mo');
    const last = data?.candles?.at?.(-1)?.close ?? data?.quote?.price;
    return Number.isFinite(last) && last > 0 ? last : null;
  },
};
