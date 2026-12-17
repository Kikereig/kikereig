// Adaptadores de canal: cómo se envía un mensaje a cada plataforma.
// El canal "simulator" no sale de la app: se muestra en el simulador web.

async function graphPost(url, token, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Graph API ${res.status}: ${JSON.stringify(json.error || json)}`);
  return json;
}

// out = { text, buttons: [{id,label}] }
async function send(settings, contact, out) {
  const v = settings.graphVersion || 'v21.0';
  const buttons = out.buttons || [];

  if (contact.channel === 'messenger' || contact.channel === 'instagram') {
    const token = contact.channel === 'instagram'
      ? (settings.instagramAccessToken || settings.pageAccessToken)
      : settings.pageAccessToken;
    if (!token) throw new Error(`Falta el token de acceso para ${contact.channel}`);
    const message = { text: out.text };
    if (buttons.length) {
      message.quick_replies = buttons.slice(0, 13).map((b) => ({
        content_type: 'text', title: b.label.slice(0, 20), payload: b.id,
      }));
    }
    const recipient = out.commentId ? { comment_id: out.commentId } : { id: contact.externalId };
    return graphPost(`https://graph.facebook.com/${v}/me/messages`, token, {
      recipient, message, messaging_type: 'RESPONSE',
    });
  }

  if (contact.channel === 'whatsapp') {
    if (!settings.whatsappToken || !settings.whatsappPhoneNumberId) {
      throw new Error('Falta configurar WhatsApp (token y phone number id)');
    }
    const url = `https://graph.facebook.com/${v}/${settings.whatsappPhoneNumberId}/messages`;
    const body = buttons.length
      ? {
          messaging_product: 'whatsapp', to: contact.externalId, type: 'interactive',
          interactive: {
            type: 'button',
            body: { text: out.text },
            action: { buttons: buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id, title: b.label.slice(0, 20) } })) },
          },
        }
      : { messaging_product: 'whatsapp', to: contact.externalId, type: 'text', text: { body: out.text } };
    return graphPost(url, settings.whatsappToken, body);
  }

  // simulator: no hay nada que enviar fuera
  return { ok: true };
}

// Respuesta pública a un comentario (Instagram / Facebook).
async function replyToComment(settings, channel, commentId, text) {
  const v = settings.graphVersion || 'v21.0';
  const token = channel === 'instagram'
    ? (settings.instagramAccessToken || settings.pageAccessToken)
    : settings.pageAccessToken;
  if (!token || !commentId) return { ok: true, skipped: true };
  const edge = channel === 'instagram' ? 'replies' : 'comments';
  return graphPost(`https://graph.facebook.com/${v}/${commentId}/${edge}`, token, { message: text });
}

// Nombre del usuario (Messenger / Instagram no lo incluyen en el webhook).
async function getProfile(settings, channel, id) {
  const v = settings.graphVersion || 'v21.0';
  const token = channel === 'instagram' ? (settings.instagramAccessToken || settings.pageAccessToken) : settings.pageAccessToken;
  if (!token || !['messenger', 'instagram'].includes(channel)) return null;
  const fields = channel === 'instagram' ? 'name,username' : 'first_name,last_name';
  try {
    const res = await fetch(`https://graph.facebook.com/${v}/${id}?fields=${fields}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return null;
    const p = await res.json();
    if (channel === 'messenger') return { firstName: p.first_name, lastName: p.last_name };
    const [first, ...rest] = (p.name || p.username || '').split(' ');
    return first ? { firstName: first, lastName: rest.join(' ') } : null;
  } catch { return null; }
}

module.exports = { send, replyToComment, getProfile };
