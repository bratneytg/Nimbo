/* Nimbo · Animación del análisis. Pinta lo que el motor está mirando de verdad:
 * palabras detectadas, patrones comparados, servicios candidatos y el tipo de problema. */
window.NimboStage = function (el, KB) {
  'use strict';
  const cv = el.querySelector('canvas'), x = cv.getContext('2d'), capB = el.querySelector('b'), capS = el.querySelector('span');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const OR = '#FF9900', AI = '#A78BFA', TAU = Math.PI * 2;
  const ease = t => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3), seg = (t, a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));
  let W = 0, H = 0, job = null, raf = 0, hideT = 0;

  // ── Escenas por tipo de problema (radio ~1, centradas en 0,0)
  const disk = (y, w, c) => { x.fillStyle = c; x.beginPath(); x.ellipse(0, y, w, w * .3, 0, 0, TAU); x.fill(); };
  const rr = (a, b, w, h, r) => { x.beginPath(); x.roundRect(a, b, w, h, r); };
  const SCENES = {
    spike(t) { x.lineWidth = .09; x.strokeStyle = '#F87171'; x.beginPath(); for (let i = 0; i <= 40; i++) { const u = i / 40, p = (u - ((t * .5) % 1.4 - .2)) * 9; x.lineTo(-.9 + u * 1.8, .5 - Math.exp(-p * p) * 1.2 - Math.sin(u * 20 + t * 6) * .04); } x.stroke(); x.strokeStyle = 'rgba(148,163,184,.6)'; x.lineWidth = .03; x.setLineDash([.08, .08]); x.beginPath(); x.moveTo(-.9, -.1); x.lineTo(.9, -.1); x.stroke(); x.setLineDash([]); },
    db(t) { for (let i = 2; i >= 0; i--) { x.fillStyle = '#0E8F68'; x.fillRect(-.6, -.55 + i * .42, 1.2, .34); disk(-.21 + i * .42, .6, '#0E8F68'); disk(-.55 + i * .42, .6, (t * 1.2 | 0) % 3 === i ? '#6EE7B7' : '#10B981'); } for (let i = 0; i < 5; i++) { x.fillStyle = OR; x.beginPath(); x.arc(-1.35 + i * .15 + Math.min(.12, (t * .15 + i * .02) % .16), -.05, .055, 0, TAU); x.fill(); } },
    shield(t) { x.fillStyle = '#3B82F6'; x.beginPath(); x.moveTo(0, -.8); x.lineTo(.62, -.52); x.quadraticCurveTo(.62, .45, 0, .85); x.quadraticCurveTo(-.62, .45, -.62, -.52); x.fill(); for (let i = 0; i < 7; i++) { const u = (t * .8 + i / 7) % 1, a = i * 2.4, d = u < .7 ? 1.6 - u * 1.2 : .76 + (u - .7) * 2; x.fillStyle = u < .7 ? '#F87171' : 'rgba(248,113,113,.35)'; x.beginPath(); x.arc(Math.cos(a) * d, Math.sin(a) * d, .07, 0, TAU); x.fill(); } },
    globe(t) { x.strokeStyle = '#8B5CF6'; x.lineWidth = .05; x.beginPath(); x.arc(0, 0, .72, 0, TAU); x.stroke(); for (let i = 0; i < 3; i++) { x.beginPath(); x.ellipse(0, 0, .72 * Math.abs(Math.cos(t * .7 + i * 1.05)), .72, 0, 0, TAU); x.stroke(); } x.beginPath(); x.ellipse(0, 0, .72, .2, 0, 0, TAU); x.stroke(); const u = t * .5 % 1; x.fillStyle = OR; x.beginPath(); x.arc(-.95 + u * 1.9, -.25 - Math.sin(u * Math.PI) * .75, .09, 0, TAU); x.fill(); },
    queue(t) { for (let i = 0; i < 5; i++) { const p = -1 + ((i * .42 + t * .35) % 2.1); x.globalAlpha = Math.min(1, (1.1 - Math.abs(p)) * 4) > 0 ? Math.min(1, (1.1 - Math.abs(p)) * 4) : 0; x.fillStyle = i % 2 ? '#EC4899' : '#F9A8D4'; rr(p - .15, -.15, .3, .3, .05); x.fill(); } x.globalAlpha = 1; x.strokeStyle = '#94A3B8'; x.lineWidth = .05; x.setLineDash([.1, .06]); x.lineDashOffset = -t * .35; x.beginPath(); x.moveTo(-1.1, .24); x.lineTo(1.1, .24); x.stroke(); x.setLineDash([]); },
    zones(t) { const off = t % 3 > 1.5; for (const s of [-1, 1]) { const dead = s < 0 && off; x.fillStyle = dead ? '#3B1520' : '#1D4ED8'; rr(s * .5 - .4, -.6, .8, 1.2, .1); x.fill(); for (let i = 0; i < 3; i++) { x.fillStyle = dead ? '#7F1D1D' : '#6EE7B7'; rr(s * .5 - .26, -.42 + i * .33, .52, .18, .04); x.fill(); } } },
    lock(t) { x.strokeStyle = '#FBBF24'; x.lineWidth = .13; x.beginPath(); x.arc(0, -.2 - .1 * Math.max(0, Math.sin(t * 2)), .33, Math.PI, 0); x.stroke(); x.fillStyle = '#FBBF24'; rr(-.52, -.17, 1.04, .85, .13); x.fill(); x.fillStyle = '#1A1408'; x.beginPath(); x.arc(0, .2, .12, 0, TAU); x.fill(); x.fillRect(-.05, .2, .1, .25); },
    cost(t) { for (let i = 0; i < 5; i++) { const y = .6 - i * .25, f = Math.min(1, Math.max(0, (t * 1.6 % 7) - i)); if (f > 0) { x.globalAlpha = f; disk(y + .08 - (1 - f), .5, '#B45309'); disk(y - (1 - f), .5, '#FBBF24'); } } x.globalAlpha = 1; },
    search(t) { for (let i = 0; i < 4; i++) { x.fillStyle = 'rgba(148,163,184,.5)'; rr(-.8, -.6 + i * .33, 1.1 + (i % 2) * .3, .13, .05); x.fill(); } const a = Math.sin(t * 1.4) * .45, b = Math.cos(t * 1.9) * .3; x.strokeStyle = OR; x.lineWidth = .09; x.beginPath(); x.arc(a, b, .32, 0, TAU); x.moveTo(a + .23, b + .23); x.lineTo(a + .55, b + .55); x.stroke(); },
    chart(t) { for (let i = 0; i < 5; i++) { const h = .35 + .5 * Math.abs(Math.sin(t * 1.3 + i * .9)); x.fillStyle = ['#3B82F6', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6'][i]; rr(-.85 + i * .36, .65 - h * 1.4, .25, h * 1.4, .05); x.fill(); } },
    ai(t) { const p = []; for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) p.push([(c - 1) * .75, (r - 1) * .5, c]); x.lineWidth = .025; for (const a of p) for (const b of p) if (b[2] === a[2] + 1) { x.strokeStyle = `rgba(167,139,250,${.2 + .6 * Math.max(0, Math.sin(t * 4 - a[2] * 1.5 + a[1] * 3 + b[1]))})`; x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); } for (const a of p) { x.fillStyle = '#C4B5FD'; x.beginPath(); x.arc(a[0], a[1], .11, 0, TAU); x.fill(); } },
    file(t) { for (let i = 0; i < 3; i++) { const u = (t * .5 + i / 3) % 1; x.globalAlpha = 1 - u; x.fillStyle = '#93C5FD'; rr(-.6 + i * .42, -1 + u * 1.1, .34, .4, .05); x.fill(); } x.globalAlpha = 1; x.fillStyle = '#10B981'; x.beginPath(); x.moveTo(-.75, .05); x.lineTo(.75, .05); x.lineTo(.55, .8); x.lineTo(-.55, .8); x.fill(); },
    pulse(t) { for (let i = 0; i < 3; i++) { const u = (t * .6 + i / 3) % 1; x.strokeStyle = `rgba(255,153,0,${1 - u})`; x.lineWidth = .06; x.beginPath(); x.arc(0, 0, .2 + u * .8, 0, TAU); x.stroke(); } x.fillStyle = OR; x.beginPath(); x.arc(0, 0, .2, 0, TAU); x.fill(); },
    gears(t) { for (const [a, b, r, d] of [[-.3, .1, .5, 1], [.5, -.35, .32, -1.55]]) { x.save(); x.translate(a, b); x.rotate(t * d); x.fillStyle = d > 0 ? '#F59E0B' : '#FCD34D'; for (let i = 0; i < 8; i++) { x.rotate(TAU / 8); x.fillRect(-.07, -r - .11, .14, .2); } x.beginPath(); x.arc(0, 0, r, 0, TAU); x.fill(); x.fillStyle = '#131A2E'; x.beginPath(); x.arc(0, 0, r * .4, 0, TAU); x.fill(); x.restore(); } }
  };
  const THEME = { scale: 'spike', slowdb: 'db', relational: 'db', nosql: 'db', files: 'file', latency: 'globe', auth: 'lock', decouple: 'queue', workflow: 'gears', realtime: 'pulse', streaming: 'queue', monitor: 'chart', attacks: 'shield', secrets: 'lock', containers: 'gears', serverless: 'gears', cron: 'gears', search: 'search', analytics: 'chart', ai: 'ai', email: 'pulse', ha: 'zones', cost: 'cost', hybrid: 'zones', migration: 'file', cicd: 'gears', video: 'pulse', iot: 'pulse', dns: 'globe', access: 'lock' };

  function size() { const r = el.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2); if (!r.width) return false; if (W !== r.width || H !== r.height || cv.width !== Math.round(r.width * d)) { W = r.width; H = r.height; cv.width = Math.round(W * d); cv.height = Math.round(H * d); } x.setTransform(d, 0, 0, d, 0, 0); return true; }
  const caption = (a, b) => { capB.textContent = a; capS.textContent = b || ''; };

  function begin(j) { clearTimeout(hideT); job = j; j.t0 = performance.now(); el.classList.add('on'); el.classList.toggle('ia', j.kind === 'ai'); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); }
  function end(ms) { clearTimeout(hideT); hideT = setTimeout(() => { el.classList.remove('on'); hideT = setTimeout(() => { job = null; cancelAnimationFrame(raf); }, 450); }, ms); }

  function rules(m) {
    if (wait) { clearTimeout(wait.id); const w = wait; w.id = setTimeout(() => { wait = null; startAI({ phrases: 1 }); w.q.forEach(f => f()); }, 3000); }
    if (job && job.kind === 'ai' && !job.closed) return; // la IA ya ocupa el escenario
    const norm = KB.normalize(m.text), words = m.text.split(/\s+/).slice(0, 26); let pos = 0;
    const items = words.map((w, i) => { const n = KB.normalize(w).replace(/[^a-z0-9ñ]/g, ''), at = norm.indexOf(n, pos); if (at >= 0) pos = at; return { w, i, hit: n.length > 2 && m.hits.some(h => { const s = norm.indexOf(h.word); return at >= s && at < s + h.word.length; }) }; });
    const n = m.found.length;
    begin({ kind: 'rules', words: items, hits: new Set(m.hits.map(h => h.problem)), patterns: m.patterns, cand: m.candidates, theme: n ? THEME[(m.found[0].problem || '').replace('mention:', '')] || 'gears' : null, n });
    caption(`Comparando con ${m.patterns.length} patrones…`, '');
    const j = job;
    setTimeout(() => { if (job === j) caption(n ? (n > 1 ? n + ' hallazgos: ' : '') + m.found.map(f => f.title).slice(0, 2).join(' · ') : m.hits.length ? 'Esto ya lo teníamos en cuenta' : 'Sin problema nuevo en esta frase', n ? `${m.candidates.length} servicio${m.candidates.length === 1 ? '' : 's'} candidato${m.candidates.length === 1 ? '' : 's'}` : ''); }, 900);
    end(n ? 4200 : 1700);
  }
  // Si aún se está mostrando el hallazgo de las reglas, la IA espera su turno (el análisis no se retrasa, solo su dibujo)
  let wait = null;
  function think(m) {
    const left = job && job.kind === 'rules' && job.n ? 3000 - (performance.now() - job.t0) : 0;
    if (wait) clearTimeout(wait.id); wait = null;
    if (left <= 0) return startAI(m);
    clearTimeout(hideT);
    const w = wait = { q: [] }; w.id = setTimeout(() => { wait = null; startAI(m); w.q.forEach(f => f()); }, left);
  }
  function startAI(m) { begin({ kind: 'ai', cand: [], own: m.services || [], patterns: [], phrases: m.phrases }); caption(`Claude lee ${m.phrases} frase${m.phrases === 1 ? '' : 's'}`, m.services && m.services.length ? `y ${m.services.length} servicio${m.services.length === 1 ? '' : 's'} del esquema` : 'buscando el problema de fondo'); }
  function progress(m) {
    if (wait) return void wait.q.push(() => progress(m));
    if (!job || job.kind !== 'ai') return;
    for (const s of m.services || []) if (!job.cand.some(c => c.service === s)) job.cand.push({ service: s, at: performance.now() });
    if (m.titles && m.titles[0]) caption(m.titles[0], 'valorando opciones…');
  }
  function done(m) {
    if (wait) return void wait.q.push(() => done(m));
    if (!job || job.kind !== 'ai') return; job.closed = performance.now();
    if (m.state === 'error') { caption('El análisis no se ha completado', ''); return end(1800); }
    caption(m.found ? `${m.found} problemática${m.found > 1 ? 's' : ''} nueva${m.found > 1 ? 's' : ''}` : 'Nada nuevo que añadir', 'Análisis de Claude terminado'); end(m.found ? 2600 : 1600);
  }

  function bubble(id, px, py, r, a, best) {
    const s = KB.byId[id]; if (!s || a <= 0) return; const c = KB.catById[s.cat].color;
    x.globalAlpha = a; if (best) { x.shadowColor = c; x.shadowBlur = 16; } x.fillStyle = c; rr(px - r, py - r, r * 2, r * 2, r * .45); x.fill(); x.shadowBlur = 0;
    x.fillStyle = '#fff'; x.font = `800 ${s.abbr.length > 3 ? r * .5 : r * .68}px Inter, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(s.abbr, px, py + 1);
    if (best && r > 13) { x.fillStyle = '#34D399'; x.font = `${r * .8}px sans-serif`; x.fillText('★', px + r, py - r); } x.globalAlpha = 1;
  }

  function loop(now) { if (!job) return; raf = requestAnimationFrame(loop); if (size()) paint((now - job.t0) / 1000, now); }
  function paint(t, now) {
    const j = job; x.clearRect(0, 0, W, H); if (calm) t = Math.max(t, 2);
    const cH = H - 46, cx = W / 2, cy = cH / 2 + 4, R = Math.min(cH * .36, W * .17), ai = j.kind === 'ai', main = ai ? AI : OR;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, R * 2.4); g.addColorStop(0, ai ? 'rgba(167,139,250,.3)' : 'rgba(255,153,0,.22)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, W, H);

    // Anillo: un punto por patrón comparado; se encienden los que han coincidido
    const n = ai ? 48 : j.patterns.length, sweep = ai ? t * 2.2 : ease(seg(t, .15, 1.05)) * TAU;
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU - Math.PI / 2, on = !ai && j.hits.has(j.patterns[i]) && sweep >= i / n * TAU;
      const near = Math.max(0, 1 - Math.abs(((sweep - i / n * TAU + Math.PI) % TAU + TAU) % TAU - Math.PI) * 1.6), rr2 = R * (1.18 + (on ? .06 * Math.sin(t * 7) : 0));
      x.fillStyle = on ? main : `rgba(148,163,184,${.25 + near * .75})`; x.beginPath(); x.arc(cx + Math.cos(a) * rr2, cy + Math.sin(a) * rr2, on ? 4.5 : 2 + near * 1.6, 0, TAU); x.fill();
    }
    if (ai || t < 1.1) { x.strokeStyle = main; x.globalAlpha = .6; x.lineWidth = 2; x.beginPath(); x.arc(cx, cy, R * 1.18, sweep - Math.PI / 2 - .6, sweep - Math.PI / 2); x.stroke(); x.globalAlpha = 1; }

    // Centro: red neuronal (IA) o la escena del problema detectado
    const sc = ai ? 'ai' : j.theme && t > .8 ? j.theme : null;
    if (sc) { const k = ai ? 1 : ease(seg(t, .8, 1.3)); x.save(); x.translate(cx, cy); x.scale(R * .72 * k, R * .72 * k); SCENES[sc](t); x.restore(); }
    else { x.fillStyle = main; x.globalAlpha = .5 + .3 * Math.sin(t * 8); x.beginPath(); x.arc(cx, cy, R * .16, 0, TAU); x.fill(); x.globalAlpha = 1; }

    // Izquierda: las palabras entran al núcleo; las que importan se iluminan
    const left = cx - R * 1.4;
    if (!ai) {
      const fs = Math.max(10, Math.min(15, W / 42)), rowsN = 6; x.textBaseline = 'middle'; x.textAlign = 'left';
      let row = 0, px = 10; x.font = `600 ${fs}px Inter, sans-serif`;
      for (const w of j.words) {
        const ww = x.measureText(w.w).width; if (px + ww > left - 6) { row++; px = 10; } const X = px, Y = cy + (row - (rowsN - 1) / 2) * (fs + 9); px += ww + 6;
        if (row >= rowsN) break;
        const p = ease(seg(t, .35 + w.i * .025, 1.15 + w.i * .025)), inn = Math.min(1, t * 5 - w.i * .08); if (inn <= 0) continue;
        if (w.hit) { const f = seg(t, .35, .7); x.globalAlpha = inn; x.fillStyle = `rgba(255,153,0,${.28 * f})`; rr(X - 4, Y - fs * .75, ww + 8, fs * 1.5, 5); x.fill(); x.fillStyle = f > .5 ? '#FFD08A' : '#E8EDF7'; x.fillText(w.w, X, Y); x.strokeStyle = OR; x.lineWidth = 1.4; x.globalAlpha = .55 * f; x.setLineDash([4, 5]); x.lineDashOffset = -t * 40; x.beginPath(); x.moveTo(X + ww + 4, Y); x.quadraticCurveTo(left, Y, cx - R * 1.1, cy); x.stroke(); x.setLineDash([]); }
        else { x.globalAlpha = Math.max(0, inn * (1 - p)); x.fillStyle = '#94A3B8'; x.fillText(w.w, X + (cx - X) * p * .5, Y + (cy - Y) * p); }
        x.globalAlpha = 1;
      }
    } else {
      const own = j.own.slice(0, 8);
      for (let i = 0; i < 16; i++) { const u = (t * .55 + i / 16) % 1, y = Math.sin(i * 5.1) * R * 1.2; x.fillStyle = `rgba(196,181,253,${Math.sin(u * Math.PI) * .8})`; rr(12 + (cx - R * 1.2 - 12) * u, cy + y * (1 - u), 14 + i % 4 * 7, 4, 2); x.fill(); }
      own.forEach((id, i) => { const a = Math.PI + (i - (own.length - 1) / 2) * .36; bubble(id, cx + Math.cos(a) * R * 1.95, cy - Math.sin(a) * R * 1.35, Math.max(9, R * .17), .75); });
    }

    // Derecha: servicios candidatos; el recomendado destaca
    const c = j.cand.slice(0, 9), right = cx + R * 1.5, rw = W - right - 12, perRow = c.length > 4 ? 3 : c.length > 2 ? 2 : 1, rowsC = Math.ceil(c.length / perRow), br = Math.max(9, Math.min(26, rw / perRow / 2.7, cH / rowsC / 2.7));
    c.forEach((s, i) => {
      const r = Math.floor(i / perRow), k = i % perRow, X = right + rw * (k + .5) / perRow, Y = cy + (r - (rowsC - 1) / 2) * br * 2.5;
      const p = ai ? ease((now - s.at) / 600) : ease(seg(t, 1.05 + i * .1, 1.6 + i * .1)); if (p <= 0) return;
      const px = cx + (X - cx) * p, py = cy + (Y - cy) * p - Math.sin(p * Math.PI) * 24;
      x.strokeStyle = main; x.globalAlpha = .28 * p; x.lineWidth = 1.2; x.beginPath(); x.moveTo(cx + R * 1.1, cy); x.quadraticCurveTo(right, py, px - br, py); x.stroke(); x.globalAlpha = 1;
      const best = !ai && s.best && t > 1.9; bubble(s.service, px, py, br * (best ? 1.12 + .05 * Math.sin(t * 5) : ai ? 1 : t > 1.9 ? .86 : 1), p * (best || ai || t < 1.9 ? 1 : .55), best);
    });
  }
  return { rules, think, progress, done, debug: { scenes: Object.keys(SCENES), THEME, still(t) { cancelAnimationFrame(raf); clearTimeout(hideT); if (size()) paint(t, performance.now() + 5000); } } };
};
