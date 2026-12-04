'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { Room } = require('./game/engine');
const PUB = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const rooms = new Map(), conns = new Map();

function send(c, ev, data) { c.res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); }
function push(room) {
  for (const c of [...(conns.get(room.code) || [])]) {
    const p = room.byToken(c.token);
    if (!p) { send(c, 'kicked', {}); c.res.end(); continue; }
    send(c, 'state', room.view(p));
  }
}
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
const readBody = req => new Promise((ok, no) => { let s = ''; req.on('data', d => { s += d; if (s.length > 1e4) no(new Error('太大')); }); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch { no(new Error('格式錯誤')); } }); });
const newRoom = () => { let c; do c = String(crypto.randomInt(1000, 10000)); while (rooms.has(c)); const r = new Room(c, {}, push); rooms.set(c, r); return r; };

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/healthz') return json(res, 200, { ok: true });
    if (u.pathname === '/api/events') {
      const room = rooms.get(u.searchParams.get('code')), token = u.searchParams.get('token');
      const p = room && room.byToken(token);
      if (!p) return json(res, 404, { error: '房間不存在' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      const c = { token, res }; if (!conns.has(room.code)) conns.set(room.code, new Set());
      conns.get(room.code).add(c); p.conns++;
      const hb = setInterval(() => res.write(': hb\n\n'), 15000);
      req.on('close', () => { clearInterval(hb); conns.get(room.code) && conns.get(room.code).delete(c); p.conns--; room.emit(); });
      return send(c, 'state', room.view(p));
    }
    if (req.method === 'POST' && u.pathname.startsWith('/api/')) {
      const b = await readBody(req);
      try {
        if (u.pathname === '/api/create') { const r = newRoom(); const p = r.add(b.name, b.seat); return json(res, 200, { code: r.code, token: p.token }); }
        if (u.pathname === '/api/join') { const r = rooms.get(String(b.code)); if (!r) throw new Error('找不到這個房號'); return json(res, 200, { code: r.code, token: r.add(b.name, b.seat).token }); }
        if (u.pathname === '/api/action') {
          const r = rooms.get(String(b.code)), p = r && r.byToken(b.token);
          if (!p) throw new Error('連線已失效，請重新加入');
          r.act(p, b); return json(res, 200, { ok: true });
        }
      } catch (e) { return json(res, 400, { error: e.message }); }
      return json(res, 404, { error: 'not found' });
    }
    let f = path.join(PUB, path.normalize(u.pathname));
    if (!f.startsWith(PUB) || u.pathname.startsWith('/r/') || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(PUB, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  } catch (e) { json(res, 500, { error: e.message }); }
});
setInterval(() => { for (const [c, r] of rooms) if (Date.now() - r.last > 6 * 3600e3) { clearTimeout(r.timer); rooms.delete(c); conns.delete(c); } }, 600e3).unref();
if (require.main === module) server.listen(process.env.PORT || 3000, () => console.log('listening'));
module.exports = { server, rooms };
