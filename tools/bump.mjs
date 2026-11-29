// 고친 뒤 돌린다. 앱 파일을 읽어 sw.js 의 판 번호와 파일 목록을 새로 적는다. --check 는 맞는지만 본다.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const at = (f) => new URL(`../${f}`, import.meta.url);
// 앱이 쓰는 것만: 루트와 하위 폴더의 js·css·png·webmanifest, html 은 index.html 하나
const SKIP = ['tools', 'test', 'share', 'node_modules', 'data'];
const list = (dir) => readdirSync(at(dir || '.'), { withFileTypes: true }).flatMap((e) => {
  const name = dir + e.name;
  if (e.isDirectory()) return e.name.startsWith('.') || SKIP.includes(e.name) ? [] : list(`${name}/`);
  return name === 'index.html' || (/\.(js|css|png|webmanifest)$/.test(name) && name !== 'sw.js') ? [name] : [];
});
const files = list('').sort();
const sw = readFileSync(at('sw.js'), 'utf8');
const h = createHash('sha256');
// 줄바꿈이 달라도(윈도우·맥) 같은 내용이면 같은 판
for (const f of files) h.update(f).update(/png$/.test(f) ? readFileSync(at(f)) : readFileSync(at(f), 'utf8').replace(/\r\n/g, '\n'));
const version = h.update(sw.replace(/trade-log-[0-9a-f]{12}/, '').replace(/const FILES = .*/, '').replace(/\r\n/g, '\n')).digest('hex').slice(0, 12);
const next = sw.replace(/trade-log-[0-9a-f]{12}/, `trade-log-${version}`)
  .replace(/const FILES = \[.*?\];/, `const FILES = ${JSON.stringify(['./', ...files.filter((f) => f !== 'index.html')])};`);
if (!next.includes(`trade-log-${version}'`)) throw new Error('sw.js 에서 판 번호 자리를 찾지 못했습니다');
if (process.argv.includes('--check')) {
  if (next !== sw) {
    console.error('고친 뒤 node tools/bump.mjs 를 아직 돌리지 않았습니다.');
    process.exit(1);
  }
} else writeFileSync(at('sw.js'), next);
console.log(`판 ${version}, 파일 ${files.length}개${next === sw ? ' (바뀐 것 없음)' : ''}`);
