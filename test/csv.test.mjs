import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBook } from '../engine.js';
import { CSV_HEAD, fromCsv } from '../ingest.js';

const csv = (...rows) => [CSV_HEAD, ...rows].join('\n');
const row = (o = {}) => { const x = { d: '2026-11-02', t: '09:00:00', b: '키움', a: '일반', c: '005930', n: '삼성전자', s: '매수', q: 10, p: 70000, f: '', x: '', o: '', ...o }; return [x.d, x.t, x.b, x.a, x.c, x.n, x.s, x.q, x.p, x.f, x.x, x.o].join(','); };

test('파일: 계좌나 주문번호만 다른 체결은 빠뜨리지 않는다', () => {
  const a = fromCsv(csv(row({ o: '1' }))).fills;
  assert.equal(fromCsv(csv(row({ o: '1', a: 'ISA' })), a).fills.length, 1);
  assert.equal(fromCsv(csv(row({ o: '2' })), a).fills.length, 1);
  assert.deepEqual([fromCsv(csv(row({ o: '1' })), a).dup, fromCsv(csv(row()), a).dup], [1, 1]);
});
test('파일: 손으로 적은 체결(코드·주문번호 없음)과는 합친다', () => {
  const m = { id: 'm-1', broker: '키움', acct: '일반', d: '2026-11-02', t: '09:00:00', code: '', name: '삼성전자', side: '매수', qty: 10, px: 70000, ord: '', src: '직접', status: '확정' };
  assert.equal(fromCsv(csv(row({ a: '종합', o: '9' })), [m]).dup, 1);
});
test('파일: 같은 파일을 다시 넣으면 전부 중복, 나눠 체결된 똑같은 줄은 개수로 센다', () => {
  const two = csv(row({ o: '1' }), row({ o: '1' }));
  const a = fromCsv(two).fills;
  assert.equal(a.length, 2);
  assert.equal(fromCsv(two, a).dup, 2);
  const r = fromCsv(csv(row({ o: '1' }), row({ o: '1' }), row({ o: '1' })), a);
  assert.deepEqual([r.dup, r.fills.length], [2, 1]);
});
test('파일: 시각이 없어도 그날 산 것을 먼저 본다', () => {
  const f = fromCsv(csv(row({ t: '', s: '매도', p: 71000 }), row({ t: '09:10' }))).fills;
  const b = buildBook(f);
  assert.deepEqual([b.orphans.length, b.trades.length, b.pos.length], [0, 1, 0]);
});
test('파일: 시각 9:03 을 바로 읽고, 같은 시각은 넣은 순서(2줄째와 10줄째가 안 뒤집힘)', () => {
  assert.equal(fromCsv(csv(row({ t: '9:03' }))).fills[0].t, '09:03:00');
  const rows = [row({ t: '10:00:00' }), ...Array.from({ length: 8 }, (_, i) => row({ t: '10:00:00', c: `00000${i + 1}`, n: `종목${i}` })), row({ t: '10:00:00', s: '매도', p: 71000 })];
  assert.equal(buildBook(fromCsv(csv(...rows)).fills).orphans.length, 0);
});
test('파일: 열 순서가 달라도 머리글 이름으로 읽고, 꼭 있어야 할 칸이 없으면 아무것도 넣지 않는다', () => {
  const f = fromCsv('종목명,단가,수량,구분,증권사,일자,비고\n기아,98200,3,매수,토스,2026-11-06,메모').fills[0];
  assert.deepEqual([f.name, f.px, f.qty, f.broker, f.d, f.acct], ['기아', 98200, 3, '토스', '2026-11-06', '일반']);
  const r = fromCsv('일자,종목명,구분,수량,단가\n2026-11-06,기아,매수,3,98200');
  assert.deepEqual([r.fills.length, /증권사/.test(r.error)], [0, true]);
  assert.ok(fromCsv('일자,증권사,구분,수량,단가,단가,종목명\n2026-11-06,토스,매수,1,2,3,기아').error);
  assert.ok(fromCsv('  \n').error);
});
test('파일: 앞자리 0 을 되살리고 A 를 뗀다', () => {
  assert.deepEqual(['5930', 'A005930', '0080g0', '270'].map((c) => fromCsv(csv(row({ c }))).fills[0].code), ['005930', '005930', '0080G0', '000270']);
});
test('파일: 이상한 줄은 까닭과 함께 뺀다', () => {
  const r = fromCsv(csv(row({ d: '2026-13-45' }), row({ d: '2026-02-30' }), row({ d: '2027-01-01' }), row({ t: '25:00' }), row({ b: '' }), row({ b: '예시' }), row({ a: '모의' }), row({ s: '현금매수' }), row({ q: 0 }), row({ p: 'abc' }), row({ c: 'AAPL' }), row({ f: -5 }), row({ x: 'abc' }), row()), [], '2026-11-29');
  assert.equal(r.fills.length, 1);
  assert.deepEqual(r.bad.map((i) => r.why[i]), ['일자', '일자', '앞날의 일자', '시각', '증권사 없음', '증권사 이름에 예시', '계좌 이름이 모의', '구분', '수량', '단가', '종목코드(6자리)', '수수료', '세금']);
});
