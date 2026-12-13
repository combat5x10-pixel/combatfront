// Network/storage validation for the independent commander resource. No gameplay
// simulation runs here; the authoritative effect remains in the common engine.
const sides = ['blue', 'red'];
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const number = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e9;
const integer = v => number(v) && Number.isSafeInteger(v);
const commandId = v => typeof v === 'string' && /^[a-zA-Z0-9:_-]{8,96}$/.test(v);
const cell = p => object(p) && Number.isInteger(p.col) && Number.isInteger(p.row) && p.col >= 0 && p.col < 10 && p.row >= 0 && p.row < 20;
const close = (a,b) => Math.abs(a-b) < 1e-5;
const footprint = (center, mode) => [center,...(mode==='cross' ? [{col:center.col-1,row:center.row},{col:center.col+1,row:center.row},{col:center.col,row:center.row-1},{col:center.col,row:center.row+1}] : [])].filter(cell);

function validCellImpact(c, mode) {
  if (!cell(c) || !integer(c.rolledDamage) || c.rolledDamage < (mode==='precision'?9:1) || c.rolledDamage > (mode==='precision'?17:7)) return false;
  if (!['troopCasualties','confirmedTroopCasualties','gunDamage','enemyGunsDestroyed'].every(k=>number(c[k])) || !integer(c.enemyGunsDestroyed) || c.enemyGunsDestroyed>1) return false;
  if (!Array.isArray(c.impacts) || c.impacts.length>3005) return false;
  const ids = new Set();
  let troops=0,confirmed=0,gun=0,guns=0;
  for (const i of c.impacts) {
    if (!object(i) || typeof i.targetId!=='string' || i.targetId.length<1 || i.targetId.length>256 || ids.has(i.targetId) || !['troops','artillery'].includes(i.targetKind) || !number(i.amount) || i.amount<=0 || typeof i.observed!=='boolean') return false;
    ids.add(i.targetId);
    if (i.targetKind==='troops') {troops+=i.amount;if(i.observed)confirmed+=i.amount;} else {gun+=i.amount;guns++;}
  }
  return close(troops,c.troopCasualties) && close(confirmed,c.confirmedTroopCasualties) && close(gun,c.gunDamage) && guns<=1 && c.enemyGunsDestroyed<=guns;
}

export function validBrigadeArtilleryEvent(e, count, time=1e9) {
  if (!object(e) || !sides.includes(e.side) || !commandId(e.commandId) || !number(e.seconds) || e.seconds>time+1e-6 || !Number.isInteger(e.sector) || e.sector<0 || e.sector>=count || !['precision','cross'].includes(e.mode) || !cell(e.center)) return false;
  const match = typeof e.id==='string' && /^brigade:(blue|red):([1-9][0-9]*)$/.exec(e.id);
  if (!match || match[1]!==e.side || !integer(Number(match[2]))) return false;
  const expected = footprint(e.center,e.mode);
  if (!Array.isArray(e.cells) || e.cells.length!==expected.length) return false;
  const keys = new Set();
  for (const c of e.cells) {
    if (!validCellImpact(c,e.mode) || !expected.some(p=>p.col===c.col&&p.row===c.row) || keys.has(c.row*10+c.col)) return false;
    keys.add(c.row*10+c.col);
  }
  return ['troopCasualties','confirmedTroopCasualties','gunDamage','enemyGunsDestroyed'].every(k=>number(e[k])&&close(e[k],e.cells.reduce((n,c)=>n+c[k],0))) && e.enemyGunsDestroyed<=1;
}

export function validBrigadeArtilleryState(a, count, time) {
  if (!object(a) || a.revision!==1 || !object(a.sides) || !integer(a.sequence) || !number(time)) return false;
  for (const side of sides) {
    const b=a.sides[side];
    if (!object(b) || !['readyAt','shotsFired','shotsResolved','effectiveShots','troopCasualties','confirmedTroopCasualties','gunDamage','enemyGunsDestroyed'].every(k=>number(b[k]))) return false;
    if (!['shotsFired','shotsResolved','effectiveShots','enemyGunsDestroyed'].every(k=>integer(b[k])) || b.shotsResolved!==b.shotsFired || b.effectiveShots>b.shotsResolved || b.enemyGunsDestroyed>b.shotsResolved || b.confirmedTroopCasualties>b.troopCasualties+1e-6 || b.readyAt>time+15+1e-6) return false;
    if (b.shotsFired===0 ? b.lastCommandId!==null || b.readyAt!==0 || b.troopCasualties!==0 || b.gunDamage!==0 : !commandId(b.lastCommandId)) return false;
  }
  if (a.sequence!==a.sides.blue.shotsFired+a.sides.red.shotsFired || !Array.isArray(a.events) || a.events.length>64 || !Array.isArray(a.recentCommands) || a.recentCommands.length>64) return false;
  const eventIds=new Set(), requests=new Set(), ordinals=new Set();
  for (const e of a.events) {
    if (!validBrigadeArtilleryEvent(e,count,time) || eventIds.has(e.id) || Number(e.id.split(':')[2])>a.sides[e.side].shotsFired) return false;
    eventIds.add(e.id);
  }
  for (const c of a.recentCommands) {
    if (!object(c) || !sides.includes(c.side) || !commandId(c.commandId) || !integer(c.shot) || c.shot<1 || c.shot>a.sides[c.side].shotsFired || requests.has(`${c.side}:${c.commandId}`) || ordinals.has(`${c.side}:${c.shot}`)) return false;
    requests.add(`${c.side}:${c.commandId}`);ordinals.add(`${c.side}:${c.shot}`);
  }
  return sides.every(side=>['troopCasualties','confirmedTroopCasualties','gunDamage','enemyGunsDestroyed'].every(k=>a.events.filter(e=>e.side===side).reduce((n,e)=>n+e[k],0)<=a.sides[side][k]+1e-5));
}
