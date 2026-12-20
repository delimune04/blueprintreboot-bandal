// 반달 렌즈 — 애널리스트 목표주가 · 리포트 · 소식
import { h, clear, finite, price, pct, num, fmtDate, big } from './util.js';
import { kindBadge } from './ui.js';

const REC = { strong_buy: '적극 매수', buy: '매수', hold: '보유', underperform: '비중 축소', sell: '매도', strong_sell: '적극 매도', none: '의견 없음' };
const RATING_KO = { 'Strong Buy': '적극 매수', Buy: '매수', Hold: '보유', Sell: '매도', 'Strong Sell': '적극 매도' };
// Ordinal, Korean market convention: buy side warm (red), sell side cool (blue), hold neutral.
const RATING_TONE = { 'Strong Buy': '#E5484D', Buy: '#F4A3A6', Hold: '#C4C1CF', Sell: '#A3C4F7', 'Strong Sell': '#3182F6' };

// Broker grade words → Korean (the original stays visible next to it)
const GRADE_KO = {
  'strong buy': '적극 매수', buy: '매수', outperform: '시장 상회', 'market outperform': '시장 상회', 'sector outperform': '업종 상회', overweight: '비중 확대', accumulate: '매집', add: '추가 매수', positive: '긍정적',
  hold: '보유', neutral: '중립', 'equal-weight': '비중 유지', 'equal weight': '비중 유지', 'market perform': '시장 수익률', 'sector perform': '업종 수익률', 'peer perform': '동종 수익률', 'in-line': '시장 수익률', 'sector weight': '비중 유지',
  sell: '매도', 'strong sell': '적극 매도', underweight: '비중 축소', underperform: '시장 하회', 'market underperform': '시장 하회', 'sector underperform': '업종 하회', reduce: '비중 축소', negative: '부정적',
};
const ACTION_KO = { main: '유지', maintains: '유지', reit: '재확인', reiterates: '재확인', up: '상향', upgrades: '상향', down: '하향', downgrades: '하향', init: '신규', initiates: '신규', initiated: '신규', resumes: '재개', raises: '목표가 상향', lowers: '목표가 하향' };
const gradeKo = g => (typeof g === 'string' && GRADE_KO[g.trim().toLowerCase()]) || g || '—';
const actionKo = a => (typeof a === 'string' && ACTION_KO[a.trim().toLowerCase()]) || a;

export function reportLinks(node) {
  const s = node.symbol || '', code = s.replace(/\.(KS|KQ)$/, ''), name = node.ko || node.en || s;
  const out = [];
  if (/\.(KS|KQ)$/.test(s)) {
    out.push(['네이버페이 증권 · 종목분석 리포트', `https://finance.naver.com/research/company_list.naver?searchType=itemCode&itemCode=${code}`, '증권사 리포트 PDF를 무료로 볼 수 있어요'],
      ['한경 컨센서스', `https://consensus.hankyung.com/analysis/list?search_text=${code}`, '증권사 목표주가·투자의견 모음'],
      ['FnGuide 컨센서스', `https://comp.fnguide.com/SVO2/ASP/SVD_Consensus.asp?gicode=A${code}`, '실적 추정치·목표주가 컨센서스'],
      ['네이버페이 증권 종목 홈', `https://finance.naver.com/item/main.naver?code=${code}`, '시세·투자자별 매매·공시'],
      ['DART 전자공시', 'https://dart.fss.or.kr/', '사업보고서·분기보고서 원문 (회사명으로 검색)']);
  } else if (/\.TW$/.test(s)) {
    out.push(['Yahoo Finance 애널리스트', `https://finance.yahoo.com/quote/${s}/analysis/`, '목표주가·실적 추정 집계'],
      ['대만 공시(MOPS)', 'https://mops.twse.com.tw/', '대만 상장사 공시 원문']);
  } else if (s.includes('.')) {
    out.push(['Yahoo Finance 애널리스트', `https://finance.yahoo.com/quote/${s}/analysis/`, '목표주가·실적 추정 집계']);
  } else {
    const t = s.toLowerCase();
    out.push(['Yahoo Finance 애널리스트', `https://finance.yahoo.com/quote/${s}/analysis/`, '목표주가·실적 추정 집계'],
      ['StockAnalysis 전망', `https://stockanalysis.com/stocks/${t}/forecast/`, '증권사별 의견·목표주가 기록'],
      ['TipRanks 전망', `https://www.tipranks.com/stocks/${t}/forecast`, '애널리스트별 적중률과 목표주가'],
      ['Zacks 증권사 의견', `https://www.zacks.com/stock/research/${s}/brokerage-recommendations`, '증권사 추천 등급 평균'],
      ['Nasdaq 애널리스트 리서치', `https://www.nasdaq.com/market-activity/stocks/${t}/analyst-research`, '목표주가·추천 요약'],
      ['SEC 공시 (10-K·10-Q)', `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${s}&type=10-K&dateb=&owner=include&count=40`, '연간·분기 보고서 원문']);
  }
  out.push(['구글 뉴스', `https://news.google.com/search?q=${encodeURIComponent(name)}&hl=ko&gl=KR&ceid=KR:ko`, '최신 기사'], ['네이버 뉴스', `https://search.naver.com/search.naver?where=news&query=${encodeURIComponent(name + ' 주가')}`, '국내 기사']);
  return out;
}

export function renderAnalysts(host, { node, model, data, profile }) {
  clear(host);
  const left = h('div', { class: 'an-main' }), right = h('div', { class: 'an-links glass-inner' });
  host.append(h('div', { class: 'an-grid' }, left, right));
  const c = data?.consensus;
  if (data?.status === 'available' && c && finite(c.targetMean)) {
    const cur = c.currency || model.currency;
    const lo = c.targetLow, hi = c.targetHigh, px = model.price;
    const minV = Math.min(lo ?? px, px ?? lo) * 0.92, maxV = Math.max(hi ?? px, px ?? hi) * 1.04;
    const at = v => finite(v) ? `${(v - minV) / (maxV - minV) * 100}%` : '0%';
    const upside = finite(px) ? (c.targetMean / px - 1) * 100 : null;
    left.append(h('div', { class: 'consensus glass-inner' },
      h('div', { class: 'cons-head' },
        h('div', {}, h('p', { class: 'cons-label' }, '평균 목표주가'), h('p', { class: 'cons-target' }, price(c.targetMean, cur)),
          h('p', { class: `cons-up ${finite(upside) && upside >= 0 ? 'up-text' : 'down-text'}` }, finite(upside) ? `현재가 대비 ${pct(upside, 1, { sign: true })}` : '')),
        h('div', { class: 'cons-rec' }, h('p', { class: 'cons-label' }, '종합 의견'), h('p', { class: 'cons-reco' }, REC[c.recommendation] || c.recommendation || '—'), h('p', { class: 'note' }, `${num(c.analystCount)}명 참여${finite(c.mean) ? ` · 평균 점수 ${num(c.mean, 2)} (1 적극 매수 ~ 5 적극 매도)` : ''}`))),
      h('div', { class: 'range', role: 'img', 'aria-label': `목표주가 범위 ${price(lo, cur)}~${price(hi, cur)}, 평균 ${price(c.targetMean, cur)}, 현재가 ${price(px, model.currency)}` },
        h('div', { class: 'range-track' }, h('span', { class: 'range-fill', style: { left: at(lo), width: `calc(${at(hi)} - ${at(lo)})` } }),
          h('span', { class: 'range-mark mean', style: { left: at(c.targetMean) } }), h('span', { class: 'range-mark now', style: { left: at(px) } })),
        h('div', { class: 'range-labels' }, h('span', { style: { left: at(lo) } }, `최저 ${price(lo, cur)}`), h('span', { style: { left: at(c.targetMean) } }, `평균 ${price(c.targetMean, cur)}`), h('span', { style: { left: at(hi) } }, `최고 ${price(hi, cur)}`)),
        h('p', { class: 'range-now' }, h('i'), `현재가 ${price(px, model.currency)}`)),
      distribution(c.distribution),
      h('p', { class: 'note' }, `집계: ${c.source?.provider || '제공자'} · ${data.dataMode === 'live' ? '방금 조회' : `수집 ${fmtDate(data.collectedAt)}${data.stale ? ' (오래된 자료)' : ''}`}. 목표주가는 증권사 의견의 평균이지 정답이 아니에요.`)));
    const ests = (data.estimates || []).filter(e => e.eps?.average || e.revenue?.average);
    if (ests.length) left.append(h('div', { class: 'estimates glass-inner' }, h('h3', {}, '다가오는 실적 예상'),
      h('div', { class: 'tscroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, '기간'), h('th', {}, 'EPS 예상'), h('th', {}, '매출 예상'), h('th', {}, '참여'))),
        h('tbody', {}, ests.map(e => h('tr', {}, h('td', {}, `${e.label || e.period} (${fmtDate(e.periodEnd)})`), h('td', {}, finite(e.eps?.average) ? num(e.eps.average, 2) : '—'), h('td', {}, finite(e.revenue?.average) ? big(e.revenue.average, e.revenue.currency) : '—'), h('td', {}, `${e.eps?.analystCount ?? e.revenue?.analystCount ?? '—'}명`))))))));
    const ratings = (data.ratings || []).slice(0, 10);
    if (ratings.length) left.append(h('div', { class: 'ratings glass-inner' }, h('h3', {}, '최근 증권사 의견'),
      h('ul', {}, ratings.map(r => h('li', {}, h('b', {}, r.firm), h('span', { class: 'r-grade' }, gradeKo(r.rating), gradeKo(r.rating) !== r.rating ? h('small', {}, r.rating) : null, r.action ? ` · ${actionKo(r.action)}` : ''), h('span', { class: 'r-target' }, finite(r.targetPrice) ? price(r.targetPrice, c.currency || model.currency) : '—'), h('small', { class: 'r-date' }, fmtDate(r.date))))),
      h('p', { class: 'note' }, '증권사 이름·날짜·목표가는 공개 페이지 자료 그대로이고, 의견은 한국어로 옮기고 원문을 작게 붙였어요. 원문 보고서는 대부분 유료예요.')));
  } else {
    left.append(h('div', { class: 'empty glass-inner' }, h('strong', {}, data?.status === 'unsupported' ? '이 시장은 목표주가 집계가 아직 연결되지 않았어요' : '목표주가 집계를 지금 불러오지 못했어요'),
      h('p', {}, data?.reason || '오른쪽 링크에서 증권사 리포트와 목표주가를 바로 볼 수 있어요.')));
  }
  right.append(h('h3', {}, '리포트 · 목표주가 바로가기'), h('ul', { class: 'link-list' }, reportLinks(node).map(([label, url, desc]) => h('li', {}, h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, h('b', {}, label), h('small', {}, desc))))));
  if (profile?.ir) right.append(h('a', { class: 'btn ghost small ir', href: profile.ir, target: '_blank', rel: 'noopener noreferrer' }, '회사 IR (실적 발표·자료)'));
}

function distribution(list) {
  const rows = (list || []).filter(r => r.count > 0);
  const total = rows.reduce((s, r) => s + r.count, 0);
  if (!total) return null;
  return h('div', { class: 'dist' }, h('div', { class: 'dist-bar', role: 'img', 'aria-label': rows.map(r => `${RATING_KO[r.rating] || r.rating} ${r.count}명`).join(', ') },
    rows.map(r => h('span', { style: { flexGrow: String(r.count), background: RATING_TONE[r.rating] || '#8A86A0' }, title: `${RATING_KO[r.rating] || r.rating} ${r.count}명` }))),
  h('ul', { class: 'dist-keys' }, rows.map(r => h('li', {}, h('i', { style: { background: RATING_TONE[r.rating] || '#8A86A0' } }), `${RATING_KO[r.rating] || r.rating} ${r.count}`))));
}

export function renderNews(host, { node, data }) {
  clear(host);
  const items = (data?.news || []).slice(0, 8);
  if (!items.length) { host.append(h('p', { class: 'note' }, '불러온 기사가 없어요. 아래 뉴스 검색에서 최신 소식을 볼 수 있어요.')); }
  else host.append(h('ul', { class: 'news' }, items.map(n => h('li', {}, h('a', { href: n.url, target: '_blank', rel: 'noopener noreferrer' }, h('b', {}, n.title), h('small', {}, [n.publisher, n.publishedAt ? fmtDate(n.publishedAt) : null].filter(Boolean).join(' · ')))))));
  host.append(h('p', { class: 'note' }, '기사 제목은 원문 그대로이고 영어일 수 있어요. 기사 링크는 각 언론사 페이지로 열려요.'));
}
