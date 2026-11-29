import { FEE, acctKey, buildBook, costOf, drawdown, groupBy, summary } from './engine.js';
import { CSV_HEAD, fromCsv, fromNotes } from './ingest.js';
import { setupExtra } from './extra.js';
import { byField } from './signals.js';
import { createStore } from './store.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const won = (n) => Math.round(n).toLocaleString('ko-KR');
const sgn = (n) => `${Math.round(n) > 0 ? '+' : ''}${won(n)}`.replace('-', '−');
const pct = (n, k = 1) => `${n > 0 ? '+' : ''}${(n * 100).toFixed(k)}%`.replace('-', '−');
const pp = (v) => `${v > 0 ? '+' : ''}${v.toFixed(2)}%`.replace('-', '−');
const cls = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : '');
const WD = '일월화수목금토';
const wday = (d) => WD[new Date(`${d}T00:00:00`).getDay()];
const dayName = (d) => `${+d.slice(5, 7)}월 ${+d.slice(8)}일 (${wday(d)})`;
const VIEWS = ['fills', 'holdings', 'trades', 'stats', 'signals', 'inbox', 'custom', 'guide'];
const localDay = (x = new Date()) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
const toN = (s) => (String(s).trim() ? Number(String(s).replace(/[,\s]/g, '').replace('−', '-')) : NaN);

let DEMO = { fills: [], meta: {}, days: [], alerts: [], start: 0, made: '' };
let storage = null;
try {
  storage = window.localStorage;
} catch {
  // 저장이 막힌 브라우저: 화면은 그대로 열린다
}
// 데모 기록이 든 내 판과 공유판이 같은 저장소를 쓰지 않게 나눈다
const PERSONAL = document.documentElement.dataset.edition !== 'share';
const store = createStore(storage, PERSONAL ? 'trade-log.my' : 'trade-log.v2');
let loadError = '';
let costKey = 'mock';
const isDemo = (x) => x.acct === '모의';
const allFills = () => [...DEMO.fills, ...store.fills()];
const book = (key = costKey) => buildBook(allFills(), FEE[key]);
const codeMap = () => Object.fromEntries(allFills().filter((f) => f.code).map((f) => [f.name, f.code]));
// 데모는 전부 갭하락 전략이라 따로 적지 않아도 그 태그가 붙는다
const noteOf = (rid) => store.notes()[rid] || { tags: DEMO.meta[rid] ? ['갭하락'] : [], mistakes: [], memo: '', fields: {} };
const chip = (s) => `<span class="chip ${{ 확정: 'ok', 잠정: 'wait' }[s] || 'warn'}">${esc(s)}</span>`;
const tagChips = (n) => n.tags.map((t) => `<span class="chip">#${esc(t)}</span>`).join('') + n.mistakes.map((t) => `<span class="chip warn">${esc(t)}</span>`).join('') + (n.memo ? '<span class="chip">메모</span>' : '');

function fieldInput(x, v) {
  const attr = `data-field="${esc(x.id)}" aria-label="${esc(x.name)}"`;
  if (x.type === 'select') return `<label>${esc(x.name)}<select ${attr}><option value="">고르지 않음</option>${[...new Set([...x.options, ...(v ? [v] : [])])].map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
  return `<label>${esc(x.name)}<input ${attr} ${x.type === 'number' ? 'inputmode="decimal"' : 'maxlength="200"'} value="${esc(v)}"></label>`;
}
function editor(rid) {
  const n = noteOf(rid);
  const set = store.set();
  const btn = (k, v) => `<button type="button" class="tag" data-k="${k}" data-v="${esc(v)}" aria-pressed="${n[k].includes(v)}">${k === 'tags' ? '#' : ''}${esc(v)}</button>`;
  return `<div class="edit" data-rid="${esc(rid)}"><div class="btns">${[...new Set([...set.tags, ...n.tags])].map((v) => btn('tags', v)).join('')}</div>
    <div class="btns">${[...new Set([...set.mistakes, ...n.mistakes])].map((v) => btn('mistakes', v)).join('')}</div>
    ${set.fields.length ? `<div class="grid2">${set.fields.map((x) => fieldInput(x, n.fields?.[x.id] ?? '')).join('')}</div>` : ''}
    <textarea data-memo aria-label="메모" placeholder="메모 (칸을 벗어나면 저장)">${esc(n.memo)}</textarea></div>`;
}
function demoInfo(rid) {
  const m = DEMO.meta[rid];
  if (!m) return '';
  return `${m.op ? `<dt>전일 종가 · 시가</dt><dd>${won(m.pc)} · ${won(m.op)}원 (갭 ${pp(m.gap)})</dd>` : ''}
    ${m.rsi ? `<dt>RSI · 조건</dt><dd>${m.rsi} · ${esc(m.band)}</dd>` : ''}
    ${m.path ? `<dt>매수 방법</dt><dd>${esc(m.path)}${m.mult > 1 ? ` · ${m.mult}배` : ''}</dd>` : ''}
    ${m.tp ? `<dt>익절가</dt><dd>${won(m.tp)}원</dd>` : ''}
    ${m.op && typeof m.mfe === 'number' ? `<dt>시가 대비 최고·최저</dt><dd>${pp(m.mfe)} · ${pp(m.mae)}</dd>` : ''}`;
}

// ---------- 기록 ----------
function fillRow(f, rid) {
  const c = costOf(f, FEE[costKey]);
  const own = !isDemo(f);
  return `<details class="row"><summary><span class="side ${f.side === '매수' ? 'b' : 's'}">${esc(f.side)}</span>
    <div><div class="r-name">${esc(f.name)}</div><div class="r-sub"><span>${esc(f.t.slice(0, 5))}</span><span>${esc(acctKey(f))}</span>${chip(f.status)}${tagChips(noteOf(rid))}</div></div>
    <div class="r-amt">${won(c.amt)}원<small>${won(f.qty)}주 × ${won(f.px)}원</small></div></summary>
    <div class="detail"><dl>
      <dt>${isDemo(f) ? '주문 일시' : '일시'}</dt><dd>${esc(f.d)} ${esc(f.t)}</dd>
      <dt>증권사·계좌</dt><dd>${esc(f.broker)} · ${esc(f.acct)}</dd>
      <dt>종목</dt><dd>${esc(f.name)} · ${esc(f.code) || '코드 없음'}</dd>
      <dt>수량·체결가</dt><dd>${won(f.qty)}주 · ${won(f.px)}원${f.kind ? ` (${esc(f.kind)} 주문)` : ''}</dd>
      <dt>수수료·세금</dt><dd>${won(c.fee)}원 · ${won(c.tax)}원${c.est ? ' <span class="chip wait">추정</span>' : ''}</dd>
      <dt>주문번호</dt><dd>${esc(f.ord) || '—'}</dd><dt>출처</dt><dd>${esc(f.src)}</dd>
      ${f.raw ? `<dt>원문</dt><dd class="raw">${esc(f.raw)}</dd>` : ''}${demoInfo(rid)}</dl>
      ${f.status === '확인 필요' ? `<div class="fix"><input data-name aria-label="종목명" value="${esc(f.name)}"><input data-code aria-label="종목코드" placeholder="코드(없어도 됨)" maxlength="6"><button type="button" data-fix="${esc(f.id)}">종목 고치기</button></div>` : ''}
      ${editor(rid)}${own ? `<div class="btns"><button type="button" class="ghost" data-del="${esc(f.id)}">이 기록 지우기</button></div>` : ''}</div></details>`;
}
function cashRow(c) {
  return `<details class="row"><summary><span class="side c">${esc(c.kind)}</span><div><div class="r-name">${esc(c.note || c.kind)}</div><div class="r-sub"><span>${esc(acctKey(c))}</span><span class="chip">현금 흐름</span></div></div>
    <div class="r-amt">${c.kind === '출금' ? '−' : '+'}${won(c.amt)}원</div></summary><div class="detail"><dl><dt>일자</dt><dd>${esc(c.d)}</dd></dl>${c.id ? `<div class="btns"><button type="button" class="ghost" data-del="${esc(c.id)}">이 기록 지우기</button></div>` : ''}</div></details>`;
}
function demoDay(x) {
  if (!x.done) return '데모봇이 끝까지 돌지 못함';
  const top = Object.entries(x.skip).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${v}`).join(' · ');
  return `후보 ${x.cand}${x.rest ? ' · 지수 규칙으로 쉼' : top ? ` (안 삼: ${top})` : ''}${x.equity ? ` · 계좌 ${won(x.equity)}원` : ''}`;
}
function renderFills() {
  const [fb, fa, fs, q] = ['f-broker', 'f-acct', 'f-status', 'f-q'].map((id) => $(id).value.trim());
  const ok = (x) => (!fb || x.broker === fb) && (!fa || x.acct === fa);
  const { ridOf, orphans } = book();
  const items = allFills().filter((f) => ok(f) && (!fs || f.status === fs) && (!q || f.name.includes(q) || f.code.includes(q)));
  const cash = !fs && !q ? [...store.cash(), ...(DEMO.start ? [{ d: DEMO.days[0].d, broker: '키움', acct: '모의', kind: '입금', amt: DEMO.start, note: '모의 투자금' }] : [])].filter(ok) : [];
  const demoDays = !fs && !q && ok({ broker: '키움', acct: '모의' }) ? DEMO.days : [];
  const days = [...new Set([...items, ...cash, ...demoDays].map((x) => x.d))].sort().reverse();
  const lost = orphans.filter(ok);
  $('fill-list').innerHTML = (lost.length ? `<p class="banner">산 기록이 없는 매도 ${lost.length}건은 손익에서 뺐습니다: ${lost.map((f) => `${esc(f.d)} ${esc(f.name)} ${f.qty}주`).join(', ')}</p>` : '')
    + (days.map((d) => {
      const fs2 = items.filter((f) => f.d === d).sort((a, b) => (b.t + b.id).localeCompare(a.t + a.id));
      const cs = cash.filter((c) => c.d === d);
      const dd = demoDays.find((x) => x.d === d);
      return `<div><div class="day-h"><span>${dayName(d)}</span><span>${fs2.length + cs.length}건</span>${dd ? `<span style="flex-basis:100%">${esc(demoDay(dd))}</span>` : ''}</div>
        <div class="card">${fs2.map((f) => fillRow(f, ridOf.get(f.id))).join('')}${cs.map(cashRow).join('')}${fs2.length + cs.length ? '' : '<div class="quiet">체결 없음</div>'}</div></div>`;
    }).join('') || `<div class="card empty">${allFills().length ? '조건에 맞는 기록이 없습니다.' : '아직 기록이 없습니다. 위의 ‘+ 직접 적기’로 첫 체결을 넣어 보세요. 처음이라면 ‘사용법’을 먼저 보세요.'}</div>`);
}

// ---------- 보유 ----------
function renderHoldings() {
  const pos = book().pos.sort((a, b) => b.cost - a.cost);
  const inv = pos.reduce((a, p) => a + p.cost, 0);
  const today = Date.now();
  $('hold-tiles').innerHTML = `<div class="card tile"><div class="k">투자금</div><div class="v">${won(inv)}원</div></div><div class="card tile"><div class="k">보유 종목</div><div class="v">${pos.length}개</div></div>`;
  $('hold-list').innerHTML = pos.map((p) => `<div class="item"><div style="flex:1"><div class="r-name">${esc(p.name)} ${p.review ? chip('확인 필요') : ''}</div>
    <div class="r-sub"><span>${esc(acctKey(p))}</span><span>${won(p.qty)}주</span><span>평단 ${won(p.cost / p.qty)}원</span><span>보유 ${Math.floor((today - Date.parse(`${p.first}T00:00:00`)) / 864e5)}일</span></div>
    <div class="bar" aria-hidden="true"><span style="width:${((p.cost / inv) * 100).toFixed(1)}%"></span></div></div><div class="r-amt">${won(p.cost)}원</div></div>`).join('')
    || '<div class="empty">보유 종목이 없습니다.</div>';
}

// ---------- 결과 ----------
function tradeRow(t) {
  return `<details class="row"><summary><span class="side s">매도</span><div><div class="r-name">${esc(t.name)}</div>
    <div class="r-sub"><span>${esc(t.d.slice(5))}</span><span>${esc(acctKey(t))}</span><span>보유 ${t.days}일</span>${t.reason ? `<span class="chip ${t.reason === '전날 잔고' ? 'warn' : ''}">${esc(t.reason)}</span>` : ''}${t.status !== '확정' ? chip(t.status) : ''}${tagChips(noteOf(t.rid))}</div></div>
    <div class="r-amt ${cls(t.pnl)}">${sgn(t.pnl)}원<small>${pct(t.ret)}</small></div></summary>
    <div class="detail"><dl><dt>수량</dt><dd>${won(t.qty)}주</dd><dt>평균단가</dt><dd>${won(t.avg)}원</dd><dt>매도가</dt><dd>${won(t.px)}원</dd>
    <dt>비용 전</dt><dd>${sgn(t.gross)}원</dd><dt>수수료·세금</dt><dd>${won(t.cost)}원 (매수 수수료 포함)</dd>${demoInfo(t.rid)}</dl>${editor(t.rid)}</div></details>`;
}
function renderTrades() {
  const all = book().trades;
  const re = $('t-reason').value;
  const w = $('t-win').value;
  const list = all.filter((t) => (!re || t.reason === re) && (!w || (w === 'w') === (t.pnl > 0))).reverse();
  const days = [...new Set(list.map((t) => t.d))];
  $('trade-list').innerHTML = days.map((d) => {
    const x = list.filter((t) => t.d === d);
    const s = summary(x);
    return `<div><div class="day-h"><span>${dayName(d)} · ${s.n}건 ${s.win}승 ${s.loss}패</span><b class="${cls(s.pnl)}">${sgn(s.pnl)}원</b></div><div class="card">${x.map(tradeRow).join('')}</div></div>`;
  }).join('') || '<div class="card empty">조건에 맞는 결과가 없습니다.</div>';
}

// ---------- 성적표 ----------
const band = (v, cuts, unit) => {
  if (typeof v !== 'number') return '';
  const i = cuts.findIndex((c) => v < c);
  return i === 0 ? `${cuts[0]}${unit} 미만` : i < 0 ? `${cuts.at(-1)}${unit} 이상` : `${cuts[i - 1]} ~ ${cuts[i]}${unit}`;
};
// 숫자 칸은 적힌 값을 크기순으로 셋으로 나눠 본다
function numBands(tr, id) {
  const v = (t) => toN(noteOf(t.rid).fields?.[id] ?? '');
  const xs = tr.filter((t) => Number.isFinite(v(t)));
  const s = xs.map(v).sort((a, b) => a - b);
  if (s.length < 6) return [];
  const [a, b] = [s[Math.floor(s.length / 3)], s[Math.floor((s.length * 2) / 3)]];
  const order = [`${a} 미만`, `${a} ~ ${b} 미만`, `${b} 이상`];
  return groupBy(xs, (t) => (v(t) >= b ? order[2] : v(t) < a ? order[0] : order[1])).sort((x, y) => order.indexOf(x.k) - order.indexOf(y.k));
}
function table(title, rows, head, note = '') {
  return `<div><h2>${title}</h2>${note ? `<p class="note">${note}</p>` : ''}<div class="card tbl">${rows.length ? `<table><thead><tr><th>${head}</th><th>매도</th><th>승률</th><th>건당</th><th>실현손익</th></tr></thead><tbody>${
    rows.map((x) => `<tr><td>${esc(x.k)}</td><td>${x.n}건</td><td>${Math.round((x.win / x.n) * 100)}%</td><td class="${cls(x.ret)}">${pct(x.ret, 2)}</td><td class="${cls(x.pnl)}">${sgn(x.pnl)}원</td></tr>`).join('')}</tbody></table>` : '<div class="empty">해당 거래가 없습니다.</div>'}</div></div>`;
}
function bars(rows, label, name) {
  const [W, H, B] = [520, 200, 24];
  const mx = Math.max(1, ...rows.map((r) => Math.abs(r.pnl)));
  const top = rows.some((r) => r.pnl > 0) ? Math.max(0, ...rows.map((r) => r.pnl)) : 0;
  const low = Math.min(0, ...rows.map((r) => r.pnl));
  const k = (H - B - 44) / (top - low || mx);
  const zero = 22 + top * k;
  const slot = W / rows.length;
  const bw = Math.min(70, slot * 0.62);
  const short = rows.length > 4;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${name}"><line x1="0" x2="${W}" y1="${zero}" y2="${zero}" stroke="var(--line)"/>${rows.map((r, i) => {
    const h = Math.max(1, Math.abs(r.pnl) * k);
    const x = slot * (i + 0.5);
    const c = r.pnl >= 0 ? 'var(--up)' : 'var(--down)';
    return `<rect x="${x - bw / 2}" y="${r.pnl >= 0 ? zero - h : zero}" width="${bw}" height="${h}" rx="3" fill="${c}"/><text x="${x}" y="${r.pnl >= 0 ? zero - h - 6 : zero + h + 14}" text-anchor="middle" font-size="${short ? 11 : 12}" font-weight="600" fill="${c}">${short ? `${(r.pnl / 1e4).toFixed(1).replace('-', '−')}만` : sgn(r.pnl)}</text><text x="${x}" y="${H - 4}" text-anchor="middle" font-size="11" fill="var(--sub)">${label(r.k)}</text>`;
  }).join('')}</svg>`;
}
function curve() {
  const run = (k) => {
    const t = buildBook(DEMO.fills, FEE[k]).trades;
    const days = groupBy(t, (x) => x.d);
    return { days, eq: days.reduce((o, x) => [...o, o.at(-1) + x.pnl], [DEMO.start]), mdd: drawdown(DEMO.start, days.map((x) => x.pnl)).mdd };
  };
  const [a, b] = [run('mock'), run('real')];
  if (!a.days.length) return '';
  const lo = Math.min(...a.eq, ...b.eq);
  const hi = Math.max(...a.eq, ...b.eq);
  const [W, H, L, R, T, Bt] = [520, 220, 56, 60, 14, 26];
  const X = (i) => L + (i / (a.eq.length - 1)) * (W - L - R);
  const Y = (v) => T + ((hi - v) / (hi - lo || 1)) * (H - T - Bt);
  const man = (v) => `${Math.round(v / 1e4).toLocaleString('ko-KR')}만`;
  const path = (v) => v.map((e, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(e).toFixed(1)}`).join('');
  const step = ([10, 20, 50, 100, 200, 500].find((s) => (hi - lo) / 1e4 / s <= 5) || 1000) * 1e4;
  let g = '';
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="var(--sub)">${man(v)}</text>`;
  const marks = [...new Set([1, Math.ceil(a.days.length / 2), a.days.length])].map((i) => `<text x="${X(i)}" y="${H - 6}" text-anchor="middle" font-size="11" fill="var(--sub)">${a.days[i - 1].k.slice(5).replace('-', '/')}</text>`).join('');
  return `<h2>데모 계좌 흐름</h2><div class="card chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="데모 계좌 ${man(DEMO.start)}에서 모의 수수료 ${man(a.eq.at(-1))}, 실거래 수수료 ${man(b.eq.at(-1))}">${g}${marks}
    <path d="${path(b.eq)}" fill="none" stroke="var(--ok)" stroke-width="2"/><path d="${path(a.eq)}" fill="none" stroke="var(--down)" stroke-width="2"/>
    <text x="${W - R + 5}" y="${Y(b.eq.at(-1)) + 4}" font-size="12" font-weight="600" fill="var(--ok)">${man(b.eq.at(-1))}</text><text x="${W - R + 5}" y="${Y(a.eq.at(-1)) + 4}" font-size="12" font-weight="600" fill="var(--down)">${man(a.eq.at(-1))}</text></svg>
    <div class="legend"><span><i style="background:var(--down)"></i>모의 수수료(각 0.35%) · 낙폭 ${pct(a.mdd)}</span><span><i style="background:var(--ok)"></i>실거래 수수료(각 0.015%) · 낙폭 ${pct(b.mdd)}</span></div></div>`;
}
function renderStats() {
  const sa = $('s-acct').value;
  const tr = book().trades.filter((t) => !sa || acctKey(t) === sa);
  const s = summary(tr);
  const div = store.cash().filter((c) => c.kind === '배당' && (!sa || acctKey(c) === sa)).reduce((a, c) => a + c.amt, 0);
  const tile = (k, v, sub) => `<div class="card tile"><div class="k">${k}</div><div class="v">${v}<small>${sub}</small></div></div>`;
  $('stat-tiles').innerHTML = tile('실현손익', `<span class="${cls(s.pnl)}">${sgn(s.pnl)}</span>`, `수수료·세금 ${won(s.cost)}원 포함`)
    + tile('승률', `${s.n ? Math.round((s.win / s.n) * 100) : 0}%`, `${s.win}승 ${s.loss}패`)
    + tile('평균 이익 / 손실', `<span class="up">${sgn(s.avgWin)}</span> / <span class="down">${sgn(s.avgLoss)}</span>`, `건당 ${pct(s.ret, 2)}`)
    + tile('손익비', s.avgLoss && s.avgWin ? (s.avgWin / -s.avgLoss).toFixed(2) : '—', `배당 ${won(div)}원`);
  if (!tr.length) {
    $('stat-body').innerHTML = '<div class="card empty">아직 판 기록이 없습니다.</div>';
    return;
  }
  const demo = tr.filter(isDemo);
  const m = (t) => DEMO.meta[t.rid] || {};
  const by = (f, cuts, u) => {
    const order = [`${cuts[0]}${u} 미만`, ...cuts.slice(1).map((c, i) => `${cuts[i]} ~ ${c}${u}`), `${cuts.at(-1)}${u} 이상`];
    return groupBy(demo, (t) => band(f(m(t)), cuts, u)).sort((x, y) => order.indexOf(x.k) - order.indexOf(y.k));
  };
  const asc = (a, b) => a.k.localeCompare(b.k);
  const days = groupBy(tr, (t) => t.d).sort(asc).slice(-12);
  const names = groupBy(tr, (t) => t.name).sort((a, b) => b.pnl - a.pnl);
  $('stat-body').innerHTML = [
    demo.length ? `<div>${curve()}</div>` : '',
    `<div><h2>월별 실현손익</h2><div class="card chart">${bars(groupBy(tr, (t) => t.d.slice(0, 7)).sort(asc), (k) => `${+k.slice(5)}월`, '월별 실현손익')}</div></div>`,
    `<div><h2>날짜별 실현손익${days.length === 12 ? ' (최근 12일)' : ''}</h2><div class="card chart">${bars(days, (k) => k.slice(5).replace('-', '/'), '날짜별 실현손익')}</div></div>`,
    table('전략 태그별', groupBy(tr, (t) => (noteOf(t.rid).tags.length ? noteOf(t.rid).tags : ['태그 없음'])).sort((a, b) => b.pnl - a.pnl), '전략'),
    table('증권사별', groupBy(tr, acctKey), '증권사'),
    table('실수 태그', groupBy(tr, (t) => noteOf(t.rid).mistakes), '실수'),
    ...store.set().fields.filter((x) => x.type === 'select').map((x) => table(esc(x.name), byField(tr, noteOf, x.id), '값')),
    ...store.set().fields.filter((x) => x.type === 'number').map((x) => {
      const rows3 = numBands(tr, x.id);
      return rows3.length ? table(`${esc(x.name)} (낮음 · 중간 · 높음)`, rows3, '범위') : '';
    }),
    tr.some((t) => t.reason) ? table('매도 구분', groupBy(tr, (t) => t.reason), '구분') : '',
    demo.length ? table('데모 · 매수 조건', groupBy(demo, (t) => m(t).band), '조건', '확장은 11-11~11-16 에만 쓰고 끈 규칙입니다.') : '',
    demo.length ? table('데모 · 시가 갭', by((x) => (x.op ? x.gap : null), [-7, -5, -4, -3], '%'), '갭') : '',
    demo.length ? table('데모 · 전일 RSI', by((x) => x.rsi, [25, 30, 35, 40], ''), 'RSI') : '',
    table('요일', groupBy(tr, (t) => wday(t.first)).sort((a, b) => WD.indexOf(a.k) - WD.indexOf(b.k)), '산 요일'),
    table(names.length > 10 ? '많이 번 종목 5 · 많이 잃은 종목 5' : '종목별', names.length > 10 ? [...names.slice(0, 5), ...names.slice(-5)] : names, '종목'),
  ].join('');
}

// ---------- 수신함 ----------
function renderInbox() {
  $('csv-head').textContent = CSV_HEAD;
  const c = { 반영: 'ok', 배당: 'ok', '확인 필요': 'warn' };
  $('inbox-list').innerHTML = store.inbox().map((x) => `<div class="try row-line"><div class="day-h"><span>${esc(x.t)}</span><span class="chip ${c[x.res] || ''}">${esc(x.res)}</span></div><div class="raw">${esc(x.line)}</div><div class="r-sub">${esc(x.why)}</div></div>`).join('') || '<div class="empty">아직 받은 알림이 없습니다.</div>';
  $('alert-box').hidden = !DEMO.made;
  $('alert-list').innerHTML = [...DEMO.alerts].reverse().map((a) => `<div class="item"><div>${esc(a.txt)}<div class="r-sub">${esc(a.t)}</div></div></div>`).join('') || '<div class="empty">경고가 없습니다.</div>';
}
$('note-add').addEventListener('click', () => {
  const r = fromNotes($('note-text').value, { codes: codeMap(), acct: $('note-acct').value, existing: allFills() });
  if (!r.log.length) {
    $('note-out').textContent = '붙여넣은 문구가 없습니다.';
    return;
  }
  store.add(r);
  $('note-text').value = '';
  const n = (k) => r.log.filter((x) => x.res === k).length;
  $('note-out').textContent = ['반영', '배당', '확인 필요', '합침', '무시'].filter(n).map((k) => `${k} ${n(k)}건`).join(' · ');
  renderAll();
});
$('csv-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const buf = await file.arrayBuffer();
  let text = new TextDecoder('utf-8').decode(buf);
  if (text.includes('�')) text = new TextDecoder('euc-kr').decode(buf);
  const r = fromCsv(text, allFills());
  store.add(r);
  $('csv-out').textContent = `확정 ${r.fills.length}건(잠정에서 바뀐 것 ${r.replace.length}건) · 이미 있던 체결 ${r.dup}건${r.bad.length ? ` · 읽지 못한 줄 ${r.bad.length}개(${r.bad.slice(0, 5).join(', ')}번째)` : ''}`;
  e.target.value = '';
  renderAll();
});
$('bk-copy').addEventListener('click', async () => {
  $('bk-text').value = store.dump();
  $('bk-text').select();
  try {
    await navigator.clipboard.writeText($('bk-text').value);
    $('bk-out').textContent = '백업을 복사했습니다. 메모장 등에 붙여 두세요.';
  } catch {
    $('bk-out').textContent = '위 내용을 직접 복사해 두세요.';
  }
});
$('bk-file').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([store.dump()], { type: 'application/json' }));
  a.download = `매매장부_백업_${localDay()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  $('bk-out').textContent = '백업 파일을 받았습니다. 안 받아졌다면 ‘백업 글 복사’를 쓰세요.';
});
$('bk-open').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  $('bk-text').value = await file.text();
  $('bk-out').textContent = '파일을 읽었습니다. ‘이 내용으로 되돌리기’를 누르면 바뀝니다.';
  e.target.value = '';
});
let bkSure = null;
$('bk-load').addEventListener('click', () => {
  const t = $('bk-text').value;
  if (bkSure !== t) {
    bkSure = t;
    $('bk-out').textContent = '지금 태그·메모와 넣은 체결을 모두 이 내용으로 바꿉니다. 맞으면 한 번 더 눌러 주세요.';
    return;
  }
  bkSure = null;
  try {
    store.restore(t);
    $('bk-out').textContent = '되돌렸습니다.';
    renderAll();
  } catch {
    $('bk-out').textContent = '백업 내용이 아닙니다. 바뀐 것은 없습니다.';
  }
});

// ---------- 태그 · 메모 · 고치기 ----------
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.matches('.tag')) {
    const { rid } = b.closest('.edit').dataset;
    const { k, v } = b.dataset;
    const on = b.getAttribute('aria-pressed') !== 'true';
    const n = noteOf(rid);
    b.setAttribute('aria-pressed', on);
    store.setNote(rid, { ...n, [k]: on ? [...n[k], v] : n[k].filter((x) => x !== v) });
    showBanner();
    extra.check();
    extra.renderSignals();
  } else if (b.dataset.del) {
    if (b.dataset.sure) {
      store.remove(b.dataset.del);
      renderAll();
    } else {
      b.dataset.sure = '1';
      b.textContent = '정말 지우기';
    }
  } else if (b.dataset.fix) {
    const box = b.closest('.fix');
    const name = box.querySelector('[data-name]').value.trim();
    const code = box.querySelector('[data-code]').value.trim().toUpperCase();
    if (!name || (code && !/^[0-9A-Z]{6}$/.test(code))) {
      b.textContent = name ? '코드는 6자리입니다' : '종목명을 적어 주세요';
      return;
    }
    const old = book().ridOf.get(b.dataset.fix);
    store.edit(b.dataset.fix, { name, code: code || codeMap()[name] || '', status: '잠정' });
    store.moveNote(old, book().ridOf.get(b.dataset.fix));
    renderAll();
  }
});
document.addEventListener('change', (e) => {
  if (!e.target.matches('[data-memo],[data-field]')) return;
  const { rid } = e.target.closest('.edit').dataset;
  const v = e.target.value.trim();
  const n = noteOf(rid);
  store.setNote(rid, e.target.matches('[data-memo]') ? { ...n, memo: v } : { ...n, fields: { ...n.fields, [e.target.dataset.field]: v } });
  showBanner();
});

// ---------- 틀 ----------
function showBanner(text = '') {
  const t = text || loadError || (store.ok() ? (extra.hasSample() ? '지금 보이는 것은 예시 기록입니다. ‘사용법’의 ‘내 기록 시작하기’를 누르면 예시만 지웁니다.' : '') : '이 기기에 저장하지 못했습니다. 백업을 받아 두고 저장 공간과 사생활 보호 모드를 확인해 주세요.');
  $('banner').hidden = !t;
  $('banner').textContent = t;
}
function fillSelects() {
  const set = (id, first, vals) => {
    const el = $(id);
    const v = el.value;
    el.innerHTML = `<option value="">${first}</option>${[...new Set(vals)].filter(Boolean).map((x) => `<option>${esc(x)}</option>`).join('')}`;
    el.value = [...el.options].some((o) => o.value === v) ? v : '';
  };
  const f = allFills();
  set('f-broker', '증권사 전체', f.map((x) => x.broker));
  set('f-acct', '계좌 전체', f.map((x) => x.acct));
  set('s-acct', '계좌 전체', f.map(acctKey));
  set('r-acct', '계좌 전체', f.map(acctKey));
  set('t-reason', '매도 전체', book().trades.map((t) => t.reason));
  $('names').innerHTML = [...new Set(f.map((x) => x.name))].map((x) => `<option value="${esc(x)}"></option>`).join('');
}
function renderAll() {
  fillSelects();
  document.querySelectorAll('[data-cost]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.cost === costKey));
  renderFills();
  renderHoldings();
  renderTrades();
  renderStats();
  renderInbox();
  extra.check();
  extra.renderSignals();
  extra.renderCustom();
  document.querySelectorAll('.seg').forEach((x) => { x.hidden = !DEMO.made; });
  showBanner();
}
function show() {
  const h = location.hash.slice(1);
  const v = VIEWS.includes(h) ? h : allFills().length || store.started() ? 'fills' : 'guide';
  VIEWS.forEach((x) => { $(`v-${x}`).hidden = x !== v; });
  document.querySelectorAll('a[data-view]').forEach((a) => (a.dataset.view === v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  renderAll();
  window.scrollTo(0, 0);
}
document.querySelectorAll('[data-cost]').forEach((b) => b.addEventListener('click', () => {
  costKey = b.dataset.cost;
  renderAll();
}));
['f-broker', 'f-acct', 'f-status'].forEach((id) => $(id).addEventListener('change', renderFills));
$('f-q').addEventListener('input', renderFills);
['t-reason', 't-win'].forEach((id) => $(id).addEventListener('change', renderTrades));
$('s-acct').addEventListener('change', renderStats);

async function loadDemo() {
  const inline = $('demo-data');
  if (inline) return JSON.parse(inline.textContent);
  const r = await fetch('data/demo.json');
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
const extra = setupExtra({ $, esc, won, store, localDay, toN, allFills, codeMap, book, buildNow: (f) => buildBook(f, FEE[costKey]), noteOf, refresh: renderAll, personal: PERSONAL });
if (PERSONAL) try {
  const j = await loadDemo();
  DEMO = { ...j, fills: j.fills.map((f) => ({ ...f, broker: '키움', acct: '모의', status: '확정' })) };
} catch {
  loadError = '데모 기록 파일(data/demo.json)을 읽지 못했습니다.';
}
$('stamp').textContent = DEMO.made ? `데모 ${DEMO.made.slice(5)} 기준` : '';
$('stamp').hidden = !DEMO.made;
window.addEventListener('hashchange', show);
show();
