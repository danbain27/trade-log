import test from 'node:test';
import assert from 'node:assert/strict';
import { inApp } from '../parse.js';

const url = 'https://danbain27.github.io/trade-log/#guide';
const AND = 'Mozilla/5.0 (Linux; Android 15; SM-S938N) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

test('앱 안 브라우저: 카카오톡은 밖에서 열기, 안드로이드 다른 앱은 크롬으로, 아이폰 다른 앱은 글만', () => {
  for (const ua of [AND, IOS]) assert.equal(inApp(`${ua} KAKAOTALK 25.1.0`, url).go, 'kakaotalk://web/openExternal?url=https%3A%2F%2Fdanbain27.github.io%2Ftrade-log%2F');
  assert.equal(inApp(`${AND} NAVER(inapp; search; 1300)`, url).go, 'intent://danbain27.github.io/trade-log/#Intent;scheme=https;package=com.android.chrome;end');
  assert.deepEqual(inApp(`${IOS} Instagram 350.0`, url), { name: '인스타그램', go: '' });
  assert.equal(inApp(`${IOS} Line/14.1.0`, url).name, '라인');
});

test('앱 안 브라우저: 크롬·사파리·엣지·삼성 인터넷에서는 아무것도 안 나온다', () => {
  for (const ua of [AND, `${IOS} Version/18.0 Safari/604.1`, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36 Edg/140.0', `${AND} SamsungBrowser/28.0`, `${AND} Offline/1`]) assert.equal(inApp(ua, url), null);
});
