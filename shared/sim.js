/*
 * Nimbo · Motor de simulación (sin gráficos, sin dependencias)
 * Recorre el esquema desde los usuarios, reparte el tráfico, calcula saturación, errores,
 * latencia y coste, y explica qué se rompe. Es un modelo simplificado para aprender y comparar
 * opciones: no sustituye a una prueba de carga real.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./kb.js'));
  else root.NimboSim = factory(root.NimboKB);
})(typeof self !== 'undefined' ? self : this, function (KB) {
  'use strict';

  const BASE_RPS = { s: 10, m: 200, l: 2000 };
  const DB = new Set(['rds', 'aurora', 'auroraserverless', 'docdb', 'dynamodb']);
  const ASG = {
    ec2asg: { per: 2, min: 2, max: 20, lag: 90, unit: 'instancias' },
    ecs: { per: 2, min: 2, max: 50, lag: 40, unit: 'tareas' },
    eks: { per: 2, min: 2, max: 50, lag: 50, unit: 'pods' },
    apprunner: { per: 2, min: 1, max: 25, lag: 40, unit: 'instancias' }
  };
  // Capacidad fija (veces el tráfico normal) y segundos que tarda la conmutación a la otra zona
  const FIXED = {
    rds: { cap: 8, failover: 60 }, aurora: { cap: 14, failover: 30 }, docdb: { cap: 8, failover: 60 },
    rdsreplica: { cap: 8, failover: 60 }, elasticache: { cap: 60, failover: 30 }, dax: { cap: 60, failover: 30 },
    opensearch: { cap: 12, failover: 60 }, msk: { cap: 60, failover: 20 }, redshift: { cap: 20, failover: 120 }, sagemaker: { cap: 10, failover: 60 }
  };
  // Cuotas por región habituales en una cuenta nueva (peticiones/s)
  const QUOTA = { lambda: 10000, apigw: 10000, appsync: 5000, apigwws: 10000 };
  const LAT = { route53: 1, cloudfront: 6, globalacc: 3, alb: 3, nlb: 1, apigw: 12, apigwws: 8, appsync: 15, lambda: 45, ecs: 28, eks: 28, ec2asg: 28, apprunner: 32, stepfn: 40, bedrock: 900, sagemaker: 80, rekognition: 300, transcribe: 400, rds: 18, aurora: 12, auroraserverless: 12, docdb: 14, dynamodb: 5, elasticache: 1, dax: 1, rdsreplica: 14, opensearch: 20, s3: 25, efs: 8, sqs: 8, sns: 10, eventbridge: 12, kinesis: 15 };
  const SLOW_AI = new Set(['bedrock', 'sagemaker', 'rekognition', 'transcribe', 'mediaconvert']);
  const CACHE_HIT = 0.85; // aciertos de caché sobre las lecturas

  const svc = n => KB.byId[n.service] || KB.byId.custom;
  const cat = n => n.cat || svc(n).cat;
  const name = n => n.label || svc(n).name;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  class Sim {
    constructor(graph, scale, opts = {}) {
      this.readShare = opts.readShare == null ? 0.8 : opts.readShare;
      this.cdnHit = Math.min(0.85, 0.875 * this.readShare); // las escrituras no se pueden cachear en la CDN
      this.farUsers = !!opts.farUsers;
      this.tune = {}; this.rt = {};
      this.reset(); this.setGraph(graph, scale);
    }

    reset() {
      this.mult = 1; this.attack = false; this.azDown = false; this.dead = new Set();
      this.time = 0; this.rt = {}; this.backlog = 0; this.hist = [];
      if (this.nodes) { for (const n of this.nodes) this.initNode(n); this.solve(); }
    }

    setGraph(graph, scale) {
      this.graph = graph; this.scale = scale || 's';
      this.B = BASE_RPS[this.scale] || 10;
      this.nodes = graph.nodes; this.byId = Object.fromEntries(this.nodes.map(n => [n.id, n]));
      for (const id of [...this.dead]) if (!this.byId[id]) this.dead.delete(id);
      for (const n of this.nodes) if (!this.rt[n.id]) this.initNode(n);
      this.buildRoutes(); this.baseLoads = this.loads(1, false).load; this.solve();
    }

    initNode(n) { const a = ASG[n.service]; this.rt[n.id] = { replicas: a ? a.min : 1, wait: 0, failover: 0 }; }

    has(id) { return this.nodes.some(n => n.service === id); }
    t(id) { return this.tune[id] || (this.tune[id] = {}); }

    /** 'r' = regional (varias zonas de serie) · 'm' = desplegado en dos zonas · 's' = una sola zona */
    az(n) {
      if (n.service === 'apprunner') return 'r';
      if (ASG[n.service]) return 'm';
      if (FIXED[n.service]) return this.t(n.id).multiAZ || this.scale !== 's' || n.service === 'msk' ? 'm' : 's';
      return 'r';
    }

    buildRoutes() {
      const col = n => (n.id === 'users' ? -1 : (KB.catById[cat(n)] || {}).band ? 9 : KB.catById[cat(n)].col);
      this.out = {}; this.async = []; this.direct = new Set();
      for (const n of this.nodes) this.out[n.id] = [];
      const flows = this.graph.edges.filter(e => e.kind !== 'guard' && this.byId[e.from] && this.byId[e.to]);
      for (const e of flows) {
        const a = this.byId[e.from], b = this.byId[e.to];
        if (cat(a) === 'integ' && cat(b) === 'compute') { this.async.push(e); continue; }
        if (col(b) < col(a)) continue;
        this.out[a.id].push(b.id);
      }
      // Una cola que alimenta a un cómputo sin productor explícito: el propio cómputo publica en ella
      for (const e of this.async) {
        const q = e.from;
        if (!Object.values(this.out).some(l => l.includes(q)) && !this.out[e.to].includes(q)) this.out[e.to].push(q);
      }
      // Cómputo sin nada delante: los usuarios entran directamente
      const incoming = new Set(Object.values(this.out).flat());
      const hasFront = this.out.users && this.out.users.length;
      if (!hasFront) for (const n of this.nodes) {
        if (cat(n) === 'compute' && !SLOW_AI.has(n.service) && n.service !== 'stepfn' && n.service !== 'lambda' && !incoming.has(n.id)) { this.out.users.push(n.id); if (n.service !== 'apprunner') this.direct.add(n.id); }
      }
      // Orden topológico (ignorando ciclos)
      const seen = {}, order = [];
      const visit = id => {
        seen[id] = 1;
        this.out[id] = this.out[id].filter(b => seen[b] !== 1);
        for (const b of this.out[id]) if (!seen[b]) visit(b);
        seen[id] = 2; order.unshift(id);
      };
      if (this.byId.users) visit('users');
      this.order = order; this.reach = new Set(order);
    }

    /** Destinos de un nodo con la fracción de peticiones que recibe cada uno */
    targets(id) {
      const a = this.byId[id], list = this.out[id].map(x => this.byId[x]);
      const ca = cat(a), res = [];
      if (ca === 'edge' || ca === 'net') {
        const routes = list.filter(n => ['edge', 'net', 'compute'].includes(cat(n)) && n.service !== 'cognito');
        const s3 = list.filter(n => n.service === 's3'), other = list.filter(n => !routes.includes(n) && !s3.includes(n));
        const dyn = s3.length && (routes.length || other.length) ? 0.5 : 1;
        for (const n of routes) res.push({ id: n.id, f: dyn / routes.length, type: 'route' });
        for (const n of s3) res.push({ id: n.id, f: routes.length || other.length ? 0.5 : 1, type: 'route' });
        for (const n of other) res.push(n.service === 'cognito' ? { id: n.id, f: 0.1, type: 'call' } : { id: n.id, f: 1, type: 'call' });
        return res;
      }
      const dbs = list.filter(n => DB.has(n.service));
      const cache = list.find(n => (n.service === 'elasticache' || n.service === 'dax') && this.up(n));
      const reps = list.filter(n => n.service === 'rdsreplica' && this.up(n));
      const miss = cache ? 1 - CACHE_HIT : 1, w = 1 - this.readShare, r = this.readShare * miss;
      for (const n of list) {
        if (DB.has(n.service)) {
          const sql = n.service !== 'dynamodb' && reps.length;
          res.push({ id: n.id, f: (w + (sql ? r / (1 + reps.length) : r)) / dbs.length, type: 'db', w: w / dbs.length });
        } else if (n.service === 'rdsreplica') res.push({ id: n.id, f: dbs.length ? r / (1 + reps.length) : r, type: 'soft' });
        else if (n.service === 'elasticache' || n.service === 'dax') res.push({ id: n.id, f: this.readShare, type: 'soft' });
        else if (cat(n) === 'integ') res.push({ id: n.id, f: n.service === 'sqs' ? w : 0.3, type: 'soft' });
        else if (SLOW_AI.has(n.service)) res.push({ id: n.id, f: 0.1, type: 'call' });
        else if (cat(n) === 'compute') res.push({ id: n.id, f: 1, type: 'call' });
        else res.push({ id: n.id, f: 0.3, type: 'call' });
      }
      return res;
    }

    up(n) {
      if (this.dead.has(n.id)) return false;
      if (this.azDown && this.az(n) === 's') return false;
      return !(this.rt[n.id] && this.rt[n.id].failover > 0);
    }

    capacity(n) {
      const B = this.B, t = this.t(n.id), x = t.big ? 2 : 1;
      if (!this.up(n)) return 0;
      const a = ASG[n.service];
      if (a) return (this.direct.has(n.id) ? 1 : this.rt[n.id].replicas) * a.per * B * x;
      if (n.service === 'auroraserverless') return 40 * B * x;
      if (FIXED[n.service]) return FIXED[n.service].cap * B * x;
      if (QUOTA[n.service]) return QUOTA[n.service] * (t.quota ? 10 : 1);
      return Infinity;
    }

    hasQueue() { return this.nodes.some(n => n.service === 'sqs' && this.reach.has(n.id) && this.up(n)); }

    attackRps() {
      if (!this.attack) return 0;
      let a = 80 * this.B;
      if (this.nodes.some(n => n.service === 'waf' && this.up(n))) a *= 0.03;
      if (this.nodes.some(n => n.service === 'shield' && this.up(n))) a *= 0.1;
      return a;
    }

    loads(mult, live) {
      const load = {}, atk = live ? this.attackRps() : 0;
      for (const id of this.order) load[id] = 0;
      load.users = this.B * mult + atk;
      for (const id of this.order) {
        const n = this.byId[id]; let L = load[id];
        if (live) L = Math.min(L, id === 'users' ? L : this.capacity(n)); // lo que no se atiende no sigue adelante
        if (n.service === 'cloudfront') L *= 1 - this.cdnHit;
        for (const t of this.targets(id)) load[t.id] += L * t.f;
      }
      return { load, atk };
    }

    solve() {
      const { load, atk } = this.loads(this.mult, true);
      const st = {}, queue = this.hasQueue();
      let toQueue = 0;
      for (const n of this.nodes) {
        const L = load[n.id] || 0, cap = n.id === 'users' ? Infinity : this.capacity(n), on = n.id === 'users' || this.up(n);
        let served = !on ? 0 : L > cap ? cap / L : 1, eff = L;
        if (DB.has(n.service) && queue && on && L > cap) { // la cola retiene las escrituras que no caben
          const w = L * clamp((1 - this.readShare) / this.dbShare(n), 0, 1), reads = L - w;
          const later = Math.min(w, L - cap); toQueue += later; eff = L - later;
          served = eff > cap ? cap / eff : 1; void reads;
        }
        const u = cap === Infinity ? Math.min(0.35, L / (this.B * 300)) : cap ? eff / cap : (L ? 9 : 0);
        st[n.id] = { load: L, cap, util: u, served, on, az: this.az(n), replicas: this.rt[n.id].replicas, failover: this.rt[n.id].failover, active: this.reach.has(n.id) && n.id !== 'users',
          state: !on ? 'down' : u > 1.001 ? 'over' : u > 0.8 ? 'hot' : 'ok' };
      }
      this.queued = toQueue; this.st = st;
      const memo = {}, lat = {};
      const go = id => {
        if (id in memo) return memo[id];
        const n = this.byId[id], s = st[id]; let ok = s.served, far = 0;
        const q = s.util >= 1 ? 12 : s.util > 0.6 ? 1 / (1.03 - s.util) / 2.3 : 1;
        const own = (LAT[n.service] || (id === 'users' ? 0 : 10)) * Math.max(1, q);
        let route = 0, rw = 0, calls = 1;
        memo[id] = ok; lat[id] = own;
        const T = this.targets(id);
        for (const t of T) {
          const a = go(t.id);
          if (t.type === 'route') { route += a * t.f; rw += t.f; far += lat[t.id] * t.f; }
          else if (t.type === 'db') { calls *= 1 - clamp(t.f * T.filter(x => x.type === 'db').length, 0, 1) * (1 - a) - 0; far += lat[t.id] * Math.min(1, t.f * T.filter(x => x.type === 'db').length); }
          else if (t.type === 'soft') far += lat[t.id] * t.f * (KB.byId[this.byId[t.id].service].cat === 'data' ? 1 : 0.2);
          else { calls *= 1 - t.f * (1 - a); far += lat[t.id] * Math.min(1, t.f); }
        }
        let down = (rw ? route / rw : 1) * calls;
        if (n.service === 'cloudfront') { ok = st[id].on ? this.cdnHit + (1 - this.cdnHit) * down : 0; far *= 1 - this.cdnHit; } else ok *= down;
        memo[id] = ok; lat[id] = own + far; return ok;
      };
      const entry = this.out.users && this.out.users.length;
      this.success = entry ? go('users') : 0;
      const net = this.farUsers ? 230 : 35;
      const edge = this.reach.has('cloudfront') || this.reach.has('globalacc');
      this.latency = entry ? lat.users + (edge ? (this.farUsers ? (this.reach.has('cloudfront') ? 55 : 110) : 18) : net) : 0;
      this.rps = this.B * this.mult; this.attackIn = atk; this.hasEntry = !!entry;
      this.cost = this.computeCost(load); this.findings = this.diagnose();
      return this;
    }
    dbShare(n) { for (const id of this.order) { const t = this.targets(id).find(x => x.id === n.id); if (t && t.type === 'db') return t.f * this.targets(id).filter(x => x.type === 'db').length; } return 1; }

    /** Coste mensual si esta situación se mantuviera todo el mes */
    computeCost(load) {
      const est = KB.estimate(this.nodes, this.scale); let total = 0;
      for (const it of est.items) {
        const n = this.nodes.find(x => x.service === it.id); let c = it.cost;
        if (n) {
          const t = this.t(n.id), a = ASG[n.service];
          if (a) c *= this.rt[n.id].replicas / a.min;
          else if (n.service === 'auroraserverless') c *= clamp((load[n.id] || 0) / Math.max(1e-6, this.baseLoads[n.id] || 1), 1, 40);
          else if (!FIXED[n.service] && !['ops'].includes(cat(n)) && this.baseLoads[n.id]) c *= Math.max(1, (load[n.id] || 0) / this.baseLoads[n.id]);
          if (t.big) c *= 2; if (t.multiAZ && this.scale === 's') c *= 2;
        } else c *= clamp(this.mult / 4, 1, 10);
        total += c;
      }
      return total;
    }

    /** Avanza la simulación dt segundos simulados */
    step(dt) {
      this.time += dt;
      for (const n of this.nodes) {
        const r = this.rt[n.id], a = ASG[n.service];
        if (r.failover > 0) r.failover = Math.max(0, r.failover - dt);
        if (!a || !this.st[n.id].active || !this.up(n)) continue;
        const L = this.st[n.id].load, x = this.t(n.id).big ? 2 : 1;
        const want = this.direct.has(n.id) ? a.min : clamp(Math.ceil(L / (a.per * x * this.B * 0.65) - 1e-6), a.min, a.max);
        if (want > r.replicas) { r.wait += dt; if (r.wait >= a.lag) { r.replicas = Math.min(want, r.replicas * 3 + 2); r.wait = 0; } }
        else if (want < r.replicas) { r.wait += dt; if (r.wait >= a.lag * 2) { r.replicas = Math.max(want, Math.floor(r.replicas * 0.6)); r.wait = 0; } }
        else r.wait = 0;
      }
      this.solve();
      this.backlog = Math.max(0, this.backlog + (this.queued - (this.queued ? 0 : 2 * this.B)) * dt);
      return this;
    }

    setAZ(down) {
      if (down === this.azDown) return; this.azDown = down;
      if (down) for (const n of this.nodes) {
        const r = this.rt[n.id];
        if (ASG[n.service] && this.az(n) === 'm') r.replicas = Math.max(1, Math.floor(r.replicas / 2));
        else if (FIXED[n.service] && this.az(n) === 'm') r.failover = FIXED[n.service].failover;
      } else for (const n of this.nodes) { const a = ASG[n.service]; if (a) this.rt[n.id].replicas = Math.max(a.min, this.rt[n.id].replicas); }
      this.solve();
    }
    toggleNode(id) { if (this.dead.has(id)) this.dead.delete(id); else this.dead.add(id); this.solve(); }

    diagnose() {
      const f = [], add = (sev, id, text, fixes = []) => f.push({ sev, id, text, fixes: fixes.filter(x => x.tune || !this.has(x.add)) });
      const svcFix = (id, why) => ({ add: id, label: '+ ' + KB.byId[id].name, why });
      const tune = (id, key, label) => ({ tune: key, node: id, label });
      if (this.nodes.length < 2) return f;
      if (!this.hasEntry) add('crit', null, 'Los usuarios no tienen por dónde entrar: falta una puerta de entrada con cómputo detrás.', [svcFix('alb'), svcFix('apigw')]);
      if (this.attack && !this.has('waf')) add('crit', null, 'El ataque entra sin filtro y compite con los usuarios reales.', [svcFix('waf')]);
      for (const n of this.nodes) {
        const s = this.st[n.id]; if (!s.active) continue;
        const N = name(n);
        if (!s.on) {
          if (s.failover > 0) add('warn', n.id, `${N}: cambiando a la otra zona (${Math.ceil(s.failover)} s).`);
          else if (this.dead.has(n.id)) add('crit', n.id, `${N} está caído porque lo has tirado tú.`);
          else add('crit', n.id, `${N} vivía solo en la zona A y ha caído con ella.`, [tune(n.id, 'multiAZ', 'Activar Multi‑AZ')]);
          continue;
        }
        const sev = s.state === 'over' ? 'crit' : 'warn';
        if (s.state === 'over' || s.state === 'hot') {
          const pct = Math.round(s.util * 100) + ' %';
          if (DB.has(n.service)) add(sev, n.id, `${N} al ${pct}: no da más consultas por sí sola.`, [svcFix('elasticache'), ...(['rds', 'aurora'].includes(n.service) ? [svcFix('rdsreplica')] : []), svcFix('sqs'), ...(n.service !== 'dynamodb' && !this.t(n.id).big ? [tune(n.id, 'big', 'Instancia mayor')] : [])]);
          else if (this.direct.has(n.id)) add(sev, n.id, `${N}: sin balanceador, una sola máquina recibe todo.`, [svcFix('alb')]);
          else if (ASG[n.service]) add(sev, n.id, s.replicas >= ASG[n.service].max ? `${N} ha llegado al máximo de ${ASG[n.service].max} ${ASG[n.service].unit}.` : `${N} al ${pct}: arrancando más ${ASG[n.service].unit}, tarda un poco.`, s.replicas >= ASG[n.service].max ? [svcFix('cloudfront'), ...(!this.t(n.id).big ? [tune(n.id, 'big', 'Instancias mayores')] : [])] : []);
          else if (QUOTA[n.service]) add(sev, n.id, `${N} choca con la cuota de la región y rechaza peticiones (error 429).`, this.t(n.id).quota ? [svcFix('cloudfront')] : [tune(n.id, 'quota', 'Pedir más cuota')]);
          else add(sev, n.id, `${N} al ${pct}.`, !this.t(n.id).big ? [tune(n.id, 'big', 'Instancia mayor')] : []);
        }
        if (s.az === 's' && !this.azDown) add('info', n.id, `${N} está en una sola zona: si cae la zona A, se pierde.`, [tune(n.id, 'multiAZ', 'Activar Multi‑AZ')]);
      }
      if (this.queued > 0) add('info', 'sqs', 'SQS está guardando las escrituras que no caben: llegan más tarde, pero no se pierden.');
      if (this.farUsers && !this.reach.has('cloudfront') && !this.reach.has('globalacc')) add('warn', null, 'Los usuarios están lejos de la región y lo notan en cada petición.', [svcFix('cloudfront'), svcFix('globalacc')]);
      const idle = this.nodes.filter(n => n.id !== 'users' && !this.reach.has(n.id) && !(KB.catById[cat(n)] || {}).band && !['scheduler', 'dms', 'glue', 'quicksight', 'onprem'].includes(n.service));
      if (this.hasEntry && idle.length) add('info', idle[0].id, `Sin tráfico de usuarios: ${idle.map(name).join(', ')}.`);
      const w = { crit: 0, warn: 1, info: 2 };
      return f.sort((a, b) => w[a.sev] - w[b.sev]);
    }
  }

  // ───────────────────────── Retos tipo examen ─────────────────────────
  // El resultado sale de la simulación, no de una respuesta apuntada a mano.
  const A = id => ({ add: id, label: KB.byId[id].name });
  const CHALLENGES = [
    { id: 'rebajas', title: 'Viernes de rebajas', icon: '🛒', scale: 's', base: ['alb', 'ec2asg', 'rds'], readShare: 0.8,
      story: 'Una tienda online multiplica por 20 sus visitas durante las ofertas. Casi todos consultan los mismos productos y la base de datos se satura.',
      ask: 'Mantén la web funcionando con el menor coste y sin rediseñar la aplicación.',
      options: [A('elasticache'), A('rdsreplica'), { tune: 'multiAZ', node: 'rds', label: 'RDS Multi‑AZ' }, A('waf')],
      event: s => { s.mult = 20; }, goal: s => s.success > 0.99, goalText: 'Éxito > 99 % con tráfico ×20',
      why: 'Se repiten las mismas lecturas, así que una caché en memoria las responde sin tocar la base de datos. Una réplica reparte lecturas, pero aquí no basta. Multi‑AZ da disponibilidad, no rendimiento.' },
    { id: 'zona', title: 'Se apaga una zona', icon: '🔌', scale: 's', base: ['alb', 'ec2asg', 'rds'], readShare: 0.8,
      story: 'Una clínica no puede quedarse sin su sistema de citas. Hoy la base de datos está en una única zona de disponibilidad.',
      ask: 'Haz que sobreviva a la caída de una zona, con conmutación automática.',
      options: [A('rdsreplica'), { tune: 'multiAZ', node: 'rds', label: 'RDS Multi‑AZ' }, { tune: 'big', node: 'rds', label: 'Instancia RDS mayor' }, A('backup')],
      event: s => { s.setAZ(true); }, goal: s => s.success > 0.99, goalText: 'Recuperarse solo tras perder la zona A',
      why: 'Multi‑AZ mantiene una copia síncrona en otra zona y cambia a ella automáticamente. La réplica de lectura es asíncrona y hay que promoverla. Un backup permite restaurar, pero no evita la parada.' },
    { id: 'ataque', title: 'Bajo ataque', icon: '🛡️', scale: 's', base: ['alb', 'ecs', 'rds'], readShare: 0.8,
      story: 'Miles de bots lanzan peticiones HTTP contra el login. El autoescalado sube la factura y la base de datos no aguanta.',
      ask: 'Frena el tráfico malicioso antes de que llegue a la aplicación.',
      options: [A('elasticache'), A('waf'), { tune: 'big', node: 'ecs', label: 'Tareas ECS mayores' }, A('guardduty')],
      event: s => { s.attack = true; }, goal: s => s.success > 0.99, goalText: 'Éxito > 99 % durante el ataque',
      why: 'WAF bloquea bots con reglas de tasa delante del balanceador. GuardDuty detecta amenazas, pero no filtra peticiones web. Escalar solo hace que pagues por atender al atacante.' },
    { id: 'pedidos', title: 'Pedidos perdidos', icon: '📦', scale: 's', base: ['apigw', 'lambda', 'rds'], readShare: 0.1,
      story: 'Al abrir la venta de entradas llegan 25 veces más pedidos. Casi todo son escrituras y muchos se pierden porque la base de datos no puede guardarlos a tiempo.',
      ask: 'No pierdas ningún pedido, aunque se procese unos segundos después.',
      options: [A('elasticache'), A('rdsreplica'), A('sqs'), A('cloudfront')],
      event: s => { s.mult = 25; }, goal: s => s.success > 0.99, goalText: 'Ningún pedido perdido con ×25',
      why: 'SQS separa la recepción del procesado: la cola guarda los pedidos y la base de datos los recibe a su ritmo. La caché y las réplicas ayudan con lecturas, no con escrituras.' },
    { id: 'lejos', title: 'Clientes al otro lado del mundo', icon: '🌍', scale: 's', base: ['alb', 'ecs', 'rds'], readShare: 0.9, farUsers: true,
      story: 'La aplicación está en Fráncfort y ahora la usan en Australia. Es sobre todo contenido que se puede guardar en caché, y las páginas van lentas.',
      ask: 'Baja la latencia media de 150 ms sin montar otra región.',
      options: [A('cloudfront'), A('elasticache'), { tune: 'big', node: 'ecs', label: 'Tareas ECS mayores' }, A('rdsreplica')],
      event: () => {}, goal: s => s.latency < 150 && s.success > 0.99, goalText: 'Latencia media < 150 ms',
      why: 'El problema es la distancia, no la potencia. CloudFront responde desde un punto cercano al usuario. Máquinas más grandes o más caché en Fráncfort no acortan el viaje.' }
  ];

  /** Prueba completa de un reto: aplica las elecciones, lanza el suceso y comprueba el final */
  function challengeSim(ch, picks, applyServices, emptyGraph) {
    const g = emptyGraph(); applyServices(g, ch.base, {});
    applyServices(g, picks.filter(p => p.add).map(p => p.add), {});
    const s = new Sim(g, ch.scale, { readShare: ch.readShare, farUsers: ch.farUsers });
    for (const p of picks) if (p.tune) s.t(p.node)[p.tune] = true;
    s.setGraph(g, ch.scale); return s;
  }

  return { Sim, CHALLENGES, challengeSim, ASG, FIXED, QUOTA };
});
