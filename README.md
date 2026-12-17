# Flowbot

Plataforma de automatización de chat (tipo "chatbot marketing") para **Instagram, Facebook Messenger y WhatsApp**.
Node.js puro, sin dependencias.

## Funciones

- **Constructor visual de flujos**: bloques de mensaje (con botones de respuesta rápida), pregunta (guarda la respuesta en un campo y la valida), acción (etiquetas, campos, pasar a humano, alta/baja), condición, espera e ir a otro flujo. Para conectar bloques, arrastra desde el círculo de salida.
- **Disparadores**: palabras clave en mensajes directos y **comentario → DM** en publicaciones de Instagram/Facebook (con respuesta pública opcional).
- **Mensaje de bienvenida** y respuesta por defecto.
- **Bandeja de entrada en vivo**: el agente toma la conversación (el bot se pausa), responde y gestiona etiquetas y campos.
- **CRM de contactos**: etiquetas, campos personalizados, búsqueda y exportación CSV.
- **Difusión** por segmento de etiquetas.
- **Simulador** para probar los flujos sin conectar ninguna cuenta.
- Variables en los textos: `{{first_name}}`, `{{last_name}}`, `{{email}}`…
- Baja automática con "baja", "stop" o "unsubscribe".

## Uso

```bash
npm start            # http://localhost:3000
```

Variables de entorno opcionales:

| Variable | Uso |
|---|---|
| `PORT` | Puerto (por defecto 3000) |
| `ADMIN_PASSWORD` | Protege el panel con autenticación básica |
| `META_APP_SECRET` | Valida la firma `X-Hub-Signature-256` de los webhooks |
| `DATA_DIR` | Carpeta donde se guarda `db.json` |

## Conectar Meta

1. Crea una app en developers.facebook.com con Messenger, Instagram y/o WhatsApp.
2. Webhook: `https://TU-DOMINIO/webhook` con el token de verificación de **Ajustes**.
   Suscribe `messages`, `messaging_postbacks`, `comments` (Instagram), `feed` (Facebook) y `messages` (WhatsApp).
3. Pega los tokens en **Ajustes**.

> Normas de Meta: fuera de la ventana de 24 h solo se pueden enviar mensajes con etiquetas (Messenger/IG) o plantillas aprobadas (WhatsApp).

## Estructura

```
server.js          API REST, webhooks, SSE y archivos estáticos
src/engine.js      Motor de flujos y disparadores
src/channels.js    Envío a la Graph API (Messenger, Instagram, WhatsApp)
src/db.js          Almacenamiento JSON
public/            Panel web (HTML/CSS/JS)
```
