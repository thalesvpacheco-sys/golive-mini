// Menu "Mais", a bandeja de reações e as janelas (Aparelhos, Qualidade da
// tela, Atalhos). O "Mais" junta tudo que na Toca ficava espalhado em
// botõezinhos do palco e do topo: duas colunas no computador e no tablet, uma
// lista que sobe de baixo no celular.

import { dom, state, bp, pageZoom } from './state.js';
import { icon } from './icons.js';
import { toggleLayout, toggleStrip, toggleNoVideo, toggleFollowSpeaker, getPref, isFocused } from './layout.js';
import { toggleCinemaMode, copyRoomLink, spawnReaction, showToast } from './controls.js';
import { toggleFullscreen } from './fullscreen.js';
import { togglePopout } from './popout.js';
import { updateTile, renderParticipantsList } from './participants.js';
import { applyVideoHidden } from './room.js';
import { isPanelOpen, setPanel, onPanelsChange } from './panels.js';
import { renderDevices } from './devices.js';
import { getQuality, setQuality } from './quality.js';
import { applyQualityNow } from './screen-share.js';
import { onNetworkSample } from './network-stats.js';
import { closeUserMenu, toggleHideSelf } from './user-menu.js';
import { leave, cancelLeave } from './touch.js';
import { openLightPanel } from './light-panel.js';
import { soundsOn, setSounds } from './sounds.js';

const canShare = () => !!navigator.mediaDevices?.getDisplayMedia;

const MENU = [
  { col: 1, group: 'Como ver' },
  { col: 1, id: 'layout', icon: 'layout-grid', t: 'Mudar o jeito de ver', d: () => (isFocused() ? 'Agora: destaque. Volta pra grade' : 'Agora: grade. Põe alguém em destaque'), key: 'G' },
  { col: 1, id: 'strip', icon: 'gallery-vertical-end', t: 'Miniaturas embaixo', d: 'A fileira com todo mundo, no destaque', on: () => !getPref('stripHidden'), key: 'H' },
  { col: 1, id: 'follow', icon: 'crosshair', t: 'Seguir quem fala', d: 'O destaque vai sozinho pra quem fala', on: () => getPref('followSpeaker') },
  { col: 1, id: 'self', icon: 'eye', t: 'Meu quadro', d: 'Desligado: você some só da sua tela', on: () => !getPref('hideSelf') },
  { col: 1, id: 'novideo', icon: 'user-round', t: 'Quadro de quem está sem vídeo', d: 'Desligado: só aparece quem tem câmera', on: () => getPref('showNoVideo') },
  { col: 1, id: 'cinema', icon: 'film', t: 'Modo cinema', d: 'Some tudo, fica só o palco', on: () => state.cinemaMode, key: 'C' },
  { col: 1, id: 'full', icon: 'expand', t: 'Tela cheia', d: 'Ou dois cliques num quadro · Esc sai', key: 'F' },
  { col: 1, id: 'popout', icon: 'picture-in-picture-2', t: 'Abrir em janela', d: 'Fica por cima de outros programas', key: 'P', desk: true },
  { col: 2, group: 'Reagir' },
  { col: 2, id: 'react', icon: 'smile-plus', t: 'Outras reações', d: 'Palmas, coração, risada e susto' },
  { col: 2, group: 'Som e imagem' },
  { col: 2, id: 'devices', icon: 'headphones', t: 'Aparelhos', d: 'Microfone, câmera e onde sai o som' },
  { col: 2, id: 'quality', icon: 'signal', t: 'Qualidade da tela', d: 'Padrão ou alta, e como está a conexão' },
  { col: 2, id: 'light', icon: 'sun', t: 'Luz da câmera', d: 'Diminui a luz que estoura (janela, lâmpada)' },
  { col: 2, id: 'sounds', icon: 'bell', t: 'Sons da sala', d: 'Barulhinho quando alguém entra, sai ou levanta a mão', on: () => soundsOn() },
  { col: 2, id: 'audio', icon: 'video-off', t: 'Só áudio', d: 'Pausa a câmera dos outros se a internet estiver fraca', on: () => state.audioOnly },
  { col: 2, group: 'Sala' },
  { col: 2, id: 'link', icon: 'link', t: 'Copiar link da sala', d: 'Pra mandar no grupo' },
  { col: 2, id: 'screen', icon: 'monitor-up', t: 'Mostrar tela', d: 'Só pelo computador: este aparelho não deixa', noShare: true, disabled: true },
  { col: 2, id: 'keys', icon: 'keyboard', t: 'Atalhos do teclado', d: 'M, F, C, G, H, P, 1 a 9 e Esc', key: '?', desk: true },
];

let openPop = null; // 'menu' | 'tray' | null

function renderMenu() {
  const small = bp() === 'mobile';
  const desk = bp() === 'desk';
  const one = (m) => {
    if (m.desk && !desk) return '';
    if (m.noShare && canShare()) return '';
    if (m.group) return `<p class="pc-overline menu__group">${m.group}</p>`;
    const toggle = typeof m.on === 'function';
    const on = toggle && m.on();
    const d = typeof m.d === 'function' ? m.d() : m.d;
    return `<button type="button" class="pc-menu__item" data-menu="${m.id}"${m.disabled ? ' disabled' : ''} ${toggle ? `role="menuitemcheckbox" aria-checked="${!!on}"` : 'role="menuitem"'}>
        ${icon(m.icon)}<span class="pc-menu__text"><span class="pc-menu__title">${m.t}</span><span class="pc-menu__desc">${d}</span></span>
        ${on ? `<span class="is-on-check">${icon('check')}</span>` : ''}${m.key && desk ? `<span class="pc-kbd">${m.key}</span>` : ''}
      </button>`;
  };
  const head = `<div class="menu__head"><h2 class="pc-h2">Mais opções</h2><button type="button" class="pc-btn pc-btn--ghost pc-btn--icon" data-menu="close" aria-label="Fechar">${icon('x')}</button></div>`;
  dom.moreMenu.innerHTML = small
    ? head + MENU.map(one).join('')
    : `<div class="menu__col">${MENU.filter((m) => m.col === 1).map(one).join('')}</div><div class="menu__col">${MENU.filter((m) => m.col === 2).map(one).join('')}</div>`;
}

export function setAudioOnly(on) {
  state.audioOnly = on;
  state.participants.forEach((p) => {
    if (p.isLocal) return;
    updateTile(p);
    applyVideoHidden(p);
  });
  renderParticipantsList();
}

function toggleItem(id) {
  if (id === 'strip') toggleStrip();
  else if (id === 'follow') toggleFollowSpeaker();
  else if (id === 'self') toggleHideSelf();
  else if (id === 'sounds') setSounds(!soundsOn());
  else if (id === 'novideo') toggleNoVideo();
  else if (id === 'cinema') toggleCinemaMode();
  else if (id === 'audio') {
    setAudioOnly(!state.audioOnly);
    showToast(state.audioOnly ? 'Só áudio: câmeras pausadas' : 'Câmeras de volta', { icon: 'video-off' });
  }
}

function runItem(id) {
  if (id === 'react') showPop('tray');
  else if (id === 'devices' || id === 'quality' || id === 'keys') openDialog(id);
  else if (id === 'link') copyRoomLink();
  else if (id === 'layout') toggleLayout();
  else if (id === 'full') toggleFullscreen();
  else if (id === 'popout') togglePopout();
  else if (id === 'light') openLightPanel();
}

// ---------- abrir e fechar ----------

function showPop(which) {
  closePops();
  openPop = which;
  const el = which === 'menu' ? dom.moreMenu : dom.tray;
  if (which === 'menu') {
    renderMenu();
    dom.moreBtn.setAttribute('aria-expanded', 'true');
    dom.moreBtn.setAttribute('aria-pressed', 'true');
  } else {
    dom.thumbBtn.setAttribute('aria-expanded', 'true');
  }
  cancelLeave(el);
  el.hidden = false;
  // os itens entram em cascata só ao abrir (ligar uma opção redesenha a lista)
  el.classList.add('is-opening');
  setTimeout(() => el.classList.remove('is-opening'), 600);
  el.style.translate = '';
  if (bp() !== 'mobile' || which === 'tray') {
    // não deixa sair da tela (no tablet o "Mais" fica perto da beirada)
    const r = el.getBoundingClientRect();
    const dx = r.right > innerWidth - 12 ? innerWidth - 12 - r.right : r.left < 12 ? 12 - r.left : 0;
    if (dx) el.style.translate = `${dx / pageZoom()}px 0`;
  }
  syncScrim();
}

export function closePops({ instant = false } = {}) {
  const had = openPop;
  openPop = null;
  // no celular o Mais desce antes de sumir (instant: já desceu arrastando)
  if (instant) { cancelLeave(dom.moreMenu); dom.moreMenu.hidden = true; }
  else leave(dom.moreMenu, () => { if (openPop !== 'menu') dom.moreMenu.hidden = true; });
  dom.tray.hidden = true;
  dom.moreBtn.setAttribute('aria-expanded', 'false');
  dom.moreBtn.removeAttribute('aria-pressed');
  dom.thumbBtn.setAttribute('aria-expanded', 'false');
  syncScrim();
  return !!had;
}

export const isPopOpen = () => !!openPop;

// fundo escuro: gaveta/folha aberta fora do computador, ou menu-folha no celular
export function syncScrim() {
  const overlay = bp() !== 'desk' && (isPanelOpen('people') || isPanelOpen('chat'));
  const sheet = bp() === 'mobile' && (openPop === 'menu' || dom.userMenu.matches(':popover-open'));
  dom.scrim.hidden = !(overlay || sheet);
}

// ---------- reações ----------

export function sendReaction(emoji) {
  state.socket?.emit('reaction', { emoji });
  spawnReaction(emoji, 'Você');
}

// ---------- janelas ----------

let unsubscribeStats = null;

const tierLabel = { good: ['Boa', 'var(--pc-ok)'], fair: ['Instável', 'var(--pc-warn)'], poor: ['Ruim', 'var(--pc-red-600)'], unknown: ['Medindo…', 'var(--c-text-muted)'] };

function renderStats(s) {
  const [label, color] = tierLabel[s.tier] || tierLabel.unknown;
  const cells = [
    [s.rttMs != null ? `${s.rttMs} ms` : '—', 'Atraso'],
    [s.lossRatio != null ? `${(s.lossRatio * 100).toFixed(1).replace('.0', '')}%` : '—', 'Perda'],
    [`<span style="color:${color}">${label}</span>`, 'Conexão'],
  ];
  let h = cells.map(([v, k]) => `<div class="stat"><b class="num">${v}</b><span>${k}</span></div>`).join('');
  if (s.width && s.height) h += `<p class="stat-line num">Saindo agora: ${s.width}×${s.height}${s.fps ? ` a ${s.fps} fps` : ''}${s.sendKbps != null ? ` · ${(s.sendKbps / 1000).toFixed(1)} Mbps` : ''}</p>`;
  dom.qualityStats.innerHTML = h;
}

export function openDialog(kind) {
  closePops();
  closeUserMenu();
  if (kind === 'devices') {
    renderDevices();
    dom.devicesPicker.showModal();
  } else if (kind === 'quality') {
    const q = getQuality();
    dom.qualityDialog.querySelectorAll('input[name="quality"]').forEach((r) => { r.checked = r.value === q; });
    unsubscribeStats = onNetworkSample(renderStats);
    dom.qualityDialog.showModal();
  } else if (kind === 'keys') {
    dom.keysDialog.showModal();
  }
}

export function closeDialogs() {
  [dom.devicesPicker, dom.qualityDialog, dom.keysDialog].forEach((d) => { if (d.open) d.close(); });
}

export const isDialogOpen = () => [dom.devicesPicker, dom.qualityDialog, dom.keysDialog].some((d) => d.open);

// ---------- eventos ----------

export function initMenus() {
  dom.moreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (openPop === 'menu') closePops();
    else showPop('menu');
  });
  dom.moreMenu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-menu]');
    if (!b || b.disabled) return;
    const id = b.dataset.menu;
    if (id === 'close') { closePops(); return; }
    const it = MENU.find((m) => m.id === id);
    if (typeof it?.on === 'function') { toggleItem(id); renderMenu(); return; }
    closePops();
    runItem(id);
  });

  // Joinha: um toque manda 👍; segurar (ou botão direito) abre as outras reações
  let holdTimer = null;
  let held = false;
  dom.thumbBtn.addEventListener('pointerdown', () => {
    held = false;
    holdTimer = setTimeout(() => { held = true; showPop('tray'); }, 500);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((t) => dom.thumbBtn.addEventListener(t, () => clearTimeout(holdTimer)));
  dom.thumbBtn.addEventListener('contextmenu', (e) => { e.preventDefault(); showPop('tray'); });
  dom.thumbBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (held) { held = false; return; }
    sendReaction('👍');
  });
  document.querySelectorAll('[data-proxy="thumb"]').forEach((b) => b.addEventListener('click', () => sendReaction('👍')));
  dom.tray.addEventListener('click', (e) => {
    const b = e.target.closest('[data-emoji]');
    if (!b) return;
    sendReaction(b.dataset.emoji);
    closePops();
  });

  // clique fora fecha o menu e a bandeja
  document.addEventListener('click', (e) => {
    if (!openPop) return;
    if (e.target.closest('.pop, #more-btn, #thumb-btn, #scrim')) return;
    closePops();
  });
  dom.scrim.addEventListener('click', () => {
    closePops();
    closeUserMenu();
    if (bp() !== 'desk') { setPanel('people', false); setPanel('chat', false); }
    syncScrim();
  });
  dom.userMenu.addEventListener('toggle', syncScrim);
  onPanelsChange(syncScrim);

  // janelas: fechar pelo X, pelo "Pronto" ou clicando fora
  [dom.devicesPicker, dom.qualityDialog, dom.keysDialog].forEach((d) => {
    d.addEventListener('click', (e) => {
      if (e.target.closest('[data-dlg-close]') || e.target === d) d.close();
    });
  });
  dom.qualityDialog.addEventListener('close', () => { unsubscribeStats?.(); unsubscribeStats = null; });
  dom.qualityDialog.addEventListener('change', (e) => {
    if (e.target.name !== 'quality') return;
    setQuality(e.target.value);
    applyQualityNow();
  });
}

