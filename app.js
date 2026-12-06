import { FEE, acctKey, buildBook, costOf, drawdown, flow, groupBy, inPeriod, man1, periodRange, pct, pp, ridMoves, roundsOf, sgn, summary, won } from './engine.js';
import { CSV_HEAD, fromCsv, fromNotes } from './ingest.js';
import { sampleData } from './sample.js';
import { setupExtra } from './extra.js';
import { byField } from './signals.js';
import { createStore } from './store.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const cls = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : '');
const WD = '일월화수목금토';
const wday = (d) => WD[new Date(`${d}T00:00:00`).getDay()];
const dayName = (d) => `${+d.slice(5, 7)}월 ${+d.slice(8)}일 (${wday(d)})`;
const VIEWS = ['fills', 'holdings', 'trades', 'signals', 'inbox', 'custom', 'guide'];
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
const costKey = 'mock'; // 데모 계좌는 실제로 빠져나간 모의 수수료로 센다(실거래 계좌는 늘 실거래 수수료)
let subView = 'sum'; // 결과 탭: sum 요약 · list 거래 목록
const isDemo = (x) => x.acct === '모의';
const isSample = (x) => x.src === '예시';
const shown = (x) => !(isSample(x) && store.sampleHidden());
const allFills = () => [...DEMO.fills, ...store.fills().filter(shown)];
const myFills = () => allFills().filter((f) => !isSample(f));
const allCash = () => store.cash().filter(shown);
const book = (key = costKey) => buildBook(allFills(), FEE[key]);
// 체결을 넣거나 지워 rid(계좌|처음 산 날|종목)가 바뀌면 태그·메모를 새 rid 로 옮긴다
function keepNotes(change, pairs = {}) {
  const before = book().ridOf;
  const out = change();
  for (const [from, to] of ridMoves(before, book().ridOf, pairs)) store.moveNote(from, to);
  return out;
}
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
// 올해가 아니면 연도까지 적는다
function shortDay(d) {
  const md = d.slice(5).replace('-', '/');
  return d.slice(0, 4) === localDay().slice(0, 4) ? md : `${d.slice(2, 4)}/${md}`;
}
const tableHead = (cols) => `<div class="tb th" role="row">${cols.map((c, i) => `<span role="columnheader"${i > 1 ? ' class="n"' : ''}>${c}</span>`).join('')}</div>`;
const money = (v) => won(Math.round(v));
// 시각을 모르는 체결(00:00:00)은 시각을 비워 보여 준다
const clockText = (t) => (!t || t === '00:00:00' ? '' : String(t).slice(0, 5));
// 펼쳤을 때 보이는 체결 하나하나
function fillLine(f) {
  const c = costOf(f, FEE[costKey]);
  return `<div class="one"><div><b class="${f.side === '매수' ? 'up' : 'down'}">${esc(f.side)}</b> ${esc(shortDay(f.d))} ${esc(clockText(f.t))}${f.kind ? ` ${esc(f.kind)}` : ''} ${f.status === '확정' ? '' : chip(f.status)}</div><div class="n">${won(f.qty)}주 × ${won(f.px)}원 = <b>${won(c.amt)}원</b></div>
    <div class="r-sub"><span>수수료 ${won(c.fee)}${f.side === '매도' ? ` · 세금 ${won(c.tax)}` : ''}${c.est ? ' (추정)' : ''}</span><span>${esc(f.src)}${f.ord ? ` ${esc(f.ord)}` : ''}</span></div>
    ${isDemo(f) ? '' : `<button type="button" class="ghost mini" data-del="${esc(f.id)}">지우기</button>`}
    ${f.raw ? `<div class="raw">${esc(f.raw)}</div>` : ''}
    ${f.status === '확인 필요' ? `<div class="fix"><input data-name aria-label="종목명" value="${esc(f.name)}"><input data-code aria-label="종목코드" placeholder="코드(없어도 됨)" maxlength="6"><button type="button" data-fix="${esc(f.id)}">종목 고치기</button></div>` : ''}</div>`;
}
function roundRow(r) {
  const st = [...new Set(r.fills.map((f) => f.status))].filter((x) => x !== '확정');
  const why = [...new Set(r.trades.map((t) => t.reason).filter(Boolean))];
  const open = r.left > 0;
  return `<details class="row"><summary class="tb"><span><b>${esc(shortDay(r.first))}</b>${r.last !== r.first ? `<small>~${esc(shortDay(r.last))}</small>` : ''}</span><span class="r-name">${esc(r.name)}</span>
    <span class="n">${won(r.bq || r.sq)}${open && r.sq ? `<small>${won(r.left)} 남음</small>` : ''}</span><span class="n">${r.bq ? money(r.buyAvg) : '—'}</span><span class="n">${r.sq ? money(r.sellAvg) : '<i class="chip wait">보유</i>'}</span>
    <span class="n ${r.trades.length ? cls(Math.round(r.pnl)) : ''}">${r.trades.length ? `<b>${sgn(r.pnl)}</b><small>${pct(r.ret)}</small>` : '—'}</span>
    <span class="r-sub sub"><span>${esc(acctKey(r))}</span>${r.broker === '예시' ? '<span class="chip wait">예시</span>' : ''}${st.map(chip).join('')}${why.map((x) => `<span class="chip ${x === '전날 잔고' ? 'warn' : ''}">${esc(x)}</span>`).join('')}${tagChips(noteOf(r.rid))}</span></summary>
    <div class="detail"><div class="ones">${r.fills.map(fillLine).join('')}</div>
      <dl>${r.bq ? `<dt>산 금액</dt><dd>${won(r.buy)}원 (${won(r.bq)}주)</dd>` : ''}${r.sq ? `<dt>판 금액</dt><dd>${won(r.sell)}원 (${won(r.sq)}주)</dd>` : ''}${r.trades.length ? `<dt>수수료·세금</dt><dd>${won(r.cost)}원</dd>` : ''}<dt>종목코드</dt><dd>${esc(r.code) || '없음'}</dd>${demoInfo(r.rid)}</dl>${editor(r.rid)}</div></details>`;
}
function cashRow(c) {
  return `<details class="row"><summary class="tb cash"><span><b>${esc(shortDay(c.d))}</b></span><span class="r-name">${esc(c.note || c.kind)}</span><span class="n">${c.kind === '출금' ? '−' : '+'}${won(c.amt)}원</span>
    <span class="r-sub sub"><span>${esc(acctKey(c))}</span>${isSample(c) ? '<span class="chip wait">예시</span>' : ''}<span class="chip ok">${esc(c.kind)}</span></span></summary><div class="detail"><dl><dt>일자</dt><dd>${dayName(c.d)}</dd></dl>${c.id ? `<div class="btns"><button type="button" class="ghost" data-del="${esc(c.id)}">이 기록 지우기</button></div>` : ''}</div></details>`;
}
function demoDay(x) {
  if (!x.done) return '데모봇이 끝까지 돌지 못함';
  const top = Object.entries(x.skip).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${v}`).join(' · ');
  return `후보 ${x.cand}${x.rest ? ' · 지수 규칙으로 쉼' : top ? ` (안 삼: ${top})` : ''}${x.equity ? ` · 계좌 ${won(x.equity)}원` : ''}`;
}
function renderFills() {
  const [fb, fa, fs, q] = ['f-broker', 'f-acct', 'f-status', 'f-q'].map((id) => $(id).value.trim());
  const range = periodRange($('f-period').value, localDay(), $('f-from').value, $('f-to').value);
  const ok = (x) => (!fb || x.broker === fb) && (!fa || x.acct === fa) && inPeriod(x.d, range);
  const hit = (f) => ok(f) && (!fs || f.status === fs) && (!q || String(f.name ?? '').includes(q) || String(f.code ?? '').includes(q));
  const b = book();
  const { orphans, trades } = b;
  const items = allFills().filter(hit);
  const cash = !fs && !q ? [...allCash(), ...(DEMO.start ? [{ d: DEMO.days[0].d, broker: '키움', acct: '모의', kind: '입금', amt: DEMO.start, note: '모의 투자금' }] : [])].filter(ok) : [];
  // 조건에 맞는 체결이 하나라도 있는 거래를 통째로 보여 준다
  const rounds = roundsOf(allFills(), b).filter((r) => r.fills.some(hit));
  const rows = [...rounds.map((r) => ({ k: r.key, r })), ...cash.map((c) => ({ k: c.d, c }))].sort((x, y) => y.k.localeCompare(x.k));
  const lost = orphans.filter(hit);
  const n = (side) => items.filter((f) => f.side === side).length;
  $('f-range').hidden = $('f-period').value !== 'custom';
  $('f-note').hidden = !rows.length;
  $('f-note').textContent = `거래 ${rounds.length}건 (매수 ${n('매수')} · 매도 ${n('매도')})${cash.length ? ` · 입출금·배당 ${cash.length}건` : ''}`;
  renderFlow(trades.filter(hit));
  $('fill-list').innerHTML = (lost.length ? `<p class="banner">산 기록이 없는 매도 ${lost.length}건은 손익에서 뺐습니다: ${lost.map((f) => `${esc(f.d)} ${esc(f.name)} ${f.qty}주`).join(', ')}</p>` : '')
    + (rows.length ? `<div class="card">${tableHead(['산 날', '종목', '주', '매수가', '매도가', '손익'])}${rows.map((x) => (x.r ? roundRow(x.r) : cashRow(x.c))).join('')}</div>`
      : `<div class="card empty">${allFills().length ? '조건에 맞는 기록이 없습니다.' : '아직 기록이 없습니다. 위의 ‘+ 직접 적기’로 첫 체결을 넣어 보세요. 처음이라면 ‘사용법’을 먼저 보세요.'}</div>`);
}

// 위: 누적 실현손익 선 · 아래: 날짜별 실현손익 막대. 가로축(날짜)은 함께 쓰고 세로축은 따로 둔다.
let FLOW = null;
function renderFlow(tr) {
  const el = $('flow');
  const { unit, rows } = flow(tr);
  el.hidden = !rows.length;
  FLOW = null;
  if (!rows.length) return;
  const s = summary(tr);
  const man = (v) => (Math.abs(v) < 1e4 ? won(v) : `${((Math.round(v / 1e3) / 10) || 0).toLocaleString('ko-KR')}만`).replace('-', '−');
  const lab = (k) => (unit === 'month' ? `${k.slice(2, 4)}/${k.slice(5)}` : k.slice(5).replace('-', '/'));
  const full = (k) => (unit === 'month' ? `${k.slice(0, 4)}년 ${+k.slice(5)}월` : unit === 'week' ? `${dayName(k)}부터 한 주` : dayName(k));
  const [W, L, R0, T, H1, GAP, H2, B] = [360, 50, 8, 10, 110, 44, 78, 22];
  const slot = (W - L - R0) / rows.length;
  const X = (i) => L + slot * (i + 0.5);
  const scale = (vals, top, h) => {
    const hi = Math.max(0, ...vals);
    const lo = Math.min(0, ...vals);
    const f = (v) => top + ((hi - v) / (hi - lo || 1)) * h;
    return { f, hi, lo };
  };
  const a = scale(rows.map((r) => r.sum), T, H1);
  const t2 = T + H1 + GAP;
  const b = scale(rows.map((r) => r.pnl), t2, H2);
  const axis = (x) => [...new Set([x.hi, 0, x.lo])].map((v) => ({ v, y: x.f(v) })).filter((m, i, all) => m.v === 0 || Math.abs(m.y - x.f(0)) > 12)
    .map((m) => `<line x1="${L}" x2="${W - R0}" y1="${m.y}" y2="${m.y}" stroke="var(--line)"/><text x="${L - 6}" y="${m.y + 4}" text-anchor="end" font-size="11" fill="var(--sub)">${m.v ? man(m.v) : '0'}</text>`).join('');
  const bw = Math.max(1, Math.min(24, slot - 2));
  const bar = (r, i) => {
    const [y, z] = [b.f(r.pnl), b.f(0)];
    const h = Math.max(1, Math.abs(z - y));
    const rr = Math.min(4, bw / 2, h);
    const x = X(i) - bw / 2;
    const d = r.pnl >= 0 ? `M${x} ${z}v${-(h - rr)}q0 ${-rr} ${rr} ${-rr}h${bw - 2 * rr}q${rr} 0 ${rr} ${rr}v${h - rr}z` : `M${x} ${z}v${h - rr}q0 ${rr} ${rr} ${rr}h${bw - 2 * rr}q${rr} 0 ${rr} ${-rr}v${-(h - rr)}z`;
    return `<path d="${d}" fill="${r.pnl >= 0 ? 'var(--up-mark)' : 'var(--down-mark)'}"/>`;
  };
  const line = rows.map((r, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${a.f(r.sum).toFixed(1)}`).join('');
  const marks = [...new Set([0, Math.floor((rows.length - 1) / 2), rows.length - 1])];
  const end = rows.length - 1;
  const H = t2 + H2 + B;
  const name = { day: '날짜별', week: '주별', month: '월별' }[unit];
  el.innerHTML = `<div class="k">누적 실현손익</div><div class="v"><span class="${cls(Math.round(s.pnl))}">${sgn(s.pnl)}원</span><small>매도 ${s.n}건 · ${s.win}승 ${s.loss}패</small></div>
    <svg viewBox="0 0 ${W} ${H}" role="img" tabindex="0" aria-label="누적 실현손익과 ${name} 실현손익. 누적 ${sgn(s.pnl)}원. 아래 표로 보기에 같은 값이 있습니다.">
      ${axis(a)}<path d="${line}L${X(end)} ${a.f(0)}L${X(0)} ${a.f(0)}Z" fill="var(--accent)" opacity=".1"/><path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${X(end)}" cy="${a.f(rows[end].sum)}" r="4" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/>
      <text x="0" y="${t2 - 16}" font-size="11" fill="var(--sub)">${name} 실현손익</text>${axis(b)}${rows.map(bar).join('')}
      ${marks.map((i) => `<text x="${X(i)}" y="${H - 5}" text-anchor="${rows.length > 2 && i === 0 ? 'start' : rows.length > 2 && i === end ? 'end' : 'middle'}" font-size="11" fill="var(--sub)">${lab(rows[i].k)}</text>`).join('')}
      <line data-x y1="${T}" y2="${t2 + H2}" stroke="var(--sub)" stroke-dasharray="3 3" hidden/><circle data-dot r="4.5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2" hidden/></svg>
    <div class="tip" hidden></div>
    <details><summary>표로 보기</summary><div class="tbl"><table><thead><tr><th>${{ day: '날짜', week: '주', month: '달' }[unit]}</th><th>매도</th><th>실현손익</th><th>누적</th></tr></thead><tbody>${[...rows].reverse().map((r) => `<tr><td>${esc(full(r.k))}</td><td>${r.n}건</td><td class="${cls(Math.round(r.pnl))}">${sgn(r.pnl)}</td><td>${sgn(r.sum)}</td></tr>`).join('')}</tbody></table></div></details>`;
  FLOW = { rows, X, y: (r) => a.f(r.sum), full, W, L, slot, at: -1 };
}
function flowPoint(i) {
  const el = $('flow');
  const [x, dot, tip] = ['[data-x]', '[data-dot]', '.tip'].map((q) => el.querySelector(q));
  if (!FLOW || !x) return;
  const on = i >= 0 && i < FLOW.rows.length;
  for (const m of [x, dot]) m.toggleAttribute('hidden', !on);
  tip.hidden = !on;
  FLOW.at = on ? i : -1;
  if (!on) return;
  const r = FLOW.rows[i];
  x.setAttribute('x1', FLOW.X(i));
  x.setAttribute('x2', FLOW.X(i));
  dot.setAttribute('cx', FLOW.X(i));
  dot.setAttribute('cy', FLOW.y(r));
  tip.innerHTML = `<b>${esc(FLOW.full(r.k))}</b><span class="${cls(Math.round(r.pnl))}">${sgn(r.pnl)}원</span> · ${r.n}건 ${r.win}승 ${r.loss}패<br>누적 ${sgn(r.sum)}원`;
  const box = el.querySelector('svg').getBoundingClientRect();
  const host = el.getBoundingClientRect();
  const px = box.left - host.left + (FLOW.X(i) / FLOW.W) * box.width;
  tip.style.left = `${Math.max(6, Math.min(px - tip.offsetWidth / 2, host.width - tip.offsetWidth - 6))}px`;
  tip.style.top = `${box.top - host.top - tip.offsetHeight - 2}px`;
}
function flowAt(e) {
  const svg = e.target.closest?.('#flow svg');
  if (!svg || !FLOW) return -1;
  const b = svg.getBoundingClientRect();
  return Math.max(0, Math.min(FLOW.rows.length - 1, Math.floor((((e.clientX - b.left) / b.width) * FLOW.W - FLOW.L) / FLOW.slot)));
}
$('flow').addEventListener('pointermove', (e) => flowPoint(flowAt(e)));
$('flow').addEventListener('pointerdown', (e) => flowPoint(flowAt(e)));
$('flow').addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') flowPoint(-1); });
$('flow').addEventListener('focusout', () => flowPoint(-1));
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#flow svg')) flowPoint(-1); });
$('flow').addEventListener('keydown', (e) => {
  if (!FLOW || !e.target.matches('svg') || !['ArrowLeft', 'ArrowRight', 'Escape'].includes(e.key)) return;
  e.preventDefault();
  const last = FLOW.rows.length - 1;
  flowPoint(e.key === 'Escape' ? -1 : FLOW.at < 0 ? last : Math.max(0, Math.min(last, FLOW.at + (e.key === 'ArrowRight' ? 1 : -1))));
});

// ---------- 보유 ----------
const priceKey = (p) => `${p.broker === '예시' ? '예시' : '내것'}|${p.code || p.name}`;
function renderHoldings() {
  const [acct, tag] = [$('h-acct').value, $('h-tag').value];
  const pos = book().pos.map((p) => {
    const now = store.prices()[priceKey(p)];
    return { ...p, now, tags: noteOf(p.rid).tags, val: now ? now.px * p.qty : p.cost };
  }).filter((p) => (!acct || acctKey(p) === acct) && (!tag || p.tags.includes(tag))).sort((a, b) => b.val - a.val);
  const sum = (v, k) => v.reduce((a, p) => a + p[k], 0);
  const [inv, val] = [sum(pos, 'cost'), sum(pos, 'val')];
  const priced = pos.filter((p) => p.now);
  const gain = sum(priced, 'val') - sum(priced, 'cost');
  const tile = (k, v, sub) => `<div class="card tile"><div class="k">${k}</div><div class="v">${v}<small>${sub}</small></div></div>`;
  $('hold-tiles').innerHTML = tile('투자금', `${won(inv)}원`, `${pos.length}종목`)
    + tile('평가손익', priced.length ? `<span class="${cls(Math.round(gain))}">${sgn(gain)}원</span>` : '—', priced.length ? `${pct(gain / sum(priced, 'cost'), 2)}${priced.length < pos.length ? ` · 현재가 적은 ${priced.length}종목만` : ''}` : '현재가를 적으면 나옵니다');
  $('hold-list').innerHTML = (pos.length ? tableHead(['종목', '주', '평단', '현재가', '평가손익']).replace('tb th', 'tb th hold').replace('columnheader">주', 'columnheader" class="n">주') : '') + pos.map((p) => {
    const g = p.val - p.cost;
    return `<details class="row"><summary class="tb hold"><span class="r-name">${esc(p.name)}</span><span class="n">${won(p.qty)}</span><span class="n">${money(p.cost / p.qty)}</span><span class="n">${p.now ? money(p.now.px) : '—'}</span>
      <span class="n ${p.now ? cls(Math.round(g)) : ''}">${p.now ? `<b>${sgn(g)}</b><small>${pct(g / p.cost)}</small>` : '—'}</span>
      <span class="r-sub sub"><span>${esc(acctKey(p))}</span><span>${won(p.val)}원</span><span>비중 ${((p.val / val) * 100).toFixed(1)}%</span><span>${Math.max(0, Math.round((Date.parse(localDay()) - Date.parse(p.first)) / 864e5))}일</span>${p.broker === '예시' ? '<span class="chip wait">예시</span>' : ''}${p.review ? chip('확인 필요') : ''}${p.tags.map((t) => `<span class="chip">#${esc(t)}</span>`).join('')}</span></summary>
      <div class="detail"><dl><dt>투자금</dt><dd>${won(p.cost)}원</dd><dt>비중</dt><dd>${((p.val / val) * 100).toFixed(1)}%</dd><dt>처음 산 날</dt><dd>${dayName(p.first)}</dd>${p.now ? `<dt>현재가</dt><dd>${won(p.now.px)}원 (${esc(p.now.d)}에 적음)</dd>` : ''}</dl>
      <label>현재가(원) · 비우면 지웁니다<input data-price="${esc(priceKey(p))}" inputmode="decimal" value="${p.now ? p.now.px : ''}"></label>${editor(p.rid)}</div></details>`;
  }).join('');
  if (!pos.length) $('hold-list').innerHTML = `<div class="empty">${acct || tag ? '조건에 맞는 종목이 없습니다.' : '보유 종목이 없습니다.'}</div>`;
  const m = new Map();
  for (const p of pos) for (const t of p.tags.length ? p.tags : ['태그 없음']) m.set(t, [...(m.get(t) || []), p]);
  $('hold-tags').innerHTML = m.size ? `<h2>전략별 보유</h2><div class="card tbl"><table><thead><tr><th>전략</th><th>종목</th><th>투자금</th><th>비중</th><th>평가손익</th></tr></thead><tbody>${[...m].sort((a, b) => sum(b[1], 'val') - sum(a[1], 'val')).map(([t, v]) => {
    const q = v.filter((p) => p.now);
    const g = sum(q, 'val') - sum(q, 'cost');
    return `<tr><td>${esc(t)}</td><td>${v.length}</td><td>${won(sum(v, 'cost'))}</td><td>${((sum(v, 'val') / val) * 100).toFixed(1)}%</td><td class="${cls(Math.round(g))}">${q.length ? sgn(g) : '—'}</td></tr>`;
  }).join('')}</tbody></table></div>` : '';
}

// ---------- 결과 ----------
function tradeRow(t) {
  return `<details class="row"><summary class="tb"><span><b>${esc(shortDay(t.d))}</b></span><span class="r-name">${esc(t.name)}</span><span class="n">${won(t.qty)}</span><span class="n">${money(t.avg)}</span><span class="n">${money(t.px)}</span>
    <span class="n ${cls(Math.round(t.pnl))}"><b>${sgn(t.pnl)}</b><small>${pct(t.ret)}</small></span>
    <span class="r-sub sub"><span>${esc(acctKey(t))}</span><span>보유 ${t.days}일</span>${t.src === '예시' ? '<span class="chip wait">예시</span>' : ''}${t.reason ? `<span class="chip ${t.reason === '전날 잔고' ? 'warn' : ''}">${esc(t.reason)}</span>` : ''}${t.status !== '확정' ? chip(t.status) : ''}${tagChips(noteOf(t.rid))}</span></summary>
    <div class="detail"><dl><dt>판 날</dt><dd>${dayName(t.d)} ${esc(clockText(t.t))}</dd><dt>산 금액</dt><dd>${won(t.basis)}원</dd><dt>판 금액</dt><dd>${won(t.px * t.qty)}원</dd>
    <dt>비용 전</dt><dd>${sgn(t.gross)}원</dd><dt>수수료·세금</dt><dd>${won(t.cost)}원 (매수 수수료 포함)</dd>${demoInfo(t.rid)}</dl>${editor(t.rid)}</div></details>`;
}
// 결과 탭의 요약과 목록은 같은 조건으로 거른 같은 거래를 쓴다
function picked() {
  const [acct, re, w] = ['t-acct', 't-reason', 't-win'].map((id) => $(id).value);
  const range = periodRange($('t-period').value, localDay(), $('t-from').value, $('t-to').value);
  return { acct, range, narrowed: Boolean(re || w), tr: book().trades.filter((t) => inPeriod(t.d, range) && (!acct || acctKey(t) === acct) && (!re || t.reason === re) && (!w || (w === 'w') === (t.pnl > 0))) };
}
function renderResult() {
  const p = picked();
  renderStats(p);
  const [a, b] = p.range;
  const dot = (d) => d.replaceAll('-', '.');
  $('t-range').hidden = $('t-period').value !== 'custom';
  $('t-note').hidden = !$('t-period').value;
  $('t-note').textContent = a || b ? `${a === b ? dot(a) : `${a ? dot(a) : '처음'} ~ ${b ? dot(b) : '지금'}`}에 판 거래 ${p.tr.length}건 · 거래한 날 ${new Set(p.tr.map((t) => t.d)).size}일` : '첫날이나 끝날을 골라 주세요. 한쪽만 골라도 됩니다.';
  renderTrades([...p.tr].reverse());
  $('stat-body').hidden = subView !== 'sum';
  $('trade-box').hidden = subView !== 'list';
  document.querySelectorAll('[data-sub]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sub === subView)));
}
function renderTrades(list) {
  $('trade-list').innerHTML = list.length ? `<div class="card">${tableHead(['판 날', '종목', '주', '매수가', '매도가', '손익'])}${list.map(tradeRow).join('')}</div>` : '<div class="card empty">보여 줄 거래가 없습니다.</div>';
}

// ---------- 결과 요약 ----------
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
// 휴대폰(약 325px 폭)에서 520 폭 그림이 0.6배로 줄어도 글자가 읽히게 크게 쓰고, 막대가 많으면 글자를 건너뛴다(금액은 막대를 누르면 나오는 title 에 남김)
function bars(rows, label, name) {
  const [W, H, B] = [520, 220, 30];
  const mx = Math.max(1, ...rows.map((r) => Math.abs(r.pnl)));
  const top = rows.some((r) => r.pnl > 0) ? Math.max(0, ...rows.map((r) => r.pnl)) : 0;
  const low = Math.min(0, ...rows.map((r) => r.pnl));
  const k = (H - B - 56) / (top - low || mx);
  const zero = 28 + top * k;
  const slot = W / rows.length;
  const bw = Math.min(70, slot * 0.62);
  const short = rows.length > 4;
  const step = Math.ceil(rows.length / 6);
  const fs = rows.length > 4 ? 18 : 20;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${name}"><line x1="0" x2="${W}" y1="${zero}" y2="${zero}" stroke="var(--line)"/>${rows.map((r, i) => {
    const h = Math.max(1, Math.abs(r.pnl) * k);
    const x = slot * (i + 0.5);
    const c = r.pnl >= 0 ? 'var(--up)' : 'var(--down)';
    const show = (rows.length - 1 - i) % step === 0;
    return `<rect x="${x - bw / 2}" y="${r.pnl >= 0 ? zero - h : zero}" width="${bw}" height="${h}" rx="3" fill="${r.pnl >= 0 ? 'var(--up-mark)' : 'var(--down-mark)'}"><title>${esc(label(r.k))} ${sgn(r.pnl)}원</title></rect>${show ? `<text x="${x}" y="${r.pnl >= 0 ? zero - h - 6 : zero + h + fs}" text-anchor="middle" font-size="${fs}" font-weight="600" fill="${c}">${short ? man1(r.pnl) : sgn(r.pnl)}</text><text x="${x}" y="${H - 6}" text-anchor="middle" font-size="17" fill="var(--sub)">${label(r.k)}</text>` : ''}`;
  }).join('')}</svg>`;
}
function curve(range) {
  const run = (k) => {
    const t = buildBook(DEMO.fills, FEE[k]).trades;
    const days = groupBy(t.filter((x) => inPeriod(x.d, range)), (x) => x.d);
    // 기간을 정하면 그 첫날 직전의 계좌 금액에서 시작한다
    const start = DEMO.start + t.filter((x) => range[0] && x.d < range[0]).reduce((s, x) => s + x.pnl, 0);
    return { days, start, eq: days.reduce((o, x) => [...o, o.at(-1) + x.pnl], [start]), mdd: drawdown(start, days.map((x) => x.pnl)).mdd };
  };
  const [a, b] = [run('mock'), run('real')];
  if (!a.days.length) return '';
  const lo = Math.min(...a.eq, ...b.eq);
  const hi = Math.max(...a.eq, ...b.eq);
  const [W, H, L, R, T, Bt] = [520, 220, 56, 60, 14, 26];
  const X = (i) => L + (i / (a.eq.length - 1)) * (W - L - R);
  const Y = (v) => T + ((hi - v) / (hi - lo || 1)) * (H - T - Bt);
  const man = (v) => `${(Math.round(v / 1e4) || 0).toLocaleString('ko-KR')}만`;
  const path = (v) => v.map((e, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(e).toFixed(1)}`).join('');
  const step = ([10, 20, 50, 100, 200, 500].find((s) => (hi - lo) / 1e4 / s <= 5) || 1000) * 1e4;
  let g = '';
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="var(--sub)">${man(v)}</text>`;
  const marks = [...new Set([1, Math.ceil(a.days.length / 2), a.days.length])].map((i) => `<text x="${X(i)}" y="${H - 6}" text-anchor="middle" font-size="11" fill="var(--sub)">${a.days[i - 1].k.slice(5).replace('-', '/')}</text>`).join('');
  return `<h2>데모 계좌 흐름</h2><div class="card chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="데모 계좌 ${man(a.start)}에서 모의 수수료 ${man(a.eq.at(-1))}, 실거래 수수료 ${man(b.eq.at(-1))}">${g}${marks}
    <path d="${path(b.eq)}" fill="none" stroke="var(--ok)" stroke-width="2"/><path d="${path(a.eq)}" fill="none" stroke="var(--down)" stroke-width="2"/>
    <text x="${W - R + 5}" y="${Y(b.eq.at(-1)) + 4}" font-size="12" font-weight="600" fill="var(--ok)">${man(b.eq.at(-1))}</text><text x="${W - R + 5}" y="${Y(a.eq.at(-1)) + 4}" font-size="12" font-weight="600" fill="var(--down)">${man(a.eq.at(-1))}</text></svg>
    <div class="legend"><span><i style="background:var(--down)"></i>모의 수수료(각 0.35%) · 낙폭 ${pct(a.mdd)}</span><span><i style="background:var(--ok)"></i>실거래 수수료(각 0.015%) · 낙폭 ${pct(b.mdd)}</span></div></div>`;
}
function renderStats({ acct: sa, narrowed, tr, range }) {
  const s = summary(tr);
  const div = allCash().filter((c) => c.kind === '배당' && inPeriod(c.d, range) && (!sa || acctKey(c) === sa)).reduce((a, c) => a + c.amt, 0);
  const tile = (k, v, sub) => `<div class="card tile"><div class="k">${k}</div><div class="v">${v}<small>${sub}</small></div></div>`;
  $('stat-tiles').innerHTML = tile('실현손익', `<span class="${cls(s.pnl)}">${sgn(s.pnl)}</span>`, `수수료·세금 ${won(s.cost)}원 포함`)
    + tile('승률', `${s.n ? Math.round((s.win / s.n) * 100) : 0}%`, `${s.win}승 ${s.loss}패`)
    + tile('평균 이익 / 손실', `<span class="up">${sgn(s.avgWin)}</span> / <span class="down">${sgn(s.avgLoss)}</span>`, `건당 ${pct(s.ret, 2)}`)
    + tile('손익비', s.avgLoss && s.avgWin ? (s.avgWin / -s.avgLoss).toFixed(2) : '—', narrowed ? '거른 거래만' : `배당 ${won(div)}원`);
  if (!tr.length) {
    $('stat-body').innerHTML = `<div class="card empty">${sa || narrowed || range[0] || range[1] ? '조건에 맞는 거래가 없습니다.' : '아직 판 기록이 없습니다.'}</div>`;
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
    demo.length && !narrowed ? `<div>${curve(range)}</div>` : '',
    `<div><h2>월별 실현손익</h2><div class="card chart">${bars(groupBy(tr, (t) => t.d.slice(0, 7)).sort(asc), (k) => `${+k.slice(5)}월`, '월별 실현손익')}</div></div>`,
    `<div><h2>날짜별 실현손익${days.length === 12 ? ' (최근 12일)' : ''}</h2><div class="card chart">${bars(days, (k) => k.slice(5).replace('-', '/'), '날짜별 실현손익')}</div></div>`,
    table('전략 태그별', groupBy(tr, (t) => (noteOf(t.rid).tags.length ? noteOf(t.rid).tags : ['태그 없음'])).sort((a, b) => b.pnl - a.pnl), '전략'),
    table('증권사·계좌별', groupBy(tr, acctKey), '계좌'),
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
  $('demo-days').innerHTML = [...DEMO.days].reverse().map((x) => `<div class="item"><div>${dayName(x.d)}<div class="r-sub">${esc(demoDay(x))}</div></div></div>`).join('');
  $('alert-list').innerHTML = [...DEMO.alerts].reverse().map((a) => `<div class="item"><div>${esc(a.txt)}<div class="r-sub">${esc(a.t)}</div></div></div>`).join('') || '<div class="empty">경고가 없습니다.</div>';
}
$('note-add').addEventListener('click', () => {
  const r = fromNotes($('note-text').value, { codes: codeMap(), acct: $('note-acct').value, existing: myFills(), existingCash: store.cash().filter((c) => !isSample(c)) });
  if (!r.log.length) {
    $('note-out').textContent = '붙여넣은 문구가 없습니다.';
    return;
  }
  keepNotes(() => store.add(r));
  $('note-text').value = '';
  const n = (k) => r.log.filter((x) => x.res === k).length;
  $('note-out').textContent = ['반영', '배당', '확인 필요', '합침', '무시'].filter(n).map((k) => `${k} ${n(k)}건`).join(' · ') + (r.flipped ? ' · 최신이 위인 순서로 보고 아래 줄부터 넣었습니다' : '');
  renderAll();
});
// 파일의 줄을 왜 못 읽었는지 쉬운 말로
const WHY = { 일자: '일자가 2026-12-05 꼴이 아님', 시각: '시각이 09:03:11 꼴이 아님', 구분: '구분이 매수·매도가 아님', 수량: '수량이 0 보다 큰 수가 아님', 단가: '단가가 0 보다 큰 수가 아님' };
$('csv-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const buf = await file.arrayBuffer();
  let text = new TextDecoder('utf-8').decode(buf);
  if (text.includes('�')) text = new TextDecoder('euc-kr').decode(buf);
  const r = fromCsv(text, myFills(), localDay());
  if (!r.error) keepNotes(() => store.add(r), r.pairs);
  $('csv-out').textContent = r.error ? `넣지 않았습니다. ${r.error}` : `확정 ${r.fills.length}건(잠정에서 바뀐 것 ${r.replace.length}건) · 이미 있던 체결 ${r.dup}건${r.bad.length ? ` · 읽지 못한 줄 ${r.bad.length}개(${r.bad.slice(0, 5).map((x) => `${x}번째: ${WHY[r.why[x]] || r.why[x]}`).join(', ')}). 그 줄을 고쳐 같은 파일을 다시 넣으면 빠진 줄만 더해집니다` : ''}`;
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
  const prev = store.dump();
  try {
    store.restore(t);
  } catch (err) {
    $('bk-out').textContent = `백업 내용이 아닙니다${err.userText ? `(${err.userText})` : ''}. 바뀐 것은 없습니다.`;
    return;
  }
  try {
    renderAll();
    $('bk-out').textContent = '되돌렸습니다.';
  } catch {
    // 화면에 못 그리는 백업이면 원래 기록으로 되돌린다
    store.restore(prev);
    renderAll();
    $('bk-out').textContent = '이 백업은 화면에 그리지 못해 되돌리지 않았습니다. 지금 기록은 그대로입니다.';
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
      keepNotes(() => store.remove(b.dataset.del));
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

$('sample-hide').addEventListener('click', () => {
  store.hideSample(!store.sampleHidden());
  renderAll();
});
$('sample-del').addEventListener('click', (e) => {
  const b = e.currentTarget;
  if (!b.dataset.sure) {
    b.dataset.sure = '1';
    b.textContent = '정말 지우기';
    return;
  }
  delete b.dataset.sure;
  b.textContent = '예시 지우기';
  store.removeSample();
  renderAll();
});
document.addEventListener('change', (e) => {
  if (!e.target.matches('[data-price]')) return;
  const px = toN(e.target.value);
  if (e.target.value.trim() && !(px > 0)) {
    e.target.value = '';
    e.target.placeholder = '숫자로 적어 주세요';
    return;
  }
  store.setPrice(e.target.dataset.price, px, localDay());
  renderHoldings();
  showBanner();
});

// ---------- 틀 ----------
function showBanner(text = '') {
  const t = text || loadError || (store.ok() ? '' : '이 기기에 저장하지 못했습니다. 백업을 받아 두고 저장 공간과 사생활 보호 모드를 확인해 주세요.');
  $('banner').hidden = !t;
  $('banner').textContent = t;
  const has = extra.hasSample();
  $('sample-bar').hidden = !has;
  $('sample-text').textContent = store.sampleHidden() ? '예시 기록을 숨겼습니다. 지금은 내 기록만 셉니다.' : '지어낸 예시 기록이 함께 보입니다. 합계에도 들어갑니다.';
  $('sample-hide').textContent = store.sampleHidden() ? '예시 보기' : '예시 숨기기';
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
  set('t-acct', '계좌 전체', f.map(acctKey));
  set('r-acct', '계좌 전체', f.map(acctKey));
  const held = book().pos;
  set('h-acct', '계좌 전체', held.map(acctKey));
  set('h-tag', '전략 전체', held.flatMap((p) => noteOf(p.rid).tags));
  set('t-reason', '매도 전체', book().trades.map((t) => t.reason));
  $('names').innerHTML = [...new Set(f.map((x) => x.name))].map((x) => `<option value="${esc(x)}"></option>`).join('');
}
function renderAll() {
  fillSelects();
  renderFills();
  renderHoldings();
  renderResult();
  renderInbox();
  extra.check();
  extra.renderSignals();
  extra.renderCustom();
  showBanner();
}
function show() {
  const h = location.hash.slice(1) === 'stats' ? 'trades' : location.hash.slice(1); // 옛 성적표 주소
  const v = VIEWS.includes(h) ? h : allFills().length || store.started() ? 'fills' : 'guide';
  VIEWS.forEach((x) => { $(`v-${x}`).hidden = x !== v; });
  document.querySelectorAll('a[data-view]').forEach((a) => (a.dataset.view === v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  renderAll();
  window.scrollTo(0, 0);
}
['f-period', 'f-from', 'f-to', 'f-broker', 'f-acct', 'f-status'].forEach((id) => $(id).addEventListener('change', renderFills));
$('f-q').addEventListener('input', renderFills);
['h-acct', 'h-tag'].forEach((id) => $(id).addEventListener('change', renderHoldings));
['t-period', 't-from', 't-to', 't-acct', 't-reason', 't-win'].forEach((id) => $(id).addEventListener('change', renderResult));
document.querySelectorAll('[data-sub]').forEach((b) => b.addEventListener('click', () => {
  subView = b.dataset.sub;
  renderResult();
}));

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
// 내 판에는 예시(ETF·전략·보유)를 처음 한 번 넣어 둔다. 지우면 다시 넣지 않는다.
if (PERSONAL && !store.sampleSeen()) store.addSample(sampleData(localDay()));
window.addEventListener('hashchange', show);
show();
