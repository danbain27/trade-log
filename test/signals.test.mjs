import assert from 'node:assert/strict';
import test from 'node:test';
import { acctKey, buildBook } from '../engine.js';
import { sampleData } from '../sample.js';
import { METRICS, byField, checkRule, evaluate, rehearse } from '../signals.js';
import { createStore } from '../store.js';

let n = 0;
const F = (d, t, side, qty, px, o = {}) => ({ id: `x${String(++n).padStart(4, '0')}`, broker: '키움', acct: '일반', d: `2026-11-${d}`, t, code: '000001', name: '가', side, qty, px, kind: '', status: '확정', fee: 0, tax: 0, ...o });
const none = () => ({ tags: [], mistakes: [], fields: {} });
const ctx = (fills, today = '2026-11-13', note = none) => ({ fills, book: (f) => buildBook(f, 0), note, today });
const R = (metric, value, o = {}) => ({ id: 'r', metric, value, acct: '', on: true, ...o });
const pair = (d, code, px) => [F(d, '09:00', '매수', 10, 1000, { code }), F(d, '10:00', '매도', 10, px, { code })];
const mem = () => ({ getItem: () => null, setItem: () => {} });

test('신호: 오늘 손실 한도는 오늘만, 이익이면 안 울린다', () => {
  assert.equal(evaluate([R('dayPnl', -500)], ctx(pair('13', '1', 900))).length, 1);
  assert.equal(evaluate([R('dayPnl', -500)], ctx(pair('12', '1', 900))).length, 0);
  assert.equal(evaluate([R('dayPnl', 0)], ctx(pair('13', '1', 1100))).length, 0);
});
test('신호: 연속 손실은 이익이 끼면 끊기고, 이어지는 동안 같은 신호다', () => {
  const a = [...pair('10', '1', 900), ...pair('11', '2', 1100), ...pair('12', '3', 900), ...pair('13', '4', 900)];
  assert.equal(evaluate([R('losses', 3)], ctx(a)).length, 0);
  const b = evaluate([R('losses', 2)], ctx(a))[0];
  const c = evaluate([R('losses', 2)], ctx([...a, ...pair('14', '5', 900)], '2026-11-14'))[0];
  assert.equal(b.id, c.id);
});
test('신호: 꺼 두거나 다른 계좌면 안 울린다', () => {
  const at = (o) => evaluate([R('dayPnl', -1, o)], ctx(pair('13', '1', 900))).length;
  assert.deepEqual([at({ on: false }), at({ acct: '토스 일반' }), at({ acct: '키움 일반' })], [0, 0, 1]);
});
test('신호: 표본이 모자라면 승률·전략 수익률은 울리지 않는다', () => {
  const tagged = () => ({ tags: ['가'], mistakes: [], fields: {} });
  const f = Array.from({ length: 9 }, (_, i) => pair('12', `c${i}`, 900)).flat();
  assert.equal(evaluate([R('winRate', 99), R('tagRet', -1)], ctx(f, '2026-11-13', tagged)).length, 0);
  assert.equal(evaluate([R('tagRet', -1)], ctx([...f, ...pair('12', 'z', 900)], '2026-11-13', tagged)).length, 1);
});
test('신호: 같은 실수는 종목(왕복) 단위로 세고 7일 밖은 뺀다', () => {
  const f = [...pair('03', '1', 900), ...pair('12', '2', 900)];
  const note = () => ({ tags: [], mistakes: ['추격매수'], fields: {} });
  assert.equal(evaluate([R('mistake', 2)], ctx(f, '2026-11-13', note)).length, 0);
  assert.equal(evaluate([R('mistake', 2)], ctx([...f, ...pair('13', '3', 900)], '2026-11-13', note)).length, 1);
});
test('신호: 보유일·비중·매수 횟수·확인 필요·이번 달', () => {
  const f = [F('01', '09:00', '매수', 10, 1000, { code: '1' }), F('13', '09:00', '매수', 1, 1000, { code: '2', status: '확인 필요' })];
  for (const [m, yes, no] of [['holdDays', 12, 13], ['weight', 90, 91], ['dayCount', 1, 2], ['review', 1, 2]]) {
    assert.deepEqual([evaluate([R(m, yes)], ctx(f)).length, evaluate([R(m, no)], ctx(f)).length], [1, 0], m);
  }
  assert.equal(evaluate([R('monthPnl', -900)], ctx(pair('02', '1', 900))).length, 1);
});
test('신호: 같은 것은 한 번만 남긴다', () => {
  const s = createStore(mem());
  const hit = evaluate([R('dayPnl', -500)], ctx(pair('13', '1', 900)));
  assert.deepEqual([s.fire(hit, 't').length, s.fire(hit, 't').length], [1, 0]);
});
test('신호: 지난 기록에 대어 보기는 그날까지의 기록만 본다', () => {
  const h = rehearse(R('dayPnl', -500), ctx([...pair('10', '1', 900), ...pair('11', '2', 1100), ...pair('12', '3', 900)]));
  assert.deepEqual(h.map((x) => x.d), ['2026-11-10', '2026-11-12']);
});
test('신호: 말이 안 되는 기준은 받지 않는다', () => {
  for (const r of [R('dayPnl', 1000), R('losses', 0), R('losses', NaN), R('없음', 1)]) assert.notEqual(checkRule(r), '');
  for (const [k, m] of Object.entries(METRICS)) assert.equal(checkRule(R(k, m.value)), '', k);
});
test('맞춤: 고르기 칸 값별 성적', () => {
  const b = buildBook([...pair('12', '1', 900), ...pair('12', '2', 1100)], 0);
  assert.deepEqual(byField(b.trades, (rid) => ({ fields: { m: rid.endsWith('1') ? '조급' : '' } }), 'm').map((g) => [g.k, g.n]), [['조급', 1]]);
});
test('저장: 옛 백업(설정 없음)도 되살아나고, 깨진 자료는 따로 남긴다', () => {
  const m = { k: '{깨짐' };
  const s = createStore({ getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }, 'k');
  assert.equal(s.ok(), false);
  assert.equal(m['k.broken'], '{깨짐');
  s.restore('{"notes":{},"fills":[],"cash":[],"inbox":[]}');
  assert.ok(s.set().rules.length > 0 && s.ok());
});
test('예시: 장부가 맞고, 보유·ETF·전략이 들어 있고, 주말 거래가 없다', () => {
  for (const today of ['2026-11-29', '2026-11-30', '2027-03-01']) {
    const x = sampleData(today);
    const b = buildBook(x.fills);
    assert.equal(b.orphans.length, 0);
    assert.ok(b.pos.length >= 8 && b.trades.length >= 8);
    assert.ok(b.pos.every((p) => x.prices[`예시|${p.code}`].px > 0));
    const rids = new Set(b.ridOf.values());
    assert.ok(Object.keys(x.notes).every((k) => rids.has(k) && k.startsWith('예시 ')));
    assert.ok([...rids].every((k) => x.notes[k]));
    assert.ok([...x.fills, ...x.cash].every((f) => f.d < today && ![0, 6].includes(new Date(f.d).getUTCDay())));
    assert.ok(new Set(Object.values(x.notes).flatMap((n) => n.tags)).size >= 7);
  }
});
test('예시: 내 기록과 섞이지 않고, 지우면 내 것만 남는다', () => {
  const x = sampleData('2026-11-29');
  const s = createStore(mem());
  s.setPrice('내것|005930', 70000, '2026-11-29');
  s.add({ fills: [F('12', '09:00', '매수', 1, 1, { id: 'mine', src: '직접', code: '005930', name: '삼성전자' })] });
  s.setNote('키움 일반|2026-11-12|005930', { tags: ['내것'], mistakes: [], memo: '', fields: {} });
  const hit = evaluate([R('holdDays', 1)], ctx(s.fills(), '2026-11-29'));
  s.fire(hit, 't');
  s.addSample(x);
  s.fire([{ id: 'z', rule: 'r', text: '예시' }], 't', true);
  assert.equal(buildBook(s.fills()).pos.filter((p) => p.code === '005930').length, 2);
  s.removeSample();
  assert.deepEqual([s.fills().map((f) => f.id), s.cash().length, Object.keys(s.notes()), Object.keys(s.prices()), s.fired().length, s.sampleSeen()],
    [['mine'], 0, ['키움 일반|2026-11-12|005930'], ['내것|005930'], 1, true]);
  assert.equal(acctKey({ broker: '키움', acct: 'ISA' }), '키움 ISA');
});
test('저장: 현재가가 없던 옛 자료도 그대로 열린다', () => {
  const old = JSON.stringify({ notes: {}, fills: [{ id: 'a', broker: '키움', acct: '일반', d: '2026-11-02', t: '09:00:00', code: '005930', name: '삼성전자', side: '매수', qty: 1, px: 1000 }], cash: [], inbox: [], fired: [], set: { tags: [], mistakes: [], fields: [], rules: [] }, started: true });
  const s = createStore({ getItem: () => old, setItem: () => {} });
  assert.deepEqual([s.ok(), s.fills().length, s.prices(), s.sampleHidden()], [true, 1, {}, false]);
});
