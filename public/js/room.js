// Entrar/sair da sala. Áudio, vídeo, tela e quem está na sala vêm do LiveKit
// (cada um manda a câmera uma vez pro servidor, que distribui); chat, reações
// e apontador vão pelo Socket.io. Telas: entrada, sala e "Você saiu da sala".

import { dom, state } from './state.js';
import { ensureParticipant, attachCamera, attachVoice, attachScreen, removeParticipant, removeElements, setSharingScreen, setSpeaking, updateTile, renderParticipantsList } from './participants.js';
import { resetLayout } from './layout.js';
import { spawnReaction, spawnPointerPing, showToast, toggleCinemaMode, setHandButton, renderBar, copyRoomLink } from './controls.js';
import { savedDevices } from './devices.js';
import { syncMuteWarning } from './mute-warning.js';
import { t, tx, translateServerMessage } from './i18n.js';
import { appendChatMessage, clearChat, setTab } from './chat.js';
import { resetPanels, setPanel } from './panels.js';
import { startNetworkMonitor, stopNetworkMonitor, onNetworkSample } from './network-stats.js';
import { screenShareEnded, resetScreenShare } from './screen-share.js';
import { closeUserMenuFor, closeUserMenu } from './user-menu.js';
import { closePops, closeDialogs } from './menus.js';
import { closePopout } from './popout.js';
import { exitFull } from './fullscreen.js';
import { icon } from './icons.js';
import { playSound, quietFor } from './sounds.js';
import { applyLight } from './camera-light.js';
import { bindTranscriptSocket, resetTranscript, isTranscribing, recordChat } from './transcript.js';

const { Room, RoomEvent, Track, VideoPresets, ConnectionQuality } = window.LivekitClient;

const ROOM_ID_PATTERN = /^[a-zA-Z0-9_-]{1,40}$/;

// endereço com identidade própria (data-space no <html>, ex. /pcbr-nacional):
// as salas dele são separadas destas, e a última sala usada também
const SPACE = document.documentElement.dataset.space;
const LAST_ROOM_KEY = SPACE ? `golive-last-room:${SPACE}` : 'golive-last-room';
const NAME_KEY = 'golive-last-name';

// ---------- telas ----------

function show(screen) {
  dom.joinSection.hidden = screen !== 'entrada';
  dom.leftSection.hidden = screen !== 'saiu';
  dom.appEl.hidden = screen !== 'sala';
  dom.appEl.classList.toggle('active', screen === 'sala');
  document.body.classList.toggle('in-room', screen === 'sala');
}

// ---------- pre-fill: link de convite (?room=) tem prioridade, senão a última sala ----------
// (chamado em initRoom: o texto da dica depende do idioma já detectado)
function prefillJoinForm() {
  const params = new URLSearchParams(location.search);
  const fromLink = params.get('room');
  dom.roomInput.value = fromLink || localStorage.getItem(LAST_ROOM_KEY) || '';
  dom.nameInput.value = localStorage.getItem(NAME_KEY) || '';
  dom.roomHint.textContent = fromLink
    ? tx('Já veio preenchida pelo link. Não precisa mexer.', 'Filled in from the link. No need to change it.')
    : tx('Combinem um nome de sala, ou crie uma nova.', 'Agree on a room name, or create a new one.');
}

// ---------- conexão ----------
// Texto no topo da sala: "Conexão boa / instável / ruim" pela medição da rede
// (network-stats.js), e "Reconectando..." / "Conexão perdida" nas quedas.
let connKind = 'ok';
let lastTier = 'unknown';
const TIERS = { good: [['Conexão boa', 'Good connection'], 'ok'], fair: [['Conexão instável', 'Unstable connection'], 'warn'], poor: [['Conexão ruim', 'Poor connection'], 'bad'], unknown: [['Conectado', 'Connected'], 'ok'] };

function renderConn() {
  let label;
  let cls;
  let iconName = 'signal';
  if (connKind === 'reconnecting') { label = t('status.reconnecting'); cls = 'warn'; iconName = 'refresh-cw'; }
  else if (connKind === 'lost') { label = t('status.lost'); cls = 'bad'; iconName = 'wifi-off'; }
  else {
    const [pair, c] = TIERS[lastTier] || TIERS.unknown;
    label = tx(pair[0], pair[1]);
    cls = c;
    iconName = lastTier === 'poor' ? 'signal-low' : lastTier === 'fair' ? 'signal-medium' : 'signal';
  }
  dom.connEl.className = `room__conn only-desk is-${cls}`;
  dom.connEl.innerHTML = `${icon(iconName)}<span>${label}</span>`;
}

function setConnectionState(kind) {
  connKind = kind;
  renderConn();
  if (kind === 'reconnecting') showToast(t('status.reconnecting'), { icon: 'refresh-cw', id: 'conn', sticky: true });
  else if (kind === 'lost') showToast(t('status.lost'), { icon: 'wifi-off', id: 'conn', red: true, sticky: true });
  else dom.toastLayer.querySelector('[data-id="conn"]')?.remove();
}

// O passe (ticket) vem junto com o token do LiveKit: é ele que diz ao servidor
// em que sala e com que nome eu entro no chat.
function joinSocketRoom() {
  if (!state.roomId || !state.ticket) return;
  state.socket.emit('join-room', { ticket: state.ticket, transcribing: isTranscribing() });
}

function setJoinButton(label, disabled) {
  dom.joinBtn.disabled = disabled;
  dom.joinBtn.querySelector('span').textContent = label;
}

async function fetchToken() {
  const res = await fetch('/api/livekit-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ roomId: state.roomId, name: state.myName, space: SPACE }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.token) throw new Error(body.message || '');
  return body;
}

// 'local' é a chave do meu quadro; os outros são conhecidos pela identity
function keyOf(participant) {
  return participant.isLocal ? 'local' : participant.identity;
}

function ensureRemote(participant) {
  return ensureParticipant(participant.identity, { name: participant.name || participant.identity.slice(0, 6) });
}

// Mic, câmera e tela de cada um saem direto das publicações do LiveKit.
function syncParticipant(participant) {
  const key = keyOf(participant);
  const p = state.participants.get(key);
  if (!p) return;
  const live = (source) => {
    const pub = participant.getTrackPublication(source);
    return !!pub && !pub.isMuted;
  };
  p.mic = live(Track.Source.Microphone);
  p.cam = live(Track.Source.Camera);
  // atributos que cada um publica de si (ver toggleHand e transcript.js)
  const attrs = participant.attributes || {};
  p.hand = Number(attrs.hand) || 0;
  p.ata = attrs.ata || '';
  const sharing = !!participant.getTrackPublication(Track.Source.ScreenShare);
  if (sharing && !p.sharingScreen && key !== 'local') playSound('screen');
  if (sharing !== p.sharingScreen) setSharingScreen(key, sharing);
  updateTile(p);
  renderParticipantsList();
}

function routeTrack(key, source, track) {
  if (source === Track.Source.Camera) attachCamera(key, track);
  else if (source === Track.Source.Microphone) attachVoice(key, track);
  else if (source === Track.Source.ScreenShare) attachScreen(key, 'video', track);
  else if (source === Track.Source.ScreenShareAudio) attachScreen(key, 'audio', track);
}

// "Esconder o vídeo" (menu da pessoa) e "Só áudio" (Mais): além de esconder,
// para de receber a câmera dessa pessoa (o LiveKit deixa de mandar pra mim).
export function applyVideoHidden(p) {
  state.room?.remoteParticipants.get(p.peerId)
    ?.getTrackPublication(Track.Source.Camera)
    ?.setEnabled(!(p.videoHidden || state.audioOnly));
}

// O navegador pode bloquear som antes de um toque na página; o LiveKit avisa
// e a gente libera no próximo toque (ou no botão do aviso).
function unlockAudio(room) {
  if (room.canPlaybackAudio) { dom.toastLayer.querySelector('[data-id="audio"]')?.remove(); return; }
  const start = () => room.startAudio().catch(() => {});
  document.addEventListener('pointerdown', start, { once: true });
  showToast(tx('Toque em qualquer lugar pra ouvir a sala', 'Tap anywhere to hear the room'), {
    icon: 'volume-2', id: 'audio', holdMs: 15000,
    actions: [{ label: tx('Ouvir', 'Listen'), primary: true, run: start }],
  });
}

function wireRoom(room) {
  room
    .on(RoomEvent.ParticipantConnected, (participant) => {
      const p = ensureRemote(participant);
      showToast(t('toast.joined', { name: p.name }), { icon: 'log-in' });
      playSound('join');
      syncParticipant(participant);
    })
    .on(RoomEvent.ParticipantDisconnected, (participant) => {
      const p = state.participants.get(participant.identity);
      if (p) { showToast(t('toast.left', { name: p.name }), { icon: 'log-out' }); playSound('leave'); }
      closeUserMenuFor(participant.identity);
      removeParticipant(participant.identity);
    })
    .on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
      const p = ensureRemote(participant);
      routeTrack(participant.identity, track.source, track);
      if (track.source === Track.Source.Camera) applyVideoHidden(p);
      syncParticipant(participant);
    })
    .on(RoomEvent.TrackUnsubscribed, (track, publication, participant) => {
      routeTrack(participant.identity, track.source, null);
      syncParticipant(participant);
    })
    .on(RoomEvent.TrackPublished, (publication, participant) => {
      ensureRemote(participant);
      syncParticipant(participant);
    })
    .on(RoomEvent.TrackUnpublished, (publication, participant) => syncParticipant(participant))
    .on(RoomEvent.TrackMuted, (publication, participant) => syncParticipant(participant))
    .on(RoomEvent.TrackUnmuted, (publication, participant) => syncParticipant(participant))
    .on(RoomEvent.LocalTrackPublished, (publication, participant) => {
      if (publication.source === Track.Source.Camera) { attachCamera('local', publication.track); applyLight(); }
      if (publication.source === Track.Source.ScreenShare) attachScreen('local', 'video', publication.track);
      syncParticipant(participant);
    })
    .on(RoomEvent.LocalTrackUnpublished, (publication, participant) => {
      if (publication.source === Track.Source.Camera) attachCamera('local', null);
      // inclusive pelo botão nativo "Parar de compartilhar" do navegador
      if (publication.source === Track.Source.ScreenShare) screenShareEnded();
      syncParticipant(participant);
    })
    .on(RoomEvent.ParticipantAttributesChanged, (changed, participant) => {
      const before = state.participants.get(keyOf(participant))?.hand;
      syncParticipant(participant);
      const p = state.participants.get(keyOf(participant));
      if (!participant.isLocal && p?.hand && !before) {
        playSound('hand');
        showToast(t('hand.raised', { name: p.name }), {
          icon: 'hand',
          actions: [{ label: tx('Ver fila', 'See line'), primary: true, run: () => setPanel('people', true) }],
        });
      }
    })
    .on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      const talking = new Set(speakers.map(keyOf));
      state.participants.forEach((p, key) => {
        if (p.speaking !== talking.has(key)) setSpeaking(key, talking.has(key));
      });
    })
    .on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
      if (participant.isLocal) return;
      const p = state.participants.get(participant.identity);
      const lost = quality === ConnectionQuality.Lost;
      if (p && p.lost !== lost) { p.lost = lost; updateTile(p); }
    })
    .on(RoomEvent.AudioPlaybackStatusChanged, () => unlockAudio(room))
    // quedas de rede: o LiveKit reconecta sozinho, sem refazer a sala
    .on(RoomEvent.Reconnecting, () => setConnectionState('reconnecting'))
    .on(RoomEvent.Reconnected, () => setConnectionState('ok'))
    .on(RoomEvent.Disconnected, () => {
      if (state.room === room) setConnectionState('lost'); // saída normal já limpou state.room
    });
}

async function joinRoom() {
  if (dom.joinBtn.disabled) return; // já tem um "Entrando..." em andamento

  // minúsculo: "Galera" e "galera" eram salas diferentes
  const roomId = dom.roomInput.value.trim().toLowerCase();
  if (!roomId) { dom.roomInput.focus(); return showToast(t('alert.noRoom')); }
  if (!ROOM_ID_PATTERN.test(roomId)) return showToast(t('alert.invalidRoom'), { holdMs: 7000 });

  setJoinButton(t('join.loading'), true);
  dom.rejoinBtn.disabled = true;

  state.roomId = roomId;
  const typedName = dom.nameInput.value.trim();
  state.myName = typedName.slice(0, 40) || t('participant.anonymous');
  // microfone/câmera/saída escolhidos numa chamada anterior (se ainda plugados)
  const devices = await savedDevices();

  localStorage.setItem(LAST_ROOM_KEY, state.roomId);
  if (typedName) localStorage.setItem(NAME_KEY, typedName);

  // Entra sem pedir câmera nem mic: o navegador só pergunta quando a pessoa
  // ligar um deles (ver controls.js).
  const room = new Room({
    adaptiveStream: true, // cada vídeo chega no tamanho em que está sendo mostrado (e pausa escondido)
    dynacast: true, // camada de câmera que ninguém está vendo para de ser enviada
    videoCaptureDefaults: { resolution: VideoPresets.h720.resolution, ...(devices.videoinput && { deviceId: devices.videoinput }) },
    ...(devices.audioinput && { audioCaptureDefaults: { deviceId: devices.audioinput } }),
    ...(devices.audiooutput && { audioOutput: { deviceId: devices.audiooutput } }),
    publishDefaults: { videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360] },
  });
  state.room = room;
  wireRoom(room);

  try {
    const { url, token, identity, ticket } = await fetchToken();
    if (state.room !== room) return; // saiu enquanto esperava
    state.myId = identity;
    state.ticket = ticket;
    quietFor(2500); // quem já estava lá chega junto: sem tocar um som pra cada
    await room.connect(url, token);
  } catch (e) {
    if (state.room !== room) return;
    console.error('Não deu pra entrar na sala:', e);
    showToast(e.message ? translateServerMessage(e.message) : t('alert.joinErrorDefault'), { holdMs: 7000, red: true });
    leaveRoom({ to: 'entrada' });
    return;
  }
  if (state.room !== room) return;

  ensureParticipant('local', { name: state.myName, isLocal: true });
  // quem já estava na sala antes de mim
  room.remoteParticipants.forEach((participant) => {
    ensureRemote(participant);
    participant.trackPublications.forEach((pub) => {
      if (pub.track) routeTrack(participant.identity, pub.source, pub.track);
    });
    syncParticipant(participant);
  });

  document.querySelectorAll('.js-room-name').forEach((el) => { el.textContent = state.roomId; });
  show('sala');
  resetPanels();
  setTab('chat');
  renderBar();
  state.callStartedAt = Date.now();
  dom.callTimer.textContent = '0:00';
  setConnectionState('ok');
  startNetworkMonitor();
  unlockAudio(room);
  setJoinButton(t('join.button'), false);
  dom.rejoinBtn.disabled = false;

  // dica das regras de clique, só na primeira vez neste navegador
  if (!localStorage.getItem('golive-dica')) {
    localStorage.setItem('golive-dica', '1');
    const touch = matchMedia('(hover: none)').matches;
    setTimeout(() => showToast(touch ? tx('Dica: toque num quadro pra ampliar', 'Tip: tap a tile to enlarge it') : tx('Dica: 1 clique amplia · 2 cliques, tela cheia', 'Tip: 1 click enlarges · 2 clicks, fullscreen'), {
      icon: 'mouse-pointer-click', holdMs: 9000, actions: [{ label: tx('Entendi', 'Got it'), primary: true, run: () => {} }],
    }), 700);
  }

  bindTranscriptSocket(); // antes do join: o servidor responde se a sala já está transcrevendo
  joinSocketRoom();

  state.socket.on('reaction', ({ peerId: fromId, emoji }) => {
    const sender = state.participants.get(fromId);
    spawnReaction(emoji, sender?.name);
  });

  // apontador do outro lado — a posição já vem em % (ver app.js)
  state.socket.on('pointer', ({ peerId: fromId, x, y, sharer }) => {
    const sender = state.participants.get(fromId);
    // `sharer` = de quem é a tela apontada (pode haver várias)
    const sharerId = sharer === state.myId ? 'local' : sharer;
    spawnPointerPing(x, y, sender?.name, sharerId);
  });

  // mensagem de outra pessoa (a minha já foi desenhada na hora do envio)
  state.socket.on('chat-message', ({ peerId: fromId, name, text }) => {
    const author = name || state.participants.get(fromId)?.name;
    appendChatMessage({ name: author, text, own: false });
    recordChat({ name: author, text });
  });
}

// to: 'saiu' (clicou em Sair) | 'entrada' (deu erro ao entrar, ou "Ir pro início")
function leaveRoom({ to = 'saiu' } = {}) {
  const stayedMs = state.callStartedAt ? Date.now() - state.callStartedAt : 0;
  closePopout(); // o palco volta pra página antes de tudo ser desmontado
  exitFull();
  closePops();
  closeUserMenu();
  closeDialogs();
  resetTranscript(); // ainda com roomId: baixa o .txt se teve fala
  const leftRoom = state.roomId;
  state.roomId = '';
  resetScreenShare();
  const room = state.room;
  state.room = null; // antes do disconnect: o aviso de 'Disconnected' não é queda
  room?.disconnect(); // também para câmera, mic e tela
  state.myId = '';
  state.ticket = '';
  stopNetworkMonitor();
  state.socket.removeAllListeners('reaction');
  state.socket.removeAllListeners('pointer');
  state.socket.removeAllListeners('chat-message');
  state.socket.disconnect();

  state.participants.forEach(removeElements);
  state.participants.clear();
  state.nextColorIndex = 0;
  state.activeSharerId = null;
  state.micEnabled = false;
  state.micEverOn = false;
  syncMuteWarning(); // fecha a captura do aviso de mudo
  setHandButton(false);
  state.camEnabled = false;
  state.isScreenSharing = false;
  state.audioOnly = false;
  toggleCinemaMode(false); // não faz sentido sair da sala e a próxima ficar no escuro

  resetLayout();
  renderBar();
  renderParticipantsList();
  clearChat();
  state.callStartedAt = null;
  connKind = 'ok';
  dom.toastLayer.querySelectorAll('[data-id]').forEach((el) => el.remove());

  setJoinButton(t('join.button'), false);
  dom.rejoinBtn.disabled = false;
  if (to === 'saiu' && leftRoom) {
    const min = Math.round(stayedMs / 60000);
    dom.leftTime.textContent = min < 1 ? tx('Você ficou menos de um minuto', 'You stayed less than a minute')
      : min === 1 ? tx('Você ficou 1 minuto', 'You stayed 1 minute') : tx(`Você ficou ${min} minutos`, `You stayed ${min} minutes`);
    show('saiu');
  } else {
    show('entrada');
  }

  state.socket.connect();
}

// ID de sala novo, tipo "k7x-p2m-q9r": 9 caracteres sorteados sem os que se
// confundem (0/o, 1/l/i) — dá pra ditar por telefone e é impossível de chutar.
function randomRoomId() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const chars = [...crypto.getRandomValues(new Uint8Array(9))].map((b) => abc[b % abc.length]).join('');
  return `${chars.slice(0, 3)}-${chars.slice(3, 6)}-${chars.slice(6)}`;
}

export function initRoom() {
  state.socket = io();

  // O Socket.io reconecta sozinho; o servidor esqueceu em que sala a gente
  // estava (só pro chat/reações), então reentra.
  state.socket.on('connect', joinSocketRoom);
  onNetworkSample((s) => { lastTier = s.tier; if (connKind === 'ok') renderConn(); });

  prefillJoinForm();
  show('entrada');
  // no celular o foco abriria o teclado por cima da tela de entrada
  if (matchMedia('(hover: hover)').matches) (dom.nameInput.value ? dom.roomInput : dom.nameInput).focus();

  dom.joinForm.addEventListener('submit', (e) => { e.preventDefault(); joinRoom(); });
  dom.createRoomBtn.onclick = () => {
    dom.roomInput.value = randomRoomId();
    dom.roomHint.textContent = tx('Sala nova criada. Entre e mande o link pra galera.', 'New room created. Join and send the link to your friends.');
    (dom.nameInput.value.trim() ? dom.joinBtn : dom.nameInput).focus();
  };
  document.querySelectorAll('.js-leave').forEach((b) => { b.onclick = () => leaveRoom(); });
  dom.rejoinBtn.onclick = () => joinRoom();
  dom.homeBtn.onclick = () => show('entrada');
  document.querySelectorAll('.js-copy').forEach((b) => { b.onclick = copyRoomLink; });
}
