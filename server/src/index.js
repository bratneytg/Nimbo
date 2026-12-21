// Nimbo · servidor: guarda las sesiones y el esquema, analiza la conversación y sincroniza dispositivos por WebSocket.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');
const KB = require('../../shared/kb.js');
const G = require('../../shared/graph.js');
const rules = require('./rules');
const ai = require('./ai');

const PORT = Number(process.env.PORT || 8760);
const DATA = path.resolve(process.env.DATA_DIR || path.join(__dirname, '../../data'));
const PASSWORD = process.env.APP_PASSWORD || '';
const AI_MIN_WORDS = Number(process.env.AI_MIN_WORDS || 15);
const AI_MIN_INTERVAL = Number(process.env.AI_MIN_INTERVAL_SEC || 12) * 1000;
fs.mkdirSync(path.join(DATA, 'sessions'), { recursive: true });

// ── Autenticación sencilla por contraseña (opcional)
const secretFile = path.join(DATA, 'secret');
const SECRET = process.env.SESSION_SECRET || (fs.existsSync(secretFile) ? fs.readFileSync(secretFile, 'utf8') : (() => { const s = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(secretFile, s); return s; })());
const TOKEN = crypto.createHmac('sha256', SECRET).update('nimbo:' + PASSWORD).digest('hex');
const authed = t => !PASSWORD || t === TOKEN;

// ── Sesiones en disco
const sessions = new Map();
const saveTimers = new Map();
function file(id) { return path.join(DATA, 'sessions', id.replace(/[^a-z0-9-]/gi, '') + '.json'); }
function load(id) {
  if (sessions.has(id)) return sessions.get(id);
  if (!fs.existsSync(file(id))) return null;
  const s = JSON.parse(fs.readFileSync(file(id), 'utf8'));
  s.runtime = { pendingWords: 0, lastAI: 0, timer: null, busy: false };
  s.settings.scale = s.settings.scale || 's';
  if (!s.settings.userSetAI) s.settings.ai = ai.enabled();
  sessions.set(id, s); return s;
}
function persist(s) {
  clearTimeout(saveTimers.get(s.id));
  saveTimers.set(s.id, setTimeout(() => {
    const { runtime, ...data } = s; void runtime;
    fs.writeFileSync(file(s.id), JSON.stringify(data, null, 1));
  }, 600));
}
function create(name) {
  const id = crypto.randomBytes(5).toString('hex');
  const s = {
    id, name: name || 'Sesión ' + new Date().toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }),
    createdAt: Date.now(), updatedAt: Date.now(), transcript: [], suggestions: [], graph: G.computeEdges(G.emptyGraph()),
    logical: { context: '', requirements: [], constraints: [], questions: [], decisions: [] },
    settings: { ai: ai.enabled(), scale: 's' }, usage: { aiCalls: 0, inputTokens: 0, outputTokens: 0 },
    runtime: { pendingWords: 0, lastAI: 0, timer: null, busy: false }
  };
  sessions.set(id, s); persist(s); return s;
}
const publicSession = s => { const { runtime, ...d } = s; void runtime; return d; };

// ── Difusión a todos los dispositivos de la sesión
const rooms = new Map();
function broadcast(id, msg) {
  const data = JSON.stringify(msg);
  for (const ws of rooms.get(id) || []) if (ws.readyState === 1) ws.send(data);
}

// ── Lógica de negocio
function addTranscript(s, text, speaker) {
  text = String(text || '').trim().slice(0, 1000);
  if (!text) return;
  const entry = { id: rules.newId('t'), text, speaker: speaker || '', at: Date.now() };
  s.transcript.push(entry);
  if (s.transcript.length > 2000) s.transcript.shift();
  broadcast(s.id, { type: 'transcript', entry });

  const found = rules.analyze(s, entry);
  const recent = Date.now() - (s.runtime.lastTrace || 0) < 5000; // ya animado mientras se hablaba
  if (found.length || !recent) broadcast(s.id, { type: 'analysis', ...rules.trace(entry.text, found) });
  console.log(`[voz] ${s.id}: frase de ${entry.text.split(/\s+/).length} palabras → ${found.length} sugerencias por reglas`);
  publish(s, found);
  s.updatedAt = Date.now(); persist(s);
  scheduleAI(s, entry.text.split(/\s+/).length, found.length > 0);
}

// Detección sobre la frase provisional (mientras aún se está hablando): las sugerencias salen antes
function interim(s, text) {
  const now = Date.now();
  if (now - (s.runtime.lastInterim || 0) < 250) return;
  s.runtime.lastInterim = now;
  const found = rules.analyze(s, { text }, { interim: true });
  if (found.length) { s.runtime.lastTrace = now; broadcast(s.id, { type: 'analysis', ...rules.trace(text, found) }); publish(s, found); persist(s); }
}

function publish(s, found) {
  for (const sug of found) {
    s.suggestions.push(sug);
    if (sug.requirement && !s.logical.requirements.includes(sug.requirement)) s.logical.requirements.push(sug.requirement);
    if (sug.ask && !s.logical.questions.includes(sug.ask)) s.logical.questions.unshift(sug.ask);
    broadcast(s.id, { type: 'suggestion', suggestion: sug });
  }
  s.logical.questions = s.logical.questions.slice(0, 6);
  if (found.length) broadcast(s.id, { type: 'logical', logical: s.logical });
}

function scheduleAI(s, words, urgent) {
  if (!ai.enabled() || !s.settings.ai) return;
  s.runtime.pendingWords += words;
  if (s.runtime.pendingWords < AI_MIN_WORDS && !urgent) return;
  if (s.runtime.timer) return; // ya hay un análisis programado: no lo retrasamos mientras se sigue hablando
  const wait = Math.max(urgent ? 800 : 1500, AI_MIN_INTERVAL - (Date.now() - s.runtime.lastAI));
  s.runtime.timer = setTimeout(() => { s.runtime.timer = null; runAI(s); }, wait);
}

async function runAI(s, force) {
  if (!ai.enabled() || s.runtime.busy) return;
  if (!force && !s.settings.ai) return;
  s.runtime.busy = true; s.runtime.pendingWords = 0; s.runtime.lastAI = Date.now();
  broadcast(s.id, { type: 'ai', state: 'thinking', phrases: Math.min(40, s.transcript.length), services: s.graph.nodes.filter(n => n.id !== 'users').map(n => n.service) });
  try {
    const t0 = Date.now();
    const { result, usage } = await ai.analyze(s, p => broadcast(s.id, { type: 'aiProgress', ...p }));
    console.log(`[IA] ${s.id}: ${result.problems.length} problemáticas nuevas en ${Date.now() - t0} ms (${usage.input_tokens || 0}+${usage.output_tokens || 0} tokens)`);
    s.usage.aiCalls++; s.usage.inputTokens += usage.input_tokens || 0; s.usage.outputTokens += usage.output_tokens || 0;
    const L = s.logical;
    if (result.context) L.context = result.context;
    const merge = (a, b) => { for (const x of b) if (!a.some(y => KB.normalize(y) === KB.normalize(x))) a.push(x); };
    merge(L.requirements, result.requirements); merge(L.constraints, result.constraints);
    if (result.questions.length) L.questions = [...result.questions, ...L.questions.filter(q => !result.questions.includes(q))].slice(0, 6);
    for (const p of result.problems) {
      const dup = s.suggestions.find(x => KB.normalize(x.title) === KB.normalize(p.title));
      if (dup) continue;
      const sug = { id: rules.newId('a'), kind: 'problem', problem: 'ia:' + KB.normalize(p.title).slice(0, 40), title: p.title, statement: p.statement, requirement: p.requirement, quote: p.quote, ask: '', confidence: 0.85, source: 'ia', status: 'open', at: Date.now(), options: p.options };
      s.suggestions.push(sug);
      if (p.requirement) merge(L.requirements, [p.requirement]);
      broadcast(s.id, { type: 'suggestion', suggestion: sug });
    }
    broadcast(s.id, { type: 'logical', logical: L });
    broadcast(s.id, { type: 'ai', state: 'idle', usage: s.usage, found: result.problems.length });
    persist(s);
  } catch (e) {
    console.error('[IA]', e.message);
    broadcast(s.id, { type: 'ai', state: 'error', message: e.message.slice(0, 160) });
  } finally { s.runtime.busy = false; }
}

function select(s, sugId, optId) {
  const sug = s.suggestions.find(x => x.id === sugId); if (!sug) return;
  const o = sug.options.find(x => x.id === optId); if (!o) return;
  const { added, touched } = G.applyServices(s.graph, o.services, { origin: o.existing ? 'existente' : sug.source, problem: sug.id, option: o.id, edges: o.edges });
  if (sug.status !== 'open') return; // ya hay una decisión para esta problemática
  sug.status = 'applied'; sug.chosen = o.title;
  const label = o.existing ? 'Existente: ' + o.title.replace(/^Añadir | como existente$/g, '') : `${sug.title} → ${o.title}`;
  s.logical.decisions.push({ at: Date.now(), problem: sug.title, choice: o.title, services: o.services.map(x => (typeof x === 'string' ? x : x.service)), text: label, tip: o.tip ? o.why : '' });
  s.updatedAt = Date.now(); persist(s);
  broadcast(s.id, { type: 'suggestionUpdate', suggestion: sug });
  broadcast(s.id, { type: 'graph', graph: s.graph, fresh: added, touched });
  broadcast(s.id, { type: 'logical', logical: s.logical });
}

// ── HTTP
const app = express();
const r = express.Router();
r.use(express.json({ limit: '1mb' }));
const root = path.join(__dirname, '../..');
r.use('/shared', express.static(path.join(root, 'shared')));
r.use(express.static(path.join(root, 'public')));

const guard = (req, res, next) => authed((req.headers.authorization || '').replace('Bearer ', '') || req.query.t) ? next() : res.status(401).json({ error: 'no autorizado' });

r.get('/api/config', (req, res) => res.json({ needsPassword: !!PASSWORD, ai: ai.enabled(), model: ai.enabled() ? ai.MODEL : null }));
r.post('/api/login', (req, res) => (!PASSWORD || req.body.password === PASSWORD) ? res.json({ token: TOKEN }) : res.status(401).json({ error: 'Contraseña incorrecta' }));
r.get('/api/sessions', guard, (req, res) => {
  const list = fs.readdirSync(path.join(DATA, 'sessions')).filter(f => f.endsWith('.json')).map(f => {
    const s = load(f.slice(0, -5)); return s && { id: s.id, name: s.name, updatedAt: s.updatedAt, nodes: s.graph.nodes.length - 1, suggestions: s.suggestions.length };
  }).filter(Boolean).sort((a, b) => b.updatedAt - a.updatedAt);
  res.json(list);
});
r.post('/api/sessions', guard, (req, res) => res.json(publicSession(create(req.body && req.body.name))));
r.delete('/api/sessions/:id', guard, (req, res) => {
  sessions.delete(req.params.id); try { fs.unlinkSync(file(req.params.id)); } catch { /* ya no existe */ }
  res.json({ ok: true });
});
r.get('/api/sessions/:id/export.:fmt', guard, (req, res) => {
  const s = load(req.params.id); if (!s) return res.sendStatus(404);
  const fname = 'nimbo-' + s.name.replace(/[^\w-]+/g, '_');
  if (req.params.fmt === 'json') { res.attachment(fname + '.json'); return res.json(publicSession(s)); }
  if (req.params.fmt === 'mmd') { res.attachment(fname + '.mmd'); return res.type('text/plain').send(G.toMermaid(s.graph)); }
  if (req.params.fmt === 'svg') { res.attachment(fname + '.svg'); return res.type('image/svg+xml').send(G.renderSVG(s.graph, { standalone: true }).svg); }
  if (req.params.fmt === 'md') { res.attachment(fname + '.md'); return res.type('text/markdown').send(toMarkdown(s)); }
  res.sendStatus(400);
});
r.get('/healthz', (req, res) => res.json({ ok: true }));

// Montado en / y también bajo BASE_PATH (útil detrás de Tailscale Funnel/nginx con subruta)
const BASE_PATH = (process.env.BASE_PATH || '/nimbo').replace(/\/$/, '');
if (BASE_PATH) app.use(BASE_PATH, r);
app.use(r);

function toMarkdown(s) {
  const est = KB.estimate(s.graph.nodes, s.settings.scale);
  const L = s.logical, li = a => a.length ? a.map(x => '- ' + x).join('\n') : '- (ninguno)';
  return `# ${s.name}\n\n## Contexto\n${L.context || '—'}\n\n## Requisitos\n${li(L.requirements)}\n\n## Restricciones\n${li(L.constraints)}\n\n## Decisiones\n${li(L.decisions.map(d => d.text + (d.tip ? ' — ' + d.tip : '')))}\n\n## Servicios en el esquema\n${li(s.graph.nodes.filter(n => n.id !== 'users').map(n => (n.label || KB.byId[n.service].name) + (n.origin === 'existente' ? ' (existente)' : '')))}\n\n## Estimación de costes (${est.scale.name}, USD/mes orientativo)\n${li(est.items.map(x => `${x.name}: ~${x.cost} $`))}\n\n**Total aproximado: ~${est.total} $/mes**\n\n## Preguntas abiertas\n${li(L.questions)}\n\n## Diagrama (Mermaid)\n\n\`\`\`mermaid\n${G.toMermaid(s.graph)}\n\`\`\`\n`;
}

// ── WebSocket
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: undefined });
wss.on('connection', ws => {
  let s = null;
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.type === 'join') {
      if (!authed(m.token)) return ws.send(JSON.stringify({ type: 'error', code: 401 }));
      s = load(m.sessionId) || create();
      for (const set of rooms.values()) set.delete(ws);
      if (!rooms.has(s.id)) rooms.set(s.id, new Set());
      rooms.get(s.id).add(ws);
      return ws.send(JSON.stringify({ type: 'state', session: publicSession(s), ai: ai.enabled() }));
    }
    if (!s) return;
    switch (m.type) {
      case 'transcript': addTranscript(s, m.text, m.speaker); break;
      case 'interim': {
        const text = String(m.text || '').slice(0, 400);
        broadcast(s.id, { type: 'interim', text, from: m.from });
        interim(s, text);
        break;
      }
      case 'setScale':
        if (['s', 'm', 'l'].includes(m.scale)) { s.settings.scale = m.scale; persist(s); broadcast(s.id, { type: 'settings', settings: s.settings }); }
        break;
      case 'select': select(s, m.suggestionId, m.optionId); break;
      case 'dismiss': {
        const sug = s.suggestions.find(x => x.id === m.suggestionId);
        if (sug) { sug.status = 'dismissed'; persist(s); broadcast(s.id, { type: 'suggestionUpdate', suggestion: sug }); }
        break;
      }
      case 'removeNode':
        G.removeNode(s.graph, m.nodeId);
        s.logical.decisions.push({ at: Date.now(), text: 'Eliminado del esquema: ' + (KB.byId[m.nodeId] ? KB.byId[m.nodeId].name : m.nodeId), services: [] });
        persist(s); broadcast(s.id, { type: 'graph', graph: s.graph, fresh: [] }); broadcast(s.id, { type: 'logical', logical: s.logical });
        break;
      case 'addService':
        if (KB.byId[m.service]) {
          const { added } = G.applyServices(s.graph, [m.service], { origin: 'manual' });
          s.logical.decisions.push({ at: Date.now(), text: 'Añadido manualmente: ' + KB.byId[m.service].name, services: [m.service] });
          persist(s); broadcast(s.id, { type: 'graph', graph: s.graph, fresh: added }); broadcast(s.id, { type: 'logical', logical: s.logical });
        }
        break;
      case 'rename': s.name = String(m.name || '').slice(0, 80) || s.name; persist(s); broadcast(s.id, { type: 'renamed', name: s.name }); break;
      case 'setAI': s.settings.ai = !!m.on; s.settings.userSetAI = true; persist(s); broadcast(s.id, { type: 'settings', settings: s.settings }); break;
      case 'analyzeNow': runAI(s, true); break;
      case 'reset':
        Object.assign(s, { transcript: [], suggestions: [], graph: G.computeEdges(G.emptyGraph()), logical: { context: '', requirements: [], constraints: [], questions: [], decisions: [] } });
        persist(s); ws.send(JSON.stringify({ type: 'state', session: publicSession(s), ai: ai.enabled() })); broadcast(s.id, { type: 'state', session: publicSession(s), ai: ai.enabled() });
        break;
    }
  });
  ws.on('close', () => { for (const set of rooms.values()) set.delete(ws); });
});

server.listen(PORT, () => console.log(`Nimbo escuchando en :${PORT} · IA ${ai.enabled() ? 'activada (' + ai.MODEL + ')' : 'desactivada (solo reglas)'}`));
