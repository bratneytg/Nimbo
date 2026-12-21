// Motor de reglas: detección instantánea y gratuita de problemáticas y servicios mencionados.
const KB = require('../../shared/kb.js');

const compiled = KB.PROBLEMS.map(p => ({ p, res: p.triggers.map(t => new RegExp(t, 'i')) }));
const OWN = '(tenemos|usamos|utilizamos|ya (hay|tenemos|usamos)|actualmente|estamos en|esta en|corre en|montad[oa] (en|sobre)|nuestr[oa]s?)';
const mentionRes = KB.SERVICES.filter(s => s.aliases.length && !['users', 'custom', 'onprem'].includes(s.id))
  .map(s => ({ s, re: new RegExp(OWN + '\\b[^.?!]{0,40}?(' + s.aliases.join('|') + ')', 'i') }));

let seq = 0;
const newId = p => p + Date.now().toString(36) + (seq++).toString(36);

function rankOptions(problem, fullText, max = 3) {
  return problem.options
    .map((o, i) => ({ o, score: (o.prefer || []).reduce((a, w) => a + (fullText.includes(KB.normalize(w)) ? 1 : 0), 0), i }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, max)
    .map(({ o, score }, idx) => ({
      id: o.id, title: o.title, services: o.services, why: o.why, pros: o.pros, cons: o.cons,
      cost: o.cost, tip: !!o.tip, recommended: idx === 0 && (score > 0 || max === 1 || problem.options.length === 1)
    }));
}

// Divide en cláusulas para que cada problemática cite solo su trozo de frase
const SPLIT = /[.;!?¿¡]|,\s|\s(?:y|e|ademas|tambien|pero|aparte|encima|luego|por otro lado|y luego|y encima)\s/g;
function clauseFrom(orig, re) {
  const text = String(orig).replace(/\s+/g, ' ');
  const norm = KB.normalize(text);
  const m = re.exec(norm);
  if (!m) return '';
  let start = 0, end = norm.length, x;
  SPLIT.lastIndex = 0;
  while ((x = SPLIT.exec(norm))) {
    if (x.index + x[0].length <= m.index) start = x.index + x[0].length;
    else if (x.index >= m.index + m[0].length) { end = x.index; break; }
  }
  const out = text.slice(start, end).trim().replace(/^(y|e|además|ademas|también|tambien|pero|aparte|encima|luego|mira|bueno|pues|o sea)[\s,]+/i, '');
  const clean = out.replace(/\.\s+(?=[a-záéíóúñ])/g, ' ');
  return clean.length > 150 ? '' : clean.charAt(0).toUpperCase() + clean.slice(1);
}

function quoteFrom(orig, re) {
  const text = String(orig).replace(/\s+/g, ' ');
  const m = re.exec(KB.normalize(text));
  if (!m) return '';
  const start = Math.max(0, m.index - 40), end = Math.min(text.length, m.index + m[0].length + 40);
  return (start > 0 ? '…' : '') + text.slice(start, end).trim() + (end < text.length ? '…' : '');
}

/**
 * Analiza la última frase dentro de una ventana de contexto.
 * @returns array de sugerencias nuevas
 */
function analyze(session, entry, opts = {}) {
  const recent = session.transcript.slice(-3).map(e => e.text).join(' ');
  const win = KB.normalize(recent);
  // El dictado parte las ideas en trozos: miramos la frase nueva unida a la anterior
  // (en frases provisionales la anterior es la última guardada; en finales, la penúltima)
  const t = session.transcript;
  const prev = opts.interim ? (t.length ? t[t.length - 1].text : '') : (t.length > 1 ? t[t.length - 2].text : '');
  const last = KB.normalize(prev + '. ' + entry.text);
  const full = KB.normalize(session.transcript.map(e => e.text).join(' '));
  const known = new Set(session.suggestions.map(s => s.problem).filter(Boolean));
  const inGraph = new Set(session.graph.nodes.map(n => n.service));
  const out = [];

  for (const { p, res } of compiled) {
    if (known.has(p.id)) continue;
    // Debe dispararse con la última frase (para no repetir lo ya dicho) pero se valora con la ventana
    const hitLast = res.find(r => r.test(last));
    if (!hitLast) continue;
    const hits = res.filter(r => r.test(win)).length;
    const re = new RegExp(hitLast.source, 'i');
    out.push({
      id: newId('s'), kind: 'problem', problem: p.id, title: p.title, statement: p.statement, requirement: p.req,
      quote: clauseFrom(prev + '. ' + entry.text, re) || quoteFrom(prev + '. ' + entry.text, re) || entry.text.slice(0, 120),
      ask: p.ask || '', confidence: Math.min(1, 0.55 + hits * 0.15),
      source: 'reglas', status: 'open', at: Date.now(), _p: p
    });
  }
  // Varias problemáticas en la misma frase: se separan y se muestran menos opciones por cada una
  const max = out.length >= 3 ? 1 : out.length === 2 ? 2 : 3;
  for (const sug of out) { sug.options = rankOptions(sug._p, full, max); delete sug._p; }

  for (const { s, re } of mentionRes) {
    if (inGraph.has(s.id) || known.has('mention:' + s.id)) continue;
    if (re.test(KB.normalize(entry.text))) {
      out.push({
        id: newId('m'), kind: 'mention', problem: 'mention:' + s.id, title: 'Ya usáis ' + s.name, statement: 'Componente que ya existe en vuestra infraestructura.',
        requirement: '', quote: quoteFrom(entry.text, new RegExp('(' + s.aliases.join('|') + ')', 'i')), ask: '',
        confidence: 0.8, source: 'reglas', status: 'open', at: Date.now(),
        options: [{ id: 'exist-' + s.id, title: 'Añadir ' + s.name + ' como existente', services: [s.id], why: s.desc, pros: [], cons: [], cost: s.cost, existing: true, recommended: true }]
      });
    }
  }
  return out;
}

/** Qué ha mirado el motor en esta frase: alimenta la animación del análisis con datos reales */
function trace(text, found) {
  const norm = KB.normalize(text), hits = [], seen = new Set();
  for (const { p, res } of compiled) {
    for (const r of res) {
      const m = r.exec(norm);
      if (m && m[0].trim()) { hits.push({ word: m[0].trim().slice(0, 40), problem: p.id }); break; }
    }
  }
  const candidates = [];
  for (const s of found) for (const o of s.options) for (const x of o.services) {
    const id = typeof x === 'string' ? x : x.service;
    if (!seen.has(id)) { seen.add(id); candidates.push({ service: id, best: !!o.recommended || o === s.options[0] }); }
  }
  return {
    text: String(text).slice(0, 240), hits: hits.slice(0, 8), candidates: candidates.slice(0, 9), patterns: compiled.map(c => c.p.id),
    found: found.map(s => ({ title: s.title, problem: s.problem }))
  };
}

module.exports = { analyze, trace, newId };
