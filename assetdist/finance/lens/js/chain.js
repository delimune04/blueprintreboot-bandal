// 반달 렌즈 — 가치사슬 별자리
// 위: 공급사(이 회사가 사는 곳) · 가운데: 이 회사 · 아래: 고객(이 회사에 돈을 내는 곳)
// 선 굵기 = 판매하는 쪽 매출 중 상대 비중. 빛 알갱이 = 돈의 흐름(항상 아래→위로 올라가요).
import { h, svg, clear, finite, motionOK, pct, num, price, $ } from './util.js';
import { avatar, monogram, kindBadge, relianceDots, sourceLinks, kindHelp } from './ui.js';
import { api } from './api.js';

const SIDE_HEX = { up: '#8A7EC1', down: '#D9775F' };
const SPARK_HEX = { up: '#5E5397', down: '#B65B45' }; // 돈이 흐르는 알갱이: 선보다 한 단계 진하게
const DASH = { '공시': null, '공시·익명': null, '보도': '7 5', '추정': '7 5', '관계만': '2 6' };
export const nameOf = n => n ? (n.ko || n.en || n.id) : '?';

export function relationSentence(edge, focal, partner, side) {
  const seller = side === 'up' ? partner : focal, buyer = side === 'up' ? focal : partner;
  if (edge.share !== null && edge.share !== undefined) return `${nameOf(seller)} 매출의 ${edge.shareText}가 ${nameOf(buyer)}에서 나와요`;
  return `${nameOf(buyer)}이(가) ${nameOf(seller)}에서 사는 것: ${edge.role} · 비중 ${edge.shareText}`;
}

function orderCenterOut(list) {
  const out = []; list.forEach((item, i) => (i % 2 ? out.push(item) : out.unshift(item)));
  return out;
}
const strokeFor = share => finite(share) ? 1.6 + Math.min(100, share) / 100 * 11 : 1.2;

let constellationSeq = 0;
export function renderConstellation(host, { focal, profile, nodes, mini = false, onSelect } = {}) {
  clear(host);
  host.classList.add('constellation');
  const byId = id => nodes.get(id) || { id, ko: id, kind: 'company' };
  const edges = [
    ...(profile?.up || []).map(e => ({ ...e, side: 'up' })),
    ...(profile?.down || []).map(e => ({ ...e, side: 'down' })),
  ];
  const tip = mini ? null : h('div', { class: 'chain-tip', role: 'status', 'aria-live': 'polite', hidden: true });
  const stage = h('div', { class: 'chain-stage' });
  if (!mini) host.append(h('p', { class: 'chain-band up' }, '위: 이 회사가 돈을 내는 공급사'));
  host.append(stage);
  if (!mini) host.append(h('p', { class: 'chain-band down' }, '아래: 이 회사에 돈을 내는 고객'));
  if (tip) host.append(tip);

  let state = { particles: [], raf: 0, visible: true, built: false, svgEl: null };
  const uid = `cst${++constellationSeq}`, ref = name => `url(#${uid}-${name})`;
  const W0 = () => Math.max(300, Math.round(stage.clientWidth || host.clientWidth || 900));

  function build() {
    cancelAnimationFrame(state.raf); state.pendingPlay = null;
    clear(stage);
    const W = W0(), narrow = W < 620;
    const perRow = mini ? (narrow ? 4 : 6) : W < 430 ? 3 : narrow ? 4 : Math.min(8, Math.max(4, Math.floor(W / 128)));
    const ups = edges.filter(e => e.side === 'up').sort((a, b) => (b.share ?? -1) - (a.share ?? -1));
    const downs = edges.filter(e => e.side === 'down').sort((a, b) => (b.share ?? -1) - (a.share ?? -1));
    const rowsUp = Math.max(1, Math.ceil(ups.length / perRow)), rowsDown = Math.max(1, Math.ceil(downs.length / perRow));
    const rowGap = mini ? 70 : narrow ? 100 : 112, top = mini ? 34 : narrow ? 44 : 62, focalGap = mini ? 118 : narrow ? 150 : 176;
    const upY = i => top + i * rowGap;
    const midY = top + (rowsUp - 1) * rowGap + focalGap;
    const downY = i => midY + focalGap + i * rowGap;
    const H = downY(rowsDown - 1) + (mini ? 44 : narrow ? 46 : 66);
    const cx = W / 2, R = mini ? 9 : narrow ? 17 : 21, RF = mini ? 24 : narrow ? 36 : 46;

    const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: `chain-svg${narrow ? ' compact' : ''}`, role: mini ? 'img' : 'group', 'aria-label': `${nameOf(focal)} 가치사슬 별자리. 공급사 ${ups.length}곳, 고객 ${downs.length}곳` });
    const defs = svg('defs', {},
      svg('radialGradient', { id: `${uid}-moonFill`, cx: '38%', cy: '34%', r: '75%' }, svg('stop', { offset: '0', 'stop-color': '#8A7EC1' }), svg('stop', { offset: '1', 'stop-color': '#6C5FA6' })),
      svg('radialGradient', { id: `${uid}-moonHalo` }, svg('stop', { offset: '0', 'stop-color': '#BDB3E0', 'stop-opacity': '.7' }), svg('stop', { offset: '1', 'stop-color': '#BDB3E0', 'stop-opacity': '0' })),
      svg('filter', { id: `${uid}-glow`, x: '-50%', y: '-50%', width: '200%', height: '200%' }, svg('feGaussianBlur', { stdDeviation: mini ? 2 : 3.2 })),
      svg('clipPath', { id: `${uid}-nodeClip` }, svg('circle', { r: R - 2 })),
      svg('clipPath', { id: `${uid}-focalClip` }, svg('circle', { r: RF - 12 })));
    root.append(defs);

    const linkLayer = svg('g', { class: 'links' }), glowLayer = svg('g', { class: 'glows', filter: ref('glow') });
    const pillLayer = svg('g', { class: 'pills' }), particleLayer = svg('g', { class: 'particles' }), nodeLayer = svg('g', { class: 'nodes' });
    root.append(glowLayer, linkLayer, particleLayer, pillLayer, nodeLayer);

    const placed = [];
    const place = (list, side) => {
      const rows = side === 'up' ? rowsUp : rowsDown;
      for (let r = 0; r < rows; r++) {
        const rowItems = orderCenterOut(list.slice(r * perRow, (r + 1) * perRow));
        const rowIndex = side === 'up' ? rows - 1 - r : r; // most important row sits next to the focal star
        const y = side === 'up' ? upY(rowIndex) : downY(rowIndex);
        const margin = narrow ? 34 : 64, span = W - margin * 2;
        // every row shares one slot grid, so neighbours in a row never get closer than one slot;
        // farther rows shift by half a slot so their links pass between the nearer stars
        const n = rowItems.length, slot = rows > 1 ? span / perRow : span / n;
        const reach = (n - 1) / 2 * slot;
        let shift = r === 0 || rows === 1 ? 0 : (r % 2 ? 1 : -1) * slot / 2;
        if (reach + Math.abs(shift) > span / 2 + 2) shift = Math.sign(shift) * slot / 4;
        if (reach + Math.abs(shift) > span / 2 + 2) shift = 0;
        rowItems.forEach((edge, k) => {
          const x = cx - reach + k * slot + shift;
          placed.push({ edge, side, x: Math.round(x), y, node: byId(edge.id) });
        });
      }
    };
    place(ups, 'up'); place(downs, 'down');

    const items = [];
    placed.forEach((p, i) => {
      const { edge, side } = p;
      const midYc = (midY + p.y) / 2;
      const d = `M${cx},${midY} C${cx},${midYc} ${p.x},${midYc} ${p.x},${p.y}`;
      const width = strokeFor(edge.share), color = SIDE_HEX[side];
      const path = svg('path', { d, class: `link ${side}`, stroke: color, 'stroke-width': width, fill: 'none', 'stroke-linecap': 'round', 'data-id': edge.id });
      linkLayer.append(path);
      let glow = null;
      if (finite(edge.share) && edge.share >= 15) { glow = svg('path', { d, stroke: color, 'stroke-width': width + 4, fill: 'none', opacity: .16, class: 'glow-path' }); glowLayer.append(glow); }
      const len = path.getTotalLength();
      // share pill sits on the link right next to its own company (link midpoints bunch up near the focal star)
      let pill = null;
      if (!mini && finite(edge.share)) {
        const at = path.getPointAtLength(Math.max(len * 0.25, len - (R + (narrow ? 20 : 26))));
        pill = svg('g', { class: `pill ${side}`, transform: `translate(${at.x},${at.y})` });
        const label = svg('text', { class: 'pill-text', 'text-anchor': 'middle', dy: '0.35em' }, edge.shareText.replace(' (한국 전체)', ''));
        pill.append(svg('rect', { class: 'pill-bg', rx: 10, ry: 10, height: 20, y: -10 }), label);
        pillLayer.append(pill);
      }
      // node
      const node = p.node;
      const g = svg('g', { class: `node ${side} kind-${node.kind || 'company'}`, transform: `translate(${p.x},${p.y})`, tabindex: mini ? null : 0, role: mini ? null : 'button', 'aria-label': `${nameOf(node)}: ${relationSentence(edge, focal, node, side)}`, 'data-id': edge.id });
      g.append(svg('circle', { r: R + (mini ? 4 : 8), class: 'halo', fill: color }));
      g.append(svg('circle', { r: R, class: 'disc', stroke: color }));
      if (node.logo && !mini) {
        g.append(svg('circle', { r: R - 2, fill: '#fff' }));
        const img = svg('image', { href: node.logo, x: -(R - 2), y: -(R - 2), width: (R - 2) * 2, height: (R - 2) * 2, 'clip-path': ref('nodeClip'), preserveAspectRatio: 'xMidYMid slice' });
        g.append(img);
      } else {
        const mono = monogram(node);
        g.append(svg('text', { class: 'mono', 'text-anchor': 'middle', dy: '0.36em', 'font-size': mini ? 7 : mono.length > 2 ? 9.5 : 12 }, mini ? '' : mono));
      }
      const labelY = side === 'up' ? -(R + (mini ? 8 : 12)) : R + (mini ? 15 : 20);
      const name = nameOf(node);
      const shortName = narrow ? name.replace(/\s*\(.+\)$/, '') : name;
      g.append(svg('text', { class: 'node-name', 'text-anchor': 'middle', y: labelY }, shortName.length > 7 && narrow ? shortName.slice(0, 6) + '…' : shortName));
      if (!mini && !narrow && (side === 'up' ? rowsUp : rowsDown) === 1) {
        const role = edge.role.length > 15 ? edge.role.slice(0, 14) + '…' : edge.role;
        g.append(svg('text', { class: 'node-role', 'text-anchor': 'middle', y: side === 'up' ? labelY - 15 : labelY + 15 }, role));
      }
      nodeLayer.append(g);
      items.push({ ...p, path, glow, pill, g, len, color, width, delay: 120 + i * 70 });
    });

    // focal moon
    // the outer group carries the position; the inner one is what scales in (a CSS transform would replace translate())
    const fg = svg('g', { class: 'focal', transform: `translate(${cx},${midY})` });
    const fgi = svg('g', { class: 'focal-inner' });
    fgi.append(svg('circle', { r: RF * 1.9, fill: ref('moonHalo'), class: 'focal-halo' }));
    fgi.append(svg('circle', { r: RF, fill: ref('moonFill'), class: 'focal-disc' }));
    if (focal?.logo && !mini) {
      fgi.append(svg('circle', { r: RF - 10, fill: '#fff', opacity: .96 }));
      fgi.append(svg('image', { href: focal.logo, x: -(RF - 12), y: -(RF - 12), width: (RF - 12) * 2, height: (RF - 12) * 2, 'clip-path': ref('focalClip'), preserveAspectRatio: 'xMidYMid slice' }));
    } else fgi.append(svg('text', { class: 'focal-mono', 'text-anchor': 'middle', dy: '0.36em', 'font-size': mini ? 11 : monogram(focal).length > 2 ? 15 : 19 }, monogram(focal)));
    fg.append(fgi);
    nodeLayer.append(fg);
    const fname = svg('text', { class: 'focal-label', x: cx + RF + 14, y: midY, dy: '0.35em' }, nameOf(focal));
    nodeLayer.append(fname);

    stage.append(root);
    state.svgEl = root;

    // draw-in: the lines light up from the company outward, then the stars appear.
    // It waits until the constellation is on screen, so the reader actually sees it.
    const animate = motionOK() && !state.built;
    items.forEach(it => {
      const dash = DASH[it.edge.kind];
      if (animate) {
        it.path.style.strokeDasharray = `${it.len} ${it.len}`; it.path.style.strokeDashoffset = String(it.len);
        it.g.style.opacity = '0'; if (it.pill) it.pill.style.opacity = '0'; if (it.glow) it.glow.style.opacity = '0';
      } else if (dash) it.path.style.strokeDasharray = dash;
    });
    if (animate) {
      fg.style.opacity = '0'; fname.style.opacity = '0';
      const play = () => {
        if (!fg.isConnected) return;
        items.forEach(it => {
          const dash = DASH[it.edge.kind];
          it.path.style.transition = `stroke-dashoffset 900ms cubic-bezier(.2,.7,.2,1) ${it.delay}ms`;
          it.path.style.strokeDashoffset = '0';
          it.g.style.transition = `opacity 500ms ease ${it.delay + 650}ms, transform 500ms ease ${it.delay + 650}ms`; it.g.style.opacity = '1';
          if (it.pill) { it.pill.style.transition = `opacity 400ms ease ${it.delay + 900}ms`; it.pill.style.opacity = '1'; }
          if (it.glow) { it.glow.style.transition = `opacity 800ms ease ${it.delay + 700}ms`; it.glow.style.opacity = '.16'; }
          setTimeout(() => { it.path.style.transition = ''; it.path.style.strokeDasharray = dash || ''; it.path.style.strokeDashoffset = ''; }, it.delay + 1000);
        });
        fg.style.opacity = ''; fgi.classList.add('rise');
        fname.style.transition = 'opacity 600ms ease 500ms'; fname.style.opacity = '1';
        startParticles(900);
      };
      const r = host.getBoundingClientRect();
      if (r.top < innerHeight && r.bottom > 0) requestAnimationFrame(() => requestAnimationFrame(play));
      else state.pendingPlay = play;
    }
    state.built = true;
    if (!mini) items.forEach(it => { if (it.pill) { const t = it.pill.querySelector('text'), bg = it.pill.querySelector('rect'); const w = Math.max(34, t.getComputedTextLength() + 18); bg.setAttribute('width', w); bg.setAttribute('x', -w / 2); } });

    // particles: money flows toward whoever is paid (upward in this layout)
    state.particles = [];
    items.forEach(it => {
      const n = finite(it.edge.share) ? Math.max(1, Math.min(mini ? 3 : 7, Math.round(it.edge.share / 13))) : 1;
      for (let k = 0; k < n; k++) {
        const dot = svg('circle', { r: finite(it.edge.share) ? (mini ? 1.6 : 2.4) : 1.6, class: 'spark', fill: SPARK_HEX[it.side], opacity: finite(it.edge.share) ? .95 : .45 });
        particleLayer.append(dot);
        state.particles.push({ dot, it, t: k / n, speed: (mini ? 0.12 : 0.085) * (finite(it.edge.share) ? 1 : 0.6), dir: it.side === 'up' ? 1 : -1 });
      }
    });
    if (!animate) startParticles(0);

    if (!mini) wire(items, root, fg);
  }

  function startParticles(delay = 0) {
    cancelAnimationFrame(state.raf);
    const moving = motionOK();
    state.particles.forEach(p => { p.dot.style.display = moving ? '' : 'none'; });
    if (!moving) return;
    let lastT = performance.now() + delay;
    const frame = now => {
      state.raf = requestAnimationFrame(frame);
      if (!state.visible || now < lastT) return;
      const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
      for (const p of state.particles) {
        p.t += p.speed * dt * p.dir; if (p.t > 1) p.t -= 1; if (p.t < 0) p.t += 1;
        const pt = p.it.path.getPointAtLength(p.t * p.it.len);
        p.dot.setAttribute('cx', pt.x.toFixed(1)); p.dot.setAttribute('cy', pt.y.toFixed(1));
        const edgeFade = Math.min(1, Math.min(p.t, 1 - p.t) * 8);
        p.dot.setAttribute('fill-opacity', edgeFade.toFixed(2));
      }
    };
    state.raf = requestAnimationFrame(frame);
  }

  function wire(items, root, fg) {
    const setHot = id => {
      root.classList.toggle('dim', !!id);
      items.forEach(it => { const on = it.edge.id === id; it.path.classList.toggle('hot', on); it.g.classList.toggle('hot', on); it.pill?.classList.toggle('hot', on); });
      if (!id) { tip.hidden = true; return; }
      const it = items.find(x => x.edge.id === id);
      tip.textContent = relationSentence(it.edge, focal, it.node, it.side);
      tip.hidden = false;
      const box = host.getBoundingClientRect(), nb = it.g.getBoundingClientRect();
      tip.style.left = Math.min(box.width - 260, Math.max(8, nb.left - box.left - 110)) + 'px';
      tip.style.top = (nb.top - box.top + (it.side === 'up' ? nb.height + 10 : -46)) + 'px';
    };
    items.forEach(it => {
      const enter = () => setHot(it.edge.id), leave = () => setHot(null);
      const pick = () => onSelect?.(it.edge, it.node, it.side);
      for (const el of [it.g, it.path, it.pill].filter(Boolean)) { el.addEventListener('pointerenter', enter); el.addEventListener('pointerleave', leave); el.addEventListener('click', pick); }
      it.g.addEventListener('focus', enter); it.g.addEventListener('blur', leave);
      it.g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    });
  }

  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => {
    state.visible = es.some(e => e.isIntersecting);
    if (state.visible && state.pendingPlay) { const play = state.pendingPlay; state.pendingPlay = null; requestAnimationFrame(play); }
  }, { rootMargin: '0px 0px -15% 0px' }) : null;
  io?.observe(host);
  let lastW = 0;
  const ro = 'ResizeObserver' in window ? new ResizeObserver(() => { const w = W0(); if (Math.abs(w - lastW) > 24) { lastW = w; build(); } }) : null;
  const onMotion = () => startParticles();
  window.addEventListener('lens:motion', onMotion);
  lastW = W0(); build(); ro?.observe(stage);
  return {
    destroy() { cancelAnimationFrame(state.raf); io?.disconnect(); ro?.disconnect(); window.removeEventListener('lens:motion', onMotion); clear(host); },
    edges,
  };
}

// ---------- 의존도 표 (별자리의 표 보기) ----------
export function renderDependencyTable(host, { focal, profile, nodes, onSelect }) {
  clear(host);
  const rows = [
    ...(profile.up || []).map(e => ({ ...e, side: 'up' })),
    ...(profile.down || []).map(e => ({ ...e, side: 'down' })),
  ];
  const groups = [['up', '공급사', '공급사 매출 중 이 회사 몫'], ['down', '고객', '이 회사 매출 중 그 고객 몫']];
  for (const [side, title, metric] of groups) {
    const list = rows.filter(r => r.side === side).sort((a, b) => (b.share ?? -1) - (a.share ?? -1));
    if (!list.length) continue;
    const table = h('div', { class: `dep-group ${side}`, role: 'table', 'aria-label': `${title} 의존도` },
      h('div', { class: 'dep-row dep-headrow', role: 'row' },
        h('span', { role: 'columnheader' }, title), h('span', { role: 'columnheader' }, metric), h('span', { role: 'columnheader' }, '거꾸로 기대는 정도'), h('span', { role: 'columnheader' }, '근거')));
    for (const e of list) {
      const node = nodes.get(e.id) || { id: e.id, ko: e.id };
      const seller = side === 'up' ? node : focal, buyer = side === 'up' ? focal : node;
      const bar = h('span', { class: 'dep-bar' }, h('i', { style: { width: finite(e.share) ? `${Math.min(100, e.share)}%` : '0%' } }));
      const row = h('div', { class: 'dep-row', role: 'row', tabindex: 0 },
        h('span', { class: 'dep-who', role: 'cell' }, avatar(node, 34), h('span', {}, h('b', {}, nameOf(node)), h('small', {}, e.role))),
        h('span', { class: 'dep-share', role: 'cell' }, h('b', { class: finite(e.share) ? '' : 'muted' }, e.shareText), bar, h('small', {}, finite(e.share) ? `${nameOf(seller)} 매출 중 ${nameOf(buyer)}` : '공개된 비중 없음')),
        h('span', { class: 'dep-rel', role: 'cell' }, relianceDots(e.reliance?.level), e.reliance?.text ? h('small', {}, e.reliance.text) : null),
        h('span', { class: 'dep-src', role: 'cell' }, kindBadge(e.kind), e.period ? h('small', {}, e.period) : null));
      row.addEventListener('click', () => onSelect?.(e, node, side));
      row.addEventListener('keydown', ev => { if (ev.key === 'Enter') onSelect?.(e, node, side); });
      table.append(row);
    }
    host.append(table);
  }
}

// ---------- 주문이 줄면? (단순 계산) ----------
export function renderSimulator(host, { focal, profile, nodes }) {
  clear(host);
  const options = [
    ...(profile.up || []).filter(e => finite(e.share)).map(e => ({ ...e, side: 'up' })),
    ...(profile.down || []).filter(e => finite(e.share)).map(e => ({ ...e, side: 'down' })),
  ].sort((a, b) => b.share - a.share);
  if (!options.length) { host.append(h('p', { class: 'note' }, '비중이 공개된 관계가 없어 계산할 수 없어요.')); return; }
  const select = h('select', { class: 'sim-select', 'aria-label': '관계 고르기' }, options.map((e, i) => {
    const node = nodes.get(e.id) || { ko: e.id };
    return h('option', { value: String(i) }, `${e.side === 'up' ? '공급사' : '고객'} · ${nameOf(node)} (${e.shareText})`);
  }));
  const range = h('input', { type: 'range', min: 0, max: 100, step: 5, value: 30, class: 'sim-range', 'aria-label': '주문 감소율' });
  const out = h('div', { class: 'sim-out', 'aria-live': 'polite' });
  const fill = h('i', { class: 'sim-after' }), lost = h('i', { class: 'sim-lost' });
  const meter = h('div', { class: 'sim-meter', 'aria-hidden': 'true' }, fill, lost);
  const update = () => {
    const e = options[Number(select.value)], cut = Number(range.value);
    const node = nodes.get(e.id) || { ko: e.id };
    const seller = e.side === 'up' ? node : focal, buyer = e.side === 'up' ? focal : node;
    const drop = e.share * cut / 100;
    clear(out).append(
      h('p', { class: 'sim-q' }, `${nameOf(buyer)}이(가) ${nameOf(seller)}에서 사는 양을 `, h('b', {}, `${cut}%`), ' 줄이면'),
      h('p', { class: 'sim-a' }, `${nameOf(seller)} 매출은 약 `, h('b', { class: 'down-text' }, pct(drop, 1)), ' 줄어요'),
      h('p', { class: 'sim-basis' }, `${nameOf(seller)} 매출 중 ${nameOf(buyer)} 비중 ${e.shareText} × ${cut}%. 다른 고객이 빈자리를 채우지 않는다고 가정한 단순 계산이에요.`));
    fill.style.width = `${100 - drop}%`; lost.style.width = `${drop}%`;
  };
  select.addEventListener('change', update); range.addEventListener('input', update);
  host.append(h('div', { class: 'sim-controls' }, h('label', {}, h('span', {}, '관계'), select), h('label', {}, h('span', {}, '주문 감소'), range)), meter, out);
  update();
}

// ---------- 서랍: 별(기업)을 눌렀을 때 ----------
export function openDrawer({ edge, node, side, focal, onAnalyze, onOverlay }) {
  const drawer = $('#drawer'), body = $('#drawer-body');
  clear(body);
  const hasSymbol = !!node.symbol;
  body.append(
    h('div', { class: 'dr-head' }, avatar(node, 52), h('div', {},
      h('h3', { id: 'drawer-title' }, nameOf(node)),
      h('p', { class: 'dr-meta' }, [node.en, node.symbol, node.exchange].filter(Boolean).join(' · ')),
      node.sector ? h('p', { class: 'dr-sector' }, node.sector) : null)),
    edge ? h('div', { class: `dr-rel ${side}` },
      h('p', { class: 'dr-role' }, side === 'up' ? `${nameOf(focal)}에 공급: ` : `${nameOf(focal)}에서 구매: `, edge.role),
      h('p', { class: 'dr-sentence' }, relationSentence(edge, focal, node, side)),
      finite(edge.share) ? h('div', { class: 'dr-bar' }, h('i', { style: { width: Math.min(100, edge.share) + '%' } })) : null,
      h('dl', { class: 'dr-facts' },
        h('dt', {}, '근거 종류'), h('dd', {}, kindBadge(edge.kind), ' ', h('small', {}, kindHelp(edge.kind))),
        edge.period ? [h('dt', {}, '기간'), h('dd', {}, edge.period)] : null,
        edge.amount ? [h('dt', {}, '금액'), h('dd', {}, edge.amount)] : null,
        edge.reliance ? [h('dt', {}, '거꾸로 기대는 정도'), h('dd', {}, relianceDots(edge.reliance.level), ' ', edge.reliance.text)] : null),
      h('p', { class: 'dr-basis' }, edge.basis),
      sourceLinks(edge.sources)) : null,
    hasSymbol ? h('div', { class: 'dr-spark', id: 'dr-spark' }, h('span', { class: 'loading-line' })) : h('p', { class: 'note' }, node.kind === 'private' ? '비상장 회사라 주가 정보가 없어요.' : '여러 회사를 묶은 고객군이라 주가 정보가 없어요.'),
    hasSymbol ? h('div', { class: 'dr-actions' },
      h('button', { type: 'button', class: 'btn primary', onclick: () => onAnalyze?.(node) }, `${nameOf(node)} 분석하기`),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => onOverlay?.(node) }, '실적과 주가 겹쳐보기')) : null);
  clearTimeout(drawerTimer);
  drawer.hidden = false;
  void drawer.offsetWidth; // flush display:none → block so the slide-in transition runs
  drawer.classList.add('open');
  drawer.querySelector('.dr-close')?.focus();
  if (hasSymbol) sparkline(node);
}
async function sparkline(node) {
  const data = await api.candles(node.symbol, '1y');
  const host = $('#dr-spark'); if (!host) return;
  clear(host);
  const pts = (data.candles?.length ? data.candles.map(c => c.close) : (data.closes || []).map(c => c.close));
  if (pts.length < 2) { host.append(h('p', { class: 'note' }, '시세를 지금 불러올 수 없어요.')); return; }
  const W = 320, H = 70, min = Math.min(...pts), max = Math.max(...pts);
  const x = i => i / (pts.length - 1) * W, y = v => H - 6 - (v - min) / (max - min || 1) * (H - 12);
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const chg = (pts.at(-1) / pts[0] - 1) * 100;
  host.append(
    h('div', { class: 'dr-price' }, h('b', {}, price(pts.at(-1), data.currency)), h('span', { class: chg >= 0 ? 'up-text' : 'down-text' }, `1년 ${chg >= 0 ? '+' : '-'}${num(Math.abs(chg), 1)}%`)),
    svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'spark-svg', 'aria-hidden': 'true', preserveAspectRatio: 'none' },
      svg('path', { d: `${d}L${W},${H}L0,${H}Z`, class: 'spark-area' }), svg('path', { d, class: 'spark-line' })));
}
let drawerTimer = 0;
export function closeDrawer() {
  const drawer = $('#drawer'); drawer.classList.remove('open');
  clearTimeout(drawerTimer);
  drawerTimer = setTimeout(() => { drawer.hidden = true; }, motionOK() ? 280 : 0);
}
