// Layout do palco: decide ONDE cada quadro (câmera ou tela) aparece e em que
// tamanho — tudo automático, com a grade do celular em pé:
//
//   grade     → ninguém em destaque: o maior quadro que couber, com formato
//               flexível (de quase quadrado até bem largo) pra encher a tela
//   destaque  → um quadro grande + o resto numa fileira embaixo
//   mini      → quadro solto num canto, arrastável, gruda no canto mais próximo
//   vazio     → só você na sala: seu quadro vai pro canto e aparece o convite
//
// Regras de clique: 1 clique amplia (de novo: volta pra grade; numa tela
// ampliada, aponta); 2 cliques = tela cheia (2 de novo: volta tudo ao normal).
// Botão direito, ⋯ ou segurar o dedo abre o menu da pessoa (user-menu.js).

import { openLightPanel } from './light-panel.js';
import { tx } from './i18n.js';
import { dom, state, bp, pageZoom } from './state.js';
import { enterFull, exitFull, isFull } from './fullscreen.js';
import { isPoppedOut } from './popout.js';

const FLOAT_MARGIN = 12;
const FOLLOW_DELAY_MS = 1500; // fala contínua antes de o destaque trocar de pessoa
const CLICK_DELAY_MS = 230; // espera pra saber se é duplo clique
const PREFS_KEY = 'golive-layout';
const DEFAULT_PREFS = {
  stripHidden: false,
  stripH: null, // null = automático (20% da altura)
  showNoVideo: true,
  followSpeaker: false,
  autoFloatSelf: true,
  mirrorSelf: true,
  hideSelf: false,
};

// 'auto' = segue a transmissão; 'grid' = grade forçada; 'pinned' = destaque fixo em `key`
let view = { mode: 'auto', key: null };
const prefs = loadPrefs();
// key -> { corner: 'tl' | 'tr' | 'bl' | 'br', w, auto, alone }
const floating = new Map();
let autoFloatBlocked = false; // desencaixou/encaixou na mão durante a transmissão
let frame = 0;
// o palco pode estar numa janela de Picture-in-Picture (popout.js)
let win = window;
const followTimers = new Map();

function loadPrefs() {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY)) };
  } catch (e) {
    return { ...DEFAULT_PREFS };
  }
}

function savePrefs() {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) {}
}

export const getPref = (name) => prefs[name];

export function setPref(name, value) {
  prefs[name] = value;
  savePrefs();
  requestLayout();
}

export const tileKey = (kind, peerId) => `${kind}:${peerId}`;

const others = () => [...state.participants.values()].filter((p) => !p.isLocal);

// Quadros que devem aparecer agora, na ordem da fileira: telas primeiro (é o
// que a sala veio ver), depois as câmeras na ordem em que as pessoas entraram.
// Você sempre aparece (a não ser que tenha escondido seu quadro).
function visibleTiles() {
  const all = [...state.participants.values()];
  const screens = all.filter((p) => p.sharingScreen)
    .map((p) => ({ key: tileKey('screen', p.peerId), el: p.screenTileEl }));
  const cams = all
    .filter((p) => !(p.isLocal && prefs.hideSelf))
    .filter((p) => p.isLocal || p.cam || p.lost || prefs.showNoVideo)
    .map((p) => ({ key: tileKey('cam', p.peerId), el: p.tileEl }));
  return [...screens, ...cams];
}

function focusedKey(docked) {
  const has = (key) => docked.some((tile) => tile.key === key);
  if (view.mode === 'pinned') {
    if (has(view.key)) return view.key;
    view = { mode: 'auto', key: null }; // quem estava em destaque sumiu
  }
  if (view.mode === 'grid') return null;
  const auto = state.activeSharerId && tileKey('screen', state.activeSharerId);
  return auto && has(auto) ? auto : null;
}

// Sua câmera vira mini janela no canto enquanto alguém mostra a tela (e
// quando você está sozinho na sala), e volta quando acaba — a não ser que
// você tenha mexido nela.
function syncAutoFloat(tiles) {
  const self = tileKey('cam', 'local');
  const selfVisible = tiles.some((tile) => tile.key === self);
  const alone = state.participants.has('local') && others().length === 0;
  const entry = floating.get(self);
  if (alone) {
    if (selfVisible && !floating.has(self)) floating.set(self, { corner: 'br', w: null, auto: true, alone: true });
    return;
  }
  if (entry?.alone) floating.delete(self);
  const sharing = [...state.participants.values()].some((p) => p.sharingScreen);
  if (!sharing) {
    autoFloatBlocked = false;
    if (floating.get(self)?.auto) floating.delete(self);
  } else if (prefs.autoFloatSelf && selfVisible && !autoFloatBlocked && !floating.has(self)) {
    floating.set(self, { corner: 'br', w: null, auto: true });
  }
}

export function requestLayout() {
  if (frame) return;
  frame = win.requestAnimationFrame(() => {
    frame = 0;
    layout();
  });
}

export function setLayoutWindow(next) {
  if (frame) win.cancelAnimationFrame(frame);
  frame = 0;
  win = next;
  requestLayout();
}

const gapFor = (W) => (W < 600 ? 8 : 12);

function layout() {
  const tiles = visibleTiles();
  syncAutoFloat(tiles);
  const docked = tiles.filter((tile) => !floating.has(tile.key));
  const floated = tiles.filter((tile) => floating.has(tile.key));
  const focus = focusedKey(docked);
  const W = dom.tiles.clientWidth;
  const H = dom.tiles.clientHeight;
  const GAP = gapFor(W);

  const rects = new Map();
  let stripY = null;
  if (focus) {
    const rest = docked.filter((tile) => tile.key !== focus);
    const showStrip = rest.length > 0 && !prefs.stripHidden && !state.cinemaMode;
    const sh = showStrip ? stripHeight(H) : 0;
    rects.set(focus, { x: 0, y: 0, w: W, h: H - (showStrip ? sh + GAP : 0) });
    if (showStrip) {
      const n = rest.length;
      const w = Math.min(sh * 1.6, (W - GAP * (n - 1)) / n);
      let x = (W - (w * n + GAP * (n - 1))) / 2;
      rest.forEach((tile) => { rects.set(tile.key, { x, y: H - sh, w, h: sh }); x += w + GAP; });
      stripY = H - sh - GAP;
    }
  } else {
    gridRects(docked, W, H, GAP).forEach((r, key) => rects.set(key, r));
  }
  floated.forEach((tile) => rects.set(tile.key, floatRect(floating.get(tile.key), W, stripY ?? H)));

  // tudo que existe mas não tem lugar agora fica escondido
  dom.tiles.querySelectorAll('.tile').forEach((el) => {
    if (!rects.has(el.dataset.key)) {
      el.hidden = true;
      el.classList.remove('is-focused', 'is-floating', 'is-alone');
    }
  });
  rects.forEach((r, key) => {
    const el = tiles.find((tile) => tile.key === key).el;
    place(el, r);
    el.classList.toggle('is-focused', key === focus);
    el.classList.toggle('is-floating', floating.has(key));
    el.classList.toggle('is-alone', !!floating.get(key)?.alone);
    el.classList.toggle('is-small', r.w < 190 || r.h < 120);
    el.style.setProperty('--av', `${Math.round(Math.max(36, Math.min(112, r.h * 0.34)))}px`);
    if (floating.has(key)) el.dataset.corner = floating.get(key).corner;
  });

  dom.stripHandle.hidden = stripY === null;
  if (stripY !== null) dom.stripHandle.style.top = `${Math.round(stripY + GAP / 2 - 8)}px`;

  const alone = others().length === 0;
  const mode = docked.length === 0 ? 'empty' : focus ? 'focus' : 'grid';
  dom.stage.dataset.layout = mode;
  dom.tiles.classList.toggle('mirror-self', prefs.mirrorSelf);
  renderEmpty(alone, docked.length === 0);
  if (mode === 'empty' && !floated.length && isFull()) exitFull();
  if (!dom.tiles.classList.contains('is-ready')) win.requestAnimationFrame(() => dom.tiles.classList.add('is-ready'));
}

// Cartão no meio do palco: "Só você por aqui" (convite) ou, se tem gente mas
// ninguém com vídeo e o quadro de quem está sem vídeo foi desligado, um aviso.
// Só aparece com o palco vazio: sozinho mostrando a tela, a tela ocupa o palco.
function renderEmpty(alone, nothingDocked) {
  const show = nothingDocked;
  dom.stageEmpty.hidden = !show;
  if (!show) return;
  const selfBtn = document.getElementById('empty-self');
  if (selfBtn) selfBtn.hidden = !prefs.hideSelf;
  dom.stageEmpty.dataset.kind = alone ? 'alone' : 'novideo';
  if (alone) {
    dom.emptyTitle.textContent = tx('Só você por aqui', 'Just you here');
    dom.emptyText.textContent = prefs.hideSelf
      ? tx('Seu quadro está escondido só pra você. Mande o link pra galera entrar.', 'Your tile is hidden just for you. Send the link so your friends can join.')
      : tx('Mande o link pra galera entrar. Quando alguém chegar, aparece aqui.', 'Send the link so your friends can join. They show up here when they arrive.');
  } else {
    dom.emptyTitle.textContent = tx('Ninguém com vídeo', 'Nobody with video');
    dom.emptyText.textContent = tx('O quadro de quem está sem câmera está desligado. Dá pra ligar de novo no Mais.', 'Tiles of people without a camera are off. Turn them back on in More.');
  }
}

function stripHeight(H) {
  return Math.round(Math.min(H * 0.45, Math.max(bp() === 'mobile' ? 72 : 64, prefs.stripH ?? H * 0.2)));
}

// Grade parecida com a do Meet: testa cada número de colunas e fica com a que
// deixa os quadros maiores. O formato do quadro varia entre quase quadrado e
// bem largo (em tela em pé, pode até ficar mais alto que largo).
function gridRects(tiles, W, H, GAP) {
  const n = tiles.length;
  const rects = new Map();
  if (!n || !W || !H) return rects;
  // no celular em pé o quadro pode ficar em pé (9:16): 4 pessoas viram 2×2
  // ocupando a tela, em vez de uma coluna fina com sobra dos lados
  const rMin = W / H < 0.8 ? (bp() === 'mobile' ? 0.56 : 0.7) : 1.1;
  const rMax = 2.1;
  let best = null;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    let w = (W - GAP * (cols - 1)) / cols;
    let h = (H - GAP * (rows - 1)) / rows;
    if (w / h > rMax) w = h * rMax;
    if (w / h < rMin) h = w / rMin;
    const area = w * h;
    if (!best || area > best.area + 1) best = { cols, rows, w, h, area };
  }
  const { cols, rows, w, h } = best;
  const top = (H - (rows * h + GAP * (rows - 1))) / 2;
  tiles.forEach((tile, i) => {
    const row = Math.floor(i / cols);
    // a última linha, se incompleta, fica centralizada
    const inRow = row === rows - 1 ? n - row * cols : cols;
    const left = (W - (inRow * w + GAP * (inRow - 1))) / 2;
    rects.set(tile.key, { x: left + (i % cols) * (w + GAP), y: top + row * (h + GAP), w, h });
  });
  return rects;
}

function floatRect(entry, W, bottom) {
  const mob = bp() === 'mobile' && entry.w == null;
  const auto = Math.min(280, Math.max(168, W * 0.2));
  const w = mob ? 108 : Math.min(Math.round(Math.min(W * 0.6, Math.max(120, entry.w ?? auto))), W - FLOAT_MARGIN * 2);
  const h = mob ? 144 : Math.round(w / 1.6);
  const x = entry.corner.endsWith('l') ? FLOAT_MARGIN : W - w - FLOAT_MARGIN;
  const y = entry.corner.startsWith('t') ? FLOAT_MARGIN : bottom - h - FLOAT_MARGIN;
  return { x, y, w, h };
}

function place(el, r) {
  const appearing = el.hidden;
  if (appearing) el.classList.add('no-anim'); // nasce no lugar, sem voar do canto
  el.hidden = false;
  el.style.translate = `${Math.round(r.x)}px ${Math.round(r.y)}px`;
  el.style.width = `${Math.max(0, Math.round(r.w))}px`;
  el.style.height = `${Math.max(0, Math.round(r.h))}px`;
  if (appearing) {
    el.getBoundingClientRect(); // aplica a posição antes de religar a transição
    el.classList.remove('no-anim');
  }
}

export function isFocused() {
  return dom.stage.dataset.layout === 'focus';
}

export function isFocusedKey(key) {
  return dom.tiles.querySelector(`.tile[data-key="${CSS.escape(key)}"]`)?.classList.contains('is-focused') ?? false;
}

function setView(next) {
  view = next;
  requestLayout();
}

// alguém começou a mostrar a tela: a transmissão ganha o destaque
export function resetView() {
  setView({ mode: 'auto', key: null });
}

export function focusTile(key) {
  if (floating.get(key)?.alone) return; // sozinho, seu quadro fica no canto
  if (floating.delete(key) && key === tileKey('cam', 'local')) autoFloatBlocked = true;
  setView({ mode: 'pinned', key });
}

export function unfocus() {
  setView({ mode: 'grid', key: null });
}

// G / "Mudar o jeito de ver": grade ↔ destaque
export function toggleLayout() {
  if (isFocused()) { unfocus(); return; }
  if (state.activeSharerId) { resetView(); return; }
  // sem transmissão: destaca quem está falando, ou a primeira câmera de outra pessoa
  const tiles = visibleTiles().filter((tile) => !floating.has(tile.key));
  const speaking = [...state.participants.values()].find((p) => p.speaking && !p.isLocal);
  const pick = (speaking && tiles.find((tile) => tile.key === tileKey('cam', speaking.peerId)))
    || tiles.find((tile) => !tile.key.endsWith(':local')) || tiles[0];
  if (pick) focusTile(pick.key);
}

// Esc: sai do destaque. Devolve false se não havia o que desfazer.
export function exitFocus() {
  if (!isFocused()) return false;
  unfocus();
  return true;
}

// 1–9: destaca o N-ésimo quadro na ordem em que aparecem
export function focusNth(n) {
  const tile = visibleTiles().filter((x) => !floating.has(x.key))[n - 1];
  if (tile) focusTile(tile.key);
}

// H / "Miniaturas embaixo": esconde ou mostra a fileira durante o destaque
export function toggleStrip() {
  setPref('stripHidden', !prefs.stripHidden);
}

export function toggleNoVideo() {
  setPref('showNoVideo', !prefs.showNoVideo);
}

export function toggleFollowSpeaker() {
  setPref('followSpeaker', !prefs.followSpeaker);
}

// ---------- mini janela ----------

export const isFloating = (key) => floating.has(key);
export const isAloneFloat = (key) => !!floating.get(key)?.alone;

export function toggleFloating(key) {
  if (floating.get(key)?.alone) return;
  if (key === tileKey('cam', 'local')) autoFloatBlocked = true;
  if (floating.has(key)) {
    floating.delete(key);
  } else {
    floating.set(key, { corner: 'br', w: null, auto: false });
    if (view.mode === 'pinned' && view.key === key) view = { mode: 'auto', key: null };
  }
  requestLayout();
}

// Arrastar a mini janela: segue o dedo/mouse sem animação e, ao soltar,
// gruda no canto mais próximo (aí sim animando).
function startFloatDrag(e, el) {
  const entry = floating.get(el.dataset.key);
  if (!entry) return;
  const box = dom.tiles.getBoundingClientRect();
  const start = el.getBoundingClientRect();
  const offX = e.clientX - start.left;
  const offY = e.clientY - start.top;
  const z = pageZoom(dom.tiles.ownerDocument);
  let moved = false;
  el.setPointerCapture(e.pointerId);
  el.classList.add('dragging');

  const move = (ev) => {
    if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
    moved = true;
    el.style.translate = `${Math.round((ev.clientX - box.left - offX) / z)}px ${Math.round((ev.clientY - box.top - offY) / z)}px`;
  };
  const end = () => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', end);
    el.removeEventListener('pointercancel', end);
    el.classList.remove('dragging');
    if (!moved) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2 - box.left;
    const cy = r.top + r.height / 2 - box.top;
    entry.corner = (cy < box.height / 2 ? 't' : 'b') + (cx < box.width / 2 ? 'l' : 'r');
    requestLayout();
    // o clique que vem depois de um arrasto não é clique
    el.addEventListener('click', (c) => c.stopPropagation(), { capture: true, once: true });
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

// Alça no canto da mini janela: muda a largura (a altura segue o formato).
function startFloatResize(e, el) {
  const entry = floating.get(el.dataset.key);
  if (!entry) return;
  e.stopPropagation();
  const handle = e.target.closest('.tile-resize');
  handle.setPointerCapture(e.pointerId);
  const z = pageZoom(dom.tiles.ownerDocument);
  const startW = el.getBoundingClientRect().width / z;
  const left = entry.corner.endsWith('l');
  dom.tiles.classList.add('resizing');
  const move = (ev) => {
    const dx = (ev.clientX - e.clientX) / z;
    entry.w = startW + (left ? dx : -dx);
    requestLayout();
  };
  const end = () => {
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', end);
    handle.removeEventListener('pointercancel', end);
    dom.tiles.classList.remove('resizing');
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}

// Divisa entre o destaque e a fileira: arrastar muda a altura da fileira.
function startStripResize(e) {
  const handle = dom.stripHandle;
  handle.setPointerCapture(e.pointerId);
  const box = dom.tiles.getBoundingClientRect();
  const z = pageZoom(dom.tiles.ownerDocument);
  dom.tiles.classList.add('resizing');
  const move = (ev) => {
    prefs.stripH = (box.bottom - ev.clientY) / z - 6;
    requestLayout();
  };
  const end = () => {
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', end);
    handle.removeEventListener('pointercancel', end);
    dom.tiles.classList.remove('resizing');
    savePrefs();
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}

// ---------- seguir quem fala ----------

// Com "seguir quem fala" ligado, o destaque vai pra quem fala por mais de 1,5 s
// — menos quando o destaque está numa tela (ninguém quer perder a tela mostrada).
export function onSpeaking(peerId, speaking) {
  clearTimeout(followTimers.get(peerId));
  followTimers.delete(peerId);
  if (!speaking || !prefs.followSpeaker || peerId === 'local') return;
  followTimers.set(peerId, setTimeout(() => {
    followTimers.delete(peerId);
    const focused = dom.tiles.querySelector('.tile.is-focused');
    if (focused?.dataset.kind === 'screen') return;
    const key = tileKey('cam', peerId);
    if (!visibleTiles().some((tile) => tile.key === key) || floating.has(key)) return;
    setView({ mode: 'pinned', key });
  }, FOLLOW_DELAY_MS));
}

export function resetLayout() {
  view = { mode: 'auto', key: null };
  floating.clear();
  autoFloatBlocked = false;
  followTimers.forEach(clearTimeout);
  followTimers.clear();
  dom.tiles.classList.remove('is-ready');
  requestLayout();
}

// ---------- apontador ----------

// Retângulo da imagem DE VERDADE dentro do <video> (object-fit: contain deixa
// faixas). O apontador usa isso pra cair no mesmo ponto pros dois lados.
export function videoContentRect(video) {
  const box = video.getBoundingClientRect();
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return box;
  const scale = Math.min(box.width / vw, box.height / vh);
  const width = vw * scale;
  const height = vh * scale;
  return { left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2, width, height };
}

// Ponto em % da tela de `sharerId` → % do palco, pra desenhar o apontador.
export function screenPointToStage(x, y, sharerId = state.activeSharerId) {
  const p = state.participants.get(sharerId);
  if (!p || p.screenTileEl.hidden) return null;
  const content = videoContentRect(p.screenVideoEl);
  const stage = dom.reactionsLayer.getBoundingClientRect();
  if (!stage.width || !stage.height) return null;
  return {
    x: ((content.left - stage.left + (x / 100) * content.width) / stage.width) * 100,
    y: ((content.top - stage.top + (y / 100) * content.height) / stage.height) * 100,
  };
}

// ---------- eventos ----------

export function initLayout({ onScreenClick, onMore }) {
  new ResizeObserver(requestLayout).observe(dom.tiles);
  let clickTimer = null;

  dom.tiles.addEventListener('click', (e) => {
    const el = e.target.closest('.tile');
    if (!el) return;
    const key = el.dataset.key;
    if (e.target.closest('[data-tile-more]')) {
      const r = e.target.closest('button').getBoundingClientRect();
      onMore(el, r.left, r.bottom + 6);
      return;
    }
    if (e.target.closest('[data-tile-dock]')) { toggleFloating(key); return; }
    if (e.target.closest('[data-tile-light]')) { openLightPanel(); return; }
    if (el.classList.contains('is-floating')) return; // mini janela: só arrasta
    if (e.detail > 1) return; // o 2º clique de um duplo clique é do dblclick
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => {
      if (!el.classList.contains('is-focused')) focusTile(key);
      else if (el.dataset.kind === 'screen') onScreenClick(e, el); // clicar na tela ampliada = apontar
      else unfocus();
    }, CLICK_DELAY_MS);
  });

  // duplo clique: esse quadro em destaque e o palco em tela cheia; na tela
  // cheia, dois cliques voltam tudo ao normal
  dom.tiles.addEventListener('dblclick', (e) => {
    const el = e.target.closest('.tile');
    if (!el || e.target.closest('.tile__btn, .tile-resize') || el.classList.contains('is-floating')) return;
    clearTimeout(clickTimer);
    if (isPoppedOut()) return; // a janela separada não tem tela cheia
    if (isFull()) { exitFull(); unfocus(); return; }
    focusTile(el.dataset.key);
    enterFull();
  });

  // Enter ou espaço num quadro com foco do teclado: amplia / volta
  dom.tiles.addEventListener('keydown', (e) => {
    const el = e.target.closest('.tile');
    if (!el || e.target !== el || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    if (el.classList.contains('is-focused')) unfocus();
    else focusTile(el.dataset.key);
  });

  dom.tiles.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const el = e.target.closest('.tile.is-floating');
    if (!el || e.target.closest('.tile__btn')) return;
    if (e.target.closest('.tile-resize')) startFloatResize(e, el);
    else startFloatDrag(e, el);
  });
  dom.stripHandle.addEventListener('pointerdown', startStripResize);
  // duplo clique na divisa: a fileira volta pro tamanho automático
  dom.stripHandle.addEventListener('dblclick', () => setPref('stripH', null));
  requestLayout();
}
