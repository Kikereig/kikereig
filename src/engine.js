// Motor de automatización: recibe mensajes entrantes, aplica disparadores
// y ejecuta los nodos de los flujos.
const db = require('./db');
const channels = require('./channels');

const listeners = new Set();
const emit = (event, data) => listeners.forEach((fn) => fn(event, data));

const norm = (s) => (s || '').toString().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

function render(text, contact) {
  return (text || '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key) => {
    if (key === 'first_name') return contact.firstName || '';
    if (key === 'last_name') return contact.lastName || '';
    if (key === 'name') return [contact.firstName, contact.lastName].filter(Boolean).join(' ');
    return contact.fields?.[key] ?? '';
  });
}

function findOrCreateContact({ channel, externalId, firstName, lastName }) {
  const s = db.get();
  let c = s.contacts.find((x) => x.channel === channel && x.externalId === externalId);
  if (!c) {
    c = {
      id: db.uid('c_'), channel, externalId,
      firstName: firstName || 'Usuario', lastName: lastName || '',
      tags: [], fields: {}, botPaused: false, state: null,
      subscribed: true, createdAt: Date.now(), lastSeen: Date.now(), unread: 0,
    };
    s.contacts.push(c);
    emit('contact', c);
  }
  return c;
}

function logMessage(contact, direction, text, extra = {}) {
  const s = db.get();
  const m = { id: db.uid('m_'), contactId: contact.id, direction, text, at: Date.now(), ...extra };
  s.messages.push(m);
  if (s.messages.length > 20000) s.messages.splice(0, s.messages.length - 20000);
  if (direction === 'in') { s.stats.messagesIn++; contact.unread = (contact.unread || 0) + 1; contact.lastSeen = m.at; }
  else s.stats.messagesOut++;
  contact.lastMessageAt = m.at;
  contact.lastMessage = text;
  db.save();
  emit('message', m);
  return m;
}

async function sendToContact(contact, out, meta = {}) {
  const s = db.get();
  const msg = logMessage(contact, 'out', out.text, { buttons: (out.buttons || []).map((b) => ({ id: b.id, label: b.label })), ...meta });
  try {
    await channels.send(s.settings, contact, out);
  } catch (err) {
    msg.error = err.message;
    db.save();
    emit('message', msg);
    console.error('[envío]', err.message);
  }
  return msg;
}

const getFlow = (id) => db.get().flows.find((f) => f.id === id);

function startFlow(contact, flowId, meta = {}) {
  const flow = getFlow(flowId);
  if (!flow) return false;
  db.get().stats.flowsStarted++;
  flow.runs = (flow.runs || 0) + 1;
  contact.state = null;
  return runNode(contact, flow, flow.startNodeId || flow.nodes[0]?.id, meta);
}

function checkCondition(contact, cond) {
  const val = cond.kind === 'has_tag'
    ? contact.tags.includes(cond.value)
    : cond.kind === 'field_equals'
      ? norm(contact.fields?.[cond.field]) === norm(cond.value)
      : cond.kind === 'field_set'
        ? !!contact.fields?.[cond.field]
        : false;
  return cond.negate ? !val : val;
}

function applyAction(contact, a) {
  switch (a.kind) {
    case 'add_tag': if (a.value && !contact.tags.includes(a.value)) contact.tags.push(a.value); break;
    case 'remove_tag': contact.tags = contact.tags.filter((t) => t !== a.value); break;
    case 'set_field': contact.fields[a.field] = render(a.value, contact); break;
    case 'pause_bot': contact.botPaused = true; break;
    case 'unsubscribe': contact.subscribed = false; break;
    case 'subscribe': contact.subscribed = true; break;
  }
}

async function runNode(contact, flow, nodeId, meta = {}, depth = 0) {
  if (!nodeId || depth > 50) { contact.state = null; db.save(); return true; }
  const node = flow.nodes.find((n) => n.id === nodeId);
  if (!node) { contact.state = null; db.save(); return true; }
  node.hits = (node.hits || 0) + 1;

  switch (node.type) {
    case 'message': {
      const buttons = (node.buttons || []).filter((b) => b.label);
      await sendToContact(contact, { text: render(node.text, contact), buttons, commentId: meta.commentId }, { flowId: flow.id });
      if (buttons.length) {
        contact.state = { flowId: flow.id, nodeId: node.id, waiting: 'button' };
        db.save();
        return true;
      }
      return runNode(contact, flow, node.next, {}, depth + 1);
    }
    case 'question': {
      await sendToContact(contact, { text: render(node.text, contact), commentId: meta.commentId }, { flowId: flow.id });
      contact.state = { flowId: flow.id, nodeId: node.id, waiting: 'input' };
      db.save();
      return true;
    }
    case 'action':
      (node.actions || []).forEach((a) => applyAction(contact, a));
      db.save();
      emit('contact', contact);
      return runNode(contact, flow, node.next, meta, depth + 1);
    case 'condition':
      return runNode(contact, flow, checkCondition(contact, node.condition || {}) ? node.nextTrue : node.nextFalse, meta, depth + 1);
    case 'delay': {
      const ms = Math.max(0, Number(node.seconds) || 0) * 1000;
      contact.state = { flowId: flow.id, nodeId: node.id, waiting: 'delay' };
      db.save();
      setTimeout(() => {
        if (contact.state?.nodeId !== node.id) return; // otro flujo lo interrumpió
        contact.state = null;
        runNode(contact, flow, node.next, {}, 0);
      }, ms);
      return true;
    }
    case 'goto':
      return startFlow(contact, node.flowId);
    default:
      return runNode(contact, flow, node.next, meta, depth + 1);
  }
}

function matchKeywords(trigger, text) {
  const t = norm(text);
  return (trigger.keywords || []).some((k) => {
    const kw = norm(k);
    if (!kw) return false;
    if (trigger.match === 'exact') return t === kw;
    if (trigger.match === 'starts') return t.startsWith(kw);
    return t.includes(kw);
  });
}

const validators = {
  email: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
  phone: (v) => /^\+?[\d\s()-]{7,}$/.test(v),
  number: (v) => !isNaN(parseFloat(v)),
};

// Punto de entrada para todo mensaje entrante (de cualquier canal).
async function handleIncoming(input) {
  const isNew = !db.get().contacts.some((x) => x.channel === input.channel && x.externalId === input.externalId);
  if (isNew && !input.firstName && input.channel !== 'simulator') {
    const p = await channels.getProfile(db.get().settings, input.channel, input.externalId);
    if (p) Object.assign(input, p);
  }
  const contact = await processIncoming(input);
  db.save();
  emit('contact', contact);
  return contact;
}

async function processIncoming({ channel, externalId, firstName, lastName, text, payload }) {
  const contact = findOrCreateContact({ channel, externalId, firstName, lastName });
  logMessage(contact, 'in', text || payload || '');

  // Palabras de baja (requisito habitual de las plataformas)
  if (['stop', 'baja', 'unsubscribe'].includes(norm(text))) {
    contact.subscribed = false;
    contact.state = null;
    await sendToContact(contact, { text: 'Te has dado de baja. Escribe "alta" para volver a suscribirte.' });
    return contact;
  }
  if (norm(text) === 'alta') contact.subscribed = true;

  if (contact.botPaused) return contact;

  const st = contact.state;
  if (st) {
    const flow = getFlow(st.flowId);
    const node = flow?.nodes.find((n) => n.id === st.nodeId);
    if (flow && node && st.waiting === 'button') {
      const btn = (node.buttons || []).find((b) => b.id === payload || norm(b.label) === norm(text));
      if (btn) {
        btn.clicks = (btn.clicks || 0) + 1;
        contact.state = null;
        await runNode(contact, flow, btn.next);
        return contact;
      }
    } else if (flow && node && st.waiting === 'input') {
      const v = (text || '').trim();
      const check = validators[node.validate];
      if (check && !check(v)) {
        await sendToContact(contact, { text: node.retryText || 'Ese formato no parece válido, ¿puedes intentarlo de nuevo?' });
        return contact;
      }
      if (node.field) contact.fields[node.field] = v;
      contact.state = null;
      await runNode(contact, flow, node.next);
      return contact;
    }
  }

  const s = db.get();
  const trig = s.triggers.find((t) => t.active && t.type === 'keyword' && matchKeywords(t, text));
  if (trig) {
    trig.fired = (trig.fired || 0) + 1;
    await startFlow(contact, trig.flowId);
  } else if (!st && s.settings.defaultFlowId && !contact.greeted) {
    contact.greeted = true;
    await startFlow(contact, s.settings.defaultFlowId);
  } else if (s.settings.defaultReplyFlowId) {
    await startFlow(contact, s.settings.defaultReplyFlowId);
  }
  return contact;
}

// Comentario en una publicación (Instagram / Facebook): responde por DM.
async function handleComment({ channel, externalId, firstName, commentId, text, postId }) {
  const s = db.get();
  const trig = s.triggers.find((t) => t.active && t.type === 'comment'
    && (!t.postId || t.postId === postId) && matchKeywords(t, text));
  if (!trig) return null;
  trig.fired = (trig.fired || 0) + 1;
  const contact = findOrCreateContact({ channel, externalId, firstName });
  logMessage(contact, 'in', `💬 Comentario: ${text}`, { comment: true });
  await startFlow(contact, trig.flowId, { commentId });
  emit('contact', contact);
  if (trig.publicReply && channel !== 'simulator') {
    channels.replyToComment(s.settings, channel, commentId, trig.publicReply)
      .catch((err) => console.error('[respuesta pública]', err.message));
  }
  return contact;
}

async function broadcast({ text, tag, buttonsFlowId }) {
  const s = db.get();
  const targets = s.contacts.filter((c) => c.subscribed && (!tag || c.tags.includes(tag)));
  const b = { id: db.uid('bc_'), text, tag: tag || null, sentAt: Date.now(), count: targets.length };
  s.broadcasts.unshift(b);
  for (const c of targets) {
    await sendToContact(c, { text: render(text, c) }, { broadcastId: b.id });
    if (buttonsFlowId) await startFlow(c, buttonsFlowId);
  }
  db.save();
  return b;
}

module.exports = {
  handleIncoming, handleComment, sendToContact, startFlow, broadcast,
  onEvent: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
};
