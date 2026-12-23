// Tudo que mexe em participantes: os quadros de câmera e de tela do palco, a
// lista "Pessoas" com a fila de quem pediu a fala, e o escape de HTML do nome
// (defesa básica contra XSS via `name`). ONDE cada quadro aparece e em que
// tamanho é decidido em layout.js.

import { dom, state } from './state.js';
import { requestLayout, resetView, tileKey, onSpeaking } from './layout.js';
import { t, tx } from './i18n.js';
import { icon } from './icons.js';
import { loadVolumes } from './volumes.js';

// ---------- lista "Pessoas" ----------

const ago = (at) => {
  const m = Math.round((Date.now() - at) / 60000);
  return m < 1 ? tx('agora', 'now') : tx(`há ${m} min`, `${m} min ago`);
};

const avatarClass = (p) => `gl-avatar gl-avatar--${p.color}`;
const displayName = (p) => (p.isLocal ? `${p.name} (${t('participant.you')})` : p.name);

// Reconstrói a fila e a lista a partir do Map de estado — chamada sempre que
// alguém entra/sai ou muda mic/câmera/mão (ver room.js/controls.js).
export function renderParticipantsList() {
  if (!dom.participantsList) return;
  const all = [...state.participants.values()];
  const queue = all.filter((p) => p.hand).sort((a, b) => a.hand - b.hand);

  dom.queueList.innerHTML = queue.length
    ? queue.map((p, i) => `<div class="queue__item">
        <span class="queue__n num">${i + 1}</span>
        <span class="queue__name">${escapeHtml(p.isLocal ? 'Você' : p.name)}</span>
        ${p.isLocal ? `<button type="button" class="gl-btn gl-btn--ghost" data-lower>${tx('Baixar', 'Lower')}</button>` : `<span class="queue__when">${ago(p.hand)}</span>`}
      </div>`).join('')
    : `<p class="queue__empty">${tx('Ninguém pediu a fala.', 'Nobody asked to speak.')}</p>`;

  dom.participantsList.innerHTML = all.map((p) => {
    const camOn = p.cam && !p.videoHidden && !(state.audioOnly && !p.isLocal);
    const ata = p.ata === 'fail'
      ? `<span class="is-alert" title="${t('transcript.statusFail')}" aria-label="${tx('fora da transcrição', 'not in transcript')}">${icon('file-text')}</span>`
      : p.ata === 'on' ? `<span title="${t('transcript.statusOn')}" aria-label="${tx('na transcrição', 'in transcript')}">${icon('file-text')}</span>` : '';
    return `<button type="button" class="person${p.speaking ? ' is-speaking' : ''}" data-peer-id="${escapeHtml(p.peerId)}" aria-label="${escapeHtml(p.name)}: ${tx('opções', 'options')}">
        <span class="${avatarClass(p)}">${escapeHtml(initialOf(p.name))}</span>
        <span class="person__name">${escapeHtml(p.name)}${p.isLocal ? ` <span class="gl-muted">(${t('participant.you')})</span>` : ''}</span>
        <span class="person__state">
          ${p.hand ? `<span class="is-hand" aria-label="${t('hand.label')}">${icon('hand')}</span>` : ''}
          ${ata}
          ${p.muted ? `<span aria-label="${tx('silenciado pra você', 'muted for you')}">${icon('volume-x')}</span>` : ''}
          <span class="gl-meter person__meter" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
          <span class="person__mic${p.mic ? '' : ' is-alert'}" aria-label="${p.mic ? tx('microfone ligado', 'mic on') : tx('mudo', 'muted')}">${icon(p.mic ? 'mic' : 'mic-off')}</span>
          <span aria-label="${camOn ? tx('câmera ligada', 'camera on') : tx('sem vídeo', 'no video')}">${icon(camOn ? 'video' : 'video-off')}</span>
        </span>
        <span class="person__more" aria-hidden="true">${icon('ellipsis')}</span>
      </button>`;
  }).join('');

  document.querySelectorAll('.js-count').forEach((el) => { el.textContent = state.participants.size; });
}

// "há N min" da fila envelhece sozinho
setInterval(() => {
  if ([...state.participants.values()].some((p) => p.hand && !p.isLocal)) renderParticipantsList();
}, 30_000);

// Liga o anel vermelho de "tá falando" no quadro e na linha da lista.
// Quem decide quem está falando é o LiveKit (ver room.js).
export function setSpeaking(peerId, speaking) {
  const p = state.participants.get(peerId);
  if (!p) return;
  p.speaking = speaking;
  p.tileEl.classList.toggle('speaking', speaking);
  onSpeaking(peerId, speaking);
  dom.participantsList?.querySelector(`.person[data-peer-id="${CSS.escape(peerId)}"]`)?.classList.toggle('is-speaking', speaking);
}

export function ensureParticipant(peerId, opts = {}) {
  if (state.participants.has(peerId)) return state.participants.get(peerId);
  const idx = state.nextColorIndex++;
  // íris e ciano alternados (as duas bolhas do GoLive); você é sempre o neutro
  const color = opts.isLocal ? 'stone' : idx % 2 === 0 ? 'iris' : 'cyan';
  const name = opts.name || peerId.slice(0, 6);
  const isLocal = !!opts.isLocal;
  const tileEl = buildCamTile(peerId, color, name, isLocal);
  const screenVideoEl = buildScreenVideo(peerId);
  const p = {
    peerId, color, name, isLocal,
    cam: false, mic: false, sharingScreen: false, speaking: false,
    hand: 0, // horário em que levantou a mão (0 = baixada)
    ata: '', // ata dessa pessoa: 'on' | 'fail' | '' (ver transcript.js)
    tileEl, videoEl: tileEl.querySelector('video'), lost: false,
    // a tela tem o próprio <video> num quadro só dela: dá pra ver a tela e a
    // câmera da pessoa ao mesmo tempo.
    screenVideoEl,
    screenTileEl: buildScreenTile(peerId, name, screenVideoEl, isLocal),
    // a voz toca num <audio> só dela, fora do palco (ver attachVoice)
    audioEl: isLocal ? null : buildVoiceAudio(),
    ...loadVolumes(name), // volume, streamVolume, muted — escolhidos no menu da pessoa
  };
  state.participants.set(peerId, p);
  dom.tiles.append(p.screenTileEl, tileEl);
  updateTile(p);
  renderParticipantsList();
  return p;
}

const tileButtons = (label, isLocal = false) => `
  <button type="button" class="tile__btn" data-tile-more aria-label="${tx('Opções de', 'Options for')} ${escapeHtml(label)}">${icon('ellipsis')}</button>
  ${isLocal ? `<button type="button" class="tile__btn tile__btn--light" data-tile-light aria-label="${tx('Luz da câmera', 'Camera light')}" title="${tx('Luz da câmera', 'Camera light')}">${icon('sun')}</button>` : ''}
  <button type="button" class="tile__btn tile__btn--dock" data-tile-dock aria-label="${tx('Voltar pro palco', 'Back to the stage')}">${icon('maximize-2')}</button>
  <span class="tile-resize" aria-hidden="true"></span>`;

function baseTile(kind, peerId) {
  const el = document.createElement('div');
  el.className = `gl-tile tile tile-${kind}`;
  el.dataset.kind = kind;
  el.dataset.key = tileKey(kind, peerId);
  el.dataset.peerId = peerId;
  el.dataset.local = peerId === 'local' ? 'true' : 'false';
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  el.hidden = true;
  if (!matchMedia('(hover: none)').matches) el.title = tx('Clique: ampliar · Dois cliques: tela cheia · Botão direito: opções', 'Click: enlarge · Double-click: fullscreen · Right-click: options');
  return el;
}

function buildCamTile(peerId, color, name, isLocal) {
  const el = baseTile('cam', peerId);
  el.setAttribute('aria-label', tx(`Quadro de ${name}`, `${name}'s tile`));
  // sem câmera, o quadro mostra a inicial
  el.innerHTML = `
    <video autoplay playsinline muted></video>
    <span class="${avatarClass({ color })} gl-avatar--lg tile-avatar">${escapeHtml(initialOf(name))}</span>
    <span class="gl-tile__flag tile-hand">${icon('hand')}<span>${t('hand.label')}</span></span>
    <span class="gl-tile__name"><span class="tile-mic" aria-label="${tx('mudo', 'muted')}">${icon('mic-off')}</span><span class="tile-silenced" aria-label="${tx('silenciado pra você', 'muted for you')}">${icon('volume-x')}</span><span class="tile-name">${escapeHtml(isLocal ? `${name} (${t('participant.you')})` : name)}</span></span>
    <span class="gl-tile__talk gl-meter" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
    <span class="tile-status" hidden>${t('status.connectionLost')}</span>
    ${tileButtons(name, isLocal)}
  `;
  return el;
}

function buildScreenTile(peerId, name, video, isLocal) {
  const el = baseTile('screen', peerId);
  el.setAttribute('aria-label', tx(`Tela de ${name}`, `${name}'s screen`));
  el.innerHTML = `
    <span class="gl-tile__name">${icon('monitor-up')}<span class="tile-name">${escapeHtml(isLocal ? tx('Sua tela', 'Your screen') : tx(`Tela de ${name}`, `${name}'s screen`))}</span></span>
    <span class="tile-status" hidden>${t('status.connectionLost')}</span>
    ${tileButtons(tx(`tela de ${name}`, `${name}'s screen`))}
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

// Cada faixa do LiveKit vai pro seu elemento. track null = solta o que estava ali.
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

// kind: 'video' | 'audio' — a tela e o som dela tocam juntos no mesmo <video>
export function attachScreen(peerId, kind, track) {
  const p = state.participants.get(peerId);
  if (!p) return;
  swapTrack(p, kind === 'video' ? 'screenTrack' : 'screenAudioTrack', p.screenVideoEl, track);
  applyVolumes(p);
  if (track) p.screenVideoEl.play().catch(() => {});
}

// Voz = <audio> da pessoa; transmissão = <video> da tela. Cada um com o seu volume.
export function applyVolumes(p) {
  if (p.isLocal) return;
  p.audioEl.volume = p.volume;
  p.audioEl.muted = p.muted;
  p.screenVideoEl.volume = p.streamVolume;
  p.screenVideoEl.muted = false;
  p.tileEl.classList.toggle('locally-muted', p.muted);
}

// Estado visual do quadro (vídeo ou inicial, mudo, mão, queda de conexão).
// Se o quadro aparece ou some é o layout que decide.
export function updateTile(p) {
  const hiddenByMe = !p.isLocal && (p.videoHidden || state.audioOnly);
  p.tileEl.dataset.video = p.cam && !p.lost && !hiddenByMe ? 'on' : 'off';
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
  // Várias pessoas podem mostrar a tela ao mesmo tempo (cada uma vira um
  // quadro); a mais recente é a que ganha o destaque automático.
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

export function removeParticipant(peerId) {
  const p = state.participants.get(peerId);
  if (!p) return;
  onSpeaking(peerId, false);
  removeElements(p);
  state.participants.delete(peerId);
  if (state.activeSharerId === peerId) state.activeSharerId = nextSharer();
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

// primeira letra do nome, em maiúscula — no avatar da lista e no quadro sem câmera
export function initialOf(name) {
  return (name || '?').trim().charAt(0).toUpperCase() || '?';
}

export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

export { displayName, avatarClass };
