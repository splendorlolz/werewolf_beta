'use strict';
const crypto = require('crypto');
const { ROLES, NIGHT_ORDER, CALLS } = require('./roles');
const { DEFAULT_RULES, RULE_OPTS, resolveNight, checkWin } = require('./rules');
const E = m => new Error(m);
const SHOOTERS = ['hunter', 'wolfking'];
const isWolf = p => !!p.role && ROLES[p.role].team === 'wolf';
const isActor = (p, step) => step === 'werewolf' ? isWolf(p) : p.role === step;
const rnd = n => crypto.randomInt(n);
const DEF_TIME = { buffer: 10000, close: 5000, fakeMin: 10000, fakeMax: 25000, stepTimeout: 120000 };
const HOST_ACTS = ['kick', 'count', 'deal', 'rule', 'bc', 'host', 'start', 'again', 'skip', 'startVote', 'endVote', 'endSign', 'endShVote', 'startSheriff', 'skipSheriff'];

class Room {
  constructor(code, time = {}, onChange = () => {}) {
    this.code = code; this.time = { ...DEF_TIME, ...time }; this.onChange = onChange;
    this.players = []; this.counts = { werewolf: 1, seer: 1, witch: 0, hunter: 0, guard: 0, idiot: 0, knight: 0, wolfking: 0, whitewolf: 0, villager: 2 };
    this.rules = { ...DEFAULT_RULES }; this.dealMode = 'physical';
    this.reset(); this.ann = []; this.annId = 0; this.touch();
  }
  reset() { this.phase = 'lobby'; this.round = 0; this.stage = null; this.step = null; this.log = []; this.nlog = []; this.pending = []; this.lastVote = null; this.winner = null; this.lastGuard = 0; this.sheriff = 0; this.potion = { save: true, poison: true }; clearTimeout(this.timer); }
  touch() { this.last = Date.now(); }
  say(t) { this.ann.push({ id: ++this.annId, text: t }); if (this.ann.length > 20) this.ann.shift(); }
  emit() { this.touch(); this.onChange(this); }
  setT(fn, ms) { clearTimeout(this.timer); this.timer = setTimeout(() => { fn(); this.emit(); }, ms); if (this.timer.unref) this.timer.unref(); }
  byToken(t) { return this.players.find(p => p.token === t); }
  bySeat(s) { return this.players.find(p => p.seat === s); }
  alive(s) { const t = this.bySeat(+s); if (!t || !t.alive) throw E('請選擇存活的玩家'); return t; }

  add(name, seat) {
    name = String(name || '').trim().slice(0, 12); seat = +seat;
    if (!name) throw E('請輸入暱稱');
    if (!(seat >= 1 && seat <= 20)) throw E('座位號需為 1～20');
    if (this.phase !== 'lobby') throw E('遊戲已開始，無法加入');
    if (this.bySeat(seat)) throw E('座位號已被使用');
    const first = !this.players.length;
    const p = { id: crypto.randomBytes(6).toString('hex'), token: crypto.randomBytes(16).toString('hex'), seat, name, role: null, alive: true, conns: 0, host: first, bc: first, ok: false, seerLog: [], revealed: false, used: false };
    this.players.push(p); this.emit(); return p;
  }

  act(p, m) {
    const t = m.type;
    if (HOST_ACTS.includes(t)) { if (!p.host) throw E('只有房主可以操作'); this.hostAct(p, m); }
    else if (t === 'pick') {
      if (this.phase !== 'deal' || this.dealMode !== 'physical' || p.ok) throw E('現在不能選身分');
      const r = m.role;
      if (!(this.config[r] > 0)) throw E('這局沒有這個角色');
      if (this.players.filter(q => q !== p && q.role === r).length >= this.config[r]) throw E('人數已滿，請再確認一次你的牌');
      p.role = r;
    } else if (t === 'confirm' && this.phase === 'deal') {
      if (!p.role) throw E('請先選擇你的身分');
      p.ok = true;
      if (this.players.every(q => q.ok)) this.beginGame();
    } else if (t === 'confirm') this.dayConfirm(p, m);
    else if (t === 'night') this.nightAct(p, m);
    else if (t === 'vote') {
      if (this.phase !== 'day' || this.stage !== 'vote' || !p.alive) throw E('現在不能投票');
      if (p.revealed) throw E('白痴已翻牌，不能投票');
      const s = +m.target || 0; if (s) this.alive(s);
      this.votes[p.id] = s;
      if (this.players.filter(q => q.alive && !q.revealed).every(q => this.votes[q.id] !== undefined)) this.resolveVote();
    } else if (t === 'explode') this.explode(p, m);
    else if (t === 'duel') this.duel(p, m);
    else if (t === 'run') {
      if (this.phase !== 'day' || this.stage !== 'sh_sign' || !p.alive) throw E('現在不能報名');
      this.signs[p.id] = !!m.run;
    } else if (t === 'shvote') {
      if (this.phase !== 'day' || this.stage !== 'sh_vote' || !p.alive || this.cands.includes(p.seat)) throw E('現在不能投票');
      const s = +m.target || 0; if (s && !this.cands.includes(s)) throw E('請選擇候選人');
      this.shv[p.id] = s;
      if (this.shVoters().every(q => this.shv[q.id] !== undefined)) this.resolveSh();
    } else throw E('未知操作');
    this.emit();
  }

  hostAct(p, m) {
    const lobby = () => { if (this.phase !== 'lobby') throw E('遊戲已開始'); };
    switch (m.type) {
      case 'kick': { lobby(); const q = this.bySeat(+m.seat); if (!q || q === p) throw E('無法踢出'); this.players = this.players.filter(x => x !== q); break; }
      case 'count': {
        lobby(); const r = m.role; if (!ROLES[r]) throw E('角色錯誤');
        const max = ROLES[r].max || (ROLES[r].camp === 'god' ? 1 : 20);
        this.counts[r] = Math.max(0, Math.min(max, this.counts[r] + (+m.delta > 0 ? 1 : -1))); break;
      }
      case 'deal': lobby(); if (!['physical', 'random'].includes(m.mode)) throw E('發牌方式錯誤'); this.dealMode = m.mode; break;
      case 'rule': lobby(); if (!RULE_OPTS[m.key] || !RULE_OPTS[m.key].includes(m.value)) throw E('規則錯誤'); this.rules[m.key] = m.value; break;
      case 'bc': { const q = this.bySeat(+m.seat); if (!q) throw E('找不到玩家'); this.players.forEach(x => x.bc = false); q.bc = true; break; }
      case 'host': { const q = this.bySeat(+m.seat); if (!q) throw E('找不到玩家'); p.host = false; q.host = true; break; }
      case 'start': lobby(); this.start(); break;
      case 'again': if (this.phase !== 'ended') throw E('遊戲尚未結束'); this.reset(); this.players.forEach(x => { x.role = null; x.alive = true; x.ok = false; x.seerLog = []; x.revealed = false; x.used = false; }); break;
      case 'skip':
        if (this.phase === 'night' && this.stage === 'open') this.finishStep();
        else if (this.phase === 'day' && this.stage === 'confirm') { this.pending.forEach(e => { if (e.seat === this.sheriff) this.sheriff = 0; e.ok = true; }); this.checkQueue(); }
        break;
      case 'startVote': if (this.phase !== 'day' || this.stage !== 'discuss') throw E('現在不能開始投票'); this.stage = 'vote'; this.votes = {}; this.say('討論結束，請開始投票'); break;
      case 'startSheriff': if (this.phase !== 'day' || this.stage !== 'sh_ask') throw E('現在不能開始競選'); this.stage = 'sh_sign'; this.signs = {}; this.say('現在進行警長競選，想參選的玩家請在手機上按「我要參選」'); break;
      case 'skipSheriff': if (this.phase !== 'day' || this.stage !== 'sh_ask') throw E('現在不能略過'); this.announce(); break;
      case 'endSign': if (this.phase !== 'day' || this.stage !== 'sh_sign') throw E('現在不是報名階段'); this.startShVote(); break;
      case 'endShVote': if (this.phase !== 'day' || this.stage !== 'sh_vote') throw E('現在不是警長投票'); this.resolveSh(); break;
      case 'endVote': if (this.phase !== 'day' || this.stage !== 'vote') throw E('現在不是投票階段'); this.resolveVote(); break;
    }
  }

  start() {
    const n = this.players.length, c = this.counts, tot = Object.values(c).reduce((a, b) => a + b, 0);
    if (n < 4) throw E('至少需要 4 人');
    if (tot !== n) throw E(`角色總數(${tot})需等於玩家人數(${n})`);
    const wolves = Object.keys(c).filter(r => ROLES[r].team === 'wolf').reduce((a, r) => a + c[r], 0);
    if (wolves < 1) throw E('至少需要 1 隻狼（狼人／狼王／白狼王）');
    if (tot - wolves < 1) throw E('至少需要 1 位好人');
    this.config = { ...c }; this.reset(); this.phase = 'deal';
    this.players.forEach(p => { p.role = null; p.alive = true; p.ok = false; p.seerLog = []; p.revealed = false; p.used = false; });
    if (this.dealMode === 'random') {
      const deck = []; for (const r in c) for (let i = 0; i < c[r]; i++) deck.push(r);
      for (let i = deck.length - 1; i > 0; i--) { const j = rnd(i + 1); [deck[i], deck[j]] = [deck[j], deck[i]]; }
      this.players.forEach((p, i) => p.role = deck[i]);
    }
  }
  beginGame() { this.round = 1; this.say('所有玩家已確認身分，遊戲開始'); this.startNight(); }

  // ---- 夜晚 ----
  startNight() {
    this.phase = 'night'; this.stage = null;
    this.na = { wolf: {}, guard: 0, save: false, poison: 0, wolfT: 0, done: {} };
    this.steps = NIGHT_ORDER.filter(r => r === 'werewolf' ? Object.keys(this.config).some(k => this.config[k] > 0 && ROLES[k].team === 'wolf') : this.config[r] > 0); this.si = -1;
    this.say(`第 ${this.round} 夜，天黑請閉眼`); this.nextStep();
  }
  nextStep() {
    if (++this.si >= this.steps.length) return this.dawn();
    const r = this.step = this.steps[this.si]; this.stage = 'open'; this.say(CALLS[r][0]);
    this.acts = this.players.filter(p => p.alive && isActor(p, r));
    if (!this.acts.length) this.setT(() => this.toBuffer(), this.time.fakeMin + rnd(this.time.fakeMax - this.time.fakeMin + 1));
    else this.setT(() => this.finishStep(), this.time.stepTimeout);
  }
  wolfTarget() {
    const cnt = {}; this.acts.forEach(w => { const t = this.na.wolf[w.id]; if (t !== undefined) cnt[t] = (cnt[t] || 0) + 1; });
    const max = Math.max(0, ...Object.values(cnt)); const top = Object.keys(cnt).filter(k => cnt[k] === max);
    return max && top.length === 1 ? +top[0] : 0;
  }
  finishStep() {
    if (this.stage !== 'open') return;
    if (this.step === 'werewolf') { this.na.wolfT = this.wolfTarget(); this.nlog.push(`第${this.round}夜：狼人${this.na.wolfT ? '擊殺' + this.na.wolfT + '號' : '空刀'}`); }
    this.toBuffer();
  }
  toBuffer() { this.stage = 'buffer'; this.setT(() => { this.say(CALLS[this.step][1]); this.stage = 'close'; this.setT(() => this.nextStep(), this.time.close); }, this.time.buffer); }
  nightAct(p, m) {
    if (this.phase !== 'night' || this.stage !== 'open' || !isActor(p, this.step) || !p.alive) throw E('現在不是你的回合');
    const r = this.step, na = this.na, tg = +m.target || 0, R = this.round;
    if (r === 'guard') {
      if (tg) { this.alive(tg); if (tg === this.lastGuard && !this.rules.guardSameTwice) throw E('不能連續兩晚守護同一人'); }
      na.guard = tg; na.done[p.id] = true; this.nlog.push(`第${R}夜：守衛${tg ? '守護' + tg + '號' : '空守'}`);
    } else if (r === 'werewolf') {
      if (tg) this.alive(tg); na.wolf[p.id] = tg;
      const v = this.acts.map(w => na.wolf[w.id]);
      if (v.every(x => x !== undefined && x === v[0])) return this.finishStep();
      return;
    } else if (r === 'witch') {
      const sv = !!m.save, ps = +m.poison || 0, pt = this.potion, rl = this.rules;
      if (sv) {
        if (!pt.save) throw E('解藥已用過'); if (!na.wolfT) throw E('今晚沒有人被刀');
        if (na.wolfT === p.seat && (rl.witchSelfSave === 'never' || (rl.witchSelfSave === 'firstNight' && R > 1))) throw E('目前規則不能自救');
      }
      if (ps) { if (!pt.poison) throw E('毒藥已用過'); if (this.alive(ps) === p) throw E('不能毒自己'); }
      if (sv && ps && !rl.witchBothSameNight) throw E('同一晚不能同時使用兩種藥');
      if (sv) { pt.save = false; na.save = true; this.nlog.push(`第${R}夜：女巫救了${na.wolfT}號`); }
      if (ps) { pt.poison = false; na.poison = ps; this.nlog.push(`第${R}夜：女巫毒了${ps}號`); }
      na.done[p.id] = true;
    } else if (r === 'seer') {
      const t = this.alive(tg); if (t === p) throw E('不能驗自己');
      const res = ROLES[t.role].team === 'wolf' ? 'wolf' : 'good';
      p.seerLog.push({ round: R, seat: tg, res }); na.done[p.id] = true;
      this.nlog.push(`第${R}夜：預言家查驗${tg}號，結果是${res === 'wolf' ? '狼人' : '好人'}`);
    }
    if (this.acts.every(a => na.done[a.id])) this.finishStep();
  }
  dawn() {
    const na = this.na;
    const d = resolveNight({ wolf: na.wolfT, guard: na.guard, save: na.save ? na.wolfT : 0, poison: na.poison }, this.rules);
    this.lastGuard = na.guard; this.phase = 'day'; this.pending = []; this.dawnD = d;
    this.say('天亮了，請大家睜眼');
    if (this.round === 1 && this.rules.sheriff) { this.stage = 'sh_ask'; this.say('請房主選擇：開始競選警長，或直接宣布死訊'); return; }
    this.announce();
  }
  announce() { // 公布死訊
    const d = this.dawnD; this.stage = 'confirm';
    this.say(d.length ? `昨晚死亡的是 ${d.map(x => x.seat).sort((a, b) => a - b).join('、')} 號` : '昨晚是平安夜');
    this.kill(d); this.next = 'discuss'; this.checkQueue();
  }
  // ---- 警長競選（第一天公布死訊前）----
  shVoters() { return this.players.filter(q => q.alive && !this.cands.includes(q.seat)); }
  startShVote() {
    this.cands = this.players.filter(q => q.alive && this.signs[q.id]).map(q => q.seat).sort((a, b) => a - b);
    if (!this.cands.length) { this.say('沒有人參選，本局沒有警長'); return this.announce(); }
    if (this.cands.length === 1) { this.sheriff = this.cands[0]; this.say(`只有 ${this.sheriff} 號參選，自動當選警長`); return this.announce(); }
    this.stage = 'sh_vote'; this.shv = {};
    this.say(`警長候選人：${this.cands.join('、')} 號，沒有參選的玩家請投票`);
    if (!this.shVoters().length) this.resolveSh();
  }
  resolveSh() {
    const cnt = {}; for (const q of this.shVoters()) { const t = this.shv[q.id] || 0; if (t) cnt[t] = (cnt[t] || 0) + 1; }
    const max = Math.max(0, ...Object.values(cnt)), top = Object.keys(cnt).filter(k => cnt[k] === max);
    if (max && top.length === 1) { this.sheriff = +top[0]; this.say(`${this.sheriff} 號當選警長`); this.log.push(`警長：${this.sheriff}號`); }
    else this.say('警長競選平票或無人投票，本局沒有警長');
    this.announce();
  }

  // ---- 白天 ----
  kill(list) {
    for (const { seat, cause } of list) {
      const p = this.bySeat(seat); p.alive = false; this.pending.push({ seat, cause, ok: false });
      this.log.push(`第${this.round}天：${seat}號死亡`);
    }
  }
  dayConfirm(p, m) {
    const e = this.phase === 'day' && this.stage === 'confirm' && this.pending.find(x => x.seat === p.seat && !x.ok);
    if (!e) throw E('不需要確認');
    const hs = SHOOTERS.includes(p.role) && (e.cause !== 'poison' || this.rules.hunterShootWhenPoisoned), isS = p.seat === this.sheriff;
    if (hs && m.shoot === undefined) throw E('請選擇是否開槍');
    if (isS && m.badge === undefined) throw E('請選擇警徽移交對象');
    const s = hs ? +m.shoot || 0 : 0, b = isS ? +m.badge || 0 : 0;
    if (s) this.alive(s); if (b) this.alive(b);
    if (b && b === s) throw E('警徽不能移交給被你帶走的人');
    if (isS) { this.sheriff = b; this.say(b ? `警長${p.seat}號把警徽移交給${b}號` : `警長${p.seat}號的警徽消失了`); }
    if (s) { this.say(`${p.seat}號是${ROLES[p.role].name}，開槍帶走了${s}號`); this.kill([{ seat: s, cause: 'shot' }]); }
    e.ok = true; this.checkQueue();
  }
  checkQueue() {
    if (!this.pending.every(e => e.ok)) { if (!this.pendingSaid) this.say('請死亡的玩家在手機上確認，可發動技能的玩家請決定是否發動'); this.pendingSaid = true; return; }
    this.pendingSaid = false; this.pending = [];
    const w = checkWin(this.players, this.config, this.rules);
    if (w) return this.end(w);
    if (this.next === 'discuss') { this.stage = 'discuss'; this.say('請依序發言討論，討論結束後由房主開始投票'); }
    else { this.round++; this.startNight(); }
  }
  resolveVote() {
    const cnt = {}, detail = [];
    for (const p of this.players.filter(q => q.alive && !q.revealed)) { const t = this.votes[p.id] || 0; detail.push({ from: p.seat, to: t }); if (t) cnt[t] = (cnt[t] || 0) + (p.seat === this.sheriff ? 1.5 : 1); }
    const max = Math.max(0, ...Object.values(cnt)), top = Object.keys(cnt).filter(k => cnt[k] === max);
    this.lastVote = detail; this.log.push(`第${this.round}天投票：` + detail.map(d => `${d.from}${d.from === this.sheriff ? '(警長1.5票)' : ''}→${d.to || '棄票'}`).join('、'));
    this.pending = []; this.stage = 'confirm'; this.next = 'night';
    if (max && top.length === 1) {
      const x = this.bySeat(+top[0]);
      if (x.role === 'idiot' && !x.revealed) { x.revealed = true; this.say(`${x.seat}號被投票放逐，翻牌是白痴，免於死亡，但失去投票權`); }
      else { this.say(`${top[0]}號 被投票放逐`); this.kill([{ seat: +top[0], cause: 'vote' }]); }
    }
    else this.say('投票結果平票或無人得票，今天沒有人被放逐');
    this.checkQueue();
  }
  explode(p, m) { // 白狼王白天自爆
    if (this.phase !== 'day' || this.stage !== 'discuss' || !p.alive || p.role !== 'whitewolf') throw E('現在不能自爆');
    const t = this.alive(m.target); if (t === p) throw E('請選擇其他玩家');
    this.say(`${p.seat}號是白狼王，自爆並帶走了${t.seat}號`);
    this.kill([{ seat: p.seat, cause: 'explode' }, { seat: t.seat, cause: 'shot' }]);
    this.stage = 'confirm'; this.next = 'night'; this.pendingSaid = false; this.checkQueue();
  }
  duel(p, m) { // 騎士白天決鬥（限一次）
    if (this.phase !== 'day' || this.stage !== 'discuss' || !p.alive || p.role !== 'knight') throw E('現在不能決鬥');
    if (p.used) throw E('決鬥只能使用一次');
    const t = this.alive(m.target); if (t === p) throw E('請選擇其他玩家');
    p.used = true; this.say(`${p.seat}號是騎士，翻牌決鬥${t.seat}號`);
    if (isWolf(t)) { this.say(`${t.seat}號是狼人，決鬥成功，直接進入夜晚`); this.kill([{ seat: t.seat, cause: 'duel' }]); this.next = 'night'; }
    else { this.say(`${t.seat}號是好人，決鬥失敗，騎士${p.seat}號死亡`); this.kill([{ seat: p.seat, cause: 'duel' }]); this.next = 'discuss'; }
    this.stage = 'confirm'; this.pendingSaid = false; this.checkQueue();
  }
  end(w) { clearTimeout(this.timer); this.phase = 'ended'; this.stage = null; this.winner = w; this.say(`遊戲結束，${w === 'wolf' ? '狼人' : '好人'}陣營獲勝`); }

  // ---- 每位玩家專屬的畫面資料（防偷看的關鍵）----
  view(me) {
    const ended = this.phase === 'ended', started = !['lobby', 'deal'].includes(this.phase);
    const wolfMate = q => started && isWolf(me) && isWolf(q);
    const v = {
      code: this.code, phase: this.phase, round: this.round, stage: this.stage, step: this.phase === 'night' ? this.step : null,
      roles: ROLES, counts: this.counts, rules: this.rules, dealMode: this.dealMode, config: this.config || null,
      ver: 4, ann: this.ann.slice(-20), sheriff: this.sheriff,
      you: { seat: me.seat, name: me.name, host: me.host, bc: me.bc, alive: me.alive, revealed: me.revealed, role: me.role, ok: me.ok },
      players: this.players.map(q => ({ seat: q.seat, name: q.name, alive: q.alive, revealed: q.revealed, online: q.conns > 0, host: q.host, bc: q.bc, role: (ended || q === me || wolfMate(q)) ? q.role : undefined })),
    };
    if (this.phase === 'deal') { v.taken = {}; this.players.forEach(q => { if (q.role) v.taken[q.role] = (v.taken[q.role] || 0) + 1; }); v.waiting = this.players.filter(q => !q.ok).length; }
    if (me.role === 'seer') v.you.seerLog = me.seerLog;
    if (me.role === 'witch') v.you.potion = this.potion;
    if (this.phase === 'night' && this.stage === 'open' && me.alive && isActor(me, this.step)) {
      const a = { role: this.step, done: !!this.na.done[me.id] };
      if (this.step === 'guard') a.last = this.lastGuard;
      if (this.step === 'werewolf') { a.picks = {}; this.acts.forEach(w => { if (this.na.wolf[w.id] !== undefined) a.picks[w.seat] = this.na.wolf[w.id]; }); }
      if (this.step === 'witch') a.wolfT = this.potion.save ? this.na.wolfT : 0;
      v.act = a;
    }
    if (this.phase === 'day') {
      v.waitSeats = this.pending.filter(e => !e.ok).map(e => e.seat);
      const e = this.pending.find(x => x.seat === me.seat && !x.ok);
      if (e) v.mustConfirm = { canShoot: SHOOTERS.includes(me.role) && (e.cause !== 'poison' || this.rules.hunterShootWhenPoisoned), badge: me.seat === this.sheriff };
      if (this.stage === 'sh_sign') v.sh = { cands: this.players.filter(q => this.signs[q.id]).map(q => q.seat), mine: this.signs[me.id] };
      if (this.stage === 'sh_vote') v.sh = { cands: this.cands, voted: this.players.filter(q => this.shv[q.id] !== undefined).map(q => q.seat), canVote: me.alive && !this.cands.includes(me.seat) && this.shv[me.id] === undefined };
      if (this.stage === 'vote') { v.voted = this.players.filter(q => this.votes[q.id] !== undefined).map(q => q.seat); v.canVote = me.alive && !me.revealed && this.votes[me.id] === undefined; }
      if (this.stage === 'discuss') { v.canExplode = me.alive && me.role === 'whitewolf'; v.canDuel = me.alive && me.role === 'knight' && !me.used; }
      v.lastVote = this.lastVote;
    }
    if (ended) { v.winner = this.winner; v.nlog = this.nlog; v.log = this.log; }
    return v;
  }
}
module.exports = { Room };
