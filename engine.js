// 체결 목록 -> 보유(이동평균) · 결과(매도마다 한 줄) · 성적. 화면과 저장소를 모르는 순수 계산.
export const TAX = 0.002;
export const FEE = { mock: 0.0035, real: 0.00015 }; // 모의투자 각 0.35% · 온라인 실거래 각 0.015%
// ETF·ETN 은 매도 세금이 없다. 운용사 이름 뒤에 빈칸이 와야 ETF 로 본다('SOL바이오'·'HK이노엔' 같은 주식과 가르려고).
// 긴 이름은 'KODEX200' 처럼 숫자가 바로 붙어도 본다. 여기 없는 운용사의 ETF 는 세금 칸에 0 을 적으면 된다.
const ETF_RE = /^(KODEX|TIGER|PLUS|RISE|ACE|SOL|HANARO|KIWOOM|KOSEF|ARIRANG|KBSTAR|TIMEFOLIO|TIME|KoAct|KOACT|BNK|UNICORN|TRUSTON|HK|KCGI|DAISHIN343|WON|1Q|FOCUS|마이다스|에셋플러스|파워) |^(KODEX|TIGER|HANARO|KIWOOM|KOSEF|ARIRANG|KBSTAR|TIMEFOLIO)\d/;
const ETN_RE = /(^|[^A-Za-z])ETN([^A-Za-z]|$)/;
export const noTax = (name) => ETF_RE.test(`${name} `) || ETN_RE.test(name);
export const acctKey = (f) => `${f.broker} ${f.acct}`;
const floor10 = (v) => Math.floor(v / 10 + 1e-9) * 10;

export function costOf(f, demoRate = FEE.mock) {
  const amt = f.qty * f.px;
  const rate = f.acct === '모의' ? demoRate : FEE.real;
  return {
    amt,
    fee: f.fee ?? floor10(amt * rate), // 10원 미만 버림
    tax: f.tax ?? (f.side === '매도' && !noTax(f.name) ? Math.floor(amt * TAX + 1e-9) : 0),
    est: f.fee === undefined || (f.side === '매도' && f.tax === undefined),
  };
}

export function sellReason(f, firstDay) {
  if (f.kind === '지정가') return '익절';
  if (!f.kind) return '';
  if (f.d !== firstDay) return '전날 잔고';
  if (f.t >= '15:20') return '종가 동시호가';
  if (f.t >= '15:15') return '장중 정리';
  return '시장가';
}

// 시각을 모르는 체결(빈칸 = 00:00:00)은 그날 산 것을 맨 앞, 판 것을 맨 뒤로 본다. 같은 시각이면 넣은 순서.
const clock = (f) => (!f.t || f.t === '00:00:00' ? (f.side === '매수' ? '00:00:00' : '99:99:99') : f.t);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const byTime = (a, b) => cmp(a.d, b.d) || cmp(clock(a), clock(b)) || a.id.localeCompare(b.id, 'en', { numeric: true });

// demoRate: 모의 계좌에 물릴 수수료율. 실거래 계좌는 늘 실거래 수수료.
// rid = 계좌|처음 산 날|종목. 산 것과 판 것이 같은 rid 를 나눠 가져 태그·메모를 함께 쓴다.
// 같은 날 다 팔고 다시 사면 그 왕복만 뒤에 #2, #3 을 붙인다(겹치지 않는 rid 는 예전과 똑같다).
// 소수 수량(0.1+0.2주 등)은 아주 작은 오차가 남으므로 그 안의 차이는 같은 수량으로 본다.
const EPS = 1e-9;
export function buildBook(fills, demoRate = FEE.mock) {
  const pos = new Map();
  const ridOf = new Map();
  const used = new Set();
  const trades = [];
  const orphans = [];
  for (const f of [...fills].sort(byTime)) {
    const code = f.code || f.name;
    const k = `${acctKey(f)}|${code}`;
    const c = costOf(f, demoRate);
    let p = pos.get(k);
    if (f.side === '매수') {
      if (!p) {
        const base = `${acctKey(f)}|${f.d}|${code}`;
        let rid = base;
        for (let i = 2; used.has(rid); i++) rid = `${base}#${i}`;
        used.add(rid);
        p = { rid, broker: f.broker, acct: f.acct, code: f.code, name: f.name, first: f.d, qty: 0, cost: 0, fee: 0, review: false };
        pos.set(k, p);
      }
      p.qty += f.qty;
      p.cost += c.amt;
      p.fee += c.fee;
      if (f.status === '확인 필요') p.review = true;
      ridOf.set(f.id, p.rid);
      continue;
    }
    const have = p ? p.qty : 0;
    const q = p && f.qty > have && f.qty - have <= EPS * Math.max(1, f.qty) ? f.qty : Math.min(f.qty, have);
    if (f.qty - q > EPS * Math.max(1, f.qty)) orphans.push({ ...f, qty: f.qty - q }); // 산 기록이 없는 매도
    if (!q) {
      ridOf.set(f.id, `${acctKey(f)}|${f.d}|${code}`);
      continue;
    }
    ridOf.set(f.id, p.rid);
    const part = q / f.qty;
    const basis = (p.cost * q) / p.qty;
    const feeIn = (p.fee * q) / p.qty;
    const cost = feeIn + (c.fee + c.tax) * part;
    const gross = c.amt * part - basis;
    trades.push({ ...f, qty: q, rid: p.rid, first: p.first, avg: basis / q, basis, gross, cost, pnl: gross - cost, ret: (gross - cost) / basis,
      days: Math.round((Date.parse(f.d) - Date.parse(p.first)) / 864e5), reason: f.reason || sellReason(f, p.first) });
    p.qty -= q;
    p.cost -= basis;
    p.fee -= feeIn;
    if (p.qty <= EPS * Math.max(1, q)) pos.delete(k);
  }
  return { pos: [...pos.values()], trades, orphans, ridOf };
}

export function summary(t) {
  const total = (v, k) => v.reduce((a, r) => a + r[k], 0);
  const avg = (v, k) => (v.length ? total(v, k) / v.length : 0);
  const win = t.filter((r) => r.pnl > 0);
  const loss = t.filter((r) => r.pnl <= 0);
  return { n: t.length, pnl: total(t, 'pnl'), cost: total(t, 'cost'), win: win.length, loss: loss.length, ret: avg(t, 'ret'), avgWin: avg(win, 'pnl'), avgLoss: avg(loss, 'pnl') };
}

export function groupBy(trades, key) {
  const m = new Map();
  for (const r of trades) {
    for (const k of [].concat(key(r))) {
      if (k === null || k === undefined || k === '') continue;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    }
  }
  return [...m].map(([k, v]) => ({ k, ...summary(v) }));
}

export function drawdown(start, steps) {
  let e = start;
  let pk = start;
  let mdd = 0;
  for (const s of steps) {
    e += s;
    pk = Math.max(pk, e);
    mdd = Math.min(mdd, e / pk - 1);
  }
  return { end: e, mdd };
}

// 기간 이름 -> [첫날, 끝날]. 빈 칸은 끝이 없다는 뜻. 한 주는 월요일에 시작한다.
export function periodRange(kind, today, from = '', to = '') {
  const iso = (x) => x.toISOString().slice(0, 10);
  const at = (n) => iso(new Date(Date.parse(today) - n * 864e5));
  const [y, m] = today.split('-').map(Number);
  switch (kind) {
    case 'today': return [today, today];
    case 'week': return [at((new Date(Date.parse(today)).getUTCDay() + 6) % 7), today];
    case 'lastweek': {
      const n = (new Date(Date.parse(today)).getUTCDay() + 6) % 7;
      return [at(n + 7), at(n + 1)];
    }
    case 'month': return [`${today.slice(0, 7)}-01`, today];
    case 'lastmonth': return [iso(new Date(Date.UTC(y, m - 2, 1))), iso(new Date(Date.UTC(y, m - 1, 0)))];
    case 'd30': return [at(29), today];
    case 'd90': return [at(89), today];
    case 'year': return [`${y}-01-01`, today];
    case 'custom': return from && to && from > to ? [to, from] : [from, to];
    default: return ['', ''];
  }
}
export const inPeriod = (d, [a, b]) => (!a || d >= a) && (!b || d <= b);

// 날짜별 실현손익과 누적. 막대가 너무 많아지면 주(월요일)·달로 묶는다.
export function flow(trades, max = 60) {
  const iso = (x) => x.toISOString().slice(0, 10);
  const keys = {
    day: (d) => d,
    week: (d) => iso(new Date(Date.parse(d) - ((new Date(Date.parse(d)).getUTCDay() + 6) % 7) * 864e5)),
    month: (d) => d.slice(0, 7),
  };
  const pack = (unit) => groupBy(trades, (t) => keys[unit](t.d)).sort((a, b) => a.k.localeCompare(b.k));
  const unit = ['day', 'week'].find((u) => pack(u).length <= max) || 'month';
  let sum = 0;
  return { unit, rows: pack(unit).map((r) => { sum += r.pnl; return { ...r, sum }; }) };
}

// 처음 사서 다 팔 때까지를 한 줄로. 산 것·판 것의 평균가와 수량, 실현손익.
export function roundsOf(fills, b) {
  const m = new Map();
  const left = new Map(b.pos.map((p) => [p.rid, p]));
  const done = new Map();
  for (const t of b.trades) done.set(t.rid, [...(done.get(t.rid) || []), t]);
  for (const f of [...fills].sort(byTime)) {
    const rid = b.ridOf.get(f.id);
    let r = m.get(rid);
    if (!r) {
      r = { rid, broker: f.broker, acct: f.acct, code: f.code, name: f.name, first: f.d, last: f.d, bq: 0, buy: 0, sq: 0, sell: 0, fills: [], key: '' };
      m.set(rid, r);
    }
    r.fills.push(f);
    r.last = f.d;
    r.key = f.d + f.t + f.id;
    if (f.side === '매수') {
      r.bq += f.qty;
      r.buy += f.qty * f.px;
    } else {
      r.sq += f.qty;
      r.sell += f.qty * f.px;
    }
  }
  return [...m.values()].map((r) => {
    const t = done.get(r.rid) || [];
    const basis = t.reduce((a, x) => a + x.basis, 0);
    const pnl = t.reduce((a, x) => a + x.pnl, 0);
    return { ...r, left: left.get(r.rid)?.qty || 0, trades: t, buyAvg: r.bq ? r.buy / r.bq : 0, sellAvg: r.sq ? r.sell / r.sq : 0, pnl, ret: basis ? pnl / basis : 0, cost: t.reduce((a, x) => a + x.cost, 0) };
  }).sort((a, c) => c.key.localeCompare(a.key));
}

// 바꾸기 전후의 rid(체결 id -> rid)를 견줘 태그·메모를 옮길 [옛 rid, 새 rid] 목록을 만든다.
// pairs: 새 체결 id -> 그것이 갈아 끼운 옛 체결 id(파일이 알림의 잠정을 확정으로 바꿀 때).
// 옛 rid 가 새 rid 하나로만 바뀌고, 바뀐 뒤 옛 rid 를 쓰는 체결이 없을 때만 옮긴다(갈라지면 그대로 둔다).
export function ridMoves(before, after, pairs = {}) {
  const to = new Map();
  const still = new Set(after.values());
  for (const [id, rid] of after) {
    const old = before.get(id) ?? before.get(pairs[id]);
    if (!old || old === rid || still.has(old)) continue;
    if (!to.has(old)) to.set(old, new Set());
    to.get(old).add(rid);
  }
  return [...to].filter(([, s]) => s.size === 1).map(([old, s]) => [old, [...s][0]]);
}

// 화면에 쓰는 숫자 꼴. 반올림해서 0 이 되면 부호를 떼어 '−0'·'−0.0%' 가 나오지 않게 한다.
export const won = (n) => (Math.round(n) || 0).toLocaleString('ko-KR');
export const sgn = (n) => `${Math.round(n) > 0 ? '+' : ''}${won(n)}`.replace('-', '−');
const fixed = (v, k) => {
  const r = Number(v.toFixed(k)) || 0;
  return `${r > 0 ? '+' : ''}${r.toFixed(k)}`.replace('-', '−');
};
export const pct = (n, k = 1) => `${fixed(n * 100, k)}%`;
export const pp = (v) => `${fixed(v, 2)}%`;
// 만 원 단위(소수 한 자리). 부호는 붙이지 않고 음수만 −
export const man1 = (v) => `${(Number((v / 1e4).toFixed(1)) || 0).toFixed(1).replace('-', '−')}만`;
