// 신호: 쓰는 사람이 정한 규칙을 자기 기록에 대어 본다. 시세를 보지 않고, 무엇을 사거나 팔라고 하지 않는다.
import { acctKey, groupBy } from './engine.js';

const w0 = (n) => Math.round(n).toLocaleString('ko-KR');
const p1 = (n) => `${(n * 100).toFixed(1)}%`;
const before = (d, n) => new Date(Date.parse(d) - n * 864e5).toISOString().slice(0, 10);

// run(ctx, v) -> [{ key: 같은 신호를 한 번만 알리기 위한 표식, text }]
export const METRICS = {
  dayPnl: { label: '오늘 실현손익이', unit: '원 이하', value: -100000, sign: -1, run: (c, v) => {
    const s = c.trades.filter((t) => t.d === c.today).reduce((a, t) => a + t.pnl, 0);
    return s < 0 && s <= v ? [{ key: c.today, text: `오늘 실현손익 ${w0(s)}원` }] : [];
  } },
  monthPnl: { label: '이번 달 실현손익이', unit: '원 이하', value: -500000, sign: -1, run: (c, v) => {
    const s = c.trades.filter((t) => t.d.slice(0, 7) === c.today.slice(0, 7)).reduce((a, t) => a + t.pnl, 0);
    return s < 0 && s <= v ? [{ key: c.today.slice(0, 7), text: `${+c.today.slice(5, 7)}월 실현손익 ${w0(s)}원` }] : [];
  } },
  dayCount: { label: '오늘 산 횟수가', unit: '번 이상', value: 5, sign: 1, run: (c, v) => {
    const n = c.fills.filter((f) => f.d === c.today && f.side === '매수').length;
    return n >= v ? [{ key: c.today, text: `오늘 매수 ${n}번` }] : [];
  } },
  losses: { label: '연속 손실이', unit: '번 이상', value: 3, sign: 1, run: (c, v) => {
    let n = 0;
    while (n < c.trades.length && c.trades[c.trades.length - 1 - n].pnl < 0) n++;
    // 손실이 이어지는 동안은 같은 신호다: 이어진 손실의 첫 매도를 표식으로 쓴다
    return n >= v ? [{ key: c.trades[c.trades.length - n].id, text: `${n}번 연속 손실` }] : [];
  } },
  winRate: { label: '최근 20번 매도의 승률이', unit: '% 이하', value: 40, sign: 1, run: (c, v) => {
    const x = c.trades.slice(-20);
    const r = x.filter((t) => t.pnl > 0).length / (x.length || 1);
    return x.length === 20 && r * 100 <= v ? [{ key: c.today, text: `최근 20번 승률 ${p1(r)}` }] : [];
  } },
  holdDays: { label: '종목을 들고 있은 지', unit: '일 이상', value: 30, sign: 1, run: (c, v) => c.pos
    .map((p) => ({ p, n: Math.round((Date.parse(c.today) - Date.parse(p.first)) / 864e5) }))
    .filter((x) => x.n >= v).map((x) => ({ key: x.p.rid, text: `${x.p.name} 보유 ${x.n}일` })) },
  weight: { label: '한 종목 비중이', unit: '% 이상', value: 40, sign: 1, run: (c, v) => {
    const inv = c.pos.reduce((a, p) => a + p.cost, 0);
    return c.pos.length < 2 ? [] : c.pos.filter((p) => (p.cost / inv) * 100 >= v).map((p) => ({ key: p.rid, text: `${p.name} 비중 ${p1(p.cost / inv)}` }));
  } },
  mistake: { label: '최근 7일 같은 실수 태그가', unit: '번 이상', value: 2, sign: 1, run: (c, v) => {
    const from = before(c.today, 6);
    const n = {};
    for (const r of new Set(c.fills.filter((f) => f.d >= from).map((f) => c.ridOf.get(f.id)))) for (const m of c.note(r).mistakes) n[m] = (n[m] || 0) + 1;
    return Object.entries(n).filter(([, k]) => k >= v).map(([m, k]) => ({ key: `${m}|${c.today}`, text: `최근 7일 '${m}' ${k}번` }));
  } },
  tagRet: { label: '한 전략의 최근 10번 건당 수익률이', unit: '% 이하', value: -1, sign: -1, run: (c, v) => {
    const tags = [...new Set(c.trades.flatMap((t) => c.note(t.rid).tags))];
    return tags.flatMap((k) => {
      const x = c.trades.filter((t) => c.note(t.rid).tags.includes(k)).slice(-10);
      const r = x.reduce((a, t) => a + t.ret, 0) / (x.length || 1);
      return x.length === 10 && r * 100 <= v ? [{ key: `${k}|${c.today}`, text: `#${k} 최근 10번 건당 ${p1(r)}` }] : [];
    });
  } },
  review: { label: '확인 필요한 기록이', unit: '건 이상', value: 1, sign: 1, run: (c, v) => {
    const n = c.fills.filter((f) => f.status === '확인 필요').length;
    return n >= v ? [{ key: c.today, text: `확인 필요한 기록 ${n}건` }] : [];
  } },
};

export const ruleText = (r) => `${METRICS[r.metric].label} ${w0(r.value)}${METRICS[r.metric].unit}`;
export function checkRule(r) {
  const m = METRICS[r.metric];
  if (!m) return '알 수 없는 규칙입니다';
  if (typeof r.value !== 'number' || !Number.isFinite(r.value)) return '숫자를 적어 주세요';
  if (m.sign > 0 && r.value <= 0) return '0보다 큰 숫자를 적어 주세요';
  if (m.sign < 0 && r.value > 0) return '손실 기준이니 0 이하(예: -100000)로 적어 주세요';
  return '';
}

// book(fills) 는 그 체결까지로 장부를 만드는 함수
export function evaluate(rules, { fills, book, note, today }) {
  const out = [];
  for (const r of rules.filter((x) => x.on && METRICS[x.metric])) {
    const mine = fills.filter((f) => !r.acct || acctKey(f) === r.acct);
    const b = book(mine);
    const ctx = { fills: mine, trades: b.trades, pos: b.pos, ridOf: b.ridOf, note, today };
    for (const h of METRICS[r.metric].run(ctx, r.value)) out.push({ id: `${r.id}|${h.key}`, rule: r.id, text: h.text });
  }
  return out;
}

// 지난 기록에 대어 보면 몇 번 울렸을지: 체결이 있던 날마다 그날까지의 기록으로 본다
export function rehearse(rule, { fills, book, note }) {
  const seen = new Map();
  for (const d of [...new Set(fills.map((f) => f.d))].sort()) {
    for (const h of evaluate([{ ...rule, on: true }], { fills: fills.filter((f) => f.d <= d), book, note, today: d })) if (!seen.has(h.id)) seen.set(h.id, { d, text: h.text });
  }
  return [...seen.values()];
}

// 고르기 칸의 값별 성적
export const byField = (trades, note, id) => groupBy(trades, (t) => note(t.rid).fields?.[id] || '');
