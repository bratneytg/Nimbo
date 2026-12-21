const test = require('node:test'), assert = require('node:assert');
const KB = require('../shared/kb.js'), G = require('../shared/graph.js'), S = require('../shared/sim.js');
const make = (list, scale = 's', o) => { const g = G.emptyGraph(); G.applyServices(g, list, {}); return new S.Sim(g, scale, o); };
const run = (s, t) => { for (let i = 0; i < t; i += 5) s.step(5); return s; };
const right = { rebajas: 'elasticache', zona: 'multiAZ', ataque: 'waf', pedidos: 'sqs', lejos: 'cloudfront' };

test('tráfico normal sin errores', () => { for (const sc of ['s', 'm', 'l']) { const s = run(make(['alb', 'ec2asg', 'rds'], sc), 100); assert.equal(s.success, 1); assert.equal(s.findings.filter(f => f.sev !== 'info').length, 0); } });
for (const ch of S.CHALLENGES) test('reto ' + ch.id + ': solo pasa la opción correcta', () => {
  for (const o of [null, ...ch.options]) {
    const s = S.challengeSim(ch, o ? [o] : [], G.applyServices, G.emptyGraph); run(s, 30); ch.event(s); run(s, 420);
    const key = o && (o.add || o.tune);
    assert.equal(ch.goal(s), key === right[ch.id], `${ch.id}/${key}: éxito ${s.success.toFixed(3)} lat ${s.latency.toFixed(0)}`);
  }
});
test('sin balanceador solo trabaja una máquina', () => { const s = make(['ec2asg']); s.mult = 5; run(s, 300); assert.ok(s.success < 0.5); assert.ok(s.findings.some(f => f.fixes.some(x => x.add === 'alb'))); });
test('con dos zonas se recupera y con una no', () => { const a = make(['alb', 'ecs', 'rds'], 'm'), b = make(['alb', 'ecs', 'rds'], 's'); a.setAZ(true); b.setAZ(true); assert.ok(a.success < 1); run(a, 200); run(b, 200); assert.equal(a.success, 1); assert.equal(b.success, 0); b.setAZ(false); run(b, 60); assert.equal(b.success, 1); });
test('la caché caída no rompe con carga normal', () => { const s = make(['alb', 'ecs', 'rds', 'elasticache']); s.toggleNode('elasticache'); run(s, 60); assert.equal(s.success, 1); });
test('más tráfico cuesta más', () => { const s = make(['apigw', 'lambda', 'dynamodb']); const c = s.cost; s.mult = 30; run(s, 100); assert.ok(s.cost > c * 10); });
test('cualquier servicio, solo o en parejas, da números válidos', () => {
  const ids = KB.SERVICES.map(x => x.id).filter(x => x !== 'users');
  for (const a of ids) for (const b of ids) { const s = make([a, b, 'lambda', 'apigw']); s.mult = 40; s.attack = true; s.setAZ(true); s.step(10);
    for (const v of [s.success, s.latency, s.cost]) assert.ok(Number.isFinite(v) && v >= 0, a + '+' + b); assert.ok(s.success <= 1.0001); }
});
