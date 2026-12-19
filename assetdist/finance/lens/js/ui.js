// 반달 렌즈 — 여러 섹션이 같이 쓰는 작은 조각들
import { h, svg } from './util.js';

export function monogram(node) {
  if (!node) return '?';
  if (node.kind === 'group') return { CONSUMERS: '소비', ADVERTISERS: '광고', ENTERPRISE: '기업', SELLERS: '판매' }[node.id] || '묶음';
  if (node.kind === 'anonymous') return '?';
  if (node.market === 'KR') return /^[A-Z]{2}/.test(node.ko) ? node.ko.slice(0, 2) : node.ko.slice(0, 2);
  const words = String(node.en || node.ko || node.id).replace(/\(.*?\)/g, '').trim().split(/\s+/);
  if (/^[A-Z0-9]{2,4}$/.test(words[0])) return words[0].slice(0, 4);
  return (words[0][0] + (words[1]?.[0] || words[0][1] || '')).toUpperCase();
}

export function avatar(node, size = 40) {
  const mono = monogram(node);
  const el = h('span', { class: `avatar kind-${node?.kind || 'company'}`, style: { '--hue': node?.hue || '#a9b9ff', width: size + 'px', height: size + 'px', fontSize: Math.round(size * (mono.length > 2 ? 0.27 : 0.36)) + 'px' }, 'aria-hidden': 'true' });
  if (node?.logo) {
    const img = h('img', { src: node.logo, alt: '', width: size, height: size, loading: 'lazy', decoding: 'async' });
    img.addEventListener('error', () => { img.remove(); el.textContent = mono; });
    el.append(img);
  } else el.textContent = mono;
  return el;
}

const KIND_TONE = { '공시': 'solid', '공시·익명': 'solid', '보도': 'reported', '추정': 'estimate', '관계만': 'faint' };
export function kindBadge(kind) {
  return h('span', { class: `kind kind-${KIND_TONE[kind] || 'faint'}`, title: kindHelp(kind) }, kind || '관계만');
}
export function kindHelp(kind) {
  return { '공시': '회사 공시가 상대와 숫자를 함께 밝힌 값', '공시·익명': '공시가 숫자만 밝히고 상대 이름은 숨긴 값', '보도': '언론·데이터 회사의 보도나 추정', '추정': '공개 숫자로 반달이 계산한 근사치', '관계만': '거래 관계만 확인되고 비중은 비공개' }[kind] || '';
}
export function relianceDots(level) {
  if (!level) return h('span', { class: 'dots none' }, '—');
  const wrap = h('span', { class: 'dots', 'aria-label': `의존도 ${['', '낮음', '중간', '높음'][level]}` });
  for (let i = 1; i <= 3; i++) wrap.append(h('i', { class: i <= level ? 'on' : '' }));
  wrap.append(h('em', {}, ['', '낮음', '중간', '높음'][level]));
  return wrap;
}
export function sourceLinks(sources = []) {
  if (!sources?.length) return null;
  return h('span', { class: 'sources' }, sources.map(s => h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.label)));
}
export function sectionHead(id, title, desc, extra) {
  return h('div', { class: 'sec-head' },
    h('div', {}, h('h2', { id: `${id}-title` }, title), desc ? h('p', { class: 'sec-desc' }, desc) : null),
    extra || null);
}
export function note(text) { return h('p', { class: 'note' }, text); }
export function emptyState(title, body, action) {
  return h('div', { class: 'empty' }, h('strong', {}, title), body ? h('p', {}, body) : null, action || null);
}
export function moonGlyph(size = 22) {
  return svg('svg', { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true' },
    svg('path', { d: 'M12 2a10 10 0 0 1 0 20z', fill: 'currentColor' }),
    svg('circle', { cx: 12, cy: 12, r: 9.25, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, opacity: 0.45 }));
}
