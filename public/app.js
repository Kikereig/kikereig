/* Flowbot – panel web (JS sin frameworks) */
'use strict';

// ---------- utilidades ----------
const $ = (s, r = document) => r.querySelector(s);
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}
async function api(method, url, body) {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200);
}
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const fmtTime = (ts) => ts ? new Date(ts).toLocaleString('es', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const fullName = (c) => [c.firstName, c.lastName].filter(Boolean).join(' ') || 'Sin nombre';
const chanLabel = { messenger: 'Messenger', instagram: 'Instagram', whatsapp: 'WhatsApp', simulator: 'Simulador' };
const chan = (c) => h('span', { class: 'chan ' + c }, chanLabel[c] || c);
const field = (label, input, hint) => h('label', { class: 'f' }, h('span', {}, label), input, hint && h('div', { class: 'hint', style: 'margin:4px 0 0' }, hint));
const options = (list, sel) => list.map(([v, l]) => h('option', { value: v, selected: v === sel }, l));

// ---------- estado global ----------
const S = { flows: [], triggers: [], contacts: [], app: null, flowId: null, selNode: null, inboxId: null };
async function refresh() {
  [S.flows, S.triggers, S.contacts, S.app] = await Promise.all([
    api('GET', '/api/flows'), api('GET', '/api/triggers'), api('GET', '/api/contacts'), api('GET', '/api/state'),
  ]);
  const u = S.contacts.reduce((a, c) => a + (c.unread || 0), 0);
  $('#unreadBadge').textContent = u || '';
}

// ---------- router ----------
const views = {};
async function route() {
  const [v, arg] = location.hash.replace(/^#\/?/, '').split('/');
  const view = v || 'dashboard';
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === view));
  await refresh();
  const main = $('#view');
  main.replaceChildren();
  (views[view] || views.dashboard)(main, arg ? decodeURIComponent(arg) : null);
}
document.querySelectorAll('#nav a').forEach((a) => a.addEventListener('click', () => { location.hash = '#/' + a.dataset.view; }));
window.addEventListener('hashchange', route);

// ---------- tiempo real ----------
const live = new Set();
const es = new EventSource('/api/events');
['message', 'contact'].forEach((ev) => es.addEventListener(ev, (e) => {
  const data = JSON.parse(e.data);
  if (ev === 'contact') {
    const i = S.contacts.findIndex((c) => c.id === data.id);
    if (i >= 0) S.contacts[i] = data; else S.contacts.unshift(data);
  }
  live.forEach((fn) => fn(ev, data));
}));
const onLive = (fn) => { live.clear(); live.add(fn); };

// =====================================================================
// PANEL
// =====================================================================
views.dashboard = (main) => {
  onLive(() => {});
  const { totals, stats, settings } = S.app;
  const stat = (n, l) => h('div', { class: 'card stat' }, h('div', { class: 'n' }, n), h('div', { class: 'l' }, l));
  const connected = [settings.pageAccessToken && 'Messenger', (settings.instagramAccessToken || settings.pageAccessToken) && 'Instagram', settings.whatsappToken && 'WhatsApp'].filter(Boolean);
  main.append(h('div', { class: 'page' },
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, `Hola 👋 · ${settings.botName}`), h('div', { class: 'muted' }, 'Resumen de tu automatización de chat'))),
    h('div', { class: 'grid stats' },
      stat(totals.contacts, 'Contactos'), stat(totals.subscribed, 'Suscritos'), stat(totals.active24h, 'Activos (24 h)'),
      stat(stats.messagesIn, 'Mensajes recibidos'), stat(stats.messagesOut, 'Mensajes enviados'), stat(stats.flowsStarted, 'Flujos iniciados')),
    h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr;margin-top:16px' },
      h('div', { class: 'card' }, h('h2', {}, 'Flujos más usados'),
        S.flows.length ? h('table', {}, h('tr', {}, h('th', {}, 'Flujo'), h('th', {}, 'Ejecuciones')),
          [...S.flows].sort((a, b) => (b.runs || 0) - (a.runs || 0)).slice(0, 6).map((f) =>
            h('tr', {}, h('td', {}, h('a', { href: '#/flows/' + f.id }, f.name)), h('td', {}, f.runs || 0)))) : h('div', { class: 'empty' }, 'Sin flujos')),
      h('div', { class: 'card' }, h('h2', {}, 'Primeros pasos'),
        h('ol', { style: 'margin:0;padding-left:18px;line-height:2' },
          h('li', {}, 'Diseña tu conversación en ', h('a', { href: '#/flows' }, 'Flujos')),
          h('li', {}, 'Crea palabras clave en ', h('a', { href: '#/triggers' }, 'Disparadores')),
          h('li', {}, 'Pruébalo sin conectar nada en el ', h('a', { href: '#/simulator' }, 'Simulador')),
          h('li', {}, 'Conecta Instagram, Messenger o WhatsApp en ', h('a', { href: '#/settings' }, 'Ajustes'))),
        h('p', { class: 'muted small' }, 'Canales configurados: ', connected.length ? connected.join(', ') : 'ninguno todavía'))),
  ));
};

// =====================================================================
// CONSTRUCTOR DE FLUJOS
// =====================================================================
const NT = {
  message: { icon: '💬', label: 'Mensaje' },
  question: { icon: '❓', label: 'Pregunta' },
  action: { icon: '⚙️', label: 'Acción' },
  condition: { icon: '🔀', label: 'Condición' },
  delay: { icon: '⏱️', label: 'Espera' },
  goto: { icon: '↪️', label: 'Ir a otro flujo' },
};
const ACTIONS = [['add_tag', 'Añadir etiqueta'], ['remove_tag', 'Quitar etiqueta'], ['set_field', 'Guardar campo'], ['pause_bot', 'Pasar a humano (pausar bot)'], ['subscribe', 'Suscribir'], ['unsubscribe', 'Dar de baja']];
const CONDS = [['has_tag', 'Tiene la etiqueta'], ['field_equals', 'Campo es igual a'], ['field_set', 'Campo tiene valor']];

function outputs(n) {
  if (n.type === 'message') return (n.buttons || []).length ? n.buttons.map((b) => ({ port: 'btn:' + b.id, label: b.label || '(sin texto)', btn: true })) : [{ port: 'next', label: 'Siguiente' }];
  if (n.type === 'question') return [{ port: 'next', label: 'Tras la respuesta' }];
  if (n.type === 'condition') return [{ port: 'true', label: '✅ Sí' }, { port: 'false', label: '❌ No' }];
  if (n.type === 'goto') return [];
  return [{ port: 'next', label: 'Siguiente' }];
}
function getLink(n, port) {
  if (port.startsWith('btn:')) return n.buttons.find((b) => 'btn:' + b.id === port)?.next;
  return { next: n.next, true: n.nextTrue, false: n.nextFalse }[port];
}
function setLink(n, port, target) {
  if (port.startsWith('btn:')) { const b = n.buttons.find((x) => 'btn:' + x.id === port); if (b) b.next = target; }
  else n[{ next: 'next', true: 'nextTrue', false: 'nextFalse' }[port]] = target;
}
function preview(n) {
  switch (n.type) {
    case 'message': case 'question': return n.text || '(vacío)';
    case 'action': return (n.actions || []).map((a) => (ACTIONS.find((x) => x[0] === a.kind) || [, a.kind])[1] + (a.value ? `: ${a.value}` : '') + (a.field ? ` (${a.field})` : '')).join('\n') || '(sin acciones)';
    case 'condition': { const c = n.condition || {}; return `${(CONDS.find((x) => x[0] === c.kind) || [, '?'])[1]} ${c.field || ''} ${c.value || ''}`; }
    case 'delay': return `Esperar ${n.seconds || 0} s`;
    case 'goto': return '→ ' + (S.flows.find((f) => f.id === n.flowId)?.name || 'elige un flujo');
  }
  return '';
}
const newId = (p) => p + Math.random().toString(36).slice(2, 8);
function makeNode(type, x, y) {
  const n = { id: newId('n'), type, x: Math.round(x), y: Math.round(y), next: null };
  if (type === 'message') Object.assign(n, { text: 'Nuevo mensaje', buttons: [] });
  if (type === 'question') Object.assign(n, { text: '¿Cuál es tu email?', field: 'email', validate: 'email' });
  if (type === 'action') n.actions = [{ kind: 'add_tag', value: 'nueva-etiqueta' }];
  if (type === 'condition') Object.assign(n, { condition: { kind: 'has_tag', value: '' }, nextTrue: null, nextFalse: null });
  if (type === 'delay') n.seconds = 5;
  if (type === 'goto') n.flowId = '';
  return n;
}

views.flows = (main, flowId) => {
  onLive(() => {});
  if (!S.flows.length) { S.flowId = null; } else S.flowId = flowId && S.flows.some((f) => f.id === flowId) ? flowId : (S.flowId && S.flows.some((f) => f.id === S.flowId) ? S.flowId : S.flows[0].id);
  const flow = S.flows.find((f) => f.id === S.flowId);
  const save = debounce(async () => { await api('PUT', '/api/flows/' + flow.id, flow); }, 400);

  const list = h('div', { class: 'flowlist' },
    h('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:10px' }, h('b', {}, 'Flujos'),
      h('button', { class: 'btn sm primary', onclick: async () => {
        const name = prompt('Nombre del flujo', 'Nuevo flujo'); if (!name) return;
        const f = await api('POST', '/api/flows', { name }); location.hash = '#/flows/' + f.id;
      } }, '+ Nuevo')),
    S.flows.map((f) => h('div', { class: 'item' + (f.id === S.flowId ? ' active' : ''), onclick: () => { location.hash = '#/flows/' + f.id; } },
      h('span', {}, f.name), h('span', { class: 'muted small' }, f.runs || 0))));

  if (!flow) { main.append(h('div', { class: 'builder' }, list, h('div', { class: 'empty' }, 'Crea tu primer flujo'), h('div'))); return; }

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const canvas = h('div', { class: 'canvas' }, svg);
  const wrap = h('div', { class: 'canvas-wrap' });
  const inspector = h('div', { class: 'inspector' });

  const toolbar = h('div', { class: 'toolbar' },
    Object.entries(NT).map(([type, m]) => h('button', { class: 'btn sm', title: 'Añadir ' + m.label, onclick: () => {
      const n = makeNode(type, wrap.scrollLeft + 80 + Math.random() * 60, wrap.scrollTop + 120 + Math.random() * 60);
      flow.nodes.push(n); S.selNode = n.id; save(); draw(); inspect();
    } }, m.icon + ' ' + m.label)));
  wrap.append(toolbar, canvas);

  // --- dibujo ---
  function nodeEl(n) {
    const el = h('div', { class: `node t-${n.type}${S.selNode === n.id ? ' sel' : ''}`, 'data-id': n.id, style: `left:${n.x}px;top:${n.y}px` },
      h('div', { class: 'inport' }),
      h('div', { class: 'nh' }, NT[n.type].icon, ' ', NT[n.type].label, flow.startNodeId === n.id && h('span', { class: 'start' }, 'INICIO'),
        n.hits ? h('span', { class: 'muted', style: flow.startNodeId === n.id ? '' : 'margin-left:auto', title: 'Veces ejecutado' }, '· ' + n.hits) : null),
      h('div', { class: 'nb' }, preview(n)),
      outputs(n).map((o) => h('div', { class: 'out' + (o.btn ? ' btn-out' : '') }, o.label,
        h('span', { class: 'port' + (getLink(n, o.port) ? ' linked' : ''), 'data-port': o.port }))));
    return el;
  }
  function draw() {
    canvas.querySelectorAll('.node').forEach((e) => e.remove());
    flow.nodes.forEach((n) => canvas.append(nodeEl(n)));
    edges();
  }
  function portPos(el) {
    const r = el.getBoundingClientRect(), c = canvas.getBoundingClientRect();
    return { x: r.left - c.left + r.width / 2, y: r.top - c.top + r.height / 2 };
  }
  const curve = (a, b) => { const dx = Math.max(40, Math.abs(b.x - a.x) / 2); return `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`; };
  function edges() {
    svg.replaceChildren();
    flow.nodes.forEach((n) => outputs(n).forEach((o) => {
      const t = flow.nodes.find((x) => x.id === getLink(n, o.port));
      const p = canvas.querySelector(`.node[data-id="${n.id}"] .port[data-port="${o.port}"]`);
      if (!t || !p) return;
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', curve(portPos(p), { x: t.x - 2, y: t.y + 20 }));
      svg.append(path);
    }));
  }

  // --- interacción: mover nodos y conectar puertos ---
  canvas.addEventListener('mousedown', (e) => {
    const nodeDiv = e.target.closest('.node');
    const port = e.target.closest('.port');
    if (port && nodeDiv) {
      e.preventDefault();
      const n = flow.nodes.find((x) => x.id === nodeDiv.dataset.id);
      const start = portPos(port);
      const temp = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      temp.classList.add('temp'); svg.append(temp);
      const c = canvas.getBoundingClientRect();
      const move = (ev) => temp.setAttribute('d', curve(start, { x: ev.clientX - c.left, y: ev.clientY - c.top }));
      const up = (ev) => {
        document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up);
        const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.node');
        if (target && target.dataset.id !== n.id) setLink(n, port.dataset.port, target.dataset.id);
        else if (!target && Math.hypot(ev.clientX - c.left - start.x, ev.clientY - c.top - start.y) > 40) {
          const nn = makeNode('message', ev.clientX - c.left, ev.clientY - c.top - 20);
          flow.nodes.push(nn); setLink(n, port.dataset.port, nn.id); S.selNode = nn.id; inspect();
        } else if (!target) setLink(n, port.dataset.port, null);
        save(); draw();
      };
      document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
      return;
    }
    if (nodeDiv) {
      const n = flow.nodes.find((x) => x.id === nodeDiv.dataset.id);
      if (S.selNode !== n.id) { S.selNode = n.id; canvas.querySelectorAll('.node').forEach((x) => x.classList.toggle('sel', x === nodeDiv)); inspect(); }
      if (!e.target.closest('.nh')) return;
      const ox = e.clientX - n.x, oy = e.clientY - n.y;
      const move = (ev) => { n.x = Math.max(0, ev.clientX - ox); n.y = Math.max(0, ev.clientY - oy); nodeDiv.style.left = n.x + 'px'; nodeDiv.style.top = n.y + 'px'; edges(); };
      const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); save(); };
      document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
      return;
    }
    S.selNode = null; canvas.querySelectorAll('.node.sel').forEach((x) => x.classList.remove('sel')); inspect();
  });

  // --- inspector ---
  const changed = () => { save(); draw(); };
  const nodeOptions = (exclude) => [['', '— Fin del flujo —'], ...flow.nodes.filter((x) => x.id !== exclude).map((x) => [x.id, `${NT[x.type].icon} ${preview(x).slice(0, 30)}`])];
  const linkSelect = (n, port, label) => field(label, h('select', { onchange: (e) => { setLink(n, port, e.target.value || null); changed(); } }, options(nodeOptions(n.id), getLink(n, port) || '')));
  const textInput = (obj, key, attrs = {}) => h(attrs.multi ? 'textarea' : 'input', { value: obj[key] ?? '', placeholder: attrs.placeholder || '', oninput: (e) => { obj[key] = attrs.num ? Number(e.target.value) : e.target.value; changed(); }, type: attrs.multi ? null : attrs.num ? 'number' : 'text' });

  function inspect() {
    inspector.replaceChildren();
    const n = flow.nodes.find((x) => x.id === S.selNode);
    if (!n) {
      inspector.append(h('h2', {}, 'Ajustes del flujo'),
        field('Nombre', h('input', { value: flow.name, oninput: (e) => { flow.name = e.target.value; save(); } })),
        h('p', { class: 'muted small' }, 'Añade bloques con la barra superior. Arrastra desde el círculo ⚪ de la derecha de un bloque hasta otro para conectarlos (o suéltalo en vacío para crear un mensaje nuevo).'),
        h('p', { class: 'muted small' }, 'Variables: {{first_name}}, {{last_name}} y cualquier campo guardado, p. ej. {{email}}.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn', onclick: async () => { const copy = JSON.parse(JSON.stringify(flow)); delete copy.id; copy.name += ' (copia)'; copy.runs = 0; const f = await api('POST', '/api/flows', copy); location.hash = '#/flows/' + f.id; } }, 'Duplicar'),
          h('button', { class: 'btn danger', onclick: async () => { if (!confirm(`¿Eliminar el flujo "${flow.name}"?`)) return; await api('DELETE', '/api/flows/' + flow.id); S.flowId = null; location.hash = '#/flows'; route(); } }, 'Eliminar flujo')));
      return;
    }
    inspector.append(h('h2', {}, NT[n.type].icon + ' ' + NT[n.type].label));
    if (n.type === 'message' || n.type === 'question') inspector.append(field('Texto', textInput(n, 'text', { multi: true })));
    if (n.type === 'message') {
      inspector.append(h('b', { class: 'small' }, 'Botones de respuesta rápida'), h('div', { class: 'hint', style: 'margin:2px 0 8px' }, 'WhatsApp admite hasta 3 botones; Messenger/Instagram hasta 13.'));
      (n.buttons || []).forEach((b, i) => inspector.append(h('div', { class: 'sub' },
        h('div', { class: 'row', style: 'margin-bottom:6px' }, textInput(b, 'label', { placeholder: 'Texto del botón' }),
          h('button', { class: 'btn sm danger', onclick: () => { n.buttons.splice(i, 1); changed(); inspect(); } }, '✕')),
        h('select', { onchange: (e) => { b.next = e.target.value || null; changed(); } }, options(nodeOptions(n.id), b.next || '')),
        b.clicks ? h('div', { class: 'small muted', style: 'margin-top:4px' }, `${b.clicks} clics`) : null)));
      inspector.append(h('button', { class: 'btn sm', style: 'margin-bottom:12px', onclick: () => { n.buttons = n.buttons || []; n.buttons.push({ id: newId('b'), label: 'Opción', next: null }); changed(); inspect(); } }, '+ Añadir botón'));
      if (!(n.buttons || []).length) inspector.append(linkSelect(n, 'next', 'Después'));
    }
    if (n.type === 'question') {
      inspector.append(
        field('Guardar respuesta en el campo', textInput(n, 'field', { placeholder: 'email' })),
        field('Validación', h('select', { onchange: (e) => { n.validate = e.target.value; changed(); } }, options([['', 'Ninguna'], ['email', 'Email'], ['phone', 'Teléfono'], ['number', 'Número']], n.validate || ''))),
        field('Mensaje si no es válido', textInput(n, 'retryText', { placeholder: 'Ese formato no parece válido…' })),
        linkSelect(n, 'next', 'Después de responder'));
    }
    if (n.type === 'action') {
      (n.actions || []).forEach((a, i) => inspector.append(h('div', { class: 'sub' },
        h('div', { class: 'row', style: 'margin-bottom:6px' },
          h('select', { onchange: (e) => { a.kind = e.target.value; changed(); inspect(); } }, options(ACTIONS, a.kind)),
          h('button', { class: 'btn sm danger', onclick: () => { n.actions.splice(i, 1); changed(); inspect(); } }, '✕')),
        a.kind === 'set_field' && h('div', { style: 'margin-bottom:6px' }, textInput(a, 'field', { placeholder: 'nombre del campo' })),
        ['add_tag', 'remove_tag', 'set_field'].includes(a.kind) && textInput(a, 'value', { placeholder: a.kind === 'set_field' ? 'valor' : 'etiqueta' }))));
      inspector.append(h('button', { class: 'btn sm', style: 'margin-bottom:12px', onclick: () => { n.actions.push({ kind: 'add_tag', value: '' }); changed(); inspect(); } }, '+ Añadir acción'), linkSelect(n, 'next', 'Después'));
    }
    if (n.type === 'condition') {
      const c = n.condition = n.condition || { kind: 'has_tag' };
      inspector.append(field('Si el contacto…', h('select', { onchange: (e) => { c.kind = e.target.value; changed(); inspect(); } }, options(CONDS, c.kind))));
      if (c.kind !== 'has_tag') inspector.append(field('Campo', textInput(c, 'field', { placeholder: 'email' })));
      if (c.kind !== 'field_set') inspector.append(field(c.kind === 'has_tag' ? 'Etiqueta' : 'Valor', textInput(c, 'value')));
      inspector.append(linkSelect(n, 'true', '✅ Si se cumple'), linkSelect(n, 'false', '❌ Si no se cumple'));
    }
    if (n.type === 'delay') inspector.append(field('Segundos de espera', textInput(n, 'seconds', { num: true })), linkSelect(n, 'next', 'Después'));
    if (n.type === 'goto') inspector.append(field('Flujo de destino', h('select', { onchange: (e) => { n.flowId = e.target.value; changed(); } }, options([['', '— elige —'], ...S.flows.filter((f) => f.id !== flow.id).map((f) => [f.id, f.name])], n.flowId))));

    inspector.append(h('div', { class: 'row', style: 'margin-top:16px' },
      flow.startNodeId !== n.id && h('button', { class: 'btn sm', onclick: () => { flow.startNodeId = n.id; changed(); inspect(); } }, '🏁 Marcar como inicio'),
      h('button', { class: 'btn sm danger', onclick: () => {
        flow.nodes = flow.nodes.filter((x) => x.id !== n.id);
        flow.nodes.forEach((x) => { ['next', 'nextTrue', 'nextFalse'].forEach((k) => { if (x[k] === n.id) x[k] = null; }); (x.buttons || []).forEach((b) => { if (b.next === n.id) b.next = null; }); });
        if (flow.startNodeId === n.id) flow.startNodeId = flow.nodes[0]?.id || null;
        S.selNode = null; changed(); inspect();
      } }, 'Eliminar bloque')));
  }

  main.append(h('div', { class: 'builder' }, list, wrap, inspector));
  draw(); inspect();
};

// =====================================================================
// DISPARADORES
// =====================================================================
views.triggers = (main) => {
  onLive(() => {});
  const flowOpts = (sel, empty = '— elige —') => options([['', empty], ...S.flows.map((f) => [f.id, f.name])], sel);
  const setSetting = async (k, v) => { S.app.settings = await api('PUT', '/api/settings', { [k]: v }); toast('Guardado'); };

  const editor = h('div');
  function edit(t) {
    const d = t ? JSON.parse(JSON.stringify(t)) : { type: 'keyword', match: 'contains', keywords: [], flowId: S.flows[0]?.id || '', active: true };
    const kw = h('input', { value: (d.keywords || []).join(', '), placeholder: 'precio, info, catálogo' });
    const form = h('div', { class: 'card', style: 'margin-bottom:16px' },
      h('h2', {}, t ? 'Editar disparador' : 'Nuevo disparador'),
      h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr' },
        field('Cuándo', h('select', { onchange: (e) => { d.type = e.target.value; edit2(); } }, options([['keyword', 'Mensaje directo con palabra clave'], ['comment', 'Comentario en publicación (responder por DM)']], d.type))),
        field('Coincidencia', h('select', { onchange: (e) => { d.match = e.target.value; } }, options([['contains', 'Contiene'], ['exact', 'Es exactamente'], ['starts', 'Empieza por']], d.match)))),
      field('Palabras clave (separadas por coma)', kw),
      field('Iniciar flujo', h('select', { onchange: (e) => { d.flowId = e.target.value; } }, flowOpts(d.flowId))),
      h('div', { id: 'commentOpts' }),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: async () => {
          d.keywords = kw.value.split(',').map((x) => x.trim()).filter(Boolean);
          if (!d.keywords.length || !d.flowId) return toast('Añade palabras clave y un flujo');
          if (t) await api('PUT', '/api/triggers/' + t.id, d); else await api('POST', '/api/triggers', d);
          toast('Disparador guardado'); route();
        } }, 'Guardar'),
        h('button', { class: 'btn', onclick: () => editor.replaceChildren() }, 'Cancelar')));
    function edit2() {
      const box = form.querySelector('#commentOpts'); box.replaceChildren();
      if (d.type === 'comment') box.append(
        field('Respuesta pública al comentario (opcional)', h('input', { value: d.publicReply || '', oninput: (e) => { d.publicReply = e.target.value; } })),
        field('ID de la publicación (opcional, vacío = todas)', h('input', { value: d.postId || '', oninput: (e) => { d.postId = e.target.value.trim(); } })));
    }
    edit2();
    editor.replaceChildren(form);
  }

  main.append(h('div', { class: 'page' },
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Disparadores'), h('div', { class: 'muted' }, 'Qué inicia cada flujo')),
      h('button', { class: 'btn primary', onclick: () => edit() }, '+ Nuevo disparador')),
    editor,
    h('div', { class: 'card', style: 'margin-bottom:16px' },
      S.triggers.length ? h('table', {},
        h('tr', {}, h('th', {}, 'Tipo'), h('th', {}, 'Palabras clave'), h('th', {}, 'Flujo'), h('th', {}, 'Disparos'), h('th', {}, 'Estado'), h('th')),
        S.triggers.map((t) => h('tr', {},
          h('td', {}, t.type === 'comment' ? '💬 Comentario' : '✉️ Mensaje'),
          h('td', {}, h('span', { class: 'muted small' }, { contains: 'contiene', exact: 'exacto', starts: 'empieza' }[t.match] + ': '), (t.keywords || []).map((k) => h('span', { class: 'tag' }, k))),
          h('td', {}, S.flows.find((f) => f.id === t.flowId)?.name || h('span', { class: 'muted' }, '(eliminado)')),
          h('td', {}, t.fired || 0),
          h('td', {}, h('button', { class: 'pill ' + (t.active ? 'on' : 'off'), style: 'border:0;cursor:pointer', onclick: async () => { await api('PUT', '/api/triggers/' + t.id, { active: !t.active }); route(); } }, t.active ? 'Activo' : 'Pausado')),
          h('td', { style: 'text-align:right' }, h('button', { class: 'btn sm', onclick: () => edit(t) }, 'Editar'), ' ',
            h('button', { class: 'btn sm danger', onclick: async () => { if (confirm('¿Eliminar disparador?')) { await api('DELETE', '/api/triggers/' + t.id); route(); } } }, '✕')))))
        : h('div', { class: 'empty' }, 'Aún no hay disparadores')),
    h('div', { class: 'card' }, h('h2', {}, 'Respuestas por defecto'),
      h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr' },
        field('Mensaje de bienvenida (primer contacto)', h('select', { onchange: (e) => setSetting('defaultFlowId', e.target.value) }, flowOpts(S.app.settings.defaultFlowId, '— ninguno —'))),
        field('Respuesta cuando nada coincide', h('select', { onchange: (e) => setSetting('defaultReplyFlowId', e.target.value) }, flowOpts(S.app.settings.defaultReplyFlowId, '— no responder —'))))),
  ));
};

// =====================================================================
// BANDEJA DE ENTRADA (chat en vivo)
// =====================================================================
function bubble(m) {
  return h('div', { class: `msg ${m.direction}${m.agent ? ' agent' : ''}` }, m.text,
    h('div', { class: 'meta' }, fmtTime(m.at), m.agent ? ' · agente' : m.direction === 'out' ? ' · bot' : ''),
    m.error && h('div', { class: 'err' }, '⚠️ ' + m.error));
}

views.inbox = (main, id) => {
  S.inboxId = id || S.inboxId;
  const listEl = h('div', { class: 'convlist' });
  const chatEl = h('div', { class: 'chat' });
  const profEl = h('div', { class: 'profile' });
  let filter = 'all';

  function drawList() {
    const items = S.contacts.filter((c) => filter === 'all' || (filter === 'human' ? c.botPaused : c.unread))
      .sort((a, b) => (b.lastMessageAt || 0) - (a.lastMessageAt || 0));
    listEl.replaceChildren(
      h('div', { style: 'padding:12px' }, h('select', { onchange: (e) => { filter = e.target.value; drawList(); } }, options([['all', 'Todas las conversaciones'], ['unread', 'No leídas'], ['human', 'Asignadas a humano']], filter))),
      items.length ? items.map((c) => h('div', { class: 'conv' + (c.id === S.inboxId ? ' active' : ''), onclick: () => { location.hash = '#/inbox/' + c.id; } },
        h('div', { class: 'top' }, h('b', {}, fullName(c)), c.unread ? h('span', { class: 'badge' }, c.unread) : h('span', { class: 'muted small' }, fmtTime(c.lastMessageAt))),
        h('div', { class: 'row', style: 'gap:6px' }, chan(c.channel), c.botPaused && h('span', { class: 'chan' }, '🙋 humano')),
        h('div', { class: 'last' }, c.lastMessage || ''))) : h('div', { class: 'empty' }, 'No hay conversaciones'));
  }

  async function drawChat() {
    const c = S.contacts.find((x) => x.id === S.inboxId);
    if (!c) { chatEl.replaceChildren(h('div', { class: 'empty', style: 'margin:auto' }, 'Elige una conversación')); profEl.replaceChildren(); return; }
    const msgs = await api('GET', `/api/contacts/${c.id}/messages`);
    if (c.unread) { await api('POST', `/api/contacts/${c.id}/read`); c.unread = 0; drawList(); refreshBadge(); }
    const box = h('div', { class: 'msgs' }, msgs.map(bubble));
    const input = h('input', { placeholder: c.channel === 'whatsapp' ? 'Escribe… (WhatsApp: solo dentro de 24 h desde su último mensaje)' : 'Escribe una respuesta…' });
    const sendMsg = async () => { if (!input.value.trim()) return; const text = input.value; input.value = ''; await api('POST', `/api/contacts/${c.id}/send`, { text }); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendMsg(); });
    chatEl.replaceChildren(
      h('div', { class: 'chathead' }, h('div', {}, h('b', {}, fullName(c)), ' ', chan(c.channel)),
        h('button', { class: 'btn sm' + (c.botPaused ? ' primary' : ''), onclick: async () => { Object.assign(c, await api('PUT', '/api/contacts/' + c.id, { botPaused: !c.botPaused })); drawChat(); drawList(); } },
          c.botPaused ? '🤖 Reactivar bot' : '🙋 Tomar conversación')),
      box, h('div', { class: 'composer' }, input, h('button', { class: 'btn primary', onclick: sendMsg }, 'Enviar')));
    box.scrollTop = box.scrollHeight;
    drawProfile(c);
  }

  function drawProfile(c) {
    const tagIn = h('input', { placeholder: 'nueva etiqueta + Enter' });
    tagIn.addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter' || !tagIn.value.trim()) return;
      Object.assign(c, await api('PUT', '/api/contacts/' + c.id, { tags: [...new Set([...c.tags, tagIn.value.trim()])] })); drawProfile(c);
    });
    const flowSel = h('select', {}, options([['', '— iniciar flujo —'], ...S.flows.map((f) => [f.id, f.name])], ''));
    flowSel.addEventListener('change', async () => { if (flowSel.value) { await api('POST', `/api/contacts/${c.id}/flow`, { flowId: flowSel.value }); toast('Flujo enviado'); flowSel.value = ''; } });
    profEl.replaceChildren(
      h('h2', {}, fullName(c)),
      h('div', { class: 'small muted', style: 'margin-bottom:12px' }, `Desde ${fmtTime(c.createdAt)} · ${c.subscribed ? 'Suscrito' : 'Dado de baja'}`),
      h('b', { class: 'small' }, 'Etiquetas'),
      h('div', { style: 'margin:6px 0' }, c.tags.map((t) => h('span', { class: 'tag' }, t, h('button', { onclick: async () => { Object.assign(c, await api('PUT', '/api/contacts/' + c.id, { tags: c.tags.filter((x) => x !== t) })); drawProfile(c); } }, '×')))),
      tagIn,
      h('b', { class: 'small', style: 'display:block;margin-top:16px' }, 'Campos'),
      Object.keys(c.fields || {}).length ? h('table', {}, Object.entries(c.fields).map(([k, v]) => h('tr', {}, h('td', { class: 'muted small' }, k), h('td', { class: 'small' }, v)))) : h('div', { class: 'muted small' }, 'Sin datos'),
      h('div', { style: 'margin-top:16px' }, flowSel));
  }

  function refreshBadge() { $('#unreadBadge').textContent = S.contacts.reduce((a, x) => a + (x.unread || 0), 0) || ''; }

  onLive(async (ev, data) => {
    if (ev === 'message') {
      const c = S.contacts.find((x) => x.id === data.contactId);
      if (c) { c.lastMessage = data.text; c.lastMessageAt = data.at; }
      if (data.contactId === S.inboxId) {
        const box = chatEl.querySelector('.msgs');
        box?.querySelectorAll(`[data-mid="${data.id}"]`).forEach((x) => x.remove());
        const b = bubble(data); b.dataset.mid = data.id; box?.append(b); if (box) box.scrollTop = box.scrollHeight;
        if (data.direction === 'in') api('POST', `/api/contacts/${data.contactId}/read`).then(() => { if (c) c.unread = 0; });
      } else if (c && data.direction === 'in') c.unread = (c.unread || 0) + 1;
    }
    drawList(); refreshBadge();
  });

  main.append(h('div', { class: 'inbox' }, listEl, chatEl, profEl));
  drawList(); drawChat();
};

// =====================================================================
// CONTACTOS
// =====================================================================
views.contacts = (main) => {
  onLive(() => {});
  const allTags = [...new Set(S.contacts.flatMap((c) => c.tags))].sort();
  let q = '', tag = '';
  const body = h('div');
  function draw() {
    const items = S.contacts.filter((c) => (!tag || c.tags.includes(tag)) && (!q || (fullName(c) + ' ' + Object.values(c.fields || {}).join(' ')).toLowerCase().includes(q.toLowerCase())));
    body.replaceChildren(items.length ? h('table', {},
      h('tr', {}, h('th', {}, 'Nombre'), h('th', {}, 'Canal'), h('th', {}, 'Etiquetas'), h('th', {}, 'Campos'), h('th', {}, 'Suscrito'), h('th', {}, 'Última actividad'), h('th')),
      items.map((c) => h('tr', {},
        h('td', {}, h('a', { href: '#/inbox/' + c.id }, fullName(c))),
        h('td', {}, chan(c.channel)),
        h('td', {}, c.tags.map((t) => h('span', { class: 'tag' }, t))),
        h('td', { class: 'small' }, Object.entries(c.fields || {}).map(([k, v]) => h('div', {}, h('span', { class: 'muted' }, k + ': '), v))),
        h('td', {}, h('span', { class: 'pill ' + (c.subscribed ? 'on' : 'off') }, c.subscribed ? 'Sí' : 'No')),
        h('td', { class: 'small muted' }, fmtTime(c.lastMessageAt)),
        h('td', {}, h('button', { class: 'btn sm danger', onclick: async () => { if (confirm('¿Eliminar contacto y su historial?')) { await api('DELETE', '/api/contacts/' + c.id); route(); } } }, '✕')))))
      : h('div', { class: 'empty' }, 'No hay contactos. Escribe en el simulador para crear uno.'));
  }
  main.append(h('div', { class: 'page' },
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Contactos'), h('div', { class: 'muted' }, `${S.contacts.length} en total`)),
      h('a', { class: 'btn', href: '/api/contacts.csv' }, '⬇️ Exportar CSV')),
    h('div', { class: 'row', style: 'margin-bottom:12px' },
      h('input', { placeholder: 'Buscar por nombre o campo…', oninput: (e) => { q = e.target.value; draw(); } }),
      h('select', { style: 'max-width:220px', onchange: (e) => { tag = e.target.value; draw(); } }, options([['', 'Todas las etiquetas'], ...allTags.map((t) => [t, t])], ''))),
    h('div', { class: 'card' }, body)));
  draw();
};

// =====================================================================
// DIFUSIÓN
// =====================================================================
views.broadcast = (main) => {
  onLive(() => {});
  const allTags = [...new Set(S.contacts.flatMap((c) => c.tags))].sort();
  const text = h('textarea', { placeholder: 'Hola {{first_name}}, tenemos novedades…' });
  const tagSel = h('select', {}, options([['', 'Todos los suscritos'], ...allTags.map((t) => [t, 'Etiqueta: ' + t])], ''));
  const flowSel = h('select', {}, options([['', '— solo el mensaje —'], ...S.flows.map((f) => [f.id, f.name])], ''));
  const count = h('span', { class: 'muted small' });
  const upd = () => { count.textContent = `Se enviará a ${S.contacts.filter((c) => c.subscribed && (!tagSel.value || c.tags.includes(tagSel.value))).length} contactos`; };
  tagSel.addEventListener('change', upd); upd();
  main.append(h('div', { class: 'page' },
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Difusión'), h('div', { class: 'muted' }, 'Envía un mensaje a un segmento de contactos'))),
    h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr' },
      h('div', { class: 'card' },
        field('Mensaje', text), field('Audiencia', tagSel), field('Después, iniciar flujo (opcional)', flowSel),
        h('div', { class: 'row', style: 'justify-content:space-between' }, count,
          h('button', { class: 'btn primary', onclick: async (e) => {
            if (!text.value.trim()) return toast('Escribe un mensaje');
            if (!confirm('¿Enviar la difusión ahora?')) return;
            e.target.disabled = true;
            const b = await api('POST', '/api/broadcasts', { text: text.value, tag: tagSel.value, buttonsFlowId: flowSel.value });
            toast(`Enviado a ${b.count} contactos`); route();
          } }, 'Enviar ahora')),
        h('p', { class: 'small muted' }, '⚠️ Normas de Meta: fuera de la ventana de 24 h desde el último mensaje del usuario, Messenger/Instagram exigen etiquetas de mensaje y WhatsApp exige plantillas aprobadas. Úsalo para contactos activos o con plantillas.')),
      h('div', { class: 'card' }, h('h2', {}, 'Historial'),
        S.app.broadcasts.length ? h('table', {}, h('tr', {}, h('th', {}, 'Mensaje'), h('th', {}, 'Audiencia'), h('th', {}, 'Enviados'), h('th', {}, 'Fecha')),
          S.app.broadcasts.map((b) => h('tr', {}, h('td', {}, b.text.slice(0, 60)), h('td', {}, b.tag || 'Todos'), h('td', {}, b.count), h('td', { class: 'small muted' }, fmtTime(b.sentAt)))))
          : h('div', { class: 'empty' }, 'Aún no has enviado difusiones')))));
};

// =====================================================================
// SIMULADOR
// =====================================================================
views.simulator = (main) => {
  const session = 'demo';
  const find = () => S.contacts.find((c) => c.channel === 'simulator' && c.externalId === session);
  const box = h('div', { class: 'msgs' });
  const qr = h('div', { class: 'qr' });
  const input = h('input', { placeholder: 'Escribe como si fueras un cliente…' });
  const name = h('input', { value: localStorage.simName || 'Laura' });
  name.addEventListener('change', () => { localStorage.simName = name.value; });
  const sendText = async (text, payload) => { await api('POST', '/api/simulate', { text, payload, sessionId: session, name: name.value }); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && input.value.trim()) { sendText(input.value); input.value = ''; } });

  let lastButtons = [];
  function showQR() {
    const c = find();
    qr.replaceChildren(...(c?.state?.waiting === 'button' ? lastButtons : []).map((b) => h('button', { onclick: () => { qr.replaceChildren(); sendText(b.label, b.id); } }, b.label)));
    box.append(qr); box.scrollTop = box.scrollHeight;
  }
  async function load() {
    const c = find();
    const msgs = c ? await api('GET', `/api/contacts/${c.id}/messages`) : [];
    box.replaceChildren(...msgs.map(bubble));
    lastButtons = [...msgs].reverse().find((m) => m.direction === 'out')?.buttons || [];
    showQR();
  }
  onLive(async (ev, data) => {
    const c = find();
    if (ev === 'message' && c && data.contactId === c.id) {
      qr.remove(); box.append(bubble(data));
      if (data.direction === 'out') lastButtons = data.buttons || [];
      showQR();
    }
    if (ev === 'contact' && c && data.id === c.id) { showQR(); drawInfo(); }
  });

  const comment = h('input', { placeholder: 'Ej.: ¡Lo quiero!' });
  const info = h('div');
  function drawInfo() {
    const c = find();
    info.replaceChildren(c ? h('div', {},
      h('div', { class: 'small' }, h('b', {}, 'Etiquetas: '), c.tags.length ? c.tags.map((t) => h('span', { class: 'tag' }, t)) : h('span', { class: 'muted' }, 'ninguna')),
      h('div', { class: 'small', style: 'margin-top:6px' }, h('b', {}, 'Campos: '), Object.entries(c.fields).map(([k, v]) => `${k}=${v}`).join(', ') || h('span', { class: 'muted' }, 'ninguno')),
      h('div', { class: 'small', style: 'margin-top:6px' }, h('b', {}, 'Bot: '), c.botPaused ? '🙋 pausado (conversación con humano)' : '🤖 activo')) : h('div', { class: 'muted small' }, 'Aún no existe el contacto de prueba.'));
  }

  main.append(h('div', { class: 'page' },
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Simulador'), h('div', { class: 'muted' }, 'Prueba tus flujos sin conectar ninguna red social'))),
    h('div', { class: 'sim' },
      h('div', { class: 'phone' }, h('div', { class: 'chathead' }, '💬 ', S.app.settings.botName), box,
        h('div', { class: 'composer' }, input, h('button', { class: 'btn primary', onclick: () => { if (input.value.trim()) { sendText(input.value); input.value = ''; } } }, '➤'))),
      h('div', { class: 'grid' },
        h('div', { class: 'card' }, h('h2', {}, 'Cliente de prueba'), field('Nombre', name), info,
          h('button', { class: 'btn danger', style: 'margin-top:12px', onclick: async () => { await api('POST', '/api/simulate/reset', { sessionId: session }); await refresh(); load(); drawInfo(); toast('Conversación reiniciada'); } }, '↺ Reiniciar conversación')),
        h('div', { class: 'card' }, h('h2', {}, 'Simular comentario en una publicación'),
          h('p', { class: 'muted small' }, 'Si el comentario coincide con un disparador de tipo "comentario", el bot responde por mensaje privado.'),
          h('div', { class: 'row' }, comment, h('button', { class: 'btn', onclick: async () => {
            if (!comment.value.trim()) return;
            const r = await api('POST', '/api/simulate/comment', { text: comment.value, sessionId: session, name: name.value });
            toast(r.matched === false ? 'Ningún disparador coincide' : 'Comentario procesado → DM enviado'); comment.value = '';
          } }, 'Comentar'))),
        h('div', { class: 'card' }, h('h2', {}, 'Ideas para probar'),
          h('ul', { class: 'small', style: 'margin:0;padding-left:18px;line-height:1.9' },
            h('li', {}, 'Escribe "hola" para iniciar el flujo de bienvenida'),
            h('li', {}, 'Pulsa los botones de respuesta rápida'),
            h('li', {}, 'Introduce un email inválido para ver la validación'),
            h('li', {}, 'Escribe "baja" para darte de baja')))))));
  load(); drawInfo();
};

// =====================================================================
// AJUSTES
// =====================================================================
views.settings = (main) => {
  onLive(() => {});
  const s = { ...S.app.settings };
  const inp = (k, type = 'text', ph = '') => h('input', { type, value: s[k] || '', placeholder: ph, oninput: (e) => { s[k] = e.target.value.trim(); } });
  const webhook = location.origin + '/webhook';
  main.append(h('div', { class: 'page' },
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Ajustes'), h('div', { class: 'muted' }, 'Conecta tus canales de Meta')),
      h('button', { class: 'btn primary', onclick: async () => { S.app.settings = await api('PUT', '/api/settings', s); toast('Ajustes guardados'); } }, 'Guardar')),
    h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr' },
      h('div', { class: 'card' }, h('h2', {}, 'General'),
        field('Nombre del bot', inp('botName')),
        field('URL del webhook (pégala en Meta for Developers)', h('input', { value: webhook, readOnly: true, onclick: (e) => { e.target.select(); navigator.clipboard?.writeText(webhook); toast('Copiada'); } }), 'Debe ser HTTPS y pública (p. ej. con un dominio propio o un túnel).'),
        field('Token de verificación del webhook', inp('verifyToken')),
        field('Versión de Graph API', inp('graphVersion', 'text', 'v21.0'))),
      h('div', { class: 'card' }, h('h2', {}, 'Messenger e Instagram'),
        field('Page Access Token', inp('pageAccessToken', 'password', 'EAAG…'), 'Token de la página de Facebook vinculada (permisos pages_messaging, instagram_manage_messages, instagram_manage_comments).'),
        field('Instagram Access Token (opcional)', inp('instagramAccessToken', 'password'), 'Si lo dejas vacío se usa el Page Access Token.'),
        h('h2', { style: 'margin-top:20px' }, 'WhatsApp Cloud API'),
        field('Access Token', inp('whatsappToken', 'password')),
        field('Phone Number ID', inp('whatsappPhoneNumberId')))),
    h('div', { class: 'card', style: 'margin-top:16px' }, h('h2', {}, 'Cómo conectar'),
      h('ol', { class: 'small', style: 'margin:0;padding-left:18px;line-height:1.9' },
        h('li', {}, 'Crea una app en developers.facebook.com y añade los productos Messenger, Instagram y/o WhatsApp.'),
        h('li', {}, 'En Webhooks, usa la URL de arriba y el token de verificación. Suscríbete a: messages, messaging_postbacks, comments (Instagram), feed (Facebook) y messages (WhatsApp).'),
        h('li', {}, 'Genera los tokens de acceso, pégalos aquí y guarda.'),
        h('li', {}, 'Opcional: define META_APP_SECRET en el servidor para validar la firma de cada webhook y ADMIN_PASSWORD para proteger este panel.'))),
  ));
};

route();
