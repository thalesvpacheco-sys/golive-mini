// Menu "Mais", a bandeja de reações e as janelas (Aparelhos, Qualidade da
// tela, Tema, Atalhos). O "Mais" junta tudo que antes ficava espalhado em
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
import { tx } from './i18n.js';
import { getTheme, setTheme, THEME_NAMES } from './theme.js';

const canShare = () => !!navigator.mediaDevices?.getDisplayMedia;

// textos em [pt, en]: o idioma só é conhecido depois de carregar a página
const MENU = [
  { col: 1, group: ['Como ver', 'View'] },
  { col: 1, id: 'layout', icon: 'layout-grid', t: ['Mudar o jeito de ver', 'Change the view'], d: () => (isFocused() ? ['Agora: destaque. Volta pra grade', 'Now: spotlight. Back to grid'] : ['Agora: grade. Põe alguém em destaque', 'Now: grid. Spotlight someone']), key: 'G' },
  { col: 1, id: 'strip', icon: 'gallery-vertical-end', t: ['Miniaturas embaixo', 'Thumbnails below'], d: ['A fileira com todo mundo, no destaque', 'The row with everyone, in spotlight'], on: () => !getPref('stripHidden'), key: 'H' },
  { col: 1, id: 'follow', icon: 'crosshair', t: ['Seguir quem fala', 'Follow the speaker'], d: ['O destaque vai sozinho pra quem fala', 'The spotlight moves to whoever talks'], on: () => getPref('followSpeaker') },
  { col: 1, id: 'self', icon: 'eye', t: ['Meu quadro', 'My tile'], d: ['Desligado: você some só da sua tela', 'Off: you disappear only from your screen'], on: () => !getPref('hideSelf') },
  { col: 1, id: 'novideo', icon: 'user-round', t: ['Quadro de quem está sem vídeo', 'Tiles without video'], d: ['Desligado: só aparece quem tem câmera', 'Off: only people with a camera show up'], on: () => getPref('showNoVideo') },
  { col: 1, id: 'cinema', icon: 'film', t: ['Modo cinema', 'Cinema mode'], d: ['Some tudo, fica só o palco', 'Everything fades, only the stage stays'], on: () => state.cinemaMode, key: 'C' },
  { col: 1, id: 'full', icon: 'expand', t: ['Tela cheia', 'Fullscreen'], d: ['Ou dois cliques num quadro · Esc sai', 'Or double-click a tile · Esc exits'], key: 'F' },
  { col: 1, id: 'popout', icon: 'picture-in-picture-2', t: ['Abrir em janela', 'Pop out'], d: ['Fica por cima de outros programas', 'Stays on top of other apps'], key: 'P', desk: true },
  { col: 2, group: ['Reagir', 'React'] },
  { col: 2, id: 'react', icon: 'smile-plus', t: ['Outras reações', 'More reactions'], d: ['Palmas, coração, risada e susto', 'Clap, heart, laugh and gasp'] },
  { col: 2, group: ['Som e imagem', 'Sound and video'] },
  { col: 2, id: 'devices', icon: 'headphones', t: ['Aparelhos', 'Devices'], d: ['Microfone, câmera e onde sai o som', 'Mic, camera and speaker'] },
  { col: 2, id: 'quality', icon: 'signal', t: ['Qualidade da tela', 'Screen quality'], d: ['Padrão ou alta, e como está a conexão', 'Standard or high, and your connection'] },
  { col: 2, id: 'light', icon: 'sun', t: ['Luz da câmera', 'Camera light'], d: ['Diminui a luz que estoura (janela, lâmpada)', 'Tames blown-out light (window, lamp)'] },
  { col: 2, id: 'sounds', icon: 'bell', t: ['Sons da sala', 'Room sounds'], d: ['Barulhinho quando alguém entra, sai ou levanta a mão', 'A little sound when someone joins, leaves or raises a hand'], on: () => soundsOn() },
  { col: 2, id: 'audio', icon: 'video-off', t: ['Só áudio', 'Audio only'], d: ['Pausa a câmera dos outros se a internet estiver fraca', "Pauses others' cameras on a weak connection"], on: () => state.audioOnly },
  { col: 2, id: 'theme', icon: 'palette', t: ['Tema', 'Theme'], d: () => [`Agora: ${THEME_NAMES[getTheme()][0]}`, `Now: ${THEME_NAMES[getTheme()][1]}`] },
  { col: 2, group: ['Sala', 'Room'] },
  { col: 2, id: 'link', icon: 'link', t: ['Copiar link da sala', 'Copy room link'], d: ['Pra mandar pra galera', 'To send to your friends'] },
  { col: 2, id: 'screen', icon: 'monitor-up', t: ['Mostrar tela', 'Share screen'], d: ['Só pelo computador: este aparelho não deixa', "Computer only: this device can't"], noShare: true, disabled: true },
  { col: 2, id: 'keys', icon: 'keyboard', t: ['Atalhos do teclado', 'Keyboard shortcuts'], d: ['M, F, C, G, H, P, 1 a 9 e Esc', 'M, F, C, G, H, P, 1 to 9 and Esc'], key: '?', desk: true },
];

const L = (v) => tx(v[0], v[1]);

let openPop = null; // 'menu' | 'tray' | null

function renderMenu() {
  const small = bp() === 'mobile';
  const desk = bp() === 'desk';
  const one = (m) => {
    if (m.desk && !desk) return '';
    if (m.noShare && canShare()) return '';
    if (m.group) return `<p class="gl-overline menu__group">${L(m.group)}</p>`;
    const toggle = typeof m.on === 'function';
    const on = toggle && m.on();
    const d = L(typeof m.d === 'function' ? m.d() : m.d);
    return `<button type="button" class="gl-menu__item" data-menu="${m.id}"${m.disabled ? ' disabled' : ''} ${toggle ? `role="menuitemcheckbox" aria-checked="${!!on}"` : 'role="menuitem"'}>
        ${icon(m.icon)}<span class="gl-menu__text"><span class="gl-menu__title">${L(m.t)}</span><span class="gl-menu__desc">${d}</span></span>
        ${on ? `<span class="is-on-check">${icon('check')}</span>` : ''}${m.key && desk ? `<span class="gl-kbd">${m.key}</span>` : ''}
      </button>`;
  };
  const head = `<div class="menu__head"><h2 class="gl-h2">${tx('Mais opções', 'More options')}</h2><button type="button" class="gl-btn gl-btn--ghost gl-btn--icon" data-menu="close" aria-label="${tx('Fechar', 'Close')}">${icon('x')}</button></div>`;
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
    showToast(state.audioOnly ? tx('Só áudio: câmeras pausadas', 'Audio only: cameras paused') : tx('Câmeras de volta', 'Cameras are back'), { icon: 'video-off' });
  }
}

function runItem(id) {
  if (id === 'react') showPop('tray');
  else if (id === 'devices' || id === 'quality' || id === 'keys' || id === 'theme') openDialog(id);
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
  spawnReaction(emoji, tx('Você', 'You'));
}

// ---------- janelas ----------

let unsubscribeStats = null;
const DIALOGS = () => [dom.devicesPicker, dom.qualityDialog, dom.keysDialog, dom.themeDialog];

const tierLabel = { good: [['Boa', 'Good'], 'var(--c-ok)'], fair: [['Instável', 'Unstable'], 'var(--c-warn)'], poor: [['Ruim', 'Poor'], 'var(--c-alert)'], unknown: [['Medindo…', 'Measuring…'], 'var(--c-text-muted)'] };

function renderStats(s) {
  const [label, color] = tierLabel[s.tier] || tierLabel.unknown;
  const cells = [
    [s.rttMs != null ? `${s.rttMs} ms` : '—', tx('Atraso', 'Latency')],
    [s.lossRatio != null ? `${(s.lossRatio * 100).toFixed(1).replace('.0', '')}%` : '—', tx('Perda', 'Loss')],
    [`<span style="color:${color}">${L(label)}</span>`, tx('Conexão', 'Connection')],
  ];
  let h = cells.map(([v, k]) => `<div class="stat"><b class="num">${v}</b><span>${k}</span></div>`).join('');
  if (s.width && s.height) h += `<p class="stat-line num">${tx('Saindo agora', 'Sending now')}: ${s.width}×${s.height}${s.fps ? ` ${tx('a', 'at')} ${s.fps} fps` : ''}${s.sendKbps != null ? ` · ${(s.sendKbps / 1000).toFixed(1)} Mbps` : ''}</p>`;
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
  } else if (kind === 'theme') {
    const now = getTheme();
    dom.themeDialog.querySelectorAll('input[name="theme"]').forEach((r) => { r.checked = r.value === now; });
    dom.themeDialog.showModal();
  }
}

export function closeDialogs() {
  DIALOGS().forEach((d) => { if (d.open) d.close(); });
}

export const isDialogOpen = () => DIALOGS().some((d) => d.open);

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
  DIALOGS().forEach((d) => {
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
  // tema: troca na hora, ao escolher
  dom.themeDialog.addEventListener('change', (e) => {
    if (e.target.name === 'theme') setTheme(e.target.value);
  });
}

