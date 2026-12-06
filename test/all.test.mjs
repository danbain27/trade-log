import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FEE, buildBook, costOf, drawdown, flow, groupBy, inPeriod, periodRange, roundsOf, summary } from '../engine.js';
import { fromCsv, fromNotes, splitCsv } from '../ingest.js';
import { parseNote } from '../parse.js';
import { createStore } from '../store.js';

let n = 0;
const F = (d, t, side, qty, px, o = {}) => ({ id: `x${String(++n).padStart(4, '0')}`, broker: '키움', acct: '모의', d: `2026-11-${d}`, t, code: '000001', name: '가', side, qty, px, kind: '시장가', status: '확정', ...o });
const now = new Date(2026, 10, 27, 10, 0, 0);
const codes = { 삼성전자: '005930', 삼성전자우: '005935', 기아: '000270' };

test('비용: 수수료 10원 미만·세금 원 미만을 버리고, 매도에만 세금', () => {
  const t = buildBook([F('03', '09:00', '매수', 10, 10000), F('03', '15:20', '매도', 10, 10500)]).trades[0];
  assert.equal(t.cost, 350 + 360 + 210);
  assert.equal(t.pnl, 5000 - 920);
});
test('비용: 수수료 단추는 모의 계좌에만 걸린다', () => {
  const mk = (acct) => [F('03', '09:00', '매수', 10, 10000, { acct }), F('03', '15:20', '매도', 10, 10500, { acct })];
  assert.equal(buildBook(mk('모의'), FEE.real).trades[0].cost, 10 + 10 + 210);
  assert.equal(buildBook(mk('일반'), FEE.mock).trades[0].cost, 10 + 10 + 210);
});
test('비용: 파일 값이 있으면 그 값(0 포함), ETF 는 세금 없음', () => {
  assert.deepEqual([costOf(F('03', '', '매도', 1, 100000, { fee: 0, tax: 0 })).fee, costOf(F('03', '', '매도', 1, 100000, { fee: 0, tax: 0 })).est], [0, false]);
  assert.equal(costOf(F('03', '', '매도', 1, 100000, { name: 'KODEX 200' })).tax, 0);
  assert.equal(costOf(F('03', '', '매도', 1, 100000, { name: 'SOL바이오' })).tax, 200);
});
test('이동평균: 나눠 사고 나눠 팔기, 매도마다 한 줄, 같은 rid', () => {
  const x = [F('12', '09:00', '매수', 30, 100), F('12', '09:01', '매수', 10, 140), F('12', '09:03', '매도', 22, 120, { kind: '지정가' }), F('13', '15:20', '매도', 18, 90)];
  const b = buildBook(x, 0);
  assert.equal(b.trades.length, 2);
  assert.ok(Math.abs(b.trades[0].avg - 110) < 1e-9 && Math.abs(b.trades[1].avg - 110) < 1e-9);
  assert.deepEqual(b.trades.map((t) => [t.reason, t.days]), [['익절', 0], ['전날 잔고', 1]]);
  assert.equal(new Set(x.map((f) => b.ridOf.get(f.id))).size, 1);
  assert.equal(b.pos.length, 0);
});
test('이동평균: 다 판 뒤 다시 사면 새 rid, 남은 것은 보유로', () => {
  const b = buildBook([F('12', '09:00', '매수', 10, 100), F('12', '15:15', '매도', 10, 100), F('13', '09:00', '매수', 10, 200), F('13', '15:16', '매도', 4, 200)], 0);
  assert.deepEqual(b.trades.map((t) => t.rid), ['키움 모의|2026-11-12|000001', '키움 모의|2026-11-13|000001']);
  assert.deepEqual([b.pos[0].qty, b.pos[0].cost, b.trades[1].reason], [6, 1200, '장중 정리']);
});
test('산 기록이 없는 매도는 손익에 넣지 않고 따로 알린다(계좌가 달라도 섞지 않음)', () => {
  const b = buildBook([F('12', '09:00', '매수', 5, 100), F('12', '10:00', '매도', 5, 100, { acct: 'ISA' }), F('12', '11:00', '매도', 8, 100)], 0);
  assert.deepEqual(b.orphans.map((o) => o.qty), [5, 3]);
  assert.equal(b.trades[0].qty, 5);
});
test('집계: 승률·묶음·낙폭', () => {
  const t = [{ pnl: 10, cost: 1, ret: 0.1, k: ['a', 'b'] }, { pnl: -30, cost: 1, ret: -0.3, k: ['a'] }, { pnl: 5, cost: 1, ret: 0.1, k: [] }];
  assert.deepEqual([summary(t).win, summary(t).loss, summary(t).pnl], [2, 1, -15]);
  assert.deepEqual(groupBy(t, (x) => x.k).map((g) => [g.k, g.n]), [['a', 2], ['b', 1]]);
  assert.ok(Math.abs(drawdown(100, [10, -22, 50]).mdd + 0.2) < 1e-9);
});

test('알림: 키움 체결', () => {
  const p = parseNote('[영웅문S#] [체결] 기아 매수 5주 92,100원 (주문번호 9990001)', codes);
  assert.deepEqual([p.kind, p.status, p.broker, p.side, p.qty, p.px, p.code, p.ord], ['fill', '잠정', '키움', '매수', 5, 92100, '000270', '9990001']);
});
test('알림: 토스 1주당 · 긴 종목 이름 먼저', () => {
  const p = parseNote('토스증권: 삼성전자우 12주 판매 완료 · 1주당 61,500원', codes);
  assert.deepEqual([p.side, p.qty, p.px, p.code], ['매도', 12, 61500, '005935']);
});
test('알림: 모르는 종목은 확인 필요', () => {
  const p = parseNote('[삼성증권] 체결안내 에이전트AI 매수 50주 체결가 1,420원', codes);
  assert.deepEqual([p.kind, p.status, p.name, p.code], ['fill', '확인 필요', '에이전트AI', '']);
});
test('알림: 배당은 현금 흐름', () => {
  const p = parseNote('[삼성증권] 분배금 입금 기아 9,500원', codes);
  assert.deepEqual([p.kind, p.broker, p.amt, p.name], ['cash', '삼성', 9500, '기아']);
});
test('알림: 접수·취소·소식·해외·가격 없는 것은 무시', () => {
  for (const t of ['[미래에셋] 주문 접수 기아 매수 20주', '[키움] 기아 매수 5주 주문 취소 체결', '토스증권: 코스피 2.1% 하락', '토스증권: 애플 3주 구매 완료 · 1주당 $268.50', '[키움] [체결] 기아 매수 5주']) assert.equal(parseNote(t, codes).kind, 'skip', t);
});
test('반영: 앱 푸시와 카톡은 한 건, 주문번호가 다르면 두 건', () => {
  const r = fromNotes('[영웅문S#] [체결] 기아 매수 5주 92,100원 (주문번호 1)\n키움증권: 체결안내 기아 매수 5주 체결가 92,100원\n[영웅문S#] [체결] 기아 매수 5주 92,100원 (주문번호 2)', { codes, now });
  assert.deepEqual(r.log.map((x) => x.res), ['반영', '합침', '반영']);
  assert.deepEqual(r.fills.map((f) => [f.d, f.acct, f.status]), [['2026-11-27', '일반', '잠정'], ['2026-11-27', '일반', '잠정']]);
});
test('반영: 데모 체결과 같은 값이어도 합치지 않는다', () => {
  const demo = F('27', '09:00', '매수', 5, 92100, { code: '000270', name: '기아' });
  assert.equal(fromNotes('[영웅문S#] [체결] 기아 매수 5주 92,100원', { codes, now, existing: [demo] }).fills.length, 1);
});
const CSV = '﻿일자,시각,증권사,계좌,종목코드,종목명,구분,수량,단가,수수료,세금,주문번호\n2026-11-27,09:00:00,키움,일반,000270,기아,매수,5,"92,100",10,0,1\n2026-11-27,09:00:01,키움,일반,000270,기아,매수,5,"92,100",10,0,1\n틀린줄';
test('CSV: 따옴표 숫자 · 같은 줄 두 번 · 다시 올리기', () => {
  assert.deepEqual(splitCsv('a,"1,234",""'), ['a', '1,234', '']);
  const a = fromCsv(CSV);
  assert.deepEqual([a.fills.length, a.fills[0].px, a.fills[0].tax, a.bad], [2, 92100, 0, [4]]);
  const b = fromCsv(CSV, a.fills);
  assert.deepEqual([b.fills.length, b.dup], [0, 2]);
});
test('CSV: 잠정을 확정으로 갈아 끼운다', () => {
  const { fills } = fromNotes('[영웅문S#] [체결] 기아 매수 5주 92,100원', { codes, now });
  const r = fromCsv(CSV, fills);
  assert.deepEqual(r.replace, [fills[0].id]);
  const s = createStore({ getItem: () => null, setItem: () => {} });
  s.add({ fills });
  s.add(r);
  assert.deepEqual(s.fills().map((f) => f.status), ['확정', '확정']);
});
test('저장: 다시 열어도 남고, 잘못된 백업은 아무것도 바꾸지 않는다', () => {
  const m = {};
  const ls = { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } };
  const s = createStore(ls);
  s.setNote('a', { memo: '메모', tags: [], mistakes: [] });
  s.add({ fills: [F('12', '', '매수', 1, 1, { id: 'z' })], cash: [{ id: 'c', d: '2026-11-12', kind: '배당', amt: 1 }] });
  const t = createStore(ls);
  assert.equal(t.notes().a.memo, '메모');
  for (const bad of ['{"x":1}', 'null', '글자', '{"notes":{},"fills":[]}']) assert.throws(() => t.restore(bad));
  assert.equal(t.fills().length, 1);
  t.restore(t.dump());
  t.remove('z');
  assert.deepEqual([createStore(ls).fills().length, createStore(ls).cash().length], [0, 1]);
});
test('저장: 브라우저가 막아도 멈추지 않고 알린다', () => {
  const s = createStore(null);
  s.setNote('a', { memo: 'x', tags: [], mistakes: [] });
  assert.equal(s.ok(), false);
  assert.equal(s.notes().a.memo, 'x');
});



test('기간: 주는 월요일부터, 일요일도 같은 주', () => {
  assert.deepEqual(periodRange('week', '2026-11-29'), ['2026-11-23', '2026-11-29']); // 일요일
  assert.deepEqual(periodRange('week', '2026-11-30'), ['2026-11-30', '2026-11-30']); // 월요일
  assert.deepEqual(periodRange('lastweek', '2026-11-29'), ['2026-11-16', '2026-11-22']);
  assert.deepEqual(periodRange('lastweek', '2026-11-30'), ['2026-11-23', '2026-11-29']);
});
test('기간: 달·해 경계', () => {
  assert.deepEqual(periodRange('lastmonth', '2027-01-15'), ['2026-12-01', '2026-12-31']);
  assert.deepEqual(periodRange('lastmonth', '2028-03-31'), ['2028-02-01', '2028-02-29']);
  assert.deepEqual(periodRange('month', '2026-11-29'), ['2026-11-01', '2026-11-29']);
  assert.deepEqual(periodRange('d30', '2026-11-29'), ['2026-10-31', '2026-11-29']);
  assert.deepEqual(periodRange('year', '2026-11-29'), ['2026-01-01', '2026-11-29']);
});
test('기간: 직접 정하기는 뒤바뀌어도, 한쪽만 있어도 된다', () => {
  assert.deepEqual(periodRange('custom', 'x', '2026-11-20', '2026-11-03'), ['2026-11-03', '2026-11-20']);
  const r = periodRange('custom', 'x', '2026-11-20', '');
  assert.deepEqual([inPeriod('2026-11-19', r), inPeriod('2026-11-20', r), inPeriod('2030-01-01', r)], [false, true, true]);
  assert.ok(inPeriod('2026-11-19', periodRange('', '2026-11-29')));
});

test('그래프: 날짜순 누적, 많아지면 주(월요일)·달로 묶어도 합은 같다', () => {
  const T = (d, pnl) => ({ d, pnl, cost: 0, ret: 0 });
  const t = [T('2026-11-29', 5), T('2026-11-23', -2), T('2026-11-30', 1), T('2026-11-23', 4)];
  assert.deepEqual(flow(t).rows.map((r) => [r.k, r.n, r.pnl, r.sum]), [['2026-11-23', 2, 2, 2], ['2026-11-29', 1, 5, 7], ['2026-11-30', 1, 1, 8]]);
  const w = flow(t, 2);
  assert.deepEqual([w.unit, ...w.rows.map((r) => [r.k, r.sum])], ['week', ['2026-11-23', 7], ['2026-11-30', 8]]);
  const m = flow(t, 1);
  assert.deepEqual([m.unit, m.rows.length, m.rows[0].sum], ['month', 1, 8]);
  assert.deepEqual(flow([]).rows, []);
});

test('표: 나눠 산 것·나눠 판 것이 한 줄, 평균가와 손익', () => {
  const x = [F('12', '09:00', '매수', 17, 100), F('12', '09:01', '매수', 3, 120), F('12', '15:15', '매도', 8, 110), F('13', '15:15', '매도', 12, 130), F('20', '09:00', '매수', 5, 200)];
  const r = roundsOf(x, buildBook(x, 0));
  assert.equal(r.length, 2);
  assert.deepEqual([r[0].left, r[0].sq, r[0].trades.length], [5, 0, 0]);
  assert.deepEqual([r[1].bq, r[1].buyAvg, r[1].sq, r[1].sellAvg, r[1].first, r[1].last, r[1].left], [20, 103, 20, 122, '2026-11-12', '2026-11-13', 0]);
  assert.ok(Math.abs(r[1].pnl - (2440 - 2060 - 1 - 3)) < 1e-9);
});
test('표: 산 기록이 없는 매도도 줄로 나오고 손익은 없다', () => {
  const x = [F('12', '09:00', '매도', 5, 100)];
  const r = roundsOf(x, buildBook(x, 0))[0];
  assert.deepEqual([r.bq, r.sq, r.trades.length, r.pnl], [0, 5, 0, 0]);
});
