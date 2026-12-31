require('dotenv').config();

const express = require('express');
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { AccessToken, RoomServiceClient } = require('livekit-server-sdk');
const { Server } = require('socket.io');
const { rotasDoCofre, ROTA: ROTA_COFRE } = require('./cofre');

const PORT = process.env.PORT || 3000;
const ROOM_ID_PATTERN = /^[a-zA-Z0-9_-]{1,40}$/;
const MAX_NAME_LENGTH = 40;
const MAX_ROOM_SIZE = Number(process.env.MAX_ROOM_SIZE) || 30;
// Endereços com identidade própria (public/<espaço>/): mesmo app, outra cara.
// As salas de cada espaço ficam separadas das da Toca ("espaço:sala" por dentro;
// ':' não vale num ID digitado, então ninguém cai na sala do outro sem querer).
const SPACES = new Set(['pcbr-nacional']);

const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
const livekitConfigured = Boolean(LIVEKIT_URL && LIVEKIT_API_KEY && LIVEKIT_API_SECRET);
if (!livekitConfigured) {
  console.warn('LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET faltando: ninguém consegue entrar numa sala.');
}
// a API REST do LiveKit usa https no mesmo host do wss
const roomService = livekitConfigured
  ? new RoomServiceClient(LIVEKIT_URL.replace(/^ws/, 'http'), LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
  : null;

const app = express();
// Atrás de um proxy (o do Render, ou o Caddy na VPS): sem isso o rate limit
// enxerga todo mundo com o IP do proxy e bloqueia a sala inteira junta.
app.set('trust proxy', 1);
const server = http.createServer(app);
// mensagem do chat tem no máximo 500 letras e a fala da ata 2000: 16 KB sobra
// (o padrão do Socket.io é 1 MB, um convite pra entupir o servidor)
const io = new Server(server, { maxHttpBufferSize: 16 * 1024 });

// Cabeçalhos de segurança básicos. A CSP fica desligada na Toca, que ainda
// carrega coisas de CDN e tem <script> inline; os espaços próprios têm a deles.
app.use(helmet({ contentSecurityPolicy: false }));
// câmera, microfone e tela só pra esta página, nunca pra um iframe de fora
app.use((req, res, next) => {
  res.set('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=(), usb=()');
  next();
});

// CSP dos espaços próprios: só roda script que está no nosso servidor, e a
// página só conversa com ele e com o LiveKit. Mesmo que alguém consiga enfiar
// HTML num nome ou mensagem, o navegador não executa nem manda dados pra fora.
function livekitHosts() {
  // no LiveKit Cloud a chamada passa por endereços regionais do mesmo domínio
  const hosts = ['https://*.livekit.cloud', 'wss://*.livekit.cloud'];
  try {
    const { host, protocol } = new URL(LIVEKIT_URL);
    const tls = protocol === 'wss:' || protocol === 'https:';
    hosts.push(`${tls ? 'wss' : 'ws'}://${host}`, `${tls ? 'https' : 'http'}://${host}`);
  } catch (e) { /* LiveKit não configurado */ }
  return hosts;
}
const SPACE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: mediastream:",
  "worker-src 'self' blob:",
  `connect-src 'self' ${livekitHosts().join(' ')}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');
app.use(express.json({ limit: '2kb' }));
// espaços próprios são só por link: fora da pesquisa
app.use([...SPACES].map((space) => `/${space}`), (req, res, next) => {
  res.set('X-Robots-Tag', 'noindex, nofollow');
  res.set('Content-Security-Policy', SPACE_CSP);
  next();
});
app.use(ROTA_COFRE, rotasDoCofre()); // docs do PCBR, com senha
app.use(express.static(path.join(__dirname, 'public')));

function isValidRoomId(roomId) {
  return typeof roomId === 'string' && ROOM_ID_PATTERN.test(roomId);
}

// nome da sala por dentro (LiveKit e Socket.io): "sala" na Toca, "espaço:sala" nos outros
function isValidRoomKey(key) {
  if (typeof key !== 'string') return false;
  const [space, roomId, extra] = key.split(':');
  if (roomId === undefined) return isValidRoomId(space);
  return extra === undefined && SPACES.has(space) && isValidRoomId(roomId);
}

function sanitizeName(name) {
  if (typeof name !== 'string') return 'Alguém';
  return name.trim().slice(0, MAX_NAME_LENGTH) || 'Alguém';
}

// Passe do chat: junto com o token do LiveKit, o servidor entrega um passe
// assinado (sala + identidade + nome). Sem ele o Socket.io não deixa entrar
// na sala — senão bastava saber o ID pra ler o chat e a transcrição sem
// aparecer na lista nem contar no limite. Assinado (e não guardado em
// memória) pra continuar valendo depois de um reinício do servidor.
const TICKET_TTL_MS = 24 * 60 * 60 * 1000;

function signTicket(data) {
  const payload = Buffer.from(JSON.stringify({ ...data, exp: Date.now() + TICKET_TTL_MS })).toString('base64url');
  const sig = crypto.createHmac('sha256', LIVEKIT_API_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function readTicket(ticket) {
  if (typeof ticket !== 'string' || !livekitConfigured) return null;
  const [payload, sig] = ticket.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', LIVEKIT_API_SECRET).update(payload).digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.exp > Date.now() ? data : null;
  } catch (e) {
    return null;
  }
}

async function roomSize(roomId) {
  try {
    return (await roomService.listParticipants(roomId)).length;
  } catch (e) {
    return 0; // sala ainda não existe no LiveKit
  }
}

// Áudio e vídeo vão pelo LiveKit (SFU): cada pessoa manda a câmera UMA vez
// pro servidor deles, que distribui pra sala. Aqui só emitimos o token de
// entrada — a identidade é sorteada no servidor pra ninguém se passar por outro.
app.post('/api/livekit-token', rateLimit({ windowMs: 60_000, max: 30 }), async (req, res) => {
  const { name } = req.body || {};
  // mesma regra do navegador: o ID da sala não diferencia maiúscula
  const typed = typeof req.body?.roomId === 'string' ? req.body.roomId.toLowerCase() : '';
  if (!isValidRoomId(typed)) return res.status(400).json({ message: 'Sala inválida.' });
  const space = req.body?.space;
  if (space !== undefined && !SPACES.has(space)) return res.status(400).json({ message: 'Endereço inválido.' });
  const roomId = space ? `${space}:${typed}` : typed;
  if (!roomService) return res.status(503).json({ message: 'Servidor de mídia não configurado.' });

  if ((await roomSize(roomId)) >= MAX_ROOM_SIZE) {
    return res.status(403).json({ message: `Sala cheia (máx. ${MAX_ROOM_SIZE} pessoas).` });
  }

  // Express 4 não captura erro de handler async: sem esse try, uma falha aqui
  // derruba o processo inteiro em vez de só essa requisição.
  try {
    const identity = crypto.randomUUID();
    const displayName = sanitizeName(name);
    const token = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
      identity,
      name: displayName,
      ttl: '6h',
    });
    // canUpdateOwnMetadata: cada um publica de si a mão levantada e se está
    // entrando na ata (atributos do LiveKit, ver controls.js e transcript.js)
    token.addGrant({ room: roomId, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true, canUpdateOwnMetadata: true });
    const ticket = signTicket({ roomId, identity, name: displayName });
    res.json({ url: LIVEKIT_URL, token: await token.toJwt(), identity, ticket });
  } catch (e) {
    console.error('Falha ao gerar token do LiveKit:', e);
    res.status(500).json({ message: 'Não deu pra entrar na sala agora. Tenta de novo.' });
  }
});

// Quantas vezes cada pessoa pode mandar cada coisa: [máximo, em quantos ms].
// Folgado pra gente de verdade, curto pra quem quer inundar a sala.
const EVENT_LIMITS = {
  'join-room': [10, 10_000],
  reaction: [20, 5_000],
  pointer: [30, 5_000],
  'chat-message': [12, 5_000],
  'transcript-toggle': [6, 10_000],
  'transcript-line': [30, 10_000],
  'transcript-needs': [20, 10_000],
};

// Todo evento passa por aqui. O que chega do navegador é dado de estranho: se
// não for um objeto vira {}, senão um simples `null` derrubava o servidor
// (e todas as salas) na hora de ler os campos.
function listen(socket, event, handler) {
  const [max, windowMs] = EVENT_LIMITS[event];
  let count = 0;
  let resetAt = 0;
  socket.on(event, (data) => {
    const now = Date.now();
    if (now >= resetAt) { count = 0; resetAt = now + windowMs; }
    if (++count > max) return;
    handler(data && typeof data === 'object' ? data : {});
  });
}

const isPercent = (n) => typeof n === 'number' && n >= 0 && n <= 100; // NaN não passa

const transcribingRooms = new Set(); // salas com a transcrição ligada

// Socket.io fica só com o que não é mídia: chat, reações, apontador e transcrição.
// Quem entra/sai e o estado de mic/câmera/tela vêm do próprio LiveKit.
io.on('connection', (socket) => {
  // sala, identidade e nome vêm do passe assinado, não do que o cliente diz
  listen(socket, 'join-room', ({ ticket, transcribing }) => {
    const pass = readTicket(ticket);
    if (!pass || !isValidRoomKey(pass.roomId) || socket.data.roomId) return;
    const { roomId } = pass;
    // ninguém conectado nessa sala ainda = o servidor não sabe o estado dela
    // (acabou de reiniciar, ex: deploy no meio da chamada). Aí vale o que o
    // navegador que está voltando lembra — senão a transcrição parava calada.
    const unknownRoom = !io.sockets.adapter.rooms.get(roomId);
    socket.data.roomId = roomId;
    socket.data.peerId = pass.identity;
    socket.data.name = pass.name;
    socket.join(roomId);
    if (unknownRoom && transcribing === true && !transcribingRooms.has(roomId)) {
      transcribingRooms.add(roomId);
      io.to(roomId).emit('transcript-state', { on: true });
      return;
    }
    // sempre responde (ligado OU desligado): quem ficou fora um tempo pode ter
    // perdido o aviso de que desligaram
    socket.emit('transcript-state', { on: transcribingRooms.has(roomId) });
  });

  // reacao rapida (emoji flutuante) — limitada a um conjunto fixo pra evitar spam de texto arbitrário
  const ALLOWED_REACTIONS = new Set(['❤️', '😂', '😱', '👏', '👍']); // 👍 = joinha do PCBR
  listen(socket, 'reaction', ({ emoji }) => {
    const { roomId, peerId } = socket.data || {};
    if (!roomId || !ALLOWED_REACTIONS.has(emoji)) return;
    socket.to(roomId).emit('reaction', { peerId, emoji });
  });

  // apontador ao vivo — só repassa a posição (0-100, em %) pra sala, sem
  // guardar nada: é só um ping visual passageiro.
  // `sharer` = de quem é a tela apontada (pode haver mais de uma transmissão)
  listen(socket, 'pointer', ({ x, y, sharer }) => {
    const { roomId, peerId } = socket.data || {};
    if (!roomId || !isPercent(x) || !isPercent(y)) return;
    socket.to(roomId).emit('pointer', { peerId, x, y, sharer: typeof sharer === 'string' ? sharer.slice(0, 64) : undefined });
  });

  // chat de texto — sem histórico nenhum guardado no servidor (nem aqui,
  // nem em disco): só repassa pra sala, igual reaction/pointer. Quem manda
  // já desenha a própria mensagem na hora (ver app.js), então aqui só
  // repassa pros OUTROS (socket.to, não io.to).
  const MAX_CHAT_LENGTH = 500;
  listen(socket, 'chat-message', ({ text }) => {
    const { roomId, peerId } = socket.data || {};
    if (!roomId || typeof text !== 'string') return;
    const trimmed = text.trim().slice(0, MAX_CHAT_LENGTH);
    if (!trimmed) return;
    socket.to(roomId).emit('chat-message', { peerId, name: socket.data.name, text: trimmed });
  });

  // transcrição: cada navegador transcreve o PRÓPRIO microfone (Web Speech
  // API) e manda o texto pra cá; o servidor só repassa com o nome de quem
  // falou. Guarda apenas se a sala está transcrevendo (pra quem entra depois
  // já começar ligado), nunca o texto.
  listen(socket, 'transcript-toggle', ({ on }) => {
    const { roomId } = socket.data || {};
    if (!roomId) return;
    if (on) transcribingRooms.add(roomId); else transcribingRooms.delete(roomId);
    io.to(roomId).emit('transcript-state', { on: Boolean(on), by: socket.data.name });
  });

  const MAX_TRANSCRIPT_LENGTH = 2000;
  // celular não consegue se transcrever: diz que aceita que um computador da
  // sala escreva a fala dele (public/pcbr-nacional/js/ata-ajuda.js)
  listen(socket, 'transcript-needs', ({ on }) => { socket.data.needsScribe = on === true; });

  listen(socket, 'transcript-line', ({ text, from }) => {
    const { roomId, peerId } = socket.data || {};
    if (!roomId || !transcribingRooms.has(roomId) || typeof text !== 'string') return;
    const trimmed = text.trim().slice(0, MAX_TRANSCRIPT_LENGTH);
    if (!trimmed) return;
    if (from !== undefined) {
      // fala de outra pessoa: só de quem está nesta sala e pediu ajuda, e com o
      // nome que o servidor conhece (ninguém põe palavra na boca dos outros)
      const speaker = [...(io.sockets.adapter.rooms.get(roomId) || [])]
        .map((id) => io.sockets.sockets.get(id)?.data)
        .find((d) => d?.peerId === from && d.needsScribe);
      if (speaker) socket.to(roomId).emit('transcript-line', { peerId: from, name: speaker.name, text: trimmed });
      return;
    }
    socket.to(roomId).emit('transcript-line', { peerId, name: socket.data.name, text: trimmed });
  });

  // sala vazia: esquece que estava transcrevendo
  socket.on('disconnect', () => {
    const { roomId } = socket.data || {};
    if (roomId && !io.sockets.adapter.rooms.get(roomId)) transcribingRooms.delete(roomId);
  });
});

server.listen(PORT, () => {
  console.log(`GoLive Mini rodando em http://localhost:${PORT}`);
});

// encerramento gracioso (Render/Docker mandam SIGTERM em redeploy)
// io.close() derruba os sockets abertos: só server.close() esperava eles
// fecharem sozinhos (nunca fecham), e o processo velho ficava pendurado até ser
// morto à força. Assim os navegadores reconectam logo no servidor novo.
process.on('SIGTERM', () => {
  console.log('SIGTERM recebido, fechando servidor...');
  io.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
});
