// Controles de mídia: mic, câmera, mão, modo cinema, reações, apontador,
// avisos e o desenho dos botões da barra. O compartilhamento de tela mora em screen-share.js.

import { dom, state, bp } from './state.js';
import { updateTile, renderParticipantsList, escapeHtml } from './participants.js';
import { screenPointToStage, requestLayout } from './layout.js';
import { t, tx } from './i18n.js';
import { icon } from './icons.js';
import { syncTranscription } from './transcript.js';
import { syncMuteWarning } from './mute-warning.js';
import { setPanel } from './panels.js';

// Mic e câmera são independentes: ligar/desligar um nunca mexe no outro.
// Ligar pela primeira vez pede a permissão do navegador (o LiveKit publica a
// faixa nessa hora); depois disso, desligar só silencia/apaga a faixa.
const busy = { mic: false, cam: false };

async function setDevice(kind, enabled) {
  const lp = state.room?.localParticipant;
  if (!lp || busy[kind]) return false;
  busy[kind] = true;
  try {
    if (kind === 'mic') await lp.setMicrophoneEnabled(enabled);
    else await lp.setCameraEnabled(enabled);
    return true;
  } catch (e) {
    console.warn(`Sem acesso ao ${kind === 'mic' ? 'microfone' : 'câmera'}.`, e);
    if (enabled) showToast(t(kind === 'mic' ? 'alert.micDenied' : 'alert.camDenied'), { holdMs: 8000, icon: kind === 'mic' ? 'mic-off' : 'video-off', red: true });
    return false;
  } finally {
    busy[kind] = false;
  }
}

export async function toggleMic() {
  const next = !state.micEnabled;
  if (!(await setDevice('mic', next))) return;
  state.micEnabled = next;
  if (next) state.micEverOn = true;
  const local = state.participants.get('local');
  if (local) { local.mic = next; updateTile(local); }
  renderBar();
  renderParticipantsList();
  syncTranscription(); // mic mudo não é transcrito
  syncMuteWarning();
}

export async function toggleCamera() {
  // a tela é outra faixa, então a câmera funciona durante o compartilhamento
  const next = !state.camEnabled;
  if (!(await setDevice('cam', next))) return;
  state.camEnabled = next;
  const local = state.participants.get('local');
  if (local) { local.cam = next; updateTile(local); }
  renderBar();
  renderParticipantsList();
}

// Levantar/baixar a mão. Vai como atributo do participante no LiveKit:
// todo mundo recebe, inclusive quem entra depois, e cai sozinho quando a
// pessoa sai. O valor é o horário: a fila sai na ordem de quem pediu antes.
export async function toggleHand(force) {
  const lp = state.room?.localParticipant;
  if (!lp) return;
  const next = typeof force === 'boolean' ? force : !state.handRaised;
  if (next === state.handRaised && typeof force === 'boolean') return;
  try {
    await lp.setAttributes({ hand: next ? String(Date.now()) : '' });
  } catch (e) {
    console.warn('Não deu pra levantar/baixar a mão.', e);
    return;
  }
  setHandButton(next);
  if (next) {
    const ahead = [...state.participants.values()].filter((p) => !p.isLocal && p.hand).length;
    showToast(tx(`Mão levantada · você é o ${ahead + 1}º da fila`, `Hand raised · you're #${ahead + 1} in line`), {
      icon: 'hand', id: 'hand', holdMs: 6000,
      actions: [{ label: tx('Baixar', 'Lower'), run: () => toggleHand(false) }],
    });
  } else {
    dismissToast('hand');
    showToast(tx('Mão baixada', 'Hand lowered'), { icon: 'hand' });
  }
}

export function setHandButton(raised) {
  state.handRaised = raised;
  const local = state.participants.get('local');
  if (local) { local.hand = raised ? local.hand || Date.now() : 0; updateTile(local); }
  renderBar();
  renderParticipantsList();
}

// modo cinema: some tudo, fica só o palco (escuro). Só CSS, ninguém mais vê.
export function toggleCinemaMode(force) {
  state.cinemaMode = typeof force === 'boolean' ? force : !state.cinemaMode;
  dom.appEl.classList.toggle('is-cinema', state.cinemaMode);
  if (state.cinemaMode) { setPanel('people', false); setPanel('chat', false); }
  requestLayout(); // no modo cinema a fileira de miniaturas some
}

// ---------- barra de baixo ----------

function setCtl(el, { off = false, pressed, iconName, label, aria, tip }) {
  if (!el) return;
  el.classList.toggle('is-off', off);
  if (pressed === undefined) el.removeAttribute('aria-pressed');
  else el.setAttribute('aria-pressed', String(pressed));
  el.innerHTML = icon(iconName) + `<span class="gl-ctl__label">${label}</span>`;
  if (aria) el.setAttribute('aria-label', aria);
  if (tip && bp() === 'desk') el.dataset.tip = tip;
  else delete el.dataset.tip;
}

export function renderBar() {
  const small = bp() === 'mobile';
  const mic = state.micEnabled;
  [dom.micBtn, ...document.querySelectorAll('[data-proxy="mic"]')].forEach((el) => setCtl(el, {
    off: !mic, iconName: mic ? 'mic' : 'mic-off', label: mic ? tx('Microfone', 'Mic') : tx('Mudo', 'Muted'),
    aria: mic ? tx('Desligar microfone', 'Turn mic off') : tx('Ligar microfone', 'Turn mic on'), tip: tx('Microfone · M', 'Mic · M'),
  }));
  const cam = state.camEnabled;
  setCtl(dom.camBtn, {
    off: !cam, iconName: cam ? 'video' : 'video-off', label: cam ? tx('Câmera', 'Camera') : tx('Sem vídeo', 'No video'),
    aria: cam ? tx('Desligar câmera', 'Turn camera off') : tx('Ligar câmera', 'Turn camera on'), tip: tx('Câmera', 'Camera'),
  });
  const emptyCam = document.getElementById('empty-cam');
  if (emptyCam) emptyCam.hidden = cam;
  const sharing = state.isScreenSharing;
  setCtl(dom.screenBtn, {
    pressed: sharing, iconName: sharing ? 'screen-share-off' : 'monitor-up', label: sharing ? tx('Parar', 'Stop') : tx('Mostrar tela', 'Share'),
    aria: sharing ? tx('Parar de mostrar sua tela', 'Stop sharing your screen') : tx('Mostrar sua tela', 'Share your screen'), tip: sharing ? tx('Parar de mostrar sua tela', 'Stop sharing your screen') : tx('Mostrar sua tela', 'Share your screen'),
  });
  const up = state.handRaised;
  [dom.handBtn, ...document.querySelectorAll('[data-proxy="hand"]')].forEach((el) => setCtl(el, {
    pressed: up, iconName: 'hand', label: up ? (small ? tx('Baixar', 'Lower') : tx('Baixar mão', 'Lower hand')) : (small ? tx('Mão', 'Hand') : tx('Levantar mão', 'Raise hand')),
    aria: up ? tx('Baixar a mão', 'Lower your hand') : tx('Levantar a mão (pedir a fala)', 'Raise your hand (ask to speak)'), tip: up ? tx('Sair da fila', 'Leave the line') : tx('Pedir a fala', 'Ask to speak'),
  }));
}

// ---------- reações e apontador ----------

// Reação vira uma pílula com o emoji e o nome de quem mandou, no canto do
// palco. No máximo 4 de uma vez, pra não cobrir a sala.
export function spawnReaction(emoji, name) {
  const el = document.createElement('div');
  el.className = 'reaction';
  el.innerHTML = `<span class="reaction__emoji" aria-hidden="true">${emoji}</span>${escapeHtml(name || '')}`;
  dom.reactionsList.append(el);
  while (dom.reactionsList.children.length > 4) dom.reactionsList.firstElementChild.remove();
  setTimeout(() => el.remove(), 3200);
}

// x/y chegam em % da tela compartilhada e viram % do palco, porque a
// transmissão pode estar na fileira, com faixas pretas etc.
export function spawnPointerPing(xPercent, yPercent, name, sharerId) {
  const pos = screenPointToStage(xPercent, yPercent, sharerId);
  if (!pos) return; // transmissão escondida: não tem onde apontar
  const el = document.createElement('div');
  el.className = 'ping';
  el.style.left = `${pos.x}%`;
  el.style.top = `${pos.y}%`;
  if (name) el.innerHTML = `<span>${escapeHtml(String(name).split(' ')[0])} ${tx('apontou', 'pointed')}</span>`;
  dom.reactionsLayer.appendChild(el);
  setTimeout(() => el.remove(), 1700);
}

// ---------- avisos ----------

// Aviso flutuante (vermelho quando é problema). Texto longo (explicação de
// permissão etc.) fica menor pra dar pra ler.
// opts: holdMs, icon, red, sticky (só sai pela ação), id (um por vez), actions.
export function showToast(message, opts = {}) {
  const { holdMs = 4500, icon: iconName = 'circle-alert', red = false, sticky = false, id, actions = [] } = opts;
  if (!dom.toastLayer) return null;
  if (id) dismissToast(id);
  const el = document.createElement('div');
  el.className = 'gl-toast' + (red ? ' gl-toast--red' : '') + (message.length > 64 ? ' gl-toast--long' : '');
  el.setAttribute('role', red ? 'alert' : 'status');
  if (id) el.dataset.id = id;
  el.innerHTML = `${icon(iconName === 'circle-alert' ? 'triangle-alert' : iconName)}<span class="gl-toast__text">${escapeHtml(message)}</span>`
    + actions.map((a, i) => `<button type="button" class="gl-btn ${a.primary ? 'gl-btn--primary' : 'gl-btn--ghost'}" data-i="${i}">${escapeHtml(a.label)}</button>`).join('')
    + (sticky ? '' : `<button type="button" class="gl-btn gl-btn--ghost gl-btn--icon" data-x aria-label="${tx('Fechar aviso', 'Close')}">${icon('x')}</button>`);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.i) actions[b.dataset.i].run();
    el.remove();
  });
  dom.toastLayer.prepend(el);
  // no máximo 2 avisos soltos; os que têm id (tela, mão) ficam
  const loose = dom.toastLayer.querySelectorAll('.gl-toast:not([data-id])');
  for (let i = 2; i < loose.length; i++) loose[i].remove();
  if (!sticky) setTimeout(() => el.remove(), holdMs);
  return el;
}

export function dismissToast(id) {
  dom.toastLayer?.querySelector(`.gl-toast[data-id="${id}"]`)?.remove();
}

// link de convite: o mesmo endereço com ?room=
export async function copyRoomLink() {
  const url = `${location.origin}${location.pathname}?room=${encodeURIComponent(state.roomId)}`;
  try {
    await navigator.clipboard.writeText(url);
    showToast(t('share.copied'), { icon: 'check' });
  } catch (e) {
    showToast(t('share.manualCopy', { url }), { icon: 'link', holdMs: 12000 });
  }
}
