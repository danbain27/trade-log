// 이 컴퓨터에서만 열리는 서버. node tools/serve.mjs 뒤 http://localhost:5182
// 끝나지 않는 명령(Ctrl+C 로 끔)이다. 어느 폴더에서 실행해도 이 파일이 든 폴더의 앱을 내준다.
import { createServer, request } from 'node:http';
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FOLDER = fileURLToPath(new URL('..', import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
// 같은 폴더인가(윈도우는 대소문자·끝의 빗금을 가리지 않는다)
const norm = (p) => {
  const r = resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? r.toLowerCase() : r;
};
export const sameFolder = (a, b) => norm(a) === norm(b);

export function makeServer(folder = FOLDER) {
  return createServer(async (req, res) => {
    // 포트가 막혔을 때 이미 켜진 서버가 어느 폴더를 내주는지 알 수 있게 폴더를 적어 둔다(이 컴퓨터 안에서만 오감)
    res.setHeader('X-Trade-Log-Folder', encodeURIComponent(folder));
    const name = new URL(req.url, 'http://x').pathname.slice(1) || 'index.html';
    // 앱 파일만 내준다(백업이나 CSV 를 폴더에 둬도 나가지 않게)
    if (!/^([\w-]+\/)*[\w-]+\.(html|js|css|webmanifest|png)$/.test(name)) return res.writeHead(404).end('not found');
    try {
      const data = await readFile(resolve(folder, name));
      res.writeHead(200, { 'Content-Type': types[extname(name)], 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch {
      res.writeHead(404).end('not found');
    }
  });
}

// 포트를 이미 쓰고 있을 때 그 서버에 한 번 물어 무엇인지 알려 준다. 끄지는 않는다.
export function whoIsOn(port, folder = FOLDER) {
  return new Promise((done) => {
    const other = `포트 ${port} 를 매매장부가 아닌 다른 프로그램이 쓰고 있습니다. 그 프로그램을 끄지 말고 사용자에게 물어보세요. 포트를 바꾸면 기록이 안 보입니다.`;
    const req = request({ host: '127.0.0.1', port, path: '/index.html', method: 'HEAD', timeout: 1500, agent: false }, (res) => {
      res.resume();
      const h = res.headers['x-trade-log-folder'];
      let at = '';
      try {
        at = h ? decodeURIComponent(h) : '';
      } catch {
        at = '';
      }
      if (!at) return done(other);
      done(sameFolder(at, folder)
        ? `이 폴더의 매매장부가 이미 켜져 있습니다(http://localhost:${port}). 새로 켤 필요 없이 그대로 여세요.`
        : `다른 폴더의 매매장부가 켜져 있습니다: ${at}\n그 서버를 끈 뒤 다시 켜야 이 폴더의 화면이 나옵니다. 끄기 전에 사용자에게 물어보세요.`);
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => done(other));
    req.end();
  });
}

// 직접 실행했을 때만 켠다(시험이 불러 쓸 때는 켜지 않음). 맥의 /tmp 처럼 바로가기 경로로 실행해도 알아보게 실제 경로로 견준다
const real = (p) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};
const main = process.argv[1] && sameFolder(real(process.argv[1]), real(fileURLToPath(import.meta.url)));
if (main) {
  // 기록이 주소마다 따로 저장되므로 평소에는 늘 5182. 시험할 때만 node tools/serve.mjs --test (5183)
  const TEST = process.argv.includes('--test');
  const PORT = TEST ? 5183 : 5182;
  makeServer().on('error', async (e) => {
    console.error(e.code === 'EADDRINUSE' ? await whoIsOn(PORT) : e.message);
    process.exit(1);
  }).listen(PORT, '127.0.0.1', () => console.log(`매매장부${TEST ? '(시험용)' : ''}: http://localhost:${PORT}\n내주는 폴더: ${FOLDER}\n끄기: Ctrl+C`));
}
