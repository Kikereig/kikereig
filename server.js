// Servidor HTTP sin dependencias: API, webhooks de Meta y panel web.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('./src/db');
const engine = require('./src/engine');

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const APP_SECRET = process.env.META_APP_SECRET || '';
const PUBLIC_DIR = path.join(__dirname, 'public');

db.load();

// ---------- utilidades ----------
const send = (res, status, data, headers = {}) => {
  const body = typeof data === 'string' ? data : JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': typeof data === 'string' ? 'text/plain; charset=utf-8' : 'application/json', ...headers });
  res.end(body);
};

const readBody = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  let size = 0;
  req.on('data', (c) => { size += c.length; if (size > 2e6) { reject(new Error('too large')); req.destroy(); } chunks.push(c); });
  req.on('end', () => resolve(Buffer.concat(chunks)));
  req.on('error', reject);
});

const parseJSON = (buf) => { try { return buf.length ? JSON.parse(buf.toString('utf8')) : {}; } catch { return null; } };

function authorized(req) {
  if (!ADMIN_PASSWORD) return true;
  const h = req.headers.authorization || '';
  if (!h.startsWith('Basic ')) return false;
  const pass = Buffer.from(h.slice(6), 'base64').toString().split(':').slice(1).join(':');
  const a = Buffer.from(pass), b = Buffer.from(ADMIN_PASSWORD);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function validSignature(req, raw) {
  if (!APP_SECRET) return true;
  const sig = req.headers['x-hub-signature-256'] || '';
  const expected = 'sha256=' + crypto.createHmac('sha256', APP_SECRET).update(raw).digest('hex');
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon' };
function serveStatic(req, res, pathname) {
  const file = path.normalize(path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname));
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, 'Forbidden');
  fs.readFile(file, (err, data) => {
    if (err) {
      return fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (e, html) => (e ? send(res, 404, 'Not found')
        : (res.writeHead(200, { 'Content-Type': MIME['.html'] }), res.end(html))));
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

// ---------- eventos en tiempo real (SSE) ----------
const clients = new Set();
engine.onEvent((event, data) => {
  const line = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  clients.forEach((res) => res.write(line));
});
setInterval(() => clients.forEach((res) => res.write(': ping\n\n')), 25000);

// ---------- webhooks de Meta ----------
async function handleMetaWebhook(body) {
  // Messenger / Instagram
  if (body.object === 'page' || body.object === 'instagram') {
    const channel = body.object === 'instagram' ? 'instagram' : 'messenger';
    for (const entry of body.entry || []) {
      for (const ev of entry.messaging || []) {
        if (ev.message?.is_echo) continue;
        const text = ev.message?.text || ev.postback?.title || '';
        const payload = ev.message?.quick_reply?.payload || ev.postback?.payload;
        if (!text && !payload) continue;
        await engine.handleIncoming({ channel, externalId: ev.sender.id, text, payload });
      }
      for (const ch of entry.changes || []) {
        const v = ch.value || {};
        if (ch.field === 'comments' && v.from) { // Instagram
          if (v.from.id === entry.id) continue; // ignorar comentarios propios
          await engine.handleComment({ channel: 'instagram', externalId: v.from.id, firstName: v.from.username, commentId: v.id, text: v.text, postId: v.media?.id });
        } else if (ch.field === 'feed' && v.item === 'comment' && v.verb === 'add' && v.from) { // Facebook
          if (v.from.id === entry.id) continue;
          await engine.handleComment({ channel: 'messenger', externalId: v.from.id, firstName: v.from.name, commentId: v.comment_id, text: v.message, postId: v.post_id });
        }
      }
    }
    return;
  }
  // WhatsApp Cloud API
  if (body.object === 'whatsapp_business_account') {
    for (const entry of body.entry || []) {
      for (const ch of entry.changes || []) {
        const v = ch.value || {};
        const profiles = Object.fromEntries((v.contacts || []).map((c) => [c.wa_id, c.profile?.name]));
        for (const m of v.messages || []) {
          const reply = m.interactive?.button_reply || m.interactive?.list_reply;
          const text = m.text?.body || reply?.title || m.button?.text || '';
          const payload = reply?.id || m.button?.payload;
          const [firstName, ...rest] = (profiles[m.from] || '').split(' ');
          await engine.handleIncoming({ channel: 'whatsapp', externalId: m.from, firstName: firstName || undefined, lastName: rest.join(' '), text, payload });
        }
      }
    }
  }
}

// ---------- CRUD genérico ----------
function crud(collection, prefix, url, method, body, res, fill = (x) => x) {
  const s = db.get();
  const list = s[collection];
  const id = url.split('/')[3];
  if (method === 'GET' && !id) return send(res, 200, list);
  if (method === 'POST' && !id) {
    const item = fill({ ...body, id: body.id || db.uid(prefix) });
    list.push(item); db.save();
    return send(res, 201, item);
  }
  const idx = list.findIndex((x) => x.id === id);
  if (idx < 0) return send(res, 404, { error: 'No encontrado' });
  if (method === 'GET') return send(res, 200, list[idx]);
  if (method === 'PUT') { list[idx] = { ...list[idx], ...body, id }; db.save(); return send(res, 200, list[idx]); }
  if (method === 'DELETE') { list.splice(idx, 1); db.save(); return send(res, 204, ''); }
  return send(res, 405, { error: 'Método no permitido' });
}

const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

// ---------- router ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;
  try {
    // Verificación del webhook (Meta)
    if (p === '/webhook' && req.method === 'GET') {
      const ok = url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === db.get().settings.verifyToken;
      return ok ? send(res, 200, url.searchParams.get('hub.challenge') || '') : send(res, 403, 'Token inválido');
    }
    if (p === '/webhook' && req.method === 'POST') {
      const raw = await readBody(req);
      if (!validSignature(req, raw)) return send(res, 401, 'Firma inválida');
      send(res, 200, 'EVENT_RECEIVED'); // responder rápido; procesar después
      const body = parseJSON(raw);
      if (body) handleMetaWebhook(body).catch((e) => console.error('[webhook]', e));
      return;
    }
    if (p === '/health') return send(res, 200, { ok: true });

    if (!authorized(req)) return send(res, 401, 'Autenticación requerida', { 'WWW-Authenticate': 'Basic realm="Panel"' });
    if (!p.startsWith('/api/')) return serveStatic(req, res, p);

    const raw = ['POST', 'PUT'].includes(req.method) ? await readBody(req) : Buffer.alloc(0);
    const body = parseJSON(raw);
    if (body === null) return send(res, 400, { error: 'JSON inválido' });
    const s = db.get();
    const parts = p.split('/'); // ['', 'api', recurso, id, sub]

    if (p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(': ok\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (p === '/api/state' && req.method === 'GET') {
      const now = Date.now();
      return send(res, 200, {
        settings: s.settings, stats: s.stats,
        totals: {
          contacts: s.contacts.length,
          subscribed: s.contacts.filter((c) => c.subscribed).length,
          active24h: s.contacts.filter((c) => now - (c.lastSeen || 0) < 864e5).length,
          unread: s.contacts.reduce((a, c) => a + (c.unread || 0), 0),
        },
        broadcasts: s.broadcasts.slice(0, 50),
      });
    }
    if (p === '/api/settings' && req.method === 'PUT') {
      s.settings = { ...s.settings, ...body }; db.save(true);
      return send(res, 200, s.settings);
    }
    if (parts[2] === 'flows') {
      return crud('flows', 'flow_', p, req.method, body, res, (f) => ({
        name: 'Nuevo flujo', startNodeId: 'n1',
        nodes: [{ id: 'n1', type: 'message', x: 60, y: 60, text: 'Hola {{first_name}}', buttons: [], next: null }], ...f,
      }));
    }
    if (parts[2] === 'triggers') {
      return crud('triggers', 't_', p, req.method, body, res, (t) => ({ type: 'keyword', match: 'contains', keywords: [], active: true, ...t }));
    }
    if (p === '/api/contacts.csv') {
      const fields = [...new Set(s.contacts.flatMap((c) => Object.keys(c.fields || {})))];
      const rows = [['id', 'canal', 'nombre', 'apellido', 'etiquetas', 'suscrito', 'creado', ...fields].map(csvCell).join(',')];
      s.contacts.forEach((c) => rows.push([c.id, c.channel, c.firstName, c.lastName, c.tags.join('|'), c.subscribed, new Date(c.createdAt).toISOString(), ...fields.map((f) => c.fields[f])].map(csvCell).join(',')));
      return send(res, 200, rows.join('\n'), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="contactos.csv"' });
    }
    if (parts[2] === 'contacts') {
      const id = parts[3];
      const contact = id && s.contacts.find((c) => c.id === id);
      if (!id && req.method === 'GET') return send(res, 200, [...s.contacts].sort((a, b) => (b.lastMessageAt || 0) - (a.lastMessageAt || 0)));
      if (!contact) return send(res, 404, { error: 'Contacto no encontrado' });
      if (parts[4] === 'messages') return send(res, 200, s.messages.filter((m) => m.contactId === id).slice(-300));
      if (parts[4] === 'send' && req.method === 'POST') {
        if (!body.text) return send(res, 400, { error: 'Texto vacío' });
        const m = await engine.sendToContact(contact, { text: body.text }, { agent: true });
        return send(res, 201, m);
      }
      if (parts[4] === 'flow' && req.method === 'POST') { await engine.startFlow(contact, body.flowId); return send(res, 200, contact); }
      if (parts[4] === 'read' && req.method === 'POST') { contact.unread = 0; db.save(); return send(res, 200, contact); }
      if (req.method === 'PUT') {
        const allowed = ['firstName', 'lastName', 'tags', 'fields', 'botPaused', 'subscribed'];
        allowed.forEach((k) => { if (k in body) contact[k] = body[k]; });
        if (body.botPaused === false) contact.state = null;
        db.save(); return send(res, 200, contact);
      }
      if (req.method === 'DELETE') {
        s.contacts = s.contacts.filter((c) => c.id !== id);
        s.messages = s.messages.filter((m) => m.contactId !== id);
        db.save(); return send(res, 204, '');
      }
      return send(res, 200, contact);
    }
    if (p === '/api/broadcasts' && req.method === 'POST') {
      if (!body.text) return send(res, 400, { error: 'Texto vacío' });
      return send(res, 201, await engine.broadcast(body));
    }
    // Simulador: un "canal" interno para probar los flujos sin conectar Meta
    if (p === '/api/simulate' && req.method === 'POST') {
      const c = await engine.handleIncoming({ channel: 'simulator', externalId: body.sessionId || 'demo', firstName: body.name || 'Tester', text: body.text, payload: body.payload });
      return send(res, 200, c);
    }
    if (p === '/api/simulate/comment' && req.method === 'POST') {
      const c = await engine.handleComment({ channel: 'simulator', externalId: body.sessionId || 'demo', firstName: body.name || 'Tester', commentId: 'sim', text: body.text });
      return send(res, 200, c || { matched: false });
    }
    if (p === '/api/simulate/reset' && req.method === 'POST') {
      const c = s.contacts.find((x) => x.channel === 'simulator' && x.externalId === (body.sessionId || 'demo'));
      if (c) { s.contacts = s.contacts.filter((x) => x !== c); s.messages = s.messages.filter((m) => m.contactId !== c.id); db.save(); }
      return send(res, 200, { ok: true });
    }
    return send(res, 404, { error: 'Ruta no encontrada' });
  } catch (err) {
    console.error(err);
    if (!res.headersSent) send(res, 500, { error: err.message });
  }
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`Panel en http://localhost:${PORT}  ·  Webhook: /webhook`));
}
module.exports = server;
