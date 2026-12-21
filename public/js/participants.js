// Tudo que mexe em participantes: os blocos de câmera e de tela do palco, e
// o escape de HTML pro nome exibido (defesa básica contra XSS via `name`).
// ONDE cada bloco aparece e em que tamanho é decidido em layout.js.

import { dom, state } from './state.js';
import { requestLayout, resetView, tileKey, onSpeaking } from './layout.js';
import { t } from './i18n.js';
import { loadVolumes } from './volumes.js';

// um SVG só por ícone (não um par on/off) — o traço da barra some via CSS
// quando o `<span>` pai tem a classe "on" (`.off-slash`, mesmo truque já
// usado nos botões do control-bar — ver style.css), então não precisamos
// manter duas cópias quase idênticas de cada ícone.
const MIC_ICON =
  '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="8" y1="22" x2="16" y2="22"/><line class="off-slash" x1="3" y1="3" x2="21" y2="21"/></svg>';
// desencaixar (vira mini janela) / encaixar de volta — botão que aparece no hover
const DOCK_BUTTON = () =>
  `<button type="button" class="tile-dock" title="${t('tile.float')}" aria-label="${t('tile.float')}"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><rect x="12" y="12" width="7" height="5" rx="1"/></svg></button>
  <span class="tile-resize" aria-hidden="true"></span>`;
const CAM_ICON =
  '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 8l4.5-2.5a1 1 0 0 1 1.5.9v11.2a1 1 0 0 1-1.5.9L15 16"/><rect x="2" y="6" width="13" height="12" rx="2"/><line class="off-slash" x1="1" y1="2" x2="23" y2="22"/></svg>';

const HAND_ICON =
  '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 11V6a2 2 0 0 0-4 0"/><path d="M14 10V4a2 2 0 0 0-4 0v2"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-6-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/></svg>';
// mesmo ícone do botão de transcrição: "na ata" (discreto) ou "fora da ata" (vermelho)
const ATA_ICON =
  '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M7 11h4"/><path d="M13 11h4"/><path d="M7 15h10"/></svg>';

// Reconstrói a lista do painel "Participantes" a partir do Map de estado —
// chamada sempre que alguém entra/sai ou muda mic/câmera (ver room.js/controls.js).
export function renderParticipantsList() {
  if (!dom.participantsList) return;
  dom.participantsList.innerHTML = '';
  // quem levantou a mão sobe pro topo, na ordem em que levantou (p.hand é o
  // horário); o resto segue a ordem de entrada
  const ordered = [...state.participants.values()].sort((a, b) => {
    if (a.hand && b.hand) return a.hand - b.hand;
    return (b.hand ? 1 : 0) - (a.hand ? 1 : 0);
  });
  ordered.forEach((p) => {
    const li = document.createElement('li');
    li.className = 'participant-row' + (p.speaking ? ' speaking' : '') + (p.muted ? ' locally-muted' : '') + (p.hand ? ' hand-raised' : '');
    li.dataset.peerId = p.peerId;
    li.dataset.local = p.isLocal ? 'true' : 'false';
    li.innerHTML = `
      <span class="avatar avatar-${p.color}">${escapeHtml(initialOf(p.name))}</span>
      <span class="name">${escapeHtml(p.name)}</span>
      <span class="hand-state" title="${t('hand.label')}">${HAND_ICON}</span>
      <span class="ata-state" data-ata="${p.ata || ''}" title="${t(p.ata === 'fail' ? 'transcript.statusFail' : 'transcript.statusOn')}">${ATA_ICON}</span>
      <span class="mic-state ${p.mic ? 'on' : ''}">${MIC_ICON}</span>
      <span class="cam-state ${p.cam ? 'on' : ''}">${CAM_ICON}</span>
    `;
    dom.participantsList.appendChild(li);
  });
  if (dom.participantsCount) dom.participantsCount.textContent = state.participants.size;
}

// Liga o anel verde de "tá falando" no bloco da câmera e destaca a linha
// correspondente no painel de participantes, se ele estiver aberto.
// Quem decide quem está falando é o LiveKit (ver room.js).
export function setSpeaking(peerId, speaking) {
  const p = state.participants.get(peerId);
  if (!p) return;
  p.speaking = speaking;
  p.tileEl.classList.toggle('speaking', speaking);
  onSpeaking(peerId, speaking);
  dom.participantsList?.querySelector(`li[data-peer-id="${peerId}"]`)?.classList.toggle('speaking', speaking);
}

export function ensureParticipant(peerId, opts = {}) {
  if (state.participants.has(peerId)) return state.participants.get(peerId);
  const idx = state.nextColorIndex++;
  // íris e ciano ficam bem longe uma da outra no círculo cromático, então
  // continuam distinguíveis inclusive pra quem tem daltonismo — diferente do
  // par roxo/rosa anterior, que era praticamente a mesma cor pra alguns tipos.
  const color = idx % 2 === 0 ? 'iris' : 'cyan';
  const name = opts.name || peerId.slice(0, 6);
  const tileEl = buildCamTile(peerId, color, name);
  const screenVideoEl = buildScreenVideo(peerId);
  const p = {
    peerId, color, name,
    cam: false, mic: false, sharingScreen: false, speaking: false,
    hand: 0, // horário em que levantou a mão (0 = abaixada)
    ata: '', // transcrição dessa pessoa: 'on' | 'fail' | '' (ver transcript.js)
    tileEl, videoEl: tileEl.querySelector('video'), lost: false,
    // a tela vem numa conexão própria (screen-share.js), então tem o próprio
    // <video> num bloco só dela: dá pra ver a tela e a câmera ao mesmo tempo.
    screenVideoEl,
    screenTileEl: buildScreenTile(peerId, name, screenVideoEl),
    isLocal: !!opts.isLocal,
    // a voz toca num <audio> só dela, fora do palco (ver attachVoice)
    audioEl: opts.isLocal ? null : buildVoiceAudio(),
    ...loadVolumes(name), // volume, streamVolume, muted — escolhidos no menu de botão direito
  };
  state.participants.set(peerId, p);
  dom.tiles.append(p.screenTileEl, tileEl);
  updateTile(p);
  maybeMergeBubbles();
  renderParticipantsList();
  return p;
}

function buildCamTile(peerId, color, name) {
  const el = document.createElement('div');
  el.className = 'tile tile-cam';
  el.dataset.kind = 'cam';
  el.dataset.key = tileKey('cam', peerId);
  el.dataset.peerId = peerId;
  el.dataset.local = peerId === 'local' ? 'true' : 'false';
  el.hidden = true;
  // sem câmera, o bloco mostra o avatar — igual ao Discord
  el.innerHTML = `
    <video autoplay playsinline muted></video>
    <div class="tile-avatar"><span class="avatar avatar-${color}">${escapeHtml(initialOf(name))}</span></div>
    <div class="tile-footer">
      <span class="tile-hand">${HAND_ICON}</span>
      <span class="tile-mic">${MIC_ICON}</span>
      <span class="tile-name">${escapeHtml(name)}</span>
    </div>
    <span class="tile-status" hidden>${t('status.connectionLost')}</span>
    ${DOCK_BUTTON()}
  `;
  return el;
}

function buildScreenTile(peerId, name, video) {
  const el = document.createElement('div');
  el.className = 'tile tile-screen';
  el.dataset.kind = 'screen';
  el.dataset.key = tileKey('screen', peerId);
  el.dataset.peerId = peerId;
  el.hidden = true;
  el.innerHTML = `
    <div class="tile-footer">
      <span class="tile-live">${t('tile.live')}</span>
      <span class="tile-name">${escapeHtml(name)}</span>
    </div>
    <span class="tile-status" hidden>${t('status.connectionLost')}</span>
    ${DOCK_BUTTON()}
  `;
  el.prepend(video);
  return el;
}

// Fora do palco de propósito: a janela separada (popout.js) move o palco de
// documento, e mover um elemento de mídia pausa ele — a voz não pode cair junto.
function buildVoiceAudio() {
  const el = document.createElement('audio');
  el.autoplay = true;
  el.hidden = true;
  document.body.appendChild(el);
  return el;
}

// O navegador pode recusar tocar som antes de um clique na página (ex: aba
// recarregada já dentro da sala). Tenta de novo no próximo clique/tecla.
function playVoice(el) {
  el.play().catch(() => {
    const retry = () => el.play().catch(() => {});
    document.addEventListener('pointerdown', retry, { once: true });
    document.addEventListener('keydown', retry, { once: true });
  });
}

function buildScreenVideo(peerId) {
  const el = document.createElement('video');
  el.autoplay = true;
  el.playsInline = true;
  el.muted = peerId === 'local'; // sua própria tela: você já ouve o som original
  return el;
}

// Cada faixa do LiveKit vai pro seu elemento: câmera no <video> do bloco,
// voz num <audio> só dela (com a câmera desligada não chega quadro de vídeo,
// e um <video> sem quadro não toca o áudio junto), tela no <video> da tela.
// track null = solta o que estava ali.
function swapTrack(p, slot, el, track) {
  if (p[slot] && p[slot] !== track) p[slot].detach(el);
  p[slot] = track;
  if (track) track.attach(el);
}

export function attachCamera(peerId, track) {
  const p = state.participants.get(peerId);
  if (p) swapTrack(p, 'camTrack', p.videoEl, track);
}

export function attachVoice(peerId, track) {
  const p = state.participants.get(peerId);
  if (!p?.audioEl) return;
  swapTrack(p, 'voiceTrack', p.audioEl, track);
  applyVolumes(p); // attach() mexe no muted do elemento
  if (track) playVoice(p.audioEl);
}

// kind: 'video' | 'audio' — a tela e o som dela chegam como faixas separadas
// e tocam juntas no mesmo <video>, com o volume da transmissão
export function attachScreen(peerId, kind, track) {
  const p = state.participants.get(peerId);
  if (!p) return;
  swapTrack(p, kind === 'video' ? 'screenTrack' : 'screenAudioTrack', p.screenVideoEl, track);
  applyVolumes(p);
  // o bloco da tela pode ainda estar escondido quando a faixa chega, e
  // autoplay não garante o play de um <video> que não está sendo desenhado.
  if (track) p.screenVideoEl.play().catch(() => {});
}

// Voz = <audio> da pessoa; transmissão = <video> da tela.
// Por serem elementos separados, cada um tem o próprio volume.
export function applyVolumes(p) {
  if (p.isLocal) return;
  p.audioEl.volume = p.volume;
  p.audioEl.muted = p.muted;
  p.screenVideoEl.volume = p.streamVolume;
  p.screenVideoEl.muted = false;
  p.tileEl.classList.toggle('locally-muted', p.muted);
  dom.participantsList?.querySelector(`li[data-peer-id="${p.peerId}"]`)?.classList.toggle('locally-muted', p.muted);
}

// Estado visual do bloco da câmera (vídeo ou avatar, mic cortado, queda de
// conexão). Se o bloco aparece ou some é o layout que decide.
export function updateTile(p) {
  // videoHidden = você escolheu não ver o vídeo dessa pessoa (menu do botão direito)
  p.tileEl.dataset.video = p.cam && !p.lost && !p.videoHidden ? 'on' : 'off';
  p.tileEl.classList.toggle('mic-off', !p.mic);
  p.tileEl.classList.toggle('hand-raised', Boolean(p.hand));
  p.tileEl.querySelector('.tile-status').hidden = !p.lost;
  p.screenTileEl.querySelector('.tile-status').hidden = !p.lost;
  requestLayout();
}

export function setSharingScreen(peerId, sharing) {
  const p = state.participants.get(peerId);
  if (!p) return;
  p.sharingScreen = sharing;

  // Várias pessoas podem transmitir ao mesmo tempo (cada uma vira um bloco);
  // a mais recente é a que ganha o foco automático.
  if (sharing) {
    state.activeSharerId = peerId;
    resetView();
  } else if (state.activeSharerId === peerId) {
    state.activeSharerId = nextSharer();
  }
  requestLayout();
}

function nextSharer() {
  return [...state.participants.values()].reverse().find((p) => p.sharingScreen)?.peerId ?? null;
}

export function markConnectionLost(peerId) {
  const p = state.participants.get(peerId);
  if (!p) return;
  p.lost = true;
  updateTile(p);
}

export function removeParticipant(peerId) {
  const p = state.participants.get(peerId);
  if (!p) return;
  onSpeaking(peerId, false);
  removeElements(p);
  state.participants.delete(peerId);
  if (state.activeSharerId === peerId) state.activeSharerId = nextSharer();
  maybeMergeBubbles();
  renderParticipantsList();
  requestLayout();
}

export function removeElements(p) {
  ['camTrack', 'voiceTrack', 'screenTrack', 'screenAudioTrack'].forEach((slot) => p[slot]?.detach());
  p.tileEl.remove();
  p.screenTileEl.remove();
  if (p.audioEl) {
    p.audioEl.srcObject = null;
    p.audioEl.remove();
  }
}

export function maybeMergeBubbles() {
  // a segunda pessoa entrando na sala = local + mais um participante
  dom.stageBubbles.classList.toggle('merged', state.participants.size >= 2);
}

// primeira letra do nome, em maiúscula — usado no avatar do painel de
// participantes, no bloco de quem está sem câmera e nas bolhas de reação (quem mandou o quê).
export function initialOf(name) {
  return (name || '?').trim().charAt(0).toUpperCase() || '?';
}

export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}
