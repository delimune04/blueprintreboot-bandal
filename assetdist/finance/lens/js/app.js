// 반달 렌즈 — 기업을 입력하면 그 회사의 별자리와 투자 관점을 보여 주는 페이지
import { $, $$, h, clear, finite, price, pct, num, big, fmtDateTime, motionOK, setMotion, store, debounce, revealOnce, toast } from './util.js';
import { api } from './api.js';
import { buildModel } from './model.js';
import { avatar, sectionHead, emptyState } from './ui.js';
import { renderConstellation, renderDependencyTable, renderSimulator, openDrawer, closeDrawer, nameOf } from './chain.js';
import { renderCandles } from './candles.js';
import { createOverlay } from './overlay.js';
import { renderValuation } from './valuation.js';
import { renderPeers } from './peers.js';
import { renderAnalysts, renderNews } from './analysts.js';
import { renderOverview } from './overview.js';

const state = { nodes: new Map(), bySymbol: new Map(), profiles: {}, token: 0, live: [], current: null, demo: null, demoTimer: 0 };
const DEMO = ['AAPL', 'NVDA', '005930.KS', 'TSM'];
const SECTIONS = [['overview', '한눈에'], ['chart', '차트'], ['chain', '가치사슬'], ['overlay', '실적×주가'], ['value', '적정가'], ['peers', '경쟁사'], ['analysts', '애널리스트'], ['news', '소식']];
const MARKET = { KS: ['KR', '코스피'], KQ: ['KR', '코스닥'], TW: ['TW', '대만'], T: ['JP', '도쿄'], HK: ['HK', '홍콩'], SS: ['CN', '상하이'], SZ: ['CN', '선전'], L: ['GB', '런던'], DE: ['DE', '독일'], PA: ['FR', '파리'], AS: ['NL', '암스테르담'] };

const isUSListed = s => !!s && !s.includes('.') && !s.startsWith('^') && !s.includes('=');

// ---------- boot ----------
async function boot() {
  if (store.get('bandal:motion', null, true) === 'paused') document.documentElement.classList.add('motion-paused');
  requestAnimationFrame(() => document.documentElement.classList.add('ready')); // hero lines rise in
  const bar = $('#bar');
  const onScroll = () => {
    bar?.classList.toggle('scrolled', scrollY > 6);
    // back above the first card: the first tab is the current one again
    const first = document.getElementById('s-overview'), rail = document.getElementById('rail');
    if (state.current && first && rail && first.getBoundingClientRect().top > innerHeight * 0.55) {
      const a = rail.querySelector('a'); if (a && !a.hasAttribute('aria-current')) { rail.querySelectorAll('a').forEach(x => x.toggleAttribute('aria-current', x === a)); rail.scrollTo({ left: 0 }); moveRailInk(rail); }
    }
  };
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
  wireMotion(); wireDrawer();
  try {
    const [u, p] = await Promise.all([api.universe(), api.profiles()]);
    u.nodes.forEach(n => { state.nodes.set(n.id, n); if (n.symbol) state.bySymbol.set(n.symbol, n); });
    state.profiles = p.profiles; state.legend = p.legend;
  } catch { toast('기업 목록을 불러오지 못했어요. 새로고침해 주세요.'); }
  wireSearch(); renderQuick(); renderMemory(); startDemo();
  window.addEventListener('hashchange', route);
  route();
}

function route() {
  const m = /^#\/(.+)$/.exec(location.hash || '');
  if (m) { let s; try { s = decodeURIComponent(m[1]).toUpperCase(); } catch { s = ''; } if (s) return openCompany(s); }
  closeCompany();
}
export function go(symbol) { const target = `#/${encodeURIComponent(symbol)}`; if (location.hash === target) route(); else location.hash = target; }

// ---------- motion ----------
function wireMotion() {
  const btn = $('#motion-btn');
  const sync = () => { const paused = !motionOK(); btn.setAttribute('aria-pressed', String(paused)); btn.lastChild.textContent = paused ? '모션 켜기' : '모션 끄기'; };
  btn.addEventListener('click', () => { setMotion(!motionOK()); sync(); restartDemo(); });
  sync();
}

// ---------- search ----------
function localMatches(q) {
  const needle = q.trim().toLowerCase(); if (!needle) return [];
  const score = n => {
    const hay = [n.symbol, n.id, n.ko, n.en, ...(n.aliases || [])].filter(Boolean).map(s => s.toLowerCase());
    if (hay.some(s => s === needle)) return 3; if (hay.some(s => s.startsWith(needle))) return 2; if (hay.some(s => s.includes(needle))) return 1; return 0;
  };
  return [...state.nodes.values()].filter(n => n.symbol && n.kind === 'company').map(n => [n, score(n) + (n.curated ? 0.5 : 0)]).filter(([, s]) => s >= 1).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([n]) => ({ symbol: n.symbol, name: n.ko, sub: `${n.en} · ${n.symbol}`, node: n }));
}
function wireSearch() {
  const form = $('#search'), input = $('#q'), list = $('#suggest');
  let items = [], active = -1, seq = 0;
  const render = () => {
    clear(list);
    if (!items.length) { list.hidden = true; input.setAttribute('aria-expanded', 'false'); return; }
    items.forEach((it, i) => {
      const node = it.node || state.bySymbol.get(it.symbol) || { id: it.symbol, ko: it.name, en: it.name, kind: 'company', hue: '#8A86A0' };
      const li = h('li', { role: 'option', id: `opt-${i}`, 'aria-selected': String(i === active), class: i === active ? 'active' : '' },
        avatar(node, 30), h('span', { class: 'opt-main' }, h('b', {}, it.name || it.symbol), h('small', {}, it.sub || it.symbol)),
        state.profiles[node.id] ? h('span', { class: 'opt-badge' }, '별자리') : null);
      li.addEventListener('mousedown', e => { e.preventDefault(); choose(it); });
      list.append(li);
    });
    list.hidden = false; input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-activedescendant', active >= 0 ? `opt-${active}` : '');
  };
  const choose = it => { seq++; items = []; render(); input.value = ''; input.blur(); go(it.symbol); };
  const remote = debounce(async q => {
    if (input.value.trim() !== q) return; // a choice was made while this search waited
    const my = ++seq;
    const [yahoo, sec] = await Promise.all([api.search(q), /^[\x00-\x7F]+$/.test(q) ? api.secSearch(q) : Promise.resolve(null)]);
    if (my !== seq || input.value.trim() !== q || document.activeElement !== input) return;
    const seen = new Set(items.map(i => i.symbol));
    const add = (symbol, name, sub) => { if (!symbol || seen.has(symbol)) return; seen.add(symbol); items.push({ symbol, name, sub }); };
    (yahoo?.quotes || []).forEach(r => add(r.symbol, state.bySymbol.get(r.symbol)?.ko || r.name, `${r.name || ''} · ${r.symbol}${r.exchange ? ' · ' + r.exchange : ''}`));
    (sec?.results || []).slice(0, 6).forEach(r => add(r.ticker, r.name, `${r.ticker} · 미국 SEC 공시 기업`));
    items = items.slice(0, 10); render();
  }, 240);
  input.addEventListener('input', () => {
    const q = input.value.trim(); active = -1; items = localMatches(q); render();
    if (q.length >= 1) remote(q); else seq++;
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); active = (active + 1) % items.length; render(); }
    else if (e.key === 'ArrowUp' && items.length) { e.preventDefault(); active = (active - 1 + items.length) % items.length; render(); }
    else if (e.key === 'Escape') { items = []; render(); }
  });
  input.addEventListener('blur', () => setTimeout(() => { items = []; render(); }, 120));
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (active >= 0 && items[active]) return choose(items[active]);
    if (items[0] && localMatches(input.value)[0]?.symbol === items[0].symbol) return choose(items[0]);
    let raw = input.value.trim().toUpperCase();
    if (/^\d{6}$/.test(raw)) raw += '.KS';
    if (!/^\^?[A-Z0-9][A-Z0-9.\-]{0,15}$/.test(raw)) { if (items[0]) return choose(items[0]); toast('회사 이름이나 종목코드를 다시 확인해 주세요.'); return; }
    choose({ symbol: raw });
  });
  document.addEventListener('keydown', e => { if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); input.focus(); window.scrollTo({ top: 0, behavior: motionOK() ? 'smooth' : 'auto' }); } });
}

function chipFor(node, extra = {}) {
  const b = h('button', { type: 'button', class: 'chip', ...extra }, avatar(node, 22), h('span', {}, nameOf(node)));
  b.addEventListener('click', () => go(node.symbol));
  return b;
}
function renderQuick() {
  const host = $('#quick'); clear(host);
  const curated = [...state.nodes.values()].filter(n => n.curated);
  host.append(h('p', { class: 'quick-label' }, '별자리가 정리된 기업'), h('div', { class: 'chips-row' }, curated.map(n => chipFor(n))));
}
function renderMemory() {
  const host = $('#memory'); clear(host);
  const recent = store.get('lens:recent', []).filter(r => r?.symbol).slice(0, 6), watch = store.get('lens:watch', []).filter(r => r?.symbol);
  const nodeOf = r => state.bySymbol.get(r.symbol) || { id: r.symbol, symbol: r.symbol, ko: r.name || r.symbol, en: r.name, kind: 'company', hue: '#8A86A0' };
  if (watch.length) host.append(h('p', { class: 'quick-label' }, '관심 기업'), h('div', { class: 'chips-row' }, watch.map(r => chipFor(nodeOf(r)))));
  if (recent.length) host.append(h('p', { class: 'quick-label' }, '최근 본 기업'), h('div', { class: 'chips-row' }, recent.map(r => chipFor(nodeOf(r)))));
}
function remember(node) {
  const entry = { symbol: node.symbol, name: nameOf(node) };
  store.set('lens:recent', [entry, ...store.get('lens:recent', []).filter(r => r?.symbol !== node.symbol)].slice(0, 8));
}

// ---------- hero demo: a constellation drawing itself ----------
function startDemo() {
  const host = $('#demo'), cap = $('#demo-cap'), dots = $('#demo-dots');
  state.demoIndex = 0;
  state.showDemo = k => {
    const i = (k + DEMO.length) % DEMO.length;
    const node = state.nodes.get(DEMO[i]), profile = state.profiles[DEMO[i]];
    if (!node || !profile) return;
    state.demoIndex = i;
    state.demo?.destroy();
    state.demo = renderConstellation(host, { focal: node, profile, nodes: state.nodes, mini: true });
    clear(cap).append(h('b', {}, `${nameOf(node)}의 별자리`), h('span', {}, `공급사 ${profile.up.length} · 고객 ${profile.down.length}`), h('button', { type: 'button', class: 'link-btn', onclick: () => go(node.symbol) }, '자세히 보기'));
    $$('button', dots).forEach((d, j) => d.setAttribute('aria-pressed', String(j === i)));
  };
  clear(dots).append(...DEMO.map((id, j) => h('button', { type: 'button', 'aria-label': `${nameOf(state.nodes.get(id))} 별자리 보기`, onclick: () => { state.showDemo(j); restartDemo(); } })));
  state.showDemo(0); restartDemo();
}
function restartDemo() {
  clearInterval(state.demoTimer);
  if (!motionOK() || !state.showDemo) return;
  state.demoTimer = setInterval(() => {
    if (!document.body.classList.contains('has-company') && !document.hidden) state.showDemo(state.demoIndex + 1);
  }, 7600);
}

// ---------- drawer ----------
function wireDrawer() {
  const drawer = $('#drawer');
  let opener = null;
  drawer.addEventListener('click', e => { if (e.target.closest('[data-close]')) { closeDrawer(); opener?.focus?.(); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !drawer.hidden) { closeDrawer(); opener?.focus?.(); } });
  document.addEventListener('focusin', e => { if (drawer.hidden && !drawer.contains(e.target)) opener = e.target; });
}
function selectNode(edge, node, side) {
  const cur = state.current; if (!cur) return;
  openDrawer({ edge, node, side, focal: cur.node,
    onAnalyze: n => { closeDrawer(); go(n.symbol); },
    onOverlay: n => { closeDrawer(); state.overlay?.add(n); $('#s-overlay')?.scrollIntoView({ behavior: motionOK() ? 'smooth' : 'auto', block: 'start' }); } });
}

// ---------- company ----------
function resolveNode(symbol) {
  const known = state.bySymbol.get(symbol) || state.nodes.get(symbol);
  if (known) return known;
  const suffix = symbol.split('.')[1];
  const [market, exchange] = MARKET[suffix] || ['US', '미국'];
  return { id: symbol, symbol, ko: symbol, en: symbol, market, exchange, kind: 'company', hue: '#8A86A0' };
}
function teardown() {
  state.live.forEach(x => { try { x?.destroy?.(); } catch { /* */ } });
  state.live = []; state.overlay = null;
}
function closeCompany() {
  state.token++; teardown();
  document.body.classList.remove('has-company'); $('#company').hidden = true;
  document.title = '반달 렌즈 · 기업 분석 | Bandal Finance';
  renderMemory(); restartDemo();
}
function section(id, title, desc, extra) {
  const el = $(`#s-${id}`); clear(el);
  el.append(sectionHead(`s-${id}`, title, desc, extra));
  const body = h('div', { class: 'sec-body' }, h('div', { class: 'loading-block' }, h('span', { class: 'loading-line' }), h('span', { class: 'loading-line short' })));
  el.append(body); return body;
}

async function openCompany(symbol) {
  const token = ++state.token;
  teardown(); clearInterval(state.demoTimer);
  const list = $('#suggest'); if (list) { list.hidden = true; clear(list); $('#q')?.setAttribute('aria-expanded', 'false'); }
  const node = resolveNode(symbol), profile = state.profiles[node.id] || null;
  state.current = { node, profile };
  document.body.classList.add('has-company'); $('#company').hidden = false;
  document.title = `${nameOf(node)} 기업 분석 · 반달 렌즈`;
  renderRail();
  renderHead(node, null, null);
  const bodies = {
    overview: section('overview', '한눈에 보기', '무슨 회사인지, 지금 숫자가 어떤지 먼저 봐요.'),
    chart: section('chart', '주가 차트', '캔들 하나가 하루(또는 한 주·한 달)예요. 빨간색은 오른 날, 파란색은 내린 날이에요.'),
    chain: section('chain', '가치사슬 별자리', '이 회사가 누구에게서 사고 누구에게 파는지, 서로의 매출이 얼마나 기대는지 보여요.'),
    overlay: section('overlay', '실적과 주가 겹쳐보기', '실적이 늘 때 주가도 따라갔는지 같은 시간축에서 비교해요.'),
    value: section('value', '내재가치 판독기', '가정을 바꿔 가며 지금 주가가 비싼지 싼지 가늠해 봐요.'),
    peers: section('peers', '경쟁사와 비교', '비슷한 일을 하는 회사들과 성적과 가격을 나란히 놓아요.'),
    analysts: section('analysts', '애널리스트 목표주가', '증권사들이 보는 목표주가와 의견, 리포트를 바로 열 수 있는 링크예요.'),
    news: section('news', '최근 소식', '이 회사에 관한 최신 기사예요.'),
  };
  window.scrollTo({ top: 0, behavior: 'auto' });
  remember(node);

  // 1) prices first: the header and chart appear quickly
  const chart = await api.candles(node.symbol, '5y');
  if (token !== state.token) return;
  if (chart?.name && !state.bySymbol.has(node.symbol)) { node.ko = chart.name; node.en = chart.name; document.title = `${chart.name} 기업 분석 · 반달 렌즈`; }
  if (chart?.exchange && !node.exchange) node.exchange = chart.exchange;
  renderHead(node, chart, null);
  state.live.push(renderCandles(clear(bodies.chart), { symbol: node.symbol, name: nameOf(node), chart, currency: chart?.currency || 'USD' }));

  // chain does not depend on prices
  renderChain(bodies.chain, node, profile);

  // 2) fundamentals → model → everything that needs numbers
  const [sec, yf] = await Promise.all([isUSListed(node.symbol) ? api.financials(node.symbol) : null, api.fundamentals(node.symbol)]);
  if (token !== state.token) return;
  const model = await modelFrom({ node, profile, chart, sec, yf });
  if (token !== state.token) return;
  state.current.model = model;
  renderHead(node, chart, model);
  renderOverview(clear(bodies.overview), { node, profile, model });
  state.overlay = createOverlay(clear(bodies.overlay), { loader: n => loadModel(n), initial: { symbol: node.symbol, node, model } });
  state.live.push(state.overlay);
  renderValuation(clear(bodies.value), model);

  // 3) the rest loads when it scrolls into view
  revealOnce($('#s-peers'), async () => {
    const peers = (profile?.peers || []).map(id => state.nodes.get(id)).filter(n => n?.symbol);
    const res = await renderPeers(clear(bodies.peers), { focal: node, focalModel: model, peers, loadLight: n => loadModel(n, { light: true }), onPick: n => go(n.symbol) });
    if (token !== state.token) return;
    state.live.push(res);
    if (!finite(model.perMedian5y) && finite(res?.peerPer)) renderValuation(clear(bodies.value), model, { peerPer: res.peerPer });
  }, '0px 0px 30% 0px');
  revealOnce($('#s-analysts'), async () => {
    const data = isUSListed(node.symbol) ? await api.analysts(node.symbol) : { status: 'unsupported', reason: '국내·해외(미국 외) 종목은 목표주가 집계가 아직 연결되지 않았어요. 오른쪽 링크에서 증권사 리포트를 바로 볼 수 있어요.' };
    if (token !== state.token) return;
    renderAnalysts(clear(bodies.analysts), { node, model, data, profile });
  }, '0px 0px 30% 0px');
  revealOnce($('#s-news'), async () => {
    const data = await api.news(node.market === 'KR' ? node.symbol.replace(/\.(KS|KQ)$/, '') + ' ' + (node.en || '') : node.en && node.en !== node.symbol ? node.en : node.symbol);
    if (token !== state.token) return;
    renderNews(clear(bodies.news), { node, data });
  }, '0px 0px 30% 0px');
}

async function modelFrom({ node, profile, chart, sec, yf }) {
  const fin = (sec?.status === 'available' && sec.currency) || (yf?.status === 'available' && yf.currency) || profile?.fallback?.currency || null;
  const quoteCur = chart?.currency || null;
  let fxRate = 1;
  if (fin && quoteCur && fin !== quoteCur) fxRate = await api.fx(fin, quoteCur);
  return buildModel({ node, profile, chart, sec, yf, fxRate });
}
async function loadModel(node, { light = false } = {}) {
  const profile = state.profiles[node.id] || null;
  const [chart, sec, yf] = await Promise.all([api.candles(node.symbol, light ? '2y' : '5y'), !light && isUSListed(node.symbol) ? api.financials(node.symbol) : null, api.fundamentals(node.symbol)]);
  return modelFrom({ node, profile, chart, sec, yf });
}

function renderHead(node, chart, model) {
  const host = $('#co-head'); clear(host);
  const watch = store.get('lens:watch', []);
  const watched = watch.some(w => w?.symbol === node.symbol);
  const q = chart?.quote || {};
  const p = model?.price ?? q.price ?? (chart?.closes?.at?.(-1)?.close ?? null);
  const chg = model?.changePct ?? q.changePercent ?? null, chgAbs = model?.change ?? q.change ?? null;
  const cur = chart?.currency || model?.currency || '';
  const live = chart?.status === 'available' || chart?.status === 'partial';
  const starBtn = h('button', { type: 'button', class: 'pill-btn', 'aria-pressed': String(watched) }, watched ? '★ 관심 기업' : '☆ 관심 추가');
  starBtn.addEventListener('click', () => {
    const list = store.get('lens:watch', []).filter(w => w?.symbol);
    const on = list.some(w => w.symbol === node.symbol);
    store.set('lens:watch', on ? list.filter(w => w.symbol !== node.symbol) : [{ symbol: node.symbol, name: nameOf(node) }, ...list].slice(0, 20));
    toast(on ? '관심 기업에서 뺐어요' : '관심 기업에 넣었어요. 첫 화면에서 바로 열 수 있어요');
    renderHead(node, chart, model);
  });
  const shareBtn = h('button', { type: 'button', class: 'pill-btn' }, '링크 복사');
  shareBtn.addEventListener('click', async () => { try { await navigator.clipboard.writeText(location.href); toast('이 기업 분석 링크를 복사했어요'); } catch { toast('주소창의 링크를 복사해 주세요'); } });
  host.append(
    h('div', { class: 'co-id' }, avatar(node, 52), h('div', {},
      h('h2', { class: 'co-name' }, nameOf(node), node.en && node.en !== nameOf(node) ? h('span', { class: 'co-en' }, node.en) : null),
      h('p', { class: 'co-meta' }, [node.symbol, node.exchange || chart?.exchange, node.sector].filter(Boolean).join(' · ')))),
    h('div', { class: 'co-quote' },
      h('p', { class: 'co-price' }, p === null ? (chart ? '—' : h('span', { class: 'loading-line inline' })) : price(p, cur)),
      finite(chg) ? h('p', { class: `co-chg ${chg >= 0 ? 'up-text' : 'down-text'}` }, `${chg >= 0 ? '▲' : '▼'} ${pct(chg, 2, { sign: true })}${finite(chgAbs) ? ` (${chgAbs >= 0 ? '+' : '-'}${price(Math.abs(chgAbs), cur)})` : ''}`) : null,
      h('p', { class: 'co-time' }, chart ? (live ? `${fmtDateTime(q.marketTime)} 기준${finite(q.delayMinutes) && q.delayMinutes > 0 ? ` · ${q.delayMinutes}분 지연` : ' · 지연 시세'}` : chart.status === 'snapshot' ? '실시간 연결 실패 · 수집 종가' : '시세 연결 실패') : '시세를 불러오는 중…'),
      model && finite(model.marketCap) ? h('p', { class: 'co-cap' }, `시가총액 ${big(model.marketCap, cur)}`) : null),
    h('div', { class: 'co-actions' }, starBtn, shareBtn));
}

function renderRail() {
  const rail = $('#rail'); clear(rail);
  SECTIONS.forEach(([id, label]) => rail.append(h('a', { href: `#s-${id}`, 'data-id': id, onclick: e => { e.preventDefault(); $(`#s-${id}`).scrollIntoView({ behavior: motionOK() ? 'smooth' : 'auto', block: 'start' }); } }, label)));
  if (state.railIO) state.railIO.disconnect();
  state.railIO = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) {
      const id = e.target.id.replace('s-', '');
      $$('a', rail).forEach(a => a.toggleAttribute('aria-current', a.dataset.id === id));
      // scroll only the tab strip: scrollIntoView() would also touch the window and cancel the reader's smooth scroll
      const link = $(`a[data-id="${id}"]`, rail);
      if (link && rail.scrollWidth > rail.clientWidth) rail.scrollTo({ left: link.offsetLeft - (rail.clientWidth - link.offsetWidth) / 2, behavior: motionOK() ? 'smooth' : 'auto' });
      moveRailInk(rail);
    }
  }, { rootMargin: '-45% 0px -50% 0px' });
  SECTIONS.forEach(([id]) => state.railIO.observe($(`#s-${id}`)));
  const first = $('a', rail); first?.setAttribute('aria-current', '');
  requestAnimationFrame(() => moveRailInk(rail));
  if (!state.railResize) { state.railResize = true; addEventListener('resize', () => moveRailInk($('#rail'))); }
  revealPanels();
}

// the dark pill behind the current tab slides to it
function moveRailInk(rail) {
  const link = rail && $('a[aria-current]', rail); if (!link || !link.offsetWidth) return;
  rail.style.setProperty('--ix', `${link.offsetLeft}px`); rail.style.setProperty('--iw', `${link.offsetWidth}px`);
  if (!rail.classList.contains('ready')) requestAnimationFrame(() => rail.classList.add('ready'));
}

// analysis cards rise into place once as they enter the screen (on phones this is what you see while scrolling)
function revealPanels() {
  const panels = $$('#company .panel');
  if (state.revealIO) state.revealIO.disconnect();
  if (!motionOK() || !('IntersectionObserver' in window)) { panels.forEach(p => p.classList.add('reveal', 'in')); return; }
  state.revealIO = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); state.revealIO.unobserve(e.target); }
  }, { threshold: 0.06, rootMargin: '0px 0px -4% 0px' });
  panels.forEach(p => {
    p.classList.remove('in'); p.classList.add('reveal');
    const r = p.getBoundingClientRect();
    if (r.top < innerHeight && r.bottom > 0) p.classList.add('in'); else state.revealIO.observe(p);
  });
}

function renderChain(body, node, profile) {
  clear(body);
  if (!profile) {
    const curated = [...state.nodes.values()].filter(n => n.curated);
    body.append(emptyState('이 기업의 가치사슬은 아직 정리되지 않았어요', '공급사·고객 비중은 공시와 보도를 하나씩 확인해서 넣고 있어요. 지금은 아래 기업의 별자리를 볼 수 있어요.', h('div', { class: 'chips-row' }, curated.map(n => chipFor(n)))));
    return;
  }
  const legend = h('ul', { class: 'chain-legend' },
    h('li', {}, h('i', { class: 'lg-line thick' }), '선이 굵을수록 매출 의존도가 커요'),
    h('li', {}, h('i', { class: 'lg-line up' }), '공급사'), h('li', {}, h('i', { class: 'lg-line down' }), '고객'),
    h('li', {}, h('i', { class: 'lg-line dashed' }), '보도·추정'), h('li', {}, h('i', { class: 'lg-line dotted' }), '비중 비공개'),
    h('li', {}, h('i', { class: 'lg-spark' }), '빛 알갱이 = 돈의 흐름(받는 쪽으로)'));
  const stage = h('div', { class: 'chain-host' });
  const table = h('div', { class: 'dep-table' }), sim = h('div', { class: 'sim glass-inner' });
  body.append(legend, stage,
    h('div', { class: 'chain-below' },
      h('div', {}, h('h3', { class: 'sub-h' }, '누가 누구에게 얼마나 기대나'), h('p', { class: 'note' }, state.legend?.share || ''), table),
      h('div', {}, h('h3', { class: 'sub-h' }, '주문이 줄면?'), h('p', { class: 'note' }, '한 거래처가 주문을 줄였을 때 파는 쪽 매출이 얼마나 줄어드는지 단순 계산해요.'), sim)));
  const c = renderConstellation(stage, { focal: node, profile, nodes: state.nodes, onSelect: selectNode });
  state.live.push(c);
  renderDependencyTable(table, { focal: node, profile, nodes: state.nodes, onSelect: selectNode });
  renderSimulator(sim, { focal: node, profile, nodes: state.nodes });
}

boot();
