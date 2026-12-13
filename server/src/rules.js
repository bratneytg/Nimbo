// Motor de reglas: detección instantánea y gratuita de problemáticas y servicios mencionados.
const KB = require('../../shared/kb.js');

const compiled = KB.PROBLEMS.map(p => ({ p, res: p.triggers.map(t => new RegExp(t, 'i')) }));
const OWN = '(tenemos|usamos|utilizamos|ya (hay|tenemos|usamos)|actualmente|estamos en|esta en|corre en|montad[oa] (en|sobre)|nuestr[oa]s?)';
const mentionRes = KB.SERVICES.filter(s => s.aliases.length && !['users', 'custom', 'onprem'].includes(s.id))
  .map(s => ({ s, re: new RegExp(OWN + '\\b[^.?!]{0,40}?(' + s.aliases.join('|') + ')', 'i') }));

let seq = 0;
const newId = p => p + Date.now().toString(36) + (seq++).toString(36);

function rankOptions(problem, fullText) {
  return problem.options
    .map((o, i) => ({ o, score: (o.prefer || []).reduce((a, w) => a + (fullText.includes(KB.normalize(w)) ? 1 : 0), 0), i }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map(({ o, score }, idx) => ({
      id: o.id, title: o.title, services: o.services, why: o.why, pros: o.pros, cons: o.cons,
      cost: o.cost, tip: !!o.tip, recommended: idx === 0 && (score > 0 || problem.options.length === 1)
    }));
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
function analyze(session, entry) {
  const recent = session.transcript.slice(-3).map(e => e.text).join(' ');
  const win = KB.normalize(recent);
  // El dictado parte las ideas en trozos: miramos la frase nueva unida a la anterior
  const prev = session.transcript.length > 1 ? session.transcript[session.transcript.length - 2].text : '';
  const last = KB.normalize(prev + ' ' + entry.text);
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
    out.push({
      id: newId('s'), kind: 'problem', problem: p.id, title: p.title, requirement: p.req,
      quote: quoteFrom(prev + ' ' + entry.text, new RegExp(hitLast.source, 'i')) || entry.text.slice(0, 120),
      ask: p.ask || '', confidence: Math.min(1, 0.55 + hits * 0.15),
      source: 'reglas', status: 'open', at: Date.now(),
      options: rankOptions(p, full)
    });
  }

  for (const { s, re } of mentionRes) {
    if (inGraph.has(s.id) || known.has('mention:' + s.id)) continue;
    if (re.test(KB.normalize(entry.text))) {
      out.push({
        id: newId('m'), kind: 'mention', problem: 'mention:' + s.id, title: 'Ya usáis ' + s.name,
        requirement: '', quote: quoteFrom(entry.text, new RegExp('(' + s.aliases.join('|') + ')', 'i')), ask: '',
        confidence: 0.8, source: 'reglas', status: 'open', at: Date.now(),
        options: [{ id: 'exist-' + s.id, title: 'Añadir ' + s.name + ' como existente', services: [s.id], why: s.desc, pros: [], cons: [], cost: s.cost, existing: true, recommended: true }]
      });
    }
  }
  return out;
}

module.exports = { analyze, newId };
