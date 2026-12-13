/*
 * Nimbo · Modelo del esquema (grafo) + disposición + render SVG
 * Compartido: el servidor lo usa para guardar/exportar y el navegador para pintar y previsualizar.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./kb.js'));
  else root.NimboGraph = factory(root.NimboKB);
})(typeof self !== 'undefined' ? self : this, function (KB) {
  'use strict';

  const PROXY_CATS = new Set(['edge', 'net']);
  const PROXY_IDS = new Set(['dax']);

  function emptyGraph() {
    return { nodes: [{ id: 'users', service: 'users', label: 'Usuarios', origin: 'base' }], extraEdges: [], edges: [] };
  }

  function svc(node) { return KB.byId[node.service] || KB.byId.custom; }
  function cat(node) { return node.cat || svc(node).cat; }

  function refers(list, node) {
    return list.includes(node.service) || list.includes(cat(node));
  }

  /** Recalcula las conexiones automáticas a partir de los nodos (+ las añadidas por la IA). */
  function computeEdges(graph) {
    const nodes = graph.nodes;
    const flow = new Map(); // "a>b" -> edge
    const guard = [];
    for (const a of nodes) {
      const sa = svc(a);
      for (const b of nodes) {
        if (a === b) continue;
        const sb = svc(b);
        if (refers(sa.to, b) && !(cat(a) === 'compute' && cat(b) === 'compute' && !sa.to.includes(b.service))) {
          // dax → dynamodb y similares: solo si es id explícito o categoría distinta
          if (sa.to.includes(b.service) || cat(a) !== cat(b)) flow.set(a.id + '>' + b.id, { from: a.id, to: b.id, kind: 'flow' });
        }
        if (sa.guard.includes(b.service)) guard.push({ from: a.id, to: b.id, kind: 'guard' });
        void sb;
      }
    }
    for (const e of graph.extraEdges || []) {
      if (nodes.find(n => n.id === e.from) && nodes.find(n => n.id === e.to)) flow.set(e.from + '>' + e.to, { from: e.from, to: e.to, kind: 'flow', ai: true });
    }
    // Ida y vuelta: gana la conexión declarada explícitamente por id (p. ej. SQS → Lambda)
    for (const [k, e] of [...flow]) {
      const back = flow.get(e.to + '>' + e.from);
      if (!back || e.ai) continue;
      const a = nodes.find(n => n.id === e.from);
      if (!svc(a).to.includes(nodes.find(n => n.id === e.to).service)) flow.delete(k);
    }
    // Reducción: si A→P→C con P intermedio (CDN, balanceador, API…), quitamos A→C
    const byId = Object.fromEntries(nodes.map(n => [n.id, n]));
    for (const [k, e] of [...flow]) {
      if (e.ai) continue;
      for (const p of nodes) {
        if (p.id === e.from || p.id === e.to) continue;
        const isProxy = PROXY_CATS.has(cat(p)) || PROXY_IDS.has(p.service);
        if (!isProxy) continue;
        if (flow.has(e.from + '>' + p.id) && flow.has(p.id + '>' + e.to)) { flow.delete(k); break; }
      }
    }
    // Los usuarios solo entran por la capa más externa que exista
    void byId;
    graph.edges = [...flow.values(), ...guard].map((e, i) => ({ id: 'e' + i, ...e }));
    return graph;
  }

  /**
   * Aplica una opción (lista de servicios) al grafo. Devuelve los ids añadidos.
   * Los servicios que ya existen no se duplican (se marcan como reforzados).
   */
  function applyServices(graph, services, meta = {}) {
    const added = [];
    const touched = [];
    for (const item of services) {
      const s = typeof item === 'string' ? { service: item } : item;
      const def = KB.byId[s.service];
      if (!def) continue;
      const id = s.service === 'custom' ? 'custom-' + Math.random().toString(36).slice(2, 7) : s.service;
      const existing = graph.nodes.find(n => n.id === id);
      if (existing) { touched.push(id); continue; }
      graph.nodes.push({
        id, service: s.service, label: s.label || def.name, note: s.note || '',
        cat: s.cat && KB.catById[s.cat] ? s.cat : undefined,
        origin: meta.origin || 'sugerencia', problem: meta.problem || null, option: meta.option || null,
        at: Date.now()
      });
      added.push(id);
    }
    for (const e of meta.edges || []) graph.extraEdges.push({ from: e[0], to: e[1] });
    computeEdges(graph);
    return { added, touched };
  }

  function removeNode(graph, id) {
    if (id === 'users') return;
    graph.nodes = graph.nodes.filter(n => n.id !== id);
    graph.extraEdges = (graph.extraEdges || []).filter(e => e.from !== id && e.to !== id);
    computeEdges(graph);
  }

  // ───────────────────────── Disposición ─────────────────────────
  const NODE_W = 190, NODE_H = 58, COL_GAP = 74, ROW_GAP = 22, TOP = 64, PAD = 32;

  function layout(graph, dir) {
    const cols = KB.CATEGORIES.filter(c => !c.band);
    const columns = cols.map(() => []);
    const band = [];
    for (const n of graph.nodes) {
      const c = KB.catById[cat(n)] || KB.catById.compute;
      if (c.band) band.push(n); else columns[c.col].push(n);
    }
    const pos = {}, lanes = [];
    if (dir === 'v') return layoutV(columns, band, cols, pos, lanes);
    const maxRows = Math.max(1, ...columns.map(c => c.length));
    const colsH = maxRows * NODE_H + (maxRows - 1) * ROW_GAP;
    columns.forEach((list, ci) => {
      const x = PAD + ci * (NODE_W + COL_GAP);
      const h = list.length * NODE_H + Math.max(0, list.length - 1) * ROW_GAP;
      let y = TOP + (colsH - h) / 2;
      for (const n of list) { pos[n.id] = { x, y, w: NODE_W, h: NODE_H }; y += NODE_H + ROW_GAP; }
      lanes.push({ cat: cols[ci], x: x - 12, y: 22, w: NODE_W + 24, h: colsH + 64, center: true });
    });
    const width = PAD * 2 + cols.length * NODE_W + (cols.length - 1) * COL_GAP;
    const bandY = TOP + colsH + 70;
    const perRow = cols.length;
    band.forEach((n, i) => {
      const r = Math.floor(i / perRow), c = i % perRow;
      pos[n.id] = { x: PAD + c * (NODE_W + COL_GAP), y: bandY + 34 + r * (NODE_H + ROW_GAP), w: NODE_W, h: NODE_H };
    });
    const bandRows = Math.ceil(band.length / perRow);
    const height = band.length ? bandY + 34 + bandRows * (NODE_H + ROW_GAP) + PAD : TOP + colsH + PAD + 20;
    if (band.length) lanes.push({ cat: KB.catById.ops, x: 20, y: bandY, w: width - 40, h: height - bandY - 12 });
    return { width, height, pos, lanes, dir: 'h' };
  }

  // Disposición vertical (pantallas en vertical / móvil): cada categoría es una fila
  function layoutV(columns, band, cols, pos, lanes) {
    const perRow = 2, GAP = 20, LANE_PAD = 38;
    const width = PAD * 2 + perRow * NODE_W + (perRow - 1) * GAP;
    let y = 16;
    const lists = columns.map((l, i) => ({ list: l, cat: cols[i] })).concat(band.length ? [{ list: band, cat: KB.catById.ops }] : []);
    for (const { list, cat: c } of lists) {
      const rows = Math.max(1, Math.ceil(list.length / perRow));
      const h = LANE_PAD + rows * NODE_H + (rows - 1) * ROW_GAP + 14;
      lanes.push({ cat: c, x: 14, y, w: width - 28, h });
      list.forEach((n, i) => {
        const r = Math.floor(i / perRow), k = i % perRow, inRow = Math.min(perRow, list.length - r * perRow);
        const rowW = inRow * NODE_W + (inRow - 1) * GAP;
        pos[n.id] = { x: (width - rowW) / 2 + k * (NODE_W + GAP), y: y + LANE_PAD + r * (NODE_H + ROW_GAP), w: NODE_W, h: NODE_H };
      });
      y += h + 26;
    }
    return { width, height: y + 4, pos, lanes, dir: 'v' };
  }

  // ───────────────────────── Render SVG ─────────────────────────
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function edgePath(a, b, kind) {
    if (kind === 'guard') {
      const x1 = a.x + a.w / 2, y1 = a.y, x2 = b.x + b.w / 2, y2 = b.y + b.h;
      const my = (y1 + y2) / 2;
      return `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`;
    }
    if (b.x > a.x + 1) {
      const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2, dx = (x2 - x1) / 2;
      return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
    }
    if (Math.abs(b.x - a.x) <= 1) { // misma columna: rodeo por la derecha
      const x = a.x + a.w, y1 = a.y + a.h / 2, y2 = b.y + b.h / 2, bulge = 46;
      return `M${x},${y1} C${x + bulge},${y1} ${x + bulge},${y2} ${x},${y2}`;
    }
    // hacia atrás (p. ej. cola → worker): sale por abajo y entra por abajo
    const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2, y2 = b.y + b.h, low = Math.max(y1, y2) + 40;
    return `M${x1},${y1} C${x1},${low} ${x2},${low} ${x2},${y2}`;
  }

  function edgePathV(a, b, kind) {
    if (kind !== 'guard' && b.y > a.y + 1) {
      const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2, y2 = b.y, dy = (y2 - y1) / 2;
      return `M${x1},${y1} C${x1},${y1 + dy} ${x2},${y2 - dy} ${x2},${y2}`;
    }
    if (Math.abs(b.y - a.y) <= 1) {
      const right = b.x > a.x, x1 = right ? a.x + a.w : a.x, x2 = right ? b.x : b.x + b.w, y = a.y + a.h / 2;
      return `M${x1},${y} L${x2},${y}`;
    }
    // hacia arriba (protecciones o colas → workers): por el lateral
    const side = (b.x + b.w / 2) >= (a.x + a.w / 2) ? 1 : -1;
    const x1 = side < 0 ? a.x : a.x + a.w, x2 = side < 0 ? b.x : b.x + b.w, y1 = a.y + a.h / 2, y2 = b.y + b.h / 2, out = side * 34;
    return `M${x1},${y1} C${x1 + out},${y1} ${x2 + out},${y2} ${x2},${y2}`;
  }

  /**
   * @param graph   grafo
   * @param opts    { ghost: [nodos fantasma], fresh: [ids recién añadidos], selected: id, standalone: bool }
   */
  function renderSVG(graph, opts = {}) {
    const ghostIds = new Set();
    let g = graph;
    if (opts.ghost && opts.ghost.length) {
      g = JSON.parse(JSON.stringify(graph));
      const res = applyServices(g, opts.ghost, {});
      res.added.forEach(id => ghostIds.add(id));
      opts.ghostTouched = res.touched;
    }
    const L = layout(g, opts.dir);
    const fresh = new Set(opts.fresh || []);
    const out = [];
    const W = L.width, H = L.height;
    if (opts.standalone) {
      out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Inter,Segoe UI,Roboto,sans-serif">`);
      out.push(`<rect width="100%" height="100%" fill="#0B1020"/>`);
    }
    out.push(`<defs><marker id="arw" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#7C8DB5"/></marker>
      <marker id="arwg" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#FF9900"/></marker></defs>`);

    // Carriles (columnas o filas por categoría)
    for (const ln of L.lanes) {
      const c = ln.cat, band = !!c.band;
      out.push(`<g class="col"><rect x="${ln.x}" y="${ln.y}" width="${ln.w}" height="${ln.h}" rx="18" fill="${c.color}" fill-opacity="${band ? 0.07 : 0.05}" stroke="${c.color}" stroke-opacity="${band ? 0.3 : 0.18}" stroke-dasharray="4 6"/>
        <text x="${ln.center ? ln.x + ln.w / 2 : ln.x + 18}" y="${ln.y + 22}" ${ln.center ? 'text-anchor="middle"' : ''} fill="${band ? '#94A3B8' : c.color}" font-size="11.5" font-weight="700" letter-spacing="1.2">${esc(c.name.toUpperCase())}</text></g>`);
    }

    // Conexiones
    for (const e of g.edges) {
      const a = L.pos[e.from], b = L.pos[e.to];
      if (!a || !b) continue;
      const ghost = ghostIds.has(e.from) || ghostIds.has(e.to);
      const isNew = fresh.has(e.from) || fresh.has(e.to);
      const cls = ['edge', e.kind, ghost ? 'ghost' : '', isNew ? 'fresh' : ''].join(' ');
      const stroke = ghost ? '#FF9900' : e.kind === 'guard' ? '#64748B' : '#5B6B92';
      out.push(`<path class="${cls}" d="${L.dir === 'v' ? edgePathV(a, b, e.kind) : edgePath(a, b, e.kind)}" fill="none" stroke="${stroke}" stroke-width="${e.kind === 'guard' ? 1.4 : 2}" ${e.kind === 'guard' ? 'stroke-dasharray="3 5"' : ''} marker-end="url(#${ghost ? 'arwg' : 'arw'})"/>`);
    }

    // Nodos
    for (const n of g.nodes) {
      const p = L.pos[n.id]; if (!p) continue;
      const s = svc(n); const c = KB.catById[cat(n)] || KB.catById.compute;
      const ghost = ghostIds.has(n.id);
      const touched = (opts.ghostTouched || []).includes(n.id);
      const cls = ['node', ghost ? 'ghost' : '', fresh.has(n.id) ? 'fresh' : '', opts.selected === n.id ? 'selected' : '', touched ? 'touched' : ''].join(' ');
      const label = n.label || s.name;
      const sub = n.note || s.desc;
      const abbr = s.abbr;
      const abbrSize = abbr.length > 4 ? 10 : abbr.length > 3 ? 11 : 13;
      out.push(`<g class="${cls}" data-id="${esc(n.id)}" transform="translate(${p.x},${p.y})">
        <rect class="card" width="${p.w}" height="${p.h}" rx="14" fill="${ghost ? '#1A1408' : '#131A2E'}" stroke="${ghost ? '#FF9900' : c.color}" stroke-opacity="${ghost ? 1 : 0.55}" stroke-width="${ghost ? 1.6 : 1.2}" ${ghost ? 'stroke-dasharray="5 4"' : ''}/>
        <rect x="8" y="9" width="40" height="40" rx="10" fill="${c.color}" fill-opacity="${ghost ? 0.35 : 0.9}"/>
        <text x="28" y="${29 + abbrSize / 3}" text-anchor="middle" fill="#fff" font-size="${abbrSize}" font-weight="800">${esc(abbr)}</text>
        <text x="58" y="26" fill="#F1F5F9" font-size="12.5" font-weight="650">${esc(trunc(label, 20))}</text>
        <text x="58" y="43" fill="#8A97B8" font-size="10">${esc(trunc(sub, 27))}</text>
        <title>${esc(label)} — ${esc(s.desc)}</title>
      </g>`);
    }
    if (opts.standalone) out.push('</svg>');
    return { svg: out.join('\n'), width: W, height: H };
  }

  function trunc(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

  // ───────────────────────── Exportación Mermaid ─────────────────────────
  function toMermaid(graph) {
    const lines = ['flowchart LR'];
    const groups = {};
    for (const n of graph.nodes) (groups[cat(n)] = groups[cat(n)] || []).push(n);
    for (const c of KB.CATEGORIES) {
      const list = groups[c.id]; if (!list) continue;
      lines.push(`  subgraph ${c.id}["${c.name}"]`);
      for (const n of list) lines.push(`    ${safe(n.id)}["${(n.label || svc(n).name).replace(/"/g, "'")}"]`);
      lines.push('  end');
    }
    for (const e of graph.edges) lines.push(`  ${safe(e.from)} ${e.kind === 'guard' ? '-.->' : '-->'} ${safe(e.to)}`);
    return lines.join('\n');
  }
  const safe = id => String(id).replace(/[^a-zA-Z0-9_]/g, '_');

  return { emptyGraph, computeEdges, applyServices, removeNode, layout, renderSVG, toMermaid };
});
