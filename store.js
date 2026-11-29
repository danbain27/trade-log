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
      s = j;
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
    restore(text) {
      const j = { ...blank(), ...JSON.parse(text) };
      const given = JSON.parse(text);
      if (!given || !given.notes || ![given.fills, given.cash, given.inbox].every(Array.isArray) || !valid(j)) throw new Error('백업 내용이 아닙니다');
      s = j;
      return commit();
    },
  };
}
