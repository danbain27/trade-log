// 증권사 알림 문구 -> 체결 · 배당 · 무시. 실제 문구를 받기 전이라 두루 통하는 규칙만 둔다.
const BROKER_RE = [[/영웅문|키움/, '키움'], [/토스/, '토스'], [/삼성증권|mPOP/, '삼성'], [/미래에셋|M-STOCK/, '미래'], [/한국투자|한투/, '한투'], [/NH투자|나무/, 'NH']];
const toNum = (s) => Number(String(s).replace(/,/g, ''));
const NOISE = /체결|안내|매수|매도|구매|판매|완료|증권|카카오톡|영웅문|^[\d,(]/;
// 증권사 이름을 견줄 때 쓰는 짧은 이름: '키움증권'·'영웅문' -> '키움', 'KB증권' -> 'KB'. 저장하는 값은 바꾸지 않는다.
export function brokerKey(s) {
  const t = String(s ?? '').trim();
  const hit = BROKER_RE.find(([re]) => re.test(t));
  return hit ? hit[1] : t.replace(/\s*증권$/, '');
}
const LETTER = /[가-힣A-Za-z]/;
// 문구 안에서 종목 이름 n 이 따로 떨어진 낱말로 있는가. '삼성전자우'·'카카오뱅크'·'KODEX 200선물…' 를 짧은 이름으로 읽지 않게
// 앞뒤에 글자가 붙어 있으면 다른 종목으로 본다. 단 이름 바로 뒤의 조사 한 글자('삼성전자를'·'삼성전자의')는 이름이 끝난 것으로 본다
// (조사 뒤에 또 글자가 붙으면 'LG이노텍' 처럼 다른 종목). 빈칸이 든 이름('KODEX 200')만 바로 뒤 낱말이 알림의 흔한 말인지 본다
// ('KODEX 200 선물인버스2X' 는 다른 종목). 한 낱말 이름 뒤의 낱말('삼성전자 배당금이')은 이름의 일부가 아니다.
const PARTICLE = /[을를이가은는의에도와과]/;
const glued = (c) => !!c && (LETTER.test(c) || /\d/.test(c));
function standsAlone(bare, n) {
  for (let i = bare.indexOf(n); i >= 0; i = bare.indexOf(n, i + 1)) {
    const a = bare[i - 1];
    let end = i + n.length;
    if (glued(a)) continue;
    if (bare[end] && PARTICLE.test(bare[end]) && !glued(bare[end + 1])) end++;
    const b = bare[end];
    if (b && (LETTER.test(b) || (/\d/.test(b) && /\d$/.test(n)))) continue;
    if (!n.includes(' ')) return true;
    const next = bare.slice(end).trim().split(' ')[0] || '';
    if (!next || NOISE.test(next) || /^[·:\-]/.test(next)) return true;
  }
  return false;
}
const DIVIDEND = /분배금|배당금|(?:^|\s)배당(?:\s|입금|지급|$)/;

export function parseNote(text, codes = {}) {
  const txt = String(text).replace(/\s+/g, ' ').trim();
  const broker = (BROKER_RE.find(([re]) => re.test(txt)) || [])[1] || '';
  if (!txt) return { kind: 'skip', why: '빈 문구' };
  if (/취소|정정|거부/.test(txt)) return { kind: 'skip', why: '취소·정정·거부는 체결이 아님' };
  if (/접수/.test(txt) && !/체결/.test(txt)) return { kind: 'skip', why: '주문 접수는 체결이 아님' };
  const bare = txt.replace(/\[[^\]]*\]/g, ' ').replace(/^[^:]*:/, ' ').replace(/\s+/g, ' ').trim();
  // 긴 이름부터 찾아 '삼성전자우'를 '삼성전자'로 읽지 않게 한다
  const known = Object.keys(codes).filter(Boolean).sort((a, b) => b.length - a.length).find((n) => standsAlone(bare, n)) || '';
  const side = /매수|구매/.test(txt) ? '매수' : /매도|판매/.test(txt) ? '매도' : '';
  const q = txt.match(/([\d,]+)\s*주(?![당문])/);
  // 매수·매도와 수량이 있으면 체결로 먼저 본다. 'PLUS 고배당주'처럼 종목 이름에 든 '배당'을 배당 입금으로 읽지 않게
  // 배당은 종목 이름을 뺀 나머지에서 '분배금·배당금·배당' 낱말로만 찾는다.
  const rest = known ? bare.replace(known, ' ') : bare;
  if (!(side && q) && DIVIDEND.test(rest)) {
    const a = txt.match(/([\d,]+)\s*원/);
    const name = known || bare.split(' ').filter((w) => !/^(분배금|배당금?|입금|지급|안내|완료)$/.test(w) && !/\d/.test(w) && !NOISE.test(w)).join(' ');
    return a && broker ? { kind: 'cash', broker, amt: toNum(a[1]), name } : { kind: 'skip', why: '배당 금액이나 증권사를 못 찾음' };
  }
  if (!side || !q) return { kind: 'skip', why: '체결 아님' };
  if (/\$/.test(txt)) return { kind: 'skip', why: '해외 주식은 아직 기록하지 않음' };
  const p = txt.match(/(?:체결가|1주당|단가)\s*:?\s*([\d,]+)\s*원?/) || txt.match(/([\d,]+)\s*원/);
  const qty = toNum(q[1]);
  const px = p ? toNum(p[1]) : 0;
  if (!broker || !(px > 0) || !(qty > 0)) return { kind: 'skip', why: `${!broker ? '증권사' : '가격'}를 못 찾음` };
  const ord = (txt.match(/주문번호\s*:?\s*(\w+)/) || [])[1] || '';
  // 모르는 종목은 흔한 말이 아닌 낱말이 처음 이어지는 곳을 이름으로 둔다('TIGER 미국배당다우존스 매도' -> 'TIGER 미국배당다우존스')
  const words = bare.split(' ');
  const from = words.findIndex((w) => !NOISE.test(w));
  const until = words.findIndex((w, i) => i > from && NOISE.test(w));
  const name = known || (from < 0 ? '' : words.slice(from, until < 0 ? undefined : until).join(' ')) || '알 수 없음';
  return { kind: 'fill', status: known ? '잠정' : '확인 필요', why: known ? '' : '종목코드를 못 찾음', broker, side, qty, px, name, code: codes[known] || '', ord };
}

// 앱 안의 브라우저(설치가 안 되고 기록도 따로 저장된다)인지. 아니면 null
const IN_APP = [[/KAKAOTALK/i, '카카오톡'], [/NAVER\(inapp/i, '네이버 앱'], [/Instagram/i, '인스타그램'], [/FBAN|FBAV/i, '페이스북'], [/\bLine\//i, '라인'],
  [/\bBAND\//, '밴드'], [/DaumApps/i, '다음 앱'], [/Barcelona/, '스레드'], [/Telegram/i, '텔레그램'], [/everytimeApp/i, '에브리타임']];
export function inApp(ua, url) {
  // 목록에 없는 앱도 안드로이드 웹뷰 표시('; wv)')가 있으면 앱 안 브라우저로 본다(크롬·삼성 인터넷·설치한 앱에는 없음)
  const name = (IN_APP.find(([re]) => re.test(ua)) || [])[1] || (/Android/i.test(ua) && /; wv\)/.test(ua) ? '이 앱' : '');
  if (!name) return null;
  const clean = url.split('#')[0];
  const go = name === '카카오톡' ? `kakaotalk://web/openExternal?url=${encodeURIComponent(clean)}`
    : /Android/i.test(ua) ? `intent://${clean.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.android.chrome;end` : '';
  return { name, go };
}
