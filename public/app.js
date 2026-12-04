'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const VER = 4, NS = new URLSearchParams(location.search).get('p') || ''; // ?p=2 可在同一支手機開多個分頁測試
let S = JSON.parse(localStorage.getItem('ww' + NS) || 'null'), V = null, es = null, held = false, sel = null, key = '', wsave = false, shootC, speakOn = false, lastId = null, tmr;
const urlCode = (location.pathname.match(/^\/r\/(\d{4})/) || [])[1] || '';
const NAMES = { witchSelfSave: '女巫自救', witchBothSameNight: '女巫同晚雙藥', guardSameTwice: '守衛連守同人', guardAndSaveDies: '同守同救死亡', hunterShootWhenPoisoned: '獵人／狼王被毒可開槍', winMode: '勝負模式', sheriff: '警長競選' };
const OPTS = { witchSelfSave: [['never', '不可以'], ['firstNight', '僅第一晚'], ['always', '可以']], winMode: [['side', '屠邊'], ['all', '屠城']] };
const yn = [[true, '是'], [false, '否']];
const api = (path, body) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json().then(j => { if (!r.ok) throw new Error(j.error || '錯誤'); return j; }));
function err(m) { const e = $('#err'); e.textContent = m; e.hidden = false; clearTimeout(tmr); tmr = setTimeout(() => e.hidden = true, 3000); }
const act = (type, x = {}) => api('/api/action', { code: S.code, token: S.token, type, ...x }).catch(e => err(e.message));
function connect() {
  if (es) es.close();
  es = new EventSource(`/api/events?code=${S.code}&token=${S.token}`);
  es.addEventListener('state', e => { V = JSON.parse(e.data); const k = [V.phase, V.round, V.step, V.stage].join(); if (k !== key) { key = k; sel = null; wsave = false; shootC = undefined; } speak(); render(); });
  es.addEventListener('kicked', () => leave('你已被移出房間'));
  es.onerror = () => { // 連線中斷時先確認房間還在，不要因為重新整理或網路抖動就把玩家登出
    if (es.readyState !== 2 || !S) return;
    const ac = new AbortController(), url = `/api/events?code=${S.code}&token=${S.token}`;
    fetch(url, { signal: ac.signal }).then(r => { ac.abort(); if (r.status === 404) leave('房間已不存在，請重新加入'); else setTimeout(() => S && connect(), 1500); })
      .catch(() => setTimeout(() => S && connect(), 2000));
  };
}
function leave(m) { if (es) es.close(); S = null; V = null; localStorage.removeItem('ww' + NS); if (m) err(m); render(); }
function speak() {
  const a = V.ann; if (!a.length) return;
  if (lastId === null) { lastId = a[a.length - 1].id; return; }
  if (V.you.bc && speakOn) a.filter(x => x.id > lastId).forEach(x => { const u = new SpeechSynthesisUtterance(x.text); u.lang = 'zh-TW'; u.rate = .95; const v = speechSynthesis.getVoices().find(v => /zh/i.test(v.lang)); if (v) u.voice = v; speechSynthesis.speak(u); });
  lastId = a[a.length - 1].id;
}
const grid = (ok, picked, marks = {}) => `<div class=grid>${V.players.map(p => `<button class="seat ${p.alive ? '' : 'dead'} ${ok(p) ? '' : 'off'} ${picked === p.seat ? 'sel' : ''}" data-seat=${p.seat}><b>${p.seat === V.sheriff ? '👮' : ''}${p.seat}</b><small>${esc(p.name)}${p.revealed ? ' 🃏' : ''}${marks[p.seat] || ''}</small></button>`).join('')}</div>`;
const CAMPS = [['god', '🧙 神職'], ['villager', '🏘 平民'], ['wolf', '🐺 狼人']];
const byCamp = (keys, fn) => CAMPS.map(([c, t]) => { const ks = keys.filter(r => V.roles[r].camp === c); return ks.length ? `<h4 class=camp>${t}</h4>` + ks.map(fn).join('') : ''; }).join('');
const btn = (a, t, cls = 'big', d = '') => `<button class="${cls}" data-a="${a}" ${d}>${t}</button>`;
const sel2 = (id, opts, cur) => `<select data-rule="${id}">${opts.map(([v, t]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${t}</option>`).join('')}</select>`;

let notesKey = '';
const noteStore = () => { try { return JSON.parse(localStorage.getItem('wwn' + NS + V.code) || '{}'); } catch { return {}; } };
function syncNotes() { // 筆記區獨立於 #main，狀態更新時不會重建，所以打字不會被中斷
  const box = $('#notes');
  if (!V || V.phase === 'lobby') { box.hidden = true; return; }
  box.hidden = false;
  const k = V.code + ':' + V.players.map(p => p.seat + '|' + p.name).join(',');
  if (k !== notesKey) {
    notesKey = k; const data = noteStore(), list = box.querySelector('.nlist'); list.textContent = '';
    V.players.forEach(p => {
      const row = document.createElement('div'), b = document.createElement('b'), i = document.createElement('input');
      row.className = 'nrow'; row.dataset.n = p.seat; b.textContent = p.seat;
      i.maxLength = 60; i.placeholder = p.name + '：筆記'; i.value = data[p.seat] || ''; i.dataset.note = p.seat;
      row.append(b, i); list.append(row);
    });
  }
  box.querySelectorAll('.nrow').forEach(r => { const p = V.players.find(q => q.seat === +r.dataset.n); r.classList.toggle('dead', !p.alive); r.classList.toggle('me', p.seat === V.you.seat); });
}
document.addEventListener('input', e => {
  const s = e.target.dataset && e.target.dataset.note; if (!s || !V) return;
  const d = noteStore(); d[s] = e.target.value; try { localStorage.setItem('wwn' + NS + V.code, JSON.stringify(d)); } catch {}
});
document.addEventListener('click', e => {
  if (e.target.id !== 'nclear' || !V || !confirm('確定清除全部筆記？')) return;
  localStorage.removeItem('wwn' + NS + V.code); document.querySelectorAll('#notes input').forEach(i => i.value = '');
});
function render() {
  syncNotes();
  const m = $('#main');
  if (!S || !V) {
    $('#top').textContent = '狼人殺・免上帝'; $('#ann').textContent = ''; document.body.className = '';
    m.innerHTML = `<h2>加入遊戲</h2><input id=nm maxlength=12 placeholder="暱稱（最多 12 字）" value="${esc(localStorage.getItem('nm' + NS) || '')}"><input id=st type=number min=1 max=20 placeholder="座位號 1～20" value="${esc(localStorage.getItem('st' + NS) || '')}"><input id=cd inputmode=numeric maxlength=4 placeholder="房號（4 位數）" value="${urlCode}">${btn('join', '加入')}${btn('create', '建立房間', 'big red')}`; return;
  }
  const y = V.you, night = V.phase === 'night';
  document.body.className = night ? 'night' : '';
  const stg = night ? `🌙 第${V.round}夜　${V.step ? V.roles[V.step].name + '回合' : ''}` : V.phase === 'day' ? `🌞 第${V.round}天` : V.phase === 'ended' ? '🏁 遊戲結束' : V.phase === 'deal' ? '🃏 發牌' : '🏠 大廳';
  $('#top').innerHTML = `房號 ${V.code}｜${y.seat}號 ${esc(y.name)}｜${stg}${V.sheriff ? '｜👮' + V.sheriff + '號' : ''}`;
  $('#ann').textContent = V.ann.length ? V.ann[V.ann.length - 1].text : '';
  let h = '';
  if (y.bc && V.phase !== 'lobby' || y.bc) h += speakOn ? '' : btn('voice', '🔊 啟用語音（廣播機）', 'big red');
  h += ({ lobby, deal, night: nightV, day: dayV, ended })[V.phase]();
  if (['night', 'day', 'deal'].includes(V.phase) && y.role) h += card();
  if (V.ver !== VER) h = `<div class=box style="background:#c0392b">⚠️ 程式版本不一致：請確認 GitHub 的 engine.js 與 app.js 都已更新，等 Render 重新部署完成後，重新整理網頁。</div>` + h;
  m.innerHTML = h;
}
function card() {
  const r = V.roles[V.you.role], mates = V.players.filter(p => p.role && V.roles[p.role].team === 'wolf' && p.seat !== V.you.seat).map(p => `${p.seat}號${V.roles[p.role].name}${p.alive ? '' : '(死)'}`).join('、');
  let extra = '';
  if (held) {
    if (V.roles[V.you.role].team === 'wolf') extra = `<p>隊友：${mates || '無'}</p>`;
    if (V.you.seerLog) extra = '<p>查驗紀錄：' + (V.you.seerLog.map(l => `第${l.round}夜 ${l.seat}號=${l.res === 'wolf' ? '🐺狼人' : '😇好人'}`).join('；') || '無') + '</p>';
    if (V.you.potion) extra = `<p>解藥${V.you.potion.save ? '還在' : '已用'}／毒藥${V.you.potion.poison ? '還在' : '已用'}</p>`;
  }
  return `<div class=card data-hold>${held ? `<h2>${r.name}${V.you.alive ? '' : '（已死亡）'}</h2>${r.desc}${extra}` : '👆 按住查看身分'}</div>`;
}
function lobby() {
  const y = V.you, url = location.origin + '/r/' + V.code, tot = Object.values(V.counts).reduce((a, b) => a + b, 0);
  let h = `<div class=box><img class=qr src="https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(url)}"><p style="text-align:center">房號 <b>${V.code}</b><br><small class=mut>${esc(url)}</small></p></div><h3>玩家（${V.players.length}）</h3>`;
  h += V.players.map(p => `<div class=row><span>${p.seat}號 ${esc(p.name)}${p.host ? '<span class=tag>房主</span>' : ''}${p.bc ? '<span class=tag>廣播機</span>' : ''}${p.online ? '' : '<span class=tag style="background:#777">離線</span>'}</span>${y.host && p.seat !== y.seat ? `<span>${btn('bc:' + p.seat, '廣播', 'sm')} ${btn('host:' + p.seat, '房主', 'sm')} ${btn('kick:' + p.seat, '踢', 'sm red')}</span>` : ''}</div>`).join('');
  if (!y.host) return h + '<p>等待房主設定並開始遊戲…</p>';
  h += `<h3>角色（共 ${tot}／玩家 ${V.players.length}）</h3>` + byCamp(Object.keys(V.roles), r => `<div class=row><span>${V.roles[r].name}</span><span>${btn('c-:' + r, '－', 'sm')} <b>${V.counts[r]}</b> ${btn('c+:' + r, '＋', 'sm')}</span></div>`);
  h += `<h3>發牌方式</h3>${sel2('deal', [['physical', '抽實體牌'], ['random', '系統隨機發牌']], V.dealMode)}<h3>規則</h3>`;
  h += Object.keys(NAMES).map(k => `<div class=row><span>${NAMES[k]}</span>${sel2(k, OPTS[k] || yn, V.rules[k])}</div>`).join('');
  return h + btn('start', '開始遊戲');
}
function deal() {
  const y = V.you; if (y.ok) return `<h3>已確認，等待其他 ${V.waiting} 人…</h3>`;
  if (V.dealMode === 'random') return `<p>按住下方身分卡查看，記住後按確認。</p>${btn('confirm', '我已看過身分')}`;
  const rs = Object.keys(V.config).filter(r => V.config[r] > 0);
  return `<p>請選擇你抽到的身分：</p>` + byCamp(rs, r => `<button class="big ${y.role === r ? '' : 'red'}" style="${y.role === r ? '' : 'background:#3a4256'}" data-a="pick:${r}">${V.roles[r].name}</button>`) + btn('confirm', '確認身分', 'big', y.role ? '' : 'disabled');
}
function nightV() {
  const a = V.act, y = V.you;
  if (V.stage !== 'open' || !a) return '<h2 style="text-align:center;margin-top:60px">天黑請閉眼</h2>' + (y.host && V.stage === 'open' ? btn('skip', '略過目前回合', 'sm') : '');
  let h = '';
  if (a.done) h = '<h3>已完成，請等待…</h3>';
  else if (a.role === 'guard') h = `<h3>選擇要守護的人</h3>${grid(p => p.alive && p.seat !== a.last, sel)}${a.last ? `<small class=mut>昨晚守過 ${a.last} 號</small>` : ''}${btn('guard', '守護', 'big', sel ? '' : 'disabled')}${btn('guard0', '空守', 'big red')}`;
  else if (a.role === 'werewolf') { const mk = {}; for (const s in a.picks) mk[a.picks[s]] = (mk[a.picks[s]] || '') + ` 🐺${s}`; h = `<h3>點選要擊殺的人（隊友選同一人才成立）</h3>${grid(p => p.alive, a.picks[y.seat], mk)}${btn('wolf0', '空刀', 'big red')}<p>${Object.keys(a.picks).map(s => `${s}號選了${a.picks[s] || '空刀'}`).join('；')}</p>`; }
  else if (a.role === 'witch') h = `<h3>${a.wolfT ? `今晚被刀的是 ${a.wolfT} 號` : '今晚沒有解藥可看（或平安夜）'}</h3>${a.wolfT ? btn('wsave', wsave ? '✅ 使用解藥' : '使用解藥', 'big red') : ''}<p>要下毒請點選一人：</p>${grid(p => p.alive && p.seat !== y.seat, sel)}${btn('witch', '確定', 'big')}`;
  else if (a.role === 'seer') h = `<h3>選擇要查驗的人</h3>${grid(p => p.alive && p.seat !== y.seat, sel)}${btn('seer', '查驗', 'big', sel ? '' : 'disabled')}`;
  return h + (y.host ? btn('skip', '略過目前回合', 'sm') : '');
}
function dayV() {
  const y = V.you, sh = V.sh; let h = '';
  if (V.stage === 'sh_ask') {
    h = y.host ? `<h3>👮 警長競選</h3>${btn('startSheriff', '開始競選警長')}${btn('skipSheriff', '直接宣布死訊', 'big red')}` : '<h3>等待房主選擇…</h3>';
  } else if (V.stage === 'sh_sign') {
    h = `<h3>👮 警長競選報名</h3><p>候選人：${sh.cands.join('、') || '無'}</p>` + (y.alive ? btn('run', '我要參選', 'big', sh.mine === true ? 'disabled' : '') + btn('norun', '不參選', 'big red', sh.mine === false ? 'disabled' : '') : '') + (y.host ? btn('endSign', '結束報名', 'big') : '');
  } else if (V.stage === 'sh_vote') {
    h = `<h3>👮 警長投票（已投：${sh.voted.join('、') || '無'}）</h3><p>候選人：${sh.cands.join('、')}</p>` + (sh.canVote ? `${grid(p => sh.cands.includes(p.seat), sel)}${btn('shvote', '投票', 'big', sel ? '' : 'disabled')}${btn('shvote0', '棄票', 'big red')}` : '<p>候選人不能投票，或你已投票，請等待…</p>') + (y.host ? btn('endShVote', '結束投票', 'sm') : '');
  } else if (V.stage === 'confirm') {
    const mc = V.mustConfirm;
    if (mc) {
      if (mc.canShoot && shootC === undefined) h = `<h2>你已死亡</h2><p>你是${V.roles[y.role].name}，要開槍嗎？</p>${grid(p => p.alive, sel)}${btn('shoot', '開槍', 'big red', sel ? '' : 'disabled')}${btn('noshoot', '不開槍')}`;
      else if (mc.badge) h = `<h2>你是警長</h2><p>請選擇警徽移交對象：</p>${grid(p => p.alive, sel)}${btn('badge', '移交警徽', 'big', sel ? '' : 'disabled')}${btn('badge0', '警徽消失', 'big red')}`;
      else h = `<h2>你已死亡</h2>${btn('confirm', '確認')}`;
    } else h = `<h3>等待 ${V.waitSeats.join('、')} 號 確認…</h3>`;
    if (y.host) h += btn('skip', '略過等待', 'sm');
  } else if (V.stage === 'discuss') {
    h = '<h3>討論中</h3>' + (y.host ? btn('startVote', '開始投票') : '');
    if (V.canExplode || V.canDuel) h += `<div class=box><b>${V.canExplode ? '💥 白狼王自爆：選一人帶走' : '⚔️ 騎士決鬥（限一次）：選一人'}</b>${grid(p => p.alive && p.seat !== y.seat, sel)}${btn(V.canExplode ? 'explode' : 'duel', V.canExplode ? '自爆並帶走' : '翻牌決鬥', 'big red', sel ? '' : 'disabled')}</div>`;
  }
  else if (V.stage === 'vote') {
    h = `<h3>投票（已投：${V.voted.join('、') || '無'}）${V.sheriff ? '<br><small class=mut>警長 ' + V.sheriff + ' 號為 1.5 票</small>' : ''}</h3>` + (V.canVote ? `${grid(p => p.alive, sel)}${btn('vote', '投票', 'big', sel ? '' : 'disabled')}${btn('vote0', '棄票', 'big red')}` : '<p>等待其他人…</p>') + (y.host ? btn('endVote', '結束投票', 'sm') : '');
  }
  if (!h) h = `<h3>等待中…（階段：${esc(V.stage)}）</h3>`;
  if (V.lastVote && !['vote', 'sh_sign', 'sh_vote'].includes(V.stage)) h += `<div class=box><b>上次投票</b><br>${V.lastVote.map(d => `${d.from}→${d.to || '棄票'}`).join('、')}</div>`;
  return h;
}
function ended() {
  return `<h2>${V.winner === 'wolf' ? '🐺 狼人陣營獲勝' : '😇 好人陣營獲勝'}</h2>` + V.players.map(p => `<div class=row><span>${p.seat}號 ${esc(p.name)}${p.alive ? '' : ' ☠'}</span><b>${V.roles[p.role].name}</b></div>`).join('') +
    `<h3>夜晚紀錄</h3><div class=box>${V.nlog.map(esc).join('<br>')}</div><h3>公開紀錄</h3><div class=box>${V.log.map(esc).join('<br>')}</div>` + (V.you.host ? btn('again', '再來一局') : '');
}
const H = {
  join: () => doJoin('join'), create: () => doJoin('create'),
  voice: async () => { speakOn = true; speechSynthesis.speak(new SpeechSynthesisUtterance('')); try { await navigator.wakeLock.request('screen'); } catch {} render(); },
  guard: () => act('night', { target: sel }), guard0: () => act('night', { target: 0 }), wolf0: () => act('night', { target: 0 }),
  wsave: () => { wsave = !wsave; render(); }, witch: () => act('night', { save: wsave, poison: sel || 0 }), seer: () => act('night', { target: sel }),
  confirm: () => act('confirm'),
  shoot: () => V.mustConfirm.badge ? (shootC = sel, sel = null, render()) : act('confirm', { shoot: sel }),
  noshoot: () => V.mustConfirm.badge ? (shootC = 0, sel = null, render()) : act('confirm', { shoot: 0 }),
  badge: () => act('confirm', { shoot: shootC, badge: sel }), badge0: () => act('confirm', { shoot: shootC, badge: 0 }),
  explode: () => confirm('確定要自爆並帶走 ' + sel + ' 號嗎？') && act('explode', { target: sel }),
  duel: () => confirm('確定要向 ' + sel + ' 號決鬥嗎？（只能一次）') && act('duel', { target: sel }),
  startSheriff: () => act('startSheriff'), skipSheriff: () => act('skipSheriff'),
  run: () => act('run', { run: true }), norun: () => act('run', { run: false }), endSign: () => act('endSign'),
  shvote: () => act('shvote', { target: sel }), shvote0: () => act('shvote', { target: 0 }), endShVote: () => act('endShVote'),
  vote: () => act('vote', { target: sel }), vote0: () => act('vote', { target: 0 }),
  start: () => act('start'), skip: () => act('skip'), startVote: () => act('startVote'), endVote: () => act('endVote'), again: () => act('again'),
};
async function doJoin(kind) {
  const name = $('#nm').value.trim(), seat = +$('#st').value, code = $('#cd').value.trim();
  localStorage.setItem('nm' + NS, name); localStorage.setItem('st' + NS, seat || '');
  try { const r = await api('/api/' + kind, { name, seat, code }); S = { code: r.code, token: r.token }; localStorage.setItem('ww' + NS, JSON.stringify(S)); lastId = null; connect(); } catch (e) { err(e.message); }
}
document.addEventListener('click', e => {
  const s = e.target.closest('[data-seat]'), b = e.target.closest('[data-a]');
  if (s) { const n = +s.dataset.seat; if (V.act && V.act.role === 'werewolf') act('night', { target: n }); else { sel = sel === n ? null : n; render(); } return; }
  if (!b) return;
  const [a, arg] = b.dataset.a.split(':');
  if (H[a]) return H[a]();
  if (a === 'pick') act('pick', { role: arg });
  else if (a === 'c+' || a === 'c-') act('count', { role: arg, delta: a === 'c+' ? 1 : -1 });
  else if (a === 'bc' || a === 'host' || a === 'kick') act(a, { seat: +arg });
});
document.addEventListener('change', e => {
  const k = e.target.dataset.rule; if (!k) return;
  const v = e.target.value, val = v === 'true' ? true : v === 'false' ? false : v;
  if (k === 'deal') act('deal', { mode: v }); else act('rule', { key: k, value: val });
});
const hold = v => { if (held !== v) { held = v; if (V) render(); } };
document.addEventListener('pointerdown', e => { if (e.target.closest('[data-hold]')) hold(true); });
['pointerup', 'pointercancel', 'contextmenu'].forEach(t => document.addEventListener(t, () => hold(false)));
document.addEventListener('visibilitychange', () => hold(false)); window.addEventListener('blur', () => hold(false));
window.addEventListener('pagehide', () => { if (es) es.onerror = null; });
if (S) connect(); else render();
