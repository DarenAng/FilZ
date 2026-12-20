// Tiny static file server for local preview.
// Run: node serve.js          then open http://localhost:5173
//      node serve.js --lan    to also let your phone in, on the same Wi-Fi (it prints the address to open)
// (You can also just double-click index.html; this server is only for live preview.)
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = __dirname;
const port = Number(process.env.PORT) || 5173;
const lan = process.argv.includes('--lan');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent(req.url.split('?')[0]);
  } catch {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }
  const file = path.normalize(path.join(root, urlPath === '/' ? 'index.html' : urlPath));
  // Only the game's own files: nothing outside this folder, and no hidden files or folders.
  const rel = path.relative(root, file);
  if (rel.startsWith('..') || path.isAbsolute(rel) || rel.split(path.sep).some(part => part.startsWith('.'))) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': types[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  });
}).listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`Serving on http://localhost:${port}`);
  if (!lan) return;
  const ips = Object.values(os.networkInterfaces()).flat()
    .filter(a => a && a.family === 'IPv4' && !a.internal)
    .map(a => a.address);
  console.log('On your phone (same Wi-Fi), open:');
  for (const ip of ips) console.log(`  http://${ip}:${port}`);
  if (!ips.length) console.log('  (no Wi-Fi address found: is this computer on a network?)');
  console.log('If Windows asks whether Node.js may use the network, allow Private networks.');
});
