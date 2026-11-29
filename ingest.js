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
// 반환: fills(새로 넣을 것) · replace(갈아 끼울 잠정 id) · dup · bad(줄 번호)
export function fromCsv(text, existing = []) {
  const n = (s) => (trimmed(s) ? Number(String(s).replace(/,/g, '')) : NaN);
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const mine = existing.filter((f) => f.acct !== '모의');
  // 나눠 체결되면 똑같은 줄이 여러 번 나올 수 있어 개수로 센다
  const have = {};
  for (const f of mine.filter((x) => x.status === '확정')) have[fillKey(f)] = (have[fillKey(f)] || 0) + 1;
  const loose = mine.filter((x) => x.status !== '확정');
  const fills = [];
  const replace = [];
  const bad = [];
  let dup = 0;
  const stamp = Date.now();
  lines.forEach((l, i) => {
    const [d, t, broker, acct, code, name, side, qty, px, fee, tax, ord] = splitCsv(l);
    if (i === 0 && d.includes('일자')) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !broker || acct === '모의' || !['매수', '매도'].includes(side) || !(n(qty) > 0) || !(n(px) > 0)) {
      bad.push(i + 1);
      return;
    }
    const f = { id: `c-${stamp}-${i}`, broker, acct: acct || '일반', d, t: t || '00:00:00', code: code || '', name: name || code || '', side, qty: n(qty), px: n(px), kind: '', ord: ord || '', src: '파일', status: '확정' };
    if (Number.isFinite(n(fee))) f.fee = n(fee);
    if (Number.isFinite(n(tax))) f.tax = n(tax);
    if (have[fillKey(f)] > 0) {
      have[fillKey(f)]--;
      dup++;
      return;
    }
    const k = loose.findIndex((x) => x.broker === f.broker && x.d === f.d && x.side === f.side && x.qty === f.qty && x.px === f.px && (x.code ? x.code === f.code : true));
    if (k >= 0) replace.push(loose.splice(k, 1)[0].id);
    fills.push(f);
  });
  return { fills, replace, dup, bad };
}
