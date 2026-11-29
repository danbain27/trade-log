import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

test('고친 뒤 node tools/bump.mjs 를 돌렸다(안 돌리면 설치된 앱에 고친 것이 안 나온다)', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../tools/bump.mjs', import.meta.url)), '--check']);
});
test('밖으로 보내지 않는다: CSP 가 그대로이고 바깥 주소의 스크립트·모양·글꼴이 없다', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const s of ["default-src 'none'", "script-src 'self'", "connect-src 'self'", "form-action 'none'"]) assert.ok(html.includes(s), s);
  assert.doesNotMatch(html, /<(script|link|iframe)[^>]+(src|href)="(https?:)?\/\//);
});
test('나눠 줄 판 표시와 저장 칸 이름이 그대로다', () => {
  assert.match(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /data-edition="share"/);
  assert.match(readFileSync(new URL('../store.js', import.meta.url), 'utf8'), /'trade-log\.v2'/);
});
