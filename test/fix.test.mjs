// 2026-12 점검에서 찾은 결함을 다시 만들지 않게 지키는 시험
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildBook, costOf, man1, pct, ridMoves, roundsOf, sgn, won } from '../engine.js';
import { manualTime } from '../extra.js';
import { CSV_HEAD, clockOf, dayOf, fromCsv, fromNotes } from '../ingest.js';
import { brokerKey, inApp, parseNote } from '../parse.js';
import { createStore } from '../store.js';

const now = new Date(2026, 10, 27, 10, 0, 0);
const csv = (...rows) => [CSV_HEAD, ...rows].join('\n');
const row = (o = {}) => { const x = { d: '2026-11-27', t: '09:00:00', b: '키움', a: '일반', c: '005930', n: '삼성전자', s: '매수', q: 10, p: 70000, f: '', x: '', o: '', ...o }; return [x.d, x.t, x.b, x.a, x.c, x.n, x.s, x.q, x.p, x.f, x.x, x.o].join(','); };
let k = 0;
const F = (d, t, side, qty, px, o = {}) => ({ id: `y${String(++k).padStart(4, '0')}`, broker: '키움', acct: '일반', d: `2026-11-${d}`, t, code: '005930', name: '삼성전자', side, qty, px, kind: '', status: '확정', fee: 0, tax: 0, ...o });
const mem = () => {
  const m = {};
  return { m, getItem: (key) => m[key] ?? null, setItem: (key, v) => { m[key] = v; } };
};

test('알림: 이름에 배당이 든 ETF 의 매수·매도는 체결이고, 분배금 입금만 배당이다', () => {
  const a = parseNote('[키움] PLUS 고배당주 매수 체결 10주 체결가 15,600원', { 'PLUS 고배당주': '161510' });
  assert.deepEqual([a.kind, a.side, a.qty, a.px, a.code], ['fill', '매수', 10, 15600, '161510']);
  const b = parseNote('[키움] TIGER 미국배당다우존스 매도체결 5주 12,950원', {});
  assert.deepEqual([b.kind, b.side, b.name], ['fill', '매도', 'TIGER 미국배당다우존스']);
  const c = parseNote('[키움] PLUS 고배당주 분배금 26,400원 입금', {});
  assert.deepEqual([c.kind, c.amt, c.name], ['cash', 26400, 'PLUS 고배당주']);
  assert.equal(parseNote('[삼성증권] 분배금 입금 기아 9,500원', { 기아: '000270' }).kind, 'cash');
  assert.equal(parseNote('[키움] 기아 배당 9,500원', { 기아: '000270' }).kind, 'cash');
});
test('알림: 기록에 짧은 이름만 있으면 긴 이름의 다른 종목을 그 종목으로 읽지 않는다', () => {
  for (const [t, codes] of [['[키움] 삼성전자우 매수 체결 10주 체결가 60,000원', { 삼성전자: '005930' }], ['[키움] 카카오뱅크 매수 10주 25,000원', { 카카오: '035720' }],
    ['[키움] KODEX 200선물인버스2X 매수 10주 2,100원', { 'KODEX 200': '069500' }], ['[키움] KODEX 200 선물인버스2X 매수 10주 2,100원', { 'KODEX 200': '069500' }]]) {
    const p = parseNote(t, codes);
    assert.deepEqual([p.status, p.code], ['확인 필요', ''], t);
  }
  assert.equal(parseNote('[키움] 삼성전자 매수 체결 10주 체결가 60,000원', { 삼성전자: '005930' }).code, '005930');
  assert.equal(parseNote('[키움] KODEX 200 매수 10주 30,100원', { 'KODEX 200': '069500' }).status, '잠정');
  assert.equal(parseNote('[영웅문S#] [체결] 기아(000270) 매수 5주 92,100원', { 기아: '000270' }).status, '잠정');
});
test('반영: 같은 주문번호로 나눠 체결된 알림은 수량·가격이 다르면 모두 넣는다', () => {
  const codes = { 기아: '000270' };
  const r = fromNotes('[영웅문S#] [체결] 기아 매수 3주 92,100원 (주문번호 1)\n[영웅문S#] [체결] 기아 매수 2주 92,200원 (주문번호 1)', { codes, now });
  assert.deepEqual(r.fills.map((f) => f.qty), [3, 2]);
  const s = fromNotes('[영웅문S#] [체결] 기아 매수 4주 92,300원 (주문번호 1)', { codes, now, existing: r.fills });
  assert.equal(s.fills.length, 1);
  // 같은 붙여넣기 안의 똑같은 카톡 줄 둘 = 같은 값으로 두 번 산 것. 다시 붙여넣으면 둘 다 합침
  const two = '키움증권: 체결안내 기아 매수 5주 체결가 92,100원\n키움증권: 체결안내 기아 매수 5주 체결가 92,100원';
  const a = fromNotes(two, { codes, now });
  assert.equal(a.fills.length, 2);
  assert.deepEqual(fromNotes(two, { codes, now, existing: a.fills }).log.map((x) => x.res), ['합침', '합침']);
  // 같은 앱 푸시 두 번은 한 건
  assert.equal(fromNotes('[영웅문S#] [체결] 기아 매수 5주 92,100원 (주문번호 7)\n[영웅문S#] [체결] 기아 매수 5주 92,100원 (주문번호 7)', { codes, now }).fills.length, 1);
});
test('파일: 증권사 이름이 알림과 조금 달라도(키움증권) 잠정을 확정으로 갈아 끼운다', () => {
  assert.deepEqual(['키움증권', '영웅문', 'NH투자증권', 'KB증권', ' 토스 '].map(brokerKey), ['키움', '키움', 'NH', 'KB', '토스']);
  const { fills } = fromNotes('[키움] 삼성전자 매수 체결 10주 체결가 70,000원', { codes: { 삼성전자: '005930' }, now });
  const r = fromCsv(csv(row({ b: '키움증권' })), fills);
  assert.deepEqual([r.replace, r.fills.length], [[fills[0].id], 1]);
  const s = createStore(mem());
  s.add({ fills });
  s.add(r);
  assert.deepEqual(buildBook(s.fills()).pos.map((p) => p.qty), [10]);
});
test('파일: 종목코드가 빈 줄도 코드 있는 잠정을 갈아 끼우고, 기록의 코드로 채워 한 종목으로 묶인다', () => {
  const { fills } = fromNotes('[키움] 삼성전자 매수 체결 10주 체결가 70,000원', { codes: { 삼성전자: '005930' }, now });
  const r = fromCsv(csv(row({ c: '' })), fills);
  assert.deepEqual([r.replace.length, r.fills[0].code], [1, '005930']);
  const sell = fromCsv(csv(row({ c: '', s: '매도', p: 71000, t: '10:00:00' })), r.fills);
  const b = buildBook([...r.fills, ...sell.fills]);
  assert.deepEqual([b.orphans.length, b.pos.length, b.trades.length], [0, 0, 1]);
});
test('rid: 같은 날 다 팔고 다시 사면 두 왕복이 따로 잡히고, 첫 왕복의 rid 는 예전 그대로다', () => {
  const x = [F('05', '09:00:00', '매수', 10, 1000), F('05', '09:30:00', '매도', 10, 1100), F('05', '10:00:00', '매수', 5, 1050), F('05', '11:00:00', '매도', 5, 1000)];
  const b = buildBook(x, 0);
  assert.deepEqual([...new Set(x.map((f) => b.ridOf.get(f.id)))], ['키움 일반|2026-11-05|005930', '키움 일반|2026-11-05|005930#2']);
  assert.deepEqual(roundsOf(x, b).map((r) => [r.bq, r.sq]), [[5, 5], [10, 10]]);
});
test('세금: 운용사 목록을 넓히고 ETN 도 세금이 없다. 주식은 그대로 세금', () => {
  const tax = (name) => costOf({ acct: '일반', side: '매도', qty: 10, px: 10000, name }).tax;
  for (const n of ['TIME 글로벌AI인공지능액티브', 'KoAct 배당성장액티브', 'BNK 2차전지양극재', 'KODEX200', '신한 레버리지 WTI원유 선물 ETN(H)', '삼성 인버스 2X 코스닥150 선물 ETN', 'HANARO 200', 'TIGER 200']) assert.equal(tax(n), 0, n);
  for (const n of ['HK이노엔', 'SOL바이오', '삼성전자', 'KODEXX']) assert.equal(tax(n), 200, n);
});
test('소수 수량: 다 팔면 유령 보유가 남지 않고, 나눠 팔아도 산 기록 없는 매도가 생기지 않는다', () => {
  const a = buildBook([F('02', '09:00:00', '매수', 0.1, 1000), F('02', '09:01:00', '매수', 0.2, 1000), F('02', '10:00:00', '매도', 0.3, 1000)], 0);
  assert.deepEqual([a.pos.length, a.orphans.length], [0, 0]);
  const b = buildBook([F('02', '09:00:00', '매수', 0.3, 1000), F('02', '10:00:00', '매도', 0.1, 1000), F('02', '10:01:00', '매도', 0.2, 1000)], 0);
  assert.deepEqual([b.pos.length, b.orphans.length], [0, 0]);
});
test('파일: 흔한 날짜·시각 꼴과 탭으로 나눈 파일을 읽는다', () => {
  assert.deepEqual(['2026.12.04', '2026/12/04', '20261204', '2026. 12. 4.'].map(dayOf), Array(4).fill('2026-12-04'));
  assert.deepEqual(['090311', '오전 9:03:11', '오후 3:02:00', '오후 12:10', '오전 12:05', '9:03', ''].map(clockOf), ['09:03:11', '09:03:11', '15:02:00', '12:10:00', '00:05:00', '09:03:00', '00:00:00']);
  assert.equal(clockOf('오후 13:00'), '');
  const r = fromCsv(csv(row({ d: '2026.11.27', t: '090000' }), row({ d: '20261127', t: '오후 3:25:00', s: '매도', p: 71000 })));
  assert.deepEqual([r.bad, r.fills.map((f) => [f.d, f.t])], [[], [['2026-11-27', '09:00:00'], ['2026-11-27', '15:25:00']]]);
  const tab = fromCsv([CSV_HEAD, row()].map((l) => l.replaceAll(',', '\t')).join('\n'));
  assert.deepEqual([tab.error, tab.bad, tab.fills.length], ['', [], 1]);
});
test('파일: 아는 머리글이 하나도 없으면(증권사 원본 등) 까닭을 알려 주고 넣지 않는다. 머리글 없는 순서 파일은 그대로 읽는다', () => {
  const r = fromCsv('체결일자,매매구분,종목,체결수량,체결단가\n2026-11-02,현금매수,기아,3,98200');
  assert.match(r.error, /머리글이 매매장부 양식과 다릅니다/);
  assert.equal(r.fills.length, 0);
  assert.equal(fromCsv(row()).fills.length, 1);
});
test('백업 되돌리기: 칸이 빠진 체결은 기본값으로 채우고, 쓸 수 없는 줄이 있으면 아무것도 바꾸지 않는다', () => {
  const ls = mem();
  const s = createStore(ls);
  s.add({ fills: [F('02', '09:00:00', '매수', 1, 1000, { id: 'keep' })] });
  const dump = JSON.parse(s.dump());
  for (const bad of [null, { id: 'x', d: '2026-11-02', side: '매수', qty: '<b>5</b>', px: 1000, name: 'a' }, { id: 'x', d: '어제', side: '매수', qty: 1, px: 1, name: 'a' }]) {
    assert.throws(() => s.restore(JSON.stringify({ ...dump, fills: [...dump.fills, bad] })), (e) => !!e.userText);
    assert.deepEqual(JSON.parse(ls.m['trade-log.v2']).fills.map((f) => f.id), ['keep']);
  }
  s.restore(JSON.stringify({ ...dump, fills: [...dump.fills, { id: 'x2', broker: '키움', acct: '일반', d: '2026-12-02', name: '코드없음', side: '매수', qty: '10', px: '1,000' }] }));
  const f = s.fills().find((x) => x.id === 'x2');
  assert.deepEqual([f.t, f.code, f.qty, f.px, f.status], ['00:00:00', '', 10, 1000, '확정']);
  assert.equal(buildBook(s.fills()).pos.find((p) => p.name === '코드없음').qty, 10);
});
test('저장: 열 때 쓸 수 없는 줄은 빼고 화면을 열며, 원래 자료는 .broken 으로 따로 남긴다', () => {
  const raw = JSON.stringify({ notes: { a: { memo: 'x' } }, fills: [null, { id: 'ok', broker: '키움', acct: '일반', d: '2026-11-02', name: '가', side: '매수', qty: 1, px: 1 }], cash: [{ id: 'c' }], inbox: [], fired: [], set: { tags: [], mistakes: [], fields: [], rules: [] } });
  const ls = mem();
  ls.m['trade-log.v2'] = raw;
  const s = createStore(ls);
  assert.deepEqual([s.ok(), s.fills().map((f) => f.id), s.cash().length, s.notes().a.tags, ls.m['trade-log.v2.broken']], [true, ['ok'], 0, [], raw]);
});
test('저장: 쓸 수 없는 줄을 빼고 열 때 .broken 을 남길 공간이 없어도 읽은 기록은 그대로 쓴다(빈 자료로 덮지 않음)', () => {
  const raw = JSON.stringify({ notes: {}, fills: [null, { id: 'ok', broker: '키움', acct: '일반', d: '2026-11-02', name: '가', side: '매수', qty: 1, px: 1 }], cash: [], inbox: [], fired: [], set: { tags: [], mistakes: [], fields: [], rules: [] } });
  const m = { 'trade-log.v2': raw };
  const ls = { m, getItem: (k) => m[k] ?? null, setItem: (k, v) => { if (k.endsWith('.broken')) throw new Error('QuotaExceededError'); m[k] = v; } };
  const s = createStore(ls);
  assert.deepEqual(s.fills().map((f) => f.id), ['ok']);
  s.setNote('r', { memo: 'm', tags: [], mistakes: [] });
  assert.deepEqual(JSON.parse(m['trade-log.v2']).fills.map((f) => f.id), ['ok']);
});
test('알림: 이름 뒤의 조사·다른 낱말은 그 종목으로 읽고, 조사 뒤에 글자가 더 붙으면 다른 종목', () => {
  const codes = { 삼성전자: '005930', LG: '003550', 'KODEX 200': '069500' };
  assert.equal(parseNote('[토스증권] 삼성전자를 1주 구매했어요. 60,000원', codes).code, '005930');
  assert.deepEqual([parseNote('[토스증권] 삼성전자 배당금이 입금됐어요 3,610원', codes)].map((p) => [p.kind, p.name, p.amt])[0], ['cash', '삼성전자', 3610]);
  assert.equal(parseNote('[키움] LG이노텍 매수 1주 200,000원', codes).status, '확인 필요');
  assert.equal(parseNote('[키움] LG전자 매수 1주 80,000원', codes).status, '확인 필요');
  assert.equal(parseNote('[키움] KODEX 200 선물인버스2X 매수 10주 2,100원', codes).status, '확인 필요');
});
test('숫자 꼴: 아주 작은 손실도 −0 으로 보이지 않는다', () => {
  assert.deepEqual([won(-0.4), sgn(-0.4), pct(-0.00001), pct(-0.0004, 2), man1(-400), sgn(-1500), pct(-0.0123)], ['0', '0', '0.0%', '−0.04%', '0.0만', '−1,500', '−1.2%']);
});
test('앱 안 브라우저: 밴드·다음·스레드·텔레그램·안드로이드 웹뷰도 알아본다', () => {
  const AND = 'Mozilla/5.0 (Linux; Android 15; SM-S938N) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';
  const url = 'https://danbain27.github.io/trade-log/';
  for (const ua of [`${AND} BAND/14.0`, `${AND} DaumApps/5.0`, `${AND} Barcelona 300.0`, `${AND} Telegram-Android/10.0`, AND.replace('SM-S938N)', 'SM-S938N; wv)')]) assert.ok(inApp(ua, url)?.go.startsWith('intent://'), ua);
  assert.equal(inApp(`${AND} SamsungBrowser/28.0`, url), null);
});
test('메모: 첫 매수를 지우거나 더 이른 매수가 들어와 rid 가 바뀌면 메모를 옮긴다(갈라지면 그대로)', () => {
  const x = [F('02', '09:00:00', '매수', 5, 1000, { id: 'm-1' }), F('03', '09:00:00', '매수', 5, 1000, { id: 'm-2' }), F('04', '09:00:00', '매도', 10, 1100, { id: 'm-3' })];
  const before = buildBook(x).ridOf;
  assert.deepEqual(ridMoves(before, buildBook(x.slice(1)).ridOf), [['키움 일반|2026-11-02|005930', '키움 일반|2026-11-03|005930']]);
  const early = F('01', '09:00:00', '매수', 1, 1000, { id: 'c-1' });
  assert.deepEqual(ridMoves(before, buildBook([...x, early]).ridOf), [['키움 일반|2026-11-02|005930', '키움 일반|2026-11-01|005930']]);
  // 하나뿐인 매수를 지워 판 것들이 날마다 흩어지면 옮기지 않는다
  const y = [F('02', '09:00:00', '매수', 10, 1000, { id: 'b' }), F('03', '09:00:00', '매도', 5, 1100, { id: 's1' }), F('04', '09:00:00', '매도', 5, 1100, { id: 's2' })];
  assert.deepEqual(ridMoves(buildBook(y).ridOf, buildBook(y.slice(1)).ridOf), []);
  // 파일이 다른 계좌 이름으로 알림의 잠정을 갈아 끼울 때
  const { fills } = fromNotes('[삼성증권] 체결안내 에이전트AI 매수 50주 체결가 1,420원', { codes: {}, now });
  const r = fromCsv(csv(row({ b: '삼성', a: 'ISA', c: '123456', n: '에이전트AI', q: 50, p: 1420 })), fills);
  const s = createStore(mem());
  s.add({ fills });
  const old = buildBook(s.fills()).ridOf;
  s.setNote(old.get(fills[0].id), { tags: ['테마'], mistakes: [], memo: '메모', fields: {} });
  s.add(r);
  for (const [a, b] of ridMoves(old, buildBook(s.fills()).ridOf, r.pairs)) s.moveNote(a, b);
  assert.equal(s.notes()['삼성 ISA|2026-11-27|123456'].memo, '메모');
});
test('배당: 같은 배당 알림을 다시 붙여넣어도 한 번만, 다른 계좌·한 달 뒤의 같은 금액은 따로 넣는다', () => {
  const line = '[삼성증권] 분배금 입금 기아 9,500원';
  const a = fromNotes(`${line}\n${line}`, { codes: {}, now });
  assert.equal(a.cash.length, 1);
  assert.equal(fromNotes(line, { codes: {}, now, existingCash: a.cash }).cash.length, 0);
  assert.equal(fromNotes(line, { codes: {}, now, acct: 'ISA', existingCash: a.cash }).cash.length, 1);
  assert.equal(fromNotes(line, { codes: {}, now: new Date(2026, 11, 27, 10), existingCash: a.cash }).cash.length, 1);
});
test('반영: 최신이 위인 순서로 붙여넣어도 판 것이 산 기록 없는 매도가 되지 않는다. 보유분을 팔고 다시 산 순서는 그대로', () => {
  const codes = { 기아: '000270' };
  const r = fromNotes('[영웅문S#] [체결] 기아 매도 5주 93,000원\n[영웅문S#] [체결] 기아 매수 5주 92,100원', { codes, now });
  assert.deepEqual([buildBook(r.fills).orphans.length, buildBook(r.fills).trades.length], [0, 1]);
  const held = [{ id: 'h', broker: '키움', acct: '일반', d: '2026-11-20', t: '09:00:00', code: '000270', name: '기아', side: '매수', qty: 5, px: 90000, status: '확정' }];
  const t = fromNotes('[영웅문S#] [체결] 기아 매도 5주 93,000원\n[영웅문S#] [체결] 기아 매수 5주 92,100원', { codes, now, existing: held });
  assert.ok(!t.flipped);
  const b = buildBook([...held, ...t.fills]);
  assert.deepEqual([b.orphans.length, b.pos[0].qty, b.pos[0].first], [0, 5, '2026-11-27']);
});
test('직접 적기: 시각을 비우면 모름(00:00:00)이라, 파일로 넣은 15:25 매수보다 매도가 먼저 계산되지 않는다', () => {
  assert.deepEqual([manualTime(''), manualTime('9:05'), manualTime('15:25')], ['00:00:00', '09:05:00', '15:25:00']);
  const buy = fromCsv(csv(row({ t: '15:25:00' }))).fills;
  const sell = { ...F('27', manualTime(''), '매도', 10, 71000), src: '직접' };
  assert.equal(buildBook([...buy, sell]).orphans.length, 0);
});
