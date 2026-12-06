// 알림·파일로 들어온 체결을 기록에 반영한다. 같은 체결은 한 번만, 파일이 오면 잠정을 확정으로 갈아 끼운다.
import { buildBook } from './engine.js';
import { brokerKey, parseNote } from './parse.js';

const trimmed = (s) => String(s ?? '').trim();
// 견줄 때만 증권사 이름을 짧게 맞춘다('키움증권' = '키움'). 저장하는 값은 그대로
export const fillKey = (f) => [brokerKey(f.broker), f.d, f.side, f.code || f.name, f.qty, f.px].join('|');
// 같은 주문번호라도 나눠 체결되면 수량·가격이 다르다. 셋이 다 같아야 같은 체결로 본다
const ordKey = (f) => `${fillKey(f)}|${f.ord}`;
const DAY = 864e5;

// 데모(모의) 체결은 서버에서 받아오므로 알림·파일과 견주지 않는다
// existingCash: 이미 있는 배당(같은 배당 알림을 다시 붙여넣어도 한 번만 넣으려고)
export function fromNotes(text, { codes, acct = '일반', now = new Date(), existing = [], existingCash = [] }) {
  const pad = (n) => String(n).padStart(2, '0');
  const d = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const t = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const mine = existing.filter((f) => f.acct !== '모의');
  const haveOrd = new Set(mine.filter((f) => f.ord).map(ordKey));
  // 이미 있는 체결은 하나씩 짝지어 지운다(같은 값으로 두 번 산 기록도 두 번 다시 붙여넣으면 둘 다 합침)
  const pool = mine.map((x) => ({ k: fillKey(x), ord: x.ord || '', used: false }));
  const batch = [];
  const cashKey = (c) => [brokerKey(c.broker), c.acct, c.amt, c.note].join('|');
  const near = (c) => Math.abs(Date.parse(c.d) - Date.parse(d)) <= 7 * DAY;
  const haveCash = new Set(existingCash.filter((c) => c.acct !== '모의' && near(c)).map(cashKey));
  const fills = [];
  const cash = [];
  const log = [];
  String(text).split(/\r?\n/).map(trimmed).filter(Boolean).forEach((line, i) => {
    const p = parseNote(line, codes);
    const note = (res, why) => log.push({ t: `${d.slice(5)} ${t.slice(0, 5)}`, line, res, why });
    const id = `n-${now.getTime()}-${i}`;
    if (p.kind === 'skip') return note('무시', p.why);
    if (p.kind === 'cash') {
      const c = { id, d, broker: p.broker, acct, kind: '배당', amt: p.amt, note: `${p.name} 배당`.trim(), raw: line };
      // 같은 배당 알림을 다시 붙여넣거나 앱 푸시·카톡으로 두 번 받은 것(일주일 안)
      if (haveCash.has(cashKey(c))) return note('합침', '같은 배당이 먼저 옴');
      haveCash.add(cashKey(c));
      cash.push(c);
      return note('배당', `현금 흐름 · ${p.broker} ${acct}`);
    }
    const f = { id, broker: p.broker, acct, d, t, code: p.code, name: p.name, side: p.side, qty: p.qty, px: p.px, kind: '', ord: p.ord, src: '알림', status: p.status, raw: line };
    // 앱 푸시와 카톡이 같은 체결을 알린다. 주문번호·수량·가격이 다 같거나, 한쪽에 주문번호가 없으면 날·종목·수량·가격으로 본다.
    const k = fillKey(f);
    const twin = f.ord && haveOrd.has(ordKey(f));
    const fits = (x) => !x.used && x.k === k && (!x.ord || !f.ord || x.ord === f.ord);
    // 이번에 붙여넣은 줄끼리는 주문번호가 있는 줄 하나와 없는 줄 하나만 짝짓는다(같은 문구 두 줄 = 두 번 산 것)
    const m = twin ? null : pool.find(fits) || batch.find((x) => fits(x) && !x.ord !== !f.ord);
    if (f.ord) haveOrd.add(ordKey(f));
    if (twin || m) {
      if (m) m.used = true;
      return note('합침', '같은 체결이 먼저 옴');
    }
    batch.push({ k, ord: f.ord || '', used: false });
    fills.push(f);
    return note(p.status === '확인 필요' ? '확인 필요' : '반영', p.why ? `${p.why}. 기록에서 종목을 고쳐 주세요` : `체결 · ${f.broker} ${acct}`);
  });
  // 한 번에 붙인 줄은 시각이 같아 줄 순서대로 계산된다. 휴대폰 알림창처럼 최신이 위인 순서면 판 것이 산 것보다 먼저 와서
  // '산 기록이 없는 매도'가 된다. 거꾸로 읽어야 그런 매도가 줄면 거꾸로 읽는다.
  if (fills.some((f) => f.side === '매도') && fills.some((f) => f.side === '매수')) {
    const ids = fills.map((f) => f.id);
    const short = (list) => {
      const mineIds = new Set(list.map((f) => f.id));
      return buildBook([...mine, ...list], 0).orphans.filter((o) => mineIds.has(o.id)).reduce((a, o) => a + o.qty, 0);
    };
    const flipped = fills.map((f, j) => ({ ...f, id: ids[ids.length - 1 - j] }));
    if (short(flipped) < short(fills)) return { fills: flipped, cash, log, flipped: true };
  }
  return { fills, cash, log };
}

// 따옴표로 묶인 "1,234" 도 읽는다. sep 는 칸을 나누는 글자(쉼표, 탭 파일이면 탭)
export function splitCsv(line, sep = ',') {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted && c === '"' && line[i + 1] === '"') {
      cur += '"';
      i++;
    } else if (c === '"') quoted = !quoted;
    else if (c === sep && !quoted) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  return [...out, cur].map(trimmed);
}

export const CSV_HEAD = '일자,시각,증권사,계좌,종목코드,종목명,구분,수량,단가,수수료,세금,주문번호';
const COLS = CSV_HEAD.split(',');
const NEED = ['일자', '증권사', '구분', '수량', '단가'];
const realDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
// 일자: 2026.12.04 · 2026/12/04 · 20261204 · 2026. 12. 4.(맥 넘버스) 를 2026-12-04 꼴로. 모르는 꼴은 그대로 둬서 '일자'로 뺀다
export function dayOf(s) {
  const t = trimmed(s).replace(/\.$/, '');
  const m = t.match(/^(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})$/) || t.match(/^(\d{4})(\d{2})(\d{2})$/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : t;
}
// 시각: 9:03 · 09:03:11 · 090311 · 오후 3:02:00(엑셀이 다시 저장한 꼴) 을 09:03:11 꼴로. 빈칸은 00:00:00(모름), 이상하면 ''
export function clockOf(s) {
  let t = trimmed(s);
  if (!t) return '00:00:00';
  const half = /오전|AM/i.test(t) ? 'am' : /오후|PM/i.test(t) ? 'pm' : '';
  t = t.replace(/오전|오후|AM|PM/gi, '').trim();
  if (/^\d{6}$/.test(t)) t = `${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4)}`;
  const m = t.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return '';
  let h = +m[1];
  if (half && (h < 1 || h > 12)) return '';
  if (half === 'pm' && h < 12) h += 12;
  if (half === 'am' && h === 12) h = 0;
  return h < 24 && +m[2] < 60 && +(m[3] || 0) < 60 ? `${String(h).padStart(2, '0')}:${m[2]}:${m[3] || '00'}` : '';
}
// 엑셀이 지운 앞자리 0 을 되살리고 A005930 의 A 를 뗀다
const codeOf = (s) => (/^\d{1,5}$/.test(s) ? s.padStart(6, '0') : /^A\d{6}$/.test(s) ? s.slice(1) : s.toUpperCase());

// 반환: fills(새로 넣을 것) · replace(갈아 끼울 잠정 id) · pairs(새 id -> 갈아 끼운 잠정 id) · dup · bad(줄 번호) · why(줄 번호별 까닭) · error(파일 전체를 못 읽음)
export function fromCsv(text, existing = [], today = '9999-12-31') {
  const n = (s) => (trimmed(s) ? Number(String(s).replace(/,/g, '')) : NaN);
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/);
  const none = (error) => ({ fills: [], replace: [], pairs: {}, dup: 0, bad: [], why: {}, error });
  const start = lines.findIndex((l) => l.trim());
  if (start < 0) return none('빈 파일입니다.');
  // 탭으로 나눈 파일(엑셀에서 '텍스트(탭으로 분리)'로 저장한 것)도 읽는다
  const sep = lines[start].includes('\t') && !lines[start].includes(',') ? '\t' : ',';
  const split = (l) => splitCsv(l, sep);
  // 머리글이 있으면 이름으로, 없으면 정해진 순서로 읽는다. 다른 순서의 파일이 엉뚱한 칸에 들어가지 않게.
  const head = split(lines[start]);
  const named = head.some((h) => COLS.includes(h));
  // 아는 머리글이 하나도 없는데 첫 칸이 날짜도 아니면 증권사 원본 같은 다른 양식이다
  if (!named && !realDay(dayOf(head[0]))) return none(`머리글이 매매장부 양식과 다릅니다(읽은 머리글: ${head.slice(0, 5).join(', ')}${head.length > 5 ? ' …' : ''}). 첫 줄을 위에 보이는 머리글로 바꾸거나, AI 에게 바꿔 달라고 하세요.`);
  const cols = named ? head : COLS;
  const miss = NEED.filter((c) => !cols.includes(c));
  if (miss.length) return none(`머리글에 ${miss.join('·')} 칸이 없습니다.`);
  if (!cols.includes('종목명') && !cols.includes('종목코드')) return none('머리글에 종목명이나 종목코드 칸이 있어야 합니다.');
  const twice = COLS.find((c) => cols.filter((x) => x === c).length > 1);
  if (twice) return none(`머리글에 ${twice} 칸이 두 번 있습니다.`);

  const mine = existing.filter((f) => f.acct !== '모의');
  // 종목코드가 빈 줄은 기록에 있는 같은 이름의 코드로 채운다(코드 있는 알림과 한 종목으로 묶이게)
  const codeByName = Object.fromEntries(mine.filter((x) => x.code).map((x) => [x.name, x.code]));
  // 같은 체결인가. 나눠 체결되면 똑같은 줄이 여러 번 나오므로 하나씩 짝지어 지운다.
  const item = (a, b) => (a.code && b.code ? a.code === b.code : a.name === b.name || (!!a.code && a.code === b.code));
  const sameBroker = (a, b) => brokerKey(a.broker) === brokerKey(b.broker);
  const same = (a, b) => sameBroker(a, b) && a.d === b.d && a.side === b.side && a.qty === b.qty && a.px === b.px && item(a, b)
    && (b.src !== '파일' || a.acct === b.acct) && (!a.ord || !b.ord || a.ord === b.ord);
  // 알림으로 넣은 잠정: 코드가 둘 다 있으면 코드로, 알림에만 있으면 이름으로, 알림에 없으면(확인 필요 = 이름이 틀렸을 수 있음) 값만으로 견준다
  const looseSame = (f, x) => sameBroker(f, x) && x.d === f.d && x.side === f.side && x.qty === f.qty && x.px === f.px
    && (x.code && f.code ? x.code === f.code : x.code ? x.name === f.name : true);
  const firm = mine.filter((x) => x.status === '확정');
  const loose = mine.filter((x) => x.status !== '확정');
  const fills = [];
  const replace = [];
  const pairs = {};
  const bad = [];
  const why = {};
  let dup = 0;
  const stamp = Date.now();
  lines.forEach((l, i) => {
    if (!l.trim() || i < start || (named && i === start)) return;
    const cell = split(l);
    const get = (c) => (cols.includes(c) ? cell[cols.indexOf(c)] ?? '' : '');
    const [broker, acct, side] = ['증권사', '계좌', '구분'].map(get);
    const d = dayOf(get('일자'));
    const [qty, px, fee, tax] = ['수량', '단가', '수수료', '세금'].map(get);
    const code = codeOf(get('종목코드')) || codeByName[get('종목명')] || '';
    const name = get('종목명') || code;
    const t = clockOf(get('시각'));
    const no = !realDay(d) ? '일자' : d > today ? '앞날의 일자' : !t ? '시각' : !broker ? '증권사 없음' : broker.startsWith('예시') ? '증권사 이름에 예시' : acct === '모의' ? '계좌 이름이 모의'
      : !['매수', '매도'].includes(side) ? '구분' : !(n(qty) > 0) ? '수량' : !(n(px) > 0) ? '단가' : !name ? '종목 없음'
        : code && !/^[0-9A-Z]{6}$/.test(code) ? '종목코드(6자리)' : fee && !(n(fee) >= 0) ? '수수료' : tax && !(n(tax) >= 0) ? '세금' : '';
    if (no) {
      bad.push(i + 1);
      why[i + 1] = no;
      return;
    }
    const f = { id: `c-${stamp}-${i}`, broker, acct: acct || '일반', d, t, code, name, side, qty: n(qty), px: n(px), kind: '', ord: get('주문번호'), src: '파일', status: '확정' };
    if (fee) f.fee = n(fee);
    if (tax) f.tax = n(tax);
    const h = firm.findIndex((x) => same(f, x));
    if (h >= 0) {
      firm.splice(h, 1);
      dup++;
      return;
    }
    const k = loose.findIndex((x) => looseSame(f, x));
    if (k >= 0) {
      const old = loose.splice(k, 1)[0].id;
      replace.push(old);
      pairs[f.id] = old;
    }
    fills.push(f);
  });
  return { fills, replace, pairs, dup, bad, why, error: '' };
}
