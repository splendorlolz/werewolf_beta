'use strict';
const test = require('node:test'), assert = require('node:assert');
const http = require('http');
const { Room } = require('../game/engine');
const { resolveNight, checkWin, DEFAULT_RULES } = require('../game/rules');
const T = { buffer: 0, close: 0, fakeMin: 0, fakeMax: 0 };
const until = async (f, ms = 3000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('逾時'); await new Promise(r => setTimeout(r, 5)); } };
function mk(counts, rules = {}) {
  const r = new Room('1234', T); const n = Object.values(counts).reduce((a, b) => a + b, 0);
  for (let i = 1; i <= n; i++) r.add('P' + i, i);
  Object.assign(r.counts, { werewolf: 0, seer: 0, witch: 0, hunter: 0, guard: 0, villager: 0 }, counts); Object.assign(r.rules, { sheriff: false }, rules);
  r.dealMode = 'random'; r.act(r.players[0], { type: 'start' }); return r;
}
const go = async r => { r.players.forEach(p => r.act(p, { type: 'confirm' })); };
const of = (r, role) => r.players.filter(p => p.role === role);
const step = (r, s) => until(() => r.phase === 'night' && r.step === s && r.stage === 'open');

test('resolveNight：守、救、同守同救、毒', () => {
  const R = { ...DEFAULT_RULES };
  assert.deepEqual(resolveNight({ wolf: 3, guard: 3, save: 0, poison: 0 }, R), []);
  assert.deepEqual(resolveNight({ wolf: 3, guard: 0, save: 3, poison: 0 }, R), []);
  assert.deepEqual(resolveNight({ wolf: 3, guard: 3, save: 3, poison: 0 }, R), [{ seat: 3, cause: 'wolf' }]);
  assert.deepEqual(resolveNight({ wolf: 3, guard: 3, save: 3, poison: 0 }, { ...R, guardAndSaveDies: false }), []);
  assert.deepEqual(resolveNight({ wolf: 1, guard: 0, save: 0, poison: 2 }, R).length, 2);
});
test('屠邊／屠城勝負', () => {
  const P = a => a.map(([role, alive]) => ({ role, alive }));
  const cfg = { werewolf: 1, seer: 1, villager: 1 };
  assert.equal(checkWin(P([['werewolf', 1], ['seer', 0], ['villager', 1]]), cfg, DEFAULT_RULES), 'wolf');
  assert.equal(checkWin(P([['werewolf', 1], ['seer', 0], ['villager', 1]]), cfg, { winMode: 'all' }), null);
  assert.equal(checkWin(P([['werewolf', 0], ['seer', 1], ['villager', 1]]), cfg, DEFAULT_RULES), 'good');
});
test('開始條件與隨機發牌', () => {
  const r = new Room('1', T); for (let i = 1; i <= 3; i++) r.add('x', i);
  assert.throws(() => r.act(r.players[0], { type: 'start' }), /4 人/);
  const g = mk({ werewolf: 2, seer: 1, villager: 3 });
  assert.equal(of(g, 'werewolf').length, 2); assert.equal(of(g, 'villager').length, 3);
});
test('實體牌：人數已滿不能再選', () => {
  const r = mk({ werewolf: 1, villager: 3 }); r.dealMode = 'physical'; r.phase = 'lobby'; r.act(r.players[0], { type: 'start' });
  r.act(r.players[0], { type: 'pick', role: 'werewolf' });
  assert.throws(() => r.act(r.players[1], { type: 'pick', role: 'werewolf' }), /人數已滿/);
});
test('view 防偷看：看不到別人身分，狼人看得到隊友', async () => {
  const r = mk({ werewolf: 2, seer: 1, villager: 3 }); await go(r);
  const v = r.view(of(r, 'villager')[0]);
  assert.ok(v.players.filter(p => p.role).length === 1);
  const w = of(r, 'werewolf'); assert.equal(r.view(w[0]).players.filter(p => p.role).length, 2);
  assert.ok(!JSON.stringify(v).includes(w[0].token)); assert.equal(r.view(of(r, 'villager')[0]).you.seerLog, undefined);
});
test('完整流程：守衛守住 → 平安夜 → 預言家驗狼 → 投票放逐', async () => {
  const r = mk({ werewolf: 2, seer: 1, guard: 1, villager: 3 }); await go(r);
  const [w1, w2] = of(r, 'werewolf'), g = of(r, 'guard')[0], s = of(r, 'seer')[0], v = of(r, 'villager')[0];
  await step(r, 'guard'); r.act(g, { type: 'night', target: v.seat });
  await step(r, 'werewolf'); r.act(w1, { type: 'night', target: v.seat });
  assert.equal(r.stage, 'open'); r.act(w2, { type: 'night', target: v.seat });
  await step(r, 'seer'); r.act(s, { type: 'night', target: w1.seat });
  assert.equal(s.seerLog[0].res, 'wolf');
  await until(() => r.phase === 'day' && r.stage === 'discuss');
  assert.ok(r.players.every(p => p.alive));
  r.act(r.players[0], { type: 'startVote' }); r.players.forEach(p => r.act(p, { type: 'vote', target: w1.seat }));
  r.pending.forEach(e => r.act(r.bySeat(e.seat), { type: 'confirm' }));
  assert.equal(w1.alive, false); await step(r, 'guard');
  assert.throws(() => r.act(g, { type: 'night', target: v.seat }), /連續/);
});
test('女巫首夜可自救；獵人被毒不能開槍', async () => {
  const r = mk({ werewolf: 1, witch: 1, hunter: 1, villager: 3 }, { witchBothSameNight: true }); await go(r);
  const w = of(r, 'werewolf')[0], wi = of(r, 'witch')[0], h = of(r, 'hunter')[0];
  await step(r, 'werewolf'); r.act(w, { type: 'night', target: wi.seat });
  await step(r, 'witch'); r.act(wi, { type: 'night', save: true, poison: h.seat });
  await until(() => r.phase === 'day'); assert.ok(wi.alive && !h.alive);
  assert.equal(r.view(h).mustConfirm.canShoot, false);
});
test('HTTP：healthz、/r/1234、建立與加入、SSE 不含別人 token', async () => {
  const { server } = require('../server'); await new Promise(r => server.listen(0, r)); const port = server.address().port;
  const get = p => new Promise(ok => http.get({ port, path: p }, res => { let b = ''; res.on('data', d => b += d); res.on('end', () => ok({ s: res.statusCode, b })); }));
  const post = (p, o) => new Promise(ok => { const q = http.request({ port, path: p, method: 'POST' }, res => { let b = ''; res.on('data', d => b += d); res.on('end', () => ok({ s: res.statusCode, j: JSON.parse(b) })); }); q.end(JSON.stringify(o)); });
  assert.equal((await get('/healthz')).b, '{"ok":true}'); assert.match((await get('/r/1234')).b, /<html/);
  const c = await post('/api/create', { name: 'A', seat: 1 }); assert.equal(c.s, 200);
  const j = await post('/api/join', { code: c.j.code, name: 'B', seat: 2 }); assert.equal(j.s, 200);
  assert.equal((await post('/api/join', { code: c.j.code, name: 'C', seat: 2 })).s, 400);
  const body = await new Promise(ok => { http.get({ port, path: `/api/events?code=${c.j.code}&token=${c.j.token}` }, res => res.once('data', d => { ok(String(d)); res.destroy(); })); });
  assert.ok(!body.includes(j.j.token)); server.closeAllConnections(); server.close();
});

async function sheriffRoom() {
  const r = mk({ werewolf: 1, villager: 4 }, { sheriff: true }); await go(r);
  const w = of(r, 'werewolf')[0]; await step(r, 'werewolf'); r.act(w, { type: 'night', target: 0 });
  await until(() => r.stage === 'sh_ask'); r.act(r.players[0], { type: 'startSheriff' });
  r.act(r.players[0], { type: 'run', run: true }); r.act(r.players[1], { type: 'run', run: true });
  r.act(r.players[0], { type: 'endSign' });
  r.players.slice(2).forEach(p => r.act(p, { type: 'shvote', target: 1 }));
  assert.equal(r.sheriff, 1); assert.equal(r.stage, 'discuss'); return r;
}
test('警長競選（公布死訊前）：當選後進入討論', async () => { await sheriffRoom(); });
test('警長 1.5 票：1.5 票勝過 1 票', async () => {
  const r = await sheriffRoom(); r.act(r.players[0], { type: 'startVote' });
  r.players.forEach(p => r.act(p, { type: 'vote', target: p.seat === 1 ? 3 : p.seat === 2 ? 4 : 0 }));
  assert.equal(r.players[2].alive, false); assert.equal(r.players[3].alive, true);
});
test('警長死亡：必須選警徽移交對象', async () => {
  const r = await sheriffRoom(); r.act(r.players[0], { type: 'startVote' });
  r.players.forEach(p => r.act(p, { type: 'vote', target: p.seat === 1 ? 0 : 1 }));
  assert.throws(() => r.act(r.players[0], { type: 'confirm' }), /警徽/);
  r.act(r.players[0], { type: 'confirm', badge: 2 }); assert.equal(r.sheriff, 2);
});
test('直接宣布死訊：略過警長競選', async () => {
  const r = mk({ werewolf: 1, villager: 4 }, { sheriff: true }); await go(r);
  const w = of(r, 'werewolf')[0]; await step(r, 'werewolf'); r.act(w, { type: 'night', target: 0 });
  await until(() => r.stage === 'sh_ask');
  assert.throws(() => r.act(r.players[1], { type: 'skipSheriff' }), /房主/);
  r.act(r.players[0], { type: 'skipSheriff' }); assert.equal(r.stage, 'discuss'); assert.equal(r.sheriff, 0);
});

const WOLVES = ['werewolf', 'wolfking', 'whitewolf'];
async function toDay(r) { // 夜晚所有狼隊友空刀 → 白天討論
  await go(r); await step(r, 'werewolf');
  r.players.filter(p => WOLVES.includes(p.role)).forEach(p => r.act(p, { type: 'night', target: 0 }));
  await until(() => r.phase === 'day' && r.stage === 'discuss');
}
const confirmAll = r => r.pending.forEach(e => r.act(r.bySeat(e.seat), { type: 'confirm' }));
const voteAll = (r, seat) => { r.act(r.players[0], { type: 'startVote' }); r.players.filter(p => p.alive && !p.revealed).forEach(p => r.act(p, { type: 'vote', target: p.seat === seat ? 0 : seat })); };
test('白痴：被放逐翻牌免死、失去投票權', async () => {
  const r = mk({ werewolf: 1, idiot: 1, villager: 3 }); await toDay(r);
  const i = of(r, 'idiot')[0]; voteAll(r, i.seat);
  assert.ok(i.alive && i.revealed); await until(() => r.phase === 'night' && r.round === 2);
  await step(r, 'werewolf'); r.act(of(r, 'werewolf')[0], { type: 'night', target: 0 });
  await until(() => r.stage === 'discuss'); r.act(r.players[0], { type: 'startVote' });
  assert.throws(() => r.act(i, { type: 'vote', target: 1 }), /白痴/);
});
test('狼王：被放逐可開槍帶人；選擇狼隊友一起行動', async () => {
  const r = mk({ werewolf: 1, wolfking: 1, villager: 3 }); await toDay(r);
  const k = of(r, 'wolfking')[0], v = of(r, 'villager')[0]; voteAll(r, k.seat);
  assert.throws(() => r.act(k, { type: 'confirm' }), /開槍/);
  r.act(k, { type: 'confirm', shoot: v.seat }); assert.equal(v.alive, false);
  assert.equal(r.view(of(r, 'werewolf')[0]).players.filter(p => p.role).length, 2);
});
test('白狼王：白天自爆帶走一人並直接入夜', async () => {
  const r = mk({ werewolf: 1, whitewolf: 1, villager: 3 }); await toDay(r);
  const w = of(r, 'whitewolf')[0], v = of(r, 'villager')[0];
  assert.throws(() => r.act(v, { type: 'explode', target: w.seat }), /不能自爆/);
  r.act(w, { type: 'explode', target: v.seat }); assert.ok(!w.alive && !v.alive);
  confirmAll(r); await until(() => r.phase === 'night' && r.round === 2);
});
test('騎士：決鬥狼人成功（好人勝）／決鬥好人失敗（騎士死）', async () => {
  const a = mk({ werewolf: 1, knight: 1, villager: 3 }); await toDay(a);
  a.act(of(a, 'knight')[0], { type: 'duel', target: of(a, 'werewolf')[0].seat }); confirmAll(a);
  assert.equal(a.phase, 'ended'); assert.equal(a.winner, 'good');
  const b = mk({ werewolf: 1, knight: 1, idiot: 1, villager: 2 }); await toDay(b);
  const kn = of(b, 'knight')[0]; b.act(kn, { type: 'duel', target: of(b, 'villager')[0].seat });
  assert.equal(kn.alive, false); confirmAll(b); assert.equal(b.stage, 'discuss');
});
