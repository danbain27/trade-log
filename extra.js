// 직접 적기 · 신호 · 맞춤 · 사용법 · 설치 화면. app.js 가 넘겨준 것만 쓴다.
import { METRICS, checkRule, evaluate, rehearse, ruleText } from './signals.js';
import { sampleData } from './sample.js';
import { inApp } from './parse.js';

// 직접 적기의 시각. 비우면 00:00:00(모름): 그날 산 것은 맨 앞, 판 것은 맨 뒤로 본다(파일로 넣은 체결과 같은 규칙).
// 예전에는 매수 09:00·매도 15:00 으로 채워서, 파일로 넣은 15:25 매수보다 매도가 먼저 계산됐다.
export function manualTime(t) {
  const s = String(t ?? '').trim();
  return /^\d{1,2}:\d{2}$/.test(s) ? `${s.padStart(5, '0')}:00` : '00:00:00';
}

export function setupExtra({ $, esc, won, store, localDay, toN, allFills, codeMap, book, buildNow, noteOf, refresh, personal }) {
  // ---------- 직접 적기 ----------
  $('add-open').addEventListener('click', () => {
    const f = $('add-form');
    f.hidden = !f.hidden;
    $('add-open').setAttribute('aria-expanded', String(!f.hidden));
    if (!$('a-d').value) $('a-d').value = localDay();
  });
  $('add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = (id) => $(id).value.trim();
    const [qty, px, fee, tax] = ['a-qty', 'a-px', 'a-fee', 'a-tax'].map((id) => toN(val(id)));
    const bad = !(qty > 0) ? '수량에 숫자를 적어 주세요.' : !(px > 0) ? '체결가에 숫자를 적어 주세요.'
      : (val('a-fee') && !(fee >= 0)) || (val('a-tax') && !(tax >= 0)) ? '수수료와 세금은 숫자로 적어 주세요.'
        : !val('a-name') || !val('a-broker') || !val('a-acct') ? '종목명·증권사·계좌를 적어 주세요.'
          : val('a-acct') === '모의' || val('a-broker') === '예시' ? '계좌 ‘모의’와 증권사 ‘예시’는 쓸 수 없습니다.' : val('a-d') > localDay() ? '앞날의 체결은 적을 수 없습니다.' : '';
    if (bad) {
      $('add-out').textContent = bad;
      return;
    }
    const f = { id: `m-${Date.now()}`, broker: val('a-broker'), acct: val('a-acct'), d: val('a-d'), t: manualTime(val('a-t')), code: codeMap()[val('a-name')] || '', name: val('a-name'), side: val('a-side'), qty, px, kind: '', ord: '', src: '직접', status: '확정' };
    if (Number.isFinite(fee)) f.fee = fee;
    if (Number.isFinite(tax)) f.tax = tax;
    store.start();
    store.add({ fills: [f] });
    const short = book().orphans.find((o) => o.id === f.id);
    $('add-out').textContent = short ? `넣었습니다. 산 기록보다 ${won(short.qty)}주 많이 팔아 그만큼은 손익에서 뺐습니다.` : `${f.name} ${f.side} ${won(qty)}주를 넣었습니다.`;
    ['a-name', 'a-qty', 'a-px', 'a-fee', 'a-tax'].forEach((id) => { $(id).value = ''; });
    refresh();
  });

  // ---------- 신호 ----------
  let now = [];
  // 내 기록이 하나라도 있으면 예시는 신호에서 뺀다
  const onlySample = () => !allFills().some((f) => f.src !== '예시');
  const ctx = () => ({ fills: onlySample() ? allFills() : allFills().filter((f) => f.src !== '예시'), book: buildNow, note: noteOf });
  function check() {
    now = evaluate(store.set().rules, { ...ctx(), today: localDay() });
    const t = new Date();
    const fresh = store.fire(now, `${localDay(t).slice(5)} ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`, onlySample());
    $('sig-dot').hidden = !now.length;
    notify(fresh.slice(0, 3));
  }
  async function notify(list) {
    try {
      if (!list.length || Notification.permission !== 'granted') return;
      const reg = await navigator.serviceWorker?.getRegistration?.();
      for (const x of list) {
        const o = { body: x.text, tag: x.id, icon: 'icon-192.png' };
        if (reg) await reg.showNotification('매매장부 신호', o);
        else new Notification('매매장부 신호', o);
      }
    } catch {
      // 알림창을 못 쓰는 기기: 화면의 신호로만 알린다
    }
  }
  function renderSignals() {
    const { rules } = store.set();
    $('sig-now').innerHTML = now.map((x) => `<div class="item"><div><b>${esc(x.text)}</b><div class="r-sub">${esc(ruleText(rules.find((r) => r.id === x.rule)))}</div></div><span class="chip warn">신호</span></div>`).join('') || '<div class="empty">걸린 규칙이 없습니다.</div>';
    $('sig-rules').innerHTML = rules.filter((r) => METRICS[r.metric]).map((r) => `<div class="item"><div>${esc(ruleText(r))}<div class="r-sub">${esc(r.acct || '계좌 전체')}</div></div><div class="btns"><label class="sw"><input type="checkbox" data-on="${esc(r.id)}" ${r.on ? 'checked' : ''} aria-label="${esc(ruleText(r))} 켜기"></label><button type="button" class="ghost" data-rdel="${esc(r.id)}">빼기</button></div></div>`).join('') || '<div class="empty">규칙이 없습니다. 아래에서 더해 보세요.</div>';
    $('sig-log').innerHTML = store.fired().slice(0, 50).map((x) => `<div class="item"><div>${esc(x.text)}</div><span class="r-sub">${esc(x.t)}</span></div>`).join('') || '<div class="empty">아직 울린 신호가 없습니다.</div>';
  }
  $('r-metric').innerHTML = Object.entries(METRICS).map(([k, m]) => `<option value="${k}">${m.label} … ${m.unit}</option>`).join('');
  const hint = () => {
    const m = METRICS[$('r-metric').value];
    $('r-unit').textContent = `기준 (${m.unit})`;
    $('r-value').value = m.value;
  };
  $('r-metric').addEventListener('change', hint);
  hint();
  const formRule = () => ({ id: `r${Date.now()}`, metric: $('r-metric').value, value: toN($('r-value').value), acct: $('r-acct').value, on: true });
  $('sig-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const r = formRule();
    const bad = checkRule(r);
    $('r-out').textContent = bad || `넣었습니다: ${ruleText(r)}`;
    if (bad) return;
    store.saveSet({ rules: [...store.set().rules, r] });
    refresh();
  });
  $('r-try').addEventListener('click', () => {
    const r = formRule();
    const bad = checkRule(r);
    if (bad) {
      $('r-out').textContent = bad;
      return;
    }
    const hits = rehearse(r, ctx());
    $('r-out').innerHTML = `체결이 있던 ${new Set(ctx().fills.map((f) => f.d)).size}일 가운데 ${hits.length}번 울렸습니다.${hits.slice(-8).reverse().map((h) => `<br>${esc(h.d)} ${esc(h.text)}`).join('')}${hits.length > 8 ? '<br>(최근 8번만 보입니다)' : ''}`;
  });
  $('sig-push').addEventListener('click', async () => {
    let res = 'no';
    try {
      res = await Notification.requestPermission();
    } catch {
      // 알림창이 없는 브라우저
    }
    $('push-out').textContent = res === 'granted' ? '켰습니다. 앱이 열려 있는 동안 새 신호가 알림창으로 뜹니다.' : '이 기기에서는 알림창을 쓸 수 없거나 꺼져 있습니다. 신호는 이 화면에서 볼 수 있습니다.';
  });

  // ---------- 맞춤 ----------
  function renderCustom() {
    document.querySelectorAll('form[data-list]').forEach((f) => {
      f.querySelector('[data-items]').innerHTML = store.set()[f.dataset.list].map((v) => `<button type="button" class="tag" data-drop="${esc(v)}" aria-label="${esc(v)} 빼기">${esc(v)} ×</button>`).join('') || '<span class="note">아직 없습니다.</span>';
    });
    const kinds = { text: '글', number: '숫자', select: '고르기' };
    $('field-list').innerHTML = store.set().fields.map((x) => `<div class="item"><div><b>${esc(x.name)}</b><div class="r-sub">${kinds[x.type]}${x.options.length ? ` · ${esc(x.options.join(', '))}` : ''}</div></div><button type="button" class="ghost" data-fdel="${esc(x.id)}">빼기</button></div>`).join('') || '<div class="empty">만든 칸이 없습니다.</div>';
  }
  document.querySelectorAll('form[data-list]').forEach((f) => f.addEventListener('submit', (e) => {
    e.preventDefault();
    const i = f.querySelector('input');
    const v = i.value.trim().replace(/^#/, '');
    const k = f.dataset.list;
    if (v && !store.set()[k].includes(v)) store.saveSet({ [k]: [...store.set()[k], v] });
    i.value = '';
    refresh();
  }));
  $('fd-type').addEventListener('change', () => { $('fd-opt-box').hidden = $('fd-type').value !== 'select'; });
  $('field-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('fd-name').value.trim();
    const type = $('fd-type').value;
    const options = type === 'select' ? [...new Set($('fd-opts').value.split(',').map((x) => x.trim()).filter(Boolean))] : [];
    const bad = !name ? '칸 이름을 적어 주세요.' : store.set().fields.some((x) => x.name === name) ? '같은 이름의 칸이 있습니다.' : type === 'select' && options.length < 2 ? '고를 것을 두 개 이상 적어 주세요.' : '';
    $('fd-out').textContent = bad || `‘${name}’ 칸을 만들었습니다.`;
    if (bad) return;
    store.saveSet({ fields: [...store.set().fields, { id: `f${Date.now()}`, name, type, options }] });
    $('fd-name').value = '';
    $('fd-opts').value = '';
    refresh();
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-drop],[data-fdel],[data-rdel]');
    if (!b) return;
    const { drop, fdel, rdel } = b.dataset;
    if (drop !== undefined) {
      const k = b.closest('form').dataset.list;
      store.saveSet({ [k]: store.set()[k].filter((x) => x !== drop) });
    } else if (fdel) store.saveSet({ fields: store.set().fields.filter((x) => x.id !== fdel) });
    else store.saveSet({ rules: store.set().rules.filter((x) => x.id !== rdel) });
    refresh();
  });
  document.addEventListener('change', (e) => {
    if (!e.target.matches('[data-on]')) return;
    store.saveSet({ rules: store.set().rules.map((r) => (r.id === e.target.dataset.on ? { ...r, on: e.target.checked } : r)) });
    refresh();
  });

  // ---------- 사용법 ----------
  const hasSample = () => store.fills().some((f) => f.src === '예시');
  $('g-start').addEventListener('click', () => {
    store.start();
    if (hasSample()) store.removeSample();
    $('g-out').textContent = '';
    if (location.hash === '#fills') refresh();
    else location.hash = '#fills';
  });
  $('g-sample').addEventListener('click', () => {
    if (!hasSample()) store.addSample(sampleData(localDay()));
    store.hideSample(false);
    store.start();
    if (location.hash === '#fills') refresh();
    else location.hash = '#fills';
  });

  // ---------- 설치 ----------
  $('install-box').hidden = personal;
  if (!personal) {
    const inside = inApp(navigator.userAgent, location.href);
    $('inapp').hidden = !inside;
    if (inside) {
      $('inapp-text').textContent = `지금 ${inside.name} 안에서 열렸습니다. 여기서는 설치가 안 되고 적은 기록도 따로 저장되니, ${/iPhone|iPad/.test(navigator.userAgent) ? '사파리로' : '크롬으로'} 다시 열어 주세요.`;
      $('inapp-go').hidden = !inside.go;
      $('inapp-go').href = inside.go;
    }
    let ask = null;
    const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    if (installed) $('install-out').textContent = '이 기기에 설치되어 있습니다.';
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      ask = e;
      $('g-install').hidden = false;
    });
    $('g-install').addEventListener('click', async () => {
      if (!ask) return;
      ask.prompt();
      const { outcome } = await ask.userChoice;
      ask = null;
      $('g-install').hidden = true;
      $('install-out').textContent = outcome === 'accepted' ? '설치했습니다. 홈 화면이나 시작 메뉴에서 여세요.' : '설치하지 않았습니다.';
    });
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
    // 브라우저가 마음대로 자료를 지우지 않게 부탁해 둔다
    navigator.storage?.persist?.().catch(() => {});
  }
  return { check, renderSignals, renderCustom, hasSample };
}
