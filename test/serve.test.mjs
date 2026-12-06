import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { FOLDER, makeServer, sameFolder, whoIsOn } from '../tools/serve.mjs';

const on = (srv) => new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv.address().port)));
const off = (srv) => new Promise((ok) => { srv.close(ok); srv.closeAllConnections(); });

test('서버: 포트를 이미 쓰고 있으면 그것이 이 폴더의 매매장부인지, 다른 폴더인지, 다른 프로그램인지 알려 준다', async () => {
  const mine = makeServer();
  const port = await on(mine);
  assert.match(await whoIsOn(port), /이 폴더의 매매장부가 이미 켜져/);
  assert.match(await whoIsOn(port, tmpdir()), new RegExp(`다른 폴더의 매매장부[^]*${FOLDER.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&').slice(0, 20)}`));
  await off(mine);
  const other = createServer((q, r) => r.end('hi'));
  const p2 = await on(other);
  assert.match(await whoIsOn(p2), /다른 프로그램/);
  await off(other);
});
test('서버: 앱 파일만 내주고, 백업·설명서는 내주지 않는다', async () => {
  const srv = makeServer();
  const port = await on(srv);
  const get = (p) => fetch(`http://127.0.0.1:${port}/${p}`);
  const r = await get('');
  assert.ok([200, 404].includes(r.status)); // 소스 폴더(share)에는 index.html 이 없다
  assert.equal(decodeURIComponent(r.headers.get('x-trade-log-folder')), FOLDER);
  for (const p of ['AGENTS.md', 'package.json', '매매장부_백업.json', '../x.js']) assert.equal((await get(p)).status, 404, p);
  await off(srv);
});
test('서버: 같은 폴더인지 견줄 때 끝의 빗금은 가리지 않는다', () => {
  assert.ok(sameFolder(FOLDER, `${FOLDER}/`));
  assert.ok(!sameFolder(FOLDER, tmpdir()));
});
