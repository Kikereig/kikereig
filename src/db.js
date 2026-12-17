// Almacenamiento simple en un archivo JSON (suficiente para un MVP).
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const uid = (p = '') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function seed() {
  const welcome = {
    id: 'flow_bienvenida',
    name: 'Bienvenida',
    startNodeId: 'n1',
    nodes: [
      { id: 'n1', type: 'message', x: 40, y: 60, text: '¡Hola {{first_name}}! 👋 Gracias por escribirnos. ¿En qué te ayudo?',
        buttons: [
          { id: 'b1', label: 'Ver precios', next: 'n2' },
          { id: 'b2', label: 'Hablar con alguien', next: 'n5' },
        ], next: null },
      { id: 'n2', type: 'action', x: 360, y: 20, actions: [{ kind: 'add_tag', value: 'interesado' }], next: 'n3' },
      { id: 'n3', type: 'question', x: 640, y: 20, text: 'Genial. ¿A qué email te envío el catálogo?', field: 'email', validate: 'email', next: 'n4' },
      { id: 'n4', type: 'message', x: 920, y: 20, text: 'Perfecto, lo enviaremos a {{email}} ✅', buttons: [], next: null },
      { id: 'n5', type: 'action', x: 360, y: 240, actions: [{ kind: 'add_tag', value: 'soporte' }, { kind: 'pause_bot' }], next: 'n6' },
      { id: 'n6', type: 'message', x: 640, y: 240, text: 'Te paso con una persona del equipo. Te responderemos en breve 🙌', buttons: [], next: null },
    ],
  };
  return {
    settings: {
      botName: 'Mi Bot',
      defaultFlowId: 'flow_bienvenida',
      verifyToken: 'cambia-este-token',
      pageAccessToken: '',
      instagramAccessToken: '',
      whatsappToken: '',
      whatsappPhoneNumberId: '',
      graphVersion: 'v21.0',
    },
    flows: [welcome],
    triggers: [
      { id: 't1', type: 'keyword', match: 'contains', keywords: ['hola', 'info', 'precio'], flowId: 'flow_bienvenida', active: true },
      { id: 't2', type: 'comment', match: 'contains', keywords: ['quiero'], flowId: 'flow_bienvenida', publicReply: '¡Te enviamos un DM! 📩', active: true },
    ],
    contacts: [],
    messages: [],
    broadcasts: [],
    stats: { messagesIn: 0, messagesOut: 0, flowsStarted: 0 },
  };
}

let state;
function load() {
  try {
    state = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    state = seed();
    save(true);
  }
  return state;
}

let timer = null;
function save(now = false) {
  const write = () => {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(state, null, 2));
    fs.renameSync(DB_FILE + '.tmp', DB_FILE);
  };
  if (now) return write();
  clearTimeout(timer);
  timer = setTimeout(write, 200);
}

module.exports = { load, save, uid, get: () => state, seed };
