// Menu da pessoa: volume da voz e da transmissão, silenciar só pra mim, e as
// ações do palco (ampliar, tela cheia, mini janela, abrir em janela, esconder
// o vídeo; pra você mesmo: espelhar e esconder seu quadro). Tudo LOCAL — muda
// só o que você vê e ouve; a outra pessoa não fica sabendo.
//
// Abre pelo ⋯ do quadro, botão direito no quadro ou na lista, clique na
// linha da lista, e segurando o dedo no quadro (celular não tem botão direito).
// É um popover nativo: fica na camada de cima, inclusive na tela cheia.

import { dom, state, bp, pageZoom } from './state.js';
import { applyVolumes, updateTile, renderParticipantsList, escapeHtml, initialOf, avatarClass } from './participants.js';
import { saveVolumes } from './volumes.js';
import { focusTile, unfocus, isFocusedKey, isFloating, isAloneFloat, toggleFloating, tileKey, getPref, setPref } from './layout.js';
import { togglePopout, isPoppedOut } from './popout.js';
import { enterFull } from './fullscreen.js';
import { applyVideoHidden } from './room.js';
import { showToast } from './controls.js';
import { icon } from './icons.js';
import { openLightPanel } from './light-panel.js';
import { buzz } from './touch.js';
import { tx } from './i18n.js';

const LONG_PRESS_MS = 500;

let targetId = null;
let targetKey = null; // quadro em que o menu foi aberto (câmera ou tela)

const target = () => state.participants.get(targetId);

function item(action, iconName, title, desc, checked) {
  const role = checked === undefined ? 'role="menuitem"' : `role="menuitemcheckbox" aria-checked="${!!checked}"`;
  return `<button type="button" class="gl-menu__item" data-action="${action}" ${role}>${icon(iconName)}<span class="gl-menu__text"><span class="gl-menu__title">${title}</span><span class="gl-menu__desc">${desc}</span></span>${checked ? `<span class="is-on-check">${icon('check')}</span>` : ''}</button>`;
}

const pct = (v) => `${Math.round(v * 100)}%`;

function render(p) {
  const tile = dom.tiles.querySelector(`.tile[data-key="${CSS.escape(targetKey)}"]`);
  const onStage = !!tile && !tile.hidden;
  const isCam = targetKey.startsWith('cam:');
  const focused = isFocusedKey(targetKey);
  const floated = isFloating(targetKey);
  const label = isCam ? (p.isLocal ? tx('Você', 'You') : p.name) : (p.isLocal ? tx('Sua tela', 'Your screen') : tx(`Tela de ${p.name}`, `${p.name}'s screen`));

  let h = `<div class="pmenu__head"><span class="${avatarClass(p)}">${escapeHtml(initialOf(p.name))}</span><b>${escapeHtml(label)}</b><button type="button" class="gl-btn gl-btn--ghost gl-btn--icon" data-action="close" aria-label="${tx('Fechar', 'Close')}">${icon('x')}</button></div>`;
  if (!p.isLocal) {
    h += `<div class="pmenu__vol"><label for="pmenu-voice"><span>${tx('Volume da voz pra mim', 'Voice volume for me')}</span><span class="num" id="pmenu-voice-v">${p.muted ? tx('mudo', 'muted') : pct(p.volume)}</span></label><input type="range" id="pmenu-voice" min="0" max="100" step="5" value="${Math.round(p.volume * 100)}"></div>`;
    if (p.sharingScreen) {
      h += `<div class="pmenu__vol"><label for="pmenu-stream"><span>${tx('Volume da transmissão', 'Stream volume')}</span><span class="num" id="pmenu-stream-v">${pct(p.streamVolume)}</span></label><input type="range" id="pmenu-stream" min="0" max="100" step="5" value="${Math.round(p.streamVolume * 100)}"></div>`;
    }
    h += item('mute', p.muted ? 'volume-2' : 'volume-x', p.muted ? tx('Voltar a ouvir', 'Unmute') : tx('Silenciar só pra mim', 'Mute just for me'), tx('Os outros continuam ouvindo', 'Others can still hear'));
    h += '<hr>';
  }
  if (onStage && !floated) h += item('focus', focused ? 'minimize-2' : 'maximize-2', focused ? tx('Voltar pro normal', 'Back to normal') : tx('Ampliar', 'Enlarge'), focused ? tx('Todo mundo do mesmo tamanho', 'Everyone the same size') : tx('Fica grande no palco · ou clique no quadro', 'Big on the stage · or click the tile'));
  if (onStage && !isPoppedOut()) h += item('fullscreen', 'expand', tx('Tela cheia', 'Fullscreen'), tx('Ou dois cliques no quadro · Esc sai', 'Or double-click the tile · Esc exits'));
  if (onStage && !isAloneFloat(targetKey)) h += item('float', floated ? 'panel-bottom' : 'picture-in-picture-2', floated ? tx('Voltar pro palco', 'Back to the stage') : tx('Mini janela', 'Mini window'), floated ? tx('Encaixa de volta no palco', 'Docks back into the stage') : tx('Fica num canto · arraste pra mudar de canto', 'Sits in a corner · drag to move it'));
  if (bp() === 'desk') h += item('popout', 'picture-in-picture-2', isPoppedOut() ? tx('Trazer a janela de volta', 'Bring the window back') : tx('Abrir em janela', 'Pop out'), tx('O palco fica por cima de outros programas', 'The stage stays on top of other apps'));
  if (isCam && !p.isLocal && p.cam) h += item('hide-video', p.videoHidden ? 'eye' : 'eye-off', p.videoHidden ? tx('Mostrar o vídeo', 'Show video') : tx('Esconder o vídeo', 'Hide video'), tx('Economiza internet; só pra você', 'Saves data; just for you'));
  if (isCam && p.isLocal) {
    h += item('light', 'sun', tx('Luz da câmera', 'Camera light'), tx('Diminui a luz que estoura; muda pra todo mundo', 'Tames blown-out light; everyone sees it'));
    h += item('mirror', 'flip-horizontal-2', tx('Espelhar minha câmera', 'Mirror my camera'), tx('Só muda pra você', 'Only changes for you'), getPref('mirrorSelf'));
    h += getPref('hideSelf')
      ? item('hide-self', 'eye', tx('Mostrar meu quadro', 'Show my tile'), tx('Seu quadro volta pra sua tela', 'Your tile comes back to your screen'))
      : item('hide-self', 'eye-off', tx('Esconder meu quadro', 'Hide my tile'), tx('Some só da sua tela; os outros continuam te vendo', 'Gone only from your screen; others still see you'));
  }
  dom.userMenu.innerHTML = h;
}

function updateVolumes(patch) {
  const p = target();
  if (!p) return;
  Object.assign(p, patch);
  applyVolumes(p);
  saveVolumes(p);
  const v = dom.userMenu.querySelector('#pmenu-voice-v');
  if (v) v.textContent = p.muted ? tx('mudo', 'muted') : pct(p.volume);
  const s = dom.userMenu.querySelector('#pmenu-stream-v');
  if (s) s.textContent = pct(p.streamVolume);
}

function close() {
  if (dom.userMenu.matches(':popover-open')) dom.userMenu.hidePopover();
}

function runAction(action) {
  const p = target();
  if (!p) return;
  if (action === 'close') { close(); return; }
  if (action === 'mirror') { // fica aberto pra ver o efeito
    setPref('mirrorSelf', !getPref('mirrorSelf'));
    render(p);
    return;
  }
  close();
  switch (action) {
    case 'mute':
      updateVolumes({ muted: !p.muted });
      renderParticipantsList();
      showToast(p.muted ? tx(`${p.name} silenciado só pra você`, `${p.name} muted just for you`) : tx(`Ouvindo ${p.name} de novo`, `Hearing ${p.name} again`), { icon: p.muted ? 'volume-x' : 'volume-2' });
      break;
    case 'focus':
      if (isFocusedKey(targetKey)) unfocus();
      else focusTile(targetKey);
      break;
    case 'fullscreen':
      focusTile(targetKey);
      enterFull();
      break;
    case 'float':
      toggleFloating(targetKey);
      break;
    case 'popout':
      togglePopout();
      break;
    case 'hide-video':
      p.videoHidden = !p.videoHidden;
      updateTile(p);
      applyVideoHidden(p); // o vídeo escondido também para de chegar
      renderParticipantsList();
      break;
    case 'light':
      openLightPanel();
      break;
    case 'hide-self':
      toggleHideSelf();
      break;
  }
}

// Esconder o próprio quadro é só pra você. Sempre avisa e oferece o caminho
// de volta (que também fica no Mais, no cartão do palco e no seu menu).
export function toggleHideSelf() {
  const hide = !getPref('hideSelf');
  setPref('hideSelf', hide);
  if (hide) {
    showToast(tx('Seu quadro sumiu só da sua tela. Os outros continuam te vendo.', 'Your tile is gone from your screen only. Others still see you.'), {
      id: 'hide-self', icon: 'eye-off', holdMs: 8000,
      actions: [{ label: tx('Mostrar de novo', 'Show again'), primary: true, run: () => toggleHideSelf() }],
    });
  } else {
    showToast(tx('Seu quadro voltou', 'Your tile is back'), { id: 'hide-self', icon: 'eye' });
  }
}

export function openUserMenu(peerId, key, x, y) {
  const p = state.participants.get(peerId);
  if (!p) return;
  targetId = peerId;
  targetKey = key || tileKey('cam', peerId);
  render(p);
  const menu = dom.userMenu;
  if (!menu.matches(':popover-open')) menu.showPopover();
  if (bp() === 'mobile') { // vira uma folha embaixo (CSS)
    menu.style.left = '';
    menu.style.top = '';
    return;
  }
  // no ponto do clique, mas sem vazar pra fora da janela
  // x, y e as medidas vêm da tela (já com o zoom); o estilo leva px sem zoom
  const z = pageZoom();
  const { width, height } = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - width - 8)) / z}px`;
  menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - height - 8)) / z}px`;
}

function openFromEvent(peerId, key, e) {
  if (!peerId || !state.participants.has(peerId)) return;
  e.preventDefault();
  // No Linux/Mac o contextmenu dispara no mousedown: abrir agora faria o
  // mouseup logo em seguida contar como "clique fora" e fechar o menu na hora.
  if (e.buttons) {
    const { clientX, clientY } = e;
    window.addEventListener('pointerup', () => setTimeout(() => openUserMenu(peerId, key, clientX, clientY)), { once: true });
  } else {
    openUserMenu(peerId, key, e.clientX, e.clientY);
  }
}

// Segurar o dedo num quadro = botão direito (o iPhone não dispara contextmenu).
function initLongPress() {
  let timer = null;
  let start = null;
  const cancel = () => { clearTimeout(timer); timer = null; };
  dom.tiles.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || isPoppedOut() || e.target.closest('.tile__btn')) return;
    const tile = e.target.closest('.tile');
    if (!tile || tile.classList.contains('is-floating')) return;
    start = { x: e.clientX, y: e.clientY };
    timer = setTimeout(() => {
      timer = null;
      if (!state.participants.has(tile.dataset.peerId)) return;
      buzz(15);
      openUserMenu(tile.dataset.peerId, tile.dataset.key, start.x, start.y);
      // o toque que abriu o menu não vale como clique no quadro
      tile.addEventListener('click', (c) => c.stopPropagation(), { capture: true, once: true });
    }, LONG_PRESS_MS);
  });
  dom.tiles.addEventListener('pointermove', (e) => {
    if (timer && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancel();
  });
  dom.tiles.addEventListener('pointerup', cancel);
  dom.tiles.addEventListener('pointercancel', cancel);
}

export function initUserMenu() {
  const rowId = (e) => e.target.closest('.person[data-peer-id]')?.dataset.peerId;
  dom.participantsList.addEventListener('contextmenu', (e) => openFromEvent(rowId(e), null, e));
  dom.participantsList.addEventListener('click', (e) => {
    const row = e.target.closest('.person[data-peer-id]');
    if (!row) return;
    const r = row.getBoundingClientRect();
    openUserMenu(row.dataset.peerId, null, r.right - 300 * pageZoom(), r.bottom + 4);
  });
  dom.tiles.addEventListener('contextmenu', (e) => {
    // o menu mora na página: com o palco na janela separada ele abriria
    // escondido atrás dela, então lá fica o menu nativo
    if (isPoppedOut()) return;
    const tile = e.target.closest('.tile');
    if (tile) openFromEvent(tile.dataset.peerId, tile.dataset.key, e);
  });
  initLongPress();

  dom.userMenu.addEventListener('input', (e) => {
    if (e.target.id === 'pmenu-voice') updateVolumes({ volume: e.target.value / 100, muted: false });
    if (e.target.id === 'pmenu-stream') updateVolumes({ streamVolume: e.target.value / 100 });
  });
  dom.userMenu.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (btn) runAction(btn.dataset.action);
  });
}

// pessoa saiu da sala com o menu aberto nela
export function closeUserMenuFor(peerId) {
  if (targetId === peerId) close();
}

export function closeUserMenu() {
  close();
}
