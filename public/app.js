/* Nimbo · cliente web (también se usa dentro de la app Android) */
(() => {
  'use strict';
  const KB = window.NimboKB, G = window.NimboGraph;
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const BASE = location.pathname.replace(/[^/]*$/, '');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isTouch = matchMedia('(hover: none)').matches;
  const isNarrow = () => matchMedia('(max-width: 980px)').matches;

  const st = {
    token: localStorage.getItem('nimbo.token') || '', session: null, ws: null, aiAvail: false, aiState: 'idle',
    view: 'graph', fresh: [], selected: null, ghost: null, listening: false, vp: { x: 0, y: 0, k: 1 }, userMoved: false, lastLineId: null
  };

  // ───────── API / conexión
  const api = (p, opt = {}) => fetch(BASE + 'api/' + p, { ...opt, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + st.token, ...(opt.headers || {}) } });
  function send(msg) { if (st.ws && st.ws.readyState === 1) st.ws.send(JSON.stringify(msg)); }

  function connect(sessionId) {
    if (st.ws) { st.ws.onclose = null; st.ws.close(); }
    const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + BASE);
    st.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: 'join', sessionId, token: st.token }));
    ws.onmessage = ev => onMessage(JSON.parse(ev.data));
    ws.onclose = () => setTimeout(() => connect(st.session ? st.session.id : sessionId), 1500);
  }

  function onMessage(m) {
    const s = st.session;
    switch (m.type) {
      case 'error': if (m.code === 401) showLogin(); break;
      case 'state':
        if (!st.session || st.session.id !== m.session.id) st.cityNew = true; // al reconectar se conserva la simulación
        st.session = m.session; st.aiAvail = m.ai;
        localStorage.setItem('nimbo.session', m.session.id);
        if (location.hash.slice(1) !== m.session.id) history.replaceState(null, '', '#' + m.session.id);
        st.userMoved = false; lastTotal = null; renderCardsFull(); renderAll(); break;
      case 'transcript': s.transcript.push(m.entry); addLine(m.entry); break;
      case 'interim': if (!st.listening) showLive(m.text); break;
      case 'suggestion':
        s.suggestions.push(m.suggestion); renderCards();
        markLastLine(m.suggestion.quote);
        toast((m.suggestion.source === 'ia' ? '✦ ' : '⚡ ') + m.suggestion.title, m.suggestion.source);
        if (navigator.vibrate) navigator.vibrate(25);
        break;
      case 'suggestionUpdate': {
        const i = s.suggestions.findIndex(x => x.id === m.suggestion.id);
        if (i >= 0) s.suggestions[i] = m.suggestion; renderCards(); break;
      }
      case 'graph':
        s.graph = m.graph; st.fresh = m.fresh || []; st.ghost = null; renderGraph(); refreshDeltas(); renderLogic();
        clearTimeout(st.freshT); st.freshT = setTimeout(() => { st.fresh = []; }, 2600);
        break;
      case 'logical': s.logical = m.logical; renderLogic(); break;
      case 'analysis': stage.rules(m); break;
      case 'aiProgress': stage.progress(m); break;
      case 'renamed': s.name = m.name; $('#sessionName').textContent = m.name; break;
      case 'settings': s.settings = m.settings; renderAI(); renderCost(); syncCity(); renderCardsFull(); renderLogic(); break;
      case 'ai':
        st.aiState = m.state; if (m.usage) s.usage = m.usage;
        if (m.state === 'thinking') stage.think(m); else stage.done(m);
        if (m.state === 'error') toast('IA: ' + m.message, 'ia');
        renderAI(); break;
    }
  }

  // ───────── Animación del análisis y ciudad 3D
  const stage = window.NimboStage($('#stage'), KB);
  function placeStage() { const talk = isNarrow() && $('.layout').dataset.tab === 'talk'; const host = $(talk ? '#pTranscript' : '#pBoard'); if ($('#stage').parentNode !== host) host.appendChild($('#stage')); $('#stage').classList.toggle('corner', st.view !== 'graph' || (!!st.session && st.session.graph.nodes.length > 1)); }
  let city = null, cityLoading = false;
  async function openCity() {
    if (city) { city.show(); return syncCity(); }
    if (cityLoading) return; cityLoading = true;
    $('#city').innerHTML = '<div class="empty"><div class="empty-ico">🏙️</div><p>Construyendo la ciudad…</p></div>';
    try {
      const { createCity } = await import('./sim3d.js');
      city = createCity($('#city'), { toast, addService: id => send({ type: 'addService', service: id }) });
      window.nimboCity = city; st.cityNew = true; syncCity(); if (st.view === 'city') city.show();
    } catch (e) {
      console.error(e); $('#city').innerHTML = '<div class="empty"><div class="empty-ico">🧩</div><p>Este dispositivo no puede mostrar gráficos 3D (WebGL). Usa la vista «Gráfico».</p></div>';
    } finally { cityLoading = false; }
  }
  function syncCity() {
    placeStage(); if (!city || !st.session) return;
    const sc = st.session.settings.scale || 's';
    if (st.cityNew) { st.cityNew = false; city.newSession(st.session.graph, sc); } else city.setGraph(st.session.graph, sc);
  }

  // ───────── Render general
  function renderAll() {
    $('#sessionName').textContent = st.session.name;
    $('#feed').querySelectorAll('.line').forEach(n => n.remove());
    st.session.transcript.forEach(addLine);
    renderCards(); renderGraph(); renderLogic(); renderAI();
  }

  function renderAI() {
    const p = $('#aiPill'), on = st.aiAvail && st.session && st.session.settings.ai;
    p.className = 'pill ai' + (on ? ' on' : '') + (on && st.aiState === 'thinking' ? ' thinking' : '') + (st.aiState === 'error' ? ' error' : '');
    const u = st.session && st.session.usage;
    $('#aiText').textContent = !st.aiAvail ? 'Solo reglas' : on ? (st.aiState === 'thinking' ? 'IA pensando…' : 'IA activa') : 'IA en pausa';
    p.title = st.aiAvail ? `Claude · ${u ? u.aiCalls + ' análisis, ' + (u.inputTokens + u.outputTokens) + ' tokens' : ''} · clic para pausar/activar` : 'Añade ANTHROPIC_API_KEY en el servidor para activar la IA';
    $('#analyzeBtn').classList.toggle('hidden', !st.aiAvail);
  }

  // ───────── Conversación
  const aliasRe = new RegExp('\\b(' + KB.SERVICES.flatMap(s => s.aliases).map(a => a.replace(/\\b/g, '')).join('|') + ')\\b', 'gi');
  function addLine(e) {
    $('#feedEmpty').classList.add('hidden');
    const el = document.createElement('div');
    el.className = 'line'; el.dataset.id = e.id;
    const t = new Date(e.at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    el.innerHTML = `<time>${t}</time>` + esc(e.text).replace(aliasRe, '<mark>$1</mark>');
    const feed = $('#feed'); feed.appendChild(el); feed.scrollTop = feed.scrollHeight;
    st.lastLineId = e.id;
    const words = st.session.transcript.reduce((a, x) => a + x.text.split(/\s+/).length, 0);
    $('#wordCount').textContent = words + ' palabras';
  }
  function markLastLine() { const el = $(`.line[data-id="${st.lastLineId}"]`); if (el) el.classList.add('hit'); }

  // ───────── Sugerencias
  function chip(id) {
    const s = KB.byId[typeof id === 'string' ? id : id.service]; if (!s) return '';
    const c = KB.catById[s.cat];
    return `<span class="chip" style="background:${c.color}">${esc(typeof id === 'object' && id.label ? id.label : s.name)}</span>`;
  }
  function refreshDeltas() {
    for (const el of $$('#cards .sug')) {
      const sg = st.session.suggestions.find(x => x.id === el.dataset.id); if (!sg) continue;
      el.querySelectorAll('.opt').forEach(b => { const o = sg.options.find(x => x.id === b.dataset.o); const dc = b.querySelector('.dc'); if (o && dc) dc.outerHTML = costDeltaHTML(o); });
    }
  }
  function renderCardsFull() { $$('#cards .sug').forEach(el => el.remove()); renderCards(); }
  function renderCards() {
    // Solo problemáticas pendientes: al decidir (o descartar) desaparecen, para no tener dos soluciones a lo mismo
    const list = st.session.suggestions.filter(x => x.status === 'open').sort((a, b) => b.at - a.at);
    const open = list.length;
    const solved = st.session.suggestions.filter(x => x.status === 'applied').length;
    $('#solved').innerHTML = solved ? `✓ ${solved} problemática${solved > 1 ? 's' : ''} resuelta${solved > 1 ? 's' : ''} · <a href="#" id="seeLogic">ver decisiones</a>` : '';
    $('#openCount').textContent = open;
    $('#tabBadge').textContent = open; $('#tabBadge').classList.toggle('hidden', !open);
    if (!list.length) {
      $('#cards').innerHTML = solved ? '<div class="empty"><div class="empty-ico">✅</div><p>Todo decidido. Sigue hablando y aparecerán nuevas problemáticas.</p></div>' : '<div class="empty"><div class="empty-ico">💡</div><p>Aquí aparecerán las problemáticas detectadas con los servicios recomendados.</p></div>';
      return;
    }
    const box = $('#cards'); box.querySelector('.empty') && box.querySelector('.empty').remove();
    const keep = new Set();
    let prev = null;
    for (const s of list) {
      keep.add(s.id);
      const html = cardHTML(s), sig = s.options.length + '|' + s.options.map(o => o.id).join(',');
      let el = box.querySelector(`.sug[data-id="${s.id}"]`);
      if (!el || el.dataset.sig !== sig) {
        const t = document.createElement('template'); t.innerHTML = html.trim();
        const fresh = t.content.firstElementChild; fresh.dataset.sig = sig;
        if (!el) { fresh.classList.add('new'); fresh.addEventListener('animationend', () => fresh.classList.remove('new'), { once: true }); }
        if (el) el.replaceWith(fresh); el = fresh;
      }
      const want = prev ? prev.nextElementSibling : box.firstElementChild;
      if (want !== el) (prev ? prev.after(el) : box.prepend(el));
      prev = el;
    }
    box.querySelectorAll('.sug').forEach(el => { if (!keep.has(el.dataset.id) && !el.classList.contains('leaving')) { el.classList.add('leaving'); setTimeout(() => el.remove(), 320); } });
  }
  // Cuánto subiría la factura si se elige esta opción
  function costDeltaHTML(o) {
    const sc = st.session.settings.scale || 's';
    const cur = st.session.graph.nodes;
    const extra = (o.services || []).map(x => (typeof x === 'string' ? x : x.service)).filter(id => !cur.some(n => n.service === id)).map(id => ({ service: id }));
    const d = KB.estimate(cur.concat(extra), sc).total - KB.estimate(cur, sc).total;
    return d > 0 ? `<span class="dc">+${fmt(d)} $/mes</span>` : `<span class="dc zero">${(o.services || []).length ? '+0 $' : ''}</span>`;
  }
  const fmt = n => Math.round(n).toLocaleString('es-ES');

  // ───────── Estimación de la factura
  let lastTotal = null;
  function renderCost() {
    const sc = st.session.settings.scale || 's';
    const est = KB.estimate(st.session.graph.nodes, sc);
    $('#costTotal').textContent = fmt(est.total) + ' $';
    if (lastTotal !== null && est.total !== lastTotal) {
      const d = est.total - lastTotal, el = $('#costDelta');
      el.textContent = (d > 0 ? '+' : '−') + fmt(Math.abs(d)) + ' $';
      el.className = 'delta show ' + (d > 0 ? 'up' : 'down');
      $('#costPill').classList.remove('bump'); void $('#costPill').offsetWidth; $('#costPill').classList.add('bump');
      setTimeout(() => { el.className = 'delta'; }, 1700);
    }
    lastTotal = est.total;
    $('#costPop').innerHTML = `
      <div class="scales">${KB.SCALES.map(x => `<button data-scale="${x.id}" class="${x.id === sc ? 'on' : ''}">${x.name}</button>`).join('')}</div>
      <div class="sdesc">${esc(est.scale.desc)}</div>
      ${est.items.length ? est.items.map(x => `<div class="cost-row ${x.implicit ? 'imp' : ''}"><span>${esc(x.name)}<small>${esc(x.note || '')}</small></span><b>${x.cost ? '~' + fmt(x.cost) + ' $' : 'gratis'}</b></div>`).join('') : '<div class="muted">Aún no hay servicios en el esquema.</div>'}
      <div class="cost-tot"><span>Total aproximado</span><span>~${fmt(est.total)} $/mes</span></div>
      <div class="cost-note">Precios de lista aproximados en Frankfurt (eu‑central‑1), sin capa gratuita ni descuentos. Úsalo para comparar opciones; para un presupuesto cerrado, AWS Pricing Calculator.</div>`;
    return est;
  }
  $('#costPill').onclick = e => { e.stopPropagation(); $('#costPop').classList.toggle('hidden'); };
  $('#costPop').addEventListener('click', e => {
    e.stopPropagation();
    const b = e.target.closest('[data-scale]'); if (b) send({ type: 'setScale', scale: b.dataset.scale });
  });
  document.addEventListener('click', () => $('#costPop').classList.add('hidden'));

  const cardHTML = s => `
      <article class="sug open" data-id="${s.id}">
        <div class="sug-head"><span class="lbl">Problemática</span><span class="src ${s.source}">${s.source === 'ia' ? '✦ IA' : '⚡ Al instante'}</span><button class="x" data-dismiss="${s.id}" title="Descartar esta problemática">✕</button></div>
        <div class="sug-title">${esc(s.title)}</div>
        ${s.statement ? `<div class="stmt">${esc(s.statement)}</div>` : ''}
        ${s.quote ? `<div class="quote">“${esc(s.quote)}”</div>` : ''}
        <div class="opts">${s.options.map(o => {
          const tip = [o.why, ...(o.pros || []).map(p => '+ ' + p), ...(o.cons || []).map(c => '− ' + c)].filter(Boolean).join('\n');
          return `<button class="opt ${o.recommended ? 'rec' : ''}" data-s="${s.id}" data-o="${o.id}" title="${esc(tip)}">
            <div class="ot">${o.recommended ? '<span class="star">★</span>' : ''}<span class="otx">${esc(o.title)}</span>${costDeltaHTML(o)}<span class="add">${o.tip ? 'Anotar' : 'Elegir'}</span></div>
            ${o.why ? `<div class="why">${esc(o.why)}</div>` : ''}
            ${(o.services || []).length ? `<div class="chips">${o.services.map(chip).join('')}</div>` : ''}
          </button>`; }).join('')}</div>
        ${s.ask ? `<div class="ask">❓ ${esc(s.ask)}</div>` : ''}
      </article>`;

  $('#cards').addEventListener('click', e => {
    const d = e.target.closest('[data-dismiss]');
    if (d) return send({ type: 'dismiss', suggestionId: d.dataset.dismiss });
    const o = e.target.closest('.opt'); if (!o) return;
    send({ type: 'select', suggestionId: o.dataset.s, optionId: o.dataset.o });
    const card = o.closest('.sug'); card.classList.add('leaving'); setTimeout(() => card.remove(), 320);
    st.ghost = null;
    if (isNarrow()) toast('✓ Añadido al esquema', 'reglas', () => setTab('board'));
  });
  $('#solved').addEventListener('click', e => {
    if (e.target.id !== 'seeLogic') return; e.preventDefault();
    if (isNarrow()) setTab('board');
    $('#viewSeg [data-view="logic"]').click();
  });
  if (!isTouch) {
    $('#cards').addEventListener('mouseover', e => {
      const o = e.target.closest('.opt'); if (!o) return;
      const s = st.session.suggestions.find(x => x.id === o.dataset.s); const op = s && s.options.find(x => x.id === o.dataset.o);
      if (op && st.ghost !== op) { st.ghost = op; renderGraph(); }
    });
    $('#cards').addEventListener('mouseleave', () => { if (st.ghost) { st.ghost = null; renderGraph(); } });
    $('#cards').addEventListener('mouseout', e => { if (!e.relatedTarget || !e.relatedTarget.closest || !e.relatedTarget.closest('.opt')) { if (st.ghost) { st.ghost = null; renderGraph(); } } });
  }

  // ───────── Esquema gráfico
  function renderGraph() {
    if (!st.session) return;
    renderCost(); syncCity();
    if (st.view !== 'graph') return;
    const c = $('#canvas').getBoundingClientRect();
    st.dir = c.width && c.width / c.height < 0.95 ? 'v' : 'h';
    const r = G.renderSVG(st.session.graph, { fresh: st.fresh, ghost: st.ghost ? st.ghost.services : null, selected: st.selected, dir: st.dir });
    const vp = $('#vp'); vp.innerHTML = r.svg;
    st.dim = { w: r.width, h: r.height };
    $('#canvasHint').style.opacity = st.session.graph.nodes.length > 1 ? 0 : 1;
    if (!st.userMoved) fit(); else applyVP();
  }
  function applyVP() { $('#vp').setAttribute('transform', `translate(${st.vp.x},${st.vp.y}) scale(${st.vp.k})`); }
  function fit() {
    const c = $('#canvas').getBoundingClientRect(); if (!c.width || !st.dim) return;
    const k = Math.min(1.25, (c.width - 24) / st.dim.w, (c.height - 24) / st.dim.h);
    st.vp = { k, x: (c.width - st.dim.w * k) / 2, y: Math.max(8, (c.height - st.dim.h * k) / 2) };
    applyVP();
  }
  $('#fitBtn').onclick = () => { st.userMoved = false; fit(); };
  window.addEventListener('resize', () => {
    const c = $('#canvas').getBoundingClientRect(); const d = c.width / c.height < 0.95 ? 'v' : 'h';
    if (st.session && d !== st.dir) { st.userMoved = false; renderGraph(); } else if (!st.userMoved) fit();
  });

  // pan & zoom (ratón y táctil)
  (() => {
    const cv = $('#canvas'); const pts = new Map(); let last = null, pinch = null, moved = false;
    cv.addEventListener('pointerdown', e => { pts.set(e.pointerId, e); cv.setPointerCapture(e.pointerId); last = { x: e.clientX, y: e.clientY }; moved = false; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), k: st.vp.k }; } });
    cv.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e);
      if (pts.size === 2 && pinch) {
        const [a, b] = [...pts.values()]; const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        const r = cv.getBoundingClientRect(); zoomAt((a.clientX + b.clientX) / 2 - r.left, (a.clientY + b.clientY) / 2 - r.top, (pinch.k * d / pinch.d) / st.vp.k);
      } else if (last) {
        const dx = e.clientX - last.x, dy = e.clientY - last.y;
        if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
        st.vp.x += dx; st.vp.y += dy; last = { x: e.clientX, y: e.clientY }; if (moved) { st.userMoved = true; applyVP(); }
      }
    });
    const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) last = null; };
    cv.addEventListener('pointerup', e => { up(e); if (!moved) nodeClick(e); });
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', e => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.12 : 1 / 1.12); }, { passive: false });
    function zoomAt(cx, cy, f) {
      const k = Math.max(0.25, Math.min(3, st.vp.k * f)); f = k / st.vp.k;
      st.vp.x = cx - (cx - st.vp.x) * f; st.vp.y = cy - (cy - st.vp.y) * f; st.vp.k = k; st.userMoved = true; applyVP();
    }
  })();

  function nodeClick(e) {
    const g = document.elementFromPoint(e.clientX, e.clientY); const n = g && g.closest && g.closest('.node');
    const pop = $('#nodePop');
    if (!n || n.classList.contains('ghost')) { pop.classList.add('hidden'); if (st.selected) { st.selected = null; renderGraph(); } return; }
    const node = st.session.graph.nodes.find(x => x.id === n.dataset.id); if (!node) return;
    const s = KB.byId[node.service] || KB.byId.custom;
    st.selected = node.id; renderGraph();
    const sug = st.session.suggestions.find(x => x.id === node.problem);
    pop.innerHTML = `<h4>${esc(node.label || s.name)}</h4><p>${esc(node.note || s.desc)}</p>
      <p style="margin-top:-4px"><small>${node.origin === 'existente' ? 'Componente existente' : sug ? 'Por: ' + esc(sug.title) : node.origin === 'manual' ? 'Añadido a mano' : node.origin === 'base' ? 'Punto de entrada' : ''} ${s.cost ? '· Coste ' + s.cost : ''}</small></p>
      <div class="row">${node.id !== 'users' ? `<button class="btn" data-rm="${esc(node.id)}">Quitar</button>` : ''}<a class="btn ghost" target="_blank" rel="noopener" href="https://www.google.com/search?q=${encodeURIComponent('AWS ' + s.name + ' documentation')}">Docs ↗</a></div>`;
    const r = $('#canvas').getBoundingClientRect();
    pop.style.left = Math.min(r.width - 270, Math.max(8, e.clientX - r.left - 130)) + 'px';
    pop.style.top = Math.min(r.height - 150, e.clientY - r.top + 18) + 'px';
    pop.classList.remove('hidden');
  }
  $('#nodePop').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) { send({ type: 'removeNode', nodeId: b.dataset.rm }); $('#nodePop').classList.add('hidden'); st.selected = null; } });

  // ───────── Esquema lógico
  function renderLogic() {
    const L = st.session.logical;
    const li = (a, cls, empty) => a.length ? `<ul>${a.map(x => `<li class="${cls}">${typeof x === 'string' ? esc(x) : esc(x.text) + (x.tip ? `<small>${esc(x.tip)}</small>` : `<small>${new Date(x.at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</small>`)}</li>`).join('')}</ul>` : `<div class="muted">${empty}</div>`;
    const services = st.session.graph.nodes.filter(n => n.id !== 'users');
    $('#logic').innerHTML = `
      <h3>Contexto</h3><div class="ctx">${esc(L.context) || (st.aiAvail ? 'La IA resumirá aquí el sistema del que se habla.' : 'Activa la IA para obtener un resumen automático del contexto.')}</div>
      <h3>Requisitos detectados</h3>${li(L.requirements, 'req', 'Aún no hay requisitos.')}
      <h3>Restricciones</h3>${li(L.constraints, 'con', 'Sin restricciones detectadas.')}
      <h3>Decisiones de arquitectura</h3>${li(L.decisions.slice().reverse(), 'dec', 'Elige una sugerencia para registrar la primera decisión.')}
      <h3>Factura estimada (${esc(KB.estimate(st.session.graph.nodes, st.session.settings.scale).scale.name)})</h3><div class="ctx" style="background:linear-gradient(135deg,rgba(16,185,129,.12),rgba(16,185,129,.03))">≈ <b>${fmt(KB.estimate(st.session.graph.nodes, st.session.settings.scale).total)} $/mes</b> <span class="muted">· pulsa la píldora verde del esquema para ver el desglose o cambiar el tamaño</span></div>
      <h3>Preguntas clave para el cliente</h3>${li(L.questions, 'q', 'Sin preguntas pendientes.')}
      <h3>Servicios en el esquema (${services.length})</h3><div class="chips">${services.map(n => chip({ service: n.service, label: n.label })).join('') || '<span class="muted">Vacío</span>'}</div>`;
  }
  $('#viewSeg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    st.view = b.dataset.view; $$('#viewSeg button').forEach(x => x.classList.toggle('on', x === b));
    $('#canvas').classList.toggle('hidden', st.view !== 'graph'); $('#logic').classList.toggle('hidden', st.view !== 'logic'); $('#city').classList.toggle('hidden', st.view !== 'city'); $('#fitBtn').classList.toggle('hidden', st.view !== 'graph');
    document.body.classList.toggle('view3d', st.view === 'city'); placeStage();
    if (st.view === 'city') openCity(); else if (city) city.hide();
    if (st.view === 'graph') { st.userMoved = false; renderGraph(); }
  });

  // ───────── Voz
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const native = window.NimboAndroid;
  let rec = null, wake = null, lastInterimSent = 0;

  function showLive(t) { const l = $('#live'); l.textContent = t; l.classList.toggle('show', !!t); }
  function onPartial(text) {
    showLive(text);
    if (Date.now() - lastInterimSent > 300) { lastInterimSent = Date.now(); send({ type: 'interim', text }); }
  }
  function onFinal(text) { text = text.trim(); if (text) send({ type: 'transcript', text }); showLive(''); }
  window.nimboSpeech = (text, isFinal) => (isFinal ? onFinal(text) : onPartial(text));
  window.nimboSpeechState = s => { if (s === 'error-permission') { toast('Permiso de micrófono denegado'); setListening(false); } };

  async function setListening(on) {
    st.listening = on; $('#micBtn').classList.toggle('on', on);
    const lang = $('#lang').value;
    if (native) { on ? native.startListening(lang) : native.stopListening(); }
    else if (on) {
      if (!Rec) { toast('Este navegador no permite dictado: usa Chrome o Edge, o escribe abajo.'); return setListening(false); }
      rec = new Rec(); rec.lang = lang; rec.continuous = true; rec.interimResults = true;
      rec.onresult = ev => {
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i]; if (r.isFinal) onFinal(r[0].transcript); else interim += r[0].transcript;
        }
        if (interim) onPartial(interim);
      };
      rec.onerror = ev => { if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') { toast('Permiso de micrófono denegado'); setListening(false); } };
      rec.onend = () => { if (st.listening) { try { rec.start(); } catch { /* reintento */ } } };
      try { rec.start(); } catch { /* ya iniciado */ }
      try { wake = await navigator.wakeLock.request('screen'); } catch { /* no soportado */ }
    } else {
      if (rec) { rec.onend = null; rec.stop(); rec = null; }
      if (wake) { wake.release(); wake = null; }
      showLive('');
    }
  }
  $('#micBtn').onclick = () => { stopDemo(); setListening(!st.listening); if (st.listening) toast('🎙️ Escuchando en ' + $('#lang').selectedOptions[0].textContent); if (isNarrow() && st.listening) setTab('talk'); };
  // Español por defecto, sin depender del idioma del navegador; solo cambia si el usuario lo elige
  localStorage.removeItem('nimbo.lang');
  $('#lang').value = localStorage.getItem('nimbo.lang2') || 'es-ES';
  $('#lang').onchange = () => {
    localStorage.setItem('nimbo.lang2', $('#lang').value);
    toast('Idioma de escucha: ' + $('#lang').selectedOptions[0].textContent);
    if (st.listening) { setListening(false); setTimeout(() => setListening(true), 300); }
  };
  $('#typer').onsubmit = e => { e.preventDefault(); const v = $('#typeInput').value; $('#typeInput').value = ''; onFinal(v); };

  // ───────── Demo
  const DEMO = [
    'Bueno, os cuento: tenemos una tienda online de zapatillas y ahora mismo usamos MySQL en una sola máquina virtual.',
    'El problema gordo es que en Black Friday la web se cae, no aguanta los picos de tráfico.',
    'Y además la base de datos va lenta cuando hay muchas consultas del catálogo.',
    'Los clientes suben fotos de sus pedidos y cada dos por tres se llena el disco del servidor.',
    'Tenemos bastantes clientes en Latinoamérica y para ellos la web carga lenta.',
    'Ah, y la semana pasada sufrimos un ataque de bots que intentaban probar contraseñas.',
    'Cuando alguien compra, generamos la factura y mandamos el email, pero eso tarda mucho y a veces se pierden pedidos.',
    'Sinceramente, no sabemos qué está fallando hasta que nos escriben los clientes.',
    'Ah, y las contraseñas de la base de datos están en el código, en un fichero .env.'
  ];
  let demoT = null;
  function stopDemo() { clearTimeout(demoT); demoT = null; $('#demoBtn').textContent = '▶ Demo'; }
  $('#demoBtn').onclick = () => {
    if (demoT) return stopDemo();
    $('#demoBtn').textContent = '■ Parar';
    let i = 0;
    const next = () => {
      if (i >= DEMO.length) return stopDemo();
      const words = DEMO[i].split(' '); let w = 0;
      const type = () => {
        w++; showLive(words.slice(0, w).join(' '));
        if (w < words.length) demoT = setTimeout(type, 70); else { demoT = setTimeout(() => { onFinal(DEMO[i]); i++; demoT = setTimeout(next, 1400); }, 350); }
      };
      type();
    };
    next();
  };

  // ───────── Cabecera, sesiones, exportación
  $('#aiPill').onclick = () => { if (!st.aiAvail) return toast('IA no configurada: añade ANTHROPIC_API_KEY en el servidor.'); send({ type: 'setAI', on: !st.session.settings.ai }); };
  $('#analyzeBtn').onclick = () => send({ type: 'analyzeNow' });
  $('#sessionBtn').onclick = openSessions;
  $('#sessionName').ondblclick = e => { e.stopPropagation(); const n = prompt('Nombre de la sesión', st.session.name); if (n) send({ type: 'rename', name: n }); };
  async function openSessions() {
    $('#sessionSheet').classList.remove('hidden');
    const r = await api('sessions'); if (r.status === 401) return showLogin();
    const list = await r.json();
    $('#sessList').innerHTML = list.map(s => `<div class="sess ${st.session && s.id === st.session.id ? 'cur' : ''}" data-id="${s.id}"><div class="n">${esc(s.name)}<div class="m">${new Date(s.updatedAt).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })} · ${s.nodes} servicios · ${s.suggestions} sugerencias</div></div><button class="x" data-del="${s.id}" title="Borrar">🗑</button></div>`).join('') || '<div class="muted">No hay sesiones.</div>';
  }
  $('#sessList').onclick = async e => {
    const d = e.target.closest('[data-del]');
    if (d) { e.stopPropagation(); if (confirm('¿Borrar esta sesión?')) { await api('sessions/' + d.dataset.del, { method: 'DELETE' }); openSessions(); } return; }
    const s = e.target.closest('.sess'); if (!s) return;
    $('#sessionSheet').classList.add('hidden'); connect(s.dataset.id);
  };
  $('#newBtn').onclick = async () => {
    if (st.session && st.session.transcript.length && !confirm('¿Empezar una nueva problemática? Esta sesión queda guardada en «Sesiones».')) return;
    stopDemo();
    const r = await api('sessions', { method: 'POST', body: JSON.stringify({}) }); if (r.status === 401) return showLogin();
    const ns = await r.json(); connect(ns.id); toast('↺ Nueva sesión: empieza a hablar');
    if (isNarrow()) setTab(st.listening ? 'talk' : 'board');
  };
  $('#newSession').onclick = async () => {
    const r = await api('sessions', { method: 'POST', body: JSON.stringify({}) }); const s = await r.json();
    $('#sessionSheet').classList.add('hidden'); connect(s.id);
  };
  $$('[data-close]').forEach(b => b.onclick = () => b.closest('.sheet').classList.add('hidden'));
  $$('.sheet').forEach(s => s.addEventListener('click', e => { if (e.target === s) s.classList.add('hidden'); }));

  if (native && native.changeServer) {
    const b = document.createElement('button'); b.textContent = 'Cambiar servidor (app)'; b.onclick = () => native.changeServer();
    $('#exportMenu').insertBefore(b, $('#exportMenu hr'));
  }
  $('#exportBtn').onclick = e => { e.stopPropagation(); $('#exportMenu').classList.toggle('hidden'); };
  document.addEventListener('click', () => $('#exportMenu').classList.add('hidden'));
  $('#exportMenu').onclick = async e => {
    const b = e.target.closest('[data-exp]'); if (!b) return;
    const f = b.dataset.exp;
    if (f === 'reset') { if (confirm('¿Vaciar conversación, sugerencias y esquema?')) send({ type: 'reset' }); return; }
    if (f === 'png') return exportPNG();
    const r = await api(`sessions/${st.session.id}/export.${f}`); const blob = await r.blob();
    download(blob, `nimbo-${st.session.name.replace(/[^\w-]+/g, '_')}.${f}`);
  };
  function download(blob, name) {
    if (native && native.saveFile) { const fr = new FileReader(); fr.onload = () => native.saveFile(name, fr.result); fr.readAsDataURL(blob); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function exportPNG() {
    const r = G.renderSVG(st.session.graph, { standalone: true });
    const img = new Image(); const scale = 2;
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = r.width * scale; c.height = r.height * scale;
      const ctx = c.getContext('2d'); ctx.scale(scale, scale); ctx.drawImage(img, 0, 0);
      c.toBlob(b => download(b, `nimbo-${st.session.name.replace(/[^\w-]+/g, '_')}.png`));
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(r.svg);
  }

  // Añadir servicio a mano
  $('#addBtn').onclick = () => { $('#addSheet').classList.remove('hidden'); $('#svcSearch').value = ''; renderSvcGrid(''); if (!isTouch) $('#svcSearch').focus(); };
  $('#svcSearch').oninput = e => renderSvcGrid(KB.normalize(e.target.value));
  function renderSvcGrid(q) {
    const list = KB.SERVICES.filter(s => !['users', 'custom'].includes(s.id) && (!q || KB.normalize(s.name + ' ' + s.desc + ' ' + s.aliases.join(' ')).includes(q)));
    $('#svcGrid').innerHTML = list.map(s => `<button class="svc" data-svc="${s.id}"><b style="background:${KB.catById[s.cat].color}">${esc(s.abbr)}</b><span>${esc(s.name)}</span></button>`).join('');
  }
  $('#svcGrid').onclick = e => { const b = e.target.closest('[data-svc]'); if (b) { send({ type: 'addService', service: b.dataset.svc }); $('#addSheet').classList.add('hidden'); } };

  // Pestañas móviles
  function setTab(t) { $('.layout').dataset.tab = t; document.body.dataset.tab = t; placeStage(); $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); if (t === 'board') setTimeout(() => { st.userMoved = false; renderGraph(); }, 30); }
  $$('.tabs button').forEach(b => b.onclick = () => setTab(b.dataset.tab));

  // Toasts
  function toast(text, kind, onClick) {
    const t = document.createElement('div'); t.className = 'toast ' + (kind || ''); t.textContent = text;
    if (onClick) { t.style.cursor = 'pointer'; t.onclick = onClick; }
    $('#toasts').appendChild(t); setTimeout(() => t.remove(), isNarrow() ? 2600 : 3800);
    while ($('#toasts').children.length > (isNarrow() ? 1 : 3)) $('#toasts').firstChild.remove();
  }

  // ───────── Login y arranque
  function showLogin() { $('#login').classList.remove('hidden'); setTimeout(() => $('#pwd').focus(), 50); }
  $('#loginForm').onsubmit = async e => {
    e.preventDefault();
    const r = await fetch(BASE + 'api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: $('#pwd').value }) });
    if (!r.ok) { $('#loginErr').textContent = 'Contraseña incorrecta'; return; }
    st.token = (await r.json()).token; localStorage.setItem('nimbo.token', st.token);
    $('#login').classList.add('hidden'); start();
  };
  function start() { connect(location.hash.slice(1) || localStorage.getItem('nimbo.session') || ''); }

  (async () => {
    try {
      const cfg = await (await fetch(BASE + 'api/config')).json();
      st.aiAvail = cfg.ai;
      if (cfg.needsPassword) {
        const ok = st.token && (await api('sessions')).ok;
        if (!ok) return showLogin();
      }
    } catch { /* sin conexión: reintenta el WebSocket */ }
    start();
  })();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
