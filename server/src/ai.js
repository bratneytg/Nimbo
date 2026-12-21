// Analista IA (Claude vía API de Anthropic). Opcional: si no hay API key, Nimbo funciona solo con reglas.
const KB = require('../../shared/kb.js');

const API_KEY = process.env.ANTHROPIC_API_KEY || '';
const MODEL = process.env.AI_MODEL || 'claude-haiku-5-5';
const MAX_TOKENS = Number(process.env.AI_MAX_TOKENS || 2000);

const CATALOG = KB.SERVICES.filter(s => !['users', 'custom'].includes(s.id))
  .map(s => `${s.id}: ${s.name} (${s.cat})`).join('\n');

const SYSTEM = `Eres un arquitecto de soluciones AWS senior que escucha en directo una conversación entre un equipo técnico y/o un cliente.
Tu trabajo: detectar problemáticas técnicas y proponer servicios/configuraciones de AWS concretos, y mantener un esquema lógico de la solución.

Reglas:
- Entrega SIEMPRE el resultado llamando a la herramienta "informe", en español.
- Usa EXCLUSIVAMENTE estos ids de servicio en "services" (si algo no existe, usa "custom" con "label"):
${CATALOG}
- Propón como máximo 3 problemáticas NUEVAS por llamada, y solo si la conversación las justifica de verdad.
- NUNCA vuelvas a proponer una problemática ya detectada, resuelta o descartada, aunque se exprese con otras palabras: ya hay una decisión tomada y no debe haber dos soluciones para lo mismo.
- Si en una misma frase aparecen varias problemáticas, SEPÁRALAS: una entrada por problemática, cada una con su "quote" (solo el trozo de frase que le corresponde).
- "statement": describe la problemática en una frase clara y concreta para este cliente (qué le pasa, no la solución).
- Opciones por problemática: máximo 3, ordenadas de mejor a peor para ESTE caso. Si devuelves varias problemáticas, da menos opciones a cada una (2 problemáticas → máx. 2 opciones; 3 → 1 opción, la mejor).
- Sé breve: "why" en una frase, pros/contras de 2-4 palabras, coste orientativo ("$", "$$", "$$$").
- Ten en cuenta lo que ya está en el esquema para no duplicar y para encajar las piezas.
- "edges" es opcional: pares [origen, destino] de ids de servicio cuando la conexión no sea obvia.
- Las preguntas deben ser las que un arquitecto haría ahora para decidir mejor (máx. 3).

Formato:
{
 "context": "resumen de 1-2 frases del sistema del que se habla",
 "requirements": ["requisito funcional o no funcional", ...],
 "constraints": ["restricción: presupuesto, plazos, normativa, equipo...", ...],
 "questions": ["pregunta clave", ...],
 "problems": [
   {"title": "...", "statement": "la problemática en una frase", "quote": "fragmento literal breve de la conversación", "requirement": "...",
    "options": [{"title": "...", "services": [{"service": "id", "label": "opcional", "note": "config clave opcional"}], "why": "...", "pros": ["..."], "cons": ["..."], "cost": "$", "edges": [["id","id"]]}]}
 ]
}`;

const svcItem = { oneOf: [{ type: 'string' }, { type: 'object', properties: { service: { type: 'string' }, label: { type: 'string' }, note: { type: 'string' } }, required: ['service'] }] };
const TOOL = {
  name: 'informe',
  description: 'Entrega el análisis de la conversación: contexto, requisitos, restricciones, preguntas y problemáticas nuevas con opciones de AWS.',
  input_schema: {
    type: 'object',
    properties: {
      context: { type: 'string' },
      requirements: { type: 'array', items: { type: 'string' } },
      constraints: { type: 'array', items: { type: 'string' } },
      questions: { type: 'array', items: { type: 'string' } },
      problems: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' }, statement: { type: 'string' }, quote: { type: 'string' }, requirement: { type: 'string' },
            options: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' }, services: { type: 'array', items: svcItem }, why: { type: 'string' },
                  pros: { type: 'array', items: { type: 'string' } }, cons: { type: 'array', items: { type: 'string' } },
                  cost: { type: 'string', enum: ['$', '$$', '$$$', ''] },
                  edges: { type: 'array', items: { type: 'array', items: { type: 'string' } } }
                },
                required: ['title', 'services', 'why']
              }
            }
          },
          required: ['title', 'options']
        }
      }
    },
    required: ['context', 'requirements', 'questions', 'problems']
  }
};

function extract(data) {
  const blocks = data.content || [];
  const tool = blocks.find(b => b.type === 'tool_use' && b.input);
  if (tool) return tool.input;
  const text = blocks.filter(b => b.type === 'text').map(b => b.text).join('');
  const a = text.indexOf('{'), z = text.lastIndexOf('}');
  if (a >= 0 && z > a) { try { return JSON.parse(text.slice(a, z + 1)); } catch { /* sigue abajo */ } }
  throw new Error(`respuesta sin informe (stop_reason=${data.stop_reason}, bloques=${blocks.map(b => b.type).join(',') || 'ninguno'}): ${text.slice(0, 120)}`);
}

function enabled() { return !!API_KEY; }

// Lee la respuesta según llega (SSE) y avisa de cada problemática y servicio en cuanto Claude los escribe
async function readStream(res, onProgress) {
  const dec = new TextDecoder(), usage = {}; let buf = '', json = '', text = '', stop = '', sentT = 0, sentS = 0;
  const progress = () => {
    const titles = [...json.matchAll(/"title"\s*:\s*"((?:[^"\\]|\\.)*)"/g)].map(m => m[1]);
    const services = [...new Set([...json.matchAll(/"([a-z0-9]+)"/g)].map(m => m[1]).filter(x => KB.byId[x] && !['users', 'custom'].includes(x)))];
    if (titles.length > sentT || services.length > sentS) { sentT = titles.length; sentS = services.length; onProgress({ titles: titles.slice(-1), services: services.slice(0, 12) }); }
  };
  const handle = block => {
    const line = block.split('\n').find(l => l.startsWith('data:')); if (!line) return;
    const ev = JSON.parse(line.slice(5));
    if (ev.type === 'error') throw new Error('API: ' + ((ev.error && ev.error.message) || 'error de streaming'));
    if (ev.type === 'message_start') Object.assign(usage, ev.message.usage);
    if (ev.type === 'message_delta') { Object.assign(usage, ev.usage); stop = (ev.delta && ev.delta.stop_reason) || stop; }
    if (ev.type === 'content_block_delta') {
      if (ev.delta.type === 'input_json_delta') { json += ev.delta.partial_json; progress(); }
      if (ev.delta.type === 'text_delta') text += ev.delta.text;
    }
  };
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true }).replace(/\r/g, '');
    let i; while ((i = buf.indexOf('\n\n')) >= 0) { handle(buf.slice(0, i)); buf = buf.slice(i + 2); }
  }
  if (buf.trim()) handle(buf);
  const content = text ? [{ type: 'text', text }] : [];
  if (json) { try { content.unshift({ type: 'tool_use', input: JSON.parse(json) }); } catch { content.unshift({ type: 'text', text: json }); } }
  return { content, usage, stop_reason: stop };
}

async function analyze(session, onProgress = () => {}) {
  const transcript = session.transcript.slice(-40).map(e => '- ' + e.text).join('\n');
  const graph = session.graph.nodes.map(n => n.service + (n.origin === 'existente' ? ' (existente)' : '')).join(', ');
  const label = { open: 'pendiente', applied: 'RESUELTA', dismissed: 'descartada' };
  const detected = session.suggestions.map(s => `- ${s.title}${s.statement ? ' (' + s.statement + ')' : ''} [${label[s.status] || s.status}${s.chosen ? ': ' + s.chosen : ''}]`).join('\n') || '(ninguna)';
  const user = `CONVERSACIÓN RECIENTE:\n${transcript}\n\nESQUEMA ACTUAL: ${graph}\n\nPROBLEMÁTICAS YA DETECTADAS:\n${detected}\n\nRESUMEN LÓGICO PREVIO: ${session.logical.context || '(vacío)'}`;

  const res = await fetch((process.env.AI_BASE_URL || 'https://api.anthropic.com') + '/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: MODEL, max_tokens: MAX_TOKENS, stream: true, system: SYSTEM, tools: [TOOL], tool_choice: { type: 'tool', name: 'informe' }, messages: [{ role: 'user', content: user }] })
  });
  if (!res.ok) throw new Error('API ' + res.status + ': ' + (await res.text()).slice(0, 200));
  const sse = (res.headers.get('content-type') || '').includes('event-stream');
  const data = sse ? await readStream(res, onProgress) : await res.json();
  return { result: sanitize(extract(data)), usage: data.usage || {} };
}

function sanitize(j) {
  const arr = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, 12) : []);
  const svcList = list => (Array.isArray(list) ? list : []).map(x => (typeof x === 'string' ? { service: x } : x))
    .filter(x => x && KB.byId[x.service]).map(x => ({ service: x.service, label: x.label ? String(x.label).slice(0, 40) : undefined, note: x.note ? String(x.note).slice(0, 60) : undefined }));
  return {
    context: String(j.context || '').slice(0, 400),
    requirements: arr(j.requirements), constraints: arr(j.constraints), questions: arr(j.questions).slice(0, 3),
    problems: (Array.isArray(j.problems) ? j.problems : []).slice(0, 3).map((p, _, all) => ({
      _max: all.length >= 3 ? 1 : all.length === 2 ? 2 : 3,
      title: String(p.title || 'Problemática').slice(0, 80), statement: String(p.statement || '').slice(0, 200), quote: String(p.quote || '').slice(0, 160),
      requirement: String(p.requirement || '').slice(0, 160),
      options: (Array.isArray(p.options) ? p.options : []).slice(0, 3).map((o, i) => ({
        id: 'ia' + i, title: String(o.title || '').slice(0, 80), services: svcList(o.services), why: String(o.why || '').slice(0, 260),
        pros: arr(o.pros).slice(0, 3), cons: arr(o.cons).slice(0, 3), cost: ['$', '$$', '$$$'].includes(o.cost) ? o.cost : '',
        edges: (Array.isArray(o.edges) ? o.edges : []).filter(e => Array.isArray(e) && e.length === 2).slice(0, 6), recommended: i === 0
      })).filter(o => o.services.length || o.why)
    })).map(p => { p.options = p.options.slice(0, p._max); delete p._max; return p; }).filter(p => p.options.length)
  };
}

module.exports = { enabled, analyze, MODEL };
