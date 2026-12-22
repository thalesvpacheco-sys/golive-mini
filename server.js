require('dotenv').config();

const express = require('express');
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { AccessToken, RoomServiceClient } = require('livekit-server-sdk');
const { Server } = require('socket.io');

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
const io = new Server(server);

// Cabeçalhos de segurança básicos (CSP desligada: o front carrega o LiveKit e
// o Socket.io de CDN e usa inline <style>/<script type="module"> — travar isso
// pediria uma reescrita maior do front que não vale a pena agora).
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '2kb' }));
// espaços próprios são só por link: fora da pesquisa
app.use([...SPACES].map((space) => `/${space}`), (req, res, next) => {
  res.set('X-Robots-Tag', 'noindex, nofollow');
  next();
});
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

const transcribingRooms = new Set(); // salas com a transcrição ligada

// Socket.io fica só com o que não é mídia: chat, reações, apontador e transcrição.
// Quem entra/sai e o estado de mic/câmera/tela vêm do próprio LiveKit.
io.on('connection', (socket) => {
  // sala, identidade e nome vêm do passe assinado, não do que o cliente diz
  socket.on('join-room', ({ ticket, transcribing } = {}) => {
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
  socket.on('reaction', ({ emoji } = {}) => {
    const { roomId, peerId } = socket.data || {};
    if (!roomId || !ALLOWED_REACTIONS.has(emoji)) return;
    socket.to(roomId).emit('reaction', { peerId, emoji });
  });

  // apontador ao vivo — só repassa a posição (0-100, em %) pra sala; sem
  // guardar nada nem validar demais, é só um ping visual passageiro.
  // `sharer` = de quem é a tela apontada (pode haver mais de uma transmissão)
  socket.on('pointer', ({ x, y, sharer } = {}) => {
    const { roomId, peerId } = socket.data || {};
    if (!roomId || typeof x !== 'number' || typeof y !== 'number') return;
    socket.to(roomId).emit('pointer', { peerId, x, y, sharer: typeof sharer === 'string' ? sharer.slice(0, 64) : undefined });
  });

  // chat de texto — sem histórico nenhum guardado no servidor (nem aqui,
  // nem em disco): só repassa pra sala, igual reaction/pointer. Quem manda
  // já desenha a própria mensagem na hora (ver app.js), então aqui só
  // repassa pros OUTROS (socket.to, não io.to).
  const MAX_CHAT_LENGTH = 500;
  socket.on('chat-message', ({ text } = {}) => {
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
  socket.on('transcript-toggle', ({ on } = {}) => {
    const { roomId } = socket.data || {};
    if (!roomId) return;
    if (on) transcribingRooms.add(roomId); else transcribingRooms.delete(roomId);
    io.to(roomId).emit('transcript-state', { on: Boolean(on), by: socket.data.name });
  });

  const MAX_TRANSCRIPT_LENGTH = 2000;
  socket.on('transcript-line', ({ text } = {}) => {
    const { roomId, peerId } = socket.data || {};
    if (!roomId || !transcribingRooms.has(roomId) || typeof text !== 'string') return;
    const trimmed = text.trim().slice(0, MAX_TRANSCRIPT_LENGTH);
    if (!trimmed) return;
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
