// Nimbo · Simulador 3D: el esquema convertido en una ciudad con tráfico, fallos y retos.
// La lógica está en shared/sim.js; aquí solo se dibuja y se manejan los controles.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';

const KB = window.NimboKB, G = window.NimboGraph, S = window.NimboSim;
const TIME = 12; // 1 segundo real = 12 simulados
const MAXP = matchMedia('(max-width: 980px)').matches ? 220 : 420;
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Math.round(n).toLocaleString('es-ES');
const RED = new THREE.Color('#EF4444'), AMBER = new THREE.Color('#FBBF24'), DARK = new THREE.Color('#1E293B');
const DISK = new Set(['rds', 'aurora', 'auroraserverless', 'docdb', 'dynamodb', 'rdsreplica', 'redshift', 'timestream', 'opensearch']);
const TUNES = { multiAZ: 'Activar Multi‑AZ', big: 'Doblar tamaño', quota: 'Pedir más cuota' };

export function createCity(box, host) {
  box.innerHTML = `
    <canvas class="c3d"></canvas><div class="c3d-labels"></div>
    <div class="hud-top">
      <div class="kpi" data-k="ok"><small>Éxito</small><b>–</b></div>
      <div class="kpi" data-k="lat"><small>Latencia</small><b>–</b></div>
      <div class="kpi" data-k="rps"><small>Peticiones/s</small><b>–</b></div>
      <div class="kpi" data-k="cost"><small>Coste/mes así</small><b>–</b></div>
      <canvas class="spark" width="220" height="70" title="Éxito en el último minuto"></canvas>
    </div>
    <div class="hud-diag"></div>
    <div class="hud-chal hidden"></div>
    <div class="hud-ctl">
      <label class="traffic"><span>Tráfico <b>×1</b></span><input type="range" min="0" max="100" value="0" aria-label="Multiplicador de tráfico"></label>
      <button data-a="az">🔌 Apagar zona A</button><button data-a="atk">👾 Ataque</button><button data-a="reset">↺ Restaurar</button><button data-a="chal" class="hot">🎯 Retos</button>
    </div>
    <div class="node-pop hidden c3d-pop"></div>`;
  const q = s => box.querySelector(s);
  const canvas = q('.c3d'), labels = q('.c3d-labels'), pop = q('.c3d-pop');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const scene = new THREE.Scene(); scene.fog = new THREE.Fog('#0B1020', 110, 260);
  const cam = new THREE.PerspectiveCamera(42, 1, 0.5, 500);
  const ctl = new OrbitControls(cam, canvas);
  Object.assign(ctl, { enableDamping: true, dampingFactor: 0.08, maxPolarAngle: 1.45, minDistance: 14, maxDistance: 170 });
  scene.add(new THREE.HemisphereLight('#B9C7FF', '#141A30', 1.5));
  const sun = new THREE.DirectionalLight('#FFE2B0', 2.2); sun.position.set(-30, 60, 40); scene.add(sun);
  const world = new THREE.Group(); scene.add(world);

  let sim = null, B = {}, wires = [], zones = {}, running = false, raf = 0, last = 0, hudT = 0, spawn = 0, chal = null, sig = '', bounds = null, userCam = false, selected = null, known = new Set(), popSig = '', diagSig = '';
  ctl.addEventListener('start', () => { userCam = true; });

  // ───────── Partículas: peticiones y escombros
  const mk = (n, geo) => { const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ toneMapped: false }), n); m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < n; i++) m.setColorAt(i, RED); scene.add(m); return m; };
  const packets = mk(MAXP, new THREE.SphereGeometry(0.34, 8, 6)), debris = mk(140, new THREE.BoxGeometry(0.45, 0.45, 0.45));
  const P = [], D = []; let dNext = 0;
  const M = new THREE.Matrix4(), V = new THREE.Vector3(), Q0 = new THREE.Quaternion(), SC = new THREE.Vector3();
  const C = { ok: new THREE.Color('#7DD3FC'), bad: new THREE.Color('#FF4D4D'), atk: new THREE.Color('#FB923C'), sync: new THREE.Color('#F9A8D4') };
  function burst(p, n, color) { for (let i = 0; i < n; i++) { D[dNext] = { x: p.x, y: p.y + 2, z: p.z, vx: (Math.random() - .5) * 9, vy: 4 + Math.random() * 8, vz: (Math.random() - .5) * 9, life: 1.3, c: color }; dNext = (dNext + 1) % 140; } }

  // ───────── Construcción de edificios
  const geo = {
    box: new THREE.BoxGeometry(1, 1, 1), cyl: new THREE.CylinderGeometry(1, 1, 1, 28), hex: new THREE.CylinderGeometry(1, 1, 1, 6),
    ico: new THREE.IcosahedronGeometry(1, 1), oct: new THREE.OctahedronGeometry(1), tor: new THREE.TorusGeometry(1, 0.13, 8, 40), cone: new THREE.ConeGeometry(1, 1, 4)
  };
  const shared = new Set(Object.values(geo));
  function building(n, side) {
    const g = new THREE.Group(), c = new THREE.Color((KB.catById[n.cat || (KB.byId[n.service] || KB.byId.custom).cat] || KB.catById.compute).color);
    const mat = new THREE.MeshStandardMaterial({ color: c, roughness: 0.35, metalness: 0.25, emissive: c, emissiveIntensity: 0.28 });
    const glow = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.85 });
    const add = (ge, m, x, y, z, sx, sy, sz) => { const o = new THREE.Mesh(ge, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); g.add(o); return o; };
    const r = { g, mat, glow, base: c, side, node: n, units: [], spin: [], h: 5, seen: '' };
    const kind = (KB.byId[n.service] || KB.byId.custom).cat;
    add(geo.cyl, new THREE.MeshStandardMaterial({ color: '#1B2544', roughness: 0.8 }), 0, 0.12, 0, 3.3, 0.24, 3.3);
    const ring = add(geo.tor, glow, 0, 0.3, 0, 3.1, 3.1, 1); ring.rotation.x = Math.PI / 2; r.ring = ring;
    if (n.id === 'users') { for (let i = 0; i < 16; i++) { const a = i * 2.4, d = 0.5 + Math.sqrt(i) * 0.62; add(geo.cyl, mat, Math.cos(a) * d, 0.8, Math.sin(a) * d, 0.24, 1, 0.24); add(geo.ico, mat, Math.cos(a) * d, 1.62, Math.sin(a) * d, 0.3, 0.3, 0.3); } r.h = 3; }
    else if (S.ASG[n.service]) { for (let i = 0; i < 9; i++) { const u = add(geo.box, mat, (i % 3 - 1) * 1.65, 0, (Math.floor(i / 3) - 1) * 1.65, 1.3, 3.4, 1.3); u.visible = false; r.units.push(u); } r.h = 5; }
    else if (DISK.has(n.service)) { for (let i = 0; i < 4; i++) { add(geo.cyl, mat, 0, 0.9 + i * 1.25, 0, 1.9, 1, 1.9); add(geo.cyl, glow, 0, 1.52 + i * 1.25, 0, 1.75, 0.16, 1.75); } r.h = 6; }
    else if (n.service === 's3') { add(new THREE.CylinderGeometry(2.1, 1.5, 3, 24), mat, 0, 1.8, 0, 1, 1, 1); add(geo.cyl, glow, 0, 3.32, 0, 1.9, 0.1, 1.9); r.h = 4.2; }
    else if (n.service === 'elasticache' || n.service === 'dax') { r.spin.push(add(geo.oct, mat, 0, 3.1, 0, 1.7, 2.3, 1.7)); add(geo.cyl, glow, 0, 0.6, 0, 1.2, 0.3, 1.2); r.h = 5.8; }
    else if (n.service === 'lambda') { for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; r.spin.push(add(geo.oct, mat, Math.cos(a) * 1.8, 2 + (i % 2) * 1.4, Math.sin(a) * 1.8, 0.72, 0.95, 0.72)); } r.h = 4.8; }
    else if (kind === 'integ') { for (let i = 0; i < 12; i++) { const u = add(geo.box, i < 2 ? mat : glow, (i % 4 - 1.5) * 1.15, 0.85 + Math.floor(i / 4) * 1.02, 0, 0.95, 0.85, 1.7); u.visible = i < 2; r.units.push(u); } r.h = 4.2; }
    else if (kind === 'edge') { r.spin.push(add(geo.ico, mat, 0, 2.9, 0, 1.8, 1.8, 1.8)); const t = add(geo.tor, glow, 0, 2.9, 0, 2.6, 2.6, 1); t.rotation.x = 1.2; r.spin.push(t); r.h = 5.6; }
    else if (kind === 'net') { add(geo.box, mat, -1.8, 2.2, 0, 0.8, 4, 1.4); add(geo.box, mat, 1.8, 2.2, 0, 0.8, 4, 1.4); add(geo.box, mat, 0, 4.4, 0, 4.4, 0.7, 1.4); add(geo.box, glow, 0, 2.2, 0, 2.8, 3.6, 0.06).material = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.2, side: THREE.DoubleSide }); g.rotation.y = Math.PI / 2; r.h = 5.4; }
    else if (kind === 'ops') { add(geo.hex, mat, 0, 1.3, 0, 1.4, 2, 1.4); r.spin.push(add(geo.cone, glow, 0, 3, 0, 0.8, 0.9, 0.8)); r.h = 3.8; }
    else { add(geo.hex, mat, 0, 2, 0, 1.9, 3.6, 1.9); r.spin.push(add(geo.ico, glow, 0, 4.9, 0, 0.7, 0.7, 0.7)); r.h = 5.8; }
    g.userData.id = n.id; return r;
  }

  const dispose = o => o.traverse(x => { if (x.geometry && !shared.has(x.geometry)) x.geometry.dispose(); if (x.material) [].concat(x.material).forEach(m => m.dispose()); });

  function build() {
    dispose(world); world.clear(); labels.innerHTML = ''; B = {}; wires = []; P.length = 0;
    const cols = {}, ops = [];
    for (const n of sim.nodes) {
      const c = KB.catById[n.cat || (KB.byId[n.service] || KB.byId.custom).cat] || KB.catById.compute;
      if (c.band) { ops.push(n); continue; }
      const k = n.id === 'users' ? 0 : c.col + 1; (cols[k] = cols[k] || { reg: [], zon: [] })[sim.az(n) === 'r' ? 'reg' : 'zon'].push(n);
    }
    const ks = Object.keys(cols).map(Number).sort((a, b) => a - b), GX = 13, GZ = 8.4;
    const half = Math.max(1, ...ks.map(k => cols[k].reg.length)) * GZ / 2, rows = Math.max(1, ...ks.map(k => cols[k].zon.length));
    const X0 = -(ks.length - 1) * GX / 2, z0 = half + 2, zMax = z0 + rows * GZ + 1;
    const put = (n, x, z, side) => { const b = building(n, side); b.g.position.set(x, 0, z); world.add(b.g); (B[n.id] = B[n.id] || []).push(b); if (!known.has(n.id)) b.drop = 1; return b; };
    ks.forEach((k, i) => {
      const x = X0 + i * GX;
      cols[k].reg.forEach((n, j) => put(n, x, (j - (cols[k].reg.length - 1) / 2) * GZ, ''));
      cols[k].zon.forEach((n, j) => { const z = z0 + (j + .5) * GZ; put(n, x, -z, 'a'); if (sim.az(n) === 'm') put(n, x, z, 'b'); });
    });
    ops.forEach((n, j) => put(n, (j - (Math.min(ops.length, 7) - 1) / 2) * 7.6 - Math.floor(j / 7) * 53.2, zMax + 6 + Math.floor(j / 7) * 7, ''));
    known = new Set(sim.nodes.map(n => n.id));
    const w = Math.max(30, ks.length * GX + 4);
    zones = {};
    const plate = (id, z, d, col, text) => {
      const m = new THREE.Mesh(geo.box, new THREE.MeshStandardMaterial({ color: col, roughness: 0.9, transparent: true, opacity: 0.6 })); m.scale.set(w, 0.3, d); m.position.set(0, -0.2, z); world.add(m);
      const e = document.createElement('div'); e.className = 'z3'; e.textContent = text; labels.appendChild(e); zones[id] = { m, e, col: new THREE.Color(col), p: new THREE.Vector3(-w / 2 + 2, 0, z + (z < 0 ? -d / 2 + 1 : d / 2 - 1)) };
    };
    const d = rows * GZ + 1;
    plate('a', -(z0 + d / 2 - .5), d, '#23356B', 'Zona A'); plate('b', z0 + d / 2 - .5, d, '#23356B', 'Zona B');
    const grid = new THREE.GridHelper(260, 65, '#1C2748', '#151D38'); grid.position.y = -0.5; world.add(grid);
    // Etiquetas
    for (const n of sim.nodes) {
      const e = document.createElement('div'); e.className = 'l3'; e.innerHTML = `<b>${esc(n.label || (KB.byId[n.service] || KB.byId.custom).name)}</b><i></i>${sim.reach.has(n.id) && n.id !== 'users' ? '<u><s></s></u>' : ''}`; labels.appendChild(e);
      const b = B[n.id][0]; b.label = e; b.fill = e.querySelector('s'); b.info = e.querySelector('i');
    }
    // Conexiones
    const line = (a, b, color, op, dashed) => {
      const p1 = a.g.position.clone().setY(1.4), p2 = b.g.position.clone().setY(1.4), mid = p1.clone().lerp(p2, .5); mid.y += 1.5 + p1.distanceTo(p2) * 0.13;
      const cv = new THREE.QuadraticBezierCurve3(p1, mid, p2);
      const m = new THREE.Mesh(new THREE.TubeGeometry(cv, 24, dashed ? 0.05 : 0.09, 5), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op })); world.add(m); return { cv, len: cv.getLength(), a, b, m };
    };
    for (const from of sim.order) for (const to of sim.out[from]) for (const a of B[from]) for (const b of B[to]) if (!a.side || !b.side || a.side === b.side || B[to].length < 2) wires.push({ ...line(a, b, '#6C82C4', 0.5), from, to });
    for (const e of sim.async) for (const a of B[e.from] || []) for (const b of B[e.to] || []) wires.push({ ...line(a, b, '#EC4899', 0.4, true), from: e.from, to: e.to, async: true });
    for (const e of sim.graph.edges) if (e.kind === 'guard' && B[e.from] && B[e.to]) line(B[e.from][0], B[e.to][0], '#94A3B8', 0.3, true);
    bounds = { w: w / 2 + 2, z1: zMax, z2: ops.length ? zMax + 9 : zMax };
    if (!userCam) frame();
  }

  // Encuadra la ciudad en la zona que dejan libre los paneles
  function frame() {
    const W = box.clientWidth, H = box.clientHeight; if (!bounds || !W || !H) return;
    const mobile = W < 700, inChal = !!chal;
    const safe = mobile ? { l: 6, r: W - 6, t: inChal ? 96 : 150, b: inChal ? H * 0.44 - 16 : H - 104 } : { l: 14, r: W - (inChal ? Math.min(330, W * .46) + 24 : 14), t: 118, b: H - 66 };
    const cx = (safe.l + safe.r) / 2, cy = (safe.t + safe.b) / 2, fw = (safe.r - safe.l) / 2, fh = Math.max(40, (safe.b - safe.t) / 2);
    const dir = (fw / fh < 0.95 ? new THREE.Vector3(0.75, 0.9, 0.3) : new THREE.Vector3(-0.22, 0.78, 0.9)).normalize();
    cam.setViewOffset(W, H, W / 2 - cx, H / 2 - cy, W, H);
    ctl.target.set(0, 0, (bounds.z2 - bounds.z1) / 2);
    const pts = []; for (const id in B) for (const b of B[id]) for (const dx of [-3, 3]) for (const dz of [-3, 3]) pts.push(new THREE.Vector3(b.g.position.x + dx, 0, b.g.position.z + dz), new THREE.Vector3(b.g.position.x + dx, b.h, b.g.position.z + dz));
    const box2 = r => { cam.position.copy(ctl.target).addScaledVector(dir, r); cam.lookAt(ctl.target); cam.updateMatrixWorld(); let a = 1e9, c = -1e9, d = 1e9, e = -1e9; for (const p of pts) { V.copy(p).project(cam); const X = (V.x + 1) * W / 2, Y = (1 - V.y) * H / 2; a = Math.min(a, X); c = Math.max(c, X); d = Math.min(d, Y); e = Math.max(e, Y); } return [a, c, d, e]; };
    let r = 22, q4; for (; r < 168; r += 2) { q4 = box2(r); if (q4[1] - q4[0] < fw * 2 - 20 && q4[3] - q4[2] < fh * 2) break; }
    cam.setViewOffset(W, H, W / 2 - cx + ((q4[0] + q4[1]) / 2 - cx), H / 2 - cy + ((q4[2] + q4[3]) / 2 - cy), W, H);
    ctl.update();
  }

  // ───────── Tráfico visible
  const wireOf = (from, to, side) => { let l = wires.filter(w => w.from === from && w.to === to && !w.async && (!side || w.a.side === side || !w.a.side)); if (sim.azDown) { const alive = l.filter(w => w.b.side !== 'a'); if (alive.length) l = alive; } return l[Math.floor(Math.random() * l.length)]; };
  function launch(from, side, evil) {
    if (P.length >= MAXP) return;
    const T = sim.targets(from); if (!T.length) return;
    const routes = T.filter(t => t.type === 'route'); let to = null;
    if (routes.length) { let x = Math.random() * routes.reduce((a, t) => a + t.f, 0); to = routes.find(t => (x -= t.f) <= 0) || routes[0]; }
    else { const w = T.reduce((a, t) => a + t.f, 0); let x = Math.random() * w; to = T.find(t => (x -= t.f) <= 0) || T[0]; }
    const w = wireOf(from, to.id, side); if (w) P.push({ w, t: 0, sp: 17 / w.len, evil, wob: Math.random() * 6 });
  }
  function arrive(p) {
    const id = p.w.to, s = sim.st[id]; if (!s) return;
    const pos = p.w.b.g.position;
    if (p.evil && sim.has('waf') && Math.random() < 0.95) return burst(pos, 1, C.atk);
    if (Math.random() > s.served) return burst(pos, 3, C.bad);
    if (p.w.async) return;
    if (sim.byId[id].service === 'cloudfront' && Math.random() < sim.cdnHit) return;
    if (s.replicas > 1 || p.w.b.side || true) launch(id, p.w.b.side, p.evil);
  }

  // ───────── Bucle
  function tick(now) {
    if (!running) return; raf = requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - last) / 1000 || 0.016); last = now; advance(dt, now / 1000); ctl.update(); draw();
  }
  function advance(dt, time) {
    sim.step(dt * TIME);
    // peticiones: ritmo visual logarítmico para que ×100 no sature la pantalla
    const rate = sim.hasEntry ? 7 + 17 * Math.log2(sim.mult) * (MAXP > 300 ? 1 : .6) : 0; spawn += rate * dt;
    while (spawn > 1) { spawn--; launch('users', '', false); }
    if (sim.attack && Math.random() < dt * 45) launch('users', '', true);
    for (const e of wires) if (e.async && sim.st[e.from].on && Math.random() < dt * (sim.backlog > 0 ? 5 : 1.2) && P.length < MAXP) P.push({ w: e, t: 0, sp: 9 / e.len, sync: true, wob: 0 });
    for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; p.t += p.sp * dt; if (p.t >= 1) { P[i] = P[P.length - 1]; P.pop(); arrive(p); } }
    for (let i = 0; i < MAXP; i++) {
      const p = P[i];
      if (p) { p.w.cv.getPoint(Math.min(1, p.t), V); if (p.evil) V.y += Math.sin(p.wob + p.t * 20) * 0.5; SC.setScalar(p.evil ? 1.25 : 1); packets.setColorAt(i, p.evil ? C.atk : p.sync ? C.sync : C.ok); } else SC.setScalar(0);
      packets.setMatrixAt(i, M.compose(V, Q0, SC));
    }
    packets.instanceMatrix.needsUpdate = packets.instanceColor.needsUpdate = true;
    for (let i = 0; i < 140; i++) {
      const d = D[i];
      if (d && d.life > 0) { d.life -= dt; d.vy -= 20 * dt; d.x += d.vx * dt; d.y = Math.max(0, d.y + d.vy * dt); d.z += d.vz * dt; V.set(d.x, d.y, d.z); SC.setScalar(Math.max(0, d.life)); debris.setColorAt(i, d.c); } else SC.setScalar(0);
      debris.setMatrixAt(i, M.compose(V, Q0, SC));
    }
    debris.instanceMatrix.needsUpdate = debris.instanceColor.needsUpdate = true;

    for (const id in B) for (const b of B[id]) {
      const s = sim.st[id], off = !s.on || (sim.azDown && b.side === 'a');
      const state = id === 'users' ? 'ok' : off ? 'down' : s.active ? s.state : 'ok';
      if (b.last && b.last !== 'down' && state === 'down') burst(b.g.position, 26, RED);
      b.last = state;
      const col = state === 'over' ? RED : state === 'hot' ? AMBER : state === 'down' ? DARK : b.base;
      b.mat.color.lerp(col, 0.12); b.mat.emissive.lerp(col, 0.12); b.glow.color.lerp(state === 'down' ? RED : col, 0.12);
      b.mat.emissiveIntensity = state === 'down' ? 0.02 : state === 'over' ? 0.55 + 0.4 * Math.sin(time * 9) : 0.28;
      b.glow.opacity = state === 'down' ? 0.35 + 0.3 * Math.sin(time * 5) : 0.85;
      const lean = state === 'down' ? 0.16 : 0; b.g.rotation.z += (lean - b.g.rotation.z) * 0.08;
      b.g.position.x = b.x0 === undefined ? (b.x0 = b.g.position.x) : b.x0 + (state === 'over' && !CALM ? Math.sin(time * 40) * 0.07 : 0);
      if (b.drop > 0) { b.drop = Math.max(0, b.drop - dt * 1.4); const k = b.drop; b.g.position.y = CALM ? 0 : k * k * 26; if (!b.drop) { b.g.position.y = 0; burst(b.g.position, 8, b.base); } }
      if (!off && !CALM) b.spin.forEach((o, i) => { o.rotation.y += dt * (0.6 + Math.min(2, s.util) * 2.5); if (id === 'lambda') o.position.y = 2 + (i % 2) * 1.4 + Math.sin(time * 2 + i) * 0.25; });
      if (S.ASG[b.node.service]) {
        const both = B[id].length > 1, mine = off ? 0 : sim.azDown || !both ? s.replicas : b.side === 'a' ? Math.ceil(s.replicas / 2) : Math.floor(s.replicas / 2);
        b.units.forEach((u, i) => { const on = off ? i < 1 : i < Math.min(9, mine), h = on ? 2.6 + Math.max(0, mine - 9) * 0.12 : 0; const cur = u.userData.h = (u.userData.h || 0) + (h - (u.userData.h || 0)) * 0.12; u.visible = cur > 0.05; u.scale.y = Math.max(0.01, cur); u.position.y = 0.25 + cur / 2; });
      } else if (b.units.length) { const nq = 2 + Math.min(10, Math.ceil(sim.backlog / (sim.B * 60))); b.units.forEach((u, i) => { u.visible = i < nq; }); }
    }
    for (const k of ['a', 'b']) { const z = zones[k]; z.m.material.color.lerp(k === 'a' && sim.azDown ? new THREE.Color('#5B1420') : z.col, 0.1); }
    hudT += dt; if (hudT > 0.2) { hudT = 0; hud(); }
    if (chal && chal.phase === 'run') chalTick(dt);
  }

  function draw() {
    renderer.render(scene, cam);
    const W = box.clientWidth, H = box.clientHeight, small = W < 700;
    const xy = p => { V.copy(p).project(cam); return V.z < 1 && Math.abs(V.x) < 1.1 && Math.abs(V.y) < 1.1 ? [(V.x + 1) * W / 2, (1 - V.y) * H / 2, V.z] : null; };
    const move = (e, c) => { e.style.display = c ? '' : 'none'; if (c) e.style.transform = `translate(-50%,-100%) translate(${c[0].toFixed(1)}px,${c[1].toFixed(1)}px)`; };
    // Las etiquetas cercanas mandan; las de detrás suben si se pisan
    const list = []; for (const id in B) { const b = B[id][0], p = b.g.position; list.push({ b, c: xy({ x: p.x, y: p.y + b.h, z: p.z }) }); }
    list.sort((m, n) => (m.c ? m.c[2] : 9) - (n.c ? n.c[2] : 9)); const put = [];
    for (const { b, c } of list) {
      if (c) { const w = b.lw || 90, h = b.lh || 36; for (let k = 0; k < 6; k++) { const o = put.find(z => Math.abs(z[0] - c[0]) < (z[2] + w) / 2 + 2 && c[1] > z[1] - z[3] - 2 && c[1] - h < z[1] + 2); if (!o) break; c[1] = o[1] - o[3] - 3; } put.push([c[0], c[1], w, h]); }
      move(b.label, c);
    }
    for (const k in zones) { const c = xy(zones[k].p); if (c) c[0] = Math.max(34, Math.min(W - 34, c[0])); move(zones[k].e, c); }
    labels.classList.toggle('tiny', small);
  }

  // ───────── Panel de datos
  const kpi = (k, text, cls) => { const e = q(`[data-k="${k}"]`); e.querySelector('b').textContent = text; e.className = 'kpi ' + (cls || ''); };
  function hud() {
    const ok = sim.success * 100, down = !sim.hasEntry;
    kpi('ok', down ? '—' : (ok > 99.95 ? '100' : ok.toFixed(1).replace('.', ',')) + ' %', down ? '' : ok > 99 ? 'good' : ok > 90 ? 'mid' : 'bad');
    kpi('lat', down || ok < 0.5 ? '—' : sim.latency > 2000 ? (sim.latency / 1000).toFixed(1).replace('.', ',') + ' s' : fmt(sim.latency) + ' ms', sim.latency < 200 ? 'good' : sim.latency < 600 ? 'mid' : 'bad');
    kpi('rps', fmt(sim.rps) + (sim.attackIn > 0 ? ' + ' + fmt(sim.attackIn) + '👾' : '')); kpi('cost', '~' + fmt(sim.cost) + ' $');
    sim.hist.push(sim.hasEntry ? sim.success : 1); if (sim.hist.length > 110) sim.hist.shift();
    const x = q('.spark').getContext('2d'); x.clearRect(0, 0, 220, 70); x.beginPath(); sim.hist.forEach((v, i) => x.lineTo(i * 2, 64 - v * 58)); x.strokeStyle = ok > 99 ? '#34D399' : ok > 90 ? '#FBBF24' : '#F87171'; x.lineWidth = 3; x.stroke(); x.lineTo((sim.hist.length - 1) * 2, 70); x.lineTo(0, 70); x.fillStyle = 'rgba(148,163,184,.12)'; x.fill();
    for (const id in B) {
      const b = B[id][0], s = sim.st[id]; let t = '';
      if (id === 'users') t = '×' + fmt(sim.mult); else if (!s.on) t = s.failover > 0 ? 'cambiando de zona' : 'caído';
      else if (S.ASG[b.node.service]) t = s.replicas + ' ' + S.ASG[b.node.service].unit; else if (b.node.service === 'sqs' && sim.backlog > 1) t = fmt(sim.backlog) + ' en cola'; else if (s.az === 's') t = 'una sola zona';
      if (b.info.textContent !== t) b.info.textContent = t;
      b.lw = b.label.offsetWidth || b.lw; b.lh = b.label.offsetHeight || b.lh;
      b.label.classList.toggle('bad', s.state === 'over' || !s.on); b.label.classList.toggle('sel', selected === id);
      if (b.fill) { b.fill.style.width = Math.min(100, s.util * 100) + '%'; b.fill.className = s.state; }
    }
    // Diagnóstico
    const f = chal ? [] : sim.findings.slice(0, box.clientWidth < 700 ? 2 : 4);
    const html = chal ? '' : sim.nodes.length < 2 ? '<div class="dg info"><p>La ciudad está vacía. Elige una sugerencia, añade un servicio o prueba un reto.</p></div>'
      : f.length ? f.map(x => `<div class="dg ${x.sev}"><p>${esc(x.text)}</p>${x.fixes.length ? `<div>${x.fixes.map(y => `<button ${y.add ? `data-add="${y.add}"` : `data-tune="${y.tune}" data-node="${esc(y.node)}"`}>${esc(y.label)}</button>`).join('')}</div>` : ''}</div>`).join('')
        : '<div class="dg good"><p>Todo aguanta. Sube el tráfico o apaga una zona para ponerlo a prueba.</p></div>';
    // Los números cambian a cada instante: solo se repinta cuando cambia el mensaje, para no mover los botones
    const s2 = html.replace(/\d+/g, '#'); if (s2 !== diagSig) { diagSig = s2; q('.hud-diag').innerHTML = html; }
    q('[data-a="az"]').classList.toggle('on', sim.azDown); q('[data-a="az"]').textContent = sim.azDown ? '🔌 Encender zona A' : '🔌 Apagar zona A';
    q('[data-a="atk"]').classList.toggle('on', sim.attack);
    q('.traffic b').textContent = '×' + fmt(sim.mult); if (selected) popup();
  }

  // ───────── Controles
  const range = q('input[type=range]');
  range.oninput = () => { sim.mult = Math.pow(100, range.value / 100); if (sim.mult > 3) sim.mult = Math.round(sim.mult); };
  function doTune(node, key) { const t = sim.t(node); t[key] = !t[key]; rebuild(true); }
  q('.hud-diag').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.add) { host.addService(b.dataset.add); host.toast('+ ' + KB.byId[b.dataset.add].name + ' añadido al esquema'); }
    else { doTune(b.dataset.node, b.dataset.tune); host.toast('Aplicado solo en la simulación'); }
  };
  q('.hud-ctl').onclick = e => {
    const a = e.target.dataset.a; if (!a) return;
    if (a === 'az') sim.setAZ(!sim.azDown);
    if (a === 'atk') sim.attack = !sim.attack;
    if (a === 'reset') { sim.tune = {}; sim.reset(); range.value = 0; select(null); rebuild(true); userCam = false; frame(); }
    if (a === 'chal') chal ? leave() : menu();
    hud();
  };

  // Tocar un edificio
  const ray = new THREE.Raycaster(); let downAt = null;
  canvas.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', e => {
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
    const r = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), cam);
    let id = null; for (const h of ray.intersectObjects(Object.values(B).flat().map(b => b.g), true)) { let o = h.object; while (o && !o.userData.id) o = o.parent; if (o) { id = o.userData.id; break; } }
    select(id === 'users' || (chal && chal.phase === 'run') ? null : id);
  });
  function select(id) { selected = id; popSig = ''; pop.classList.toggle('hidden', !id); if (id) popup(); }
  function popup() {
    const n = sim.byId[selected]; if (!n) return select(null);
    const s = sim.st[selected], d = KB.byId[n.service] || KB.byId.custom, t = sim.t(n.id), acts = [];
    const fx = S.FIXED[n.service], as = S.ASG[n.service];
    if (!chal) {
      if (fx && sim.scale === 's' && n.service !== 'msk') acts.push(['multiAZ', t.multiAZ ? 'Quitar Multi‑AZ' : TUNES.multiAZ]);
      if (fx || as) acts.push(['big', t.big ? 'Tamaño normal' : TUNES.big]); if (S.QUOTA[n.service]) acts.push(['quota', t.quota ? 'Cuota normal' : TUNES.quota]);
    }
    const where = { r: 'Regional: reparte solo entre zonas', m: 'Desplegado en dos zonas', s: 'En una sola zona' }[s.az];
    const key = selected + s.on + s.az + JSON.stringify(t);
    if (key !== popSig) {
      popSig = key;
      pop.innerHTML = `<button class="x" data-x>✕</button><h4>${esc(n.label || d.name)}</h4><p>${esc(d.desc)}</p><p>${where}<br><span class="lv"></span></p><div class="row">${acts.map(a => `<button class="btn" data-tune="${a[0]}">${a[1]}</button>`).join('')}${chal ? '' : `<button class="btn danger" data-kill>${sim.dead.has(n.id) ? 'Levantar' : 'Tirar servicio'}</button>`}</div>`;
    }
    pop.querySelector('.lv').textContent = !s.active ? 'Sin tráfico directo de usuarios' : `Recibe ${fmt(s.load)} pet./s` + (s.cap !== Infinity ? ` · aguanta ${fmt(s.cap)}` : ' · escala solo');
  }
  pop.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('x' in b.dataset) return select(null);
    if ('kill' in b.dataset) sim.toggleNode(selected); else doTune(selected, b.dataset.tune);
    hud();
  };

  // ───────── Retos
  const panel = q('.hud-chal'); let done = {};
  try { done = JSON.parse(localStorage.getItem('nimbo.retos') || '{}'); } catch { /* sin almacenamiento */ }
  const free = { sim: null };
  function menu() {
    free.sim = sim; chal = { phase: 'menu' }; select(null); box.classList.add('in-chal');
    panel.classList.remove('hidden');
    userCam = false; frame();
    panel.innerHTML = `<button class="x" data-c="exit">✕</button><h3>Retos tipo examen</h3><p>Elige la solución y mira si aguanta. El resultado sale de la simulación.</p>${S.CHALLENGES.map(c => `<button class="ch" data-c="open" data-id="${c.id}"><span>${c.icon}</span><b>${esc(c.title)}</b>${done[c.id] ? '<em>✓ superado</em>' : ''}</button>`).join('')}`; hud();
  }
  function open(id) {
    const def = S.CHALLENGES.find(c => c.id === id); chal = { def, picks: new Set(), phase: 'pick' }; chalSim();
    panel.innerHTML = `<button class="x" data-c="exit">✕</button><h3>${def.icon} ${esc(def.title)}</h3><p>${esc(def.story)}</p><p class="ask3">${esc(def.ask)}</p><div class="goal">Objetivo: ${esc(def.goalText)}</div><div class="picks">${def.options.map((o, i) => `<button data-c="pick" data-i="${i}">${esc(o.label)}</button>`).join('')}</div><button class="btn primary wide" data-c="run">Lanzar prueba</button><div class="res"></div>`;
  }
  function chalSim() {
    sim = S.challengeSim(chal.def, chal.def.options.filter((_, i) => chal.picks.has(i)), G.applyServices, G.emptyGraph); range.value = 0; sig = ''; userCam = false; rebuild(true);
  }
  function run() { chalSim(); chal.phase = 'run'; chal.t = 0; panel.querySelector('.res').innerHTML = '<div class="bar"><i></i></div><p class="st">Tráfico normal…</p>'; panel.classList.add('running'); }
  function chalTick(dt) {
    chal.t += dt; const T = 26, r = panel.querySelector('.res');
    if (chal.t > 3 && !chal.fired) { chal.fired = true; chal.def.event(sim); range.value = Math.log(sim.mult) / Math.log(100) * 100; r.querySelector('.st').textContent = '¡Empieza la prueba! Dejando que el sistema reaccione…'; }
    r.querySelector('i').style.width = Math.min(100, chal.t / T * 100) + '%';
    if (chal.t < T) return;
    const win = chal.def.goal(sim), n = chal.picks.size; chal.phase = 'pick'; chal.fired = false; panel.classList.remove('running');
    if (win) { done[chal.def.id] = 1; try { localStorage.setItem('nimbo.retos', JSON.stringify(done)); } catch { /* sin almacenamiento */ } for (const id in B) burst(B[id][0].g.position, 8, new THREE.Color('#34D399')); }
    r.innerHTML = `<div class="verdict ${win ? 'win' : 'lose'}"><b>${win ? (n > 1 ? 'Superado, pero has añadido de más' : '¡Superado!') : 'No aguanta'}</b><span>Éxito ${(sim.success * 100).toFixed(1).replace('.', ',')} % · ${fmt(sim.latency)} ms · ~${fmt(sim.cost)} $/mes</span></div>${win ? `<p>${esc(chal.def.why)}</p>${n > 1 ? '<p>Con una sola opción basta y cuesta menos: prueba a encontrarla.</p>' : ''}<button class="btn wide" data-c="menu">Otro reto</button>` : `<p>${esc((sim.findings[0] || {}).text || 'No se ha alcanzado el objetivo.')} Cambia tu elección y vuelve a probar.</p>`}`;
    panel.scrollTop = 1e4;
  }
  function leave() { chal = null; panel.classList.add('hidden'); panel.classList.remove('running'); box.classList.remove('in-chal'); sim = free.sim; range.value = Math.log(sim.mult) / Math.log(100) * 100; sig = ''; userCam = false; diagSig = ''; const l = latest; if (l) setGraph(l.g, l.s); else rebuild(true); }
  panel.onclick = e => {
    const b = e.target.closest('[data-c]'); if (!b) return; const c = b.dataset.c;
    if (c === 'exit') return leave(); if (chal.phase === 'run') return;
    if (c === 'open') open(b.dataset.id); if (c === 'menu') { sim = free.sim; menu(); rebuild(true); }
    if (c === 'pick') { const i = +b.dataset.i; chal.picks.has(i) ? chal.picks.delete(i) : chal.picks.add(i); b.classList.toggle('on'); panel.querySelector('.res').innerHTML = ''; chalSim(); }
    if (c === 'run') run();
  };

  // ───────── API pública
  let latest = null;
  function rebuild(force) {
    sim.setGraph(sim.graph, sim.scale);
    const s = sim.scale + sim.nodes.map(n => n.id + sim.az(n)).join() + sim.graph.edges.map(e => e.from + e.to).join();
    if (s !== sig || force) { sig = s; build(); } diagSig = ''; popSig = ''; hud();
  }
  function setGraph(g, s) {
    latest = { g, s }; if (chal) return;
    if (!sim) sim = new S.Sim(g, s); else sim.setGraph(g, s);
    rebuild(false);
  }
  function newSession(g, s) { if (chal) { chal = null; panel.classList.add('hidden'); box.classList.remove('in-chal'); } sim = null; known = new Set(); sig = ''; userCam = false; range.value = 0; select(null); setGraph(g, s); }
  function resize() { const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); if (!userCam) frame(); }
  new ResizeObserver(resize).observe(box);
  function show() { if (running) return; running = true; resize(); last = performance.now(); raf = requestAnimationFrame(tick); }
  function hide() { running = false; cancelAnimationFrame(raf); }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); } else if (running) { last = performance.now(); raf = requestAnimationFrame(tick); } });
  const debug = { get sim() { return sim; }, get chal() { return chal; }, packets: P, B: () => B, advance(sec) { for (let t = 0; t < sec; t += 0.05) advance(0.05, performance.now() / 1000 + t); ctl.update(); hud(); draw(); }, screen(id) { V.copy(B[id][0].g.position).setY(2).project(cam); const r = canvas.getBoundingClientRect(); return [r.left + (V.x + 1) * r.width / 2, r.top + (1 - V.y) * r.height / 2]; } };
  return { setGraph, newSession, show, hide, debug };
}
