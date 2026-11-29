// 증권사 알림 문구 -> 체결 · 배당 · 무시. 실제 문구를 받기 전이라 두루 통하는 규칙만 둔다.
const BROKER_RE = [[/영웅문|키움/, '키움'], [/토스/, '토스'], [/삼성증권|mPOP/, '삼성'], [/미래에셋|M-STOCK/, '미래'], [/한국투자|한투/, '한투'], [/NH투자|나무/, 'NH']];
const toNum = (s) => Number(String(s).replace(/,/g, ''));
const NOISE = /체결|안내|매수|매도|구매|판매|완료|증권|카카오톡|영웅문|^[\d,(]/;

export function parseNote(text, codes = {}) {
  const txt = String(text).replace(/\s+/g, ' ').trim();
  const broker = (BROKER_RE.find(([re]) => re.test(txt)) || [])[1] || '';
  if (!txt) return { kind: 'skip', why: '빈 문구' };
  if (/취소|정정|거부/.test(txt)) return { kind: 'skip', why: '취소·정정·거부는 체결이 아님' };
  if (/접수/.test(txt) && !/체결/.test(txt)) return { kind: 'skip', why: '주문 접수는 체결이 아님' };
  const bare = txt.replace(/\[[^\]]*\]/g, ' ').replace(/^[^:]*:/, ' ').trim();
  // 긴 이름부터 찾아 '삼성전자우'를 '삼성전자'로 읽지 않게 한다
  const known = Object.keys(codes).sort((a, b) => b.length - a.length).find((n) => bare.includes(n)) || '';
  if (/분배금|배당/.test(txt)) {
    const a = txt.match(/([\d,]+)\s*원/);
    return a && broker ? { kind: 'cash', broker, amt: toNum(a[1]), name: known || bare.split(' ').filter((w) => !/분배금|배당|입금|\d/.test(w)).join(' ') } : { kind: 'skip', why: '배당 금액이나 증권사를 못 찾음' };
  }
  const side = /매수|구매/.test(txt) ? '매수' : /매도|판매/.test(txt) ? '매도' : '';
  const q = txt.match(/([\d,]+)\s*주(?![당문])/);
  if (!side || !q) return { kind: 'skip', why: '체결 아님' };
  if (/\$/.test(txt)) return { kind: 'skip', why: '해외 주식은 아직 기록하지 않음' };
  const p = txt.match(/(?:체결가|1주당|단가)\s*:?\s*([\d,]+)\s*원?/) || txt.match(/([\d,]+)\s*원/);
  const qty = toNum(q[1]);
  const px = p ? toNum(p[1]) : 0;
  if (!broker || !(px > 0) || !(qty > 0)) return { kind: 'skip', why: `${!broker ? '증권사' : '가격'}를 못 찾음` };
  const ord = (txt.match(/주문번호\s*:?\s*(\w+)/) || [])[1] || '';
  const name = known || bare.split(' ').find((w) => !NOISE.test(w)) || '알 수 없음';
  return { kind: 'fill', status: known ? '잠정' : '확인 필요', why: known ? '' : '종목코드를 못 찾음', broker, side, qty, px, name, code: codes[known] || '', ord };
}

// 카카오톡 같은 앱 안의 브라우저인지(설치가 안 되고 기록도 따로 저장된다). 아니면 null
export function inApp(ua, url) {
  const name = /KAKAOTALK/i.test(ua) ? '카카오톡' : /NAVER\(inapp/i.test(ua) ? '네이버 앱' : /Instagram/i.test(ua) ? '인스타그램' : /FBAN|FBAV/i.test(ua) ? '페이스북' : /\bLine\//i.test(ua) ? '라인' : '';
  if (!name) return null;
  const clean = url.split('#')[0];
  const go = name === '카카오톡' ? `kakaotalk://web/openExternal?url=${encodeURIComponent(clean)}`
    : /Android/i.test(ua) ? `intent://${clean.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.android.chrome;end` : '';
  return { name, go };
}
