'use strict';
const { ROLES } = require('./roles');
const DEFAULT_RULES = { witchSelfSave: 'firstNight', witchBothSameNight: false, guardSameTwice: false, guardAndSaveDies: true, hunterShootWhenPoisoned: false, winMode: 'side', sheriff: true };
const RULE_OPTS = { witchSelfSave: ['never', 'firstNight', 'always'], witchBothSameNight: [true, false], guardSameTwice: [true, false], guardAndSaveDies: [true, false], hunterShootWhenPoisoned: [true, false], winMode: ['side', 'all'], sheriff: [true, false] };

// in: {wolf, guard, save, poison}（座位號，0 代表沒有）→ [{seat, cause}]
function resolveNight({ wolf, guard, save, poison }, rules) {
  const d = [];
  if (wolf) {
    const g = guard === wolf, s = save === wolf;
    let die = !(g || s);
    if (g && s) die = !!rules.guardAndSaveDies;
    if (die) d.push({ seat: wolf, cause: 'wolf' });
  }
  if (poison) {
    const i = d.findIndex(x => x.seat === poison);
    if (i >= 0) d.splice(i, 1);
    d.push({ seat: poison, cause: 'poison' });
  }
  return d;
}

// 回傳 'good' | 'wolf' | null
function checkWin(players, config, rules) {
  const alive = players.filter(p => p.alive);
  if (!alive.some(p => ROLES[p.role].team === 'wolf')) return 'good';
  if (rules.winMode === 'all') return alive.some(p => ROLES[p.role].team === 'good') ? null : 'wolf';
  const hasGod = Object.keys(config).some(r => config[r] > 0 && ROLES[r].camp === 'god');
  if (hasGod && !alive.some(p => ROLES[p.role].camp === 'god')) return 'wolf';
  if (config.villager > 0 && !alive.some(p => ROLES[p.role].camp === 'villager')) return 'wolf';
  return null;
}
module.exports = { DEFAULT_RULES, RULE_OPTS, resolveNight, checkWin };
