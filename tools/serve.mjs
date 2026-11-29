// 이 컴퓨터에서만 열리는 서버. node tools/serve.mjs 뒤 http://localhost:5182
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

// 기록이 주소마다 따로 저장되므로 평소에는 늘 5182. 시험할 때만 node tools/serve.mjs --test (5183)
const TEST = process.argv.includes('--test');
const PORT = TEST ? 5183 : 5182;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

createServer(async (req, res) => {
  const name = new URL(req.url, 'http://x').pathname.slice(1) || 'index.html';
  // 앱 파일만 내준다(백업이나 CSV 를 폴더에 둬도 나가지 않게)
  if (!/^([\w-]+\/)*[\w-]+\.(html|js|css|webmanifest|png)$/.test(name)) return res.writeHead(404).end('not found');
  try {
    const data = await readFile(new URL(`../${name}`, import.meta.url));
    res.writeHead(200, { 'Content-Type': types[extname(name)], 'Cache-Control': 'no-store' });
    res.end(data);
  } catch {
    res.writeHead(404).end('not found');
  }
}).on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `포트 ${PORT} 를 이미 쓰고 있습니다. 매매장부가 켜져 있는지 보세요. 포트를 바꾸면 기록이 안 보입니다.` : e.message);
  process.exit(1);
}).listen(PORT, '127.0.0.1', () => console.log(`매매장부${TEST ? '(시험용)' : ''}: http://localhost:${PORT}\n내주는 폴더: ${fileURLToPath(new URL('..', import.meta.url))}\n끄기: Ctrl+C`));
