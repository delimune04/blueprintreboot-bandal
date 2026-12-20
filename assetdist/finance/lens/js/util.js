// 반달 렌즈 — 공용 도구 (DOM, 숫자 표기, 모션, 저장)

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

// Safe element builder: strings always become text nodes (never HTML).
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = value;
    // CSS variables (--hue, --key …) only take effect through setProperty; plain assignment drops them silently
    else if (key === 'style' && typeof value === 'object') for (const [k, v] of Object.entries(value)) { if (k.startsWith('--')) el.style.setProperty(k, v); else el.style[k] = v; }
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  append(el, children);
  return el;
}
export function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}
export function svg(tag, attrs = {}, ...children) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs || {})) if (value !== null && value !== undefined) el.setAttribute(key, String(value));
  for (const child of children.flat(Infinity)) if (child) el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  return el;
}
export const clear = el => { while (el.firstChild) el.firstChild.remove(); return el; };

// ---------- numbers ----------
export const finite = v => typeof v === 'number' && Number.isFinite(v);
const CURRENCY_WORD = { KRW: '원', USD: '달러', TWD: '대만달러', JPY: '엔', CNY: '위안', HKD: '홍콩달러', EUR: '유로', GBP: '파운드' };
const PRICE_PREFIX = { USD: '$', TWD: 'NT$', HKD: 'HK$', JPY: '¥', CNY: '¥', EUR: '€', GBP: '£' };
export const currencyWord = c => CURRENCY_WORD[c] || c || '';

export function num(value, digits = 0) {
  if (!finite(value)) return '—';
  return value.toLocaleString('ko-KR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
export function price(value, currency) {
  if (!finite(value)) return '—';
  if (currency === 'KRW') return `${num(value, value < 100 ? 2 : 0)}원`;
  if (currency === 'JPY') return `¥${num(value, value < 100 ? 2 : 0)}`;
  const prefix = PRICE_PREFIX[currency];
  const digits = value >= 1000 ? 2 : value >= 1 ? 2 : 4;
  return prefix ? `${prefix}${num(value, digits)}` : `${num(value, digits)} ${currency || ''}`.trim();
}
// 333600000000000 KRW → "333.6조 원", 416161000000 USD → "4,162억 달러"
export function big(value, currency, { digits } = {}) {
  if (!finite(value)) return '—';
  const sign = value < 0 ? '-' : '', abs = Math.abs(value), word = currencyWord(currency);
  const unit = (n, u, d) => `${sign}${num(n, d)}${u}${word ? ' ' + word : ''}`;
  if (abs >= 1e12) return unit(abs / 1e12, '조', digits ?? (abs >= 1e14 ? 1 : 2));
  if (abs >= 1e8) return unit(abs / 1e8, '억', digits ?? (abs >= 1e10 ? 0 : 1));
  if (abs >= 1e4) return unit(abs / 1e4, '만', digits ?? 0);
  return `${sign}${num(abs, 0)}${word ? ' ' + word : ''}`;
}
export function compactAxis(value) {
  const abs = Math.abs(value), sign = value < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}${num(abs / 1e12, abs >= 1e13 ? 0 : 1)}조`;
  if (abs >= 1e8) return `${sign}${num(abs / 1e8, 0)}억`;
  if (abs >= 1e4) return `${sign}${num(abs / 1e4, 0)}만`;
  return `${sign}${num(abs, abs < 10 ? 2 : 0)}`;
}
export function pct(value, digits = 1, { sign = false } = {}) {
  if (!finite(value)) return '—';
  const s = sign && value > 0 ? '+' : value < 0 ? '-' : '';
  return `${s}${num(Math.abs(value), digits)}%`;
}
export const ratio = (value, digits = 1) => finite(value) ? `${num(value, digits)}배` : '—';
export const signClass = v => !finite(v) || v === 0 ? 'flat' : v > 0 ? 'up' : 'down';
export function fmtDate(iso) {
  if (typeof iso !== 'string') return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); return m ? `${m[1]}.${m[2]}.${m[3]}` : iso;
}
export function fmtDateTime(iso) {
  const t = Date.parse(iso); if (!Number.isFinite(t)) return '—';
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(t) + ' (한국)';
}
export function quarterLabel(end) {
  const m = /^(\d{4})-(\d{2})/.exec(end || ''); if (!m) return end;
  return `${m[1].slice(2)}.${m[2]}`;
}

// ---------- motion ----------
const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
export function motionOK() {
  if (reduced.matches) return false;
  return !document.documentElement.classList.contains('motion-paused');
}
export function setMotion(on) {
  document.documentElement.classList.toggle('motion-paused', !on);
  store.set('bandal:motion', on ? 'on' : 'paused', true);
  window.dispatchEvent(new CustomEvent('lens:motion', { detail: on }));
}
export function tween(from, to, duration, onStep, ease = t => 1 - Math.pow(1 - t, 3)) {
  if (!motionOK() || duration <= 0) { onStep(to, 1); return Promise.resolve(); }
  return new Promise(resolve => {
    const start = performance.now();
    const frame = now => {
      const t = Math.min(1, (now - start) / duration), v = from + (to - from) * ease(t);
      onStep(v, t); t < 1 ? requestAnimationFrame(frame) : resolve();
    };
    requestAnimationFrame(frame);
  });
}
// Count-up for a number that just arrived (the change is the information).
export function countUp(el, value, format, duration = 900) {
  if (!finite(value)) { el.textContent = format(value); return; }
  const from = finite(Number(el.dataset.value)) ? Number(el.dataset.value) : value * 0.86;
  el.dataset.value = String(value);
  tween(from, value, duration, v => { el.textContent = format(v); });
}
export function revealOnce(el, cb, rootMargin = '0px 0px -12% 0px') {
  if (!('IntersectionObserver' in window)) { cb(); return; }
  const io = new IntersectionObserver(entries => {
    if (entries.some(e => e.isIntersecting)) { io.disconnect(); cb(); }
  }, { rootMargin });
  io.observe(el);
}

// ---------- storage (light per-viewer conveniences only) ----------
export const store = {
  get(key, fallback = null, raw = false) {
    try { const v = localStorage.getItem(key); if (v === null) return fallback; return raw ? v : JSON.parse(v); } catch { return fallback; }
  },
  set(key, value, raw = false) { try { localStorage.setItem(key, raw ? value : JSON.stringify(value)); } catch { /* private mode */ } },
};

export function debounce(fn, wait) { let t; return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), wait); }; }
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const median = list => { const a = list.filter(finite).sort((x, y) => x - y); if (!a.length) return null; const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

export function toast(message) {
  const el = document.getElementById('toast'); if (!el) return;
  el.textContent = message; el.classList.add('show');
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 2600);
}

// Small "i" disclosure used for metric explanations (click/focus, keyboard reachable).
export function infoTip(title, body) {
  const wrap = h('span', { class: 'tip' });
  const id = 'tip-' + Math.random().toString(36).slice(2, 8);
  const btn = h('button', { type: 'button', class: 'tip-btn', 'aria-expanded': 'false', 'aria-controls': id, 'aria-label': `${title} 설명` }, 'i');
  const pop = h('span', { class: 'tip-pop', id, role: 'note', hidden: true }, h('strong', {}, title), h('span', {}, body));
  btn.addEventListener('click', e => { e.stopPropagation(); const open = pop.hidden; closeTips(); pop.hidden = !open; btn.setAttribute('aria-expanded', String(open)); });
  wrap.append(btn, pop); return wrap;
}
export function closeTips() { $$('.tip-pop').forEach(p => { p.hidden = true; }); $$('.tip-btn').forEach(b => b.setAttribute('aria-expanded', 'false')); }
if (typeof document !== 'undefined') { // guarded so the math modules also load in Node tests
  document.addEventListener('click', closeTips);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeTips(); });
}
