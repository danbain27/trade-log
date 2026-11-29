// 체결 목록 -> 보유(이동평균) · 결과(매도마다 한 줄) · 성적. 화면과 저장소를 모르는 순수 계산.
export const TAX = 0.002;
export const FEE = { mock: 0.0035, real: 0.00015 }; // 모의투자 각 0.35% · 온라인 실거래 각 0.015%
const ETF_RE = /^(KODEX|TIGER|PLUS|RISE|ACE|SOL|HANARO|KIWOOM|KOSEF|ARIRANG|KBSTAR|TIMEFOLIO|WON|1Q|FOCUS) /;
export const acctKey = (f) => `${f.broker} ${f.acct}`;
const floor10 = (v) => Math.floor(v / 10 + 1e-9) * 10;

export function costOf(f, demoRate = FEE.mock) {
  const amt = f.qty * f.px;
  const rate = f.acct === '모의' ? demoRate : FEE.real;
  return {
    amt,
    fee: f.fee ?? floor10(amt * rate), // 10원 미만 버림
    tax: f.tax ?? (f.side === '매도' && !ETF_RE.test(`${f.name} `) ? Math.floor(amt * TAX + 1e-9) : 0),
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

// demoRate: 모의 계좌에 물릴 수수료율. 실거래 계좌는 늘 실거래 수수료.
// rid = 계좌|처음 산 날|종목. 산 것과 판 것이 같은 rid 를 나눠 가져 태그·메모를 함께 쓴다.
export function buildBook(fills, demoRate = FEE.mock) {
  const pos = new Map();
  const ridOf = new Map();
  const trades = [];
  const orphans = [];
  for (const f of [...fills].sort((a, b) => (a.d + a.t + a.id).localeCompare(b.d + b.t + b.id))) {
    const code = f.code || f.name;
    const k = `${acctKey(f)}|${code}`;
    const c = costOf(f, demoRate);
    let p = pos.get(k);
    if (f.side === '매수') {
      if (!p) {
        p = { rid: `${acctKey(f)}|${f.d}|${code}`, broker: f.broker, acct: f.acct, code: f.code, name: f.name, first: f.d, qty: 0, cost: 0, fee: 0, review: false };
        pos.set(k, p);
      }
      p.qty += f.qty;
      p.cost += c.amt;
      p.fee += c.fee;
      if (f.status === '확인 필요') p.review = true;
      ridOf.set(f.id, p.rid);
      continue;
    }
    const q = Math.min(f.qty, p ? p.qty : 0);
    if (q < f.qty) orphans.push({ ...f, qty: f.qty - q }); // 산 기록이 없는 매도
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
    if (!p.qty) pos.delete(k);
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
