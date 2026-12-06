// 이 기기(localStorage)에만 저장. 서버로 보내는 것은 없다.
export const DEFAULTS = {
  tags: ['장기', '적립식', '테마', '단타'],
  mistakes: ['추격매수', '손절 지연', '물타기', '이유 없는 매매'],
  fields: [{ id: 'why', name: '산 이유', type: 'text', options: [] }, { id: 'mood', name: '그때 마음', type: 'select', options: ['차분', '조급', '불안', '욕심'] }],
  rules: [
    { id: 'r1', metric: 'dayPnl', value: -100000, acct: '', on: true },
    { id: 'r2', metric: 'losses', value: 3, acct: '', on: true },
    { id: 'r3', metric: 'mistake', value: 2, acct: '', on: true },
    { id: 'r4', metric: 'review', value: 1, acct: '', on: true },
  ],
};
const blank = () => ({ notes: {}, fills: [], cash: [], inbox: [], fired: [], prices: {}, set: structuredClone(DEFAULTS), started: false, sampleSeen: false, hideSample: false });
// 백업이나 저장된 자료의 한 줄을 화면이 쓰는 모양으로 맞춘다. 빠진 칸은 기본값으로 채우고, 쓸 수 없는 줄은 null.
// (AI·메모장으로 고친 백업에 시각·종목코드가 빠지거나 수량이 글자로 들어가면 화면이 통째로 비었다)
const num = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(/,/g, '')) : NaN);
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const isDay = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
const text = (v, d = '') => (v === undefined || v === null ? d : String(v));
export function cleanFill(f) {
  if (!isObj(f)) return null;
  const qty = num(f.qty);
  const px = num(f.px);
  if (f.id === undefined || f.id === null || f.id === '' || !isDay(f.d) || !['매수', '매도'].includes(f.side) || !(qty > 0) || !(px > 0) || !Number.isFinite(qty) || !Number.isFinite(px)) return null;
  const out = { ...f, id: String(f.id), qty, px, t: typeof f.t === 'string' && f.t ? f.t : '00:00:00', code: text(f.code), broker: text(f.broker), acct: text(f.acct, '일반'), kind: text(f.kind), ord: text(f.ord), status: text(f.status, '확정') || '확정', src: text(f.src, '직접') || '직접' };
  out.name = text(f.name) || out.code;
  if (!out.name) return null;
  for (const k of ['fee', 'tax']) {
    if (out[k] === undefined || out[k] === null || out[k] === '') delete out[k];
    else if (num(out[k]) >= 0) out[k] = num(out[k]);
    else return null;
  }
  return out;
}
export function cleanCash(c) {
  if (!isObj(c)) return null;
  const amt = num(c.amt);
  if (!isDay(c.d) || !(amt > 0) || !Number.isFinite(amt)) return null;
  return { ...c, amt, broker: text(c.broker), acct: text(c.acct, '일반'), kind: text(c.kind, '입금') || '입금', note: text(c.note) };
}
const cleanNote = (n) => (isObj(n) ? { ...n, tags: Array.isArray(n.tags) ? n.tags.map(String) : [], mistakes: Array.isArray(n.mistakes) ? n.mistakes.map(String) : [], memo: text(n.memo), fields: isObj(n.fields) ? n.fields : {} } : null);
// 자료 전체를 맞춘다. bad = 버린 체결·입출금 줄 수
function clean(j) {
  let bad = 0;
  const keep = (list, fn) => list.map(fn).filter((x) => x || !++bad);
  const notes = Object.fromEntries(Object.entries(j.notes).map(([k, v]) => [k, cleanNote(v)]).filter(([, v]) => v));
  const fields = j.set.fields.filter(isObj).map((x) => ({ ...x, id: text(x.id), name: text(x.name), type: ['text', 'number', 'select'].includes(x.type) ? x.type : 'text', options: Array.isArray(x.options) ? x.options.map(String) : [] })).filter((x) => x.id && x.name);
  return {
    data: { ...j, notes, fills: keep(j.fills, cleanFill), cash: keep(j.cash, cleanCash), inbox: j.inbox.filter(isObj), fired: j.fired.filter(isObj), prices: isObj(j.prices) ? j.prices : {},
      set: { ...j.set, tags: j.set.tags.map(String), mistakes: j.set.mistakes.map(String), fields, rules: j.set.rules.filter(isObj) } },
    bad,
  };
}
const valid = (j) => j && typeof j === 'object' && j.notes && typeof j.notes === 'object'
  && [j.fills, j.cash, j.inbox, j.fired].every(Array.isArray) && j.set && [j.set.tags, j.set.mistakes, j.set.fields, j.set.rules].every(Array.isArray);

export function createStore(storage, key = 'trade-log.v2') {
  let s = blank();
  let ok = true;
  try {
    const raw = storage.getItem(key);
    if (raw) {
      const j = { ...blank(), ...JSON.parse(raw) };
      if (!valid(j)) throw new Error('깨진 자료');
      const c = clean(j);
      s = c.data;
      // 맞추다 버린 줄이 있으면 원래 자료를 따로 남겨 둔다. 저장 공간이 모자라 못 남겨도 읽은 기록은 그대로 쓴다
      // (여기서 예외가 나 빈 자료로 시작하면 다음 저장 때 기록이 통째로 덮인다)
      if (c.bad) {
        try {
          storage.setItem(`${key}.broken`, raw);
        } catch { /* 저장 공간 부족 */ }
      }
    }
  } catch {
    ok = false;
    // 읽지 못한 자료를 새 자료로 덮어 잃지 않게 따로 남겨 둔다
    try {
      const raw = storage.getItem(key);
      if (raw) storage.setItem(`${key}.broken`, raw);
    } catch { /* 저장이 막힌 브라우저 */ }
  }
  const commit = () => {
    try {
      storage.setItem(key, JSON.stringify(s));
      ok = true;
    } catch {
      ok = false;
    }
    return ok;
  };
  return {
    ok: () => ok,
    notes: () => s.notes,
    fills: () => s.fills,
    cash: () => s.cash,
    inbox: () => s.inbox,
    fired: () => s.fired,
    set: () => s.set,
    started: () => s.started,
    prices: () => s.prices,
    setPrice(key, px, d) {
      if (px > 0) s.prices[key] = { px, d };
      else delete s.prices[key];
      return commit();
    },
    sampleSeen: () => s.sampleSeen,
    sampleHidden: () => s.hideSample,
    hideSample(on) {
      s.hideSample = on;
      return commit();
    },
    addSample(x) {
      s.fills.push(...x.fills);
      s.cash.push(...x.cash);
      Object.assign(s.notes, x.notes);
      Object.assign(s.prices, x.prices);
      s.sampleSeen = true;
      s.hideSample = false;
      return commit();
    },
    start() {
      s.started = true;
      return commit();
    },
    setNote(rid, note) {
      s.notes[rid] = note;
      return commit();
    },
    saveSet(patch) {
      s.set = { ...s.set, ...patch };
      return commit();
    },
    // 처음 울린 신호만 골라 남기고 돌려준다
    fire(list, when, sample = false) {
      const have = new Set(s.fired.map((x) => x.id));
      const fresh = list.filter((x) => !have.has(x.id)).map((x) => ({ ...x, t: when, ...(sample ? { sample } : {}) }));
      if (fresh.length) {
        s.fired = [...fresh, ...s.fired].slice(0, 300);
        commit();
      }
      return fresh;
    },
    add({ fills = [], cash = [], log = [], replace = [] }) {
      s.fills = [...s.fills.filter((f) => !replace.includes(f.id)), ...fills];
      s.cash.push(...cash);
      s.inbox = [...log.slice().reverse(), ...s.inbox].slice(0, 100);
      return commit();
    },
    edit(id, patch) {
      s.fills = s.fills.map((f) => (f.id === id ? { ...f, ...patch } : f));
      return commit();
    },
    // 지우거나 종목을 고쳐 rid 가 바뀌면 메모를 새 rid 로 옮긴다
    moveNote(from, to) {
      if (from !== to && s.notes[from] && !s.notes[to]) {
        s.notes[to] = s.notes[from];
        delete s.notes[from];
        commit();
      }
    },
    remove(id) {
      s.fills = s.fills.filter((f) => f.id !== id);
      s.cash = s.cash.filter((c) => c.id !== id);
      return commit();
    },
    removeSample() {
      s.fills = s.fills.filter((f) => f.src !== '예시');
      s.cash = s.cash.filter((c) => c.src !== '예시');
      s.notes = Object.fromEntries(Object.entries(s.notes).filter(([k]) => !k.startsWith('예시 ')));
      s.prices = Object.fromEntries(Object.entries(s.prices).filter(([k]) => !k.startsWith('예시|')));
      s.fired = s.fired.filter((x) => !x.sample);
      s.sampleSeen = true;
      return commit();
    },
    dump: () => JSON.stringify(s),
    // 하나라도 쓸 수 없는 체결·입출금 줄이 있으면 아무것도 바꾸지 않는다(검사를 다 통과한 뒤에만 저장)
    restore(raw) {
      const given = JSON.parse(raw);
      const j = { ...blank(), ...given };
      if (!given || !given.notes || ![given.fills, given.cash, given.inbox].every(Array.isArray) || !valid(j)) throw new Error('백업 내용이 아닙니다');
      const at = (list, fn) => list.findIndex((x) => !fn(x));
      const f = at(j.fills, cleanFill);
      const c = at(j.cash, cleanCash);
      if (f >= 0 || c >= 0) {
        const e = new Error('백업 줄이 이상합니다');
        e.userText = f >= 0 ? `${f + 1}번째 체결의 일자·구분·수량·단가 중 빠지거나 틀린 것이 있습니다` : `${c + 1}번째 입출금·배당의 일자·금액이 틀렸습니다`;
        throw e;
      }
      s = clean(j).data;
      return commit();
    },
  };
}
