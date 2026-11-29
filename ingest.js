// 알림·파일로 들어온 체결을 기록에 반영한다. 같은 체결은 한 번만, 파일이 오면 잠정을 확정으로 갈아 끼운다.
import { parseNote } from './parse.js';

const trimmed = (s) => String(s ?? '').trim();
export const fillKey = (f) => [f.broker, f.d, f.side, f.code || f.name, f.qty, f.px].join('|');
const ordKey = (f) => `${f.broker}|${f.d}|${f.ord}`;

// 데모(모의) 체결은 서버에서 받아오므로 알림·파일과 견주지 않는다
export function fromNotes(text, { codes, acct = '일반', now = new Date(), existing = [] }) {
  const pad = (n) => String(n).padStart(2, '0');
  const d = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const t = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const mine = existing.filter((f) => f.acct !== '모의');
  const have = new Set(mine.map(fillKey));
  const haveOrd = new Set(mine.filter((f) => f.ord).map(ordKey));
  const fills = [];
  const cash = [];
  const log = [];
  String(text).split(/\r?\n/).map(trimmed).filter(Boolean).forEach((line, i) => {
    const p = parseNote(line, codes);
    const note = (res, why) => log.push({ t: `${d.slice(5)} ${t.slice(0, 5)}`, line, res, why });
    const id = `n-${now.getTime()}-${i}`;
    if (p.kind === 'skip') return note('무시', p.why);
    if (p.kind === 'cash') {
      cash.push({ id, d, broker: p.broker, acct, kind: '배당', amt: p.amt, note: `${p.name} 배당`.trim() });
      return note('배당', `현금 흐름 · ${p.broker} ${acct}`);
    }
    const f = { id, broker: p.broker, acct, d, t, code: p.code, name: p.name, side: p.side, qty: p.qty, px: p.px, kind: '', ord: p.ord, src: '알림', status: p.status, raw: line };
    // 앱 푸시와 카톡이 같은 체결을 알린다. 주문번호가 같거나, 한쪽에 없으면 날·종목·수량·가격으로 본다.
    const twin = f.ord && haveOrd.has(ordKey(f));
    const same = have.has(fillKey(f)) && !(f.ord && [...mine, ...fills].some((x) => fillKey(x) === fillKey(f) && x.ord && x.ord !== f.ord));
    if (twin || same) return note('합침', '같은 체결이 먼저 옴');
    have.add(fillKey(f));
    if (f.ord) haveOrd.add(ordKey(f));
    fills.push(f);
    return note(p.status === '확인 필요' ? '확인 필요' : '반영', p.why ? `${p.why}. 기록에서 종목을 고쳐 주세요` : `체결 · ${f.broker} ${acct}`);
  });
  return { fills, cash, log };
}

// 따옴표로 묶인 "1,234" 도 읽는다
export function splitCsv(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted && c === '"' && line[i + 1] === '"') {
      cur += '"';
      i++;
    } else if (c === '"') quoted = !quoted;
    else if (c === ',' && !quoted) {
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
// 시각: 9:03 · 09:03:11 을 09:03:11 꼴로. 빈칸은 00:00:00(모름), 이상하면 ''
function clockOf(s) {
  if (!s) return '00:00:00';
  const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  return m && +m[1] < 24 && +m[2] < 60 && +(m[3] || 0) < 60 ? `${m[1].padStart(2, '0')}:${m[2]}:${m[3] || '00'}` : '';
}
// 엑셀이 지운 앞자리 0 을 되살리고 A005930 의 A 를 뗀다
const codeOf = (s) => (/^\d{1,5}$/.test(s) ? s.padStart(6, '0') : /^A\d{6}$/.test(s) ? s.slice(1) : s.toUpperCase());

// 반환: fills(새로 넣을 것) · replace(갈아 끼울 잠정 id) · dup · bad(줄 번호) · why(줄 번호별 까닭) · error(파일 전체를 못 읽음)
export function fromCsv(text, existing = [], today = '9999-12-31') {
  const n = (s) => (trimmed(s) ? Number(String(s).replace(/,/g, '')) : NaN);
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/);
  const none = (error) => ({ fills: [], replace: [], dup: 0, bad: [], why: {}, error });
  const start = lines.findIndex((l) => l.trim());
  if (start < 0) return none('빈 파일입니다.');
  // 머리글이 있으면 이름으로, 없으면 정해진 순서로 읽는다. 다른 순서의 파일이 엉뚱한 칸에 들어가지 않게.
  const head = splitCsv(lines[start]);
  const named = head.some((h) => COLS.includes(h));
  const cols = named ? head : COLS;
  const miss = NEED.filter((c) => !cols.includes(c));
  if (miss.length) return none(`머리글에 ${miss.join('·')} 칸이 없습니다.`);
  if (!cols.includes('종목명') && !cols.includes('종목코드')) return none('머리글에 종목명이나 종목코드 칸이 있어야 합니다.');
  const twice = COLS.find((c) => cols.filter((x) => x === c).length > 1);
  if (twice) return none(`머리글에 ${twice} 칸이 두 번 있습니다.`);

  const mine = existing.filter((f) => f.acct !== '모의');
  // 같은 체결인가. 나눠 체결되면 똑같은 줄이 여러 번 나오므로 하나씩 짝지어 지운다.
  const item = (a, b) => (a.code && b.code ? a.code === b.code : a.name === b.name || (!!a.code && a.code === b.code));
  const same = (a, b) => a.broker === b.broker && a.d === b.d && a.side === b.side && a.qty === b.qty && a.px === b.px && item(a, b)
    && (b.src !== '파일' || a.acct === b.acct) && (!a.ord || !b.ord || a.ord === b.ord);
  const firm = mine.filter((x) => x.status === '확정');
  const loose = mine.filter((x) => x.status !== '확정');
  const fills = [];
  const replace = [];
  const bad = [];
  const why = {};
  let dup = 0;
  const stamp = Date.now();
  lines.forEach((l, i) => {
    if (!l.trim() || i < start || (named && i === start)) return;
    const cell = splitCsv(l);
    const get = (c) => (cols.includes(c) ? cell[cols.indexOf(c)] ?? '' : '');
    const [d, broker, acct, side] = ['일자', '증권사', '계좌', '구분'].map(get);
    const [qty, px, fee, tax] = ['수량', '단가', '수수료', '세금'].map(get);
    const code = codeOf(get('종목코드'));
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
    const k = loose.findIndex((x) => x.broker === f.broker && x.d === f.d && x.side === f.side && x.qty === f.qty && x.px === f.px && (x.code ? x.code === f.code : true));
    if (k >= 0) replace.push(loose.splice(k, 1)[0].id);
    fills.push(f);
  });
  return { fills, replace, dup, bad, why, error: '' };
}
